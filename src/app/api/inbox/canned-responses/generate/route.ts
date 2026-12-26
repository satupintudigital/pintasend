import { callGeminiJson, recordAiUsage } from "@/lib/ai/gemini";
import { listLlmModelMappings, resolveMaskedModel } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import { forbidden, hasPermission } from "@/lib/abac";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { requireInboxPrincipal } from "../../_access";

function slugifyShortcut(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "template:create_personal")) {
    return forbidden("Role ini tidak dapat membuat template pesan cepat");
  }

  const rl = await checkRateLimit(
    `inbox-template-generate:${principal.tenantId}:${principal.id}`,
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
    channel?: unknown;
  } | null;

  const prompt = typeof raw?.prompt === "string" ? raw.prompt.trim() : "";
  if (!prompt || prompt.length > 500) {
    return Response.json(
      { error: "Deskripsi template (prompt) wajib diisi (maks 500 karakter)" },
      { status: 400 },
    );
  }

  const tone =
    raw?.tone === "profesional" || raw?.tone === "singkat" ? raw.tone : "ramah";
  const channel =
    typeof raw?.channel === "string" && raw.channel.trim()
      ? raw.channel.trim()
      : "WhatsApp/Livechat";

  const systemInstruction = [
    "Anda adalah asisten penulis template pesan customer service berbahasa Indonesia untuk platform PintaSend.",
    "Buat SATU template pesan cepat berdasarkan permintaan user.",
    "Gunakan placeholder variabel berformat {{variabel}} bila relevan, seperti {{nama}}, {{agen}}, {{kanal}}, {{tanggal}}, {{no_order}}, {{nominal}}, dll.",
    `Nada bahasa: ${tone}. Saluran: ${channel}.`,
    'Kembalikan HANYA JSON valid dengan struktur: {"shortcut":"kata_kunci_singkat","title":"Judul Template","body":"Isi pesan template"}',
  ].join("\n");

  const aiRes = await callGeminiJson<{
    shortcut?: unknown;
    title?: unknown;
    body?: unknown;
  }>({
    prompt: `${systemInstruction}\n\nPermintaan user: ${prompt}`,
    temperature: 0.6,
    tenantId: principal.tenantId,
    feature: "template_generate",
  });

  await recordAiUsage({
    tenantId: principal.tenantId,
    userId: principal.id,
    feature: "template_generate",
    provider: aiRes.provider,
    model: aiRes.model,
    usage: aiRes.usage,
    latencyMs: aiRes.latencyMs,
    status: aiRes.ok ? "success" : "error",
    errorMessage: aiRes.error ?? null,
    inputPreview: prompt,
    outputPreview:
      typeof aiRes.data?.body === "string" ? aiRes.data.body : (aiRes.error ?? null),
  });

  if (!aiRes.ok || !aiRes.data) {
    const status = aiRes.statusCode === 503 ? 503 : 502;
    const error =
      status === 503
        ? "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat lagi."
        : "Gagal menghasilkan template. Coba lagi beberapa saat lagi.";
    return Response.json({ error }, { status });
  }

  const title = typeof aiRes.data.title === "string" ? aiRes.data.title.trim() : "";
  const body = typeof aiRes.data.body === "string" ? aiRes.data.body.trim() : "";
  const shortcut =
    typeof aiRes.data.shortcut === "string" && slugifyShortcut(aiRes.data.shortcut)
      ? slugifyShortcut(aiRes.data.shortcut)
      : slugifyShortcut(title || prompt) || "template";

  if (!title || !body) {
    return Response.json(
      { error: "Respon AI tidak lengkap, silakan coba lagi" },
      { status: 502 },
    );
  }

  const mappings = await listLlmModelMappings().catch(() => []);
  const maskedModel = resolveMaskedModel(aiRes.model, mappings).displayName;

  return Response.json({
    ok: true,
    data: { shortcut, title, body, model: maskedModel, usage: aiRes.usage },
  });
}
