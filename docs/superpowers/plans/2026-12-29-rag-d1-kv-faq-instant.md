# Implementation Plan — Fase 1: RAG `D1 + KV` (`Int8`) & Tier "FAQ Instan 0 Kredit"

**Spec:** `docs/superpowers/specs/2026-12-29-rag-d1-kv-faq-instant-design.md`  
**Tanggal:** 29 Desember 2026

## Langkah Implementasi
1. **Skema & Migrasi Idempoten**
   - Neon: `prisma/migrations/2026-12-30-knowledge-faq-instant.sql` + sync `prisma/schema.prisma`.
   - D1: `prisma/d1-migrations/2026-12-30-knowledge-vector-rag.sql` + sync `prisma/d1-chat-schema.sql`.
2. **Core Modul Vektor, Guard & Matcher (0 CU Neon)**
   - `src/lib/ai/faqVector.ts`: `Int8` symmetric quantization, base64 pack/unpack, content hash SHA-256, `buildEmbedTextForEntry`.
   - `src/lib/ai/entityGuard.ts`: number/Pasal/gelombang/tahun/jenjang mismatch, distinguishing keyword conflict vs Top-2, compound question & action intent guards.
   - `src/lib/ai/faqMatcher.ts`: KV 7-day cache → D1 `KnowledgeVector` fallback, `Layer 0A` exact match + `Layer 0B` semantic match (`0.84` / margin `0.03` / RAG `0.62`), vector upsert/delete/cache invalidation.
   - `src/lib/ai/kbIndexer.ts`: `RagIndexJob` queue & throttled processor (`batch <= 20`, exponential backoff anti-`HTTP 429`).
3. **Integrasi Runtime & API**
   - `src/lib/ai/modelAliases.ts`: tambah `"faq_instant"` ke `AI_FEATURES`.
   - `src/lib/ai/gemini.ts`: izinkan `weight: 0` untuk `faq_instant`.
   - `src/lib/ai/knowledgeStore.ts`: dukung `directReplyEnabled` & `sampleQuestions`, best-effort vector sync/delete & enqueue pada bulk import.
   - `src/lib/ai/autoResponder.ts`: sisipkan `Layer 0A/0B` sebelum `checkAiReplyQuota`, dukung `kbEntriesOverride` pada `generateKnowledgeReplyPreview()`.
   - API: `knowledge/route.ts`, `knowledge/[id]/route.ts`, `knowledge/import/route.ts`, `knowledge/reindex/route.ts` (baru), `internal/rag-index/process/route.ts` (baru), `ai-test/route.ts`, `ai-usage/route.ts`.
4. **Pengujian & Verifikasi**
   - Unit tests: `faqVector.test.ts`, `entityGuard.test.ts`, `faqMatcher.test.ts` (termasuk kalibrasi kampus/UMKM Indonesia & zero-quota test).
   - Verifikasi: `npx tsc --noEmit`, `vitest run` (test baru + terdampak), `npm run guard:sql`, `npm run build`.
