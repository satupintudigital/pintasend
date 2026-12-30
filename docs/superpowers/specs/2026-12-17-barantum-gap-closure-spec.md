# Spec Penutupan Gap Fitur: PintaSend vs Barantum, Mekari Qontak, Cekat.AI, SleekFlow & WATI

**Date:** 2026-12-17 (Unified 4-Competitor Benchmark) — diperbarui 2026-12-18 (Optimasi Jalur Panas D1/KV) — diperbarui 2026-12-22 (Demo Gratis 14 Hari, AI Setup Wizard, Prompt Generator, Whitelabel `/bot`, UUIDv7, Platform Metrics 7/30/90 Hari & Katalog Paket Tanpa Harga) — diperbarui 2026-12-22 (Benchmark WATI: +18 baris gap baru §2.1, fase P2.5–P2.10 & P3.5–P3.7)  
**References:**
- **Barantum Omnichannel:** `https://www.barantum.com/id/pricing?tab=omnichannel`
- **Mekari Qontak:** `https://qontak.com`
- **Cekat.AI:** `https://cekat.ai/fitur`
- **SleekFlow:** `https://sleekflow.io/en-id/pricing`
- **WATI:** `https://www.wati.io/id/pricing-comparison/?billing_period=annual`
- **OpenWA Gateway:** `https://github.com/rmyndharis/OpenWA`

**Status:** Living Spec (Ready for Phased Implementation)

---

## 1. Checklist Status Fitur PintaSend Saat Ini

### [x] Fitur yang Sudah Diimplementasikan (Go Live)
- [x] **Unified Omnichannel Inbox:** WhatsApp Multi-Device (`whatsapp_baileys`), Livechat Shadow DOM Widget, dan Standalone Webchat Link (`/chat/[widgetKey]`), dengan update real-time via Durable Objects (`REALTIME_HUB`).
- [x] **Multi-Agent Collaboration & Send Gate:** Claim, Assign, Unassign, Resolve/Reopen, Catatan Internal (*whisper* antar agen), Canned Responses (shared & personal) + AI Template Generator, RBAC granular (`owner`, `admin`, `supervisor`, `agent`, `member`), serta **Operator Send Gate**.
- [x] **Media Preview Blackbox & Structured User Storage:** Pratinjau gambar mode **Blackbox Lightbox** (zoom, rotate, pan, filmstrip, tanpa open tab langsung), unduhan media format/folder terstruktur, serta arsip ke **Storage PintaSend** (`/storage`).
- [x] **Centralized Polling, Schedule & Analytics (`/polls`):** Template polling terpusat (`PollTemplate`), pilih & kirim 1 klik dari Inbox, jadwal kirim ke audiens **Tag Kontak** (`Contact.tags`) via cron worker `maintenance-pintasend`, otomatis pasca-`resolve` (single & bulk), rekap real-time (`poll.vote` upsert 1 voter = 1 suara aktif), Response Rate %, dan Export CSV.
- [x] **Button & Multimedia Auto-Reply saat AI Nonaktif/Dijeda:** Menu tombol interaktif (maks 5 tombol + gambar/video/PDF) dengan 0 token LLM (Livechat tombol klik, WhatsApp menu angka / Poll).
- [x] **OpenWA Rich Messaging:** Client & API untuk `send-album`, `catalog/products`, `send-product`, `status-story`, `send-location`, `send-contact`, `send-poll`, `react`, dan `poll.vote` webhook.
- [x] **P0.1 Storage Management & Kuota Media R2 (`PINTSEND_MEDIA`):** Tracking `MediaAsset` per tenant, penegakan kuota (`Plan.maxStorageMb` + add-on Extra Storage), `/storage` File Manager, dan Auto-Cleanup > 90 hari.
- [x] **P0.2 Auto-Routing & Manajemen Tim:** CRUD `Team` & `TeamMember`, strategi `manual`, `round_robin`, dan `least_busy`.
- [x] **P0.3 Business Hours & Off-Hours Auto-Reply:** Jadwal operasional per hari (`TenantBusinessHours` + cache KV) dan balasan otomatis di luar jam kerja.
- [x] **P0.4 SLA Policy, Breach Alert & Bulk Inbox Actions:** Target FRT/Resolution Time, indikator SLA (`on_track`, `warning`, `breached`), filter **SLA Risk**, serta **Bulk Actions** (resolve, assign, label).
- [x] **P0.5 Inbox Analytics, Supervisor Monitor, CSAT & Export CSV:** Dashboard `/analytics`, CSAT 1–5 Livechat (standalone webchat + embedded widget `v1.js`), dan Export CSV.
- [x] **AI Agent, Knowledge Base & Keunggulan Unik PintaSend:** Auto-reply KB, ekstraksi `MarketingLead`, Waiting List berbasis persetujuan user, auto-retry LLM (3x), **LLM Model Masking & Per-Tenant Pricing Snapshot**, **Notifikasi Penyesuaian Tarif AI ke Tenant**, **Contact Trust Level (1–5) + Auto-Lock AI 72 Jam**, **Inbound Media Restriction & Prompt-Injection Guard** (`inputGuard.ts` + `<USER_UNTRUSTED_TEXT>`), **AI Chat Quality & Lead Neglect Audit** (`/analytics`), **Monthly AI Spend Cap** (default global Rp 500.000 + self-serve tenant + cron KV snapshot), serta **Dedicated `/ai-usage`** (role-scoped cost, filter Harian/Bulanan/Rentang, rekap harian, pagination).
- [x] **Tenant Billing & Invoice Center (`/billing`):** Daftar terpadu `Order` & `Invoice` (Lunas / Belum Dibayar / Kedaluwarsa), filter status/jenis/search, pagination, aksi **Bayar**, modal **Detail & Cetak PDF**, serta tab **Penggunaan & Biaya AI** khusus `owner` & `tenant_admin`.
- [x] **Campaign, Billing & Cloudflare Edge:** Broadcast massal, D1 hot-path (`pintasend-chat`), KV cache, cron sync 2 jam ke Neon (`chat-sync-pintasend`), maintenance cron (`maintenance-pintasend`), self-serve Tripay, dan Platform Admin Console.
- [x] **Kirim Transkrip Chat via WhatsApp:** Tombol **Transkrip** di Inbox WhatsApp (nomor tujuan default nomor kontak, bisa diubah; tetap bisa dipakai saat percakapan selesai) dan opsi kirim transkrip saat akhir sesi Livechat standalone/widget. Transkrip dikirim sebagai pesan WhatsApp lewat device siap tenant, tanpa email. Spec: `docs/superpowers/specs/2026-12-21-whatsapp-transcript-design.md`.
- [x] **Demo Gratis 14 Hari:** Registrasi via tab `/register` / `/register?mode=demo` (`demo: true` → redirect `/home`), plan "Demo 14 Hari" + `Tenant.trialEndsAt`, kuota demo (1 user, tanpa batas chat bulanan, 50 kontak, 100 MAU, 1 campaign/bulan maks 50 penerima, 100 MB storage, 50 balasan AI/hari dengan fallback ke bot auto-reply biasa/keyword, 10 Knowledge Base, 2 device WhatsApp, 1 livechat), gate `TENANT_TRIAL_EXPIRED` saat trial habis (operasi & AI diblokir, menu operasional disembunyikan, banner upgrade), serta info demo di landing (Pricing, CTA, Footer). Spec: `docs/superpowers/specs/2026-12-21-demo-trial-14-hari-design.md`.
- [x] **AI Bot Setup Wizard (`/bot/setup`):** Wizard 5 langkah (Profil Usaha → Periksa & Aktifkan AI → Knowledge Base → Uji Simulasi → Selesai) dengan progres tersimpan di tabel `TenantAiSetup` dan endpoint `GET/PATCH /api/bot/ai-setup`; tenant dengan izin `bot:manage` yang belum selesai dialihkan dari `/bot` ke wizard. Spec: `docs/superpowers/specs/2026-12-21-ai-setup-wizard-design.md`.
- [x] **AI System Prompt Generator:** Tombol **Buat dengan AI** di Pengaturan AI memanggil `POST /api/bot/ai-config/generate-prompt` untuk menyusun draf Nama Persona + System Prompt dari profil usaha dan Knowledge Base aktif, lengkap dengan rate limit, Spend Cap, dan pencatatan `AiUsageLog` fitur `system_prompt_generate`. Spec: `docs/superpowers/specs/2026-12-21-ai-system-prompt-generator-design.md`.
- [x] **Polish & Whitelabel `/bot` + Livechat:** Header `/bot` baru (ikon Robot, tombol Setup Wizard), panel AI & Knowledge Base ditulis ulang (strip metrik, tab scroll + badge, kartu terpisah, toggle modern, KB/playground gaya bubble chat, leads table berlabel Indonesia), serta penghapusan istilah vendor/LLM (Gemini/LLM) dari seluruh teks dan pesan error yang terlihat tenant; standalone Livechat di-polish responsif & dinamis.
- [x] **UUIDv7 untuk Semua Tabel:** 50 model Prisma `@default(uuid(7))`, default DB Neon `DEFAULT uuidv7()` untuk 51 kolom `id`, generator runtime `src/lib/uuidv7.ts`, dan migrasi data existing 90 UUIDv4 → UUIDv7 di Neon + D1 (termasuk seluruh referensi `*Id`). Detail: §6.6.
- [x] **Platform Admin Metrics Dashboard (Rentang 7/30/90 Hari):** `/platform/metrics` mendukung filter 7/30/90 hari (WIB, default 30), KPI utama (total pesan, tingkat sukses kirim, tenant aktif, device online), aktivitas pesan harian, status pesan keluar, pemakaian AI, percakapan baru, status device + device perlu perhatian, top 5 tenant, sebaran paket & langganan, serta keuangan/penagihan (MRR non-internal, pendapatan MTD, order lunas). Detail: §6.7.
- [x] **Landing Katalog Paket Tanpa Harga & Add-on AI Chat Assistant:** Section landing `#paket` (sebelumnya `#harga`), kartu paket & add-on tanpa nominal harga dengan CTA **Hubungi Kami** ke WhatsApp, daftar add-on dari katalog, serta add-on baru `ai_chat_assistant` (katalog, seed, migrasi, perbandingan paket). Detail: §6.8.

---

## 2. Matriks Perbandingan Fitur: Barantum vs Mekari Qontak vs Cekat.AI vs SleekFlow vs PintaSend

> Benchmark **WATI** (2026-12-22) tidak ditambahkan sebagai kolom di matriks ini — lihat **§2.1 Gap Baru dari Benchmark WATI** di bawah matriks (baris 37–56) agar matriks 4-kompetitor yang ada tetap utuh.

> Legenda Status PintaSend: **`[x] Go Live`** · **`[~] Parsial`** · **`[ ] Gap`**

| No | Area Fitur | Barantum | Qontak | Cekat.AI | SleekFlow | PintaSend | Prioritas Gap |
| :- | :--- | :-: | :-: | :-: | :-: | :--- | :-: |
| 1 | **WhatsApp & Unified Omnichannel Inbox** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (WA Baileys + Livechat + Standalone Webchat) | — |
| 2 | **Multi-Agent Claim, Assign, Note, RBAC & Send Gate** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (lebih ketat dgn Send Gate & RBAC granular) | — |
| 3 | **Team Auto-Routing (`round_robin` / `least_busy`)** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`Team` + `routing.ts`) | — |
| 4 | **Skill-Based Routing & Ticket Priority Rules** | — | ✓ | — | Parsial | `[ ] Gap` (`priority` ada, tapi belum ada `skillTags` routing) | **P2** |
| 5 | **Business Hours & Off-Hours Auto-Reply** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`TenantBusinessHours` + KV) | — |
| 6 | **SLA Policy, Alert & Bulk Inbox Actions** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`SlaPolicy` + Bulk API) | — |
| 7 | **Inbox Analytics, Supervisor Monitor & CSAT** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`/analytics` + CSAT 1–5 + Export CSV) | — |
| 8 | **Cloud Storage Management & Kuota Media** | ✓ | — | — | — | `[x] Go Live` (R2 + `MediaAsset` + `/storage` + Auto-Cleanup) | — |
| 9 | **Blackbox Image Preview & Structured Download** | — | — | — | — | `[x] Go Live` (`MediaLightbox` + arsip terstruktur) | — |
| 10 | **Button & Multimedia Fallback (0-Token saat AI Off)** | ✓ | ✓ | — | ✓ | `[x] Go Live` (menu angka/Poll + multimedia + Livechat) | — |
| 11 | **Centralized Polling, Schedule & Tally Analytics** | — | — | — | — | `[x] Go Live` (`/polls` + auto-resolve + `poll.vote` rekapan) | — |
| 12 | **AI Agent + Knowledge Base + Lead Capture** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`MarketingLead` + Waiting List + Auto-Retry + Setup Wizard + Prompt Generator) | — |
| 13 | **Anti-Spam LLM (Trust Level 1–5) & Model Masking** | — | — | — | — | `[x] Go Live` (Keunggulan unik PintaSend) | — |
| 14 | **Rich Messaging WA (Poll, Lokasi, Kontak, Album, Catalog, Status)** | Parsial | Parsial | Parsial | Parsial | `[x] Go Live` (Poll/Lokasi/Kontak/Album/Status UI + API Catalog/Status aktif) | **P1** |
| 15 | **Channel Adapters (IG, FB, Telegram, TikTok, Email, SMS, Marketplace)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (baru `whatsapp_baileys` & `livechat`) | **P1** |
| 16 | **Visual Flow Builder & Multi-Step Menu (`BotFlow`)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (baru `BotRule` 1-step + Fallback Menu) | **P1** |
| 17 | **AI Multimodal (Baca Gambar/Vision & Transkrip Voice Note STT)** | — | — | ✓ | — | `[ ] Gap` (LLM baru memproses teks; belum baca foto/audio masuk) | **P1** |
| 18 | **In-Chat Payment Links (Chat-to-Buy via Tripay/Gateway)** | — | — | — | ✓ | `[ ] Gap` (Tripay baru utk billing SaaS, belum utk link bayar pelanggan di Inbox) | **P2** |
| 19 | **E-Commerce Order Triggers (Shopify / WooCommerce / Webhook)** | — | — | Parsial | ✓ | `[ ] Gap` (belum ada trigger notif order/resi otomatis) | **P2** |
| 20 | **AI Tool / External API Calling (Cek Ongkir, Booking, Cek Order)** | — | — | ✓ | ✓ | `[ ] Gap` (belum ada webhook/tool-calling eksternal untuk AI) | **P2** |
| 21 | **AI Follow-ups & Lost-Leads Re-engagement Otomatis** | — | — | ✓ | ✓ | `[ ] Gap` (Campaign ada, tapi belum ada AI auto-follow-up leads pasif) | **P2** |
| 22 | **CRM Kanban Pipeline, Company Entity, Goals & Custom Fields** | ✓ | ✓ | ✓ | ✓ | `[~] Parsial` (baru `MarketingLead` & `Contact.notes`, belum Kanban UI/Goals) | **P2** |
| 23 | **WhatsApp Official Cloud API (`whatsapp_cloud`)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (dibutuhkan Enterprise / native button resmi) | **P2** |
| 24 | **Click-to-WhatsApp Ads (CTWA) & UTM Attribution** | Parsial | Parsial | Parsial | ✓ | `[ ] Gap` (belum ada tracking sumber iklan CTWA di Conversation/Analytics) | **P3** |
| 25 | **Cloud Call Center & WhatsApp Call AI Summary** | ✓ | ✓ | ✓ | — | `[ ] Gap` (belum menangkap `call.received` / VoIP / ringkasan call) | **P3** |
| 26 | **Sales GPS Field Tracking / Check-in Kunjungan** | ✓ | ✓ | — | — | `[ ] Gap` (khusus tim sales lapangan; opsional Fase P3) | **P3** |
| 27 | **Tenant Audit Log, MAC Meter & PWA Push Notification** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (AuditLog baru untuk Platform Admin; belum ada MAC meter/PWA) | **P3** |
| 28 | **AI Chat Quality & Lead Neglect Audit (Admin-Only)** | — | — | — | — | `[x] Go Live` (Audit otomatis adaptif 1–10m khusus Owner/Admin di `/analytics`) | — |
| 29 | **Inbound Media Gate & Prompt-Injection Guard** | — | — | — | — | `[x] Go Live` (Tolak media saat AI aktif + sanitizer `<USER_UNTRUSTED_TEXT>`) | — |
| 30 | **LLM Pricing Snapshot, Notice & Monthly Spend Cap** | — | — | — | — | `[x] Go Live` (Snapshot per-log + notif tarif + Spend Cap Rp 500rb + cron KV) | — |
| 31 | **Tenant Billing Center & Role-Scoped AI Usage** | Parsial | Parsial | — | Parsial | `[x] Go Live` (`/billing` terpadu + `/ai-usage` filter harian/bulanan & pagination) | — |
| 32 | **Kirim Transkrip Chat via WhatsApp (Inbox & Livechat)** | ✓ (email) | ✓ (email) | ✓ | ✓ | `[x] Go Live` (Inbox + Livechat akhir sesi, kirim ke nomor WA tanpa email) | — |
| 33 | **AI Setup Wizard & Prompt Generator Terpandu** | — | — | — | — | `[x] Go Live` (`/bot/setup` 5 langkah + `generate-prompt` + whitelabel `/bot`) | — |
| 34 | **Demo Gratis 14 Hari (Self-Serve Trial)** | — | — | — | — | `[x] Go Live` (`/register?mode=demo` + kuota demo + gate trial habis + info landing) | — |
| 35 | **Platform Admin Cross-Tenant Metrics (Rentang 7/30/90 Hari)** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`/platform/metrics` + `GET /api/platform/metrics?days=`) | — |
| 36 | **UUIDv7 Time-Ordered IDs (Semua Tabel)** | — | — | — | — | `[x] Go Live` (generator app + default DB Neon + migrasi data v4→v7 Neon/D1) | — |

### 2.1 Gap Baru dari Benchmark WATI (2026-12-22)

> Sumber: `https://www.wati.io/id/pricing-comparison/?billing_period=annual` (paket WATI: Growth / Pro / Business, tagihan tahunan). Kolom competitor diringkas per baris; kolom PintaSend menunjukkan status saat ini. Fitur WATI yang **sudah** dimiliki PintaSend (shared inbox, auto-routing, jam operasional, chatbot bertingkat, broadcast, CSAT, dsb.) tidak diulang di sini.

| No | Area Fitur | WATI (Growth/Pro/Business) | PintaSend | Prioritas Gap |
| :- | :--- | :--- | :--- | :-: |
| 37 | **Smart Audience Segments (Tanpa Filter Manual)** | ✓ Segmen audiens cerdas bawaan, meningkatkan engagement & deliverability | `[ ] Gap` (`Contact.tags` ada, belum ada segmen dinamis berbasis perilaku/atribut) | **P2** |
| 38 | **Atribut Kontak Kustom & Impor/Ekspor Kontak** | ✓ Atribut kontak khusus + impor/ekspor kontak | `[~] Parsial` (impor CSV/Excel ada; atribut kustom = P2.1 Custom Fields) | **P2** |
| 39 | **Perutean Berbasis Kata Kunci & Webhook Chatbot/Konektor** | ✓ Routing chat berbasis kata kunci; webhook chatbot & konektor pihak ketiga (Pro+) | `[~] Parsial` (`BotRule` keyword 1-step; belum routing berbasis kata kunci ke antrean/agen & webhook keluar untuk chatbot) | **P2** |
| 40 | **Pengayaan Data Chatbot (Chatbot Data Enrichment)** | ✓ Chatbot dapat memperkaya data kontak saat percakapan | `[ ] Gap` (belum ada enrichment otomatis dari balasan chatbot) | **P3** |
| 41 | **Chatbot Saling Terhubung (Multi-Flow Handoff)** | ✓ Chatbot dapat memanggil/menyerahkan ke chatbot lain | `[ ] Gap` (baru 1 level `BotRule` + fallback menu) | **P3** |
| 42 | **Agen AI Bertingkat + Kredit AI Bulanan** | ✓ Astra AI agent 1/1/2/tak terbatas + kredit Wati AI bulanan (2k–20k) per paket | `[~] Parsial` (AI agent ada; belum tiering per paket & belum model kuota kredit AI sebagai unit monetisasi) | **P2** |
| 43 | **Terjemahan AI di Inbox (In-Chat Translation)** | ✓ Terjemahkan pesan instan & balas dalam bahasa sendiri tanpa keluar inbox (Beta) | `[ ] Gap` | **P3** |
| 44 | **Visibilitas Chat Operator (Scoped Agent Access)** | ✓ Batasi akses operator hanya ke percakapan yang ditugaskan | `[~] Parsial` (RBAC granular ada; belum mode "hanya percakapan saya" per agen) | **P3** |
| 45 | **Tahapan Lead & Pemilik Kontak (Lead Stages + Contact Owner)** | ✓ Tahapan lead + tetapkan pemilik kontak | `[~] Parsial` (`MarketingLead` status; belum stage pipeline & contact owner) → dirangkum P2.1 | **P2** |
| 46 | **Template Karousel, Penawaran Waktu Terbatas & Kupon Katalog** | ✓ Template karousel, limited-time offer, template katalog & kupon | `[ ] Gap` (rich messaging UI ada; belum template karousel/flash-sale) | **P3** |
| 47 | **Retargeting Broadcast (Baca & Balasan) + Urutan Siaran + Asisten Template AI** | ✓ Retargeting untuk baca/balas, retargeting balasan cepat tertentu, urutan siaran (broadcast sequence), asisten template AI | `[~] Parsial` (broadcast & penjadwalan ada; belum retargeting/sequence & AI template generator untuk broadcast — canned response generator sudah ada) | **P2** |
| 48 | **Pelacakan Klik URL & ROI Kampanye (Shopify)** | ✓ Lacak klik URL per broadcast; ROI kampanye untuk pengguna aplikasi Shopify | `[ ] Gap` (URL tracking klik campaign belum ada) | **P2** |
| 49 | **Kanal SMS & RCS** | ✓ SMS (Business) + RCS (biaya penyiapan mungkin berlaku) | `[ ] Gap` | **P3** |
| 50 | **Formulir Lead Generation WhatsApp** | ✓ Formulir 2/10 + formulir generasi lead WhatsApp | `[ ] Gap` (widget livechat ada; belum form lead terstruktur via WhatsApp) | **P3** |
| 51 | **Dasbor Analitik Lengkap & Laporan Terjadwal** | ✓ Dasbor dasar→semua analitik inbox, ringkasan kampanye, metrik ketersediaan operator, efisiensi tiket, balasan cepat siaran, laporan terjadwal, ekspor laporan on-demand | `[~] Parsial` (`/analytics` KPI+CSAT+export; belum laporan terjadwal/email, metrik agen lanjutan) | **P2** |
| 52 | **Manajemen Pesanan & Pembayaran WhatsApp (Order Mgmt, WhatsApp Pay, Checkout Katalog)** | ✓ Manajemen pesanan, Shoflo/PayTab/pembayaran lain, API WhatsApp Pay, checkout katalog, aplikasi checkout pihak ketiga | `[ ] Gap` (P2.4 In-Chat Payment Link menutup sebagian; belum order management & katalog checkout) | **P2** |
| 53 | **Konektor E-Commerce (Shopify, WooCommerce, dll.) & Sinkronisasi Katalog** | ✓ Shopify (+$4.9/bln), WooCommerce, Zoho, Hubspot, Salesforce, Twilio, Google Sheets, Zapier; sync katalog dua arah, event Shopify di aturan otomasi, sinkronisasi segmen Shopify, profil pelanggan dua arah | `[~] Parsial` (P2.4 e-commerce triggers; belum katalog sync & konektor native) | **P2** |
| 54 | **Keamanan Enterprise: IP Allowlist, Hosting Khusus, Penghapusan Chat Otomatis, Peran Terperinci, Domain Khusus** | ✓ IP allowlist, dedicated hosting, auto chat deletion, detailed roles, custom domain, verifikasi Meta Business | `[ ] Gap` (audit log tenant = P3.4; belum IP allowlist per key, retensi/auto-delete chat, domain khusus) | **P2** |
| 55 | **API & Webhook WhatsApp Publik + Batas Kuota API** | ✓ API kontak/pesan/penugasan/status tiket/mulai chatbot/atribut massal; batas API 10K–20M/bln, rate limit 30–100 calls/10s, webhook 2–4 | `[x] Go Live` (public API v1 + API keys + rate limit KV; belum kuota API per paket & endpoint tiket/status) | **P3** |
| 56 | **Dukungan Berjenjang (CSM, Onboarding Terpandu, Dukungan Prioritas)** | ✓ Email 24/5→24/7, chat, prioritas, CSM khusus, onboarding terpandu, setup khusus | `[ ] Gap` (bukan fitur produk; catat sebagai jalur monetisasi layanan) | **P3** |

**Fitur WATI yang sudah setara/unggul di PintaSend (tidak perlu gap closure):** shared team inbox, assign/claim/note, balasan cepat, tag/filter/ekspor chat, chatbot menu & keyword (1-step), jam operasional + OOO, penugasan round robin, penyamaran nomor & nama operator, broadcast massal + penjadwalan + kecepatan tinggi (OpenWA pacing), multi nomor WhatsApp, widget chat situs, katalog produk WA, CTWA (OpenWA 0.38 `adReferral` — tinggal attribution, baris 24), analitik inbox dasar, ekspor CSV, billing & kuota per paket.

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

### Fase P1 — Ekspansi Kanal, AI Multimodal & Menu Chatbot Terstruktur
- **P1.1 Channel Adapters:** `telegram` (Bot API webhook), `instagram` & `facebook` (Meta Graph API), dan `email` (Cloudflare Email Routing + Resend).
- **P1.2 Multi-Step Menu Bot (`BotFlow`):** Builder menu interaktif (mis. `1. Info Harga`, `2. Cek Order`, `3. Hubungi CS`) dengan state sesi di KV (`PINTSEND_CACHE`, TTL 30 menit) — **0 token LLM** sebelum eskalasi ke AI/CS.
- **P1.3 AI Multimodal (Vision + Voice Note STT):** Kemampuan AI Agent membaca gambar produk/bukti transfer masuk dan mentranskrip voice note (`audio/ogg`) pelanggan sebelum menjawab (menutup keunggulan Cekat.AI).
- **P1.4 OpenWA Rich UI Finishing:** `[x] Selesai` — UI WhatsApp Status / Story composer (Devices & Inbox, riwayat, hapus) & Multi-Image Album (`send-album`) di Inbox & Campaign. Spec: `docs/superpowers/specs/2026-12-21-openwa-rich-ui-design.md`.
- **P1.5 Kirim Transkrip Chat via WhatsApp:** `[x] Selesai` — `src/lib/whatsappTranscript.ts` + `src/lib/transcriptMessages.ts`; route `POST /api/inbox/conversations/[id]/messages/transcript` + tombol **Transkrip** di `ChatThread`; opsi akhir sesi Livechat standalone & widget `v1.js` memakai nomor WhatsApp; `POST /api/public/livechat/end` menerima `whatsapp` (email tetap sebagai cadangan). Spec: `docs/superpowers/specs/2026-12-21-whatsapp-transcript-design.md`.

---

### Fase P2 — Mini CRM Pipeline, AI Tool Calling, Follow-up & Cloud API
- **P2.1 Mini CRM & Custom Fields Kontak:**
  - Tambah entitas `Company` (perusahaan konsumen) + `customFieldsJson` pada `Contact` & `ContactCustomFieldDef` per tenant.
  - Perluas `MarketingLead` menjadi Kanban Pipeline (`new` → `contacted` → `qualified` → `proposal` → `won` / `lost`) dengan `dealValue` & sinkronisasi ke sidebar kanan Inbox.
- **P2.2 AI Tool Calling & Auto Follow-up (Cekat.AI Parity):**
  - Integrasi HTTP Tool/Webhook untuk AI Agent (cek ongkir, cek stok/order, booking jadwal) + jadwal **AI Follow-up** otomatis untuk *lost leads* yang tidak membalas.
- **P2.3 WhatsApp Official Cloud API (`whatsapp_cloud`):**
  - Adapter resmi Meta Cloud API (`src/lib/channels/whatsappCloud.ts`) dengan estimasi biaya template Meta sebelum broadcast (*Broadcast Cost Estimator*) untuk paket Enterprise.
- **P2.4 In-Chat Payment Links & E-Commerce Order Triggers (SleekFlow Parity):**
  - **In-Chat Payment Link:** Agen atau AI dapat membuat link pembayaran instan (via Tripay/payment gateway tenant) dan mengirimkannya langsung ke chat pelanggan, lengkap dengan notifikasi status lunas otomatis ke thread Inbox.
  - **E-Commerce Triggers:** Endpoint webhook siap pakai untuk Shopify / WooCommerce / toko custom agar otomatis mengirim konfirmasi order & nomor resi via WhatsApp.

### Fase P2.5 — Gap WATI: Segmentasi, Routing Lanjut & Monetisasi AI (2026-12-22)
- **P2.5.1 Smart Audience Segments:** Mesin segmen dinamis berbasis atribut/Tags/perilaku (mis. "kontak yang membaca broadcast tapi belum balas", "lead terbuka > 7 hari"), cache KV, reusable sebagai audiens Campaign & Poll; ekspor segmen CSV.
- **P2.5.2 Keyword Routing & Webhook Chatbot:** Perluas `BotRule` menjadi routing antrean/agen berbasis kata kunci (dispatch ke `Team` tertentu), plus **webhook keluar** saat chatbot butuh aksi eksternal (menutup paritas "webhook chatbot dan konektor pihak ketiga" WATI; beririsan dengan P2.2 AI Tool Calling).
- **P2.5.3 Tiering AI Agent + Kuota Kredit AI:** Model monetisasi "kredit AI" per paket (unit kredit bulanan, burn per fitur AI: reply, generate prompt, quality audit) — extends `Plan.maxAiRepliesPerDay` & Spend Cap menjadi sistem kredit; tampilkan sisa kredit di `/bot` & `/ai-usage`.
- **P2.5.4 Broadcast Intelligence:** Retargeting (pengirim ulang ke kontak yang **baca tapi tidak balas**, dan ke yang balas cepat dengan pesan lanjutan), **broadcast sequence** (urutan bertenggat), **URL click tracking** per broadcast (link pendek + pencatatan klik di `MessageLog`/event), dan **Asisten Template AI** untuk broadcast (generator template kampanye, extends `AiFeature` + Prompt Generator yang sudah ada).
- **P2.5.5 Keamanan Enterprise Tenant:** **IP allowlist per API key/device** (extends `ApiKey` + gate di `src/lib/apiKeys.ts`), **retensi/auto-delete chat** per tenant (cron maintenance, paritas "penghapusan chat otomatis"), dan **domain khusus** untuk livechat widget (custom domain + TLS via Cloudflare for SaaS).

### Fase P2.6 — Gap WATI: Commerce & Katalog (2026-12-22)
- **P2.6.1 Manajemen Pesanan:** Tabel `Order` tenant (id eksternal, status, item, total) + endpoint sinkron dari webhook e-commerce (P2.4) dan input manual agen; panel pesanan di sidebar Inbox.
- **P2.6.2 Katalog Checkout & Kupon:** Perluas `catalog/products` (OpenWA rich messaging) menjadi alur checkout in-chat (pilih item → keranjang → link bayar P2.4 → konfirmasi), template **kupon** & **penawaran waktu terbatas** (limited-time offer) sebagai tipe pesan baru via OpenWA.
- **P2.6.3 Sinkronisasi Katalog E-Commerce:** Konektor Shopify/WooCommerce (API resmi tenant) untuk sinkronisasi katalog dua arah + event order/stok sebagai pemicu aturan otomasi (paritas "event Shopify dalam aturan otomasi" & "sinkronisasi profil pelanggan dua arah" WATI).

---

### Fase P3 — Marketplace, Ads Attribution, Call AI Summary & Mobile Experience
- **P3.1 Marketplace Connectors:** Shopee & Tokopedia Seller Chat API.
- **P3.2 Click-to-WhatsApp Ads (CTWA) & UTM Attribution:** Melacak sumber iklan (`ctwaClid`, campaign UTM) pada `Conversation` dan menampilkannya di `/analytics`.
- **P3.3 WhatsApp Call Log & AI Summary:** Menangkap event `call.received` / `call.missed` dari Gateway dan membuat ringkasan/tindak lanjut otomatis ke Inbox.
- **P3.4 Tenant Audit Log, MAC Meter & PWA Push Notification:**
  - Halaman **Audit Log Aktivitas Tim** untuk Owner/Admin tenant + meter **Monthly Active Contacts (MAC)**.
  - `manifest.webmanifest` + Service Worker + Web Push (VAPID) untuk notifikasi real-time di HP & Desktop.

### Fase P3.5 — Gap WATI: Kanal & Formulir Tambahan (2026-12-22)
- **P3.5.1 Kanal SMS & RCS:** Adapter SMS (provider Indonesia: Tokocabang/Voucher/Infobip) & RCS (via BSP) sebagai `ChannelAccount` tipe baru; masuk ke unified inbox & campaign.
- **P3.5.2 Formulir Lead Generation WhatsApp:** Widget/formulir terstruktur (nama, kebutuhan, dropdown) yang otomatis membuat `MarketingLead` + pesan balasan ke WhatsApp pelanggan (paritas "formulir generasi lead WhatsApp" WATI).

### Fase P3.6 — Gap WATI: AI Inbox Experience (2026-12-22)
- **P3.6.1 Terjemahan AI di Inbox:** Tombol terjemahkan per pesan & mode auto-translate balas (paritas "Terjemahan AI" WATI); model teks murah, dicatat sebagai `AiFeature` `chat_translation` dengan Spend Cap.
- **P3.6.2 Scoped Agent Visibility:** Mode "hanya percakapan saya" per agen (extends `_access.loadMemberInboxAccess` + filter list).
- **P3.6.3 Chatbot Data Enrichment & Multi-Flow Handoff:** Chatbot menulis atribut kontak saat percakapan (enrichment) dan kemampuan chatbot memanggil/menyerahkan ke chatbot/flow lain (extends `BotFlow` state machine).

### Fase P3.7 — Gap WATI: Analitik Lanjut & Kuota API (2026-12-22)
- **P3.7.1 Laporan Terjadwal & Metrik Agen Lanjut:** Cron email/WA laporan analitik (inbox, kampanye, SLA, ketersediaan operator, efisiensi tiket); extends `/analytics` + maintenance worker.
- **P3.7.2 Kuota API per Paket & Endpoint Manajemen:** Batas panggilan API bulanan per `Plan` (extends `quota.ts`), endpoint API status tiket/penugasan untuk otomasi eksternal, dan rate limit per key yang bisa dikonfigurasi per paket.
- **P3.7.3 Dukungan Berjenjang (Non-Produk):** SLA dukungan & onboarding terpandu sebagai bagian paket Business — dicatat untuk strategy monetisasi, bukan implementasi kode.

---

## 3. Catatan Arsitektur & Biaya Cloudflare
- Konfigurasi berfrekuensi baca tinggi (`BusinessHours`, `SlaPolicy`, `Team`, `BotRule`, widget Livechat, AI config/KB, model pricing) di-cache di **KV (`PINTSEND_CACHE`)** agar 0 query Neon saat chat berlangsung.
- Transaksi chat kanal baru tetap melalui `conversationStore.ts` & `messageStore.ts` ke **D1 `pintasend-chat`** dan disinkronkan tiap 2 jam ke Neon oleh `chat-sync-pintasend` (kini termasuk `CsatResponse`, `MarketingLead`, `PollVote`).
- Storage media R2 terukur per tenant via `MediaAsset` sehingga aman dalam batas gratis **10 GB R2** dan bisa dimonetisasi lewat Add-On Extra Storage.
- Semua jalur panas request/pesan sudah **Neon-free** (lihat §4). Neon hanya disentuh pada cold miss/path administratif, batch sync, dan flush antrean terjadwal.

---

## 4. Optimasi Jalur Panas D1/KV (2026-12-18)

Tujuan: mencegah traffic tinggi ke NeonDB. Prinsip: **Neon = SSOT dingin**, **D1 = jalur panas**, **KV = cache/antrean ringan**. Fallback Neon tetap ada bila binding D1/KV tidak tersedia (dev/test).

### 4.1 Request & auth (0 query Neon saat D1 hit)
- `auth.ts` jwt callback: revalidasi `Tenant.suspendedAt` dari replika D1 `PINTSEND_AUTH_DB` (`Tenant`), fallback Neon bila D1 miss/error.
- `tenantGate.getTenantActivation`: D1-first (`suspendedAt`, `activatedAt`); `planId` hanya diambil dari Neon via `{ includePlanId: true }` (dipakai `billing/orders`).
- `_access.loadMemberInboxAccess`: KV cache `inbox:access:v1:{tenantId}:{userId}` (logikal TTL 120 dtk, KV 300 dtk); invalidasi saat CRUD tim / `setTeamMembers`.
- Routing: auto-assign mem-patch `lastAssignedUserId` di cache KV routing in-place (tidak invalidate); validasi `teamId` di assign route via routing cache KV (fallback Neon).
- `getBotRulesCached` meng-cache array kosong juga.
- Livechat widget: KV `tenant:cfg:widget:{widgetKey}` (300 dtk) → D1 `LivechatWidgetCache` → Neon, dengan write-back D1 + KV.
- `getStorageQuota`: 3 query Neon → 1 query (plan + addon array + SUM dalam satu SELECT).

### 4.2 Tabel chat di D1 (`pintasend-chat`)
DDL: `prisma/d1-chat-schema.sql`, migrasi `prisma/d1-migrations/2026-12-18-chat-sync-tables.sql` (sudah diterapkan ke D1 remote).
- `CsatResponse`: submit/cek duplikat/analytics CSAT baca-tulis D1-first, fallback Neon.
- `MarketingLead`: AI lead capture (`saveMarketingLead`), daftar/PATCH leads, export leads D1-first, fallback Neon.
- `PollVote`: upsert vote (`poll.vote` webhook) dan rekap hasil/voterCount D1-first, fallback Neon; mapping dispatch tetap KV cache.
- `workers/chat-sync/worker.js` menyinkronkan ketiganya D1 → Neon pada batch 2 jam.

### 4.3 Outbox webhook di D1 (`pintasend-auth`)
DDL: `prisma/d1-migrations/2026-12-18-webhook-delivery.sql` (sudah diterapkan ke D1 remote).
- `src/lib/webhookDelivery.ts` (enqueue, mark, claim, cancel) D1-first, fallback Neon.
- `workers/webhook-delivery/worker.js` memakai binding `PINTSEND_AUTH_DB` (ditambahkan di `workers/webhook-delivery/wrangler.jsonc`) untuk claim/update outbox; jalur Neon hanya dipakai bila binding tidak ada.

### 4.4 Status/restriction device didefer
- `src/lib/deviceNeonSync.ts`: antrean KV `neon:pending:device:{deviceId}` (TTL 1 jam, merge patch) + sinyal `work:device-sync`.
- `api/webhooks/gateway/route.ts`: `session.status` & `session.restriction` update D1 + invalidasi cache secara sinkron, lalu hanya enqueue KV (tanpa await Neon).
- `api/internal/device-neon-flush` (proteksi `x-cron-secret` / principal inbox) menulis antrean ke Neon `Device` (CASE update), dipanggil maintenance cron tiap menit saat sinyal due.
- `workers/d1-resync/worker.js`: upsert Device dari Neon dilewati bila baris D1 lebih baru (`updatedAt`), mencegah tulis defer tertimpa.

### 4.5 Saldo prepaid di D1 (`pintasend-auth`)
DDL: `prisma/d1-migrations/2026-12-18-credit-d1.sql` (sudah diterapkan ke D1 remote).
- `TenantBalance` + `CreditLedger` (kolom `neonSynced`): `getBalance` KV 30 dtk → D1 (hidrasi dari Neon saat baris hilang); `spendCredit` potong atomik di D1 (`UPDATE ... WHERE balance >= ? RETURNING balance`) + ledger D1 `neonSynced=0`, tanpa query Neon saat kirim; `addCredit` (topup, cold path) tetap tulis Neon + mirror D1.
- `src/lib/creditSync.ts` + `api/internal/credit/flush`: batch sinkron ledger D1 → Neon dan upsert saldo absolut D1 ke Neon `TenantBalance`, tandai `neonSynced=1`.
- Sinyal `work:credit-sync` dibaca maintenance cron tiap menit (`workers/maintenance/worker.js`), idle bila tidak ada antrean.

---

## 5. Penambahan Fitur Keamanan AI, Billing & Spend Cap (2026-12-18)
- **Inbound Media Restriction & Prompt-Injection Guard:** `src/lib/ai/inputGuard.ts` (`detectMaliciousInput`, `sanitizeTextForAi`) memblokir payload skrip/prompt-injection sebelum LLM dipanggil (0 token + penalti Trust Level), membungkus input user dengan `<USER_UNTRUSTED_TEXT>`, serta memblokir media non-teks di Livechat (`403`) dan WhatsApp (cooldown KV 5 menit) selama `assignedAgentId === null`.
- **LLM Pricing Snapshot & Tenant Notice:** `AiUsageLog` menyimpan `costUsd`, `costIdr`, dan `pricingSnapshotJson` per request (D1 & Neon) agar pembaruan harga tidak mengubah histori/billing lama. Perubahan harga di Platform Admin dicatat ke `AiPricingChangeLog` (memakai alias `displayName`) dan memunculkan banner dismissible di UI tenant (`AiPricingNoticeAck`).
- **Tenant Billing & Role-Scoped AI Usage:** Halaman terpisah `/billing` (`GET /api/billing/invoices`) menyatukan `Order` dan `Invoice` (dengan tab kedua **Penggunaan & Biaya AI**), sedangkan `/ai-usage` (`GET /api/bot/ai-usage`) menyediakan filter `daily`/`monthly`/`custom`/`all`, rekap harian, dan pagination dengan redaksi data biaya otomatis untuk role non-billing (`!owner && !tenant_admin`).
- **Monthly AI Spend Cap (Cron KV Snapshot):** Default global Rp 500.000/bulan (`AiPricingRule.monthlySpendCapIdr`), dapat dikustomisasi oleh Platform Admin dan diperketat mandiri oleh tenant (`Tenant.aiSpendCapIdr` via `PUT /api/bot/ai-usage/spend-cap`). Pembacaan spend memakai snapshot KV non-blocking (`ai:spend_snapshot:{tenantId}:{YYYY-MM}`) yang disinkronkan worker `maintenance-pintasend` via sinyal `work:ai-spend-sync` → `POST /api/internal/ai-spend/sync`.


### 4.6 Operasional & verifikasi
- D1 migration remote yang sudah diterapkan: `2026-12-18-chat-sync-tables.sql` (chat), `2026-12-18-webhook-delivery.sql` & `2026-12-18-credit-d1.sql` (auth).
- Deploy ulang worker yang berubah: `maintenance-pintasend`, `webhook-delivery-pintasend`, `chat-sync-pintasend`, `d1-resync-pintasend`; pastikan binding D1/KV sesuai `wrangler.jsonc` tiap worker.
- Data Neon yang tetap dingin: `WebhookDelivery` (hanya worker saat fallback), `CsatResponse`/`MarketingLead`/`PollVote` (hanya sync 2 jam), saldo/ledger (flush per menit), dan `Device` status (flush per menit).
- Verifikasi: unit test terkait (`csat`, `analytics`, `autoResponder`, `polls`, `credit`, `creditSync`, `deviceNeonSync`, `webhookDelivery`, `workSignal`, worker tests) + `tsc --noEmit` + `eslint` lulus.

---

## 6. Demo Gratis 14 Hari, AI Setup Wizard & Polish `/bot` (2026-12-21/22)

### 6.1 Demo Gratis 14 Hari
- **Skema & migrasi:** `Plan.maxAiRepliesPerDay` (kuota balasan AI harian WIB bila terisi), `Tenant.trialEndsAt` (Neon `TIMESTAMPTZ`, D1 `pintasend-auth` `TEXT`), baris `Plan` "Demo 14 Hari" (`id 00000000-0000-7000-8000-000000000104`, `isPublic=false`, `priceMonthly=0`, `kind='subscription'`, `maxAiRepliesPerDay=50`). Migrasi: `prisma/migrations/2026-12-21-demo-trial.sql`, `prisma/d1-migrations/2026-12-21-tenant-trial-ends-at.sql` (keduanya sudah diterapkan ke Neon & D1).
- **Limit demo:** 1 user, tanpa batas chat bulanan (`maxMessagesPerMonth = NULL`), 50 kontak, 100 MAU, 1 campaign/bulan (maks 50 penerima), 100 MB storage, 50 balasan AI/hari (saat tercapai beralih ke bot auto-reply biasa/keyword & menu fallback non-LLM), 10 Knowledge Base, 2 device WhatsApp, 1 livechat. Telegram diabaikan untuk demo. Migrasi terbaru: `prisma/migrations/2026-12-26-demo-trial-remove-monthly-cap.sql`.
- **Alur registrasi:** Landing (Hero) CTA ke `/register?mode=demo`; `/register` punya tab **Paket Berbayar** / **Coba Demo Gratis 14 Hari**; `POST /api/auth/register` dengan `demo: true` memanggil `registerTenantOwner(input, { demo: true })` → plan Demo, `activatedAt=now`, `trialEndsAt=now+14 hari`, clone D1 berisi `trialEndsAt`, redirect `/home`.
- **Gate trial habis:** `getTenantActivation` mengisi `trialEndsAt`/`trialExpired`; `assertTenantCanOperate` mengembalikan `TENANT_TRIAL_EXPIRED`; device/kirim pesan/AI otomatis diblokir, menu operasional disembunyikan, banner upgrade di layout & halaman Langganan. Upgrade berbayar (subscription maupun top-up Espresso dari plan Demo) mengosongkan `trialEndsAt`.
- **Info landing:** Kotak Demo di `Pricing.tsx` (batas demo, tanpa kartu kredit, data tetap tersimpan, tombol `/register?mode=demo`), tautan di `CtaSection.tsx` dan `Footer.tsx`, serta tautan CTA di `Hero.tsx`.
- **Referensi kode:** `src/lib/demoTrial.ts`, `src/lib/register.ts`, `src/lib/quota.ts`, `src/lib/quotaCounter.ts`, `src/lib/tenantGate.ts`, `src/lib/billing.ts`, `src/lib/tenantStore.ts`, `src/lib/authStore.ts`, `src/app/api/auth/register/route.ts`, `src/app/register/page.tsx`, `src/components/dashboard/SubscriptionDashboard.tsx`.

### 6.2 AI Bot Setup Wizard
- **Tabel `TenantAiSetup`:** `tenantId` PK, `currentStep` (1–5, default 1), `completedAt`, `dismissedAt`, `updatedAt`. Migrasi `prisma/migrations/2026-12-21-ai-setup-wizard.sql` (sudah diterapkan ke Neon). Progres dianggap pending jika `completedAt` & `dismissedAt` kosong dan `AiBotConfig.isActive = false`; user dengan izin `bot:manage` yang membuka `/bot` dialihkan ke `/bot/setup`.
- **Endpoint `GET/PATCH /api/bot/ai-setup`:** login + izin `bot:manage`; `GET` mengembalikan `{ ok, canManage, tenantName, progress, config, entries, deviceReady }`; `PATCH` menerima `{ currentStep?, completed?, dismissed? }` (validasi langkah 1–5, minimal satu field, 400 bila tidak valid).
- **Langkah wizard (simpan otomatis):** (1) Profil Usaha → generate system prompt via `POST /api/bot/ai-config/generate-prompt` atau isi manual; (2) Periksa & Aktifkan AI (`PUT /api/bot/ai-config`, channel WA/Livechat, kata kunci & pesan eskalasi); (3) Knowledge Base (tambah cepat via `POST /api/bot/knowledge`); (4) Uji Simulasi (`POST /api/bot/ai-test`, tampilkan jawaban, status eskalasi, KB dirujuk); (5) Ringkasan & selesai (`completed: true`) atau tombol **Lewati dulu** (`dismissed: true`).
- **Referensi kode:** `src/lib/ai/setupWizard.ts`, `src/app/api/bot/ai-setup/route.ts`, `src/components/bot/AiSetupWizard.tsx`, `src/app/(app)/bot/setup/page.tsx`, `src/app/(app)/bot/page.tsx`. Tes: `src/lib/ai/setupWizard.test.ts`, `src/app/api/bot/ai-setup/route.test.ts`.

### 6.3 AI System Prompt Generator
- Tombol **Buat dengan AI** di samping kolom System Prompt memanggil `POST /api/bot/ai-config/generate-prompt` (auth + izin `bot:manage`, rate limit 10/menit per user per tenant, cek Spend Cap, ambil `Tenant.name` + KB aktif).
- `buildSystemPromptGeneratorPrompt` (`src/lib/ai/systemPromptGenerator.ts`) menyusun instruksi; hasil dicatat ke `AiUsageLog` fitur `system_prompt_generate` dan mengembalikan `{ personaName, systemPrompt, knowledgeUsed, model, usage }`.
- `GET /api/bot/ai-config` menyertakan `tenantName`; `AiFeature` di `src/lib/ai/gemini.ts` ditambah `system_prompt_generate`; filter fitur di `AiUsagePanel` ditambah opsi **System Prompt Generator**.

### 6.4 Polish & Whitelabel `/bot` + Livechat Standalone
- **Halaman `/bot`:** eyebrow "Automation" dihapus, header baru dengan ikon Robot, judul/subjudul diperbarui, tombol **Setup Wizard**, metadata `Auto-Reply Bot — PintaSend`.
- **Panel `AiKnowledgePanel.tsx` (ditulis ulang):** strip metrik 4 kolom (2x2 mobile), tab scroll horizontal + badge + role tab, animasi `bk-panel-in` (dengan reduced-motion), kartu terpisah, toggle switch modern, generator prompt, daftar tombol flat, KB + playground bergaya bubble chat, tabel leads dengan label status Indonesia + badge kanal. Logika fetch/save/upload/generate/addKnowledge/remove/playground/leads tetap.
- **Whitelabel:** teks vendor/LLM di UI tenant dihapus (`Gemini LLM`, `0 token LLM`, `Uji bagaimana Gemini...`, `Monitoring Token AI` → istilah netral); `friendlyAiError` menyaring istilah vendor. Pesan error di `src/app/api/bot/ai-config/generate-prompt/route.ts`, `src/app/api/bot/ai-test/route.ts`, `src/app/api/inbox/canned-responses/generate/route.ts` dibuat generik; `QuickReplyModal.tsx` → "Auto-Generate dengan AI"; `AiUsagePanel.tsx` → "Pemakaian AI".
- **Livechat standalone:** `src/components/chat/StandaloneWebchatClient.tsx` dan `src/app/chat/[widgetKey]/page.tsx` di-polish agar responsif dan dinamis.
- **Validasi:** `npx tsc --noEmit` bersih; tes 75 lulus (8 file terkait demo trial) + tes endpoint bot lulus; render production `/bot` tab Pengaturan AI (desktop 1440 & mobile 390) dan tab Knowledge Base tidak mengandung `gemini|llm|google|openai|chatgpt|gpt`; deploy production sukses (versi `6f82142a-b126-4773-948c-f469175bcdf3`). Tab Leads Marketing & Rule Keyword belum dibuka visual di browser.

### 6.5 Catatan commit
- Commit `cb2f6d2` — *feat: add 14-day demo trial, AI setup wizard, and whitelabel /bot polish* (45 file). Lima file platform metrics pre-existing tidak diikutsertakan.

### 6.6 UUIDv7 untuk Semua Tabel (2026-12-22)
- **Default & generator:** 50 model Prisma memakai `@default(uuid(7))`; Neon (PostgreSQL 18) diberi default `DEFAULT uuidv7()` untuk 51 kolom `id` (`prisma/migrations/2026-12-22-uuidv7-defaults.sql`, sudah diterapkan). Runtime memakai `src/lib/uuidv7.ts`; ditambah helper `uuidv7FromTimestamp(ms)` untuk mempertahankan waktu `createdAt` saat migrasi.
- **Sumber UUIDv4 yang ditutup:** `src/lib/templateSync.ts` (3× `gen_random_uuid()` → parameter `uuidv7()`), `prisma/seed-demo-pintasend.mjs` dan `prisma/backfill-omnichannel-conversations.mjs` (`randomUUID` → `prisma/uuidv7.mjs`).
- **Migrasi data existing:** `prisma/migrate-uuidv4-to-v7.mjs` memetakan 90 UUIDv4 → UUIDv7 (timestamp dari `createdAt`), memperbarui PK dan seluruh kolom referensi `*Id` di Neon dalam satu transaksi (FK deferrable sementara), lalu memakai ID baru yang sama di D1 `pintasend-auth` dan `pintasend-chat`.
- **Verifikasi:** 0 UUIDv4 internal di Neon; 0 FK orphan; 0 UUIDv4 internal di D1. Sisa 9 nilai v4 di D1 hanya ID eksternal OpenWA (`Device.sessionId`, `Device.webhookId`, `ChannelAccount.externalId`) yang memang tidak boleh diubah. Data tes non-UUID `e2e-*` dibiarkan. Tes `uuidv7.test.ts` (6) dan `templateSync.test.ts` (6) lulus; `npx tsc --noEmit` bersih.
- **Catatan:** ID percakapan livechat yang sedang terbuka di browser tamu berubah sehingga perlu reload; ApiKey tetap valid karena autentikasi memakai hash.

### 6.7 Platform Admin Metrics 7/30/90 Hari (2026-12-22)
- **Rentang waktu:** `GET /api/platform/metrics?days=7|30|90` dan `/platform/metrics?days=` memakai `parsePlatformMetricRange` (nilai lain → default 30 hari); perhitungan WIB, seri harian selalu lengkap termasuk hari tanpa pesan.
- **Metrik baru (`src/lib/platform.ts`):** `summary` (total pesan, masuk/keluar/gagal, tingkat sukses kirim, delta vs periode sebelumnya, tenant aktif/total/suspend/berbayar/baru, device online/total/perlu perhatian), `dailyBreakdown` (masuk/keluar/gagal per hari), `deliveryBreakdown`, `conversations` (open/pending/resolved/lainnya + resolution rate), `aiUsage` (total sukses/error, rasio sukses, token, rata-rata latency, rincian per fitur), `planDistribution`, `subscriptions`, `deviceAttention`, `topTenants` (dengan plan & tanda tenant internal/demo), serta `financial` (MRR dari plan subscription tenant aktif non-internal, pendapatan MTD, order lunas, volume prepaid). Tenant internal seed (`PLATFORM_INTERNAL_TENANT_IDS`) dikecualikan dari MRR/tenant berbayar tetapi tetap dihitung untuk aktivitas.
- **UI (`src/components/platform/MetricsView.tsx`):** toolbar pilihan rentang 7/30/90 hari + tombol **Muat ulang** (`router.refresh`), KPI utama, grafik aktivitas pesan harian, distribusi status pesan keluar, pemakaian AI, percakapan baru, status device + daftar device perlu perhatian, top 5 tenant, sebaran paket & langganan, serta kartu keuangan & penagihan dengan empty state.
- **Halaman & API:** `src/app/platform/metrics/page.tsx` (searchParams `days`, `force-dynamic`) dan `src/app/api/platform/metrics/route.ts` (khusus `platform_admin`).
- **Verifikasi:** `npx vitest run src/lib/platformFinancialMetrics.test.ts` lulus (7 tes: parsing rentang, metrik keuangan, hasil kosong, agregasi WIB, tenant/langganan/device/AI/percakapan). Lima file terkait masih berupa perubahan uncommitted di working tree.

### 6.8 Landing Katalog Paket Tanpa Harga & Add-on AI Chat Assistant (2026-12-22)
- **Landing `#paket`:** section `Pricing.tsx` berubah dari `#harga` menjadi `#paket` (tautan Nav, Hero, CtaSection, Footer ikut diperbarui). Nominal harga paket & add-on tidak ditampilkan lagi; kartu paket memakai CTA **Hubungi Kami** ke WhatsApp `6281776753715` dengan pesan sesuai nama paket, dan daftar add-on hanya menampilkan modul yang tersedia.
- **Salinan katalog:** `src/lib/catalog.ts` dan `src/lib/planComparison.ts` memakai istilah netral ("Fleksibel sesuai pemakaian", "Sesuai pemakaian", tanpa harga di hint add-on); "Biaya aktivasi sekali"/"Random delay gratis" dihapus dari ringkasan fitur kartu.
- **Add-on baru `ai_chat_assistant`:** ditambah ke `src/lib/addonKeys.ts` (`ADDON_KEYS`, `KNOWN_ADDON_KEYS`, `ADDON_KEY_LABELS`, `AI_CHAT_ASSISTANT_ADDON_KEY`), baris perbandingan paket **AI Chat Assistant** (`planComparison.ts`), seed `prisma/seed.ts` (id `10000000-0000-7000-8000-000000000008`, `priceMonthly=NULL`), dan migrasi `prisma/migrations/2026-12-22-addon-ai-chat-assistant.sql` (sudah diterapkan ke Neon; harga NULL = aktivasi lewat kontak/grant manual).
- **Verifikasi:** `npx vitest run src/lib/addonKeys.test.ts` dan `npx vitest run src/lib/platformFinancialMetrics.test.ts` lulus; `npx tsc --noEmit` bersih.
