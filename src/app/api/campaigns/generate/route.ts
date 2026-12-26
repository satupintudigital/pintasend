import { auth } from "@/lib/auth";
import { callGeminiJson, recordAiUsage } from "@/lib/ai/gemini";
import { listLlmModelMappings, resolveMaskedModel } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat membuat campaign");
  }

  const rl = await checkRateLimit(
    `campaign-generate:${principal.tenantId}:${principal.id}`,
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
    prompt?: unknown;
    tone?: unknown;
    audience?: unknown;
  } | null;

  const prompt = typeof raw?.prompt === "string" ? raw.prompt.trim() : "";
  if (!prompt || prompt.length > 500) {
    return Response.json(
      { error: "Deskripsi campaign (prompt) wajib diisi (maks 500 karakter)" },
      { status: 400 },
    );
  }

  const tone =
    raw?.tone === "profesional" || raw?.tone === "singkat" ? raw.tone : "ramah";
  const audience =
    typeof raw?.audience === "string" && raw.audience.trim()
      ? raw.audience.trim().slice(0, 120)
      : "pelanggan WhatsApp";

  const systemInstruction = [
    "Anda adalah asisten penulis pesan broadcast WhatsApp berbahasa Indonesia untuk platform PintaSend.",
    "Buat SATU draft campaign broadcast berdasarkan permintaan user.",
    "Gunakan placeholder variabel berformat {{nama}}, {{nomor}}, dan {{tanggal}} bila relevan untuk personalisasi.",
    "Pesan harus singkat, jelas, ada ajakan bertindak, dan tidak spam.",
    `Nada bahasa: ${tone}. Audiens: ${audience}.`,
    'Kembalikan HANYA JSON valid dengan struktur: {"name":"Nama Campaign Singkat","messageBody":"Isi pesan broadcast"}',
  ].join("\n");

  const aiRes = await callGeminiJson<{
    name?: unknown;
    messageBody?: unknown;
  }>({
    prompt: `${systemInstruction}\n\nPermintaan user: ${prompt}`,
    temperature: 0.6,
    tenantId: principal.tenantId,
    feature: "campaign_generate",
  });

  await recordAiUsage({
    tenantId: principal.tenantId,
    userId: principal.id,
    feature: "campaign_generate",
    provider: aiRes.provider,
    model: aiRes.model,
    usage: aiRes.usage,
    latencyMs: aiRes.latencyMs,
    status: aiRes.ok ? "success" : "error",
    errorMessage: aiRes.error ?? null,
    inputPreview: prompt,
    outputPreview:
      typeof aiRes.data?.messageBody === "string"
        ? aiRes.data.messageBody
        : (aiRes.error ?? null),
  });

  if (!aiRes.ok || !aiRes.data) {
    const status = aiRes.statusCode === 503 ? 503 : 502;
    const error =
      status === 503
        ? "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat lagi."
        : "Gagal menghasilkan template campaign. Coba lagi beberapa saat lagi.";
    return Response.json({ error }, { status });
  }

  const name = typeof aiRes.data.name === "string" ? aiRes.data.name.trim().slice(0, 120) : "";
  const messageBody =
    typeof aiRes.data.messageBody === "string" ? aiRes.data.messageBody.trim() : "";

  if (!messageBody) {
    return Response.json(
      { error: "Respon AI tidak lengkap, silakan coba lagi" },
      { status: 502 },
    );
  }

  const mappings = await listLlmModelMappings().catch(() => []);
  const maskedModel = resolveMaskedModel(aiRes.model, mappings).displayName;

  return Response.json({
    ok: true,
    data: {
      name: name || prompt.slice(0, 60),
      messageBody,
      model: maskedModel,
      usage: aiRes.usage,
    },
  });
}
