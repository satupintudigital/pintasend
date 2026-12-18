# Spec Penutupan Gap Fitur: PintaSend vs Barantum Omnichannel

**Date:** 2026-12-17 (Refined)  
**Reference:** `https://www.barantum.com/id/pricing?tab=omnichannel`  
**Status:** Living Spec (Ready for Phased Implementation)

---

## 1. Checklist Status Fitur PintaSend Saat Ini

### [x] Fitur yang Sudah Diimplementasikan (Go Live)
- [x] **Unified Omnichannel Inbox:** WhatsApp Multi-Device (`whatsapp_baileys`), Livechat Shadow DOM Widget, dan Standalone Webchat Link (`/chat/[widgetKey]`), dengan update real-time via Durable Objects (`REALTIME_HUB`).
- [x] **Multi-Agent Collaboration:** Claim, Assign, Unassign, Resolve/Reopen, Catatan Internal (*whisper* antar agen), Canned Responses (shared & personal) + AI Template Generator, dan RBAC granular (`owner`, `admin`, `supervisor`, `agent`, `member`).
- [x] **AI Agent & Knowledge Base:** Auto-reply berbasis Knowledge Base, ekstraksi lead otomatis ke `MarketingLead`, eskalasi berbasis persetujuan user ke **Waiting List** (`AgentWaitingQueue`), auto-retry LLM (3x + timeout 12d), **LLM Model Masking & Pricing Rules**, serta dashboard **Histori & Token AI**.
- [x] **Proteksi Anti-Spam & Abuse LLM:** **Contact Trust Level (1–5)** dengan filter spam lokal (0 token) + sinyal `isOffTopic` + **Auto-Lock AI 72 Jam** + kontrol reset manual di Inbox.
- [x] **Campaign & Contact Dasar:** Campaign broadcast massal, kontak & grup, opt-out otomatis, label percakapan, random delay anti-ban, webhook outbox, dan REST API `/v1/*`.
- [x] **Cloudflare Edge & Efisiensi Biaya:** Hot-path chat di D1 (`pintasend-chat`), caching KV (`PINTSEND_CACHE`), cron sync 2 jam ke Neon (`chat-sync-pintasend`), dan R2 (`PINTSEND_MEDIA`) untuk penyimpanan objek media.
- [x] **Billing & Platform Admin:** Self-serve billing (Tripay), Plans & Add-ons, Platform Admin Console, dan Tenant Impersonation.

### [ ] Gap Fitur Dibanding Barantum Omnichannel
| No | Area Fitur | Barantum Omnichannel | Status PintaSend | Prioritas |
| :- | :--- | :--- | :--- | :- |
| 1 | **Storage Management & Kuota Media (R2)** | Cloud storage terukur (1 GB/user) + add-on storage + dokumen manager | R2 `PINTSEND_MEDIA` ada, tapi belum ada tracking byte/tenant, limit per plan, & UI File Manager | **P0** |
| 2 | **Auto-Routing & Manajemen Tim** | Round-robin, least-busy, distribusi otomatis per divisi | Tabel `Team`/`TeamMember` ada di DB, belum ada UI & eksekusi auto-assign | **P0** |
| 3 | **Business Hours & Off-Hours Reply** | Jadwal jam operasional + balasan otomatis di luar jam kerja | Belum ada | **P0** |
| 4 | **SLA Policy & Breach Alert** | Target FRT/Resolution Time + indikator pelanggaran SLA | Timestamp tercatat (`firstResponseAt`, `resolvedAt`), belum ada target/alert | **P0** |
| 5 | **Inbox Analytics, Supervisor Monitor & CSAT** | Laporan performa agen (FRT/ART/Resolved), CSAT 1–5, & live monitor | Belum ada dashboard analitik Inbox, Supervisor Monitor, & CSAT | **P0** |
| 6 | **Bulk Ticket Actions & Export/Import Tenant** | Bulk resolve/assign/label & ekspor laporan/kontak (CSV/Excel) 1 klik | Baru single action di Inbox; ekspor baru ada di Platform Admin | **P0** |
| 7 | **Channel Adapters Tambahan** | Telegram, Instagram DM, Facebook Messenger, Email, TikTok, Tokopedia, Shopee | Baru `whatsapp_baileys` & `livechat` | **P1** |
| 8 | **Menu / Flow Chatbot Terstruktur (`BotFlow`)** | Flowchart / menu angka interaktif multi-step | Baru `BotRule` 1-langkah + AI LLM | **P1** |
| 9 | **Mini CRM, Company Entity & Custom Fields** | Pipeline deal, data perusahaan konsumen, & custom fields kontak | Baru `MarketingLead` & `Contact.notes` | **P2** |
| 10 | **WhatsApp Official (Cloud API)** | Resmi Meta WABA untuk enterprise/centang biru | Belum ada adapter `whatsapp_cloud` | **P2** |
| 11 | **Tenant Audit Log & PWA Push Notification** | Jejak aktivitas user tenant & notifikasi mobile iOS/Android | AuditLog baru untuk Platform Admin; belum ada PWA/Web Push | **P3** |

---

## 2. Spesifikasi Teknis Penutupan Gap per Fase

### Fase P0 — Storage Management & Paritas Operasional CS (Siap Jual Setara Barantum Pro)

#### P0.1 Storage Management & Kuota Media R2 (`PINTSEND_MEDIA`)
Menutup gap pengelolaan penyimpanan (*Cloud Storage*) sekaligus menjaga pemakaian Cloudflare R2 tetap aman di dalam kuota gratis **10 GB**:
- **Schema (`Plan`, `MediaAsset` / `StorageUsage`):**
  - Tambahkan `maxStorageMb` pada `Plan` (mis. Espresso `100 MB`, Latte `1024 MB` [1 GB], Mocha `5120 MB` [5 GB]) + Add-on **Extra Storage** (`+5 GB` / `+10 GB`).
  - Buat tabel `MediaAsset` (`id`, `tenantId`, `r2Key`, `filename`, `mimeType`, `sizeBytes`, `conversationId`, `uploadedByUserId`, `createdAt`) di Neon & D1 (`pintasend-chat`).
- **Quota Enforcement:**
  - Saat upload media di Inbox (`/api/inbox/attachments`) atau Campaign, cek total `SUM(sizeBytes)` milik `tenantId` vs `maxStorageMb + addonStorageMb`. Tolak dengan `413 Payload Too Large` + pesan upgrade jika kuota penuh.
- **UI Media & Storage Manager (`/dashboard/storage` atau tab di `/dashboard/langganan`):**
  - Progress bar pemakaian storage (`120 MB / 1.024 MB`), daftar file media terbesar/terlama, tombol **Hapus File** (hapus di R2 + `MediaAsset`), serta opsi **Auto-Cleanup Media > 90 hari**.

#### P0.2 Team Management & Auto-Routing (`round_robin` / `least_busy`)
- **UI:** Tab **Tim & Routing** di `/dashboard/members` (CRUD `Team`, kelola `TeamMember`, pilih `routingStrategy`: `manual` | `round_robin` | `least_busy`, serta hubungkan ke `ChannelAccount` / `LivechatWidget`).
- **API:** `GET/POST/PATCH/DELETE /api/inbox/teams`.
- **Logika (`src/lib/inbox/routing.ts`):**
  - Berjalan saat percakapan baru dibuat atau masuk antrean:
    - `round_robin`: pilih member aktif berikutnya setelah `Team.lastAssignedUserId`.
    - `least_busy`: pilih member dengan jumlah `Conversation` `open`/`pending` paling sedikit.

#### P0.3 Business Hours & Off-Hours Auto-Reply
- **Schema (`TenantBusinessHours` di Neon + cache KV `PINTSEND_CACHE`):**
  - `tenantId`, `timezone` (`Asia/Jakarta`), `scheduleJson` (Senin–Minggu jam buka/tutup), `greetingMessage`, `offHoursMessage`, `isEnabled`.
- **Logika:** Jika pesan masuk pertama tiba di luar jam operasional, kirim `offHoursMessage` 1x per 6 jam sebelum/bersamaan dengan AI auto-reply.

#### P0.4 SLA Policy, Breach Alert & Bulk Inbox Actions
- **Schema (`SlaPolicy`):** `tenantId`, `name`, `firstResponseTargetMin` (default `5`), `resolutionTargetMin` (default `60`), `isActive`.
- **Inbox UI (`ConversationList.tsx` & `ChatThread.tsx`):**
  - Hitung status SLA (`on_track`, `warning` >= 75% target, `breached` > target) + badge timer SLA + tab filter **SLA Risk**.
  - **Bulk Actions:** Checkbox multi-select di `ConversationList.tsx` untuk **Bulk Resolve**, **Bulk Assign ke Agen**, dan **Bulk Tambah Label** (`POST /api/inbox/conversations/bulk`).

#### P0.5 Inbox Analytics, Supervisor Live Monitor, CSAT & Export CSV
- **CSAT (`CsatResponse`):**
  - Setelah percakapan `resolved` (Livechat: kartu rating 1–5 bintang + komentar di widget; WA: opsional pesan survei 1–5).
- **Dashboard `/dashboard/analytics`:**
  - KPI: Total Percakapan, Rata-rata FRT, Rata-rata Resolution Time, SLA Compliance %, Rata-rata CSAT, Leaderboard Agen, serta tab **Supervisor Live Monitor** (antrean aktif, agen online/sibuk, percakapan berisiko SLA).
- **Export/Import Data Tenant:**
  - Tombol **Export CSV** untuk data Kontak, Leads, Riwayat Percakapan, dan Laporan Performa Agen; serta **Import Kontak CSV/Excel** di `/dashboard/kontak`.

---

### Fase P1 — Ekspansi Kanal & Menu Chatbot Terstruktur
- **P1.1 Channel Adapters:** `telegram` (Bot API webhook), `instagram` & `facebook` (Meta Graph API), dan `email` (Cloudflare Email Routing + Resend).
- **P1.2 Multi-Step Menu Bot (`BotFlow`):** Builder menu interaktif (mis. `1. Info Harga`, `2. Cek Order`, `3. Hubungi CS`) dengan state sesi di KV (`PINTSEND_CACHE`, TTL 30 menit) — **0 token LLM** sebelum eskalasi ke AI/CS.

---

### Fase P2 — Mini CRM Pipeline, Custom Fields & WhatsApp Official Cloud API
- **P2.1 Mini CRM & Custom Fields Kontak:**
  - Tambah entitas `Company` (perusahaan konsumen) + `customFieldsJson` pada `Contact` & `ContactCustomFieldDef` per tenant.
  - Perluas `MarketingLead` menjadi Kanban Pipeline (`new` → `contacted` → `qualified` → `proposal` → `won` / `lost`) dengan `dealValue` & sinkronisasi ke sidebar kanan Inbox.
- **P2.2 WhatsApp Official Cloud API (`whatsapp_cloud`):**
  - Adapter resmi Meta Cloud API (`src/lib/channels/whatsappCloud.ts`) dengan estimasi biaya template Meta sebelum broadcast (*Broadcast Cost Estimator*) untuk paket Enterprise.

---

### Fase P3 — Marketplace & Mobile Experience
- **P3.1 Marketplace Connectors:** Shopee & Tokopedia Seller Chat API.
- **P3.2 Tenant Audit Log & PWA Push Notification:**
  - Halaman **Audit Log Aktivitas Tim** untuk Owner/Admin tenant.
  - `manifest.webmanifest` + Service Worker + Web Push (VAPID) untuk notifikasi real-time di HP & Desktop.

---

## 3. Catatan Arsitektur & Biaya Cloudflare
- Konfigurasi berfrekuensi baca tinggi (`BusinessHours`, `SlaPolicy`, `Team`, dan `BotFlow` saat P1.2 diimplementasikan) di-cache di **KV (`PINTSEND_CACHE`)** agar 0 query Neon saat chat berlangsung.
- Transaksi chat kanal baru tetap melalui `conversationStore.ts` & `messageStore.ts` ke **D1 `pintasend-chat`** dan disinkronkan tiap 2 jam ke Neon oleh `chat-sync-pintasend`.
- Storage media R2 terukur per tenant via `MediaAsset` sehingga aman dalam batas gratis **10 GB R2** dan bisa dimonetisasi lewat Add-On Extra Storage.
