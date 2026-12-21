# AI System Prompt Generator — Design

Tanggal: 2026-12-21

## Tujuan
Memudahkan tenant membuat Nama Persona dan System Prompt AI Auto-Responder tanpa menulis manual. AI (Gemini) menyusun draf berdasarkan profil singkat bisnis dan Knowledge Base aktif tenant.

## Alur
1. Di halaman **Pengaturan AI & Persona**, tenant klik tombol **Buat dengan AI** di samping kolom System Prompt.
2. Form singkat muncul: Nama Usaha (default nama tenant), Jenis Usaha / Layanan / Produk (wajib), Gaya Bahasa (ramah/profesional/singkat), Jam Operasional (opsional).
3. Frontend memanggil `POST /api/bot/ai-config/generate-prompt`.
4. Endpoint:
   - Auth + izin `bot:manage`.
   - Rate limit 10 permintaan/menit per user per tenant.
   - Cek Spend Cap AI tenant.
   - Ambil nama tenant dari tabel `Tenant` dan Knowledge Base aktif (`listKnowledgeEntries`).
   - Susun prompt instruksi via `buildSystemPromptGeneratorPrompt` (`src/lib/ai/systemPromptGenerator.ts`) dan panggil `callGeminiJson`.
   - Catat pemakaian ke `AiUsageLog` dengan fitur `system_prompt_generate`.
   - Mengembalikan `{ personaName, systemPrompt, knowledgeUsed, model, usage }`.
5. Hasil mengisi kolom Nama Persona dan System Prompt di form (belum tersimpan). Tenant dapat mengedit lalu klik **Simpan Pengaturan**.

## Struktur System Prompt yang Diminta dari AI
- Bahasa Indonesia, teks biasa, ringkas (maks ±1800 karakter).
- Peran sebagai asisten resmi `<nama usaha>` dengan gaya bahasa terpilih.
- Jawaban berbasis Knowledge Base; tidak mengarang harga/kebijakan/janji.
- Tidak menyebut vendor infrastruktur, cloud, model AI, library, atau database internal.
- Aturan harga/paket: gambaran singkat + tawaran dihubungi tim marketing + form lead (Nama, No. WA/HP, Email, Nama Usaha/Perusahaan, Kebutuhan/Jumlah Agen).
- Aturan eskalasi ke operator manusia (human/CS/agent/komplain/refund).
- Jam operasional bila diisi.

## Error Handling
- 400: body tidak valid atau `businessType` kosong / >600 karakter.
- 401/403: belum login atau tanpa izin `bot:manage`.
- 429: rate limit atau Spend Cap tercapai.
- 502/503: Gemini gagal atau `GEMINI_API_KEY` belum diset. Form menampilkan pesan error.

## Perubahan Lain
- `GET /api/bot/ai-config` menyertakan `tenantName` untuk prefill Nama Usaha.
- `AiFeature` di `src/lib/ai/gemini.ts` ditambah `system_prompt_generate`; filter fitur di `AiUsagePanel` ditambah opsi **System Prompt Generator**.
