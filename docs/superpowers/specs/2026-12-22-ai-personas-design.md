# Persona AI — Desain Implementasi

## Tujuan

Satu tenant dapat memakai satu nomor WhatsApp terpusat, tetapi memiliki beberapa
persona AI dengan system prompt, nama, menu fallback, dan Knowledge Base (KB)
yang berbeda. Widget livechat memakai persona sesuai widget-nya. Chat WhatsApp
langsung memakai persona yang cocok dengan kata kunci pemicu; jika tidak ada
yang cocok, chat memakai persona global yang memakai semua KB aktif.

## Keputusan Desain

- `AiBotConfig` tetap ada dan menjadi **persona global**. Tidak ada data lama
  yang dimigrasi atau diubah.
- Persona tambahan disimpan di tabel baru `AiPersona`.
- Persona dipilih otomatis dari jalur masuk:
  - Livechat: persona dari widget.
  - WhatsApp: persona yang sudah terikat di percakapan, atau kata kunci
    pemicu pada pesan masuk, atau global.
- Ikatan persona disimpan di `Conversation.aiPersonaId` dan bertahan sampai
  percakapan selesai. Percakapan baru mulai dari global lagi.
- Agen dapat mengganti persona percakapan secara manual.
- `AiBotConfig.isActive` tetap menjadi saklar utama AI. Jika global mati, semua
  persona mati.
- Kuota, Spend Cap, trust level, input guard, audit, dan pencatatan
  `AiUsageLog` tidak berubah dan tetap di level tenant.

## Skema Data

### Tabel baru `AiPersona`

Field di Prisma (Neon). Persona dibaca dari Neon bersama konfigurasi AI dan KB
(sama seperti `AiBotConfig`), jadi tabel ini tidak perlu dibuat di D1:

- `id` (UUIDv7, primary key)
- `tenantId` (FK Tenant, cascade delete)
- `name` (TEXT, wajib, maks 80 karakter)
- `systemPrompt` (TEXT)
- `escalationMessage` (TEXT)
- `escalationKeywordsJson` (TEXT, default `[]`)
- `triggerKeywordsJson` (TEXT, default `[]`)
- `kbCategoriesJson` (TEXT, default `[]`)
- `kbEntryIdsJson` (TEXT, default `[]`)
- `fallbackMenuEnabled` (BOOLEAN, default false)
- `fallbackMenuGreeting` (TEXT, default `""`)
- `fallbackMenuMediaUrl` (TEXT, nullable)
- `fallbackMenuMediaType` (TEXT, nullable)
- `fallbackButtonsJson` (TEXT, default `[]`)
- `fallbackWhatsappMode` (TEXT, default `"text_menu"`)
- `isActive` (BOOLEAN, default true)
- `createdAt`, `updatedAt`

Indeks: `(tenantId, isActive)`, `(tenantId, createdAt)`.

### Kolom baru

- `Conversation.aiPersonaId` (TEXT, nullable, FK `AiPersona.id`
  `ON DELETE SET NULL` di Neon; tanpa FK di D1).
- `LivechatWidget.aiPersonaId` (TEXT, nullable, FK `AiPersona.id`
  `ON DELETE SET NULL` di Neon).
- `LivechatWidgetCache.aiPersonaId` (TEXT, nullable) di D1.

### Migrasi

- Neon: `prisma/migrations/2026-12-22-ai-personas.sql`.
- D1 `pintasend-chat`: `prisma/d1-migrations/2026-12-22-conversation-persona.sql`
  (tambah kolom `aiPersonaId` di `Conversation`).
- D1 `pintasend-auth`: `prisma/d1-migrations/2026-12-22-livechat-widget-persona.sql`
  (tambah kolom `aiPersonaId` di `LivechatWidgetCache`).
- Perbarui `prisma/schema.prisma`, `prisma/d1-chat-schema.sql`,
  `prisma/d1-schema.sql`, dan `workers/chat-sync/worker.js` (daftar kolom + mapper
  `Conversation`).

## Pemilihan Persona

Modul baru `src/lib/ai/personaRouting.ts` berisi fungsi murni:

- Normalisasi teks: trim, rapikan spasi, huruf kecil.
- `matchTriggerPersona(personas, text)`: cari persona aktif yang kata kunci
  pemicunya muncul di teks (cocok sebagian, tanpa beda huruf besar/kecil).
  Kata kunci terpanjang menang. Jika sama panjang, persona yang lebih dulu
  dibuat menang; jika masih sama, `id` terkecil.
- `filterKnowledgeForPersona(entries, persona)`: hanya entri aktif. Jika
  `kbCategoriesJson` dan `kbEntryIdsJson` kosong, pakai semua entri aktif. Jika
  terisi, pakai entri yang `category`-nya ada di daftar kategori **atau** `id`-nya
  ada di daftar ID.
- `mergeEffectiveConfig(globalConfig, persona)`: gabungkan pengaturan global
  dengan persona. Persona mengganti `personaName`, `systemPrompt`,
  `escalationMessage`, `escalationKeywords`, dan seluruh field menu fallback.
  `channels` tetap dari global.

Urutan penentuan persona saat `maybeRunAiAutoReply` dipanggil:

1. Jika `conversation.aiPersonaId` terisi, ambil persona tersebut. Jika persona
   ada dan aktif, pakai. Jika tidak ada atau nonaktif, pakai global dan catat
   log peringatan.
2. Jika belum terikat dan `channelType === "livechat"`, ambil persona dari
   widget untuk `channelAccountId`. Jika aktif, ikat percakapan
   (`Conversation.aiPersonaId`) lalu pakai. Jika tidak ada/nonaktif, pakai
   global.
3. Jika belum terikat dan `channelType === "whatsapp_baileys"`, jalankan
   `matchTriggerPersona` atas pesan masuk. Jika cocok, ikat percakapan lalu
   pakai. Jika tidak cocok, pakai global.
4. Link/QR dengan teks otomatis (mis. `wa.me/62...?text=HALO-KLINIK`) tidak
   butuh penanganan khusus karena teksnya menjadi pesan pertama yang cocok
   dengan kata kunci pemicu.

Pemeriksaan AI tetap memakai `AiBotConfig.isActive` dan
`AiBotConfig.channels`. Menu fallback memakai konfigurasi efektif (persona jika
terikat dan aktif, selain itu global).

## Perilaku AI dan Knowledge Base

`maybeRunAiAutoReply` di `src/lib/ai/autoResponder.ts`:

- Tambah field `aiPersonaId: string | null` pada `AutoReplyInput`.
- Resolve persona dan konfigurasi efektif sebelum menyusun prompt.
- Ambil KB aktif dengan `listKnowledgeEntries(tenantId, true)`, lalu saring
  dengan `filterKnowledgeForPersona` sebelum `selectRelevantKnowledge`.
- Semua alur lain (trust level, input guard, eskalasi, waiting list, lead
  capture, kuota, Spend Cap, `AiUsageLog`) memakai konfigurasi efektif dan
  berjalan seperti sekarang.
- Caller `maybeRunAiAutoReply` (`src/app/api/webhooks/gateway/route.ts` dan
  `src/lib/channels/livechat.ts`) mengirim `aiPersonaId` dari percakapan.
- Query/serialisasi percakapan yang dipakai caller tersebut harus menyertakan
  kolom `aiPersonaId`.

## API

### CRUD persona

- `GET /api/bot/personas` — daftar persona tenant + daftar kategori KB yang
  tersedia. Hanya role dengan izin `bot:manage`.
- `POST /api/bot/personas` — buat persona. Validasi: `name` wajib (maks 80),
  `systemPrompt` wajib, setiap kategori/ID KB harus milik tenant, kata kunci
  pemicu/eskalasi di-trim, huruf kecil, tanpa duplikat, masing-masing maks 20
  item. Batas 20 persona per tenant. Invalidate cache.
- `PATCH /api/bot/personas/[id]` — ubah sebagian field atau toggle `isActive`.
  Validasi sama. Invalidate cache.
- `DELETE /api/bot/personas/[id]` — hapus persona. FK `ON DELETE SET NULL`
  mengosongkan `Conversation.aiPersonaId` dan `LivechatWidget.aiPersonaId`.
  Invalidate cache.

### Widget livechat

- `GET/PUT /api/channels/livechat` menerima/mengembalikan `aiPersonaId`
  (nullable). Validasi persona milik tenant. `null` berarti global.
- `LivechatWidgetConfig` di `src/lib/inbox/livechatStore.ts` mendapat
  `aiPersonaId: string | null`; `syncLivechatWidgetToD1` menulis kolom itu.
- Tambah helper `getLivechatWidgetByChannelAccountId(channelAccountId)` dengan
  cache KV `tenant:cfg:widget:ca:{channelAccountId}`, fallback D1
  `LivechatWidgetCache`, fallback Neon `LivechatWidget`.

### Ganti persona percakapan

- `PATCH /api/inbox/conversations/[id]/persona` body `{ personaId: string | null }`.
- Hanya untuk pengguna yang boleh mengakses percakapan tersebut. Persona harus
  milik tenant yang sama; `null` berarti kembali ke global/default.
- Menulis `Conversation.aiPersonaId` di D1 (jalur panas), lalu Neon
  best-effort, mencatat `ConversationEvent` tipe `persona_changed`, dan
  mengembalikan persona terbaru.
- Helper `setConversationPersona` ditambahkan di
  `src/lib/inbox/conversationStore.ts`.

### Monitor error dan batas

- Persona yang tidak ada/nonaktif saat auto-reply tidak membuat error ke
  pelanggan; sistem kembali ke global dan mencatat log peringatan.
- Persona yang dihapus tidak merusak percakapan lama.

## UI

- `/bot`: panel **Persona** (`src/components/bot/PersonaPanel.tsx`) berisi
  daftar persona, form tambah/ubah, toggle aktif, dan hapus. Field: nama,
  system prompt, kata kunci pemicu, kategori KB (checkbox), entri KB (checkbox),
  pesan & kata kunci eskalasi, menu fallback (aktif, sapaan, media, tombol,
  mode WhatsApp). Hanya bisa diedit jika `bot:manage`.
- `/channels/livechat`: tambah pilihan **Persona AI** (Global atau persona
  aktif tenant).
- Inbox (`ConversationList.tsx`, `ChatThread.tsx`, `types.ts`): tampilkan badge
  nama persona di percakapan dan pilihan untuk mengganti persona.
- API daftar percakapan menyertakan `aiPersonaId`.

## Cache

- Daftar persona: `tenant:cfg:{tenantId}:ai_personas` (TTL 3600 detik).
- Persona per ID: `tenant:cfg:{tenantId}:ai_persona:{id}` (TTL 3600 detik).
- Semua operasi tulis/hapus persona menginvalidasi kedua key.
- Daftar KB aktif tetap memakai cache yang sudah ada; penyaringan persona
  dilakukan setelah cache dibaca.

## Pengujian

- Unit test murni (`personaRouting.test.ts`): cocok kata kunci (sebagian, huruf
  besar/kecil, beberapa cocok → terpanjang, seri → yang lebih dulu dibuat),
  filter KB (kategori saja, ID saja, keduanya, kosong = semua, entri nonaktif
  diabaikan), merge konfigurasi efektif.
- `autoResponder.test.ts`: persona dari widget livechat, persona dari kata
  kunci WhatsApp, ikatan persona bertahan pada pesan berikutnya, tanpa pemicu
  memakai global, persona nonaktif/terhapus kembali ke global, filter KB dipakai
  saat memilih pengetahuan, perilaku default lama tetap lulus.
- API test: CRUD `/api/bot/personas` (izin, validasi, batas 20), validasi
  `aiPersonaId` di `/api/channels/livechat`, `PATCH .../persona` (akses,
  tenant lain ditolak, `null` diizinkan).
- `livechatStore` test: kolom dan cache `aiPersonaId` tersinkron.

## Di Luar Cakupan

- Model AI berbeda per persona.
- Kuota atau Spend Cap per persona.
- Generator system prompt terpisah per persona.
- A/B test persona.
- Lebih dari satu widget livechat per tenant.
