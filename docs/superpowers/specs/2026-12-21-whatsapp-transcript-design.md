# Kirim Transkrip Chat via WhatsApp — Design

**Date:** 2026-12-21  
**Status:** Approved

## Tujuan

Klien uji coba belum punya akses dashboard, dan email belum berjalan. Transkrip percakapan
dikirim lewat WhatsApp, baik dari Inbox (percakapan WA) maupun dari Livechat saat sesi
berakhir.

## Komponen

### 1. `src/lib/whatsappTranscript.ts`
- `buildWhatsappTranscriptParts(input)` — teks polos WhatsApp: judul, kontak, jumlah pesan,
  lalu tiap pesan `[waktu] *pengirim*:` + isi. Catatan internal tidak ikut. Pesan tanpa isi
  ditulis `[tipe]`.
- Teks panjang dipecah per bagian maksimal `TRANSCRIPT_MAX_CHARS` (default 3500). Bila lebih
  dari satu bagian, tiap bagian diberi awalan `(Bagian i/n)`.
- `sendWhatsappTranscript(input)` — kirim tiap bagian berurutan via `gateway.sendText`.
  Mengembalikan `{ ok, parts, messageIds, error? }` tanpa melempar error.

### 2. `src/lib/transcriptMessages.ts`
- `loadConversationTranscriptMessages(tenantId, conversationId)` — baca `MessageLog`
  (D1-first, fallback Neon), tanpa internal note, urut naik, maks 200 pesan, plus nama agen
  dari tabel `User`.

### 3. Inbox WhatsApp
- Route baru `POST /api/inbox/conversations/[id]/messages/transcript`, body `{ to?: string }`.
  - Cek principal inbox, akses lihat percakapan, dan kanal `whatsapp_baileys`.
  - Nomor tujuan default = `externalThreadId` percakapan; divalidasi dengan `normalizeChatId`.
  - Tidak terkena operator send gate, jadi percakapan `resolved` tetap bisa dikirim transkrip.
  - Kirim lewat device percakapan (`channelExternalId`).
  - Catat pesan keluar di thread (`📄 Transkrip percakapan dikirim ke 62… (N pesan)`),
    `quotaCount: 1`, lalu publish event realtime.
  - Respons `201 { ok, data: { sentTo, parts, messages, logId } }`.
- UI: tombol **Transkrip** di toolbar `ChatThread` + modal `SendTranscriptModal` (input nomor
  WA tujuan, default nomor kontak).

### 4. Livechat
- Standalone webchat (`StandaloneWebchatClient.tsx`) dan widget `public/widget/v1.js`:
  opsi akhir sesi menjadi "Kirim transkrip percakapan ke WhatsApp" dengan input nomor WA.
- `POST /api/public/livechat/end` menerima `whatsapp` (dan tetap menerima `email` sebagai
  cadangan). Bila `sendTranscript` dan nomor WA valid: cari device siap tenant via
  `resolveReadyDeviceForTenant`, lalu kirim via `sendWhatsappTranscript`.
- Bila nomor WA tidak valid atau device tidak siap, sesi tetap berakhir dan respons berisi
  `transcriptSent: false` + `transcriptError`.

### 5. Spec induk
- `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md`: tambah checklist Go Live,
  baris matriks baru, dan bagian P1.5.

## Error Handling
- Nomor WA tidak valid → 400 (Inbox) / `transcriptError` (Livechat).
- Percakapan belum punya pesan → 400 (Inbox) / pesan "Tidak ada pesan" (Livechat).
- Gateway gagal → 502 (Inbox) / `transcriptSent: false` (Livechat).
- Device belum siap (Livechat) → `transcriptSent: false` dengan pesan jelas.

## Testing
- Unit test `whatsappTranscript.test.ts`: format pengirim, tanpa internal note, pemecahan
  bagian, pesan kosong.
- `tsc --noEmit` dan ESLint file berubah.
