# Blueprint Final Harga Kampus, Reseller, AI Credit & Add-On OCR — PintaSend 2026

**Tanggal:** 28 Desember 2026  
**Status:** Final rekomendasi bisnis & unit economics (belum diterapkan ke database/kode)  
**Target segmen:** Universitas / Perguruan Tinggi (PMB, Humas, Kemahasiswaan, Akademik/BAAK, Keuangan)  
**Referensi internal:** `docs/pricing/2026-12-23-pricelist-recommendation.md`, `prisma/seed.ts`, `src/lib/quota.ts`, `src/lib/ai/autoResponder.ts`, `src/lib/ai/pricingCalc.ts`, `docs/gateway-deploy.md`, `docs/gowa-vs-openwa-analysis.md`

---

## 1. Ringkasan Eksekutif

1. **Jangan menaikkan harga publik `Mocha` (Rp 999.000/bln) secara polos.** Pisahkan katalog **PintaSend for Campus** berisi **3 paket (Good – Better – Best)** agar target reseller freelance di **~Rp 1,5 jt/bln** tercapai tanpa merusak *price anchor* katalog UMKM (`Espresso`, `Latte`, `Mocha`).
2. **Keamanan margin AI dijaga dengan arsitektur 2 lapisan + BYOK:**
   - **Lapisan 1 (kuota bawaan paket):** pakai **bobot model (`aiWeight`)** agar pemakaian model mahal tidak menjebol HPP paket.
   - **Lapisan 2 (di luar kuota paket):** ganti `Extra AI 500` flat menjadi **Wallet Rupiah 1:1** dengan **diskon prepaid** (`−35%` jika bonus reseller AI `10%`, atau `−20%` jika bonus reseller AI `15%`).
   - **Model mahal (`Pro / Flagship / Ultra`):** dijual lewat add-on **`BYOK` (*Bring Your Own Key*) Rp 249.000/bln** (HPP API PT = Rp 0).
3. **Target `Net PT ≥ 80%` tercapai matematis pada AI Billing & OCR** selama aturan harga & komisi terkunci (detail di §5–§7).
4. **Add-On OCR dijual terpisah 3 tier** (`Basic` / `Standard` / `Smart 3-Tahap`) berdasarkan uji live `GEMINI_API_KEY` dengan `gemini-embedding-2`, `gemini-3.5-flash-lite`, `gemini-4-helium`, dan `gemini-4-hydrogen` (detail di §8).
5. **Peringatan tanggal 1 Januari 2027:** Tarif resmi `gemini-3.8-flash` naik 2× lipat dari `$0.75/$3.75` menjadi **`$1.50/$7.50`** per 1M token (setara `gemini-4-helium`). Semua hitungan OCR Standard dalam dokumen ini sudah memakai tarif **1 Januari 2027**.

---

## 2. Katalog 3 Paket Khusus Universitas (Good – Better – Best)

Katalog publik UMKM (`Espresso` Rp 600/pesan, `Latte` Rp 599.000/bln, `Mocha` Rp 999.000/bln) **tetap aktif dan tidak diubah**. Pada penawaran kampus, tampilkan **3 opsi institusional** berikut:

| Aspek | **1. Mocha / Kampus Starter** *(Pembanding)* | **2. Mocha Plus / Kampus Pro** ⭐ *(Target Utama)* | **3. Kampus Enterprise** *(Anchor Atas)* |
|---|---|---|---|
| **Harga / bulan** | **Rp 999.000** | **Rp 1.499.000** | **mulai Rp 2.499.000** |
| **Cocok untuk** | 1 unit / 1 prodi / fakultas kecil | **Tim PMB** atau 2–3 unit utama | 1 kampus penuh / multi-fakultas |
| **User / Perangkat WA** | 5 user, 2 WA | 5 user, 2 WA | Kustom (10+ user, 4+ WA) |
| **Pesan / Kontak / MAU** | 25.000 / 2.000 / 3.000 | 25.000 / 2.000 / 3.000 | Kustom volume besar *(simulasi: 50.000)* |
| **Kuota AI / bulan** | 2.000 Kredit AI | **2.500 Kredit AI** *(+500)* | Kustom *(simulasi: 5.000)* |
| **Storage Media** | 2 GB | **7 GB** *(+5 GB untuk brosur/PDF)* | Kustom *(simulasi: 20 GB)* |
| **FAQ / Knowledge Base** | 30 FAQ | **80 FAQ** *(+50 untuk info PMB)* | Kustom |
| **Remove Watermark** | Add-on (Rp 149.000) | ✅ **Termasuk** | ✅ **Termasuk** |
| **Random Delay** | ✅ Termasuk | ✅ Termasuk | ✅ Termasuk |
| **Layanan Pendampingan** | Self-serve | **Onboarding + setup awal KB/FAQ PMB** | **Onboarding + pelatihan admin + prioritas** |

### Breakdown Nilai Bundling `Mocha Plus / Kampus Pro` (+Rp 500.000 dari `Mocha`)

- Remove Watermark: **Rp 149.000** *(wajib untuk reputasi resmi kampus)*
- Extra AI 500: **Rp 99.000**
- Extra Storage 5 GB: **Rp 75.000**
- Extra FAQ 50 entri: **Rp 49.000**
- Porsi onboarding & setup KB/FAQ PMB: **Rp 128.000**
- **Total nilai katalog:** **Rp 500.000** *(bukan markup kosong)*

### Aturan Penjualan & Batasan Produk

- **Tangga harga sehat:** `Rp 999rb → Rp 1.499rb (+50%) → Rp 2.499rb (+67%)`.
- **Posisi kompetitor (Des 2026):** Barantum Pro Rp 1.797.000 (3 user), SleekFlow Pro Rp 1.800.000 (3 user, tahunan), WATI Pro Rp 1.500.000–1.687.500 (5 user).
- **Skema kontrak kampus:** Prioritaskan termin **Semester (6 bulan)** atau **Tahunan (12 bulan, bayar 10 bulan gratis 2 / hemat ~17%)**.
- **Jangan dijanjikan (belum go live):** Kanal Instagram/Facebook/Telegram/Email/SMS/TikTok, Visual Flow Builder multi-step, WhatsApp Official Cloud API, integrasi e-commerce, CRM Kanban.
- **Sinkronisasi minor yang perlu dibereskan:** `prisma/seed.ts` masih mencatat Mocha Rp 899.000 dan 3 add-on (`remove_watermark`, `campaign`, `ai_chat_assistant`) masih `NULL`; teks Demo 14 Hari perlu disamakan (`tanpa batas chat/bln` di DB vs `250 pesan/bln` di copy lama).

---

## 3. Pengaturan DB Produksi & Basis Biaya Asli

### Konfigurasi Live LLM (`LlmModelMapping` & `AiPricingRule`)

- **Kurs jual efektif (`fx_sell`):** **Rp 20.000 / USD**
- **Markup global (`markupPercent`):** **45%**
- **Kurs modal tersirat (`fx_base`):** **~Rp 19.385 / USD** *(diturunkan dari panel profit live: `Rp 4.846 / 0.25 = 19.384`, `Rp 48.463 / 2.50 = 19.385`)*

| Alias Model | Model Asli | Modal $/1M *(In / Out)* | Jual $/1M *(In / Out)* | Jual Net Rp/1M *(In / Out)* | Modal Rp/1M *(In / Out)* |
|---|---|---|---|---|---|
| **Basic LLM** | `gemini-3.1-flash-lite` | `$0.25 / $1.50` | `$5.00 / $10.00` | `Rp 145.000 / Rp 290.000` | `Rp 4.846 / Rp 29.078` |
| **Medium LLM** | `gemini-3.5-flash-lite` | `$0.30 / $2.50` | `$7.50 / $15.00` | `Rp 217.500 / Rp 435.000` | `Rp 5.816 / Rp 48.463` |

### Estimasi Token Aktual per 1 AI Auto-Reply

Berdasarkan `src/lib/ai/autoResponder.ts` (system prompt + 10 aturan keamanan + `selectRelevantKnowledge(..., 8)` + `LIMIT 12` riwayat chat):
- **Ringan:** `1.200` input / `150` output token
- **Normal (acuan):** `2.000` input / `250` output token
- **Berat:** `3.500` input / `500` output token
- **Ekstrem (thinking aktif):** `3.500` input / `1.200` output token

### Biaya Infrastruktur & Operasional (Basis Live)

- **Storage Media:** Cloudflare R2 (`$0.0185/GB`, egress `$0`) + Backblaze B2 OpenWA (`$0.00695/GB`) ≈ **Rp 493 / GB-bln** *(konservatif double-store; R2-only ≈ Rp 359/GB-bln)*
- **VPS Gateway Baileys:** ~30–80 MB RAM/sesi → alokasi **Rp 15.000 / perangkat WA / bln** *(shared VPS; jika kampus minta VPS dedicated, tambah ~Rp 220rb–445rb/bln)*
- **Cloudflare (Workers Paid + D1 + KV + DO) + Neon PostgreSQL:** alokasi marginal **Rp 15.000/bln** (Starter/Pro), **Rp 30.000/bln** (Enterprise 50k pesan)
- **Tripay VA + Email (Resend):** **Rp 5.000 + Rp 3.000 = Rp 8.000 / bln**
- **Fixed Cost Platform (1× untuk semua tenant):**
  - Skala ringan saat ini (VPS 1 GB ~$6 + CF Paid $5 + Neon ~$5): **~Rp 310.000 / bln**
  - Disarankan multi-kampus (VPS 4 GB ~$24 + CF Paid $5 + Neon ~$10): **~Rp 756.000 / bln**
  - *1 kampus Starter (Rp 999rb) sudah menutup seluruh fixed cost platform.*

---

## 4. COGS & Net Margin 3 Paket Kampus (Sebelum & Sesudah Reseller 20%)

*(Skenario Normal: `2.000 in / 250 out`, kurs modal live `~Rp 19.385/USD`)*

### A. Basis **Medium LLM (`gemini-3.5-flash-lite`)** — Konservatif

| Komponen / Bulan | **Starter** *(Rp 999rb)* | **Pro ⭐** *(Rp 1.499rb)* | **Enterprise** *(Rp 2.499rb)* |
|---|---:|---:|---:|
| LLM Asli *(2k / 2.5k / 5k bls)* | Rp 47.496 | Rp 59.369 | Rp 118.739 |
| Storage R2+B2 + VPS WA + CF/Neon + VA/Email | Rp 53.986 | Rp 56.454 | Rp 107.866 |
| **Total COGS Teknis** | **Rp 101.482** *(10,2%)* | **Rp 115.823** *(7,7%)* | **Rp 226.605** *(9,1%)* |
| **Gross Margin Teknis** | **Rp 897.518 (89,8%)** | **Rp 1.383.177 (92,3%)** | **Rp 2.272.395 (90,9%)** |
| Est. Ops/CS/Onboarding *(amortisasi)* | Rp 50.000 | Rp 150.000 | Rp 350.000 |
| **Net sebelum Reseller** | **Rp 847.518 (84,8%)** | **Rp 1.233.177 (82,3%)** | **Rp 1.922.395 (76,9%)** |
| Komisi Reseller 20% flat | −Rp 199.800 | −Rp 299.800 | −Rp 499.800 |
| **Net PT *(stlh Reseller 20% rec.)*** | **Rp 647.718 (64,8%)** | **Rp 933.377 (62,3%)** | **Rp 1.422.595 (56,9%)** |
| **Net PT *(20% bln-1 + 5% ren., avg 6,2%)*** | **Rp 785.080 (78,6%)** | **Rp 1.139.490 (76,0%)** | **Rp 1.766.208 (70,7%)** |

### B. Basis **Basic LLM (`gemini-3.1-flash-lite`)**

| Paket | Total COGS Teknis | Net PT *(stlh Ops + Res 20% rec.)* |
|---|---:|---:|
| **Starter** *(Rp 999rb)* | **Rp 87.910** *(8,8%)* | **Rp 661.290** *(66,2%)* |
| **Pro ⭐** *(Rp 1.499rb)* | **Rp 98.857** *(6,6%)* | **Rp 950.343** *(63,4%)* |
| **Enterprise** *(Rp 2.499rb)* | **Rp 192.674** *(7,7%)* | **Rp 1.456.526** *(58,3%)* |

**Temuan Margin `Mocha Plus / Pro` vs `Mocha Starter`:**
- Selisih harga jual: **+Rp 500.000 / bln**
- Selisih COGS teknis asli: hanya **+Rp 14.341 / bln** *(Medium)* / **+Rp 10.947 / bln** *(Basic)*!
- Selisih tersebut sangat aman menanggung onboarding ringan + komisi reseller.

---

## 5. Arsitektur AI Credit Anti-Rugi (Mengatasi *Flaw* Top-Up Flat)

### Akar Masalah di Kode Saat Ini

- `src/lib/quota.ts` menghitung **1 balasan = 1 kuota flat** (`maxAiRepliesPerMonth + addonCount * 500`), tanpa membedakan model maupun jumlah token.
- `src/app/api/bot/ai-models/route.ts` membuka semua model `isActive = true` ke tenant (`bot:manage`).
- Jika di masa depan model **Pro / Flagship / Ultra** ditambahkan, top-up flat `Extra AI 500 = Rp 99.000` langsung rugi:
  - `Pro ($2.50/$10)`: 500 bls Berat = **Rp 133.272** *(rugi Rp 34.272)*
  - `Flagship ($3/$15)`: 500 bls Berat = **Rp 174.465** *(rugi Rp 75.465)*
  - `Ultra ($5/$25)`: 500 bls Normal = **Rp 157.503** *(rugi Rp 58.503)* / Berat = **Rp 290.775** *(rugi Rp 191.775)*
- Bahkan pada **kuota bawaan paket** (`Mocha Plus` 2.500 bls), pemakaian `Ultra` tanpa bobot membuat HPP melambung dari **Rp 59.367 → Rp 787.516**!

### Solusi Final: 2 Lapisan + BYOK

#### Lapisan 1 — Kuota Bawaan Paket memakai **Bobot Model (`aiWeight`)**
Rumus: `aiWeight = ceil(modalPerBalasanModel / modalPerBalasanMedium)`

| Tier Model (Modal / 1M) | `aiWeight` | Max Balasan *(dari 2.500 Kredit)* | HPP Normal *(2k/250)* | HPP **Tanpa** Bobot |
|---|---:|---:|---:|---:|
| **Basic** (`$0.25 / $1.50`) | **1×** | 2.500 bls | Rp 42.405 | Rp 42.405 |
| **Medium** (`$0.30 / $2.50`) | **1×** | 2.500 bls | Rp 59.367 | Rp 59.367 |
| **Pro** (`$2.50 / $10.00`) | **6×** | 416 bls | **Rp 60.481** | ❌ Rp 363.469 |
| **Flagship** (`$3.00 / $15.00`) | **8×** | 312 bls | **Rp 58.969** | ❌ Rp 472.509 |
| **Ultra** (`$5.00 / $25.00`) | **13×** | 192 bls | **Rp 60.481** | ❌ Rp 787.516 |

#### Lapisan 2 — Di Luar Kuota Paket memakai **Wallet Rupiah 1:1 + Diskon Prepaid**
- **Tanpa bonus kredit semu:** Bayar **Rp 99.000 = Saldo Rp 99.000** (`Kas Masuk == Saldo == Omzet`, sehingga komisi reseller **mustahil bocor**).
- **Jangan** kalikan pemotongan saldo Rupiah dengan `aiWeight` (tarif token `costIdr` model sudah menjadi bobot alaminya).
- **Alur otomatis:** Setelah kuota paket habis → potong **Saldo Prepaid** *(diskon tarif `−35%` atau `−20%`)* → jika saldo kosong, masuk **Pay-per-Use** *(tarif penuh, dijaga `Monthly AI Spend Cap`)*.
- **Di UI `/ai-usage`:** Tampilkan label bobot (`1× / 6× / 8× / 13×`) dan **estimasi jumlah balasan** agar mudah dipahami admin kampus.

#### Jalur Model Mahal (`Pro / Flagship / Ultra`) → **Add-On `BYOK` Rp 249.000/bln**
- Kampus memasukkan API Key milik sendiri (tagihan token langsung ke provider).
- **HPP API PT = Rp 0**, **Net PT setelah komisi reseller 15% = ~84%+**.

---

## 6. Hukum Matematika `Net PT ≥ 80%` pada Billing AI

Dengan `R` = kas masuk user, `C` = HPP asli LLM, `k` = bonus reseller dari profit (`R − C`):
```text
Net PT = (1 − k) × (R − C) ≥ 0,80 × R
```

| Bonus Reseller (`k`) | Gross Margin AI Minimum | Rasio Jual/Modal (`R/C`) | Status |
|---:|---:|---:|---|
| **0%** *(direct)* | **80,00%** | **5,0×** | Realistis |
| **10%** | **88,89%** | **9,0×** | Realistis (`Basic` & `Medium`) |
| **15%** | **94,12%** | **17,0×** | Hanya `Basic` & `Medium` |
| **20%** | *≥ 100%* | *∞* | **Mustahil** *(butuh HPP = 0)* |

### Performa Model DB Live *(Normal `2k / 250`)*

| Model | Modal / bls | Pay-per-Use *(0%)* | **Opsi 1:** Prepaid **−35%** *(Res AI 10%)* | **Opsi 2:** Prepaid **−20%** *(Res AI 15%)* |
|---|---:|---:|---|---|
| **Basic** (`$5 / $10`) | Rp 17,0 | Rp 362 *(21,4×)* | Rp 236/bls · **Net PT 83,5% ✅** | Rp 290/bls · **Net PT 80,0% ✅** |
| **Medium** (`$7.5 / $15`) | Rp 23,7 | Rp 544 *(22,9×)* | Rp 353/bls · **Net PT 84,0% ✅** | Rp 435/bls · **Net PT 80,4% ✅** |

*Untuk model `Pro / Flagship / Ultra`, mencapai Net PT ≥ 80% via resold API + reseller 15% memaksa harga **Rp 2.472–Rp 5.355/bls** (tidak kompetitif). Oleh karena itu model di atas `Medium` **wajib diarahkan ke add-on `BYOK` Rp 249.000/bln**.*

---

## 7. Skema Reseller Opsi 3 & Simulasi 1 Triwulan Pertama (TW 1)

### Aturan Main & Guardrail Kontrak Reseller

1. **Kantong 1 — Komisi Paket (Bulanan):** `20% recurring` *(prioritas semangat reseller)* **atau** `20% bulan ke-1 + 5% renewal` *(prioritas Net PT lebih tinggi)*.
2. **Kantong 2 — Bonus AI / OCR Tambahan (Triwulan):** **`10%`** *(Opsi 1)* atau **`15%`** *(Opsi 2)* dihitung dari **laba bersih terealisasi**:
   ```text
   realizedNetProfit = max(0, kasMasukTerpakai − realCostIdr)
   bonusReseller     = k × realizedNetProfit
   ```
   *(Kuota AI bawaan paket **tidak** ikut dihitung ulang agar tidak dobel-komisi.)*
3. **Basis *Paid* & Retensi:** Hanya dihitung dari **invoice lunas**. Bonus triwulan cair jika kampus aktif penuh **90 hari** (*clawback* jika *churn*/refund).
4. **Satu sumber kebenaran harga:** Dilarang *markup* polos tanpa *bundle* resmi dan dilarang diskon silang liar.
5. **Klasifikasi *lead*:** Bedakan tarif komisi *inbound* perusahaan vs *outbound* murni dari reseller.

### Simulasi TW 1 (Bulan 1–3) — Per 1 Kampus *(+ Top-Up AI Rp 300.000/bln = Rp 900.000/tw, `Medium` Normal)*

| Paket *(Omzet TW1 incl. AI)* | Skema Komisi Paket | **Opsi 1** *(−35%, AI 10%)* | Net PT *(Opsi 1)* | **Opsi 2** *(−20%, AI 15%)* | Net PT *(Opsi 2)* |
|---|---|---:|---:|---:|---:|
| **Starter** *(Rp 3.897.000)* | 20% *recurring* | **Rp 683.353** | 69,3% | **Rp 727.030** | 68,4% |
| **Starter** *(Rp 3.897.000)* | 20% bln-1 + 5% ren. | **Rp 383.653** | **76,9%** | **Rp 427.330** | **76,1%** |
| **Pro ⭐** *(Rp 5.397.000)* | 20% *recurring* | **Rp 983.353** | 65,9% | **Rp 1.027.030** | 65,3% |
| **Pro ⭐** *(Rp 5.397.000)* | 20% bln-1 + 5% ren. | **Rp 533.653** | **74,2%** | **Rp 577.330** | **73,6%** |
| **Enterprise** *(Rp 8.397.000)* | 20% *recurring* | **Rp 1.583.353** | 59,8% | **Rp 1.627.030** | 59,4% |
| **Enterprise** *(Rp 8.397.000)* | 20% bln-1 + 5% ren. | **Rp 833.653** | **68,8%** | **Rp 877.330** | **68,4%** |

### Simulasi TW 1 — Portofolio 5 Kampus *(2 Starter + 2 Pro + 1 Enterprise)*

Total Omzet TW1: **Rp 26.985.000** *(Paket Rp 22.485.000 + AI Wallet Rp 4.500.000)*

| Skema | **Total Reseller TW 1** | Rata-rata / Bln | **Net PT TW 1** | **+1 BYOK Rp 249rb/bln** *(Reseller / Net PT)* |
|---|---:|---:|---:|---|
| **Opsi 1** *(−35%, AI 10%)* + 20% rec. | **Rp 4.916.766** | Rp 1.638.922 | Rp 17.532.245 *(65,0%)* | Rp 4.991.466 / Rp 18.198.545 |
| **Opsi 1b** *(−35%, AI 10%)* + 20/5/5 | **Rp 2.668.266** | Rp 889.422 | **Rp 19.780.745 *(73,3%)*** | Rp 2.742.966 / Rp 20.447.045 |
| **Opsi 2** *(−20%, AI 15%)* + 20% rec. | **Rp 5.135.152** | Rp 1.711.717 | Rp 17.370.548 *(64,4%)* | Rp 5.247.202 / Rp 17.999.498 |
| **Opsi 2b** *(−20%, AI 15%)* + 20/5/5 | **Rp 2.886.652** | Rp 962.217 | **Rp 19.619.048 *(72,7%)*** | Rp 2.998.702 / Rp 20.247.998 |

---

## 8. Hasil Uji Live Vision OCR (Bukti Bayar UKT) & Add-On OCR 3 Tier

### Hasil Benchmark Live API (`GEMINI_API_KEY`, FX Modal `Rp 19.385/USD`)

Sampel uji: `ukt_valid.png` (`Rp 4.500.000`, `TRX-20261228-884129`) dan `ukt_nominal_kurang.png` (`Rp 4.000.000`, `TRX-20261228-884995`, catatan `"cicilan?"`).

| Model & Konfigurasi | Latensi | Token *(In / Out / Think)* | **Modal Asli / gbr** | Catatan Hasil |
|---|---:|---|---:|---|
| **`gemini-embedding-2`** *(768 dims)* | **0,9–1,2 dtk** | `258` image token | **Rp 2,25** | Cosine valid↔kurang **`0.9908`** · valid↔teks UKT **`0.5571`** · valid↔kucing **`0.2720`** |
| **`gemini-3.5-flash-lite`** *(`minimal`)* | 7,1 dtk | `1.150 / 166 / 0` | **Rp 14,73** | Akurat nominal, ref, & selisih `−500rb` *(tanpa komentar `"cicilan?"`)* |
| **`gemini-4-helium`** *(`minimal`)* ⭐ | **6,5 dtk** | `1.251 / 189 / 0` | **Rp 63,85** | 100% akurat **+ menangkap catatan `"cicilan?"`** *(hemat **77%** vs default)* |
| **`gemini-4-helium`** *(`low`)* | **4,3 dtk** | `1.251 / 184 / 477` | **Rp 132,48** | 100% akurat + catatan `"cicilan?"` |
| **`gemini-4-hydrogen`** *(default)* | **79,4 dtk** | `1.355 / 381 / 659` | **Rp 190,60** | Akurat *(terlalu lambat untuk WA & melewatkan footer `"SAMPLE UJI"`)* |
| **`gemini-4-helium`** *(default)* | 9,8 dtk | `1.355 / 442 / 1.211` | **Rp 279,73** | 100% akurat **+ menangkap footer `"SAMPLE UJI"`** *(thinking = 63% biaya)* |

**Catatan reliabilitas & biaya:**
- **`gemini-4-helium`** sempat mengembalikan **`HTTP 503 UNAVAILABLE`** saat beban tinggi → **fallback otomatis** (`helium` → `3.5-flash-lite`) + *retry queue* wajib aktif.
- **`gemini-embedding-2`** **tidak boleh** dipakai memvalidasi nominal (skor `0.9908` pada nominal berbeda); gunakan khusus **pre-filter gambar non-dokumen** dan **alarm resi duplikat/editan**.
- **`gemini-3.8-flash`:** Promo `$0.75/$3.75` berakhir **31 Des 2026**. Per **1 Jan 2027**, tarif resmi naik menjadi **`$1.50/$7.50`** (~**Rp 63,85/gbr** di mode `minimal`, setara `gemini-4-helium`).

### Katalog Add-On OCR 3 Tier (Dijual Terpisah)

| Tier Add-On OCR | Pipeline / Engine | **HPP Asli / gbr** | Harga / Bln *(Kuota)* | Harga / gbr | GM PT | Net PT *(Res 10%)* | Net PT *(Res 15%)* | Overage / gbr |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **OCR Basic** | `gemini-3.5-flash-lite` *(`minimal`)* | Rp 14,73 | **Rp 149.000** *(1.000 gbr)* | Rp 149 | **90,1%** | **81,1% ✅** | 76,6% | **Rp 250** |
| **OCR Standard** | `gemini-3.8-flash` / `helium minimal` | Rp 63,85 *(1 Jan 2027)* | **Rp 299.000** *(500 gbr)* | Rp 598 | **89,3%** | **80,4% ✅** | 75,9% | **Rp 600–1.100** |
| **OCR Smart ⭐** *(3-Tahap)* | `embedding-2` → `3.5-flash-lite` → *eskalasi* `helium minimal` *(10–20%)* | **Rp 23,37–29,75** *(worst: Rp 80,83)* | **Rp 399.000** *(1.000 gbr)* | **Rp 399** | **92,5–94,1%** | **83,3–84,7% ✅** | **78,7–80,0%** | **Rp 1.500** |

*Efek anchoring: `OCR Smart` (Rp 399rb / 1.000 gbr) menawarkan fitur terlengkap (filter noise + deteksi duplikat + verifikasi ulang anomali) dengan harga per gambar lebih rendah dari `OCR Standard` (Rp 598/gbr), sekaligus memberi **Net PT tertinggi** bagi PT.*

---

## 9. Materi *Copy* / *Selling Point* Proposal Kampus

- **Pesan utama paket:** *"Pilih sesuai skala unit — mulai 1 prodi (**Starter Rp 999rb**), tim PMB bebas watermark + 7 GB + 80 FAQ (**Pro Rp 1.499rb** — rekomendasi), hingga multi-fakultas (**Enterprise mulai Rp 2.499rb**)."*
- **Pesan AI Wallet vs Pay-per-Use:** *"Di luar kuota AI paket, kampus bebas memilih **Pay-per-Use fleksibel** (dilindungi **Monthly AI Spend Cap**) atau **Top-Up Saldo AI 1:1** yang lebih hemat **20%–35%** tanpa khawatir lonjakan biaya tak terduga."*
- **Pesan OCR Smart UKT:** *"Verifikasi otomatis bukti transfer UKT dengan penyaringan gambar non-dokumen, deteksi indikasi resi duplikat, dan pengecekan ulang selisih nominal/cicilan."*
- **Pesan anggaran:** *"Tersedia kontrak Semester / Tahunan (bayar 10 bulan dapat 12 bulan, hemat ~17%)."*

---

## 10. Checklist Implementasi & Tindak Lanjut

1. **Kebijakan / Kontrak:** Kunci pilihan final antara **Opsi 1** *(Prepaid −35%, AI/OCR 10% profit)* vs **Opsi 2** *(Prepaid −20%, AI/OCR 15% profit)*, serta komisi paket **`20% recurring`** vs **`20% bln-1 + 5% renewal`**.
2. **Database & Harga:**
   - Perbarui `prisma/seed.ts` + migrasi SQL (Mocha Rp 999.000, isi harga add-on yang masih `NULL`, tambah SKU kampus / `BYOK` / `OCR Basic–Standard–Smart`).
   - Tambah field `aiWeight` pada `LlmModelMapping` dan ubah `checkAiReplyQuota` agar memperhitungkan bobot model.
3. **Wallet & Reseller Ledger:**
   - Implementasikan **Saldo Prepaid AI 1:1** dengan diskon tarif otomatis & `realizedNetProfit = max(0, kasMasukTerpakai − realCostIdr)`.
   - Tambahkan pelacakan referral/tenant-reseller untuk rekonsiliasi komisi bulanan & bonus triwulan.
4. **OCR Pipeline:**
   - Pasang `thinkingLevel: "minimal"` default untuk OCR, aktifkan pre-filter & duplicate check `gemini-embedding-2`, serta fallback `gemini-4-helium` → `gemini-3.5-flash-lite` + *retry queue*.
   - Terapkan `maxOutputTokens` dan **Monthly AI Spend Cap** sebagai rem biaya otomatis.
5. **Validasi berkala:** Tinjau ulang tarif provider LLM dan kurs `fx_base` setiap kuartal (khususnya setelah kenaikan `gemini-3.8-flash` per 1 Jan 2027).
