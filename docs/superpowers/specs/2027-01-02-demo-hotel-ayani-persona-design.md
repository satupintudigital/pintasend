# Design Spec — Sample AI Asisten Hotel (Ayani Hotel) untuk PintaSend Demo

**Tanggal:** 2027-01-02  
**Tenant Target:** `PintaSend Demo` (`00000000-0000-7000-8000-000000000001`, override lewat `PLATFORM_DEMO_TENANT_ID`)  
**Sumber Data:** `https://ayanihotel.com/`

## 1. Tujuan & Latar Belakang

Menyediakan sample AI asisten hotel berbasis data asli publik dari **Ayani Hotel** (`https://ayanihotel.com/`) — mencakup profil, lokasi & kontak, tipe kamar, promo/penawaran aktif, fasilitas, dining, meeting/wedding/event, serta kebijakan reservasi — yang dipetakan ke tenant **`PintaSend Demo`**.

Nomor WhatsApp pada tenant `PintaSend Demo` digunakan oleh superadmin untuk presentasi ke klien, bukan sandbox publik bebas. Karena itu, persona Ayani Hotel harus dapat langsung dipakai dari **nomor WhatsApp & Livechat yang sudah terpasang** tanpa pairing nomor baru, dengan dua mekanisme pengendalian oleh superadmin:
1. Pengaturan aktif dari UI superadmin (`/platform/tenants/[id]` → `DemoPersonaSwitcherCard`) atau halaman `/bot` (`PersonaPanel`, Livechat widget, dropdown Inbox).
2. Pergantian cepat melalui perintah chat (`#persona hotel` / `#persona ayani`) maupun routing otomatis berbasis `triggerKeywords`.

## 2. Ruang Lingkup & Bukan Ruang Lingkup

**Termasuk:**
- Pengambilan (scraping) data publik dari `https://ayanihotel.com/` ke format referensi terstruktur yang terverifikasi (tanpa mengarang harga, promo, kontak, atau ketersediaan kamar).
- Penambahan template ke-9 `hotel_ayani` pada [`src/lib/ai/personaTemplates.ts`](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/personaTemplates.ts).
- Script seed idempoten `prisma/seed-demo-hotel-ayani.mjs` untuk memasukkan KB lengkap + `AiPersona` terisolasi ke tenant `PintaSend Demo`.
- Pembaruan unit test [`src/lib/ai/personaTemplates.test.ts`](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/personaTemplates.test.ts) (dan pengecekan kompatibilitas [`src/lib/ai/demoPersonaSwitch.test.ts`](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/demoPersonaSwitch.test.ts)).

**Tidak termasuk:**
- Perubahan UI panel superadmin (`TenantDetailPanel.tsx`) atau pembuatan API baru.
- Integrasi real-time booking engine / PMS / payment gateway hotel.
- Menghapus atau mengubah entri Knowledge Base PintaSend SaaS yang sudah ada.
- Pembuatan migrasi skema database baru (kolom `AiPersona.templateKey`, `kbCategoriesJson`, `kbEntryIdsJson`, dan `triggerKeywordsJson` sudah tersedia).

## 3. Arsitektur & Komponen

### 3.1 Referensi Data Hasil Scrape
Saat implementasi, agent mengambil halaman publik `https://ayanihotel.com/` (mengikuti navigasi internal dan sitemap jika tersedia) meliputi:
- Beranda & profil brand hotel
- Alamat lengkap, nomor telepon/WhatsApp, email, media sosial, dan peta/akses lokasi
- Daftar tipe kamar, kapasitas, ukuran, serta fasilitas di dalam kamar
- Promo, paket, dan penawaran khusus yang sedang tayang (sertakan periode berlaku jika tertulis di situs)
- Fasilitas hotel umum (mis. kolam renang, gym, spa, parkir, Wi-Fi, lounge — hanya yang terkonfirmasi)
- Dining / restoran / kafe beserta jam operasional atau menu unggulan jika tersedia
- Ruang meeting, ballroom, paket wedding/event bila tersedia
- Kebijakan check-in/check-out, pembatalan, anak-anak, dan tautan/kanal reservasi resmi

Snapshot data hasil scrape disimpan langsung sebagai konstanta terstruktur di dalam `prisma/seed-demo-hotel-ayani.mjs` (satu sumber kebenaran, mengikuti pola `prisma/seed-demo-pintasend.mjs`) agar mudah diaudit dan diperbarui ketika promo hotel berubah.

**Aturan akurasi:**
- Hanya fakta yang tertulis di sumber publik yang boleh dimasukkan.
- Jika ada halaman yang gagal diakses, terhalang proteksi, atau bergantung pada rendering JS yang tidak tersedia, catat keterbatasannya secara eksplisit dan jangan mengarang data pengganti.
- Harga yang bersifat dinamis per tanggal tidak boleh diklaim sebagai tarif tetap; beri konteks "sesuai informasi website saat pengambilan data, dapat berubah mengikuti tanggal & ketersediaan".

### 3.2 Template Persona `hotel_ayani` (`src/lib/ai/personaTemplates.ts`)
- **`key`:** `"hotel_ayani"`
- **`aliases`:** `["hotel", "ayani", "hospitality"]`
- **`label`:** `"Ayani Hotel & Hospitality"`
- **`industry`:** `"Hotel & Hospitality"`
- **`description`:** `"Asisten reservasi & informasi kamar, promo, fasilitas, serta event Ayani Hotel."`
- **`defaultName`:** `"Aya — Asisten Ayani Hotel"`
- **`supportsCommerceConnector`:** `false`
- **`triggerKeywords` (di record template):** `["ayani", "ayani hotel", "ayanihotel"]`
- **`systemPrompt`:**
  - Berperan sebagai **Aya**, asisten informasi & reservasi **Ayani Hotel** dengan bahasa Indonesia yang hangat, sopan, ringkas, dan bernuansa hospitality.
  - Menjawab pertanyaan kamar, promo, fasilitas, dining, meeting/event, lokasi, dan kebijakan check-in/out **hanya berdasarkan Knowledge Base** yang tersedia.
  - **Guardrail reservasi & ketersediaan:** Dilarang menjanjikan ketersediaan kamar real-time, mengonfirmasi booking final, atau mengonfirmasi pembayaran. Sertakan disclaimer ringan bahwa ketersediaan dan tarif final dikonfirmasi langsung oleh tim reservasi resmi Ayani Hotel.
  - **Alur minat reservasi:** Jika tamu menyatakan ingin memesan kamar, menanyakan ketersediaan tanggal tertentu, atau ingin penawaran paket/event, kirimkan form minat reservasi singkat:
    - Nama Lengkap:
    - Tanggal Check-in:
    - Tanggal Check-out:
    - Tipe Kamar / Kebutuhan:
    - Jumlah Tamu:
    - No. WhatsApp / Email:
    lalu sertakan tautan/kontak resmi reservasi hotel dan konfirmasi bahwa data minat reservasi akan diteruskan ke tim reservasi/admin.
  - Jika pertanyaan tidak ada di KB, jujur sampaikan belum tersedia di informasi otomatis dan arahkan ke tim reservasi resmi hotel.
  - Batas panjang wajib mengikuti test yang sudah ada (`> 50` dan `<= 2500` karakter; `defaultName <= 80` karakter).
- **`escalationKeywords`:** `["reservasi langsung", "grup besar", "wedding", "meeting", "ballroom", "komplain", "refund", "resepsionis", "admin", "operator"]`
- **`escalationMessage`:** Pesan hospitality sopan yang menyatakan permintaan diteruskan ke tim reservasi/resepsionis Ayani Hotel.
- **`fallbackMenuGreeting`:** Sapaan selamat datang Ayani Hotel.
- **`fallbackButtons` (4 item):**
  1. `ht_kamar` — **Tipe Kamar** (`action: "reply"`, ringkasan tipe kamar & ajakan sebutkan kebutuhan tamu)
  2. `ht_promo` — **Promo & Penawaran** (`action: "reply"`, ringkasan promo aktif hasil scrape)
  3. `ht_fasilitas` — **Fasilitas Hotel** (`action: "reply"`, ringkasan fasilitas utama hasil scrape)
  4. `ht_reservasi` — **Hubungi Reservasi** (`action: "escalate_operator"`, eskalasi ke staf reservasi/admin)
- **`sampleKbEntries`:** Tepat **6 entri ringkas** (memenuhi assertion test `<= 6`) yang merangkum: (1) Profil & Lokasi/Kontak, (2) Tipe Kamar, (3) Promo & Penawaran, (4) Fasilitas & Dining, (5) Meeting & Event, (6) Kebijakan Check-in/Out & Alur Reservasi.

### 3.3 Seed Idempoten `prisma/seed-demo-hotel-ayani.mjs`
Mengikuti pola [`prisma/seed-demo-pintasend.mjs`](file:///E:/Project/Satu%20Pintu%20Digital/wavio/prisma/seed-demo-pintasend.mjs) (`@neondatabase/serverless`, `uuidv7.mjs`, `dotenv/config`):

1. **Verifikasi tenant target** (`PLATFORM_DEMO_TENANT_ID` atau default `00000000-0000-7000-8000-000000000001`). Gagal eksplisit jika tenant tidak ditemukan.
2. **Upsert Knowledge Base lengkap (`KnowledgeEntry`):**
   - `createdBy`: `'seed-demo:hotel-ayani'` — **sengaja tidak memakai prefix `'persona-template:'`** agar tidak terhapus ketika `applyDemoPersonaTemplate()` dipanggil dengan `seedSampleKb: true` untuk template lain.
   - `category`: berawalan `"Hotel Ayani - ..."` (mis. `Hotel Ayani - Profil & Lokasi`, `Hotel Ayani - Kamar`, `Hotel Ayani - Promo & Penawaran`, `Hotel Ayani - Fasilitas`, `Hotel Ayani - Dining`, `Hotel Ayani - Meeting & Event`, `Hotel Ayani - Kebijakan & Reservasi`).
   - `keywords`: daftar sinonim Indonesia & Inggris per entri untuk membantu pencocokan FAQ/RAG.
   - `isActive`: `true`.
   - Upsert idempoten per `("tenantId", title)` dan kumpulkan seluruh `id` entri hasil upsert.
   - Entri lama dengan `createdBy = 'seed-demo:hotel-ayani'` yang judulnya tidak ada di daftar terbaru tidak dihapus otomatis secara default; sediakan flag opsional `--prune` bila ingin membersihkannya secara eksplisit.
3. **Upsert `AiPersona` (`templateKey = 'hotel_ayani'`):**
   - Cek existing via `WHERE "tenantId" = $1 AND "templateKey" = 'hotel_ayani' LIMIT 1`.
   - Jika sudah ada → `UPDATE` seluruh field prompt, fallback, `kbCategoriesJson`, `kbEntryIdsJson`, `isActive = true`, `updatedAt = NOW()`.
   - Jika belum ada → `INSERT` baru dengan `uuidv7()`.
   - **`triggerKeywordsJson`:** default spesifik brand `["ayani", "ayani hotel", "ayanihotel"]` (agar tidak salah membajak chat demo SaaS umum; superadmin dapat mengubahnya langsung dari `PersonaPanel` di `/bot`).
   - **`kbCategoriesJson`:** daftar unik seluruh kategori `"Hotel Ayani - ..."` yang di-seed.
   - **`kbEntryIdsJson`:** array ID seluruh entri `KnowledgeEntry` hasil seed.
4. **Output & Catatan Cache:**
   - Cetak ringkasan: `tenantId`, `personaId`, jumlah entri KB di-insert/di-update, serta daftar kategori.
   - Karena script Node di luar runtime Cloudflare Workers tidak memiliki binding KV langsung, cetak pengingat agar superadmin melakukan *refresh* / simpan ulang pada KB atau persona di `/bot` bila cache KV lama (`tenant:cfg:<id>:ai_kb_active`, `tenant:cfg:<id>:ai_kb_vec`, atau cache persona) masih aktif.

## 4. Alur Penggunaan & Isolasi Data

```text
Superadmin / Presenter
 ├── UI /platform/tenants/[id] → DemoPersonaSwitcherCard → pilih "Ayani Hotel & Hospitality"
 ├── Chat WhatsApp / Livechat demo → "#persona hotel" atau "#persona ayani"
 │     └── switchConversationToTemplate() menemukan AiPersona (templateKey='hotel_ayani')
 │         dan mempertahankan kbCategories, kbEntryIds, triggerKeywords yang telah di-seed
 ├── Keyword otomatis → pesan berisi "ayani" / "ayani hotel" / "ayanihotel"
 │     └── resolvePersonaForAutoReply() mengikat percakapan ke AiPersona Ayani Hotel
 └── Dropdown Persona di Inbox / Livechat Widget → pilih "Aya — Asisten Ayani Hotel"
```

**Isolasi Knowledge Base:**
- Saat percakapan terikat ke `AiPersona` Ayani Hotel, [`filterKnowledgeForPersona`](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/personaRouting.ts#L76-L87) hanya mengizinkan entri yang cocok dengan `kbCategories` atau `kbEntryIds` hotel. KB SaaS PintaSend tidak ikut dikirim ke LLM.
- Saat percakapan kembali ke mode global via `#persona reset`, ikatan `aiPersonaId` dilepas dan kembali ke `AiBotConfig` default.
- **Keterbatasan yang diketahui:** Jika superadmin memakai `DemoPersonaSwitcherCard` untuk beralih ke `pintasend_saas` tanpa mengikat `AiPersona` khusus SaaS, entri `seed-demo:hotel-ayani` tetap berstatus `isActive = true` agar `#persona hotel` dan keyword trigger tetap siap setiap saat. Bila presentasi SaaS membutuhkan isolasi KB 100%, gunakan binding `AiPersona` SaaS tersendiri.

## 5. Penanganan Error & Edge Cases

- **Data situs berubah / halaman tidak bisa diakses:** Hanya masukkan data yang berhasil diverifikasi dari `https://ayanihotel.com/`; tandai bagian yang tidak tersedia dan hindari angka fiktif.
- **Pengulangan perintah `#persona hotel`:** `switchConversationToTemplate()` bersifat idempoten karena mencari `AiPersona` berdasarkan `templateKey` sebelum membuat baru.
- **Penggantian template default dengan `seedSampleKb: true`:** Hanya menghapus `createdBy LIKE 'persona-template:%'`, sehingga KB lengkap `seed-demo:hotel-ayani` tetap aman dan tidak hilang.
- **Validasi panjang field template:** `defaultName <= 80`, `systemPrompt <= 2500`, `sampleKbEntries.length <= 6`.
- **Database target saat eksekusi seed:** Sebelum menjalankan `prisma/seed-demo-hotel-ayani.mjs` terhadap database live/remote, konfirmasi terlebih dahulu bahwa `DATABASE_URL` memang menunjuk ke environment yang diinginkan.

## 6. Strategi Pengujian & Verifikasi

1. **Unit test `src/lib/ai/personaTemplates.test.ts`:**
   - Jumlah template diperbarui dari `8` menjadi `9` (semua `key` dan `aliases` unik).
   - `supportsCommerceConnector` tetap `true` hanya untuk `toko_online` (`hotel_ayani` bernilai `false`).
   - Alias `hotel`, `ayani`, dan `hospitality` ter-resolve ke `hotel_ayani` (case-insensitive).
   - `systemPrompt` `hotel_ayani` memuat guardrail reservasi/ketersediaan dan form/kontak resmi.
   - `parsePersonaCommand("#persona hotel")` & `parsePersonaCommand("#persona ayani")` bekerja sesuai kontrak.
   - `formatPersonaListReply("hotel_ayani")` menampilkan `#persona hotel` dengan label `(Aktif)`.
2. **Unit test terkait:** Jalankan `src/lib/ai/demoPersonaSwitch.test.ts` dan `src/lib/ai/personaRouting.test.ts` untuk memastikan tidak ada regresi.
3. **Syntax & Idempotency check seed script:** `node --check prisma/seed-demo-hotel-ayani.mjs`, lalu jalankan seed (setelah konfirmasi environment DB) dua kali untuk memastikan tidak terjadi duplikasi entri `KnowledgeEntry` maupun `AiPersona`.
