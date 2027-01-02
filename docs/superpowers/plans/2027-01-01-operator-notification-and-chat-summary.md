# Operator Notification, Web Push & AI Chat Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement multi-channel operator waiting-queue notifications (sidebar/tab badges, bell popover, browser tab title, optional sound, and Workers-native Web Push) plus persistent AI chat summaries billed at a Superadmin-configurable credit cost (default `2` credits globally or per-tenant).

**Architecture:** Reuse D1 `pintasend-chat` (`AgentWaitingQueue`, `Conversation`, `MessageLog`) and add `PushSubscription` and `ConversationSummary`. Reuse Neon `AiPricingRule` by adding `chatSummaryCreditCost` (global + per-tenant override), extend `AI_FEATURES` with `"chat_summary"`, and include `'chat_summary'` alongside `'auto_reply'` in `src/lib/quota.ts`. Implement pure WebCrypto Web Push (`ES256` VAPID + RFC 8291 `aes128gcm`) with zero Node `web-push` dependency.

**Tech Stack:** Next.js 16 (App Router) on Cloudflare Workers (OpenNext), TypeScript, Neon PostgreSQL, Cloudflare D1 (`pintasend-chat`), Cloudflare KV, WebCrypto (`crypto.subtle`), Phosphor Icons, Vitest.

## Global Constraints

- Spec source: `docs/superpowers/specs/2027-01-01-operator-notification-and-chat-summary-design.md`.
- Waiting definition: `AgentWaitingQueue.status = 'waiting'` **OR** `Conversation.status = 'pending'`.
- ABAC isolation: every waiting-count/list, summary, and Web Push dispatch filters by `tenantId` and `canViewConversation`.
- Default chat summary credit cost: `2` AI credits; valid range `[0, 50]` rounded to 2 decimals; `0` means free (`weight: 0`); `null` on tenant override inherits global value.
- LLM failure must NOT deduct user credits (`status: 'error', weight: 0`) and must NOT block `enqueueWaitingList()` handoff.
- Pure WebCrypto only for Web Push — do NOT install Node `web-push`.
- Missing `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` degrades gracefully (`enabled: false`, no console errors).
- Impersonate mode: superadmin sees waiting count read-only, MUST NOT subscribe Web Push, and MUST NOT alter `unreadCount`.
- Copy & UI strings in Bahasa Indonesia matching existing PintaSend conventions.
- Do NOT commit unrelated pre-existing modified files in the working tree; stage only files touched by each task if committing.

---

### Task 1: Database Migrations & AI Pricing Credit Cost

**Files:**
- Create: `prisma/d1-migrations/2027-01-01-operator-notif-and-chat-summary.sql`
- Create: `prisma/migrations/2027-01-01-chat-summary-credit-cost.sql`
- Modify: `prisma/d1-chat-schema.sql` (append `PushSubscription` & `ConversationSummary`)
- Modify: `src/lib/ai/modelAliases.ts`
- Test: `src/lib/ai/modelAliases.test.ts`

**Interfaces:**
- Produces:
  - `AI_FEATURES` includes `"chat_summary"`
  - `DEFAULT_CHAT_SUMMARY_CREDIT_COST = 2`
  - `normalizeChatSummaryCreditCost(raw: unknown): number | null`
  - `AiPricingRule.chatSummaryCreditCost?: number | null`
  - `EffectiveAiPricing.chatSummaryCreditCost: number`

- [ ] **Step 1: Write failing unit tests in `src/lib/ai/modelAliases.test.ts`**

Add tests covering `normalizeChatSummaryCreditCost` and `resolveEffectiveAiPricing` inheritance:
```ts
import {
  AI_FEATURES,
  DEFAULT_CHAT_SUMMARY_CREDIT_COST,
  normalizeChatSummaryCreditCost,
} from "./modelAliases";

describe("chatSummaryCreditCost pricing", () => {
  it("includes chat_summary in AI_FEATURES and defaults to 2", () => {
    expect(AI_FEATURES).toContain("chat_summary");
    expect(DEFAULT_CHAT_SUMMARY_CREDIT_COST).toBe(2);
  });

  it("normalizes credit cost to [0, 50] with 2 decimals and preserves null/empty as null", () => {
    expect(normalizeChatSummaryCreditCost(null)).toBeNull();
    expect(normalizeChatSummaryCreditCost("")).toBeNull();
    expect(normalizeChatSummaryCreditCost(undefined)).toBeNull();
    expect(normalizeChatSummaryCreditCost(0)).toBe(0);
    expect(normalizeChatSummaryCreditCost("2.567")).toBe(2.57);
    expect(normalizeChatSummaryCreditCost(-3)).toBe(0);
    expect(normalizeChatSummaryCreditCost(99)).toBe(50);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/ai/modelAliases.test.ts`
Expected: FAIL (`normalizeChatSummaryCreditCost` / `DEFAULT_CHAT_SUMMARY_CREDIT_COST` not exported).

- [ ] **Step 3: Create D1 & Neon migration files and update `prisma/d1-chat-schema.sql`**

`prisma/d1-migrations/2027-01-01-operator-notif-and-chat-summary.sql`:
```sql
CREATE TABLE IF NOT EXISTS "PushSubscription" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL UNIQUE,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "userAgent" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_push_tenant_user"
  ON "PushSubscription" ("tenantId", "userId");

CREATE TABLE IF NOT EXISTS "ConversationSummary" (
  "conversationId" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "summaryText" TEXT NOT NULL,
  "intent" TEXT NOT NULL DEFAULT '',
  "keyPointsJson" TEXT NOT NULL DEFAULT '[]',
  "nextAction" TEXT NOT NULL DEFAULT '',
  "messageCount" INTEGER NOT NULL DEFAULT 0,
  "lastMessageId" TEXT,
  "generatedBy" TEXT NOT NULL DEFAULT 'handoff',
  "creditCost" REAL NOT NULL DEFAULT 2,
  "model" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_conv_summary_tenant"
  ON "ConversationSummary" ("tenantId", "updatedAt");
```

`prisma/migrations/2027-01-01-chat-summary-credit-cost.sql`:
```sql
ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "chatSummaryCreditCost" double precision;

UPDATE "AiPricingRule"
  SET "chatSummaryCreditCost" = 2
  WHERE "tenantId" IS NULL AND "chatSummaryCreditCost" IS NULL;
```

Append both `CREATE TABLE IF NOT EXISTS` statements + indexes to `prisma/d1-chat-schema.sql`.

- [ ] **Step 4: Update `src/lib/ai/modelAliases.ts`**

- Add `"chat_summary"` to `AI_FEATURES`.
- Add:
```ts
export const DEFAULT_CHAT_SUMMARY_CREDIT_COST = 2;

export function normalizeChatSummaryCreditCost(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 100) / 100;
  return Math.max(0, Math.min(AI_WEIGHT_MAX, rounded));
}
```
- Add `chatSummaryCreditCost?: number | null;` to `AiPricingRule`, `EffectiveAiPricing`, and `upsertAiPricingRule` input.
- Include `"chatSummaryCreditCost"` in `PRICING_RULE_COLUMNS`, `SELECT` in `listAiPricingRules()`, both `INSERT ... ON CONFLICT` statements in `upsertAiPricingRule()` (global defaults to `DEFAULT_CHAT_SUMMARY_CREDIT_COST` when normalized value is `null`, tenant keeps `null` to inherit global), `resolveEffectiveAiPricing()` (tenant ?? global ?? `DEFAULT_CHAT_SUMMARY_CREDIT_COST`), and the pricing audit diff string.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/lib/ai/modelAliases.test.ts`
Expected: PASS.

---

### Task 2: AI Credit Quota Accounting for `chat_summary`

**Files:**
- Modify: `src/lib/quota.ts`
- Test: `src/lib/quota.test.ts`

**Interfaces:**
- Consumes: `countAiRepliesToday`, `countAiRepliesThisMonth`, `checkAiReplyQuota` (existing in `src/lib/quota.ts`).
- Produces: `checkAiCreditBalance(tenantId: string, requiredCredit: number): Promise<{ ok: boolean; used: number; max: number | null; requiredCredit: number }>`.

- [ ] **Step 1: Write failing tests in `src/lib/quota.test.ts`**

Add assertions that:
1. `countAiRepliesThisMonth` and `countRawAiRepliesToday` query `feature IN ('auto_reply', 'chat_summary')`.
2. `countRawAiRepliesToday` sums `COALESCE(weight, 1)` (not just `COUNT(*)`) so a `chat_summary` costing `2` credits consumes `2` daily demo credits.
3. `checkAiCreditBalance("t1", 2)` returns `{ ok: false, used: 49, max: 50, requiredCredit: 2 }` when only `1` credit remains, `{ ok: true, used: 48, max: 50, requiredCredit: 2 }` when `2` remain, and `{ ok: true, used: 50, max: 50, requiredCredit: 0 }` when free.

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/quota.test.ts`
Expected: FAIL (`checkAiCreditBalance` missing and SQL still checks `feature = 'auto_reply'`).

- [ ] **Step 3: Implement minimal changes in `src/lib/quota.ts`**

Update both D1 and Neon queries in `countAiRepliesThisMonth` and `countRawAiRepliesToday` to:
```sql
WHERE "tenantId" = ?1 AND feature IN ('auto_reply', 'chat_summary') AND status = 'success'
```
and use `COALESCE(SUM(COALESCE(weight, 1)), 0)` in `countRawAiRepliesToday` so decimal/multi-credit `chat_summary` entries count accurately against Demo daily quotas.

Add:
```ts
export async function checkAiCreditBalance(
  tenantId: string,
  requiredCredit: number,
): Promise<{ ok: boolean; used: number; max: number | null; requiredCredit: number }> {
  const normalized = Number.isFinite(requiredCredit) ? Math.max(0, Math.round(requiredCredit * 100) / 100) : 0;
  const quota = await checkAiReplyQuota(tenantId);
  if (normalized <= 0 || quota.max === null) {
    return { ok: true, used: quota.used, max: quota.max, requiredCredit: normalized };
  }
  const ok = quota.used + normalized <= quota.max;
  return { ok, used: quota.used, max: quota.max, requiredCredit: normalized };
}
```

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/lib/quota.test.ts`
Expected: PASS.

---

### Task 3: AI Chat Summary Service & API Route

**Files:**
- Create: `src/lib/ai/chatSummary.ts`
- Create: `src/lib/ai/chatSummary.test.ts`
- Create: `src/app/api/inbox/conversations/[id]/summary/route.ts`
- Create: `src/app/api/inbox/conversations/[id]/summary/route.test.ts`

**Interfaces:**
- Consumes:
  - `resolveEffectiveAiPricing(tenantId)` from `@/lib/ai/modelAliases`
  - `checkAiCreditBalance(tenantId, requiredCredit)` from `@/lib/quota`
  - `checkSpendCap(tenantId)` from `@/lib/ai/spendCap`
  - `callLlmJson(...)` from `@/lib/ai/modelRouter`
  - `recordAiUsage(...)` from `@/lib/ai/gemini`
  - `publishRealtimeEvent(...)` from `@/lib/realtime/publisher`
- Produces:
  - `ConversationSummaryRecord` interface
  - `resolveChatSummaryCreditCost(tenantId: string): Promise<number>`
  - `getConversationSummary(tenantId: string, conversationId: string): Promise<ConversationSummaryRecord | null>`
  - `generateConversationSummary(input: { tenantId: string; conversationId: string; userId?: string | null; trigger: "handoff" | "manual" }): Promise<GenerateSummaryResult>`
  - `GET /api/inbox/conversations/[id]/summary`
  - `POST /api/inbox/conversations/[id]/summary`

- [ ] **Step 1: Write failing tests in `src/lib/ai/chatSummary.test.ts`**

Test cases:
1. `resolveChatSummaryCreditCost` returns tenant override, falls back to global, defaults to `2`, preserves `0`.
2. `generateConversationSummary` returns `{ ok: false, code: "quota_exceeded" }` without calling LLM when `checkAiCreditBalance` fails.
3. `generateConversationSummary` returns `{ ok: false, code: "spend_cap_exceeded" }` without calling LLM when `checkSpendCap` returns `allowed: false`.
4. `generateConversationSummary` returns `{ ok: false, code: "no_messages" }` when `MessageLog` has no non-note text messages.
5. On valid JSON from `callLlmJson`, sanitizes lengths, upserts into D1 `ConversationSummary`, calls `recordAiUsage` with `feature: "chat_summary"` and `weight: creditCost`, and publishes `conversation.summary_updated`.
6. On LLM error / invalid JSON, calls `recordAiUsage` with `status: "error", weight: 0` and returns `{ ok: false, code: "llm_failed" }`.

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/ai/chatSummary.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/ai/chatSummary.ts`**

Implement:
- `sanitizeSummaryJson(raw: unknown): { intent: string; summary: string; keyPoints: string[]; nextAction: string } | null`
  - Accepts parsed object or JSON string (strips markdown fences ```` ```json ```` if present).
  - Clamps `intent` to 100 chars, `summary` to 800 chars, `keyPoints` to max 5 non-empty strings × 160 chars, `nextAction` to 240 chars. Returns `null` if `summary` is empty.
- `resolveChatSummaryCreditCost(tenantId)` using `resolveEffectiveAiPricing(tenantId)` + `normalizeChatSummaryCreditCost` ?? `DEFAULT_CHAT_SUMMARY_CREDIT_COST`.
- `getConversationSummary(tenantId, conversationId)` reading from D1 `ConversationSummary` and parsing `keyPointsJson` safely.
- `generateConversationSummary(input)`:
  - Check `creditCost > 0` → `checkAiCreditBalance(tenantId, creditCost)` + `checkSpendCap(tenantId)`.
  - Fetch last 40 rows from D1 `MessageLog` (`WHERE "tenantId" = ?1 AND "conversationId" = ?2 AND COALESCE("isInternalNote", 0) = 0 AND TRIM(COALESCE(body, '')) <> '' ORDER BY "createdAt" DESC LIMIT 40`), reverse to chronological order.
  - Format transcript lines (`User:` / `AI:` / `Operator:`, truncated to 600 chars each).
  - Call `callLlmJson({ tenantId, feature: "chat_summary", prompt, temperature: 0.2, timeoutMs: 12_000 })`.
  - Parse & sanitize; if invalid or call failed → `recordAiUsage({ ..., feature: "chat_summary", status: "error", weight: 0 })` → return `{ ok: false, code: "llm_failed", creditCost }`.
  - Upsert D1 `ConversationSummary` (`ON CONFLICT("conversationId") DO UPDATE SET ...`), call `recordAiUsage({ ..., feature: "chat_summary", status: "success", weight: creditCost })`, publish `conversation.summary_updated` via `publishRealtimeEvent`.

- [ ] **Step 4: Write `src/app/api/inbox/conversations/[id]/summary/route.test.ts` and `route.ts`**

- `GET`: auth + `canViewConversation`, fetches `summary`, latest non-note `MessageLog.id` (`hasNewMessages = Boolean(summary && latestId && summary.lastMessageId !== latestId)`), `creditCost`, `canGenerate = creditCheck.ok && spendOk`.
- `POST`: auth + `canViewConversation`, calls `generateConversationSummary({ ..., trigger: "manual" })`, maps `quota_exceeded`/`spend_cap_exceeded` → `402`, `no_messages` → `400`, `llm_failed` → `502`, success → `200`.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/lib/ai/chatSummary.test.ts "src/app/api/inbox/conversations/[id]/summary/route.test.ts"`
Expected: PASS.

---

### Task 4: Pure WebCrypto Web Push, Waiting Queue Notifier, Service Worker & Push APIs

**Files:**
- Create: `src/lib/notifications/webPush.ts`
- Create: `src/lib/notifications/webPush.test.ts`
- Create: `src/lib/notifications/waitingQueueNotifier.ts`
- Create: `public/sw.js`
- Create: `src/app/api/inbox/notifications/waiting/route.ts`
- Create: `src/app/api/inbox/notifications/waiting/route.test.ts`
- Create: `src/app/api/inbox/push/vapid-key/route.ts`
- Create: `src/app/api/inbox/push/subscribe/route.ts`

**Interfaces:**
- Produces:
  - `isWebPushConfigured(env?: { publicKey?: string; privateKey?: string }): boolean`
  - `sendWebPushNotification(sub: PushSubscriptionKeys, payload: WebPushPayload, opts?): Promise<{ ok: boolean; status: number; gone: boolean; skipped?: boolean }>`
  - `notifyWaitingQueueOperators(input: { tenantId: string; conversationId: string; contactName?: string | null; preview?: string | null; intent?: string | null; reason?: string }): Promise<{ sent: number; pruned: number; skipped: boolean }>`
  - `GET /api/inbox/notifications/waiting` → `{ ok: true, data: { count: number; items: WaitingQueueItem[] } }`
  - `GET /api/inbox/push/vapid-key` → `{ ok: true, enabled: boolean, publicKey: string | null }`
  - `POST /api/inbox/push/subscribe` (returns `403` if `isImpersonating(principal)`)
  - `DELETE /api/inbox/push/subscribe`

- [ ] **Step 1: Write failing tests in `src/lib/notifications/webPush.test.ts`**

Generate a real ephemeral ECDSA P-256 VAPID keypair + ECDH P-256 subscriber keypair using `crypto.subtle` inside the test to verify:
1. `isWebPushConfigured` returns `false` when env keys are empty, and `sendWebPushNotification` returns `{ ok: false, status: 0, gone: false, skipped: true }`.
2. `buildVapidAuthHeader` produces valid 3-part `ES256` JWT matching the endpoint origin (`aud`).
3. `encryptWebPushPayload` produces valid RFC 8291 `aes128gcm` binary header (`salt[16]`, `rs=4096`, `idlen=65`, `keyid[65]`) + ciphertext.
4. `sendWebPushNotification` returns `{ ok: true, status: 201, gone: false }` on `201` and `{ ok: false, status: 410, gone: true }` on `410`.

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/notifications/webPush.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/notifications/webPush.ts` and `src/lib/notifications/waitingQueueNotifier.ts`**

- `webPush.ts`: pure WebCrypto implementation (`base64UrlEncode`/`base64UrlDecode`, raw 65-byte P-256 public key + 32-byte private `d` → JWK import, `ECDSA P-256 SHA-256` signing, `ECDH P-256` + `HKDF-SHA256` RFC 8291 key/nonce derivation with `"WebPush: info\0"` + `"Content-Encoding: aes128gcm\0"` + `"Content-Encoding: nonce\0"`, `AES-128-GCM` encryption with `0x02` delimiter byte, `fetch` POST with `TTL: 60`). Read `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` from `process.env` or `getOptionalBinding`.
- `waitingQueueNotifier.ts`:
  - Check `isWebPushConfigured()`; skip cleanly if false.
  - Query D1 `Conversation` (`assignedAgentId`, `teamId`) + `PushSubscription` for `tenantId`.
  - Filter recipient users via Neon `User` (`id`, `role`, `inboxScope`) + `TeamMember` using `canViewConversation`.
  - Send via `Promise.allSettled`, collect `gone: true` endpoints, delete them from D1 `PushSubscription`.

- [ ] **Step 4: Create `public/sw.js` and push/waiting API routes**

- `public/sw.js`: handle `push` (`showNotification` with `/pintasend.png`, `tag: payload.tag`, `data: { url: payload.url }`, `renotify: true`) and `notificationclick` (focus/navigate existing origin client or `clients.openWindow`).
- `GET /api/inbox/notifications/waiting`: query D1 `Conversation` joined with `Contact`, `ChannelAccount`, `AgentWaitingQueue` (`waitingSince`), and `LEFT JOIN "ConversationSummary"` (`intent`) where `c.status = 'pending' OR EXISTS (... status = 'waiting')`; filter via `canViewConversation`; return `{ ok: true, data: { count: visible.length, items: visible.slice(0, 15) } }`.
- `GET /api/inbox/push/vapid-key`: return `{ ok: true, enabled, publicKey }`.
- `POST/DELETE /api/inbox/push/subscribe`: enforce `requireInboxPrincipal()`, reject `POST` with `403` when `isImpersonating(principal)`, validate HTTPS endpoint URL, upsert/delete in D1 `PushSubscription`.

- [ ] **Step 5: Write `src/app/api/inbox/notifications/waiting/route.test.ts` and run tests**

Verify ABAC filtering (member with `assigned_only` does not see another agent's pending chat), `count` vs `items`, and `intent` inclusion.
Run: `npx vitest run src/lib/notifications/webPush.test.ts src/app/api/inbox/notifications/waiting/route.test.ts`
Expected: PASS.

---

### Task 5: Handoff Integration in `enqueueWaitingList()`

**Files:**
- Modify: `src/lib/ai/autoResponder.ts` (`enqueueWaitingList` around lines 315–385)
- Test: `src/lib/ai/autoResponder.test.ts`

**Interfaces:**
- Consumes: `generateConversationSummary` from `@/lib/ai/chatSummary`, `notifyWaitingQueueOperators` from `@/lib/notifications/waitingQueueNotifier`.

- [ ] **Step 1: Add failing tests in `src/lib/ai/autoResponder.test.ts`**

Mock `generateConversationSummary` and `notifyWaitingQueueOperators`. Verify:
1. When `!alreadyWaiting`, `enqueueWaitingList` publishes `waiting_queue.updated`, invokes `generateConversationSummary({ ..., trigger: "handoff" })`, and invokes `notifyWaitingQueueOperators({ ..., intent })`.
2. When `generateConversationSummary` rejects or returns `quota_exceeded`, handoff still succeeds and `notifyWaitingQueueOperators` is still called with `intent: null`.
3. When `alreadyWaiting === true`, neither summary generation nor Web Push notification is triggered again.

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/lib/ai/autoResponder.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `enqueueWaitingList()` in `src/lib/ai/autoResponder.ts`**

After updating `Conversation.status = 'pending'` and publishing `conversation.updated`:
```ts
if (!alreadyWaiting) {
  await publishRealtimeEvent({
    tenantId: input.tenantId,
    type: "waiting_queue.updated",
    payload: {
      conversationId: input.conversationId,
      contactName: input.contactName ?? null,
      preview: (input.incomingText ?? "").slice(0, 120),
    },
  }).catch(() => {});

  let summaryIntent: string | null = null;
  try {
    const sumRes = await generateConversationSummary({
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      trigger: "handoff",
    });
    if (sumRes.ok) {
      summaryIntent = sumRes.summary.intent || null;
    }
  } catch (err) {
    console.error("[autoResponder] handoff summary failed:", err);
  }

  await notifyWaitingQueueOperators({
    tenantId: input.tenantId,
    conversationId: input.conversationId,
    contactName: input.contactName ?? null,
    preview: (input.incomingText ?? "").slice(0, 120),
    intent: summaryIntent,
    reason,
  }).catch((err) => console.error("[autoResponder] waiting queue push failed:", err));
}
```

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/lib/ai/autoResponder.test.ts`
Expected: PASS.

---

### Task 6: Superadmin LLM Pricing API & UI for `chatSummaryCreditCost` & `"chat_summary"` Route

**Files:**
- Modify: `src/app/api/platform/llm-pricing/route.ts`
- Modify: `src/components/platform/llm/types.ts`
- Modify: `src/components/platform/LlmModelsTable.tsx`
- Modify: `src/components/platform/llm/LlmGlobalPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Test: `src/app/api/platform/llm-pricing/route.test.ts`

- [ ] **Step 1: Add failing test in `src/app/api/platform/llm-pricing/route.test.ts`**

Verify `PUT` passes `chatSummaryCreditCost` (normalized via `normalizeChatSummaryCreditCost`) to `upsertAiPricingRule` for global (`2.5`) and per-tenant (`null` inherits global, `0` free, `3` override).

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/app/api/platform/llm-pricing/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update API and Superadmin UI components**

- `src/app/api/platform/llm-pricing/route.ts`: parse `chatSummaryCreditCost = normalizeChatSummaryCreditCost(body.chatSummaryCreditCost)` and pass into `upsertAiPricingRule({ ..., chatSummaryCreditCost })`.
- `src/components/platform/llm/types.ts`: add `chatSummaryCreditCost: string;` to `GlobalPricingDraft`.
- `src/components/platform/LlmModelsTable.tsx`: initialize `chatSummaryCreditCost: String(initialGlobalPricing.chatSummaryCreditCost ?? 2)` and send it in `handleSaveGlobalPricing`.
- `src/components/platform/llm/LlmGlobalPricingCard.tsx`: add numeric input `"Biaya Kredit Summarize Chat (Global)"` (`min="0"`, `max="50"`, `step="0.5"`).
- `src/components/platform/llm/LlmTenantPricingCard.tsx`: add optional `chatSummaryCreditCost` input to `TenantDraft`, table column, and `PUT` payload (empty = `null` / ikut global).
- `src/components/platform/llm/LlmFeatureRoutesCard.tsx`: add `{ key: "chat_summary", label: "Ringkasan Chat Operator" }` to `FEATURE_LABELS`.

- [ ] **Step 4: Run test to verify pass**

Run: `npx vitest run src/app/api/platform/llm-pricing/route.test.ts`
Expected: PASS.

---

### Task 7: Operator Notification Provider, Bell Popover, Badges, Deep-Link & `ChatSummaryCard`

**Files:**
- Create: `src/components/notifications/OperatorNotificationProvider.tsx`
- Create: `src/components/notifications/NotificationBell.tsx`
- Create: `src/components/inbox/ChatSummaryCard.tsx`
- Modify: `src/app/(app)/layout.tsx`
- Modify: `src/components/dashboard/DashboardSidebarShell.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx`
- Modify: `src/components/inbox/ConversationList.tsx`
- Modify: `src/components/inbox/InboxWorkspace.tsx`
- Modify: `src/components/inbox/ContactSidebar.tsx`
- Test: `src/components/inbox/inbox-ui.test.ts`

- [ ] **Step 1: Add UI helper unit tests in `src/components/inbox/inbox-ui.test.ts`**

Test `formatBadgeCount(n)` (`0 -> ""`, `5 -> "5"`, `120 -> "99+"`) and `formatTitleWithWaitingCount(baseTitle, count)` (`count === 0` strips prefix, `count === 3` returns `"(3) " + baseTitle`).

- [ ] **Step 2: Create `OperatorNotificationProvider.tsx` and `NotificationBell.tsx`**

- `OperatorNotificationProvider`:
  - Provides `useOperatorNotifications()` (`count`, `items`, `loading`, `soundEnabled`, `toggleSound`, `pushSupported`, `pushAvailable`, `pushEnabled`, `pushBusy`, `togglePush`, `refresh`).
  - Fetches `GET /api/inbox/notifications/waiting` on mount, on `visibilitychange` (visible), on WS `waiting_queue.updated` / `conversation.updated` (debounced 300ms via `/api/inbox/ws-token` + `buildAgentWsUrl`), and fallback polling 30s when WS disconnected.
  - Plays soft Web Audio chime when `count` increases and `soundEnabled === true`.
  - Updates `document.title` prefix `(N) ` without corrupting original title.
  - Broadcasts `window.dispatchEvent(new CustomEvent("pintasend:waiting-updated"))`.
  - Handles Service Worker registration (`/sw.js`) and `pushManager.subscribe` / `unsubscribe` via `GET /api/inbox/push/vapid-key` + `POST/DELETE /api/inbox/push/subscribe` (skipped when `isImpersonating === true`).
- `NotificationBell`:
  - Bell button with red/amber count badge.
  - Popover listing up to 15 waiting users (`contactName`, channel label, relative waiting time, `intent` or `lastMessagePreview`), clicking navigates to `/inbox?conv=<id>`.
  - Controls inside popover: toggle **Suara** and toggle **Notifikasi Browser** (hidden if unsupported, VAPID unavailable, or impersonating).

- [ ] **Step 3: Wire badges, Bell, and deep-link across layout & inbox**

- `src/app/(app)/layout.tsx`: wrap body in `<OperatorNotificationProvider tenantId={...} userId={...} isImpersonating={...}>` and place `<NotificationBell />` in mobile top bar.
- `src/components/dashboard/DashboardSidebarShell.tsx`: place `<NotificationBell collapsed={collapsed} />` in sidebar header next to the collapse button.
- `src/components/dashboard/SidebarNav.tsx`: read `count` from `useOperatorNotifications()` and render pill badge (`99+` max) on `/inbox` link (expanded, horizontal mobile, and compact dot/badge in collapsed rail).
- `src/components/inbox/ConversationList.tsx`: render pill badge on the `waiting` ("Menunggu") tab using `waitingCount` from `useOperatorNotifications()`.
- `src/components/inbox/InboxWorkspace.tsx`: read `?conv=<id>` via `useSearchParams()` (wrapped safely or parsed from `window.location.search`) to auto-select the target conversation on mount/navigation, and listen for `"pintasend:waiting-updated"` to refresh list silently.

- [ ] **Step 4: Create `ChatSummaryCard.tsx` and mount inside `ContactSidebar.tsx`**

- Fetches `GET /api/inbox/conversations/${conversation.id}/summary` on mount.
- Renders header `"Ringkasan AI"` + credit cost badge (`"2 kredit AI"` / `"Gratis"`).
- Displays `intent`, `summaryText`, `keyPoints` bullets, `nextAction`, metadata (`Otomatis saat handoff` / `Manual`, `messageCount` pesan, relative time), and `"Ada pesan baru sejak ringkasan terakhir"` badge if `hasNewMessages`.
- Action button `"Buat Ringkasan (X kredit AI)"` / `"Perbarui Ringkasan (X kredit AI)"` calling `POST /api/inbox/conversations/${conversation.id}/summary`; handles `402` quota/spend-cap errors clearly with `"Coba Lagi"`.
- Mount `<ChatSummaryCard conversationId={conversation.id} />` in `ContactSidebar.tsx` directly below the contact identity block.

- [ ] **Step 5: Run verification checks**

Run:
1. `npx vitest run src/lib/ai/modelAliases.test.ts src/lib/quota.test.ts src/lib/ai/chatSummary.test.ts src/lib/notifications/webPush.test.ts "src/app/api/inbox/notifications/waiting/route.test.ts" "src/app/api/inbox/conversations/[id]/summary/route.test.ts" src/app/api/platform/llm-pricing/route.test.ts src/lib/ai/autoResponder.test.ts src/components/inbox/inbox-ui.test.ts`
2. `npx tsc --noEmit`

Expected: All tests PASS and `tsc --noEmit` exits 0.

---

## Plan Self-Review

- **Spec coverage check:**
  - D1 `PushSubscription` & `ConversationSummary` + Neon `AiPricingRule.chatSummaryCreditCost` → Task 1.
  - Quota accounting (`feature IN ('auto_reply', 'chat_summary')`) + `checkAiCreditBalance` → Task 2.
  - Chat summary service + `GET/POST /summary` API → Task 3.
  - Pure WebCrypto Web Push + `waitingQueueNotifier` + `public/sw.js` + `/notifications/waiting` + `/push/*` APIs → Task 4.
  - Handoff integration in `enqueueWaitingList()` → Task 5.
  - Superadmin global & per-tenant pricing UI + `"chat_summary"` feature route → Task 6.
  - `OperatorNotificationProvider`, `NotificationBell`, Sidebar/Tab badges, `?conv=<id>` deep-link, `ChatSummaryCard` → Task 7.
- **No placeholders:** Exact file paths, SQL schemas, interfaces, error codes, and test assertions are specified for every task.
- **Deployment / Migration Reminder (post-implementation):**
  - Apply D1 migration: `wrangler d1 execute pintasend-chat --remote --file=prisma/d1-migrations/2027-01-01-operator-notif-and-chat-summary.sql`
  - Apply Neon migration: `node prisma/apply-migration.mjs prisma/migrations/2027-01-01-chat-summary-credit-cost.sql`
  - Generate & set Worker secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (Web Push stays safely disabled until set).
