# Design Spec: LLM Auto-Retry & Anti-Duplicate Reply

**Date:** 2026-12-16  
**Status:** Approved (Opsi 1)

## 1. Masalah & Tujuan
1. **Kegagalan sementara LLM:** Panggilan ke Gemini API (`callGeminiJson` di `src/lib/ai/gemini.ts`) saat ini hanya dilakukan 1 kali tanpa timeout eksplisit dan tanpa retry. Ketika terjadi timeout, network error, traffic padat (`429`, `503`), atau respons kosong/JSON terpotong, panggilan langsung gagal.
2. **Balasan LLM sama & berulang:**
   - Webhook WhatsApp (`POST /api/webhooks/gateway`) belum melakukan deduplikasi `externalMessageId` (`d.id`) pada event `message.received`, dan menjalankan `maybeRunAiAutoReply` secara sinkron sebelum mengembalikan `200 OK`. Jika LLM lambat (terutama saat retry), Gateway dapat timeout dan mengirim ulang webhook yang sama sehingga memicu balasan AI ganda.
   - `maybeRunAiAutoReply` di `src/lib/ai/autoResponder.ts` mengambil `historyRows` (`LIMIT 12`) dari `MessageLog` setelah pesan terbaru dimasukkan, sehingga pesan pelanggan terbaru muncul dua kali di prompt (`RIWAYAT CHAT TERAKHIR` dan `Pertanyaan Pelanggan`), serta belum ada guard terhadap pengulangan balasan bot yang identik secara berturut-turut.

## 2. Arsitektur Solusi

### A. Auto-Retry & Timeout di `src/lib/ai/gemini.ts`
- Tambahkan konfigurasi opsional pada `callGeminiJson`:
  - `timeoutMs` (default `12000` ms per percobaan, menggunakan `AbortSignal.timeout(timeoutMs)` bila didukung runtime atau `AbortController` + `setTimeout`).
  - `maxAttempts` (default `3`, yaitu 1 percobaan awal + 2 kali retry).
- **Kriteria Retry (transient):**
  - Network error / timeout (`AbortError`, `TimeoutError`, `TypeError` fetch).
  - HTTP status `408`, `429`, `500`, `502`, `503`, `504`.
  - Respons `200 OK` namun `candidates`/`text` kosong atau `JSON.parse` gagal (respons terpotong/korup).
- **Non-retryable (langsung gagal):**
  - `GEMINI_API_KEY` kosong, HTTP `400`, `401`, `403`, `404` (kecuali 408/429).
- **Backoff:** Exponential backoff dengan jitter (percobaan 1 -> ~800ms + jitter, percobaan 2 -> ~2000ms + jitter; menghormati `Retry-After` bila ada dan wajar <= 5 detik).
- **Logging & Fallback:**
  - `GeminiCallResult<T>` tetap kompatibel dan menambah field opsional `attempts?: number`.
  - Jika semua percobaan gagal, `AiUsageLog` mencatat `status: "error"` beserta jumlah percobaan di `errorMessage`, dan auto-reply **tidak** mengirim pesan error ke pelanggan.

### B. Deduplikasi Webhook & Non-Blocking AI (`src/app/api/webhooks/gateway/route.ts`)
- Pada event `message.received`:
  - Jika `externalMessageId` (`d.id`) ada, cek apakah sudah ada baris di `MessageLog` untuk `tenantId` dengan `externalMessageId = $2` (atau `messageId = $2`). Jika sudah ada, langsung ack `200 OK` (`{ ok: true, skipped: "duplicate" }`) tanpa logging ulang dan tanpa memicu AI/bot.
  - Jalankan `maybeRunAiAutoReply(...)` melalui `runAfterResponse(...)` (`ctx.waitUntil` di Cloudflare Workers) agar webhook segera merespons `200 OK` ke Gateway dan tidak memicu webhook retry saat LLM melakukan retry.

### C. Konteks Prompt & Guard Anti-Repetisi (`src/lib/ai/autoResponder.ts`)
- Saat menyusun `historyRows` di `maybeRunAiAutoReply`, kecualikan pesan masuk terbaru yang sama dengan `text` (atau ambil sebelum pesan saat ini / filter baris terbaru yang identik dengan pesan masuk saat ini) agar tidak muncul ganda di prompt.
- Tambahkan aturan di prompt `generateKnowledgeReplyPreview` agar asisten tidak mengulang kalimat/jawaban yang persis sama dengan balasan asisten sebelumnya kecuali pelanggan meminta pengulangan.
- Tambahkan guard di `maybeRunAiAutoReply`: jika `ai.reply` yang dihasilkan identik (setelah trim/normalisasi spasi) dengan balasan bot terakhir pada percakapan yang sama dalam jeda waktu singkat (< 30 detik), batalkan pengiriman duplikat agar pelanggan tidak menerima balasan identik berulang.

## 3. Pengujian
- `src/lib/ai/gemini.test.ts`: uji retry sukses pada 503/429/timeout/empty-response, berhenti tanpa retry pada 400/401, dan gagal bersih setelah 3 percobaan.
- `src/lib/ai/autoResponder.test.ts`: uji duplikasi pesan saat ini tidak masuk ke `RIWAYAT CHAT TERAKHIR` dan guard anti-repetisi balasan bot identik.
- `src/app/api/webhooks/gateway/route.test.ts` (atau test helper webhook): uji event `message.received` dengan `externalMessageId` duplikat di-skip.
- Verifikasi akhir: `npx tsc --noEmit`, `npx eslint`, `npm test`.
