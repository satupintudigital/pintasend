# LLM Pricing Snapshot & Tenant Notice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lock AI usage cost per request via snapshot columns in `AiUsageLog` so future pricing changes never alter past usage/billing, and notify affected tenants via a dismissible banner in the AI Usage tab when pricing changes.

**Architecture:** `recordAiUsage` computes and stores `costUsd`, `costIdr`, and `pricingSnapshotJson` at write time (D1 & Neon). `getAiUsageSummary` sums/displays stored snapshots with fallback to `estimateAiTokenCost` only for legacy `NULL` rows. Platform pricing/model updates write sanitized change records to `AiPricingChangeLog`, evaluated against `AiPricingNoticeAck` when tenants fetch `/api/bot/ai-usage`.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Neon PostgreSQL, Cloudflare D1, Cloudflare KV, Vitest.

## Global Constraints

- Never expose real vendor/model names (e.g., `gemini-*`, `openai`, `anthropic`) to tenant-facing UI, API responses, or `AiPricingChangeLog.summaryText`; always use alias (`displayName`, e.g. `Basic LLM`).
- Legacy `AiUsageLog` rows where `costUsd IS NULL` must fall back to `estimateAiTokenCost(...)` so historical totals do not drop to zero.
- Both Cloudflare D1 (`PINTSEND_CHAT_DB`) and Neon PostgreSQL (`DATABASE_URL`) must have matching `AiUsageLog` snapshot columns.

---

### Task 1: DB Migrations & Schema (`AiUsageLog` Snapshot + Pricing Change Log)

**Files:**
- Create: `prisma/migrations/2026-12-18-ai-pricing-snapshot.sql`
- Create: `prisma/migrations/d1-2026-12-18-ai-pricing-snapshot.sql`
- Modify: `prisma/d1-chat-schema.sql:134-152`
- Modify: `prisma/schema.prisma:861-885`

**Interfaces:**
- Produces SQL tables/columns:
  - `AiUsageLog`: `costUsd` (`DOUBLE PRECISION`/`REAL`), `costIdr` (`INTEGER`), `pricingSnapshotJson` (`TEXT`)
  - `AiPricingChangeLog`: `id`, `scope`, `tenantId`, `modelDisplay`, `summaryText`, `previousJson`, `nextJson`, `createdAt`
  - `AiPricingNoticeAck`: `tenantId`, `lastAckChangeId`, `ackByUserId`, `ackAt`

- [ ] **Step 1: Create Neon migration SQL** (`prisma/migrations/2026-12-18-ai-pricing-snapshot.sql`) with `ALTER TABLE "AiUsageLog" ADD COLUMN IF NOT EXISTS ...` and `CREATE TABLE IF NOT EXISTS "AiPricingChangeLog"` + `"AiPricingNoticeAck"`.
- [ ] **Step 2: Create D1 migration SQL** (`prisma/migrations/d1-2026-12-18-ai-pricing-snapshot.sql`) with `ALTER TABLE "AiUsageLog" ADD COLUMN "costUsd" REAL`, `"costIdr" INTEGER`, `"pricingSnapshotJson" TEXT`, and update `prisma/d1-chat-schema.sql` + `prisma/schema.prisma`.
- [ ] **Step 3: Apply migrations** to Neon (`npx prisma db execute` or migration runner) and D1 (`npx wrangler d1 execute pintasend-chat --remote --file=...`).

---

### Task 2: Snapshot Cost in `recordAiUsage` & `getAiUsageSummary`

**Files:**
- Modify: `src/lib/ai/gemini.ts:230-280`
- Modify: `src/lib/ai/knowledgeStore.ts:320-651`
- Test: `src/lib/ai/pricingSnapshot.test.ts`

**Interfaces:**
- Consumes: `listLlmModelMappings()`, `resolveMaskedModel()`, `resolveEffectiveAiPricing()` from `src/lib/ai/modelAliases.ts`, `estimateAiTokenCost()` from `src/lib/ai/knowledgeStore.ts`
- Produces:
  - `recordAiUsage(...)` populates `costUsd`, `costIdr`, `pricingSnapshotJson` in `AiUsageLog`
  - `getAiUsageSummary(...)` aggregates `COALESCE(costUsd, ...)` / `COALESCE(costIdr, ...)` so snapshotted logs remain immutable across pricing changes

- [ ] **Step 1: Write failing tests** in `src/lib/ai/pricingSnapshot.test.ts` verifying:
  1. `recordAiUsage` computes and writes `costUsd`, `costIdr`, and `pricingSnapshotJson` using active pricing.
  2. `getAiUsageSummary` uses stored `costUsd`/`costIdr` for snapshotted rows even when current pricing changes, and falls back to `estimateAiTokenCost` for legacy `NULL` rows.
- [ ] **Step 2: Run test to verify it fails** (`npx vitest run src/lib/ai/pricingSnapshot.test.ts`).
- [ ] **Step 3: Implement** snapshot computation in `recordAiUsage` (`src/lib/ai/gemini.ts`) and snapshot-aware aggregation/log mapping in `getAiUsageSummary` (`src/lib/ai/knowledgeStore.ts`) for both D1 and Neon branches.
- [ ] **Step 4: Run tests to verify pass** (`npx vitest run src/lib/ai/pricingSnapshot.test.ts`).

---

### Task 3: Pricing Change Logging & Tenant Notice API

**Files:**
- Modify: `src/lib/ai/modelAliases.ts:77-343`
- Modify: `src/app/api/bot/ai-usage/route.ts:1-24`
- Create: `src/app/api/bot/ai-usage/ack-pricing/route.ts`
- Test: `src/lib/ai/pricingNotice.test.ts`

**Interfaces:**
- Produces in `src/lib/ai/modelAliases.ts`:
  - `AiPricingNotice` type: `{ changeId: string; scope: "global" | "tenant" | "model"; summaryText: string; createdAt: string }`
  - `getLatestPricingNoticeForTenant(tenantId: string): Promise<AiPricingNotice | null>`
  - `acknowledgePricingNotice(tenantId: string, changeId: string, userId?: string | null): Promise<void>`
- Produces in `GET /api/bot/ai-usage`: `data.pricingNotice: AiPricingNotice | null`
- Produces in `POST /api/bot/ai-usage/ack-pricing`: `{ changeId: string }` -> `{ ok: true }`

- [ ] **Step 1: Write failing tests** in `src/lib/ai/pricingNotice.test.ts` verifying:
  1. `getLatestPricingNoticeForTenant` returns `global` notice for tenants without custom rule, ignores `global` notice for tenants with custom rule, and returns `null` after `acknowledgePricingNotice` with matching `changeId`.
  2. `summaryText` never exposes raw `realModel` names.
- [ ] **Step 2: Run test to verify it fails** (`npx vitest run src/lib/ai/pricingNotice.test.ts`).
- [ ] **Step 3: Implement** change-logging in `upsertAiPricingRule`, `deleteTenantAiPricingRule`, `updateLlmModelMapping`, plus `getLatestPricingNoticeForTenant` & `acknowledgePricingNotice` in `src/lib/ai/modelAliases.ts`, wire into `GET /api/bot/ai-usage`, and create `POST /api/bot/ai-usage/ack-pricing`.
- [ ] **Step 4: Run tests to verify pass** (`npx vitest run src/lib/ai/pricingNotice.test.ts`).

---

### Task 4: AI Usage Banner UI, Full Verification & Deploy

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx` (UsageState interface + dismissible pricing notice banner in AI Usage tab)

- [ ] **Step 1: Update `AiKnowledgePanel.tsx`** to read `usage.pricingNotice` and render a dismissible info banner above the AI Usage summary cards with a `"Saya Mengerti"` button calling `POST /api/bot/ai-usage/ack-pricing`.
- [ ] **Step 2: Run ESLint & Vitest** on all touched files.
- [ ] **Step 3: Build & Deploy** (`$env:NEXT_PUBLIC_REALTIME_WS_URL = "wss://realtime-hub-pintasend.satupintudigital.workers.dev"; npm run deploy`) and run live endpoint smoke checks.
