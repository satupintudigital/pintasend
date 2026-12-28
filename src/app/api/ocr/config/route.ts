import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import {
  getOcrTenantConfig,
  saveOcrTenantConfig,
  validateOcrConfigPatch,
} from "@/lib/ocr/config";
import { listOcrPresets } from "@/lib/ocr/presets";
import {
  canManageOcrConfig,
  requireOcrMutationPrincipal,
  stripOcrAnchorEmbedding,
} from "../_helpers";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  try {
    const config = await getOcrTenantConfig(principal.tenantId);
    return Response.json({
      ok: true,
      canManage: canManageOcrConfig(principal.role),
      config: stripOcrAnchorEmbedding(config),
      presets: listOcrPresets(),
    });
  } catch (err) {
    console.error("api/ocr/config GET:", err);
    return Response.json({ error: "Gagal memuat konfigurasi OCR." }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const authResult = await requireOcrMutationPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const raw = await req.json().catch(() => null);
  const validated = validateOcrConfigPatch(raw);
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400 });
  }

  try {
    const saved = await saveOcrTenantConfig(principal.tenantId, validated.value);
    return Response.json({
      ok: true,
      config: stripOcrAnchorEmbedding(saved),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes("referenceFieldKey")) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error("api/ocr/config PUT:", err);
    return Response.json({ error: "Gagal menyimpan konfigurasi OCR." }, { status: 500 });
  }
}
