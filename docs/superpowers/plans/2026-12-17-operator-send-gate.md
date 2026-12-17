# Operator Send Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Operators can only send outbound inbox messages to a contact when they are the assigned agent of the conversation, or (first reply only) when the user has an open waiting-list request — with server enforcement on both send endpoints and claim-aware UX in the composer.

**Architecture:** A pure gate helper (`src/lib/inbox/sendGate.ts`) is the single authorization rule. It is consumed by the inbox send route and the retry route (both keep their existing D1-first / Neon-fallback dual SQL branches). The waiting-request arm auto-claims the conversation to the sender in the same post-send UPDATE. The client mirrors the rule cosmetically via a helper in `inboxHelpers.ts` used by `ChatThread.tsx`.

**Tech Stack:** Next.js 16 App Router route handlers (this repo's pinned version — do not introduce Next APIs not already used in these files), raw parameterized SQL against Cloudflare D1 (`?N`) and Neon Postgres (`$N`), Vitest with `vi.mock` route tests.

**Spec:** `docs/superpowers/specs/2026-12-17-operator-send-gate-design.md`

## Global Constraints

- Error responses use the existing convention: `Response.json({ error: "<Indonesian message>" }, { status: N })`; gate failures are 409.
- Every SQL change must be made in BOTH branches of each route: D1 (`queryChatD1*`, `?N` placeholders) and Neon (`query*`, `$N` placeholders). Do not edit `bend2/*`.
- No schema migrations: the gate reuses `Conversation.assignedAgentId`, `Conversation.status`, and `AgentWaitingQueue.status` (`waiting` = open request, `claimed` = consumed).
- Internal notes (`isInternalNote: true`) are always allowed on send (never sent to the channel) and never retriable.
- Exact gate copy: unassigned/not-owner → `"Percakapan belum ditugaskan kepada Anda. Claim percakapan terlebih dahulu sebelum membalas pelanggan."`; resolved → `"Percakapan sudah diselesaikan. Buka kembali percakapan sebelum membalas pelanggan."`.
- Test runner commands: single file `npx vitest run <path>`; whole suite `npx vitest run`. Lint: `npm run lint`.
- Commit style follows repo history (`feat(inbox): ...`, `test(inbox): ...`).

---

### Task 1: Pure send-gate helper + unit tests

**Files:**
- Create: `src/lib/inbox/sendGate.ts`
- Test: `src/lib/inbox/sendGate.test.ts`

**Interfaces:**
- Produces (consumed by Tasks 2 and 3):

```ts
export interface SendGateConv {
  assignedAgentId: string | null;
  status: string;
  hasWaitingRequest: boolean; // EXISTS AgentWaitingQueue row with status = 'waiting'
}
export type SendGateDecision = { allowed: true } | { allowed: false; reason: "not_owner" | "resolved" };
export function evaluateOperatorSendGate(
  principal: { id: string; role: string },
  conv: SendGateConv,
): SendGateDecision;
```

Rule order (from the spec): (1) `status === "resolved"` → blocked `resolved`; (2) `role === "platform_admin"` → allowed; (3) `assignedAgentId === principal.id` → allowed; (4) `assignedAgentId == null && hasWaitingRequest` → allowed (first-reply arm; the caller performs auto-claim); otherwise blocked `not_owner`.

- [ ] **Step 1: Write the failing tests**

Create `src/lib/inbox/sendGate.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { evaluateOperatorSendGate } from "./sendGate";

const member = { id: "m1", role: "member" };
const supervisor = { id: "s1", role: "supervisor" };
const platformAdmin = { id: "p1", role: "platform_admin" };

describe("evaluateOperatorSendGate", () => {
  it("blocks resolved conversations even for the assigned agent", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "m1", status: "resolved", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });

  it("allows the assigned agent regardless of role or waiting request", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "m1", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(supervisor, { assignedAgentId: "s1", status: "pending", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
  });

  it("blocks unassigned operators and other agents' conversations, even supervisors", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(supervisor, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
  });

  it("allows exactly the first reply on an unassigned conversation with an open waiting request", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "pending", hasWaitingRequest: true }),
    ).toEqual({ allowed: true });
    // Waiting request does not rescue another agent's conversation or a resolved one.
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "u2", status: "open", hasWaitingRequest: true }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "resolved", hasWaitingRequest: true }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });

  it("exempts platform_admin from the assignment requirement but not from resolved", () => {
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: null, status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: null, status: "resolved", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/inbox/sendGate.test.ts`
Expected: FAIL — cannot resolve `./sendGate`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/inbox/sendGate.ts`:

```ts
/**
 * Gate otorisasi kirim pesan keluar operator pada inbox multi-agent.
 * Aturan (lihat docs/superpowers/specs/2026-12-17-operator-send-gate-design.md):
 * 1. Percakapan `resolved` tidak boleh dibalas (harus dibuka kembali).
 * 2. platform_admin dikecualikan dari syarat assignment (user-nya bisa jadi bukan
 *    anggota `User` tenant tujuan sehingga assignment tidak valid).
 * 3. Arm assignment: hanya agen yang ditugaskan pada percakapan.
 * 4. Arm permintaan user: satu balasan pertama pada percakapan unassigned dengan
 *    baris AgentWaitingQueue berstatus 'waiting' — pemanggil wajib meng-auto-claim
 *    percakapan kepada pengirim pada UPDATE pasca-kirim.
 */
export interface SendGateConv {
  assignedAgentId: string | null;
  status: string;
  hasWaitingRequest: boolean;
}

export type SendGateDecision =
  | { allowed: true }
  | { allowed: false; reason: "not_owner" | "resolved" };

export function evaluateOperatorSendGate(
  principal: { id: string; role: string },
  conv: SendGateConv,
): SendGateDecision {
  if (conv.status === "resolved") {
    return { allowed: false, reason: "resolved" };
  }
  if (principal.role === "platform_admin") {
    return { allowed: true };
  }
  if (conv.assignedAgentId === principal.id) {
    return { allowed: true };
  }
  if (conv.assignedAgentId === null && conv.hasWaitingRequest) {
    return { allowed: true };
  }
  return { allowed: false, reason: "not_owner" };
}

export const SEND_GATE_NOT_OWNER_MESSAGE =
  "Percakapan belum ditugaskan kepada Anda. Claim percakapan terlebih dahulu sebelum membalas pelanggan.";
export const SEND_GATE_RESOLVED_MESSAGE =
  "Percakapan sudah diselesaikan. Buka kembali percakapan sebelum membalas pelanggan.";
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/inbox/sendGate.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/inbox/sendGate.ts src/lib/inbox/sendGate.test.ts
git commit -m "feat(inbox): add pure operator send-gate helper with waiting-request arm"
```

---

### Task 2: Enforce the gate on `POST /api/inbox/conversations/[id]/messages` + auto-claim

**Files:**
- Modify: `src/app/api/inbox/conversations/[id]/messages/route.ts`
- Test: `src/app/api/inbox/inbox-routes.test.ts` (update existing POST cases + add new ones)

**Interfaces:**
- Consumes: `evaluateOperatorSendGate`, `SEND_GATE_NOT_OWNER_MESSAGE`, `SEND_GATE_RESOLVED_MESSAGE` from `@/lib/inbox/sendGate` (Task 1).
- Produces: conversation row field `hasWaitingRequest` (replaces `hasOperatorRequest`) on `ConversationDetailRow` — D1/Neon SELECTs alias `EXISTS (... status = 'waiting')` to `"hasWaitingRequest"`. Neon-branch conversation UPDATE now takes params `[conv.id, conv.tenantId, principal.id]` and contains `"assignedAgentId" = COALESCE("assignedAgentId", $3)`.

**Code facts for the implementer (current file layout):**
- `ConversationDetailRow` interface (near top) has `hasOperatorRequest?: number | boolean | null;` — rename to `hasWaitingRequest?: number | boolean | null;`.
- `loadAuthorizedConversation` contains two SELECT strings (D1 `?1/?2`, Neon `$1/$2`), each embedding:
  `EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status IN ('waiting', 'claimed')) AS "hasOperatorRequest"`.
- POST handler gate block (after `const { conv } = loaded;`):
```ts
const hasOperatorConnection =
  Boolean(conv.hasOperatorRequest) ||
  (Boolean(conv.assignedAgentId) && conv.status !== "resolved");
if (!isInternalNote && !hasOperatorConnection) { ...409... }
```
- Post-send Conversation updates: D1 branch `queryChatD1('UPDATE "Conversation" SET "unreadCount" = 0, "botPaused" = 1, ... WHERE id = ?2 AND "tenantId" = ?3', [nowIso, conv.id, conv.tenantId], d1)`; Neon branch `query('UPDATE "Conversation" SET "unreadCount" = 0, "botPaused" = true, ... WHERE id = $1 AND "tenantId" = $2', [conv.id, conv.tenantId])`.

- [ ] **Step 1: Update/extend the failing tests first**

In `src/app/api/inbox/inbox-routes.test.ts`:

1. In the two passing POST cases ("dispatches outbound via adapter..." and "livechat channel passes quotaCount: 0"), rename the mocked conversation field `hasOperatorRequest: 1` → `hasWaitingRequest: 1`.
2. In the blocked case ("blocks operator reply when no operator request exists"), rename `hasOperatorRequest: 0` → `hasWaitingRequest: 0` and strengthen the assertion:

```ts
const json = (await res.json()) as { error: string };
expect(res.status).toBe(409);
expect(json.error).toContain("Claim percakapan terlebih dahulu");
```

3. Strengthen the outbound-dispatch case's UPDATE assertion (auto-claim params now include the sender id) and add a COALESCE assertion right after the existing `expect(query).toHaveBeenCalledWith(expect.stringContaining('"botPaused" = true'), ["conv-1", "t1"]);`:

```ts
expect(query).toHaveBeenCalledWith(
  expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
  ["conv-1", "t1", "u1"],
);
```

4. Append these new tests inside the same `describe` block:

```ts
it("POST /conversations/[id]/messages blocks reply in another agent's conversation even with a waiting row", async () => {
  vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
  vi.mocked(queryOne).mockResolvedValueOnce({
    id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
    externalThreadId: "62812@c.us", status: "open", assignedAgentId: "u2", teamId: null,
    botPaused: false, hasWaitingRequest: 1, channelType: "whatsapp_baileys",
    channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
    channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
  });
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Halo" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  expect(res.status).toBe(409);
  expect(getChannelAdapter).not.toHaveBeenCalled();
});

it("POST /conversations/[id]/messages blocks supervisor who has not claimed the conversation", async () => {
  vi.mocked(auth).mockResolvedValue({ user: { id: "s1", tenantId: "t1", role: "supervisor" } } as never);
  vi.mocked(queryOne).mockResolvedValueOnce({
    id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
    externalThreadId: "62812@c.us", status: "open", assignedAgentId: null, teamId: null,
    botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
    channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
    channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
  });
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Halo" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  expect(res.status).toBe(409);
});

it("POST /conversations/[id]/messages lets member make the waiting-request first reply and auto-claims the conversation", async () => {
  vi.mocked(auth).mockResolvedValue({ user: { id: "m1", tenantId: "t1", role: "member" } } as never);
  vi.mocked(queryOne)
    .mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "pending", assignedAgentId: null, teamId: null,
      botPaused: false, hasWaitingRequest: 1, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    })
    .mockResolvedValueOnce({ inboxScope: "assigned_only" }); // loadMemberInboxAccess for member role
  const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-9", status: "sent" });
  vi.mocked(getChannelAdapter).mockReturnValue({
    type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
  });
  vi.mocked(query).mockResolvedValueOnce([]);
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Baik kak, saya operator PintaSend" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  expect(res.status).toBe(201);
  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
    ["conv-1", "t1", "m1"],
  );
});

it("POST /conversations/[id]/messages blocks the assigned agent when the conversation is resolved", async () => {
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
  vi.mocked(queryOne).mockResolvedValueOnce({
    id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
    externalThreadId: "62812@c.us", status: "resolved", assignedAgentId: "u1", teamId: null,
    botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
    channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
    channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
  });
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Halo" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  const json = (await res.json()) as { error: string };
  expect(res.status).toBe(409);
  expect(json.error).toContain("Buka kembali percakapan");
});

it("POST /conversations/[id]/messages exempts platform_admin from assignment", async () => {
  vi.mocked(auth).mockResolvedValue({ user: { id: "p1", tenantId: "t1", role: "platform_admin" } } as never);
  vi.mocked(queryOne).mockResolvedValueOnce({
    id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
    externalThreadId: "62812@c.us", status: "open", assignedAgentId: null, teamId: null,
    botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
    channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
    channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
  });
  const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-p", status: "sent" });
  vi.mocked(getChannelAdapter).mockReturnValue({
    type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
  });
  vi.mocked(query).mockResolvedValueOnce([]);
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Halo dari platform admin" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  expect(res.status).toBe(201);
});
```

Note: the spec's "claimed queue row no longer authorizes" case is covered structurally — after Task 2's SELECT change, a `claimed`-only row yields `hasWaitingRequest: 0`, which is exactly the blocked case above; there is no distinct mock shape for it.

5. Also append a success case proving supervisors can send once assigned to them:

```ts
it("POST /conversations/[id]/messages allows supervisor after claiming the conversation", async () => {
  vi.mocked(auth).mockResolvedValue({ user: { id: "s1", tenantId: "t1", role: "supervisor" } } as never);
  vi.mocked(queryOne).mockResolvedValueOnce({
    id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
    externalThreadId: "62812@c.us", status: "open", assignedAgentId: "s1", teamId: null,
    botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
    channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
    channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
  });
  const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-s1", status: "sent" });
  vi.mocked(getChannelAdapter).mockReturnValue({
    type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
  });
  vi.mocked(query).mockResolvedValueOnce([]);
  const res = await postMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Halo kak, saya supervisor yang menangani chat ini" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
  expect(res.status).toBe(201);
});
```

- [ ] **Step 2: Run tests to verify the new/updated expectations fail**

Run: `npx vitest run src/app/api/inbox/inbox-routes.test.ts`
Expected: FAIL — route still selects `hasOperatorRequest`, old gate logic lets owner/unassigned+waiting pass without COALESCE assignment, resolved/other-agent/supervisor/unassigned-platform cases behave differently.

- [ ] **Step 3: Implement the route changes**

In `src/app/api/inbox/conversations/[id]/messages/route.ts`:

1. Add import: `import { evaluateOperatorSendGate, SEND_GATE_NOT_OWNER_MESSAGE, SEND_GATE_RESOLVED_MESSAGE } from "@/lib/inbox/sendGate";`
2. Rename the interface field `hasOperatorRequest?: number | boolean | null;` → `hasWaitingRequest?: number | boolean | null;`
3. In BOTH SELECT strings inside `loadAuthorizedConversation` (D1 and Neon), replace the EXISTS subquery alias clause:

from:
```
EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status IN ('waiting', 'claimed')) AS "hasOperatorRequest",
```
to:
```
EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = 'waiting') AS "hasWaitingRequest",
```

4. Replace the POST gate block with:

```ts
// Gate operator: hanya agen yang ditugaskan (atau balasan pertama atas
// permintaan user di waiting list — auto-claim) yang boleh membalas kontak.
// Catatan internal tidak dikirim ke pelanggan sehingga tetap diizinkan.
if (!isInternalNote) {
  const gate = evaluateOperatorSendGate(principal, {
    assignedAgentId: conv.assignedAgentId,
    status: conv.status,
    hasWaitingRequest: Boolean(conv.hasWaitingRequest),
  });
  if (!gate.allowed) {
    return Response.json(
      { error: gate.reason === "resolved" ? SEND_GATE_RESOLVED_MESSAGE : SEND_GATE_NOT_OWNER_MESSAGE },
      { status: 409 },
    );
  }
}
```

5. Post-send conversation UPDATE — auto-claim on the waiting arm. D1 branch becomes:

```ts
await queryChatD1(
  'UPDATE "Conversation" SET "unreadCount" = 0, "botPaused" = 1, ' +
    '"assignedAgentId" = COALESCE("assignedAgentId", ?2), ' +
    'status = CASE WHEN status IN (\'pending\', \'resolved\') THEN \'open\' ELSE status END, ' +
    '"resolvedAt" = CASE WHEN status = \'resolved\' THEN NULL ELSE "resolvedAt" END, ' +
    '"operatorHandledAt" = COALESCE("operatorHandledAt", ?1), "updatedAt" = ?1 WHERE id = ?3 AND "tenantId" = ?4',
  [nowIso, principal.id, conv.id, conv.tenantId],
  d1,
);
```

Neon branch becomes:

```ts
await query(
  'UPDATE "Conversation" SET "unreadCount" = 0, "botPaused" = true, ' +
    '"assignedAgentId" = COALESCE("assignedAgentId", $3), ' +
    'status = CASE WHEN status IN (\'pending\', \'resolved\') THEN \'open\' ELSE status END, ' +
    '"resolvedAt" = CASE WHEN status = \'resolved\' THEN NULL ELSE "resolvedAt" END, ' +
    '"operatorHandledAt" = COALESCE("operatorHandledAt", NOW()), "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
  [conv.id, conv.tenantId, principal.id],
);
```

(The `AgentWaitingQueue` claim UPDATEs after these statements stay unchanged — `COALESCE("claimedByUserId", …)` already makes the first reply consume the request.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/app/api/inbox/inbox-routes.test.ts`
Expected: PASS — all existing GET/POST/assign/ws-token/canned cases plus the new gate cases.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/inbox/conversations/[id]/messages/route.ts" src/app/api/inbox/inbox-routes.test.ts
git commit -m "feat(inbox): enforce assigned-only operator send gate with waiting-request auto-claim"
```

---

### Task 3: Enforce the same gate on `POST .../messages/retry`

**Files:**
- Modify: `src/app/api/inbox/conversations/[id]/messages/retry/route.ts`
- Test (create): `src/app/api/inbox/conversations/[id]/messages/retry/route.test.ts`

**Interfaces:**
- Consumes: `evaluateOperatorSendGate`, `SEND_GATE_NOT_OWNER_MESSAGE`, `SEND_GATE_RESOLVED_MESSAGE` from `@/lib/inbox/sendGate` (Task 1).
- Produces: none consumed later. Route-local `ConversationRow` gains `status: string; hasWaitingRequest: number | boolean | null;`.

**Code facts for the implementer:**
- Route-local interfaces: `ConversationRow` (id, tenantId, channelAccountId, externalThreadId, assignedAgentId, teamId, channelType, channelExternalId, channelConfigJson, channelDeviceId) — extend it; `FailedMessageRow` unchanged.
- The route loads the conversation with two SELECT branches (D1 `?1/?2`, Neon `$1/$2`) joining `ChannelAccount`, then checks `canViewConversation`, then loads the failed `MessageLog` row. The gate must be inserted immediately after the `canViewConversation` check and BEFORE the failed-message SELECT.
- The route currently updates only `MessageLog` after a successful resend; the waiting-arm auto-claim conversation UPDATE is added after that update, guarded by `conv.assignedAgentId === null`.

- [ ] **Step 1: Write the failing tests**

Create `src/app/api/inbox/conversations/[id]/messages/retry/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST as retryMessage } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { getChannelAdapter } from "@/lib/channels/registry";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({ assertTenantCanOperate: vi.fn() }));
vi.mock("@/lib/channels/registry", () => ({ getChannelAdapter: vi.fn() }));
vi.mock("@/lib/realtime/publisher", () => ({ publishRealtimeEvent: vi.fn() }));

const MEMBER_SESSION = { user: { id: "m1", tenantId: "t1", role: "member" } } as never;

function convRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "conv-1",
    tenantId: "t1",
    channelAccountId: "ca-1",
    externalThreadId: "62812@c.us",
    assignedAgentId: null,
    teamId: null,
    status: "open",
    hasWaitingRequest: 0,
    channelType: "whatsapp_baileys",
    channelExternalId: "sess-1",
    channelConfigJson: "{}",
    channelDeviceId: "dev-1",
    ...overrides,
  };
}

function failedRow() {
  return {
    id: "ml-1",
    body: "Halo kak",
    type: "text",
    mediaUrl: null,
    mimetype: null,
    status: "failed",
    senderType: "agent",
    senderUserId: "m1",
    isInternalNote: false,
  };
}

function call() {
  return retryMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages/retry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId: "ml-1" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
}

describe("POST /api/inbox/conversations/[id]/messages/retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertTenantCanOperate).mockResolvedValue({ ok: true });
    vi.mocked(publishRealtimeEvent).mockResolvedValue({ ok: true, skipped: false });
  });

  it("rejects unassigned member retry with 409 before touching the message row", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow())
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await call();
    const json = (await res.json()) as { error: string };
    expect(res.status).toBe(409);
    expect(json.error).toContain("Claim percakapan terlebih dahulu");
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects retry in another agent's conversation with 409", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "u2" }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await call();
    expect(res.status).toBe(409);
  });

  it("resends a failed message for the assigned operator", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "m1" }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" })
      .mockResolvedValueOnce(failedRow());
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-r1", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValue([]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE \"MessageLog\" SET status = 'sent'"),
      expect.arrayContaining(["ml-1", "t1"]),
    );
  });

  it("auto-claims the conversation when retrying via the waiting-request arm", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ status: "pending", hasWaitingRequest: 1 }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" })
      .mockResolvedValueOnce(failedRow());
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-r2", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValue([]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
      ["conv-1", "t1", "m1"],
    );
  });

  it("rejects retry on a resolved conversation with 409", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "m1", status: "resolved" }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await call();
    const json = (await res.json()) as { error: string };
    expect(res.status).toBe(409);
    expect(json.error).toContain("Buka kembali percakapan");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run "src/app/api/inbox/conversations/[id]/messages/retry/route.test.ts"`
Expected: FAIL — route has no gate (unassigned and other-agent cases return 200/500 paths), conversation SELECT has no `hasWaitingRequest`, no COALESCE conversation UPDATE.

- [ ] **Step 3: Implement the route changes**

In `src/app/api/inbox/conversations/[id]/messages/retry/route.ts`:

1. Add import: `import { evaluateOperatorSendGate, SEND_GATE_NOT_OWNER_MESSAGE, SEND_GATE_RESOLVED_MESSAGE } from "@/lib/inbox/sendGate";`
2. Extend `ConversationRow` with `status: string;` and `hasWaitingRequest: number | boolean | null;`
3. In BOTH conversation SELECT strings add the two columns right after `c."assignedAgentId", c."teamId", `:

```sql
c.status,
EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = 'waiting') AS "hasWaitingRequest",
```

(Use `?1`/`?2` binding style exactly as the surrounding D1 string already does; the EXISTS clause adds no bound params.)

4. Insert the gate immediately after the `canViewConversation` `forbidden()` check and before the failed-message lookup:

```ts
// Gate retry sama dengan kirim baru: hanya agen yang ditugaskan, atau balasan
// pertama atas permintaan user (auto-claim di bawah).
const gate = evaluateOperatorSendGate(principal, {
  assignedAgentId: conv.assignedAgentId,
  status: conv.status,
  hasWaitingRequest: Boolean(conv.hasWaitingRequest),
});
if (!gate.allowed) {
  return Response.json(
    { error: gate.reason === "resolved" ? SEND_GATE_RESOLVED_MESSAGE : SEND_GATE_NOT_OWNER_MESSAGE },
    { status: 409 },
  );
}
```

5. After the existing successful-resend `MessageLog` UPDATE (both `if (d1) { … } else { … }` arms have run), append the waiting-arm auto-claim conversation update:

```ts
if (conv.assignedAgentId === null) {
  if (d1) {
    await queryChatD1(
      'UPDATE "Conversation" SET "assignedAgentId" = COALESCE("assignedAgentId", ?1), "botPaused" = 1, ' +
        "status = CASE WHEN status IN ('pending', 'resolved') THEN 'open' ELSE status END, " +
        '"updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
      [principal.id, now.toISOString(), conv.id, conv.tenantId],
      d1,
    ).catch(() => {});
  } else {
    await query(
      'UPDATE "Conversation" SET "assignedAgentId" = COALESCE("assignedAgentId", $3), "botPaused" = true, ' +
        "status = CASE WHEN status IN ('pending', 'resolved') THEN 'open' ELSE status END, " +
        '"updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
      [conv.id, conv.tenantId, principal.id],
    ).catch(() => {});
  }
}
```

(`now` already exists in scope from `const now = new Date();` above the MessageLog update; `queryChatD1` and `query` are already imported.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/api/inbox/conversations/[id]/messages/retry/route.test.ts"`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/inbox/conversations/[id]/messages/retry/route.ts" "src/app/api/inbox/conversations/[id]/messages/retry/route.test.ts"
git commit -m "feat(inbox): apply operator send gate to failed-message retry endpoint"
```

---

### Task 4: Claim-aware composer UI in `ChatThread`

**Files:**
- Modify: `src/components/inbox/inboxHelpers.ts`
- Modify: `src/components/inbox/ChatThread.tsx`
- Test: `src/components/inbox/inbox-ui.test.ts`

**Interfaces:**
- Produces (used by ChatThread within this task):

```ts
export function canReplyInConversation(
  currentUser: { id: string },
  conversation: Pick<ConversationItem, "assignedAgentId" | "status" | "waitingStatus"> | null,
): boolean;
```

Semantics: `false` for null conversation or `status === "resolved"`; `true` when `assignedAgentId === currentUser.id`; otherwise `true` only when the conversation is unassigned and there is an open user request (`status === "pending" || waitingStatus === "waiting"`). This is a UX mirror only — the server (Tasks 1–3) remains authoritative, and `platform_admin` gets no client-side exemption.

**Code facts for the implementer (`ChatThread.tsx`):**
- Existing import block from `"./inboxHelpers"` (near the top) lists helpers alphabetically — add `canReplyInConversation` to it.
- State list around lines 279–295 includes `const [isInternalNote, setIsInternalNote] = useState(false);`.
- Derived flags exist after the `if (!conversation) { return (…) }` early return: `const isResolved = conversation.status === "resolved";` and `const isMine = conversation.assignedAgentId === currentUser.id;` (~lines 993–994).
- Composer mode toggle lives inside the `<form>`: a Reply `<button type="button" onClick={() => setIsInternalNote(false)} …>` and an Internal Note `<button type="button" onClick={() => setIsInternalNote(true)} …>`.
- Textarea placeholder currently: `isInternalNote ? "Tulis catatan internal untuk tim (tidak dikirim ke kontak)..." : "Tulis balasan pesan..."`.
- Header Claim button renders when `{!isMine && (…)}` with base classes `inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50`.
- Failed-message retry button renders under `{msg.status === "failed" && !isIncoming && !isNote && (…)}` with `disabled={retryingId === msg.id}`.
- `sendMessageText` posts `{ body: text, type, …, isInternalNote }` to the messages endpoint.

- [ ] **Step 1: Write the failing helper tests**

Append to the `describe("inboxHelpers", …)` block in `src/components/inbox/inbox-ui.test.ts` (also add `canReplyInConversation` to the existing import list from `"./inboxHelpers"`):

```ts
it("canReplyInConversation hanya mengizinkan assignee atau permintaan waiting pertama", () => {
  const me = { id: "m1" };
  expect(canReplyInConversation(me, null)).toBe(false);
  expect(
    canReplyInConversation(me, { assignedAgentId: "m1", status: "open", waitingStatus: null }),
  ).toBe(true);
  expect(
    canReplyInConversation(me, { assignedAgentId: "m1", status: "resolved", waitingStatus: null }),
  ).toBe(false);
  expect(
    canReplyInConversation(me, { assignedAgentId: null, status: "open", waitingStatus: null }),
  ).toBe(false);
  expect(
    canReplyInConversation(me, { assignedAgentId: null, status: "pending", waitingStatus: "waiting" }),
  ).toBe(true);
  expect(
    canReplyInConversation(me, { assignedAgentId: null, status: "open", waitingStatus: "waiting" }),
  ).toBe(true);
  expect(
    canReplyInConversation(me, { assignedAgentId: "u2", status: "pending", waitingStatus: "waiting" }),
  ).toBe(false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/inbox/inbox-ui.test.ts`
Expected: FAIL — `canReplyInConversation` is not exported from `./inboxHelpers`.

- [ ] **Step 3: Implement the helper**

In `src/components/inbox/inboxHelpers.ts`, extend the type import to include `ConversationItem`:

```ts
import type { CannedResponseItem, ConversationItem, InboxMessageItem, PeerPresence } from "./types";
```

and append:

```ts
/**
 * Cermin sisi klien dari gate operator kirim pesan (server tetap otoritatif):
 * balasan keluar hanya untuk agen yang ditugaskan pada percakapan, atau balasan
 * pertama atas permintaan user di waiting list (percakapan belum di-assign).
 */
export function canReplyInConversation(
  currentUser: { id: string },
  conversation: Pick<ConversationItem, "assignedAgentId" | "status" | "waitingStatus"> | null,
): boolean {
  if (!conversation) return false;
  if (conversation.status === "resolved") return false;
  if (conversation.assignedAgentId === currentUser.id) return true;
  const openRequest =
    conversation.status === "pending" || conversation.waitingStatus === "waiting";
  return conversation.assignedAgentId === null && openRequest;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/inbox/inbox-ui.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire the gate into ChatThread**

In `src/components/inbox/ChatThread.tsx`:

1. Add `canReplyInConversation` to the existing `from "./inboxHelpers"` import list.
2. Add an effect that locks the composer to Internal Note whenever the current conversation is not replayable — place it with the other `useEffect`s (before the `if (!conversation) return (…)` early return, since all hooks must stay above it):

```ts
useEffect(() => {
  if (conversation && !canReplyInConversation(currentUser, conversation)) {
    setIsInternalNote(true);
  }
}, [
  conversation?.id,
  conversation?.assignedAgentId,
  conversation?.status,
  conversation?.waitingStatus,
  currentUser.id,
]);
```

3. Add the derived flag right after `const isMine = conversation.assignedAgentId === currentUser.id;`:

```ts
const canReply = canReplyInConversation(currentUser, conversation);
```

4. Lock the Reply mode-toggle button (keep Internal Note button as-is):

```tsx
<button
  type="button"
  disabled={!canReply}
  onClick={() => {
    if (canReply) setIsInternalNote(false);
  }}
  title={canReply ? undefined : "Claim percakapan untuk membalas pelanggan"}
  className={`relative rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    !isInternalNote ? "text-fg" : "text-fg-muted"
  }`}
>
```

(Only the `onClick`, `disabled`, `title`, and `className` lines change; the motion-pill and label children stay untouched.)

5. Switch the textarea placeholder for the locked state:

```tsx
placeholder={
  isInternalNote
    ? canReply
      ? "Tulis catatan internal untuk tim (tidak dikirim ke kontak)..."
      : "Claim percakapan untuk membalas pelanggan — tulis catatan internal di sini..."
    : "Tulis balasan pesan..."
}
```

6. Force note mode on submit so a stale UI state can never send an outbound reply: inside `sendMessageText`, change the payload field from `isInternalNote,` to:

```ts
isInternalNote: !canReply || isInternalNote,
```

(`canReply` is in scope because `sendMessageText` is defined after the early return in the component body; verify during implementation — if the function is declared before the early return, compute `const replyAllowed = canReplyInConversation(currentUser, conversation);` at the top of `sendMessageText` and use `isInternalNote: !replyAllowed || isInternalNote,` instead.)

7. Highlight the header Claim button when the operator cannot reply — replace its `className` with:

```tsx
className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
  canReply
    ? "border-line bg-surface text-fg hover:bg-surface-2"
    : "border-accent/50 bg-accent/10 text-accent-bright hover:bg-accent/20"
}`}
```

8. Disable the failed-message retry button for non-replyable conversations — change its opening to:

```tsx
{msg.status === "failed" && !isIncoming && !isNote && (
  <button
    type="button"
    disabled={retryingId === msg.id || !canReply}
    title={canReply ? undefined : "Claim percakapan terlebih dahulu"}
    …
```

(remaining props/classNames unchanged).

- [ ] **Step 6: Run the component-adjacent tests and typecheck**

Run: `npx vitest run src/components/inbox/inbox-ui.test.ts src/app/api/inbox/inbox-routes.test.ts`
Expected: PASS. Also run `npx tsc --noEmit` — expected: no new errors in the touched files (pre-existing repo errors, if any, are out of scope).

- [ ] **Step 7: Commit**

```bash
git add src/components/inbox/inboxHelpers.ts src/components/inbox/ChatThread.tsx src/components/inbox/inbox-ui.test.ts
git commit -m "feat(inbox): lock composer to internal notes until operator claims conversation"
```

---

### Task 5: Full-suite verification

**Files:** none new — verification only.

- [ ] **Step 1: Run the entire test suite**

Run: `npx vitest run`
Expected: PASS across the suite, in particular `src/lib/inbox/sendGate.test.ts`, `src/app/api/inbox/inbox-routes.test.ts`, the retry route tests, and `src/components/inbox/inbox-ui.test.ts`. Any failure caused by the gate rename (`hasOperatorRequest` → `hasWaitingRequest`) in other files must be fixed in this step (grep the repo for `hasOperatorRequest` — only the messages route and the inbox-routes test should reference it, and both were updated in Task 2).

- [ ] **Step 2: Run lint on the touched files**

Run: `npm run lint`
Expected: no new errors attributable to the changed files.

- [ ] **Step 3: Commit any residual fixes**

```bash
git add -u
git commit -m "test(inbox): stabilize suite after operator send gate rollout"
```

(Skip this commit when Steps 1–2 are clean with nothing staged.)
