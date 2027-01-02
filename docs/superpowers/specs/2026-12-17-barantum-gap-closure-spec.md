# Spec Penutupan Gap Fitur: PintaSend vs Barantum, Mekari Qontak, Cekat.AI, SleekFlow & WATI

**Date:** 2026-12-17 (Unified 4-Competitor Benchmark) — diperbarui 2026-12-18 (Optimasi Jalur Panas D1/KV) — diperbarui 2026-12-22 (Demo Gratis 14 Hari, AI Setup Wizard, Prompt Generator, Whitelabel `/bot`, UUIDv7, Platform Metrics 7/30/90 Hari & Katalog Paket Tanpa Harga) — diperbarui 2026-12-22 (Benchmark WATI: +18 baris gap baru §2.1, fase P2.5–P2.10 & P3.5–P3.7) — diperbarui 2026-12-31 (Pasca-2026-12-22: AI Personas & NalaNiaga, Multi-Backend Gateway OpenWA+GOWA, Notification Template Wizard, Import KB Excel/CSV, LLM Multi-Provider + Fallback + BYOK, OCR Vision 3-Tahap, Storage Multi-Provider S3, RAG D1+KV FAQ Instan 0 Kredit, Paket Kampus & Termin 3/6/12, Outreach No-Response Gate, Unified UI Kit/DataTable Wave 1–4, CTWA/UTM Attribution, Scoped Agent Access, Domain `pintasend.id` + Scalar OpenAPI) — diperbarui 2026-12-31 (Pemulihan AI Auto-Reply `firstPaidAt`, Atomic Lock `AiRetryJob`, Perbaikan `npm run deploy` & Impersonation Read Guard Inbox — live `fba3eb59`) — diperbarui 2027-01-01 (Ringkasan Percakapan AI / Chat Summary: konteks panjang, prompt holistik, UI `/ai-usage` & detail ramah operator — live `36e68b6d`)  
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
- [x] **Multi-Backend Gateway OpenWA + GOWA:** Abstraksi `GatewayService` + router `Device.backend` (`openwa` default | `gowa`), klien GOWA (Basic Auth, `X-Device-Id`, envelope `{code,message,results}`), verifikasi webhook per backend, dan dukungan pembuatan device GOWA. Spec: `docs/superpowers/specs/2026-12-24-multi-backend-gateway-design.md`. Detail: §7.1.
- [x] **Migrasi Domain `pintasend.id` & Scalar OpenAPI 3.1:** Domain kanonis `pintasend.id`, `api.pintasend.id`, `ws.pintasend.id`, redirect legacy `pintasend.satupintudigital.co.id` (`LEGACY_WEB_REDIRECT_ENABLED=true`), `/openapi.json` + Scalar API Reference di `api.pintasend.id/docs`, halaman `/docs/use-cases`, dan sinkronisasi `/docs/kuota` dengan katalog. Detail: §7.2.
- [x] **AI Personas, Konektor NalaNiaga & Demo Persona Switch:** Persona AI per tenant (`AiPersona`, `Conversation.aiPersonaId`, `LivechatWidget.aiPersonaId`), pemilihan otomatis via widget/trigger keyword/global, ganti persona manual oleh agen, template persona demo, konektor live commerce NalaNiaga (produk/stok/ongkir/diskon ke prompt AI) + SSO `/connect/commerce`. Detail: §7.3.
- [x] **Notification Template & Integration Wizard:** Tabel `NotificationTemplate`, token webhook `whk_` (disimpan sebagai hash SHA-256), API owner-only `/api/integrations/notifications/*`, halaman `/integrasi` + wizard 5 langkah, trigger `POST /v1/hooks/[token]` & `POST /v1/messages/send-template`, preset integrasi, dan konteks AI follow-up di KV (TTL 24 jam; template sensitif mematikan follow-up). Detail: §7.4.
- [x] **Import Knowledge Base Excel/CSV:** Parser `.xlsx`/`.csv` di browser (fflate, pure-TS) dengan template sampel, preview & klasifikasi baris (siap/duplikat/kuota/error), endpoint `POST /api/bot/knowledge/import`, serta integrasi ke `/bot` dan Setup Wizard. Detail: §7.5.
- [x] **LLM Multi-Provider, Real Cost, FX & Profit + Fallback + AI Retry Queue:** Adapter multi-provider (`google`, `openai`, `anthropic`, `deepseek`, `groq`, `custom`), routing dinamis `LlmModelMapping`, biaya modal nyata + FX harian `api.co.id` dengan buffer 5% + profit tersnapshot di `AiUsageLog`, pemilihan model/fallback tenant (whitelabel `GET /api/bot/ai-models`), dan antrean retry AI 5 menit di D1. Detail: §7.6.
- [x] **OCR Vision (Gate Kuota + Pipeline 3-Tahap + Wizard `/ocr`):** Add-on `ocr_basic`/`ocr_standard`/`ocr_smart` dengan kuota atomik `OcrQuotaCounter`, Demo 14 Hari 10 OCR/hari + overflow bobot 2×, pipeline 3-tahap (`gemini-embedding-2`, `gemini-3.5-flash-lite`, `gemini-4-helium`) dengan fingerprint SHA-256, retry D1, integrasi WhatsApp/Livechat, wizard `/ocr` + riwayat + kuota di `/langganan`. Detail: §7.7.
- [x] **Storage Management Multi-Provider S3:** Registry `StorageProvider` (Cloudflare R2 default + S3-compatible zero-dependency SigV4), folder kanonis multi-tenant, URL opaque `/api/media/a/[assetId]`, auto-save gambar Lightbox, migrasi batch copy–verify–flip, `/platform/storage`. Detail: §7.8.
- [x] **RAG D1 + KV Int8 & FAQ Instan 0 Kredit:** Vektor `Int8` 768-d di D1 (`KnowledgeVector`) + cache KV, antrean `RagIndexJob`, jawaban langsung 0 kredit untuk FAQ `directReplyEnabled` + semantic retrieval + Entity/Number Guard, statistik penghematan di `/ai-usage`, dan reindex API. Detail: §7.9.
- [x] **Paket Kampus, Termin 3/6/12 Bulan, AI Wallet 1:1, BYOK & AI Weight Desimal:** Paket Kampus Starter/Pro (`Mocha`/`Mocha Plus`), `waiveActivationFee`, termin 3/6/12 (bayar 10 gratis 2), AI Wallet Rupiah 1:1 (diskon overage AI -35%), OCR overage via wallet, BYOK terenkripsi AES-256-GCM (add-on `byok`), bobot AI desimal + promo Medium 1× 30 hari (`Tenant.firstPaidAt`). Detail: §7.10.
- [x] **Outreach No-Response Gate (Broadcast & Poll):** Tabel `TenantOutreachSettings` + `ContactOutreachState` (Neon) dengan mirror D1 `OutreachActiveGate` + cache KV, skip kontak yang tidak merespons (default `maxNoResponse=2`, cooldown 30 hari, grace 24 jam), reset otomatis saat balas/vote atau manual, enforcement di campaign dispatch & poll terjadwal. Detail: §7.11.
- [x] **CTWA/UTM Attribution, Keyword Routing `assign_team`, Resolusi `@lid` & Scoped Agent Access:** `Conversation.attributionJson` (CTWA/UTM) tersaji di `/analytics`, aksi `BotRule` `assign_team` aktif, resolusi `@lid` → nomor asli via gateway + cache KV, serta visibilitas percakapan per agen (`all`/`team`/`assigned_only`/`mine_only`). Detail: §7.12.
- [x] **Unified UI Kit, DataTable & CRUD Standardization (Wave 1–4):** Komponen UI reusable + TanStack DataTable (server/client, export CSV/XLSX), form `react-hook-form` + Zod v4 + `FormDialog`, toast `sonner`, migrasi halaman User Dashboard & Platform Admin (Wave 1–4), API CRUD yang hilang, `Tenant.archivedAt`, serta polish dashboard (KPI animasi, sparkline, heatmap, sidebar collapsible). Detail: §7.13.
- [x] **Polish & Operasional Lain:** `RefreshButton` global, add-on gate `ai_chat_assistant` untuk auto-reply non-demo, modal perbandingan `/langganan`, Sentry instrumentation, metrics emitter, landing `TcoEstimator`/`WhyPintaSend`. Detail: §7.14.
- [x] **Ringkasan Percakapan AI (Chat Summary, 2027-01-01):** Ringkasan otomatis percakapan untuk operator saat *handoff* atau dibuat manual dari Inbox (`ConversationSummary` di D1 `pintasend-chat`, fitur `chat_summary`, biaya kredit default 2 dengan override global/tenant, bisa 0 gratis). Prompt berbahasa Indonesia ramah operator non-teknis (tanpa istilah bot/AI/handoff, tidak mengarang, wajib mencakup identitas, semua pertanyaan, fakta penting, kesepakatan, dan posisi terakhir). Konteks hingga 200 pesan terakhir, 1.500 karakter per pesan, batas total 32.000 karakter (awal + terbaru dipertahankan, pesan tengah diberi penanda), serta konteks jumlah pesan dan rentang waktu WIB; hasil disimpan maksimal 1.500 karakter, 8 poin penting, tindak lanjut 320 karakter; batas waktu 20 detik. UI Inbox (`ChatSummaryCard`) dan `/ai-usage` (`AiUsagePanel`) memakai label Indonesia, detail ringkasan diurai rapi, dan isi teknis disembunyikan di bagian lipat. Skrip `scripts/reprocess-chat-summaries.mjs` memproses ulang ringkasan lama tanpa memotong kredit. Detail: §7.18. Spec: `docs/superpowers/specs/2027-01-01-operator-notification-and-chat-summary-design.md`.
- [x] **Pemulihan AI Auto-Reply, Atomic Lock Retry Queue & Impersonation Read Guard (2026-12-31):** Migrasi Neon `2026-12-30-decimal-ai-weight-and-promo.sql` diterapkan (`Tenant.firstPaidAt`, `aiWeight`/`weight` → `DOUBLE PRECISION`), hardening `getTenantConfig()` di `autoResponder.ts`, backfill 8 percakapan ITSI tertunda via `AiRetryJob`, atomic claim lock (`processing`) + fix tabel `"MessageLog"` di `retryQueue.ts`, perbaikan double-build `npm run deploy`, serta guard `isImpersonating()` agar status `unreadCount` inbox tidak berubah saat dibuka/dibalas oleh superadmin (live versi `fba3eb59-31eb-47fc-b730-0ced5cafc387`). Detail: §7.17.

### [~] Sedang Dikerjakan / Belum Di-commit (per 2026-12-31)
- **Konteks Audit Log (IP + User-Agent):** migrasi `prisma/migrations/2026-12-30-audit-log-context.sql` (`AuditLog.userAgent`), pembacaan header `cf-connecting-ip`/`x-forwarded-for` + `user-agent` di `src/lib/audit.ts`, parser `src/lib/userAgent.ts` + test, serta tampilan ringkasan browser/OS/perangkat di `AuditTable`. Masih berupa perubahan working tree (`schema.prisma`, `audit.ts`, `audit.test.ts`) — belum di-commit.
- **Refactor UI Wave Lanjutan:** migrasi ±30 panel (devices, labels, contacts, polls, campaign, members, api keys, webhook, billing, storage, platform tables/LLM/storage, dll.) ke `DataTable`/`FormDialog`/`ConfirmDialog` + komponen baru `src/components/ui/HoldToDeleteButton.tsx` (hapus dengan tahan). Belum di-commit.
- **Dokumen Presentasi:** `docs/pricing/2026-12-29-Presentasi-PintaSend-Kampus.pptx` (untracked).

---

## 2. Matriks Perbandingan Fitur: Barantum vs Mekari Qontak vs Cekat.AI vs SleekFlow vs PintaSend

> Benchmark **WATI** (2026-12-22) tidak ditambahkan sebagai kolom di matriks ini — lihat **§2.1 Gap Baru dari Benchmark WATI** di bawah matriks (baris 37–56) agar matriks 4-kompetitor yang ada tetap utuh.

> Legenda Status PintaSend: **`[x] Go Live`** · **`[~] Parsial`** · **`[ ] Gap`**

| No | Area Fitur | Barantum | Qontak | Cekat.AI | SleekFlow | PintaSend | Prioritas Gap |
| :- | :--- | :-: | :-: | :-: | :-: | :--- | :-: |
| 1 | **WhatsApp & Unified Omnichannel Inbox** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (WA multi-backend OpenWA/GOWA + Livechat + Standalone Webchat + resolusi `@lid`) | — |
| 2 | **Multi-Agent Claim, Assign, Note, RBAC & Send Gate** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (lebih ketat dgn Send Gate & RBAC granular) | — |
| 3 | **Team Auto-Routing (`round_robin` / `least_busy`)** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`Team` + `routing.ts`) | — |
| 4 | **Skill-Based Routing & Ticket Priority Rules** | — | ✓ | — | Parsial | `[ ] Gap` (`priority` ada, tapi belum ada `skillTags` routing) | **P2** |
| 5 | **Business Hours & Off-Hours Auto-Reply** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`TenantBusinessHours` + KV) | — |
| 6 | **SLA Policy, Alert & Bulk Inbox Actions** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`SlaPolicy` + Bulk API) | — |
| 7 | **Inbox Analytics, Supervisor Monitor & CSAT** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`/analytics` + CSAT 1–5 + Export CSV) | — |
| 8 | **Cloud Storage Management & Kuota Media** | ✓ | — | — | — | `[x] Go Live` (multi-provider R2/S3 + `MediaAsset` + URL opaque + `/storage` + Auto-Cleanup) | — |
| 9 | **Blackbox Image Preview & Structured Download** | — | — | — | — | `[x] Go Live` (`MediaLightbox` + arsip terstruktur) | — |
| 10 | **Button & Multimedia Fallback (0-Token saat AI Off)** | ✓ | ✓ | — | ✓ | `[x] Go Live` (menu angka/Poll + multimedia + Livechat) | — |
| 11 | **Centralized Polling, Schedule & Tally Analytics** | — | — | — | — | `[x] Go Live` (`/polls` + auto-resolve + `poll.vote` rekapan) | — |
| 12 | **AI Agent + Knowledge Base + Lead Capture** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`MarketingLead` + Waiting List + Auto-Retry + Setup Wizard + Prompt Generator + Persona AI + FAQ Instan RAG + import Excel/CSV + NalaNiaga) | — |
| 13 | **Anti-Spam LLM (Trust Level 1–5) & Model Masking** | — | — | — | — | `[x] Go Live` (keunggulan unik: Trust Level, Entity/Number Guard FAQ Instan, model masking, BYOK terenkripsi) | — |
| 14 | **Rich Messaging WA (Poll, Lokasi, Kontak, Album, Catalog, Status)** | Parsial | Parsial | Parsial | Parsial | `[x] Go Live` (Poll/Lokasi/Kontak/Album/Status UI + API Catalog/Status aktif) | **P1** |
| 15 | **Channel Adapters (IG, FB, Telegram, TikTok, Email, SMS, Marketplace)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (WA multi-backend OpenWA/GOWA + `livechat`; belum IG/FB/Telegram/Email/SMS/RCS) | **P1** |
| 16 | **Visual Flow Builder & Multi-Step Menu (`BotFlow`)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (baru `BotRule` 1-step + Fallback Menu) | **P1** |
| 17 | **AI Multimodal (Baca Gambar/Vision & Transkrip Voice Note STT)** | — | — | ✓ | — | `[~] Parsial` (OCR Vision 3-tahap live di WhatsApp & Livechat via `/ocr`; transkrip voice note STT belum) | **P1** |
| 18 | **In-Chat Payment Links (Chat-to-Buy via Tripay/Gateway)** | — | — | — | ✓ | `[ ] Gap` (Tripay baru utk billing SaaS, belum utk link bayar pelanggan di Inbox) | **P2** |
| 19 | **E-Commerce Order Triggers (Shopify / WooCommerce / Webhook)** | — | — | Parsial | ✓ | `[ ] Gap` (belum ada trigger notif order/resi otomatis) | **P2** |
| 20 | **AI Tool / External API Calling (Cek Ongkir, Booking, Cek Order)** | — | — | ✓ | ✓ | `[~] Parsial` (konektor live commerce NalaNiaga: produk/stok/ongkir/diskon ke prompt AI; belum generic webhook/tool-calling) | **P2** |
| 21 | **AI Follow-ups & Lost-Leads Re-engagement Otomatis** | — | — | ✓ | ✓ | `[ ] Gap` (Campaign ada, tapi belum ada AI auto-follow-up leads pasif) | **P2** |
| 22 | **CRM Kanban Pipeline, Company Entity, Goals & Custom Fields** | ✓ | ✓ | ✓ | ✓ | `[~] Parsial` (`MarketingLead` CRUD penuh + DataTable; belum Kanban pipeline/Company/Goals/custom fields) | **P2** |
| 23 | **WhatsApp Official Cloud API (`whatsapp_cloud`)** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (dibutuhkan Enterprise / native button resmi) | **P2** |
| 24 | **Click-to-WhatsApp Ads (CTWA) & UTM Attribution** | Parsial | Parsial | Parsial | ✓ | `[x] Go Live` (`Conversation.attributionJson` CTWA/UTM + badge Inbox + agregasi `/analytics`) | — |
| 25 | **Cloud Call Center & WhatsApp Call AI Summary** | ✓ | ✓ | ✓ | — | `[ ] Gap` (belum menangkap `call.received` / VoIP / ringkasan call) | **P3** |
| 26 | **Sales GPS Field Tracking / Check-in Kunjungan** | ✓ | ✓ | — | — | `[ ] Gap` (khusus tim sales lapangan; opsional Fase P3) | **P3** |
| 27 | **Tenant Audit Log, MAC Meter & PWA Push Notification** | ✓ | ✓ | ✓ | ✓ | `[ ] Gap` (`AuditLog` platform + IP/User-Agent WIP; belum halaman audit tenant, MAC meter, PWA push) | **P3** |
| 28 | **AI Chat Quality & Lead Neglect Audit (Admin-Only)** | — | — | — | — | `[x] Go Live` (Audit otomatis adaptif 1–10m khusus Owner/Admin di `/analytics`) | — |
| 29 | **Inbound Media Gate & Prompt-Injection Guard** | — | — | — | — | `[x] Go Live` (Tolak media saat AI aktif + sanitizer `<USER_UNTRUSTED_TEXT>`) | — |
| 30 | **LLM Pricing Snapshot, Notice & Monthly Spend Cap** | — | — | — | — | `[x] Go Live` (Snapshot per-log + real cost/profit + FX `api.co.id` buffer 5% + fallback model + Spend Cap Rp 500rb + cron KV) | — |
| 31 | **Tenant Billing Center & Role-Scoped AI Usage** | Parsial | Parsial | — | Parsial | `[x] Go Live` (`/billing` terpadu + `/ai-usage` + termin 3/6/12 + AI Wallet 1:1 + OCR overage + BYOK) | — |
| 32 | **Kirim Transkrip Chat via WhatsApp (Inbox & Livechat)** | ✓ (email) | ✓ (email) | ✓ | ✓ | `[x] Go Live` (Inbox + Livechat akhir sesi, kirim ke nomor WA tanpa email) | — |
| 33 | **AI Setup Wizard & Prompt Generator Terpandu** | — | — | — | — | `[x] Go Live` (`/bot/setup` 5 langkah + `generate-prompt` + whitelabel `/bot` + wizard `/ocr` + persona AI + import KB) | — |
| 34 | **Demo Gratis 14 Hari (Self-Serve Trial)** | — | — | — | — | `[x] Go Live` (`/register?mode=demo` + kuota demo + gate trial habis + info landing + OCR 10/hari & overflow 2× + demo persona) | — |
| 35 | **Platform Admin Cross-Tenant Metrics (Rentang 7/30/90 Hari)** | ✓ | ✓ | ✓ | ✓ | `[x] Go Live` (`/platform/metrics` + `GET /api/platform/metrics?days=` + snapshot D1 + dashboard polish) | — |
| 36 | **UUIDv7 Time-Ordered IDs (Semua Tabel)** | — | — | — | — | `[x] Go Live` (generator app + default DB Neon + migrasi data v4→v7 Neon/D1) | — |
| 57 | **Ringkasan Percakapan AI untuk Operator (Chat Summary)** | — | ✓ (call/chat summary) | ✓ | ✓ | `[x] Go Live` (`ConversationSummary` D1 + trigger handoff/manual + prompt holistik ramah operator + konteks 200 pesan/32.000 karakter + `/ai-usage` ramah operator) | — |

### 2.1 Gap Baru dari Benchmark WATI (2026-12-22)

> Sumber: `https://www.wati.io/id/pricing-comparison/?billing_period=annual` (paket WATI: Growth / Pro / Business, tagihan tahunan). Kolom competitor diringkas per baris; kolom PintaSend menunjukkan status saat ini. Fitur WATI yang **sudah** dimiliki PintaSend (shared inbox, auto-routing, jam operasional, chatbot bertingkat, broadcast, CSAT, dsb.) tidak diulang di sini.

| No | Area Fitur | WATI (Growth/Pro/Business) | PintaSend | Prioritas Gap |
| :- | :--- | :--- | :--- | :-: |
| 37 | **Smart Audience Segments (Tanpa Filter Manual)** | ✓ Segmen audiens cerdas bawaan, meningkatkan engagement & deliverability | `[ ] Gap` (`Contact.tags` ada, belum ada segmen dinamis berbasis perilaku/atribut) | **P2** |
| 38 | **Atribut Kontak Kustom & Impor/Ekspor Kontak** | ✓ Atribut kontak khusus + impor/ekspor kontak | `[~] Parsial` (impor CSV + kontak DataTable server & bulk actions; atribut kustom = P2.1 Custom Fields) | **P2** |
| 39 | **Perutean Berbasis Kata Kunci & Webhook Chatbot/Konektor** | ✓ Routing chat berbasis kata kunci; webhook chatbot & konektor pihak ketiga (Pro+) | `[~] Parsial` (`BotRule` keyword + aksi `assign_team` live; webhook masuk `/v1/hooks/[token]` untuk notifikasi; belum webhook keluar generik untuk chatbot) | **P2** |
| 40 | **Pengayaan Data Chatbot (Chatbot Data Enrichment)** | ✓ Chatbot dapat memperkaya data kontak saat percakapan | `[ ] Gap` (belum ada enrichment otomatis dari balasan chatbot) | **P3** |
| 41 | **Chatbot Saling Terhubung (Multi-Flow Handoff)** | ✓ Chatbot dapat memanggil/menyerahkan ke chatbot lain | `[ ] Gap` (baru 1 level `BotRule` + fallback menu) | **P3** |
| 42 | **Agen AI Bertingkat + Kredit AI Bulanan** | ✓ Astra AI agent 1/1/2/tak terbatas + kredit Wati AI bulanan (2k–20k) per paket | `[~] Parsial` (kuota AI berbobot desimal per paket + AI Wallet 1:1 + OCR overage + add-on `ai_chat_assistant`; belum tiering agen AI per paket) | **P2** |
| 43 | **Terjemahan AI di Inbox (In-Chat Translation)** | ✓ Terjemahkan pesan instan & balas dalam bahasa sendiri tanpa keluar inbox (Beta) | `[ ] Gap` | **P3** |
| 44 | **Visibilitas Chat Operator (Scoped Agent Access)** | ✓ Batasi akses operator hanya ke percakapan yang ditugaskan | `[x] Go Live` (`User.inboxScope`: `all`/`team`/`assigned_only`/`mine_only` + `PATCH /api/inbox/agents/[id]/scope` + dropdown Inbox Settings) | — |
| 45 | **Tahapan Lead & Pemilik Kontak (Lead Stages + Contact Owner)** | ✓ Tahapan lead + tetapkan pemilik kontak | `[~] Parsial` (`MarketingLead` status; belum stage pipeline & contact owner) → dirangkum P2.1 | **P2** |
| 46 | **Template Karousel, Penawaran Waktu Terbatas & Kupon Katalog** | ✓ Template karousel, limited-time offer, template katalog & kupon | `[ ] Gap` (rich messaging UI ada; belum template karousel/flash-sale) | **P3** |
| 47 | **Retargeting Broadcast (Baca & Balasan) + Urutan Siaran + Asisten Template AI** | ✓ Retargeting untuk baca/balas, retargeting balasan cepat tertentu, urutan siaran (broadcast sequence), asisten template AI | `[~] Parsial` (broadcast, penjadwalan & Outreach No-Response Gate ada; belum retargeting baca/balasan, sequence & Asisten Template AI untuk broadcast) | **P2** |
| 48 | **Pelacakan Klik URL & ROI Kampanye (Shopify)** | ✓ Lacak klik URL per broadcast; ROI kampanye untuk pengguna aplikasi Shopify | `[ ] Gap` (URL tracking klik campaign belum ada) | **P2** |
| 49 | **Kanal SMS & RCS** | ✓ SMS (Business) + RCS (biaya penyiapan mungkin berlaku) | `[ ] Gap` | **P3** |
| 50 | **Formulir Lead Generation WhatsApp** | ✓ Formulir 2/10 + formulir generasi lead WhatsApp | `[ ] Gap` (widget livechat ada; belum form lead terstruktur via WhatsApp) | **P3** |
| 51 | **Dasbor Analitik Lengkap & Laporan Terjadwal** | ✓ Dasbor dasar→semua analitik inbox, ringkasan kampanye, metrik ketersediaan operator, efisiensi tiket, balasan cepat siaran, laporan terjadwal, ekspor laporan on-demand | `[~] Parsial` (`/analytics` KPI+CSAT+attribution+export DataTable + sparkline/heatmap dashboard; belum laporan terjadwal/email) | **P2** |
| 52 | **Manajemen Pesanan & Pembayaran WhatsApp (Order Mgmt, WhatsApp Pay, Checkout Katalog)** | ✓ Manajemen pesanan, Shoflo/PayTab/pembayaran lain, API WhatsApp Pay, checkout katalog, aplikasi checkout pihak ketiga | `[ ] Gap` (P2.4 In-Chat Payment Link menutup sebagian; belum order management & katalog checkout) | **P2** |
| 53 | **Konektor E-Commerce (Shopify, WooCommerce, dll.) & Sinkronisasi Katalog** | ✓ Shopify (+$4.9/bln), WooCommerce, Zoho, Hubspot, Salesforce, Twilio, Google Sheets, Zapier; sync katalog dua arah, event Shopify di aturan otomasi, sinkronisasi segmen Shopify, profil pelanggan dua arah | `[~] Parsial` (konektor NalaNiaga live product/stock/shipping data untuk AI + SSO connect; belum sinkron katalog Shopify/WooCommerce) | **P2** |
| 54 | **Keamanan Enterprise: IP Allowlist, Hosting Khusus, Penghapusan Chat Otomatis, Peran Terperinci, Domain Khusus** | ✓ IP allowlist, dedicated hosting, auto chat deletion, detailed roles, custom domain, verifikasi Meta Business | `[~] Parsial` (retensi pesan + API `/v1/retention-requests` + `AuditLog` platform [User-Agent WIP]; belum IP allowlist, domain khusus livechat) | **P2** |
| 55 | **API & Webhook WhatsApp Publik + Batas Kuota API** | ✓ API kontak/pesan/penugasan/status tiket/mulai chatbot/atribut massal; batas API 10K–20M/bln, rate limit 30–100 calls/10s, webhook 2–4 | `[x] Go Live` (public API v1 + API keys + rate limit KV + Scalar OpenAPI 3.1 + `/v1/hooks/[token]` + `/v1/messages/send-template`; belum kuota API per paket) | **P3** |
| 56 | **Dukungan Berjenjang (CSM, Onboarding Terpandu, Dukungan Prioritas)** | ✓ Email 24/5→24/7, chat, prioritas, CSM khusus, onboarding terpandu, setup khusus | `[ ] Gap` (bukan fitur produk; catat sebagai jalur monetisasi layanan) | **P3** |

**Fitur WATI yang sudah setara/unggul di PintaSend (tidak perlu gap closure):** shared team inbox, assign/claim/note, balasan cepat, tag/filter/ekspor chat, chatbot menu & keyword (1-step), jam operasional + OOO, penugasan round robin, penyamaran nomor & nama operator, broadcast massal + penjadwalan + kecepatan tinggi (OpenWA pacing), multi nomor WhatsApp, widget chat situs, katalog produk WA, CTWA & UTM attribution (baris 24 — selesai 2026-12-26), scoped agent access (baris 44 — selesai), routing kata kunci ke tim via `assign_team` (baris 39), Outreach No-Response Gate broadcast/poll (baris 47), analitik inbox dasar + attribution breakdown, ekspor CSV, billing & kuota per paket berbobot AI + AI Wallet + OCR overage (baris 31/42).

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
- **P1.3 AI Multimodal (Vision + Voice Note STT):** `[~] Sebagian selesai (2026-12-28)` — OCR Vision 3-tahap live untuk gambar masuk di WhatsApp & Livechat via `/ocr` (kuota add-on `ocr_*` + Demo 10/hari + overflow 2×); transkrip voice note STT belum (detail §7.7).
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
- **P2.5.2 Keyword Routing & Webhook Chatbot:** `[~] Sebagian selesai (2026-12-26/30)` — aksi `BotRule` `assign_team` sudah terhubung ke `assignConversationToTeam`, webhook masuk `/v1/hooks/[token]` untuk notifikasi/template; **webhook keluar** generik & tool calling chatbot belum (detail §7.4, §7.12).
- **P2.5.3 Tiering AI Agent + Kuota Kredit AI:** `[~] Sebagian selesai (2026-12-29/30)` — kuota AI paket berbobot desimal (`aiWeight`), AI Wallet 1:1 diskon -35%, OCR overage via wallet, add-on `ai_chat_assistant`/`ocr_*`/`byok`; tiering agen AI per paket belum (detail §7.10).
- **P2.5.4 Broadcast Intelligence:** `[~] Sebagian (2026-12-30)` — Outreach No-Response Gate men-skip kontak yang tidak merespons (detail §7.11); retargeting baca/balasan, **broadcast sequence**, URL click tracking, dan Asisten Template AI broadcast belum.
- **P2.5.5 Keamanan Enterprise Tenant:** `[~] Sebagian` — retensi pesan + API `/v1/retention-requests` + `AuditLog` platform (IP + User-Agent WIP di working tree); **IP allowlist** per key/device dan **domain khusus** livechat belum.

### Fase P2.6 — Gap WATI: Commerce & Katalog (2026-12-22)
- **P2.6.1 Manajemen Pesanan:** Tabel `Order` tenant (id eksternal, status, item, total) + endpoint sinkron dari webhook e-commerce (P2.4) dan input manual agen; panel pesanan di sidebar Inbox.
- **P2.6.2 Katalog Checkout & Kupon:** Perluas `catalog/products` (OpenWA rich messaging) menjadi alur checkout in-chat (pilih item → keranjang → link bayar P2.4 → konfirmasi), template **kupon** & **penawaran waktu terbatas** (limited-time offer) sebagai tipe pesan baru via OpenWA.
- **P2.6.3 Sinkronisasi Katalog E-Commerce:** Konektor Shopify/WooCommerce (API resmi tenant) untuk sinkronisasi katalog dua arah + event order/stok sebagai pemicu aturan otomasi (paritas "event Shopify dalam aturan otomasi" & "sinkronisasi profil pelanggan dua arah" WATI).

---

### Fase P3 — Marketplace, Ads Attribution, Call AI Summary & Mobile Experience
- **P3.1 Marketplace Connectors:** Shopee & Tokopedia Seller Chat API.
- **P3.2 Click-to-WhatsApp Ads (CTWA) & UTM Attribution:** `[x] Selesai (2026-12-26)` — `Conversation.attributionJson` (CTWA `adReferral`/`ctwaClid` + UTM) diekstrak di webhook gateway, badge di Inbox, agregasi sumber di `/analytics` (detail §7.12).
- **P3.3 WhatsApp Call Log & AI Summary:** Menangkap event `call.received` / `call.missed` dari Gateway dan membuat ringkasan/tindak lanjut otomatis ke Inbox.
- **P3.4 Tenant Audit Log, MAC Meter & PWA Push Notification:**
  - Halaman **Audit Log Aktivitas Tim** untuk Owner/Admin tenant + meter **Monthly Active Contacts (MAC)**. Status: `AuditLog` masih platform admin; konteks IP + User-Agent sedang ditambahkan (working tree, belum di-commit); halaman audit tenant, MAC meter & PWA push belum.
  - `manifest.webmanifest` + Service Worker + Web Push (VAPID) untuk notifikasi real-time di HP & Desktop.

### Fase P3.5 — Gap WATI: Kanal & Formulir Tambahan (2026-12-22)
- **P3.5.1 Kanal SMS & RCS:** Adapter SMS (provider Indonesia: Tokocabang/Voucher/Infobip) & RCS (via BSP) sebagai `ChannelAccount` tipe baru; masuk ke unified inbox & campaign.
- **P3.5.2 Formulir Lead Generation WhatsApp:** Widget/formulir terstruktur (nama, kebutuhan, dropdown) yang otomatis membuat `MarketingLead` + pesan balasan ke WhatsApp pelanggan (paritas "formulir generasi lead WhatsApp" WATI).

### Fase P3.6 — Gap WATI: AI Inbox Experience (2026-12-22)
- **P3.6.1 Terjemahan AI di Inbox:** Tombol terjemahkan per pesan & mode auto-translate balas (paritas "Terjemahan AI" WATI); model teks murah, dicatat sebagai `AiFeature` `chat_translation` dengan Spend Cap.
- **P3.6.2 Scoped Agent Visibility:** `[x] Selesai (2026-12-30, commit `f7d5556`)` — kolom `User.inboxScope` sudah ada sejak migrasi `2026-12-17-least-privilege-inbox-scope.sql`; API `PATCH /api/inbox/agents/[id]/scope`, dropdown di Inbox Settings, serta enforcement di `memberAccess.ts` & daftar percakapan live sejak `f7d5556` (detail §7.12).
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
- **Tambahan D1/KV pasca 2026-12-22:** `NotificationTemplate`, pricing/quota AI, dan metadata tenant pindah ke D1/KV daily driver (migrasi `prisma/d1-migrations/2026-12-26-d1-daily-driver-sync.sql`); FX raw log + snapshot profit `AiUsageLog` di D1 (`prisma/migrations/d1-2026-12-27-fx-raw-log.sql`, `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql`); antrean retry AI `AiRetryJob` di D1 (`prisma/migrations/d1-2026-12-27-ai-retry-jobs.sql`); `OcrRetryJob` di D1 (`prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql`); mirror kolom storage di `MediaAsset`/`OcrRetryJob` (`prisma/migrations/d1-2026-12-29-storage-management.sql`); bobot AI/usage wallet (`prisma/d1-migrations/2026-12-29-ai-usage-wallet-weight.sql`, `prisma/d1-migrations/2026-12-30-decimal-ai-weight.sql`); vektor RAG `KnowledgeVector`/`RagIndexJob` (`prisma/d1-migrations/2026-12-30-knowledge-vector-rag.sql`); gate aktivitas outreach `OutreachActiveGate` (`prisma/d1-migrations/2026-12-30-outreach-active-gate.sql`).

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

---

## 7. Pembaruan Implementasi Pasca 2026-12-22 (2026-12-23 s.d. 2026-12-31)

> Rentang commit `862178c` (2026-12-24) s.d. `eeae687` (2026-12-30), ditambah sinkronisasi deploy live `f7d5556` & `a79f4b2`. Ringkasan status per area ada di §1 dan baris matriks §2/§2.1 yang diperbarui.

### 7.1 Multi-Backend Gateway OpenWA + GOWA (2026-12-24)
- **Abstraksi gateway:** `src/lib/gateway/contract.ts` (`GatewayService`), `errors.ts` (`GatewayError`, `NotSupportedError`), `types.ts`, `router.ts` (`getGatewayService(device.backend)`), implementasi `openwa/service.ts` + `client.ts` dan `gowa/service.ts` + `client.ts`. `Device.backend` (`"openwa"` default | `"gowa"`), migrasi `prisma/migrations/2026-12-24-add-device-backend.sql` + mirror D1 `prisma/d1-migrations/2026-12-24-add-device-backend.sql`.
- **GOWA:** Basic Auth + header `X-Device-Id` + envelope `{code, message, results}`; webhook ingest mendeteksi backend dari `sessionId`, verifikasi signature per backend, dan memetakan event ke taksonomi PintaSend yang sama. Method yang tidak didukung GOWA (mis. catalog/product) melempar `NotSupportedError` dan di-drop di lapis aplikasi.
- **Pembuatan device:** `createDeviceAndStart` mendukung GOWA (`957a331`); hasil PoC side-by-side ada di `docs/gowa-vs-openwa-analysis.md` (`4f27728`). Spec: `docs/superpowers/specs/2026-12-24-multi-backend-gateway-design.md`.

### 7.2 Migrasi Domain `pintasend.id`, Scalar OpenAPI 3.1 & Docs (2026-12-25)
- **Domain kanonis:** `pintasend.id` (web), `api.pintasend.id` (API + webhook), `ws.pintasend.id` (realtime, `NEXT_PUBLIC_REALTIME_WS_URL=wss://ws.pintasend.id`). Redirect host legacy `pintasend.satupintudigital.co.id` diaktifkan via `LEGACY_WEB_REDIRECT_ENABLED=true` (`ea2c693`). Host routing + penyajian Scalar di `src/lib/hostRouting.ts`.
- **OpenAPI & Scalar:** `src/lib/openapi/*` (spec publik `/v1/*`, `coverage.test.ts`), `/openapi.json` di host API, dan Scalar API Reference di `api.pintasend.id/docs` (`src/lib/openapi/scalarHtml.ts`). `/docs/api` menautkan playground & JSON OpenAPI untuk Postman/Insomnia.
- **Dokumentasi:** `/docs/use-cases` berisi 6 contoh use case API + pratinjau pesan WA (`b443d42`, `bcbd014`); `/docs/kuota` disinkronkan dengan katalog dan nominal harga publik disembunyikan (`23ecd07`). Commit utama `114a19c`.

### 7.3 AI Personas, Konektor NalaNiaga & Demo Persona Switch (2026-12-22 s.d. 2026-12-30)
- **Skema & pemilihan persona:** tabel `AiPersona` (migrasi `2026-12-22-ai-personas.sql`), `Conversation.aiPersonaId` + `LivechatWidget.aiPersonaId` (D1 `2026-12-22-conversation-persona.sql`, `2026-12-22-livechat-widget-persona.sql`). `AiBotConfig` tetap menjadi persona global. Resolusi (`src/lib/ai/personaResolver.ts`, `personaRouting.ts`): widget livechat → persona terikat percakapan → trigger keyword → global. `AiBotConfig.isActive` tetap saklar utama.
- **API & UI:** `GET/POST /api/bot/personas`, `PATCH/DELETE /api/bot/personas/[id]` (maks 20 persona/tenant, validasi, cache KV), `GET /api/inbox/personas`, `PATCH /api/inbox/conversations/[id]/persona` (ganti persona manual), `GET/PUT /api/channels/livechat` menerima `aiPersonaId`. UI `PersonaPanel.tsx` di `/bot` + pemilih persona di widget livechat; modul `personaInput.ts`, `personaStore.ts`, `personaTemplates.ts`.
- **Demo persona & NalaNiaga:** migrasi `2026-12-27-demo-personas-and-nalaniaga-connector.sql` (`templateKey`, `enabledIntegrationsJson`); API `/api/bot/demo-persona`, `/api/bot/demo-persona/switch`, `/api/platform/tenants/[id]/demo-persona`; `DemoPersonaSwitcherCard.tsx`. Konektor live commerce NalaNiaga (`src/lib/integrations/nalaniaga/*`, `src/lib/integrations/commerce/*`): data produk/stok/harga/ongkir/diskon live disuntik ke prompt AI sebagai blok `DATA LIVE TOKO NALANIAGA` (fail-open dengan catatan sistem bila gagal); SSO connect token `POST /api/connect/commerce` (`src/lib/nalaniagaSso.ts`, `src/app/connect/commerce/page.tsx`), API tenant `/api/bot/integrations/nalaniaga` + `/test`, dan API platform-scoped. Spec: `docs/superpowers/specs/2026-12-22-ai-personas-design.md`.

### 7.4 Notification Template & Integration Wizard (2026-12-26)
- **Skema:** migrasi `prisma/migrations/2026-12-26-notification-templates.sql` — `NotificationTemplate` (tenantId, name, slug, webhookTokenHash, webhookTokenPrefix, bodyTemplate, variablesJson, targetMode statis/dinamis, defaultDeviceId, isSensitive, aiFollowUpEnabled, aiContextTemplate, aiPersonaId, isActive, lastTriggeredAt, triggerCount). Token `whk_` + 32 byte acak; DB hanya menyimpan SHA-256 + prefix. `NotificationTemplate` ikut pindah ke D1/KV daily driver (migrasi `2026-12-26-d1-daily-driver-sync.sql`, commit `8f7567b`).
- **Library:** `src/lib/notifications/*` — `templateEngine.ts`, `presets.ts` (IoT/Device Down, Server Warning, Alert Grup IT, Invoice PDF, Pengingat Tagihan, Reset Password, OTP Login, Lead CRM, Custom), `store.ts`, `execute.ts` (render → `executeSendMessage` → simpan konteks AI → update statistik), `context.ts` (KV `notif:ctx:{tenantId}:{chatId}`, TTL 24 jam; preset `otp_login`/`reset_password`/flag sensitif memaksa AI follow-up off).
- **Trigger:** `POST /v1/hooks/[token]` (tanpa Bearer; payload eksplisit maupun flat JSON) dan `POST /v1/messages/send-template` (API key). Dashboard owner-only: `GET/POST /api/integrations/notifications`, `GET/PATCH/DELETE /[id]`, `POST /[id]/rotate-token`, `POST /[id]/test`, `GET /groups`.
- **UI & AI:** halaman `/integrasi` (`IntegrationsList.tsx`) + wizard 5 langkah `/integrasi/wizard` (`NotificationWizard.tsx`). `autoResponder.ts` membaca konteks notifikasi terakhir (prioritas lebih rendah dari trigger keyword eksplisit) dan dapat memilih persona terkait. Spec: `docs/superpowers/specs/2026-12-26-notification-template-wizard-design.md`.

### 7.5 Import Knowledge Base Excel/CSV, Add-on Gate & Polish `/langganan` (2026-12-26)
- **Parser & template:** `src/lib/ai/knowledgeTemplate.ts` (header `judul`, `kategori`, `kata_kunci`, `konten`, `aktif`; template `.xlsx` 2 sheet & `.csv` UTF-8 BOM via `fflate`) dan `src/lib/ai/knowledgeImport.ts` (parser pure-TS: CSV RFC4180 multi-baris + delimiter `,`/`;`, XLSX sharedStrings/inlineStr/rich-text/entity XML; batas file 2 MB, dekompresi 10 MB, 200 baris; klasifikasi siap/duplikat DB/duplikat file/melebihi kuota/error; duplikat & kelebihan kuota di-skip dengan warning).
- **API & UI:** `POST /api/bot/knowledge/import`; `GET /api/bot/knowledge` mengembalikan `quota: { used, max }`; `bulkCreateKnowledgeEntries` (1 multi-row insert + 1 invalidasi KV). `KnowledgeImportModal.tsx` (unduh template → preview/filter warning → ringkasan) terpasang di `AiKnowledgePanel` dan `AiSetupWizard`. Spec: `docs/superpowers/specs/2026-12-26-kb-spreadsheet-import-design.md`.
- **Gate add-on AI:** auto-reply AI non-demo digate oleh add-on `ai_chat_assistant` (`3ead49a`), perbandingan paket (`planComparison`) diselaraskan; Demo 14 Hari tetap mendapat AI sesuai kuota demo.
- **`/langganan`:** modal perbandingan paket penuh (`PricingComparison`), band kontak Enterprise WhatsApp, grid 3 kolom + status enterprise, penyembunyian add-on/top-up untuk akun Demo, perbaikan error API & akses `platform_admin` pada route billing, tautan kembali checkout ke `/langganan`.

### 7.6 Multi-Provider LLM, Real Cost, FX, Profit, Fallback & AI Retry Queue (2026-12-27)
- **Skema:** migrasi `2026-12-27-llm-multi-provider-and-profit.sql` (`LlmModelMapping.provider`/`realModel`/`apiKeyEnv`/real cost, field FX `AiPricingRule`, `AiFeatureModelRoute`, `AiUsageLog` provider/real cost/profit/`weight`), `2026-12-27-fx-raw-log.sql` + D1 `prisma/migrations/d1-2026-12-27-fx-raw-log.sql`, D1 `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql`; `2026-12-27-llm-tenant-fallback-model.sql` (`AiBotConfig.primaryModelId/fallbackModelId`, `AiPricingRule.fallbackModelId`).
- **Adapter & router:** `src/lib/ai/providers/*` (`google`, `openai`, `anthropic`, `deepseek`, `groq`, `custom` OpenAI-compatible; kunci API hanya di Cloudflare Secrets/env via `apiKeyEnv`), `modelRouter.ts` (urutan: override eksplisit → override tenant → feature route → default global → model aktif pertama; fallback berurutan), `fxRate.ts` (kurs harian `api.co.id`, fetch maks 1×/hari WIB, lock KV, cache 36 jam, fallback DB rate, raw log), `pricingCalc.ts` (real cost vs sell cost, buffer FX default 5%, `profitIdr`). Superadmin `/platform/llm-models` tabbed (model, pricing, profit, FX, tenant override) + `/api/platform/llm-profit`; biaya modal/profit/provider tidak pernah diekspos ke API tenant.
- **Fallback tenant (whitelabel):** `GET /api/bot/ai-models` hanya `{ id, displayName, isDefault, ... }` (tanpa provider/model asli/harga), `GET/PUT /api/bot/ai-config` menerima `primaryModelId`/`fallbackModelId`, `PUT /api/platform/llm-pricing` menerima `fallbackModelId` (validasi model aktif, tolak primary = fallback). UI `/bot` menampilkan pemilih model + fallback bila ≥ 2 model aktif.
- **AI retry queue:** `src/lib/ai/retryQueue.ts`, D1 `AiRetryJob` (migrasi `prisma/migrations/d1-2026-12-27-ai-retry-jobs.sql`), retry otomatis 5 menit dengan supersede pesan lebih baru + guard operator, sinyal KV diproses worker `maintenance-pintasend` (`1867167`). Spec: `docs/superpowers/specs/2026-12-27-llm-multi-provider-routing-and-profit-design.md`, `docs/superpowers/specs/2026-12-27-llm-fallback-model-design.md`.

### 7.7 OCR Vision: Gate Kuota Atomik, Pipeline 3-Tahap & Wizard `/ocr` (2026-12-28)
- **Fase 1 — Gate & kuota:** migrasi `2026-12-28-addon-ocr-tiers.sql` + tabel `OcrQuotaCounter`; add-on `ocr_basic` (1.000 gambar/bln WIB), `ocr_standard` (500), `ocr_smart` (1.000); `src/lib/ocr/gate.ts` fail-closed atomik; Demo 14 Hari `ocr_basic` 10 OCR/hari (`trial:YYYY-MM-DD`) + overflow memakai kuota `Plan.maxAiRepliesPerDay` bobot 2×; konstanta pesan `MEDIA_BLOCKED_AI_MESSAGE`/`OCR_QUOTA_EXCEEDED_MESSAGE`; `GET /api/bot/ocr-status` (no-store). Gate diterapkan di webhook WhatsApp & Livechat (`552184a`).
- **Fase 2 — Pipeline & konfigurasi:** migrasi `2026-12-28-ocr-pipeline-and-config.sql` (`OcrTenantConfig`, `OcrFingerprint`), D1 `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` (`OcrRetryJob`). Modul `src/lib/ocr/*`: `config.ts`, `presets.ts`, `mediaGuard.ts` (raster allowlist, magic bytes, SSRF guard), `geminiVision.ts` (`callGeminiEmbed` + vision), `pipeline.ts` (3 tahap: pre-filter embedding `gemini-embedding-2` → `gemini-3.5-flash-lite` minimal → eskalasi selektif `gemini-4-helium` minimal dengan fallback 503/timeout), `fingerprint.ts` (SHA-256 + referenceKey + embedding; retensi 90 hari), `retryQueue.ts` + retry runner (D1 `OcrRetryJob`, slot kuota dilepas/dipertahankan sesuai aturan), `storage.ts` (wrapper object storage via StorageRouter).
- **API & UI:** `/api/ocr/config` (GET/PUT), `POST /api/ocr/config/generate-prompt`, `POST /api/ocr/config/test` (dry-run), `GET /api/ocr/records`, `GET /api/ocr/records/[id]/media`, `POST /api/internal/ocr-retry/process`; wizard 5 langkah `/ocr` + riwayat di `src/app/(app)/ocr/page.tsx`, kuota OCR di `/langganan`, breakdown kuota Demo vs overflow AI di `/ocr`, dan overage OCR memotong AI Wallet (lihat §7.10). Spec: `docs/superpowers/specs/2026-12-28-ocr-gate-design.md`, `docs/superpowers/specs/2026-12-28-ocr-pipeline-and-wizard-design.md`.

### 7.8 Storage Management Multi-Provider S3 & URL Opaque (2026-12-29)
- **Skema:** migrasi `2026-12-29-storage-management.sql` + D1 `prisma/migrations/d1-2026-12-29-storage-management.sql`: tabel `StorageProvider` (kind `r2_binding` | `s3_compatible`, tepat satu default via partial unique index; provider sistem R2 `01900000-0000-7000-8000-000000000001` slug `cloudflare-r2-default`), kolom baru `MediaAsset` (`storageId`, `objectKey`, `legacyKey`, `sha256`, `sourceMessageId`), `StorageMigrationJob` + `StorageMigrationItem`, kolom storage di `OcrFingerprint`/`OcrRetryJob`.
- **Library:** `src/lib/storage/*` — `s3Client.ts` (AWS SigV4 Web Crypto zero-dependency, tanpa redirect), `crypto.ts` (AES-256-GCM secret provider), `paths.ts` (folder kanonis multi-tenant), `router.ts` (registry + routing per provider default), `migration.ts` (copy → verify → flip → cleanup eksplisit, batch ber-chunk, lease, `retry_failed`).
- **Jalur media & API:** URL opaque `/api/media/a/[assetId]` + fallback legacy `/api/media/[...key]`, auto-save gambar preview Lightbox, upload kanonis, OCR media — semua lewat StorageRouter. API platform: `/api/platform/storage/providers` (CRUD, test, set-default) + `/api/platform/storage/migrations` (create/list/detail/action/step); internal cron `/api/internal/storage/migrate` + `/api/internal/storage/cleanup`; UI `/platform/storage` (tab Provider & Migrasi) + `/storage` DataTable. Spec: `docs/superpowers/specs/2026-12-29-storage-management-design.md`.

### 7.9 RAG D1 + KV Int8 & FAQ Instan 0 Kredit (2026-12-29/30)
- **Skema:** migrasi Neon `2026-12-30-knowledge-faq-instant.sql` (`KnowledgeEntry.directReplyEnabled`, `sampleQuestions`), D1 `2026-12-30-knowledge-vector-rag.sql` (`KnowledgeVector` dengan `embeddingI8 BLOB` + `scaleF32`, `RagIndexJob`).
- **Hot path:** `src/lib/ai/faqMatcher.ts` (`matchFaqInstantOrRag`) dipanggil `autoResponder.ts` **sebelum** cek kuota AI: Layer 0A exact match → Layer 0B semantic `gemini-embedding-2` 768-d Int8 (cache KV `tenant:cfg:{tenantId}:ai_kb_vec` TTL 7 hari, fallback D1) → RAG kandidat top-K untuk LLM. `directReplyCheck.ts` + `entityGuard.ts` menjaga jawaban langsung 0 kredit (guard angka/entitas/intent; pertanyaan berisiko tetap dirangkum LLM). Usage FAQ Instan dicatat `feature = "faq_instant"` dengan bobot 0; `answerSource` (`faq_instant_exact`, `faq_instant_semantic`, `rag_llm`, `keyword_llm`) tampil di `/bot` & `POST /api/bot/ai-test`.
- **Indexing & UI:** `kbIndexer.ts` (`enqueueRagIndexJob`, `processDueRagIndexJobs`, retry backoff, batch ≤ 20) dipicu create/update/import KB; `POST /api/bot/knowledge/reindex` (tenant) + `POST /api/internal/rag-index/process`; status indeks vektor + opsi "jawab langsung" + sample questions di `AiKnowledgePanel`; ringkasan FAQ Instan (jumlah balasan & persen penghematan) di `AiUsagePanel`/`GET /api/bot/ai-usage`. Spec: `docs/superpowers/specs/2026-12-29-rag-d1-kv-faq-instant-design.md`.

### 7.10 Paket Kampus, Termin 3/6/12 Bulan, AI Wallet 1:1, BYOK & AI Weight Desimal (2026-12-29/30)
- **Skema katalog:** migrasi `2026-12-29-campus-pro-billing.sql` — flag `Plan.waiveActivationFee` + fitur bawaan, `TenantAddon.quantity` (add-on stackable), field multi-bulan `Order`/`Invoice` (`termMonths`, `paidMonths`, `freeMonths`, `walletAmountIdr`, `walletChargedIdr`), tabel `TenantAiWallet` + `AiWalletLedger`, `TenantByokConfig`. Paket Kampus Starter (`Mocha`, Rp 999.000) & Kampus Pro (`Mocha Plus`, Rp 1.499.000) dengan kuota AI/storage/FAQ diperluas; add-on `byok`, `campaign`, `ocr_*` masuk `ADDON_KEYS` + `tenantConfig`.
- **Termin & checkout:** `src/lib/billingTerms.ts` (3 = bayar 3; 6 = bayar 5 gratis 1; 12 = bayar 10 gratis 2 → Rp 14.990.000), `planPeriodEnd` presisi WIB dengan clamp akhir bulan, anti-renewal prematur (`billingRenewal.ts`), penolakan termin < 3 untuk paket `waiveActivationFee`, filter kanal Tripay > Rp 10 juta → wajib Virtual Account, `POST /api/billing/orders` menerima `termMonths` & `walletAmountIdr`. Checkout & `/langganan` (`SubscriptionDashboard`, `BillingInvoicesPanel`) mendukung termin, AI wallet, dan kuota OCR.
- **AI Wallet & OCR overage:** `src/lib/ai/wallet.ts` (`creditAiWallet`, `debitAiWallet`, `refundAiWallet`, `getAiWalletBalance`, ledger idempoten), top-up 1:1 (`Rp 99.000 = saldo Rp 99.000`); saat kuota paket habis pemakaian AI otomatis memotong saldo dengan diskon **-35%** (`computeDiscountedAiChargeIdr`, min top-up Rp 50.000), fallback aman ke bot keyword/menu bila saldo kurang. OCR overage memotong wallet sesuai tarif `basic Rp 250`, `standard Rp 1.000`, `smart Rp 500` (hard-block aman bila saldo kurang). API `GET /api/billing/wallet`, `GET /api/billing/my` (saldo wallet), checkout `?ai_wallet=1`, UI saldo & top-up di `/langganan`.
- **BYOK:** `src/lib/ai/byok.ts` + `TenantByokConfig`, API key tenant dienkripsi AES-256-GCM (`src/lib/storage/crypto.ts`), provider `google`/`openai`/`anthropic`/`deepseek`/`groq`/`custom` via adapter yang sama (`getTenantByokRecord`, `saveTenantByokConfig`, `maskByokApiKey`), API `/api/bot/byok` + `/api/bot/byok/test`, gate add-on `byok`.
- **AI weight desimal & promo:** migrasi `2026-12-30-decimal-ai-weight-and-promo.sql` + D1 `d1-2026-12-30-decimal-ai-weight.sql` (`LlmModelMapping.aiWeight` & `AiUsageLog.weight` → `DOUBLE PRECISION`, `Tenant.firstPaidAt`); `modelAliases.ts` (`normalizeAiWeight`, `resolveEffectiveAiWeight`, `FIRST_PAID_MEDIUM_PROMO_WEIGHT = 1` — promo 30 hari sejak `firstPaidAt` untuk model Medium berbobot > 1 diturunkan ke 1×); `GET /api/bot/ai-models` mengembalikan `promoActive`/`promoApplied` tanpa membocorkan detail vendor. Spec: `docs/superpowers/specs/2026-12-29-campus-pro-readiness-and-billing-design.md`.

### 7.11 Outreach No-Response Gate untuk Broadcast & Poll (2026-12-30)
- **Skema & store:** migrasi Neon `2026-12-30-outreach-no-response-gate.sql` + D1 `2026-12-30-outreach-active-gate.sql`: `TenantOutreachSettings` & `ContactOutreachState` (Neon, sparse) + `OutreachActiveGate` (D1) + cache KV `outreach:cfg:{tenantId}`. Default `enabled=true`, `maxNoResponse=2`, `cooldownDays=30` (validasi 1..365), `minGapHours=24`; grace window `< minGapHours` tidak menambah hitungan. `src/lib/outreachGate.ts` (evaluasi pure + store D1/KV/Neon) dan `workers/shared/outreachGate.js` (paritas untuk worker standalone).
- **Enforcement & pemulihan:** kampanye (resolve & dispatch, termasuk worker `campaign-dispatch`) dan poll grup terjadwal men-skip kontak terpaused dengan status `skipped` + alasan; error gate diisolasi agar tidak menggagalkan batch. Reset otomatis pada pesan masuk/poll vote (webhook gateway), auto-recovery setelah cooldown, dan reset manual; API `GET/PATCH /api/campaigns/outreach-settings`, filter status gate kontak, `POST /api/campaigns/contacts/[id]/reset-outreach`; UI flag/filter/setting/reset di `CampaignPanel`, `PollsPanel`, `ContactsPanel`. Spec: `docs/superpowers/specs/2026-12-30-broadcast-poll-outreach-gate-design.md`.

### 7.12 CTWA/UTM Attribution, Keyword Routing `assign_team`, Resolusi `@lid`, Scoped Agent Access & D1 Metrics (2026-12-26/30)
- **Attribution:** D1 `2026-12-22-conversation-attribution.sql` menambah `Conversation.attributionJson`; `src/lib/inbox/attribution.ts` (`extractAttribution`, `parseAttributionJson`, `attributionSourceLabel`) mengekstrak `adReferral`/`ctwaClid` (CTWA) dan UTM; webhook gateway menyimpan attribution saat percakapan baru (`d6ba7f2`); API percakapan & `analytics.ts` mengagregasi sumber; UI badge di Inbox + section Attribution di `AnalyticsPanel`.
- **Keyword routing:** aksi `BotRule` `assign_team` dieksekusi di webhook gateway via `assignConversationToTeam` (log `bot_rule_assign_team_failed` bila gagal, tanpa balasan teks) + `botRules.ts` diperbarui; `Team`/routing cache tetap KV.
- **Resolusi `@lid`:** pesan masuk `@lid` diresolusi ke nomor telepon asli via gateway (`resolveContactPhone`) atau `remoteJidAlt`, di-cache KV `lid:pn:{deviceId}:{lid}`, sementara thread tetap `@lid` (`cc97274`).
- **Scoped agent access:** `User.inboxScope` (`all`/`team`/`assigned_only`/`mine_only`), default `member` = `assigned_only`, `PATCH /api/inbox/agents/[id]/scope`, dropdown di `InboxSettingsPanel`, enforcement di `src/lib/inbox/memberAccess.ts` + route percakapan/pesan (tersinkron di `f7d5556`).
- **Metrics D1:** snapshot metrik D1 untuk `/platform/metrics` (`d6ba7f2`) dan normalisasi `updatedAt` device ke ISO; `src/lib/metrics-emitter.ts` ditambahkan.

### 7.13 Unified UI Kit, DataTable, CRUD Waves 1–4 & Dashboard Polish (2026-12-27 s.d. 2026-12-29)
- **Wave 1 — fondasi:** dependencies `@tanstack/react-table`, `@radix-ui/react-dialog`, `sonner`, `react-hook-form` + resolver Zod, `fflate`; primitif `src/components/ui/*` (`Dialog`, `ConfirmDialog`, `Badge`, `Button`, `controls`, `EmptyState`, `ErrorBanner`, `Skeleton`, `Tooltip`, `Toaster`), `src/components/data-table/*` (`DataTable` client/server, toolbar, pagination, bulk bar, column header), `src/components/form/*` (`FormDialog`, field wrappers, dirty guard), helper `format.ts`, `statusMeta.ts`, `tableExport.ts` (CSV/XLSX), `notify.ts`, `api/validate.ts` (Zod v4). Perbaikan kontras amber, token tak terdefinisi, Suspense boundary, jumlah tenant, tautan order pending.
- **Wave 2 — User Dashboard + API CRUD:** API CRUD baru untuk knowledge, devices, canned responses, API keys; campaign draft edit/cancel; leads CRUD lengkap; contacts bulk endpoint; member profile PATCH; webhook delivery logs/retry; channel `501` stub. Halaman `/ai-usage`, `/pesan`, `/kontak` (server DataTable + bulk + detail drawer), `/bot` (KB, leads, rules, persona), `/members`, `/devices`, `/labels`, `/inbox/settings`, `QuickReplyModal` dimigrasikan.
- **Wave 3 — sisa dashboard:** migrasi `CampaignPanel`, `PollsPanel`, `AnalyticsPanel`, `ChatAuditPanel`, `StoragePanel`, `WebhookPanel`, `ApiKeysPanel`, `BillingInvoicesPanel`, `IntegrationsList` + ganti semua dialog native tersisa; standarisasi `SubscriptionDashboard`; hapus `PenggunaList` mati; perbaikan profil channel.
- **Wave 4 — Platform Admin:** API CRUD tenants (create/update/delete/export/archive) + users per tenant + NalaNiaga platform-scoped; plans/addons (soft-archive), broadcasts, orders, invoices; migrasi `2026-12-28-tenant-archived-at.sql` (`Tenant.archivedAt`); seluruh halaman `/platform/*` (overview, metrics, workers, settings, profile, tenants, plans, addons, broadcasts, orders, invoices, devices, llm-models, audit) memakai `DataTable`/form/dialog.
- **Polish dashboard (2026-12-29):** `AnimatedCounter`, `InteractiveSparkline`, `ActivityHeatmap`, `KpiCard`, `FilterChips`, `StatusPulseDot`, sidebar collapsible, serta `RefreshButton` global (`a90a464`, `3a132fa`). Spec: `docs/superpowers/specs/2026-12-27-unified-crud-datatable-design.md`.

### 7.14 Observabilitas & Polish Lain (2026-12-23 s.d. 2026-12-30)
- Sentry (`@sentry/nextjs`) diintegrasikan via `src/instrumentation.ts`, `instrumentation-client.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `withSentryConfig` di `next.config.ts` (`f7d5556`).
- Landing: `TcoEstimator`, `WhyPintaSend`, `Nav`/`CtaSection`/`Pricing` diperbarui; halaman `/connect/commerce` untuk SSO NalaNiaga; internal route `/api/internal/billing/assign-plan`.
- Perbaikan kontak: UI light-mode modern, strip statistik, tag chips, bulk actions, copy phone, template CSV, mobile cards; UI pesan & filter anti-stuck; billing fixes; `docs/pricing/*` (pricelist & proposal kampus) dan dokumen gateway `docs/gowa-vs-openwa-analysis.md`.

### 7.15 Working Tree Belum Di-commit (per 2026-12-31)
- `prisma/schema.prisma` (+`AuditLog.userAgent`), `prisma/migrations/2026-12-30-audit-log-context.sql`, `src/lib/audit.ts` + test (baca `cf-connecting-ip`/`x-forwarded-for` + `user-agent` otomatis), `src/lib/userAgent.ts` + test (parser browser/OS/device), integrasi kolom User-Agent di `AuditTable`/UI Audit Log.
- `src/components/ui/HoldToDeleteButton.tsx` (hapus dengan tahan 800 ms + portal progres, aksesibel keyboard) dan refactor ±30 panel ke `DataTable`/`FormDialog`/`ConfirmDialog` (devices, labels, contacts, polls, campaign, members, api keys, webhook, storage, platform tables/LLM/storage, inbox settings, quick reply, status composer, dll.).
- `docs/pricing/2026-12-29-Presentasi-PintaSend-Kampus.pptx` (untracked). Perubahan ini belum dihitung sebagai fitur live sampai di-commit.

### 7.16 Verifikasi
- `npx tsc --noEmit` bersih (exit 0) pada 2026-12-31 (termasuk perubahan working tree).
- Tes unit modul inti fitur baru: `npx vitest run` 22 file / **184 tes lulus** (FAQ/RAG, persona resolver/routing/store/templates, import & template KB, BYOK, wallet, retry AI, router model, pricing/FX, retry & storage OCR, outreach gate, billing terms, storage, attribution, export tabel, route storage platform).

### 7.17 Pemulihan AI Auto-Reply, Atomic Retry Lock & Impersonation Read Guard (2026-12-31)
- **Akar masalah AI berhenti 2 hari (sejak `2026-12-29T17:46:24Z`):** migrasi `prisma/migrations/2026-12-30-decimal-ai-weight-and-promo.sql` belum diterapkan di Neon produksi, sehingga `fetchFromNeon()` di `src/lib/tenantConfig.ts` melempar `NeonDbError 42703: column t.firstPaidAt does not exist` setelah deployment `743eeff8` (`2026-12-30T02:51:25Z`). `maybeRunAiAutoReply()` memanggil `getTenantConfig()` tanpa `try/catch`, menghentikan balasan sebelum FAQ Instan/LLM/`AiUsageLog`/fallback.
- **Perbaikan database & backfill:**
  - Migrasi Neon diterapkan via `node prisma/apply-migration.mjs prisma/migrations/2026-12-30-decimal-ai-weight-and-promo.sql` (4/4 statement OK): `Tenant."firstPaidAt"` (`timestamp with time zone`) + backfill, `LlmModelMapping."aiWeight"` dan `AiUsageLog.weight` → `double precision`.
  - D1 `pintasend-chat`: `AiUsageLog.weight` tetap `INTEGER` (sesuai `prisma/d1-migrations/2026-12-30-decimal-ai-weight.sql`; dynamic typing SQLite menyimpan nilai `REAL` tanpa rebuild tabel).
  - 8 percakapan ITSI (`01a29b75-dc1c-78de-9af5-3a306f373ff0`) yang belum terbalas diantrekan ke `AiRetryJob` (`01a2f000-0001` s.d. `01a2f000-0008`) dan dipicu via sinyal KV `work:ai-retry` untuk cron `maintenance-pintasend`; **8/8 berstatus `sent`** (seluruh pesan terkirim/dibaca).
- **Hardening `src/lib/ai/autoResponder.ts`:** `getTenantConfig()` dibungkus `try/catch` dengan log eksplisit `console.error("[autoResponder] getTenantConfig failed:", ...)` — tenant non-demo jatuh aman ke `fallbackToStandardBot`, tenant Demo 14 Hari tetap jalan dengan `tenantCfg?.addons?.byok`. (+2 tes regresi di `src/lib/ai/autoResponder.test.ts`.)
- **Perbaikan `src/lib/ai/retryQueue.ts` & `package.json`:**
  - Menambahkan status `"processing"` dan `claimAiRetryJob()` atomik via `changesChatD1` (stale lock 5 menit / `AI_RETRY_LOCK_STALE_MS`) agar tick cron yang overlap tidak memproses/membalas job yang sama dua kali (`skippedClaimed`).
  - Memperbaiki guard pesan terbaru dari tabel `"Message"` (tidak ada di D1) menjadi `"MessageLog"`. (+1 tes regresi di `src/lib/ai/retryQueue.test.ts`.)
  - Memperbaiki script `"deploy"` di `package.json` menjadi `"npm run build && opennextjs-cloudflare deploy"` (menghilangkan double-build yang menduplikasi `.open-next/cloudflare/next-env.mjs`).
- **Impersonation Read Guard (TDD):**
  - `src/lib/abac.ts`: menambahkan `impersonatedTenantId` di `Principal`/`SessionLike` (diisi `parsePrincipal()`) dan helper `isImpersonating(p)`.
  - `src/app/api/inbox/conversations/[id]/read/route.ts`: melewati `UPDATE` `unreadCount = 0` (D1 & Neon) saat impersonate dan mengembalikan `{ ok: true, data: { id, unreadCount, skipped: true } }`.
  - `src/app/api/inbox/conversations/[id]/messages/route.ts`: melewati reset `unreadCount = 0` (D1 & Neon) pada `GET /messages`, `POST /messages` (catatan internal), dan mempertahankan `unreadCount` pada `POST /messages` (balasan keluar sambil tetap memperbarui state operasional).
  - UI Inbox (`src/app/(app)/inbox/page.tsx` → `InboxWorkspace.tsx` → `ChatThread.tsx`): meneruskan `isImpersonating` untuk menonaktifkan reset badge optimistik dan panggilan `POST /read` saat memuat pesan, menerima pesan realtime, maupun saat tab kembali `visible`. (+4 tes di `src/app/api/inbox/inbox-routes.test.ts`, RED → GREEN.)
- **Deploy & validasi produksi (2026-12-31):**
  - Deploy awal (hardening + backfill): `c3f987ac-9571-42ad-aab7-bac70eeaee07` (`13:57:57Z`).
  - Deploy final (live 100% traffic): **`fba3eb59-31eb-47fc-b730-0ced5cafc387`** (`14:27:56Z`) via `npm run deploy` (1m25s, exit 0).
  - Health check: `https://pintasend.id/api/health` & `https://api.pintasend.id/api/health` → **HTTP 200** `{"ok":true,"hasUrl":true,"userCount":11}`.
  - Log produksi: `AiUsageLog` sejak `13:55Z` → **37/37 `success`**, **0 error** (terakhir `2026-12-31T14:22:00.392Z`); `AiRetryJob` → **0 `pending`**, **0 `processing`** (10 `sent`, 5 `failed` lama 28–29 Des).
  - Pengujian & typecheck: `retryQueue.test.ts` (7), `autoResponder.test.ts` (29), `tenantConfig.test.ts` (4), `abac.test.ts` (24), `inbox-routes.test.ts` (20) lulus semua; `npx tsc --noEmit` exit 0.

### 7.18 Ringkasan Percakapan AI / Chat Summary (2026-12-31 s.d. 2027-01-01)
- **Tujuan:** Operator menerima ringkasan percakapan yang komprehensif, holistik, dan valid saat percakapan dialihkan (*handoff*) atau diminta manual, tanpa istilah teknis.
- **Skema & alur:** Tabel `ConversationSummary` di D1 `pintasend-chat` (`conversationId`, `tenantId`, `summaryText`, `intent`, `keyPointsJson`, `nextAction`, `messageCount`, `lastMessageId`, `generatedBy` `handoff`/`manual`, `creditCost`, `model`, `createdAt`, `updatedAt`). `generateConversationSummary` (`src/lib/ai/chatSummary.ts`) memeriksa kuota kredit dan Spend Cap (dilewati bila biaya 0), memanggil `callLlmJson` fitur `chat_summary`, menyimpan hasil, mencatat `AiUsageLog`, dan memancarkan realtime `conversation.summary_updated`. Kegagalan LLM/JSON dicatat `status: "error"` dengan bobot 0.
- **Biaya & pengaturan:** `chatSummaryCreditCost` default global 2, dapat diatur global atau per tenant lewat `AiPricingRule`, termasuk 0 (gratis). Endpoint ringkasan Inbox: `POST /api/inbox/conversations/[id]/summary`.
- **Konteks & prompt (2027-01-01):** `MAX_MESSAGES` 200, `MAX_BODY_CHARS` 1.500, `MAX_TRANSCRIPT_CHARS` 32.000 (12 pesan awal + pesan terbaru; pesan tengah diganti penanda jumlah), `SUMMARY_TIMEOUT_MS` 20.000. Prompt menerima blok `KONTEKS PERCAKAPAN` (total pesan, jumlah pesan tampil, waktu pertama/terakhir WIB) dan mewajibkan isi: identitas pelanggan, semua permintaan/pertanyaan, fakta penting (angka, tanggal, kontak, produk), tindakan yang sudah dilakukan/disepakati, serta posisi terakhir. Batas simpan: `intent` 120, `summary` 1.500, `keyPoints` 8 × 240, `nextAction` 320. `messageCount` menyimpan total pesan percakapan (dari `COUNT(*) OVER()`), bukan hanya pesan yang muat di konteks.
- **Label & UI operator:** Pengirim pesan diberi label `Pelanggan` / `AI` / `Operator` (bukan `User`). `ChatSummaryCard` di Inbox memakai label Indonesia (`Ringkasan Percakapan`, `Dibuat otomatis`, `Dibuat operator`, `pesan`, `kredit`, `pelanggan`). `/ai-usage` (`AiUsagePanel.tsx`) menambah label dan deskripsi fitur `chat_summary` / `faq_instant`, filter fitur, pratinjau tabel/mobile yang terbaca, serta drawer detail yang mengurai JSON menjadi bagian Ringkasan/Poin Penting/Tindak Lanjut. Data teknis (token, latensi, ID percakapan, prompt, respons mentah) ada di bagian lipat `Detail teknis`. Parser tahan JSON terpotong (mengambil field yang masih utuh) agar log lama tidak tampil mentah. `recordAiUsage` menyimpan `outputPreview` hingga 2.000 karakter (sebelumnya 500).
- **Proses ulang tanpa biaya:** `scripts/reprocess-chat-summaries.mjs` memakai prompt dan batas terbaru untuk memproses ulang `ConversationSummary` di D1 remote dengan `creditCost = 0` dan tanpa baris `AiUsageLog` baru; pada 2027-01-01 dua ringkasan produksi (ITSI) berhasil diperbarui, termasuk nama, nomor HP, email, keluhan, dan tindakan lanjutan yang spesifik.
- **Verifikasi & deploy:** `npx tsc --noEmit` bersih; 30 tes (`chatSummary.test.ts` 17 + route summary 13) lulus; deploy production `npm run deploy` sukses (versi live `36e68b6d-59a0-49e6-8328-9b97a3ff28e7`, 100% trafik; versi sebelumnya `57bb3b74-9b4c-4b3d-a163-cb48e1f7fce3` untuk perbaikan detail `/ai-usage`). Catatan: tampilan `/ai-usage` belum diperiksa visual di browser karena butuh login.
