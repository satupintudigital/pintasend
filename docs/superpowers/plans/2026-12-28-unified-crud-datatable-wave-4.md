# Unified CRUD & DataTable — Wave 4 (Platform Admin) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete Wave 4 of the master spec (`docs/superpowers/specs/2026-12-27-unified-crud-datatable-design.md`) by adding all missing Platform Admin CRUD APIs (plus the single minimal `Tenant.archivedAt` DB migration) and migrating all 16 `/platform/*` pages to the unified `<DataTable />`, `<FormDialog />`, `<ConfirmDialog />`, `StatusBadge`, `format`, and `notify` standard.

**Architecture:** All Platform Admin list/table views use `<DataTable />` from `@/components/data-table` (native `@tanstack/react-table` v9.3.8 `useTable` + `tableFeatures`) with light-mode tokens only, Radix `<Dialog />`/`<ConfirmDialog />`, `sonner` `notify` toasts, and `src/lib/api/validate.ts` + Zod v4 on API routes. Neon PostgreSQL remains the main DB; D1 `pintasend-auth` remains the daily driver for auth/user operations via `src/lib/authStore.ts`.

**Tech Stack:** Next.js 16.3.1 (App Router) + OpenNext on Cloudflare Workers, Neon PostgreSQL, Cloudflare D1 (`pintasend-auth`), `@tanstack/react-table` v9.3.8, `@radix-ui/react-dialog` v1.3.8, `sonner` v2.0.8, `react-hook-form` v7.94.0, `zod` v4.4.3, `fflate` v0.8.4, Vitest v4.1.10 (pure Node environment).

## Global Constraints

- **Light-mode only:** Use existing `src/app/globals.css` tokens. Never add dark mode classes or undefined tokens (`bg-surface-raised`, `bg-surface-3`). Fix any low-contrast amber (`text-amber-300`/`400` on light bg → `text-amber-800`/`900`/`950`).
- **DB architecture:** Keep **NeonDB = main DB** and **D1/KV = daily driver**. Only **1** minimal DB migration: nullable `archivedAt DateTime?` (+ `@@index([archivedAt])`) on `model Tenant`. All other soft-archive/void/cancel policies reuse existing columns (`Plan.isActive`, `Addon.isActive`, `Invoice.status`, `Order.status`, `PlatformBroadcast.status`).
- **Zero native dialogs & raw tables:** `0` `window.confirm()`, `window.alert()`, `window.prompt()` across all of `src/`. Every Platform Admin table uses `<DataTable />` (no raw `<table>` in `src/components/platform/**`).
- **Auth & Safety:** Every Platform Admin API route verifies `session?.user` (`401`) and `isPlatformAdmin` / `role === "platform_admin"` (`403`), logs mutations via `recordAuditFromSession`, and validates payloads with `zod` v4.
- **DataTable pitfalls:**
  - Always type columns with `DataTableColumnDef<TData>` from `@/components/data-table`.
  - Align `accessorKey`/`accessorFn` with `searchPlaceholder` and localized labels.
  - Initialize `lastUpdated` to `null` when SSR passes initial rows (avoid hydration mismatch).
  - Guard no-op filter/search/page/reset transitions BEFORE calling `setLoading(true)` (especially when clearing a pending debounce timer).
  - Wrap `<FormDialog onSubmit={...}>` handlers in `try/catch` + `notify.error` + `setError("root.serverError", ...)`.
  - Render only ONE `ErrorBanner` per table.
  - Use `<Checkbox />` (not raw `<input type="checkbox" />`) and avoid double card borders/padding in `renderMobileCard`.
- **Non-Goals / Do NOT touch:** Live `AiPricingRule` / `LlmModelMapping` rates, live `Plan` / `Addon` DB rows, NalaNiaga `TenantWhatsAppTemplate` table, unrelated pre-existing dirty files.
- **Testing & Shell (Windows PowerShell 5.1):** Use `;` (never `&&`). Subagents must use built-in `read_file`, `edit_file`, `write_file`, `run_command` (no MCP tools inside subagents). Pure Node Vitest `.test.ts` files only. Remove `.open-next/cloudflare/next-env.mjs` before running `npm run build`.

---

### Task 1: Minimal `Tenant.archivedAt` Migration + Tenant CRUD/Export APIs

**Files:**
- Modify: `prisma/schema.prisma` (add `archivedAt DateTime?` and `@@index([archivedAt])` to `model Tenant`)
- Create: `prisma/migrations/2026-12-28-tenant-archived-at.sql` (idempotent `ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);` + `CREATE INDEX IF NOT EXISTS`)
- Modify: `src/lib/platform.ts` (update `TenantListRow`, `TenantDetailRow`, `listTenants` with `status`/`planId`/`sortBy`/`sortDir`, `getTenantStatusCounts` with `archived`, add `updateTenant`, `archiveTenant`, `listTenantsForExport`)
- Modify: `src/app/api/platform/tenants/[id]/route.ts` (add `PATCH` and `DELETE` soft-archive with `{ confirmName }` matching exact `tenant.name`, protect platform/self tenant, audit log)
- Modify: `src/app/api/platform/tenants/route.ts` (pass `status`, `planId`, `sortBy`, `sortDir` to `listTenants`)
- Create: `src/app/api/platform/tenants/export/route.ts` (filtered CSV export obeying `q`, `status`, `planId`)
- Create: `src/app/api/platform/tenants/[id]/route.test.ts`

**Interfaces:**
- Produces:
  - `PATCH /api/platform/tenants/[id]` body `{ name?: string, nalaniagaStoreId?: string | null }` → `{ ok: true, tenant }`
  - `DELETE /api/platform/tenants/[id]` body `{ confirmName: string }` → `{ ok: true, archivedAt: string }` (400 if mismatch, 403 if non-admin or self tenant, 404 if missing, 409 if already archived)
  - `GET /api/platform/tenants/export?q=&status=&planId=` → `text/csv` attachment
  - `GET /api/platform/tenants?q=&status=&planId=&sortBy=&sortDir=&page=&limit=` → `{ tenants, total }`

- [ ] **Step 1: Inspect `src/app/api/platform/tenants/route.ts` and `prisma/schema.prisma` around `model Tenant` end line.**
- [ ] **Step 2: Add `archivedAt DateTime?` + `@@index([archivedAt])` to `model Tenant` in `prisma/schema.prisma` and create idempotent `prisma/migrations/2026-12-28-tenant-archived-at.sql`.**
- [ ] **Step 3: Write failing route test `src/app/api/platform/tenants/[id]/route.test.ts` covering `PATCH` (401, 403, 400, 404, 200) and `DELETE` (401, 403, 400 wrong `confirmName`, 403 self-tenant, 404, 409 already archived, 200 soft-archive).**
- [ ] **Step 4: Run `npx vitest run src/app/api/platform/tenants/[id]/route.test.ts` — verify it fails.**
- [ ] **Step 5: Implement helper functions in `src/lib/platform.ts` (`updateTenant`, `archiveTenant`, `listTenantsForExport`, extend `listTenants` & `getTenantStatusCounts`) and routes `PATCH/DELETE /api/platform/tenants/[id]`, `GET /api/platform/tenants/export`, and updated `GET /api/platform/tenants`. Use Zod v4 validation and `recordAuditFromSession`.**
- [ ] **Step 6: Run `npx vitest run src/app/api/platform/tenants/[id]/route.test.ts src/lib/platformTenant.test.ts` and verify PASS.**
- [ ] **Step 7: Commit (`feat(platform): add Tenant.archivedAt migration and tenant CRUD/export APIs`).**

---

### Task 2: Tenant Users CRUD + Platform-Scoped NalaNiaga Integration APIs

**Files:**
- Create: `src/app/api/platform/tenants/[id]/users/[userId]/route.ts` (`PATCH` edit `name`/`role`, `DELETE` remove user with anti-lockout last admin + cannot delete self; consistent with D1 `pintasend-auth` + Neon via `src/lib/authStore.ts`)
- Create: `src/app/api/platform/tenants/[id]/users/[userId]/route.test.ts`
- Create: `src/app/api/platform/tenants/[id]/integrations/nalaniaga/route.ts` (`GET`/`PUT` scoped to `params.id` for `platform_admin`)
- Create: `src/app/api/platform/tenants/[id]/integrations/nalaniaga/test/route.ts` (`POST` test connection scoped to `params.id` for `platform_admin`)
- Modify: `src/lib/authStore.ts` (if helper for deleting/updating a user with tenant scope isn't already exported; inspect first!)

**Interfaces:**
- Produces:
  - `PATCH /api/platform/tenants/[id]/users/[userId]` body `{ name?: string, role?: "member" | "tenant_admin" | "owner" }` → `{ ok: true, user }`
  - `DELETE /api/platform/tenants/[id]/users/[userId]` → `{ ok: true }` (400/409 if self-delete or last admin in tenant)
  - `GET /api/platform/tenants/[id]/integrations/nalaniaga`, `PUT /api/platform/tenants/[id]/integrations/nalaniaga`, `POST /api/platform/tenants/[id]/integrations/nalaniaga/test`

- [ ] **Step 1: Read `src/lib/authStore.ts` and `src/app/api/bot/integrations/nalaniaga/route.ts` (and `test/route.ts` if present) to reuse exact existing store helpers.**
- [ ] **Step 2: Write failing route test `src/app/api/platform/tenants/[id]/users/[userId]/route.test.ts` covering `PATCH`/`DELETE` auth (401/403), self-delete block, last-admin anti-lockout, cross-tenant user 404, and 200 success.**
- [ ] **Step 3: Implement `PATCH/DELETE /api/platform/tenants/[id]/users/[userId]` (with D1 + Neon consistency via `authStore` and `recordAuditFromSession`) and platform-scoped NalaNiaga `GET/PUT` + `POST .../test`.**
- [ ] **Step 4: Run `npx vitest run src/app/api/platform/tenants/[id]/users/[userId]/route.test.ts` — verify PASS.**
- [ ] **Step 5: Commit (`feat(platform): add tenant user CRUD and platform-scoped NalaNiaga APIs`).**

---

### Task 3: Plan, Addon, Broadcast, Order & Invoice Platform APIs + Tests

**Files:**
- Modify: `src/app/api/platform/plans/[id]/route.ts` (add `DELETE` soft-archive `isActive = false`, return `{ ok: true, archived: true, affectedTenants }`, audit log)
- Modify: `src/app/api/platform/addons/[key]/route.ts` (add `DELETE` soft-archive `isActive = false`, audit log)
- Modify: `src/app/api/platform/broadcasts/[id]/route.ts` (add `PATCH` edit draft-only, `DELETE` hard-delete draft / soft-cancel running or scheduled, audit log)
- Modify: `src/lib/platformBroadcast.ts` (add `updatePlatformBroadcastDraft` & `deleteOrCancelPlatformBroadcast` if not present)
- Create: `src/app/api/platform/orders/route.ts` (`GET` server list: `q`, `status`, `kind`, `sortBy`, `sortDir`, `page`, `pageSize`)
- Create: `src/app/api/platform/orders/[id]/cancel/route.ts` (`POST` pending → cancelled, 409/400 if paid/already cancelled)
- Modify: `src/app/api/platform/orders/export/route.ts` (honor `q`, `status`, `kind` filters)
- Modify: `src/lib/platform.ts` (add `listPlatformOrdersPaginated` & `cancelPlatformOrder` if needed)
- Modify: `src/app/api/platform/invoices/route.ts` (add `POST` manual invoice creation)
- Modify: `src/app/api/platform/invoices/[id]/route.ts` (add `DELETE` void-only, reject `paid`)
- Modify: `src/lib/invoices.ts` (add `createManualInvoice` if needed)
- Create/Update route tests: `src/app/api/platform/orders/route.test.ts`, plus add cases to `src/app/api/platform/broadcasts/route.test.ts` and `src/app/api/platform/invoices/route.test.ts`

**Interfaces:**
- Produces:
  - `DELETE /api/platform/plans/[id]` → `{ ok: true, archived: true, affectedTenants: number }`
  - `DELETE /api/platform/addons/[key]` → `{ ok: true, archived: true }`
  - `PATCH /api/platform/broadcasts/[id]` (draft only; 409 otherwise)
  - `DELETE /api/platform/broadcasts/[id]` → `{ ok: true, mode: "deleted" | "cancelled" }`
  - `GET /api/platform/orders?q=&status=&kind=&sortBy=&sortDir=&page=&pageSize=` → `{ orders, total }`
  - `POST /api/platform/orders/[id]/cancel` → `{ ok: true }`
  - `GET /api/platform/orders/export?q=&status=&kind=` → filtered `text/csv`
  - `POST /api/platform/invoices` body `{ tenantId, planId?, planName, priceMonthly?, periodStart, periodEnd }` → `201 { invoice }`
  - `DELETE /api/platform/invoices/[id]` → `{ ok: true }` (400/409 if `paid`)

- [ ] **Step 1: Read existing `src/lib/platformBroadcast.ts`, `src/lib/invoices.ts`, `src/app/api/platform/invoices/route.ts`, and `src/app/api/platform/broadcasts/route.test.ts` / `invoices/route.test.ts`.**
- [ ] **Step 2: Implement helper functions in `src/lib/platform.ts`, `src/lib/platformBroadcast.ts`, and `src/lib/invoices.ts`.**
- [ ] **Step 3: Implement/extend all routes (`plans/[id]`, `addons/[key]`, `broadcasts/[id]`, `orders`, `orders/[id]/cancel`, `orders/export`, `invoices`, `invoices/[id]`) using Zod v4 and `recordAuditFromSession`.**
- [ ] **Step 4: Write/update route tests covering auth (401/403), validation (400), conflict guards (409 on non-draft broadcast / paid invoice / paid order), and happy paths.**
- [ ] **Step 5: Run `npx vitest run src/app/api/platform/orders/route.test.ts src/app/api/platform/broadcasts/route.test.ts src/app/api/platform/invoices/route.test.ts` — verify PASS.**
- [ ] **Step 6: Commit (`feat(platform): add CRUD APIs for plans, addons, broadcasts, orders, and invoices`).**

---

### Task 4: Platform Overview, Metrics, Workers, Settings & Profile Polish

**Files:**
- Modify (audit & polish only where needed):
  - `src/app/platform/page.tsx`
  - `src/app/platform/metrics/page.tsx`, `src/components/platform/MetricsView.tsx`
  - `src/app/platform/workers/page.tsx`
  - `src/app/platform/settings/page.tsx`, `src/components/platform/SettingsForm.tsx`
  - `src/app/platform/profile/page.tsx`, `src/components/platform/PasswordForm.tsx`
  - `src/components/platform/PlatformSidebar.tsx`, `src/components/platform/PlatformPage.tsx`

- [ ] **Step 1: Read each file above in parallel.**
- [ ] **Step 2: Ensure `/platform` overview uses accurate `getTenantStatusCounts()` (excluding archived or showing archived cleanly), `<Link>` everywhere, `StatusBadge`, `@/lib/format`, `notify` toasts on `SettingsForm` & `PasswordForm`, `RefreshButton` where data is fetched, and zero low-contrast amber / undefined surface tokens.**
- [ ] **Step 3: Run `npx tsc --noEmit` and `npx eslint` on modified files.**
- [ ] **Step 4: Commit (`feat(platform): polish overview, metrics, workers, settings, and profile pages`).**

---

### Task 5: Migrate Tenants Pages (`/platform/tenants`, `/new`, `/[id]`)

**Files:**
- Modify: `src/components/platform/TenantTable.tsx`
- Modify: `src/components/platform/TenantForm.tsx`
- Modify: `src/components/platform/TenantDetailPanel.tsx`
- Modify: `src/app/platform/tenants/page.tsx` (verify `<Suspense>` + initial props)
- Modify: `src/components/dashboard/DemoPersonaSwitcherCard.tsx` (accept optional `nalaniagaBasePath` prop defaulting to `"/api/bot/integrations/nalaniaga"`, so `TenantDetailPanel` passes `"/api/platform/tenants/${tenant.id}/integrations/nalaniaga"`)

- [ ] **Step 1: Read `TenantTable.tsx`, `TenantForm.tsx`, `TenantDetailPanel.tsx`, and `DemoPersonaSwitcherCard.tsx`.**
- [ ] **Step 2: Migrate `TenantTable.tsx` to `<DataTable mode="server" tableId="platform-tenants" />` with search, status filter (`all` / `active` / `suspended` / `archived`), plan filter, sort, pagination, `RefreshButton`, `StatusBadge`, and CSV/XLSX export (client page + filtered server export link `/api/platform/tenants/export`). Guard `setLoading(true)` on no-op transitions.**
- [ ] **Step 3: Polish `TenantForm.tsx` with shared UI controls (`@/components/ui/controls`), Zod validation, `notify.success/error`, inline error display.**
- [ ] **Step 4: Migrate `TenantDetailPanel.tsx`:**
  - Replace all `window.prompt()` / `window.confirm()` / `window.alert()` with `<FormDialog />` / `<ConfirmDialog />`.
  - Add Edit Tenant Name `<FormDialog />` (`PATCH /api/platform/tenants/[id]`).
  - Add Soft-Archive Tenant `<ConfirmDialog />` (or `<Dialog />` with type-to-confirm exact `tenant.name` input calling `DELETE /api/platform/tenants/[id]`).
  - Migrate Tenant Users table to `<DataTable tableId="platform-tenant-users" />` with Add/Edit user `<FormDialog />` and Delete user `<ConfirmDialog />` (`PATCH/DELETE /api/platform/tenants/[id]/users/[userId]`).
  - Auto-load retention requests on mount (remove manual-only gate).
  - Pass platform-scoped `nalaniagaBasePath` into `DemoPersonaSwitcherCard`.
  - Replace `window.prompt()` for Adjust Credit & Extend Period with `<FormDialog />`.
- [ ] **Step 5: Run `npx tsc --noEmit` and `npx eslint` on all touched files; verify zero `window.confirm|alert|prompt` and zero raw `<table>` in these files.**
- [ ] **Step 6: Commit (`feat(platform): migrate tenants list, create, and detail pages to DataTable and dialogs`).**

---

### Task 6: Migrate Platform Devices (`/platform/devices`) & Broadcasts (`/platform/broadcasts`)

**Files:**
- Modify: `src/components/platform/DeviceInspectorTable.tsx`
- Modify: `src/components/platform/BroadcastTable.tsx`

- [ ] **Step 1: Read `DeviceInspectorTable.tsx` and `BroadcastTable.tsx`.**
- [ ] **Step 2: Migrate `DeviceInspectorTable.tsx` to `<DataTable mode="server" tableId="platform-devices" />` with active server pagination (`page`, `limit`, `total`), search, status filter, `RefreshButton`, `StatusBadge`, `<ConfirmDialog />` for restart/logout (eliminating `window.confirm`), and `notify`.**
- [ ] **Step 3: Migrate `BroadcastTable.tsx` to `<DataTable tableId="platform-broadcasts" />` with `StatusBadge`, `RefreshButton`, Edit Draft `<FormDialog />` (`PATCH /api/platform/broadcasts/[id]`), Delete Draft / Cancel Running `<ConfirmDialog />` (`DELETE /api/platform/broadcasts/[id]`), Start `<ConfirmDialog />`, Detail Jobs `<Dialog />` drawer (`GET /api/platform/broadcasts/[id]`), and auto-poll every 5s while any broadcast has `status === "running"`.**
- [ ] **Step 4: Run `npx tsc --noEmit` and `npx eslint` on touched files.**
- [ ] **Step 5: Commit (`feat(platform): migrate devices and broadcasts pages to DataTable and ConfirmDialog`).**

---

### Task 7: Migrate Platform Catalog — Plans (`/platform/plans`) & Addons (`/platform/addons`)

**Files:**
- Modify: `src/components/platform/PlansTable.tsx`
- Modify: `src/components/platform/AddonsTable.tsx`

- [ ] **Step 1: Read `PlansTable.tsx` and `AddonsTable.tsx`.**
- [ ] **Step 2: Migrate `PlansTable.tsx` to `<DataTable tableId="platform-plans" />` with `StatusBadge`, `formatCurrency`, `RefreshButton`, Edit/Create `<FormDialog />` (including `tagline` & `kind`), Soft-Archive `<ConfirmDialog />` (`DELETE /api/platform/plans/[id]`, displaying `affectedTenants` in toast).**
- [ ] **Step 3: Migrate `AddonsTable.tsx` to `<DataTable tableId="platform-addons" />` with `StatusBadge`, `formatCurrency`, `RefreshButton`, Edit/Create `<FormDialog />` (with regex hint `^[a-z0-9_]{2,64}$` on key), Soft-Archive `<ConfirmDialog />` (`DELETE /api/platform/addons/[key]`).**
- [ ] **Step 4: Run `npx tsc --noEmit` and `npx eslint` on touched files.**
- [ ] **Step 5: Commit (`feat(platform): migrate plans and addons tables to DataTable with soft-archive`).**

---

### Task 8: Migrate Platform LLM Models (`/platform/llm-models` — 5 Tabs) & Delete `llm/ui.tsx`

**Files:**
- Modify: `src/components/platform/LlmModelsTable.tsx`
- Modify: `src/components/platform/llm/LlmFeatureRoutesCard.tsx`
- Modify: `src/components/platform/llm/LlmGlobalPricingCard.tsx`
- Modify: `src/components/platform/llm/LlmModelMappingPanel.tsx`
- Modify: `src/components/platform/llm/LlmProfitReportCard.tsx`
- Modify: `src/components/platform/llm/LlmTenantPricingCard.tsx`
- Delete: `src/components/platform/llm/ui.tsx`

- [ ] **Step 1: Read `LlmModelsTable.tsx` and all 5 files under `src/components/platform/llm/`.**
- [ ] **Step 2: Replace all `./ui` imports with direct imports from `@/components/ui/controls`.**
- [ ] **Step 3: Migrate the 4 raw `<table>` components (`LlmFeatureRoutesCard`, `LlmModelMappingPanel`, `LlmProfitReportCard`, `LlmTenantPricingCard`) to `<DataTable />` with proper `DataTableColumnDef`, `StatusBadge`, `@/lib/format`, and `<ConfirmDialog />` + `notify` for mutations (preserving existing pricing/route math untouched!). Fix any amber contrast issues in `LlmModelMappingPanel.tsx`.**
- [ ] **Step 4: Confirm zero remaining imports of `llm/ui` anywhere in `src/`, then delete `src/components/platform/llm/ui.tsx`.**
- [ ] **Step 5: Run `npx tsc --noEmit` and `npx eslint` on touched files.**
- [ ] **Step 6: Commit (`feat(platform): migrate llm-models tabs to DataTable and remove llm/ui.tsx`).**

---

### Task 9: Migrate Orders (`/platform/orders`), Invoices (`/platform/invoices`) & Audit (`/platform/audit`)

**Files:**
- Modify: `src/components/platform/OrdersTable.tsx`
- Modify: `src/components/platform/InvoicesTable.tsx`
- Modify: `src/components/platform/AuditTable.tsx`
- Verify: `src/app/platform/orders/page.tsx`, `src/app/platform/invoices/page.tsx`, `src/app/platform/audit/page.tsx`

- [ ] **Step 1: Read `OrdersTable.tsx`, `InvoicesTable.tsx`, and `AuditTable.tsx`.**
- [ ] **Step 2: Migrate `OrdersTable.tsx` to `<DataTable mode="server" tableId="platform-orders" />` (`GET /api/platform/orders`), search, status/kind filter, sort, pagination, `RefreshButton`, `StatusBadge`, Mark-Paid `<ConfirmDialog />` (replacing `window.confirm`), Cancel Pending `<ConfirmDialog />` (`POST /api/platform/orders/[id]/cancel`), filtered CSV export link `/api/platform/orders/export?...` + DataTable export.**
- [ ] **Step 3: Migrate `InvoicesTable.tsx` to `<DataTable mode="server" tableId="platform-invoices" />`, `StatusBadge`, `RefreshButton`, Manual Create Invoice `<FormDialog />` (`POST /api/platform/invoices`), Generate Monthly Invoices `<FormDialog />` (pick `year`/`month`), Void / Mark-Paid `<ConfirmDialog />` (`DELETE /api/platform/invoices/[id]` / `POST ...`).**
- [ ] **Step 4: Migrate `AuditTable.tsx` to `<DataTable mode="server" tableId="platform-audit" />` with tenant dropdown & action preset dropdown, expandable JSON meta detail, `RefreshButton`, and CSV/XLSX export.**
- [ ] **Step 5: Run `npx tsc --noEmit` and `npx eslint` on touched files.**
- [ ] **Step 6: Commit (`feat(platform): migrate orders, invoices, and audit tables to server DataTable`).**

---

### Task 10: Final Whole-Repo Hygiene Audit, Tests, Build & Production Deploy

- [ ] **Step 1: Run repo-wide hygiene scans (`window.confirm|alert|prompt`, raw `<table>` excluding docs/landing/email/Skeleton/DataTable, `bg-surface-raised|bg-surface-3`, `text-amber-300|400`). Confirm 0 violations in `src/components/platform/**` and `src/app/platform/**`.**
- [ ] **Step 2: Run `npx tsc --noEmit` and targeted Vitest suite for Wave 4 tests.**
- [ ] **Step 3: Check `prisma/migrations/2026-12-28-tenant-archived-at.sql` application status note (only apply if DB URL available / approved, otherwise report clearly).**
- [ ] **Step 4: Remove `.open-next/cloudflare/next-env.mjs`, run `npm run build`, verify clean exit 0.**
- [ ] **Step 5: Deploy via `npx opennextjs-cloudflare deploy` and run HTTP smoke checks across `/platform/*` and `/api/health`.**
