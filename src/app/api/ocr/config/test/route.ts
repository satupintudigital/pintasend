import { forbidden } from "@/lib/abac";
import { getOcrTenantConfig, validateOcrConfigPatch } from "@/lib/ocr/config";
import { checkOcrAccess } from "@/lib/ocr/gate";
import { MAX_OCR_IMAGE_BYTES, detectImageMimeFromBytes } from "@/lib/ocr/mediaGuard";
import { runOcrDryRun } from "@/lib/ocr/pipeline";
import {
  checkOcrHourlyRateLimit,
  mergeOcrConfigPatch,
  requireOcrMutationPrincipal,
} from "../../_helpers";

const TEST_HOURLY_LIMIT = 5;

interface BlobLike {
  size?: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

function isBlobLike(value: unknown): value is BlobLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    typeof (value as BlobLike).arrayBuffer === "function"
  );
}

export async function POST(req: Request) {
  const authResult = await requireOcrMutationPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const rl = await checkOcrHourlyRateLimit("test", principal.tenantId, TEST_HOURLY_LIMIT);
  if (!rl.allowed) return rl.response;

  const access = await checkOcrAccess(principal.tenantId);
  if (!access.allowed || !access.tier) {
    return forbidden("Tenant belum memiliki akses OCR aktif.");
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json(
      { error: "Request harus berupa multipart/form-data." },
      { status: 400 },
    );
  }

  const fileEntry = formData.get("file") ?? formData.get("image");
  if (!isBlobLike(fileEntry)) {
    return Response.json({ error: "File gambar sample wajib diunggah." }, { status: 400 });
  }

  if (typeof fileEntry.size === "number" && fileEntry.size > MAX_OCR_IMAGE_BYTES) {
    return Response.json({ error: "Ukuran gambar melebihi batas 5 MB." }, { status: 400 });
  }

  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  if (bytes.byteLength === 0) {
    return Response.json({ error: "File gambar kosong." }, { status: 400 });
  }
  if (bytes.byteLength > MAX_OCR_IMAGE_BYTES) {
    return Response.json({ error: "Ukuran gambar melebihi batas 5 MB." }, { status: 400 });
  }

  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    return Response.json(
      { error: "Format gambar tidak didukung (hanya JPEG, PNG, WebP, HEIC)." },
      { status: 400 },
    );
  }

  const baseConfig = await getOcrTenantConfig(principal.tenantId);
  let effectiveConfig = baseConfig;

  const rawConfig = formData.get("config");
  if (typeof rawConfig === "string" && rawConfig.trim().length > 0) {
    let parsedConfig: unknown;
    try {
      parsedConfig = JSON.parse(rawConfig);
    } catch {
      return Response.json({ error: "Field config harus berupa JSON valid." }, { status: 400 });
    }
    const validated = validateOcrConfigPatch(parsedConfig);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400 });
    }
    const merged = mergeOcrConfigPatch(baseConfig, validated.value);
    if (!merged.ok) {
      return Response.json({ error: merged.error }, { status: 400 });
    }
    effectiveConfig = merged.config;
  }

  const rawCaption = formData.get("caption");
  const caption =
    typeof rawCaption === "string" && rawCaption.trim().length > 0
      ? rawCaption.trim().slice(0, 500)
      : null;

  const dryRun = await runOcrDryRun({
    tenantId: principal.tenantId,
    tier: access.tier,
    config: effectiveConfig,
    bytes,
    caption,
    userId: principal.id,
  });

  if (!dryRun.ok) {
    const status = dryRun.status === "unsupported_media" ? 400 : 502;
    return Response.json(
      { error: dryRun.error ?? "Gagal menganalisa gambar uji coba." },
      { status },
    );
  }

  return Response.json({
    ...dryRun,
    ok: true,
    dryRun: true,
    tier: access.tier,
  });
}
