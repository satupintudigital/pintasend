# Multi-Provider LLM Routing, Real Cost, FX Buffer 5% (`api.co.id`) & Profit Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace hardcoded `GEMINI_MODEL` selection with DB-driven multi-provider LLM routing (`google`, `openai`, `anthropic`, `deepseek`, `groq`, `custom`), integrate daily cached real USD→IDR FX rates from `api.co.id` with configurable 5% buffer, and track/display real vendor cost, sell revenue, and profit breakdown across superadmin UI and `AiUsageLog`.

**Architecture:** Clean, decoupled AI modules under `src/lib/ai/`: pure profit math (`pricingCalc.ts`), daily FX cache/fetcher (`fxRate.ts`), provider adapters + registry (`providers/*`), DB-backed routing + fallback (`modelRouter.ts`), thin backward-compatible wrapper (`gemini.ts`). Superadmin `/platform/llm-models` splits new sections into focused client components (`LlmFeatureRoutesCard.tsx`, `LlmProfitReportCard.tsx`). All DB updates work with Neon HTTP driver (`query`/`queryOne`) and D1 (`pintasend-chat`).

**Tech Stack:** Next.js App Router (OpenNext on Cloudflare Workers), TypeScript, Vitest, Neon Postgres (HTTP serverless), Cloudflare D1, Cloudflare KV (`PINTSEND_CACHE`), Tailwind CSS, Phosphor Icons.

## Global Constraints

- **No hardcoded model names or `GEMINI_MODEL` env lookup** in runtime execution (`src/lib/ai/gemini.ts`, `src/lib/ai/modelRouter.ts`). If zero active models exist in `LlmModelMapping`, return `{ ok: false, statusCode: 503, error: "Belum ada model LLM aktif yang dikonfigurasi pada platform." }`.
- **API keys live strictly in Cloudflare Secrets / env** (`GEMINI_API_KEY`, `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY`, `API_CO_ID_KEY`, or validated `apiKeyEnv` matching `^[A-Z][A-Z0-9_]{1,63}$`). Never store or return raw secret values in DB or API responses.
- **Whitelabel isolation:** Tenant-facing endpoints (`/api/bot/ai-usage`, `/api/bot/ai-config/generate-prompt`, `/api/campaigns/generate`, `/api/inbox/canned-responses/generate`) MUST NEVER expose real model names, provider names, `realCost*`, `profitIdr`, `fxBaseRate`, `fxSellRate`, or `pricingSnapshotJson`.
- **Max 1× `api.co.id` FX fetch per WIB calendar day** (unless superadmin explicitly clicks "Refresh Kurs Sekarang" with `forceRefresh: true`).
- **Dual storage:** `AiUsageLog` migrations and writes apply to both Neon Postgres and D1 `pintasend-chat`.
- **Authoritative profit math:** `profitIdr = sellCostIdr - realCostIdr`.
- **Build constraint:** Always pass `NEXT_PUBLIC_REALTIME_WS_URL="wss://ws.pintasend.id"` when building `wavio/`.

---

## File Structure

- Create: `prisma/migrations/2026-12-27-llm-multi-provider-and-profit.sql`
- Create: `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql`
- Modify: `prisma/schema.prisma`
- Create: `src/lib/ai/pricingCalc.ts` + `src/lib/ai/pricingCalc.test.ts`
- Create: `src/lib/ai/fxRate.ts` + `src/lib/ai/fxRate.test.ts`
- Create: `src/lib/ai/providers/types.ts`
- Create: `src/lib/ai/providers/google.ts`
- Create: `src/lib/ai/providers/openaiCompat.ts`
- Create: `src/lib/ai/providers/anthropic.ts`
- Create: `src/lib/ai/providers/registry.ts`
- Create: `src/lib/ai/providers/index.ts`
- Create: `src/lib/ai/providers/providers.test.ts`
- Modify: `src/lib/ai/modelAliases.ts` + `src/lib/ai/modelAliases.test.ts`
- Create: `src/lib/ai/modelRouter.ts` + `src/lib/ai/modelRouter.test.ts`
- Modify: `src/lib/ai/gemini.ts` + `src/lib/ai/gemini.test.ts` + `src/lib/ai/pricingSnapshot.test.ts`
- Modify callers: `src/lib/ai/autoResponder.ts`, `src/lib/ai/chatAudit.ts`, `src/app/api/bot/ai-config/generate-prompt/route.ts`, `src/app/api/campaigns/generate/route.ts`, `src/app/api/inbox/canned-responses/generate/route.ts` (+ update generate route tests)
- Modify: `src/app/api/platform/llm-models/route.ts`, `src/app/api/platform/llm-models/[id]/route.ts`, `src/app/api/platform/llm-pricing/route.ts`
- Create: `src/app/api/platform/llm-routes/route.ts`
- Create: `src/app/api/platform/llm-fx/refresh/route.ts`
- Create: `src/app/api/platform/llm-profit/route.ts` + `src/app/api/platform/llm-profit/route.test.ts`
- Create: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Create: `src/components/platform/llm/LlmProfitReportCard.tsx`
- Modify: `src/components/platform/LlmModelsTable.tsx`, `src/app/platform/llm-models/page.tsx`

---

### Task 1: DB Schema & SQL Migrations (Neon Postgres + D1)

**Files:**
- Create: `prisma/migrations/2026-12-27-llm-multi-provider-and-profit.sql`
- Create: `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql`
- Modify: `prisma/schema.prisma:872-945`

- [ ] **Step 1: Write Neon Postgres migration SQL**

Create `prisma/migrations/2026-12-27-llm-multi-provider-and-profit.sql`:
```sql
-- Multi-provider LLM routing, real cost model, daily FX bank rate & profit snapshot

ALTER TABLE "LlmModelMapping"
  ADD COLUMN IF NOT EXISTS "realInputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "realOutputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "baseUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "apiKeyEnv" TEXT;

-- Ensure at most one default model at a time
CREATE UNIQUE INDEX IF NOT EXISTS "LlmModelMapping_single_default_idx"
  ON "LlmModelMapping" ("isDefault")
  WHERE "isDefault" = true;

-- Backfill oldest active model as default if none set yet
UPDATE "LlmModelMapping"
SET "isDefault" = true
WHERE id = (
  SELECT id FROM "LlmModelMapping"
  WHERE "isActive" = true
  ORDER BY "createdAt" ASC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "LlmModelMapping" WHERE "isDefault" = true);

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "defaultModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "fxRateMode" TEXT NOT NULL DEFAULT 'auto_bank',
  ADD COLUMN IF NOT EXISTS "fxBankCode" TEXT NOT NULL DEFAULT 'bca',
  ADD COLUMN IF NOT EXISTS "fxBufferPercent" DOUBLE PRECISION NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "baseUsdToIdrRate" INTEGER NOT NULL DEFAULT 16000,
  ADD COLUMN IF NOT EXISTS "fxRateType" TEXT,
  ADD COLUMN IF NOT EXISTS "fxFetchedDate" TEXT,
  ADD COLUMN IF NOT EXISTS "fxFetchedAt" TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS "AiFeatureModelRoute" (
  "feature" TEXT NOT NULL PRIMARY KEY,
  "modelId" TEXT NOT NULL REFERENCES "LlmModelMapping"("id") ON DELETE CASCADE,
  "fallbackModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "provider" TEXT,
  ADD COLUMN IF NOT EXISTS "realCostUsd" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "realCostIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "profitIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "fxBaseRate" INTEGER,
  ADD COLUMN IF NOT EXISTS "fxSellRate" INTEGER;
```

- [ ] **Step 2: Write D1 migration SQL**

Create `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql`:
```sql
-- D1 pintasend-chat: add real cost, profit & FX snapshot columns to AiUsageLog
ALTER TABLE "AiUsageLog" ADD COLUMN "provider" TEXT;
ALTER TABLE "AiUsageLog" ADD COLUMN "realCostUsd" REAL;
ALTER TABLE "AiUsageLog" ADD COLUMN "realCostIdr" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "profitIdr" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "fxBaseRate" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "fxSellRate" INTEGER;
```

- [ ] **Step 3: Update `prisma/schema.prisma`**

Add the matching columns to `AiUsageLog`, `LlmModelMapping`, `AiPricingRule`, and add `model AiFeatureModelRoute`.

- [ ] **Step 4: Validate Prisma schema & commit**

Run: `npx prisma validate` (if schema uses prisma CLI; otherwise skip if env-less) and commit migration + schema files.

---

### Task 2: Pure Cost, FX Buffer & Profit Calculator (`src/lib/ai/pricingCalc.ts`)

**Files:**
- Create: `src/lib/ai/pricingCalc.ts`
- Test: `src/lib/ai/pricingCalc.test.ts`

**Interfaces:**
- Produces:
  - `computeEffectiveSellFxRate(input: { fxRateMode: "auto_bank" | "manual"; baseUsdToIdrRate: number; manualUsdToIdrRate: number; fxBufferPercent: number }): number`
  - `computeTokenCostBreakdown(input: TokenCostInput): TokenCostBreakdown`
  - `computePer1MPreview(input: Per1MPreviewInput): Per1MPreview`

- [ ] **Step 1: Write failing tests in `src/lib/ai/pricingCalc.test.ts`**
  - Reconciles `realCostIdr + profitIdr === sellCostIdr` with non-zero real cost, markup 45%, FX buffer 5% (`base 16500` → `sell 17325`).
  - Splits `modelMarginIdr`, `markupMarginIdr`, `fxBufferProfitIdr`.
  - Handles negative tokens clamped to 0 and zero `sellCostIdr` yielding `marginPercent: 0`.
  - `computeEffectiveSellFxRate` returns `Math.ceil(16500 * 1.05) === 17325` in `auto_bank` mode and `manualUsdToIdrRate` in `manual` mode.
  - `computePer1MPreview` computes input/output modal IDR, sell IDR, profit IDR, margin %.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run src/lib/ai/pricingCalc.test.ts`

- [ ] **Step 3: Implement `src/lib/ai/pricingCalc.ts`**
  - Exact formulas from Spec §3 and §4, zero I/O imports.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run src/lib/ai/pricingCalc.test.ts`

---

### Task 3: Daily Real FX Rate Service (`src/lib/ai/fxRate.ts`)

**Files:**
- Create: `src/lib/ai/fxRate.ts`
- Test: `src/lib/ai/fxRate.test.ts`

**Interfaces:**
- Produces:
  - `SUPPORTED_FX_BANKS = ["bca", "bri", "mandiri"] as const`
  - `type FxBankCode = (typeof SUPPORTED_FX_BANKS)[number]`
  - `type FxRateResult = { baseRate: number; bankCode: FxBankCode; rateType: string | null; fetchedDate: string | null; fetchedAt: string | null; source: "api.co.id" | "cache" | "db" | "fallback"; warning?: string }`
  - `getCurrentWibDate(now?: Date): string`
  - `extractUsdSellRate(payload: unknown): { rate: number; rateType: string } | null`
  - `getDailyFxRate(options?: { bankCode?: FxBankCode; forceRefresh?: boolean; fallbackRate?: number; fallbackRateType?: string | null; fallbackFetchedDate?: string | null; fallbackFetchedAt?: string | null }): Promise<FxRateResult>`

- [ ] **Step 1: Write failing tests in `src/lib/ai/fxRate.test.ts`**
  - Extracts `USD.sell` preferring `e-rate` → `tt-counter` → `bank-notes`.
  - Returns KV-cached rate without calling `fetch` when today's cache exists.
  - Returns DB rate without calling `fetch` when `fallbackFetchedDate === todayWib`.
  - Respects KV lock on concurrent rollover calls.
  - Calls `https://use.api.co.id/api/bank-rates?bank_code=bca` with header `x-api-co-id`, writes KV + updates global `AiPricingRule` + invalidates pricing cache.
  - `forceRefresh: true` bypasses KV/DB date guard.
  - Falls back cleanly when `API_CO_ID_KEY` is missing or upstream returns 500/invalid JSON.

- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Implement `src/lib/ai/fxRate.ts`**
- [ ] **Step 4: Run test to verify it passes**

---

### Task 4: Multi-Provider Adapters & Registry (`src/lib/ai/providers/*`)

**Files:**
- Create: `src/lib/ai/providers/types.ts`
- Create: `src/lib/ai/providers/google.ts`
- Create: `src/lib/ai/providers/openaiCompat.ts`
- Create: `src/lib/ai/providers/anthropic.ts`
- Create: `src/lib/ai/providers/registry.ts`
- Create: `src/lib/ai/providers/index.ts`
- Test: `src/lib/ai/providers/providers.test.ts`

**Interfaces:**
- Produces:
  - `LlmProviderName`, `LlmTarget`, `LlmJsonRequest`, `LlmCallResult<T>`, `LlmUsage`, `ProviderEnvStatus`
  - `RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504])`
  - `isValidEnvName(name: string): boolean`
  - `isValidBaseUrl(url: string): boolean`
  - `getDefaultApiKeyEnv(provider: LlmProviderName, customEnv?: string | null): string`
  - `resolveProviderApiKey(provider: LlmProviderName, customEnv?: string | null): Promise<{ apiKey: string | null; envName: string }>`
  - `getProviderKeyStatus(target: { provider: string; apiKeyEnv?: string | null }): Promise<ProviderEnvStatus>`
  - `executeLlmTarget<T>(target: LlmTarget, request: LlmJsonRequest): Promise<LlmCallResult<T>>`

- [ ] **Step 1: Write failing tests in `src/lib/ai/providers/providers.test.ts`**
  - Google adapter formats endpoint, parses `usageMetadata`, strips markdown fences, retries on 503, does not retry on 400.
  - OpenAI-compatible adapter works for `openai`, `deepseek`, `groq`, and `custom` (with `baseUrl` + `apiKeyEnv`).
  - Anthropic adapter sends `x-api-key` + `anthropic-version`, parses `input_tokens`/`output_tokens`, extracts JSON.
  - Missing API key returns `{ ok: false, statusCode: 503, attempts: 0 }` without calling `fetch`.
  - `isValidEnvName` & `isValidBaseUrl` reject unsafe values.

- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Implement provider files + shared retry helper**
- [ ] **Step 4: Run test to verify it passes**

---

### Task 5: Model Aliases, Feature Routes, Dynamic Router & Caller Wiring

**Files:**
- Modify: `src/lib/ai/modelAliases.ts` + `src/lib/ai/modelAliases.test.ts`
- Create: `src/lib/ai/modelRouter.ts` + `src/lib/ai/modelRouter.test.ts`
- Modify: `src/lib/ai/gemini.ts` + `src/lib/ai/gemini.test.ts` + `src/lib/ai/pricingSnapshot.test.ts`
- Modify: `src/lib/ai/autoResponder.ts`
- Modify: `src/lib/ai/chatAudit.ts`
- Modify: `src/app/api/bot/ai-config/generate-prompt/route.ts` (+ `route.test.ts`)
- Modify: `src/app/api/campaigns/generate/route.ts`
- Modify: `src/app/api/inbox/canned-responses/generate/route.ts` (+ `route.test.ts`)

**Interfaces:**
- `LlmModelMapping` gains: `realInputCostPer1MUsd`, `realOutputCostPer1MUsd`, `isDefault`, `baseUrl`, `apiKeyEnv`.
- `AiPricingRule` gains: `defaultModelId`, `fxRateMode`, `fxBankCode`, `fxBufferPercent`, `baseUsdToIdrRate`, `fxRateType`, `fxFetchedDate`, `fxFetchedAt`.
- `EffectiveAiPricing` gains: `defaultModelId`, `fxRateMode`, `fxBankCode`, `fxBufferPercent`, `baseUsdToIdrRate`, `fxRateType`, `fxFetchedDate`, `fxFetchedAt`.
- `modelAliases.ts` adds: `listAiFeatureModelRoutes()`, `upsertAiFeatureModelRoutes()`, `AI_FEATURES`, `FEATURE_ROUTES_CACHE_KEY`, expanded `sanitizeAiErrorForTenant()`.
- `modelRouter.ts` exports: `resolveLlmTarget({ tenantId?, feature?, modelId? })`, `callLlmJson<T>({ prompt, tenantId?, feature?, modelId?, temperature?, timeoutMs?, maxAttempts?, retryDelayMs? })`.
- `gemini.ts` exports: `callGeminiJson` (delegating to `callLlmJson`, **zero** hardcoded model or `GEMINI_MODEL` env!) and `recordAiUsage` (accepts optional `provider`, computes & stores `provider`, `realCostUsd`, `realCostIdr`, `profitIdr`, `fxBaseRate`, `fxSellRate`, enriched `pricingSnapshotJson`).

- [ ] **Step 1: Update `modelAliases.ts` & `modelAliases.test.ts`**
- [ ] **Step 2: Write `modelRouter.test.ts` (verify fail) and implement `modelRouter.ts` (verify pass)**
- [ ] **Step 3: Refactor `gemini.ts` & update `gemini.test.ts` + `pricingSnapshot.test.ts`**
- [ ] **Step 4: Wire `tenantId`/`feature` in all 5 callers + mask `model` in the 3 generate API routes + update their tests**
- [ ] **Step 5: Run all AI & route tests**

---

### Task 6: Platform API Endpoints

**Files:**
- Modify: `src/app/api/platform/llm-models/route.ts`
- Modify: `src/app/api/platform/llm-models/[id]/route.ts`
- Modify: `src/app/api/platform/llm-pricing/route.ts`
- Create: `src/app/api/platform/llm-routes/route.ts`
- Create: `src/app/api/platform/llm-fx/refresh/route.ts`
- Create: `src/app/api/platform/llm-profit/route.ts`
- Test: `src/app/api/platform/llm-profit/route.test.ts`

- [ ] **Step 1: Update `llm-models` GET/POST & `[id]` PATCH/DELETE** (new fields, `isDefault`, `apiKeyConfigured`, validate `baseUrl`/`apiKeyEnv`, promote oldest active on default delete).
- [ ] **Step 2: Update `llm-pricing` GET/PUT** (`defaultModelId`, `fxRateMode`, `fxBankCode`, `fxBufferPercent`, `baseUsdToIdrRate`, computed `effectiveFx`).
- [ ] **Step 3: Create `llm-routes/route.ts` and `llm-fx/refresh/route.ts`**.
- [ ] **Step 4: Create `llm-profit/route.ts` + `llm-profit/route.test.ts`** (D1 & Neon support, totals + `byModel` + `byTenant`, `platform_admin` auth guard).
- [ ] **Step 5: Run tests for `llm-profit/route.test.ts`**.

---

### Task 7: Superadmin UI (`/platform/llm-models`)

**Files:**
- Create: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Create: `src/components/platform/llm/LlmProfitReportCard.tsx`
- Modify: `src/components/platform/LlmModelsTable.tsx`
- Modify: `src/app/platform/llm-models/page.tsx`

- [ ] **Step 1: Create `LlmFeatureRoutesCard.tsx`** (6 features → primary + fallback dropdowns, save action, feedback).
- [ ] **Step 2: Create `LlmProfitReportCard.tsx`** (period selector Hari Ini / Bulan Ini / Custom, KPI strip Cost Modal / Omzet / Net Profit / % + Breakdown Pills Margin Model / Markup / Profit Buffer Kurs, tables Per Model & Per Tenant).
- [ ] **Step 3: Update `LlmModelsTable.tsx`** (Default radio/star, provider env status pill, Modal In/Out & Jual In/Out columns, live Jual Net Rp/1M & Profit Rp/1M, optional expandable `baseUrl`/`apiKeyEnv`, FX mode/bank/buffer/refresh controls, tenant `defaultModelId` override).
- [ ] **Step 4: Update `src/app/platform/llm-models/page.tsx`** to load initial `routes`, `fx`, `apiKeyConfigured`, and pass to components.

---

### Task 8: Final Verification, Migrations & Commit

- [ ] **Step 1: Type-check** — `npx tsc --noEmit` in `wavio/` (expect exit 0).
- [ ] **Step 2: Run full AI & platform test suite** — `npx vitest run src/lib/ai src/app/api/bot/ai-config/generate-prompt src/app/api/bot/ai-test src/app/api/bot/ai-usage src/app/api/inbox/canned-responses/generate src/app/api/platform/llm-profit`.
- [ ] **Step 3: Search for leftover `GEMINI_MODEL` / `DEFAULT_GEMINI_MODEL` / hardcoded runtime models** across `src/`.
- [ ] **Step 4: Clean build check** — build with `NEXT_PUBLIC_REALTIME_WS_URL="wss://ws.pintasend.id"`.
- [ ] **Step 5: Apply Neon + D1 migrations & report status** (with Cloudflare secret instructions for `API_CO_ID_KEY` and optional non-Google provider keys).
