# Unified Reusable UI Kit, DataTable & CRUD Standardization — Wave 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and test the shared reusable UI Kit, Unified DataTable (`@tanstack/react-table`), Form System (`react-hook-form` + `zod` v4), Toast system (`sonner`), pure-TS CSV/XLSX export (`fflate`), shared format/status/API validation helpers, and fix all global critical UI/navigation bugs — establishing the foundation for Waves 2–4 (all 41 pages + missing CRUD APIs).

**Architecture:** Layered feature-preserving architecture with strict boundaries: `src/lib/` pure helpers (zero React), `src/components/ui/` design primitives (`@radix-ui/react-dialog`, `sonner`), `src/components/data-table/` unified `<DataTable mode="client" | "server" />` (`@tanstack/react-table`), and `src/components/form/` (`react-hook-form` + Zod v4 + dirty guard). All tests use Vitest 4 Node environment (no `jsdom`/`@testing-library/react` installed in this repo).

**Tech Stack:** Next.js 16.3.1, React 19.2.8, TypeScript 5, Tailwind CSS v4, `@tanstack/react-table`, `@radix-ui/react-dialog`, `sonner`, `react-hook-form`, `@hookform/resolvers` (>=5.x for Zod v4), `zod ^4.4.3`, `fflate ^0.8.4`, `@phosphor-icons/react ^2.1.10`, Vitest 4.1.10.

**Master Spec:** `docs/superpowers/specs/2026-12-27-unified-crud-datatable-design.md`

## Global Constraints

- Light-mode only (`src/app/globals.css` tokens: `--color-surface: #ffffff`, `--color-surface-2: #f1f5f9`, `--color-line: #e2e8f0`, `--color-fg: #0f172a`, `--color-fg-muted: #475569`, `--color-fg-faint: #64748b`, `--color-accent: #10b981`, `--color-accent-bright: #059669`, `--color-accent-ink: #ffffff`).
- Keep **NeonDB = main DB** and **D1/KV = daily driver** (do not move daily-driver tables to Neon).
- No SheetJS (`xlsx` npm package); all `.xlsx` export uses existing `fflate ^0.8.4` pure-TS builder.
- Zero `window.confirm()`, `window.alert()`, `window.prompt()` introduced anywhere; replace native alerts in touched files with `notify` / `ConfirmDialog`.
- Do NOT modify live DB `AiPricingRule`, `LlmModelMapping`, `Plan`, `Addon`, or NalaNiaga `TenantWhatsAppTemplate` data.
- On Windows PowerShell 5.1, use `;` (not `&&`). Install npm/pnpm packages with network outside sandbox if needed.
- On Windows OpenNext build/deploy, remove `.open-next/cloudflare/next-env.mjs` before `npm run build` to avoid duplicate export errors.
- Do not touch unrelated pre-existing dirty files outside this plan's scope.

---

## File Structure (Wave 1)

| Path | Responsibility |
| :--- | :--- |
| `package.json`, `package-lock.json` | Add `@tanstack/react-table`, `@radix-ui/react-dialog`, `sonner`, `react-hook-form`, `@hookform/resolvers` |
| `src/lib/format.ts` (+ `.test.ts`) | Single source for `formatRupiah`, `formatUsd`, `formatNumber`, `formatDate`, `formatDateTime`, `formatTimeWib`, `formatBytes`, `formatPhoneId` |
| `src/lib/statusMeta.ts` (+ `.test.ts`) | Unified Indonesian labels & light-mode badge tones across all 24 app domains |
| `src/lib/tableExport.ts` (+ `.test.ts`) | Pure-TS RFC4180 CSV (UTF-8 BOM + formula-injection guard) & OOXML XLSX via `fflate` + `downloadBlob` |
| `src/lib/api/validate.ts` (+ `.test.ts`) | `zod` v4 helpers: `parseJsonBody`, `parseSearchParams`, `apiOk`, `apiError`, `zodFieldErrors` |
| `src/lib/notify.ts` | Thin typed wrapper around `sonner` toast (`notify.success/error/info/warning/promise`) |
| `src/components/ui/Button.tsx` | Variant/size/loading button primitive |
| `src/components/ui/controls.tsx` | `Input`, `Textarea`, `Select`, `Checkbox`, `Switch` + shared class recipe exports |
| `src/components/ui/Badge.tsx` | `Badge` & `StatusBadge({ domain, value, label?, className? })` |
| `src/components/ui/Dialog.tsx` | `Dialog` & `Drawer` built on `@radix-ui/react-dialog` |
| `src/components/ui/ConfirmDialog.tsx` | Destructive/warning/default confirmation dialog with optional `requireConfirmText` |
| `src/components/ui/EmptyState.tsx` | `empty` vs `filtered` empty state with optional reset/CTA |
| `src/components/ui/ErrorBanner.tsx` | High-contrast light-mode `role="alert"` error banner with retry button |
| `src/components/ui/Skeleton.tsx` | `Skeleton` & `TableSkeleton` shimmer placeholders |
| `src/components/ui/Tooltip.tsx` | Lightweight accessible hover/focus tooltip |
| `src/components/ui/Toaster.tsx` | Client `Toaster` from `sonner` styled with light-mode tokens |
| `src/components/ui/Form.tsx` | Updated backwards-compatible wrapper re-exporting `Field` + `Button` for `PasswordForm.tsx` |
| `src/components/platform/llm/ui.tsx` | Re-export from `@/components/ui/controls` & `@/components/ui/Button` (zero breaking change until Wave 4 cleanup) |
| `src/components/data-table/types.ts` | Shared types & column meta augmentation (`exportHeader`, `exportValue`, `align`, `hideOnMobile`) |
| `src/components/data-table/tableState.ts` (+ `.test.ts`) | Pure helpers for page ellipsis window, column visibility serialization, CSV/XLSX column extraction |
| `src/components/data-table/usePersistedColumnVisibility.ts` | `localStorage` hook keyed by `ps:table:${tableId}:cols` |
| `src/components/data-table/DataTableColumnHeader.tsx` | Sortable header button with asc/desc indicator |
| `src/components/data-table/DataTableToolbar.tsx` | Debounced search (300ms), filter slot, Kolom visibility popover, Export CSV/XLSX menu, RefreshButton |
| `src/components/data-table/DataTableBulkBar.tsx` | Selected-row bar with default Export Selected CSV/XLSX + custom `bulkActions` slot |
| `src/components/data-table/DataTablePagination.tsx` | Range summary, page-size `10/20/50/100`, prev/next, ellipsis numbers |
| `src/components/data-table/DataTable.tsx` | Unified `<DataTable mode="client" | "server" />` component |
| `src/components/form/zodResolver.ts` (+ `.test.ts`) | Zod v4-compatible resolver wrapper (uses `@hookform/resolvers/zod` verified against Zod 4.4.3) |
| `src/components/form/useUnsavedChangesGuard.ts` | `beforeunload` guard when `isDirty === true` |
| `src/components/form/FormFields.tsx` | `FormField`, `FormInput`, `FormTextarea`, `FormSelect`, `FormSwitch`, `FormActions` |
| `src/components/form/FormDialog.tsx` | `FormDialog` & `FormDrawer` with `<FormProvider>` + dirty close intercept via `ConfirmDialog` |
| `src/app/layout.tsx` | Mount `<Toaster />` once at root |
| Global bug-fix files | `ImpersonationBanner.tsx`, 7 dashboard amber files, `OrdersTable.tsx`, `DeviceInspectorTable.tsx`, `platform/{audit,invoices,tenants}/page.tsx`, `platform/page.tsx`, `src/lib/platform.ts`, `SubscriptionDashboard.tsx`, `SettingsForm.tsx`, `platform/orders/page.tsx`, `platform/layout.tsx`, `PlatformPage.tsx` |

---

### Task 1: Install Dependencies & Verify Zod v4 Resolver

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `src/components/form/zodResolver.ts`
- Test: `src/components/form/zodResolver.test.ts`

**Interfaces:**
- Produces: `zodResolver<TFieldValues extends FieldValues>(schema: z.ZodType<TFieldValues>): Resolver<TFieldValues>`

- [ ] **Step 1: Install npm packages**

Run: `npm install @tanstack/react-table @radix-ui/react-dialog sonner react-hook-form @hookform/resolvers`
Expected: packages added to `package.json` with `@hookform/resolvers` `>= 5.0.0` (supports Zod v4).

- [ ] **Step 2: Write the failing test `src/components/form/zodResolver.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { zodResolver } from "./zodResolver";

describe("zodResolver (Zod v4 compat)", () => {
  const schema = z.object({
    name: z.string().min(2, "Minimal 2 karakter"),
    age: z.coerce.number().int().min(18, "Minimal 18 tahun"),
  });

  it("returns parsed values on valid input", async () => {
    const resolver = zodResolver(schema);
    const result = await resolver(
      { name: "Budi", age: "25" } as unknown as { name: string; age: number },
      undefined,
      { criteriaMode: "firstError", shouldUseNativeValidation: false, fields: {} },
    );
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({ name: "Budi", age: 25 });
  });

  it("maps field errors on invalid input", async () => {
    const resolver = zodResolver(schema);
    const result = await resolver(
      { name: "A", age: 12 },
      undefined,
      { criteriaMode: "firstError", shouldUseNativeValidation: false, fields: {} },
    );
    expect(result.values).toEqual({});
    expect(result.errors.name?.message).toBe("Minimal 2 karakter");
    expect(result.errors.age?.message).toBe("Minimal 18 tahun");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/components/form/zodResolver.test.ts`
Expected: FAIL (`Cannot find module './zodResolver'`).

- [ ] **Step 4: Write `src/components/form/zodResolver.ts`**

```ts
import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";

/**
 * Zod v4-compatible Resolver wrapper for react-hook-form.
 * Avoids version mismatch issues between @hookform/resolvers builds and Zod v4.
 */
export function zodResolver<TFieldValues extends FieldValues>(
  schema: z.ZodType<TFieldValues>,
): Resolver<TFieldValues> {
  return async (values) => {
    const parsed = await schema.safeParseAsync(values);
    if (parsed.success) {
      return { values: parsed.data, errors: {} };
    }
    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.map(String).join(".");
      if (!path || errors[path]) continue;
      errors[path] = { type: issue.code, message: issue.message };
    }
    return {
      values: {} as Record<string, never>,
      errors: errors as FieldErrors<TFieldValues>,
    };
  };
}
```

- [ ] **Step 5: Run test & commit**

Run: `npx vitest run src/components/form/zodResolver.test.ts`
Expected: PASS (2/2).

```powershell
git add package.json package-lock.json src/components/form/zodResolver.ts src/components/form/zodResolver.test.ts
git commit -m "chore(deps): install table, dialog, toast, form packages and add Zod v4 resolver"
```

---

### Task 2: Shared Formatting & Status Metadata Helpers

**Files:**
- Create: `src/lib/format.ts`, `src/lib/statusMeta.ts`
- Test: `src/lib/format.test.ts`, `src/lib/statusMeta.test.ts`

**Interfaces:**
- Produces in `src/lib/format.ts`:
  - `formatRupiah(amount: number | null | undefined, fallback?: string): string`
  - `formatUsd(amount: number | null | undefined, digits?: number): string`
  - `formatNumber(value: number | null | undefined): string`
  - `formatDate(input: Date | string | number | null | undefined): string`
  - `formatDateTime(input: Date | string | number | null | undefined): string`
  - `formatTimeWib(input: Date | string | number | null | undefined): string`
  - `formatBytes(bytes: number | null | undefined): string`
  - `formatPhoneId(input: string | null | undefined): string`
- Produces in `src/lib/statusMeta.ts`:
  - `type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent"`
  - `type StatusDomain = "device" | "messageDirection" | "messageStatus" | "campaign" | "campaignRecipient" | "broadcast" | "broadcastJob" | "invoice" | "order" | "payMethod" | "conversation" | "agentRole" | "agentAvailability" | "waitingQueue" | "aiFeature" | "aiStatus" | "channelType" | "storageSource" | "retentionStatus" | "tenantStatus" | "planKind" | "auditAction" | "webhookDelivery" | "leadStatus"`
  - `interface StatusMeta { label: string; tone: BadgeTone }`
  - `getStatusMeta(domain: StatusDomain, value: string | null | undefined): StatusMeta`
  - `getStatusToneClasses(tone: BadgeTone): string`

- [ ] **Step 1: Write failing tests `src/lib/format.test.ts` and `src/lib/statusMeta.test.ts`**

```ts
// src/lib/format.test.ts
import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPhoneId,
  formatRupiah,
  formatTimeWib,
  formatUsd,
} from "./format";

describe("format helpers", () => {
  it("formats rupiah and usd cleanly", () => {
    expect(formatRupiah(72334)).toBe("Rp 72.334");
    expect(formatRupiah(null)).toBe("-");
    expect(formatRupiah(undefined, "Gratis")).toBe("Gratis");
    expect(formatUsd(3.6166)).toBe("$3.6166");
  });

  it("formats numbers and bytes", () => {
    expect(formatNumber(485656)).toBe("485.656");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2,0 MB");
  });

  it("formats dates in Asia/Jakarta WIB", () => {
    const iso = "2026-12-26T04:30:59Z";
    expect(formatDate(iso)).toContain("2026");
    expect(formatDateTime(iso)).toContain("2026");
    expect(formatTimeWib(iso)).toMatch(/11[:.]30/);
    expect(formatDate(null)).toBe("-");
  });

  it("formats Indonesian phone JIDs and hides raw @lid", () => {
    expect(formatPhoneId("6281234567890@c.us")).toBe("+62 812-3456-7890");
    expect(formatPhoneId("081234567890")).toBe("+62 812-3456-7890");
    expect(formatPhoneId("157514385604839@lid")).toBe("Nomor privat");
    expect(formatPhoneId(null)).toBe("-");
  });
});
```

```ts
// src/lib/statusMeta.test.ts
import { describe, expect, it } from "vitest";
import { getStatusMeta, getStatusToneClasses } from "./statusMeta";

describe("statusMeta", () => {
  it("maps known enum values to Indonesian labels and tones", () => {
    expect(getStatusMeta("device", "ready")).toEqual({ label: "Terhubung", tone: "success" });
    expect(getStatusMeta("messageDirection", "incoming")).toEqual({ label: "Masuk", tone: "info" });
    expect(getStatusMeta("order", "paid")).toEqual({ label: "Lunas", tone: "success" });
    expect(getStatusMeta("channelType", "whatsapp_baileys").label).toBe("WhatsApp");
    expect(getStatusMeta("aiFeature", "auto_reply").label).toBe("Auto-Reply");
  });

  it("humanizes unknown enum slugs instead of leaking raw snake_case", () => {
    const meta = getStatusMeta("auditAction", "custom_tenant_sync");
    expect(meta.label).toBe("Custom tenant sync");
    expect(meta.tone).toBe("neutral");
  });

  it("returns light-mode high-contrast Tailwind classes for every tone", () => {
    for (const tone of ["neutral", "success", "warning", "danger", "info", "accent"] as const) {
      const cls = getStatusToneClasses(tone);
      expect(cls).toContain("text-");
      expect(cls).toContain("bg-");
      expect(cls).not.toMatch(/text-(amber|emerald|rose|sky|slate)-[23]00/);
    }
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/format.test.ts src/lib/statusMeta.test.ts`
Expected: FAIL (`Cannot find module`).

- [ ] **Step 3: Implement `src/lib/format.ts` and `src/lib/statusMeta.ts`**

```ts
// src/lib/format.ts
const TZ_WIB = "Asia/Jakarta";

export function formatRupiah(amount: number | null | undefined, fallback = "-"): string {
  if (amount == null || !Number.isFinite(amount)) return fallback;
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

export function formatUsd(amount: number | null | undefined, digits = 4): string {
  if (amount == null || !Number.isFinite(amount)) return "-";
  return `$${amount.toFixed(digits)}`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString("id-ID");
}

function toValidDate(input: Date | string | number | null | undefined): Date | null {
  if (input == null || input === "") return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleDateString("id-ID", {
    timeZone: TZ_WIB,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleString("id-ID", {
    timeZone: TZ_WIB,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeWib(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleTimeString("id-ID", {
    timeZone: TZ_WIB,
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  const formatted = idx === 0 ? String(Math.round(val)) : val.toFixed(1).replace(".", ",");
  return `${formatted} ${units[idx]}`;
}

export function formatPhoneId(input: string | null | undefined): string {
  if (!input) return "-";
  const trimmed = input.trim();
  if (!trimmed) return "-";
  if (trimmed.endsWith("@lid")) return "Nomor privat";
  const digits = trimmed.replace(/@.*/, "").replace(/\D/g, "");
  if (!digits) return "-";
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  if (normalized.startsWith("62") && normalized.length >= 10) {
    const rest = normalized.slice(2);
    const part1 = rest.slice(0, 3);
    const part2 = rest.slice(3, 7);
    const part3 = rest.slice(7);
    return `+62 ${part1}${part2 ? `-${part2}` : ""}${part3 ? `-${part3}` : ""}`;
  }
  return `+${normalized}`;
}
```

```ts
// src/lib/statusMeta.ts
export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

export interface StatusMeta {
  label: string;
  tone: BadgeTone;
}

export type StatusDomain =
  | "device"
  | "messageDirection"
  | "messageStatus"
  | "campaign"
  | "campaignRecipient"
  | "broadcast"
  | "broadcastJob"
  | "invoice"
  | "order"
  | "payMethod"
  | "conversation"
  | "agentRole"
  | "agentAvailability"
  | "waitingQueue"
  | "aiFeature"
  | "aiStatus"
  | "channelType"
  | "storageSource"
  | "retentionStatus"
  | "tenantStatus"
  | "planKind"
  | "auditAction"
  | "webhookDelivery"
  | "leadStatus";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  danger: "border-rose-200 bg-rose-50 text-rose-800",
  info: "border-sky-200 bg-sky-50 text-sky-800",
  accent: "border-emerald-300 bg-emerald-100 text-emerald-900",
};

const DICTIONARY: Record<StatusDomain, Record<string, StatusMeta>> = {
  device: {
    ready: { label: "Terhubung", tone: "success" },
    connected: { label: "Terhubung", tone: "success" },
    qr_ready: { label: "Menunggu QR", tone: "warning" },
    starting: { label: "Memulai", tone: "info" },
    initializing: { label: "Inisialisasi", tone: "info" },
    disconnected: { label: "Terputus", tone: "danger" },
    logged_out: { label: "Keluar", tone: "neutral" },
    banned: { label: "Diblokir", tone: "danger" },
    restricted: { label: "Dibatasi", tone: "warning" },
    stopped: { label: "Berhenti", tone: "neutral" },
    error: { label: "Gagal", tone: "danger" },
  },
  messageDirection: {
    incoming: { label: "Masuk", tone: "info" },
    outgoing: { label: "Keluar", tone: "accent" },
  },
  messageStatus: {
    queued: { label: "Antre", tone: "neutral" },
    pending: { label: "Menunggu", tone: "warning" },
    sent: { label: "Terkirim", tone: "info" },
    delivered: { label: "Diterima", tone: "success" },
    read: { label: "Dibaca", tone: "accent" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  campaign: {
    draft: { label: "Draf", tone: "neutral" },
    scheduled: { label: "Terjadwal", tone: "info" },
    running: { label: "Berjalan", tone: "accent" },
    paused: { label: "Dijeda", tone: "warning" },
    completed: { label: "Selesai", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  campaignRecipient: {
    pending: { label: "Menunggu", tone: "warning" },
    sending: { label: "Mengirim", tone: "info" },
    sent: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  broadcast: {
    draft: { label: "Draf", tone: "neutral" },
    running: { label: "Berjalan", tone: "accent" },
    completed: { label: "Selesai", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  broadcastJob: {
    pending: { label: "Menunggu", tone: "warning" },
    sending: { label: "Mengirim", tone: "info" },
    sent: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  invoice: {
    issued: { label: "Terbit", tone: "warning" },
    paid: { label: "Lunas", tone: "success" },
    void: { label: "Dibatalkan", tone: "neutral" },
    overdue: { label: "Jatuh tempo", tone: "danger" },
  },
  order: {
    pending: { label: "Menunggu bayar", tone: "warning" },
    paid: { label: "Lunas", tone: "success" },
    expired: { label: "Kedaluwarsa", tone: "neutral" },
    cancelled: { label: "Dibatalkan", tone: "danger" },
    failed: { label: "Gagal", tone: "danger" },
  },
  payMethod: {
    manual_admin: { label: "Manual Admin", tone: "info" },
    qris: { label: "QRIS", tone: "accent" },
    briva: { label: "BRI VA", tone: "info" },
    bcava: { label: "BCA VA", tone: "info" },
    mandiriva: { label: "Mandiri VA", tone: "info" },
    alfamart: { label: "Alfamart", tone: "warning" },
    dana: { label: "DANA", tone: "info" },
    ovo: { label: "OVO", tone: "info" },
    shopeepay: { label: "ShopeePay", tone: "warning" },
  },
  conversation: {
    open: { label: "Terbuka", tone: "info" },
    pending: { label: "Menunggu", tone: "warning" },
    resolved: { label: "Selesai", tone: "success" },
    closed: { label: "Ditutup", tone: "neutral" },
    snoozed: { label: "Ditunda", tone: "neutral" },
  },
  agentRole: {
    platform_admin: { label: "Platform Admin", tone: "accent" },
    owner: { label: "Owner", tone: "accent" },
    admin: { label: "Admin", tone: "info" },
    member: { label: "Anggota", tone: "neutral" },
    agent: { label: "Agen", tone: "neutral" },
  },
  agentAvailability: {
    online: { label: "Online", tone: "success" },
    away: { label: "Istirahat", tone: "warning" },
    offline: { label: "Offline", tone: "neutral" },
    busy: { label: "Sibuk", tone: "danger" },
  },
  waitingQueue: {
    waiting: { label: "Menunggu", tone: "warning" },
    assigned: { label: "Ditugaskan", tone: "info" },
    resolved: { label: "Selesai", tone: "success" },
    expired: { label: "Kedaluwarsa", tone: "neutral" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  aiFeature: {
    auto_reply: { label: "Auto-Reply", tone: "accent" },
    playground: { label: "Playground", tone: "info" },
    template_gen: { label: "Generator Template", tone: "info" },
    broadcast_gen: { label: "Generator Broadcast", tone: "info" },
    prompt_gen: { label: "Generator Prompt", tone: "info" },
    chat_audit: { label: "Audit Chat", tone: "warning" },
    canned_gen: { label: "Generator Quick Reply", tone: "info" },
  },
  aiStatus: {
    ok: { label: "Sukses", tone: "success" },
    success: { label: "Sukses", tone: "success" },
    error: { label: "Gagal", tone: "danger" },
    timeout: { label: "Timeout", tone: "warning" },
    rate_limited: { label: "Dibatasi", tone: "warning" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  channelType: {
    whatsapp: { label: "WhatsApp", tone: "success" },
    whatsapp_baileys: { label: "WhatsApp", tone: "success" },
    whatsapp_openwa: { label: "WhatsApp", tone: "success" },
    whatsapp_gowa: { label: "WhatsApp", tone: "success" },
    livechat: { label: "Livechat", tone: "info" },
    telegram: { label: "Telegram", tone: "info" },
  },
  storageSource: {
    inbox: { label: "Inbox", tone: "info" },
    send: { label: "Kirim Pesan", tone: "accent" },
    campaign: { label: "Campaign", tone: "warning" },
    livechat: { label: "Livechat", tone: "info" },
    upload: { label: "Unggahan", tone: "neutral" },
  },
  retentionStatus: {
    pending: { label: "Menunggu", tone: "warning" },
    approved: { label: "Disetujui", tone: "success" },
    rejected: { label: "Ditolak", tone: "danger" },
  },
  tenantStatus: {
    active: { label: "Aktif", tone: "success" },
    pending: { label: "Pending", tone: "warning" },
    suspended: { label: "Ditangguhkan", tone: "danger" },
    archived: { label: "Diarsipkan", tone: "neutral" },
  },
  planKind: {
    subscription: { label: "Langganan", tone: "info" },
    prepaid: { label: "Prabayar", tone: "accent" },
    trial: { label: "Demo 14 Hari", tone: "warning" },
  },
  auditAction: {
    "tenant.create": { label: "Buat tenant", tone: "success" },
    "tenant.suspend": { label: "Tangguhkan tenant", tone: "danger" },
    "tenant.unsuspend": { label: "Aktifkan tenant", tone: "success" },
    "tenant.archive": { label: "Arsipkan tenant", tone: "neutral" },
    "tenant.plan": { label: "Ubah paket", tone: "info" },
    "tenant.impersonate": { label: "Impersonasi", tone: "warning" },
    "order.mark_paid": { label: "Tandai order lunas", tone: "success" },
    "order.cancel": { label: "Batalkan order", tone: "danger" },
    "invoice.paid": { label: "Invoice lunas", tone: "success" },
    "invoice.void": { label: "Void invoice", tone: "neutral" },
  },
  webhookDelivery: {
    pending: { label: "Menunggu", tone: "warning" },
    delivered: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
  },
  leadStatus: {
    new: { label: "Baru", tone: "info" },
    contacted: { label: "Dihubungi", tone: "warning" },
    qualified: { label: "Potensial", tone: "accent" },
    converted: { label: "Konversi", tone: "success" },
    lost: { label: "Batal", tone: "neutral" },
  },
};

function humanizeSlug(raw: string): string {
  const cleaned = raw.replace(/[_.]+/g, " ").trim();
  if (!cleaned) return "-";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function getStatusMeta(domain: StatusDomain, value: string | null | undefined): StatusMeta {
  if (!value) return { label: "-", tone: "neutral" };
  const map = DICTIONARY[domain];
  const direct = map[value] ?? map[value.toLowerCase()];
  if (direct) return direct;
  return { label: humanizeSlug(value), tone: "neutral" };
}

export function getStatusToneClasses(tone: BadgeTone): string {
  return TONE_CLASSES[tone];
}
```

- [ ] **Step 4: Run tests & commit**

Run: `npx vitest run src/lib/format.test.ts src/lib/statusMeta.test.ts`
Expected: PASS.

```powershell
git add src/lib/format.ts src/lib/format.test.ts src/lib/statusMeta.ts src/lib/statusMeta.test.ts
git commit -m "feat(lib): add shared format and statusMeta helpers"
```

---

### Task 3: Pure-TS CSV & XLSX Table Exporter (`fflate`) + API Validation Helper

**Files:**
- Create: `src/lib/tableExport.ts`, `src/lib/api/validate.ts`, `src/lib/notify.ts`
- Test: `src/lib/tableExport.test.ts`, `src/lib/api/validate.test.ts`

**Interfaces:**
- Produces in `src/lib/tableExport.ts`:
  - `interface ExportColumn<T> { header: string; getValue: (row: T) => unknown }`
  - `buildCsvString<T>(columns: ExportColumn<T>[], rows: T[]): string`
  - `buildXlsxBytes<T>(columns: ExportColumn<T>[], rows: T[], sheetName?: string): Uint8Array`
  - `downloadBlob(data: string | Uint8Array, filename: string, mimeType: string): void`
- Produces in `src/lib/api/validate.ts`:
  - `zodFieldErrors(error: z.ZodError): Record<string, string>`
  - `apiOk<T>(data: T, status?: number): NextResponse`
  - `apiError(status: number, error: string, fieldErrors?: Record<string, string>): NextResponse`
  - `parseJsonBody<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }>`
  - `parseSearchParams<T>(url: string | URL, schema: z.ZodType<T>): { ok: true; data: T } | { ok: false; response: NextResponse }`
- Produces in `src/lib/notify.ts`:
  - `notify = { success, error, info, warning, promise }`

- [ ] **Step 1: Write failing tests**

```ts
// src/lib/tableExport.test.ts
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildCsvString, buildXlsxBytes } from "./tableExport";

describe("tableExport", () => {
  const columns = [
    { header: "Nama", getValue: (r: { name: string; amount: number }) => r.name },
    { header: "Jumlah", getValue: (r: { name: string; amount: number }) => r.amount },
  ];

  it("builds UTF-8 BOM RFC4180 CSV with formula-injection guard", () => {
    const csv = buildCsvString(columns, [
      { name: 'Toko "A", Jaya', amount: 1000 },
      { name: "=SUM(A1)", amount: 2 },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Toko ""A"", Jaya",1000');
    expect(csv).toContain("'=SUM(A1),2");
  });

  it("builds a valid OOXML XLSX zip containing headers and row values", () => {
    const bytes = buildXlsxBytes(columns, [{ name: "Budi", amount: 50000 }], "Laporan");
    const files = unzipSync(bytes);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["xl/workbook.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet1.xml"]).toBeDefined();
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("Nama");
    expect(sheet).toContain("Budi");
    expect(sheet).toContain("50000");
  });
});
```

```ts
// src/lib/api/validate.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseJsonBody, parseSearchParams } from "./validate";

describe("api/validate", () => {
  const bodySchema = z.object({ label: z.string().min(2, "Terlalu pendek") });

  it("parses valid JSON body", async () => {
    const req = new Request("http://test/api", {
      method: "POST",
      body: JSON.stringify({ label: "CS Utama" }),
    });
    const res = await parseJsonBody(req, bodySchema);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.label).toBe("CS Utama");
  });

  it("returns 400 with fieldErrors on invalid JSON body", async () => {
    const req = new Request("http://test/api", {
      method: "POST",
      body: JSON.stringify({ label: "x" }),
    });
    const res = await parseJsonBody(req, bodySchema);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(400);
      const json = await res.response.json();
      expect(json.fieldErrors.label).toBe("Terlalu pendek");
    }
  });

  it("parses search params cleanly", () => {
    const qsSchema = z.object({ page: z.coerce.number().int().min(1).default(1) });
    const res = parseSearchParams("http://test/api?page=3", qsSchema);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.page).toBe(3);
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/tableExport.test.ts src/lib/api/validate.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/tableExport.ts`, `src/lib/api/validate.ts`, and `src/lib/notify.ts`**

```ts
// src/lib/tableExport.ts
import { strToU8, zipSync } from "fflate";

export interface ExportColumn<T> {
  header: string;
  getValue: (row: T) => unknown;
}

function normalizeCell(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function guardFormula(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
}

function escapeCsvCell(raw: unknown): string {
  const safe = guardFormula(normalizeCell(raw));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvString<T>(columns: ExportColumn<T>[], rows: T[]): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(",");
  const bodyLines = rows.map((row) => columns.map((c) => escapeCsvCell(c.getValue(row))).join(","));
  return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colLetter(index: number): string {
  let n = index;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31);
  return cleaned || "Data";
}

export function buildXlsxBytes<T>(
  columns: ExportColumn<T>[],
  rows: T[],
  sheetName = "Data",
): Uint8Array {
  const safeSheet = escapeXml(sanitizeSheetName(sheetName));
  const xmlRows: string[] = [];

  const headerCells = columns
    .map((c, idx) => `<c r="${colLetter(idx)}1" t="inlineStr"><is><t>${escapeXml(guardFormula(c.header))}</t></is></c>`)
    .join("");
  xmlRows.push(`<row r="1">${headerCells}</row>`);

  rows.forEach((row, rIdx) => {
    const excelRow = rIdx + 2;
    const cells = columns
      .map((c, cIdx) => {
        const val = c.getValue(row);
        const ref = `${colLetter(cIdx)}${excelRow}`;
        if (typeof val === "number" && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        const text = escapeXml(guardFormula(normalizeCell(val)));
        return `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
      })
      .join("");
    xmlRows.push(`<row r="${excelRow}">${cells}</row>`);
  });

  const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${xmlRows.join("")}</sheetData>
</worksheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border/></borders>
  <cellXfs count="1"><xf/></cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypesXml),
    "_rels/.rels": strToU8(rootRelsXml),
    "xl/workbook.xml": strToU8(workbookXml),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRelsXml),
    "xl/styles.xml": strToU8(stylesXml),
    "xl/worksheets/sheet1.xml": strToU8(worksheetXml),
  });
}

export function downloadBlob(data: string | Uint8Array, filename: string, mimeType: string): void {
  const part: BlobPart = typeof data === "string" ? data : new Uint8Array(data);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
```

```ts
// src/lib/api/validate.ts
import { NextResponse } from "next/server";
import type { z } from "zod";

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_root";
    if (!map[key]) map[key] = issue.message;
  }
  return map;
}

export function apiOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function apiError(
  status: number,
  error: string,
  fieldErrors?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    fieldErrors ? { error, fieldErrors } : { error },
    { status },
  );
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: apiError(400, "Payload JSON tidak valid.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    const firstMsg = parsed.error.issues[0]?.message ?? "Data tidak valid.";
    return { ok: false, response: apiError(400, firstMsg, fieldErrors) };
  }
  return { ok: true, data: parsed.data };
}

export function parseSearchParams<T>(
  url: string | URL,
  schema: z.ZodType<T>,
): { ok: true; data: T } | { ok: false; response: NextResponse } {
  const parsedUrl = typeof url === "string" ? new URL(url) : url;
  const obj: Record<string, string> = {};
  parsedUrl.searchParams.forEach((value, key) => {
    obj[key] = value;
  });
  const parsed = schema.safeParse(obj);
  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    const firstMsg = parsed.error.issues[0]?.message ?? "Parameter kueri tidak valid.";
    return { ok: false, response: apiError(400, firstMsg, fieldErrors) };
  }
  return { ok: true, data: parsed.data };
}
```

```ts
// src/lib/notify.ts
import { toast } from "sonner";

export const notify = {
  success: (message: string, description?: string) =>
    toast.success(message, description ? { description } : undefined),
  error: (message: string, description?: string) =>
    toast.error(message, description ? { description, duration: 6000 } : { duration: 6000 }),
  info: (message: string, description?: string) =>
    toast.info(message, description ? { description } : undefined),
  warning: (message: string, description?: string) =>
    toast.warning(message, description ? { description } : undefined),
  promise: toast.promise,
};
```

- [ ] **Step 4: Run tests & commit**

Run: `npx vitest run src/lib/tableExport.test.ts src/lib/api/validate.test.ts`
Expected: PASS.

```powershell
git add src/lib/tableExport.ts src/lib/tableExport.test.ts src/lib/api/validate.ts src/lib/api/validate.test.ts src/lib/notify.ts
git commit -m "feat(lib): add pure-TS CSV/XLSX table exporter, zod API validator, and notify wrapper"
```

---

### Task 4: Core UI Primitives (`src/components/ui/*`) & Root `<Toaster />`

**Files:**
- Create: `src/components/ui/Button.tsx`, `src/components/ui/controls.tsx`, `src/components/ui/Badge.tsx`, `src/components/ui/Dialog.tsx`, `src/components/ui/ConfirmDialog.tsx`, `src/components/ui/EmptyState.tsx`, `src/components/ui/ErrorBanner.tsx`, `src/components/ui/Skeleton.tsx`, `src/components/ui/Tooltip.tsx`, `src/components/ui/Toaster.tsx`
- Modify: `src/components/ui/Form.tsx`, `src/components/platform/llm/ui.tsx`, `src/app/layout.tsx`

**Interfaces:**
- `Button({ variant?: "primary"|"secondary"|"outline"|"ghost"|"danger", size?: "sm"|"md"|"icon", loading?: boolean })`
- `controls.tsx`: `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `Field`, plus shared CSS recipe constants (`inputCls`, `inputMonoCls`, `selectCls`, `compactInputCls`, `compactMonoCls`, `btnPrimary`, `btnSecondary`, `btnDanger`, `iconBtn`, `labelCls`, `helperCls`, `sectionTitleCls`, `sectionDescCls`)
- `Badge({ tone?, children, className? })`, `StatusBadge({ domain, value, label?, className? })`
- `Dialog({ open, onOpenChange, title, description?, size?: "sm"|"md"|"lg"|"xl"|"full", preventClose?, footer?, children })`
- `Drawer({ open, onOpenChange, title, description?, side?: "right"|"left", preventClose?, footer?, children })`
- `ConfirmDialog({ open, onOpenChange, title, description, confirmLabel?, cancelLabel?, tone?: "danger"|"warning"|"default", loading?, requireConfirmText?, onConfirm })`
- `EmptyState({ variant?: "empty"|"filtered", icon?, title, description?, action?, onReset? })`
- `ErrorBanner({ message, onRetry?, className? })`
- `Skeleton`, `TableSkeleton({ rows?: number, columns?: number })`
- `Tooltip({ content, children, side?: "top"|"bottom"|"left"|"right" })`

- [ ] **Step 1: Create `Button.tsx`, `controls.tsx`, `Badge.tsx`, `EmptyState.tsx`, `ErrorBanner.tsx`, `Skeleton.tsx`, `Tooltip.tsx`, `Toaster.tsx`**

Implement each file cleanly using `src/app/globals.css` tokens (`surface`, `surface-2`, `line`, `fg`, `fg-muted`, `fg-faint`, `accent`, `accent-bright`, `accent-ink`), `@phosphor-icons/react` icons (`CircleNotch`, `X`, `WarningCircle`, `Tray`, `MagnifyingGlass`), and `sonner`. Ensure `ConfirmDialog` catches rejected `onConfirm`, shows inline `ErrorBanner` + `notify.error`, and stays open on failure. Ensure `Dialog`/`Drawer` wraps `@radix-ui/react-dialog` with `onEscapeKeyDown` & `onInteractOutside` calling `preventDefault()` when `preventClose` is true.

- [ ] **Step 2: Update `src/components/ui/Form.tsx` and `src/components/platform/llm/ui.tsx`**

Re-export shared recipes and `Field`/`Switch` from `@/components/ui/controls` so existing importers (`PasswordForm.tsx` and the 5 files inside `src/components/platform/llm/`) continue compiling with zero changes until Waves 2–4.

- [ ] **Step 3: Mount `<Toaster />` inside `src/app/layout.tsx`**

Add `import { Toaster } from "@/components/ui/Toaster";` and render `<Toaster />` right after `{children}` inside `<body>`.

- [ ] **Step 4: Verify TypeScript & ESLint on all new UI primitives**

Run: `npx tsc --noEmit; npx eslint src/components/ui src/components/platform/llm/ui.tsx src/app/layout.tsx`
Expected: 0 errors.

- [ ] **Step 5: Commit**

```powershell
git add src/components/ui src/components/platform/llm/ui.tsx src/app/layout.tsx
git commit -m "feat(ui): add reusable Dialog, ConfirmDialog, Badge, controls, EmptyState, ErrorBanner, Skeleton, Tooltip, and Toaster"
```

---

### Task 5: Unified `<DataTable />` System (`@tanstack/react-table`)

**Files:**
- Create: `src/components/data-table/types.ts`, `src/components/data-table/tableState.ts`, `src/components/data-table/usePersistedColumnVisibility.ts`, `src/components/data-table/DataTableColumnHeader.tsx`, `src/components/data-table/DataTableToolbar.tsx`, `src/components/data-table/DataTableBulkBar.tsx`, `src/components/data-table/DataTablePagination.tsx`, `src/components/data-table/DataTable.tsx`, `src/components/data-table/index.ts`
- Test: `src/components/data-table/tableState.test.ts`

**Interfaces:**
- Produces `DataTable<TData>` with props:
  - `tableId: string`, `mode: "client" | "server"`, `data: TData[]`, `columns: ColumnDef<TData>[]`, `getRowId: (row: TData) => string`
  - `exportFilename?: string`, `exportSheetName?: string`, `onExportAll?: (format: "csv" | "xlsx") => Promise<TData[]> | Promise<void>`
  - `loading?: boolean`, `error?: string | null`, `onRetry?: () => void`, `onRefresh?: () => Promise<void> | void`, `lastUpdated?: Date | string | null`
  - `searchValue?: string`, `onSearchChange?: (q: string) => void`, `searchPlaceholder?: string`, `filterControls?: ReactNode`, `hasActiveFilters?: boolean`, `onResetFilters?: () => void`
  - `sorting?: SortingState`, `onSortingChange?: OnChangeFn<SortingState>`
  - `page?: number`, `pageSize?: number`, `totalCount?: number`, `onPageChange?: (page: number) => void`, `onPageSizeChange?: (size: number) => void`, `pageSizeOptions?: number[]` (default `[10, 20, 50, 100]`)
  - `bulkActions?: (ctx: { selectedRows: TData[]; clearSelection: () => void }) => ReactNode`
  - `renderMobileCard?: (row: TData, meta: { selected: boolean; toggle: () => void }) => ReactNode`
  - `emptyTitle?: string`, `emptyDescription?: string`, `emptyAction?: ReactNode`

- [ ] **Step 1: Write failing unit test `src/components/data-table/tableState.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { buildPageItems, columnVisibilityStorageKey, resolveVisibleExportColumns } from "./tableState";

describe("DataTable tableState helpers", () => {
  it("builds ellipsis page items cleanly", () => {
    expect(buildPageItems(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageItems(1, 10)).toEqual([1, 2, 3, "ellipsis", 10]);
    expect(buildPageItems(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
    expect(buildPageItems(10, 10)).toEqual([1, "ellipsis", 8, 9, 10]);
  });

  it("formats localStorage key deterministically", () => {
    expect(columnVisibilityStorageKey("platform-tenants")).toBe("ps:table:platform-tenants:cols");
  });

  it("filters out hidden and non-exportable columns", () => {
    const cols = resolveVisibleExportColumns([
      { id: "select", header: "", isVisible: true, exportable: false, getValue: () => "" },
      { id: "name", header: "Nama", isVisible: true, exportable: true, getValue: (r: { name: string }) => r.name },
      { id: "secret", header: "Hidden", isVisible: false, exportable: true, getValue: () => "x" },
    ]);
    expect(cols.map((c) => c.header)).toEqual(["Nama"]);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/components/data-table/tableState.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `tableState.ts` and all DataTable sub-components**

Key implementation requirements:
- `DataTable.tsx` ALWAYS enables: search bar (debounced 300ms when uncontrolled or internal input sync), column visibility menu (`Kolom`), Export CSV & XLSX dropdown (`buildCsvString` / `buildXlsxBytes` + `downloadBlob`), `RefreshButton` (when `onRefresh` provided), checkbox selection column (`id: "__select"`, `enableHiding: false`, `meta: { exportable: false }`), `DataTableBulkBar` (always includes `Ekspor Terpilih (CSV)` and `Ekspor Terpilih (XLSX)` plus `bulkActions`), sticky `<thead>`, `DataTablePagination` with `[10, 20, 50, 100]` selector, `TableSkeleton`, `ErrorBanner` + retry, and `EmptyState` (`empty` vs `filtered`).
- Mobile (`< md`): render `renderMobileCard` when provided; otherwise wrap table in `overflow-x-auto` with sticky first data column.
- Module augmentation for `@tanstack/react-table` `ColumnMeta` lives in `src/components/data-table/types.ts`.

- [ ] **Step 4: Run tests, `tsc`, `eslint`, & commit**

Run: `npx vitest run src/components/data-table/tableState.test.ts; npx tsc --noEmit; npx eslint src/components/data-table`
Expected: PASS, 0 errors.

```powershell
git add src/components/data-table
git commit -m "feat(data-table): add unified TanStack DataTable with search, sort, pagination, column visibility, bulk bar, and CSV/XLSX export"
```

---

### Task 6: Form System & Unsaved Changes Guard (`src/components/form/*`)

**Files:**
- Create: `src/components/form/useUnsavedChangesGuard.ts`, `src/components/form/FormFields.tsx`, `src/components/form/FormDialog.tsx`, `src/components/form/index.ts`

**Interfaces:**
- `useUnsavedChangesGuard(isDirty: boolean): void`
- `FormField({ name, label, hint?, required?, className?, children })`
- `FormInput`, `FormTextarea`, `FormSelect`, `FormSwitch` (bind to `useFormContext()`)
- `FormActions({ submitLabel?, cancelLabel?, onCancel?, loading?, disabled?, className? })`
- `FormDialog<TFieldValues>({ open, onOpenChange, form, title, description?, size?, onSubmit, submitLabel?, cancelLabel?, children })`
- `FormDrawer<TFieldValues>({ open, onOpenChange, form, title, description?, side?, onSubmit, submitLabel?, cancelLabel?, children })`

- [ ] **Step 1: Implement `useUnsavedChangesGuard.ts`, `FormFields.tsx`, `FormDialog.tsx`, `index.ts`**

`FormDialog` & `FormDrawer` intercept close attempts (`Escape`, overlay click, close button, Cancel) whenever `form.formState.isDirty === true`, opening a `ConfirmDialog` ("Buang perubahan yang belum disimpan?") instead of silently dropping data.

- [ ] **Step 2: Verify `tsc` & `eslint` and commit**

Run: `npx tsc --noEmit; npx eslint src/components/form`
Expected: 0 errors.

```powershell
git add src/components/form
git commit -m "feat(form): add react-hook-form field wrappers, FormDialog/FormDrawer, and unsaved changes guard"
```

---

### Task 7: Global Critical Bug Fixes (Amber Contrast, Undefined Tokens, Suspense, Counts, Links)

**Files:**
- Modify:
  - `src/components/dashboard/ImpersonationBanner.tsx` (replace `alert()` with `notify.error()`; verify light-mode amber contrast)
  - `src/components/dashboard/BillingInvoicesPanel.tsx`, `CampaignPanel.tsx`, `DashboardOverview.tsx`, `MessageHistoryPanel.tsx`, `PenggunaList.tsx`, `QuickSendModal.tsx`, `SendTemplateModal.tsx` (fix `text-amber-300`/`400` on `bg-amber-500/10` → `border-amber-300 bg-amber-50 text-amber-900`)
  - `src/components/platform/OrdersTable.tsx` (line 121: `bg-surface-raised` → `bg-surface`)
  - `src/components/platform/DeviceInspectorTable.tsx` (lines 113, 186: `bg-surface-3` → `bg-surface-2`)
  - `src/app/platform/audit/page.tsx`, `src/app/platform/invoices/page.tsx`, `src/app/platform/tenants/page.tsx` (wrap client tables in `<Suspense fallback={<TableSkeleton />}>`)
  - `src/app/platform/page.tsx` & `src/lib/platform.ts` (add `getTenantStatusCounts()` using SQL `COUNT(*)` so counts are never capped at 100)
  - `src/components/dashboard/SubscriptionDashboard.tsx` (line 815: pending order link `/checkout?orderId=${encodeURIComponent(o.id)}`)
  - `src/components/platform/SettingsForm.tsx` (placeholder `"600"` for `credit_price_per_message`)
  - `src/app/platform/orders/page.tsx` (fix spacing around `<b>Resync Tripay</b>` and `<b>Tandai lunas</b>`)
  - `src/app/platform/layout.tsx` (replace `<a href="/platform/profile">` with `<Link href="/platform/profile">`)
  - `src/components/platform/PlatformPage.tsx` (replace `<a href>` with `<Link href>`)
  - `src/components/docs/primitives.tsx` (`Callout` warning style `text-amber-300` → `text-amber-900`)

- [ ] **Step 1: Search & apply all targeted bug fixes cleanly**

Note: Check `git diff` on `ImpersonationBanner.tsx` first to preserve the existing uncommitted amber fix and only replace `alert()` with `notify.error()`. Add `getTenantStatusCounts()` in `src/lib/platform.ts`:
```ts
export async function getTenantStatusCounts(): Promise<{ total: number; active: number; suspended: number }> {
  const rows = await query<{ total: number; active: number; suspended: number }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE "suspendedAt" IS NULL)::int AS active,
            COUNT(*) FILTER (WHERE "suspendedAt" IS NOT NULL)::int AS suspended
     FROM "Tenant"`,
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    active: Number(rows[0]?.active ?? 0),
    suspended: Number(rows[0]?.suspended ?? 0),
  };
}
```
Update `src/app/platform/page.tsx` to call `getTenantStatusCounts()` instead of `listTenants({ limit: 100 })`.

- [ ] **Step 2: Verify zero remaining bad tokens & amber contrast bugs**

Run pattern search confirming:
- `0` matches for `bg-surface-raised` or `bg-surface-3` in `src/`
- `0` matches for `text-amber-300` or `text-amber-400` in the 7 dashboard files + `ImpersonationBanner.tsx` + `docs/primitives.tsx`

- [ ] **Step 3: Full Wave 1 verification**

Run: `npx vitest run src/lib/format.test.ts src/lib/statusMeta.test.ts src/lib/tableExport.test.ts src/lib/api/validate.test.ts src/components/form/zodResolver.test.ts src/components/data-table/tableState.test.ts; npx tsc --noEmit`
Run build check (remove `.open-next/cloudflare/next-env.mjs` first if present): `npm run build`
Expected: all tests PASS, `tsc` 0 errors, OpenNext build succeeds.

- [ ] **Step 4: Commit Wave 1 bug fixes**

```powershell
git add src/components/dashboard/ImpersonationBanner.tsx src/components/dashboard/BillingInvoicesPanel.tsx src/components/dashboard/CampaignPanel.tsx src/components/dashboard/DashboardOverview.tsx src/components/dashboard/MessageHistoryPanel.tsx src/components/dashboard/PenggunaList.tsx src/components/dashboard/QuickSendModal.tsx src/components/dashboard/SendTemplateModal.tsx src/components/dashboard/SubscriptionDashboard.tsx src/components/platform/OrdersTable.tsx src/components/platform/DeviceInspectorTable.tsx src/components/platform/SettingsForm.tsx src/components/platform/PlatformPage.tsx src/components/docs/primitives.tsx src/lib/platform.ts src/app/platform/page.tsx src/app/platform/layout.tsx src/app/platform/orders/page.tsx src/app/platform/audit/page.tsx src/app/platform/invoices/page.tsx src/app/platform/tenants/page.tsx
git commit -m "fix(ui): resolve global amber contrast, undefined tokens, Suspense boundaries, tenant counts, and pending order links"
```

---

## Roadmap for Follow-Up Wave Plans (Generated Immediately After Each Wave Lands)

Each subsequent wave plan will be written with exact verified diffs right before execution so it consumes the exact landed Wave 1 APIs with zero drift:

- **Wave 2 Plan (`docs/superpowers/plans/2026-12-27-unified-crud-datatable-wave-2.md`):**
  - User Dashboard CRUD APIs (`PATCH/DELETE /api/bot/knowledge/[id]`, `PATCH /api/devices/[id]`, `PATCH /api/inbox/canned-responses/[id]`, `PATCH/DELETE /api/campaigns/[id]`, `POST/PATCH/DELETE /api/inbox/leads`, `PATCH /api/admin/api-keys/[id]`, `PATCH/DELETE /api/devices/[id]/channels/[channelId]`, `GET/POST /api/admin/webhooks/logs`, `PATCH /api/admin/users/[id]` full fields, `POST /api/campaigns/contacts/bulk`) + route tests.
  - Migrate core pages: `/ai-usage`, `/pesan`, `/kontak`, `/bot` (KB, Leads, Rules, Persona, DemoPersona) + `/bot/setup`, `/inbox/settings` + `QuickReplyModal`, `/members`, `/devices`, `/labels` + `/labels/[labelId]`.
- **Wave 3 Plan (`docs/superpowers/plans/2026-12-27-unified-crud-datatable-wave-3.md`):**
  - Migrate remaining User Dashboard pages: `/home`, `/campaign`, `/polls`, `/analytics` (Overview, Live Monitor, Audit), `/storage`, `/api-keys`, `/webhook` (+ delivery logs table), `/billing`, `/langganan`, `/integrasi` (+ `NotificationWizard`), `/channels` (+ `livechat`), `/profile`. Remove dead `PenggunaList.tsx` if confirmed unused.
- **Wave 4 Plan (`docs/superpowers/plans/2026-12-27-unified-crud-datatable-wave-4.md`):**
  - Minimal migration: add nullable `Tenant.archivedAt DateTime?` + index in `prisma/schema.prisma` & `prisma/migrations/`.
  - Platform Admin CRUD APIs (`PATCH/DELETE /api/platform/tenants/[id]` soft-archive w/ `confirmName`, `GET /api/platform/tenants/export`, `PATCH/DELETE /api/platform/tenants/[id]/users/[userId]`, `DELETE /api/platform/plans/[id]` & `/addons/[key]` soft-archive, `PATCH/DELETE /api/platform/broadcasts/[id]`, `GET /api/platform/orders`, `POST /api/platform/orders/[id]/cancel`, filtered `/orders/export`, `POST /api/platform/invoices`, `DELETE /api/platform/invoices/[id]` void-only, platform-scoped NalaNiaga route) + route tests.
  - Migrate all 16 `/platform/*` pages + remove temporary `src/components/platform/llm/ui.tsx` re-export once unused + full hygiene check (`0` `window.confirm`/`alert`/`prompt`, `0` raw enum leaks).
