# LLM Tenant & Superadmin Fallback Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable tenants (`/bot`) and Superadmin (`/platform/llm-models`) to configure primary and fallback LLM models per tenant with predictable precedence, strict whitelabeling, and dynamic visibility whenever at least 2 active models exist.

**Architecture:** Add nullable `ON DELETE SET NULL` foreign keys (`AiBotConfig.primaryModelId`, `AiBotConfig.fallbackModelId`, `AiPricingRule.fallbackModelId`) in Neon/Postgres, reusing existing Cloudflare KV caches. Extend `resolveLlmTarget` in `src/lib/ai/modelRouter.ts` so tenant choices override Superadmin rules, which override feature routes, while always guarding against inactive models and self-fallback. Expose a strictly whitelabeled `GET /api/bot/ai-models` endpoint for `/bot`, validate pairs on both `PUT /api/bot/ai-config` and `PUT /api/platform/llm-pricing`, and wire the selectors into `AiKnowledgePanel.tsx`, `LlmTenantPricingCard.tsx`, and `LlmFeatureRoutesCard.tsx`.

**Tech Stack:** Next.js App Router, TypeScript, Prisma + Neon Postgres, Cloudflare Workers + OpenNext + KV, Vitest, ESLint, Phosphor Icons, Tailwind CSS.

## Global Constraints

- Never hardcode model names, provider names, rates, or `GEMINI_MODEL` env fallback; all models come dynamically from `LlmModelMapping`.
- Tenant-facing endpoints (`/api/bot/ai-models`, `/api/bot/ai-config`) MUST be strictly whitelabeled — never expose `provider`, `realModel`, `inputCostPer1MUsd`, `outputCostPer1MUsd`, `realInputCostPer1MUsd`, `realOutputCostPer1MUsd`, `baseUrl`, `apiKeyEnv`, `fxBaseRate`, or `fxSellRate`.
- Show the **Model Fallback** selector whenever `activeModels.length >= 2`, excluding the selected/effective primary model.
- Do not emit `AiPricingChangeLog` notice entries for `fallbackModelId`-only changes.
- Stage explicit file paths only (`git add <file> ...`); never use `git add .` (unrelated pre-existing dirty files exist in `wavio/`).
- Shell is Windows PowerShell 5.1 (`;` instead of `&&`). Run `npm run build` (with `NEXT_PUBLIC_REALTIME_WS_URL='wss://ws.pintasend.id'`) and `wrangler`/`opennextjs-cloudflare deploy` outside the sandbox when required on Windows.
- Never print secrets from `.env` or `.open-next/cloudflare/next-env.mjs`.
- Spec reference: `docs/superpowers/specs/2026-12-27-llm-fallback-model-design.md`.

---

## File Structure

- **Create:** `prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql` — idempotent Neon SQL migration adding the 3 nullable FK columns.
- **Modify:** `prisma/schema.prisma` — add `primaryModelId`/`fallbackModelId` on `AiBotConfig`, `fallbackModelId` on `AiPricingRule`, reverse relations on `LlmModelMapping`.
- **Modify:** `src/lib/ai/knowledgeStore.ts` — extend `AiBotConfigRecord`, `DEFAULT_CONFIG`, `getAiBotConfig`, and `upsertAiBotConfig`.
- **Modify:** `src/lib/ai/modelAliases.ts` — extend `AiPricingRule`, `EffectiveAiPricing`, `PRICING_RULE_COLUMNS`, `listAiPricingRules`, `upsertAiPricingRule`, `resolveEffectiveAiPricing`.
- **Modify:** `src/lib/ai/modelRouter.ts` & `src/lib/ai/modelRouter.test.ts` — update `resolveLlmTarget` precedence and fallback cascade.
- **Create:** `src/app/api/bot/ai-models/route.ts` & `src/app/api/bot/ai-models/route.test.ts` — whitelabeled active model list for tenants.
- **Modify:** `src/app/api/bot/ai-config/route.ts` & **Create:** `src/app/api/bot/ai-config/route.test.ts` — accept/validate `primaryModelId` & `fallbackModelId`.
- **Modify:** `src/app/api/platform/llm-pricing/route.ts` & **Create:** `src/app/api/platform/llm-pricing/route.test.ts` — accept/validate `fallbackModelId` on tenant rules.
- **Modify:** `src/components/bot/AiKnowledgePanel.tsx` — add **"Model Asisten AI"** section in tab `ai`.
- **Modify:** `src/components/platform/llm/LlmTenantPricingCard.tsx` — add **Model Fallback Tenant** select and table/mobile display.
- **Modify:** `src/components/platform/llm/LlmFeatureRoutesCard.tsx` — filter out selected primary model from fallback options and auto-clear on collision.

---

### Task 1: Schema, Migration, & Store Extensions

**Files:**
- Modify: `prisma/schema.prisma:836-856`, `prisma/schema.prisma:924-965`
- Create: `prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql`
- Modify: `src/lib/ai/knowledgeStore.ts:32-222`
- Modify: `src/lib/ai/modelAliases.ts:352-667`

**Interfaces:**
- Produces:
  - `AiBotConfigRecord.primaryModelId: string | null`
  - `AiBotConfigRecord.fallbackModelId: string | null`
  - `AiPricingRule.fallbackModelId?: string | null`
  - `EffectiveAiPricing.fallbackModelId?: string | null`
  - `upsertAiPricingRule(input: { ..., fallbackModelId?: string | null }): Promise<AiPricingRule | null>`

- [ ] **Step 1: Update `prisma/schema.prisma` models**

In `model AiBotConfig` (after `fallbackWhatsappMode`):
```prisma
  primaryModelId         String?
  primaryModel           LlmModelMapping? @relation("BotPrimaryModel", fields: [primaryModelId], references: [id], onDelete: SetNull)
  fallbackModelId        String?
  fallbackModel          LlmModelMapping? @relation("BotFallbackModel", fields: [fallbackModelId], references: [id], onDelete: SetNull)
```

In `model LlmModelMapping` (after `fallbackRoutes`):
```prisma
  botPrimaryConfigs      AiBotConfig[]         @relation("BotPrimaryModel")
  botFallbackConfigs     AiBotConfig[]         @relation("BotFallbackModel")
  fallbackForRules       AiPricingRule[]       @relation("FallbackRuleModel")
```

In `model AiPricingRule` (after `defaultModel`):
```prisma
  fallbackModelId        String?
  fallbackModel          LlmModelMapping? @relation("FallbackRuleModel", fields: [fallbackModelId], references: [id], onDelete: SetNull)
```

- [ ] **Step 2: Create idempotent migration SQL `prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql`**

```sql
-- Tenant & Superadmin LLM primary/fallback model configuration

ALTER TABLE "AiBotConfig"
  ADD COLUMN IF NOT EXISTS "primaryModelId" TEXT,
  ADD COLUMN IF NOT EXISTS "fallbackModelId" TEXT;

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "fallbackModelId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiBotConfig_primaryModelId_fkey'
  ) THEN
    ALTER TABLE "AiBotConfig"
      ADD CONSTRAINT "AiBotConfig_primaryModelId_fkey"
      FOREIGN KEY ("primaryModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiBotConfig_fallbackModelId_fkey'
  ) THEN
    ALTER TABLE "AiBotConfig"
      ADD CONSTRAINT "AiBotConfig_fallbackModelId_fkey"
      FOREIGN KEY ("fallbackModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiPricingRule_fallbackModelId_fkey'
  ) THEN
    ALTER TABLE "AiPricingRule"
      ADD CONSTRAINT "AiPricingRule_fallbackModelId_fkey"
      FOREIGN KEY ("fallbackModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;
END $$;
```

- [ ] **Step 3: Extend `src/lib/ai/knowledgeStore.ts`**

Add `primaryModelId: string | null` and `fallbackModelId: string | null` to `AiBotConfigRecord` and `DEFAULT_CONFIG` (default `null`).

In `getAiBotConfig`:
- Default parsed cache entries cleanly:
  ```ts
  primaryModelId: typeof parsed.primaryModelId === "string" && parsed.primaryModelId.trim() ? parsed.primaryModelId.trim() : null,
  fallbackModelId: typeof parsed.fallbackModelId === "string" && parsed.fallbackModelId.trim() ? parsed.fallbackModelId.trim() : null,
  ```
- Extend row type and SQL `SELECT` with `"primaryModelId", "fallbackModelId"`.
- Map `primaryModelId: row.primaryModelId || null` and `fallbackModelId: row.fallbackModelId || null`.

In `upsertAiBotConfig`:
- Compute:
  ```ts
  primaryModelId:
    input.primaryModelId !== undefined
      ? input.primaryModelId?.trim() || null
      : current.primaryModelId,
  fallbackModelId:
    input.fallbackModelId !== undefined
      ? input.fallbackModelId?.trim() || null
      : current.fallbackModelId,
  ```
- Extend SQL `INSERT` columns (`"primaryModelId", "fallbackModelId"`), placeholders (`$15, $16`), `ON CONFLICT ("tenantId") DO UPDATE SET` (`"primaryModelId" = EXCLUDED."primaryModelId", "fallbackModelId" = EXCLUDED."fallbackModelId"`), and parameter array (`next.primaryModelId, next.fallbackModelId`).

- [ ] **Step 4: Extend `src/lib/ai/modelAliases.ts`**

- Add `fallbackModelId?: string | null;` to `AiPricingRule` and `EffectiveAiPricing`.
- Add `"fallbackModelId"` to `PRICING_RULE_COLUMNS`.
- Add `r."fallbackModelId"` to the `SELECT` query in `listAiPricingRules()` and `fallbackModelId: null` to both fallback `globalRule` objects.
- Add `fallbackModelId?: string | null;` to `upsertAiPricingRule` input, normalize `const fallbackModelId = input.fallbackModelId?.trim() || null;`, and include `"fallbackModelId"` in both global and tenant `INSERT`/`ON CONFLICT DO UPDATE` statements and parameter arrays. Do **not** touch `buildRuleDiffSummary` (no pricing notice log for fallback model changes).
- In `resolveEffectiveAiPricing`:
  - tenant branch: `fallbackModelId: tenantRule.fallbackModelId ?? globalRule?.fallbackModelId ?? null`
  - global branch: `fallbackModelId: globalRule.fallbackModelId ?? null`
  - default branch: `fallbackModelId: null`

- [ ] **Step 5: Verify schema & types compile**

Run in `E:\Project\Satu Pintu Digital\wavio`:
`npx tsc --noEmit`
Expected: exit 0 (no TypeScript errors).

- [ ] **Step 6: Commit Task 1**

```powershell
git add prisma/schema.prisma prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql src/lib/ai/knowledgeStore.ts src/lib/ai/modelAliases.ts
git commit -m "feat(llm-fallback): add DB schema, migration, and store support for tenant fallback models"
```

---

### Task 2: Routing Precedence in `modelRouter.ts` (TDD)

**Files:**
- Modify: `src/lib/ai/modelRouter.ts:1-115`
- Modify: `src/lib/ai/modelRouter.test.ts`

**Interfaces:**
- Consumes: `getAiBotConfig(tenantId: string)` from `./knowledgeStore`, `listAiPricingRules()`, `listAiFeatureModelRoutes()`, `listLlmModelMappings()` from `./modelAliases`
- Produces: updated `resolveLlmTarget(input?: ResolveLlmTargetInput): Promise<ResolvedLlmTargets | null>`

- [ ] **Step 1: Add failing tests in `src/lib/ai/modelRouter.test.ts`**

Add mock for `./knowledgeStore`:
```ts
const mocks = vi.hoisted(() => ({
  listLlmModelMappings: vi.fn<() => Promise<LlmModelMapping[]>>(),
  listAiPricingRules: vi.fn<() => Promise<{ globalRule: AiPricingRule; tenantRules: AiPricingRule[] }>>(),
  listAiFeatureModelRoutes: vi.fn<() => Promise<AiFeatureRouteRecord[]>>(),
  getAiBotConfig: vi.fn(),
  executeLlmTarget: vi.fn(),
}));

vi.mock("./knowledgeStore", () => ({
  getAiBotConfig: mocks.getAiBotConfig,
}));
```
In `beforeEach`, set default:
```ts
mocks.getAiBotConfig.mockResolvedValue({
  tenantId: "t1",
  primaryModelId: null,
  fallbackModelId: null,
});
```
Add these test cases:
```ts
  it("prioritizes tenant AiBotConfig primary and fallback over AiPricingRule and AiFeatureModelRoute", async () => {
    const mBotPrimary = makeModel({ id: "mBotP", realModel: "bot-primary" });
    const mBotFallback = makeModel({ id: "mBotF", realModel: "bot-fallback" });
    const mAdminPrimary = makeModel({ id: "mAdmP", realModel: "admin-primary" });
    const mAdminFallback = makeModel({ id: "mAdmF", realModel: "admin-fallback" });
    const mFeatPrimary = makeModel({ id: "mFeatP", realModel: "feat-primary" });
    const mFeatFallback = makeModel({ id: "mFeatF", realModel: "feat-fallback" });
    mocks.listLlmModelMappings.mockResolvedValue([
      mBotPrimary, mBotFallback, mAdminPrimary, mAdminFallback, mFeatPrimary, mFeatFallback,
    ]);
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "mBotP",
      fallbackModelId: "mBotF",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: "mAdmP", fallbackModelId: "mAdmF" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "mFeatP", fallbackModelId: "mFeatF", updatedAt: "" },
    ]);

    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(resolved?.primary.id).toBe("mBotP");
    expect(resolved?.fallback?.id).toBe("mBotF");
  });

  it("cascades fallback from AiBotConfig -> AiPricingRule -> AiFeatureModelRoute and prevents self-fallback", async () => {
    const m1 = makeModel({ id: "m1", realModel: "model-1" });
    const m2 = makeModel({ id: "m2", realModel: "model-2" });
    const m3 = makeModel({ id: "m3", realModel: "model-3" });
    mocks.listLlmModelMappings.mockResolvedValue([m1, m2, m3]);

    // Bot sets primary=m1, fallback=m1 (self) -> skip to Admin fallback m2
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: "m1",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: null, fallbackModelId: "m2" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m3", fallbackModelId: "m3", updatedAt: "" },
    ]);

    const res1 = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(res1?.primary.id).toBe("m1");
    expect(res1?.fallback?.id).toBe("m2");

    // Bot fallback inactive/unknown, Admin fallback equals primary m1 -> fall through to Feature fallback m3
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: "deleted-id",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: null, fallbackModelId: "m1" }],
    });

    const res2 = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(res2?.primary.id).toBe("m1");
    expect(res2?.fallback?.id).toBe("m3");
  });
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/ai/modelRouter.test.ts`
Expected: FAIL (new precedence tests fail because `getAiBotConfig` is not consulted yet).

- [ ] **Step 3: Implement updated `resolveLlmTarget` in `src/lib/ai/modelRouter.ts`**

Import `getAiBotConfig` from `./knowledgeStore`. Replace the resolution block in `resolveLlmTarget`:
```ts
  let primaryModel: LlmModelMapping | undefined;
  let botConfig: { primaryModelId: string | null; fallbackModelId: string | null } | null = null;
  let tenantRule: { defaultModelId?: string | null; fallbackModelId?: string | null } | undefined;
  let route: { modelId: string; fallbackModelId: string | null } | undefined;

  // 1. Explicit modelId (if active)
  if (input.modelId) {
    primaryModel = byId.get(input.modelId);
  }

  // 2. Tenant AiBotConfig (from /bot)
  if (input.tenantId) {
    botConfig = await getAiBotConfig(input.tenantId).catch(() => null);
    if (!primaryModel && botConfig?.primaryModelId) {
      primaryModel = byId.get(botConfig.primaryModelId);
    }
  }

  // 3. Superadmin AiPricingRule for tenant
  if (input.tenantId && (!primaryModel || !botConfig?.fallbackModelId)) {
    const { tenantRules } = await listAiPricingRules();
    tenantRule = tenantRules.find((r) => r.tenantId === input.tenantId);
    if (!primaryModel && tenantRule?.defaultModelId) {
      primaryModel = byId.get(tenantRule.defaultModelId);
    }
  }

  // 4. Feature route
  if (input.feature) {
    const routes = await listAiFeatureModelRoutes();
    route = routes.find((r) => r.feature === input.feature);
    if (!primaryModel && route?.modelId) {
      primaryModel = byId.get(route.modelId);
    }
  }

  // 5. Global isDefault && isActive
  if (!primaryModel) {
    primaryModel = activeMappings.find((m) => m.isDefault);
  }

  // 6. First active model (ordered by createdAt ASC)
  if (!primaryModel) {
    primaryModel = activeMappings[0];
  }

  if (!primaryModel) return null;

  // Fallback precedence: AiBotConfig -> AiPricingRule -> AiFeatureModelRoute
  // Only accept active models distinct from resolved primaryModel.
  const pickFallback = (id: string | null | undefined): LlmModelMapping | undefined => {
    if (!id) return undefined;
    const candidate = byId.get(id);
    if (!candidate || candidate.id === primaryModel.id) return undefined;
    return candidate;
  };

  const fallbackModel =
    pickFallback(botConfig?.fallbackModelId) ??
    pickFallback(tenantRule?.fallbackModelId) ??
    pickFallback(route?.fallbackModelId);

  return {
    primary: toTarget(primaryModel),
    fallback: fallbackModel ? toTarget(fallbackModel) : null,
  };
```

Also note: in the case where `botConfig.fallbackModelId` was set to `primaryModel.id` (self-fallback), `tenantRule` should still be loaded if we skipped it! So change the condition for loading `tenantRules` to:
```ts
  if (input.tenantId) {
    const needTenantRule =
      !primaryModel ||
      !botConfig?.fallbackModelId ||
      botConfig.fallbackModelId === primaryModel?.id ||
      !byId.has(botConfig.fallbackModelId);
    if (needTenantRule) {
      const { tenantRules } = await listAiPricingRules();
      tenantRule = tenantRules.find((r) => r.tenantId === input.tenantId);
      if (!primaryModel && tenantRule?.defaultModelId) {
        primaryModel = byId.get(tenantRule.defaultModelId);
      }
    }
  }
```

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/lib/ai/modelRouter.test.ts`
Expected: PASS (check if existing test line 69 `"unknown"` vs `"custom"` fails — if it's pre-existing unrelated behavior, note it; do not silently change unrelated contract).

- [ ] **Step 5: Commit Task 2**

```powershell
git add src/lib/ai/modelRouter.ts src/lib/ai/modelRouter.test.ts
git commit -m "feat(llm-fallback): prioritize tenant AiBotConfig over pricing rule and feature route with self-fallback guard"
```

---

### Task 3: Whitelabeled `GET /api/bot/ai-models` Endpoint (TDD)

**Files:**
- Create: `src/app/api/bot/ai-models/route.ts`
- Create: `src/app/api/bot/ai-models/route.test.ts`

**Interfaces:**
- Consumes: `auth()`, `parsePrincipal()`, `hasPermission()`, `unauthorized()`, `forbidden()`, `listLlmModelMappings()`
- Produces: `GET /api/bot/ai-models` returning `{ ok: true, models: Array<{ id: string; displayName: string; isDefault: boolean }> }`

- [ ] **Step 1: Write failing test `src/app/api/bot/ai-models/route.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/modelAliases", () => ({ listLlmModelMappings: vi.fn() }));

describe("GET /api/bot/ai-models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 when user lacks bot:manage", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "agent" },
    } as never);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("returns only active models with strictly whitelabeled keys", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      {
        id: "m1",
        provider: "google",
        realModel: "gemini-3.1-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 5,
        outputCostPer1MUsd: 10,
        realInputCostPer1MUsd: 0.25,
        realOutputCostPer1MUsd: 1.5,
        isDefault: true,
        baseUrl: "https://secret.example",
        apiKeyEnv: "GEMINI_API_KEY",
        isActive: true,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "m2",
        provider: "openai",
        realModel: "gpt-secret",
        displayName: "Hidden LLM",
        inputCostPer1MUsd: 1,
        outputCostPer1MUsd: 2,
        realInputCostPer1MUsd: 0.5,
        realOutputCostPer1MUsd: 1,
        isDefault: false,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: false,
        createdAt: "",
        updatedAt: "",
      },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; models: Array<Record<string, unknown>> };
    expect(json.ok).toBe(true);
    expect(json.models).toEqual([{ id: "m1", displayName: "Basic LLM", isDefault: true }]);
    expect(Object.keys(json.models[0]).sort()).toEqual(["displayName", "id", "isDefault"]);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/app/api/bot/ai-models/route.test.ts`
Expected: FAIL (cannot resolve `./route`).

- [ ] **Step 3: Implement `src/app/api/bot/ai-models/route.ts`**

```ts
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat daftar model AI.");
  }

  try {
    const mappings = await listLlmModelMappings();
    // Strictly whitelabel: never expose provider, realModel, costs, baseUrl, or apiKeyEnv.
    const models = mappings
      .filter((m) => m.isActive)
      .map((m) => ({
        id: m.id,
        displayName: m.displayName,
        isDefault: Boolean(m.isDefault),
      }));
    return Response.json({ ok: true, models });
  } catch (err) {
    console.error("api/bot/ai-models GET:", err);
    return Response.json({ error: "Gagal memuat daftar model AI" }, { status: 500 });
  }
}
```

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/app/api/bot/ai-models/route.test.ts`
Expected: PASS (3/3).

- [ ] **Step 5: Commit Task 3**

```powershell
git add src/app/api/bot/ai-models/route.ts src/app/api/bot/ai-models/route.test.ts
git commit -m "feat(llm-fallback): add whitelabeled GET /api/bot/ai-models endpoint"
```

---

### Task 4: Validation on `PUT /api/bot/ai-config` & `PUT /api/platform/llm-pricing` (TDD)

**Files:**
- Modify: `src/app/api/bot/ai-config/route.ts`
- Create: `src/app/api/bot/ai-config/route.test.ts`
- Modify: `src/app/api/platform/llm-pricing/route.ts`
- Create: `src/app/api/platform/llm-pricing/route.test.ts`

**Interfaces:**
- Consumes: `getAiBotConfig`, `upsertAiBotConfig`, `listLlmModelMappings`, `upsertAiPricingRule`
- Produces: validated `primaryModelId`/`fallbackModelId` on tenant `ai-config` and `defaultModelId`/`fallbackModelId` on platform `llm-pricing`

- [ ] **Step 1: Write failing tests `src/app/api/bot/ai-config/route.test.ts` and `src/app/api/platform/llm-pricing/route.test.ts`**

`src/app/api/bot/ai-config/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { getAiBotConfig, upsertAiBotConfig } from "@/lib/ai/knowledgeStore";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ queryOne: vi.fn().mockResolvedValue({ name: "Tenant A" }) }));
vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: vi.fn(),
  upsertAiBotConfig: vi.fn(),
}));
vi.mock("@/lib/ai/modelAliases", () => ({ listLlmModelMappings: vi.fn() }));

const activeModels = [
  { id: "m1", isActive: true, displayName: "Basic LLM" },
  { id: "m2", isActive: true, displayName: "Medium LLM" },
  { id: "mOff", isActive: false, displayName: "Disabled LLM" },
];

const req = (body: unknown) =>
  new Request("http://localhost/api/bot/ai-config", {
    method: "PUT",
    body: JSON.stringify(body),
  });

describe("PUT /api/bot/ai-config model validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue(activeModels as never);
    vi.mocked(getAiBotConfig).mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: null,
    } as never);
    vi.mocked(upsertAiBotConfig).mockImplementation(async (_t, patch) => ({
      tenantId: "t1",
      primaryModelId: patch.primaryModelId ?? null,
      fallbackModelId: patch.fallbackModelId ?? null,
    }) as never);
  });

  it("rejects inactive or unknown model ID with 400", async () => {
    const res = await PUT(req({ primaryModelId: "mOff" }));
    expect(res.status).toBe(400);
    expect(upsertAiBotConfig).not.toHaveBeenCalled();
  });

  it("rejects equal primary and fallback (both sent or against stored value)", async () => {
    const res1 = await PUT(req({ primaryModelId: "m2", fallbackModelId: "m2" }));
    expect(res1.status).toBe(400);

    const res2 = await PUT(req({ fallbackModelId: "m1" }));
    expect(res2.status).toBe(400);
    expect(upsertAiBotConfig).not.toHaveBeenCalled();
  });

  it("saves valid primaryModelId and fallbackModelId and treats empty string as null", async () => {
    const res = await PUT(req({ primaryModelId: "m2", fallbackModelId: "m1" }));
    expect(res.status).toBe(200);
    expect(upsertAiBotConfig).toHaveBeenCalledWith("t1", {
      primaryModelId: "m2",
      fallbackModelId: "m1",
    });

    const resClear = await PUT(req({ primaryModelId: "", fallbackModelId: "" }));
    expect(resClear.status).toBe(200);
    expect(upsertAiBotConfig).toHaveBeenCalledWith("t1", {
      primaryModelId: null,
      fallbackModelId: null,
    });
  });
});
```

`src/app/api/platform/llm-pricing/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { listAiPricingRules, listLlmModelMappings, upsertAiPricingRule } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/modelAliases", () => ({
  deleteTenantAiPricingRule: vi.fn(),
  listAiPricingRules: vi.fn(),
  listLlmModelMappings: vi.fn(),
  upsertAiPricingRule: vi.fn(),
}));

const req = (body: unknown) =>
  new Request("http://localhost/api/platform/llm-pricing", {
    method: "PUT",
    body: JSON.stringify(body),
  });

describe("PUT /api/platform/llm-pricing fallbackModelId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "pa1", role: "platform_admin" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      { id: "m1", isActive: true },
      { id: "m2", isActive: true },
      { id: "mOff", isActive: false },
    ] as never);
    vi.mocked(upsertAiPricingRule).mockResolvedValue({ id: "r1" } as never);
    vi.mocked(listAiPricingRules).mockResolvedValue({
      globalRule: { usdToIdrRate: 16000, fxRateMode: "manual", fxBufferPercent: 5 },
      tenantRules: [],
    } as never);
  });

  it("rejects inactive fallbackModelId and equal default/fallback with 400", async () => {
    const rInactive = await PUT(req({ tenantId: "t1", fallbackModelId: "mOff" }));
    expect(rInactive.status).toBe(400);

    const rEqual = await PUT(req({ tenantId: "t1", defaultModelId: "m1", fallbackModelId: "m1" }));
    expect(rEqual.status).toBe(400);
    expect(upsertAiPricingRule).not.toHaveBeenCalled();
  });

  it("passes fallbackModelId to upsertAiPricingRule for tenant and nulls it for global", async () => {
    const rTenant = await PUT(
      req({ tenantId: "t1", defaultModelId: "m2", fallbackModelId: "m1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(rTenant.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", defaultModelId: "m2", fallbackModelId: "m1" }),
    );

    const rGlobal = await PUT(
      req({ tenantId: null, defaultModelId: "m2", fallbackModelId: "m1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(rGlobal.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: null, fallbackModelId: null }),
    );
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/app/api/bot/ai-config/route.test.ts src/app/api/platform/llm-pricing/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `src/app/api/bot/ai-config/route.ts` and `src/app/api/platform/llm-pricing/route.ts`**

In `src/app/api/bot/ai-config/route.ts`:
- Import `listLlmModelMappings` from `@/lib/ai/modelAliases`.
- Accept `primaryModelId?: unknown` and `fallbackModelId?: unknown` in `raw`.
- Normalize:
  ```ts
  const hasPrimary = "primaryModelId" in raw && (raw.primaryModelId === null || typeof raw.primaryModelId === "string");
  const hasFallback = "fallbackModelId" in raw && (raw.fallbackModelId === null || typeof raw.fallbackModelId === "string");
  const nextPrimaryInput = hasPrimary
    ? typeof raw.primaryModelId === "string" && raw.primaryModelId.trim()
      ? raw.primaryModelId.trim()
      : null
    : undefined;
  const nextFallbackInput = hasFallback
    ? typeof raw.fallbackModelId === "string" && raw.fallbackModelId.trim()
      ? raw.fallbackModelId.trim()
      : null
    : undefined;
  ```
- When `nextPrimaryInput !== undefined || nextFallbackInput !== undefined`:
  - Load `listLlmModelMappings()` and build `activeIds = new Set(mappings.filter((m) => m.isActive).map((m) => m.id))`.
  - Reject with `400` if any non-null input ID is not in `activeIds`.
  - Load `current = await getAiBotConfig(principal.tenantId)` to compute `effectivePrimary` / `effectiveFallback` if only one field was supplied.
  - If `effectivePrimary && effectiveFallback && effectivePrimary === effectiveFallback`, return `400` `{ error: "Model fallback tidak boleh sama dengan model utama." }`.
- Pass conditional `...(nextPrimaryInput !== undefined ? { primaryModelId: nextPrimaryInput } : {})` and `...(nextFallbackInput !== undefined ? { fallbackModelId: nextFallbackInput } : {})` into `upsertAiBotConfig`.

In `src/app/api/platform/llm-pricing/route.ts`:
- Import `listLlmModelMappings` from `@/lib/ai/modelAliases`.
- Accept `fallbackModelId?: unknown` in `body`.
- Compute:
  ```ts
  const fallbackModelId =
    tenantId && typeof body.fallbackModelId === "string" && body.fallbackModelId.trim()
      ? body.fallbackModelId.trim()
      : null;
  ```
- When `defaultModelId || fallbackModelId`:
  - Check against active IDs from `listLlmModelMappings()`, return `400` if inactive/unknown.
  - If `defaultModelId && fallbackModelId && defaultModelId === fallbackModelId`, return `400` `{ error: "Model fallback tidak boleh sama dengan model default tenant." }`.
- Pass `fallbackModelId` to `upsertAiPricingRule`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/app/api/bot/ai-config/route.test.ts src/app/api/platform/llm-pricing/route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 4**

```powershell
git add src/app/api/bot/ai-config/route.ts src/app/api/bot/ai-config/route.test.ts src/app/api/platform/llm-pricing/route.ts src/app/api/platform/llm-pricing/route.test.ts
git commit -m "feat(llm-fallback): validate primary and fallback model IDs in bot and platform APIs"
```

---

### Task 5: Tenant & Superadmin UI

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx`
- Modify: `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`

- [ ] **Step 1: Update `src/components/bot/AiKnowledgePanel.tsx`**

- Add `primaryModelId: string | null;` and `fallbackModelId: string | null;` to `AiConfigState` (default `null` in initial `useState`).
- Add state:
  ```ts
  const [aiModels, setAiModels] = useState<Array<{ id: string; displayName: string; isDefault: boolean }>>([]);
  ```
- Inside `useEffect`, fetch `/api/bot/ai-models` alongside the existing 3 fetches (wrap with `.catch(() => null)` so a failure gracefully hides the selector without breaking `/bot`).
- Normalize `cfgRes.data` when setting `config`: ensure `primaryModelId: cfgRes.data.primaryModelId ?? null` and `fallbackModelId: cfgRes.data.fallbackModelId ?? null`.
- Inside `tab === "ai"` (right after the Persona/Channels/Escalation section and before System Prompt section), render a compact **"Model Asisten AI"** section when `aiModels.length > 0`:
  - `defaultModel = aiModels.find((m) => m.isDefault) ?? aiModels[0]`
  - `effectivePrimaryId = config.primaryModelId || defaultModel?.id || ""`
  - `fallbackCandidates = aiModels.filter((m) => m.id !== effectivePrimaryId)`
  - `<select id="ai-primary-model">` with `<option value="">Ikuti Default Platform{defaultModel ? \` (${defaultModel.displayName})\` : ""}</option>` + `aiModels` options.
    - On change:
      ```ts
      const nextPrimary = e.target.value || null;
      const nextEffective = nextPrimary || defaultModel?.id || "";
      setConfig((p) => ({
        ...p,
        primaryModelId: nextPrimary,
        fallbackModelId: p.fallbackModelId === nextEffective ? null : p.fallbackModelId,
      }));
      ```
  - Render **Model Fallback** `<select id="ai-fallback-model">` whenever `aiModels.length >= 2`:
    - `<option value="">Ikuti Default / Tanpa Fallback Khusus</option>` + `fallbackCandidates` options.
    - Helper text: `"Otomatis beralih ke model cadangan bila model utama mengalami gangguan, timeout, atau limit. Berlaku untuk asisten chat dan semua generator AI."`
  - Strictly whitelabel: only `displayName` is shown.

- [ ] **Step 2: Update `src/components/platform/llm/LlmTenantPricingCard.tsx`**

- Add `fallbackModelId: string;` to `TenantDraft` and initialize it in `draftFromRule` (`""` when missing, `rule.fallbackModelId ?? ""` otherwise).
- Send `fallbackModelId: draft.fallbackModelId || null` in `handleSaveTenantPricing`.
- On **Model Default Tenant** `onChange`, auto-clear `fallbackModelId` if `draft.fallbackModelId === e.target.value`.
- Add **Model Fallback Tenant** field right next to **Model Default Tenant** (rendered when `activeModels.length >= 2`):
  - Exclude `draft.defaultModelId` from its options (`activeModels.filter((m) => m.id !== draft.defaultModelId)`).
- Add **Model Fallback** column in desktop table (`<th>Model Fallback</th>` + `<td>`) and `<dt>Model Fallback</dt>` in mobile card list under **Aturan khusus aktif**, displaying `fallbackModel ? fallbackModel.displayName : "Global"`.

- [ ] **Step 3: Update `src/components/platform/llm/LlmFeatureRoutesCard.tsx`**

- Compute `defaultModelId = activeModels.find((m) => m.isDefault)?.id ?? ""`.
- For each feature `f`:
  - `effectivePrimaryId = draft[f.key].modelId || defaultModelId`.
  - Filter fallback options to `activeModels.filter((m) => m.id !== effectivePrimaryId)` (both desktop table & mobile stacked layout).
  - When changing `modelId`, auto-clear `fallbackModelId` if `prev[f.key].fallbackModelId === (nextModelId || defaultModelId)`.

- [ ] **Step 4: Run TypeScript & ESLint checks on modified UI files**

Run:
```powershell
npx tsc --noEmit
npx eslint src/components/bot/AiKnowledgePanel.tsx src/components/platform/llm/LlmTenantPricingCard.tsx src/components/platform/llm/LlmFeatureRoutesCard.tsx
```
Expected: exit 0.

- [ ] **Step 5: Commit Task 5**

```powershell
git add src/components/bot/AiKnowledgePanel.tsx src/components/platform/llm/LlmTenantPricingCard.tsx src/components/platform/llm/LlmFeatureRoutesCard.tsx
git commit -m "feat(llm-fallback): add tenant and superadmin fallback model selectors"
```

---

### Task 6: Migration, Full Verification & Production Deploy

**Files:**
- None (verification, remote DB migration, deploy)

- [ ] **Step 1: Apply idempotent Neon SQL migration**

Run `prisma/migrations/2026-12-27-llm-tenant-fallback-model.sql` against production Neon using `node --input-type=module` (reading `DATABASE_URL` safely from `.env` without printing it) and verify all 3 columns (`AiBotConfig.primaryModelId`, `AiBotConfig.fallbackModelId`, `AiPricingRule.fallbackModelId`) exist via `information_schema.columns`.

- [ ] **Step 2: Run unit tests, typecheck, eslint, and clean production build**

Run in `E:\Project\Satu Pintu Digital\wavio`:
- `npx vitest run src/lib/ai/modelRouter.test.ts src/app/api/bot/ai-models/route.test.ts src/app/api/bot/ai-config/route.test.ts src/app/api/platform/llm-pricing/route.test.ts`
- `npx tsc --noEmit`
- `npx eslint src/lib/ai/knowledgeStore.ts src/lib/ai/modelAliases.ts src/lib/ai/modelRouter.ts src/app/api/bot/ai-models/route.ts src/app/api/bot/ai-config/route.ts src/app/api/platform/llm-pricing/route.ts src/components/bot/AiKnowledgePanel.tsx src/components/platform/llm/LlmTenantPricingCard.tsx src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- `$env:NEXT_PUBLIC_REALTIME_WS_URL='wss://ws.pintasend.id'; npm run build` (run with `BypassSandbox: true` on Windows if Turbopack hits junction permissions).

- [ ] **Step 3: Deploy Cloudflare Worker**

Run `npx opennextjs-cloudflare deploy` (with `BypassSandbox: true`) in `E:\Project\Satu Pintu Digital\wavio` and verify live version ID + bindings intact.

- [ ] **Step 4: Confirm clean verification results to user**

Report deployed version ID, commit hashes, test results, and note that authenticated browser checks on `/bot` and `/platform/llm-models` remain for user confirmation.
