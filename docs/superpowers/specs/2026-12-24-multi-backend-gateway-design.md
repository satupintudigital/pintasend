# Spesain Desain: Multi-Backend Gateway (OpenWA + GOWA)

**Tanggal:** 2026-12-24  
**Status:** Draft — menunggu review user  
**Pilihan arsitektur:** Option 1 — In-Process Service Modules dengan shared contract  
**Backend target:** OpenWA (existing, tidak diubah) + GOWA (baru)  
**Deployment:** PintaSend di Cloudflare Workers (paid), OpenWA & GOWA di VPS aizen

---

## 1. Latar Masalah & Tujuan

PintaSend saat ini terikat 1:1 ke OpenWA melalui `src/lib/gateway.ts` (78 method, `X-API-Key`, path `/api/sessions/:sessionId/...`, envelope bare object, signature `x-openwa-signature`). Kebutuhan bisnis: menjalankan 2+ backend WhatsApp, routing tenant/device ke backend berdasarkan paket produk yang dipilih (mis. OpenWA untuk Espresso/Latte, GOWA untuk Enterprise dengan banyak device).

**Constraint:**
- Jangan rubah koneksi OpenWA existing (tidak ada breaking change pada device esistensi).
- Siapkan semua service contract sebelum implementasi.
- Modular & future-proof: menambah backend ketiga (mis. WhatsApp Cloud API) tidak boleh merusak yang ada.
- Beberapa service jalan di VPS aizen samping OpenWA; GOWA adalah Go single binary yang natural di VPS, bukan CF Worker native.

---

## 2. Ringkasan Arsitektur

PintaSend tetap satu deployment (Next.js + OpenNext CF Worker). Kode gateway dipecah menjadi **dua service module** dengan satu antarmuka internal shared (`GatewayService`). Tiap backend di folder sendiri. PintaSend memanggil OpenWA dan GOWA secara langsung via HTTP ke VPS aizen — tidak ada proxy worker atau adapter sidecar tambahan.

```
src/lib/gateway/
  contract.ts          # GatewayService interface (shared contract)
  types.ts             # Shared result/types
  openwa/
    service.ts         # OpenwaGatewayService implements GatewayService (kode existing, tidak diubah)
    client.ts          # HTTP client OpenWA (dipindah dari gateway.ts, tidak diubah logika)
  gowa/
    service.ts         # GowaGatewayService implements GatewayService (baru)
    client.ts          # HTTP client GOWA (Basic Auth, X-Device-Id, envelope {code,message,results})
  router.ts            # Dispatcher: pilih service berdasarkan device.backend
  errors.ts            # GatewayError, NotSupportedError
```

- `device.backend` (`"openwa"` | `"gowa"`, default `"openwa"`) menjadi discriminator.
- Router dipanggil dengan `device.backend`; default `"openwa"` untuk device esistensi.
- Webhook ingest route deteksi backend dari `sessionId` → verifikasi signature sesuai backend → parse envelope sesuai backend → map ke event taksonomi PintaSend yang sama.

---

## 3. Kontrak Shared (`src/lib/gateway/contract.ts`)

Interface `GatewayService` yang harus diimplementasi kedua backend. Semua method mengembalikan tipe shared dari `types.ts`, dan error melalui `GatewayError` (dengan `status`) atau `NotSupportedError` (untuk gap GOWA).

Contoh method inti (lihat file spec lengkap untuk daftar 78 method):

```ts
export interface GatewayService {
  listSessions(): Promise<GatewaySession[]>;
  getSession(sessionId: string): Promise<GatewaySession>;
  createSession(name: string): Promise<GatewaySession>;
  startSession(sessionId: string): Promise<GatewaySession>;
  getQr(sessionId: string): Promise<GatewayQr>;
  logoutSession(sessionId: string): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  sendText(sessionId, chatId, text, opts?): Promise<GatewaySendResult>;
  sendMedia(sessionId, chatId, mediaType, ...): Promise<GatewaySendResult>;
  registerWebhook(sessionId, { url, events, secret, retryCount? }): Promise<GatewayWebhook>;
  listWebhooks(sessionId): Promise<GatewayWebhook[]>;
  updateWebhook(sessionId, webhookId, ...): Promise<void>;
  deleteWebhook(sessionId, webhookId): Promise<void>;
  // ... 78 method lengkap
}
```

### GOWA gaps (ditangani di lapis PintaSend, bukan di client GOWA)

| Gap | Penanganan |
|---|---|
| Template server-side (`listTemplates`, `createTemplate`, `sendTemplate`) | Render template + watermark di PintaSend, kirim sebagai `sendText` biasa |
| Katalog/produk (`listCatalogProducts`, `sendProduct`) | `NotSupportedError` — di-drop untuk device GOWA |
| Album outbound (`sendAlbum`) | Kirim beberapa media terpisah via `sendMedia` berulang |
| Status story (`listStatuses`, `deleteStatus`) | `NotSupportedError` |
| Clear chat (`deleteChatMessages`) | `NotSupportedError` |
| Presence snapshot (`getPresence`) | `NotSupportedError` |
| Config sesi (`getConfig`, `patchConfig`) | `NotSupportedError` |

Fitur yang didukung GOWA tapi perlu rewrite HTTP client (~49 method): path baru (`/devices/:device_id/...`), `X-Device-Id` header, unwrap envelope `{code, message, results}`.

---

## 4. Komponen & Alur Data

### 4.1 Router/Dispatcher (`src/lib/gateway/router.ts`)

```ts
export function getGatewayService(backend: "openwa" | "gowa"): GatewayService {
  if (backend === "gowa") return gowaService;
  return openwaService; // default
}
```

Dipanggil di setiap titik yang butuh gateway call dengan `device.backend` dari Device row.

### 4.2 Create Device (`src/lib/devices.ts` — `createDeviceAndStart`)

1. Baca `tenant.plan` → tentukan `backend` default berdasarkan paket (Espresso/Latte → `openwa`, Mocha/Enterprise → `gowa`, configurable).
2. Generate `deviceId` + `sessionName`.
3. Panggil `getGatewayService(backend).createSession(sessionName)` → dapatkan `sessionId`.
4. Panggil `getGatewayService(backend).startSession(sessionId)`.
5. Cleanup device non-ready lama untuk tenant (sesuai backend masing-masing).
6. Seed templates (OpenWA only; GOWA skip — template dirender di PintaSend).
7. `registerWebhook` (OpenWA: endpoint per-session; GOWA: set webhook pada device create/PATCH, tidak ada endpoint register terpisah).
8. INSERT Device row: `sessionId`, `webhookId`, `backend`, `status`.
9. Clone ke D1 replica + invalidate cache.

### 4.3 Migrasi OpenWA → GOWA (Opsi B)

Tombol "Alihkan ke GOWA" pada device esistensi:

1. Buat session baru di GOWA (`createSession` + `startSession`).
2. Tampilkan QR dari GOWA (`getQr`).
3. User scan QR dengan nomor WhatsApp yang sama (session tidak dapat dipindah antar engine; pairing ulang diperlukan).
4. Saat GOWA melaporkan `device.connected` (via webhook `device.connected` atau polling `getSession`):
   - Tandai device OpenWA lama sebagai `disconnected`.
   - Hapus webhook + session di OpenWA (`deleteWebhook`, `deleteSession`).
   - UPDATE Device: `backend = "gowa"`, `sessionId` = GOWA session id, `webhookId` = GOWA webhook id.
5. Device siap digunakan di GOWA.

### 4.4 Webhook Ingest Dual (`src/app/api/webhooks/gateway/route.ts`)

1. Terima raw body + header.
2. Lookup device by `sessionId` (D1 dulu, Neon fallback) → dapatkan `backend`.
3. Verifikasi signature sesuai backend:
   - `openwa`: `x-openwa-signature: sha256=<hmac(raw, secret)>`, secret = `SHA-256(GATEWAY_WEBHOOK_SECRET + ":" + sessionId)`.
   - `gowa`: `X-Hub-Signature-256` / `X-Webhook-Signature-256` + `X-Webhook-Timestamp`, secret = per-device secret yang di-set saat create/PATCH.
4. Jika invalid → `401`. Tidak ada DB lookup sebelum signature valid.
5. Parse envelope sesuai backend:
   - `openwa`: `{event, sessionId, timestamp, data}`.
   - `gowa`: `{event, device_id, device_jid, timestamp, payload}`.
6. Map event ke taksonomi PintaSend (`message.received`, `message.sent`, `message.ack`, `message.failed`, `message.edited`, `message.reaction`, `message.revoked`, `session.status`, `session.restriction`, `poll.vote`, dll.).
7. Tulis ke outbox (`WebhookDelivery`) + deliver sekali sinkron. Selalu balas `2xx` setelah verifikasi lolos.

### 4.5 Send Path Dual (`src/lib/sendMessage.ts`, `sendTemplate.ts`, `sendBulk.ts`)

- `resolveReadyDeviceForTenant` kembalikan device + `backend`.
- Rate limit, quota, prepaid gate, idempotency, watermark, random delay — sama untuk kedua backend (digunakan di lapis PintaSend, bukan di gateway client).
- Panggil `getGatewayService(device.backend).sendText/sendMedia/sendTemplate/...`.
- Watermark footnote ("via PintaSend\nhttps://pintasend.satupintudigital.co.id") diterapkan di lapis PintaSend sebelum dipanggil ke gateway.
- `insertMessageLog` dengan `watermark` boolean, `mediaUrl`, `mediaKey`, `direction: "outgoing"`.
- Credit spend (prepaid) + idempotency record setelah berhasil.

---

## 5. Skema Database

Tambah satu kolom pada model `Device` (`prisma/schema.prisma`):

```prisma
model Device {
  id                String   @id @default(uuid(7))
  tenantId          String
  tenant            Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  label             String
  sessionId         String   @unique
  webhookId         String?
  phone             String?
  restriction       String?
  status            String   @default("created")
  backend           String   @default("openwa") // "openwa" | "gowa"
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt @default(now())
  // ... relations tetap sama
}
```

Migration baru: `prisma/migrations/2026-12-24-add-device-backend.sql` (ALTER TABLE ADD COLUMN backend VARCHAR DEFAULT 'openwa').

Tidak ada relasi baru, tidak ada tabel baru, tidak ada perubahan pada `Tenant`, `Plan`, atau model lain.

---

## 6. Error Handling

| Error | Sumber | Penanganan |
|---|---|---|
| `GatewayError(status, message)` | Gateway client | `status` dibaca caller untuk kontrol (404 = session tidak ditemukan, 502 = gateway error). Pesan publik di-mask via `publicGatewayError()`. |
| `NotSupportedError(method)` | Gowa service (gap) | Ditangani di lapis PintaSend: render ulang (template) atau drop dengan pesan user-friendly. |
| `IdempotencyKey` invalid | sendMessage | `400` sebelum proses lanjut. |
| Rate limit terlewati | sendMessage | `429`. |
| Quota habis | sendMessage | `402` / hard block. |
| Tidak ada ready device | sendMessage | `409`. |

Semua kegagalan gateway saat kirim → `insertMessageLog(status: "failed")` best-effort (`.catch`).

---

## 7. Testing Strategy

- **Unit test per service:** `openwa.service.test.ts`, `gowa.service.test.ts` dengan mock HTTP (fetch). Tiap method diuji untuk happy path + error path.
- **Contract test:** Kedua service harus implementasi `GatewayService` lengkap (TypeScript interface memaksa ini compile-time).
- **Webhook route test:** `webhooks/gateway/route.test.ts` diperpanjang untuk mencakup kedua signature scheme (`x-openwa-signature` dan `X-Hub-Signature-256`/`X-Webhook-Signature-256`).
- **Existing test tidak diubah:** `gateway.test.ts` dan `webhooks/gateway/route.test.ts` untuk OpenWA tetap jalan tanpa modifikasi (OpenWA client tidak diubah).
- **Tidak ada integration test ke VPS aizen** dalam PoC (terlalu lambat dan flaky; ditangani manual PoC side-by-side).

---

## 8. Risiko & Mitigasi

| Risiko | Mitigasi |
|---|---|
| GOWA Basic Auth tunggal tidak ada scoping per-device di REST layer | Isolasi tenant di-enforce sepenuhnya di PintaSend: `tenantId` filter pada setiap query Device/MessageLog, router hanya menerima `device.backend` untuk device milik tenant tersebut. |
| GOWA gaps (12 fitur) hilang untuk device GOWA | Template+watermark dirender di PintaSend; katalog/album/status/clear-chat/presence/config di-drop atau `NotSupportedError` dengan pesan jelas ke user. |
| Session tidak dapat dipindah antar engine (migrasi butuh pairing ulang QR) | Dok prosedur migrasi: buat session GOWA baru, tampilkan QR, user scan, cutover setelah `device.connected`. |
| Webhook URL tunggal `/api/webhooks/gateway` untuk kedua backend | Route deteksi backend dari `sessionId` → verifikasi & parse sesuai backend. Tidak perlu endpoint terpisah. |
| Regresi pada OpenWA existing | OpenWA service dan client tidak diubah sama sekali; existing test tetap jalan; `device.backend` default `"openwa"` untuk device esistensi. |

---

## 9. Future-Proofing

Menambah backend ketiga (mis. WhatsApp Cloud API):

1. Buat folder `src/lib/gateway/cloudapi/` dengan `service.ts` + `client.ts` yang implementasi `GatewayService`.
2. Tambah `"cloudapi"` ke union type `backend` di schema Prisma + migration.
3. Daftarkan di `router.ts`.
4. Tidak ada perubahan pada OpenWA, GOWA, route, send path, atau webhook route (kecuali menambah cabang backend di verifikasi signature jika berbeda).

---

## 10. Daftar File yang Terlibat

| File | Aksi |
|---|---|
| `prisma/schema.prisma` | Tambah kolom `backend` pada `Device` |
| `prisma/migrations/2026-12-24-add-device-backend.sql` | Migration baru |
| `src/lib/gateway/contract.ts` | Baru — shared interface |
| `src/lib/gateway/types.ts` | Baru — shared result/types |
| `src/lib/gateway/errors.ts` | Baru — GatewayError, NotSupportedError |
| `src/lib/gateway/router.ts` | Baru — dispatcher |
| `src/lib/gateway/openwa/service.ts` | Baru — OpenwaGatewayService (wrap gateway.ts existing) |
| `src/lib/gateway/openwa/client.ts` | Baru — dipindah dari gateway.ts (logika tidak diubah) |
| `src/lib/gateway/gowa/service.ts` | Baru — GowaGatewayService |
| `src/lib/gateway/gowa/client.ts` | Baru — HTTP client GOWA |
| `src/app/api/webhooks/gateway/route.ts` | Diperluas — dual signature + envelope parsing |
| `src/lib/devices.ts` | Diperluas — createDeviceAndStart terima backend, migrasi OpenWA→GOWA |
| `src/lib/sendMessage.ts` | Diperluas — panggil service berdasarkan device.backend |
| `src/lib/sendTemplate.ts` | Diperluas — sama |
| `src/lib/sendBulk.ts` | Diperluas — sama |
| `src/lib/gateway.ts` | **Tidak diubah** (existing OpenWA code tetap utuh) |

File uji yang terkait:
- `src/lib/gateway/openwa/service.test.ts` — baru
- `src/lib/gateway/gowa/service.test.ts` — baru
- `src/app/api/webhooks/gateway/route.test.ts` — diperpanjang untuk GOWA signature

---

*Spec ini belum di-commit. Harap review dan beri masukan sebelum proses lanjut ke implementation plan (`writing-plans`).*
