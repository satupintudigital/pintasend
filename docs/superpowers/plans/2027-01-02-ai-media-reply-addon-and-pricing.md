# AI Media Reply Add-on, Differentiated Pricing & Prompt Optimization Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the `ai_media_reply` add-on gate, per-tenant configurable media pricing (`150` IDR / `+1` credit for LLM replies, `50` IDR for image-bearing `faq_instant`), post-send exact billing, short `M1`/`M2` prompt aliases, `limit = 5` KB context, and `PintaSend Demo` KB/banner cleanup.

**Architecture:** Extends existing `addonKeys.ts` + `tenantConfig.ts` + `AiPricingRule` (global & per-tenant override) + `AiBotConfig` patterns with zero new external services. `autoResponder.ts` defers usage/wallet settlement until after `sendReplyWithOptionalMedia()` reports exact `sentMediaCount` so failed sends are never billed.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Vitest, Neon PostgreSQL, Cloudflare D1 (`pintasend-chat`), Cloudflare KV (`PINTSEND_CACHE`), Cloudflare R2 (`pintasend-media`), OpenNext / Wrangler.

## Global Constraints

- Never touch or commit the user's pre-existing WIP files (`src/lib/navigation.ts`, `aiusage.html`, `analytics*.html`, `cj*.txt`, and existing modified files).
- Add-on key: `ai_media_reply`, label: `AI Media Reply`, monthly catalog price: `149000` IDR.
- Default media pricing: `aiMediaSurchargeIdr = 150`, `aiMediaCreditCost = 1`, `aiFaqMediaSurchargeIdr = 50`.
- Both `aiMediaSurchargeIdr` and `aiFaqMediaSurchargeIdr` participate in `computeDiscountedAiChargeIdr()` (−35% AI Wallet prepaid discount).
- `faq_instant` with `0` sent images remains `Rp 0` & `0` credits.
- Max images per reply clamped to `0..2` (`MAX_AI_REPLY_MEDIA_ITEMS = 2`).
- Deploy from a clean detached git worktree using `npm ci --prefer-offline --no-audit --no-fund` and `NODE_OPTIONS="--max-old-space-size=4096"`.
- Do not modify `LlmModelMapping` token rates (`$5.00 / $10.00` on `Basic LLM`).

---

### Task 1: Database Migration, Schema, Add-on Key & Tenant Config

**Files:**
- Create: `prisma/migrations/2027-01-02-ai-media-reply-addon-and-pricing.sql`
- Modify: `prisma/schema.prisma`
- Modify: `prisma/seed-demo-pintasend.mjs`
- Modify: `src/lib/addonKeys.ts`
- Modify: `src/lib/tenantConfig.ts`

**Interfaces:**
- Produces:
  - `AI_MEDIA_REPLY_ADDON_KEY = "ai_media_reply"` in `src/lib/addonKeys.ts`
  - `TenantAddonConfig.aiMediaReply?: boolean` in `src/lib/tenantConfig.ts`
  - DB columns `AiBotConfig.mediaReplyEnabled` (`BOOLEAN DEFAULT true`), `AiBotConfig.maxMediaPerReply` (`INTEGER DEFAULT 2`), `AiPricingRule.aiMediaSurchargeIdr` (`INTEGER`), `AiPricingRule.aiMediaCreditCost` (`DOUBLE PRECISION`), `AiPricingRule.aiFaqMediaSurchargeIdr` (`INTEGER`), and `Addon` row `ai_media_reply`.

- [ ] **Step 1:** Create idempotent migration `prisma/migrations/2027-01-02-ai-media-reply-addon-and-pricing.sql` adding the 5 columns, upserting `Addon` `ai_media_reply` (`priceMonthly = 149000`, `isActive = true`), setting global `AiPricingRule` (`00000000-0000-7000-8000-000000000950`) defaults (`150`, `1`, `50`), and granting `ai_media_reply` to `PintaSend Demo` (`00000000-0000-7000-8000-000000000001`).
- [ ] **Step 2:** Mirror columns in `prisma/schema.prisma` (`AiBotConfig`, `AiPricingRule`).
- [ ] **Step 3:** Add `ai_media_reply` to `DEMO_UNLIMITED_ADDONS` (or equivalent addon list) in `prisma/seed-demo-pintasend.mjs`.
- [ ] **Step 4:** Add `ai_media_reply`, `AI_MEDIA_REPLY_ADDON_KEY`, and `ADDON_KEY_LABELS.ai_media_reply` to `src/lib/addonKeys.ts`.
- [ ] **Step 5:** Add `aiMediaReply?: boolean` + SQL `EXISTS` check in `src/lib/tenantConfig.ts`.
- [ ] **Step 6:** Run related tests (`npx vitest run src/lib/addonKeys* src/lib/tenantConfig*`) and commit.

---

### Task 2: Media Alias Helper (`M1`, `M2`, ...)

**Files:**
- Modify: `src/lib/ai/knowledgeMedia.ts`
- Test: `src/lib/ai/knowledgeMedia.test.ts`

**Interfaces:**
- Produces:
  - `export interface KnowledgeMediaAliasEntry { alias: string; url: string; title: string; caption?: string }`
  - `export interface KnowledgeMediaAliasMap { aliases: KnowledgeMediaAliasEntry[]; aliasToUrl: Map<string, string>; promptLines: string[] }`
  - `export function buildKnowledgeMediaAliasMap(entries: Array<{ title: string; mediaUrls?: KnowledgeMediaItem[] }>, maxPerPrompt?: number): KnowledgeMediaAliasMap`
  - `export function resolveMediaAliasesAndUrls(llmSelections: unknown, aliasToUrl: Map<string, string>, allowedEntries: Array<{ mediaUrls?: KnowledgeMediaItem[] }>, maxItems?: number): KnowledgeMediaItem[]`

- [ ] **Step 1:** Write failing tests in `src/lib/ai/knowledgeMedia.test.ts` covering deduplication, `- M1: <title> | <caption>` formatting without full URL, case-insensitive `m1` resolution, full URL backwards compat, unknown alias rejection, and `maxItems` clamping.
- [ ] **Step 2:** Run `npx vitest run src/lib/ai/knowledgeMedia.test.ts` and confirm new tests fail.
- [ ] **Step 3:** Implement `buildKnowledgeMediaAliasMap()` and `resolveMediaAliasesAndUrls()` in `src/lib/ai/knowledgeMedia.ts`.
- [ ] **Step 4:** Run `npx vitest run src/lib/ai/knowledgeMedia.test.ts` and confirm PASS.
- [ ] **Step 5:** Commit.

---

### Task 3: Pricing Rule Normalizers, Bot Config Store & `recordAiUsage` Media Accounting

**Files:**
- Modify: `src/lib/ai/modelAliases.ts`
- Modify: `src/lib/ai/knowledgeStore.ts`
- Modify: `src/lib/ai/gemini.ts`
- Test: `src/lib/ai/modelAliases.test.ts`
- Test: `src/lib/ai/gemini.test.ts`

**Interfaces:**
- Produces in `src/lib/ai/modelAliases.ts`:
  - `DEFAULT_AI_MEDIA_SURCHARGE_IDR = 150`
  - `DEFAULT_AI_MEDIA_CREDIT_COST = 1`
  - `DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR = 50`
  - `normalizeMediaSurchargeIdr(raw: unknown): number | null` (int clamped `0..100_000`)
  - `normalizeMediaCreditCost(raw: unknown): number | null` (float 2dp clamped `0..10`)
  - Fields `aiMediaSurchargeIdr`, `aiMediaCreditCost`, `aiFaqMediaSurchargeIdr` on `AiPricingRule`, `EffectiveAiPricing`, `listAiPricingRules`, `upsertAiPricingRule`, `resolveEffectiveAiPricing`, `summarizePricingChange`.
- Produces in `src/lib/ai/knowledgeStore.ts`:
  - `AiBotConfigRecord.mediaReplyEnabled?: boolean` (default `true`)
  - `AiBotConfigRecord.maxMediaPerReply?: number` (default `2`, clamped `0..2`)
  - `getAiBotConfig` / `upsertAiBotConfig` read & persist both fields.
- Produces in `src/lib/ai/gemini.ts`:
  - Optional `mediaCount?: number`, `mediaSurchargePerUnitIdr?: number`, `mediaCreditPerUnit?: number`, `overrideBaseCostIdr?: number` on `recordAiUsage()`.
  - Returns `Promise<{ costIdr: number | null; walletChargedIdr: number; weight: number }>` or keeps `void`? Keep return type compatible (`Promise<void>`) and compute exact `mediaSurchargeIdr` + `weightBonus` + `pricingSnapshotJson` inside `recordAiUsage()`. For `auto_reply` with `overrideBaseCostIdr: 0` (used by `faq_instant`), `tokenCostIdr = 0`, `realCostIdr = 0`, `costIdr = mediaSurchargeIdr`, `profitIdr = mediaSurchargeIdr`, `weight = 0`.

- [ ] **Step 1:** Write failing unit tests in `src/lib/ai/modelAliases.test.ts` and `src/lib/ai/gemini.test.ts`.
- [ ] **Step 2:** Run those tests and verify failure.
- [ ] **Step 3:** Implement edits across `modelAliases.ts`, `knowledgeStore.ts`, and `gemini.ts`.
- [ ] **Step 4:** Run `npx vitest run src/lib/ai/modelAliases.test.ts src/lib/ai/gemini.test.ts src/lib/ai/pricingSnapshot.test.ts src/lib/ai/pricingNotice.test.ts` and verify PASS.
- [ ] **Step 5:** Commit.

---

### Task 4: `autoResponder.ts` Gate, Alias Prompt, `limit = 5` & Post-Send Billing

**Files:**
- Modify: `src/lib/ai/autoResponder.ts`
- Test: `src/lib/ai/autoResponder.test.ts`

**Interfaces:**
- Consumes: `buildKnowledgeMediaAliasMap`, `resolveMediaAliasesAndUrls`, `resolveEffectiveAiPricing`, `recordAiUsage` media params, `tenantCfg.addons.aiMediaReply`, `config.mediaReplyEnabled`, `config.maxMediaPerReply`.
- Produces:
  - `sendReplyWithOptionalMedia()` returning `{ sent: boolean; sentMediaCount: number }`.
  - `generateKnowledgeReplyPreview()` supporting `maxMediaItems?: number` and `deferUsageLog?: boolean`, returning optional `llmMeta` (`provider`, `model`, `usage`, `latencyMs`, `status`, `errorMessage`).

- [ ] **Step 1:** Write failing tests in `src/lib/ai/autoResponder.test.ts` covering:
  - No `ai_media_reply` add-on → 0 media lines/rules in prompt, 0 images sent.
  - `mediaReplyEnabled: false` or `maxMediaPerReply: 0` → 0 media lines/rules in prompt, 0 images sent.
  - Alias `M1` in prompt (no full R2 URL in prompt) and resolved back to URL on send.
  - `selectRelevantKnowledge` called with limit `5`.
  - Failed image send falls back to text-only with `mediaCount = 0` (no surcharge, no bonus credit).
  - Partial send (image 1 ok, image 2 fails) logs `mediaCount = 1`.
  - Both images succeed logs `mediaCount = 2` with combined wallet debit (discounted −35%) and `weight = baseWeight + 2 * aiMediaCreditCost`.
  - `faq_instant` without image charges `0`; with 1 image charges `aiFaqMediaSurchargeIdr` (`50`, or `33` via AI Wallet) and `weight = 0`.
- [ ] **Step 2:** Run `npx vitest run src/lib/ai/autoResponder.test.ts` and verify new tests fail.
- [ ] **Step 3:** Implement the gate, `limit = 5`, alias prompt, `deferUsageLog`, and post-send settlement in `src/lib/ai/autoResponder.ts`.
- [ ] **Step 4:** Run `npx vitest run src/lib/ai/autoResponder.test.ts` and verify PASS.
- [ ] **Step 5:** Commit.

---

### Task 5: API Routes & Admin / Tenant UI Controls

**Files:**
- Modify: `src/app/api/bot/ai-config/route.ts`
- Modify: `src/app/api/platform/llm-pricing/route.ts`
- Modify: `src/app/api/platform/llm-pricing/route.test.ts`
- Modify: `src/components/platform/llm/types.ts`
- Modify: `src/components/platform/LlmModelsTable.tsx`
- Modify: `src/components/platform/llm/LlmGlobalPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Modify: `src/components/bot/AiKnowledgePanel.tsx`

- [ ] **Step 1:** Update `/api/bot/ai-config` GET (return `hasMediaAddon`) & PUT (accept `mediaReplyEnabled`, `maxMediaPerReply` clamped `0..2`).
- [ ] **Step 2:** Update `/api/platform/llm-pricing` PUT (parse & persist `aiMediaSurchargeIdr`, `aiMediaCreditCost`, `aiFaqMediaSurchargeIdr`) + tests in `src/app/api/platform/llm-pricing/route.test.ts`.
- [ ] **Step 3:** Update `types.ts`, `LlmModelsTable.tsx`, `LlmGlobalPricingCard.tsx`, and `LlmTenantPricingCard.tsx` so superadmin can configure global defaults AND per-tenant overrides.
- [ ] **Step 4:** Add the **"Balasan AI Bergambar (AI Media Reply)"** toggle card (`mediaReplyEnabled`, `maxMediaPerReply`, locked/upgrade badge when `!hasMediaAddon`) in `src/components/bot/AiKnowledgePanel.tsx` (without touching pre-existing ESLint errors on unrelated lines).
- [ ] **Step 5:** Run `npx vitest run src/app/api/platform/llm-pricing/route.test.ts` and `npx tsc --noEmit`.
- [ ] **Step 6:** Commit.

---

### Task 6: Live Migration, Demo KB/Banner Cleanup, KV Flush, Deploy & Verification

- [ ] **Step 1:** Apply `prisma/migrations/2027-01-02-ai-media-reply-addon-and-pricing.sql` to Neon PostgreSQL and verify `Addon`, `TenantAddon`, `AiPricingRule`, and `AiBotConfig` rows.
- [ ] **Step 2:** Delete the 5 duplicate `persona-template:hotel_ayani` entries and 1 duplicate `Profil, Lokasi & Kontak Resmi` entry (`01a2d53e-6c29-7067-9921-e9ca93c870d8`) on `PintaSend Demo`.
- [ ] **Step 3:** Compress `ayani-ayani-ballroom.jpg` (`392.5 KB` → `≤150 KB`) and re-upload to R2 `pintasend-media` (`kb/00000000-0000-7000-8000-000000000001/ayani-ayani-ballroom.jpg`).
- [ ] **Step 4:** Clear KV keys (`tenant:00000000-0000-7000-8000-000000000001:config`, `tenant:cfg:...:ai_bot`, `tenant:cfg:...:ai_kb_active`, `platform:ai:pricing_rules`).
- [ ] **Step 5:** Push commits to `origin/main`, deploy from a clean detached git worktree (`npm ci --prefer-offline --no-audit --no-fund`, `NODE_OPTIONS="--max-old-space-size=4096"`), remove temporary worktree, and verify `https://pintasend.id/api/health` + compressed image size.
