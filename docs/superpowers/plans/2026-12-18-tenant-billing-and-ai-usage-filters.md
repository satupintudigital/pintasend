# Tenant Billing/Invoice Menu & Comprehensive AI Usage Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dedicated `/billing` (`Billing & Invoice`) menu for tenants to inspect paid/unpaid/expired invoices & orders, and add comprehensive daily/monthly/custom date filters, feature/status/search filters, daily breakdown, and server-side pagination to `/bot` AI Usage.

**Architecture:** `GET /api/billing/invoices` unifies `Order` and unlinked `Invoice` rows from Neon with summary metrics, status/kind/search filtering, and pagination, surfaced in `/billing`. `getAiUsageSummary` in `src/lib/ai/knowledgeStore.ts` and `GET /api/bot/ai-usage` add `period`, `date`, `month`, `startDate`, `endDate`, `feature`, `status`, `search`, `page`, and `pageSize` across both D1 and Neon, surfaced in `AiKnowledgePanel.tsx`.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Neon PostgreSQL, Cloudflare D1, Vitest, Phosphor Icons.

## Global Constraints

- Only `owner` and `tenant_admin` can access `/billing` and `GET /api/billing/invoices`.
- Avoid double-counting `Invoice` rows that are already linked by an `Order` via `Order.invoiceId`.
- All AI usage filters and pagination must preserve snapshotted `costUsd`/`costIdr` and never expose real vendor/model names.

---

### Task 1: Billing Invoices API (`GET /api/billing/invoices`) & Unit Tests

**Files:**
- Create: `src/app/api/billing/invoices/route.ts`
- Create: `src/app/api/billing/invoices/route.test.ts`

**Interfaces:**
- Consumes: `parsePrincipal` from `@/lib/abac`, `parseItems` from `@/lib/billing`, `query` from `@/lib/db`
- Produces: `GET /api/billing/invoices?status=&kind=&search=&page=&pageSize=` returning `{ ok: true, data: { summary, items, pagination } }`

- [ ] **Step 1: Write failing tests** in `src/app/api/billing/invoices/route.test.ts` covering:
  - 401/403 guard for unauthenticated or non-owner/non-tenant_admin roles
  - Unified summary (`unpaidCount`, `unpaidAmount`, `paidCount`, `paidAmount`) and deduplication of `Invoice` rows linked by `Order.invoiceId`
  - Filtering by `status` (`unpaid` / `paid` / `expired`), `search`, and pagination (`page`, `pageSize`).
- [ ] **Step 2: Run test to verify it fails** (`npx vitest run src/app/api/billing/invoices/route.test.ts`).
- [ ] **Step 3: Implement** `src/app/api/billing/invoices/route.ts`.
- [ ] **Step 4: Run test to verify it passes** (`npx vitest run src/app/api/billing/invoices/route.test.ts`).

---

### Task 2: `/billing` Page, `BillingInvoicesPanel`, and Sidebar Navigation

**Files:**
- Create: `src/components/dashboard/BillingInvoicesPanel.tsx`
- Create: `src/app/(app)/billing/page.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx:1-70`

**Interfaces:**
- Consumes: `GET /api/billing/invoices`
- Produces: Sidebar link `/billing` (`Billing & Invoice`) for `owner` and `tenant_admin`, and full invoice management UI with summary cards, filters, pagination, `Bayar Sekarang` action, and invoice detail/print modal.

- [ ] **Step 1: Add `/billing` (`Billing & Invoice`) to `billingItem`** in `src/components/dashboard/SidebarNav.tsx` (with `Receipt` icon).
- [ ] **Step 2: Create `BillingInvoicesPanel.tsx`** and `src/app/(app)/billing/page.tsx`.
- [ ] **Step 3: Run ESLint** on modified/created files.

---

### Task 3: Comprehensive Daily/Monthly Filters, Daily Breakdown & Pagination in `getAiUsageSummary` & `/api/bot/ai-usage`

**Files:**
- Modify: `src/lib/ai/knowledgeStore.ts:361-651`
- Modify: `src/app/api/bot/ai-usage/route.ts:1-28`
- Create: `src/lib/ai/aiUsageFilters.test.ts`

**Interfaces:**
- Produces in `getAiUsageSummary(tenantId, options)`:
  - `options`: `{ period?: "daily" | "monthly" | "custom" | "all"; date?: string; month?: string; startDate?: string; endDate?: string; feature?: string; status?: "all" | "success" | "error"; search?: string; page?: number; pageSize?: number; limit?: number }`
  - Response adds `dailyBreakdown: Array<{ date: string; calls: number; promptTokens: number; candidatesTokens: number; totalTokens: number; estimatedCostUsd: number; estimatedCostIdr: number }>` and `pagination: { page: number; pageSize: number; total: number; totalPages: number }`.

- [ ] **Step 1: Write failing tests** in `src/lib/ai/aiUsageFilters.test.ts` verifying:
  - `period=daily` and `period=monthly` date-range calculation & filtering
  - `status`, `feature`, and `search` filtering
  - `dailyBreakdown` and `pagination` (`page`, `pageSize`, `total`, `totalPages`) in both D1 and Neon branches.
- [ ] **Step 2: Run test to verify it fails** (`npx vitest run src/lib/ai/aiUsageFilters.test.ts`).
- [ ] **Step 3: Implement** filter builder (`buildAiUsageWhere`), `dailyBreakdown`, and `pagination` in `src/lib/ai/knowledgeStore.ts` + query param parsing in `src/app/api/bot/ai-usage/route.ts`.
- [ ] **Step 4: Run tests to verify pass** (`npx vitest run src/lib/ai/aiUsageFilters.test.ts src/lib/ai/pricingSnapshot.test.ts`).

---

### Task 4: Comprehensive AI Usage Filter & Pagination UI on `/bot` + Deploy

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx`

- [ ] **Step 1: Update `AiKnowledgePanel.tsx`** with:
  - Filter bar (`Harian` / `Bulanan` / `Rentang` / `Semua`, date/month pickers, `Fitur`, `Status`, `Cari`, `Reset`)
  - `fetchAiUsage(filters, page, pageSize)` wired to `/api/bot/ai-usage?...`
  - Daily breakdown table when `dailyBreakdown.length > 0`
  - Pagination controls (`Prev`, page numbers, `Next`, `pageSize` selector, `Menampilkan X–Y dari Z`).
- [ ] **Step 2: Run ESLint & Vitest** across all touched files.
- [ ] **Step 3: Build & Deploy** (`$env:NEXT_PUBLIC_REALTIME_WS_URL = "wss://realtime-hub-pintasend.satupintudigital.workers.dev"; npm run deploy`) and run live endpoint smoke checks.
