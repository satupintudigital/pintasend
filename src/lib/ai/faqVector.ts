// ─── FAQ Vector Helpers (Int8 symmetric quantization + Base64 + hash) ───────
// Hemat ukuran 4x (768 float32 = 3072 B -> 768 int8 = 768 B + 4 B scale).
// Berjalan murni di Web Crypto / TypedArray agar kompatibel Cloudflare Workers & Node.

export const FAQ_EMBEDDING_MODEL =
  process.env.FAQ_EMBEDDING_MODEL || "gemini-embedding-2";
export const FAQ_EMBEDDING_DIMS = 768;

export interface QuantizedVector {
  int8: Int8Array;
  scale: number;
}

/** Kuantisasi simetris Float -> Int8 per-vektor (mengurangi ukuran 4x). */
export function quantizeInt8(vec: ArrayLike<number>): QuantizedVector {
  const len = vec.length;
  let maxAbs = 0;
  for (let i = 0; i < len; i++) {
    const v = Number(vec[i]);
    if (!Number.isFinite(v)) continue;
    const abs = Math.abs(v);
    if (abs > maxAbs) maxAbs = abs;
  }
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const int8 = new Int8Array(len);
  for (let i = 0; i < len; i++) {
    const v = Number(vec[i]);
    const scaled = Number.isFinite(v) ? Math.round(v / scale) : 0;
    int8[i] = Math.max(-127, Math.min(127, scaled));
  }
  return { int8, scale };
}

/** Dekuantisasi Int8 -> Float32Array. */
export function dequantizeInt8(int8: Int8Array, scale: number): Float32Array {
  const out = new Float32Array(int8.length);
  const s = Number.isFinite(scale) ? scale : 1;
  for (let i = 0; i < int8.length; i++) {
    out[i] = int8[i] * s;
  }
  return out;
}

/** Encode Int8Array ke Base64 aman di Workers & Node. */
export function packInt8Base64(int8: Int8Array): string {
  const bytes = new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** Decode Base64 ke Int8Array. */
export function unpackInt8Base64(b64: string): Int8Array {
  if (!b64) return new Int8Array(0);
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(b64, "base64");
    const copy = new Uint8Array(buf.byteLength);
    copy.set(buf);
    return new Int8Array(copy.buffer);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int8Array(bytes.buffer);
}

/** Konversi Uint8Array/ArrayBuffer/BLOB D1 ke Int8Array aman. */
export function blobToInt8Array(raw: unknown): Int8Array {
  if (!raw) return new Int8Array(0);
  if (raw instanceof Int8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Int8Array(raw.slice(0));
  if (ArrayBuffer.isView(raw)) {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    return new Int8Array(copy.buffer);
  }
  if (Array.isArray(raw)) {
    return new Int8Array(raw.map((n) => Number(n) || 0));
  }
  return new Int8Array(0);
}

/** Konversi Int8Array ke Uint8Array untuk disimpan sebagai BLOB di D1. */
export function int8ToBlobBytes(int8: Int8Array): Uint8Array {
  const out = new Uint8Array(int8.byteLength);
  out.set(new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength));
  return out;
}

/** Normalisasi teks pertanyaan untuk exact-match Layer 0A & hash perbandingan. */
export function normalizeFaqQuery(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parse kolom sampleQuestions (dipisahkan baris baru) menjadi daftar bersih. */
export function parseSampleQuestions(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 2)
    .slice(0, 10);
}

/** Bangun teks embedding kaya konteks (judul + kategori + variasi tanya + isi). */
export function buildEmbedTextForEntry(entry: {
  title: string;
  category?: string;
  keywords?: string;
  sampleQuestions?: string;
  content: string;
}): string {
  const parts: string[] = [`Judul: ${entry.title.trim()}`];
  if (entry.category?.trim()) parts.push(`Kategori: ${entry.category.trim()}`);
  if (entry.keywords?.trim()) parts.push(`Kata kunci: ${entry.keywords.trim()}`);
  const samples = parseSampleQuestions(entry.sampleQuestions);
  if (samples.length > 0) {
    parts.push(`Variasi pertanyaan:\n${samples.map((s) => `- ${s}`).join("\n")}`);
  }
  parts.push(`Jawaban:\n${entry.content.trim().slice(0, 4000)}`);
  return parts.join("\n");
}

/** Hash deterministik SHA-256 (hex) untuk skip re-embedding bila teks tidak berubah. */
export async function computeKbContentHash(embedText: string, model: string): Promise<string> {
  const payload = `${model}\n${embedText}`;
  const data = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Cosine similarity langsung antara query Float32 dan vektor Int8 terkuantisasi. */
export function cosineFloatVsInt8(
  queryVec: ArrayLike<number>,
  itemVec: Int8Array,
): number {
  const len = queryVec.length;
  if (len === 0 || len !== itemVec.length) return 0;
  // Skala positif konstan cancel-out di cosine similarity!
  let dot = 0;
  let normQ = 0;
  let normI = 0;
  for (let i = 0; i < len; i++) {
    const q = Number(queryVec[i]);
    const iv = itemVec[i];
    dot += q * iv;
    normQ += q * q;
    normI += iv * iv;
  }
  if (normQ === 0 || normI === 0) return 0;
  return dot / (Math.sqrt(normQ) * Math.sqrt(normI));
}
