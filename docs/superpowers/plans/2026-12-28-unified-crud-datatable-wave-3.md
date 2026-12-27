# Unified CRUD, DataTable & UI Kit — Wave 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize all remaining User Dashboard pages (Wave 3 of the master spec) onto the Wave 1 reusable UI Kit (`<DataTable />`, `<FormDialog />`, `<ConfirmDialog />`, `<StatusBadge />`, `format`, `notify`), wire all Wave 2 CRUD APIs, eliminate remaining native `window.confirm`/`alert`/`prompt` dialogs and silent errors, and remove dead `PenggunaList.tsx`.

**Architecture:** Each task is a focused vertical slice covering 1–2 pages/components plus any tiny API bugfix directly belonging to that slice. All tables use native TanStack Table v9.3.8 via `@/components/data-table` (`DataTableColumnDef<TData>`), all forms use `react-hook-form` + `zodResolver` from `@/components/form`, all destructive actions require `<ConfirmDialog />`, and all user feedback uses `notify` from `@/lib/notify`.

**Tech Stack:** Next.js 16.3.1 (App Router, OpenNext Cloudflare Workers), React 19, TypeScript, Tailwind CSS v4 (light-mode only), `@tanstack/react-table ^9.3.8`, `@radix-ui/react-dialog ^1.3.8`, `sonner ^2.0.8`, `react-hook-form ^7.94.0`, `zod ^4.4.3`, `vitest ^4.1.10`.

## Global Constraints

- **Light-mode only:** Follow `src/app/globals.css` tokens (`--color-surface`, `--color-surface-2`, `--color-line`, `--color-fg`, `--color-fg-muted`, `--color-fg-faint`, `--color-accent`, `--color-accent-bright`, `--color-accent-ink`). Do NOT add dark mode. Do NOT use undefined tokens `bg-surface-raised` or `bg-surface-3`. Do NOT use low-contrast `text-amber-300`/`text-amber-400` on `bg-amber-500/10` (use `bg-amber-50 border-amber-300 text-amber-900`/`text-amber-950`).
- **No native dialogs:** Zero `window.confirm()`, `confirm()`, `window.alert()`, `alert()`, `window.prompt()`, `prompt()`. Use `<ConfirmDialog />` or `<FormDialog />`.
- **No silent error swallowing:** Do NOT ignore `!res.ok` or use `.catch(() => {})`. Show inline error / `<ErrorBanner />` and `notify.error(...)` with server message in Bahasa Indonesia.
- **DataTable standard:** Use `<DataTable />` from `@/components/data-table` with `tableId`, `getRowId`, `columns: DataTableColumnDef<TData>[]`, `searchPlaceholder`, `onRefresh`, `lastUpdated` (initialized to `null` when SSR passes initial rows to prevent hydration mismatch!), sortable headers, pagination `[10, 20, 50, 100]`, column visibility (`localStorage`), row selection + bulk bar, CSV/XLSX export, `EmptyState`, `ErrorBanner`. Align `accessorKey`/`accessorFn` with `searchPlaceholder` and raw searchable values. Guard no-op filter/search/page transitions BEFORE calling `setLoading(true)`.
- **TanStack Table v9 API:** Root exports `useTable`, `tableFeatures`, `<FlexRender />` (NOT `useReactTable`). Always import `DataTableColumnDef` from `@/components/data-table`.
- **Database invariants:** Keep NeonDB = main DB and D1/KV = daily driver. Do NOT alter live `AiPricingRule` / `LlmModelMapping`, `Plan` / `Addon`, or NalaNiaga `TenantWhatsAppTemplate` tables. Zero DB migrations in Wave 3.
- **Scope:** Leave unrelated pre-existing dirty files untouched (NalaNiaga/persona/Sentry/docs/demo-trial SQL migrations). Do NOT touch Platform Admin `/platform/*` pages (that is Wave 4).
- **Vitest environment:** Pure Node (`vitest`, no `jsdom`/`@testing-library/react`). Write `.test.ts` pure unit/route tests only.
- **Subagent tool note:** Use built-in `read_file`, `edit_file`, `write_file`, and `run_command` (avoid MCP `apply_edits`/`run_checks` inside subagents to prevent permission timeouts). Use PowerShell 5.1 syntax (`;` instead of `&&`).

---

### Task 1: `/home` (`DashboardOverview.tsx`) & Remove Dead `PenggunaList.tsx`

**Files:**
- Modify: `src/components/dashboard/DashboardOverview.tsx`
- Delete: `src/components/dashboard/PenggunaList.tsx` (confirmed 0 external importers)

**Requirements:**
- Replace any raw enum/status strings in `DashboardOverview.tsx` with `<StatusBadge domain="..." value={...} />` from `@/components/ui/Badge` (check `src/lib/statusMeta.ts` domains: `device`, `messageDirection`, `messageStatus`, `campaign`, etc.).
- Reuse `formatRupiah`, `formatNumber`, `formatDateTime`, `formatTimeWib` from `@/lib/format` where local formatting duplicates exist.
- Check for any low-contrast amber classes (`text-amber-300`/`400` on `bg-amber-500/10`) or undefined tokens (`bg-surface-raised`, `bg-surface-3`).
- Ensure refresh/error states use `ErrorBanner` / `notify.error` without silent error swallowing.
- Initialize any `lastUpdated` state to `null` if SSR provides initial data.
- Delete `src/components/dashboard/PenggunaList.tsx` after confirming via grep/search that zero files import it.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/DashboardOverview.tsx`
- Commit: `git commit -m "refactor(home): standardize DashboardOverview badges/formats and remove dead PenggunaList"`

---

### Task 2: `/campaign` (`CampaignPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/CampaignPanel.tsx`

**Interfaces:**
- Consumes Wave 2 APIs:
  - `PATCH /api/campaigns/[id]` (edit draft: `name`, `messageBody`, `mediaType`, `mediaUrl`, `filename`, `audienceTag`, `minDelaySec`, `maxDelaySec`, `scheduledAt`; returns 409 if not draft)
  - `DELETE /api/campaigns/[id]` (hard-delete draft; soft-cancel scheduled/running/paused; returns 409 if terminal)

**Requirements:**
- Migrate campaign list and campaign recipient list (if present) to `<DataTable<T> />` with `tableId="campaigns"` / `tableId="campaign-recipients"`, `StatusBadge domain="campaign"` / `"campaignRecipient"`, sortable columns, pagination, column visibility, CSV/XLSX export, `EmptyState`, `ErrorBanner`, `onRefresh`.
- Add Edit Draft `<FormDialog />` (using `react-hook-form` + `zodResolver`) wired to `PATCH /api/campaigns/[id]` — visible/enabled when `status === "draft"`.
- Add Delete / Cancel `<ConfirmDialog />` wired to `DELETE /api/campaigns/[id]`:
  - For `draft`: label "Hapus Draf", `tone="danger"`, copy explains permanent deletion.
  - For `scheduled`/`running`/`paused`: label "Batalkan Campaign", `tone="warning"`, copy explains soft-cancel keeping recipient history.
- Use `notify.success` / `notify.error` for all mutations (create, edit, start/pause/cancel/delete); no silent failures or `!res.ok` ignoring.
- Replace local rupiah/date/number formatters with `@/lib/format`.
- Fix any low-contrast amber or undefined surface tokens.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/CampaignPanel.tsx`
- Commit: `git commit -m "refactor(campaign): migrate CampaignPanel to DataTable, FormDialog, ConfirmDialog"`

---

### Task 3: `/polls` (`PollsPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/PollsPanel.tsx`

**Interfaces:**
- Consumes existing API: `PATCH /api/polls/[id]` (read route file first to match exact accepted fields: `title`, `question`, `options`, `autoSendOnResolve`, delay, etc.) and `DELETE /api/polls/[id]`.

**Requirements:**
- Migrate poll templates / results / voter table (`<table>` at existing PollsPanel) to `<DataTable<T> />` with `tableId="polls"` (and `tableId="poll-voters"` if voter table exists), sortable columns, pagination, column visibility, CSV/XLSX export, `EmptyState`, `ErrorBanner`, `onRefresh`.
- Replace `window.confirm` at line ~214 with `<ConfirmDialog />`.
- Wire full Edit Poll `<FormDialog />` (using `react-hook-form` + `zodResolver`) to `PATCH /api/polls/[id]` covering `title`, `question`, `options`, `autoSendOnResolve`, and delay fields supported by the route.
- Fix swallowed errors in `toggleAutoResolve`, `handleDelete`, and any other mutations — show `notify.error(...)` and roll back optimistic state on failure.
- Replace local formatters with `@/lib/format` and status labels with `<StatusBadge />`.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/PollsPanel.tsx`
- Commit: `git commit -m "refactor(polls): migrate PollsPanel to DataTable, FormDialog, ConfirmDialog"`

---

### Task 4: `/analytics` (`AnalyticsPanel.tsx` & `ChatAuditPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/AnalyticsPanel.tsx`
- Modify: `src/components/dashboard/ChatAuditPanel.tsx`

**Requirements:**
- Migrate all 2 `<table>` elements in `AnalyticsPanel.tsx` and 1 `<table>` in `ChatAuditPanel.tsx` to `<DataTable<T> />` with distinct `tableId`s (e.g. `analytics-agents`, `analytics-queues` or matching actual tables, `chat-audit-logs`), sortable headers, pagination, column visibility, CSV/XLSX export, `EmptyState`, `ErrorBanner`, `onRefresh`.
- Replace all raw enums/statuses in Overview & Live Monitor (e.g. `online`/`away`/`offline`, `waiting`/`assigned`/`resolved`, `open`/`pending`/`resolved`, `incoming`/`outgoing`, channel types) with `<StatusBadge domain="..." value={...} />`.
- Reuse `@/lib/format` helpers (`formatNumber`, `formatDateTime`, `formatTimeWib`, etc.).
- Ensure no silent error swallowing on fetch/refresh/audit actions; use `notify.error` and `<ErrorBanner />`.
- Keep `lastUpdated` initialized to `null` if SSR passes initial data.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/AnalyticsPanel.tsx src/components/dashboard/ChatAuditPanel.tsx`
- Commit: `git commit -m "refactor(analytics): migrate AnalyticsPanel and ChatAuditPanel to DataTable and StatusBadge"`

---

### Task 5: `/storage` (`StoragePanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/StoragePanel.tsx`

**Requirements:**
- Migrate existing `<table>` to `<DataTable<T> />` with `tableId="storage-assets"`, sortable columns (filename, sizeBytes, source, mimeType, createdAt), pagination, column visibility, row selection + bulk delete bar (`bulkActions`), CSV/XLSX export, `EmptyState`, `ErrorBanner`, `onRefresh`.
- Replace both `window.confirm` calls (lines ~92 and ~111) with `<ConfirmDialog />` (single delete and bulk delete).
- Replace raw `a.source` and `a.mimeType` display with `<StatusBadge domain="storageSource" value={asset.source} />` and clean human-readable MIME label badge (e.g. Gambar, Video, Audio, PDF, Dokumen, File) with `exportValue` for CSV/XLSX.
- Replace local `fmtBytes`/date formatters with `formatBytes` / `formatDateTime` from `@/lib/format`.
- Add `notify.success` / `notify.error` for delete/bulk-delete/upload actions; guard against swallowed errors.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/StoragePanel.tsx`
- Commit: `git commit -m "refactor(storage): migrate StoragePanel to DataTable, ConfirmDialog, StatusBadge"`

---

### Task 6: `/api-keys` (`ApiKeysPanel.tsx` + `DELETE` 404 Bug Fix)

**Files:**
- Modify: `src/app/api/admin/api-keys/[id]/route.ts`
- Modify: `src/app/api/admin/api-keys/route.test.ts` (update/add test for missing key returning 404)
- Modify: `src/components/dashboard/ApiKeysPanel.tsx`

**Interfaces:**
- Consumes Wave 2 API: `PATCH /api/admin/api-keys/[id]` (`{ label: string }`, max 80) — also check `POST` label validation so rename matches cleanly.
- Bug fix in `src/app/api/admin/api-keys/[id]/route.ts:74`: check `revokeApiKey` return type in `src/lib/authStore.ts` (`{ revoked: boolean, d1Ok: boolean }` vs boolean) and fix `if (!result.revoked)` so revoking a non-existent key returns `404` instead of `200`.

**Requirements:**
- Migrate API keys list in `ApiKeysPanel.tsx` to `<DataTable<T> />` with `tableId="api-keys"`, sortable headers, pagination, column visibility, CSV/XLSX export, `EmptyState`, `ErrorBanner`, `onRefresh`.
- Add Rename Label `<FormDialog />` (`react-hook-form` + `zodResolver`) wired to `PATCH /api/admin/api-keys/[id]`.
- Replace `window.confirm` at line ~93 with `<ConfirmDialog />` (`tone="danger"`, copy explains integrations using the key will immediately fail).
- Use `notify.success` / `notify.error` for create, rename, copy, and revoke. Replace local date formatter with `@/lib/format`.

**Verification & Commit:**
- Run: `npx vitest run src/app/api/admin/api-keys/route.test.ts`
- Run: `npx tsc --noEmit` and `npx eslint src/app/api/admin/api-keys/[id]/route.ts src/app/api/admin/api-keys/route.test.ts src/components/dashboard/ApiKeysPanel.tsx`
- Commit: `git commit -m "fix(api-keys): fix 404 on missing DELETE and migrate ApiKeysPanel to DataTable"`

---

### Task 7: `/webhook` (`WebhookPanel.tsx`)

**Files:**
- Modify: `src/components/dashboard/WebhookPanel.tsx`

**Interfaces:**
- Consumes Wave 2 APIs:
  - `GET /api/admin/webhooks/logs` (read route file first to match exact query params `page`, `pageSize`, `status`, `event`, `q`, `sortBy`, `sortDir` and response shape!)
  - `POST /api/admin/webhooks/logs/[id]/retry`

**Requirements:**
- Replace `window.confirm` at line ~239 with `<ConfirmDialog />` for deleting webhook config.
- Add `notify.success` / `notify.error` on save, test, delete, and retry actions (replace silent/flash-only states).
- Add a **Riwayat Pengiriman Webhook (`WebhookDelivery`)** section using `<DataTable mode="server" />` (`tableId="webhook-logs"`):
  - Filters: status (`pending`/`delivered`/`failed`), event, search.
  - Columns: timestamp (`formatDateTime`), event, target URL, `<StatusBadge domain="webhookDelivery" value={row.status} />`, HTTP status code / attempt count, error preview, action `Retry` button (`POST /api/admin/webhooks/logs/[id]/retry`).
  - Guard no-op filter/search/page changes BEFORE `setLoading(true)`.
  - Include `ErrorBanner`, `EmptyState`, `onRefresh`, column visibility, CSV/XLSX export, row selection.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/WebhookPanel.tsx`
- Commit: `git commit -m "refactor(webhook): add WebhookDelivery DataTable with retry and ConfirmDialog"`

---

### Task 8: `/billing` (`BillingInvoicesPanel.tsx`) & `/langganan` (`SubscriptionDashboard.tsx`)

**Files:**
- Modify: `src/components/dashboard/BillingInvoicesPanel.tsx`
- Modify: `src/components/dashboard/SubscriptionDashboard.tsx`

**Requirements:**
- **`BillingInvoicesPanel.tsx`:**
  - Migrate existing `<table>` to `<DataTable<T> />` (`tableId="billing-invoices"`, server-mode if API supports server pagination/filter — verify route first; otherwise client-mode with full features).
  - Replace `rawStatus` display with `<StatusBadge domain="invoice" value={row.status} />`.
  - Fix any low-contrast amber classes (`text-amber-300`/`400` on `bg-amber-500/10`) and replace local formatters with `@/lib/format` (`formatRupiah`, `formatDate`, `formatDateTime`).
  - Add `ErrorBanner`, `EmptyState`, `onRefresh`, CSV/XLSX export, `notify.error` on failures.
- **`SubscriptionDashboard.tsx`:**
  - Ensure no native dialogs, no silent error swallowing, and consistent `notify.success`/`notify.error`.
  - Reuse `@/lib/format` (`formatRupiah`, `formatNumber`, `formatDate`) and `<StatusBadge />` where raw statuses/plans appear.
  - Preserve the existing pending order link fix (`/checkout?orderId=${order.id}`) and Demo 14 Hari UI layout (no regressions to hide-addons-on-demo or Enterprise WhatsApp CTA!).

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/dashboard/BillingInvoicesPanel.tsx src/components/dashboard/SubscriptionDashboard.tsx`
- Commit: `git commit -m "refactor(billing): migrate BillingInvoicesPanel to DataTable and standardize SubscriptionDashboard"`

---

### Task 9: `/integrasi` (`IntegrationsList.tsx`, `NotificationWizard.tsx`), `/channels` & `/profile`

**Files:**
- Modify: `src/components/integrations/IntegrationsList.tsx`
- Modify: `src/components/integrations/NotificationWizard.tsx`
- Modify: `src/app/(app)/channels/page.tsx`
- Modify: `src/app/(app)/channels/livechat/page.tsx`
- Modify: `src/app/(app)/profile/page.tsx`

**Requirements:**
- **`IntegrationsList.tsx`:** Replace both `window.confirm` calls (lines ~98 and ~127) with `<ConfirmDialog />` (delete & rotate token). Add `notify.success`/`notify.error` for actions and `<StatusBadge />` / `@/lib/format` where applicable.
- **`NotificationWizard.tsx`:** Replace `window.confirm` at line ~350 with `<ConfirmDialog />`. Use `notify.error`/`notify.success` consistently without changing the wizard step UX flow.
- **`channels/page.tsx` & `channels/livechat/page.tsx`:** Fix swallowed persona fetch error in `channels/livechat/page.tsx` (surface `<ErrorBanner />` / `notify.error`). Standardize `<StatusBadge domain="channelType" />` / `"device"` and `notify`.
- **`profile/page.tsx`:** Remove unused `Camera`/`Trash` icons/dead controls OR handle unsupported avatar upload/delete with a clear structured message (`notify.info` / disabled with explanation if backend returns 501). Ensure `notify` and no silent errors.

**Verification & Commit:**
- Run: `npx tsc --noEmit` and `npx eslint src/components/integrations/IntegrationsList.tsx src/components/integrations/NotificationWizard.tsx "src/app/(app)/channels/page.tsx" "src/app/(app)/channels/livechat/page.tsx" "src/app/(app)/profile/page.tsx"`
- Commit: `git commit -m "refactor(wave3): replace confirm dialogs in integrations, fix channels/profile hygiene"`

---

### Wave 3 Final Verification Gate

After all 9 tasks complete:
1. Pattern hygiene scan in Wave 3 scope: **0** `window.confirm`/`alert`/`prompt`, **0** `bg-surface-raised`/`bg-surface-3`, **0** `text-amber-300`/`400` on `bg-amber-500/10`.
2. `npx tsc --noEmit` (exit 0).
3. Targeted `vitest` run on Wave 3 touched tests + full suite delta check (expect only the 6 pre-existing out-of-scope failures, 0 new failures).
4. Remove `.open-next/cloudflare/next-env.mjs` and run `npm run build` (Next.js + OpenNext Cloudflare Workers).
5. Deploy to Cloudflare Workers (`npx opennextjs-cloudflare deploy`) only when requested or after Wave 3 verification passes, followed by HTTP smoke checks.
