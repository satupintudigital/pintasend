// ─── Smart Suitability Checker untuk FAQ Instan (0 Kredit AI) ────────────────
// Pure heuristic (0 token LLM, 0 Neon CU) dipakai di:
// 1. UI `/bot` (tooltip saran otomatis, peringatan rasio, inline feedback modal)
// 2. API `POST /api/bot/knowledge` & `PATCH /api/bot/knowledge/[id]` (hard guard)
//
// Mencegah user mencentang semua FAQ (terutama SOP panjang, template {{var}},
// atau instruksi internal AI yang tidak boleh dikirim mentah ke pelanggan!).

export type DirectReplyLevel = "recommended" | "warning" | "blocked";

export interface DirectReplyEvaluation {
  level: DirectReplyLevel;
  canEnable: boolean;
  reasons: string[];
  summary: string;
}

export const DIRECT_REPLY_RECOMMENDED_MAX_CHARS = 600;
export const DIRECT_REPLY_HARD_MAX_CHARS = 900;
export const DIRECT_REPLY_HIGH_RATIO_WARN = 0.7;
export const DIRECT_REPLY_HIGH_RATIO_MIN_ENTRIES = 4;

const AI_INSTRUCTION_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    re: /\b(jika|apabila|bila|kalau)\s+(pelanggan|user|pengguna|calon|mahasiswa|customer|klien)\s+(tanya|bertanya|meminta|menanyakan|mengeluh)/i,
    label: "berisi aturan kondisional untuk AI (mis. \"jika pelanggan bertanya...\")",
  },
  {
    re: /\b(jangan\s+langsung\s+(sebutkan|jelaskan|berikan|jawab)|jangan\s+membocorkan|arahkan\s+ke\s+(tim|agent|cs|operator)|tanyakan\s+terlebih\s+dahulu|gunakan\s+nada\s+(ramah|formal|santai)|kamu\s+adalah\s+asisten|abaikan\s+instruksi)\b/i,
    label: "berisi instruksi internal untuk AI (tidak boleh dikirim mentah ke pelanggan)",
  },
];

const PLACEHOLDER_PATTERN = /\{\{\s*[^}]+\s*\}\}|\[(?:isi|nama|link|nomor|tanggal|harga|nominal|url|todo|tbd)[^\]]*\]/i;

const CONDITIONAL_PATTERNS: RegExp[] = [
  /\b(tergantung|menyesuaikan|berbeda-beda|tertentu saja|cicilan|promo|berlaku sampai|stok|bandingkan|negosiasi|syarat dan ketentuan berlaku|sesuai kesepakatan)\b/i,
];

const FACTUAL_STATIC_SIGNALS: RegExp[] = [
  /\b(alamat|lokasi|gedung|jalan|jl\.|jam\s*(buka|operasional|layanan)|buka\s+pukul|tutup\s+pukul|senin|sabtu|wib|wita|wit)\b/i,
  /\b(rekening|bank\s+\w+|no\.?\s*rek|transfer\s+ke|virtual\s+account)\b/i,
  /\b(telepon|telp|whatsapp|wa|email|kontak|call\s*center|hotline|maps|google\.com\/maps|https?:\/\/)\b/i,
  /\b(biaya\s+pendaftaran|tarif\s+tetap|link\s+pendaftaran|portal\s+pmb|cara\s+daftar|website\s+resmi)\b/i,
];

/**
 * Evaluasi kelayakan satu entri Knowledge Base untuk fitur Jawab Instan (0 Kredit).
 */
export function evaluateDirectReplySuitability(input: {
  title?: string;
  category?: string;
  content: string;
  sampleQuestions?: string;
  existingTotalEntries?: number;
  existingDirectReplyCount?: number;
  currentlyEnabled?: boolean;
}): DirectReplyEvaluation {
  const content = (input.content ?? "").trim();
  const title = (input.title ?? "").trim();
  const combined = `${title}\n${content}`;

  const blockedReasons: string[] = [];
  const warningReasons: string[] = [];

  if (!content) {
    return {
      level: "warning",
      canEnable: true,
      reasons: ["Isi pengetahuan masih kosong."],
      summary: "Lengkapi isi FAQ terlebih dahulu.",
    };
  }

  // 1. Hard blocks (dilarang dikirim verbatim!)
  if (content.length > DIRECT_REPLY_HARD_MAX_CHARS) {
    blockedReasons.push(
      `Isi terlalu panjang (${content.length} karakter; maks ${DIRECT_REPLY_HARD_MAX_CHARS} untuk Jawab Instan). Biarkan AI merangkum agar rapi di chat.`,
    );
  }
  if (PLACEHOLDER_PATTERN.test(content)) {
    blockedReasons.push(
      "Mengandung variabel dinamis ({{...}}) atau placeholder yang belum diisi (mis. [isi...]).",
    );
  }
  for (const { re, label } of AI_INSTRUCTION_PATTERNS) {
    if (re.test(content)) {
      blockedReasons.push(`Teks ${label}.`);
      break;
    }
  }

  if (blockedReasons.length > 0) {
    return {
      level: "blocked",
      canEnable: false,
      reasons: blockedReasons,
      summary: blockedReasons[0],
    };
  }

  // 2. Soft warnings (tetap boleh aktif bila admin yakin)
  if (content.length > DIRECT_REPLY_RECOMMENDED_MAX_CHARS) {
    warningReasons.push(
      `Isi cukup panjang (${content.length} karakter). Pastikan tetap nyaman dibaca dalam 1 bubble chat.`,
    );
  }
  if (CONDITIONAL_PATTERNS.some((re) => re.test(combined))) {
    warningReasons.push(
      "Mengandung informasi kondisional/berubah (promo, stok, cicilan, atau perbandingan) yang biasanya lebih aman dirangkum AI.",
    );
  }
  if (
    typeof input.existingTotalEntries === "number" &&
    typeof input.existingDirectReplyCount === "number" &&
    input.existingTotalEntries >= DIRECT_REPLY_HIGH_RATIO_MIN_ENTRIES
  ) {
    const projectedCount =
      input.existingDirectReplyCount + (input.currentlyEnabled ? 0 : 1);
    const ratio = projectedCount / input.existingTotalEntries;
    if (ratio > DIRECT_REPLY_HIGH_RATIO_WARN) {
      warningReasons.push(
        `${Math.round(ratio * 100)}% FAQ sudah memakai Jawab Instan. Pastikan hanya untuk jawaban pasti & statis.`,
      );
    }
  }

  const hasFactualSignal = FACTUAL_STATIC_SIGNALS.some((re) => re.test(combined));
  const hasSamples = Boolean(input.sampleQuestions && input.sampleQuestions.trim().length >= 3);

  if (warningReasons.length > 0) {
    return {
      level: "warning",
      canEnable: true,
      reasons: warningReasons,
      summary: warningReasons[0],
    };
  }

  // 3. Recommended (faktual, ringkas, statis)
  if (hasFactualSignal && content.length <= DIRECT_REPLY_RECOMMENDED_MAX_CHARS) {
    const extra = hasSamples
      ? "Siap dipakai dengan variasi pertanyaan."
      : "Tambahkan 2–3 variasi pertanyaan agar akurasi makin tinggi.";
    return {
      level: "recommended",
      canEnable: true,
      reasons: [
        `Jawaban ringkas (${content.length} karakter) & faktual statis (cocok dikirim langsung tanpa kredit AI). ${extra}`,
      ],
      summary: "Cocok untuk Jawab Instan (0 Kredit AI).",
    };
  }

  return {
    level: "warning",
    canEnable: true,
    reasons: [
      "Belum terdeteksi sebagai FAQ faktual statis (alamat/jam/rekening/link/kontak). Pastikan jawaban aman dikirim apa adanya.",
    ],
    summary: "Opsional — pastikan jawaban selalu sama untuk semua pelanggan.",
  };
}
