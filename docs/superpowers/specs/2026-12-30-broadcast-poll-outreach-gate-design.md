# Design Spec: Broadcast & Polling No-Response Gate

**Date:** 2026-12-30  
**Status:** Approved  
**Target Repo:** `E:\Project\Satu Pintu Digital\wavio`

---

## 1. Tujuan & Ruang Lingkup

Menambahkan sistem **Outreach No-Response Gate** lintas modul **Campaign Broadcast** dan **Polling Massal Terjadwal** agar kontak yang menerima pesan berturut-turut tanpa merespons otomatis di-skip dari daftar penerima berikutnya serta diberi flag status yang jelas untuk operator.

**Keputusan yang disepakati:**
- **Cakupan gabungan (*shared counter*):** Broadcast Campaign + Polling grup/terjadwal memakai satu hitungan `noResponseCount` bersama.
- **Respons valid yang me-reset:** pesan masuk reguler (`!d.fromMe`) **atau** suara poll (`event === "poll.vote"`).
- **Pemulihan (*recovery*):** otomatis reset saat kontak merespons, otomatis terbuka kembali setelah masa cooldown (`cooldownDays`, default `30`), dan dapat di-reset manual oleh operator (satuan maupun massal).
- **Konfigurasi per tenant:** default global `enabled = true`, `maxNoResponse = 2`, `cooldownDays = 30`, `minGapHours = 24`.
- **Jendela jeda (*grace window*) pengiriman:** pengiriman ulang sukses dalam `< minGapHours` tidak menambah hitungan dan tidak menggeser timestamp *anchor* pengiriman terakhir yang dihitung.
- **Arsitektur skala besar & hemat Neon Free Tier (100 CU/bulan):** memakai tabel Neon *sparse* terpisah (`ContactOutreachState`, `TenantOutreachSettings`) tanpa menyentuh tabel `Contact`/`Tenant` (nol konflik lock dengan `workers/chat-sync`), dengan hot-path lookup di **D1 `PINTSEND_AUTH_DB`** dan cache pengaturan di **KV `PINTSEND_CACHE`**.

**Di luar ruang lingkup (tidak diubah):**
- API publik langsung (`/v1/messages/send-bulk`, `/v1/messages/poll`) karena tidak terikat tabel `Contact`.
- Poll `autoSendOnResolve` (CSAT pasca percakapan aktif) — dikecualikan dari hitungan maupun blokir gate karena bukan *cold broadcast*.
- `Contact` pada D1 `pintasend-chat` dan `workers/chat-sync/worker.js` — sengaja tidak diubah.

---

## 2. Model Data

### 2.1 Neon PostgreSQL (`prisma/schema.prisma` — *Source of Truth*)

#### `TenantOutreachSettings`
Baris dibuat *lazy* hanya ketika tenant mengubah nilai default.

| Kolom | Tipe | Default / Constraint | Keterangan |
|---|---|---|---|
| `tenantId` | `String` | `@id`, FK `Tenant(id)` `ON DELETE CASCADE` | 1 baris per tenant |
| `enabled` | `Boolean` | `true` | Aktif/nonaktifkan gate |
| `maxNoResponse` | `Int` | `2` (validasi API `1..10`) | Batas percobaan tanpa respons sebelum di-skip |
| `cooldownDays` | `Int` | `30` (validasi API `1..365`) | Lama kontak di-skip sebelum auto-recovery |
| `minGapHours` | `Int` | `24` (validasi API `0..168`) | Jendela jeda minimal antar pengiriman yang dihitung |
| `updatedAt` | `DateTime` | `@updatedAt @default(now())` | Waktu ubah terakhir |

#### `ContactOutreachState` (*Sparse Table*)
Baris hanya dibuat saat kontak pertama kali menerima broadcast/poll terjadwal yang sukses (`sent`).

| Kolom | Tipe | Default / Constraint | Keterangan |
|---|---|---|---|
| `id` | `String` | `@id @default(uuid(7))` | Primary key |
| `tenantId` | `String` | FK `Tenant(id)` `ON DELETE CASCADE` | Pemilik tenant |
| `contactId` | `String` | FK `Contact(id)` `ON DELETE CASCADE` | Kontak target |
| `noResponseCount` | `Int` | `0` | Hitungan beruntun tanpa respons |
| `lastOutreachSentAt` | `DateTime?` | `NULL` | *Anchor* waktu pengiriman sukses terakhir yang menambah hitungan |
| `outreachPausedUntil` | `DateTime?` | `NULL` | Jika `> NOW()`, kontak di-skip & berstatus flag |
| `lastFlagReason` | `String?` | `NULL` | Contoh: `"2x tanpa respons"` |
| `lastContactResponseAt` | `DateTime?` | `NULL` | Waktu respons terakhir (chat/vote) |
| `updatedAt` | `DateTime` | `@updatedAt @default(now())` | Waktu ubah terakhir |

**Constraint & Index:**
- `@@unique([tenantId, contactId])`
- `CREATE INDEX idx_cos_paused ON "ContactOutreachState" ("tenantId", "outreachPausedUntil") WHERE "outreachPausedUntil" IS NOT NULL;`

#### `PollDispatch` (tambah 1 kolom opsional)
- `contactId String?` — diisi dari `Contact.id` saat `scheduleGroupPollDispatches()`. Tetap `NULL` untuk poll ad-hoc dari Inbox atau `autoSendOnResolve`. Memastikan pencatatan gate kebal terhadap perbedaan `@lid` dan `@c.us`.
- Nilai `status` yang valid diperluas dari `'pending' | 'sent' | 'failed'` menjadi `'pending' | 'sent' | 'failed' | 'skipped'`.

### 2.2 Cloudflare D1 (`PINTSEND_AUTH_DB` / `pintasend-auth`, via `src/lib/d1.ts`)

Dipilih `PINTSEND_AUTH_DB` (bukan `pintasend-chat`) karena `workers/campaign-dispatch/worker.js` **sudah memiliki binding ini** (`0` binding baru di `wrangler.jsonc`, `0` konflik dengan `workers/chat-sync`).

#### `OutreachActiveGate` (*Sparse Mirror*)
Hanya menyimpan kontak yang sedang memiliki `noResponseCount > 0` **atau** `outreachPausedUntil > now`. Baris dihapus segera ketika kontak merespons, di-reset manual, atau cooldown berakhir saat evaluasi ulang.

```sql
CREATE TABLE IF NOT EXISTS "OutreachActiveGate" (
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "noResponseCount" INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt" TEXT,
  "outreachPausedUntil" TEXT,
  "updatedAt" TEXT NOT NULL,
  PRIMARY KEY ("tenantId", "contactId")
);
CREATE INDEX IF NOT EXISTS "idx_oag_paused"
  ON "OutreachActiveGate" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;
```

### 2.3 Cloudflare KV (`PINTSEND_CACHE`, via `src/lib/cache/kv.ts`)

- **Key:** `outreach:cfg:{tenantId}`
- **Payload:** `{ v: TenantOutreachSettings, ts: number }`
- **TTL:** `86400` detik (24 jam)
- **Invalidasi:** `kvDelete("outreach:cfg:{tenantId}")` saat `PATCH /api/campaigns/outreach-settings`.
- **Fallback:** bila KV miss dan tidak ada baris di Neon, gunakan default `{ enabled: true, maxNoResponse: 2, cooldownDays: 30, minGapHours: 24 }`.

---

## 3. Arsitektur & Alur Data

### 3.1 Modul Bersama: `src/lib/outreachGate.ts` (Pure Logic + Store Helpers)
- `DEFAULT_OUTREACH_SETTINGS = { enabled: true, maxNoResponse: 2, cooldownDays: 30, minGapHours: 24 }`
- `evaluateOutreachSendOutcome(current, settings, now)` (pure, mudah di-unit-test):
  1. Jika `!settings.enabled` → tidak mengubah counter/flag.
  2. Jika `current.outreachPausedUntil && current.outreachPausedUntil <= now` (cooldown sudah lewat) → perlakukan state awal sebagai `noResponseCount = 0`, `outreachPausedUntil = null`, `lastOutreachSentAt = null`, `lastFlagReason = null`.
  3. Jika `current.lastOutreachSentAt` ada **dan** `now - current.lastOutreachSentAt < settings.minGapHours * 3_600_000` → **no-op** (jangan increment `noResponseCount` dan **jangan geser** `lastOutreachSentAt`).
  4. Selain itu → `nextCount = current.noResponseCount + 1`, `nextLastSentAt = now`.
     - Jika `nextCount >= settings.maxNoResponse`: `outreachPausedUntil = now + settings.cooldownDays * 86_400_000`, `lastFlagReason = "${nextCount}x tanpa respons"`.
     - Jika `< settings.maxNoResponse`: `outreachPausedUntil = null`, `lastFlagReason = null`.
- `isContactOutreachPaused(state, settings, now)` (pure): `true` hanya jika `settings.enabled && state?.outreachPausedUntil && new Date(state.outreachPausedUntil) > now`.
- `formatOutreachSkipReason(count, pausedUntil)` (pure): mis. `"Dilewati: 2x tanpa respons hingga 29 Jan 2027"`.
- Store helpers:
  - `getTenantOutreachSettings(tenantId)` (KV → Neon → default; simpan hasil default/DB ke KV)
  - `updateTenantOutreachSettings(tenantId, patch)` (upsert Neon + `kvDelete`)
  - `recordOutreachSentBatch(tenantId, contactIds, settings, now)` (atomic upsert Neon `ContactOutreachState` + mirror batch ke D1 `OutreachActiveGate`)
  - `recordContactResponseIfActive(tenantId, contactId, now)` (cek D1 `OutreachActiveGate` dulu; **0 query Neon** bila tidak ada baris)
  - `resetContactOutreach(tenantId, contactIds)` (reset Neon + delete D1 mirror)
  - `loadPausedContactIds(tenantId, contactIds, now)` (untuk re-check di waktu kirim)

*Catatan worker standalone:* `workers/campaign-dispatch/worker.js` berada di bundle terpisah tanpa alias `@/`, sehingga helper SQL/D1/KV ringkasnya diletakkan di `workers/shared/outreachGate.js` dengan logika identik (pola sama seperti `workers/shared/quota.js` dan `workers/shared/work.js`), diuji parity dengan test.

### 3.2 Jalur Inbound (`src/app/api/webhooks/gateway/route.ts`)
- Pada **pesan masuk reguler (`!Boolean(d.fromMe)`)** setelah `contact` berhasil di-resolve **dan** pada **`event === "poll.vote"`** setelah `contact` berhasil di-resolve:
  - Panggil `recordContactResponseIfActive(device.tenantId, contact.id, new Date()).catch(() => {})`.
  - Langkah 1: `SELECT 1 FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2 LIMIT 1` pada D1 `PINTSEND_AUTH_DB`.
  - Jika tidak ada baris → selesai (**0 query Neon, 0 KV write**).
  - Jika ada baris → `DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2` **dan** conditional `UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, "lastFlagReason" = NULL, "lastContactResponseAt" = $3, "updatedAt" = NOW() WHERE "tenantId" = $1 AND "contactId" = $2 AND ("noResponseCount" > 0 OR "outreachPausedUntil" IS NOT NULL)`.

### 3.3 Jalur Resolve Audiens & Penjadwalan
- **Campaign (`src/lib/campaigns.ts` → `resolveAudience`)**:
  - Baca `settings = await getTenantOutreachSettings(campaign.tenantId)`.
  - Jika `settings.enabled`: kecualikan kontak yang memiliki `EXISTS (SELECT 1 FROM "ContactOutreachState" s WHERE s."tenantId" = c."tenantId" AND s."contactId" = c.id AND s."outreachPausedUntil" > NOW())`.
  - Hitung `skippedByGate` dan kembalikan di payload respons `startCampaign()` (`skippedByGate`) agar UI dapat menampilkan pesan informatif (mis. `"3 kontak dilewati karena belum merespons"`).
- **Polling Terjadwal (`src/lib/polls.ts` → `scheduleGroupPollDispatches`)**:
  - Baca `settings = await getTenantOutreachSettings(tenantId)`.
  - Ambil `SELECT id, "chatId" FROM "Contact"` dengan filter `optedOut = false` dan tag grup.
  - Jika `settings.enabled`: kecualikan kontak dengan `outreachPausedUntil > NOW()`.
  - Simpan `contactId` pada setiap `PollDispatch` yang dibuat.
  - Kembalikan `{ queued, skippedByGate }`.
  - `enqueueAutoResolvePolls()` **tidak** diberi filter gate dan tetap menyimpan `contactId = null`.

### 3.4 Jalur Pengiriman (`workers/campaign-dispatch/worker.js` & `src/lib/polls.ts`)
- **Sebelum kirim tiap batch:**
  - Baca `settings` dari KV `outreach:cfg:{tenantId}` (fallback Neon hanya saat miss).
  - Jika `settings.enabled`: re-check `ContactOutreachState` untuk daftar `contactId` dalam batch.
  - Kontak dengan `outreachPausedUntil > NOW()` tidak dikirim ke Gateway; langsung tandai:
    - Campaign: `CampaignRecipient.status = 'skipped'`, `error = formatOutreachSkipReason(...)`.
    - Polling: `PollDispatch.status = 'skipped'`, `errorMessage = formatOutreachSkipReason(...)`.
- **Setelah kirim sukses (`status = 'sent'`):**
  - Campaign: kumpulkan semua `contactId` yang sukses dalam batch (maks. 4), jalankan 1× `recordOutreachSentBatch` (atomic SQL upsert ke Neon + batch mirror ke D1 `OutreachActiveGate`).
  - Polling: hanya untuk `PollDispatch` yang memiliki `contactId IS NOT NULL` (yaitu poll grup/terjadwal; bukan `autoSendOnResolve` atau ad-hoc Inbox), panggil `recordOutreachSentBatch` di akhir loop batch.
- **Pengiriman gagal (`failed`):** tidak pernah menambah `noResponseCount`.
- **Pembaruan counter `Campaign`:** `finalizeCampaign()` sudah menghitung `skippedCount` dari baris `status = 'skipped'`, jadi otomatis akurat.

---

## 4. API & Kontrol Operator

1. **`GET/PATCH /api/campaigns/outreach-settings`** (auth owner/admin tenant):
   - `GET`: mengembalikan `{ enabled, maxNoResponse, cooldownDays, minGapHours }`.
   - `PATCH`: validasi rentang angka (`enabled: boolean`, `maxNoResponse: 1..10`, `cooldownDays: 1..365`, `minGapHours: 0..168`), upsert Neon `TenantOutreachSettings`, dan hapus KV `outreach:cfg:{tenantId}`.
2. **`GET /api/campaigns/contacts`** (`src/lib/contacts.ts`):
   - Tambah filter query opsional `outreachStatus = "all" | "active" | "warning" | "paused"`:
     - `paused`: `s."outreachPausedUntil" > NOW()`
     - `warning`: `COALESCE(s."outreachPausedUntil", '-infinity') <= NOW() AND COALESCE(s."noResponseCount", 0) > 0`
     - `active`: selain keduanya (termasuk tidak punya baris di `ContactOutreachState`)
   - Sertakan field via `LEFT JOIN "ContactOutreachState" s`: `noResponseCount`, `outreachPausedUntil`, `lastOutreachSentAt`, `lastFlagReason`, `lastContactResponseAt`, dan derive `outreachStatus` (`"active" | "warning" | "paused"`).
3. **`POST /api/campaigns/contacts/[id]/reset-outreach`**:
   - Reset 1 kontak: `UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, "lastFlagReason" = NULL, "updatedAt" = NOW()` + `DELETE FROM "OutreachActiveGate"`.
4. **`POST /api/campaigns/contacts/bulk`**:
   - Tambah action `"reset_outreach"` untuk reset massal kontak terpilih.
5. **UI Dashboard:**
   - `src/components/dashboard/ContactsPanel.tsx`: badge status (`Aktif`, `Menunggu Respons (1/2)`, `Di-skip • Tanpa Respons` dengan tooltip tanggal selesai cooldown), filter dropdown status outreach, tombol **Reset Status Broadcast** (satuan & massal), serta kolom `Status Broadcast` pada export CSV.
   - `src/components/dashboard/CampaignPanel.tsx`: kartu pengaturan ringkas **Aturan Gate Tanpa Respons** (toggle aktif, batas, cooldown hari, jeda minimal jam) dan tampilan alasan skip pada tabel penerima campaign.
   - `src/components/dashboard/PollsPanel.tsx`: tampilkan jumlah kontak yang dilewati gate saat menjadwalkan polling ke tag kontak, serta status `skipped` di rekapan poll.

---

## 5. Penanganan Error & Konsistensi

- **Fail-open D1/KV pada inbound webhook:** jika pembacaan/penghapusan D1 gagal sementara saat pesan masuk atau `poll.vote`, error di-log dan tidak menghalangi penyimpanan pesan ke Inbox maupun auto-reply AI.
- **Fail-open KV saat pengiriman:** jika KV miss/error, baca settings dari Neon; jika Neon juga belum punya baris, gunakan `DEFAULT_OUTREACH_SETTINGS`.
- **Fail-safe mirror D1 saat pengiriman:** bila Neon upsert sukses tetapi mirror D1 gagal, tetap log warning; saat pesan masuk berikutnya dari kontak tersebut, jika sempat tertinggal, operator tetap bisa reset manual.
- **Operasi atomik:** `recordOutreachSentBatch` memakai satu statement `INSERT ... ON CONFLICT ("tenantId", "contactId") DO UPDATE` dengan kondisi SQL `CASE WHEN ...` untuk `cooldown` expiry dan `minGapHours` agar aman dari eksekusi paralel.
- **Migrasi:**
  - `prisma/migrations/2026-12-30-outreach-no-response-gate.sql` (Neon)
  - `prisma/d1-migrations/2026-12-30-outreach-active-gate.sql` (D1 `PINTSEND_AUTH_DB`)

---

## 6. Strategi Pengujian

1. **`src/lib/outreachGate.test.ts`** (unit test pure logic & store helpers):
   - Pengiriman ke-1 pada kontak baru → `noResponseCount = 1`, belum di-pause.
   - Pengiriman ke-2 dalam `< 24 jam` → **tidak** menaikkan hitungan dan **tidak** menggeser `lastOutreachSentAt`.
   - Pengiriman ke-2 setelah `>= 24 jam` tanpa respons → `noResponseCount = 2`, `outreachPausedUntil = now + 30 hari`, `lastFlagReason = "2x tanpa respons"`.
   - Cooldown lewat (`outreachPausedUntil <= now`) → auto-recovery (`count = 0` → `1` pada pengiriman berikutnya).
   - `recordContactResponseIfActive` mengembalikan `false` tanpa query Neon saat D1 kosong, dan me-reset D1 + Neon saat D1 berisi baris.
   - `enabled = false` melewati evaluasi & blokir.
   - `failed` send tidak menaikkan hitungan.
2. **`workers/shared/outreachGate.test.js`**: parity test untuk helper JavaScript worker standalone.
3. **`src/lib/campaigns.test.ts` & `src/lib/polls.test.ts`**: verifikasi filter `skippedByGate` saat start/schedule, re-check waktu kirim, serta pengecualian `autoSendOnResolve`.
4. **Verifikasi akhir implementasi:** `npx tsc --noEmit`, `vitest`, dan uji migrasi D1/Neon sebelum deploy.
