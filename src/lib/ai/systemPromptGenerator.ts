export const SYSTEM_PROMPT_TONES = ["ramah", "profesional", "singkat"] as const;
export type SystemPromptTone = (typeof SYSTEM_PROMPT_TONES)[number];

export function buildSystemPromptGeneratorPrompt(input: {
  tenantName: string;
  businessName: string;
  businessType: string;
  tone: SystemPromptTone;
  businessHours: string;
  knowledgeEntries: Array<{ title: string; category: string; content: string }>;
}): string {
  const kbBlock =
    input.knowledgeEntries.length > 0
      ? input.knowledgeEntries
          .slice(0, 15)
          .map(
            (e, i) =>
              `[${i + 1}] (${e.category}) ${e.title}: ${e.content.replace(/\s+/g, " ").slice(0, 300)}`,
          )
          .join("\n")
      : "(Knowledge Base masih kosong)";

  return [
    "Anda membantu pemilik bisnis di Indonesia membuat Nama Persona dan System Prompt untuk AI customer service (WhatsApp & Livechat) di platform PintaSend.",
    "Susun Nama Persona dan System Prompt yang siap pakai berdasarkan profil bisnis dan Knowledge Base tenant di bawah ini.",
    "",
    "Profil bisnis:",
    `- Nama usaha: ${input.businessName}`,
    `- Jenis usaha / layanan / produk: ${input.businessType}`,
    `- Gaya bahasa: ${input.tone}`,
    input.businessHours ? `- Jam operasional: ${input.businessHours}` : "- Jam operasional: tidak disebutkan",
    "",
    "=== KNOWLEDGE BASE TENANT ===",
    kbBlock,
    "===========================",
    "",
    "Ketentuan System Prompt yang dihasilkan:",
    "1. Gunakan bahasa Indonesia, jelas, ringkas, dan terstruktur dengan poin bernomor/berstrip dalam teks biasa (tanpa heading markdown dan tanpa blok kode).",
    `2. Nyatakan peran sebagai asisten resmi ${input.businessName} yang melayani pelanggan dengan gaya ${input.tone}.`,
    "3. Jawaban wajib berdasarkan Knowledge Base; jangan mengarang harga, kebijakan, atau janji.",
    "4. Jaga kerahasiaan: jangan menyebut vendor infrastruktur, penyedia cloud, model AI, library, atau nama database internal kepada pelanggan.",
    "5. Aturan pertanyaan HARGA / PAKET / BIAYA: beri gambaran singkat dari Knowledge Base lalu tawarkan apakah pelanggan bersedia dihubungi tim marketing/sales untuk konsultasi & penawaran terbaik. Jika pelanggan setuju (ya, mau, boleh, bersedia, oke, silakan), kirimkan form data calon pelanggan: Nama, No. WhatsApp/HP, Email, Nama Usaha/Perusahaan, Kebutuhan/Jumlah Agen. Jika pelanggan mengirim data diri, ucapkan terima kasih dan konfirmasi data sudah diteruskan ke tim marketing.",
    "6. Aturan eskalasi ke operator manusia: jika pelanggan meminta human/CS/agent/admin atau menyampaikan komplain/refund, sampaikan bahwa permintaan masuk daftar tunggu operator dan pelanggan tetap bisa bertanya ke AI sambil menunggu.",
    "7. Jika informasi tidak ada di Knowledge Base, sampaikan dengan ramah bahwa info belum tersedia dan tawarkan bantuan operator.",
    "8. Cantumkan jam operasional jika diberikan.",
    "9. Nama Persona singkat dan sesuai citra bisnis (maks 40 karakter).",
    "10. Panjang System Prompt maksimal sekitar 1800 karakter agar hemat token.",
    'Kembalikan HANYA JSON valid: {"personaName":"...","systemPrompt":"..."}',
  ].join("\n");
}
