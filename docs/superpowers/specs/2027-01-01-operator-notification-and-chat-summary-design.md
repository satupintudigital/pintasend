# Operator Notification, Web Push & AI Chat Summary — Design Spec

**Date:** 2027-01-01
**Status:** Draft (Pending User Review)
**Scope:** PintaSend Operator Inbox & Superadmin AI Pricing

---

## 1. Tujuan & Latar Belakang

Operator dan staff tenant yang login di dashboard PintaSend saat ini:
1. Tidak memiliki indikator global (di luar halaman `/inbox`), suara/judul tab, maupun Web Push OS-level untuk mengetahui berapa user yang sedang menunggu balasan operator.
2. Harus menggulir seluruh riwayat percakapan user dengan AI Assistant dari awal untuk memahami inti masalah saat melakukan *handoff* / ambil alih chat.

Dokumen ini merancang dua kapabilitas yang saling terhubung pada alur *operator handoff*:
- **Sistem Notifikasi Operator Multi-Kanal** (badge sidebar Inbox, badge tab **Menunggu**, Header/Bell popover daftar antrean, update judul tab browser, suara opsional, dan Web Push OS-level via pure WebCrypto).
- **Fitur Summarize Chat (AI Summary)** yang dibuat otomatis saat user masuk antrean operator dan dapat diperbarui manual oleh operator, tersimpan di D1 `pintasend-chat`, dengan biaya default **2 AI kredit** yang dapat diatur oleh Superadmin secara **global** maupun **per-tenant** melalui `AiPricingRule`.

---

## 2. Keputusan Desain & Batasan

| Topik | Keputusan |
| :--- | :--- |
| Definisi "menunggu balasan operator" | `AgentWaitingQueue.status = 'waiting'` **OR** `Conversation.status = 'pending'` (selaras dengan tab **Menunggu** di `/api/inbox/conversations?filter=waiting`). |
| Cakupan penerima notifikasi | Semua operator/staff tenant yang login atau mendaftarkan Web Push, disaring dengan ABAC `canViewConversation` sesuai `inboxScope` dan `teamId` masing-masing. |
| Kanal notifikasi | Badge Sidebar Inbox + badge tab Menunggu + Bell Popover daftar antrean + judul tab `(N)` + suara opsional (`localStorage`) + Web Push OS-level (`public/sw.js` + pure WebCrypto). |
| Kapan AI Summary dibuat | Otomatis (best-effort) saat `enqueueWaitingList()` membuat entri antrean baru (`!alreadyWaiting`) **dan** manual lewat tombol `"Buat / Perbarui Ringkasan"` di panel chat. |
| Biaya AI Summary | Default **2 AI kredit** per generate; dapat diubah oleh Superadmin secara global (`tenantId IS NULL`) maupun override per-tenant (`tenantId = <id>`) di `AiPricingRule.chatSummaryCreditCost`. Nilai `0` berarti gratis (`weight: 0`). |
| Saat kuota/kredit AI habis | Handoff tetap masuk antrean operator dan notifikasi tetap terkirim; auto-summary dilewati tanpa memblokir handoff dan UI menampilkan pesan singkat serta tombol coba lagi. |
| Mode Impersonate | Superadmin tetap melihat count antrean secara read-only, tetapi **tidak mendaftarkan Web Push** dan **tidak mengubah `unreadCount`**. |
| Runtime compatibility | Web Push diimplementasikan 100% dengan WebCrypto native (`crypto.subtle`) tanpa dependensi npm Node `web-push`, agar kompatibel dengan Cloudflare Workers / OpenNext. |

---

## 3. Skema Database & Migrasi

### 3.1 D1 `pintasend-chat` (`prisma/d1-migrations/2027-01-01-operator-notif-and-chat-summary.sql`)

Cerminkan juga perubahan ke [d1-chat-schema.sql](file:///E:/Project/Satu%20Pintu%20Digital/wavio/prisma/d1-chat-schema.sql).

```sql
CREATE TABLE IF NOT EXISTS "PushSubscription" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL UNIQUE,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "userAgent" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_push_tenant_user"
  ON "PushSubscription" ("tenantId", "userId");

CREATE TABLE IF NOT EXISTS "ConversationSummary" (
  "conversationId" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "summaryText" TEXT NOT NULL,
  "intent" TEXT NOT NULL DEFAULT '',
  "keyPointsJson" TEXT NOT NULL DEFAULT '[]',
  "nextAction" TEXT NOT NULL DEFAULT '',
  "messageCount" INTEGER NOT NULL DEFAULT 0,
  "lastMessageId" TEXT,
  "generatedBy" TEXT NOT NULL DEFAULT 'handoff',
  "creditCost" REAL NOT NULL DEFAULT 2,
  "model" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_conv_summary_tenant"
  ON "ConversationSummary" ("tenantId", "updatedAt");
```

### 3.2 Neon PostgreSQL (`prisma/migrations/2027-01-01-chat-summary-credit-cost.sql`)

```sql
ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "chatSummaryCreditCost" double precision;

UPDATE "AiPricingRule"
  SET "chatSummaryCreditCost" = 2
  WHERE "tenantId" IS NULL AND "chatSummaryCreditCost" IS NULL;
```

- Pada baris global (`"tenantId" IS NULL`): `chatSummaryCreditCost` menyimpan default global (default `2`, rentang valid `0..50`, dibulatkan 2 desimal).
- Pada baris override tenant (`"tenantId" = <id>`): `NULL` berarti mengikuti nilai global; angka `>= 0` menimpa default global khusus tenant tersebut.
- Tidak perlu menambah baris baru di `AiUsageLog` — fitur menggunakan `feature = 'chat_summary'` dan kolom `weight` yang sudah bertipe `double precision` di Neon / `REAL` di D1.

---

## 4. Kontrol Biaya & Perhitungan Kuota AI

### 4.1 Model Aliases & Pricing (`src/lib/ai/modelAliases.ts`)

1. Tambahkan `"chat_summary"` ke `AI_FEATURES`.
2. Tambahkan konstanta `DEFAULT_CHAT_SUMMARY_CREDIT_COST = 2`.
3. Tambahkan field `chatSummaryCreditCost?: number | null` pada interface `AiPricingRule`, `EffectiveAiPricing`, dan query `PRICING_RULE_COLUMNS`, `listAiPricingRules()`, `upsertAiPricingRule()`, `resolveEffectiveAiPricing()`.
4. Fungsi helper `normalizeChatSummaryCreditCost(raw, fallback)`:
   - Jika `null` atau `""` → return `null` (untuk tenant override = ikut global).
   - Clamp angka finite ke `[0, 50]`, bulatkan maksimal 2 desimal (`Math.round(n * 100) / 100`).
5. Urutan resolusi efektif (`resolveEffectiveAiPricing`):
   - `tenantRule.chatSummaryCreditCost` (jika bukan `null`/`undefined`) →
   - `globalRule.chatSummaryCreditCost` (jika bukan `null`/`undefined`) →
   - `DEFAULT_CHAT_SUMMARY_CREDIT_COST` (`2`).
6. Tambahkan audit diff `chatSummaryCreditCost` pada log perubahan pricing Superadmin.

### 4.2 Perhitungan Kuota (`src/lib/quota.ts`)

Perluas query pemakaian kredit AI di `src/lib/quota.ts` dari:
```sql
WHERE "tenantId" = ?1 AND feature = 'auto_reply' AND status = 'success'
```
menjadi:
```sql
WHERE "tenantId" = ?1 AND feature IN ('auto_reply', 'chat_summary') AND status = 'success'
```
(di kedua jalur: D1 `pintasend-chat` maupun fallback Neon).

Tambahkan helper `checkAiCreditBalance(tenantId: string, requiredCredit: number)` yang:
- Mengembalikan `{ ok: true, used, max, requiredCredit }` jika `requiredCredit <= 0`, atau `max === null` (unlimited), atau `used + requiredCredit <= max`.
- Mengembalikan `{ ok: false, used, max, requiredCredit }` jika saldo kredit harian (Demo) atau bulanan (Berbayar) tidak mencukupi.

### 4.3 Superadmin API & UI

- **API:** Perluas `src/app/api/platform/llm-pricing/route.ts` untuk menerima & memvalidasi `chatSummaryCreditCost` pada payload global maupun per-tenant.
- **UI:**
  - `src/components/platform/llm/LlmGlobalPricingCard.tsx`: field numerik **"Biaya Kredit Summarize Chat (Global)"** (default `2`, step `0.5`, min `0`, max `50`).
  - `src/components/platform/llm/LlmTenantPricingCard.tsx`: field opsional **"Kredit Summarize Chat"** (kosong = ikut global, menampilkan placeholder nilai global aktif).
  - `src/components/platform/llm/LlmFeatureRoutesCard.tsx`: tambah entri `{ key: "chat_summary", label: "Ringkasan Chat Operator" }`.

---

## 5. Modul AI Chat Summary

### 5.1 Service Inti (`src/lib/ai/chatSummary.ts`)

Export:
- `resolveChatSummaryCreditCost(tenantId: string): Promise<number>`
- `getConversationSummary(tenantId: string, conversationId: string): Promise<ConversationSummaryRecord | null>`
- `generateConversationSummary(input): Promise<GenerateSummaryResult>`

Input `generateConversationSummary`:
```ts
{
  tenantId: string;
  conversationId: string;
  userId?: string | null;
  trigger: "handoff" | "manual";
}
```

Alur eksekusi:
1. Resolve `creditCost = await resolveChatSummaryCreditCost(tenantId)`.
2. Jika `creditCost > 0`, cek `checkAiCreditBalance(tenantId, creditCost)` dan `checkSpendCap(tenantId)`.
   - Jika gagal kuota → return `{ ok: false, code: "quota_exceeded", creditCost, used, max }`.
   - Jika gagal spend cap → return `{ ok: false, code: "spend_cap_exceeded", creditCost }`.
3. Ambil maksimal 40 pesan terakhir (`isInternalNote = 0`, `TRIM(body) <> ''`) dari D1 `MessageLog` urut `createdAt DESC` lalu balik ke urutan kronologis (`ASC`).
   - Jika 0 pesan teks → return `{ ok: false, code: "no_messages", creditCost }`.
4. Bangun transkrip ringkas dengan label jelas: `User`, `AI`, atau `Operator` (potong tiap pesan maksimal 600 karakter agar hemat token).
5. Panggil `callLlmJson({ tenantId, feature: "chat_summary", prompt, temperature: 0.2, timeoutMs: 12000 })`.
   - Instruksi JSON ketat:
     ```json
     {
       "intent": "Inti permintaan singkat (maks 80 karakter)",
       "summary": "Ringkasan 2-4 kalimat Bahasa Indonesia tentang konteks & hasil diskusi AI sejauh ini",
       "keyPoints": ["Poin penting 1", "Poin penting 2"],
       "nextAction": "Saran tindakan konkret berikutnya untuk operator"
     }
     ```
6. Sanitasi & validasi JSON hasil LLM (fallback aman bila `keyPoints` bukan array atau panjang string melebihi batas: `intent` ≤ 100 char, `summary` ≤ 800 char, `keyPoints` maks 5 item × 160 char, `nextAction` ≤ 240 char).
7. Upsert ke D1 `ConversationSummary` (`ON CONFLICT("conversationId") DO UPDATE SET ...`).
8. Panggil `recordAiUsage({ tenantId, userId, conversationId, feature: "chat_summary", model, provider, usage, latencyMs, status: "success", weight: creditCost, inputPreview, outputPreview })`.
9. Publish event realtime `conversation.summary_updated` ke `realtime-hub` (non-blocking).
10. Return `{ ok: true, summary, creditCost }`.

Bila LLM timeout atau output tidak valid JSON, catat `recordAiUsage` dengan `status: "error", weight: 0` (tidak memotong kredit user untuk kegagalan sistem!) dan return `{ ok: false, code: "llm_failed", creditCost }`.

### 5.2 API Route (`src/app/api/inbox/conversations/[id]/summary/route.ts`)

- Memakai `requireInboxPrincipal()`, `loadMemberInboxAccess()`, dan `canViewConversation()`.
- **`GET`**:
  - Baca `ConversationSummary` + `lastMessageId` terbaru dari D1 + `creditCost` + status saldo `checkAiCreditBalance` (hanya boolean `canGenerate` + angka `creditCost`).
  - Response:
    ```json
    {
      "ok": true,
      "data": {
        "summary": null,
        "creditCost": 2,
        "canGenerate": true,
        "hasNewMessages": false
      }
    }
    ```
- **`POST`**:
  - Panggil `generateConversationSummary({ tenantId, conversationId, userId: principal.id, trigger: "manual" })`.
  - Mapping status HTTP:
    - `ok: true` → `200` `{ ok: true, data: { summary, creditCost } }`
    - `quota_exceeded` / `spend_cap_exceeded` → `402` `{ ok: false, code, error, creditCost }`
    - `no_messages` → `400` `{ ok: false, code, error }`
    - `llm_failed` → `502` `{ ok: false, code, error }`

---

## 6. Sistem Notifikasi Operator & Web Push

### 6.1 Pure WebCrypto Web Push (`src/lib/notifications/webPush.ts`)

Tanpa package Node `web-push`. Semua memakai `crypto.subtle`:
- **VAPID JWT (`ES256`):** Buat header `{"typ":"JWT","alg":"ES256"}` + payload `{"aud": origin, "exp": now+12h, "sub": vapidSubject}`, tanda tangani dengan ECDSA P-256 private key dari env `VAPID_PRIVATE_KEY` + `VAPID_PUBLIC_KEY` (format base64url raw 65-byte uncompressed point / JWK).
- **Enkripsi Payload (`aes128gcm`, RFC 8291):** Generate ephemeral ECDH P-256 keypair, derive shared secret terhadap `subscription.p256dh`, HKDF-SHA256 dengan `subscription.auth` (IKM + PRK + CEK 16 byte + nonce 12 byte), enkripsi payload JSON dengan AES-128-GCM, kemas header RFC 8291 (`salt[16] | rs[4] | idlen[1] | keyid[65] | ciphertext`).
- **Kirim HTTP:** `POST <subscription.endpoint>` dengan header `Authorization: vapid t=<jwt>, k=<pub>`, `Content-Encoding: aes128gcm`, `Content-Type: application/octet-stream`, `TTL: 60`.
- **Return status:** `{ ok, status, gone: status === 404 || status === 410 }`.
- **Fail-safe:** Jika `VAPID_PUBLIC_KEY` atau `VAPID_PRIVATE_KEY` tidak terpasang, `isWebPushConfigured()` mengembalikan `false` dan pengiriman dilewati dengan tenang (`{ skipped: true }`).
- **Variabel Environment Baru:**
  - `VAPID_PUBLIC_KEY` (public, base64url)
  - `VAPID_PRIVATE_KEY` (secret, base64url)
  - `VAPID_SUBJECT` (default `mailto:support@pintasend.id`)

### 6.2 Service Notifikasi Antrean (`src/lib/notifications/waitingQueueNotifier.ts`)

Fungsi `notifyWaitingQueueOperators(input)`:
```ts
{
  tenantId: string;
  conversationId: string;
  contactName?: string | null;
  preview?: string | null;
  intent?: string | null;
  reason?: string;
}
```
1. Ambil metadata percakapan minimal (`assignedAgentId`, `teamId`) + semua `PushSubscription` untuk `tenantId` dari D1.
2. Jika ada subscriber, ambil daftar user tenant (`id`, `role`, `inboxScope`) dan `TeamMember` dari Neon (atau skip filter bila hanya owner/admin), lalu saring subscriber menggunakan `canViewConversation`.
3. Kirim payload push secara paralel (`Promise.allSettled`):
   ```json
   {
     "title": "User menunggu balasan operator",
     "body": "<contactName>: <intent atau preview>",
     "tag": "waiting-<conversationId>",
     "url": "/inbox?conv=<conversationId>"
   }
   ```
4. Hapus baris `PushSubscription` yang mengembalikan `gone: true` (`404`/`410`).

### 6.3 Integrasi di `enqueueWaitingList()` (`src/lib/ai/autoResponder.ts`)

Saat `!alreadyWaiting`:
1. Tetap jalankan pengiriman pesan konfirmasi, insert `AgentWaitingQueue`, dan update `Conversation.status = 'pending'` terlebih dahulu (jalur kritis handoff).
2. Publish realtime event `conversation.updated` + `waiting_queue.updated` segera agar badge in-app & suara operator langsung berbunyi.
3. Jalankan `generateConversationSummary({ ..., trigger: "handoff" })` secara best-effort (`try/catch`), lalu panggil `notifyWaitingQueueOperators({ ..., intent: summary?.intent })` (sehingga Web Push langsung memuat inti permintaan user bila summary berhasil, atau fallback ke `lastMessagePreview` bila summary timeout/kuota habis).
4. Semua kegagalan pada langkah 3 hanya dicatat ke `console.error` dan **tidak pernah** melempar error ke alur handoff.

### 6.4 Service Worker (`public/sw.js`)

- Listener `push`: parse `event.data.json()`, panggil `self.registration.showNotification(title, { body, tag, icon: "/pintasend.png", badge: "/pintasend.png", data: { url }, renotify: true })`.
- Listener `notificationclick`: tutup notifikasi, cari client window dengan origin sama; bila ditemukan, `navigate(url)` + `focus()`; bila tidak, `clients.openWindow(url)`.

### 6.5 API Endpoints Notifikasi & Push

1. **`GET /api/inbox/notifications/waiting`**
   - Auth: `requireInboxPrincipal()` + `loadMemberInboxAccess()`.
   - Query D1 `pintasend-chat` untuk semua percakapan dengan `c.status = 'pending' OR EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = 'waiting')`, `LEFT JOIN "ConversationSummary" cs ON cs."conversationId" = c.id`.
   - Saring dengan `canViewConversation`.
   - Kembalikan `{ ok: true, data: { count: visible.length, items: visible.slice(0, 15) } }` (setiap item: `conversationId`, `contactName`, `channelType`, `waitingSince`, `lastMessagePreview`, `intent`).
2. **`GET /api/inbox/push/vapid-key`**
   - Auth: `requireInboxPrincipal()`.
   - Kembalikan `{ ok: true, enabled: boolean, publicKey: string | null }`.
3. **`POST /api/inbox/push/subscribe`**
   - Auth: `requireInboxPrincipal()`. Tolak (`403`) bila `isImpersonating(principal)`.
   - Validasi body (`endpoint` HTTPS valid, `keys.p256dh`, `keys.auth` non-empty strings).
   - Upsert ke D1 `PushSubscription` (`ON CONFLICT("endpoint") DO UPDATE SET ...`).
4. **`DELETE /api/inbox/push/subscribe`**
   - Auth: `requireInboxPrincipal()`.
   - Hapus subscription milik `principal.tenantId` & `principal.id` berdasarkan `endpoint`.

---

## 7. Desain UI & Alur Client

### 7.1 `OperatorNotificationProvider` (`src/components/notifications/OperatorNotificationProvider.tsx`)

Dipasang di [layout.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/app/(app)/layout.tsx) membungkus `DashboardSidebarShell`, mobile topbar, dan `DashboardMainFrame`:
- Props: `tenantId`, `userId`, `isImpersonating`.
- State: `count`, `items`, `loading`, `soundEnabled` (`localStorage: pintasend.notif.sound`), `pushEnabled`, `pushSupported`, `pushAvailable`.
- Sinkronisasi:
  1. Initial fetch `GET /api/inbox/notifications/waiting`.
  2. Koneksi WebSocket ke `realtime-hub` menggunakan `/api/inbox/ws-token`. Saat menerima `waiting_queue.updated` atau `conversation.updated` yang relevan, lakukan refresh debounced (300ms).
  3. Saat `count` bertambah dari nilai sebelumnya, putar beep lembut via Web Audio API (bila `soundEnabled === true`).
  4. Fallback polling 30 detik hanya ketika WebSocket tidak terhubung, dan refresh otomatis saat `visibilitychange` kembali `visible`.
  5. Update `document.title` dengan prefix `(N) ` saat `count > 0`, dan kembalikan judul asli saat `count === 0`.
  6. Broadcast `CustomEvent("pintasend:waiting-updated")` agar `InboxWorkspace` ikut menyegarkan badge tanpa koneksi WS ganda di logika notifikasi.
  7. Saat `isImpersonating === true`, sembunyikan/nonaktifkan tombol subscribe Web Push dan jangan auto-register Service Worker.

### 7.2 `NotificationBell` (`src/components/notifications/NotificationBell.tsx`)

Ditampilkan di:
- `DashboardSidebarShell` (di samping logo saat expanded, atau sebagai tombol ikon di rail saat collapsed).
- Mobile top bar di [layout.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/app/(app)/layout.tsx) (di samping `SignOutButton`).

Isi popover:
- Header: `"Menunggu Operator (N)"`.
- Toggle **Suara** (aktif/nonaktif) & toggle **Notifikasi Browser (Web Push)** (hanya jika `pushSupported && pushAvailable && !isImpersonating`).
- Daftar hingga 15 user menunggu: nama kontak, channel badge, waktu tunggu relatif, baris `intent` ringkas (jika sudah ada `ConversationSummary`) atau preview pesan terakhir. Klik item → navigasi ke `/inbox?conv=<conversationId>` dan tutup popover.
- Empty state bersih: `"Tidak ada user yang menunggu balasan operator."`

### 7.3 Badge Angka di Navigasi & Inbox

- `SidebarNav`: tampilkan pill badge angka (maks `99+`) pada menu **Inbox** (desktop expanded, mobile horizontal, dan dot/badge kecil pada mode collapsed rail).
- `ConversationList`: tampilkan pill badge angka pada tab **Menunggu** dari context `useOperatorNotifications()`.
- `InboxWorkspace`: baca query param `?conv=<id>` saat mount/update dan otomatis memilih percakapan tersebut (bila belum ada di halaman pertama daftar, fetch detail tunggal atau fallback aman).

### 7.4 `ChatSummaryCard` (`src/components/inbox/ChatSummaryCard.tsx`)

Ditempatkan di [ContactSidebar.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/inbox/ContactSidebar.tsx) tepat di bawah identitas kontak (dan di atas metadata status percakapan).
- Header: ikon Sparkles + **"Ringkasan AI"** + badge biaya **`X kredit AI`** (atau **`Gratis`** jika `creditCost === 0`).
- Status ringkasan tersedia:
  - **Inti Permintaan:** `intent` (chip/teks tebal).
  - **Ringkasan:** `summaryText`.
  - **Poin Penting:** daftar bullet `keyPoints`.
  - **Saran Tindak Lanjut:** `nextAction`.
  - Meta kecil: sumber (`Otomatis saat handoff` / `Manual`), jumlah pesan, waktu update relatif, dan notice kuning kecil `"Ada pesan baru sejak ringkasan terakhir"` bila `hasNewMessages === true`.
- Status kosong / belum dibuat: penjelasan singkat + tombol **"Buat Ringkasan (X kredit AI)"**.
- Status loading / error: spinner + pesan jelas (termasuk pesan ramah bila kuota/kredit AI tidak cukup atau spend cap terlampaui) + tombol **"Coba Lagi"**.

---

## 8. Penanganan Error & Edge Cases

- **VAPID env belum dikonfigurasi:** `GET /api/inbox/push/vapid-key` mengembalikan `{ enabled: false, publicKey: null }`; UI menyembunyikan toggle Web Push tanpa error konsol; notifikasi in-app (badge, bell, judul tab, suara) tetap berfungsi penuh.
- **Subscription browser kadaluarsa (`404`/`410`):** dihapus otomatis dari `PushSubscription` D1.
- **Auto-summary gagal/timeout saat handoff:** tidak membatalkan antrean `AgentWaitingQueue`, tidak memotong kredit (`status: 'error', weight: 0`), Web Push tetap terkirim dengan fallback `lastMessagePreview`.
- **Klik ganda tombol "Buat Ringkasan":** tombol di-disable selama request in-flight; UPSERT pada `conversationId` menjaga data tetap konsisten.
- **Multi-tenant & ABAC isolation:** semua query D1 dan endpoint memfilter `tenantId` dan memvalidasi `canViewConversation`.

---

## 9. Rencana Pengujian (TDD)

1. `src/lib/notifications/webPush.test.ts` — validasi format VAPID JWT `ES256`, enkripsi RFC 8291 `aes128gcm`, penanganan status `201` vs `404`/`410` (`gone: true`), dan skip saat env kosong.
2. `src/lib/ai/chatSummary.test.ts` — resolusi `chatSummaryCreditCost` (default `2`, global override, tenant override, `0` gratis), pengecekan kuota `used + cost <= max`, sanitasi JSON LLM, tidak memotong kredit saat LLM error, serta pemanggilan `recordAiUsage` dengan `weight = creditCost`.
3. `src/lib/quota.test.ts` — verifikasi `feature IN ('auto_reply', 'chat_summary')` dan helper `checkAiCreditBalance`.
4. `src/app/api/inbox/notifications/waiting/route.test.ts` — filter ABAC `canViewConversation`, count + items, include `summary.intent`.
5. `src/app/api/inbox/conversations/[id]/summary/route.test.ts` — `GET` status + `hasNewMessages`, `POST` sukses (`200`), kuota habis (`402`), pesan kosong (`400`), permission denied (`403`).
6. `src/app/api/platform/llm-pricing/route.test.ts` — simpan/baca `chatSummaryCreditCost` global dan per-tenant (`null` = ikut global).
7. `src/lib/ai/autoResponder.test.ts` — verifikasi `enqueueWaitingList()` tetap berhasil meski summary atau Web Push gagal, serta tidak mengirim ulang push jika `alreadyWaiting === true`.
8. Build & type check: `npx tsc --noEmit` + targeted Vitest suites.

---

## 10. Spec Self-Review

- **Placeholders:** Tidak ada `TBD`, `TODO`, atau bagian menggantung.
- **Konsistensi:** Skema `AiPricingRule.chatSummaryCreditCost` selaras dengan `modelAliases.ts`, `quota.ts`, `chatSummary.ts`, API `llm-pricing`, dan UI Superadmin; `PushSubscription` & `ConversationSummary` ada di D1 `pintasend-chat` selaras dengan `AgentWaitingQueue`.
- **Cakupan:** Terfokus pada notifikasi operator (in-app + Web Push) dan AI chat summary; tidak mengubah logic `realtime-hub-pintasend` atau alur anti-spam/coalescing yang sudah berjalan.
- **Ambiguitas:** Sudah dikunci (definisi waiting, siapa penerima, auto + manual trigger, behavior saat kuota habis, mode impersonate, kegagalan LLM tidak memotong kredit).
