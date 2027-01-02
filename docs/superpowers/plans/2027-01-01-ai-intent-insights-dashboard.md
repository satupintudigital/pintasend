# AI Intent & Insights Dashboard (`/insights`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `/insights` AI Intent & Insights Dashboard combining deterministic D1 analytics (7×24 WIB peak-hour heatmap, trends, channels, handoff rate, CSAT, leads) with sampled LLM analysis (top intents, sentiment, KB gaps with 1-click Add to KB, recommendations), billed at a configurable default of **5 AI credits** per generation and persisted as snapshot history in D1.

**Architecture:** Hybrid D1 SQL + LLM sampling engine (`src/lib/ai/insightsEngine.ts`) enforces strict guard ordering (`validate range` → `AiInsightLock` → `insufficient_data` → `checkAiCreditBalance` → `checkTenantSpendCap` → `callLlmJson("ai_insights")` → `weight: 0` on failure / `weight: creditCost` + snapshot insert on success). All operational reads/writes stay on D1 `pintasend-chat`; only pricing configuration (`AiPricingRule.aiInsightsCreditCost`) lives in Neon PostgreSQL (KV-cached). UI uses existing PintaSend primitives (`KpiCard`, `InteractiveSparkline`, `FormDialog`, `ConfirmDialog`, `FilterChips`, `Badge`, `Button`) with zero new chart libraries.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Cloudflare Workers + D1 (`pintasend-chat`) + KV (`PINTSEND_CACHE`), Neon PostgreSQL, Zod v4, react-hook-form, Vitest.

## Global Constraints

- Default credit cost: **`5`** (`DEFAULT_AI_INSIGHTS_CREDIT_COST = 5`); tenant override `null` = inherit global, `0` = free, range `[0, 50]` rounded to 2 decimals.
- Minimum data guard: `totalIncomingMessages < 5` or `totalConversations === 0` returns `insufficient_data` (HTTP `422`), zero LLM calls, zero credits charged.
- Sampling limits: max **`250`** conversations prioritized by (`ConversationSummary` exists → handoff/`pending` → even daily spread); max **`3`** initial incoming customer messages × **`240`** chars when no summary exists; total prompt **`<= 40_000`** chars; LLM timeout **`30_000 ms`**.
- Prompt-injection guard: `sanitizeTextForAi` + neutralize literal `</USER_UNTRUSTED_TEXT>` + wrap customer text in `<USER_UNTRUSTED_TEXT>...</USER_UNTRUSTED_TEXT>`.
- Anti-hallucination guard: filter every `sampleConversationIds` entry returned by LLM against the `Set<string>` of real conversation IDs included in the prompt.
- Lock TTL: **`45_000 ms`** in D1 `AiInsightLock`, released in `finally` only when `holderId` matches.
- RBAC:
  - View (`/insights`, `GET /api/insights`, `GET /api/insights/[id]`): `owner`, `tenant_admin`, `supervisor` (`member` → `403`, menu hidden).
  - Generate & Delete (`POST /api/insights/generate`, `DELETE /api/insights/[id]`): `owner`, `tenant_admin` ONLY; **blocked (`403`) when `isImpersonating === true`**.
  - 1-click "Tambah ke Knowledge Base": requires `bot:manage` AND `!isImpersonating`.
- Multi-tenant isolation: every D1 and Neon query MUST filter by `tenantId`.
- CSV formula-injection guard: prefix exported cell values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
- Zero new npm packages (no `recharts` or PDF libraries; use CSS grid heatmap + `window.print()`).
- Do NOT revert or commit unrelated pre-existing dirty files in the working tree.

---

### File Map

**Create:**
- `prisma/migrations/2027-01-01-ai-insights-credit-cost.sql`
- `prisma/d1-migrations/2027-01-01-ai-insight-snapshots.sql`
- `src/lib/ai/insightsEngine.ts`
- `src/lib/ai/insightsEngine.test.ts`
- `src/app/api/insights/route.ts`
- `src/app/api/insights/generate/route.ts`
- `src/app/api/insights/[id]/route.ts`
- `src/app/api/insights/insights-routes.test.ts`
- `src/components/insights/insightsHelpers.ts`
- `src/components/insights/insightsHelpers.test.ts`
- `src/components/insights/HourlyHeatmap.tsx`
- `src/components/insights/AddGapToKbDialog.tsx`
- `src/components/insights/InsightsDashboard.tsx`
- `src/app/(app)/insights/page.tsx`

**Modify:**
- `prisma/d1-chat-schema.sql`
- `prisma/schema.prisma`
- `src/lib/ai/modelAliases.ts`
- `src/lib/ai/modelAliases.test.ts`
- `src/lib/statusMeta.ts`
- `src/lib/quota.ts`
- `src/lib/quota.test.ts`
- `src/app/api/platform/llm-pricing/route.ts`
- `src/app/api/platform/llm-pricing/route.test.ts`
- `src/components/platform/llm/types.ts`
- `src/components/platform/LlmModelsTable.tsx`
- `src/components/platform/llm/LlmGlobalPricingCard.tsx`
- `src/components/platform/llm/LlmTenantPricingCard.tsx`
- `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- `src/components/platform/MetricsView.tsx`
- `src/components/ai/AiUsagePanel.tsx`
- `src/components/dashboard/SidebarNav.tsx`

---

### Task 1: DB Migrations, Prisma Schema & Pricing Config (`ai_insights`)

**Files:**
- Create: `prisma/migrations/2027-01-01-ai-insights-credit-cost.sql`
- Create: `prisma/d1-migrations/2027-01-01-ai-insight-snapshots.sql`
- Modify: `prisma/d1-chat-schema.sql` (append `AiInsightSnapshot` + `AiInsightLock` after `ConversationSummary`)
- Modify: `prisma/schema.prisma` (add `aiInsightsCreditCost Float?` to `AiPricingRule`)
- Modify: `src/lib/ai/modelAliases.ts`
- Modify: `src/lib/statusMeta.ts`
- Test: `src/lib/ai/modelAliases.test.ts`

**Interfaces:**
- Produces in `src/lib/ai/modelAliases.ts`:
  - `"ai_insights"` in `AI_FEATURES`
  - `export const DEFAULT_AI_INSIGHTS_CREDIT_COST = 5;`
  - `export function normalizeFeatureCreditCost(raw: unknown): number | null` (same behavior as `normalizeChatSummaryCreditCost`, which delegates to it)
  - `aiInsightsCreditCost?: number | null` on `AiPricingRule` and `upsertAiPricingRule` input
  - `aiInsightsCreditCost?: number` on `EffectiveAiPricing`
  - Partial-update preservation: when `input.aiInsightsCreditCost === undefined` in `upsertAiPricingRule`, preserve `prev?.aiInsightsCreditCost` (default `5` on global, `null` on tenant) instead of resetting it to `null`.

- [ ] **Step 1: Create Neon & D1 migration SQL files and update schemas**

Create `prisma/migrations/2027-01-01-ai-insights-credit-cost.sql`:
```sql
ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "aiInsightsCreditCost" DOUBLE PRECISION;

UPDATE "AiPricingRule"
SET "aiInsightsCreditCost" = 5
WHERE "tenantId" IS NULL AND "aiInsightsCreditCost" IS NULL;
```

Create `prisma/d1-migrations/2027-01-01-ai-insight-snapshots.sql`:
```sql
CREATE TABLE IF NOT EXISTS "AiInsightSnapshot" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "rangeDays" INTEGER NOT NULL,
  "metricsJson" TEXT NOT NULL,
  "aiInsightsJson" TEXT NOT NULL,
  "sampleCount" INTEGER NOT NULL DEFAULT 0,
  "totalConversations" INTEGER NOT NULL DEFAULT 0,
  "totalMessages" INTEGER NOT NULL DEFAULT 0,
  "creditCost" REAL NOT NULL DEFAULT 5,
  "model" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_tenant_created"
  ON "AiInsightSnapshot" ("tenantId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AiInsightLock" (
  "tenantId" TEXT PRIMARY KEY,
  "holderId" TEXT NOT NULL,
  "expiresAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
```

Append the exact same two `CREATE TABLE` + index statements to `prisma/d1-chat-schema.sql`, and add `aiInsightsCreditCost Float?` to `model AiPricingRule` in `prisma/schema.prisma` (also add `chatSummaryCreditCost Float?` only if missing so Prisma stays accurate).

- [ ] **Step 2: Write failing tests in `src/lib/ai/modelAliases.test.ts`**

Add tests covering:
- `AI_FEATURES` includes `"ai_insights"`.
- `DEFAULT_AI_INSIGHTS_CREDIT_COST === 5`.
- `normalizeFeatureCreditCost`: `null`/`undefined`/`""`/`NaN` → `null`, `0` → `0`, `-3` → `0`, `99` → `50`, `5.256` → `5.26`, `"5"` → `5`.
- `resolveEffectiveAiPricing`: defaults to `aiInsightsCreditCost: 5`, tenant `null` inherits global override (e.g. `8`), tenant `0` stays `0` (free), tenant `3.5` overrides global.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/modelAliases.test.ts`
Expected: FAIL (missing `ai_insights`, `DEFAULT_AI_INSIGHTS_CREDIT_COST`, `normalizeFeatureCreditCost`).

- [ ] **Step 4: Implement minimal changes in `src/lib/ai/modelAliases.ts` and `src/lib/statusMeta.ts`**

- Add `"ai_insights"` to `AI_FEATURES`.
- Add `DEFAULT_AI_INSIGHTS_CREDIT_COST = 5` and `normalizeFeatureCreditCost(raw)`; have `normalizeChatSummaryCreditCost` delegate to `normalizeFeatureCreditCost`.
- Add `aiInsightsCreditCost` to `AiPricingRule`, `EffectiveAiPricing`, `PRICING_RULE_COLUMNS`, `listAiPricingRules` SQL + fallbacks, `upsertAiPricingRule` (input, SQL insert/update, params, preserving `prevGlobal?.aiInsightsCreditCost` / `prevTenant?.aiInsightsCreditCost` when `input.aiInsightsCreditCost === undefined`), `resolveEffectiveAiPricing` (tenant / global / default branches), and `buildRuleDiffSummary` (`Biaya AI Insights: ...`).
- In `src/lib/statusMeta.ts` near line 158, add:
  ```ts
  ai_insights: { label: "AI Insights", tone: "info" },
  ```

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/lib/ai/modelAliases.test.ts`
Expected: PASS.

---

### Task 2: Quota Accounting (`src/lib/quota.ts`)

**Files:**
- Modify: `src/lib/quota.ts:125-180`
- Test: `src/lib/quota.test.ts`

**Interfaces:**
- Produces: `countAiRepliesThisMonth`, `countRawAiRepliesToday`, `checkAiReplyQuota`, and `checkAiCreditBalance` now all count `feature IN ('auto_reply', 'chat_summary', 'ai_insights')` weighted by `COALESCE(weight, 1)`.

- [ ] **Step 1: Write failing test in `src/lib/quota.test.ts`**

Assert that the D1 and Neon SQL queries in `countAiRepliesThisMonth` and `countRawAiRepliesToday` include `'ai_insights'` in `feature IN ('auto_reply', 'chat_summary', 'ai_insights')`, and that `checkAiCreditBalance("t1", 5)` returns `{ ok: false, used: 46, max: 50, requiredCredit: 5 }` when only 4 credits remain and `{ ok: true, used: 45, max: 50, requiredCredit: 5 }` when 5 credits remain.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/quota.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update all 4 queries in `src/lib/quota.ts`**

Replace `feature IN ('auto_reply', 'chat_summary')` with `feature IN ('auto_reply', 'chat_summary', 'ai_insights')` in both D1 and Neon branches of `countAiRepliesThisMonth` and `countRawAiRepliesToday`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/quota.test.ts`
Expected: PASS.

---

### Task 3: Hybrid Insights Engine (`src/lib/ai/insightsEngine.ts`)

**Files:**
- Create: `src/lib/ai/insightsEngine.ts`
- Test: `src/lib/ai/insightsEngine.test.ts`

**Interfaces:**
- Consumes: `getChatD1`, `queryChatD1`, `queryChatD1One` (`@/lib/d1Chat`); `checkAiCreditBalance` (`@/lib/quota`); `recordAiUsage` (`./gemini`); `DEFAULT_AI_INSIGHTS_CREDIT_COST`, `normalizeFeatureCreditCost`, `resolveEffectiveAiPricing` (`./modelAliases`); `callLlmJson` (`./modelRouter`); `stripJsonFences` (`./providers/types`); `sanitizeTextForAi` (`./inputGuard`); `checkTenantSpendCap` (`./spendCap`); `uuidv7` (`@/lib/uuidv7`).
- Produces:
  - `canViewInsights(principal: { role: string } | null | undefined): boolean` (`owner`, `tenant_admin`, `supervisor`)
  - `canGenerateInsights(principal: { role: string } | null | undefined, isImpersonating?: boolean): boolean` (`owner`, `tenant_admin`, AND `!isImpersonating`)
  - Types: `InsightMetrics`, `SuggestedKbDraft`, `AiInsightPayload`, `AiInsightSnapshotMeta`, `AiInsightSnapshotRecord`, `GenerateInsightsInput`, `GenerateInsightsResult`
  - `resolveDateRange(input: GenerateInsightsInput, now?: Date): { ok: true; rangeDays: number; periodStart: string; periodEnd: string } | { ok: false; error: string }`
  - `utcToWibDayHour(iso: string): { dayIndex: number; hour: number; dateKey: string } | null` (`dayIndex`: `0=Senin .. 6=Minggu`, `hour`: `0..23`)
  - `sanitizeAiInsightPayload(raw: unknown, allowedConversationIds: ReadonlySet<string>): AiInsightPayload | null`
  - `buildSamplingPrompt(samples: SamplingEntry[]): { prompt: string; includedIds: Set<string>; sampleCount: number }`
  - `resolveAiInsightsCreditCost(tenantId: string): Promise<number>`
  - `listInsightSnapshots(tenantId: string, limit?: number): Promise<AiInsightSnapshotMeta[]>`
  - `getInsightSnapshot(tenantId: string, id: string): Promise<AiInsightSnapshotRecord | null>`
  - `deleteInsightSnapshot(tenantId: string, id: string): Promise<boolean>`
  - `generateTenantInsights(tenantId: string, userId: string | null, input: GenerateInsightsInput): Promise<GenerateInsightsResult>`
    - Result codes on failure: `"invalid_range" | "already_running" | "insufficient_data" | "quota_exceeded" | "spend_cap_exceeded" | "llm_failed"`.

- [ ] **Step 1: Write failing tests in `src/lib/ai/insightsEngine.test.ts`**

Cover:
1. `canViewInsights` & `canGenerateInsights` for `member`, `supervisor`, `tenant_admin`, `owner`, `platform_admin`, and `isImpersonating = true`.
2. `resolveDateRange` presets (`7`, `30`, `90`), invalid preset, custom range valid (`1..90` days) and rejected (`> 90` days, `end < start`).
3. `utcToWibDayHour`: `2026-12-31T17:30:00.000Z` → `2027-01-01` (Jumat, `dayIndex: 4`, `hour: 0`, `dateKey: "2027-01-01"`).
4. `buildSamplingPrompt`: prioritizes summary entries over raw messages, neutralizes literal `</USER_UNTRUSTED_TEXT>`, wraps in `<USER_UNTRUSTED_TEXT>`, respects `40_000` char cap, returns accurate `includedIds`.
5. `sanitizeAiInsightPayload`: clamps lengths/percentages, filters hallucinated `sampleConversationIds` not in `allowedConversationIds`, rejects empty payload (`topIntents.length === 0 && !executiveSummary`).
6. `generateTenantInsights`:
   - Returns `already_running` when lock is active (no LLM call, no usage logged).
   - Returns `insufficient_data` when `< 5` incoming messages (no LLM call, no credit spent, releases lock).
   - Returns `quota_exceeded` when `checkAiCreditBalance` fails (no LLM call, releases lock).
   - Returns `spend_cap_exceeded` when `checkTenantSpendCap` fails (no LLM call, releases lock).
   - On LLM error / invalid JSON: calls `recordAiUsage` with `feature: "ai_insights", status: "error", weight: 0`, does NOT insert snapshot, releases lock.
   - On success: inserts snapshot into D1 `AiInsightSnapshot` and calls `recordAiUsage` with `feature: "ai_insights", status: "success", weight: 5`, releases lock.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: FAIL (`Cannot find module './insightsEngine'`).

- [ ] **Step 3: Implement `src/lib/ai/insightsEngine.ts`**

Implement all pure helpers, D1 atomic lock (`INSERT INTO "AiInsightLock" ... ON CONFLICT ("tenantId") DO UPDATE SET "holderId" = excluded."holderId", "expiresAt" = excluded."expiresAt" WHERE "AiInsightLock"."expiresAt" <= ?3` followed by `SELECT "holderId" ...` verification — works reliably on D1/SQLite), deterministic D1 aggregation queries (strict `tenantId` + date bounds, `isInternalNote = 0` on `MessageLog`), representative sampling (max 250 conversations, even day-bucket spread for non-summary tail), `callLlmJson` call (`feature: "ai_insights"`, `timeoutMs: 30_000`), JSON sanitization + citation ID whitelist, snapshot persistence, and `recordAiUsage`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: PASS.

---

### Task 4: REST API Routes (`/api/insights/*`) & RBAC Tests

**Files:**
- Create: `src/app/api/insights/route.ts`
- Create: `src/app/api/insights/generate/route.ts`
- Create: `src/app/api/insights/[id]/route.ts`
- Test: `src/app/api/insights/insights-routes.test.ts`

**Interfaces:**
- Consumes: `requireInboxPrincipal` (`@/app/api/inbox/_access`), `auth` (`@/lib/auth`), `forbidden` (`@/lib/abac`), `checkAiReplyQuota` (`@/lib/quota`), and Task 3 exports from `@/lib/ai/insightsEngine`.
- Produces:
  - `GET /api/insights` → `{ ok: true, data: { snapshots, latest, creditCost, canGenerate, isImpersonating, quota } }`
  - `POST /api/insights/generate` → `201 { ok: true, data: snapshot, creditCost }` or mapped `403`/`409`/`422`/`402`/`502`
  - `GET /api/insights/[id]` → `200 { ok: true, data: snapshot }` or `404`
  - `DELETE /api/insights/[id]` → `200 { ok: true }` or `403`/`404`

Helper pattern for `isImpersonating`:
```ts
const session = await auth();
const isImpersonating = Boolean(
  session?.user?.impersonatedTenantId || session?.user?.role === "platform_admin",
);
```

- [ ] **Step 1: Write failing tests in `src/app/api/insights/insights-routes.test.ts`**

Cover:
- `GET /api/insights`: `member` → `403`; `supervisor` → `200` with `canGenerate: false, quota: null`; `owner` → `200` with `canGenerate: true` + `quota`; impersonating superadmin → `200` with `canGenerate: false, isImpersonating: true`.
- `POST /api/insights/generate`: `member`/`supervisor`/impersonating → `403`; `already_running` → `409`; `insufficient_data` & `invalid_range` → `422`; `quota_exceeded` & `spend_cap_exceeded` → `402`; `llm_failed` → `502`; success → `201`.
- `GET /api/insights/[id]`: `member` → `403`; tenant mismatch / missing → `404`; valid → `200`.
- `DELETE /api/insights/[id]`: `member`/`supervisor`/impersonating → `403`; missing → `404`; valid → `200`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the 3 route files**

Write `route.ts`, `generate/route.ts`, and `[id]/route.ts` following PintaSend's existing JSON response shape (`{ ok: true, data }` / `{ error: string }`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: PASS.

---

### Task 5: Superadmin LLM Pricing API/UI & `AiUsagePanel` Labels

**Files:**
- Modify: `src/app/api/platform/llm-pricing/route.ts`
- Modify: `src/app/api/platform/llm-pricing/route.test.ts`
- Modify: `src/components/platform/llm/types.ts`
- Modify: `src/components/platform/LlmModelsTable.tsx`
- Modify: `src/components/platform/llm/LlmGlobalPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Modify: `src/components/platform/MetricsView.tsx`
- Modify: `src/components/ai/AiUsagePanel.tsx`

**Interfaces:**
- Consumes: `normalizeFeatureCreditCost`, `DEFAULT_AI_INSIGHTS_CREDIT_COST` from `@/lib/ai/modelAliases`.
- Produces: Superadmin can configure `aiInsightsCreditCost` globally (default `5`) and per tenant (`null` = inherit, `0` = free, `step="0.01"`), route model for `"ai_insights"`, and view `"ai_insights"` usage in `AiUsagePanel` and `MetricsView`.

- [ ] **Step 1: Add failing test in `src/app/api/platform/llm-pricing/route.test.ts`**

Verify `POST /api/platform/llm-pricing` forwards normalized `aiInsightsCreditCost` (`5`, `0`, `3.25`, `null`, and omits cleanly if `undefined`) to `upsertAiPricingRule`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/platform/llm-pricing/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update route, Superadmin LLM UI cards, MetricsView & AiUsagePanel**

- `src/app/api/platform/llm-pricing/route.ts`: parse `body.aiInsightsCreditCost` (pass `undefined` if key not present in `body`, else `normalizeFeatureCreditCost(body.aiInsightsCreditCost)`).
- `types.ts`: add `aiInsightsCreditCost: string;` to draft interface.
- `LlmModelsTable.tsx`: init/save/sync `aiInsightsCreditCost` (default `"5"`, also sync from `data.rule` response).
- `LlmGlobalPricingCard.tsx`: add numeric input `"Biaya AI Insights (Kredit)"` with `step="0.01" min="0" max="50"`.
- `LlmTenantPricingCard.tsx`: add `aiInsightsCreditCost` draft field (`step="0.01" min="0" max="50"`), table column + exportValue + card summary label (`"Ikut global"` / `"Gratis"` / `"X kredit"`).
- `LlmFeatureRoutesCard.tsx`: add `{ key: "ai_insights", label: "AI Intent & Insights" }`.
- `MetricsView.tsx`: add `ai_insights: "AI Insights"` in feature label map.
- `AiUsagePanel.tsx`: add `ai_insights: "AI Insights"` to `FEATURE_LABELS`, description to `FEATURE_DESCRIPTIONS`, and `"ai_insights"` to `FEATURE_FILTER_KEYS`.

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/app/api/platform/llm-pricing/route.test.ts`
Expected: PASS.

---

### Task 6: Insights UI Helpers, `HourlyHeatmap` & `AddGapToKbDialog`

**Files:**
- Create: `src/components/insights/insightsHelpers.ts`
- Create: `src/components/insights/insightsHelpers.test.ts`
- Create: `src/components/insights/HourlyHeatmap.tsx`
- Create: `src/components/insights/AddGapToKbDialog.tsx`

**Interfaces:**
- Consumes: `AiInsightSnapshotRecord`, `SuggestedKbDraft` (`@/lib/ai/insightsEngine`), `FormDialog` (`@/components/form/FormDialog`), `notify` (`@/lib/notify`).
- Produces:
  - `DAY_LABELS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const`
  - `formatWibHourLabel(dayIndex: number, hour: number): string`
  - `heatmapLevel(value: number, max: number): 0 | 1 | 2 | 3 | 4`
  - `escapeCsvCell(value: string | number | null | undefined): string` (formula-injection safe)
  - `buildInsightsCsv(snapshot: AiInsightSnapshotRecord): string`
  - `formatFirstResponse(sec: number | null): string`
  - `<HourlyHeatmap volumeMatrix={...} handoffMatrix={...} />`
  - `<AddGapToKbDialog open={...} draft={...} onClose={...} onSaved={...} />` (submits to `POST /api/bot/knowledge` with `{ title, category, content, keywords, directReplyEnabled }`)

- [ ] **Step 1: Write failing tests in `src/components/insights/insightsHelpers.test.ts`**

Test:
- `formatWibHourLabel(4, 9)` → `"Jumat 09:00 WIB"` (or consistent short/long format documented clearly).
- `heatmapLevel`: `0` → `0`, `max` → `4`, quartile buckets `1..3`, `max === 0` → `0`.
- `escapeCsvCell`: prefixes `=CMD()`, `+1+1`, `-2`, `@SUM`, `\tfoo`, `\rfoo` with `'`, escapes embedded quotes, wraps values containing commas/newlines/quotes.
- `buildInsightsCsv`: includes header row, intent rows, and knowledge gap rows with sanitized cells.
- `formatFirstResponse`: `null` → `"—"`; `45` → `"45 dtk"`; `125` → `"2 mnt 5 dtk"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/insights/insightsHelpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `insightsHelpers.ts`, `HourlyHeatmap.tsx`, and `AddGapToKbDialog.tsx`**

- `HourlyHeatmap.tsx`: CSS grid 7 rows × 24 cols with mode toggle (`Volume Chat` / `Antrean & Handoff`), hover/focus tooltip showing day, hour WIB, and count, responsive horizontal scroll on small viewports, print-friendly colors (`print:border`).
- `AddGapToKbDialog.tsx`: uses `FormDialog` + `react-hook-form` + Zod v4 validation (`title` required, `category` default `"Umum"`, `content` required, `keywords`, `directReplyEnabled` default `false`), posts to `POST /api/bot/knowledge`, surfaces server `evaluateDirectReplySuitability` errors inline, calls `onSaved` + `notify.success` on 201.

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/components/insights/insightsHelpers.test.ts`
Expected: PASS.

---

### Task 7: `/insights` Page, `InsightsDashboard` & Sidebar Navigation

**Files:**
- Create: `src/components/insights/InsightsDashboard.tsx`
- Create: `src/app/(app)/insights/page.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx`

**Interfaces:**
- Consumes: `HourlyHeatmap`, `AddGapToKbDialog`, `insightsHelpers`, `KpiCard`, `InteractiveSparkline`, `Badge`, `Button`, `FilterChips`, `ConfirmDialog`, `HoldToDeleteButton`, `ErrorBanner`, `EmptyState`.
- Produces: Complete `/insights` page accessible from sidebar **Operasional → AI Insights** for `supervisor`, `tenant_admin`, and `owner` (hidden for `member`).

- [ ] **Step 1: Implement `src/components/insights/InsightsDashboard.tsx`**

Include:
- Header with dynamic credit badge (`5 AI Kredit / Generate` or `Gratis`), period selector (`7 / 30 / 90 hari`), **Generate Insight** button opening confirmation dialog (shows period, cost, remaining quota; hidden/disabled with *Mode Read-Only* note when `!canGenerate`), **Riwayat Snapshot** selector + delete button (`canGenerate`), **Export CSV** download button, and **Cetak / PDF** (`window.print()`).
- Empty state highlighting 3 value pillars (*Intent Pelanggan*, *Jam Sibuk WIB*, *Gap Knowledge Base*) + CTA **Generate Insight Pertama** (if `canGenerate`).
- KPI row (`KpiCard` + `InteractiveSparkline` for daily trend): Total Percakapan, Pesan Masuk, Jam Tersibuk (WIB), Rasio Handoff AI→Operator, Avg First Response, CSAT & Leads.
- Executive Summary + Priority Action Recommendations (`high`/`medium`).
- `HourlyHeatmap` + `peakHourInsight`.
- Top User Intents: proportional horizontal bars, sentiment filter chips (`Semua`, `Positif`, `Netral`, `Negatif`), sample questions, and **Lihat Chat** links to `/inbox?conv=<id>`.
- Knowledge Base Gaps: frequency badge, reason, and **"+ Tambah ke Knowledge Base"** button (shown only when `canManageBot && !isImpersonating`) opening `AddGapToKbDialog` (marks added gaps in session state as `"Ditambahkan"`).
- Sentiment Breakdown (top complaints) & Channel Distribution.
- Print CSS classes (`print:hidden` on controls/buttons/sidebar triggers, clean white background & spacing).

- [ ] **Step 2: Implement `src/app/(app)/insights/page.tsx`**

Server Component:
- `auth()` + `parsePrincipal(session)`; redirect `/login` if unauthenticated.
- Redirect `/home` if `!canViewInsights(principal)`.
- Compute `isImpersonating = Boolean(session?.user?.impersonatedTenantId || session?.user?.role === "platform_admin")`.
- Preload `snapshots`, `latest`, `creditCost`, `canGenerate`, `canManageBot`, and `quota` (only when `canGenerate`).
- Render `<InsightsDashboard ... />`.

- [ ] **Step 3: Add menu entry in `src/components/dashboard/SidebarNav.tsx`**

Import `ChartLineUp` from `@phosphor-icons/react` and add right after `/ai-usage` in `areaItems`:
```ts
{ href: "/insights", label: "AI Insights", icon: ChartLineUp, area: "bot", group: "operasional" },
```
(`area: "bot"` shows for `supervisor`, `tenant_admin`, `owner` and hides for `member`.)

- [ ] **Step 4: Full Verification Gate**

Run:
```bash
npx vitest run src/lib/ai/modelAliases.test.ts src/lib/quota.test.ts src/lib/ai/insightsEngine.test.ts src/app/api/insights/insights-routes.test.ts src/app/api/platform/llm-pricing/route.test.ts src/components/insights/insightsHelpers.test.ts
npx tsc --noEmit --pretty false
```
Expected: All unit tests PASS, `tsc` exits 0 with zero errors.
