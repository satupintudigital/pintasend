# AI Bot Setup Wizard — Design

Tanggal: 2026-12-21

## Tujuan

Memudahkan tenant baru menyiapkan AI Auto-Responder lewat wizard 5 langkah di halaman `/bot/setup`. Tenant mengikuti langkah berurutan sampai selesai tanpa perlu mengisi pengaturan manual satu per satu.

## Pembagian Unit

| Unit | Tujuan | Dependensi |
| --- | --- | --- |
| `prisma/migrations/2026-12-21-ai-setup-wizard.sql` | Tabel progres wizard per tenant | Tabel `Tenant` |
| `src/lib/ai/setupWizard.ts` | Baca/tulis progres + aturan langkah | `@/lib/db` |
| `src/app/api/bot/ai-setup/route.ts` | `GET` data awal wizard, `PATCH` progres | helper di atas, `knowledgeStore`, `devices` |
| `src/components/bot/AiSetupWizard.tsx` | UI wizard 5 langkah | endpoint bot yang sudah ada |
| `src/app/(app)/bot/setup/page.tsx` | Halaman server, cek auth/izin, muat data awal | helper, `knowledgeStore`, `devices` |

## Data

Tabel baru `TenantAiSetup`:

- `tenantId` TEXT PRIMARY KEY REFERENCES `Tenant`(id) ON DELETE CASCADE
- `currentStep` INTEGER NOT NULL DEFAULT 1
- `completedAt` TIMESTAMPTZ
- `dismissedAt` TIMESTAMPTZ
- `updatedAt` TIMESTAMPTZ NOT NULL DEFAULT NOW()

Progres dianggap "pending" jika `completedAt` kosong, `dismissedAt` kosong, dan AI belum aktif (`AiBotConfig.isActive = false`). Jika pending, membuka `/bot` (oleh user dengan izin `bot:manage`) dialihkan ke `/bot/setup`.

## Endpoint `GET/PATCH /api/bot/ai-setup`

- Wajib login + izin `bot:manage`.
- `GET` mengembalikan `{ ok, canManage, tenantName, progress, config, entries, deviceReady }`.
- `PATCH` menerima `{ currentStep?, completed?, dismissed? }`.
  - `currentStep` harus bilangan bulat 1–5.
  - Minimal satu field ada; selain itu 400.
  - `completed: true` mengisi `completedAt` (jika belum ada), `dismissed: true` mengisi `dismissedAt`, `false` menghapusnya.
  - Mengembalikan `{ ok, progress }`.

## Alur Wizard (simpan otomatis per langkah)

1. **Profil Usaha**: Nama Usaha (prefill `Tenant.name`), Jenis usaha/layanan/produk (wajib, maks 600), Gaya bahasa (ramah/profesional/singkat), Jam operasional (opsional). Klik "Buat System Prompt dengan AI" memanggil `POST /api/bot/ai-config/generate-prompt` (yang sudah ada), hasilnya masuk ke kolom edit, lalu maju ke langkah 2. Tersedia juga "Isi manual saja".
2. **Periksa & Aktifkan AI**: edit Nama Persona dan System Prompt; centang Aktifkan AI (default aktif); pilih channel (`whatsapp_baileys`, `livechat`); isi kata kunci eskalasi dan pesan eskalasi. "Simpan & Lanjut" memanggil `PUT /api/bot/ai-config` lalu menyimpan `currentStep = 3`.
3. **Knowledge Base**: daftar entri yang ada + form tambah cepat (Judul, Kategori, Kata kunci, Konten) yang memanggil `POST /api/bot/knowledge`. Entri tersimpan langsung per tambah. "Lanjut" menyimpan `currentStep = 4` (boleh tanpa menambah).
4. **Uji Simulasi**: pertanyaan uji memanggil `POST /api/bot/ai-test`; tampilkan jawaban, status eskalasi, dan entri KB yang dirujuk. "Lanjut" menyimpan `currentStep = 5` (boleh dilewati).
5. **Selesai**: ringkasan (AI aktif, system prompt terisi, jumlah KB, simulasi dicoba, status device WhatsApp) dengan tautan ke `/devices` bila belum terhubung. "Selesai & Buka Auto-Reply Bot" menyimpan `completed: true`, lalu kembali ke `/bot`.

Setiap langkah punya tombol kembali ke langkah sebelumnya. Di bagian atas wizard ada tombol "Lewati dulu" yang menyimpan `dismissed: true` dan kembali ke `/bot`.

## Penanganan Error

- Error jaringan/API ditampilkan di langkah berjalan dan tidak memajukan langkah.
- Error kredit, rate limit, dan Spend Cap dari endpoint ditampilkan pesan aslinya.
- User tanpa izin `bot:manage` melihat pesan tidak punya akses (tidak dialihkan).
- Gagal membaca progres dianggap progres default (langkah 1, belum selesai).

## Pengujian

- Unit test helper: clamp/validasi langkah, aturan pending.
- Route test `GET/PATCH /api/bot/ai-setup`: 401, 403, GET sukses, PATCH valid, PATCH invalid.
- `npx tsc --noEmit` dan tes fitur via `vitest run`.
