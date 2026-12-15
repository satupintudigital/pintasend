# Agent Waiting List & User-Approval Escalation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix premature AI escalation on out-of-KB questions, require user approval before connecting to a human agent, and track a persistent `AgentWaitingQueue` where AI remains active until an operator claims the conversation.

**Architecture:** Add `AgentWaitingQueue` to Prisma & Neon PostgreSQL to record `requestedAt`, `claimedAt`, `resolvedAt`, `waitDurationSec`, and `handleDurationSec`. Update `src/lib/ai/autoResponder.ts` so out-of-KB questions ask for user approval without pausing the bot, and approved/requested handoffs enqueue into `AgentWaitingQueue` (`Conversation.status = 'pending'`, `botPaused = false`). Update Inbox assign/messages/list APIs and UI (`ConversationList`, `ChatThread`) to display the `Waiting` queue and transition queue rows on claim/reply/resolve.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Prisma / `@neondatabase/serverless`, Vitest, React, Tailwind CSS.

## Global Constraints
- Never set `botPaused = true` when enqueuing to waiting list; AI must continue answering user questions while waiting for an operator.
- Never auto-escalate on out-of-KB questions without explicit user approval or request.
- Always compute `waitDurationSec` on claim/first agent reply and `handleDurationSec` on resolve.

---

## Task 1: Database Schema & Migration (`AgentWaitingQueue`)
- [ ] Add `AgentWaitingQueue` model to `prisma/schema.prisma` (with `Tenant` & `Conversation` relations) and `prisma/migrations/2026-12-16-waiting-queue.sql`.
- [ ] Validate schema (`npx prisma validate`) and apply migration (`node prisma/apply-migration.mjs prisma/migrations/2026-12-16-waiting-queue.sql`).

## Task 2: AI Auto-Responder User-Approval & Waiting List
- [ ] Write/update unit tests in `src/lib/ai/autoResponder.test.ts` covering:
  1. Out-of-KB question without agent request: does NOT escalate, does NOT pause bot, does NOT insert `AgentWaitingQueue`, returns AI approval-asking reply.
  2. Explicit user approval / keyword escalation: inserts `AgentWaitingQueue` (`status = 'waiting'`), sets `Conversation.status = 'pending'`, keeps `botPaused` unchanged (`false`), sends waiting-list confirmation.
- [ ] Update `src/lib/ai/autoResponder.ts`:
  - Update prompt Rule 5 so out-of-KB questions ask for user approval with `shouldEscalate: false`.
  - Replace `escalateToOperator` with `enqueueWaitingList` (idempotent insert into `AgentWaitingQueue`, `Conversation.status = 'pending'` without `botPaused = true`, `ConversationEvent` `ai_waiting_list`, realtime event, friendly waiting-list confirmation).
- [ ] Run `npx vitest run src/lib/ai/autoResponder.test.ts`.

## Task 3: Claim, Reply, Resolve Queue Lifecycle & Inbox API
- [ ] Update `src/app/api/inbox/conversations/[id]/assign/route.ts` to mark active `AgentWaitingQueue` rows as `claimed` (with `waitDurationSec`) on agent assignment and `resolved` (with `handleDurationSec`) on resolve.
- [ ] Update `src/app/api/inbox/conversations/[id]/messages/route.ts` to mark active `waiting` queue rows as `claimed` when an agent sends a non-internal outbound reply (and set `status = 'open'` if it was `'pending'`).
- [ ] Update `src/app/api/inbox/conversations/route.ts` to support `filter=waiting` and return `waitingSince` / `waitingStatus`.
- [ ] Update `src/app/api/inbox/inbox-routes.test.ts` if needed and run `npx vitest run src/app/api/inbox/inbox-routes.test.ts`.

## Task 4: Inbox UI (`Waiting` Tab & `Waiting List` Badge)
- [ ] Update `src/components/inbox/types.ts` (`InboxFilterTab` + `waitingSince` / `waitingStatus`).
- [ ] Update `src/components/inbox/ConversationList.tsx` to add `Waiting` tab (`grid-cols-5`) and amber `Waiting List` badge on queued items.
- [ ] Update `src/components/inbox/ChatThread.tsx` to show `Waiting List` badge in header when `status === 'pending' || waitingStatus === 'waiting'`.
- [ ] Run `npx tsc --noEmit`, `npx eslint`, and `npm test`, then commit & deploy.
