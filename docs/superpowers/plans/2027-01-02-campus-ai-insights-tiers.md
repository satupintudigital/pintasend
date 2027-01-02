# Campus AI Insight 2-Mode & Billing Waterfall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan 2 mode AI Insight (**Standar** `gemini-3.5-flash-lite` dan **Mendalam** `gemini-4-helium` `thinkingLevel: "minimal"`), kuota gratis bulanan WIB di `Plan` (`Kampus Starter`: 3× Standar / 0× Mendalam; `Kampus Pro`: 3× Standar / 1× Mendalam), dan waterfall billing otomatis (`included_free` → `plan_credit` → `ai_wallet` `−35%` → `pay_per_use` dijaga Spend Cap), lengkap dengan UI `/insights`, katalog `/langganan`, dan kontrol Platform Admin.

**Architecture:** Kuota gratis disimpan di Neon (`Plan.includedInsightsStandardPerMonth`, `Plan.includedInsightsDeepPerMonth`), sedangkan counter pemakaian gratis bulanan dihitung langsung dari Cloudflare D1 (`AiInsightSnapshot` dengan `scope = 'tenant'`, `mode`, `billingSource = 'included_free'`, `monthKey`). `modelRouter.ts` mendapat dukungan `thinkingLevel`, `ignoreBotPrimary`, dan `includeInactiveModelId` sehingga mode `deep` bisa memakai `gemini-4-helium` tanpa membukanya di dropdown `/bot`. Debit AI Wallet bersifat atomik/idempoten pasca-sukses tanpa partial debit (fallback ke `pay_per_use` bila race condition saldo tidak cukup).

**Tech Stack:** Next.js 16 (App Router, OpenNext Cloudflare Workers), TypeScript, Vitest, Neon PostgreSQL (`@neondatabase/serverless`), Cloudflare D1 (`PINTSEND_CHAT_DB`), Tailwind CSS v4.

## Global Constraints

- Spec acuan: `docs/superpowers/specs/2027-01-02-campus-ai-insights-tiers-design.md`.
- `gemini-4-helium` (`id: 00000000-0000-7000-8000-000000000903`, jual `$25.00 / $60.00`, `aiWeight: 28`) tetap `isActive = false` di DB agar tidak tampil di `/api/bot/ai-models`.
- Whitelabel ketat: UI tenant hanya menampilkan **"Standar"** dan **"Mendalam"** (jangan pernah menampilkan nama model internal seperti `gemini-3.5-flash-lite` / `gemini-4-helium`).
- Jangan sentuh `gemini-4-hydrogen` (ditolak 400 / timeout >120s).
- Jangan ubah rumus `pricingCalc.ts` maupun `AI_WALLET_PREPAID_DISCOUNT = 0.35`.
- Mode `deep` melewati `plan_credit` (tidak memotong kuota kredit AI chat).
- `thinkingLevel` tidak boleh diteruskan ke fallback model non-thinking.
- Migrasi SQL Neon via `node prisma/apply-migration.mjs <file.sql>`; migrasi D1 via `npx wrangler d1 execute pintasend-chat --remote --file=<file.sql>`.

---

### Task 1: Migrasi Schema Neon (`Plan`) & D1 (`AiInsightSnapshot`)

**Files:**
- Modify: `prisma/schema.prisma` (model `Plan`)
- Create: `prisma/migrations/2027-01-02-plan-insight-quotas.sql`
- Modify: `prisma/d1-chat-schema.sql` (`AiInsightSnapshot`)
- Create: `prisma/d1-migrations/2027-01-02-ai-insight-mode-billing.sql`

**Interfaces:**
- Produces Neon columns:
  - `"Plan"."includedInsightsStandardPerMonth" INTEGER NOT NULL DEFAULT 0`
  - `"Plan"."includedInsightsDeepPerMonth" INTEGER NOT NULL DEFAULT 0`
- Produces D1 columns on `"AiInsightSnapshot"`:
  - `"mode" TEXT NOT NULL DEFAULT 'standard'`
  - `"billingSource" TEXT NOT NULL DEFAULT 'plan_credit'`
  - `"walletChargedIdr" INTEGER NOT NULL DEFAULT 0`
  - `"monthKey" TEXT`

- [ ] **Step 1: Update `prisma/schema.prisma` dan buat migrasi Neon**

Tambahkan pada `model Plan` setelah `catalogScope`:
```prisma
  catalogScope                     String   @default("umkm") // umkm | campus
  includedInsightsStandardPerMonth Int      @default(0)
  includedInsightsDeepPerMonth     Int      @default(0)
```
Tulis `prisma/migrations/2027-01-02-plan-insight-quotas.sql`:
```sql
-- Kuota gratis AI Insight bulanan (WIB) per paket
ALTER TABLE "Plan"
  ADD COLUMN IF NOT EXISTS "includedInsightsStandardPerMonth" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "includedInsightsDeepPerMonth" INTEGER NOT NULL DEFAULT 0;

-- Kampus Starter: 3x Standar, 0x Mendalam
UPDATE "Plan"
SET "includedInsightsStandardPerMonth" = 3,
    "includedInsightsDeepPerMonth" = 0
WHERE id = '00000000-0000-7000-8000-000000000105';

-- Kampus Pro (Mocha Plus): 3x Standar, 1x Mendalam
UPDATE "Plan"
SET "includedInsightsStandardPerMonth" = 3,
    "includedInsightsDeepPerMonth" = 1
WHERE id = '00000000-0000-7000-8000-000000000106';
```

- [ ] **Step 2: Update `prisma/d1-chat-schema.sql` dan buat migrasi D1**

Tambahkan 4 kolom & 1 indeks pada `AiInsightSnapshot` di `prisma/d1-chat-schema.sql`:
```sql
  "mode" TEXT NOT NULL DEFAULT 'standard',
  "billingSource" TEXT NOT NULL DEFAULT 'plan_credit',
  "walletChargedIdr" INTEGER NOT NULL DEFAULT 0,
  "monthKey" TEXT,
```
Tulis `prisma/d1-migrations/2027-01-02-ai-insight-mode-billing.sql`:
```sql
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "billingSource" TEXT NOT NULL DEFAULT 'plan_credit';
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "walletChargedIdr" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "monthKey" TEXT;
CREATE INDEX IF NOT EXISTS "idx_ai_insight_quota_month"
  ON "AiInsightSnapshot" ("tenantId", "scope", "mode", "billingSource", "monthKey");
```

- [ ] **Step 3: Terapkan kedua migrasi & verifikasi kolom**

Run:
```bash
node prisma/apply-migration.mjs prisma/migrations/2027-01-02-plan-insight-quotas.sql
npx wrangler d1 execute pintasend-chat --remote --file=prisma/d1-migrations/2027-01-02-ai-insight-mode-billing.sql
```
Expected: Neon menampilkan `OK` untuk 3 statement; D1 menampilkan success tanpa error.

- [ ] **Step 4: Commit (opsional jika working tree bersih)**

```bash
git add prisma/schema.prisma prisma/migrations/2027-01-02-plan-insight-quotas.sql prisma/d1-chat-schema.sql prisma/d1-migrations/2027-01-02-ai-insight-mode-billing.sql
git commit -m "feat(db): add insight monthly quotas and snapshot billing columns"
```

---

### Task 2: Dukungan `thinkingLevel`, `ignoreBotPrimary`, dan `includeInactiveModelId` pada Layer LLM

**Files:**
- Modify: `src/lib/ai/providers/types.ts:17-24`
- Modify: `src/lib/ai/providers/google.ts:27-36`
- Modify: `src/lib/ai/modelRouter.ts:19-189`
- Test: `src/lib/ai/providers/providers.test.ts`
- Test: `src/lib/ai/modelRouter.test.ts`

**Interfaces:**
- Produces:
  - `LlmThinkingLevel = "minimal" | "low" | "medium" | "high"`
  - `LlmJsonRequest.thinkingLevel?: LlmThinkingLevel`
  - `ResolveLlmTargetInput.ignoreBotPrimary?: boolean`
  - `ResolveLlmTargetInput.includeInactiveModelId?: boolean`
  - `ResolveLlmTargetInput.fallbackModelId?: string | null`
  - `CallLlmJsonInput.thinkingLevel?: LlmThinkingLevel`

- [ ] **Step 1: Write failing tests**

Di `src/lib/ai/providers/providers.test.ts`, tambah test di suite Google:
```ts
it("sends thinkingConfig.thinkingLevel when requested and omits it otherwise", async () => {
  process.env.GEMINI_API_KEY = "g-test-key";
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      }),
      { status: 200 },
    ),
  );

  await executeLlmTarget(
    { provider: "google", model: "gemini-4-helium" },
    { prompt: "test", thinkingLevel: "minimal" },
  );

  const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
  expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
});
```
Di `src/lib/ai/modelRouter.test.ts`, tambah 2 test:
- `ignoreBotPrimary: true` mengabaikan `AiBotConfig.primaryModelId` dan memakai route fitur (`ai_insights`).
- `includeInactiveModelId: true` mengizinkan `modelId` non-aktif (khusus panggilan eksplisit) dan fallback tidak menerima `thinkingLevel`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/providers/providers.test.ts src/lib/ai/modelRouter.test.ts`
Expected: FAIL (`thinkingConfig` undefined / option belum ada).

- [ ] **Step 3: Implement minimal changes**

1. `src/lib/ai/providers/types.ts`:
```ts
export type LlmThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface LlmJsonRequest {
  prompt: string;
  temperature?: number;
  thinkingLevel?: LlmThinkingLevel;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
}
```
2. `src/lib/ai/providers/google.ts`:
```ts
    generationConfig: {
      temperature: request.temperature ?? 0.4,
      responseMimeType: "application/json",
      ...(request.thinkingLevel
        ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } }
        : {}),
    },
```
3. `src/lib/ai/modelRouter.ts`:
   - Tambah `ignoreBotPrimary?: boolean`, `includeInactiveModelId?: boolean`, `fallbackModelId?: string | null` pada `ResolveLlmTargetInput`.
   - Jika `input.modelId` diset dan `input.includeInactiveModelId === true`, cari `mappings.find((m) => m.id === input.modelId)` (tidak harus `isActive`).
   - Jika `input.ignoreBotPrimary === true`, lewati step 2 (`botConfig.primaryModelId`).
   - Untuk fallback: prioritaskan `pickFallback(input.fallbackModelId)` bila ada, dan saat memanggil `resolved.fallback` di `callLlmJson`, kirim `{ ...req, thinkingLevel: undefined }`.
   - Teruskan `thinkingLevel: input.thinkingLevel` ke `req` di `callLlmJson`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/ai/providers/providers.test.ts src/lib/ai/modelRouter.test.ts`
Expected: PASS

---

### Task 3: Engine Billing Waterfall & 2-Mode di `src/lib/ai/insightsEngine.ts`

**Files:**
- Modify: `src/lib/ai/insightsEngine.ts`
- Test: `src/lib/ai/insightsEngine.test.ts`

**Interfaces:**
- Produces:
  - `export type InsightMode = "standard" | "deep"`
  - `export type InsightBillingSource = "included_free" | "plan_credit" | "ai_wallet" | "pay_per_use" | "sandbox"`
  - `export const INSIGHT_PRO_MODEL_ID = "00000000-0000-7000-8000-000000000903"`
  - `export interface InsightModeBillingSummary { included: number; usedFree: number; remainingFree: number; creditCost: number | null; nextBillingSource: InsightBillingSource; estimatedWalletIdr: number; estimatedPpuIdr: number; }`
  - `export interface InsightBillingInfo { monthKey: string; aiWalletBalanceIdr: number; standard: InsightModeBillingSummary; deep: InsightModeBillingSummary; }`
  - `export function currentWibMonthKey(nowMs?: number): string`
  - `export function computeEstimatedInsightCharge(promptChars: number, mode: InsightMode, pricing: ...): { ppuIdr: number; walletIdr: number }`
  - `export async function getTenantInsightBillingInfo(tenantId: string, opts?: { promptChars?: number }): Promise<InsightBillingInfo>`
  - `GenerateInsightsInput.mode?: InsightMode`
  - `AiInsightSnapshotMeta` += `mode`, `billingSource`, `walletChargedIdr`, `monthKey`
  - `GenerateInsightsResult` (`ok: true`) += `mode`, `billingSource`, `walletChargedIdr`

- [ ] **Step 1: Write failing tests in `src/lib/ai/insightsEngine.test.ts`**

Tambahkan suite test untuk:
1. `included_free` (kuota `3× Standar` / `1× Mendalam`): `weight = 0`, `walletChargedIdr = 0`, tetap lolos walau kredit AI = 0 & Spend Cap terlampaui.
2. `standard` setelah kuota gratis habis:
   - kredit paket cukup → `plan_credit`, `weight = 5`, `walletChargedIdr = 0`.
   - kredit paket habis + wallet cukup → `ai_wallet`, memanggil `debitAiWallet` dengan nominal diskon `−35%` (`refId: "insight:<id>"`), `weight = 0`.
   - kredit paket habis + wallet tidak cukup + spend cap aman → `pay_per_use`, `weight = 0`, `walletChargedIdr = 0`.
   - kredit paket habis + wallet tidak cukup + spend cap terlampaui → `code: "spend_cap_exceeded"`.
3. `deep` setelah kuota gratis habis:
   - melewati `checkAiCreditBalance` (tidak memotong kredit chat).
   - wallet cukup → `ai_wallet` (`modelId: INSIGHT_PRO_MODEL_ID`, `includeInactiveModelId: true`, `ignoreBotPrimary: true`, `thinkingLevel: "minimal"`, `timeoutMs: 65_000`).
   - race condition `debitAiWallet` returns `{ ok: false, insufficient: true }` → tidak ada partial debit, snapshot tercatat `billingSource = "pay_per_use"`, `walletChargedIdr = 0`.
   - fallback `gemini-4-helium` → `gemini-3.5-flash-lite` → biaya dihitung menggunakan mapping model aktual (`Medium LLM`).
4. LLM gagal / invalid JSON → tidak ada snapshot tersimpan dan tidak memanggil `debitAiWallet`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: FAIL (symbol baru belum ada).

- [ ] **Step 3: Implement minimal billing waterfall in `src/lib/ai/insightsEngine.ts`**

Implementasikan helper terpisah agar mudah diuji dan dibaca:
- `currentWibMonthKey(nowMs = Date.now())`: `new Date(nowMs + WIB_OFFSET_MS).toISOString().slice(0, 7)`.
- `countFreeInsightsUsedThisMonth(d1, tenantId, monthKey)`: query `SELECT mode, COUNT(*)::int AS cnt FROM "AiInsightSnapshot" WHERE "tenantId" = ?1 AND scope = 'tenant' AND "billingSource" = 'included_free' AND "monthKey" = ?2 GROUP BY mode`.
- `getTenantPlanInsightQuotas(tenantId)`: query Neon `SELECT COALESCE(p."includedInsightsStandardPerMonth", 0) AS std, COALESCE(p."includedInsightsDeepPerMonth", 0) AS deep FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1`.
- `computeActualInsightCostBreakdown(modelName, usage, pricing)`: menggunakan `computeTokenCostBreakdown` dari `@/lib/ai/pricingCalc` berdasarkan `LlmModelMapping` yang cocok dengan `llmRes.model` (bukan model yang diminta awal, agar fallback akurat).
- `resolveInsightBillingPlan(...)`: menerapkan waterfall exact §4.2 spec.
- Di `generateTenantInsights`:
  - Simpan `mode`, `billingSource`, `walletChargedIdr`, `monthKey` pada `INSERT INTO "AiInsightSnapshot"`.
  - Panggil `debitAiWallet` setelah LLM sukses & lolos `sanitizeAiInsightPayload` (jika `billingSource === "ai_wallet"`).
  - Bila `debitAiWallet` mengembalikan `insufficient: true`, turunkan `billingSource` menjadi `"pay_per_use"` dan `walletChargedIdr = 0` sebelum menulis snapshot & `recordAiUsage`.
  - Teruskan `walletChargedIdr` ke `recordAiUsage`.
  - Update `listInsightSnapshots` & `getInsightSnapshot` untuk memilih dan memetakan kolom `mode`, `billingSource`, `walletChargedIdr`, `monthKey`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/ai/insightsEngine.test.ts`
Expected: PASS

---

### Task 4: Update API `/api/insights` & `/api/insights/generate`

**Files:**
- Modify: `src/app/api/insights/route.ts`
- Modify: `src/app/api/insights/generate/route.ts`
- Test: `src/app/api/insights/insights-routes.test.ts`

**Interfaces:**
- Consumes: `getTenantInsightBillingInfo`, `generateTenantInsights(..., { mode })`
- Produces:
  - `GET /api/insights` response `data.insightBilling: InsightBillingInfo | null`
  - `POST /api/insights/generate` accepts optional `mode: "standard" | "deep"` (invalid → `422 invalid_mode`); response `201` includes `mode`, `billingSource`, `walletChargedIdr`, `creditCost`.

- [ ] **Step 1: Update `src/app/api/insights/insights-routes.test.ts` with failing tests**

Tambah test:
- `GET /api/insights` mengembalikan `insightBilling` untuk `owner` / `tenant_admin` (dan `null` untuk sandbox).
- `POST /api/insights/generate` menolak `mode: "ultra"` dengan `422` (`invalid_mode`).
- `POST /api/insights/generate` meneruskan `mode: "deep"` dan mengembalikan `mode`, `billingSource`, `walletChargedIdr`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement route updates**

- Di `src/app/api/insights/route.ts`: panggil `getTenantInsightBillingInfo(principal.tenantId)` secara paralel saat `access.scope === "tenant" && access.canGenerate`, lalu sertakan `insightBilling` di JSON response.
- Di `src/app/api/insights/generate/route.ts`: validasi `body.mode` (`undefined | "standard" | "deep"`, lainnya `422`), teruskan `mode` di argumen input `generateTenantInsights(tenantId, userId, { rangeDays, startDate, endDate, mode }, { scope: effectiveScope })`, dan sertakan `mode`, `billingSource`, `walletChargedIdr` pada response `201`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/insights/insights-routes.test.ts`
Expected: PASS

---

### Task 5: Katalog Paket, Perbandingan Fitur & Platform Admin

**Files:**
- Modify: `src/lib/catalog.ts`
- Modify: `src/lib/planComparison.ts`
- Modify: `src/lib/platform.ts`
- Modify: `src/app/api/platform/plans/[id]/route.ts`
- Modify: `src/components/platform/PlansTable.tsx`
- Test: `src/lib/catalog.test.ts`, `src/lib/planComparison.test.ts`, `src/lib/platform-catalog.test.ts`

**Interfaces:**
- Produces:
  - `PublicPlan.includedInsightsStandardPerMonth?: number`
  - `PublicPlan.includedInsightsDeepPerMonth?: number`
  - `PlanRow` / `PlanPatch` / `PlanCreateInput` / `PlansTable` mendukung `includedInsightsStandardPerMonth` & `includedInsightsDeepPerMonth`.

- [ ] **Step 1: Add failing tests**

- `catalog.test.ts`: `Kampus Starter` menyertakan `"Gratis 3× AI Insight Standar/bln"`, `Kampus Pro` menyertakan `"Gratis 3× AI Insight Standar + 1× Mendalam/bln"`.
- `planComparison.test.ts`: baris `"AI Insight gratis / bulan"` muncul jika minimal 1 plan memiliki kuota > 0 (`"3× Standar"` vs `"3× Standar + 1× Mendalam"`), tidak muncul untuk katalog UMKM tanpa kuota.
- `platform-catalog.test.ts`: `parsePlanCreateBody` menerima `includedInsightsStandardPerMonth` / `includedInsightsDeepPerMonth` ≥ 0 dan menolak negatif.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/catalog.test.ts src/lib/planComparison.test.ts src/lib/platform-catalog.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement minimal edits**

- `src/lib/catalog.ts`: select & map `"includedInsightsStandardPerMonth"`, `"includedInsightsDeepPerMonth"`; tambahkan teks ringkas di `buildPlanFeatures(p)`.
- `src/lib/planComparison.ts`: tambah baris kondisional `"AI Insight gratis / bulan"` jika ada plan dengan kuota > 0.
- `src/lib/platform.ts`, `src/app/api/platform/plans/[id]/route.ts`, `src/components/platform/PlansTable.tsx`: tambah 2 field opsional angka bulat ≥ 0 (`AI Insight Standar/bln`, `AI Insight Mendalam/bln`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/catalog.test.ts src/lib/planComparison.test.ts src/lib/platform-catalog.test.ts`
Expected: PASS

---

### Task 6: UI Pemilih 2 Mode & Badge Biaya di `InsightsDashboard.tsx`

**Files:**
- Modify: `src/components/insights/InsightsDashboard.tsx`
- Modify: `src/components/insights/insightsHelpers.ts` (jika perlu formatter badge mode/billing)
- Test: `src/components/insights/insightsHelpers.test.ts`

**Interfaces:**
- Consumes: `data.insightBilling`, `POST /api/insights/generate` dengan `{ mode, ... }`, snapshot `mode` & `billingSource`.

- [ ] **Step 1: Add helper formatter & unit test**

Di `insightsHelpers.ts`:
- `formatInsightBillingBadge(summary: InsightModeBillingSummary | null, isSandbox: boolean): string`
  - sandbox → `"Sandbox (Gratis)"`
  - `included_free` → `"Gratis (sisa X/Y bln ini)"`
  - `plan_credit` → `"5 Kredit AI"`
  - `ai_wallet` → `"Est. ~Rp X (Wallet −35%)"`
  - `pay_per_use` → `"Est. ~Rp X (Pay-per-Use)"`
- `formatSnapshotBillingTag(mode, billingSource): { modeLabel: string; sourceLabel: string }` (whitelabel: hanya `"Standar"` / `"Mendalam"`, dan `"Gratis"` / `"Kredit"` / `"Wallet"` / `"PPU"` / `"Sandbox"`).

- [ ] **Step 2: Run helper test (red → implement → green)**

Run: `npx vitest run src/components/insights/insightsHelpers.test.ts`

- [ ] **Step 3: Wire mode selector & progress copy in `InsightsDashboard.tsx`**

- Tambah state `selectedMode: "standard" | "deep"` (default `"standard"`).
- Di dialog konfirmasi *Buat Analisis* & header tombol, tampilkan toggle pill:
  - **Standar** (`~5 dtk`)
  - **Mendalam** (`~40 dtk`)
- Tampilkan badge biaya dinamis dari `formatInsightBillingBadge(insightBilling?.[selectedMode], isSandboxScope)`.
- Saat `selectedMode === "deep"` dan `generating === true`, tampilkan copy: `"Analisis mendalam membutuhkan ±35–50 detik…"`.
- Kirim `mode: selectedMode` di body `POST /api/insights/generate`.
- Di list riwayat snapshot, tampilkan badge `Standar`/`Mendalam` + sumber tagihan dari `formatSnapshotBillingTag`.

- [ ] **Step 4: Run full targeted verification**

Run:
```bash
npx vitest run src/lib/ai/insightsEngine.test.ts src/lib/ai/modelRouter.test.ts src/lib/ai/providers/providers.test.ts src/app/api/insights/insights-routes.test.ts src/components/insights/insightsHelpers.test.ts src/lib/catalog.test.ts src/lib/planComparison.test.ts src/lib/platform-catalog.test.ts
npx eslint src/lib/ai/providers/types.ts src/lib/ai/providers/google.ts src/lib/ai/modelRouter.ts src/lib/ai/insightsEngine.ts src/app/api/insights/route.ts src/app/api/insights/generate/route.ts src/lib/catalog.ts src/lib/planComparison.ts src/lib/platform.ts src/app/api/platform/plans/[id]/route.ts src/components/platform/PlansTable.tsx src/components/insights/InsightsDashboard.tsx src/components/insights/insightsHelpers.ts
npx tsc --noEmit
```
Expected: semua test PASS, eslint 0 error, tsc 0 error.

---

### Task 7: Deploy & Smoke Test Produksi

- [ ] **Step 1: Pastikan tidak ada proses build/deploy lain berjalan**

Run: `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match "next|opennext|wrangler" } | Select-Object ProcessId, CommandLine`

- [ ] **Step 2: Deploy worker produksi**

Run: `npm run deploy`
Expected: `Current Version ID` baru aktif di `pintasend.id`, `pintasend.satupintudigital.co.id`, `api.pintasend.id`.

- [ ] **Step 3: Smoke test katalog kampus & API**

Verifikasi:
- `GET https://pintasend.id/api/public/catalog?scope=campus` menampilkan `"Gratis 3× AI Insight Standar/bln"` pada `Kampus Starter` dan `"Gratis 3× AI Insight Standar + 1× Mendalam/bln"` pada `Kampus Pro (Mocha Plus)`.
- `/insights` menampilkan toggle **Standar** / **Mendalam**, badge sisa kuota gratis `3/3` (Standar) dan `1/1` (Mendalam, Pro).
