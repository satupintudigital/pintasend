# Notification Template & Integration Wizard — Design

Tanggal: 2026-12-26

## Tujuan

Menyediakan wizard pembuatan **Template Notifikasi & Integrasi** (`/integrasi` dan `/integrasi/wizard`) agar tenant dapat menyiapkan pesan peringatan, alert IoT/device down, monitoring server, middleware (n8n, Grafana, Uptime Kuma, Make, Zapier), serta 6 contoh use case di `/docs/use-cases` — lengkap dengan:

1. Dua jalur trigger: **Inbound Webhook URL** (tanpa header Bearer) dan **REST API** (`POST /v1/messages/send-template` dengan API Key).
2. **Kombinasi otomatis dengan AI Chat Asisten** (Opsi 1): saat notifikasi non-sensitif terkirim, konteks ringkas disimpan sementara di KV (TTL 24 jam) sehingga ketika penerima membalas, AI Chat Asisten mengetahui konteks notifikasi terakhir dan dapat diarahkan ke Persona AI terkait.
3. **Sample integrasi siap pakai & checklist *Next Step*** di akhir wizard untuk pengiriman ke nomor user maupun grup WhatsApp tertentu.

Modul ini berdiri sendiri dan **tidak mengubah** tabel `TenantWhatsAppTemplate` yang dipakai sinkronisasi Nalaniaga.

## Hak Akses (RBAC)

- Halaman `/integrasi`, `/integrasi/wizard`, dan endpoint dashboard `/api/integrations/notifications/**` hanya untuk role `owner` (mengikuti kebijakan `/api-keys` dan `/webhook` saat ini).
- Menu **Integrasi** ditambahkan di [SidebarNav.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/dashboard/SidebarNav.tsx) pada grup `pengaturan` (`ownerItems`).
- Endpoint public trigger `POST /v1/hooks/[token]` diautentikasi memakai token URL acak (`whk_...`) yang dicocokkan terhadap `webhookTokenHash` (SHA-256).

## Pembagian Unit

| Unit | Tujuan | Dependensi |
| --- | --- | --- |
| `prisma/migrations/2026-12-26-notification-templates.sql` | Tabel baru `NotificationTemplate` + index | `Tenant`, `Device` |
| `src/lib/notifications/presets.ts` | Katalog preset use case (`iot_down`, `server_alert`, `reset_password`, `invoice_pdf`, `otp_login`, `billing_reminder`, `crm_lead`, `custom`) | — |
| `src/lib/notifications/templateEngine.ts` | Ekstraksi variabel `{{var}}`, validasi variabel wajib, render teks aman (sanitasi panjang & control char) | — |
| `src/lib/notifications/store.ts` | CRUD `NotificationTemplate`, generate/hash/rotate token `whk_...`, lookup by `tenantId + slug` dan `webhookTokenHash` | `@/lib/db`, `@/lib/apiKeys` (`hashApiKey`), `@/lib/uuidv7` |
| `src/lib/notifications/context.ts` | Simpan/baca konteks notifikasi terakhir di KV (`notif:ctx:{tenantId}:{chatId}`, TTL 24 jam); menolak penulisan untuk template sensitif | `@/lib/cache/kv` |
| `src/lib/notifications/execute.ts` | Pipeline eksekusi: validasi target & vars → render → kirim lewat `executeSendMessage` → simpan konteks AI (bila non-sensitif & aktif) → update `lastTriggeredAt` & `triggerCount` | `executeSendMessage`, `templateEngine`, `context`, `store` |
| `src/app/v1/hooks/[token]/route.ts` | Endpoint Inbound Webhook (`POST`) tanpa Bearer; terima payload eksplisit maupun flat JSON | `store`, `execute`, `rate-limit`, `requestLogger` |
| `src/lib/sendTemplate.ts` (diperluas) | Fallback lookup ke `NotificationTemplate` by `slug` bila tidak ada binding `TenantWhatsAppTemplate` Nalaniaga dengan nama sama | `store`, `execute` |
| `src/lib/ai/autoResponder.ts` (diperluas) | Baca `notif:ctx:{tenantId}:{chatId}` bila ada; pilih `personaId` terkait bila aktif (jika tidak kalah oleh trigger keyword eksplisit) & sisipkan ringkasan konteks ke prompt via `sanitizeTextForAi` | `context.ts` |
| `src/app/api/integrations/notifications/**` | Route dashboard: `GET/POST` list/create, `GET/PATCH/DELETE /[id]`, `POST /[id]/rotate-token`, `POST /[id]/test`, `GET /groups` (delegasi `executeListGroups`) | `auth`, `abac`, `store`, `execute`, `executeListGroups` |
| `src/app/(app)/integrasi/page.tsx` | Halaman daftar template integrasi + status aktif, prefix token, statistik trigger terakhir, aksi buka wizard / rotate / hapus | `store` |
| `src/app/(app)/integrasi/wizard/page.tsx` | Halaman wizard 5 langkah (mendukung `?preset=...` dan `?edit=<id>`) | `store`, `devices`, `personaStore` |
| `src/components/integrations/NotificationWizard.tsx` | Komponen UI wizard 5 langkah + preview bubble WA (`UseCasePreview`) + generator snippet integrasi + checklist Next Step | endpoint dashboard |

## Model Data (`NotificationTemplate`)

```sql
CREATE TABLE IF NOT EXISTS "NotificationTemplate" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "presetKey" TEXT NOT NULL DEFAULT 'custom',
  "category" TEXT NOT NULL DEFAULT 'alert',
  "bodyTemplate" TEXT NOT NULL,
  "variablesJson" TEXT NOT NULL DEFAULT '[]',
  "targetMode" TEXT NOT NULL DEFAULT 'number',
  "defaultTarget" TEXT,
  "defaultDeviceId" TEXT REFERENCES "Device"("id") ON DELETE SET NULL,
  "mentionsJson" TEXT NOT NULL DEFAULT '[]',
  "isSensitive" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiFollowUpEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiPersonaId" TEXT,
  "aiContextTemplate" TEXT,
  "webhookTokenHash" TEXT NOT NULL,
  "webhookTokenPrefix" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastTriggeredAt" TIMESTAMPTZ,
  "triggerCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_slug_key"
  ON "NotificationTemplate"("tenantId", "slug");
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_webhookTokenHash_key"
  ON "NotificationTemplate"("webhookTokenHash");
CREATE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_isActive_idx"
  ON "NotificationTemplate"("tenantId", "isActive");
```

### Validasi & Aturan Data

- `slug`: huruf kecil, angka, tanda hubung (`^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`), unik per `tenantId`.
- `presetKey`: `iot_down` | `server_alert` | `reset_password` | `invoice_pdf` | `otp_login` | `billing_reminder` | `crm_lead` | `custom`.
- `category`: `alert` | `transactional` | `security` | `crm`.
- `variablesJson`: array objek `{ key: string, sample: string, required: boolean }` (maks 20 variabel; `key` cocok `^[a-zA-Z0-9_]+$`).
- `targetMode`:
  - `number`: memakai `defaultTarget` (dinormalisasi ke `@c.us` via `normalizeChatId`).
  - `group`: memakai `defaultTarget` (JID `@g.us`).
  - `dynamic`: target wajib berasal dari field `to` (atau `chatId`) pada payload trigger.
- `isSensitive`: bernilai `true` secara otomatis untuk preset `otp_login` dan `reset_password`, atau bila dicentang user. Saat `isSensitive = true`, server dan UI **selalu memaksa** `aiFollowUpEnabled = false` serta mengosongkan `aiContextTemplate` dan `aiPersonaId`.
- `webhookToken`: format `whk_` + 32 byte acak base64url. Yang disimpan di DB **hanya** `SHA-256 hex` (`webhookTokenHash`) dan `webhookTokenPrefix` (8 karakter pertama setelah prefix `whk_`). Token penuh hanya dikembalikan dalam response `POST` (pembuatan) dan `POST /[id]/rotate-token`.

## Spesifikasi Jalur Trigger

### 1. Inbound Webhook: `POST https://api.pintasend.id/v1/hooks/{token}`

- Tidak membutuhkan header `Authorization: Bearer`.
- Verifikasi token: hash SHA-256 dari `token` → cari `NotificationTemplate` by `webhookTokenHash`. Bila tidak ditemukan atau `isActive = false` → HTTP `401` (`{ error: "Webhook token tidak valid atau nonaktif" }`).
- Rate limit: `checkRateLimit("notif-hook:" + tenantId + ":" + templateId)`.
- Format payload JSON (maks 32 KB):
  - **Eksplisit:** `{ "to"?: string, "vars"?: Record<string, string | number | boolean>, "mentions"?: string[], "mediaUrl"?: string }`
  - **Flat JSON (middleware/IoT):** semua properti primitif di level root langsung diperlakukan sebagai `vars`, mis. `{ "device_name": "Sensor-A", "status": "DOWN", "lokasi": "Gudang 1" }`. Jika properti `to` / `chatId` ada dan `targetMode === "dynamic"`, nilainya dipakai sebagai target penerima.
- Resolusi target:
  - `targetMode === "number"` atau `"group"` → selalu pakai `defaultTarget` (mengabaikan `to` payload demi keamanan agar token bocor tidak bisa dipakai broadcast ke nomor sembarang).
  - `targetMode === "dynamic"` → wajib ada `to`/`chatId` valid di payload; selain itu HTTP `400`.
- Pengiriman diteruskan ke `executeSendMessage` menggunakan `Request` JSON internal sehingga idempotensi (`Idempotency-Key` bila dikirim), rate limit, kredit, watermark, logging pesan, dan `@mentions` mengikuti jalur standar PintaSend.
- Token tidak pernah ditulis ke log maupun pesan error.

### 2. REST API: `POST https://api.pintasend.id/v1/messages/send-template`

- Kontrak request dan auth Bearer API Key tetap sama (`{ to, templateName, vars?, deviceId? }`).
- Dalam `executeSendTemplate`:
  1. Cek dulu binding `TenantWhatsAppTemplateDevice` / `TenantWhatsAppTemplate` (alur Nalaniaga lama tidak berubah).
  2. Jika tidak ada baris kanonik Nalaniaga yang cocok, cek `NotificationTemplate` dengan `slug = templateName` dan `tenantId` milik API Key dan `isActive = true`.
  3. Bila ditemukan, delegasikan ke `executeNotificationTemplate` (jika `targetMode` statis dan `to` kosong di body API, tetap pakai `defaultTarget`; bila `to` diisi pada REST API dengan API Key valid, `to` dipakai untuk mendukung penggunaan API dinamis).
  4. Bila tidak ditemukan di keduanya, fallback ke perilaku legacy Gateway seperti sebelumnya.

## Integrasi AI Chat Asisten (Opsi 1)

### Penulisan Konteks (`src/lib/notifications/context.ts`)

- Key KV: `notif:ctx:{tenantId}:{chatId}` dengan TTL `86400` detik (24 jam).
- Nilai JSON:
  ```json
  {
    "templateId": "...",
    "templateSlug": "iot-device-down",
    "summary": "Device Sensor-A status DOWN sejak 10:12 WIB",
    "personaId": "persona-id-atau-null",
    "sentAt": "2026-12-26T04:00:00.000Z"
  }
  ```
- Aturan keras:
  - Jika `template.isSensitive === true` **atau** `!template.aiFollowUpEnabled` → fungsi **tidak menulis** apa pun ke KV.
  - `summary` dirender dari `aiContextTemplate` (default: 240 karakter pertama dari hasil render `bodyTemplate`), dibuang newline berlebih, dipotong maksimal 300 karakter.

### Pembacaan di `autoResponder.ts`

- Saat pesan masuk diproses oleh `maybeRunAiAutoReply`, baca `getLastNotificationContext(tenantId, chatId)` (fail-open: error KV diabaikan).
- Pemilihan persona:
  - Jika belum ada persona yang cocok lewat `triggerKeywords`, dan `ctx.personaId` menunjuk ke persona aktif milik tenant, gunakan persona tersebut.
  - `triggerKeywords` eksplisit tetap memiliki prioritas lebih tinggi.
- Injeksi prompt:
  - Pada `generateKnowledgeReplyPreview`, tambahkan field opsional `notificationContext?: string`.
  - Setelah melalui `sanitizeTextForAi`, tambahkan blok singkat ke konteks system prompt:
    `Konteks notifikasi terakhir yang dikirim sistem ke chat ini (<=24 jam): <summary>`
- Bila kuota harian AI habis, perilaku fallback ke `BotRule` / menu tombol yang sudah ada tetap berjalan normal.

## Alur Wizard 5 Langkah (`/integrasi/wizard`)

1. **Pilih Preset / Use Case:** Kartu pilihan cepat untuk *IoT / Device Down*, *Server Warning*, *Alert Grup IT*, *Invoice PDF*, *Pengingat Tagihan*, *Reset Password*, *OTP Login*, *Lead CRM*, dan *Custom*. Memilih preset mengisi `name`, `slug`, `bodyTemplate`, `variablesJson`, `targetMode`, `isSensitive`, serta default `aiContextTemplate`.
2. **Rakit Template & Variabel:** Editor pesan + deteksi otomatis token `{{var}}`, input nilai contoh (`sample`) untuk setiap variabel, dan preview bubble WhatsApp live menggunakan komponen yang sudah ada di [UseCasePreview.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/docs/UseCasePreview.tsx).
3. **Target & Device Pengirim:** Pilih device WhatsApp ready (tampilkan tautan ke `/devices` bila belum ada device siap). Pilih mode target:
   - *Nomor WhatsApp Tetap* (input nomor 08/628)
   - *Grup WhatsApp* (dropdown diambil dari `GET /api/integrations/notifications/groups` yang memanggil `executeListGroups`, plus input opsional nomor `@mention` on-call)
   - *Dinamis dari Payload* (penerima dikirim lewat field `to` oleh sistem pemanggil)
4. **Tindak Lanjut AI Asisten:** Toggle *"Aktifkan Tindak Lanjut AI saat penerima membalas"*.
   - Jika `isSensitive = true` (OTP / Reset Password), toggle otomatis terkunci `off` dengan penjelasan keamanan.
   - Jika aktif, user dapat memilih `AiPersona` tujuan (opsional, default persona utama) dan mengedit `aiContextTemplate`.
5. **Simpan, Uji Kirim & Next Step Integrasi:**
   - Tombol simpan memanggil `POST /api/integrations/notifications` (atau `PATCH` saat edit).
   - Menampilkan **URL Webhook unik** (`https://api.pintasend.id/v1/hooks/{token}`) dengan peringatan bahwa token penuh hanya tampil sekali + tombol *Salin* dan *Rotasi Token*.
   - Tombol **Uji Kirim Sekarang** memanggil `POST /api/integrations/notifications/[id]/test` memakai nilai `sample` (dan field nomor tujuan sementara bila `targetMode = "dynamic"`).
   - **Tab Sample Integrasi siap salin:**
     - `Webhook JSON`
     - `cURL`
     - `Node.js (fetch)`
     - `Python (requests)`
     - `n8n / Grafana / Uptime Kuma` (panduan mapping URL & body JSON)
   - **Checklist Next Step:**
     1. Device WhatsApp berstatus siap (`/devices`)
     2. Uji kirim berhasil diterima di nomor/grup tujuan
     3. Salin URL Webhook **atau** buat API Key di `/api-keys` (untuk jalur REST API)
     4. Pasang ke sistem warning / IoT / middleware
     5. Balas pesan uji dari WhatsApp untuk memverifikasi respons AI Asisten (tampil bila `aiFollowUpEnabled = true`)

## Penanganan Error

- Token webhook tidak valid / nonaktif → `401` JSON ringkas.
- Variabel wajib hilang saat trigger → `400` dengan `{ error: "Variabel wajib belum lengkap", missingVars: [...] }`.
- Body webhook bukan JSON atau >32 KB → `400` / `413`.
- Target dinamis kosong / nomor tidak valid → `400`.
- Device offline / kredit habis / rate limit → teruskan HTTP status asli dari `executeSendMessage` (`402`, `409`, `429`, `503`).
- Error simpan konteks AI ke KV tidak menggagalkan pengiriman notifikasi (log warn, respons tetap sukses).

## Pengujian

- Unit test `src/lib/notifications/templateEngine.test.ts`: ekstraksi `{{var}}`, missing vars, sanitasi, render fallback.
- Unit test `src/lib/notifications/context.test.ts`: simpan/baca KV, tolak template sensitif, tolak saat `aiFollowUpEnabled = false`.
- Unit test `src/lib/notifications/store.test.ts`: slug unik, hashing token (`whk_...`), paksa `aiFollowUpEnabled = false` saat `isSensitive = true`, rotate token.
- Route test `src/app/v1/hooks/[token]/route.test.ts`: 401 token salah/nonaktif, flat JSON, explicit JSON, static target mengabaikan `to` payload, dynamic target wajib `to`, missing vars 400, 200 sukses.
- Test perluasan `src/lib/sendTemplate.test.ts`: resolusi slug `NotificationTemplate` tanpa mengganggu binding Nalaniaga.
- Test perluasan `src/lib/ai/autoResponder.test.ts`: injeksi `notificationContext` & fallback `personaId` tanpa menimpa trigger keyword eksplisit.
- Verifikasi akhir: `npx vitest run`, `npx eslint` pada file tersentuh, `npx tsc --noEmit`, dan `npm run guard:sql`.
