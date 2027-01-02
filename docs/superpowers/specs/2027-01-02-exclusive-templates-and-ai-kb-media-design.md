# Design Spec — Template Persona Eksklusif (Approval Superadmin) & AI Kirim Gambar dari Knowledge Base (R2)

**Tanggal:** 2027-01-02  
**Status:** Disetujui  
**Konteks:** Lanjutan dari `docs/superpowers/specs/2027-01-02-demo-hotel-ayani-persona-design.md` (Ayani Hotel Banda Aceh di tenant `PintaSend Demo`).

## 1. Tujuan

1. Memastikan paket template persona khusus (diawali `hotel_ayani`) **hanya tersedia untuk tenant `PintaSend Demo` atau tenant lain yang telah di-approve secara eksplisit oleh superadmin**.
2. Menambahkan kemampuan **AI mengirim gambar secara otomatis** (banner promo, paket, kamar, fasilitas) dari lampiran pada `KnowledgeEntry` melalui Cloudflare R2 (`PINTSEND_MEDIA`), baik di WhatsApp Baileys maupun Livechat, lengkap dengan UI manajemen di `/bot` dan banner promo asli Ayani Hotel yang di-rehost ke R2.

## 2. Ruang Lingkup & Bukan Ruang Lingkup

**Termasuk:**
- Migrasi PostgreSQL idempoten: `Tenant.approvedPersonaTemplatesJson` dan `KnowledgeEntry.mediaUrlsJson` + sinkronisasi `prisma/schema.prisma`.
- Gating template eksklusif pada `personaTemplates.ts`, `demoPersonaAccess.ts`, `demoPersonaSwitch.ts`, `autoResponder.ts` (`#persona list` / `#persona <alias>`), `/api/bot/demo-persona`, `/api/bot/demo-persona/switch`, `/api/platform/tenants/[id]/demo-persona` (GET/POST/PUT).
- UI toggle **Approve / Cabut Akses** template eksklusif di `DemoPersonaSwitcherCard.tsx` (mode superadmin `/platform/tenants/[id]`).
- Endpoint upload gambar KB `POST /api/bot/knowledge/media` (ke R2 `PINTSEND_MEDIA`), dukungan `mediaUrls` pada `knowledgeStore.ts`, `POST /api/bot/knowledge`, `PATCH /api/bot/knowledge/[id]`.
- UI lampiran gambar di `AiKnowledgePanel.tsx` (upload ke R2 atau URL, caption opsional, preview thumbnail, hapus, maks. 5 gambar per entri).
- Seleksi & validasi ketat `mediaUrls` dari output LLM (maks. 2 gambar, hanya allowlist URL dari entri KB relevan) + pengiriman 0/1/2 gambar di `autoResponder.ts` (termasuk FAQ Instan direct reply).
- Pengambilan banner promo/paket/kamar/fasilitas dari `https://ayanihotel.com/`, upload ke R2 `PINTSEND_MEDIA`, dan pembaruan `prisma/seed-demo-hotel-ayani.mjs`.

**Tidak termasuk:**
- Migrasi D1 `KnowledgeVector` (metadata `mediaUrls` di-hydrate dari cache KV `ai_kb_active` saat `kbEntriesOverride` dipakai).
- Pembuatan video/dokumen otomatis oleh LLM (hanya `image` untuk iterasi ini).
- Perubahan logika otorisasi `canSwitchDemoPersona` dasar selain penambahan filter akses per-template.
- Mengubah atau menghapus perubahan WIP lain di working tree.

## 3. Skema Database

File migrasi baru: `prisma/migrations/2027-01-02-tenant-approved-templates-and-kb-media.sql`

```sql
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "approvedPersonaTemplatesJson" TEXT NOT NULL DEFAULT '[]';

ALTER TABLE "KnowledgeEntry"
  ADD COLUMN IF NOT EXISTS "mediaUrlsJson" TEXT NOT NULL DEFAULT '[]';
```

Sinkronisasi pada `prisma/schema.prisma`:
- `Tenant`: `approvedPersonaTemplatesJson String @default("[]")`
- `KnowledgeEntry`: `mediaUrlsJson String @default("[]")`

## 4. Fitur 1 — Template Persona Eksklusif & Approval Superadmin

### 4.1 Model Akses
- Pada `PersonaTemplateRecord` (`src/lib/ai/personaTemplates.ts`), tambah field opsional:
  ```ts
  exclusive?: boolean;
  ```
- Set `exclusive: true` pada template `hotel_ayani`. Template lain tetap default (`false` / tersedia untuk semua tenant yang diizinkan switching).
- Helper baru di `src/lib/ai/demoPersonaAccess.ts`:
  - `approvedTemplatesCacheKey(tenantId)` → `tenant:cfg:${tenantId}:approved_templates`
  - `getApprovedPersonaTemplates(tenantId)` → baca dari KV (TTL 3600s), fallback query `SELECT "approvedPersonaTemplatesJson" FROM "Tenant" WHERE id = $1`, kembalikan `string[]` unik lowercase.
  - `setApprovedPersonaTemplates(tenantId, templateKeys)` → validasi semua key ada di `PERSONA_TEMPLATES`, simpan JSON ke `Tenant.approvedPersonaTemplatesJson`, invalidasi KV `approved_templates` dan `ai_bot`.
  - `canTenantUsePersonaTemplate(template, tenantId, approvedKeys)`:
    - `true` jika `!template.exclusive`
    - `true` jika `isPlatformDemoTenant(tenantId)`
    - `true` jika `approvedKeys.includes(template.key)`
    - selain itu `false`.
  - `listPersonaTemplatesForTenant(tenantId, approvedKeys)` → filter `listPersonaTemplates()` menggunakan `canTenantUsePersonaTemplate`.

### 4.2 Enforcement di API & Perintah `#persona`
- `GET /api/bot/demo-persona`: muat `approvedKeys`, kembalikan hanya template yang lolos `listPersonaTemplatesForTenant`.
- `POST /api/bot/demo-persona/switch`: cek `canTenantUsePersonaTemplate`; jika ditolak kembalikan HTTP `403` `{ ok: false, error: "Template persona ini memerlukan persetujuan superadmin." }`.
- `GET /api/platform/tenants/[id]/demo-persona`: kembalikan seluruh template beserta field tambahan `isExclusive: boolean`, `isApprovedForTenant: boolean`, `canUseForTenant: boolean`.
- `PUT /api/platform/tenants/[id]/demo-persona` *(baru, platform admin only)*:
  - Body Zod: `{ templateKey: string, approved: boolean }` (atau `{ approvedTemplateKeys: string[] }`; gunakan `{ templateKey: z.string().min(1), approved: z.boolean() }` agar atomic per-toggle).
  - Menambah atau mencabut `templateKey` dari `approvedPersonaTemplatesJson` tenant `[id]`, menolak template yang tidak ada (`400`).
- `POST /api/platform/tenants/[id]/demo-persona`: wajib cek `canTenantUsePersonaTemplate`; jika template eksklusif belum di-approve pada tenant tersebut, kembalikan `403` `{ ok: false, error: "Approve akses template eksklusif ini terlebih dahulu untuk tenant ini." }`.
- `applyDemoPersonaTemplate({ tenantId, templateKey, ... })`: menerima validasi internal (melempar `new Error("TEMPLATE_NOT_APPROVED")` bila belum lolos `canTenantUsePersonaTemplate` kecuali eksplisit dilewati oleh caller terverifikasi; default **selalu cek**).
- `switchConversationToTemplate({ tenantId, conversationId, alias })`: cek `canTenantUsePersonaTemplate`; bila ditolak kembalikan `{ ok: false, error: "TEMPLATE_NOT_APPROVED" }` (dan tetap idempoten untuk `DEMO_ONLY` / `TEMPLATE_NOT_FOUND`).
- `formatPersonaListReply(activeTemplateKey, allowedTemplates?)`: menerima daftar template opsional agar `#persona list` hanya menampilkan template yang diizinkan untuk tenant tersebut.

### 4.3 UI Superadmin (`DemoPersonaSwitcherCard.tsx`)
- Saat `apiBasePath` adalah `/api/platform/tenants/[id]/demo-persona` (mode platform admin):
  - Tampilkan badge **`Eksklusif`** pada kartu template dengan `isExclusive === true`.
  - Tampilkan status & tombol **`Approve Akses`** / **`Cabut Akses`** yang memanggil `PUT /api/platform/tenants/[id]/demo-persona`.
  - Nonaktifkan tombol *Terapkan Persona* bila template terpilih memiliki `canUseForTenant === false`, disertai pesan singkat untuk meng-approve terlebih dahulu.
- Pada halaman `/bot` tenant biasa, `GET /api/bot/demo-persona` tidak pernah mengembalikan template eksklusif yang belum di-approve.

## 5. Fitur 2 — AI Kirim Gambar dari Knowledge Base (R2)

### 5.1 Struktur & Validasi `mediaUrls`
```ts
export interface KnowledgeMediaItem {
  url: string;
  caption?: string;
}
```
- Disimpan di `KnowledgeEntry.mediaUrlsJson` (`TEXT NOT NULL DEFAULT '[]'`).
- Aturan sanitasi terpusat (`sanitizeKnowledgeMediaItems()` di `src/lib/ai/knowledgeMedia.ts`):
  - Maksimal **5 item** per entri KB.
  - `url` wajib string valid yang diawali `https://` atau `/api/media/`. Tolak `javascript:`, `data:`, `http://` polos, atau string kosong.
  - `caption` opsional, di-trim maks. 200 karakter.
  - Deduplikasi berdasarkan `url`.
- `KnowledgeEntryRecord` (`src/lib/ai/knowledgeStore.ts`) menyertakan `mediaUrls?: KnowledgeMediaItem[]` (default `[]`).

### 5.2 Endpoint Upload Gambar KB (`POST /api/bot/knowledge/media`)
- Auth: `bot:manage` + tenant aktif.
- Rate limit: `kb-media:${tenantId}:${userId}` (20/menit).
- Validasi file: `multipart/form-data`, maks. **5 MB**, hanya `image/jpeg`, `image/png`, `image/webp`, `image/gif`.
- Cek kuota storage tenant via `checkStorageQuota(tenantId, sizeBytes)` (fail-open sesuai pola `attachments/route.ts`).
- Object key R2: `kb/${tenantId}/${assetId}.${ext}` (valid via `isValidObjectKey` dan dilayani otomatis oleh `GET /api/media/[...key]`).
- Simpan via `putObjectToDefault()`, catat `MediaAsset` (`source: "knowledge_base"`).
- Respons: `201` `{ ok: true, url: buildMediaProxyUrl(assetId), filename, mimeType, sizeBytes }`. (Dan untuk banner seed yang di-upload langsung ke R2 tanpa `MediaAsset`, `GET /api/media/kb/${tenantId}/ayani-<slug>.<ext>` langsung melayani objek dari `PINTSEND_MEDIA`.)

### 5.3 Pembaruan API & UI Knowledge Base
- `POST /api/bot/knowledge` dan `PATCH /api/bot/knowledge/[id]`: terima `mediaUrls` opsional (`{ url, caption? }[]`, maks. 5), sanitasi via `sanitizeKnowledgeMediaItems`, simpan ke `mediaUrlsJson`, invalidasi `ai_kb_active`.
- `src/components/bot/AiKnowledgePanel.tsx`:
  - Di form tambah/edit entri KB, tambahkan bagian **Lampiran Gambar (Opsional)**:
    - Input file (`accept="image/jpeg,image/png,image/webp,image/gif"`) → upload ke `POST /api/bot/knowledge/media`.
    - Opsi tambah URL manual (`https://...` atau `/api/media/...`).
    - Input caption opsional per gambar.
    - Preview thumbnail kecil + tombol hapus per gambar (disabled jika sudah 5).
  - Pada baris tabel/daftar KB, tampilkan badge kecil ikon gambar + jumlah bila `entry.mediaUrls.length > 0`.

### 5.4 Seleksi LLM, Allowlist Ketat & Pengiriman (`autoResponder.ts`)
- **Hydration tanpa migrasi D1:** saat `kbEntriesOverride` dipakai (dari vector pack D1), hydrate `mediaUrls` dari `listKnowledgeEntries(tenantId, true)` (membaca KV cache `ai_kb_active`, 0 query Neon) berdasarkan `id`.
- **Prompt LLM:**
  - Bila ada entri di `relevant` yang memiliki `mediaUrls`, tambahkan blok daftar gambar tersedia:
    ```
    === GAMBAR PENDUKUNG TERSEDIA (pilih maks 2 URL yang relevan jika membantu menjawab) ===
    - URL: https://... | Konteks: <title> | Caption: <caption>
    ```
  - Perluas skema JSON output yang diminta ke LLM:
    `{"reply":"...","shouldEscalate":false,"isOffTopic":false,"leadCapture":null,"mediaUrls":[]}`
  - Instruksi: hanya sertakan `mediaUrls` jika gambar benar-benar relevan dengan pertanyaan pengguna (mis. tanya promo, paket wedding/birthday/steamboat, tipe kamar, fasilitas); jangan sertakan gambar bila pertanyaan tidak terkait.
- **Filter allowlist ketat (`selectValidatedMediaUrls`):**
  - Bangun `Map<url, caption>` hanya dari `mediaUrls` pada `relevant` entries (atau `faqMatch.entry` untuk FAQ Instan direct reply).
  - Buang URL apa pun dari output LLM yang tidak ada di allowlist.
  - Deduplikasi dan potong maks. **2 item**.
- **Pengiriman (`sendReplyWithOptionalMedia`):**
  - `0` gambar → `sendAndRecordBotMessage(input, finalReply)`.
  - `1` gambar → `sendAndRecordBotMessage(input, finalReply, { mediaUrl: media[0].url, mediaType: "image" })` (gambar dengan `finalReply` sebagai caption).
  - `2` gambar → kirim pesan 1 (`mediaUrl: media[0].url`, `mediaType: "image"`, `body: finalReply`), lalu kirim pesan 2 (`mediaUrl: media[1].url`, `mediaType: "image"`, `body: media[1].caption ?? ""`). Jika pesan 1 gagal, jangan gagal diam-diam — catat log error dan fallback kirim teks saja.
- **FAQ Instan direct reply:** bila `faqMatch.entry` yang di-hydrate memiliki `mediaUrls`, gunakan `sendReplyWithOptionalMedia` dengan maks. 2 gambar dari entri tersebut.

### 5.5 Re-host Banner Promo Ayani Hotel ke R2 & Seed Update
- Saat eksekusi plan, ambil gambar featured/konten asli dari `https://ayanihotel.com/wp-json/wp/v2/posts?_embed=1` dan `/pages?_embed=1` (promo of the day, steamboat, romantic dinner, karaoke, cooking class, table manner, wedding, birthday, meeting/ballroom, magnolia cafe, dan kamar Standard/Superior/Business bila tersedia).
- Upload gambar yang valid (status HTTP 200, image content-type) ke bucket R2 `PINTSEND_MEDIA` dengan key `kb/00000000-0000-7000-8000-000000000001/ayani-<slug>.<ext>` menggunakan `npx wrangler r2 object put --remote`.
- Tautkan URL permanen `https://pintasend.id/api/media/kb/00000000-0000-7000-8000-000000000001/ayani-<slug>.<ext>` + caption singkat Bahasa Indonesia ke field `mediaUrls` pada setiap entri terkait di `prisma/seed-demo-hotel-ayani.mjs`.
- Jalankan migrasi SQL, jalankan seed idempoten 2x, dan invalidasi cache KV.

## 6. Strategi Pengujian & Verifikasi

1. **Template eksklusif:**
   - `personaTemplates.test.ts`: `hotel_ayani` memiliki `exclusive: true`; `listPersonaTemplatesForTenant` menyembunyikannya untuk tenant biasa tanpa approval dan menampilkannya untuk `PintaSend Demo` maupun tenant yang di-approve.
   - `demoPersonaAccess.test.ts`: unit test `canTenantUsePersonaTemplate` dan `listPersonaTemplatesForTenant`.
   - `demoPersonaSwitch.test.ts`: menolak `TEMPLATE_NOT_APPROVED` pada tenant non-approved; mengizinkan bila approved.
   - `src/app/api/platform/tenants/[id]/demo-persona/route.test.ts`: test GET metadata `isExclusive`/`isApprovedForTenant`, PUT approve/revoke, dan POST enforcement.
2. **AI kirim gambar:**
   - `src/lib/ai/knowledgeMedia.test.ts`: sanitasi URL (`https://`, `/api/media/` diterima; `http://`, `javascript:`, `data:` ditolak), deduplikasi, batas 5 item, allowlist filter LLM + batas 2 item.
   - `src/lib/ai/autoResponder.test.ts`: verifikasi pengiriman 0, 1 (image+caption), dan 2 gambar (image1+caption, image2+kbCaption), serta URL halusinasi dibuang.
3. **Seed & Deploy:**
   - `node --check` & `--dry-run` pada `prisma/seed-demo-hotel-ayani.mjs`.
   - Migrasi DB live + upload R2 + seed 2x + invalidasi KV + clean worktree deploy & `/api/health`.
