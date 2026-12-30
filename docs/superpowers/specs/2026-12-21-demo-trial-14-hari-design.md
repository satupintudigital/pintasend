# Demo Gratis 14 Hari — Desain Implementasi

## Tujuan
User baru bisa mendaftar demo gratis 14 hari dan langsung aktif, dengan limit:
10 Knowledge Base, 2 device WhatsApp, 1 user, 1 livechat widget, tanpa batas chat
bulanan, 50 kontak, 100 MAU, 1 campaign/bulan (maks 50 penerima), storage 100 MB,
maks. 50 balasan AI/hari (saat tercapai beralih ke bot auto-reply biasa/keyword).

## Skema
- `Plan.maxAiRepliesPerDay` (INTEGER, nullable). Bila terisi, kuota balasan AI
  dihitung per hari WIB, bukan per bulan. Paket Demo memakai `maxAiRepliesPerDay=50`,
  `maxAiRepliesPerMonth=NULL`, dan `maxMessagesPerMonth=NULL` (tanpa batas chat
  bulanan). Saat limit harian AI tercapai, auto-reply beralih ke bot auto-reply
  biasa (keyword `BotRule` / menu fallback non-LLM).
- `Tenant.trialEndsAt` (TIMESTAMPTZ di Neon, TEXT di D1 `pintasend-auth`).
- Baris `Plan` "Demo 14 Hari" (`id 00000000-0000-7000-8000-000000000104`,
  `isPublic=false`, `priceMonthly=0`, `kind='subscription'`, `maxDevices=2`,
  `maxUsers=1`, `maxMonthlyActiveUsers=100`, `maxContacts=50`,
  `maxMessagesPerMonth=NULL`, `maxAiRepliesPerDay=50`,
  `maxAiRepliesPerMonth=NULL`).
- Migrasi: `prisma/migrations/2026-12-21-demo-trial.sql`,
  `prisma/migrations/2026-12-23-demo-trial-limits.sql`,
  `prisma/migrations/2026-12-26-demo-trial-remove-monthly-cap.sql` (Neon),
  `prisma/d1-migrations/2026-12-21-tenant-trial-ends-at.sql` (D1).

## Alur
- Landing (Hero) CTA ke `/register?mode=demo`; halaman `/register` punya tab
  "Paket Berbayar" / "Coba Demo Gratis 14 Hari".
- `POST /api/auth/register` dengan `demo: true` memanggil
  `registerTenantOwner(input, { demo: true })`: `planId` Demo, `activatedAt=now`,
  `trialEndsAt=now+14 hari`, clone D1 berisi `trialEndsAt`, lalu redirect `/home`.
- Saat trial lewat: `getTenantActivation` mengisi `trialEndsAt`/`trialExpired`;
  `assertTenantCanOperate` mengembalikan kode `TENANT_TRIAL_EXPIRED`.
  Operasi device/kirim pesan/AI otomatis diblokir; menu operasional disembunyikan
  seperti tenant pending; banner di layout dan menu Langganan mengarahkan upgrade.
- Upgrade paket berbayar mengosongkan `trialEndsAt` (subscription maupun top-up
  Espresso dari plan Demo).

## Info di landing
- Bagian Harga (`Pricing.tsx`): kotak "Demo Gratis 14 Hari" berisi batas demo, tanpa kartu kredit, data tetap tersimpan, dan tombol `/register?mode=demo`.
- CTA bawah (`CtaSection.tsx`): tautan "Mulai demo gratis 14 hari".
- Footer (`Footer.tsx`): tautan "Demo Gratis 14 Hari" di kolom Produk.

## Tes
`quota.test.ts`, `quotaCounter.test.ts`, `tenantGate.test.ts`, `register.test.ts`,
`api/auth/register/route.test.ts`, `tenantStore.test.ts`, `billing.test.ts`,
`autoResponder.test.ts`.
