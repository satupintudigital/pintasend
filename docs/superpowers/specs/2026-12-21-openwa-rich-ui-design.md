# Design Spec: P1.4 OpenWA Rich UI (Status/Story Composer & Album Multi-Media)

**Date:** 2026-12-21
**Status:** Approved (design) — siap masuk implementation plan
**Parent spec:** `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md` (baris 14, prioritas P1)

## 1. Latar Belakang & Tujuan

API gateway OpenWA untuk `send-album`, `status-story`, dan `deleteStatus` sudah ada di `src/lib/gateway.ts`, tetapi belum ada UI yang memakainya:

- `src/app/api/devices/[id]/status-story/route.ts` sudah bisa GET (riwayat) dan POST (kirim teks/gambar/video via URL). Belum ada endpoint hapus dan belum ada UI.
- `gateway.sendAlbum` sudah ada; belum ada kind `album` di route rich message, belum ada di Inbox maupun Campaign.
- `Campaign` hanya punya satu kolom media (`mediaType`, `mediaUrl`, `filename`); belum bisa multi-media.

Tujuan P1.4:

1. **Status/Story composer** — kirim status WhatsApp (teks, gambar, video), lihat riwayat, dan hapus status. Tersedia di halaman Devices dan Inbox.
2. **Album di Inbox** — kirim 2–10 gambar/video sebagai satu album, dari tab Album di `RichMessageModal` dan dari multi-lampiran di composer chat.
3. **Album di Campaign** — campaign bisa membawa 2–10 media dan worker mengirimnya sebagai satu album per penerima.

Tanpa perubahan skema D1. Satu migrasi Neon (kolom baru di `Campaign`).

## 2. Keputusan Desain (dari brainstorming)

| Pertanyaan | Keputusan |
| :--- | :--- |
| Lokasi Status composer | **Keduanya**: halaman Devices dan Inbox |
| Album di Campaign | **Dukung penuh**: banyak media per campaign, kirim satu album per penerima |
| Cara kirim album di Inbox | **Dua-duanya**: tab Album di `RichMessageModal` + multi-lampiran di composer |
| Fitur Status | **Composer + Riwayat + Hapus** |

## 3. Bagian A — Status/Story Composer

### 3.1 Komponen bersama `StatusComposerModal`

Lokasi: `src/components/status/StatusComposerModal.tsx` (client component).

Props:

```ts
interface StatusComposerModalProps {
  open: boolean;
  onClose: () => void;
  /** Kunci device (dipakai di halaman Devices). Kosong = pengguna pilih device. */
  deviceId?: string;
  /** Device siap pakai untuk dropdown (dipakai di Inbox). */
  devices?: Array<{ id: string; label: string }>;
}
```

Perilaku:

- **Pemilih device**
  - Di halaman Devices: device terkunci (label ditampilkan, tidak bisa diganti).
  - Di Inbox: dropdown device milik tenant dengan `status === "ready"`. Bila tidak ada, tampilkan pesan "Belum ada device siap" dan tombol kirim nonaktif.
- **Tab Konten** (judul: Teks, Gambar, Video):
  - **Teks**: textarea teks wajib + pilihan warna latar (beberapa preset hex, default dari gateway).
  - **Gambar**: upload satu file gambar + caption opsional + pratinjau kecil.
  - **Video**: upload satu file video + caption opsional + nama file.
- **Upload**: pakai `POST /api/inbox/attachments` yang sudah ada (batas 10 MB, kuota storage, rate limit). Respons `{ url, type, filename, mimetype, size }` dipakai untuk kirim status. Hanya terima `type === "image"` untuk tab Gambar dan `type === "video"` untuk tab Video.
- **Kirim**: `POST /api/devices/[id]/status-story` dengan body:
  - Teks: `{ type: "text", text, backgroundColor }`
  - Gambar: `{ type: "image", url, caption }`
  - Video: `{ type: "video", url, caption }`
  - Saat sukses: tampilkan notifikasi singkat, muat ulang tab Riwayat, reset form.
- **Tab Riwayat**
  - Memuat `GET /api/devices/[id]/status-story`. Daftar status tampil dengan jenis (teks/gambar/video), isi/caption singkat, dan waktu bila tersedia dari gateway.
  - Tombol **Hapus** per item → `DELETE /api/devices/[id]/status-story/[statusId]`. Setelah sukses, item hilang dari daftar.
  - Konfirmasi hapus sederhana (tombol berubah "Yakin hapus?" atau dialog konfirmasi).
- **Error gateway 501** (fitur belum didukung gateway): tampilkan pesan jelas di modal, mis. "Gateway belum mendukung fitur status." Jangan crash. Route GET/POST/DELETE memetakan `GatewayError` 501 ke status 501.
- **Loading & error**: semua aksi punya state sibuk, tombol nonaktif saat proses berjalan, pesan error di dalam modal.

### 3.2 Endpoint hapus status (baru)

File: `src/app/api/devices/[id]/status-story/[statusId]/route.ts`

- Auth: `requireInboxPrincipal()` (sama dengan route GET/POST).
- Cek device milik tenant (`Device` dengan `id` dan `tenantId`); 404 bila tidak ada.
- Panggil `gateway.deleteStatus(device.sessionId, statusId)`.
- Respons: `{ ok: true, data: { success: true } }`.
- Error: `GatewayError` → 502 (atau 501 bila gateway 501); lainnya 500.

### 3.3 Perubahan route `status-story` POST

- Terima field `backgroundColor` dan `font` (opsional, angka) untuk `type: "text"`; teruskan `font` ke `gateway.sendStatusText` bila ada.
- Pastikan `GatewayError` 501 dipetakan ke 501 pada POST juga (GET sudah melakukannya).
- Validasi tabung: tipe `image`/`video` wajib `url`; tipe lain jatuh ke teks. (Perilaku saat ini dipertahankan.)

### 3.4 Titik masuk UI

- **Halaman Devices** (`src/app/(app)/devices/page.tsx`): tombol **Status** pada aksi device (dekat tombol kirim cepat). Membuka `StatusComposerModal` dengan `deviceId` device tersebut.
- **Inbox** (`src/components/inbox/ChatThread.tsx` toolbar): tombol **Status** membuka modal yang sama, dengan `devices` = daftar device `ready` tenant (diambil dari `GET /api/devices`, di-cache di komponen dan dimuat saat modal pertama dibuka).

## 4. Bagian B — Album di Inbox

### 4.1 Kind `album` di route rich message

File: `src/app/api/inbox/conversations/[id]/messages/rich/route.ts`

Body:

```json
{
  "kind": "album",
  "caption": "opsional",
  "media": [
    { "type": "image", "url": "https://...", "mimetype": "image/jpeg", "filename": "a.jpg" },
    { "type": "video", "url": "https://...", "mimetype": "video/mp4", "filename": "b.mp4" }
  ]
}
```

Validasi (sebelum memanggil gateway, setelah cek send gate & kanal `whatsapp_baileys`):

- `media` harus array dengan panjang **2–10**.
- Setiap item: `url` string non-kosong (http/https), `type` `"image"` atau `"video"`. Tolak item tak valid dengan 400 dan pesan yang menyebut item ke berapa.
- `caption` opsional, string, dipangkas.
- Bila gagal validasi → 400, pesan bahasa Indonesia yang jelas.

Konversi panggilan: `gateway.sendAlbum(sessionId, chatId, { media: [...], caption })`, dengan pemetaan item → `{ type, url, mimetype, caption? }` (caption hanya dikirim di level album, bukan per item, kecuali nanti gateway minta). `extId = res?.messageId ?? res?.id ?? null`.

Pencatatan setelah kirim (sama dengan kind lain):

- `insertMessageLog` dengan `type: "image"`, `body: caption || "🖼️ Album (N media)"`, `quotaCount: 1`.
- `publishRealtimeEvent` `message.created` dengan payload yang sama (body, type).
- Respons `201 { ok: true, data: { id, body, type } }`.

### 4.2 Tab Album di `RichMessageModal`

File: `src/components/inbox/RichMessageModal.tsx`

- Tambah `RichTab = "poll" | "location" | "contact" | "album"`.
- Grid tab menjadi 4 kolom. Ikon baru dari `@phosphor-icons/react` (mis. `Images`).
- Isi tab Album:
  - Input file `multiple` dengan `accept="image/*,video/*"`.
  - Tiap file divalidasi (≤ 10 MB, tipe image/video) lalu diunggah ke `POST /api/inbox/attachments` satu per satu; tampilkan progress per file dan daftar pratinjau (nama file + tombol hapus).
  - Batas total 10 file; file ke-11 ditolak dengan pesan.
  - Textarea caption opsional.
  - Tombol kirim nonaktif bila jumlah media < 2 atau masih ada upload berjalan.
- Submit mengirim `{ kind: "album", caption, media: [{ type, url, mimetype, filename }] }` ke route rich.
- State album di-reset saat modal ditutup (dan setelah sukses).

### 4.3 Multi-lampiran di composer Inbox

File: `src/components/inbox/ChatThread.tsx`

- Ganti state `attachment: PendingAttachment | null` menjadi `attachments: PendingAttachment[]` (maks 10).
- `handleFileSelect` menerima banyak file (`input multiple`), memvalidasi tiap file (≤ 10 MB), mengunggah satu per satu (berurutan) dan menambahkan ke daftar. File gagal ditampilkan sebagai error, file lain tetap masuk. Progress: tombol lampiran menampilkan state `uploading`.
- Area lampiran menampilkan daftar chip pratinjau dengan tombol hapus per item.
- Aturan kirim di `handleSend` / `sendMessageText`:
  - **0 lampiran** → pesan teks biasa (seperti sekarang).
  - **1 lampiran** → kirim lewat route pesan biasa (`/messages`), sama seperti sekarang (`type`, `mediaUrl`, `filename`, `mimetype`).
  - **> 1 lampiran** dan semuanya image/video → kirim lewat `/messages/rich` dengan `kind: "album"` dan `caption` = teks composer. Ini hanya bila balasan diizinkan (bukan catatan internal) dan kanal WhatsApp. Bila catatan internal atau kanal non-WA: tolak kirim dan tampilkan pesan "Album hanya untuk balasan WhatsApp. Kurangi jadi 1 lampiran atau hapus catatan internal."
  - **> 1 lampiran** dan ada audio/dokumen → tolak dengan pesan "Album hanya mendukung gambar dan video." (pengguna kurangi lampiran).
  - Bila ada teks dan tidak ada lampiran → teks biasa.
- Setelah sukses album: kosongkan composer teks dan daftar lampiran; pesan baru muncul di thread lewat realtime/refresh yang sudah ada (gunakan `onRefreshList()` + muat ulang seperti jalur pesan biasa bila perlu).
- Catatan: `sendMessageText` dipakai oleh kirim biasa. Untuk album, tambahkan jalur terpisah (mis. `sendAlbumMessage(caption)`) agar tidak mengubah perilaku teks.

## 5. Bagian C — Album di Campaign

### 5.1 Skema Neon

Migrasi baru: `prisma/migrations/2026-12-21-campaign-media-items.sql`

```sql
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "mediaItemsJson" JSONB;
```

- `prisma/schema.prisma`: tambah `mediaItemsJson Json?` di model `Campaign`, komentar bahwa ini daftar `{ type, url, mimetype, filename }`.
- Kolom lama `mediaType`, `mediaUrl`, `filename` tetap ada untuk kompatibilitas campaign lama dan campaign bermedia tunggal.
- Tidak ada perubahan D1.

### 5.2 Validasi payload bersama

File baru: `src/lib/campaigns/mediaItems.ts`

```ts
export interface CampaignMediaItem {
  type: "image" | "video";
  url: string;
  mimetype?: string;
  filename?: string;
}

export function parseCampaignMediaItems(raw: unknown): { ok: true; items: CampaignMediaItem[] } | { ok: false; error: string };
export function normalizeCampaignMediaInput(input: {
  mediaType?: unknown; mediaUrl?: unknown; filename?: unknown; mediaItems?: unknown;
}): ...;
```

Aturan:

- Bila `mediaItems` ada: harus array 2–10; tiap item `url` http/https dan `type` `"image"`/`"video"`; trim; tolak item tidak valid dengan pesan per indeks.
- Bila `mediaItems` tidak ada tapi `mediaType` + `mediaUrl` ada: pertahankan perilaku lama (foto/video/audio/dokumen tunggal).
- Keduanya tidak boleh bersaing: bila `mediaItems` terisi, abaikan `mediaType`/`mediaUrl`/`filename` (set null/atur sesuai migrasi) agar worker memilih jalur album. Dokumen saat ini: helper mengembalikan salah satu mode: `{ mode: "album", items }`, `{ mode: "single", mediaType, mediaUrl, filename }`, atau `{ mode: "none" }`.
- Tambahkan test unit Vitest di `src/lib/campaigns/mediaItems.test.ts`.

### 5.3 API Campaign

File: `src/app/api/campaigns/route.ts` (POST) dan `src/app/api/campaigns/[id]/route.ts` (GET). Saat ini tidak ada PATCH campaign, jadi tidak ada perubahan PATCH.

- POST: terima `mediaItems`. Bila valid, simpan `mediaItemsJson: items` dan kosongkan `mediaType`/`mediaUrl`/`filename`. Bila `mediaItems` ada tapi tidak valid → 400 dengan pesan helper. Tetap dukung `mediaType` + `mediaUrl` lama.
- GET detail (`/api/campaigns/[id]`): ikut kembalikan `mediaItemsJson` agar UI detail bisa menampilkan jumlah media album.

### 5.4 Worker `workers/campaign-dispatch/worker.js`

Saat dispatch satu penerima:

- Baca `campaign.mediaItemsJson` dan `campaign.mediaUrl`.
- **Bila album** (`mediaItemsJson` array ≥ 2):
  - Panggil `gatewaySend(env, device.sessionId, "send-album", { chatId: recipient.chatId, media: items, caption: applyFootnote ? withFootnote(caption, footnote(env)) : caption })`.
  - Item media dikirim apa adanya `{ type, url, mimetype, filename? }` (gateway memakai `type`, `url`, `mimetype`).
  - Caption kosong: jangan kirim caption (sama seperti jalur media saat ini).
- **Selain itu**: perilaku lama (media tunggal via `send-<mediaType>`, atau teks).
- Query pemilihan campaign di sekitar baris 225 memakai daftar kolom eksplisit; tambahkan `"mediaItemsJson"` ke daftar itu.
- Error SQL JSONB: pastikan hasil `mediaItemsJson` bisa berupa object (pg parse JSONB) — normalisasi dengan `Array.isArray`.

### 5.5 UI `CampaignPanel`

File: `src/components/dashboard/CampaignPanel.tsx`

- Opsi media di form buat campaign: **Tanpa media**, **Media tunggal** (seperti sekarang: URL), **Album (2–10 file)**.
  - Mode Album: beberapa input file (`multiple`, `accept="image/*,video/*"`), upload ke `/api/inbox/attachments`, daftar pratinjau dengan hapus, batas 10, minimal 2 untuk submit. Simpan sebagai `mediaItems` di state.
  - Mode Media tunggal tetap seperti sekarang (input URL + pilihan tipe) — perilaku lama dipertahankan.
- Saat submit: jika mode album, kirim `mediaItems`; jangan kirim `mediaType`/`mediaUrl`. Jika tunggal, kirim seperti lama. Reset state setelah sukses.
- Batas 10 MB per file dan pesan error upload mengikuti endpoint attachments.

## 6. Error & Pesan Penting

| Kondisi | Status | Pesan |
| :--- | :--- | :--- |
| Gateway belum dukung fitur (501) | 501 | "Gateway belum mendukung fitur ini." |
| Media album < 2 atau > 10 | 400 | "Album harus berisi 2–10 media." |
| Item media tidak valid | 400 | "Media ke-N tidak valid: type harus image/video dan URL wajib http/https." |
| Upload > 10 MB | 413 (dari endpoint) | "Ukuran file maksimal 10 MB" |
| Kuota storage penuh | 413 | dari endpoint attachments |
| Composer: album + catatan internal / kanal non-WA | — (client) | "Album hanya untuk balasan WhatsApp..." |
| Composer: album dengan audio/dokumen | — (client) | "Album hanya mendukung gambar dan video." |

## 7. Pengujian

- **Unit (Vitest)**
  - `src/lib/campaigns/mediaItems.test.ts`: album valid, album terlalu sedikit/banyak, item invalid, mode tunggal, mode none, mediaItems mengalahkan mediaType/mediaUrl.
  - Validasi album di helper murni (jika validasi media rich dipisah ke helper, mis. `src/lib/inbox/album.ts`, tambahkan `album.test.ts`). Disarankan memisah validasi ke helper agar mudah diuji tanpa route.
- **Yang sudah ada harus tetap hijau** (`npm test` / `vitest run` terbatas, `tsc --noEmit`, `npm run lint`).
- **Manual (tidak otomatis)**: kirim status teks/gambar/video, lihat riwayat, hapus; kirim album dari modal dan composer; buat campaign album dan jalankan; cek error 501 di gateway.

## 8. Di Luar Ruang Lingkup

- Dukungan `base64` untuk status (gateway mendukung, tetapi UI memakai URL dari endpoint attachments).
- Album untuk kanal selain `whatsapp_baileys`.
- Edit caption setelah kirim, jadwal status, atau status lebih dari satu device sekaligus.
- Perubahan gateway OpenWA di VPS.
- Perubahan D1.

## 9. Daftar File

Baru:
- `src/components/status/StatusComposerModal.tsx`
- `src/app/api/devices/[id]/status-story/[statusId]/route.ts`
- `src/lib/campaigns/mediaItems.ts` + `mediaItems.test.ts`
- `src/lib/inbox/album.ts` + `album.test.ts` (validasi album bersama untuk route rich)
- `prisma/migrations/2026-12-21-campaign-media-items.sql`

Diubah:
- `src/app/api/devices/[id]/status-story/route.ts` (font, 501 POST)
- `src/app/(app)/devices/page.tsx` (tombol Status)
- `src/app/api/inbox/conversations/[id]/messages/rich/route.ts` (kind album)
- `src/components/inbox/RichMessageModal.tsx` (tab Album)
- `src/components/inbox/ChatThread.tsx` (tombol Status + multi-lampiran)
- `prisma/schema.prisma` (kolom `mediaItemsJson`)
- `src/app/api/campaigns/route.ts` (+ `[id]/route.ts` bila ada) (mediaItems)
- `workers/campaign-dispatch/worker.js` (kirim album)
- `src/components/dashboard/CampaignPanel.tsx` (mode Album)
- `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md` (tandai P1.4 selesai setelah implementasi; baris 14)
