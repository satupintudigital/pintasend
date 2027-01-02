# Desain Virtual Space (Sandbox) AI Insights untuk Superadmin Impersonasi

**Tanggal:** 2027-01-01  
**Status:** Draft — Menunggu Review User  
**Terkait:** [2027-01-01-ai-intent-insights-dashboard-design.md](file:///E:/Project/Satu%20Pintu%20Digital/wavio/docs/superpowers/specs/2027-01-01-ai-intent-insights-dashboard-design.md)

## 1. Tujuan & Latar Belakang

Superadmin perlu menguji dan mengoptimasi kualitas fitur **AI Insights (`/insights`)** menggunakan data percakapan asli milik tenant saat berada dalam mode impersonasi, tanpa:
1. Membocorkan hasil analisis uji coba ke `owner`, `tenant_admin`, `supervisor`, maupun superadmin lain.
2. Memotong saldo/kuota kredit AI atau spend cap milik tenant.
3. Memunculkan riwayat pemakaian uji coba di halaman `/ai-usage` tenant.
4. Memblokir proses generate AI Insights milik tenant akibat bentrokan lock.
5. Memodifikasi Knowledge Base (KB) atau status unread inbox tenant.

## 2. Keputusan Desain yang Sudah Dikunci

| Aspek | Keputusan |
| --- | --- |
| **Visibilitas** | Sandbox pribadi per akun superadmin (`scope = 'sandbox'` + `createdByUserId` wajib cocok dengan superadmin yang sedang impersonasi). |
| **Biaya & Logging** | 0 kredit tenant (`creditCost = 0`, `weight = 0`, bypass `checkAiCreditBalance` & `checkTenantSpendCap`). Tetap dicatat di `AiUsageLog` dengan `feature = 'ai_insights_sandbox'` agar biaya token/USD asli terlacak di metrik platform, namun dikecualikan dari `/ai-usage` tenant. |
| **Routing LLM** | Tetap memanggil `callLlmJson` dengan `feature = "ai_insights"` agar konfigurasi model & fallback yang diuji sama persis dengan yang dipakai tenant. |
| **Tampilan UI** | Superadmin saat impersonasi mendapat toggle **`Sandbox Saya` (default)** dan **`Milik Tenant` (read-only)**. Tenant biasa tidak melihat toggle apa pun dan hanya melihat snapshot `scope = 'tenant'`. |
| **Aksi ke data tenant** | Tombol **"+ Tambah ke Knowledge Base"** tetap dinonaktifkan saat impersonasi (`canManageBot && !isImpersonating`). Drill-down `/inbox?conv=<id>` tetap aman karena `shouldPreserveInboxUnread(principal)` aktif saat impersonasi. |

## 3. Pendekatan Teknis

Dipilih **Pendekatan 1: Kolom `scope` pada `AiInsightSnapshot` + lock key terpisah di `AiInsightLock`**.

- **Alternatif yang ditolak:**
  - *Tabel terpisah `AiInsightSandboxSnapshot`*: menduplikasi 14+ kolom identik dan menambah beban sinkronisasi skema.
  - *`tenantId` sintetis (`sandbox:<tenantId>:<userId>`)*: merusak semantik kolom `tenantId` dan rawan terlewat saat agregasi atau pembersihan data tenant.

## 4. Perubahan Skema D1

Buat migrasi baru `prisma/d1-migrations/2027-01-01-ai-insight-sandbox-scope.sql` dan selaraskan `prisma/d1-chat-schema.sql`:

```sql
ALTER TABLE "AiInsightSnapshot"
  ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'tenant';

CREATE INDEX IF NOT EXISTS "idx_ai_insight_scope"
  ON "AiInsightSnapshot" ("tenantId", "scope", "createdByUserId", "createdAt" DESC);
```

- Semua snapshot eksisting otomatis memiliki `scope = 'tenant'`.
- `AiInsightLock` tidak memerlukan perubahan skema; kunci lock dibedakan melalui nilai kolom `tenantId`:
  - Mode tenant: `tenantId`
  - Mode sandbox: `sandbox:${tenantId}:${userId}`

## 5. Autentikasi & Otorisasi (Fail-Closed)

### 5.1 Teruskan `originalAdminRole` ke `Principal`
Pada [src/lib/abac.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/abac.ts):
- Tambahkan `originalAdminRole?: Role | null` pada `Principal` dan `SessionLike.user`.
- Di `parsePrincipal(session)`: isi `originalAdminRole: u.originalAdminRole ? normalizeRole(u.originalAdminRole) : null`.
- *(Catatan)*: [src/lib/auth.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/auth.ts#L115-L152) sudah mengisi `session.user.originalAdminRole = "platform_admin"` dan `session.user.impersonatedTenantId` saat impersonasi, serta mengembalikan `null` saat keluar impersonasi.

### 5.2 Helper Akses di `src/lib/ai/insightsEngine.ts`

```ts
export type InsightScope = "tenant" | "sandbox";

export function isSuperadminImpersonating(
  principal: { impersonatedTenantId?: string | null; originalAdminRole?: string | null } | null | undefined,
): boolean {
  return Boolean(principal?.impersonatedTenantId && principal?.originalAdminRole === "platform_admin");
}

export interface ResolvedInsightAccess {
  scope: InsightScope;
  ownerUserId: string | null; // non-null hanya untuk sandbox pribadi
  canSwitchScope: boolean;
  canGenerate: boolean;
  canDelete: boolean;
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
  const superImp = isSuperadminImpersonating(principal);
  if (superImp) {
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

  // Bukan superadmin impersonating: paksa scope = "tenant" (fail-closed)
  const isTenantAdmin = principal.role === "owner" || principal.role === "tenant_admin";
  const isNonImpPlatformAdmin = principal.role === "platform_admin";
  return {
    scope: "tenant",
    ownerUserId: null,
    canSwitchScope: false,
    canGenerate: isTenantAdmin && !isNonImpPlatformAdmin && !principal.impersonatedTenantId,
    canDelete: isTenantAdmin && !isNonImpPlatformAdmin && !principal.impersonatedTenantId,
  };
}
```

- `canViewInsights(principal)` tetap mengizinkan `owner`, `tenant_admin`, `supervisor`, dan `platform_admin`.
- Jika user dengan `impersonatedTenantId` aktif tetapi **tanpa** `originalAdminRole === "platform_admin"`, `canGenerate` dan `canDelete` tetap `false` dan `scope` tetap `"tenant"`.

## 6. Isolasi Engine (`src/lib/ai/insightsEngine.ts`)

Tambahkan interface opsi query:
```ts
export interface InsightScopeFilter {
  scope?: InsightScope;
  ownerUserId?: string | null;
}
```

### 6.1 `listInsightSnapshots(tenantId, optionsOrLimit?)`
Pertahankan dukungan angka `limit` atau ubah menjadi `(tenantId: string, limit = 20, filter?: InsightScopeFilter)`:
- Bila `filter?.scope === "sandbox"`:
  - Bila `!filter.ownerUserId`: langsung return `[]`.
  - Query: `WHERE "tenantId" = ?1 AND scope = 'sandbox' AND "createdByUserId" = ?2 ORDER BY "createdAt" DESC LIMIT ?3`.
- Default (`"tenant"`):
  - Query: `WHERE "tenantId" = ?1 AND scope = 'tenant' ORDER BY "createdAt" DESC LIMIT ?2`.
- Tambahkan `scope: InsightScope` pada `AiInsightSnapshotMeta` & `mapSnapshotMeta()`.

### 6.2 `getInsightSnapshot(tenantId, id, filter?: InsightScopeFilter)`
- Bila `filter?.scope === "sandbox"`:
  - Bila `!filter.ownerUserId`: langsung return `null`.
  - Query: `WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'sandbox' AND "createdByUserId" = ?3 LIMIT 1`.
- Default (`"tenant"`):
  - Query: `WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'tenant' LIMIT 1`.

### 6.3 `deleteInsightSnapshot(tenantId, id, filter?: InsightScopeFilter)`
- Bila `filter?.scope === "sandbox"`:
  - Bila `!filter.ownerUserId`: langsung return `false`.
  - Query: `DELETE FROM "AiInsightSnapshot" WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'sandbox' AND "createdByUserId" = ?3`.
- Default (`"tenant"`):
  - Query: `DELETE FROM "AiInsightSnapshot" WHERE id = ?1 AND "tenantId" = ?2 AND scope = 'tenant'`.

### 6.4 `generateTenantInsights(tenantId, userId, input, options?: { scope?: InsightScope })`
- `const scope: InsightScope = options?.scope === "sandbox" ? "sandbox" : "tenant";`
- `const isSandbox = scope === "sandbox";`
- Guard defensif: bila `isSandbox && !userId`, return `{ ok: false, code: "invalid_range", error: "User sandbox tidak valid." }`.
- Lock key: `const lockKey = isSandbox ? \`sandbox:${tenantId}:${userId}\` : tenantId;` (dipakai saat acquire, verifikasi `holderId`, dan release di `finally`).
- Sumber data metrik & sampling **tetap membaca data real milik `tenantId`**.
- Saat `isSandbox`:
  - `creditCost = 0`.
  - Lewati `checkAiCreditBalance()` dan `checkTenantSpendCap()`.
- Saat memanggil LLM:
  - `callLlmJson({ tenantId, feature: "ai_insights", prompt, temperature: 0.2, timeoutMs: INSIGHTS_TIMEOUT_MS, maxAttempts: INSIGHTS_MAX_ATTEMPTS })`.
- Saat mencatat log (`recordAiUsage`):
  - `const usageFeature = isSandbox ? "ai_insights_sandbox" : "ai_insights";`
  - `weight: isSandbox ? 0 : creditCost` (pada sukses; selalu `0` pada error).
- Saat menyimpan `AiInsightSnapshot`:
  - Sertakan kolom `scope` (`'sandbox'` atau `'tenant'`), `creditCost` (`0` pada sandbox), dan `createdByUserId` (`userId`).
  - Sertakan `scope` pada objek snapshot yang dikembalikan.

## 7. Perubahan Logging & Filter `/ai-usage` Tenant

1. **[src/lib/ai/gemini.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/gemini.ts#L56):**
   - Perluas tipe parameter `recordAiUsage` menjadi `feature: AiFeature | "ai_insights_sandbox"`.
   - Tidak perlu menambah `"ai_insights_sandbox"` ke `AI_FEATURES` di `modelAliases.ts` agar tidak memunculkan baris route LLM duplikat di dashboard Superadmin.
2. **[src/lib/statusMeta.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/statusMeta.ts#L159):**
   - Tambahkan label `ai_insights_sandbox: { label: "AI Insights (Sandbox)", tone: "neutral" }` untuk tampilan metrik platform.
3. **[src/lib/ai/knowledgeStore.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/knowledgeStore.ts#L780-L1060):**
   - Pada cabang D1: inisialisasi `d1Conds` dengan `['l."tenantId" = ?1', "l.feature != 'ai_insights_sandbox'"]`.
   - Pada cabang PG: inisialisasi `pgConds` dengan `['l."tenantId" = $1', "l.feature != 'ai_insights_sandbox'"]`.
   - Dengan demikian, total call, total token, breakdown per fitur, dan tabel histori pada `/ai-usage` tenant bersih dari aktivitas sandbox, sementara `spendCap.ts`, `platform.ts`, dan `llm-profit/route.ts` tetap menghitung biaya token/USD asli.
4. **[src/lib/quota.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/quota.ts#L131-L173):**
   - Tidak perlu diubah karena query hanya menghitung `feature IN ('auto_reply', 'chat_summary', 'ai_insights')`.

## 8. Kontrak API

### 8.1 `GET /api/insights?scope=sandbox|tenant`
- Panggil `resolveInsightAccess(principal, url.searchParams.get("scope"))`.
- Ambil snapshot & latest sesuai `{ scope: access.scope, ownerUserId: access.ownerUserId }`.
- `creditCost`: `0` jika `access.scope === "sandbox"`, selain itu `resolveAiInsightsCreditCost(principal.tenantId)`.
- `quota`: `null` jika `access.scope === "sandbox"` atau `!access.canGenerate`, selain itu hasil `checkAiReplyQuota(principal.tenantId)`.
- Field respons `data`:
  - `scope` (`"sandbox" | "tenant"`)
  - `canSwitchScope` (`boolean`)
  - `canGenerate` (`boolean`)
  - `canDelete` (`boolean`)
  - `isImpersonating` (`boolean`)
  - `snapshots`, `latest`, `creditCost`, `quota`

### 8.2 `POST /api/insights/generate`
- Body mendukung `{ scope?: "tenant" | "sandbox", rangeDays?, startDate?, endDate? }`.
- Otorisasi eksplisit:
  - Jika `body.scope === "sandbox"` dan `!isSuperadminImpersonating(principal)` → `403 Forbidden`.
  - Jika `isSuperadminImpersonating(principal)` dan `body.scope === "tenant"` → `403 Forbidden` (*"Dalam mode impersonasi, Anda hanya dapat membuat insight di ruang sandbox pribadi."*).
  - Default `scope` bila tidak dikirim: `"sandbox"` untuk superadmin impersonating, `"tenant"` untuk tenant admin/owner.
  - Selain `owner`/`tenant_admin` (non-impersonating) atau superadmin impersonating → `403 Forbidden`.
- Jalankan `generateTenantInsights(principal.tenantId, principal.id, rangeInput, { scope: effectiveScope })`.
- Respons `201`: `{ ok: true, data: result.snapshot, creditCost: result.creditCost, scope: effectiveScope }`.

### 8.3 `GET /api/insights/[id]?scope=sandbox|tenant`
- Panggil `resolveInsightAccess(principal, url.searchParams.get("scope"))`.
- Jalankan `getInsightSnapshot(principal.tenantId, id, { scope: access.scope, ownerUserId: access.ownerUserId })`.
- Bila tidak ditemukan (termasuk percobaan akses ID sandbox milik user lain atau akses sandbox oleh tenant) → `404`.

### 8.4 `DELETE /api/insights/[id]?scope=sandbox|tenant`
- Bila `isSuperadminImpersonating(principal)`:
  - Jika `requestedScope === "tenant"` → `403 Forbidden`.
  - Hapus hanya dengan `{ scope: "sandbox", ownerUserId: principal.id }`.
- Bila bukan superadmin impersonating:
  - Jika `requestedScope === "sandbox"` → `403 Forbidden`.
  - Wajib `owner`/`tenant_admin` (non-impersonating) dan hapus hanya `{ scope: "tenant" }`.
- Bila `deleted === false` → `404`.

## 9. Perubahan UI

### 9.1 [src/app/(app)/insights/page.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/app/(app)/insights/page.tsx)
- Hitung `access = resolveInsightAccess(principal)` (default `"sandbox"` untuk superadmin impersonating, `"tenant"` untuk selain itu).
- Ambil `initialSnapshots`, `initialLatest`, `initialCreditCost` (`0` saat sandbox), dan `initialQuota` (`null` saat sandbox) sesuai `access`.
- Teruskan props tambahan ke `InsightsDashboard`: `initialScope`, `canSwitchScope`, `canDelete`.

### 9.2 [src/components/insights/InsightsDashboard.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/insights/InsightsDashboard.tsx)
- State `activeScope` (`"sandbox" | "tenant"`, default dari `initialScope`).
- Saat `canSwitchScope === true`:
  - Render `FilterChips` (`Sandbox Saya` | `Milik Tenant`) di baris kontrol header.
  - Saat berpindah tab: batalkan request in-flight (`AbortController`), panggil `GET /api/insights?scope=${nextScope}`, perbarui `snapshots`, `activeSnapshot`, `creditCost`, `canGenerate`, `canDelete`, dan `quota`.
- Badge & banner status:
  - Pada `activeScope === "sandbox"`: tampilkan badge **"Sandbox Pribadi"** + badge biaya **"Gratis (Sandbox)"** + catatan: *"Mode Sandbox Pribadi — hasil analisis hanya terlihat oleh akun superadmin Anda dan tidak memotong kredit tenant."*
  - Pada `activeScope === "tenant"` saat `canSwitchScope === true`: tampilkan badge **"Mode Read-Only"** dengan catatan bahwa snapshot milik tenant tidak dapat diubah atau dihapus dari mode impersonasi.
- Kirim `{ scope: activeScope, rangeDays }` saat `POST /api/insights/generate`.
- Sertakan `?scope=${activeScope}` pada `GET /api/insights/${id}` dan `DELETE /api/insights/${id}`.
- Dialog konfirmasi generate di mode sandbox menjelaskan bahwa proses ini memakai data percakapan asli tenant namun **tidak memotong kuota tenant** dan **hanya terlihat oleh akun Anda**.
- `canAddToKb` tetap `canManageBot && !isImpersonating`.
- Pastikan tidak ada perubahan visual bagi tenant biasa (`canSwitchScope === false`).

## 10. Rencana Pengujian

1. **ABAC (`src/lib/abac.test.ts`):**
   - `parsePrincipal` meneruskan `originalAdminRole` valid dan menormalisasi nilai tak dikenal ke `null`/`"member"`.
2. **Engine (`src/lib/ai/insightsEngine.test.ts`):**
   - `resolveInsightAccess` untuk semua kombinasi role & impersonasi (termasuk fail-closed saat `impersonatedTenantId` ada tanpa `originalAdminRole`).
   - `listInsightSnapshots`, `getInsightSnapshot`, `deleteInsightSnapshot` mengisolasi `'tenant'`, `'sandbox'` user A, dan `'sandbox'` user B.
   - `generateTenantInsights` dengan `scope: "sandbox"`: lock key `sandbox:${tenantId}:${userId}`, bypass `checkAiCreditBalance` & `checkTenantSpendCap`, `callLlmJson` tetap `feature: "ai_insights"`, `recordAiUsage` memakai `feature: "ai_insights_sandbox"` & `weight: 0`, dan menyimpan `scope = 'sandbox'`, `creditCost = 0`.
   - `generateTenantInsights` dengan `scope: "sandbox"` dan `userId = null` ditolak.
3. **API Routes (`src/app/api/insights/insights-routes.test.ts`):**
   - `owner`/`tenant_admin`/`supervisor` mengirim `?scope=sandbox` tetap dipaksa membaca `'tenant'` di `GET`, dan mendapat `403` di `POST /generate` & `DELETE`.
   - Superadmin impersonating bisa `GET`/`POST`/`DELETE` di ruang `'sandbox'` miliknya (`200`/`201`/`200`).
   - Superadmin impersonating mengirim `scope=tenant` di `POST /generate` & `DELETE` mendapat `403`.
   - Superadmin impersonating B mengakses/menghapus ID snapshot sandbox milik superadmin A mendapat `404`.
   - Superadmin non-impersonating tetap read-only pada `scope = 'tenant'`.
4. **Filter `/ai-usage` (`src/lib/ai/knowledgeStore.test.ts` atau test terkait):**
   - Memastikan query D1 & PG pada fungsi tenant AI usage selalu menambahkan `l.feature != 'ai_insights_sandbox'`.
5. **Verifikasi akhir:**
   - Jalankan suite Vitest terkait + `npx tsc --noEmit --pretty false`.
   - Migrasi D1 `2027-01-01-ai-insight-sandbox-scope.sql` wajib dijalankan sebelum deploy kode ke produksi.

## 11. Risiko & Mitigasi

- **Risiko:** Deploy kode sebelum migrasi D1 menyebabkan query `scope` error (`no such column: scope`).  
  **Mitigasi:** Urutan rilis eksplisit: jalankan migrasi D1 `2027-01-01-ai-insight-sandbox-scope.sql` terlebih dahulu, verifikasi `PRAGMA table_info("AiInsightSnapshot")`, baru deploy Worker.
- **Risiko:** Superadmin lupa bahwa biaya token asli tetap ditagih oleh provider LLM meski kredit tenant `0`.  
  **Mitigasi:** `AiUsageLog` tetap merekam `promptTokens`, `candidatesTokens`, `totalTokens`, `costUsd`, `realCostUsd`, `realCostIdr` dengan `feature = 'ai_insights_sandbox'` sehingga tetap muncul di laporan biaya platform.
- **Risiko:** Race condition saat superadmin cepat berpindah toggle `Sandbox Saya` ↔ `Milik Tenant`.  
  **Mitigasi:** Gunakan `AbortController` + guard sequence pada `InsightsDashboard` saat memuat ulang overview/snapshot.
