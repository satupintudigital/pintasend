# Panduan BD & Marketing — Penawaran PintaSend untuk Kampus

**Tanggal:** 29 Desember 2026  
**Status:** Internal — jangan dikirim ke calon pelanggan  
**Untuk:** Business Development, Marketing, Sales Engineer, Onboarding  
**Tujuan:** Menyamakan konteks produk, penawaran kampus, batas klaim, dan alur kerja agar tim tidak salah menjanjikan fitur atau harga.

---

## 0. Cara Memakai Dokumen Ini

1. Baca bagian **1–4** sebelum menghubungi kampus.
2. Baca bagian **5–7** sebelum mengirim penawaran atau membahas WhatsApp/Meta.
3. Baca bagian **8–11** sebelum demo dan menjawab keberatan.
4. Jika ada konflik harga atau fitur, berhenti dan konfirmasi ke owner. Jangan menebak.

**Urutan sumber kebenaran:**

| Prioritas | Sumber | Dipakai untuk |
|---|---|---|
| 1 | `docs/pricing/2026-12-28-campus-pricing-and-reseller-blueprint.md` | Harga dan paket kampus, add-on, aturan kontrak |
| 2 | `docs/pricing/2026-12-29-pintasend-campus-proposal-template.html` | Kalimat yang boleh dilihat kampus dan format penawaran |
| 3 | `docs/pricing/2026-12-23-pricelist-recommendation.md` | Daftar fitur live dan benchmark publik |
| 4 | `prisma/seed.ts` / database | Harga yang benar-benar ditagih sistem |

Jika sumber 1–4 berbeda, jangan mengirim invoice atau janji harga. Eskalasi ke owner lebih dulu.

---

## 1. Ringkasan Produk

**PintaSend** adalah platform WhatsApp multi-tenant dari PT Satu Pintu Digital. Produk ini menggabungkan:

- inbox WhatsApp multi-perangkat dan multi-agen;
- livechat widget dan webchat mandiri;
- AI auto-reply berbasis Knowledge Base;
- broadcast/campaign dan polling;
- laporan CSAT, SLA, dan analytics;
- API v1 dan webhook;
- billing dan invoice.

Untuk kampus, PintaSend diposisikan sebagai **alat operasional komunikasi**, bukan sekadar aplikasi chat. Fokusnya: respons cepat, satu inbox untuk banyak unit, informasi yang konsisten, dan kontrol biaya AI.

**Yang perlu dipahami tim:**

- Koneksi WhatsApp saat ini memakai **gateway perangkat tertaut** (engine Baileys), bukan WhatsApp Official Cloud API.
- Produk ini bukan pengganti WhatsApp resmi Meta. Kepatuhan kebijakan Meta tetap tanggung jawab bersama.
- PintaSend tidak menjamin nomor bebas blokir. Tidak ada klaim “anti-ban”.
- PintaSend bukan omnichannel penuh. Kanal yang live saat ini adalah WhatsApp, livechat, dan webchat.

---

## 2. Pasar Kampus

### 2.1 Segmen utama

| Segmen | Kebutuhan utama | Paket awal |
|---|---|---|
| 1 prodi / fakultas kecil | WhatsApp resmi unit, balasan cepat, FAQ dasar | Starter |
| Tim PMB / 2–3 unit | Volume chat tinggi saat PMB, banyak agen, brosur/PDF, FAQ PMB | Pro |
| Kampus penuh / multi-fakultas | Banyak unit, kuota kustom, pelatihan admin, prioritas | Enterprise |

### 2.2 Persona dan masalahnya

| Persona | Masalah yang sering muncul | Nilai PintaSend |
|---|---|---|
| Kepala PMB | Chat masuk menumpuk saat pendaftaran; calon mahasiswa menunggu lama | Inbox bersama, auto-reply FAQ, routing, CSAT |
| Humas | Informasi tersebar; satu nomor dipakai banyak orang | Multi-agen, template balasan, audit percakapan |
| Kemahasiswaan | Pertanyaan berulang; sulit memantau kualitas layanan | Knowledge Base, AI Agent, laporan |
| BAAK / Akademik | Pertanyaan jadwal, KRS, dan layanan akademik | FAQ, jam operasional, SLA internal |
| Keuangan | Verifikasi bukti transfer UKT manual | Add-on OCR, pencatatan dan pemeriksaan |
| IT / UPT TIK | Keamanan akses, data terpisah, integrasi | RBAC, API, webhook, storage terkelola |

### 2.3 Komite pembeli

Biasanya ada 3–5 pihak:

- **Pengguna:** staf PMB/Humas/Kemahasiswaan.
- **Pemilik proses:** Kepala Unit atau Wakil Rektor.
- **Teknis:** UPT TIK.
- **Keuangan/legal:** anggaran, kontrak, dokumen verifikasi.
- **Pengambil keputusan:** Rektor/Wakil Rektor atau pimpinan yayasan.

Jangan hanya berbicara dengan staf operator. Pastikan ada pemilik anggaran dan pengambil keputusan.

### 2.4 Kualifikasi peluang

Peluang layak masuk proposal jika:

- ada 1 unit dengan kebutuhan jelas, atau 2+ unit yang mau berbagi inbox;
- volume chat minimal ratusan per bulan, atau memuncak saat PMB;
- ada nomor resmi kampus yang bisa dipakai;
- ada calon admin/pengguna yang akan di-onboard;
- ada anggaran atau proses pengadaan yang jelas;
- ada target waktu (misalnya sebelum PMB).

Jika nomor belum siap, dokumen legal belum ada, atau tidak ada pemilik proses, jangan paksa proposal. Masukkan ke nurturing.

---

## 3. Positioning

### 3.1 Pitch satu kalimat

> “PintaSend membantu kampus menjawab pertanyaan calon mahasiswa dan orang tua dengan cepat dari satu inbox, dibantu AI dari FAQ resmi kampus, dengan laporan yang bisa dipantau pimpinan.”

### 3.2 Empat pilar nilai

1. **Respons cepat 24/7** — AI menjawab pertanyaan berulang; tim menangani kasus yang perlu manusia.
2. **Satu inbox untuk banyak unit** — agen, peran, routing, dan catatan internal.
3. **Informasi terkendali** — jawaban berasal dari Knowledge Base kampus; ada batas biaya AI.
4. **Terukur** — CSAT, SLA internal, analytics, dan riwayat percakapan.

### 3.3 Bukti yang boleh dipakai

Gunakan fitur yang sudah live:

- WhatsApp multi-perangkat;
- livechat dan webchat;
- inbox realtime;
- claim/assign/resolve, catatan internal, canned response;
- RBAC dan auto-routing;
- jam operasional dan balasan di luar jam kerja;
- CSAT, SLA policy, analytics, export CSV;
- AI Agent + Knowledge Base + lead capture;
- Monthly AI Spend Cap dan halaman `/ai-usage`;
- campaign/broadcast dan polling;
- storage media dan auto-cleanup;
- API v1, API key, webhook HMAC;
- billing dan invoice PDF;
- demo gratis 14 hari.

### 3.4 Pembanding pasar

Angka ini dari benchmark Desember 2026. Cek ulang sebelum dipakai di materi publik.

| Kompetitor | Harga acuan | Catatan |
|---|---:|---|
| Barantum Pro | Rp 1.797.000/bln | 3 user; AI Agent terpisah |
| SleekFlow Pro | Rp 1.800.000/bln | 3 user; harga tahunan; flow builder |
| WATI Pro | Rp 1.500.000–1.687.500/bln | 5 user; biaya pesan template terpisah |
| PintaSend Pro Kampus | Rp 1.499.000/bln | 5 user, 2 WA, AI + KB + CSAT + SLA + storage |

**Cara pakai:** bandingkan **harga per bulan efektif** dan fitur yang benar-benar dipakai kampus. Jangan menyerang kompetitor. Jangan mengklaim “paling murah” tanpa cek ulang.

---

## 4. Penawaran Kampus

### 4.1 Tiga paket

| Aspek | Starter | Pro ⭐ | Enterprise |
|---|---:|---:|---:|
| Harga/bulan | Rp 999.000 | Rp 1.499.000 | mulai Rp 2.499.000 |
| Cocok untuk | 1 unit/prodi | PMB atau 2–3 unit | kampus penuh/multi-fakultas |
| User/perangkat WA | 5 user, 2 WA | 5 user, 2 WA | kustom, 10+ user, 4+ WA |
| Pesan/bulan | 25.000 | 25.000 | kustom, contoh 50.000 |
| Kredit AI/bulan | 2.000 | 2.500 | kustom, contoh 5.000 |
| Storage | 2 GB | 7 GB | kustom, contoh 20 GB |
| FAQ/Knowledge Base | 30 | 80 | kustom |
| Remove watermark | add-on Rp 149.000 | termasuk | termasuk |
| Random delay | termasuk | termasuk | termasuk |
| Pendampingan | self-serve | onboarding + setup KB/FAQ PMB | onboarding + pelatihan admin + prioritas |

**Rekomendasi default:** Pro. Alasannya: kapasitas lebih besar, remove watermark, storage brosur/PDF, FAQ PMB, dan onboarding. Gunakan Starter untuk unit kecil dan Enterprise untuk kebutuhan kustom.

### 4.2 Termin dan total

| Paket | 3 bulan | 6 bulan (bayar 5) | 12 bulan (bayar 10) |
|---|---:|---:|---:|
| Starter | Rp 2.997.000 | Rp 4.995.000 | Rp 9.990.000 |
| Pro | Rp 4.497.000 | Rp 7.495.000 | Rp 14.990.000 |
| Enterprise | mulai Rp 7.497.000 | mulai Rp 12.495.000 | mulai Rp 24.990.000 |

- Langganan minimal **3 bulan**.
- 6 bulan: bayar 5 bulan, gratis 1.
- 12 bulan: bayar 10 bulan, gratis 2 (hemat ±17%).
- Harga Enterprise mengikuti konfigurasi user, perangkat, pesan, dan kuota AI.

### 4.3 Add-on

| Add-on | Harga | Isi |
|---|---:|---|
| AI Wallet | top-up 1:1, contoh Rp 99.000 = saldo Rp 99.000 | saldo AI di luar kuota paket; dilindungi Monthly AI Spend Cap |
| OCR Smart | Rp 399.000/bln | 1.000 gambar; lebih Rp 1.500/gambar |
| OCR Standard | Rp 299.000/bln | 500 gambar; lebih Rp 600–1.100/gambar |
| OCR Basic | Rp 149.000/bln | 1.000 gambar; lebih Rp 250/gambar |
| BYOK | Rp 249.000/bln | API key LLM milik kampus; tagihan token ke penyedia |
| Remove Watermark | Rp 149.000/bln | untuk Starter; sudah termasuk Pro/Enterprise |

**Catatan penting:** AI Wallet, BYOK, dan harga OCR di proposal adalah bagian penawaran kampus. Sebelum menjanjikan aktivasi atau tanggal go-live, cek kesiapan billing dan produk ke owner. Jangan menjanjikan angka diskon AI di luar materi resmi.

### 4.4 Aturan harga

- Gunakan harga kampus dari blueprint. Jangan mencampur dengan harga publik Espresso/Latte/Mocha.
- Diskon resmi hanya termin 6/12 bulan. Diskon tambahan harus disetujui manajemen.
- Add-on ditagih terpisah, kecuali yang sudah termasuk paket.
- Jangan mengubah harga di HTML template tanpa persetujuan.
- Jangan mengirim invoice sebelum SKU dan harga di sistem sudah sesuai.

---

## 5. Template Penawaran

**File:** `docs/pricing/2026-12-29-pintasend-campus-proposal-template.html`

### 5.1 Struktur 5 halaman

1. Surat pengantar dan ringkasan.
2. Masalah operasional dan nilai strategis.
3. Tiga paket dan perbandingan investasi.
4. Add-on AI/OCR/BYOK dan metodologi implementasi.
5. Ketentuan kontrak, keamanan Meta, dan penutup.

Template ini hanya untuk layar saat diisi. Bagian formulir, toolbar, dan rincian bundling tidak ikut tercetak.

### 5.2 Mengisi form

1. Buka file di Chrome.
2. Isi data surat, penerima, kampus, dan penandatangan.
3. Isian tersimpan otomatis di browser. Klik **Simpan Draft** sebelum menutup file.
4. Klik **Generate Nomor** untuk mengambil nomor dari client portal.
5. Setelah penawaran final dikirim, klik **Hapus Draft** agar data kampus lain tidak tercampur.
6. Draft hanya tersimpan di browser dan perangkat itu. Jangan mengandalkan draft sebagai arsip tim.

### 5.3 Cetak PDF

- Ukuran **A4 portrait**.
- Margin **None**.
- **Background graphics** aktif.
- Header/footer browser dimatikan.
- Hasil harus **5 halaman**.
- Nama file mengikuti judul dokumen dan nomor surat secara otomatis.

Periksa halaman 4 dan 5 sebelum mengirim. Pastikan tidak ada teks terpotong.

### 5.4 Bagian yang sengaja disembunyikan

Tiga poin berikut ada di HTML sebagai komentar dan tidak boleh dimunculkan lagi tanpa persetujuan:

- Add-on OCR (sudah ada di tabel add-on);
- Hak Akses Tim (sudah dijelaskan di paket);
- Implementasi (sudah ada di bagian 5).

Tujuannya agar penawaran tidak terlalu naratif. Detail tambahan dijelaskan saat diskusi, bukan ditumpuk di surat.

### 5.5 Aturan edit

- Jangan menambah klaim fitur yang belum live.
- Jangan mengubah harga, kuota, atau masa berlaku tanpa persetujuan.
- Jangan menambahkan catatan internal, COGS, margin, atau strategi reseller ke file ini.
- Jangan mengaktifkan kembali bagian yang sudah disembunyikan.

---

## 6. Nomor Surat dan Client Portal

**Format:** `SPD/QTE-PTS/YYYY/MM/NNNN`

Contoh: `SPD/QTE-PTS/2026/12/0154`

| Bagian | Arti |
|---|---|
| SPD | PT Satu Pintu Digital |
| QTE | Quotation/penawaran |
| PTS | Kode produk PintaSend |
| YYYY/MM | Tahun dan bulan dibuat |
| NNNN | Nomor urut global semua produk |

**Aturan:**

- Nomor diambil dari client portal. Jangan mengetik manual.
- Nomor urut berlaku global untuk semua produk: PACS, MSN, PTS.
- Nomor yang tampil di tombol **Generate Nomor** adalah **pratinjau**, bukan reservasi.
- Nomor baru benar-benar terpakai setelah quotation dibuat di client portal.
- Jika beberapa orang membuka template bersamaan, mereka bisa melihat nomor yang sama sampai ada quotation yang tercatat.
- Endpoint: `GET https://portal-api.satupintudigital.co.id/api/portal/public/next-quotation-number?product=pintasend`
- Respons: `{ "number": "...", "product_code": "pintasend" }`
- Jika endpoint gagal, jangan mengarang nomor. Cek koneksi, coba lagi, lalu eskalasi ke admin.

**Alur aman:**

1. Pastikan paket dan termin sudah disetujui kampus.
2. Buat quotation di client portal agar nomor terkunci.
3. Ambil nomor yang sama ke template.
4. Cetak PDF.
5. Simpan PDF dan link quotation di CRM.

---

## 7. Meta Verification dan Keamanan WhatsApp

### 7.1 Kondisi produk saat ini

- PintaSend memakai **gateway WhatsApp perangkat tertaut** (Baileys).
- Nomor dihubungkan dengan scan QR dan tetap aktif di HP.
- Ini **bukan** WhatsApp Business Platform/Cloud API resmi.
- Pendaftaran Cloud API resmi **belum termasuk paket** dan belum live.

### 7.2 Tiga hal yang sering tertukar

| Istilah | Arti | Bentuk |
|---|---|---|
| Business Verification | Meta memverifikasi badan usaha di Meta Business Suite | Tidak selalu memberi badge |
| Meta Verified | Langganan badge untuk Facebook/Instagram | Bukan OBA WhatsApp |
| Official Business Account (OBA) | Status centang biru untuk nomor WhatsApp Business Platform | Opsional, ditinjau Meta, tidak dijamin |

Jangan menyebut “Meta Verified” untuk OBA. Sebut “verifikasi Meta” atau “Official Business Account/centang biru” sesuai konteks.

### 7.3 Fakta untuk menjawab pertanyaan

**Jalur Cloud API (belum termasuk paket):**

- Nomor harus milik kampus, punya kode negara/area, bisa menerima SMS/telepon, dan tidak dipakai di aplikasi WhatsApp saat didaftarkan.
- Nomor didaftarkan ke WhatsApp Business Account, diverifikasi via OTP, lalu didaftarkan untuk Cloud API.
- Bisnis diverifikasi di Meta Business Suite dengan dokumen legal kampus.
- Display name ditinjau Meta.
- Batas pesan inisiatif bisnis awal 250 kontak unik/24 jam per portofolio. Setelah verifikasi bisnis, bisa naik ke 2.000, lalu otomatis ke 10.000/100.000/tanpa batas jika kualitas nomor hijau.
- OBA dapat diajukan setelah minimal 30 hari di platform, verifikasi bisnis, dan display name disetujui. Status ini opsional.
- Di luar jendela layanan 24 jam, pesan inisiatif bisnis wajib memakai template yang disetujui Meta.
- Kualitas nomor dan template dinilai dari feedback dan laporan blokir. Kualitas merah dapat memicu pembatasan.
- Spam, kirim massal tanpa opt-in, atau pelanggaran kebijakan bisa menyebabkan pembatasan sementara sampai pemblokiran akun.
- Verifikasi Meta membantu menurunkan risiko, tetapi **tidak menjamin** nomor bebas blokir.

**Jalur gateway saat ini:**

- Nomor tetap di HP dan dihubungkan sebagai perangkat tertaut.
- Jangan memberi instruksi “hapus WhatsApp dari HP” untuk jalur ini.
- Risiko pembatasan tetap ada karena gateway ini bukan Cloud API.
- Untuk broadcast, kurangi risiko dengan nomor resmi, audiens opt-in, volume bertahap, konten relevan, dan pemantauan kualitas.

### 7.4 Aturan komunikasi ke kampus

**Boleh dikatakan:**

- “Nomor resmi kampus perlu disiapkan dan diverifikasi di Meta untuk jalur resmi.”
- “Untuk broadcast yang aman, kami sarankan opt-in dan template yang disetujui.”
- “Detail verifikasi Meta akan dijelaskan tim saat onboarding.”
- “Verifikasi membantu, tetapi tidak menjamin nomor bebas blokir.”

**Jangan dikatakan:**

- “PintaSend sudah Cloud API resmi.”
- “Nomor dijamin aman dari ban.”
- “Cukup verifikasi Meta, pasti tidak diblokir.”
- “Kami bisa mendaftarkan nomor ke Cloud API sekarang.”
- “Semua kanal bisa dihubungkan.”

### 7.5 Checklist nomor kampus

- Nomor milik kampus, bukan nomor pribadi staf.
- Format internasional dengan kode negara.
- Bisa menerima SMS/telepon untuk OTP (untuk jalur Cloud API).
- Tidak sedang diblokir.
- Ada pemilik nomor dan admin yang bertanggung jawab.
- Ada kebijakan opt-in dan daftar kontak yang boleh dihubungi.
- Ada kesepakatan siapa yang boleh broadcast.

---

## 8. Fitur: Boleh Dijual vs Jangan

### 8.1 Sudah live dan boleh didemokan

- WhatsApp multi-perangkat, livechat, webchat.
- Inbox realtime, claim/assign/resolve, catatan internal.
- Canned response dan generator AI.
- RBAC, auto-routing, operator send gate.
- Jam operasional dan off-hours reply.
- SLA policy, CSAT, analytics, export CSV.
- AI Agent, Knowledge Base, lead capture, waiting list.
- Monthly AI Spend Cap dan `/ai-usage`.
- Campaign/broadcast, polling, rich messaging WhatsApp.
- Storage media, file manager, auto-cleanup.
- API v1, API key, webhook HMAC.
- Billing, invoice PDF, demo 14 hari.
- OCR pipeline dan konfigurasi OCR (cek kesiapan paket sebelum menjual).

### 8.2 Belum live — jangan dijanjikan

- WhatsApp Official Cloud API sebagai fitur paket.
- Instagram, Facebook, Telegram, Email, SMS, TikTok.
- Visual Flow Builder multi-step.
- CRM Kanban pipeline dan custom fields.
- Integrasi e-commerce dan link bayar in-chat.
- AI multimodal (baca gambar/transkrip voice note) sebagai fitur umum.
- AI tool calling/webhook eksternal.
- Jaminan uptime atau jaminan bebas blokir.

### 8.3 Perlu konfirmasi sebelum dijanjikan

- Aktivasi dan penagihan AI Wallet.
- Aktivasi dan penagihan BYOK.
- Harga add-on OCR di database (masih ada yang `NULL`).
- Harga publik Mocha di database (masih Rp 899.000; blueprint kampus memakai Rp 999.000).
- Ketersediaan SKU kampus di checkout.
- Tanggal roadmap Cloud API.

---

## 9. Alur Sales

### 9.1 Sumber lead

- Relasi kampus dan alumni.
- Referensi dari kampus existing.
- Event pendidikan, seminar, asosiasi.
- Konten marketing dan demo request.
- Reseller/partner yang sudah disetujui.

### 9.2 Pertanyaan discovery

Tanyakan hal ini sebelum presentasi:

1. Unit apa yang paling banyak menerima chat?
2. Berapa chat masuk per hari dan saat puncak PMB?
3. Siapa saja yang sekarang memegang nomor WhatsApp?
4. Berapa lama rata-rata calon mahasiswa menunggu balasan?
5. Pertanyaan apa yang paling sering berulang?
6. Apakah sudah punya FAQ atau SOP balasan?
7. Apakah nomor yang dipakai nomor resmi kampus?
8. Apakah ada kebijakan opt-in untuk broadcast?
9. Siapa yang akan menjadi admin dan operator?
10. Bagaimana proses anggaran dan pengadaan?
11. Kapan target penggunaan?
12. Apakah butuh integrasi API/webhook?

### 9.3 Alur demo 30 menit

1. **5 menit:** konfirmasi masalah dan tujuan kampus.
2. **10 menit:** inbox, pembagian agen, AI Knowledge Base.
3. **5 menit:** broadcast dengan opt-in dan laporan.
4. **5 menit:** RBAC, storage, API, billing.
5. **5 menit:** paket, termin, dan langkah berikutnya.

Jangan mendemokan fitur yang belum live. Jika ditanya, jawab jujur dan catat sebagai kebutuhan.

### 9.4 Setelah proposal dikirim

- Hari 0: kirim PDF dan ringkasan 3 paket.
- Hari 2: konfirmasi penerimaan dan tanyakan pertanyaan.
- Hari 5: tawarkan demo atau sesi teknis dengan UPT TIK.
- Hari 10: bahas pilihan paket dan termin.
- Hari 30: penawaran kedaluwarsa; perbarui jika perlu.
- Catat semua aktivitas di CRM/client portal.

### 9.5 Handoff ke onboarding

Serahkan data ini sebelum onboarding:

- paket dan termin yang disetujui;
- jumlah user dan perangkat WA;
- nomor WhatsApp dan pemiliknya;
- daftar admin/operator;
- FAQ dan materi informasi;
- kebijakan opt-in dan daftar kontak broadcast;
- kebutuhan Meta/verifikasi;
- jadwal onboarding dan pelatihan;
- nomor quotation dan PDF final.

---

## 10. Menjawab Keberatan

| Keberatan | Jawaban singkat |
|---|---|
| “Mahal.” | Bandingkan biaya per bulan dan fitur yang dipakai. Pro Rp 1.499.000 sudah termasuk AI, KB, CSAT, SLA, storage, dan onboarding. Termin 12 bulan turun ke ±Rp 1.249.000/bulan. |
| “Kami sudah pakai WhatsApp gratis.” | WhatsApp gratis tidak punya inbox bersama, pembagian agen, laporan, SLA, dan kontrol broadcast. PintaSend menambah kontrol operasional. |
| “Takut nomor diblokir.” | Risiko ada. Kami bantu dengan nomor resmi, opt-in, template, volume bertahap, dan pemantauan. Verifikasi Meta membantu, tetapi tidak menjamin bebas blokir. |
| “Apakah ini WhatsApp resmi?” | PintaSend memakai gateway perangkat tertaut. Cloud API resmi belum termasuk paket dan bisa dibahas terpisah. |
| “Bisa Instagram/Facebook/email?” | Belum live. Jangan janjikan tanggal. Catat kebutuhan untuk roadmap. |
| “Bisa flow builder/CRM Kanban?” | Belum live. Fokus ke inbox, AI, broadcast, dan laporan yang sudah tersedia. |
| “Data kami aman?” | Data tenant dipisahkan, akses diatur RBAC, storage dan retensi terkontrol. Jangan klaim sertifikasi yang belum dimiliki. |
| “Bisa diskon lagi?” | Diskon resmi hanya termin 6/12 bulan. Diskon tambahan harus disetujui manajemen. |
| “Bisa custom?” | Enterprise bisa kustom kuota dan layanan. Fitur baru mengikuti kesiapan produk. |

---

## 11. Pesan Marketing

### 11.1 Pesan utama

> “Satu inbox WhatsApp untuk kampus. AI menjawab FAQ, tim menangani yang penting, pimpinan melihat laporan.”

### 11.2 Tiga bukti nilai

1. **Lebih cepat:** auto-reply FAQ dan routing mengurangi antrean.
2. **Lebih rapi:** semua unit bekerja dari inbox dan SOP yang sama.
3. **Lebih terkendali:** kuota AI, spend cap, RBAC, dan laporan.

### 11.3 Pilar konten

- Checklist operasional WhatsApp kampus.
- Cara menurunkan waktu balas saat PMB.
- Contoh FAQ PMB yang cocok untuk AI.
- Broadcast yang aman: opt-in, template, kualitas nomor.
- Cerita penggunaan: antrean turun, agen lebih fokus.
- Demo dan undangan konsultasi.

### 11.4 Aturan copy

**Pakai:**

- “WhatsApp multi-perangkat”
- “AI auto-reply dari Knowledge Base”
- “Broadcast ke kontak yang sudah opt-in”
- “Hemat hingga 17% untuk 12 bulan”
- “Mulai Rp 2.499.000” untuk Enterprise

**Hindari:**

- “WhatsApp resmi” atau “Cloud API resmi” untuk produk saat ini.
- “Anti-ban”, “bebas blokir”, “100% aman”.
- “Unlimited” tanpa menjelaskan kuota.
- “Semua kanal” atau “omnichannel penuh”.
- “AI 100% akurat”.
- Klaim kompetitor tanpa tanggal dan sumber.
- Testimoni atau studi kasus yang belum disetujui.

### 11.5 CTA

- “Jadwalkan demo 30 menit.”
- “Coba 1 unit selama 14 hari.”
- “Minta penawaran 3 paket untuk kampus Anda.”

---

## 12. Guardrail Internal

- Jangan kirim blueprint, COGS, margin, skema komisi, atau dokumen ini ke kampus.
- Jangan mengarang nomor surat, harga, diskon, atau tanggal go-live.
- Jangan mengubah template tanpa persetujuan.
- Jangan menjanjikan fitur yang belum live.
- Jangan memakai data kampus untuk demo publik tanpa izin.
- Jangan menyimpan data pelanggan di browser atau perangkat pribadi lebih lama dari kebutuhan.
- Jangan memberi komitmen Meta/Cloud API tanpa persetujuan owner.
- Jangan membandingkan kompetitor dengan klaim yang tidak bisa dibuktikan.

---

## 13. Hal yang Masih Perlu Disinkronkan

| Hal | Status | Tindakan |
|---|---|---|
| Harga publik Mocha | Seed masih Rp 899.000; blueprint kampus memakai Rp 999.000 | Jangan ubah harga publik tanpa migrasi |
| Harga add-on Remove Watermark/Campaign/AI Assistant | Masih `NULL` di seed | Isi sebelum checkout publik |
| Harga OCR Basic/Standard/Smart | Masih `NULL` di seed | Sinkronkan sebelum aktivasi |
| AI Wallet | Ada di penawaran, billing belum dikonfirmasi | Cek ke owner sebelum menjanjikan |
| BYOK | Ada di penawaran, implementasi belum terlihat | Cek ke owner sebelum menjanjikan |
| Cloud API | Belum live | Jangan janjikan tanggal |
| `quote_prefix` di database | Belum ada; mapping masih di kode worker | Catat sebagai pekerjaan teknis |
| Skema komisi reseller | Belum final | Jangan quote komisi ke partner |
| Teks demo 14 hari | Ada perbedaan copy lama vs database | Samakan sebelum kampanye |

---

## 14. Referensi

- Blueprint kampus: `docs/pricing/2026-12-28-campus-pricing-and-reseller-blueprint.md`
- Template penawaran: `docs/pricing/2026-12-29-pintasend-campus-proposal-template.html`
- Rencana penomoran: `docs/pricing/2026-12-29-quotation-numbering-plan.md`
- Pricelist dan fitur live: `docs/pricing/2026-12-23-pricelist-recommendation.md`
- Status fitur: `docs/superpowers/specs/FEATURE-STATUS.md`
- Meta — business phone numbers: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers
- Meta — registrasi nomor: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/registration
- Meta — messaging limits: https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits
- Meta — quality rating: https://www.facebook.com/business/help/896873687365001
- Meta — template quality: https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-quality
- Meta — opt-in: https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in
- Meta — policy enforcement: https://developers.facebook.com/documentation/business-messaging/whatsapp/policy-enforcement
- Meta — Official Business Account: https://developers.facebook.com/documentation/business-messaging/whatsapp/official-business-accounts
- Meta — business verification: https://www.facebook.com/business/help/2058515294227817
- WhatsApp Business Policy: https://whatsappbusiness.com/policy
