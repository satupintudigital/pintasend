# AI Insights Superadmin Sandbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable superadmins impersonating a tenant to generate, view, and delete personal AI Insights snapshots in an isolated virtual space (`scope = 'sandbox'`) using real tenant data without exposing results to tenant users or other superadmins, deducting tenant AI credits, colliding with tenant locks, or polluting tenant `/ai-usage` logs.

**Architecture:** Extend `AiInsightSnapshot` in D1 with `scope TEXT NOT NULL DEFAULT 'tenant'` and an index on `("tenantId", "scope", "createdByUserId", "createdAt" DESC)`. Pass `originalAdminRole` through `Principal` so `resolveInsightAccess` enforces fail-closed isolation. Separate locks via `sandbox:${tenantId}:${userId}`, reuse `feature: "ai_insights"` for `callLlmJson`, log `feature: "ai_insights_sandbox"` with `weight: 0` in `AiUsageLog`, exclude that feature from tenant `/ai-usage` queries, and expose a `Sandbox Saya` / `Milik Tenant` toggle in `InsightsDashboard` only when `canSwitchScope` is true.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Cloudflare D1 (SQLite), Neon PostgreSQL, Vitest.

## Global Constraints

- Do NOT modify or revert unrelated pre-existing uncommitted files in the working tree.
- Do NOT run `git commit` unless explicitly requested by the user.
- Sandbox visibility is strictly personal (`scope = 'sandbox' AND "createdByUserId" = <superadminId>`).
- Superadmin impersonation requires BOTH `impersonatedTenantId` truthy AND `originalAdminRole === "platform_admin"`.
- Sandbox runs MUST charge `0` tenant credits (`creditCost = 0`, `weight = 0`), bypass `checkAiCreditBalance` and `checkTenantSpendCap`, call `callLlmJson` with `feature: "ai_insights"`, and call `recordAiUsage` with `feature: "ai_insights_sandbox"`.
- Tenant `/ai-usage` (`src/lib/ai/knowledgeStore.ts` D1 and PG branches) MUST always filter `l.feature != 'ai_insights_sandbox'`.
- Do NOT add `"ai_insights_sandbox"` to `AI_FEATURES` in `src/lib/ai/modelAliases.ts`.
- Keep `canAddToKb = canManageBot && !isImpersonating` unchanged so sandbox users cannot mutate tenant Knowledge Base.
- Release ordering for production: apply D1 migration `prisma/d1-migrations/2027-01-01-ai-insight-sandbox-scope.sql` BEFORE deploying the Worker.

---

### Task 1: D1 Migration, ABAC `originalAdminRole` & Usage Log Isolation

**Files:**
- Create: `prisma/d1-migrations/2027-01-01-ai-insight-sandbox-scope.sql`
- Modify: `prisma/d1-chat-schema.sql:339-357`
- Modify: `src/lib/abac.ts:28-35,88-113`
- Modify: `src/lib/ai/gemini.ts:52-68`
- Modify: `src/lib/statusMeta.ts:154-165`
- Modify: `src/lib/ai/knowledgeStore.ts:779-807,1059-1088`
- Test: `src/lib/abac.test.ts`
- Test: `src/lib/ai/knowledgeStore.test.ts`

**Interfaces:**
- Produces:
  - `Principal.originalAdminRole?: Role | null` (populated by `parsePrincipal(session)`)
  - `SessionLike.user.originalAdminRole?: string | null`
  - `recordAiUsage` accepts `feature: AiFeature | "ai_insights_sandbox"`
  - `AiInsightSnapshot.scope` column (`TEXT NOT NULL DEFAULT 'tenant'`) + `idx_ai_insight_scope`
  - `statusMeta.aiFeature.ai_insights_sandbox`
  - Tenant AI usage queries in `knowledgeStore.ts` always exclude `l.feature != 'ai_insights_sandbox'`

- [ ] **Step 1: Write failing tests in `src/lib/abac.test.ts` and `src/lib/ai/knowledgeStore.test.ts`**

Append to `src/lib/abac.test.ts`:
```ts
describe("parsePrincipal originalAdminRole", () => {
  it("meneruskan originalAdminRole valid dan menormalisasi nilai tidak dikenal", () => {
    const imp = parsePrincipal({
      user: {
        id: "u-pa",
        email: "pa@pintasend.id",
        name: "Superadmin",
        role: "owner",
        tenantId: "t1",
        impersonatedTenantId: "t1",
        originalAdminRole: "platform_admin",
      },
    });
    expect(imp?.originalAdminRole).toBe("platform_admin");
    expect(imp?.impersonatedTenantId).toBe("t1");

    const unknown = parsePrincipal({
      user: {
        id: "u-x",
        role: "owner",
        tenantId: "t1",
        originalAdminRole: "bogus_role",
      },
    });
    expect(unknown?.originalAdminRole).toBe("member");

    const missing = parsePrincipal({
      user: {
        id: "u-y",
        role: "owner",
        tenantId: "t1",
      },
    });
    expect(missing?.originalAdminRole).toBeNull();
  });
});
```

Add to `src/lib/ai/knowledgeStore.test.ts`:
```ts
import { vi } from "vitest";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { getAiUsageSummary } from "./knowledgeStore";

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: vi.fn().mockResolvedValue([]),
    resolveEffectiveAiPricing: vi.fn().mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
    }),
  };
});

describe("getAiUsageSummary sandbox exclusion", () => {
  it("excludes ai_insights_sandbox on D1 branch", async () => {
    vi.clearAllMocks();
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1One).mockResolvedValue({
      totalCalls: 0,
      totalPromptTokens: 0,
      totalCandidatesTokens: 0,
      totalTokens: 0,
      total: 0,
    } as never);
    vi.mocked(queryChatD1).mockResolvedValue([]);

    await getAiUsageSummary("t1", { page: 1, pageSize: 10 });

    const calls = vi.mocked(queryChatD1One).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0][0]).toContain("l.feature != 'ai_insights_sandbox'");
  });

  it("excludes ai_insights_sandbox on PG branch", async () => {
    vi.clearAllMocks();
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(queryOne).mockResolvedValue({
      totalCalls: "0",
      totalPromptTokens: "0",
      totalCandidatesTokens: "0",
      totalTokens: "0",
      total: "0",
    } as never);
    vi.mocked(query).mockResolvedValue([]);

    await getAiUsageSummary("t1", { page: 1, pageSize: 10 });

    const calls = vi.mocked(queryOne).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0][0]).toContain("l.feature != 'ai_insights_sandbox'");
  });
});
```


- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/abac.test.ts src/lib/ai/knowledgeStore.test.ts`
Expected: FAIL (`originalAdminRole` is `undefined`; SQL does not contain `l.feature != 'ai_insights_sandbox'`).

- [ ] **Step 3: Create migration and apply minimal edits**

Create `prisma/d1-migrations/2027-01-01-ai-insight-sandbox-scope.sql`:
```sql
ALTER TABLE "AiInsightSnapshot"
  ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'tenant';

CREATE INDEX IF NOT EXISTS "idx_ai_insight_scope"
  ON "AiInsightSnapshot" ("tenantId", "scope", "createdByUserId", "createdAt" DESC);
```

In `prisma/d1-chat-schema.sql`, add `"scope" TEXT NOT NULL DEFAULT 'tenant',` to `CREATE TABLE IF NOT EXISTS "AiInsightSnapshot"` and add:
```sql
CREATE INDEX IF NOT EXISTS "idx_ai_insight_scope"
  ON "AiInsightSnapshot" ("tenantId", "scope", "createdByUserId", "createdAt" DESC);
```

In `src/lib/abac.ts`:
- Add `originalAdminRole?: Role | null;` to `Principal`.
- Add `originalAdminRole?: string | null;` to `SessionLike.user`.
- In `parsePrincipal`, return:
```ts
    impersonatedTenantId: u.impersonatedTenantId ?? null,
    originalAdminRole: u.originalAdminRole ? normalizeRole(u.originalAdminRole) : null,
```

In `src/lib/ai/gemini.ts`:
- Change `feature: AiFeature;` in `recordAiUsage` input parameter to:
```ts
  feature: AiFeature | "ai_insights_sandbox";
```

In `src/lib/statusMeta.ts`:
- Right after `ai_insights: { label: "AI Insights", tone: "info" },`, add:
```ts
    ai_insights_sandbox: { label: "AI Insights (Sandbox)", tone: "neutral" },
```

In `src/lib/ai/knowledgeStore.ts`:
- D1 branch:
```ts
    const d1Conds: string[] = [
      'l."tenantId" = ?1',
      "l.feature != 'ai_insights_sandbox'",
    ];
```
- PG branch:
```ts
  const pgConds: string[] = [
    'l."tenantId" = $1',
    "l.feature != 'ai_insights_sandbox'",
  ];
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/abac.test.ts src/lib/ai/knowledgeStore.test.ts`
Expected: PASS.

---

### Task 2: Sandbox Isolation & Zero-Credit Generation in `insightsEngine.ts`

**Files:**
- Modify: `src/lib/ai/insightsEngine.ts:40-56,118-136,305-325,810-910,960-1269`
- Test: `src/lib/ai/insightsEngine.test.ts`

**Interfaces:**
- Consumes: `recordAiUsage` accepting `"ai_insights_sandbox"` (Task 1), `AiInsightSnapshot.scope` column (Task 1)
- Produces:
  - `export type InsightScope = "tenant" | "sandbox";`
  - `export interface InsightScopeFilter { scope?: InsightScope; ownerUserId?: string | null; }`
  - `export interface ResolvedInsightAccess { scope: InsightScope; ownerUserId: string | null; canSwitchScope: boolean; canGenerate: boolean; canDelete: boolean; }`
  - `export function isSuperadminImpersonating(principal: { impersonatedTenantId?: string | null; originalAdminRole?: string | null } | null | undefined): boolean`
  - `export function resolveInsightAccess(principal: { id: string; role: string; impersonatedTenantId?: string | null; originalAdminRole?: string | null }, requestedScope?: string | null): ResolvedInsightAccess`
  - `AiInsightSnapshotMeta.scope: InsightScope`
  - `listInsightSnapshots(tenantId: string, limit?: number, filter?: InsightScopeFilter): Promise<AiInsightSnapshotMeta[]>`
  - `getInsightSnapshot(tenantId: string, id: string, filter?: InsightScopeFilter): Promise<AiInsightSnapshotRecord | null>`
  - `deleteInsightSnapshot(tenantId: string, id: string, filter?: InsightScopeFilter): Promise<boolean>`
  - `generateTenantInsights(tenantId: string, userId: string | null, input: GenerateInsightsInput, options?: { scope?: InsightScope }): Promise<GenerateInsightsResult>`

- [ ] **Step 1: Write failing tests in `src/lib/ai/insightsEngine.test.ts`**

Add tests covering:
1. `isSuperadminImpersonating` returns `true` only when both `impersonatedTenantId` and `originalAdminRole === "platform_admin"` are set; returns `false` when `originalAdminRole` is missing/different or `impersonatedTenantId` is null.
2. `resolveInsightAccess`:
   - Superadmin impersonating default (`undefined`) → `{ scope: "sandbox", ownerUserId: "u-pa", canSwitchScope: true, canGenerate: true, canDelete: true }`.
   - Superadmin impersonating with `requestedScope = "tenant"` → `{ scope: "tenant", ownerUserId: null, canSwitchScope: true, canGenerate: false, canDelete: false }`.
   - Owner / tenant_admin with `requestedScope = "sandbox"` → forced `{ scope: "tenant", ownerUserId: null, canSwitchScope: false, canGenerate: true, canDelete: true }`.
   - Supervisor with `requestedScope = "sandbox"` → forced `{ scope: "tenant", ownerUserId: null, canSwitchScope: false, canGenerate: false, canDelete: false }`.
   - Non-impersonating `platform_admin` with `requestedScope = "sandbox"` → forced `{ scope: "tenant", ownerUserId: null, canSwitchScope: false, canGenerate: false, canDelete: false }`.
   - `impersonatedTenantId` set WITHOUT `originalAdminRole === "platform_admin"` → `{ scope: "tenant", ownerUserId: null, canSwitchScope: false, canGenerate: false, canDelete: false }`.
3. `listInsightSnapshots`, `getInsightSnapshot`, `deleteInsightSnapshot`:
   - Default/`"tenant"` SQL contains `scope = 'tenant'`.
   - `"sandbox"` with `ownerUserId: "u-pa"` SQL contains `scope = 'sandbox' AND "createdByUserId" = ?`.
   - `"sandbox"` with missing `ownerUserId` returns `[]` / `null` / `false` without querying D1.
4. `generateTenantInsights` with `{ scope: "sandbox" }`:
   - Rejects when `userId` is null (`ok: false, code: "invalid_range"`).
   - Uses lock key `"sandbox:t1:u-pa"` on acquire, verify, and release.
   - Bypasses `checkAiCreditBalance` and `checkTenantSpendCap`.
   - Calls `callLlmJson` with `feature: "ai_insights"`.
   - Calls `recordAiUsage` with `feature: "ai_insights_sandbox"` and `weight: 0` (both on success and on LLM failure).
   - Inserts into `AiInsightSnapshot` with `scope = "sandbox"`, `creditCost = 0`, `createdByUserId = "u-pa"`, and returns `snapshot.scope === "sandbox"` and `creditCost === 0`.

Update the 3 existing `snapshot CRUD` assertions in `insightsEngine.test.ts` so they match the new `scope = 'tenant'` SQL clause.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: FAIL (`isSuperadminImpersonating` / `resolveInsightAccess` not exported, SQL missing `scope`).

- [ ] **Step 3: Implement minimal changes in `src/lib/ai/insightsEngine.ts`**

1. Export types & helpers:
```ts
export type InsightScope = "tenant" | "sandbox";

export interface InsightScopeFilter {
  scope?: InsightScope;
  ownerUserId?: string | null;
}

export interface ResolvedInsightAccess {
  scope: InsightScope;
  ownerUserId: string | null;
  canSwitchScope: boolean;
  canGenerate: boolean;
  canDelete: boolean;
}

export function isSuperadminImpersonating(
  principal:
    | { impersonatedTenantId?: string | null; originalAdminRole?: string | null }
    | null
    | undefined,
): boolean {
  return Boolean(
    principal?.impersonatedTenantId && principal?.originalAdminRole === "platform_admin",
  );
}

export function resolveInsightAccess(
  principal: {
    id: string;
    role: string;
    impersonatedTenantId?: string | null;
    originalAdminRole?: string | null;
  },
  requestedScope?: string | null,
): ResolvedInsightAccess {
  if (isSuperadminImpersonating(principal)) {
    const scope: InsightScope = requestedScope === "tenant" ? "tenant" : "sandbox";
    if (scope === "sandbox") {
      return {
        scope: "sandbox",
        ownerUserId: principal.id,
        canSwitchScope: true,
        canGenerate: true,
        canDelete: true,
      };
    }
    return {
      scope: "tenant",
      ownerUserId: null,
      canSwitchScope: true,
      canGenerate: false,
      canDelete: false,
    };
  }

  const isTenantAdmin = GENERATE_ROLES.has(principal.role);
  const canMutate = isTenantAdmin && !principal.impersonatedTenantId;
  return {
    scope: "tenant",
    ownerUserId: null,
    canSwitchScope: false,
    canGenerate: canMutate,
    canDelete: canMutate,
  };
}
```
2. Add `scope: InsightScope` to `AiInsightSnapshotMeta` and `scope?: string | null` to `SnapshotMetaRow`; in `mapSnapshotMeta`:
```ts
    scope: row.scope === "sandbox" ? "sandbox" : "tenant",
```
3. Update `listInsightSnapshots`, `getInsightSnapshot`, `deleteInsightSnapshot`:
   - `listInsightSnapshots(tenantId: string, limit = 20, filter?: InsightScopeFilter)`:
     - Select includes `scope`.
     - If `filter?.scope === "sandbox"`: return `[]` if `!filter.ownerUserId`; query `WHERE "tenantId" = ?1 AND scope = 'sandbox' AND "createdByUserId" = ?2 ORDER BY "createdAt" DESC LIMIT ?3`.
     - Otherwise: query `WHERE "tenantId" = ?1 AND scope = 'tenant' ORDER BY "createdAt" DESC LIMIT ?2`.
   - `getInsightSnapshot(tenantId: string, id: string, filter?: InsightScopeFilter)`:
     - Select includes `scope`.
     - If `filter?.scope === "sandbox"`: return `null` if `!filter.ownerUserId`; query `WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'sandbox' AND "createdByUserId" = ?3 LIMIT 1`.
     - Otherwise: query `WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'tenant' LIMIT 1`.
   - `deleteInsightSnapshot(tenantId: string, id: string, filter?: InsightScopeFilter)`:
     - If `filter?.scope === "sandbox"`: return `false` if `!filter.ownerUserId`; execute `DELETE FROM "AiInsightSnapshot" WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'sandbox' AND "createdByUserId" = ?3`.
     - Otherwise: execute `DELETE FROM "AiInsightSnapshot" WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'tenant'`.
4. Update `generateTenantInsights(tenantId: string, userId: string | null, input: GenerateInsightsInput, options?: { scope?: InsightScope })`:
   - `const scope: InsightScope = options?.scope === "sandbox" ? "sandbox" : "tenant";`
   - `const isSandbox = scope === "sandbox";`
   - If `isSandbox && !userId`, return `{ ok: false, code: "invalid_range", error: "User sandbox tidak valid." }`.
   - `const lockKey = isSandbox ? \`sandbox:${tenantId}:${userId}\` : tenantId;` — use `lockKey` in the `INSERT ... ON CONFLICT ("tenantId")`, `SELECT "holderId"`, and `DELETE` queries on `"AiInsightLock"`.
   - `const creditCost = isSandbox ? 0 : await resolveAiInsightsCreditCost(tenantId);`
   - Wrap `checkAiCreditBalance` in `if (!isSandbox && creditCost > 0)` and `checkTenantSpendCap` in `if (!isSandbox)`.
   - Keep `callLlmJson({ tenantId, feature: "ai_insights", ... })`.
   - `const usageFeature = isSandbox ? "ai_insights_sandbox" : "ai_insights";` — pass to all 3 `recordAiUsage` calls (failure, invalid JSON, success), with `weight: isSandbox ? 0 : creditCost` on success (and `0` on errors).
   - Include `scope` column (`?15`) in `INSERT INTO "AiInsightSnapshot"` and `scope` property on the returned `AiInsightSnapshotRecord`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: PASS.

---

### Task 3: Fail-Closed API Routes (`/api/insights`, `/generate`, `/[id]`)

**Files:**
- Modify: `src/app/api/insights/route.ts`
- Modify: `src/app/api/insights/generate/route.ts`
- Modify: `src/app/api/insights/[id]/route.ts`
- Test: `src/app/api/insights/insights-routes.test.ts`

**Interfaces:**
- Consumes: `isSuperadminImpersonating`, `resolveInsightAccess`, `listInsightSnapshots`, `getInsightSnapshot`, `deleteInsightSnapshot`, `generateTenantInsights`, `type InsightScope`, `type InsightScopeFilter` (Task 2)
- Produces:
  - `GET /api/insights?scope=sandbox|tenant` returns `{ ok: true, data: { scope, canSwitchScope, canGenerate, canDelete, isImpersonating, snapshots, latest, creditCost, quota } }`
  - `POST /api/insights/generate` accepts `{ scope?: "tenant" | "sandbox", rangeDays?, startDate?, endDate? }` and returns `{ ok: true, data, creditCost, scope }` (`201`)
  - `GET /api/insights/[id]?scope=sandbox|tenant` enforces scope filter (`404` on mismatch)
  - `DELETE /api/insights/[id]?scope=sandbox|tenant` enforces fail-closed delete (`403` on forbidden scope, `404` on missing/cross-user)

- [ ] **Step 1: Write failing tests in `src/app/api/insights/insights-routes.test.ts`**

Add `IMPERSONATED_SUPERADMIN` fixture:
```ts
const IMPERSONATED_SUPERADMIN = {
  user: {
    id: "u-pa",
    tenantId: "t1",
    role: "owner",
    impersonatedTenantId: "t1",
    originalAdminRole: "platform_admin",
  },
} as never;
const OTHER_IMPERSONATED_SUPERADMIN = {
  user: {
    id: "u-pa-2",
    tenantId: "t1",
    role: "owner",
    impersonatedTenantId: "t1",
    originalAdminRole: "platform_admin",
  },
} as never;
```
Add tests verifying:
1. `GET /api/insights` for `IMPERSONATED_SUPERADMIN` (default) uses `{ scope: "sandbox", ownerUserId: "u-pa" }`, returns `creditCost: 0`, `quota: null`, `canSwitchScope: true`, `canGenerate: true`, `canDelete: true`, `scope: "sandbox"`.
2. `GET /api/insights?scope=tenant` for `IMPERSONATED_SUPERADMIN` uses `{ scope: "tenant", ownerUserId: null }`, returns `canSwitchScope: true`, `canGenerate: false`, `canDelete: false`.
3. `GET /api/insights?scope=sandbox` for `OWNER` / `TENANT_ADMIN` / `SUPERVISOR` / `PLATFORM_ADMIN` forces `{ scope: "tenant", ownerUserId: null }`, `canSwitchScope: false`.
4. `POST /api/insights/generate` for `IMPERSONATED_SUPERADMIN` with `{ rangeDays: 7 }` (or `{ scope: "sandbox", rangeDays: 7 }`) calls `generateTenantInsights("t1", "u-pa", { rangeDays: 7, ... }, { scope: "sandbox" })` and returns `201` with `scope: "sandbox"`.
5. `POST /api/insights/generate` for `IMPERSONATED_SUPERADMIN` with `{ scope: "tenant" }` returns `403`.
6. `POST /api/insights/generate` for `OWNER` / `TENANT_ADMIN` / `SUPERVISOR` / `PLATFORM_ADMIN` with `{ scope: "sandbox" }` returns `403`.
7. `POST /api/insights/generate` for `IMPERSONATED_OWNER` (missing `originalAdminRole`) returns `403`.
8. `GET /api/insights/[id]?scope=sandbox` for `OTHER_IMPERSONATED_SUPERADMIN` calls `getInsightSnapshot("t1", "snap-1", { scope: "sandbox", ownerUserId: "u-pa-2" })` and returns `404` when engine returns `null`.
9. `DELETE /api/insights/[id]` for `IMPERSONATED_SUPERADMIN` (default / `?scope=sandbox`) deletes with `{ scope: "sandbox", ownerUserId: "u-pa" }`; `?scope=tenant` returns `403`.
10. `DELETE /api/insights/[id]?scope=sandbox` for `OWNER` / `IMPERSONATED_OWNER` returns `403`.

Update existing `GET` / `POST` / `DELETE` calls in `insights-routes.test.ts` to pass `new Request("http://localhost/api/insights")` where `GET(req)` now reads query params, and match the added `filter` / `options` arguments.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal changes in the 3 route files**

In `src/app/api/insights/route.ts`:
- Change signature to `export async function GET(req: Request)`.
- Read `const requestedScope = new URL(req.url).searchParams.get("scope");`.
- Compute `const access = resolveInsightAccess(principal, requestedScope);`.
- `const filter = { scope: access.scope, ownerUserId: access.ownerUserId };`.
- `const isImpersonating = Boolean(principal.impersonatedTenantId || principal.role === "platform_admin");`.
- `creditCost`: `access.scope === "sandbox" ? Promise.resolve(0) : resolveAiInsightsCreditCost(principal.tenantId)`.
- `quotaCheck`: `access.scope === "sandbox" || !access.canGenerate ? Promise.resolve(null) : checkAiReplyQuota(principal.tenantId)`.
- Pass `filter` to `listInsightSnapshots(principal.tenantId, 20, filter)` and `getInsightSnapshot(principal.tenantId, snapshots[0].id, filter)`.
- Return `{ ok: true, data: { scope: access.scope, canSwitchScope: access.canSwitchScope, snapshots, latest, creditCost, canGenerate: access.canGenerate, canDelete: access.canDelete, isImpersonating, quota } }`.

In `src/app/api/insights/generate/route.ts`:
- Parse `body` (`scope?: unknown`, `rangeDays?: number`, `startDate?: string`, `endDate?: string`).
- Check `body.scope`: if `body.scope !== undefined && body.scope !== "tenant" && body.scope !== "sandbox"`, return `422`.
- Compute `const superImp = isSuperadminImpersonating(principal);`.
- Compute `const requestedScope = body.scope as "tenant" | "sandbox" | undefined;`.
- If `superImp`:
  - If `requestedScope === "tenant"`, return `forbidden("Dalam mode impersonasi, Anda hanya dapat membuat insight di ruang sandbox pribadi.")`.
  - `effectiveScope = "sandbox"`.
- Else:
  - If `requestedScope === "sandbox"`, return `forbidden("Ruang sandbox hanya tersedia untuk superadmin dalam mode impersonasi.")`.
  - `const access = resolveInsightAccess(principal, "tenant");`
  - If `!access.canGenerate`, return `forbidden(...)`.
  - `effectiveScope = "tenant"`.
- Call `generateTenantInsights(principal.tenantId, principal.id, { rangeDays, startDate, endDate }, { scope: effectiveScope })`.
- On success return `{ ok: true, data: result.snapshot, creditCost: result.creditCost, scope: effectiveScope }` with status `201`.

In `src/app/api/insights/[id]/route.ts`:
- In `GET(req, context)`:
  - `const requestedScope = new URL(req.url).searchParams.get("scope");`
  - `const access = resolveInsightAccess(principal, requestedScope);`
  - Call `getInsightSnapshot(principal.tenantId, id, { scope: access.scope, ownerUserId: access.ownerUserId })`.
- In `DELETE(req, context)`:
  - `const requestedScope = new URL(req.url).searchParams.get("scope");`
  - `const superImp = isSuperadminImpersonating(principal);`
  - If `superImp`:
    - If `requestedScope === "tenant"`, return `forbidden("Tidak dapat menghapus snapshot milik tenant dalam mode impersonasi.")`.
    - Delete with `{ scope: "sandbox", ownerUserId: principal.id }`.
  - Else:
    - If `requestedScope === "sandbox"`, return `forbidden("Ruang sandbox hanya tersedia untuk superadmin dalam mode impersonasi.")`.
    - `const access = resolveInsightAccess(principal, "tenant");`
    - If `!access.canDelete`, return `forbidden(...)`.
    - Delete with `{ scope: "tenant", ownerUserId: null }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: PASS.

---

### Task 4: `/insights` Page & `InsightsDashboard` Scope Toggle UI

**Files:**
- Modify: `src/app/(app)/insights/page.tsx`
- Modify: `src/components/insights/InsightsDashboard.tsx`

**Interfaces:**
- Consumes: `resolveInsightAccess`, `listInsightSnapshots`, `getInsightSnapshot`, `type InsightScope` (Task 2), updated API endpoints (Task 3)
- Produces:
  - Updated `InsightsDashboardProps` adding `initialScope: InsightScope`, `canSwitchScope: boolean`, `canDelete: boolean`

- [ ] **Step 1: Update `src/app/(app)/insights/page.tsx`**

Replace the `isImpersonating` / `canGenerate` block with:
```ts
  const isImpersonating = Boolean(
    principal.impersonatedTenantId || principal.role === "platform_admin",
  );
  const access = resolveInsightAccess(principal);
  const filter = { scope: access.scope, ownerUserId: access.ownerUserId };
  const canManageBot = hasPermission(principal, "bot:manage");

  const [snapshots, creditCost, quotaCheck] = await Promise.all([
    listInsightSnapshots(principal.tenantId, 20, filter).catch((err) => {
      console.error("insights/page listInsightSnapshots:", err);
      return [] as AiInsightSnapshotMeta[];
    }),
    access.scope === "sandbox"
      ? Promise.resolve(0)
      : resolveAiInsightsCreditCost(principal.tenantId).catch((err) => {
          console.error("insights/page resolveAiInsightsCreditCost:", err);
          return DEFAULT_AI_INSIGHTS_CREDIT_COST;
        }),
    access.scope === "sandbox" || !access.canGenerate
      ? Promise.resolve(null)
      : checkAiReplyQuota(principal.tenantId).catch((err) => {
          console.error("insights/page checkAiReplyQuota:", err);
          return null;
        }),
  ]);

  const initialLatest: AiInsightSnapshotRecord | null = snapshots[0]?.id
    ? await getInsightSnapshot(principal.tenantId, snapshots[0].id, filter).catch((err) => {
        console.error("insights/page getInsightSnapshot:", err);
        return null;
      })
    : null;
```
Pass `initialScope={access.scope}`, `canSwitchScope={access.canSwitchScope}`, `canGenerate={access.canGenerate}`, `canDelete={access.canDelete}`, `canManageBot={canManageBot}`, `isImpersonating={isImpersonating}`.

- [ ] **Step 2: Update `src/components/insights/InsightsDashboard.tsx`**

1. Extend `InsightsDashboardProps`:
```ts
  initialScope?: InsightScope;
  canSwitchScope?: boolean;
  canDelete?: boolean;
```
(Default `initialScope = "tenant"`, `canSwitchScope = false`, `canDelete = canGenerate` for safe backwards compatibility.)
2. Add constant:
```ts
const SCOPE_OPTIONS: ReadonlyArray<FilterChipOption<InsightScope>> = [
  { value: "sandbox", label: "Sandbox Saya" },
  { value: "tenant", label: "Milik Tenant" },
];
```
3. Track state:
   - `activeScope` (from `initialScope`)
   - `canGenerateState` (from `canGenerate`)
   - `canDeleteState` (from `canDelete`)
   - `switchingScope` (boolean)
   - `overviewAbortRef` + `overviewSeqRef` to guard concurrent scope switches & overview refreshes.
4. Keep `canAddToKb = canManageBot && !isImpersonating` unchanged.
5. Update `refreshOverview(targetScope = activeScope)` to fetch `/api/insights?scope=${targetScope}` with `overviewAbortRef` / `overviewSeqRef`.
6. Add `handleScopeChange(nextScope: InsightScope)`:
   - Cancel in-flight snapshot & overview fetches.
   - Update `activeScope`, set `switchingScope(true)`, clear error.
   - Fetch `/api/insights?scope=${nextScope}`; on success update `snapshots`, `activeSnapshot` (`json.data.latest ?? null`), `selectedSnapshotId`, `creditCost`, `canGenerateState`, `canDeleteState`, `quota`, and `sentimentFilter("all")`.
7. Update:
   - `loadSnapshotById(id, targetScope = activeScope)` → `GET /api/insights/${encodeURIComponent(id)}?scope=${targetScope}`.
   - `handleGenerateConfirm` → `POST /api/insights/generate` with `{ scope: activeScope, rangeDays }`.
   - `handleDeleteActive` → check `canDeleteState`; `DELETE /api/insights/${encodeURIComponent(targetId)}?scope=${activeScope}`.
   - Delete button gate → `canDeleteState && activeSnapshot`.
8. UI updates:
   - Header badges:
     - When `activeScope === "sandbox"`: show `<Badge tone="info">Sandbox Pribadi</Badge>` and cost badge text `"Gratis (Sandbox)"`.
     - When `!canGenerateState`: show existing `<Badge tone="warning">Mode Read-Only</Badge>`.
   - Controls row:
     - When `canSwitchScope`: render `<FilterChips options={SCOPE_OPTIONS} value={activeScope} onChange={(v) => void handleScopeChange(v)} ariaLabel="Pilih ruang AI Insights" size="sm" />`.
     - Contextual helper text:
       - `activeScope === "sandbox"`: *"Mode Sandbox Pribadi — hasil analisis hanya terlihat oleh akun superadmin Anda dan tidak memotong kredit tenant."*
       - `activeScope === "tenant" && canSwitchScope`: *"Menampilkan snapshot asli milik tenant (read-only)."*
       - Otherwise keep existing message unchanged.
   - ConfirmDialog description when `activeScope === "sandbox"`: explicitly state *"Analisis memakai data percakapan asli tenant, namun tidak memotong kredit tenant dan hasilnya hanya terlihat oleh akun Anda."*

- [ ] **Step 3: Run full targeted verification (Vitest + TypeScript)**

Run:
`npx vitest run src/lib/abac.test.ts src/lib/ai/knowledgeStore.test.ts src/lib/ai/insightsEngine.test.ts src/app/api/insights/insights-routes.test.ts src/lib/quota.test.ts src/components/insights/insightsHelpers.test.ts`
Expected: ALL PASS.

Run: `npx tsc --noEmit --pretty false`
Expected: exit 0 (0 errors).

- [ ] **Step 4: Production Rollout Checklist (Only when user approves deploy)**

1. Run D1 migration against production `pintasend-chat`:
   `npx wrangler d1 execute pintasend-chat --remote --file=prisma/d1-migrations/2027-01-01-ai-insight-sandbox-scope.sql`
2. Verify column exists via `PRAGMA table_info("AiInsightSnapshot")` (must include `scope`).
3. Deploy Worker (`npm run deploy`).
4. Smoke check `/api/health`, `/api/insights` (`401`), `/api/insights/generate` (`401`).
