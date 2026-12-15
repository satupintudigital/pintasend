import { getOptionalBinding } from "@/lib/cf";
import { requireInboxPrincipal } from "../../_access";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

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
  const channel = typeof raw?.channel === "string" && raw.channel.trim() ? raw.channel.trim() : "WhatsApp/Livechat";

  const apiKey =
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    (await getOptionalBinding<string>("GEMINI_API_KEY")) ??
    (await getOptionalBinding<string>("GOOGLE_API_KEY"));

  if (!apiKey) {
    return Response.json(
      { error: "GEMINI_API_KEY belum dikonfigurasi pada server." },
      { status: 503 },
    );
  }

  const model =
    process.env.GEMINI_MODEL ??
    (await getOptionalBinding<string>("GEMINI_MODEL")) ??
    DEFAULT_GEMINI_MODEL;

  const systemInstruction = [
    "Anda adalah asisten penulis template pesan customer service berbahasa Indonesia untuk platform PintaSend.",
    "Buat SATU template pesan cepat berdasarkan permintaan user.",
    "Gunakan placeholder variabel berformat {{variabel}} bila relevan, seperti {{nama}}, {{agen}}, {{kanal}}, {{tanggal}}, {{no_order}}, {{nominal}}, dll.",
    `Nada bahasa: ${tone}. Saluran: ${channel}.`,
    'Kembalikan HANYA JSON valid dengan struktur: {"shortcut":"kata_kunci_singkat","title":"Judul Template","body":"Isi pesan template"}',
  ].join("\n");

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const aiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${systemInstruction}\n\nPermintaan user: ${prompt}` }],
          },
        ],
        generationConfig: {
          temperature: 0.6,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text().catch(() => "");
      console.error("Gemini API error:", aiRes.status, errText.slice(0, 300));
      return Response.json(
        { error: `Gagal menghasilkan template dari Gemini (${aiRes.status})` },
        { status: 502 },
      );
    }

    const aiJson = (await aiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText = aiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = JSON.parse(cleaned) as {
      shortcut?: unknown;
      title?: unknown;
      body?: unknown;
    };

    const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
    const body = typeof parsed.body === "string" ? parsed.body.trim() : "";
    const shortcut =
      typeof parsed.shortcut === "string" && slugifyShortcut(parsed.shortcut)
        ? slugifyShortcut(parsed.shortcut)
        : slugifyShortcut(title || prompt) || "template";

    if (!title || !body) {
      return Response.json(
        { error: "Respon AI tidak lengkap, silakan coba lagi" },
        { status: 502 },
      );
    }

    return Response.json({
      ok: true,
      data: { shortcut, title, body, model },
    });
  } catch (err) {
    console.error("api/inbox/canned-responses/generate error:", err);
    return Response.json(
      { error: "Terjadi kesalahan saat memanggil Gemini AI" },
      { status: 500 },
    );
  }
}
