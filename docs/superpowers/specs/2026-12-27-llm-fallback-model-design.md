# LLM Tenant & Superadmin Fallback Model Design

**Date:** 2026-12-27  
**App:** PintaSend (`wavio/`)  
**Status:** Approved for planning (pending final spec review)

## 1. Problem Statement & Goal

PintaSend currently lets Superadmin configure per-feature fallback models (`AiFeatureModelRoute.fallbackModelId`) and per-tenant default models (`AiPricingRule.defaultModelId`), while tenants have no model selection or fallback control in `/bot`. When a primary model encounters outages, rate limits, timeouts, or missing credentials, tenants need reliable failover to a secondary model so AI assistants and AI generators keep handling requests.

**Goals:**
1. Let tenants (`bot:manage`) choose their primary AI model and fallback model using strictly whitelabeled aliases (`displayName` only) in `/bot`.
2. Let Superadmin configure/override both primary (`defaultModelId`) and fallback (`fallbackModelId`) models per tenant in `/platform/llm-models` (`Harga Khusus Tenant`).
3. Always show the fallback model selector whenever **≥ 2 active models** exist in `LlmModelMapping`, excluding the currently selected/effective primary model. No model names are ever hardcoded.
4. Keep routing precedence predictable across all tenant AI features (`auto_reply`, `playground`, `system_prompt_generate`, `campaign_generate`, `template_generate`, `chat_audit`).

## 2. Database Schema & Migration (Neon / Postgres)

Add nullable relational columns with `ON DELETE SET NULL` foreign keys to `LlmModelMapping(id)`:

- **`AiBotConfig`**
  - `primaryModelId String?` — tenant-selected primary model ID (`LlmModelMapping.id`).
  - `fallbackModelId String?` — tenant-selected fallback model ID (`LlmModelMapping.id`).
- **`AiPricingRule`**
  - `fallbackModelId String?` — Superadmin per-tenant fallback model ID (`LlmModelMapping.id`), complementing the existing `defaultModelId`.
- **`LlmModelMapping`**
  - Add reverse Prisma relations:
    - `botPrimaryConfigs AiBotConfig[] @relation("BotPrimaryModel")`
    - `botFallbackConfigs AiBotConfig[] @relation("BotFallbackModel")`
    - `fallbackForRules AiPricingRule[] @relation("FallbackRuleModel")`

**Migration file:** `prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql`
- Uses `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for all three columns.
- Adds the three foreign key constraints inside `DO $$ ... IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = ...) ... END $$;` blocks so the script is safely idempotent.
- Creates no D1 changes (`AiBotConfig`, `AiPricingRule`, and `LlmModelMapping` live exclusively in Neon/Postgres).

## 3. Routing, Caching, & Error Handling

### 3.1 Store & Cache Extensions
- **`src/lib/ai/knowledgeStore.ts`**:
  - Extend `AiBotConfigRecord` and `DEFAULT_CONFIG` with `primaryModelId: string | null` and `fallbackModelId: string | null` (both default to `null`).
  - Update `getAiBotConfig` and `upsertAiBotConfig` SQL `SELECT`/`INSERT`/`ON CONFLICT UPDATE` clauses.
  - Reuse the existing KV cache key `tenant:cfg:${tenantId}:ai_bot` (`AI_CACHE_TTL_S = 3600`).
- **`src/lib/ai/modelAliases.ts`**:
  - Extend `AiPricingRule`, `EffectiveAiPricing`, `PRICING_RULE_COLUMNS`, `listAiPricingRules`, `upsertAiPricingRule`, and `resolveEffectiveAiPricing` with `fallbackModelId?: string | null`.
  - Reuse the existing KV cache key `platform:ai:pricing_rules` (`PLATFORM_AI_CACHE_TTL_S = 3600`).
  - Do not emit `AiPricingChangeLog` notice entries for `fallbackModelId`-only changes, because that log notifies tenants strictly about pricing changes.

### 3.2 Precedence in `src/lib/ai/modelRouter.ts`
`resolveLlmTarget({ tenantId, feature, modelId })` resolves against `activeMappings = mappings.filter((m) => m.isActive)`:

- **Primary model precedence (first active match wins):**
  1. Explicit `input.modelId`
  2. Tenant `AiBotConfig.primaryModelId` (when `input.tenantId` is provided)
  3. Superadmin `AiPricingRule.defaultModelId` (when `input.tenantId` is provided)
  4. Feature `AiFeatureModelRoute.modelId` (when `input.feature` is provided)
  5. Global default (`m.isDefault && m.isActive`)
  6. First active model (`activeMappings[0]`)

- **Fallback model precedence (first active match where `candidate.id !== primaryModel.id` wins):**
  1. Tenant `AiBotConfig.fallbackModelId` (when `input.tenantId` is provided)
  2. Superadmin `AiPricingRule.fallbackModelId` (when `input.tenantId` is provided)
  3. Feature `AiFeatureModelRoute.fallbackModelId` (when `input.feature` is provided)
  4. `null` (no fallback)

**Edge cases:**
- **Deactivated or deleted model still in KV cache:** Every candidate is resolved via `byId.get(id)` over `activeMappings`, so stale IDs are safely ignored and fall through to the next priority level.
- **Self-fallback:** If a tenant selects primary model `A` while Superadmin (or a previous config) has fallback `A`, the `candidate.id !== primaryModel.id` check skips `A` and evaluates the next fallback priority level (down to `null`).
- **Scope:** All 5 existing callers (`src/lib/ai/autoResponder.ts`, `src/app/api/bot/ai-config/generate-prompt/route.ts`, `src/app/api/campaigns/generate/route.ts`, `src/app/api/inbox/canned-responses/generate/route.ts`, `src/lib/ai/chatAudit.ts`) already pass both `tenantId` and `feature` to `callGeminiJson` → `callLlmJson`.
- **Execution & Billing:** `callLlmJson` continues to trigger fallback when `!primaryRes.ok && resolved.fallback && primaryRes.statusCode !== undefined && RETRYABLE_HTTP_STATUSES.has(primaryRes.statusCode)` (`408, 429, 500, 502, 503, 504`, covering timeouts, rate limits, provider outages, empty responses, and missing API key `503`). `recordAiUsage` records `res.model` and `res.provider` from the call that actually ran/succeeded, preserving accurate cost, profit, and masked display name.
- **Performance:** Only call `getAiBotConfig(tenantId)` when `!primaryModel || !fallbackModel` (or once when `input.tenantId` is set) to avoid unnecessary KV reads. Reading it once when `input.tenantId` is present (and skipping `listAiPricingRules()` if both `primaryModel` and `fallbackModel` are already resolved by `input.modelId` + `AiBotConfig`) keeps hot-path lookups minimal.

## 4. API Contracts & Whitelabel Security

### 4.1 New: `GET /api/bot/ai-models`
- Auth: `parsePrincipal(await auth())` + `principal.tenantId` (401 otherwise) + `hasPermission(principal, "bot:manage")` (403 otherwise).
- Returns active models only, ordered as stored (`createdAt ASC`):
  ```json
  {
    "ok": true,
    "models": [
      { "id": "...", "displayName": "Basic LLM", "isDefault": true },
      { "id": "...", "displayName": "Medium LLM", "isDefault": false }
    ]
  }
  ```
- **Strict whitelabel invariant:** Response MUST NOT include `provider`, `realModel`, `inputCostPer1MUsd`, `outputCostPer1MUsd`, `realInputCostPer1MUsd`, `realOutputCostPer1MUsd`, `baseUrl`, `apiKeyEnv`, or pricing/FX data.

### 4.2 Updated: `GET/PUT /api/bot/ai-config`
- `GET` includes `primaryModelId` and `fallbackModelId` inside `data` (via `AiBotConfigRecord`).
- `PUT` accepts optional `primaryModelId?: string | null` and `fallbackModelId?: string | null`:
  - Treat empty string `""` as `null`.
  - Reject any non-null ID that is not found or not `isActive` in `listLlmModelMappings()` with HTTP `400`.
  - Compute the resulting pair `(nextPrimary, nextFallback)` using incoming values or current `getAiBotConfig(tenantId)` values when omitted.
  - If `nextPrimary && nextFallback && nextPrimary === nextFallback`, return HTTP `400` (`"Model fallback tidak boleh sama dengan model utama."`).

### 4.3 Updated: `PUT /api/platform/llm-pricing`
- Accepts optional `fallbackModelId?: string | null` (applied on tenant rules; cleared to `null` when empty string or global rule).
- Validates any non-null `defaultModelId` or `fallbackModelId` exists and is active (`400` otherwise).
- If `defaultModelId && fallbackModelId && defaultModelId === fallbackModelId`, return HTTP `400`.

## 5. UI Changes

### 5.1 Tenant Portal — `src/components/bot/AiKnowledgePanel.tsx` (tab `ai`)
- Fetch `GET /api/bot/ai-models` alongside `GET /api/bot/ai-config` on load (gracefully hide selector if request fails or `models.length === 0`).
- Add a **"Model Asisten AI"** section inside the `ai` tab:
  - **Model Utama** `<select>`: `Ikuti Default Platform` (`""`) + active models (`displayName`, suffix ` (Default)` when `isDefault`).
  - **Model Fallback** `<select>`: **rendered whenever `activeModels.length >= 2`**.
    - Compute `effectivePrimaryId = config.primaryModelId || defaultModel?.id || ""`.
    - Options: `Ikuti Default / Tanpa Fallback Khusus` (`""`) + all active models where `m.id !== effectivePrimaryId`.
    - When the user changes `primaryModelId` so that `effectivePrimaryId === config.fallbackModelId`, automatically reset `config.fallbackModelId` to `""`.
    - Short helper text explaining automatic failover on rate limits, timeouts, or provider outages across AI assistant and generator features.
- Save both fields via existing `PUT /api/bot/ai-config` save button.
- Zero exposure of `provider`, `realModel`, or prices.

### 5.2 Superadmin — `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Add `fallbackModelId: string` to `TenantDraft` and `draftFromRule`.
- Add **Model Fallback Tenant** `<select>` next to **Model Default Tenant** (rendered when `activeModels.length >= 2`):
  - Options: `Ikuti Routing Global / Tanpa Fallback` (`""`) + active models where `m.id !== draft.defaultModelId`.
  - Auto-reset `fallbackModelId` to `""` if admin switches `defaultModelId` to match it.
- Display **Model Fallback** in both the desktop table and mobile card list under **Aturan khusus aktif** (showing `displayName` or `Global`).

### 5.3 Superadmin — `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Exclude each feature's currently selected `modelId` (or effective default if `modelId === ""`) from its **Model Fallback** dropdown on both desktop and mobile layouts.
- Auto-reset `fallbackModelId` to `""` when the user changes `modelId` to match `fallbackModelId`.

## 6. Testing & Verification

1. **Unit tests — `src/lib/ai/modelRouter.test.ts`**:
   - `AiBotConfig.primaryModelId` overrides `AiPricingRule.defaultModelId` and `AiFeatureModelRoute.modelId`.
   - `AiBotConfig.fallbackModelId` overrides `AiPricingRule.fallbackModelId` and `AiFeatureModelRoute.fallbackModelId`.
   - Cascade falls through from `AiBotConfig` → `AiPricingRule` → `AiFeatureModelRoute` when higher-priority fallback is `null`, inactive, or equal to primary.
   - Self-fallback is never returned.
2. **Unit tests — `src/app/api/bot/ai-models/route.test.ts`**:
   - Rejects unauthenticated (`401`) and unauthorized without `bot:manage` (`403`).
   - Filters out inactive models.
   - Strictly asserts only `{ id, displayName, isDefault }` keys are returned (no vendor/model/cost leak).
3. **Unit tests — `src/app/api/bot/ai-config/route.test.ts`**:
   - Saves valid `primaryModelId` / `fallbackModelId` and `null`.
   - Rejects inactive/unknown model IDs (`400`).
   - Rejects `primaryModelId === fallbackModelId` (`400`), including when one field is omitted and matches the stored counterpart.
4. **Full checks before deployment**:
   - Targeted `npx vitest run` on all touched test files.
   - `npx tsc --noEmit`.
   - `npx eslint` on all touched files.
   - `npm run build` with `NEXT_PUBLIC_REALTIME_WS_URL='wss://ws.pintasend.id'`.
   - Apply Neon SQL migration `2026-12-27-llm-tenant-fallback-model.sql` before deploying the Worker so queries never reference missing columns in production.
