import { z } from "zod";
import { recordAuditFromSession } from "@/lib/audit";
import {
  createStorageProvider,
  listStorageProviders,
} from "@/lib/storage/providers";
import { validateBucketName, validateS3Endpoint } from "@/lib/storage/s3Client";
import {
  extractClientIp,
  requirePlatformAdmin,
  stripProviderSecrets,
} from "../_auth";

const createProviderSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/,
        "Slug harus 3-64 karakter (huruf kecil, angka, tanda hubung).",
      ),
    name: z.string().trim().min(1, "Nama provider wajib diisi.").max(120),
    endpoint: z.string().trim().min(1, "Endpoint S3 wajib diisi.").max(500),
    region: z.string().trim().max(64).optional(),
    bucket: z.string().trim().min(1, "Nama bucket wajib diisi.").max(128),
    keyPrefix: z.string().trim().max(200).nullable().optional(),
    forcePathStyle: z.boolean().optional(),
    accessKeyId: z.string().trim().min(1, "Access Key ID wajib diisi.").max(256),
    secretAccessKey: z
      .string()
      .trim()
      .min(1, "Secret Access Key wajib diisi.")
      .max(512),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const check = validateBucketName(data.bucket, data.forcePathStyle ?? true);
    if (!check.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bucket"],
        message: check.error,
      });
    }
  });

function mapCreateErrorStatus(err: unknown): { status: number; message: string } {
  const pgCode =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  const message = err instanceof Error ? err.message : "Gagal membuat provider storage.";

  if (pgCode === "23505" || /duplicate key|unique constraint/i.test(message)) {
    return { status: 409, message: "Slug provider storage sudah digunakan." };
  }
  if (
    /tidak valid|wajib diisi|Slug harus|HTTPS|endpoint|SSRF|kredensial|localhost|privat|loopback/i.test(
      message,
    )
  ) {
    return { status: 400, message };
  }
  return { status: 500, message: "Gagal membuat provider storage." };
}

export async function GET() {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  try {
    const providers = await listStorageProviders({ includeStats: true });
    return Response.json({
      ok: true,
      providers: providers.map((p) =>
        stripProviderSecrets(p as unknown as Record<string, unknown>),
      ),
    });
  } catch (err) {
    console.error("api/platform/storage/providers GET:", err);
    return Response.json(
      { error: "Gagal memuat daftar provider storage" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = createProviderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Payload tidak valid.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  const endpointCheck = validateS3Endpoint(parsed.data.endpoint);
  if (!endpointCheck.ok) {
    return Response.json({ error: endpointCheck.error }, { status: 400 });
  }

  try {
    const provider = await createStorageProvider(parsed.data);
    await recordAuditFromSession(authRes.session, {
      tenantId: null,
      action: "storage_provider.create",
      targetType: "storage_provider",
      targetId: provider.id,
      meta: {
        slug: provider.slug,
        name: provider.name,
        kind: provider.kind,
        bucket: provider.bucket,
        endpoint: provider.endpoint,
        region: provider.region,
        isActive: provider.isActive,
      },
      ip: extractClientIp(req),
    });

    return Response.json(
      {
        ok: true,
        provider: stripProviderSecrets(
          provider as unknown as Record<string, unknown>,
        ),
      },
      { status: 201 },
    );
  } catch (err) {
    const mapped = mapCreateErrorStatus(err);
    if (mapped.status === 500) {
      console.error("api/platform/storage/providers POST:", err);
    }
    return Response.json({ error: mapped.message }, { status: mapped.status });
  }
}
