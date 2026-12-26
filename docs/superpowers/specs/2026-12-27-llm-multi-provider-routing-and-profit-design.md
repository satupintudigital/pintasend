# Multi-Provider LLM Routing, Real Cost, FX Buffer 5% (`api.co.id`), & Profit Tracking

**Date:** 2026-12-27
**Status:** Approved design — pending final spec review
**Repo:** `wavio/` (`pintasend`)

---

## 1. Goals & Non-Goals

### Goals
1. Remove hardcoded `GEMINI_MODEL` / `DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"` runtime model selection so **100% of model resolution comes from `LlmModelMapping` (DB + KV cache)**.
2. Support **multiple active models simultaneously** (e.g., `gemini-3.1-flash-lite` → `Basic LLM`, `gemini-3.5-flash-lite` → `Medium LLM`) with deterministic routing priority:
   explicit override → tenant override (`AiPricingRule.defaultModelId`) → feature route (`AiFeatureModelRoute`) → global default (`LlmModelMapping.isDefault = true`) → first active model.
3. Implement **multi-provider adapters** (`google`, `openai`, `anthropic`, `deepseek`, `groq`, `custom` OpenAI-compatible) with API keys stored strictly in **Cloudflare Secrets / env** (never in DB or UI).
4. Add **real vendor cost fields** (`realInputCostPer1MUsd`, `realOutputCostPer1MUsd`) and **daily real USD→IDR FX rate** from `api.co.id` Indonesia Bank Rate API (`GET https://use.api.co.id/api/bank-rates?bank_code={bankCode}`, header `x-api-co-id`), fetched **at most 1× per WIB calendar day**, with configurable **FX buffer** (default **5%**).
5. Snapshot both **real cost (modal)** and **sell cost (harga jual tenant)** + **profit breakdown** into `AiUsageLog` (Neon Postgres **and** D1 `pintasend-chat`) so superadmin sees accurate historical P&L even after rates/FX change.
6. Provide a superadmin live profit calculator, routing UI, FX rate controls, and profit summary report on `/platform/llm-models` via `/api/platform/llm-profit`.
7. Fix the 3 tenant-facing whitelabel leaks where raw `aiRes.model` is returned (`generate-prompt`, `campaigns/generate`, `canned-responses/generate`).

### Non-Goals
- Storing encrypted provider API keys inside Postgres/D1 (deferred; Cloudflare Secrets / env is the chosen strategy).
- Exposing provider names, real model names, real vendor costs, FX base rates, or profit figures to any tenant-facing UI or API.
- Changing tenant billing invoice workflows or `/api/public/catalog`.
- Adding non-JSON streaming completions (all 6 existing PintaSend features consume JSON responses).

---

## 2. Database Schema Changes (Neon Postgres + D1 `pintasend-chat`)

### 2.1 `LlmModelMapping` (Neon Postgres)
Add columns:
- `"realInputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0`
- `"realOutputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0`
- `"isDefault" BOOLEAN NOT NULL DEFAULT false`
- `"baseUrl" TEXT`
- `"apiKeyEnv" TEXT`

Constraints & behavior:
- At most one active row should have `"isDefault" = true` (partial unique index `CREATE UNIQUE INDEX IF NOT EXISTS "LlmModelMapping_single_default_idx" ON "LlmModelMapping" ("isDefault") WHERE "isDefault" = true`).
- `apiKeyEnv`, when non-null, MUST match `^[A-Z][A-Z0-9_]{1,63}$`.
- `baseUrl`, when non-null, MUST be a valid `https://` URL (or `http://` only for `localhost`/`127.0.0.1` in local dev).
- Migration backfill: if no row has `"isDefault" = true`, set `"isDefault" = true` on the oldest active row (`ORDER BY "createdAt" ASC LIMIT 1`).

### 2.2 `AiPricingRule` (Neon Postgres)
Add columns:
- `"defaultModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL`
- `"fxRateMode" TEXT NOT NULL DEFAULT 'auto_bank'` (`'auto_bank'` | `'manual'`)
- `"fxBankCode" TEXT NOT NULL DEFAULT 'bca'` (`'bca'` | `'bri'` | `'mandiri'`)
- `"fxBufferPercent" DOUBLE PRECISION NOT NULL DEFAULT 5`
- `"baseUsdToIdrRate" INTEGER NOT NULL DEFAULT 16000`
- `"fxRateType" TEXT` (e.g. `'e-rate'`, `'tt-counter'`, `'bank-notes'`)
- `"fxFetchedDate" TEXT` (WIB date `'YYYY-MM-DD'`)
- `"fxFetchedAt" TIMESTAMPTZ`

Behavior:
- On the global row (`tenantId IS NULL`), `fxRateMode`, `fxBankCode`, `fxBufferPercent`, `baseUsdToIdrRate`, `fxRateType`, `fxFetchedDate`, and `fxFetchedAt` are the authoritative FX configuration and daily cached DB snapshot.
- On tenant override rows (`tenantId IS NOT NULL`), `defaultModelId` overrides model routing for that tenant; `usdToIdrRate` / `markupPercent` / `override*` override pricing as before (when `fxRateMode = 'auto_bank'` on global rule and tenant row sets `fxRateMode = 'manual'`, tenant's explicit `usdToIdrRate` wins; otherwise auto bank rate with tenant or global `fxBufferPercent` applies).

### 2.3 New Table `AiFeatureModelRoute` (Neon Postgres)
```sql
CREATE TABLE IF NOT EXISTS "AiFeatureModelRoute" (
  "feature" TEXT NOT NULL PRIMARY KEY,
  "modelId" TEXT NOT NULL REFERENCES "LlmModelMapping"("id") ON DELETE CASCADE,
  "fallbackModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```
Valid `feature` keys:
- `auto_reply`
- `playground`
- `system_prompt_generate`
- `campaign_generate`
- `template_generate`
- `chat_audit`

### 2.4 `AiUsageLog` (Neon Postgres **and** D1 `pintasend-chat`)
Existing columns kept untouched: `"costUsd"` (sell USD), `"costIdr"` (sell IDR), `"pricingSnapshotJson"`.

Add columns:
- Neon Postgres:
  - `"provider" TEXT`
  - `"realCostUsd" DOUBLE PRECISION`
  - `"realCostIdr" INTEGER`
  - `"profitIdr" INTEGER`
  - `"fxBaseRate" INTEGER`
  - `"fxSellRate" INTEGER`
- D1 `pintasend-chat`:
  - `"provider" TEXT`
  - `"realCostUsd" REAL`
  - `"realCostIdr" INTEGER`
  - `"profitIdr" INTEGER`
  - `"fxBaseRate" INTEGER`
  - `"fxSellRate" INTEGER`

`pricingSnapshotJson` payload:
```json
{
  "source": "global",
  "provider": "google",
  "modelDisplay": "Medium LLM",
  "realInputPer1MUsd": 0.1,
  "realOutputPer1MUsd": 0.4,
  "listInputPer1MUsd": 7.5,
  "listOutputPer1MUsd": 15,
  "markupPercent": 45,
  "fxRateMode": "auto_bank",
  "fxRateSource": "api.co.id",
  "fxBankCode": "bca",
  "fxRateType": "e-rate",
  "fxBaseRate": 16500,
  "fxSellRate": 17325,
  "fxBufferPercent": 5,
  "modelMarginIdr": 122100,
  "markupMarginIdr": 55688,
  "fxBufferProfitIdr": 18054,
  "profitIdr": 195842
}
```
> Note: `pricingSnapshotJson`, `provider`, `realCost*`, `profitIdr`, `fxBaseRate`, and `fxSellRate` are **superadmin-only** and MUST be omitted from `/api/bot/ai-usage`.

---

## 3. Daily Real FX Rate Service (`src/lib/ai/fxRate.ts`)

- **Upstream API:** `GET https://use.api.co.id/api/bank-rates?bank_code={bankCode}`
  - Header: `x-api-co-id: <API_CO_ID_KEY>` (read from `process.env.API_CO_ID_KEY` or Cloudflare Worker binding `API_CO_ID_KEY`).
  - Timeout: `6000ms` via `AbortController`.
- **Rate extraction:**
  - Read `json.data.rate` (only when `json.is_success === true`).
  - Priority order of rate buckets: `["e-rate", "tt-counter", "bank-notes"]`, falling back to the first bucket containing `USD.sell`.
  - Use `USD.sell` (must be finite and `> 1000`). Round to integer (`Math.round`).
- **Strict max 1× fetch per WIB calendar day:**
  1. Compute `todayWib = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)`.
  2. Unless `forceRefresh === true`, check KV cache `platform:ai:fx_rate:${todayWib}:${bankCode}` (TTL 36h). If hit, return immediately.
  3. Unless `forceRefresh === true`, check global `AiPricingRule`: if `fxFetchedDate === todayWib && fxBankCode === bankCode && baseUsdToIdrRate > 1000`, hydrate KV cache and return without calling upstream.
  4. Acquire short KV lock `platform:ai:fx_fetch_lock:${todayWib}:${bankCode}` (TTL 60s) to prevent duplicate concurrent calls on rollover. If lock is held and not `forceRefresh`, return last DB `baseUsdToIdrRate` with `source: "fallback"`.
  5. Call `api.co.id`; on success, persist `baseUsdToIdrRate`, `fxRateType`, `fxBankCode`, `fxFetchedDate = todayWib`, `fxFetchedAt = NOW()` to global `AiPricingRule`, invalidate `PRICING_RULES_CACHE_KEY`, store KV cache `platform:ai:fx_rate:${todayWib}:${bankCode}` (TTL 36h), and return `{ baseRate, bankCode, rateType, fetchedDate: todayWib, source: "api.co.id" }`.
  6. On missing `API_CO_ID_KEY`, non-2xx, invalid payload, or timeout: DO NOT throw and DO NOT overwrite DB rate; return DB's last `baseUsdToIdrRate` with `source: "fallback"` and a brief `warning` string for superadmin UI.
- **Effective sell FX calculation:**
  - If `rule.fxRateMode === "auto_bank"`:
    `sellRate = Math.ceil(baseRate * (1 + Math.max(0, fxBufferPercent) / 100))`
  - If `rule.fxRateMode === "manual"`:
    `sellRate = Math.max(1000, Math.round(rule.usdToIdrRate))`

---

## 4. Pure Cost, Buffer FX & Profit Calculator (`src/lib/ai/pricingCalc.ts`)

Zero-I/O pure module shared by `recordAiUsage()`, `LlmModelsTable` live calculator, and `/api/platform/llm-profit`.

Inputs:
- `promptTokens`, `candidatesTokens`
- `realInputPer1MUsd`, `realOutputPer1MUsd`
- `listInputPer1MUsd`, `listOutputPer1MUsd` (with `overrideInputPer1MUsd` / `overrideOutputPer1MUsd` applied by caller when non-null)
- `markupPercent` (`>= 0`)
- `fxBaseRate` (`> 0`)
- `fxSellRate` (`> 0`)

Formulas:
- `inM = Math.max(0, promptTokens) / 1_000_000`
- `outM = Math.max(0, candidatesTokens) / 1_000_000`
- `realCostUsdRaw = inM * realInputPer1MUsd + outM * realOutputPer1MUsd`
- `realCostUsd = round6(realCostUsdRaw)`
- `realCostIdr = Math.round(realCostUsdRaw * fxBaseRate)`
- `baseSellUsdRaw = inM * listInputPer1MUsd + outM * listOutputPer1MUsd`
- `markupMultiplier = 1 + Math.max(0, markupPercent) / 100`
- `sellCostUsdRaw = baseSellUsdRaw * markupMultiplier`
- `sellCostUsd = round6(sellCostUsdRaw)`
- `sellCostIdr = Math.round(sellCostUsdRaw * fxSellRate)`
- Breakdown:
  - `modelMarginIdr = Math.round((baseSellUsdRaw - realCostUsdRaw) * fxBaseRate)`
  - `markupMarginIdr = Math.round((sellCostUsdRaw - baseSellUsdRaw) * fxBaseRate)`
  - `fxBufferProfitIdr = Math.round(sellCostUsdRaw * (fxSellRate - fxBaseRate))`
  - `profitIdr = sellCostIdr - realCostIdr` (authoritative total; avoids ±1 Rp rounding drift)
  - `marginPercent = sellCostIdr > 0 ? round2((profitIdr / sellCostIdr) * 100) : 0`
- Per-1M token helper `computePer1MPreview(model, pricing, fxBaseRate, fxSellRate)`:
  - `realInputIdr`, `realOutputIdr`, `sellInputIdr`, `sellOutputIdr`, `profitInputIdr`, `profitOutputIdr`, `inputMarginPercent`, `outputMarginPercent`.

---

## 5. Multi-Provider Adapter Layer (`src/lib/ai/providers/`)

### 5.1 `types.ts`
- `LlmProviderName = "google" | "openai" | "anthropic" | "deepseek" | "groq" | "custom"`
- `LlmTarget`: `{ id, provider, realModel, displayName, realInputCostPer1MUsd, realOutputCostPer1MUsd, inputCostPer1MUsd, outputCostPer1MUsd, baseUrl, apiKeyEnv }`
- `LlmJsonRequest`: `{ prompt, temperature?, timeoutMs?, maxAttempts?, retryDelayMs? }`
- `LlmCallResult<T>`: `{ ok, data?, provider, model, modelId?, usage: { promptTokens, candidatesTokens, totalTokens }, latencyMs, statusCode?, error?, attempts? }`
- `ProviderEnvStatus`: `{ provider, envName, configured: boolean }` (never returns secret value!)

### 5.2 Provider Adapters & Secret Resolution
- **`google.ts`**:
  - Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
  - Env lookup: `GEMINI_API_KEY` → `GOOGLE_API_KEY` (via `process.env` then `getOptionalBinding`).
  - JSON mode: `generationConfig.responseMimeType = "application/json"`.
- **`openaiCompat.ts`**:
  - Default base URLs:
    - `openai`: `https://api.openai.com/v1` (`OPENAI_API_KEY`)
    - `deepseek`: `https://api.deepseek.com` (`DEEPSEEK_API_KEY`)
    - `groq`: `https://api.groq.com/openai/v1` (`GROQ_API_KEY`)
    - `custom`: requires `target.baseUrl` (validated) and `target.apiKeyEnv` (defaults to `CUSTOM_LLM_API_KEY` if omitted).
  - Endpoint: `${baseUrl.replace(/\/+$/, "")}/chat/completions`
  - Auth: `Authorization: Bearer ${apiKey}`
  - JSON mode: `response_format: { type: "json_object" }`.
  - Extracts `usage.prompt_tokens`, `usage.completion_tokens`, `usage.total_tokens`.
  - Strips optional markdown ` ```json ` fences before `JSON.parse`.
- **`anthropic.ts`**:
  - Endpoint: `https://api.anthropic.com/v1/messages` (or `target.baseUrl` override)
  - Auth: `x-api-key: ${apiKey}`, `anthropic-version: 2023-06-01` (`ANTHROPIC_API_KEY`)
  - Sends system hint to respond with valid JSON only, extracts `usage.input_tokens` / `usage.output_tokens`, strips optional markdown fences before `JSON.parse`.
- **`registry.ts`**:
  - Dispatches by `target.provider`.
  - Implements shared timeout + retry/backoff (`RETRYABLE_HTTP_STATUSES = {408, 429, 500, 502, 503, 504}`).
  - Exposes `getProviderKeyStatus(target)` for superadmin UI (`Siap` / `Belum diset`).
  - `sanitizeAiErrorForTenant()` strips vendor/provider/model names from all adapters (`OpenAI`, `Anthropic`, `Claude`, `DeepSeek`, `Groq`, `Gemini`, `gpt-*`, `gemini-*`, `claude-*`, `deepseek-*`).

---

## 6. Dynamic Model Router (`src/lib/ai/modelRouter.ts`)

### 6.1 Routing Priority
Given `{ tenantId?, feature?, modelId? }`:
1. Explicit `modelId` (if active in `LlmModelMapping`).
2. Tenant's `AiPricingRule.defaultModelId` (if set and active).
3. Feature route `AiFeatureModelRoute` for `feature` (if set and active).
4. Global default `LlmModelMapping` where `isDefault = true && isActive = true`.
5. First active `LlmModelMapping` ordered by `createdAt ASC`.
- **Zero active models:** Return `{ ok: false, statusCode: 503, error: "Belum ada model LLM aktif yang dikonfigurasi pada platform." }`. No hardcoded model string or `GEMINI_MODEL` env lookup remains.

### 6.2 Fallback Execution
When `callLlmJson()` runs:
1. Execute primary resolved target via provider registry.
2. If it fails with a retryable status (`408`, `429`, `500`, `502`, `503`, `504`) and a distinct active `fallbackModelId` exists on the matched `AiFeatureModelRoute`, execute the fallback target once and return its result (so `recordAiUsage()` bills against the model that actually handled the request!).

### 6.3 Backward Compatibility & Caller Wiring
- `callLlmJson<T>(input)` accepts `{ prompt, tenantId?, feature?, modelId?, temperature?, timeoutMs?, maxAttempts?, retryDelayMs? }`.
- `callGeminiJson<T>(input)` in `src/lib/ai/gemini.ts` remains exported as a thin wrapper delegating to `callLlmJson<T>(input)`.
- All 6 callers pass `tenantId` and `feature`:
  - `src/lib/ai/autoResponder.ts` (`feature: input.feature`, `tenantId: input.tenantId`)
  - `src/lib/ai/chatAudit.ts` (`feature: "chat_audit"`, `tenantId`)
  - `src/app/api/bot/ai-config/generate-prompt/route.ts` (`feature: "system_prompt_generate"`, `tenantId: principal.tenantId`)
  - `src/app/api/campaigns/generate/route.ts` (`feature: "campaign_generate"`, `tenantId: principal.tenantId`)
  - `src/app/api/inbox/canned-responses/generate/route.ts` (`feature: "template_generate"`, `tenantId: principal.tenantId`)
- Whitelabel fix on those 3 API routes: return `model: resolveMaskedModel(aiRes.model, mappings).displayName` instead of raw `aiRes.model`.
- `recordAiUsage()` accepts optional `provider` and computes/snapshots both real cost and sell cost + profit via `pricingCalc.ts` + `fxRate.ts`.

---

## 7. API Endpoints

All `/api/platform/*` endpoints require `session.user.role === "platform_admin"`.

1. **`GET/POST /api/platform/llm-models`** — include `realInputCostPer1MUsd`, `realOutputCostPer1MUsd`, `isDefault`, `baseUrl`, `apiKeyEnv`, plus computed `apiKeyConfigured: boolean`. Validate `baseUrl` and `apiKeyEnv`.
2. **`PATCH/DELETE /api/platform/llm-models/[id]`** — same new fields; setting `isDefault: true` clears previous default atomically in DB and invalidates KV cache.
3. **`GET/PUT/DELETE /api/platform/llm-pricing`** — include `defaultModelId`, `fxRateMode`, `fxBankCode`, `fxBufferPercent`, `baseUsdToIdrRate`, `fxRateType`, `fxFetchedDate`, `fxFetchedAt`, and computed `effectiveFx`.
4. **`GET/PUT /api/platform/llm-routes`** — manage `AiFeatureModelRoute` for all 6 features (`modelId`, `fallbackModelId`). Invalidates KV key `platform:ai:feature_routes`.
5. **`POST /api/platform/llm-fx/refresh`** — triggers `getDailyFxRate({ forceRefresh: true })` (respects `fxBankCode` from global rule or body) and returns updated rate metadata (or warning if upstream failed).
6. **`GET /api/platform/llm-profit`** — query params `period=daily|monthly|custom`, `date`, `month`, `startDate`, `endDate`. Queries `AiUsageLog` (D1 or Neon) and returns:
   - `totals`: `calls`, `promptTokens`, `candidatesTokens`, `totalTokens`, `realCostUsd`, `realCostIdr`, `sellCostUsd`, `sellCostIdr`, `profitIdr`, `marginPercent`, `modelMarginIdr`, `markupMarginIdr`, `fxBufferProfitIdr`, `legacyRowsWithoutRealCost`.
   - `byModel`: grouped by `(provider, model, displayName)`.
   - `byTenant`: grouped by `tenantId` (joined with `Tenant.name`).

---

## 8. Superadmin UI (`/platform/llm-models`)

Update `src/app/platform/llm-models/page.tsx` and decompose client UI cleanly (keeping `LlmModelsTable.tsx` maintainable by adding focused child components under `src/components/platform/llm/`):
1. **`LlmModelsTable.tsx`**:
   - Add form + editable table include: `Default` toggle, `Provider` (with `Siap` / `Key belum diset` status pill), `Model Asli`, `Alias Tenant`, `Modal In/Out ($/1M)`, `Jual In/Out ($/1M)`, live computed `Jual Net/1M (Rp)` & `Profit/1M (Rp)` (using active global `fxBaseRate`, `fxSellRate`, `markupPercent`), optional expandable `Advanced` fields (`baseUrl`, `apiKeyEnv`).
2. **`LlmFeatureRoutesCard.tsx`**:
   - Table of 6 features (`Auto Reply WA/Livechat`, `Playground AI`, `Generator System Prompt`, `Generator Campaign`, `Generator Template`, `Audit Chat QA`) with Primary Model dropdown and Optional Fallback Model dropdown + Save button.
3. **`LlmFxPricingCard.tsx`** (within/alongside global pricing section):
   - `Mode Kurs` (`Otomatis Bank api.co.id` / `Manual`), `Bank` (`BCA`, `BRI`, `Mandiri`), `Buffer Kurs (%)` (default `5`), display of `Kurs Modal Asli`, `Tipe Rate`, `Terakhir Update (WIB)`, `Status Sumber`, `Refresh Kurs Sekarang` button, and live `Kurs Jual Efektif (Rp)` readout.
   - Per-tenant override form gains optional `Model Default Tenant` dropdown.
4. **`LlmProfitReportCard.tsx`**:
   - Period filter (`Hari Ini`, `Bulan Ini`, `Custom`) fetching `/api/platform/llm-profit`.
   - Summary KPI strip: **Cost Modal (Rp)**, **Omzet / Tagihan Tenant (Rp)**, **Net Profit (Rp & %)**, and breakdown pills (**Margin Model**, **Markup**, **Profit Buffer Kurs**).
   - Compact tables: **Per Model** and **Per Tenant**.

---

## 9. Testing & Rollout

### Unit Tests (Vitest)
- `src/lib/ai/pricingCalc.test.ts` — exact math reconciliation (`realCostIdr + profitIdr === sellCostIdr`), 0-modal warning case, override handling, markup + FX buffer split.
- `src/lib/ai/fxRate.test.ts` — `api.co.id` parsing priority (`e-rate` → `tt-counter` → `bank-notes`), 1×/day KV cache + DB guard + lock contention, 5% ceiling buffer, `forceRefresh`, graceful fallback when `API_CO_ID_KEY` missing or upstream 500.
- `src/lib/ai/modelRouter.test.ts` — 5-level resolution priority, inactive model skipping, 0-active-model `503`, fallback execution on 429/503/timeout, no fallback on 400.
- `src/lib/ai/providers/providers.test.ts` — Google Gemini, OpenAI-compat (`openai`/`deepseek`/`groq`/`custom`), Anthropic request formatting, JSON fence stripping, usage parsing, missing API key `503`.
- Route tests for `generate-prompt`, `campaigns/generate`, `canned-responses/generate` asserting raw model names are never returned.
- `src/lib/ai/pricingSnapshot.test.ts` updated to assert `provider`, `realCostUsd`, `realCostIdr`, `profitIdr`, `fxBaseRate`, `fxSellRate` are stored.

### Migrations & Secrets Checklist
1. Apply Neon SQL migration `prisma/migrations/2026-12-27-llm-multi-provider-and-profit.sql`.
2. Apply D1 SQL migration `prisma/migrations/d1-2026-12-27-ai-usage-profit-snapshot.sql` to `pintasend-chat`.
3. Optional Cloudflare Worker secrets on `pintasend`:
   - `API_CO_ID_KEY` (enables daily real bank rate sync; safe fallback if unset)
   - `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY` (only needed when adding models for those providers)
4. Verify `npx tsc --noEmit`, relevant Vitest suites, clean build with `NEXT_PUBLIC_REALTIME_WS_URL="wss://ws.pintasend.id"`, and deploy `pintasend`.
