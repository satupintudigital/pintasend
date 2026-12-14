# Spesifikasi Desain: Evolusi PintaSend Menjadi Full Omnichannel, Multi-Agent Inbox & Embeddable Livechat

**Tanggal:** 2026-12-14  
**Status:** Draft Disetujui (Menunggu Review Akhir)  
**Target Positioning:** Hybrid Omnichannel + WhatsApp Marketing (setara SleekFlow / Mekari Qontak / Respond.io)

---

## 1. Ringkasan Eksekutif & Analisa Kondisi Saat Ini

### 1.1 Kondisi PintaSend Saat Ini
Berdasarkan kode sumber dan skema database saat ini (`prisma/schema.prisma`, `wrangler.jsonc`, `src/lib/abac.ts`, `src/app/api/webhooks/gateway/route.ts`):

- **Infrastruktur Edge:** Next.js 16 (App Router) + OpenNext di Cloudflare Workers (`pintasend`), didukung Neon PostgreSQL (database transaksi utama), Cloudflare D1 (`PINTSEND_AUTH_DB` untuk hot-path lookup tanpa query Neon), Cloudflare KV (`PINTSEND_CACHE`, `PINTSEND_RATE_LIMIT`), Cloudflare R2 (`PINTSEND_MEDIA`), dan 7 background worker terpisah di `workers/*`.
- **Multi-Tenant, ABAC & Billing:** Sudah memiliki `Tenant`, `User` (`member < tenant_admin < owner < platform_admin`), `Plan` (`maxDevices`, `maxUsers`, `maxMessagesPerMonth`), `Addon` / `TenantAddon`, `TenantBalance` / `CreditLedger`, dan integrasi pembayaran Tripay.
- **Fitur Messaging Existing:** `Device` (WhatsApp via Baileys Gateway), `MessageLog` (riwayat datar incoming/outgoing), `Contact` (`chatId` JID WhatsApp), `Label` & `LabelContact`, `BotRule` (auto-reply keyword), `Campaign` & `CampaignRecipient` (blast massal), serta `Webhook` & `WebhookDelivery` outbox.

### 1.2 Gap Menuju Full Omnichannel
1. **Belum ada entitas `Conversation`:** `MessageLog` hanya menyimpan log datar per `chatId` tanpa status percakapan (`open`/`pending`/`resolved`), `assignedAgentId`, `unreadCount`, atau SLA.
2. **Single-Channel (WhatsApp Baileys only):** Belum ada abstraksi *Channel Adapter* untuk Website Livechat, WhatsApp Cloud API (WABA), Instagram DM, Facebook Messenger, Telegram, atau Email.
3. **Belum ada Multi-Agent Workspace & Routing:** Role `member` sudah tersedia, namun belum ada UI Shared Inbox 3-kolom, status ketersediaan agent (`online`/`away`/`offline`), `Team`, auto-assignment, internal notes, maupun *collision detection*.
4. **Belum ada Real-Time Transport:** Seluruh request berjalan stateless di OpenNext Worker; belum ada WebSocket/Durable Objects untuk push real-time ke inbox agent maupun widget pengunjung website.
5. **Belum ada Embeddable Livechat Widget:** Belum ada script embed (`widget.js`), visitor session management, pre-chat form, maupun public ingestion API.

### 1.3 Prinsip Desain
1. **100% Backward-Compatible:** Seluruh endpoint `/v1/*`, `Device`, `Campaign`, `Webhook`, dan `MessageLog` existing tetap berjalan tanpa breaking change.
2. **Native Cloudflare Edge:** Real-time WebSocket ditangani oleh worker terpisah `workers/realtime-hub` menggunakan **Cloudflare Durable Objects + WebSocket Hibernation API**, mengikuti pola `workers/*` yang sudah ada dan menghindari konflik bundle dengan `@opennextjs/cloudflare`.
3. **Hybrid Monetization:** Mempertahankan `Plan.maxUsers` untuk seat agent serta `Addon` untuk ekspansi seat, livechat white-label, dan channel omnichannel. Pesan Livechat dan Internal Note tidak memotong kuota/kredit pesan WhatsApp.

---

## 2. Arsitektur Sistem & Topologi Komponen

```mermaid
flowchart TD
    Visitor["Website Pengunjung (Embed widget.js)"] -->|"WS + Public API"| RealtimeHub["workers/realtime-hub (Durable Objects)"]
    Agent["Agent Browser (/dashboard/inbox)"] -->|"WS (JWT Auth)"| RealtimeHub
    Agent -->|"REST API"| NextApp["PintaSend Next.js App (OpenNext Worker)"]
    RealtimeHub <-->|"Service Binding + HMAC"| NextApp
    Channels["Channel Eksternal (WA Baileys / WABA / IG / FB / Telegram / Email)"] <-->|"Webhook & Outbound API"| NextApp
    NextApp <-->|"Transactional Data"| Neon["Neon PostgreSQL"]
    NextApp <-->|"Hot-path Lookup"| D1["Cloudflare D1 (PINTSEND_AUTH_DB)"]
    NextApp <-->|"Rate Limit & Cache"| KV["Cloudflare KV"]
    NextApp <-->|"Attachments"| R2["Cloudflare R2 (PINTSEND_MEDIA)"]
```

### Pembagian Tanggung Jawab Komponen
- **PintaSend App (`src/app/*`):** Auth/ABAC, REST API Inbox (`/api/inbox/*`), Public Livechat API (`/api/public/livechat/*`), Webhook Ingest (`/api/webhooks/*`), Channel Adapters (`src/lib/channels/*`), Routing Engine (`src/lib/routing/*`), dan persistensi ke Neon/D1/R2.
- **`workers/realtime-hub` (Worker Baru):**
  - `TenantHubDO` (1 instance per `tenantId`): WebSocket hub untuk seluruh agent yang membuka `/dashboard/inbox`, menyimpan presence agent & collision/typing state secara ephemeral.
  - `LivechatSessionDO` (1 instance per `${tenantId}:${visitorSessionId}`): WebSocket hub untuk sesi pengunjung widget di website klien.
- **`widget.js` (Standalone Bundle):** Script ringan (`< 25 KB` gzip) dengan isolasi **Shadow DOM** yang di-serve dari route publik/CDN.

---

## 3. Spesifikasi Data Model (Neon PostgreSQL + Prisma)

Seluruh perubahan skema bersifat aditif agar kompatibel dengan data dan query existing.

### 3.1 Model Baru

| Model | Kolom Kunci & Relasi | Fungsi |
| :--- | :--- | :--- |
| `ChannelAccount` | `id`, `tenantId`, `type` (`whatsapp_baileys` \| `whatsapp_cloud` \| `livechat` \| `instagram` \| `facebook` \| `telegram` \| `email` \| `custom_webhook`), `name`, `externalId`, `deviceId?`, `credentialsEnc`, `configJson`, `status` (`active` \| `disconnected` \| `pending`), `createdAt`, `updatedAt`. Unique: `(tenantId, type, externalId)`. | Abstraksi seluruh akun channel milik tenant. Setiap `Device` WA Baileys otomatis dipetakan ke satu `ChannelAccount`. |
| `ContactIdentity` | `id`, `tenantId`, `contactId`, `channelType`, `externalUserId`, `displayName?`, `avatarUrl?`, `metadataJson`, `createdAt`. Unique: `(tenantId, channelType, externalUserId)`. | Menghubungkan identitas pelanggan dari berbagai channel (WA, IG, FB, Telegram, Livechat) ke satu `Contact` tunggal. |
| `Team` | `id`, `tenantId`, `name`, `routingStrategy` (`manual` \| `round_robin` \| `least_busy`), `lastAssignedUserId?`, `createdAt`. | Pengelompokan agent berdasarkan divisi (Sales, Support, Billing) beserta strategi auto-assignment. |
| `TeamMember` | `id`, `teamId`, `userId`, `createdAt`. Unique: `(teamId, userId)`. | Keanggotaan agent dalam `Team`. |
| `Conversation` | `id`, `tenantId`, `channelAccountId`, `contactId`, `externalThreadId`, `status` (`open` \| `pending` \| `resolved` \| `snoozed`), `priority` (`low` \| `normal` \| `high` \| `urgent`), `assignedAgentId?`, `teamId?`, `unreadCount`, `botPaused` (`Boolean @default(false)`), `lastMessageAt`, `lastMessagePreview`, `lastDirection`, `firstResponseAt?`, `resolvedAt?`, `snoozedUntil?`, `createdAt`, `updatedAt`. | Entitas utama Shared Team Inbox. Partial unique index untuk menjaga maksimal satu percakapan aktif (`status IN ('open', 'pending', 'snoozed')`) per `(tenantId, channelAccountId, externalThreadId)`. |
| `ConversationEvent` | `id`, `tenantId`, `conversationId`, `actorUserId?`, `eventType` (`assigned` \| `unassigned` \| `status_changed` \| `team_changed` \| `bot_handover` \| `merged`), `metaJson`, `createdAt`. | Jejak aktivitas sistem di dalam timeline percakapan. |
| `CannedResponse` | `id`, `tenantId`, `shortcut`, `title`, `body`, `channelTypesJson`, `createdBy`, `createdAt`, `updatedAt`. Unique: `(tenantId, shortcut)`. | Template balasan cepat untuk agent via `/shortcut` di composer. |
| `LivechatWidget` | `id`, `tenantId`, `channelAccountId` (unique), `widgetKey` (unique, mis. `lc_live_...`), `allowedDomainsJson`, `themeJson`, `preChatFormJson`, `businessHoursJson`, `offlineMessage`, `identitySecret?`, `isActive`, `createdAt`, `updatedAt`. | Konfigurasi lengkap embeddable livechat widget per tenant. |

### 3.2 Ekstensi Model Existing
1. **`Contact`:** Kolom `chatId` diubah menjadi nullable (karena kontak murni Livechat/IG/Telegram tidak wajib memiliki JID WhatsApp). Unique index `(tenantId, chatId)` tetap dipertahankan sebagai partial/null-safe unique constraint di PostgreSQL.
2. **`MessageLog`:** Menambah kolom nullable:
   - `conversationId` (FK → `Conversation.id`, index `(conversationId, createdAt)`)
   - `channelAccountId` (FK → `ChannelAccount.id`)
   - `senderType` (`"contact" | "agent" | "bot" | "system"`)
   - `senderUserId` (FK → `User.id`, nullable)
   - `isInternalNote` (`Boolean @default(false)`)
   - `externalMessageId` (String, nullable; unique partial index `(channelAccountId, externalMessageId)` untuk idempotency webhook).
3. **`User`:** Menambah kolom:
   - `inboxScope` (`String @default("all")`: `"all" | "team" | "assigned_only"`)
   - `maxConcurrentChats` (`Int @default(10)`)
   - `availability` (`String @default("offline")`: `"online" | "away" | "offline"`)

### 3.3 Strategi Cache D1 & KV
- **D1 (`PINTSEND_AUTH_DB`):** Menambah tabel/kolom mirror ringan untuk lookup `LivechatWidget` by `widgetKey` (`allowedDomains`, `tenantId`, `channelAccountId`, `isActive`) agar `/api/public/livechat/init` tidak perlu memukul Neon pada setiap pageview website klien.
- **KV (`PINTSEND_RATE_LIMIT` & `PINTSEND_CACHE`):** Menyimpan rate-limit IP/visitor livechat serta cache singkat `ChannelAccount` untuk webhook ingest.

---

## 4. Spesifikasi Real-Time (`workers/realtime-hub`)

### 4.1 Durable Objects & WebSocket Hibernation
Worker `workers/realtime-hub` diekspos dengan binding `REALTIME_HUB` ke OpenNext worker.

1. **`TenantHubDO` (Key: `tenantId`)**
   - **Koneksi Agent:** `GET /ws/agent?token=<jwt>` — memverifikasi JWT HS256 (`userId`, `tenantId`, `role`, `exp`).
   - **State Ephemeral (DO Memory + Storage alarm untuk cleanup TTL):**
     - `presence`: `Map<userId, { status: "online" | "away", activeSockets: number }>`
     - `viewers`: `Map<conversationId, Array<{ userId, name, state: "viewing" | "typing", updatedAt }>>` (TTL 15 detik untuk typing, 60 detik untuk viewing).
   - **Event Server → Agent (`TenantHubDO` broadcast):**
     - `message.created`, `message.status_updated`, `conversation.created`, `conversation.updated`, `conversation.assigned`, `presence.updated`, `collision.updated`.
   - **Event Agent → Server (via WS):**
     - `presence.set` (`online` | `away`), `conversation.focus`, `conversation.typing`.

2. **`LivechatSessionDO` (Key: `${tenantId}:${visitorSessionId}`)**
   - **Koneksi Visitor:** `GET /ws/livechat?token=<visitorJwt>` — memverifikasi `visitorJwt` dan header `Origin` terhadap `allowedDomains`.
   - **Event Visitor → Server:** `message.send`, `typing.start`, `typing.stop`, `context.update` (URL halaman aktif). Pesan diteruskan ke internal endpoint PintaSend (`POST /api/internal/livechat/inbound` dengan HMAC) agar tersimpan di Neon dan di-push ke `TenantHubDO`.
   - **Event Server → Visitor:** `message.created` (balasan agent/bot), `typing.agent`, `conversation.resolved`.

### 4.2 Gap Recovery & Reconnect
- Client agent dan widget menyimpan `lastEventTs` / `lastMessageId`.
- Saat WebSocket terputus dan berhasil reconnect (exponential backoff 1s → 2s → 4s → max 30s), client memanggil endpoint sync (`?after=<lastMessageTimestamp>`) untuk menarik pesan yang terlewat selama offline.

---

## 5. Spesifikasi Multi-Agent Workspace, Routing & ABAC

### 5.1 Shared Team Inbox UI (`/dashboard/inbox`)
Tata letak 3 kolom responsif:
1. **Panel Kiri (Daftar Percakapan):**
   - Filter cepat: *Mine* (`assignedAgentId = me`), *Unassigned*, *All* (sesuai `inboxScope`), *Resolved*.
   - Filter sekunder: Channel (`WA`, `Livechat`, `IG`, `FB`, `Telegram`, `Email`), `Team`, `Label`, dan pencarian teks.
   - Indikator `unreadCount`, timestamp pesan terakhir, dan avatar/badge channel.
2. **Panel Tengah (Thread & Composer):**
   - Timeline kronologis pesan (`contact`, `agent` dengan nama pengirim, `bot`, `ConversationEvent`, dan **Internal Note** berlatar kuning yang mendukung `@mention`).
   - Banner konteks channel (mis. sisa waktu *24-hour window* untuk WABA/IG/FB, atau status offline pengunjung Livechat).
   - Composer dengan tab **Reply** / **Internal Note**, autocomplete `/shortcut` (`CannedResponse`), lampiran file (upload ke R2 `PINTSEND_MEDIA`), dan indikator **Collision Detection** real-time.
3. **Panel Kanan (Profil Kontak & Konteks):**
   - Informasi `Contact`, daftar `ContactIdentity` lintas channel, fitur *Merge Contact*, manajemen `Label`, catatan CRM, dan metadata Livechat (URL halaman, device, lokasi).

### 5.2 Routing Engine & Handover Bot
- **Fungsi Utama (`resolveOrCreateConversation`):**
  - Dipanggil oleh setiap inbound webhook dan oleh `/v1/messages/*` serta `Campaign` (agar pesan keluar API/blast tetap tercatat di riwayat percakapan).
  - Mencari percakapan aktif untuk `(tenantId, channelAccountId, externalThreadId)`; jika belum ada atau percakapan sebelumnya sudah `resolved`, membuat `Conversation` baru.
- **Auto-Assignment (`assignConversationAuto`):**
  - `manual`: tetap di antrean *Unassigned*.
  - `round_robin`: memilih agent berstatus `online` berikutnya setelah `Team.lastAssignedUserId` yang belum melewati `maxConcurrentChats`.
  - `least_busy`: memilih agent `online` dengan jumlah percakapan `open` paling sedikit (tie-break berdasarkan `lastAssignedAt` terlama).
- **Integrasi `BotRule`:**
  - `BotRule` dievaluasi hanya jika `Conversation.botPaused === false` dan `Conversation.assignedAgentId === null`.
  - Jika pesan cocok dengan keyword eskalasi atau agent mulai membalas secara manual, `botPaused` diset `true` dan `ConversationEvent` (`bot_handover`) dicatat.

### 5.3 ABAC & Billing
- **ABAC (`src/lib/abac.ts`):** Mempertahankan `member < tenant_admin < owner < platform_admin`.
  - `owner` & `tenant_admin`: akses penuh ke seluruh percakapan, konfigurasi `Team`, `ChannelAccount`, `LivechatWidget`, dan `CannedResponse`.
  - `member`: dibatasi oleh `User.inboxScope` (`assigned_only` hanya melihat *Unassigned* + chat miliknya; `team` melihat chat timnya; `all` melihat seluruh chat tenant).
- **Seat & Kuota:**
  - Jumlah user/agent dibatasi oleh `Plan.maxUsers` (+ `Addon` tambahan seat).
  - Kuota/kredit pesan (`checkQuota` / `spendCredit`) hanya berlaku untuk channel berbayar (WhatsApp Baileys, WABA, Campaign). Pesan **Livechat** dan **Internal Note** tidak memotong kuota WhatsApp.

---

## 6. Spesifikasi Embeddable Website Livechat Widget

### 6.1 Pemasangan & SDK Klien
Klien memasang satu tag script di HTML website mereka:
```html
<script
  src="https://pintasend.satupintudigital.co.id/widget/v1.js"
  data-widget-key="lc_live_xxxxxxxx"
  async
  defer
></script>
```
- **Shadow DOM Isolation:** Seluruh CSS dan DOM widget dirender di dalam `attachShadow({ mode: 'open' })` agar tidak terpengaruh maupun merusak CSS website host.
- **JavaScript SDK (`window.PintaSendChat`):**
  - `open()` / `close()` / `toggle()`
  - `identify({ externalId, name, email, phone, signature })` — mendukung *Verified Identity* dengan HMAC-SHA256 (`identitySecret`) agar data customer yang sudah login di website klien tidak bisa dipalsukan.
  - `setContext({ pageUrl, customAttributes })`

### 6.2 Public API Endpoints
- `POST /api/public/livechat/init`: Validasi `widgetKey` + `Origin` terhadap `allowedDomains`, cek rate-limit di KV, terbitkan `visitorSessionId` (disimpan di `localStorage` host) dan `visitorToken` (JWT), serta kembalikan tema, pre-chat form, status jam operasional, dan riwayat pesan sesi.
- `GET /api/public/livechat/messages`: Mengambil riwayat pesan berdasarkan `visitorToken` (dipakai saat init & fallback sync).
- `POST /api/public/livechat/messages`: Fallback HTTP untuk mengirim pesan jika WebSocket diblokir firewall.
- `POST /api/public/livechat/attachments`: Upload file/gambar ke R2 `PINTSEND_MEDIA` dengan batas ukuran (mis. 5 MB) dan whitelist MIME (`image/*`, `application/pdf`).

### 6.3 Keamanan & Anti-Spam
- Enforcement `Origin` header pada `/init` dan WebSocket upgrade `LivechatSessionDO`.
- Rate limiting per IP dan per `visitorSessionId` via `PINTSEND_RATE_LIMIT` KV.
- Opsional verifikasi **Cloudflare Turnstile** (memanfaatkan `workers/turnstile-siteverify` yang sudah ada di repo) pada saat submit pre-chat form.

---

## 7. Spesifikasi Channel Adapter & Reliabilitas

### 7.1 Antarmuka Seragam (`src/lib/channels/adapter.ts`)
Setiap channel mengimplementasikan interface `ChannelAdapter`:
- `normalizeInbound(rawPayload, channelAccount): Promise<NormalizedInboundMessage>`
- `sendMessage(channelAccount, conversation, outboundPayload): Promise<SendMessageResult>`
- `sendTyping?(channelAccount, conversation, isTyping: boolean): Promise<void>`
- `validateCredentials?(config): Promise<{ valid: boolean; error?: string }>`

### 7.2 Daftar Adapter
| Channel Type | Transport Inbound | Transport Outbound | Catatan Khusus |
| :--- | :--- | :--- | :--- |
| `whatsapp_baileys` | `/api/webhooks/gateway` | `src/lib/gateway.ts` | Membungkus `Device` & Baileys existing. |
| `livechat` | `LivechatSessionDO` → internal API | Service Binding → `LivechatSessionDO` | Gratis kuota WA; mendukung metadata halaman. |
| `whatsapp_cloud` | `/api/webhooks/meta` | Meta Graph API (`/{phoneNumberId}/messages`) | Mendukung 24-hour service window & Meta Template fallback. |
| `instagram` | `/api/webhooks/meta` | Meta Graph API (`/me/messages`) | Mendukung DM, story reply/mention, 24-hour window. |
| `facebook` | `/api/webhooks/meta` | Meta Messenger Send API | Mendukung Page Inbox & lampiran media. |
| `telegram` | `/api/webhooks/telegram` | Telegram Bot API (`sendMessage`, `sendPhoto`, dll) | Setup instan cukup input Bot Token. |
| `email` | Cloudflare Email Routing / Inbound Webhook | `resend` (sudah ada di `package.json`) | Threading berdasarkan `Message-ID` / `In-Reply-To`. |
| `custom_webhook` | `/api/webhooks/custom/[channelId]` | HTTP POST ber-signature HMAC ke URL klien | Untuk integrasi marketplace atau sistem internal. |

### 7.3 Reliabilitas & Error Handling
- **Webhook Idempotency:** Cek `(channelAccountId, externalMessageId)` sebelum insert `MessageLog` agar retry dari Gateway/Meta/Telegram tidak menduplikasi pesan.
- **Outbound Retry:** Kegagalan pengiriman outbound mencatat `MessageLog.status = "failed"` dan menampilkan tombol **Retry** pada bubble pesan di `/dashboard/inbox`.
- **Expired Channel Token:** Error 401/OAuth expired mengubah `ChannelAccount.status = "disconnected"` dan memunculkan notifikasi reconnect pada UI inbox.

---

## 8. Strategi Testing

1. **Unit Tests (Vitest):**
   - `ChannelAdapter` payload normalizer untuk tiap channel.
   - `resolveOrCreateConversation` & deduplikasi `externalMessageId`.
   - Algoritma routing (`round_robin`, `least_busy`, batas `maxConcurrentChats`, fallback ke Unassigned).
   - Validasi `Origin` & HMAC verified identity pada Livechat Widget.
   - Ekstensi `abac.ts` untuk `inboxScope`.
2. **Schema Guard (`npm run guard:sql`):** Memastikan skema Neon dan D1 tetap konsisten dengan file migrasi SQL.
3. **Integration / E2E Flow Test:** Simulasi siklus penuh: webhook masuk → `Conversation` dibuat → handover `BotRule` → balasan agent → verifikasi payload broadcast ke `TenantHubDO` dan `LivechatSessionDO`.

---

## 9. Roadmap Implementasi (Phased Breakdown)

Agar eksekusi terkendali dan setiap fase dapat langsung diturunkan menjadi *implementation plan* tersendiri:

1. **Fase 1 — Core Omnichannel, Multi-Agent Inbox & Embeddable Livechat (MVP):**
   - Migrasi skema DB (`ChannelAccount`, `ContactIdentity`, `Team`, `TeamMember`, `Conversation`, `ConversationEvent`, `CannedResponse`, `LivechatWidget`, ekstensi `MessageLog` & `User`).
   - Worker baru `workers/realtime-hub` (`TenantHubDO` & `LivechatSessionDO`) + Service Binding di `wrangler.jsonc`.
   - Adapter `whatsapp_baileys` & `livechat`, serta helper `resolveOrCreateConversation`.
   - UI `/dashboard/inbox` (3-kolom, internal notes, canned responses, collision detection, claim/assign).
   - Widget bundle `widget.js` (Shadow DOM) + konfigurator `/dashboard/channels/livechat` + `/api/public/livechat/*`.
2. **Fase 2 — Meta Omnichannel (WABA Cloud API, Instagram DM, Facebook Messenger):**
   - Unified webhook `/api/webhooks/meta` dengan verifikasi `x-hub-signature-256`.
   - Adapter `whatsapp_cloud`, `instagram`, `facebook` + deteksi 24-hour window.
   - UI onboarding/koneksi channel Meta di `/dashboard/channels`.
3. **Fase 3 — Auto-Routing Lanjut, SLA/Analytics & Channel Tambahan:**
   - Engine `round_robin` & `least_busy`, pengaturan `Team` & jam operasional.
   - Dashboard analitik performa agent, waktu respons pertama (FRT), waktu resolusi, dan CSAT.
   - Adapter `telegram`, `email`, dan `custom_webhook`.
4. **Fase 4 — AI Copilot & Visual Bot Flow Builder:**
   - Smart reply suggestion & ringkasan percakapan saat handover antar-agent.
   - Peningkatan `BotRule` menjadi multi-step visual flow builder lintas channel.
