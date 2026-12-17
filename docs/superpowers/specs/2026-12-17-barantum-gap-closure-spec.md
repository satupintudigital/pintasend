# Spec Penutupan Gap Fitur: PintaSend vs Barantum Omnichannel

**Date:** 2026-12-17  
**Reference:** `https://www.barantum.com/id/pricing?tab=omnichannel`  
**Status:** Draft Spec (Ready for Prioritization & Phased Planning)

---

## 1. Ringkasan Posisi Produk Saat Ini

### Keunggulan yang Sudah Dimiliki PintaSend
- **Unified Inbox:** WhatsApp (`whatsapp_baileys`) + Livechat Shadow DOM Widget + Standalone Webchat Link (`/chat/[widgetKey]`), realtime via Durable Objects WebSocket.
- **Multi-Agent Collaboration:** Claim, Assign, Unassign, Resolve, Internal Notes, Canned Responses (+ AI Generator), Waiting List queue, serta RBAC granular.
- **AI & Anti-Abuse:** AI Auto-Reply berbasis Knowledge Base, Lead Capture otomatis ke `MarketingLead`, LLM Model Masking & Pricing Rules, serta **Contact Trust Level (1–5) + Auto-Lock 72 Jam**.
- **Broadcast & API:** Campaign massal, Labels, Webhook Outbox, REST API `/v1/*`.
- **Efisiensi Biaya:** Hot-path chat di Cloudflare D1 + KV Cache, tanpa biaya per pesan Meta pada kanal Baileys.

### Daftar Gap Utama Dibanding Barantum Omnichannel
| No | Area Fitur | Barantum Omnichannel | PintaSend Saat Ini | Prioritas |
| :- | :--- | :--- | :--- | :- |
| 1 | **Auto-Routing & Tim** | Round-robin, least-busy, distribusi otomatis per divisi | Tabel `Team`/`TeamMember` ada di DB, belum ada UI & logika auto-assign | **P0** |
| 2 | **Business Hours & Auto-Greeting** | Jadwal jam kerja + pesan otomatis di luar jam operasional | Belum ada | **P0** |
| 3 | **SLA & Breach Alert** | Target FRT/Resolution Time + indikator pelanggaran SLA | Timestamp tercatat (`firstResponseAt`, `resolvedAt`), belum ada target/alert | **P0** |
| 4 | **Omnichannel Analytics & CSAT** | Dashboard performa agen (FRT/ART/Resolved), volume channel, CSAT 1–5 | Belum ada dashboard analitik Inbox & CSAT | **P0** |
| 5 | **Channel Adapters Tambahan** | Telegram, Instagram DM, Facebook Messenger, Email, Tokopedia, Shopee | Baru `whatsapp_baileys` & `livechat` | **P1** |
| 6 | **Menu / Flow Chatbot Terstruktur** | Flowchart / menu angka interaktif multi-step | Baru `BotRule` 1-langkah + AI LLM | **P1** |
| 7 | **Mini CRM / Pipeline Leads** | Kanban pipeline prospek + custom fields kontak | Baru tabel `MarketingLead` & `Contact.notes` | **P2** |
| 8 | **WhatsApp Official (Cloud API)** | Resmi Meta WABA untuk enterprise/centang biru | Belum ada adapter `whatsapp_cloud` | **P2** |
| 9 | **PWA & Push Notification** | Aplikasi mobile iOS/Android + notifikasi real-time | Web responsive saja, belum PWA/Web Push | **P3** |

---

## 2. Spesifikasi Teknis Penutupan Gap per Fase

### Fase P0 — Paritas Operasional CS & Enterprise Readiness (Tanpa Kanal Eksternal Baru)
Fokus: menutup semua gap manajemen tim, SLA, jam kerja, dan laporan performa agar setara **Barantum Professional** secara operasional.

#### P0.1 Team Management & Auto-Routing (`round_robin` / `least_busy`)
- **UI:** Halaman/tab **Tim & Routing** di `/dashboard/members` (CRUD Team, tambah/hapus anggota, pilih strategi `manual` | `round_robin` | `least_busy`, serta mapping channel/widget ke Team default).
- **API:** `GET/POST/PATCH/DELETE /api/inbox/teams`.
- **Logika Routing (`src/lib/inbox/routing.ts`):**
  - Dipanggil saat percakapan baru dibuka atau saat masuk dari Waiting List jika `Team.routingStrategy !== 'manual'`:
    - `round_robin`: pilih member aktif berikutnya setelah `Team.lastAssignedUserId`, update `lastAssignedUserId`.
    - `least_busy`: pilih member dengan jumlah `Conversation` berstatus `open`/`pending` paling sedikit.
  - Tetap hormati *Business Hours* & status online/aktif member.

#### P0.2 Business Hours & Off-Hours Auto-Reply
- **Schema (`Tenant` / `TenantBusinessHours` di Neon + cache KV `PINTSEND_CACHE`):**
  - `timezone` (default `Asia/Jakarta`), `scheduleJson` (Senin–Minggu jam buka/tutup), `greetingMessage`, `offHoursMessage`, `isEnabled`.
- **Logika:** Saat pesan masuk pertama pada percakapan di luar jam operasional, kirim `offHoursMessage` 1x per sesi (dengan cooldown 6 jam) sebelum atau bersama AI auto-reply.

#### P0.3 SLA Policy & Breach Indicator
- **Schema (`SlaPolicy`):** `tenantId`, `name`, `firstResponseTargetMin` (default 5), `resolutionTargetMin` (default 60), `isActive`.
- **Inbox UI (`ConversationList.tsx` & `ChatThread.tsx`):**
  - Hitung sisa waktu / status SLA (`on_track`, `warning` >= 75% target, `breached` > target) untuk percakapan `open`/`pending` yang belum mendapat `firstResponseAt` atau belum `resolvedAt`.
  - Tampilkan badge timer SLA di daftar & header percakapan + filter tab **SLA Risk** di Inbox.

#### P0.4 Inbox Analytics Dashboard & CSAT Survey
- **CSAT (`CsatResponse`):**
  - Setelah percakapan `resolved` (Livechat: kartu rating 1–5 bintang + komentar opsional di widget; WhatsApp: pesan opsional "Balas 1–5 untuk menilai layanan kami").
  - Simpan ke `CsatResponse` (`tenantId`, `conversationId`, `agentId`, `rating`, `comment`).
- **Halaman `/dashboard/analytics` (atau tab di `/dashboard/inbox`):**
  - KPI: Total Percakapan, Rata-rata First Response Time (FRT), Rata-rata Resolution Time (ART), SLA Compliance %, Skor CSAT rata-rata, dan Leaderboard Performa Agen.
  - Sumber data: query agregasi dari Neon (atau D1 untuk periode 30 hari terakhir agar Neon tetap idle).

---

### Fase P1 — Ekspansi Kanal & Chatbot Terstruktur

#### P1.1 Channel Adapters: Telegram, Instagram DM, Facebook Messenger, Email
Menggunakan arsitektur `ChannelAdapter` di `src/lib/channels/registry.ts`:
1. **`telegram`:** Bot Token (`credentialsEnc`), webhook `POST /api/webhooks/telegram/[channelAccountId]`, kirim via `sendMessage` / `sendPhoto` / `sendDocument`.
2. **`instagram` & `facebook`:** Meta Graph API webhook (`POST /api/webhooks/meta`), verifikasi `x-hub-signature-256`, kirim via Graph `/me/messages`.
3. **`email`:** Inbound via Cloudflare Email Routing / Webhook + outbound via Resend (`Reply-To` thread ID).
- **UI `/dashboard/channels`:** Kartu koneksi untuk masing-masing kanal beserta panduan setup token/webhook.

#### P1.2 Multi-Step Interactive Flow / Menu Bot (`BotFlow`)
- **Schema:** `BotFlow` (`id`, `tenantId`, `name`, `triggerKeyword`, `nodesJson`, `isActive`).
- **Eksekusi:** Berjalan **sebelum** AI LLM (0 token LLM!) untuk menu pilihan terstruktur (mis. `1. Cek Harga`, `2. Status Pesanan`, `3. Hubungi CS`), menyimpan state langkah terakhir per `Conversation` di KV (`PINTSEND_CACHE`, TTL 30 menit).

---

### Fase P2 — Mini CRM Pipeline & WhatsApp Official Cloud API

#### P2.1 Mini CRM & Pipeline Prospek (`/dashboard/leads`)
- Perluas `MarketingLead` menjadi Kanban Pipeline (`new` → `contacted` → `qualified` → `proposal` → `won` / `lost`), `dealValue`, `assignedToUserId`, dan `customFieldsJson` pada `Contact`.
- Sinkronisasi dua arah dengan percakapan Inbox sehingga operator bisa ubah stage deal langsung dari sidebar kanan Inbox.

#### P2.2 WhatsApp Official Cloud API (`whatsapp_cloud`)
- Adapter baru di `src/lib/channels/whatsappCloud.ts` menggunakan Meta Cloud API (`graph.facebook.com`), mendukung template message resmi Meta, webhook verification challenge (`GET`), dan status ack resmi.
- Cocok untuk paket **Enterprise** bagi klien korporat yang membutuhkan nomor WA resmi anti-blokir.

---

### Fase P3 — Marketplace & Mobile Experience

#### P3.1 Marketplace Chat Connectors (Shopee & Tokopedia)
- Integrasi via middleware/webhook resmi partner API Shopee Open Platform & Tokopedia Seller API ke adapter `shopee` & `tokopedia`.

#### P3.2 PWA & Web Push Notification
- Tambahkan `manifest.webmanifest`, Service Worker (`sw.js`), dan Web Push (VAPID) agar operator mendapat notifikasi pop-up di desktop & HP Android/iOS tanpa perlu install aplikasi native.

---

## 3. Catatan Arsitektur & Efisiensi Cloudflare
- Semua konfigurasi baru berfrekuensi baca tinggi (`BusinessHours`, `SlaPolicy`, `BotFlow`, `Team`) wajib di-cache di **KV (`PINTSEND_CACHE`)** dengan *write-through invalidation* agar tidak membangunkan Neon.
- State sesi `BotFlow` disimpan di KV (TTL 30 menit) untuk 0 query DB.
- Data transaksi chat kanal baru (`telegram`, `instagram`, `facebook`, `email`) otomatis masuk ke **D1 `pintasend-chat`** lewat `conversationStore.ts` & `messageStore.ts` dan disinkronkan oleh `chat-sync-pintasend` setiap 2 jam ke Neon.
