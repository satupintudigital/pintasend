# PintaSend — WhatsApp API Gateway untuk Bisnis

Dashboard + API gateway WhatsApp multi-tenant berbasis **Gateway**. Produk mandiri Satu Pintu Digital (brand: **PintaSend**), sekaligus addon integrasi NalaNiaga.

- **Produksi:** https://pintasend.satupintudigital.co.id
- **Workers dev fallback:** https://pintasend.xolution.workers.dev
- **Spec & plan:** `NalaNiaga/docs/superpowers/specs/2026-08-17-wa-gateway-saas-design.md` · `NalaNiaga/docs/superpowers/plans/2026-08-17-pintasend-fase-0-1.md`
- **Spec & plan (Fase 4 — integrasi NalaNiaga):** `NalaNiaga/docs/superpowers/specs/2026-08-18-pintasend-gateway-sso-design.md` · `NalaNiaga/docs/superpowers/plans/2026-08-18-pintasend-gateway-sso.md`
- **Deploy Gateway (v0.22.0):** [`docs/gateway-deploy.md`](docs/gateway-deploy.md)
- **Kontrak helper HTTP JSON terpusat (app & worker):** [`docs/http-helpers.md`](docs/http-helpers.md)

## Arsitektur (aktual)

```
Browser ──► Cloudflare Workers (OpenNext Next.js 16)  ──► Neon Postgres (@neondatabase/serverless)
                │  pintasend.satupintudigital.co.id            (raw SQL, WebSocket 443)
                ▼
        Gateway via Cloudflare Tunnel  https://owa.nalaniaga.id  (VPS :2785)
```

- **Runtime DB:** raw SQL via `@neondatabase/serverless` (`src/lib/db.ts`). Prisma **tidak** berjalan di Worker (bundle > 3 MiB free tier). Prisma dipakai hanya untuk schema → generate DDL.
- **ID:** UUID v7 dibangkitkan aplikasi (`src/lib/uuidv7.ts`; script Node memakai `prisma/uuidv7.mjs`) — `@default(uuid(7))` Prisma tidak diterapkan oleh raw SQL. Neon (PostgreSQL 18) punya default `uuidv7()` di semua kolom `id` (`prisma/migrations/2026-12-22-uuidv7-defaults.sql`); D1 memakai ID dari aplikasi. Migrasi data lama v4→v7: `prisma/migrate-uuidv4-to-v7.mjs`.
- **Gateway (v0.22.0):** hanya dicapai via hostname tunnel (`owa.nalaniaga.id`) — Worker memblokir fetch IP mentah (error 1003), dan port `2785` di VPS terikat `127.0.0.1` + tertutup firewall sehingga tidak bisa diakses via IP mentah. Detail deploy, upgrade, dan modifikasi compose lokal: [`docs/gateway-deploy.md`](docs/gateway-deploy.md).
- **Isolasi tenant:** semua query device di-scope `tenantId`; admin key Gateway internal-only.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript 5 · Tailwind CSS 4 · Auth.js v5 (credentials, JWT) · bcryptjs · Vitest · `@opennextjs/cloudflare` + wrangler.

## Setup lokal

```bash
npm install
cp .env.example .env   # isi DATABASE_URL, AUTH_SECRET, GATEWAY_*
npm run db:seed        # seed demo: owner@pintasend.test / admin123
npm run dev            # http://localhost:3000
```

## Script

| Script | Fungsi |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Unit test (vitest) — termasuk guard SQL worker vs schema Neon (lihat di bawah) |
| `npm run lint` | ESLint |
| `npm run db:seed` | Seed demo ke Neon |
| `npm run deploy` | Build + deploy ke Cloudflare Workers (OpenNext) |
| `npm run guard:sql` | Validasi SQL worker terhadap schema Neon |
| `npm run deploy:worker -- <nama>` | Guard SQL lalu `wrangler deploy` worker |
| `npm run cf-typegen` | Generate `cloudflare-env.d.ts` |

### Guard SQL worker

`workers/sql-schema.test.ts` memindai semua statement SQL di `workers/**/*.js` lalu
me-`PREPARE`-kannya ke Neon. `PREPARE` hanya parse + analyze, jadi sintaks salah,
tabel hilang, atau kolom tidak ada (mis. identifier camelCase yang lupa dikutip)
gagal sebelum worker di-deploy — tanpa membaca/menulis satu baris pun. Test memakai
`DATABASE_URL` dari env atau `.env`, dan otomatis di-skip bila tidak tersedia.

Deploy lokal lewat `npm run deploy:worker -- <nama>` menjalankan guard ini lebih dulu.
Scan yang sama juga menjadi **gate di CI** ([`.github/workflows/workers.yml`](.github/workflows/workers.yml)):

| Job | Kapan jalan | Fungsi |
|---|---|---|
| `guard-sql` | PR / push ke `main` yang menyentuh `workers/**`, `scripts/deploy-worker.mjs`, lockfile, atau workflow ini | `npm ci` lalu `npm run guard:sql` |
| `deploy-worker` | `workflow_dispatch` (input nama worker), **wajib lolos `guard-sql`** | `npm run deploy:worker -- <nama>` + validasi versi aktif |

Di CI guard **tidak boleh** ter-skip: bila secret database kosong, job `guard-sql`
gagal dengan pesan jelas (berbeda dari lokal yang melewati test). Secret yang perlu
diset di repo: `CI_DATABASE_URL` (disarankan role read-only khusus CI; fallback
`DATABASE_URL`), `CLOUDFLARE_API_TOKEN` (Workers Scripts:Edit) dan
`CLOUDFLARE_ACCOUNT_ID` untuk job deploy. PR dari fork tanpa akses secret akan
menampilkan job merah — itu disengaja, bukan bug.

## API publik (v1)

| Endpoint | Fungsi |
|---|---|
| `POST /v1/messages` | Kirim teks/media — dukung `mentions` (@ di grup) & `replyTo` (balasan) |
| `POST /v1/messages/location` | Kirim pesan lokasi (koordinat + deskripsi) |
| `POST /v1/messages/contact` | Kirim kartu kontak (nama + nomor) |
| `POST /v1/messages/poll` | Kirim poll WhatsApp (2–12 pilihan) |
| `POST /v1/messages/react` | Beri / hapus reaksi emoji pada pesan |
| `POST /v1/messages/send-bulk` | Broadcast ke banyak penerima (async, kuota per penerima) |
| `GET /v1/messages/batch/:batchId` | Status batch broadcast (progress & hasil) |
| `GET /v1/messages/:chatId/history` | Baca riwayat chat langsung dari WhatsApp |
| `POST /v1/messages/send-template` | Kirim template tersimpan dengan `vars` |
| `POST`/`DELETE /v1/contacts/:number/block` | Blokir / buka blokir kontak |
| `POST /v1/chats/read` | Tandai chat/pesan dibaca |
| `GET /v1/contacts/check/:number` | Cek nomor terdaftar WhatsApp |
| `GET /v1/groups` | Daftar grup device |
| `GET`/`POST /v1/contacts` | Kontak audiens campaign — daftar / upsert tunggal / impor CSV |
| `PATCH`/`DELETE /v1/contacts/:id` | Sunting / hapus kontak audiens |
| `GET`/`POST /v1/campaigns` | Daftar & buat draft campaign blast (modul Campaign) |
| `GET /v1/campaigns/:id` | Detail campaign + progress per penerima |
| `POST /v1/campaigns/:id/start\|pause\|resume\|cancel` | Transisi status campaign |

Referensi lengkap: `src/app/docs/api/page.tsx` (halaman `/docs/api`).

## Dashboard & peran (tenant + platform)

PintaSend punya dua area dashboard dengan hierarki peran terpusat (`src/lib/abac.ts`):

| Peran | Area tenant (`/dashboard`) | Area platform (`/platform`) |
|---|---|---|
| `member` | Pesan, device, kontak, campaign | — |
| `tenant_admin` | + Kelola member tenant, API key, webhook | — |
| `owner` | Akses penuh tenant (satu owner per tenant) | — |
| `platform_admin` | — | Tenant & plan, addon, audit log, broadcast, invoice, global settings, metrics |

Fitur platform (Task 6–13):

- **Member management** — undang/list/ganti-role/reset-password/hapus user tenant di `/dashboard/members` (owner & tenant_admin, scoped ke tenant sendiri).

### Kredensial Demo

| Akun | Email | Password | Role |
|------|-------|----------|------|
| Superadmin (Platform) | `platform@pintasend.test` | `admin123` | `platform_admin` |
| Owner Demo Tenant | `owner@pintasend.test` | `admin123` | `owner` |
| Demo User | `demo@pintasend.test` | `demo123` | `member` |
- **Audit log** — jejak aksi admin lintas-tenant (`/platform/audit`, filter + export CSV); 13 titik mutasi ter-instrumentasi (`recordAudit` never-throw).
- **Global settings** — `/platform/settings`: nama platform, footnote watermark iklan, kebijakan default (diprioritaskan env → setting DB → default).
- **Broadcast** — `/platform/broadcasts`: pengumuman platform ke nomor pemilik perangkat (status ready); worker `workers/platform-broadcast` (HTTP on-demand); watermark tenant tetap dihormati.
- **Invoice** — `/platform/invoices`: registri tagihan bulanan (WIB) per tenant ber-plan; generate idempoten, void/mark-paid, export CSV. *Registri simulasi — belum integrasi payment gateway.*

## Modul Campaign (WA Blast)

Blast massal ratusan–ribuan penerima, digate `TenantAddon` key `campaign`:

- **Kontak audiens** — tabel `Contact` per tenant (chatId unik, tag JSON, opt-out); impor CSV di `/dashboard/kontak`.
- **Campaign** — template `{{nama}}/{{nomor}}/{{tanggal}}`, media opsional (URL publik), filter audiens by tag, jadwal, jeda acak antar pesan; UI di `/dashboard/campaign`.
- **Dispatcher** — `workers/campaign-dispatch` (cron tiap menit, hanya jalan bila sinyal KV ada): claim batch pending → kirim via Gateway berjeda acak → cap harian per device → auto-pause saat device restriction/kuota habis → finalisasi + event webhook `campaign.completed` (via outbox `WebhookDelivery`).
- **Skema & migrasi:** `prisma/migrations/2026-08-21-campaign.sql` (apply: `node prisma/apply-migration.mjs prisma/migrations/2026-08-21-campaign.sql`).

## Self-serve billing (registrasi publik + pembayaran)

Alur jual paket tanpa intervensi admin platform (`2026-09-04-self-serve-billing.sql`):

- **Registrasi publik** — `/register` membuat tenant baru (status `pending`, `activatedAt` NULL) + user owner + saldo `TenantBalance`; gate login/API key menolak tenant pending hingga order pertama lunas.
- **Katalog dinamis** — `GET /api/public/catalog` (publik, tanpa auth) membaca `Plan` (kind `subscription`/`prepaid`) + `Addon` dari `PlatformSetting`; halaman landing Pricing render dinamis dari sini.
- **Order & checkout** — `POST /api/billing/orders` membuat order (aktivasi bulanan Latte/Mocha, top-up Espresso = aktivasi prepaid, addon); `GET /api/billing/my` = status langganan tenant; `GET /api/billing/orders/:id` polling pembayaran; halaman `/checkout` menampilkan kode bayar + polling otomatis.
- **Top-up pertama = aktivasi Espresso** — order top-up prepaid membawa `planId`; saat lunas, tenant diaktifkan (`activatedAt`) + plan prepaid di-assign.
- **Payment gateway Tripay** — `src/lib/providers/tripay.ts` + callback `POST /api/billing/tripay/callback` (HMAC + idempoten); sandbox: `TRIPAY_MODE=sandbox`.
- **Renewal bulanan lazy** — `billingRenewal.ts` memperpanjang periode (`planPeriodEnd`) saat periode habis; `POST /api/billing/sync` memicu sinkronisasi; renewal di-fan-out ke D1 (`syncTenantD1`).
- **Saldo prepaid (Espresso)** — `TenantBalance` + `CreditLedger`; setiap kirim pesan memotong saldo (idempoten per refId, batch dipotong per batch); saldo 0 → kirim ditolak 402/`insufficient_credit`.
- **Addon berbayar** — `TenantAddon.activeUntil` meng-expire `random_delay`/`remove_watermark` otomatis di config tenant.
- **UI** — `/register`, `/checkout`, `/dashboard/langganan` (langganan & saldo tenant), `/platform/orders` + `/platform/plans` (kelola order & katalog platform).

### Tripay env

`TRIPAY_MODE` (`sandbox`|`production`), `TRIPAY_API_KEY`, `TRIPAY_PRIVATE_KEY`, `TRIPAY_MERCHANT_CODE` — lihat `.env.example` seksi `🔗 TRIPAY`. Callback URL didaftarkan di dashboard Tripay → `POST /api/billing/tripay/callback`. Di production, set sebagai secret Worker bila route dijalankan di Worker.

## Integrasi NalaNiaga (Fase 4 — gateway SSO)

NalaNiaga memakai PintaSend sebagai gateway WhatsApp tanpa konfigurasi manual:

- **SSO wizard** — NalaNiaga menerbitkan JWT HS256 (secret bersama `NALANIAGA_SSO_SECRET`) → pemilik toko diarahkan ke `pintasend.satupintudigital.co.id/connect?token=` → scan QR → selesai otomatis via callback `POST /api/webhooks/pintasend/callback` (API key + webhook secret toko dikirim balik, header `X-PintaSend-Signature`)
- **Tenant auto-provision** — `findOrCreateTenantByNalaniaga` menautkan toko NalaNiaga (`nalaniagaStoreId`) ke tenant PintaSend (tanpa tabel baru)
- **Webhook inbound dual-format** — NalaNiaga menerima event PintaSend (`x-pintasend-signature`) di endpoint webhook yang sama dengan jalur Gateway lama

## Skema DB & migrasi

`prisma/schema.prisma` = source of truth. DDL diterapkan ke Neon via:

```bash
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/pintasend-schema.sql
node prisma/apply-schema.mjs   # menerapkan SQL ke DATABASE_URL
```

**Status pesan masuk.** Event inbound dari gateway tidak membawa ack pengiriman, jadi webhook mencatatnya sebagai `status = 'received'`; balasan bot auto-reply dicatat sebagai pesan keluar (`direction = 'outgoing'`, lengkap dengan `messageId` dari gateway) agar ikut tampil di riwayat. Baris lama tanpa status dinormalkan oleh `prisma/migrations/2026-11-22-backfill-received-status.sql` (idempoten: `NULL`/kosong/`unknown` → `received`), dan migrasi itu **sudah diterapkan ke Neon production pada 2026-11-28**: 21 baris `incoming` berubah sehingga tidak ada lagi baris masuk tanpa status. Panel riwayat tetap memetakan baris lama tanpa status sebagai "Diterima" sebagai jaring pengaman.

Migrasi incremental diterapkan dengan `node prisma/apply-migration.mjs prisma/migrations/<file>.sql`.

## Env & secret

`.env` (lokal) dan `wrangler secret put` (Worker): `DATABASE_URL`, `AUTH_SECRET`, `GATEWAY_BASE_URL` (`https://owa.nalaniaga.id`), `GATEWAY_ADMIN_KEY`, `RESEND_API_KEY` + `EMAIL_FROM` (email via Resend, sender `PintaSend <noreply@pintasend.satupintudigital.co.id>`), plus `TRIPAY_MODE`/`TRIPAY_API_KEY`/`TRIPAY_PRIVATE_KEY`/`TRIPAY_MERCHANT_CODE` (self-serve billing) — lihat `.env.example`.

## Sinkronisasi template NalaNiaga → PintaSend → Gateway

NalaNiaga adalah sumber canonical template. Publish dari dashboard NalaNiaga menyimpan perubahan secara lokal, memasukkannya ke outbox, lalu mengirim snapshot bertanda HMAC ke endpoint internal PintaSend. PintaSend mem-fan-out satu job per device dan worker `template-sync-pintasend` membuat template Gateway immutable (`nala_<event>_v<version>`) menggunakan operasi list/create saja.

- Endpoint internal: `POST /internal/nalaniaga/template-sync` (HMAC timestamp + nonce; bukan API tenant).
- Worker: `workers/template-sync` dipanggil via HTTP on-demand; offline device di-retry dengan backoff dan tidak menghentikan device lain. Tidak ada cron agar Neon dapat scale-to-zero.
- Pengiriman memakai nama canonical; PintaSend menyelesaikan binding physical secara internal dan menerapkan watermark tepat satu kali.
- Set secret route PintaSend pada deployment app: `PINTSEND_TEMPLATE_SYNC_SECRET`.
- Set secret worker: `DATABASE_URL`, `GATEWAY_ADMIN_KEY`, `TEMPLATE_SYNC_TOKEN`; URL Gateway non-rahasia berada di `workers/template-sync/wrangler.jsonc`.
- Deploy worker secara terpisah: `npm run deploy:worker -- template-sync` (guard SQL otomatis jalan lebih dulu).

Jangan mengisi secret template sync di `NEXT_PUBLIC_*`, dan jangan menjalankan worker memakai database/schema yang berbeda dari PintaSend app.

## Kebijakan Neon scale-to-zero

Neon hanya boleh dibangunkan saat ada pekerjaan. Worker ber-Neon memakai **sinyal KV** (`work:*` di `PINTSEND_CACHE`, lihat `workers/shared/work.js` + `src/lib/workSignal.ts`) sehingga cron bisa berjalan tanpa menahan Neon tetap hidup:

| Worker | Cron | Guard sebelum Neon |
|---|---|---|
| `campaign-dispatch` | `* * * * *` | `work:campaign-dispatch` berisi waktu bangun (sekarang untuk campaign jalan, `scheduledAt` untuk campaign terjadwal, tengah malam WIB saat cap harian tercapai). Sinyal ditulis saat campaign start/resume; dihapus worker saat tidak ada campaign running/scheduled. |
| `webhook-delivery` | `* * * * *` | `work:webhook-delivery` berisi `nextAttemptAt` retry berikutnya. Ditulis saat attempt pertama gagal dan oleh campaign worker saat `campaign.completed` masuk outbox; dihapus saat outbox kosong. |
| `message-retention` | `0 20 1 * *` (tgl 1, 03:00 WIB) | Tanpa guard — retensi memang berkala; 1 bangun Neon/bulan. |
| `template-sync` | — | Tetap HTTP on-demand (tanpa cron). |

Tanpa sinyal, cron hanya membaca KV (±1 operasi) dan keluar — tidak ada koneksi Neon. Sinyal ber-TTL (waktu bangun + 1 jam) agar sinyal basi tidak membangunkan Neon selamanya. Endpoint HTTP `POST ?token=...` tetap tersedia untuk operasi manual/testing.

Deploy worker setelah mengubah `workers/<nama>/worker.js` atau `wrangler.jsonc`: `npm run deploy:worker -- <nama>` (beberapa nama sekaligus boleh). Guard SQL dijalankan otomatis dan deploy dibatalkan bila ada statement yang tidak cocok dengan schema; setelah deploy script memastikan versi yang melayani 100% traffic adalah versi yang baru di-upload. `--skip-guard` hanya untuk keadaan darurat (mis. Neon tidak terjangkau). Dari GitHub, deploy dijalankan lewat workflow **Workers** (Actions → Workers → Run workflow, isi nama worker); job deploy tersebut hanya berjalan setelah `guard-sql` lolos. Campaign yang di-pause karena device offline/restriction tetap perlu di-resume (start ulang) — worker tidak mengklaim campaign berstatus `paused`.

Secret yang wajib ada di tiap worker (tanpa ini cron berhenti dan sinyalnya dihapus, bukan retry berulang):

- `campaign-dispatch`: `DATABASE_URL`, `GATEWAY_BASE_URL`, `GATEWAY_ADMIN_KEY`, `DISPATCH_TOKEN`.
- `webhook-delivery`: `DATABASE_URL`, `DELIVERY_TOKEN`.
- `message-retention`: `DATABASE_URL`, `RETENTION_TOKEN`.

Perintah: `npx wrangler secret put DATABASE_URL --config workers/<nama>/wrangler.jsonc` (ulangi per nama secret).

### Status worker di dashboard

`/platform/workers` (khusus `platform_admin`) mengaudit ketujuh worker: probe endpoint (401/405 = hidup, 404 = belum ter-deploy, 5xx = rusak), daftar secret wajib, binding, dan cron. Secret & cron dibaca dari Cloudflare API bila secret worker `CLOUDFLARE_API_TOKEN` tersedia (izin **Workers Scripts:Read**); tanpa itu halaman tetap memprobe endpoint dan menandai secret sebagai "belum terverifikasi". Account ID bisa dioverride lewat `CLOUDFLARE_ACCOUNT_ID` (default akun satupintudigital).

## Email (Resend)

Email transaksional via Resend: `src/lib/email.ts` (`sendEmail`, `sendWelcomeEmail`) + `POST /api/email`. Setup lengkap — akun, API key, verifikasi domain di Resend, records DNS Cloudflare, dan DMARC — ada di [`docs/resend-setup.md`](docs/resend-setup.md).
