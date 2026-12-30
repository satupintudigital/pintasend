# Campus Pro Readiness, 3/6/12-Month Billing, AI Wallet, BYOK & OCR Overage Implementation Plan

> **For agentic workers:** Executing inline in disciplined task order with fresh verification after each phase (no commits over the user's dirty working tree).

**Goal:** Make PintaSend's Pro Campus package (`Mocha Plus` — Rp 1.499.000/bln) production-ready for immediate 3/6/12-month upfront sales (specifically 12 months = Rp 14.990.000), closing all audited bugs, syncing catalog/stackable add-ons, shipping `aiWeight`, AI Wallet 1:1 (−35%), BYOK (Rp 249.000/bln), OCR overage billing, and getting `tsc`, `vitest`, `guard:sql`, and `build` to green.

**Architecture:** 4 sequential phases matching spec `docs/superpowers/specs/2026-12-29-campus-pro-readiness-and-billing-design.md`: (A) Bug fixes, test health, OpenAPI coverage, proposal HTML fix; (B) SQL migrations (Neon + D1), Prisma schema, `seed.ts`, `Plan` feature flags, and `TenantAddon.quantity` stacking; (C) Pure `billingTerms.ts`, multi-month `Order`/`Invoice`/`planPeriodEnd`, Tripay VA guard > Rp 10M, and Checkout/Langganan/Platform UI; (D) `aiWeight`, atomic `TenantAiWallet` + `AiWalletLedger`, AES-256-GCM `TenantByokConfig` + `/api/bot/byok`, OCR overage debit/refund, and `/ai-usage` / `/bot` UI.

**Tech Stack:** Next.js 16 (App Router) + OpenNext Cloudflare Workers, Neon PostgreSQL, Cloudflare D1 (`pintasend-chat` / `pintasend-auth`), Cloudflare KV, Prisma schema, Web Crypto AES-256-GCM, Vitest.

## Global Constraints
- Campus plans waive activation fee (`waiveActivationFee = true`) and bundle `remove_watermark`, `campaign`, `ai_chat_assistant` via `Plan` flags.
- Term discounts: `3` mo = pay `3` (bonus `0`); `6` mo = pay `5` (bonus `1`); `12` mo = pay `10` (bonus `2`, ~17% off). Campus plans disallow `termMonths = 1`.
- Tripay amount `> 10_000_000` rejects non-VA channels (`QRIS2`, `DANA`, `OVO`, `SHOPEEPAY`, `ALFAMART`) server-side and auto-selects VA in UI.
- AI Wallet is 1:1 Rupiah (`Rp 99.000 = saldo Rp 99.000`), prepaid discount `−35%` (`Math.round(costIdr * 0.65)`).
- OCR overage debits AI Wallet atomically (`basic: Rp 250`, `standard: Rp 1000`, `smart: Rp 500`); insufficient balance hard-blocks (`quota_exceeded`); non-retryable failure refunds atomically.
- BYOK supports `google | openai | anthropic | deepseek | groq | custom` encrypted with AES-256-GCM (`src/lib/storage/crypto.ts`), zero silent fallback to platform API key on error.
- Never run `prisma/seed.ts` in production; keep `NODE_ENV` guard intact.

---

### Phase A: Bug Fixes, Proposal Template & Test Health
- **Task A1:** Fix `workers/campaign-dispatch/worker.js` `remove_watermark` query to check `Plan.includesWatermarkRemoval` OR `TenantAddon` with `activeUntil IS NULL OR activeUntil > now()`.
- **Task A2:** Update `src/lib/addonKeys.ts` (`campaign`, `byok` in `ADDON_KEYS`, `AI_WALLET_PREPAID_DISCOUNT = 0.35`, `OCR_OVERAGE_PRICE_IDR`, `AI_WALLET_MIN_TOPUP_IDR = 50000`, `BYOK_ADDON_KEY`).
- **Task A3:** Fix `src/lib/ai/spendCap.ts` `bumpMonthlyAiSpendCache` cold-start write and add `checkTenantSpendCap` in `src/lib/ocr/pipeline.ts`.
- **Task A4:** Fix `docs/pricing/2026-12-29-pintasend-campus-proposal-template.html` Page 5 WhatsApp requirements contradiction, OCR Standard deterministic overage copy (`Rp 1.000/gambar`), and signer hint.
- **Task A5:** Add `POST /v1/hooks/{token}` to OpenAPI spec (`src/lib/openapi/`), fix `workers/sql-schema.test.ts` `[42P05]` pooler prepared statement collision, investigate `GET /api/platform/orders/export` 500, and sync the remaining stale test mocks (`modelRouter.test.ts`, `demoPersonaSwitch.test.ts`, `conversationStore.test.ts`, `inbox-routes.test.ts`, `webhooks/gateway/route.test.ts`).

### Phase B: Schema, Migrations, Campus Catalog & Add-on Stacking
- **Task B1:** Create `prisma/migrations/2026-12-29-campus-pro-billing.sql` and D1 migration `prisma/d1-migrations/2026-12-29-ai-usage-wallet-weight.sql`; update `prisma/schema.prisma`, `prisma/d1-chat-schema.sql`, and `prisma/seed.ts` (Kampus Starter Rp 999rb, Kampus Pro/Mocha Plus Rp 1.499rb, add-on prices, `byok` Rp 249rb).
- **Task B2:** Update `src/lib/tenantConfig.ts`, `src/lib/quota.ts`, `src/lib/storage.ts`, `src/lib/platform.ts`, and `src/lib/catalog.ts` to combine `Plan` flags OR active `TenantAddon` and sum `TenantAddon.quantity`.

### Phase C: 3 / 6 / 12-Month Payment Engine & UI
- **Task C1:** Create pure `src/lib/billingTerms.ts` (+ `billingTerms.test.ts`) for `1/3/6/12` terms, WIB period-end math, and Tripay VA-only rule (`> 10_000_000`).
- **Task C2:** Extend `src/lib/billing.ts`, `src/lib/billingRenewal.ts`, `src/app/api/billing/orders/route.ts`, `src/app/api/billing/my/route.ts`, and `src/app/api/public/catalog/route.ts` for multi-month orders, `waiveActivationFee`, multi-month `Invoice`, `ai_wallet_topup`, and `TenantAddon.quantity` stacking.
- **Task C3:** Update `src/app/checkout/page.tsx`, `src/components/dashboard/SubscriptionDashboard.tsx`, `src/components/dashboard/BillingInvoicesPanel.tsx`, and `src/components/platform/OrdersTable.tsx` for term selection, savings badge, VA auto-filtering > Rp 10M, and AI Wallet top-up.

### Phase D: `aiWeight`, AI Wallet 1:1 (−35%), BYOK & OCR Overage
- **Task D1:** Add `aiWeight` to `src/lib/ai/modelAliases.ts`, `weight` + `walletChargedIdr` to `recordAiUsage` (`src/lib/ai/gemini.ts`), and weighted quota counting in `src/lib/quota.ts`.
- **Task D2:** Create `src/lib/ai/wallet.ts` (+ `wallet.test.ts`) for atomic `creditAiWallet`, `debitAiWallet`, `refundAiWallet`, `getAiWalletBalance`, and `listAiWalletLedger`; add `GET /api/billing/wallet`.
- **Task D3:** Create `src/lib/ai/byok.ts` (+ `byok.test.ts`) using `encryptStorageSecret`/`decryptStorageSecret` + `/api/bot/byok` (`GET/PUT/DELETE`) & `/api/bot/byok/test` (`POST`); wire tenant BYOK override into `src/lib/ai/modelRouter.ts` (zero silent fallback to platform key).
- **Task D4:** Wire AI Wallet (−35%) fallback in `src/lib/ai/autoResponder.ts` and atomic OCR overage debit/refund in `src/lib/ocr/gate.ts` & `src/lib/ocr/pipeline.ts`; update `/api/bot/ai-models` & `/ai-usage` / `/bot` UI to show `aiWeight`, AI Wallet balance, and BYOK config.

### Phase E: Final Verification
- Run `npx tsc --noEmit`, `npm test`, `npm run guard:sql`, and `npm run build` and verify all exit 0 with 0 failures.
