# Rekomendasi Pricelist PintaSend — Analisis Fitur Go Live & Benchmark Kompetitor

**Tanggal:** 2026-12-23
**Status:** Draf rekomendasi (belum diterapkan ke seed/database)
**Sumber fitur:** `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md`
**Sumber harga internal:** `prisma/seed.ts` (tabel `Plan` & `Addon`)
**Sumber harga kompetitor:** halaman harga publik (dicek Desember 2026, lihat §3)

---

## 1. Fitur yang Sudah Go Live

Fitur siap jual saat ini, dikelompokkan per area:

| Kelompok | Fitur go live |
|---|---|
| **Kanal & Inbox** | WhatsApp multi-device (Baileys), widget Livechat + Standalone Webchat, inbox realtime (Durable Objects) |
| **Kolaborasi tim** | Claim/assign/resolve, catatan internal, canned responses + generator AI, RBAC granular (`owner`, `admin`, `supervisor`, `agent`, `member`), Operator Send Gate, auto-routing (`manual`, `round_robin`, `least_busy`) |
| **Operasional CS** | Jam operasional + off-hours auto-reply, SLA policy + breach alert + filter SLA Risk, bulk actions (resolve/assign/label), CSAT 1–5, dashboard analytics + export CSV |
| **AI Agent** | Auto-reply Knowledge Base, lead capture + waiting list, Setup Wizard 5 langkah (`/bot/setup`), prompt generator AI, whitelabel `/bot`, Quality & Lead Neglect Audit, prompt-injection guard, inbound media gate |
| **Keamanan & biaya AI** | Trust level kontak 1–5 + auto-lock AI 72 jam, model masking, pricing snapshot per log, notifikasi tarif, **Monthly AI Spend Cap** (default Rp 500.000), halaman `/ai-usage` role-scoped |
| **Broadcast & polling** | Campaign massal, polling terpusat `/polls` + jadwal + auto-resolve + rekap vote + CSV, rich messaging WA (poll, lokasi, kontak, album, status, API catalog/product) |
| **Media & storage** | Storage R2 + kuota per tenant + halaman `/storage` + auto-cleanup >90 hari, blackbox lightbox, download terstruktur |
| **Billing & platform** | Billing center `/billing` + invoice PDF, kirim transkrip chat via WhatsApp, API v1 + API key + webhook HMAC, Demo Gratis 14 Hari, Platform Admin metrics 7/30/90 hari, UUIDv7, optimasi jalur panas D1/KV (Neon-free) |

### Gap yang belum ada (belum bisa dijual)

- Kanal non-WA: Instagram, Facebook, Telegram, Email, SMS, TikTok, marketplace
- Visual flow builder multi-step (`BotFlow`)
- AI multimodal (baca gambar / transkrip voice note)
- WhatsApp Official Cloud API
- Integrasi e-commerce (Shopify/WooCommerce) & link bayar in-chat
- CRM Kanban pipeline + custom fields
- AI tool calling / webhook eksternal

---

## 2. Harga Saat Ini (dari `prisma/seed.ts`)

### Paket

| Paket | Tipe | Harga | Batas kunci |
|---|---|---:|---|
| Espresso | Prepaid | Rp 600/pesan (aktivasi Rp 350.000) | 1 device, 1 user, 500 MB, 5 FAQ, 100 MAU, 200 kontak, 25 AI/bln, 1 campaign (maks 50 penerima) |
| Latte | Langganan | **Rp 599.000/bln** | 3 user, 1 device, 2.000 pesan/bln, 1 GB, 10 FAQ, 1.000 MAU, 500 kontak, 500 AI/bln, 20 campaign, 1.000 penerima, tanpa random delay |
| Mocha | Langganan | **Rp 899.000/bln** | 5 user, 2 device, 25.000 pesan/bln, 2 GB, 30 FAQ, 3.000 MAU, 2.000 kontak, 2.000 AI/bln, unlimited campaign, 10.000 penerima, random delay termasuk |
| Demo 14 Hari | Langganan (non-publik) | Gratis 14 hari | 1 user, tanpa batas chat/bln, 50 kontak, 100 MAU, 1 campaign (maks 50 penerima), 100 MB, 50 AI/hari (fallback bot biasa/keyword), 10 FAQ, 2 device, 1 livechat |

### Add-on

| Key | Nama | Harga sekarang |
|---|---|---:|
| `random_delay` | Random delay | Rp 49.000 |
| `remove_watermark` | Remove watermark | **NULL (belum berharga)** |
| `campaign` | Campaign | **NULL (belum berharga)** |
| `extra_storage_5gb` | Extra Storage 5 GB | Rp 75.000 |
| `extra_storage_10gb` | Extra Storage 10 GB | Rp 125.000 |
| `extra_ai_500` | Extra AI 500 balasan | Rp 99.000 |
| `extra_faq_50` | Extra FAQ 50 entri | Rp 49.000 |
| `ai_chat_assistant` | AI Chat Assistant | **NULL (belum berharga)** |

**Catatan:** Latte (Rp 599.000) dan Mocha (Rp 899.000) sudah di atas batas minimal Rp 500.000. Yang perlu dibereskan: harga add-on yang masih NULL dan posisi paket.

---

## 3. Benchmark Kompetitor (Des 2026)

| Kompetitor | Paket termurah | Harga/bulan | User | Catatan |
|---|---|---:|---|---|
| **Barantum Omnichannel** | Standard | Rp 897.000 (min. 1 tahun) | 3 (+Rp 299.000/user) | Professional Rp 1.797.000/3 user (AI Agent, Open API); AI Agent terpisah mulai Rp 50/respons; kanal: WA, FB, IG, Telegram, LINE, TikTok |
| **Mekari Qontak** | Broadcast | mulai Rp 750.000 | per paket | Paket suite lain via sales |
| **WATI** | Growth | Rp 740.000–837.000 (tahunan/triwulan) | 3 | Pro Rp 1.500.000–1.687.500 (5 user), Business Rp 3.800.000–4.275.000; biaya pesan template terpisah; 2.000–20.000 AI credits |
| **Cekat.AI** | Starter | US$156 (~Rp 2,5 juta) | 3 seat | 1 WABA, 1.000 MAU, 5.000 AI credits, unlimited AI credits |
| **SleekFlow** | Pro | Rp 1.800.000 (tahunan, Rp 21,6 juta/tahun) | 3 | 1.000 kontak aktif, 3.000 AI credits, Flow Builder; Premium Rp 5.400.000 (10 user); nomor WA tambahan Rp 200.000/bln |
| **PintaSend (sekarang)** | Latte | **Rp 599.000** | 3 | 2.000 pesan/bln, AI + KB + CSAT + SLA + routing |

**Kesimpulan:**
- PintaSend 35–65% lebih murah dari kompetitor terdekat, dengan fitur CS/AI setara atau lebih lengkap (SLA, CSAT, spend cap, polling, storage).
- Mocha (Rp 899.000) jauh di bawah Barantum Pro (Rp 1.797.000) dan SleekFlow Pro (Rp 1.800.000) padahal fiturnya sebanding untuk kebutuhan dasar CS. Ada ruang naik harga.
- PintaSend belum punya kanal non-WA dan flow builder, jadi tetap jual di bawah kompetitor sampai gap P1/P2 ditutup.

---

## 4. Rekomendasi Pricelist

Prinsip:
1. Semua paket langganan minimal Rp 500.000.
2. Tetap di bawah kompetitor terdekat.
3. Monetisasi AI, storage, dan kirim massal lewat add-on.
4. Paket atas (Enterprise) dijual lewat kuota kustom + layanan; fitur baru (Cloud API, flow builder, kanal lain) ditambahkan setelah go live.

### 4.1 Paket

#### Fitur inti (termasuk di semua paket)
- Inbox omnichannel: WhatsApp multi-device (Baileys) + widget Livechat + Standalone Webchat (`/chat/[widgetKey]`), realtime
- Multi-agen: claim, assign, catatan internal, balasan cepat shared/personal + generator AI, RBAC granular (`owner`, `admin`, `supervisor`, `agent`, `member`), Operator Send Gate
- Auto-routing tim: manual, round robin, least busy + CRUD tim
- SLA policy, indikator SLA, filter SLA Risk, bulk actions (resolve/assign/label)
- Jam operasional + balasan otomatis di luar jam kerja
- CSAT 1–5, dashboard `/analytics`, export CSV, kirim transkrip chat via WhatsApp
- AI Agent + Knowledge Base, Setup Wizard 5 langkah (`/bot/setup`), prompt generator AI, whitelabel `/bot`, Quality & Lead Neglect Audit, prompt-injection guard, trust level kontak 1–5 + auto-lock AI 72 jam
- Broadcast & campaign, polling terpusat `/polls` + jadwal + auto-resolve + rekap vote
- Rich messaging WA (poll, lokasi, kontak, album, status, API catalog/product)
- Storage media + file manager `/storage` + auto-cleanup >90 hari, blackbox lightbox, download terstruktur
- API v1 + API key + webhook HMAC, billing `/billing` + invoice PDF, `/ai-usage` + Monthly AI Spend Cap (default Rp 500.000)
- Retensi riwayat 30 hari; rate limit API 60 request/menit

#### Espresso — Prepaid
- **Harga:** Rp 600/pesan; aktivasi Rp 350.000 sekali; minimum top-up Rp 20.000
- **Perubahan:** tidak diubah (bukan langganan)
- **Semua fitur inti** di atas
- **Kapasitas:** 1 perangkat WA · 1 user · pesan sesuai pemakaian · 500 MB storage · 5 FAQ · 100 MAU · 200 kontak · 25 balasan AI/bln · 1 campaign/bln · 50 penerima/broadcast
- **Random delay:** add-on (Rp 49.000)
- **Add-on lain:** semua tersedia (Remove watermark, Campaign, Extra AI/FAQ/Storage)
- **Posisi vs pasar:** pintu masuk UMKM; naikkan ke Rp 750/pesan bila ingin mendorong pelanggan pindah ke Latte

#### Latte — Rp 599.000/bulan (paling laris)
- **Harga:** Rp 599.000/bulan (tetap; sudah ≥Rp 500.000)
- **Perubahan:** tidak naik
- **Semua fitur inti** di atas
- **Kapasitas:** 3 user · 1 perangkat WA · 2.000 pesan/bln · 1 GB storage · 10 FAQ · 1.000 MAU · 500 kontak · 500 balasan AI/bln · 20 campaign/bln · 1.000 penerima/broadcast
- **Random delay:** add-on (Rp 49.000)
- **Add-on lain:** AI Chat Assistant, Remove watermark, Campaign, Extra AI 500, Extra FAQ 50, Extra Storage 5/10 GB
- **Posisi vs pasar:** anchor termurah di kelas 3-user; di bawah Qontak Rp 750rb, WATI Rp 837rb, Barantum Rp 897rb

#### Mocha — Rp 999.000/bulan
- **Harga:** Rp 999.000/bulan (dari Rp 899.000)
- **Perubahan:** naik Rp 100.000; random delay tetap termasuk
- **Semua fitur inti** di atas
- **Kapasitas:** 5 user · 2 perangkat WA · 25.000 pesan/bln · 2 GB storage · 30 FAQ · 3.000 MAU · 2.000 kontak · 2.000 balasan AI/bln · campaign tanpa batas · 10.000 penerima/broadcast
- **Termasuk:** Random delay (anti-spam)
- **Add-on lain:** AI Chat Assistant, Remove watermark, Campaign, Extra AI 500, Extra FAQ 50, Extra Storage 5/10 GB
- **Posisi vs pasar:** masih ~45% di bawah Barantum Pro (Rp 1,797 jt) dan SleekFlow Pro (Rp 1,8 jt)

#### Enterprise — mulai Rp 1.999.000/bulan (paket baru)
- **Harga:** mulai Rp 1.999.000/bulan (kuota kustom)
- **Perubahan:** paket baru
- **Semua fitur inti** di atas
- **Termasuk layanan:** kuota kustom (user, pesan, AI, storage, perangkat WA) · onboarding terpandu · dukungan prioritas · pendampingan implementasi
- **Termasuk:** semua add-on yang berlaku sesuai kesepakatan
- **BELUM termasuk (belum go live, jangan dijual):** WhatsApp Cloud API, flow builder multi-step, kanal Instagram/Facebook/Telegram/Email/SMS/TikTok, AI multimodal (vision/STT), integrasi e-commerce, CRM Kanban
- **Posisi vs pasar:** sebanding Cekat.AI (~Rp 2,5 jt) dan Barantum Pro (Rp 1,8 jt); jual sekarang lewat layanan & kuota

#### Demo 14 Hari — Rp 0
- **Harga:** gratis 14 hari, tanpa kartu kredit; data tetap tersimpan; upgrade ke Latte
- **Semua fitur inti** di atas dengan batas demo
- **Kapasitas:** 1 user · tanpa batas chat/bln · 50 kontak · 100 MAU · 1 campaign/bln (maks 50 penerima) · 100 MB storage · 50 balasan AI/hari (fallback bot biasa/keyword saat tercapai) · 10 FAQ · 2 perangkat WA · 1 livechat
- **Gate:** setelah 14 hari operasi & AI diblokir sampai upgrade
- **Sinkron:** angka di atas sudah disamakan di seed, migrasi `2026-12-23-demo-trial-limits.sql`, landing, halaman register, dan dokumen harga.

Resiko kenaikan Mocha: pelanggan existing perlu harga lama dipertahankan (grandfathered) minimal 1 siklus tagihan. Jika ingin aman, tahan Mocha di Rp 899.000 dulu dan naikkan saat kanal tambahan sudah live.

**Catatan penting Enterprise (dicek 2026-12-23):** WhatsApp Cloud API dan flow builder **belum go live** dan tidak boleh masuk deskripsi paket. `whatsapp_cloud` baru berupa tipe/label di schema & UI (belum ada adapter, belum ada webhook Meta), sedangkan `BotRule` baru 1 langkah (kata kunci → balasan atau lempar ke tim). Paket Enterprise saat ini dijual murni lewat kuota kustom + layanan (onboarding, dukungan prioritas). Kanal IG/FB/Telegram, Email, SMS juga belum ada.

### 4.2 Add-on (isi harga yang NULL)

| Add-on | Harga rekomendasi | Alasan |
|---|---:|---|
| AI Chat Assistant (`ai_chat_assistant`) | **Rp 299.000/bln** | Setara nilai 500 balasan AI; Cekat.AI/WATI jual AI credits terpisah |
| Remove watermark (`remove_watermark`) | **Rp 149.000/bln** | Sebanding harga add-on branding kompetitor |
| Campaign (`campaign`) | **Rp 99.000/bln** | Modul blast massal untuk paket yang tidak termasuk |
| Random delay (`random_delay`) | Tetap Rp 49.000 | Sudah termasuk di Mocha; jadikan upsell Latte |
| Extra AI 500 | Tetap Rp 99.000 | ~Rp 198/balasan |
| Extra FAQ 50 | Tetap Rp 49.000 | — |
| Extra Storage 5 GB / 10 GB | Tetap Rp 75.000 / Rp 125.000 | Biaya R2 kecil, margin sehat |

### 4.3 Aturan tambahan

- **Biaya aktivasi Rp 350.000** (sekali) — pertahankan; setara biaya implementasi kompetitor.
- **Diskon tahunan 2 bulan gratis (~17%)** — menyamai model tahunan Barantum/SleekFlow/WATI.
- **Spend Cap AI** jual sebagai keunggulan transparansi biaya (kompetitor tagih pesan/credit terpisah tanpa batas otomatis).
- **Demo 14 hari** tetap gratis tanpa kartu kredit; kuota demo tidak berubah.

---

## 5. Catatan & Langkah Penerapan

- Harga kompetitor bergerak; cek ulang halaman resmi sebelum dipublikasikan:
  - Barantum: `https://www.barantum.com/id/pricing?tab=omnichannel`
  - Qontak: `https://qontak.com`
  - Cekat.AI: `https://cekat.ai/en/pricing`
  - SleekFlow: `https://sleekflow.io/id-id/pricing`
  - WATI: `https://www.wati.io/id/pricing`
- Jika rekomendasi disetujui, perubahan perlu diterapkan di:
  1. `prisma/seed.ts` (harga `Plan` & `Addon`)
  2. Migrasi SQL baru untuk update `Plan.priceMonthly` dan `Addon.priceMonthly`
  3. `src/lib/catalog.ts` dan `src/lib/planComparison.ts` (hanya jika nominal ditampilkan; kartu landing saat ini sengaja tanpa nominal)
  4. `getPublicCatalog` / checkout membaca harga dari DB secara server-side, jadi otomatis mengikuti setelah migrasi
- Belum ada file kode yang diubah untuk rekomendasi ini.
