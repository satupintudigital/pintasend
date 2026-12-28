# Phase 2: OCR Vision 3-Stage Pipeline & Setup Wizard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` (recommended) or `executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and wire the 3-stage OCR Vision pipeline (`gemini-embedding-2` → `gemini-3.5-flash-lite` `minimal` → selective `gemini-4-helium` `minimal` with `503` fallback), per-tenant `OcrTenantConfig`, 90-day `OcrFingerprint` duplicate detection, D1 `OcrRetryJob`, `PINTSEND_MEDIA` binary storage wrapper, WA/Livechat integrations, and the 5-step `/ocr` Setup Wizard.

**Architecture:** Modular acyclic library under `src/lib/ocr/*` reusing existing PintaSend infrastructure (`src/lib/r2.ts`, `src/lib/storage.ts`, `src/lib/ai/providers/registry.ts`, `src/lib/ai/gemini.ts`, `src/lib/ai/autoResponder.ts`, `src/lib/workSignal.ts`, `src/lib/d1Chat.ts`). Single pipeline engine (`runOcrPipeline`) serves both WhatsApp Gateway webhook and Livechat; retry jobs live in D1 (`OcrRetryJob`) and ride the existing `work:ai-retry` cron worker.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Vitest, Neon PostgreSQL, Cloudflare D1, Cloudflare KV, Cloudflare R2 (`PINTSEND_MEDIA`), Google Gemini REST API (`generateContent` multimodal + `embedContent`), Phosphor Icons.

## Global Constraints

- Active object storage is Cloudflare R2 `PINTSEND_MEDIA` via `src/lib/r2.ts` + `src/lib/storage.ts` (`source: "ocr"`). Do not call R2 directly outside `src/lib/ocr/storage.ts`.
- Raster allowlist only: `image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/heic`, `image/heif`; reject SVG, PDF, HTML, and mimetype mismatches.
- Max image size: `5 * 1024 * 1024` bytes (5 MB). Streaming byte reader must abort once exceeded.
- Gemini defaults: `OCR_MODEL_BASIC = "gemini-3.5-flash-lite"`, `OCR_MODEL_STANDARD = "gemini-4-helium"`, `OCR_MODEL_ESCALATION = "gemini-4-helium"`, `OCR_MODEL_EMBEDDING = "gemini-embedding-2"`, `OCR_EMBEDDING_DIMS = 768`, `thinkingConfig: { thinkingLevel: "minimal" }`, `maxOutputTokens: 512`.
- Default thresholds: `minDocSimilarity = 0.35`, `dupEmbeddingThreshold = 0.995`, `minConfidence = 0.8`.
- Retention window: `90` days for `OcrFingerprint` and `MediaAsset (source = "ocr")`.
- On retryable Stage 2 failure (`408/429/500/502/503/504`) with `r2Key` present and `!isRetry`, **keep** the reserved quota slot and enqueue `OcrRetryJob` (delay `5` min, max `2` retries). Call `releaseOcrSlot` only on terminal failure or cancellation.
- Never trust `tenantId` from request query/body in tenant endpoints; always read `session.user.tenantId`.
- Never run `git add .`; always stage only task-specific files. Use PowerShell `;` syntax (not `&&`/`||`).

---

## File Map

| Task | Create | Modify |
|---|---|---|
| 1 | `src/lib/ocr/presets.ts`, `src/lib/ocr/presets.test.ts`, `src/lib/ocr/mediaGuard.ts`, `src/lib/ocr/mediaGuard.test.ts` | `src/lib/ai/modelAliases.ts`, `src/lib/ai/inputGuard.ts`, `src/lib/ocr/gate.ts`, `src/lib/ocr/gate.test.ts` |
| 2 | `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql`, `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` | `prisma/schema.prisma`, `prisma/d1-chat-schema.sql` |
| 3 | `src/lib/ocr/geminiVision.ts`, `src/lib/ocr/geminiVision.test.ts`, `src/lib/ocr/storage.ts`, `src/lib/ocr/storage.test.ts` | — |
| 4 | `src/lib/ocr/config.ts`, `src/lib/ocr/config.test.ts` | — |
| 5 | `src/lib/ocr/fingerprint.ts`, `src/lib/ocr/fingerprint.test.ts` | `src/lib/storage.ts` |
| 6 | `src/lib/ocr/retryQueue.ts`, `src/lib/ocr/retryQueue.test.ts` | — |
| 7 | `src/lib/ocr/pipeline.ts`, `src/lib/ocr/pipeline.test.ts` | — |
| 8 | `src/app/api/internal/ocr-retry/process/route.ts`, `src/app/api/internal/ocr-retry/process/route.test.ts` | `src/app/api/bot/ocr-status/route.ts`, `src/app/api/bot/ocr-status/route.test.ts`, `src/app/api/internal/ai-retry/process/route.ts`, `src/app/api/webhooks/gateway/route.ts`, `src/app/api/webhooks/gateway/route.test.ts`, `src/app/api/public/livechat/messages/route.ts`, `src/app/api/public/livechat/messages/route.test.ts` |
| 9 | `src/app/api/ocr/config/route.ts`, `src/app/api/ocr/config/route.test.ts`, `src/app/api/ocr/config/generate-prompt/route.ts`, `src/app/api/ocr/config/generate-prompt/route.test.ts`, `src/app/api/ocr/config/test/route.ts`, `src/app/api/ocr/config/test/route.test.ts`, `src/app/api/ocr/records/route.ts`, `src/app/api/ocr/records/route.test.ts`, `src/app/api/ocr/records/[id]/media/route.ts`, `src/app/api/ocr/records/[id]/media/route.test.ts` | — |
| 10 | `src/components/ocr/OcrSetupWizard.tsx`, `src/components/ocr/OcrRecordsTable.tsx`, `src/app/(app)/ocr/page.tsx` | `src/components/dashboard/SidebarNav.tsx` |

---

### Task 1: Presets, Media Guard, Constants & Phase 1 Gate Hardening

**Files:**
- Create: `src/lib/ocr/presets.ts`, `src/lib/ocr/presets.test.ts`
- Create: `src/lib/ocr/mediaGuard.ts`, `src/lib/ocr/mediaGuard.test.ts`
- Modify: `src/lib/ai/modelAliases.ts` (`AI_FEATURES`)
- Modify: `src/lib/ai/inputGuard.ts` (OCR message constants)
- Modify: `src/lib/ocr/gate.ts`, `src/lib/ocr/gate.test.ts`

**Interfaces:**
- Produces from `src/lib/ocr/presets.ts`:
  - `OCR_BUSINESS_PRESETS` (`["kampus_ukt", "toko_transfer", "klinik_resep", "dokumen_umum", "custom"] as const`)
  - `OcrBusinessPreset`, `OCR_REPLY_MODES`, `OcrReplyMode`, `OCR_FIELD_TYPES`, `OcrFieldType`
  - `OcrFieldDef`, `OcrEscalationRules`, `OcrReplyTemplates`, `OcrPresetDefinition`
  - `OCR_PRESET_MAP: Record<Exclude<OcrBusinessPreset, "custom">, OcrPresetDefinition>`
  - `listOcrPresets(): OcrPresetDefinition[]`
  - `getOcrPreset(key: OcrBusinessPreset): OcrPresetDefinition`
- Produces from `src/lib/ocr/mediaGuard.ts`:
  - `ALLOWED_OCR_MIMETYPES: ReadonlySet<string>`
  - `MAX_OCR_IMAGE_BYTES = 5 * 1024 * 1024`
  - `isAllowedOcrMimetype(mimetype: string | null | undefined): boolean`
  - `detectImageMimeFromBytes(bytes: Uint8Array): string | null`
  - `isSafeExternalImageUrl(rawUrl: string): boolean`
  - `readResponseBytesLimited(res: Response, maxBytes?: number): Promise<Uint8Array>`
  - `fetchSafeExternalImage(rawUrl: string, opts?: { timeoutMs?: number; maxBytes?: number; fetchImpl?: typeof fetch }): Promise<{ bytes: Uint8Array; contentType: string }>`
- Produces from `src/lib/ai/inputGuard.ts`:
  - `OCR_NOT_CONFIGURED_MESSAGE`, `OCR_RETRY_ENQUEUED_MESSAGE`, `LIVECHAT_OCR_NOT_CONFIGURED_ERROR`
- Produces from `src/lib/ocr/gate.ts` (updated):
  - `isOcrImageMedia` enforces `ALLOWED_OCR_MIMETYPES` whenever `mimetype` is non-empty (rejects `image/svg+xml`, `application/pdf`, etc. even when `type === "image"`)
  - `resolveGateContext` clamps `autoReplyUsedToday` with `Math.max(0, ...)`
  - `reserveOcrSlot` reads actual `used` from `OcrQuotaCounter` on conflict denial (fallback `effectiveMax`)

- [ ] **Step 1: Write failing tests (`presets.test.ts`, `mediaGuard.test.ts`, and new cases in `gate.test.ts`)**

Create `src/lib/ocr/presets.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { getOcrPreset, listOcrPresets, OCR_BUSINESS_PRESETS } from "./presets";

describe("ocr presets", () => {
  it("exposes all built-in business presets with valid field keys and reply templates", () => {
    const presets = listOcrPresets();
    expect(presets.map((p) => p.key)).toEqual([
      "kampus_ukt",
      "toko_transfer",
      "klinik_resep",
      "dokumen_umum",
    ]);
    for (const p of presets) {
      expect(p.fields.length).toBeGreaterThan(0);
      expect(p.fields.length).toBeLessThanOrEqual(15);
      const keys = new Set(p.fields.map((f) => f.key));
      expect(keys.size).toBe(p.fields.length);
      if (p.referenceFieldKey) expect(keys.has(p.referenceFieldKey)).toBe(true);
      expect(p.replyTemplates.valid.length).toBeGreaterThan(0);
      expect(p.replyTemplates.needsReview.length).toBeGreaterThan(0);
      expect(p.replyTemplates.duplicate.length).toBeGreaterThan(0);
      expect(p.replyTemplates.nonDocument.length).toBeGreaterThan(0);
      expect(p.replyTemplates.failed.length).toBeGreaterThan(0);
    }
  });

  it("falls back to dokumen_umum for custom preset", () => {
    expect(OCR_BUSINESS_PRESETS).toContain("custom");
    expect(getOcrPreset("custom").key).toBe("dokumen_umum");
  });
});
```

Create `src/lib/ocr/mediaGuard.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import {
  detectImageMimeFromBytes,
  fetchSafeExternalImage,
  isAllowedOcrMimetype,
  isSafeExternalImageUrl,
  MAX_OCR_IMAGE_BYTES,
} from "./mediaGuard";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const HEIC_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const SVG_BYTES = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

describe("mediaGuard", () => {
  it("allows only raster image mimetypes", () => {
    expect(isAllowedOcrMimetype("image/jpeg")).toBe(true);
    expect(isAllowedOcrMimetype("image/png; charset=binary")).toBe(true);
    expect(isAllowedOcrMimetype("image/webp")).toBe(true);
    expect(isAllowedOcrMimetype("image/heic")).toBe(true);
    expect(isAllowedOcrMimetype("image/svg+xml")).toBe(false);
    expect(isAllowedOcrMimetype("application/pdf")).toBe(false);
    expect(isAllowedOcrMimetype("text/html")).toBe(false);
  });

  it("detects magic bytes accurately and rejects PDF/SVG", () => {
    expect(detectImageMimeFromBytes(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectImageMimeFromBytes(PNG_BYTES)).toBe("image/png");
    expect(detectImageMimeFromBytes(WEBP_BYTES)).toBe("image/webp");
    expect(detectImageMimeFromBytes(HEIC_BYTES)).toBe("image/heic");
    expect(detectImageMimeFromBytes(PDF_BYTES)).toBeNull();
    expect(detectImageMimeFromBytes(SVG_BYTES)).toBeNull();
  });

  it("blocks unsafe SSRF URLs", () => {
    expect(isSafeExternalImageUrl("https://cdn.example.com/bukti.jpg")).toBe(true);
    expect(isSafeExternalImageUrl("http://cdn.example.com/bukti.jpg")).toBe(false);
    expect(isSafeExternalImageUrl("https://localhost/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://127.0.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://10.0.0.5/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://192.168.1.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://172.16.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafeExternalImageUrl("https://metadata.google.internal/a")).toBe(false);
    expect(isSafeExternalImageUrl("https://[::1]/a.png")).toBe(false);
  });

  it("rejects spoofed content-type or oversized response", async () => {
    const fetchPdf = vi.fn(async () => new Response(PDF_BYTES, { headers: { "content-type": "image/jpeg" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/x.jpg", { fetchImpl: fetchPdf }))
      .rejects.toThrow("unsupported_media");

    const fetchSvg = vi.fn(async () => new Response(SVG_BYTES, { headers: { "content-type": "image/svg+xml" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/x.svg", { fetchImpl: fetchSvg }))
      .rejects.toThrow("unsupported_media");

    const fetchHuge = vi.fn(async () => new Response(new Uint8Array(MAX_OCR_IMAGE_BYTES + 10), { headers: { "content-type": "image/png" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/big.png", { fetchImpl: fetchHuge }))
      .rejects.toThrow("image_too_large");

    const fetchOk = vi.fn(async () => new Response(PNG_BYTES, { headers: { "content-type": "image/png" } }));
    const res = await fetchSafeExternalImage("https://cdn.example.com/ok.png", { fetchImpl: fetchOk });
    expect(res.contentType).toBe("image/png");
    expect(res.bytes.byteLength).toBe(PNG_BYTES.byteLength);
    expect(fetchOk).toHaveBeenCalledWith("https://cdn.example.com/ok.png", expect.objectContaining({ redirect: "error" }));
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/presets.test.ts src/lib/ocr/mediaGuard.test.ts`
Expected: FAIL (`Cannot find module './presets'` / `'./mediaGuard'`).

- [ ] **Step 3: Implement `presets.ts`, `mediaGuard.ts`, update `modelAliases.ts`, `inputGuard.ts`, and `gate.ts`**

Create `src/lib/ocr/presets.ts`:
```ts
export const OCR_BUSINESS_PRESETS = [
  "kampus_ukt",
  "toko_transfer",
  "klinik_resep",
  "dokumen_umum",
  "custom",
] as const;
export type OcrBusinessPreset = (typeof OCR_BUSINESS_PRESETS)[number];

export const OCR_REPLY_MODES = ["hybrid", "template", "silent_internal"] as const;
export type OcrReplyMode = (typeof OCR_REPLY_MODES)[number];

export const OCR_FIELD_TYPES = ["string", "number", "date", "boolean", "enum"] as const;
export type OcrFieldType = (typeof OCR_FIELD_TYPES)[number];

export interface OcrFieldDef {
  key: string;
  label: string;
  type: OcrFieldType;
  required: boolean;
  description: string;
  options?: string[];
}

export interface OcrEscalationRules {
  escalateOnMissingRequired: boolean;
  escalateOnLowConfidence: boolean;
  minConfidence: number;
  escalateOnNoteKeywords: string[];
  numericCheck?: {
    field: string;
    expectedMin?: number | null;
    expectedMax?: number | null;
  } | null;
}

export interface OcrReplyTemplates {
  valid: string;
  needsReview: string;
  duplicate: string;
  nonDocument: string;
  failed: string;
}

export interface OcrPresetDefinition {
  key: Exclude<OcrBusinessPreset, "custom">;
  name: string;
  description: string;
  purpose: string;
  systemPrompt: string;
  fields: OcrFieldDef[];
  referenceFieldKey: string | null;
  escalationRules: OcrEscalationRules;
  replyTemplates: OcrReplyTemplates;
}

export const OCR_PRESET_MAP: Record<Exclude<OcrBusinessPreset, "custom">, OcrPresetDefinition> = {
  kampus_ukt: {
    key: "kampus_ukt",
    name: "Kampus (Bukti Bayar UKT / PMB)",
    description: "Verifikasi otomatis bukti transfer pembayaran UKT, pendaftaran PMB, atau biaya akademik.",
    purpose: "Memverifikasi bukti transfer pembayaran mahasiswa (bank, nominal, tanggal, no. referensi, NIM/nama, status lunas vs cicilan).",
    systemPrompt:
      "Anda adalah asisten verifikasi bukti pembayaran kampus. Periksa apakah gambar adalah bukti transfer atau kuitansi pembayaran resmi. Ekstrak seluruh field secara teliti tanpa mengarang angka. Jika ada catatan cicilan, nominal tidak terbaca, resi terpotong, atau status masih pending, tuliskan pada anomalies dan note.",
    fields: [
      { key: "status_pembayaran", label: "Status Pembayaran", type: "enum", required: true, description: "Status transaksi pada bukti bayar.", options: ["berhasil", "pending", "gagal", "tidak_jelas"] },
      { key: "nama_bank", label: "Bank / Kanal", type: "string", required: true, description: "Nama bank atau e-wallet pengirim." },
      { key: "nominal", label: "Nominal (Rp)", type: "number", required: true, description: "Jumlah uang dibayarkan dalam angka tanpa titik/koma." },
      { key: "tanggal_bayar", label: "Tanggal Bayar", type: "date", required: true, description: "Tanggal transaksi format YYYY-MM-DD." },
      { key: "no_referensi", label: "No. Referensi / TRX", type: "string", required: true, description: "Nomor referensi unik transaksi untuk deteksi duplikat." },
      { key: "nama_pengirim", label: "Nama Pengirim / Mahasiswa", type: "string", required: false, description: "Nama pengirim atau mahasiswa jika tertera." },
      { key: "nim", label: "NIM / No. Daftar", type: "string", required: false, description: "Nomor induk mahasiswa atau kode pendaftaran jika ada." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["cicilan", "kurang", "pending", "batal", "refund", "gagal", "edit", "sample"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, bukti pembayaran Anda sudah kami terima dan lolos pengecekan awal (Ref: {{reference}}). Tim keuangan akan segera memprosesnya.",
      needsReview: "Terima kasih, bukti pembayaran Anda sudah kami terima namun memerlukan pengecekan tambahan oleh tim kami ({{note}}). Mohon tunggu konfirmasi operator.",
      duplicate: "Mohon maaf, bukti pembayaran ini terdeteksi serupa dengan dokumen yang pernah dikirim sebelumnya (Ref: {{reference}}). Silakan hubungi operator bila ini transaksi berbeda.",
      nonDocument: "Gambar yang Anda kirim belum terdeteksi sebagai bukti pembayaran resmi. Mohon kirimkan foto/tangkapan layar bukti transfer yang jelas.",
      failed: "Maaf, sistem sedang mengalami kendala membaca gambar Anda. Silakan ketik *Hubungi Operator* agar tim kami membantu secara manual.",
    },
  },
  toko_transfer: {
    key: "toko_transfer",
    name: "Toko Online (Bukti Transfer & Invoice)",
    description: "Validasi bukti transfer pesanan pelanggan atau resi pembayaran COD/VA.",
    purpose: "Mengekstrak data bukti transfer pembelian (status, bank, nominal, tanggal, no. referensi, nama pengirim).",
    systemPrompt:
      "Anda adalah asisten verifikasi bukti transfer toko online. Pastikan gambar merupakan bukti transfer atau struk pembayaran. Ekstrak angka nominal secara akurat tanpa menebak. Laporkan ke anomalies jika nominal buram, terpotong, atau status belum berhasil.",
    fields: [
      { key: "status_pembayaran", label: "Status Transaksi", type: "enum", required: true, description: "Status transaksi.", options: ["berhasil", "pending", "gagal", "tidak_jelas"] },
      { key: "nama_bank", label: "Bank / E-Wallet", type: "string", required: true, description: "Nama bank atau aplikasi pembayaran." },
      { key: "nominal", label: "Nominal (Rp)", type: "number", required: true, description: "Jumlah transfer dalam angka bulat." },
      { key: "tanggal_transfer", label: "Tanggal Transfer", type: "date", required: true, description: "Tanggal transaksi YYYY-MM-DD." },
      { key: "no_referensi", label: "No. Referensi", type: "string", required: false, description: "Nomor referensi/RRN transaksi." },
      { key: "nama_pengirim", label: "Nama Pengirim", type: "string", required: false, description: "Nama pemilik rekening pengirim." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["pending", "kurang", "dp", "dp dulu", "gagal", "batal", "cod"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih Kak, bukti transfer sudah kami terima dan terbaca jelas (Ref: {{reference}}). Pesanan segera kami verifikasi ya.",
      needsReview: "Terima kasih Kak, bukti transfer sudah kami terima dan akan dicek manual oleh admin kami ({{note}}).",
      duplicate: "Kak, bukti transfer ini terdeteksi sudah pernah dikirim sebelumnya (Ref: {{reference}}). Mohon pastikan tidak mengirim resi ganda ya.",
      nonDocument: "Maaf Kak, gambar tersebut belum terbaca sebagai bukti transfer. Mohon kirim foto/screenshot bukti bayar yang jelas.",
      failed: "Maaf Kak, sistem gagal membaca gambar saat ini. Silakan ketik *Hubungi Operator* untuk pengecekan manual.",
    },
  },
  klinik_resep: {
    key: "klinik_resep",
    name: "Klinik / Asuransi (Kwitansi & Resep)",
    description: "Ekstraksi informasi kwitansi berobat, klaim asuransi, atau resep dokter.",
    purpose: "Membaca kwitansi klinik/rumah sakit atau dokumen resep (nomor dokumen, tanggal, fasilitas kesehatan, nama pasien, total biaya/catatan).",
    systemPrompt:
      "Anda adalah asisten ekstraksi dokumen layanan kesehatan/asuransi. Ekstrak metadata dokumen secara akurat tanpa memberikan diagnosis atau saran medis. Tandai ke anomalies bila tulisan tangan tidak terbaca, dokumen terpotong, atau tanggal kedaluwarsa.",
    fields: [
      { key: "jenis_dokumen", label: "Jenis Dokumen", type: "enum", required: true, description: "Kategori dokumen.", options: ["kwitansi", "resep", "surat_rujukan", "kartu_asuransi", "lainnya"] },
      { key: "no_dokumen", label: "No. Kwitansi / Dokumen", type: "string", required: false, description: "Nomor unik kwitansi atau resep." },
      { key: "tanggal", label: "Tanggal Dokumen", type: "date", required: true, description: "Tanggal dokumen YYYY-MM-DD." },
      { key: "nama_faskes", label: "Nama Klinik / RS", type: "string", required: false, description: "Nama fasilitas kesehatan." },
      { key: "nama_pasien", label: "Nama Pasien", type: "string", required: false, description: "Nama pasien jika tertera." },
      { key: "total_biaya", label: "Total Biaya (Rp)", type: "number", required: false, description: "Nominal total biaya jika ada." },
    ],
    referenceFieldKey: "no_dokumen",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["buram", "tidak terbaca", "terpotong", "coretan", "revisi"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, dokumen kesehatan Anda sudah kami terima dan dicatat (No: {{reference}}). Tim kami akan segera menindaklanjuti.",
      needsReview: "Terima kasih, dokumen Anda sudah diterima namun perlu verifikasi manual oleh petugas kami ({{note}}).",
      duplicate: "Dokumen ini terdeteksi serupa dengan yang sudah pernah dikirim sebelumnya (No: {{reference}}). Tim kami akan memeriksa lebih lanjut.",
      nonDocument: "Gambar belum terdeteksi sebagai kwitansi/resep/dokumen kesehatan. Mohon kirim foto dokumen yang jelas dan terang.",
      failed: "Maaf, sistem belum dapat membaca dokumen saat ini. Silakan ketik *Hubungi Operator* untuk bantuan petugas.",
    },
  },
  dokumen_umum: {
    key: "dokumen_umum",
    name: "Dokumen Umum",
    description: "Template fleksibel untuk membaca berbagai jenis struk, formulir, atau foto dokumen.",
    purpose: "Mengekstrak informasi inti dokumen yang dikirim pelanggan (judul/jenis, nomor referensi, tanggal, ringkasan isi).",
    systemPrompt:
      "Anda adalah asisten OCR dokumen umum. Periksa apakah gambar adalah dokumen yang jelas dan terbaca. Ekstrak field yang diminta secara objektif berdasarkan isi gambar saja, jangan mengarang informasi yang tidak tertulis.",
    fields: [
      { key: "jenis_dokumen", label: "Jenis Dokumen", type: "string", required: true, description: "Jenis dokumen yang terbaca." },
      { key: "no_referensi", label: "Nomor Dokumen / Ref", type: "string", required: false, description: "Nomor unik bila tertera." },
      { key: "tanggal", label: "Tanggal", type: "date", required: false, description: "Tanggal dokumen YYYY-MM-DD jika ada." },
      { key: "ringkasan", label: "Ringkasan Isi", type: "string", required: true, description: "Ringkasan singkat poin penting dokumen." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["buram", "terpotong", "tidak jelas", "pending", "gagal"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, dokumen Anda sudah kami terima dan terbaca (Ref: {{reference}}). Tim kami akan segera memprosesnya.",
      needsReview: "Terima kasih, dokumen Anda sudah kami terima dan diteruskan ke operator untuk pengecekan manual ({{note}}).",
      duplicate: "Dokumen ini terdeteksi serupa dengan dokumen yang pernah dikirim sebelumnya (Ref: {{reference}}).",
      nonDocument: "Gambar yang dikirim belum terbaca sebagai dokumen yang jelas. Mohon kirim ulang foto dokumen dengan pencahayaan yang cukup.",
      failed: "Maaf, sistem sedang mengalami kendala membaca gambar Anda. Silakan ketik *Hubungi Operator* untuk bantuan manual.",
    },
  },
};

export function listOcrPresets(): OcrPresetDefinition[] {
  return [
    OCR_PRESET_MAP.kampus_ukt,
    OCR_PRESET_MAP.toko_transfer,
    OCR_PRESET_MAP.klinik_resep,
    OCR_PRESET_MAP.dokumen_umum,
  ];
}

export function getOcrPreset(key: OcrBusinessPreset): OcrPresetDefinition {
  if (key === "custom") return OCR_PRESET_MAP.dokumen_umum;
  return OCR_PRESET_MAP[key] ?? OCR_PRESET_MAP.dokumen_umum;
}
```

Create `src/lib/ocr/mediaGuard.ts`:
```ts
export const ALLOWED_OCR_MIMETYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const MAX_OCR_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_FETCH_TIMEOUT_MS = 8000;

const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heis"]);

export function normalizeMimetype(mimetype: string | null | undefined): string {
  return (mimetype ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isAllowedOcrMimetype(mimetype: string | null | undefined): boolean {
  const norm = normalizeMimetype(mimetype);
  if (!norm) return false;
  return ALLOWED_OCR_MIMETYPES.has(norm);
}

export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // HEIC / HEIF: ....ftyp<brand>
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (HEIF_BRANDS.has(brand)) return "image/heic";
  }

  return null;
}

function isPrivateIpv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function isSafeExternalImageUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === "localhost" ||
      host === "metadata.google.internal" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (host.startsWith("[") && host.endsWith("]")) {
      const inner = host.slice(1, -1);
      if (
        inner === "::1" ||
        inner === "::" ||
        inner.startsWith("fc") ||
        inner.startsWith("fd") ||
        inner.startsWith("fe80:")
      ) {
        return false;
      }
    }
    if (isPrivateIpv4(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function readResponseBytesLimited(
  res: Response,
  maxBytes = MAX_OCR_IMAGE_BYTES,
): Promise<Uint8Array> {
  const declaredLen = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    throw new Error("image_too_large");
  }

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error("image_too_large");
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("image_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function fetchSafeExternalImage(
  rawUrl: string,
  opts?: { timeoutMs?: number; maxBytes?: number; fetchImpl?: typeof fetch },
): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (!isSafeExternalImageUrl(rawUrl)) {
    throw new Error("unsupported_media");
  }
  const fetchFn = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = opts?.maxBytes ?? MAX_OCR_IMAGE_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("fetch_timeout")), timeoutMs);

  try {
    const res = await fetchFn(rawUrl.trim(), {
      method: "GET",
      redirect: "error",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`media_fetch_http_${res.status}`);
    }
    const headerMime = normalizeMimetype(res.headers.get("content-type"));
    if (headerMime && headerMime !== "application/octet-stream" && !isAllowedOcrMimetype(headerMime)) {
      throw new Error("unsupported_media");
    }
    const bytes = await readResponseBytesLimited(res, maxBytes);
    const detectedMime = detectImageMimeFromBytes(bytes);
    if (!detectedMime) {
      throw new Error("unsupported_media");
    }
    return { bytes, contentType: detectedMime };
  } finally {
    clearTimeout(timer);
  }
}
```

Update `src/lib/ai/modelAliases.ts` — add `"ocr_vision"` and `"ocr_embedding"` to `AI_FEATURES`.
Update `src/lib/ai/inputGuard.ts` — export `OCR_NOT_CONFIGURED_MESSAGE`, `OCR_RETRY_ENQUEUED_MESSAGE`, `LIVECHAT_OCR_NOT_CONFIGURED_ERROR`.
Update `src/lib/ocr/gate.ts`:
- Import `isAllowedOcrMimetype, normalizeMimetype` from `./mediaGuard`.
- Change `isOcrImageMedia`:
  ```ts
  export function isOcrImageMedia(input: OcrMediaInput): boolean {
    const type = input.type?.trim().toLowerCase() ?? "";
    const mimetype = normalizeMimetype(input.mimetype);
    if (mimetype) return isAllowedOcrMimetype(mimetype);
    return type === "image";
  }
  ```
- Clamp `const safeAutoReplyUsed = Math.max(0, autoReplyUsedToday);` inside `resolveGateContext`.
- On `reserveOcrSlot` conflict denial (`!row`), query current `used` from `OcrQuotaCounter` (fallback `effectiveMax` on null/error/non-finite) so denial telemetry reflects the actual counter.
- Add matching tests in `src/lib/ocr/gate.test.ts` for `image/svg+xml`, conflicting `type: "image"` + `mimetype: "application/pdf"`, negative `autoReplyUsedToday`, and actual `used` on `reserveOcrSlot` denial.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/presets.test.ts src/lib/ocr/mediaGuard.test.ts src/lib/ocr/gate.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/presets.ts src/lib/ocr/presets.test.ts src/lib/ocr/mediaGuard.ts src/lib/ocr/mediaGuard.test.ts src/lib/ai/modelAliases.ts src/lib/ai/inputGuard.ts src/lib/ocr/gate.ts src/lib/ocr/gate.test.ts
git commit -m "feat(ocr): add presets, strict media guard, feature keys, and gate hardening"
```

---

### Task 2: Database Migrations & Schema (`OcrTenantConfig`, `OcrFingerprint`, `OcrRetryJob`)

**Files:**
- Create: `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql`
- Create: `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql`
- Modify: `prisma/schema.prisma` (add `OcrTenantConfig`, `OcrFingerprint`, and relation fields on `Tenant`)
- Modify: `prisma/d1-chat-schema.sql` (append `OcrRetryJob` table + index)

**Interfaces:**
- Neon tables: `"OcrTenantConfig"`, `"OcrFingerprint"` (exact SQL from spec §3.1 and §3.2).
- D1 Chat table: `"OcrRetryJob"` (exact SQL from spec §3.3).

- [ ] **Step 1: Create Neon & D1 migration SQL files**

Create `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql` with idempotent `CREATE TABLE IF NOT EXISTS` for `"OcrTenantConfig"` and `"OcrFingerprint"` plus the 3 indexes on `"OcrFingerprint"` (exact DDL from spec §3.1–3.2).

Create `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` with idempotent `CREATE TABLE IF NOT EXISTS "OcrRetryJob"` and `"OcrRetryJob_status_scheduled_idx"` (exact DDL from spec §3.3).

- [ ] **Step 2: Update `prisma/schema.prisma` and `prisma/d1-chat-schema.sql`**

Add Prisma models `OcrTenantConfig` and `OcrFingerprint` matching the Neon DDL column-for-column (`Bytes?` for `BYTEA`, `Float` for `REAL`, `DateTime` for `TIMESTAMPTZ`) and add `ocrConfig OcrTenantConfig?` and `ocrFingerprints OcrFingerprint[]` on `model Tenant`. Append the `OcrRetryJob` DDL to `prisma/d1-chat-schema.sql`.

- [ ] **Step 3: Validate Prisma schema**

Run: `npx prisma validate`
Expected: `The schema at prisma\schema.prisma is valid` (exit 0).

- [ ] **Step 4: Commit**

```powershell
git add prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql prisma/schema.prisma prisma/d1-chat-schema.sql
git commit -m "feat(db): add OcrTenantConfig, OcrFingerprint, and D1 OcrRetryJob schemas"
```

---

### Task 3: Gemini Vision & Embedding Client + Storage Wrapper

**Files:**
- Create: `src/lib/ocr/geminiVision.ts`, `src/lib/ocr/geminiVision.test.ts`
- Create: `src/lib/ocr/storage.ts`, `src/lib/ocr/storage.test.ts`

**Interfaces:**
- Produces from `src/lib/ocr/geminiVision.ts`:
  - `OCR_MODEL_BASIC`, `OCR_MODEL_STANDARD`, `OCR_MODEL_ESCALATION`, `OCR_MODEL_EMBEDDING`, `OCR_EMBEDDING_DIMS = 768`
  - `bytesToBase64(bytes: Uint8Array): string`
  - `floatArrayToBuffer(vec: ArrayLike<number>): Buffer`
  - `bufferToFloatArray(buf: Buffer | Uint8Array): Float32Array`
  - `cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number`
  - `callGeminiVisionJson<T>(input: GeminiVisionRequest): Promise<GeminiVisionResult<T>>`
  - `embedGeminiContent(input: GeminiEmbedRequest): Promise<GeminiEmbedResult>`
- Produces from `src/lib/ocr/storage.ts`:
  - `buildOcrStorageKey(tenantId: string, sha256: string, recordId: string, mimeType: string, now?: Date): string`
  - `putOcrBinary(input: { tenantId: string; sha256: string; recordId: string; bytes: Uint8Array; mimeType: string; conversationId?: string | null; now?: Date }): Promise<{ r2Key: string | null; skippedReason: "quota_exceeded" | "storage_error" | null }>`
  - `getOcrBinary(r2Key: string): Promise<{ data: Uint8Array; contentType: string } | null>`
  - `deleteOcrBinary(r2Key: string): Promise<void>`

- [ ] **Step 1: Write failing tests (`geminiVision.test.ts`, `storage.test.ts`)**

Test in `geminiVision.test.ts`:
- `floatArrayToBuffer` → `bufferToFloatArray` round-trip preserves values (3072 bytes for 768 floats).
- `cosineSimilarity` returns `1` for identical vectors, `0` for orthogonal or mismatched lengths / zero norm.
- `callGeminiVisionJson` sends `thinkingConfig: { thinkingLevel: "minimal" }`, `maxOutputTokens: 512`, `responseMimeType: "application/json"`, `inlineData`, parses JSON (stripping code fences), returns `usageMetadata`, and handles `503`/timeout cleanly with `ok: false, statusCode`.
- `embedGeminiContent` sends `outputDimensionality: 768` and parses `embedding.values`.

Test in `storage.test.ts`:
- `buildOcrStorageKey` produces `<tenantId>/ocr/<YYYY-MM>/<sha12>-<id>.<ext>`.
- `putOcrBinary` calls `putMediaObject` + `recordMediaAsset(..., source: "ocr")` when quota OK.
- `putOcrBinary` returns `{ r2Key: null, skippedReason: "quota_exceeded" }` when `checkStorageQuota` returns `ok: false` without calling `putMediaObject`.
- `putOcrBinary` returns `{ r2Key: null, skippedReason: "storage_error" }` when `putMediaObject` throws.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/geminiVision.test.ts src/lib/ocr/storage.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/lib/ocr/geminiVision.ts` and `src/lib/ocr/storage.ts`**

`geminiVision.ts` uses `resolveProviderApiKey("google")` from `@/lib/ai/providers/registry` and `stripJsonFences`, `isTimeoutError`, `EMPTY_USAGE`, `type LlmUsage` from `@/lib/ai/providers/types`. It never logs `apiKey` or raw response URLs containing `?key=`.

`storage.ts` wraps `putMediaObject`, `getMediaObject`, `deleteMediaObject` from `@/lib/r2`, `checkStorageQuota`, `recordMediaAsset` from `@/lib/storage`, and `inferMediaExtension` from `@/lib/inbox/mediaDownload`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/geminiVision.test.ts src/lib/ocr/storage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/geminiVision.ts src/lib/ocr/geminiVision.test.ts src/lib/ocr/storage.ts src/lib/ocr/storage.test.ts
git commit -m "feat(ocr): add Gemini Vision/Embedding client and R2 storage wrapper"
```

---

### Task 4: Tenant OCR Config, Wizard Progress & Prompt Generator

**Files:**
- Create: `src/lib/ocr/config.ts`, `src/lib/ocr/config.test.ts`

**Interfaces:**
- Produces from `src/lib/ocr/config.ts`:
  - `OCR_CONFIG_CACHE_TTL_S = 60`
  - `OCR_WIZARD_TOTAL_STEPS = 5`
  - `OcrTenantConfigRecord`
  - `OcrTenantConfigPatch`
  - `parseOcrWizardStep(value: unknown): number | null`
  - `validateOcrConfigPatch(patch: unknown): { ok: true; value: OcrTenantConfigPatch } | { ok: false; error: string }`
  - `getDefaultOcrTenantConfig(tenantId: string): OcrTenantConfigRecord`
  - `getOcrTenantConfig(tenantId: string, opts?: { includeEmbedding?: boolean }): Promise<OcrTenantConfigRecord>`
  - `saveOcrTenantConfig(tenantId: string, patch: OcrTenantConfigPatch, opts?: { computeAnchorEmbedding?: boolean }): Promise<OcrTenantConfigRecord>`
  - `invalidateOcrTenantConfig(tenantId: string): Promise<void>`
  - `buildOcrAnchorText(cfg: Pick<OcrTenantConfigRecord, "businessName" | "purpose" | "fields">): string`
  - `buildOcrPromptGeneratorPrompt(input: { businessName: string; businessPreset: OcrBusinessPreset; purpose: string; fields: OcrFieldDef[]; escalationKeywords: string[] }): string`
  - `renderOcrReplyTemplate(template: string, vars: { note?: string | null; reference?: string | null }): string`

- [ ] **Step 1: Write failing tests (`src/lib/ocr/config.test.ts`)**

Test:
- `validateOcrConfigPatch` rejects > 15 fields, invalid field key regex (`"123abc"`, `"bad key"`), duplicate field keys, empty `enum` options, invalid `referenceFieldKey`, out-of-range `minDocSimilarity` / `dupEmbeddingThreshold`, invalid `replyMode`, `systemPrompt` > 2500 chars.
- `validateOcrConfigPatch` accepts a valid Kampus UKT config patch.
- `parseOcrWizardStep` accepts integers `1..5` and rejects `0`, `6`, `2.5`, `"1"`.
- `getOcrTenantConfig` returns KV-cached config (excluding `anchorEmbedding` when not requested) and defaults to `dokumen_umum` when no DB row exists.
- `saveOcrTenantConfig` upserts Neon row, computes `anchorEmbedding` when anchor text changes or missing (tolerating embedding failure with `anchorEmbedding = null`), and invalidates KV `ocr:cfg:${tenantId}`.
- `renderOcrReplyTemplate` replaces only `{{note}}` and `{{reference}}` safely (fallback `"-"` for empty).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/config.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/ocr/config.ts`**

Use `@/lib/cache/kv` (`kvGetRaw`, `kvPutRaw`, `kvDelete`), `@/lib/db` (`queryOne`), `@/lib/ocr/presets`, and `@/lib/ocr/geminiVision` (`embedGeminiContent`, `floatArrayToBuffer`, `bufferToFloatArray`). Keep `anchorEmbedding` binary out of KV JSON cache (load directly from Neon when `includeEmbedding: true`, or store base64? Better: always load `anchorEmbedding` cleanly from Neon when `includeEmbedding: true` and cache lightweight JSON config in KV for `/api/bot/ocr-status` and `/api/ocr/config`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/config.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/config.ts src/lib/ocr/config.test.ts
git commit -m "feat(ocr): add OcrTenantConfig CRUD, KV cache, validation, and prompt builder"
```

---

### Task 5: Fingerprinting & 3-Signal Duplicate Detection

**Files:**
- Create: `src/lib/ocr/fingerprint.ts`, `src/lib/ocr/fingerprint.test.ts`
- Modify: `src/lib/storage.ts` (call `cleanupExpiredOcrFingerprints` inside `cleanupOldMedia`, best-effort)

**Interfaces:**
- Produces from `src/lib/ocr/fingerprint.ts`:
  - `OCR_RETENTION_DAYS = 90`
  - `OCR_VISUAL_SCAN_LIMIT = 3000`
  - `OcrFingerprintStatus = "valid" | "needs_review" | "duplicate" | "non_document"`
  - `OcrFingerprintRecord`
  - `computeSha256Hex(bytes: Uint8Array): Promise<string>`
  - `normalizeReferenceKey(raw: unknown): string | null`
  - `findDuplicateBySha256(tenantId: string, sha256: string, days?: number): Promise<{ id: string; createdAt: string } | null>`
  - `findDuplicateByReferenceKey(tenantId: string, referenceKey: string, days?: number): Promise<{ id: string; createdAt: string } | null>`
  - `findBestVisualMatch(tenantId: string, vec: ArrayLike<number>, threshold: number, days?: number): Promise<{ id: string | null; maxSimilarity: number; isDuplicateCandidate: boolean }>`
  - `insertOcrFingerprint(input: InsertOcrFingerprintInput): Promise<string>`
  - `listOcrFingerprints(tenantId: string, opts?: { status?: OcrFingerprintStatus; limit?: number; offset?: number }): Promise<{ rows: OcrFingerprintRecord[]; total: number }>`
  - `getOcrFingerprintById(tenantId: string, id: string): Promise<OcrFingerprintRecord | null>`
  - `cleanupExpiredOcrFingerprints(tenantId: string, olderThanDays?: number): Promise<number>`

- [ ] **Step 1: Write failing tests (`src/lib/ocr/fingerprint.test.ts`)**

Test:
- `computeSha256Hex` returns consistent 64-char lowercase hex (using Web Crypto `crypto.subtle.digest("SHA-256", ...)` so it works natively in Cloudflare Workers).
- `normalizeReferenceKey` strips spaces/punctuation, uppercases, returns `null` for empty strings, caps at 80 chars.
- `findBestVisualMatch` returns `isDuplicateCandidate: false` when cosine is `0.9908` vs threshold `0.995`, and `true` when `>= 0.995`.
- `insertOcrFingerprint` writes `embedding` buffer when present and truncates `summaryJson` to 4000 chars.
- `cleanupExpiredOcrFingerprints` executes `DELETE` with `olderThanDays` (clamped `1..365`).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/fingerprint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/ocr/fingerprint.ts` and hook cleanup in `src/lib/storage.ts`**

In `src/lib/storage.ts`'s `cleanupOldMedia`, add a best-effort call:
```ts
try {
  const { cleanupExpiredOcrFingerprints } = await import("@/lib/ocr/fingerprint");
  await cleanupExpiredOcrFingerprints(tenantId, days);
} catch {
  /* best-effort cleanup */
}
```
Note: do **not** break existing `storage.test.ts` mock expectations (guard with `try/catch`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/fingerprint.test.ts src/lib/storage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/fingerprint.ts src/lib/ocr/fingerprint.test.ts src/lib/storage.ts
git commit -m "feat(ocr): add SHA-256/referenceKey/embedding fingerprint store and 90-day cleanup"
```

---

### Task 6: D1 OCR Retry Queue (`OcrRetryJob`)

**Files:**
- Create: `src/lib/ocr/retryQueue.ts`, `src/lib/ocr/retryQueue.test.ts`

**Interfaces:**
- Produces from `src/lib/ocr/retryQueue.ts`:
  - `OCR_RETRY_DELAY_MS = 5 * 60 * 1000`
  - `OCR_MAX_RETRIES = 2`
  - `OcrRetryJobRow`, `ProcessOcrRetrySummary`
  - `enqueueOcrRetryJob(input): Promise<{ id: string; scheduledAt: string } | null>`
  - `countPendingOcrRetryJobs(): Promise<number>`
  - `processDueOcrRetryJobs(limit?: number, runner?: (job: OcrRetryJobRow) => Promise<{ handled: boolean; retryable?: boolean; error?: string }>): Promise<ProcessOcrRetrySummary>`

- [ ] **Step 1: Write failing tests (`src/lib/ocr/retryQueue.test.ts`)**

Test:
- `enqueueOcrRetryJob` inserts into D1 `"OcrRetryJob"` and calls `markWorkSignal("ai-retry", ...)`.
- `processDueOcrRetryJobs` cancels job + calls `releaseOcrSlot(tenantId, periodKey)` when conversation is already assigned/closed/handled by operator.
- `processDueOcrRetryJobs` marks `sent` when runner returns `{ handled: true }` (does NOT release slot).
- `processDueOcrRetryJobs` reschedules (`retryCount + 1`) when `{ handled: false, retryable: true }` and `retryCount + 1 < OCR_MAX_RETRIES`.
- `processDueOcrRetryJobs` marks `failed` and calls `releaseOcrSlot` when `retryCount + 1 >= OCR_MAX_RETRIES` or non-retryable error.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/retryQueue.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/ocr/retryQueue.ts`**

Mirror `src/lib/ai/retryQueue.ts` closely, using `getChatD1`, `queryChatD1`, `uuidv7`, `markWorkSignal("ai-retry", ...)`, and `releaseOcrSlot`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/retryQueue.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/retryQueue.ts src/lib/ocr/retryQueue.test.ts
git commit -m "feat(ocr): add D1 OcrRetryJob queue with slot release on cancel/terminal failure"
```

---

### Task 7: 3-Stage OCR Pipeline Orchestrator (`runOcrPipeline`)

**Files:**
- Create: `src/lib/ocr/pipeline.ts`, `src/lib/ocr/pipeline.test.ts`

**Interfaces:**
- Produces from `src/lib/ocr/pipeline.ts`:
  - `OCR_RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])`
  - `RunOcrPipelineInput`, `RunOcrPipelineResult`, `OcrDryRunInput`, `OcrDryRunResult`
  - `buildOcrExtractionPrompt(cfg: OcrTenantConfigRecord, caption?: string | null, escalationReason?: string | null): { systemInstruction: string; userPrompt: string }`
  - `evaluateOcrResult(parsed, cfg, possibleVisualDuplicate): { anomalies: string[]; shouldEscalate: boolean; isTargetDocument: boolean; confidence: number; referenceKey: string | null }`
  - `formatOcrInternalNote(params): string`
  - `runOcrPipeline(input: RunOcrPipelineInput): Promise<RunOcrPipelineResult>`
  - `runOcrDryRun(input: OcrDryRunInput): Promise<OcrDryRunResult>` (used by `/api/ocr/config/test`: runs extraction without reserving quota, without saving to S3/DB, and without inserting `OcrFingerprint`)

- [ ] **Step 1: Write failing tests (`src/lib/ocr/pipeline.test.ts`)**

Cover every branch required by Spec §9.6:
1. Gate denied → `status: "denied"`, no `reserveOcrSlot`.
2. Config inactive → `status: "not_configured"`, no `reserveOcrSlot`.
3. Invalid bytes (PDF) → `status: "unsupported_media"`, no `reserveOcrSlot`.
4. SHA-256 duplicate → `status: "duplicate"`, 0 Gemini calls.
5. `ocr_smart` + `anchorEmbedding` similarity `< 0.35` → `status: "non_document"`, 0 Vision calls, logs `ocr_embedding`.
6. `ocr_basic` calls `OCR_MODEL_BASIC`, skips embedding & escalation.
7. `ocr_standard` calls `OCR_MODEL_STANDARD`, skips embedding & escalation.
8. `ocr_smart` escalates to `OCR_MODEL_ESCALATION` on low confidence / missing required / anomaly keyword / numericCheck fail / visual duplicate `>= 0.995` / `!isTargetDocument && confidence < minConfidence`.
9. `ocr_smart` Stage 3 `503` → falls back to Stage 2 output with `fallbackUsed: true`, `status: "needs_review"`.
10. Stage 2 retryable `503` with `r2Key` and `!isRetry` → does **not** call `releaseOcrSlot`, calls `enqueueOcrRetryJob`, returns `status: "retry_enqueued"`.
11. Stage 2 non-retryable `400` or retry without `r2Key` → calls `releaseOcrSlot`, returns `status: "failed"`.
12. Reference key duplicate overrides `valid` → `status: "duplicate"`.
13. Storage soft-skip (`r2Key: null`) still succeeds normally.
14. Reply modes: `hybrid` (`shouldPassToAi: true`), `template` (`shouldPassToAi: false`), `silent_internal` (`replyText: null, shouldPassToAi: false`).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/ocr/pipeline.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/ocr/pipeline.ts`**

Follow Spec §6.2 step-by-step. Wrap `caption` using `sanitizeTextForAi` + `<USER_UNTRUSTED_TEXT>`. Record every Gemini call via `recordAiUsage` (`feature: "ocr_embedding"` / `"ocr_vision"`). Export `runOcrDryRun` sharing the exact prompt builder, evaluator, and model selector.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ocr/pipeline.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/lib/ocr/pipeline.ts src/lib/ocr/pipeline.test.ts
git commit -m "feat(ocr): implement 3-stage OCR Vision pipeline orchestrator and dry-run"
```

---

### Task 8: Channel Integrations, `ocr-status` Update & Internal Retry Route

**Files:**
- Modify: `src/app/api/bot/ocr-status/route.ts`, `src/app/api/bot/ocr-status/route.test.ts`
- Create: `src/app/api/internal/ocr-retry/process/route.ts`, `src/app/api/internal/ocr-retry/process/route.test.ts`
- Modify: `src/app/api/internal/ai-retry/process/route.ts`
- Modify: `src/app/api/webhooks/gateway/route.ts`, `src/app/api/webhooks/gateway/route.test.ts`
- Modify: `src/app/api/public/livechat/messages/route.ts`, `src/app/api/public/livechat/messages/route.test.ts`

**Interfaces:**
- `GET /api/bot/ocr-status`: returns `{ ...status, pipelineReady: true, configured: Boolean(cfg.wizardCompletedAt), isActive: cfg.isActive, wizardCompleted: Boolean(cfg.wizardCompletedAt) }` with `Cache-Control: no-store`.
- `POST /api/internal/ocr-retry/process`: same auth guard as `ai-retry/process`; drains `processDueOcrRetryJobs(20)`.
- `POST /api/internal/ai-retry/process`: also drains `processDueOcrRetryJobs(20)` and sets `hasMore: aiPending > 0 || ocrPending > 0` so existing maintenance cron drives OCR retries automatically without redeploying `workers/maintenance`.
- `gateway/route.ts`: on unassigned inbound image, invokes `runOcrPipeline`, persists `internalNote` (`insertMessageLog({ isInternalNote: true })`), runs hybrid `maybeRunAiAutoReply` if `shouldPassToAi && cfg.addons.aiChatAssistant && !conv.botPaused` (fallback to `replyText`), else sends `replyText` via `gateway.sendText`.
- `livechat/messages/route.ts`: on unassigned inbound image with valid `mediaUrl`, checks `checkOcrAccess` first (403 on denied), saves inbound message, invokes `runOcrPipeline` with `fetchSafeExternalImage(mediaUrl)`, saves `internalNote`, handles hybrid AI / template reply, and returns `{ ok: true, data: { ..., ocrStatus: result.status } }` (`201`).

- [ ] **Step 1: Write/update failing tests**

Update `ocr-status/route.test.ts` (assert `pipelineReady: true`, `configured`, `isActive`, `wizardCompleted`, `Cache-Control: no-store`).
Create `ocr-retry/process/route.test.ts` (assert 401/403 without secret/session, 200 with `x-cron-secret`).
Update `gateway/route.test.ts` & `livechat/messages/route.test.ts` for the new pipeline execution paths (`valid`, `not_configured`, `denied`, `unsupported_media`).

- [ ] **Step 2: Run targeted tests to verify failure**

Run: `npx vitest run src/app/api/bot/ocr-status/route.test.ts src/app/api/internal/ocr-retry/process/route.test.ts src/app/api/public/livechat/messages/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement all 5 route changes**

Keep edits surgical in `gateway/route.ts` and `livechat/messages/route.ts` (do not touch unrelated `session.restriction` code). Ensure all CORS error responses on Livechat preserve `headers: corsHeaders`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/app/api/bot/ocr-status/route.test.ts src/app/api/internal/ocr-retry/process/route.test.ts src/app/api/public/livechat/messages/route.test.ts src/app/api/webhooks/gateway/route.test.ts`
Expected: All new tests PASS (note the 3 pre-existing `session.restriction` failures in `gateway/route.test.ts` are out of scope).

- [ ] **Step 5: Commit**

```powershell
git add src/app/api/bot/ocr-status/route.ts src/app/api/bot/ocr-status/route.test.ts src/app/api/internal/ocr-retry/process/route.ts src/app/api/internal/ocr-retry/process/route.test.ts src/app/api/internal/ai-retry/process/route.ts src/app/api/webhooks/gateway/route.ts src/app/api/webhooks/gateway/route.test.ts src/app/api/public/livechat/messages/route.ts src/app/api/public/livechat/messages/route.test.ts
git commit -m "feat(ocr): wire OCR pipeline into WA webhook, Livechat, status API, and retry worker"
```

---

### Task 9: Tenant OCR Config, Prompt Generator, Dry-Run Test & Records API Routes

**Files:**
- Create: `src/app/api/ocr/config/route.ts` + `route.test.ts`
- Create: `src/app/api/ocr/config/generate-prompt/route.ts` + `route.test.ts`
- Create: `src/app/api/ocr/config/test/route.ts` + `route.test.ts`
- Create: `src/app/api/ocr/records/route.ts` + `route.test.ts`
- Create: `src/app/api/ocr/records/[id]/media/route.ts` + `route.test.ts`

**Interfaces:**
- Auth helper: `requireInboxPrincipal()` from `@/app/api/inbox/_access`. Mutations (`PUT /config`, `POST /generate-prompt`, `POST /test`) allow only `owner`, `tenant_admin`, `platform_admin` (`403` otherwise). Reads (`GET /config`, `GET /records`, `GET /records/[id]/media`) allow any authenticated tenant member scoped to `principal.tenantId`.
- Rate-limits via KV (`kvGetRaw` / `kvPutRaw`): `generate-prompt` max `10/jam/tenant`, `test` max `5/jam/tenant` (`429` when exceeded).
- `GET /api/ocr/records/[id]/media`: checks `row.tenantId === principal.tenantId`, returns `404` if missing or `r2Key === null`, serves binary from `getOcrBinary(row.r2Key)` with `Cache-Control: private, max-age=300` and `Content-Type` from stored record.

- [ ] **Step 1: Write failing tests for all 5 routes**

Each test verifies: `401` unauth, `403` role/IDOR where applicable, validation errors `400`, rate-limit `429` (`generate-prompt` & `test`), `404` when `r2Key` is null (`media`), and happy path `200`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/app/api/ocr/config/route.test.ts src/app/api/ocr/config/generate-prompt/route.test.ts src/app/api/ocr/config/test/route.test.ts src/app/api/ocr/records/route.test.ts src/app/api/ocr/records/[id]/media/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement all 5 API routes**

For `POST /api/ocr/config/test`, parse `multipart/form-data`, validate file size `<= MAX_OCR_IMAGE_BYTES`, validate `detectImageMimeFromBytes(bytes)` (reject non-raster `400`), parse draft config JSON with `validateOcrConfigPatch`, check `checkOcrAccess(principal.tenantId)` (`403` if tenant has no OCR entitlement), and call `runOcrDryRun`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/app/api/ocr/config/route.test.ts src/app/api/ocr/config/generate-prompt/route.test.ts src/app/api/ocr/config/test/route.test.ts src/app/api/ocr/records/route.test.ts src/app/api/ocr/records/[id]/media/route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/app/api/ocr/
git commit -m "feat(ocr): add tenant OCR config, prompt generator, dry-run test, and records APIs"
```

---

### Task 10: Dashboard `/ocr` UI (Setup Wizard 5 Langkah + Riwayat OCR + Sidebar)

**Files:**
- Create: `src/components/ocr/OcrSetupWizard.tsx`
- Create: `src/components/ocr/OcrRecordsTable.tsx`
- Create: `src/app/(app)/ocr/page.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx`

**Interfaces:**
- `OcrSetupWizard`: props `{ initialConfig, presets, tier, onActivated }` — renders 5-step wizard:
  1. Lini Bisnis & Preset
  2. Tujuan & Daftar Field (maks 15, `required`, `referenceFieldKey`, keywords anomali)
  3. System Prompt & Template Balasan (`Buat Otomatis dengan AI` button → `POST /api/ocr/config/generate-prompt`, edit prompt + 5 templates + `replyMode`)
  4. Uji Gambar Sample (`POST /api/ocr/config/test`, shows JSON preview, status, confidence, model, and dry-run badge)
  5. Aktivasi (`PUT /api/ocr/config` with `{ ...draft, isActive: true, wizardCompleted: true, wizardStep: 5 }`)
- `OcrRecordsTable`: loads `GET /api/ocr/records?status=...&limit=50`, shows status badges, tier/model, confidence, `referenceKey`, expandable extracted fields, and authenticated image preview modal via `/api/ocr/records/[id]/media`.
- `src/app/(app)/ocr/page.tsx`: fetches `/api/bot/ocr-status` + `/api/ocr/config`; renders quota banner (showing Demo 14 Hari + `2×` overflow details when `source === "demo_trial"`), locked upgrade card if `!allowed && reason === "addon_required"`, and tabs **Setup / Konfigurasi** + **Riwayat OCR** when entitled.
- `SidebarNav.tsx`: adds `{ href: "/ocr", label: "OCR Gambar", icon: Scan, area: "bot", group: "operasional" }` next to `/ai-usage` (verify `Scan` export from `@phosphor-icons/react`).

- [ ] **Step 1: Implement `OcrSetupWizard.tsx`, `OcrRecordsTable.tsx`, `src/app/(app)/ocr/page.tsx`, and update `SidebarNav.tsx`**

Follow existing Tailwind/UI conventions used in `src/components/bot/AiSetupWizard.tsx` and `src/app/(app)/ai-usage/page.tsx`. Keep components focused, Indonesian copy clear and concise, proper loading/error states, and no inline secrets.

- [ ] **Step 2: Run full typecheck & lint**

Run: `npx tsc --noEmit; npx eslint src/components/ocr src/app/\(app\)/ocr src/components/dashboard/SidebarNav.tsx src/lib/ocr src/app/api/ocr src/app/api/internal/ocr-retry`
Expected: exit 0 with zero errors.

- [ ] **Step 3: Run all OCR tests**

Run: `npx vitest run src/lib/ocr src/app/api/ocr src/app/api/bot/ocr-status src/app/api/internal/ocr-retry`
Expected: PASS.

- [ ] **Step 4: Commit**

```powershell
git add src/components/ocr/OcrSetupWizard.tsx src/components/ocr/OcrRecordsTable.tsx src/app/\(app\)/ocr/page.tsx src/components/dashboard/SidebarNav.tsx
git commit -m "feat(ocr): add /ocr 5-step setup wizard, records history UI, and sidebar link"
```

---

## Self-Review Checklist

- **Spec coverage:** §1 (goals & Fase 1 fixes → Task 1, 8), §2 (module graph & `PINTSEND_MEDIA` wrapper → Tasks 1–7), §3 (Neon + D1 + `AI_FEATURES` → Tasks 1, 2), §4 (`mediaGuard` + SSRF + `gate.ts` → Task 1), §5 (`geminiVision` → Task 3), §6 (`pipeline.ts` + dry-run + retry slot rule → Tasks 6, 7), §7 (WA, Livechat, retry route → Task 8), §8 (5-step wizard & 8 API routes → Tasks 8, 9, 10), §9 (Vitest tests → Tasks 1, 3–9).
- **Placeholder check:** Zero TBDs/TODOs. All interfaces, SQL tables, endpoints, and test scenarios are explicitly specified.
- **Type consistency:** `OcrBusinessPreset`, `OcrReplyMode`, `OcrFieldDef`, `OcrEscalationRules`, `OcrReplyTemplates`, `OcrTenantConfigRecord`, `OcrFingerprintStatus`, `RunOcrPipelineResult` match across all tasks and the spec.
- **Migration note (post-code before deploy):** Apply `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql` to Neon PostgreSQL and `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` to Cloudflare D1 chat DB (`pintasend-chat` / wrangler), then build & deploy Worker.
