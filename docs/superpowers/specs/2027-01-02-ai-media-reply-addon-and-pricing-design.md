# AI Media Reply Add-on, Differentiated Pricing & Prompt Token Optimization Design

**Date:** 2027-01-02  
**Status:** Approved by user  
**Scope:** Multi-tenant feature gating (`ai_media_reply`), configurable global + per-tenant media surcharge/credit pricing, post-send billing accuracy, prompt token optimization, and `PintaSend Demo` KB/banner cleanup.

---

## 1. Context & Problem Statement

Live production logs (`AiUsageLog` in D1 `pintasend-chat`) for `PintaSend Demo` using `gemini-3.1-flash-lite` (`Basic LLM`) showed:
- `14:43` (`"Apakah ada paket ulangtahun?"`): `4,424` prompt / `309` output tokens, 1 image sent (`81.3 KB`), HPP Google `Rp 29`, displayed cost `Rp 710` (`95.92%` margin).
- `14:44` (`"Kalau paket meeting untuk perusahaan apakah ada?"`): `3,971` prompt / `287` output tokens, 2 images sent (`68.9 KB` + `392.5 KB`), HPP Google `Rp 26`, displayed cost `Rp 640` (`95.94%` margin).

Root causes identified:
1. Image sending itself uses **0 Vision tokens** (only text URLs/captions in the prompt). However, each full R2 URL (~104 chars) adds ~30–40 tokens and increases URL typo/hallucination risk.
2. `selectRelevantKnowledge(entries, question, 8)` pulls up to 8 large entries per prompt, and `PintaSend Demo` has **27 active KB entries** (including 5 duplicate `persona-template:hotel_ayani` entries and 1 duplicate `Profil, Lokasi & Kontak Resmi` entry).
3. Sending 2 images calls `sendAndRecordBotMessage()` twice (consuming **2 WhatsApp message quotas**), and `ayani-ayani-ballroom.jpg` is `392.5 KB`.
4. All tenants currently get AI image sending automatically with **no add-on gate, no switch, and no differentiated pricing/credit cost**, missing a high-margin monetization lever.

## 2. Goals & Non-Goals

### Goals
1. **Optimize prompt tokens & demo media payload** (alias `M1`/`M2`, `limit = 5`, deduplicate demo KB, compress oversized banner).
2. **Gate AI image replies behind a grantable add-on (`ai_media_reply`)** at **Rp 149.000/month** default, plus tenant-level switches in `/bot` (`mediaReplyEnabled`, `maxMediaPerReply` `0..2`).
3. **Support differentiated global and per-tenant media pricing** via `AiPricingRule` so superadmin can charge different prices/credits per tenant even when underlying HPP is identical:
   - `aiMediaSurchargeIdr`: default **`150`** IDR / sent image on `auto_reply` LLM replies (participates in AI Wallet −35% prepaid discount → `Rp 98`/image in wallet).
   - `aiMediaCreditCost`: default **`1`** AI credit / sent image on `auto_reply` LLM replies (added to `baseModelWeight`: 0 imgs = `1`, 1 img = `2`, 2 imgs = `3`).
   - `aiFaqMediaSurchargeIdr`: default **`50`** IDR / sent image on `faq_instant` replies (0 images stays `Rp 0` & `0` credits; with images, participates in AI Wallet −35% discount → `Rp 33`/image in wallet, `0` LLM credits).
4. **Charge strictly on actually sent images** (`sentMediaCount`), never on images merely proposed by the LLM or failed during WhatsApp/channel send.
5. **Preserve BYOK behavior:** BYOK tenants skip AI Wallet debit (still record reference `mediaCount` & `costIdr` in `AiUsageLog`).

### Non-Goals
- Changing `LlmModelMapping` token rates (`$5.00 / $10.00` on `Basic LLM`) — user explicitly selected Options 1 & 3 only.
- Adding Vision/multimodal LLM calls or separate billing tables outside `Addon` / `AiPricingRule` / `AiBotConfig`.
- Modifying pre-existing unrelated WIP files in the workspace.

## 3. Architecture & Data Model

### 3.1 Add-on Key & Tenant Config
- Add `AI_MEDIA_REPLY_ADDON_KEY = "ai_media_reply"` to `src/lib/addonKeys.ts` (`ADDON_KEYS`, `KNOWN_ADDON_KEYS`, `ADDON_KEY_LABELS`).
- Seed `Addon` row (`key = 'ai_media_reply'`, `name = 'AI Media Reply'`, `priceMonthly = 149000`, `isActive = true`) via idempotent SQL migration.
- Grant `ai_media_reply` to `PintaSend Demo` (`00000000-0000-7000-8000-000000000001`) and update `prisma/seed-demo-pintasend.mjs` so demo always stays enabled.
- Add `aiMediaReply?: boolean` to `TenantAddonConfig` in `src/lib/tenantConfig.ts` (KV-cached `EXISTS` query on `TenantAddon`). `Demo Unlimited` plan bypasses or gets `ai_media_reply` active (both via `TenantAddon` and helper check `planId === DEMO_UNLIMITED_PLAN_ID`).

### 3.2 Database Schema Changes (Idempotent SQL Migration)
File: `prisma/migrations/2027-01-02-ai-media-reply-addon-and-pricing.sql`
1. `AiBotConfig`:
   - `"mediaReplyEnabled" BOOLEAN NOT NULL DEFAULT true`
   - `"maxMediaPerReply" INTEGER NOT NULL DEFAULT 2` (clamped `0..2` in app layer)
2. `AiPricingRule`:
   - `"aiMediaSurchargeIdr" INTEGER` (nullable; global default `150`, per-tenant null inherits global)
   - `"aiMediaCreditCost" DOUBLE PRECISION` (nullable; global default `1`, per-tenant null inherits global; clamped `0..10`)
   - `"aiFaqMediaSurchargeIdr" INTEGER` (nullable; global default `50`, per-tenant null inherits global)
3. `Addon` catalog upsert for `ai_media_reply` (`priceMonthly = 149000`, `isActive = true`).
4. Mirror columns in `prisma/schema.prisma`.

### 3.3 Media Alias Helper (`src/lib/ai/knowledgeMedia.ts`)
Add two pure functions:
- `buildKnowledgeMediaAliasMap(entries: Array<{ title: string; mediaUrls?: KnowledgeMediaItem[] }>, maxPerPrompt = 16)`:
  - Deduplicates validated media URLs across selected KB entries.
  - Returns `{ aliases: Array<{ alias: string; url: string; title: string; caption?: string }>, aliasToUrl: Map<string, string>, promptLines: string[] }`.
  - Format: `- M1: <title> | <caption>` (no full URL in prompt!).
- `resolveMediaAliasesAndUrls(llmSelections: unknown, aliasToUrl: Map<string, string>, allowedEntries: Array<{ mediaUrls?: KnowledgeMediaItem[] }>, maxItems: number): KnowledgeMediaItem[]`:
  - Accepts short aliases (`"M1"`, `"m1"`) OR exact full URLs (backwards compatibility).
  - Resolves against `aliasToUrl` and validates via `selectValidatedMediaItems(..., maxItems)`.
  - Deduplicates & caps at `maxItems`.

### 3.4 Prompt Optimization & Post-Send Billing (`src/lib/ai/autoResponder.ts` & `src/lib/ai/gemini.ts`)
1. **Effective Media Gate:**
   ```ts
   const hasMediaAddon =
     Boolean(tenantCfg?.addons?.aiMediaReply) ||
     isPlatformDemoTenant(input.tenantId) ||
     activation.planId === DEMO_UNLIMITED_PLAN_ID;
   const maxMediaForReply =
     hasMediaAddon && config.mediaReplyEnabled
       ? Math.max(0, Math.min(MAX_AI_REPLY_MEDIA_ITEMS, config.maxMediaPerReply ?? MAX_AI_REPLY_MEDIA_ITEMS))
       : 0;
   ```
   - When `maxMediaForReply === 0`, omit `mediaBlock` and `mediaRules` completely (**0 extra tokens**), and skip sending images for both `auto_reply` and `faq_instant`.
2. **KB Context Limit:**
   - Change `selectRelevantKnowledge(entries, input.question, 8)` → `5`.
3. **Media Alias Prompt Rule #12:**
   - Uses `promptLines` (`- M1: ...`) and instructs LLM to return `"mediaUrls": ["M1"]` (max `maxMediaForReply`).
4. **Post-Send Usage & Wallet Settlement:**
   - Add optional `deferUsageLog?: boolean` to `generateKnowledgeReplyPreview()`.
   - When `deferUsageLog: true` (used by live `maybeRunAiAutoReply`), return `llmMeta: { provider, model, usage, latencyMs, ok, error }` and do NOT debit wallet or insert `AiUsageLog` yet.
   - `sendReplyWithOptionalMedia()` returns `{ sent: boolean; sentMediaCount: number }`. Only images whose `sendAndRecordBotMessage()` succeeded increment `sentMediaCount`. If image 1 fails and falls back to text-only, `sentMediaCount = 0`.
   - Call `recordAiUsage()` and (when `useWallet && !isByok`) `debitAiWallet()` **after** sending:
     - **`auto_reply`:**
       - `mediaSurchargeIdr = sentMediaCount * pricing.aiMediaSurchargeIdr`
       - `totalCostIdr = tokenSellCostIdr + mediaSurchargeIdr`
       - `profitIdr = totalCostIdr - realCostIdr`
       - `weight = baseModelWeight + sentMediaCount * pricing.aiMediaCreditCost`
       - AI Wallet debit: `computeDiscountedAiChargeIdr(totalCostIdr)` (−35% applies to combined token + media surcharge).
     - **`faq_instant`:**
       - If `sentMediaCount === 0`: `costIdr = 0`, `weight = 0`, `walletChargedIdr = 0`.
       - If `sentMediaCount > 0`:
         - `mediaSurchargeIdr = sentMediaCount * pricing.aiFaqMediaSurchargeIdr`
         - `costIdr = mediaSurchargeIdr`, `profitIdr = mediaSurchargeIdr`, `weight = 0`
         - If `!isByok` and tenant is using AI Wallet (or falls back to wallet when balance > 0): debit `computeDiscountedAiChargeIdr(mediaSurchargeIdr)` (`Rp 50` → `Rp 33`/image at −35%!).
         - Wait: if tenant has **no** wallet balance and `faq_instant` triggers on active subscription with `ai_media_reply`, send reply + log `costIdr = mediaSurchargeIdr` (so `Spend Cap` & analytics reflect it, never blocking instant FAQ answers!).
     - **`playground`:** `deferUsageLog` is false/omitted → logs immediately with `sentMediaCount = 0` (preview-only; displays selected `mediaItems` in UI without charging media send surcharge).
5. **`recordAiUsage()` extensions (`src/lib/ai/gemini.ts`):**
   - Optional params: `mediaCount?: number`, `mediaSurchargePerUnitIdr?: number`, `mediaCreditPerUnit?: number`, `weightBonus?: number`, `overrideBaseCostIdr?: number`.
   - Keep default behavior identical for all existing callers (OCR, summary, insights, playground, etc.).
   - Include `mediaCount`, `mediaSurchargePerUnitIdr`, `mediaSurchargeIdr`, `mediaCreditPerUnit`, `mediaCreditBonus` in `pricingSnapshotJson`.
   - `bumpMonthlyAiSpendCache()` uses the final `costIdr` (including media surcharge).

### 3.5 API & UI Surfaces
1. **Tenant Bot Config API (`/api/bot/ai-config` GET & PUT):**
   - Return `hasMediaAddon` alongside `data` in GET.
   - Accept `mediaReplyEnabled?: boolean` and `maxMediaPerReply?: number` (clamped `0..2`) in PUT.
   - Allow toggling even before add-on grant? Better: reject turning `mediaReplyEnabled: true` only? Actually keep PUT saving preference safely, while runtime strictly enforces `hasMediaAddon` and UI shows locked state + upgrade notice when `!hasMediaAddon` (and superadmin/demo can always toggle).
2. **Tenant Bot UI (`src/components/bot/AiKnowledgePanel.tsx`):**
   - Add a clean "Balasan AI Bergambar (AI Media Reply)" card inside the AI Bot settings tab:
     - Shows add-on status badge (`Aktif` / `Perlu Add-on Rp 149.000/bln`).
     - Switch `mediaReplyEnabled` + selector `maxMediaPerReply` (`0`, `1`, `2`).
     - Displays clear cost note using live pricing? Keep concise: note that each sent image adds extra AI credits and surcharge (configurable by platform admin).
3. **Platform Pricing API (`/api/platform/llm-pricing` PUT & GET):**
   - Support `aiMediaSurchargeIdr`, `aiMediaCreditCost`, `aiFaqMediaSurchargeIdr` on both global and tenant override rules (`upsertAiPricingRule` + `resolveEffectiveAiPricing`).
   - Log changes in `summarizePricingChange()` for audit notice.
4. **Platform Pricing UI (`LlmGlobalPricingCard.tsx` & `LlmTenantPricingCard.tsx`):**
   - Add fieldset **"AI Media Reply (Gambar)"** with 3 inputs (`aiMediaSurchargeIdr`, `aiMediaCreditCost`, `aiFaqMediaSurchargeIdr`).
   - Add the same 3 optional override inputs (blank = inherit global) in `LlmTenantPricingCard.tsx` modal/form + table summary chips so superadmin can easily charge different rates per tenant.

### 3.6 Data & Media Cleanup on `PintaSend Demo`
1. Delete the 5 duplicate `persona-template:hotel_ayani` entries and the 1 duplicate `Profil, Lokasi & Kontak Resmi` entry (`01a2d53e-6c29-7067-9921-e9ca93c870d8`) on `PintaSend Demo` (`00000000-0000-7000-8000-000000000001`).
2. Re-compress `ayani-ayani-ballroom.jpg` (`392.5 KB` → target `≤150 KB`, JPEG quality ~72–78, max width 1280px) and re-upload to R2 `pintasend-media` at `kb/00000000-0000-7000-8000-000000000001/ayani-ayani-ballroom.jpg`.
3. Invalidate KV caches (`tenant:00000000-0000-7000-8000-000000000001:config`, `tenant:cfg:...:ai_bot`, `tenant:cfg:...:ai_kb_active`, `platform:ai:pricing_rules`).

## 4. Error Handling & Edge Cases
- **Image send fails after LLM selects images:** `sendReplyWithOptionalMedia()` falls back to text-only and returns `{ sent: true, sentMediaCount: 0 }` → tenant is charged `0` media surcharge and `0` bonus credit.
- **Image 1 succeeds, Image 2 fails:** returns `{ sent: true, sentMediaCount: 1 }` → tenant is charged for exactly `1` image.
- **LLM returns invalid alias (e.g. `M99`) or fabricated URL:** `resolveMediaAliasesAndUrls()` ignores unknown items silently.
- **Tenant lacks `ai_media_reply` add-on:** prompt has 0 media lines, 0 media rules, 0 extra tokens, and `faq_instant` sends text-only (`sentMediaCount = 0`).
- **Missing pricing columns in older tests/DB fallback:** `resolveEffectiveAiPricing()` falls back cleanly to defaults (`150`, `1`, `50`).
- **Negative / NaN pricing inputs:** normalizers clamp surcharge IDR to integers `0..100_000` and credit cost to `0..10` (2 decimals).

## 5. Testing Strategy
- `src/lib/ai/knowledgeMedia.test.ts`: alias map encoding, case-insensitive `M1` resolution, full URL backwards compat, unknown alias rejection, deduplication, `maxItems` clamping.
- `src/lib/ai/modelAliases.test.ts`: `aiMediaSurchargeIdr`, `aiMediaCreditCost`, `aiFaqMediaSurchargeIdr` normalization, global default fallback, per-tenant override inheritance, change summary.
- `src/lib/ai/gemini.test.ts`: `recordAiUsage()` with `mediaCount = 0/1/2` for `auto_reply` (token + surcharge + credit weight bonus) and `faq_instant` (0 vs Rp 50/img, weight 0), snapshot JSON fields, spend cache bump.
- `src/lib/ai/autoResponder.test.ts`:
  - Gating: no `ai_media_reply` add-on → no media block in prompt, no images sent.
  - `mediaReplyEnabled: false` or `maxMediaPerReply: 0` → no media block, no images sent.
  - Short alias `M1` in prompt & resolved back to R2 URL before send.
  - `selectRelevantKnowledge` called with limit `5`.
  - Partial/full send failure charges strictly `sentMediaCount` (`0` on fallback, `1` when 2nd fails, `2` when both succeed).
  - `faq_instant` with image charges `aiFaqMediaSurchargeIdr` (`50`), without image charges `0`.
- `src/app/api/platform/llm-pricing/route.test.ts`: global & per-tenant override persistence and normalization for the 3 new media fields.
- TypeScript check (`npx tsc --noEmit`), scoped ESLint, clean detached worktree build + deploy, and live verification.
