import { callGeminiJson, recordAiUsage } from "@/lib/ai/gemini";
import {
  buildOcrPromptGeneratorPrompt,
  getOcrTenantConfig,
  validateOcrConfigPatch,
} from "@/lib/ocr/config";
import { getOcrPreset, type OcrReplyTemplates } from "@/lib/ocr/presets";
import { checkOcrHourlyRateLimit, requireOcrMutationPrincipal } from "../../_helpers";

const GENERATE_PROMPT_HOURLY_LIMIT = 10;
const MAX_SYSTEM_PROMPT_CHARS = 2500;
const MAX_TEMPLATE_CHARS = 1500;

const REPLY_TEMPLATE_KEYS: Array<keyof OcrReplyTemplates> = [
  "valid",
  "needsReview",
  "duplicate",
  "nonDocument",
  "failed",
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(req: Request) {
  const authResult = await requireOcrMutationPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const rl = await checkOcrHourlyRateLimit(
    "generate-prompt",
    principal.tenantId,
    GENERATE_PROMPT_HOURLY_LIMIT,
  );
  if (!rl.allowed) return rl.response;

  const raw = await req.json().catch(() => null);
  if (!isPlainObject(raw)) {
    return Response.json({ error: "Body harus berupa objek JSON." }, { status: 400 });
  }

  if (raw.purpose !== undefined && (typeof raw.purpose !== "string" || !raw.purpose.trim())) {
    return Response.json({ error: "Tujuan OCR (purpose) tidak boleh kosong." }, { status: 400 });
  }

  const patchCheck = validateOcrConfigPatch({
    ...(raw.businessPreset !== undefined ? { businessPreset: raw.businessPreset } : {}),
    ...(raw.businessName !== undefined ? { businessName: raw.businessName } : {}),
    ...(raw.purpose !== undefined ? { purpose: raw.purpose } : {}),
    ...(raw.fields !== undefined ? { fields: raw.fields } : {}),
    ...(raw.escalationKeywords !== undefined
      ? { escalationRules: { escalateOnNoteKeywords: raw.escalationKeywords } }
      : {}),
  });
  if (!patchCheck.ok) {
    return Response.json({ error: patchCheck.error }, { status: 400 });
  }

  const stored = await getOcrTenantConfig(principal.tenantId).catch(() => null);
  const businessPreset =
    patchCheck.value.businessPreset ?? stored?.businessPreset ?? "dokumen_umum";
  const businessName =
    patchCheck.value.businessName ?? stored?.businessName ?? "";
  const purpose =
    patchCheck.value.purpose ?? stored?.purpose ?? getOcrPreset(businessPreset).purpose;
  const fields =
    patchCheck.value.fields ?? stored?.fields ?? getOcrPreset(businessPreset).fields;
  const escalationKeywords =
    patchCheck.value.escalationRules?.escalateOnNoteKeywords ??
    stored?.escalationRules.escalateOnNoteKeywords ??
    [];

  if (!purpose.trim()) {
    return Response.json({ error: "Tujuan OCR (purpose) wajib diisi." }, { status: 400 });
  }

  const prompt = buildOcrPromptGeneratorPrompt({
    businessName,
    businessPreset,
    purpose,
    fields,
    escalationKeywords,
  });

  const aiRes = await callGeminiJson<{
    systemPrompt?: unknown;
    replyTemplates?: unknown;
  }>({
    prompt,
    temperature: 0.4,
    tenantId: principal.tenantId,
    feature: "ocr_vision",
  });

  await recordAiUsage({
    tenantId: principal.tenantId,
    userId: principal.id,
    feature: "ocr_vision",
    provider: aiRes.provider,
    model: aiRes.model,
    usage: aiRes.usage,
    latencyMs: aiRes.latencyMs,
    status: aiRes.ok ? "success" : "error",
    errorMessage: aiRes.error ?? null,
    inputPreview: `${businessName || businessPreset}: ${purpose}`.slice(0, 500),
    outputPreview:
      typeof aiRes.data?.systemPrompt === "string"
        ? aiRes.data.systemPrompt
        : (aiRes.error ?? null),
  });

  if (!aiRes.ok || !aiRes.data) {
    const status = aiRes.statusCode === 503 ? 503 : 502;
    const error =
      status === 503
        ? "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat lagi."
        : "Gagal membuat prompt OCR. Coba lagi beberapa saat lagi.";
    return Response.json({ error }, { status });
  }

  const systemPrompt =
    typeof aiRes.data.systemPrompt === "string"
      ? aiRes.data.systemPrompt.trim().slice(0, MAX_SYSTEM_PROMPT_CHARS)
      : "";
  if (!systemPrompt || !isPlainObject(aiRes.data.replyTemplates)) {
    return Response.json(
      { error: "Respon AI tidak lengkap, silakan coba lagi." },
      { status: 502 },
    );
  }

  const fallbackTemplates = getOcrPreset(businessPreset).replyTemplates;
  const rawTemplates = aiRes.data.replyTemplates;
  const replyTemplates: OcrReplyTemplates = {
    valid: fallbackTemplates.valid,
    needsReview: fallbackTemplates.needsReview,
    duplicate: fallbackTemplates.duplicate,
    nonDocument: fallbackTemplates.nonDocument,
    failed: fallbackTemplates.failed,
  };
  for (const key of REPLY_TEMPLATE_KEYS) {
    const candidate = rawTemplates[key];
    if (typeof candidate === "string" && candidate.trim()) {
      replyTemplates[key] = candidate.trim().slice(0, MAX_TEMPLATE_CHARS);
    }
  }

  return Response.json({
    ok: true,
    systemPrompt,
    replyTemplates,
    usage: aiRes.usage,
  });
}
