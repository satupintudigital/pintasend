# Centralized Polling, Scheduled Dispatch & Poll Analytics Design

**Date:** 2026-12-17  
**Status:** Approved  
**Parent Spec:** `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md`

---

## 1. Tujuan & Ruang Lingkup
Menjadikan fitur **WhatsApp Polling** tersentralisasi di tingkat tenant agar:
1. **Operator Inbox** tidak perlu mengetik ulang pertanyaan/opsi poll setiap kali mengirim — cukup memilih dari daftar `PollTemplate` aktif.
2. **Pengiriman Otomatis Terjadwal:** mendukung jadwal ke grup/segmen kontak (`scheduledAt` + `scheduleTargetGroupId`) serta pengiriman otomatis setelah percakapan selesai (`autoSendOnResolve` + `autoSendDelayMin`).
3. **Rekapan & Kalkulasi Konkret:** setiap pengiriman poll tercatat di `PollDispatch` dan setiap `poll.vote` di-upsert ke `PollVote` (`1 voter = 1 suara aktif terakhir`), sehingga tenant memperoleh metrik akurat (`Total Terkirim`, `Total Pemilih`, `Response Rate %`, distribusi suara per opsi, dan Export CSV).

---

## 2. Data Model (Neon Postgres — `prisma/schema.prisma`)

### `PollTemplate`
- `id`: `String @id @default(uuid(7))`
- `tenantId`: `String` (relasi ke `Tenant`, `onDelete: Cascade`)
- `title`: `String` (nama internal template, mis. `"Survei Kepuasan CS"`)
- `question`: `String` (judul/pertanyaan poll di WhatsApp, maks 255 karakter)
- `optionsJson`: `String` (JSON array `string[]`, 2–12 opsi)
- `allowMultipleAnswers`: `Boolean @default(false)`
- `isActive`: `Boolean @default(true)`
- `autoSendOnResolve`: `Boolean @default(false)`
- `autoSendDelayMin`: `Int @default(0)` (delay menit setelah `resolved`)
- `scheduledAt`: `DateTime?` (jadwal kirim massal ke grup kontak)
- `scheduleTargetGroupId`: `String?` (ID `ContactGroup`)
- `scheduleDeviceId`: `String?` (ID `Device` pengirim terjadwal)
- `scheduleStatus`: `String @default("idle")` (`idle` | `scheduled` | `processing` | `completed`)
- `createdByUserId`: `String?`
- `createdAt`, `updatedAt`

### `PollDispatch`
- `id`: `String @id @default(uuid(7))`
- `tenantId`: `String`
- `pollTemplateId`: `String` (relasi ke `PollTemplate`, `onDelete: Cascade`)
- `deviceId`: `String?`
- `conversationId`: `String?`
- `chatId`: `String`
- `pollMessageId`: `String?` (ID pesan WhatsApp dari Gateway untuk korelasi `poll.vote`)
- `sentByUserId`: `String?`
- `status`: `String @default("pending")` (`pending` | `sent` | `failed`)
- `scheduledFor`: `DateTime?`
- `sentAt`: `DateTime?`
- `errorMessage`: `String?`
- `createdAt`
- Index: `[tenantId, pollTemplateId]`, `[pollMessageId]`, `[status, scheduledFor]`

### `PollVote`
- `id`: `String @id @default(uuid(7))`
- `tenantId`: `String`
- `pollTemplateId`: `String` (relasi ke `PollTemplate`, `onDelete: Cascade`)
- `dispatchId`: `String?`
- `pollMessageId`: `String`
- `voterId`: `String`
- `chatId`: `String`
- `selectedOptionsJson`: `String` (JSON array `string[]`; `[]` = suara dibatalkan)
- `votedAt`: `DateTime`
- `updatedAt`
- Unique constraint: `@@unique([pollTemplateId, voterId])`

---

## 3. Alur Data & API

1. **CRUD & Rekapan (`src/app/api/polls/...`):**
   - `GET/POST /api/polls`: daftar semua `PollTemplate` milik tenant beserta ringkasan hitungan (`sentCount`, `voterCount`, `responseRate`) + buat template baru.
   - `GET/PATCH/DELETE /api/polls/[id]`: detail rekapan per opsi (jumlah & persentase suara aktif) + daftar pemilih, edit template/jadwal, atau hapus.
   - `GET /api/polls/[id]/export`: ekspor CSV hasil rekapan pemilih (`voterId`, `chatId`, `selectedOptions`, `votedAt`).
   - `POST /api/polls/[id]/dispatch`: jadwalkan kirim massal ke `ContactGroup` atau proses manual.
2. **Integrasi Operator Inbox:**
   - `POST /api/inbox/conversations/[id]/messages/rich` (`kind: "poll"`) menerima `pollTemplateId` (opsional) atau `name` + `options` ad-hoc. Jika `pollTemplateId` diberikan, ambil pertanyaan & opsi dari `PollTemplate`, kirim via `gateway.sendPoll`, dan catat `PollDispatch` (`status: "sent"`, `pollMessageId`).
   - `RichMessageModal.tsx` tab **Poll** menampilkan dropdown/daftar `PollTemplate` aktif untuk pilih & kirim 1 klik, serta opsi buat poll manual.
3. **Integrasi Auto-Send on Resolve & Cron Schedule:**
   - Saat percakapan di-`resolve` (di `POST /api/inbox/conversations/[id]/assign` & `bulk`), jika tenant punya `PollTemplate` aktif dengan `autoSendOnResolve = true` dan kanal `whatsapp_baileys`, sistem membuat `PollDispatch` `pending` dengan `scheduledFor = now + autoSendDelayMin`.
   - Cron worker (`workers/chat-sync/worker.js` atau `/api/internal/polls/process` yang dipanggil berkala) memproses `PollDispatch` `pending` yang `scheduledFor <= NOW()`, mengirim via `gateway.sendPoll`, dan mencatat ke `MessageLog` + `PollDispatch`.
4. **Rekapan Real-Time di Webhook `poll.vote`:**
   - Saat event `poll.vote` tiba di `/api/webhooks/gateway`:
     - Cari `PollDispatch` berdasarkan `pollMessageId` (`tenantId` + `pollMessageId`).
     - Jika ditemukan, lakukan `INSERT ... ON CONFLICT ("pollTemplateId", "voterId") DO UPDATE SET "selectedOptionsJson" = ..., "votedAt" = ..., "updatedAt" = NOW()`.
     - Tetap catat pesan `🗳️ Pilihan Poll ...` ke thread Inbox & picu `buttonFallback` jika relevan.

---

## 4. UI Terpusat
- **Halaman `/polls` (menu baru di SidebarNav atau tab di `/bot` / `/campaign`):**
  - Daftar `PollTemplate` dengan kartu ringkasan (`Terkirim`, `Pemilih`, `Response Rate %`).
  - Form buat/edit `PollTemplate` (pertanyaan, 2–12 opsi, multiple choice, toggle **Kirim Otomatis Saat Resolve + Delay Menit**, serta **Jadwal Kirim ke Grup Kontak**).
  - Drawer/Modal **Hasil & Rekapan Polling** berisi bar chart persentase per opsi, tabel responden, dan tombol **Export CSV**.
