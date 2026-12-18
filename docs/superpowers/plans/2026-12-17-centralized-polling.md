# Centralized Polling, Scheduled Dispatch & Poll Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengubah fitur WhatsApp Polling menjadi sistem terpusat (`PollTemplate`, `PollDispatch`, `PollVote`) yang dapat dipilih langsung oleh operator di Inbox, dikirim otomatis berdasarkan jadwal grup kontak atau pasca-`resolve`, dan direkap secara konkret (`1 voter = 1 suara aktif terakhir`, Response Rate %, distribusi per opsi, dan Export CSV).

**Architecture:** Tiga tabel baru di Neon Postgres (`PollTemplate`, `PollDispatch`, `PollVote`) dikelola melalui domain module `src/lib/polls.ts` dan API `/api/polls/*`. Pengiriman ad-hoc dari Inbox (`rich/route.ts`) maupun otomatis terjadwal (`processDuePollDispatches` + hook pasca-`resolve`) mencatat `PollDispatch` dengan `pollMessageId`. Event `poll.vote` di `/api/webhooks/gateway` meng-upsert suara terbaru per `(pollTemplateId, voterId)` sehingga angka rekapan selalu konsisten.

**Tech Stack:** Next.js 16 App Router, Neon Postgres (`@neondatabase/serverless`), Prisma schema + SQL migration, Cloudflare Workers + `chat-sync` cron, React + Tailwind CSS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-centralized-polling-design.md`

## Global Constraints
- Migrasi Neon wajib memakai `npx prisma validate` + `node prisma/apply-migration.mjs <file.sql>` (jangan `prisma migrate`).
- 1 voter = 1 suara aktif terakhir (`@@unique([pollTemplateId, voterId])`); `selectedOptions = []` berarti suara dibatalkan (tidak dihitung sebagai pemilih aktif).
- Setiap endpoint tenant wajib menegakkan `principal.tenantId` dan permission RBAC (`requireInboxPrincipal()`).
- Test runner: `npx vitest run <path>`; lint: `npx eslint`.

---

### Task 1: Schema & Migrasi Neon (`PollTemplate`, `PollDispatch`, `PollVote`)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/2026-12-17-centralized-polling.sql`

- [ ] **Step 1:** Tambahkan model `PollTemplate`, `PollDispatch`, dan `PollVote` beserta relasi di `model Tenant` pada `prisma/schema.prisma`.
- [ ] **Step 2:** Buat `prisma/migrations/2026-12-17-centralized-polling.sql` dengan `CREATE TABLE IF NOT EXISTS` dan index + unique index `PollVote_pollTemplateId_voterId_key`.
- [ ] **Step 3:** Jalankan `npx prisma validate` dan `node prisma/apply-migration.mjs prisma/migrations/2026-12-17-centralized-polling.sql`.

---

### Task 2: Domain Store & Tally Engine (`src/lib/polls.ts` + `src/lib/polls.test.ts`)

**Files:**
- Create: `src/lib/polls.ts`
- Create: `src/lib/polls.test.ts`

**Interfaces:**
```ts
export interface PollTallyResult {
  sentCount: number;
  voterCount: number;
  responseRate: number; // 0..100
  options: Array<{ option: string; count: number; percent: number }>;
}
export function computePollTally(
  options: string[],
  sentCount: number,
  votes: Array<{ selectedOptions: string[] }>,
): PollTallyResult;
```

- [ ] **Step 1:** Tulis unit test di `src/lib/polls.test.ts` untuk `computePollTally` (menghitung distribusi single/multiple choice, mengecualikan suara kosong/dibatalkan `[]` dari `voterCount`, menghitung `responseRate` aman saat `sentCount = 0`).
- [ ] **Step 2:** Jalankan `npx vitest run src/lib/polls.test.ts` (verify RED).
- [ ] **Step 3:** Implementasikan `src/lib/polls.ts`:
  - `listPollTemplates(tenantId)` (beserta `sentCount`, `voterCount`, `responseRate`)
  - `createPollTemplate`, `updatePollTemplate`, `deletePollTemplate`
  - `getPollResults(tenantId, pollTemplateId)` (tally + daftar responden)
  - `recordPollDispatch(...)`
  - `upsertPollVoteByMessageId({ tenantId, pollMessageId, voterId, chatId, selectedOptions, votedAt })`
  - `enqueueAutoResolvePolls({ tenantId, conversationId, chatId, deviceId })`
  - `scheduleGroupPollDispatches(tenantId, pollTemplateId)`
  - `processDuePollDispatches(limit)` (memproses `PollDispatch` `pending` dengan `scheduledFor <= NOW()` via `gateway.sendPoll`).
- [ ] **Step 4:** Jalankan `npx vitest run src/lib/polls.test.ts` (verify GREEN).

---

### Task 3: API Endpoints (`/api/polls/*`, `/api/internal/polls/process`, & Integrasi Inbox/Webhook)

**Files:**
- Create: `src/app/api/polls/route.ts` (`GET`, `POST`)
- Create: `src/app/api/polls/[id]/route.ts` (`GET`, `PATCH`, `DELETE`)
- Create: `src/app/api/polls/[id]/dispatch/route.ts` (`POST` kirim/jadwalkan ke grup kontak)
- Create: `src/app/api/polls/[id]/export/route.ts` (`GET` CSV rekapan pemilih)
- Create: `src/app/api/internal/polls/process/route.ts` (`POST` proses jadwal due, dipanggil cron atau admin)
- Modify: `src/app/api/inbox/conversations/[id]/messages/rich/route.ts` (dukung `pollTemplateId` + catat `PollDispatch`)
- Modify: `src/app/api/inbox/conversations/[id]/assign/route.ts` (saat `status === "resolved"`, panggil `enqueueAutoResolvePolls`)
- Modify: `src/app/api/webhooks/gateway/route.ts` (pada `event === "poll.vote"`, panggil `upsertPollVoteByMessageId`)

- [ ] **Step 1:** Buat seluruh route handler `/api/polls/*` dan `/api/internal/polls/process`.
- [ ] **Step 2:** Hubungkan `rich/route.ts`, `assign/route.ts`, dan `webhooks/gateway/route.ts`.
- [ ] **Step 3:** Jalankan test suite terkait (`npx vitest run src/app/api/webhooks/gateway/route.test.ts src/lib/polls.test.ts`).

---

### Task 4: UI Terpusat (`/polls` + `RichMessageModal.tsx` Picker + `SidebarNav.tsx`)

**Files:**
- Create: `src/components/dashboard/PollsPanel.tsx`
- Create: `src/app/(app)/polls/page.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx` (tambah menu **Polling** di grup inbox/operasional)
- Modify: `src/components/inbox/RichMessageModal.tsx` (tab **Poll** memuat daftar `PollTemplate` aktif agar operator tinggal pilih & kirim 1 klik, atau tulis manual)

- [ ] **Step 1:** Buat `PollsPanel.tsx` (daftar template + metrik `Terkirim`, `Pemilih`, `Response Rate`, form buat/edit + toggle **Otomatis saat Resolve** + **Jadwal Grup Kontak**, modal/drawer **Rekapan Hasil** dengan progress bar per opsi + tabel pemilih + tombol **Export CSV**).
- [ ] **Step 2:** Buat `src/app/(app)/polls/page.tsx` dan tambahkan menu di `SidebarNav.tsx`.
- [ ] **Step 3:** Perbarui tab Poll di `RichMessageModal.tsx` untuk memuat `/api/polls` dan kirim 1 klik dari template.
- [ ] **Step 4:** Jalankan `npx eslint`, `npx vitest run`, dan `npm run deploy`, lalu validasi endpoint live.
