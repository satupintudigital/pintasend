// ─── Entity / Number / Intent Guard untuk FAQ Instan 0 Kredit ───────────────
// Mencegah false-positive saat dua FAQ berpola kalimat mirip namun berbeda
// entitas kunci (contoh: "UKT Teknik Informatika" vs "UKT Agribisnis",
// "Gelombang 1" vs "Gelombang 2", atau "Pasal 999").
// Pure function — 0 I/O, mudah di-unit-test.

export interface GuardCandidate {
  id: string;
  title: string;
  category: string;
  keywords: string;
  sampleQuestions?: string;
  content: string;
  score: number;
}

export interface GuardResult {
  allowed: boolean;
  reason: string | null;
}

const COMPOUND_MAX_CHARS = 220;
const KEYWORD_CONFLICT_MIN_TOP2_SCORE = 0.78;

const ACTION_OR_PERSONAL_PATTERNS: RegExp[] = [
  /\b(status saya|cek status|sudah bayar|belum masuk|sudah transfer|belum diterima)\b/i,
  /\b(refund|komplain|batal|batalkan|cicilan|revisi|keberatan|ajukan keringanan)\b/i,
  /\b(kenapa punya saya|akun saya|nim saya|pesanan saya|invoice saya|tagihan saya)\b/i,
  /\b(bandingkan|perbedaan antara|mana yang lebih|rekomendasi untuk saya)\b/i,
];

const STOP_WORDS = new Set([
  "dan", "atau", "yang", "untuk", "dengan", "dari", "pada", "apa", "siapa", "kapan",
  "dimana", "mana", "bagaimana", "berapa", "bisa", "cara", "info", "informasi",
  "apakah", "tentang", "biaya", "jadwal", "syarat", "daftar", "kampus", "umum",
  "layanan", "pembayaran", "bayar", "faq", "tanya", "mohon", "tolong", "kak", "min",
]);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d)[oO]\b/g, "$10")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractScopedEntities(text: string): string[] {
  const norm = normalizeText(text);
  const found = new Set<string>();
  const patterns = [
    /\bpasal\s+(\d+[a-z]?)\b/g,
    /\bgelombang\s+(\d+)\b/g,
    /\btahap\s+(\d+)\b/g,
    /\bsemester\s+(\d+)\b/g,
    /\bkelas\s+([a-z0-9]+)\b/g,
    /\b(20\d{2})\b/g,
    /\b(s1|s2|s3|d3|d4)\b/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(norm)) !== null) {
      if (re.source.includes("pasal")) found.add(`pasal ${m[1]}`);
      else if (re.source.includes("gelombang")) found.add(`gelombang ${m[1]}`);
      else if (re.source.includes("tahap")) found.add(`tahap ${m[1]}`);
      else if (re.source.includes("semester")) found.add(`semester ${m[1]}`);
      else if (re.source.includes("kelas")) found.add(`kelas ${m[1]}`);
      else found.add(m[1]);
    }
  }
  return Array.from(found);
}

function extractSignificantTokens(text: string): Set<string> {
  const norm = normalizeText(text);
  const tokens = new Set<string>();
  for (const tok of norm.split(" ")) {
    if (tok.length >= 3 && !STOP_WORDS.has(tok) && !/^\d+$/.test(tok)) {
      tokens.add(tok);
    }
  }
  return tokens;
}

/**
 * Validasi apakah query aman dijawab langsung (verbatim 0 kredit) oleh `top1`.
 * Bila gagal, caller wajib turun ke Semantic RAG + LLM (bukan mengirim FAQ salah).
 */
export function checkDirectReplyGuards(
  query: string,
  top1: GuardCandidate,
  top2?: GuardCandidate | null,
): GuardResult {
  const trimmed = query.trim();
  if (!trimmed) return { allowed: false, reason: "empty_query" };

  // 1. Compound / pertanyaan majemuk
  const questionMarks = (trimmed.match(/\?/g) ?? []).length;
  if (trimmed.length > COMPOUND_MAX_CHARS || questionMarks >= 2) {
    return { allowed: false, reason: "compound_question" };
  }

  // 2. Pesan personal / komplain / aksi / perbandingan
  for (const re of ACTION_OR_PERSONAL_PATTERNS) {
    if (re.test(trimmed)) {
      return { allowed: false, reason: "action_or_personal_intent" };
    }
  }

  // 3. Entity / Number Guard (Pasal, Gelombang, Tahap, Semester, Tahun, Jenjang)
  const qEntities = extractScopedEntities(trimmed);
  if (qEntities.length > 0) {
    const candidateBlob = normalizeText(
      `${top1.title} ${top1.keywords} ${top1.sampleQuestions ?? ""} ${top1.content}`,
    );
    for (const ent of qEntities) {
      if (!candidateBlob.includes(ent)) {
        return { allowed: false, reason: `entity_mismatch:${ent}` };
      }
    }
  }

  // 4. Distinguishing Keyword Guard terhadap kandidat ke-2
  if (top2 && top2.score >= KEYWORD_CONFLICT_MIN_TOP2_SCORE) {
    const qTokens = extractSignificantTokens(trimmed);
    const t1Tokens = extractSignificantTokens(`${top1.title} ${top1.keywords}`);
    const t2Tokens = extractSignificantTokens(`${top2.title} ${top2.keywords}`);

    for (const tok of t2Tokens) {
      if (!t1Tokens.has(tok) && qTokens.has(tok)) {
        return { allowed: false, reason: `keyword_conflict_top2:${tok}` };
      }
    }
  }

  return { allowed: true, reason: null };
}
