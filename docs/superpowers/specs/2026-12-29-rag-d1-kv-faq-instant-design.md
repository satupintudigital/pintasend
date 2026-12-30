# Desain RAG `D1 + KV` (`Int8`) & Tier "FAQ Instan 0 Kredit" — PintaSend

**Tanggal:** 29 Desember 2026  
**Status:** Menunggu review & persetujuan user  
**Target:** Fase 1 — FAQ Instan 0 Kredit + Semantic Retrieval pengganti *token overlap* (0 beban CU Neon di *hot path*)  
**Referensi:**
- Riset kompetitif & positioning: `pintasend-competitive-deep-research.md` (menutup keunggulan SleekFlow *"unlimited basic FAQ"* secara *margin-safe*)
- Hasil simulasi live (UU 27/2026, 176 hal.): `simulate_rag_d1_kv.py` / `rag_d1_kv_results.json`
- Helper embedding eksisting: `src/lib/ocr/geminiVision.ts` (`callGeminiEmbed`, `cosineSimilarity`)
- Store & responder eksisting: `src/lib/ai/knowledgeStore.ts`, `src/lib/ai/autoResponder.ts`, `src/lib/ai/knowledgeImport.ts`

---

## 1. Tujuan & Keputusan Arsitektur yang Sudah Dikunci

Menghadirkan **Tier "FAQ Instan 0 Kredit"** dan **Semantic RAG Retrieval** untuk seluruh tenant PintaSend tanpa membebani kuota **100 CU-hours Neon** dan tanpa menambah layanan *vector database* berbayar baru (seperti Cloudflare Vectorize).

**Keputusan terkunci:**
1. **Penyimpanan vektor di Cloudflare D1 (`PINTSEND_CHAT_DB`) + Cache Cloudflare KV (`PINTSEND_CACHE`):**
   - *Hot path* pesan masuk membaca vektor **dari KV (TTL 7 hari)**; bila *cache miss*, fallback ke **D1** (bukan Neon!).
   - Beban baca vektor ke Neon = **`0,00 CU-hours`**.
2. **Kuantisasi `Int8` per-vektor (*symmetric*) wajib digunakan:**
   - Dimensi **`768`** (`gemini-embedding-2`, dengan fallback terkonfigurasi ke `gemini-embedding-001` bila diperlukan).
   - `Int8` + 1 `scaleF32` (4 byte) mengurangi ukuran vektor **4,0×** (`3.072 B → 772 B` per entri) dengan akurasi Top-1 terjaga.
3. **Biaya mikro & kuota 0 kredit yang aman:**
   - Pertanyaan yang lolos *Layer 0B* (FAQ Instan) dicatat di `AiUsageLog` dengan `feature = 'faq_instant'`, **`weight = 0`**, **`walletChargedIdr = 0`** sehingga **tidak memotong kuota AI paket maupun saldo AI Wallet**.
   - Tetap dilindungi oleh **`Trust Level 1–5` (auto-lock 72 jam)**, **`Prompt-Injection Guard`**, dan **`escalationKeywords`**.
4. **Indexing bersifat *asynchronous* & *throttled* (anti `HTTP 429`):**
   - Perubahan FAQ tunggal dapat memanggil embedding inline dengan timeout pendek (`<= 5 dtk`); bila gagal/`429`, otomatis masuk antrean **`RagIndexJob`**.
   - Impor spreadsheet massal & *reindex* selalu melalui **`RagIndexJob`** (`batch_size <= 20`, *exponential backoff*).

---

## 2. Landasan Hasil Benchmark Live (`UU Nomor 27 Tahun 2026.pdf`)

Diuji langsung terhadap `GEMINI_API_KEY` produksi memakai dokumen scan OCR pemerintah **176 halaman (`264.142` karakter, `382` chunk pasal)**:

| Metrik | Hasil Pengukuran Live | Implikasi Desain |
|---|---|---|
| Parsing & chunking | `193 ms` (`382` chunk, rata-rata `707` char) | Sangat ringan dijalankan di Worker/pipeline |
| Biaya indexing 1× | `~73.006 token` → **`Rp 283`** *(online)* / **`Rp 142`** *(batch)* | Sangat ekonomis untuk skala ratusan dokumen |
| Ukuran vektor `Int8` vs `Float32` | **`288 KB`** vs `1.146 KB` (**hemat 4,0×**) | `Int8` wajib jadi format default D1 & KV |
| Ukuran 1 key KV *(vektor `Int8` + teks)* | **`0,56 MB`** (vs batas KV **25 MB** — **2,2%!**) | Aman untuk puluhan buku/ratusan FAQ per tenant |
| Ukuran D1 SQLite | **`1,82 MB`** (baris terbesar **`4,7 KB`** vs batas **1 MB**) | Jauh di bawah batas baris D1 |
| Latensi query | Embed API **`534 ms`** + Cosine Scan **`0,45 ms`** *(warm `0,12 ms`)* | Cepat untuk pengalaman chat WhatsApp/Livechat |
| Biaya per query user | **`Rp 0,0519`** *(10.000 query = **Rp 519**!)* | Aman dijadikan *"FAQ Instan 0 Kredit (Unlimited)"* |
| Top-1 `Int8` vs `Float32` | **9/10 (100% identik** di semua query in-scope & guardrail) | Kuantisasi `Int8` tidak mengorbankan presisi |
| Rate limit Gemini | `batch_size=50` langsung **`HTTP 429`**; `batch_size=20` sempat 429 3× | Wajib **async job + backoff**, tidak pernah sync massal |
| Rentang skor semantic | PDF panjang valid: **`0.71–0.78`**; salah Pasal: `0.60`; OOS: `0.55` | Threshold **berbeda** untuk FAQ pendek vs chunk PDF |

---

## 3. Skema Database & Cache Key

### A. Neon PostgreSQL (Metadata UI ringan — *hanya* disentuh saat admin edit FAQ)

Tambahkan 2 kolom opsional pada `KnowledgeEntry` (`prisma/schema.prisma` + migrasi idempoten `prisma/migrations/2026-12-30-knowledge-faq-instant.sql`):

```sql
ALTER TABLE "KnowledgeEntry"
  ADD COLUMN IF NOT EXISTS "directReplyEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "sampleQuestions" TEXT NOT NULL DEFAULT '';
```

- **`directReplyEnabled`:** *opt-in* per FAQ agar admin memilih sendiri entri mana yang aman dijawab *verbatim 0 kredit* (mis. alamat, jam buka, nomor rekening, link pendaftaran). Default `FALSE` supaya jawaban bernuansa tetap dirangkum LLM.
- **`sampleQuestions`:** 2–5 variasi pertanyaan natural dipisahkan baris baru (mis. `"ukt ti berapa\nspp informatika\nbiaya kuliah teknik informatika"`). Meningkatkan *hit rate* FAQ Instan secara drastis karena vektor dibanding langsung *pertanyaan ↔ pertanyaan*, bukan *pertanyaan ↔ paragraf jawaban*.

### B. Cloudflare D1 (`PINTSEND_CHAT_DB` — **0 CU Neon**)

Migrasi baru: `prisma/d1-migrations/2026-12-30-knowledge-vector-rag.sql` (dan mirror ke `prisma/d1-chat-schema.sql`):

```sql
-- 1. Cermin vektor Int8 untuk KnowledgeEntry (1 baris per FAQ aktif/nonaktif)
CREATE TABLE IF NOT EXISTS "KnowledgeVector" (
  "entryId"            TEXT PRIMARY KEY,
  "tenantId"           TEXT NOT NULL,
  "title"              TEXT NOT NULL,
  "category"           TEXT NOT NULL DEFAULT 'Umum',
  "content"            TEXT NOT NULL,
  "keywords"           TEXT NOT NULL DEFAULT '',
  "sampleQuestions"    TEXT NOT NULL DEFAULT '',
  "directReplyEnabled" INTEGER NOT NULL DEFAULT 0,
  "isActive"           INTEGER NOT NULL DEFAULT 1,
  "embeddingModel"     TEXT NOT NULL,
  "dims"               INTEGER NOT NULL DEFAULT 768,
  "embeddingI8"        BLOB NOT NULL,
  "scaleF32"           REAL NOT NULL,
  "contentHash"        TEXT NOT NULL,
  "updatedAt"          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_kbvec_tenant_active"
  ON "KnowledgeVector" ("tenantId", "isActive");

-- 2. Antrean indexing async (anti HTTP 429 saat import massal / backfill / PDF)
CREATE TABLE IF NOT EXISTS "RagIndexJob" (
  "id"             TEXT PRIMARY KEY,
  "tenantId"       TEXT NOT NULL,
  "sourceType"     TEXT NOT NULL,              -- 'knowledge_entry' | 'document_chunk'
  "sourceId"       TEXT NOT NULL,
  "status"         TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'processing' | 'done' | 'failed'
  "attempts"       INTEGER NOT NULL DEFAULT 0,
  "maxAttempts"    INTEGER NOT NULL DEFAULT 5,
  "nextRunAt"      TEXT NOT NULL,
  "lastError"      TEXT,
  "createdAt"      TEXT NOT NULL,
  "updatedAt"      TEXT NOT NULL,
  UNIQUE("tenantId", "sourceType", "sourceId")
);

CREATE INDEX IF NOT EXISTS "idx_ragjob_due"
  ON "RagIndexJob" ("status", "nextRunAt");
```

*(Catatan Fase 2: tabel `RagDocument` & `RagChunk` untuk upload PDF/DOCX akan ditambahkan pada migrasi Fase 2 dengan pola `embeddingI8 BLOB + scaleF32 REAL` yang sama — tanpa mengubah `KnowledgeVector`.)*

### C. Cloudflare KV (`PINTSEND_CACHE` — *Hot Path* 0 DB Read)

- **Key:** `tenant:cfg:${tenantId}:ai_kb_vec` (sudah selaras pola `tenant:cfg:${tenantId}:ai_kb_active` di `knowledgeStore.ts`)
- **TTL:** **`604800` detik (7 hari)**
- **Payload JSON kompak:**
  ```ts
  interface CachedKbVectorPack {
    v: 1;
    embeddingModel: string;
    dims: number;
    updatedAt: string;
    items: Array<{
      id: string;
      title: string;
      category: string;
      content: string;
      keywords: string;
      directReplyEnabled: boolean;
      scaleF32: number;
      vecB64: string; // base64 dari Int8Array (768 byte → ~1.024 char/entri)
    }>;
  }
  ```
- **Guard ukuran:** Untuk `200` FAQ (batas `listKnowledgeEntries`), payload JSON base64 ≈ **`~350–500 KB`** (jauh di bawah batas KV 25 MB!). Jika suatu saat payload `> 18 MB`, lewati KV `put` dan baca terpaginasi dari D1 (Fase 2: pindah blob besar ke R2).
- **Invalidasi:** `kvDelete('tenant:cfg:' + tenantId + ':ai_kb_vec')` setiap kali `KnowledgeVector` di-upsert/dihapus, lalu dibangun ulang secara *lazy* pada pembacaan pertama (0 query Neon!).

---

## 4. Alur Runtime (Hot Path di `src/lib/ai/autoResponder.ts`)

Posisi eksekusi tepat **setelah**: `assignedAgentId`, `assertTenantCanOperate`, `personaResolver`, `trustLevel` check, `detectMaliciousInput` (`inputGuard`), `escalationKeywords`, dan `spamCheck` — dan **sebelum** pengecekan kuota LLM (`checkAiReplyQuota`)!

```text
Pesan Masuk (sudah bersih dari prompt injection & spam)
  │
  ▼
[Layer 0A — Rp 0, 0 Kredit, 0 Embedding]
  • Exact / normalized match terhadap title atau baris `sampleQuestions`
    pada entri `directReplyEnabled = true` (khusus persona aktif!)
  • Cocok & tidak ada multi-tanya → langsung balas `content` resmi!
    Log: feature='faq_instant', model='exact_match', weight=0, walletChargedIdr=0
  │ (miss)
  ▼
[Layer 0B — Semantic Vector D1+KV (~Rp 0,05/query, 0 CU Neon)]
  • Load `CachedKbVectorPack` dari KV (fallback: load `KnowledgeVector` dari D1 -> tulis KV)
  • Bila belum ada vektor sama sekali → lanjut ke alur LLM eksisting (`selectRelevantKnowledge`)
  • Filter item sesuai `personaRouting` (`filterKnowledgeForPersona`)
  • Panggil `callGeminiEmbed({ text: query, model: pack.embeddingModel, outputDimensionality: pack.dims, timeoutMs: 4000 })`
  • Jika embedding API gagal/timeout → degrade mulus ke alur LLM eksisting (jangan gagal balas!)
  • Hitung `cosineSimilarity` terhadap seluruh vektor `Int8` yang di-dekuantisasi
  • Ambil Top-5 (`ranked`)
  │
  ├─► KASUS 1: FAQ INSTAN 0 KREDIT (Direct Reply)
  │     Syarat SEMUA wajib terpenuhi:
  │     1. `top1.directReplyEnabled === true`
  │     2. `top1.score >= FAQ_INSTANT_THRESHOLD` (default `0.84`, env-configurable)
  │     3. `top1.score - top2.score >= FAQ_MARGIN_MIN` (default `0.03`, cegah ambigu!)
  │     4. Lolos `checkEntityGuard(query, top1)` (angka, Pasal, gelombang, prodi/jenjang cocok!)
  │     5. Pesan bukan pertanyaan majemuk (`query.split('?').length <= 2` & bukan 2 topik jelas)
  │     6. Tidak ada `liveCommerceContext` aktif (NalaNiaga butuh data stok/harga live!)
  │     → Balas langsung `top1.content`!
  │     → Log `AiUsageLog`: feature='faq_instant', weight=0, walletChargedIdr=0,
  │       costIdr=biaya embedding mikro, status='success'
  │     → RETURN { handled: true, escalated: false } (TIDAK memotong kuota AI!)
  │
  ├─► KASUS 2: SEMANTIC RAG → LLM (Kuota 1× / AI Wallet / BYOK)
  │     • `top1.score >= RAG_MIN_THRESHOLD` (default `0.62`)
  │     • Kirim `top-5` entri `ranked` sebagai `kbEntriesOverride` ke `generateKnowledgeReplyPreview()`
  │       (menggantikan *token overlap* `selectRelevantKnowledge` — jauh lebih akurat & tahan typo!)
  │     • Jika `top1.score < 0.62` tetap ikuti aturan KB kosong eksisting (aman & tidak halusinasi).
```

> **Poin penting:** Karena `Layer 0A` & `Layer 0B` berjalan **sebelum** `checkAiReplyQuota`, bahkan saat kuota bulanan LLM pelanggan habis (atau saldo AI Wallet = Rp 0), **FAQ Instan 0 Kredit tetap hidup 24/7!** Ini langsung menyamai (dan melampaui) proposisi nilai *"unlimited basic FAQ"* SleekFlow dengan keamanan margin penuh.

---

## 5. `Entity / Number Guard` (`src/lib/ai/entityGuard.ts`)

Mencegah *false positive* fatal saat dua FAQ memiliki struktur kalimat mirip namun entitas kunci berbeda (mis. *"Biaya UKT Teknik Informatika"* vs *"Biaya UKT Agribisnis"*, atau *"Jadwal Gelombang 1"* vs *"Jadwal Gelombang 2"*):

1. **Number / Wave / Year Guard:** ekstrak seluruh token angka bermakna dari `query` (nomor `pasal X`, `gelombang X`, `tahap X`, `semester X`, `tahun 20xx`, kode `s1/s2/s3/d3/d4`). Setiap entitas yang disebut user **wajib** muncul pada `title + keywords + sampleQuestions + content` milik `top1` (dengan normalisasi typo ringan `1O` → `10`). Jika tidak cocok → **blokir Direct Reply** (turun ke LLM).
2. **Distinguishing Keyword Guard:** bila `top1` dan `top2` sama-sama tinggi (`score >= 0.78`) dan memiliki kata pembeda unik di `title` atau `keywords` (mis. `"informatika"` vs `"agribisnis"`), query yang menyebut kata pembeda milik `top2` → **blokir Direct Reply** (turun ke LLM).
3. **Compound Question Guard:** pesan panjang (`> 220` karakter) atau mengandung `>= 2` tanda tanya (`?`) otomatis turun ke LLM agar tidak hanya menjawab setengah pertanyaan user.
4. **Action/Escalation Guard:** pesan yang mengandung niat komplain/negosiasi/cek status pribadi (`"status saya"`, `"sudah bayar"`, `"belum masuk"`, `"refund"`, `"cicilan"`, `"revisi"`) otomatis turun ke LLM/operator.

---

## 6. Modul Baru & Perubahan File Eksisting

### File Baru
1. `prisma/migrations/2026-12-30-knowledge-faq-instant.sql` — 2 kolom baru `KnowledgeEntry` di Neon.
2. `prisma/d1-migrations/2026-12-30-knowledge-vector-rag.sql` — tabel `KnowledgeVector` & `RagIndexJob` di D1.
3. `src/lib/ai/faqVector.ts` — kuantisasi `quantizeInt8` / `dequantizeInt8`, `packInt8Base64` / `unpackInt8Base64`, `computeKbContentHash` (SHA-256), `buildEmbedTextForEntry(entry)` (`title` + `category` + `keywords` + `sampleQuestions` + `content`).
4. `src/lib/ai/entityGuard.ts` — `checkDirectReplyGuards(query, top1, top2)` (pure function, 100% mudah di-unit-test).
5. `src/lib/ai/faqMatcher.ts` — `loadKbVectorPack(tenantId)` (KV → D1 fallback), `matchFaqSemantic(input)`, `upsertKnowledgeVector(entry)`, `deleteKnowledgeVector(tenantId, entryId)`, `invalidateKbVectorCache(tenantId)`.
6. `src/lib/ai/kbIndexer.ts` — enqueue & proses `RagIndexJob` (`processDueRagIndexJobs(limit = 20)` dengan *exponential backoff* `[10s, 30s, 90s, 300s, 900s]`).
7. `src/app/api/bot/knowledge/reindex/route.ts` — `GET` (status jumlah FAQ terindeks/pending/failed) & `POST` (enqueue seluruh FAQ tenant yang belum terindeks atau hash berbeda).
8. `src/app/api/internal/rag-index/process/route.ts` — internal cron endpoint (proteksi header secret eksisting seperti `/api/internal/ai-retry/process`) memproses antrean `RagIndexJob`.

### File Eksisting yang Diperbarui
- `prisma/schema.prisma` & `prisma/d1-chat-schema.sql` — sinkronisasi skema.
- `src/lib/ai/knowledgeStore.ts` — tambah `directReplyEnabled` & `sampleQuestions` pada tipe/SELECT/INSERT/UPDATE; panggil `syncKnowledgeVectorBestEffort()` saat `create`/`update`/`delete`.
- `src/lib/ai/knowledgeImport.ts` & `src/app/api/bot/knowledge/import/route.ts` — dukung kolom opsional `direct_reply` & `sample_questions`, enqueue semua baris impor ke `RagIndexJob`.
- `src/app/api/bot/knowledge/route.ts` & `[id]/route.ts` — validasi Zod field baru (`directReplyEnabled`, `sampleQuestions`).
- `src/lib/ai/autoResponder.ts` — sisipkan `Layer 0A` & `Layer 0B` sebelum `checkAiReplyQuota`; tambah opsi `kbEntriesOverride` pada `generateKnowledgeReplyPreview()`.
- `src/lib/ai/gemini.ts` & `src/lib/quota.ts` — pastikan `feature = 'faq_instant'` diizinkan dan **tidak** ikut dihitung pada `countAiRepliesThisMonth` / `countRawAiRepliesToday` (sudah aman karena filter existing adalah `feature = 'auto_reply'`).
- `src/app/api/bot/ai-usage/route.ts` — tambahkan metrik ringkas `faqInstantCalls` & `faqInstantPercent` agar tenant melihat langsung berapa persen chat terjawab **0 kredit**.
- UI `/bot` (Knowledge Base form + tabel) & `/ai-usage` — toggle `"Jawab Instan (0 Kredit)"`, textarea `"Contoh Variasi Pertanyaan"`, badge status index, tombol `"Re-index FAQ"`.
- `src/app/api/bot/ai-test/route.ts` (Playground) — tampilkan sumber jawaban (`FAQ Instan 0 Kredit` / `Semantic RAG + LLM` / skor cosine / alasan guardrail bila terblokir) supaya admin bisa menguji & menyetel FAQ sebelum go-live!

---

## 7. Penanganan Error & Fallback (Resilience)

| Kondisi | Perilaku Sistem |
|---|---|
| `GEMINI_API_KEY` belum diset / API timeout (`> 4s`) / `HTTP 5xx` | Degrade mulus ke `selectRelevantKnowledge` (*token overlap*) + LLM — chat tetap dibalas normal. |
| `HTTP 429` saat indexing massal / backfill | Job ditahan di `RagIndexJob` dengan *exponential backoff* + `status = 'pending'` (tidak memblokir simpan FAQ di UI). |
| KV `PINTSEND_CACHE` miss / error | Fallback otomatis ke `PINTSEND_CHAT_DB` (D1) — **tetap 0 query Neon**. |
| D1 `KnowledgeVector` kosong (tenant lama belum di-reindex) | Lanjut normal ke `selectRelevantKnowledge` (0 gangguan bagi tenant eksisting!). |
| `contentHash` sama saat re-index | Skip panggilan API embedding (hemat biaya & kuota!). |
| Tenant punya `BYOK` aktif | Tetap boleh menikmati `Layer 0A/0B` (FAQ Instan) untuk latensi lebih cepat & hemat biaya API key tenant sendiri! |

---

## 8. Kriteria Penerimaan & Rencana Verifikasi

1. **Unit Tests (Vitest):**
   - `faqVector.test.ts`: roundtrip `Float32 ↔ Int8 ↔ Base64`, cosine delta `< 0.01`, `contentHash` deterministik.
   - `entityGuard.test.ts`: menolak `"Pasal 999"`, `"Gelombang 2"` vs `"Gelombang 1"`, `"Teknik Informatika"` vs `"Agribisnis"`, pesan majemuk 2 tanda tanya, dan pesan komplain (`"cicilan"`, `"sudah bayar"`).
   - `faqMatcher.test.ts`: exact match (`Layer 0A`), direct reply (`0 kredit`, `score >= 0.84`), RAG fallback (`0.62–0.84`), OOS (`< 0.62`), KV hit vs D1 fallback (memastikan **0 panggilan Neon**), dan graceful degrade saat embedding timeout.
   - `autoResponder.test.ts`: membuktikan `Layer 0B` tetap menjawab saat kuota LLM paket **habis** & saldo AI Wallet **Rp 0**.
2. **Test Kalibrasi Bahasa Indonesia (50 pasangan pertanyaan):**
   - Minimal 25 pertanyaan kampus (PMB, UKT, prodi, beasiswa, KRS, jadwal) + 15 pertanyaan UMKM (ongkir, jam buka, COD, retur) + 10 jebakan entitas/OOS.
   - Target: **0% false-positive** pada jebakan entitas beda & OOS sebelum `directReplyEnabled` disarankan aktif massal.
3. **Verifikasi Teknis:**
   - `npm run guard:sql` PASS (termasuk D1 migration syntax).
   - `npx tsc --noEmit` EXIT 0.
   - `npm test` (seluruh test baru + existing yang terdampak) PASS.
   - `npm run build` EXIT 0.
4. **Uji Produksi Pasca-Deploy:**
   - Jalankan migrasi Neon + D1 (`wrangler d1 execute`).
   - Re-index FAQ tenant demo PintaSend via `/api/bot/knowledge/reindex`.
   - Uji langsung via `/bot` Playground & WhatsApp demo (verifikasi log `AiUsageLog`: `feature = 'faq_instant'`, `weight = 0`, `walletChargedIdr = 0`).

---

## 9. Di Luar Cakupan Fase 1 (Roadmap Fase 2)

- **Upload PDF / DOCX multi-halaman** (`RagDocument` / `RagChunk` + background parser + opsi simpan index biner di **R2** bila ukuran tenant `> 18 MB`).
- **Auto-clustering pertanyaan belum terjawab (*Top Unanswered Questions*)** untuk menyarankan FAQ baru ke admin.
- **Voice Note STT Bahasa Indonesia** yang langsung diteruskan ke pipeline `Layer 0A/0B` + `RAG`.
