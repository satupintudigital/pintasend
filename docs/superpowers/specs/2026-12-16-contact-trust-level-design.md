# Design Spec: Contact Trust Level (1–5) & 72-Hour AI Lock

**Date:** 2026-12-16  
**Status:** Approved (Opsi 1)

## 1. Tujuan
Mencegah pengguna iseng / spammer menghabiskan kuota token LLM dengan sistem skor kepercayaan (`trustLevel` 1–5, default `5`). Pelanggaran bertahap menurunkan level ke arah `1`; saat mencapai Level `1`, Auto-Reply AI dikunci selama **72 jam** (0 panggilan LLM) sambil tetap mengizinkan pesan masuk ke Inbox untuk ditangani agen manusia, dan pulih otomatis ke Level `5` setelah 72 jam.

## 2. Perubahan Skema Data (`Contact`)
Tambahkan 3 kolom pada `Contact` di:
1. `prisma/schema.prisma` + migrasi Neon (`prisma/migrations/2026-12-16-contact-trust-level.sql`)
2. `prisma/d1-chat-schema.sql` + `ALTER TABLE` pada `pintasend-chat` D1
3. `workers/chat-sync/worker.js` (`Contact` upsert sync)

Kolom:
- `trustLevel`: `INTEGER NOT NULL DEFAULT 5` (nilai `1..5`)
- `aiLockedUntil`: `TIMESTAMPTZ` / `TEXT` (`NULL` jika tidak terkunci)
- `violationCount`: `INTEGER NOT NULL DEFAULT 0`

## 3. Logika Deteksi & Penalti (`src/lib/ai/trustLevel.ts` + `autoResponder.ts`)
1. **Cek Lock Aktif (`maybeRunAiAutoReply`):**
   - Ambil `trustLevel`, `aiLockedUntil`, `violationCount` milik `Contact` dari `Conversation.contactId`.
   - Jika `aiLockedUntil` ada dan `> now`: hentikan `maybeRunAiAutoReply` lebih awal (`{ handled: false }`, **0 token LLM**).
   - Jika `aiLockedUntil` ada dan `<= now` (sudah lewat 72 jam): reset otomatis `trustLevel = 5`, `aiLockedUntil = null`.
2. **Lapis 1 — Deteksi Spam Lokal (0 Token LLM):**
   - Dari riwayat pesan masuk terbaru (`MessageLog`):
     - **Burst spam:** `>= 5` pesan masuk dalam `30 detik` terakhir pada percakapan yang sama.
     - **Pengulangan identik:** `>= 3` pesan masuk dengan teks ternormalisasi yang sama dalam `5 menit` terakhir.
     - **Gibberish / karakter berulang:** teks hanya simbol/tanda baca atau karakter yang sama berulang `>= 6` kali (mis. `aaaaaa`, `??????`, `zzzzzz`) tanpa kata bermakna.
   - Jika terdeteksi spam lokal → turunkan `trustLevel` (`max(1, level - 1)`), tambah `violationCount + 1`, **jangan panggil LLM**.
     - Jika baru turun ke Level `1`: set `aiLockedUntil = now + 72 jam`, kirim 1x pesan pemberitahuan sopan.
     - Jika masih Level `2..4`: kirim 1x peringatan singkat (hanya pada pelanggaran burst/spam pertama atau tiap turun level) tanpa memanggil LLM.
3. **Lapis 2 — Deteksi Di Luar Konteks (`isOffTopic` dari LLM):**
   - Pada prompt `generateKnowledgeReplyPreview`, tambahkan field JSON opsional `"isOffTopic": true | false`.
   - Instruksikan LLM mengisi `"isOffTopic": true` **hanya** jika pesan pelanggan jelas-jelas iseng/tidak relevan dengan layanan bisnis (mis. tebak-tebakan, minta kode program, soal PR, topik acak di luar KB/sapaan/tanya CS). Sapaan normal (`halo`, `pagi`), tanya harga, atau tanya info produk **bukan** `isOffTopic`.
   - Jika `isOffTopic === true`: turunkan `trustLevel` (`max(1, level - 1)`), tambah `violationCount + 1`. Jika menyentuh Level `1`, set `aiLockedUntil = now + 72 jam` dan lampirkan catatan bahwa asisten AI dijeda 72 jam.

## 4. Kontrol Operator di Inbox
- `GET /api/inbox/conversations` & `GET /api/inbox/conversations/[id]/messages`: sertakan `contactTrustLevel`, `contactAiLockedUntil`, `contactViolationCount`.
- `PATCH /api/inbox/conversations/[id]/contact`: dukung `trustLevel` (`1..5`) dan `unlockAi: boolean` (jika `unlockAi: true` atau `trustLevel` dinaikkan ke `>= 2`, bersihkan `aiLockedUntil = null`; jika diset `1`, set `aiLockedUntil = now + 72h`).
- UI Inbox (`ChatThread.tsx` / `ConversationList.tsx`): tampilkan badge `Level X/5` (warna merah jika terkunci, kuning jika `<= 3`, hijau jika `4–5`) + tombol cepat **Buka Kunci / Reset Level 5** saat terkunci atau level rendah.

## 5. Pengujian
- `src/lib/ai/trustLevel.test.ts`: uji deteksi burst spam, pesan identik berulang, gibberish, penurunan level `5 -> 1` -> lock 72 jam, dan auto-recovery setelah 72 jam.
- `src/lib/ai/autoResponder.test.ts`: uji skip 0-token saat `aiLockedUntil > now`, skip LLM saat spam lokal, dan penurunan level saat `isOffTopic: true`.
- Verifikasi `npx tsc --noEmit`, `npx eslint`, `npm test`, migrasi Neon & D1, deploy `chat-sync` + `pintasend`, serta smoke test live.
