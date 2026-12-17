# LLM Auto-Retry & Anti-Duplicate Reply Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add automatic timeout/retry resilience to LLM calls (`callGeminiJson`) and eliminate duplicate/repeated LLM auto-replies across WhatsApp webhooks and conversation context.

**Architecture:** `callGeminiJson` wraps `fetch` with per-attempt `AbortSignal` timeouts (12s) and exponential backoff + jitter retries (up to 3 attempts) on transient HTTP statuses (`408`, `429`, `500`, `502`, `503`, `504`), network/timeout errors, empty responses, and invalid JSON. `POST /api/webhooks/gateway` deduplicates incoming `message.received` events by `externalMessageId` in `MessageLog` and dispatches `maybeRunAiAutoReply` via `runAfterResponse` (`ctx.waitUntil`). `autoResponder.ts` removes the current incoming message from `historyRows`, instructs the LLM not to repeat previous assistant replies, and blocks identical consecutive bot replies within 30 seconds.

**Tech Stack:** TypeScript, Next.js 16 App Router, Cloudflare Workers (`ctx.waitUntil` via `runAfterResponse`), Vitest.

## Global Constraints
- Max 3 attempts (1 initial + 2 retries) by default, 12s timeout per attempt, silent failure to customer when all retries fail (recorded as `status: "error"` in `AiUsageLog`).
- Never expose internal vendor/model/infra trade secrets to tenant-facing UI or prompts.
- Preserve existing behavior for non-transient errors (e.g. missing API key, 400/401/403).

---

### Task 1: Auto-retry & timeout in `src/lib/ai/gemini.ts`

**Files:**
- Modify: `src/lib/ai/gemini.ts`
- Create: `src/lib/ai/gemini.test.ts`

- [ ] **Step 1: Write failing tests in `src/lib/ai/gemini.test.ts`**
  - Test retry on 503 then 200 success (2 calls, `ok: true`, `attempts: 2`).
  - Test retry on 429 / empty candidate text / invalid JSON then 200 success.
  - Test retry on `AbortError` / timeout then failure after 3 attempts (`ok: false`, `attempts: 3`, error mentions percobaan).
  - Test NO retry on 400 Bad Request (`ok: false`, `attempts: 1`, 1 fetch call).
- [ ] **Step 2: Run `npx vitest run src/lib/ai/gemini.test.ts` to verify failure**
- [ ] **Step 3: Implement `callGeminiJson` timeout, transient error classification, `Retry-After` / exponential backoff + jitter, and `attempts` field in `src/lib/ai/gemini.ts`**
- [ ] **Step 4: Run `npx vitest run src/lib/ai/gemini.test.ts` to verify PASS**
- [ ] **Step 5: Commit Task 1**

---

### Task 2: Prompt history deduplication & identical consecutive reply guard in `src/lib/ai/autoResponder.ts`

**Files:**
- Modify: `src/lib/ai/autoResponder.ts`
- Modify: `src/lib/ai/autoResponder.test.ts`

- [ ] **Step 1: Write failing tests in `src/lib/ai/autoResponder.test.ts`**
  - Test that when `historyRows` ends with the current incoming message (`direction: "incoming"`, `body === incomingText`), it is excluded from `RIWAYAT CHAT TERAKHIR` so it is not duplicated in the prompt.
  - Test that when the last bot reply in `historyRows` (within 30 seconds) has the exact same normalized text as `ai.reply`, `sendMessage` is NOT called (`handled: false`).
- [ ] **Step 2: Run `npx vitest run src/lib/ai/autoResponder.test.ts` to verify failure**
- [ ] **Step 3: Implement history deduplication, anti-repetition prompt rule, and recent identical reply guard in `src/lib/ai/autoResponder.ts`**
- [ ] **Step 4: Run `npx vitest run src/lib/ai/autoResponder.test.ts` to verify PASS**
- [ ] **Step 5: Commit Task 2**

---

### Task 3: Webhook `externalMessageId` deduplication & non-blocking `runAfterResponse` in `src/app/api/webhooks/gateway/route.ts`

**Files:**
- Modify: `src/app/api/webhooks/gateway/route.ts`
- Create: `src/app/api/webhooks/gateway/dedup.test.ts` (testing extracted deduplication helper or route handler)

- [ ] **Step 1: Write failing test for duplicate `externalMessageId` skip**
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Add `isDuplicateInboundMessage(tenantId, externalMessageId)` check in `src/app/api/webhooks/gateway/route.ts` and wrap `maybeRunAiAutoReply` in `runAfterResponse(...)`**
- [ ] **Step 4: Run test to verify PASS**
- [ ] **Step 5: Run full verification (`npx tsc --noEmit`, `npx eslint`, `npm test`) and commit**
