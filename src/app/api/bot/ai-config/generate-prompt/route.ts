import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { callGeminiJson, recordAiUsage } from "@/lib/ai/gemini";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { listLlmModelMappings, resolveMaskedModel } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import {
  buildSystemPromptGeneratorPrompt,
  SYSTEM_PROMPT_TONES,
  type SystemPromptTone,
} from "@/lib/ai/systemPromptGenerator";
import { queryOne } from "@/lib/db";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuat System Prompt AI.");
  }

  const rl = await checkRateLimit(
    `bot-system-prompt-generate:${principal.tenantId}:${principal.id}`,
    10,
    60_000,
  );
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const spendCap = await checkTenantSpendCap(principal.tenantId).catch(() => ({ allowed: true }));
  if (!spendCap.allowed) {
    return Response.json(
      { error: "Batas pemakaian AI bulanan (Spend Cap) telah tercapai. Hubungi admin billing." },
      { status: 429 },
    );
  }

  const raw = (await req.json().catch(() => null)) as {
    businessName?: unknown;
    businessType?: unknown;
    tone?: unknown;
    businessHours?: unknown;
  } | null;

  if (!raw || typeof raw !== "object") {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const businessType = typeof raw.businessType === "string" ? raw.businessType.trim() : "";
  if (!businessType || businessType.length > 600) {
    return Response.json(
      { error: "Jenis usaha / layanan / produk wajib diisi (maks 600 karakter)" },
      { status: 400 },
    );
  }

  const tone: SystemPromptTone = SYSTEM_PROMPT_TONES.includes(raw.tone as SystemPromptTone)
    ? (raw.tone as SystemPromptTone)
    : "ramah";
  const businessHours =
    typeof raw.businessHours === "string" ? raw.businessHours.trim().slice(0, 200) : "";

  const tenant = await queryOne<{ name: string }>(
    'SELECT name FROM "Tenant" WHERE id = $1 LIMIT 1',
    [principal.tenantId],
  ).catch(() => null);
  const tenantName = tenant?.name ?? "Bisnis Anda";
  const businessName =
    typeof raw.businessName === "string" && raw.businessName.trim()
      ? raw.businessName.trim().slice(0, 120)
      : tenantName;

  const knowledgeEntries = await listKnowledgeEntries(principal.tenantId, true).catch(() => []);

  const prompt = buildSystemPromptGeneratorPrompt({
    tenantName,
    businessName,
    businessType,
    tone,
    businessHours,
    knowledgeEntries,
  });

  const aiRes = await callGeminiJson<{ personaName?: unknown; systemPrompt?: unknown }>({
    prompt,
    temperature: 0.4,
    tenantId: principal.tenantId,
    feature: "system_prompt_generate",
  });

  await recordAiUsage({
    tenantId: principal.tenantId,
    userId: principal.id,
    feature: "system_prompt_generate",
    provider: aiRes.provider,
    model: aiRes.model,
    usage: aiRes.usage,
    latencyMs: aiRes.latencyMs,
    status: aiRes.ok ? "success" : "error",
    errorMessage: aiRes.error ?? null,
    inputPreview: `${businessName}: ${businessType}`,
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
        : "Gagal membuat System Prompt. Coba lagi beberapa saat lagi.";
    return Response.json({ error }, { status });
  }

  const personaName =
    typeof aiRes.data.personaName === "string" ? aiRes.data.personaName.trim().slice(0, 80) : "";
  const systemPrompt =
    typeof aiRes.data.systemPrompt === "string"
      ? aiRes.data.systemPrompt.trim().slice(0, 4000)
      : "";
  if (!systemPrompt) {
    return Response.json({ error: "Respon AI tidak lengkap, silakan coba lagi" }, { status: 502 });
  }

  const mappings = await listLlmModelMappings().catch(() => []);
  const maskedModel = resolveMaskedModel(aiRes.model, mappings).displayName;

  return Response.json({
    ok: true,
    data: {
      personaName: personaName || `Asisten ${businessName}`.slice(0, 80),
      systemPrompt,
      knowledgeUsed: knowledgeEntries.length,
      model: maskedModel,
      usage: aiRes.usage,
    },
  });
}
