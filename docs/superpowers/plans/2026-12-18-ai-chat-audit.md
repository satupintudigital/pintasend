# AI Chat Quality & Lead Neglect Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun fitur **AI Chat Audit** otomatis dengan interval adaptif (1–10 menit sesuai intensitas chat) untuk menilai kualitas balasan operator/member dan mendeteksi prospek/leads terbengkalai, dengan akses **khusus Tenant Admin / Owner** (tersembunyi dari operator).

**Architecture:** Tabel `ChatAuditResult` di Neon Postgres menyimpan skor (`0–100`), status (`good` | `needs_improvement` | `neglected_lead`), `isLeadProspect`, `neglectedReason`, dan `recommendation` per `conversationId`. Engine murni + runner `src/lib/ai/chatAudit.ts` menghitung interval adaptif dari aktivitas D1 (`computeAdaptiveAuditIntervalMs`), mengecek cooldown KV (`PINTSEND_CACHE`), dan memanggil `callGeminiJson` + `recordAiUsage(feature: "chat_audit")` hanya untuk percakapan yang memiliki pesan baru. Endpoint `/api/inbox/chat-audits` dan tab **Audit Chat AI** di `/analytics` dilindungi guard `canViewChatAudit` (hanya `owner`, `admin`, `tenant_admin`, `platform_admin`).

**Tech Stack:** Next.js 16 App Router, Neon Postgres, Cloudflare D1 (`pintasend-chat`), Cloudflare KV (`PINTSEND_CACHE`), Gemini (`callGeminiJson`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-ai-chat-audit-design.md`

## Global Constraints
- RBAC ketat: `member`, `agent`, `supervisor` WAJIB ditolak `403 Forbidden` pada `/api/inbox/chat-audits` dan tidak melihat tab Audit di UI.
- Migrasi Neon menggunakan `npx prisma validate` + `node prisma/apply-migration.mjs <file.sql>`.
- Pencatatan biaya AI wajib memakai `recordAiUsage(..., feature: "chat_audit")`.

---

### Task 1: Schema & Migrasi Neon (`ChatAuditResult`)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/2026-12-18-chat-audit.sql`

- [ ] **Step 1:** Tambahkan model `ChatAuditResult` dan relasi `chatAuditResults ChatAuditResult[]` pada `Tenant` di `prisma/schema.prisma`.
- [ ] **Step 2:** Buat `prisma/migrations/2026-12-18-chat-audit.sql`.
- [ ] **Step 3:** Jalankan `npx prisma validate` dan `node prisma/apply-migration.mjs prisma/migrations/2026-12-18-chat-audit.sql`.

---

### Task 2: Adaptive Interval & AI Chat Audit Engine (`src/lib/ai/chatAudit.ts` + `src/lib/ai/chatAudit.test.ts`)

**Files:**
- Create: `src/lib/ai/chatAudit.ts`
- Create: `src/lib/ai/chatAudit.test.ts`

- [ ] **Step 1:** Tulis unit test di `src/lib/ai/chatAudit.test.ts` untuk `computeAdaptiveAuditIntervalMs` (`>=20` → `60_000`, `5..19` → `300_000`, `1..4` → `600_000`, `0` → `null`), `canViewChatAudit` (mengizinkan `owner`/`admin`/`tenant_admin`/`platform_admin`, menolak `member`/`agent`/`supervisor`), dan `auditConversationBatch` (skip bila sudah diaudit pada `lastAuditedMessageId` yang sama).
- [ ] **Step 2:** Jalankan `npx vitest run src/lib/ai/chatAudit.test.ts` (verify RED).
- [ ] **Step 3:** Implementasikan `src/lib/ai/chatAudit.ts`.
- [ ] **Step 4:** Jalankan `npx vitest run src/lib/ai/chatAudit.test.ts` (verify GREEN).

---

### Task 3: API Endpoints & Cron Hook (`/api/inbox/chat-audits`, `/api/internal/chat-audits/run`, `workers/chat-sync/worker.js`)

**Files:**
- Create: `src/app/api/inbox/chat-audits/route.ts` (`GET` daftar + KPI + rekap operator; `POST` jalankan audit manual untuk tenant)
- Create: `src/app/api/internal/chat-audits/run/route.ts` (`POST` cron runner adaptif lintas tenant)

- [ ] **Step 1:** Implementasikan kedua route dengan RBAC `canViewChatAudit` (dan `x-cron-secret` pada `/api/internal/chat-audits/run`).
- [ ] **Step 2:** Tambahkan unit test RBAC di `src/app/api/inbox/chat-audits/route.test.ts` (pastikan `member`/`supervisor` mendapat `403`).

---

### Task 4: Admin-Only UI Tab di `/analytics` (`src/components/dashboard/AnalyticsPanel.tsx` & `src/app/(app)/analytics/page.tsx`)

**Files:**
- Modify: `src/app/(app)/analytics/page.tsx` (pass `canAuditChat` boolean dari session role ke `AnalyticsPanel`)
- Modify: `src/components/dashboard/AnalyticsPanel.tsx` (tambahkan tab **Audit Chat AI** hanya jika `canAuditChat === true`)

- [ ] **Step 1:** Tambahkan tab **Audit Chat AI** (KPI prospek terbengkalai, rata-rata skor, rekap per operator, filter grade, tombol **Audit Sekarang**, dan tautan langsung `/inbox?conversationId=...`).
- [ ] **Step 2:** Jalankan `npx eslint`, `npx vitest run`, dan `npm run deploy`, lalu validasi endpoint live.
