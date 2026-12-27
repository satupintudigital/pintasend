# Wave 2: User Dashboard Core & Backend CRUD APIs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add all missing User Dashboard CRUD APIs with route tests and migrate the core User Dashboard pages (`/ai-usage`, `/pesan`, `/kontak`, `/bot`, `/bot/setup`, `/inbox/settings`, `QuickReplyModal`, `/members`, `/devices`, `/labels`, `/labels/[labelId]`) to the Wave 1 reusable UI kit (`DataTable`, `FormDialog`, `ConfirmDialog`, `StatusBadge`, `format`, `notify`).

**Architecture:** Layered reuse on top of Wave 1 primitives (`@/components/data-table`, `@/components/form`, `@/components/ui/*`, `@/lib/{format,statusMeta,tableExport,notify,api/validate}`). Every API route validates payloads with `zod` v4 + `src/lib/api/validate.ts`, enforces existing ABAC permissions (`parsePrincipal`, `hasPermission`), invalidates KV caches where applicable, and maintains NeonDB = main DB / D1+KV = daily driver.

**Tech Stack:** Next.js 16.3.1 (App Router, OpenNext Cloudflare Workers), `@tanstack/react-table` v9.3.8 (`useTable` + `tableFeatures`), `@radix-ui/react-dialog`, `sonner`, `react-hook-form`, `zod ^4.4.3`, `fflate ^0.8.4`, Vitest (Node env, `.test.ts` pure tests).

## Global Constraints

- Light-mode only (`src/app/globals.css` tokens; never use `bg-surface-raised`, `bg-surface-3`, or `text-amber-300/400` on `bg-amber-500/10`).
- Column arrays for `<DataTable />` MUST be typed with `DataTableColumnDef<TData>` from `@/components/data-table` (native `@tanstack/react-table` v9.3.8 API — NEVER `useReactTable` or `ColumnDef` from root).
- Zero `window.confirm()`, `confirm()`, `window.alert()`, `alert()`, `window.prompt()` in any touched file.
- Zero silent error swallowing (no `.catch(() => {})` or ignored `!res.ok` in UI handlers); use `notify.error(...)` / inline error + `notify.success(...)`.
- All destructive actions MUST use `ConfirmDialog` (safe per-entity: soft-cancel non-draft campaigns; hard-delete drafts/standalone items).
- Keep NeonDB = main DB and D1/KV = daily driver; follow existing store helpers (`knowledgeStore`, `contacts`, `campaigns`, `webhookDelivery`, `tenantMembers`, `authStore`, `deviceCache`).
- Do NOT modify `AiPricingRule` / `LlmModelMapping` rates, `Plan` / `Addon` rows, or NalaNiaga `TenantWhatsAppTemplate` tables.
- Vitest runs in pure Node env (no `jsdom`/`@testing-library/react`). Write `.test.ts` tests for API routes and pure helpers.
- Verify touched files with `npx vitest run <test>`, `npx tsc --noEmit`, and `npx eslint <files>`.
- PowerShell 5.1 syntax: use `;` instead of `&&`. Remove `.open-next/cloudflare/next-env.mjs` before `npm run build`.

---

### Task 1: Backend CRUD APIs — Knowledge Base `[id]`, Device Rename `[id]`, Canned Response `[id]`, API Key Rename `[id]`

**Files:**
- Create: `src/app/api/bot/knowledge/[id]/route.ts`
- Create: `src/app/api/bot/knowledge/[id]/route.test.ts`
- Modify: `src/app/api/devices/[id]/route.ts` (add `PATCH` handler for renaming `label`)
- Create: `src/app/api/devices/[id]/route.test.ts`
- Create: `src/app/api/inbox/canned-responses/[id]/route.ts`
- Create: `src/app/api/inbox/canned-responses/[id]/route.test.ts`
- Modify: `src/app/api/admin/api-keys/[id]/route.ts` (add `PATCH` handler for renaming `label`)
- Create: `src/app/api/admin/api-keys/[id]/route.test.ts`

**Interfaces:**
- Consumes: `parseJsonBody`, `apiOk`, `apiError`, `zodFieldErrors` from `@/lib/api/validate`; `auth` from `@/lib/auth`; `parsePrincipal`, `hasPermission`, `canManageTenantMembers`, `unauthorized`, `forbidden` from `@/lib/abac`.
- Produces:
  - `PATCH /api/bot/knowledge/[id]` body `{ title?, content?, category?, keywords?, isActive? }` → `{ ok: true, data }`, 409 on duplicate case-insensitive title, invalidates KV KB via `knowledgeStore`.
  - `DELETE /api/bot/knowledge/[id]` → `{ ok: true }`, 404 if not found for tenant.
  - `PATCH /api/devices/[id]` body `{ label: string }` → `{ ok: true, device }`, updates Neon + D1 + invalidates `deviceCache`, audit logs `device.update`.
  - `PATCH /api/inbox/canned-responses/[id]` body `{ shortcut?, title?, body?, category? }` → `{ ok: true, data }`, explicit update by `id` (409 on shortcut conflict, 404 if not found).
  - `PATCH /api/admin/api-keys/[id]` body `{ label: string }` → `{ ok: true, id, label }`, updates Neon + D1 auth store + audit logs `apikey.update`.

- [ ] **Step 1: Read existing store helpers (`src/lib/ai/knowledgeStore.ts`, `src/lib/authStore.ts`, `src/app/api/inbox/canned-responses/route.ts`) to match exact function signatures and DB columns.**
- [ ] **Step 2: Write minimal store helper functions if missing (e.g., `updateKnowledgeEntry`, `renameApiKey`) keeping Neon → D1/KV write-through pattern intact.**
- [ ] **Step 3: Write failing Vitest route tests (`.test.ts`) for all 4 routes covering: 401 unauthorized, 403 forbidden, 400 Zod validation error, 404 not found, 409 conflict (duplicate KB title / shortcut), and 200 happy path.**
- [ ] **Step 4: Run tests to confirm they fail (`npx vitest run src/app/api/bot/knowledge/[id]/route.test.ts ...`).**
- [ ] **Step 5: Implement the 4 route handlers using `parseJsonBody`, `apiOk`, `apiError`, and ABAC guards.**
- [ ] **Step 6: Run tests, `tsc --noEmit`, and `eslint` on touched files.**
- [ ] **Step 7: Commit (`feat(api): add PATCH/DELETE CRUD routes for knowledge, devices, canned responses, and api keys`).**

---

### Task 2: Backend CRUD APIs — Campaign `[id]`, Marketing Leads (`POST`, `PATCH/DELETE /[id]`), Contacts Bulk

**Files:**
- Modify: `src/app/api/campaigns/[id]/route.ts` (add `PATCH` draft-only & `DELETE` hard-delete draft / soft-cancel active)
- Create: `src/app/api/campaigns/[id]/route.test.ts`
- Modify: `src/app/api/inbox/leads/route.ts` (add `POST` manual lead creation, keep existing `GET`/`PATCH` compatible)
- Create: `src/app/api/inbox/leads/[id]/route.ts` (full-field `PATCH` + hard `DELETE`)
- Create: `src/app/api/inbox/leads/[id]/route.test.ts`
- Create: `src/app/api/campaigns/contacts/bulk/route.ts` (`POST` bulk `opt_out` | `opt_in` | `delete` | `add_tag` | `remove_tag`)
- Create: `src/app/api/campaigns/contacts/bulk/route.test.ts`

**Interfaces:**
- Consumes: `parseJsonBody`, `apiOk`, `apiError` from `@/lib/api/validate`; existing helpers in `@/lib/campaigns` and `@/lib/contacts`.
- Produces:
  - `PATCH /api/campaigns/[id]` body `{ name?, messageBody?, mediaType?, mediaUrl?, filename?, audienceTag?, minDelaySec?, maxDelaySec?, scheduledAt? }` → 409 if `status !== 'draft'`.
  - `DELETE /api/campaigns/[id]` → `{ ok: true, mode: "deleted" | "cancelled" }` (hard-delete draft, soft-cancel scheduled/running/paused).
  - `POST /api/inbox/leads` body `{ name, phone, email?, company?, need?, notes?, status? }` → 201 `{ ok: true, data }`.
  - `PATCH /api/inbox/leads/[id]` → 200 `{ ok: true, data }`; `DELETE /api/inbox/leads/[id]` → 200 `{ ok: true }`.
  - `POST /api/campaigns/contacts/bulk` body `{ chatIds: string[], action: "opt_out" | "opt_in" | "delete" | "add_tag" | "remove_tag", tag?: string }` → 200 `{ ok: true, affected }`.

- [ ] **Step 1: Read `src/lib/campaigns.ts` (relevant functions), `src/app/api/inbox/leads/route.ts`, and `src/lib/contacts.ts` (bulk/tag/optOut functions).**
- [ ] **Step 2: Write failing Vitest route tests for campaigns `[id]`, leads `[id]`, and contacts bulk (401/403/400/404/409/200 including draft vs non-draft campaign delete).**
- [ ] **Step 3: Run tests to verify failure.**
- [ ] **Step 4: Implement minimal route handlers (and helper functions in `lib/` if needed) following Neon/D1 consistency.**
- [ ] **Step 5: Run tests, `tsc --noEmit`, and `eslint`.**
- [ ] **Step 6: Commit (`feat(api): add campaign draft edit/cancel, leads full CRUD, and contacts bulk endpoint`).**

---

### Task 3: Backend CRUD APIs — WA Channels `[channelId]`, Webhook Logs & Retry, Team Member Full `PATCH`

**Files:**
- Create: `src/app/api/devices/[id]/channels/[channelId]/route.ts` (`PATCH` & `DELETE` forwarding to gateway or returning structured `501`)
- Create: `src/app/api/devices/[id]/channels/[channelId]/route.test.ts`
- Create: `src/app/api/admin/webhooks/logs/route.ts` (`GET` paginated/filtered from existing `WebhookDelivery` model)
- Create: `src/app/api/admin/webhooks/logs/[id]/retry/route.ts` (`POST` manual retry via `webhookDelivery` helper)
- Create: `src/app/api/admin/webhooks/logs/route.test.ts`
- Modify: `src/app/api/admin/users/[id]/route.ts` (support full `name`/`email`/`role` update with anti-lockout guard for last admin)
- Modify: `src/app/api/admin/users/[id]/route.test.ts`

**Interfaces:**
- Consumes: `WebhookDelivery` model in `prisma/schema.prisma` (zero DB migration); `@/lib/webhookDelivery`; `@/lib/tenantMembers`; `@/lib/api/validate`.
- Produces:
  - `PATCH/DELETE /api/devices/[id]/channels/[channelId]` → forwards if gateway exposes method, otherwise `{ ok: false, code: "GATEWAY_UNSUPPORTED", error: "..." }` with HTTP `501`.
  - `GET /api/admin/webhooks/logs?page=&pageSize=&status=&event=&q=&sortBy=&sortDir=` → `{ ok: true, items, total, page, pageSize }`.
  - `POST /api/admin/webhooks/logs/[id]/retry` → `{ ok: true, status }`.
  - `PATCH /api/admin/users/[id]` body `{ name?, email?, role? }` → updates Neon + D1, returns 409 if demoting last admin or duplicate email.

- [ ] **Step 1: Read `src/lib/webhookDelivery.ts`, `src/lib/tenantMembers.ts`, and `src/app/api/admin/users/[id]/route.test.ts`.**
- [ ] **Step 2: Write failing Vitest tests for all 3 route groups.**
- [ ] **Step 3: Run tests to verify failure.**
- [ ] **Step 4: Implement minimal route handlers and helper extensions.**
- [ ] **Step 5: Run tests, `tsc --noEmit`, and `eslint`.**
- [ ] **Step 6: Commit (`feat(api): add webhook delivery logs/retry, channel 501 stub, and full member profile PATCH`).**

---

### Task 4: Migrate `/ai-usage` (`AiUsagePanel.tsx`)

**Files:**
- Modify: `src/components/ai-usage/AiUsagePanel.tsx` (locate exact path first)

- [ ] **Step 1: Read the existing AI usage panel component and verify exact props/API response shape.**
- [ ] **Step 2: Convert all 3 tables (Ringkasan Fitur, Rekap Harian, Recent Logs server-mode) to `<DataTable />` with `DataTableColumnDef<TData>`, `StatusBadge` (`domain="aiFeature"` / `"aiStatus"`), `formatRupiah`/`formatUsd`/`formatNumber`/`formatDateTime`, and sticky headers.**
- [ ] **Step 3: Add row-click / button detail `Drawer` showing full prompt/response preview for recent AI logs.**
- [ ] **Step 4: Convert Spend Cap form to `FormDialog` (react-hook-form + zod) and fix swallowed error on Spend Cap reset using `notify.error(...)`.**
- [ ] **Step 5: Preserve existing feature tooltips (`Auto-Reply`, `Playground`, etc.) and Demo 14 Hari banner layout.**
- [ ] **Step 6: Verify `npx tsc --noEmit` & `npx eslint` on modified files. Commit (`feat(ai-usage): migrate tables to DataTable, add detail drawer, and fix spend cap errors`).**

---

### Task 5: Migrate `/pesan` (`MessageHistoryPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/MessageHistoryPanel.tsx`

- [ ] **Step 1: Read `MessageHistoryPanel.tsx` (and `MessageHistoryPanel.test.ts` to keep all existing tests passing).**
- [ ] **Step 2: Replace manual HTML table, search, filter, and pagination with `<DataTable mode="server" />` (`DataTableColumnDef<TData>`), using `StatusBadge` for `direction` (`messageDirection` — fixes raw `"incoming"`/`"outgoing"`) and `status` (`messageStatus`).**
- [ ] **Step 3: Replace manual inspector modal with accessible `@radix-ui/react-dialog` `Dialog` from `@/components/ui/Dialog`, preserving JSON/media preview and retry action (with `notify`).**
- [ ] **Step 4: Run `npx vitest run src/components/dashboard/MessageHistoryPanel.test.ts`, `npx tsc --noEmit`, and `npx eslint`. Commit (`feat(pesan): migrate message history to server DataTable and Dialog inspector`).**

---

### Task 6: Migrate `/kontak` (`ContactsPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/ContactsPanel.tsx`

- [ ] **Step 1: Read `ContactsPanel.tsx` to preserve its polished avatar, copy `+62`, tag chips, and CSV import template.**
- [ ] **Step 2: Migrate the table to `<DataTable mode="server" />` with `renderMobileCard`, overflow dropdown for `>10` tags, `StatusBadge`, and CSV/XLSX export via DataTable toolbar.**
- [ ] **Step 3: Wire bulk actions (`Aktifkan`, `Opt-out`, `Tambah Tag`, `Hapus`) to `POST /api/campaigns/contacts/bulk` with `ConfirmDialog` for destructive deletes and `notify` feedback.**
- [ ] **Step 4: Add Contact Detail `Drawer` (avatar, phone, tags, notes, quick edit) and migrate Create/Edit contact modal to `FormDialog` + `zod`.**
- [ ] **Step 5: Verify `npx tsc --noEmit` & `npx eslint`. Commit (`feat(kontak): migrate contacts to server DataTable with bulk actions and detail drawer`).**

---

### Task 7: Migrate `/bot` (`AiKnowledgePanel.tsx`, `BotRulePanel.tsx`, `PersonaPanel.tsx`, `DemoPersonaSwitcherCard.tsx`) & `/bot/setup`

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx` (verify exact path)
- Modify: `src/components/dashboard/BotRulePanel.tsx` (also fix `hover:bg-surface-3` → `hover:bg-surface-2` & typo `inline-px`)
- Modify: `src/components/bot/PersonaPanel.tsx` (verify exact path; add `fallbackButtons`/`media` fields if supported by API)
- Modify: `src/components/bot/DemoPersonaSwitcherCard.tsx` (verify exact path; fix swallowed error)

- [ ] **Step 1: Locate exact paths for `AiKnowledgePanel`, `PersonaPanel`, and `DemoPersonaSwitcherCard` via `batch_search`.**
- [ ] **Step 2: In `AiKnowledgePanel.tsx`: migrate KB & Leads tables to `<DataTable />`; wire `PATCH/DELETE /api/bot/knowledge/[id]` and `POST/PATCH/DELETE /api/inbox/leads` with `FormDialog` & `ConfirmDialog` (eliminating instant KB delete and silent errors).**
- [ ] **Step 3: In `BotRulePanel.tsx`: migrate rules table to `<DataTable />`, replace manual modal/confirm with `FormDialog`/`ConfirmDialog`, fix `hover:bg-surface-3` → `hover:bg-surface-2`, humanize `matchType` labels.**
- [ ] **Step 4: In `PersonaPanel.tsx` & `DemoPersonaSwitcherCard.tsx`: replace native confirms/alerts with `ConfirmDialog`/`notify`, surface errors on `PUT`, expose `fallbackButtons`/`media` fields cleanly in `FormDialog`.**
- [ ] **Step 5: Verify `npx tsc --noEmit` & `npx eslint` on all touched files. Commit (`feat(bot): migrate KB, leads, rules, and persona panels to DataTable, FormDialog, and ConfirmDialog`).**

---

### Task 8: Migrate `/inbox/settings` (`InboxSettingsPanel.tsx`) & `QuickReplyModal.tsx`

**Files:**
- Modify: `src/components/inbox/InboxSettingsPanel.tsx` (verify exact path)
- Modify: `src/components/inbox/QuickReplyModal.tsx` (verify exact path)

- [ ] **Step 1: Locate and read both components.**
- [ ] **Step 2: In `InboxSettingsPanel.tsx`: migrate Teams table to `<DataTable />`, add team rename (`FormDialog`), replace instant team delete with `ConfirmDialog`, replace raw enum labels with `StatusBadge`, replace `alert()`/`confirm()` with `notify`/`ConfirmDialog`.**
- [ ] **Step 3: In `QuickReplyModal.tsx`: wrap modal in `Dialog`, add explicit Edit form (`FormDialog` calling `PATCH /api/inbox/canned-responses/[id]`), replace instant delete with `ConfirmDialog`, fix swallowed `DELETE` errors with `notify.error(...)`.**
- [ ] **Step 4: Verify `npx tsc --noEmit` & `npx eslint`. Commit (`feat(inbox-settings): add team rename, canned response edit modal, and confirm dialogs`).**

---

### Task 9: Migrate `/members` (`MembersTable.tsx`)

**Files:**
- Modify: `src/components/dashboard/MembersTable.tsx`

- [ ] **Step 1: Read `MembersTable.tsx`.**
- [ ] **Step 2: Replace manual container (`overflow-hidden` mobile clipping bug!) with `<DataTable mode="client" />`, wire `onRefresh` to existing `refresh()` function.**
- [ ] **Step 3: Add Edit Member `FormDialog` (`name`, `email`, `role` calling `PATCH /api/admin/users/[id]`).**
- [ ] **Step 4: Replace `window.prompt()` password reset with masked password + confirm `FormDialog`.**
- [ ] **Step 5: Replace `window.confirm()` delete with `ConfirmDialog`.**
- [ ] **Step 6: Verify `npx tsc --noEmit` & `npx eslint`. Commit (`feat(members): migrate MembersTable to DataTable with masked password reset and edit dialog`).**

---

### Task 10: Migrate `/devices` (`devices/page.tsx`), `/labels` & `/labels/[labelId]`

**Files:**
- Modify: `src/app/(app)/devices/page.tsx`
- Modify: `src/app/(app)/labels/page.tsx`
- Modify: `src/app/(app)/labels/[labelId]/page.tsx`

- [ ] **Step 1: Read all 3 pages.**
- [ ] **Step 2: In `devices/page.tsx`: migrate device list to `<DataTable />` (or add `DataTable` view with `StatusBadge domain="device"`), add rename label `FormDialog` calling `PATCH /api/devices/[id]`, replace all native `confirm`/`alert` with `ConfirmDialog`/`notify`, fix swallowed errors in `deviceAction` & `deleteDevice`.**
- [ ] **Step 3: In `labels/page.tsx` & `labels/[labelId]/page.tsx`: migrate tables to `<DataTable />`, use `FormDialog` + `ConfirmDialog`, and add contact picker in `labels/[labelId]/page.tsx` when adding a chat to a label.**
- [ ] **Step 4: Run hygiene check on all Wave 2 files (0 `window.confirm`/`alert`/`prompt`, 0 `bg-surface-3`), full `npx vitest run`, and `npx tsc --noEmit`.**
- [ ] **Step 5: Commit (`feat(devices,labels): migrate devices and labels pages to DataTable, FormDialog, and ConfirmDialog`).**

---

## Final Verification Gate (End of Wave 2)
- `npx vitest run` — all tests pass
- `npx tsc --noEmit` — 0 errors
- Pattern check across Wave 2 touched files — 0 native dialogs, 0 swallowed errors
- Remove `.open-next/cloudflare/next-env.mjs` → `npm run build` succeeds
- Update SDD ledger & present concise Indonesian summary (offer deploy & Wave 3).
