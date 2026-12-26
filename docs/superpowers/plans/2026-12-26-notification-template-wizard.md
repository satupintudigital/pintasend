# Notification Template & Integration Wizard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the standalone Notification Template & Integration Wizard (`/integrasi`, `/integrasi/wizard`) supporting both Inbound Webhook URL (`POST /v1/hooks/[token]`) and REST API (`POST /v1/messages/send-template`), plus automatic AI Chat Assistant context handover (KV 24h TTL) for non-sensitive notifications.

**Architecture:** New `NotificationTemplate` table in Neon PostgreSQL isolated from Nalaniaga's `TenantWhatsAppTemplate`. Pure helpers (`templateEngine.ts`, `presets.ts`, `snippets.ts`), KV context helper (`context.ts`), DB store (`store.ts`), and execution pipeline (`execute.ts`) delegating delivery to existing `executeSendMessage`. Public webhook route `/v1/hooks/[token]` validates SHA-256 token hash without Bearer auth; `sendTemplate.ts` falls back to `NotificationTemplate.slug` when no Nalaniaga binding matches; `autoResponder.ts` reads `notif:ctx:{tenantId}:{chatId}` to inject sanitized context and optionally fall back to the notification's `aiPersonaId` without overriding explicit `triggerKeywords`.

**Tech Stack:** Next.js 16 (App Router) on Cloudflare Workers, TypeScript, Neon PostgreSQL (`@/lib/db`), Cloudflare KV (`@/lib/cache/kv`), Vitest, Phosphor Icons (`@phosphor-icons/react`).

## Global Constraints

- Do NOT modify `TenantWhatsAppTemplate`, `TenantWhatsAppTemplateDevice`, or `TenantWhatsAppTemplateSyncJob` (Nalaniaga sync).
- RBAC: `/integrasi`, `/integrasi/wizard`, and `/api/integrations/notifications/**` are strictly `owner`-only (mirroring `/api-keys` and `/webhook`).
- `slug` format: `^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`, unique per `tenantId`.
- `webhookToken`: `whk_` + 32 random bytes base64url; store ONLY SHA-256 hex (`webhookTokenHash`) and first 8 chars after `whk_` (`webhookTokenPrefix`). Never log raw token.
- `isSensitive = true` (auto for `otp_login` & `reset_password`) MUST force `aiFollowUpEnabled = false`, `aiContextTemplate = null`, `aiPersonaId = null` in store, execute, context writer, and UI.
- Static `targetMode` (`number` | `group`) on Inbound Webhook MUST ignore payload `to` / `chatId` (prevent leaked-URL abuse). `dynamic` requires `to` / `chatId`.
- Inbound Webhook body max 32 KB; max 20 variables per template; variable key matches `^[a-zA-Z0-9_]+$`.
- KV context key: `notif:ctx:{tenantId}:{chatId}`, TTL `86400` seconds (24h), `summary` max 300 chars; KV errors are fail-open (never fail message delivery).
- Light-theme PintaSend tokens (`bg-surface`, `bg-ink-2`, `text-fg`, `text-fg-muted`, `text-accent-bright`, `bg-emerald-700 text-white` active buttons).
- Commit only task-specific files (`git add -- <files> && git commit -m "..." -- <files>`) to leave pre-existing dirty files untouched.

---

## File Structure

- Create: `prisma/migrations/2026-12-26-notification-templates.sql` — table & indexes for `NotificationTemplate`.
- Create: `src/lib/notifications/presets.ts` — 9 preset definitions (`iot_down`, `server_alert`, `group_it_alert`, `reset_password`, `invoice_pdf`, `otp_login`, `billing_reminder`, `crm_lead`, `custom`) + types.
- Create: `src/lib/notifications/templateEngine.ts` — variable extraction, sanitization, validation, and rendering.
- Create: `src/lib/notifications/context.ts` — KV read/write for AI follow-up context (hard-blocks sensitive).
- Create: `src/lib/notifications/store.ts` — DB CRUD, token generation/hash/rotation, `isSensitive` enforcement.
- Create: `src/lib/notifications/execute.ts` — unified send pipeline wrapping `executeSendMessage`, KV context write, and trigger counter update.
- Create: `src/lib/notifications/snippets.ts` — pure generator for `Webhook JSON`, `cURL`, `Node.js`, `Python`, and `n8n / Grafana / Uptime Kuma` snippets.
- Create: `src/app/v1/hooks/[token]/route.ts` — public Inbound Webhook route (`POST`).
- Modify: `src/lib/sendTemplate.ts` — fallback lookup to `NotificationTemplate.slug` when no Nalaniaga canonical row exists.
- Modify: `src/lib/ai/autoResponder.ts` — read `notif:ctx:{tenantId}:{chatId}`, optional persona fallback (after `triggerKeywords`), inject sanitized `notificationContext` into Gemini prompt.
- Create: `src/app/api/integrations/notifications/route.ts` — `GET` list, `POST` create.
- Create: `src/app/api/integrations/notifications/[id]/route.ts` — `GET`, `PATCH`, `DELETE`.
- Create: `src/app/api/integrations/notifications/[id]/rotate-token/route.ts` — `POST` rotate webhook token.
- Create: `src/app/api/integrations/notifications/[id]/test/route.ts` — `POST` test send using sample values.
- Create: `src/app/api/integrations/notifications/groups/route.ts` — `GET` list WA groups via `executeListGroups`.
- Modify: `src/components/dashboard/SidebarNav.tsx` — add `Integrasi` link to `ownerItems`.
- Create: `src/components/integrations/WaLivePreview.tsx` — client-safe WhatsApp bubble preview matching `UseCasePreview.tsx` styling.
- Create: `src/components/integrations/IntegrationsList.tsx` — template management list (toggle active, edit, rotate, delete).
- Create: `src/components/integrations/NotificationWizard.tsx` — 5-step wizard UI + snippet tabs + Next Step checklist.
- Create: `src/app/(app)/integrasi/page.tsx` — owner-only list page.
- Create: `src/app/(app)/integrasi/wizard/page.tsx` — owner-only wizard page (`?preset=` & `?edit=`).

---

### Task 1: DB Migration, Presets & Template Engine

**Files:**
- Create: `prisma/migrations/2026-12-26-notification-templates.sql`
- Create: `src/lib/notifications/presets.ts`
- Create: `src/lib/notifications/templateEngine.ts`
- Test: `src/lib/notifications/templateEngine.test.ts`

**Interfaces:**
- Produces:
  - `src/lib/notifications/presets.ts`: `NotificationPresetKey`, `NotificationCategory`, `NotificationTargetMode`, `TemplateVariable`, `NotificationPreset`, `NOTIFICATION_PRESETS`, `SENSITIVE_PRESET_KEYS`, `getNotificationPreset(key: string): NotificationPreset`
  - `src/lib/notifications/templateEngine.ts`: `extractTemplateVariables(template: string): string[]`, `isValidSlug(slug: string): boolean`, `normalizeSlug(raw: string): string`, `sanitizeVarValue(value: unknown): string`, `renderNotificationTemplate(template: string, variables: TemplateVariable[], rawVars: Record<string, unknown>): { ok: true; text: string; missingVars: [] } | { ok: false; missingVars: string[] }`, `renderContextSummary(aiContextTemplate: string | null | undefined, renderedBody: string, rawVars: Record<string, unknown>): string`

- [ ] **Step 1: Write migration `prisma/migrations/2026-12-26-notification-templates.sql`**

```sql
CREATE TABLE IF NOT EXISTS "NotificationTemplate" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "presetKey" TEXT NOT NULL DEFAULT 'custom',
  "category" TEXT NOT NULL DEFAULT 'alert',
  "bodyTemplate" TEXT NOT NULL,
  "variablesJson" TEXT NOT NULL DEFAULT '[]',
  "targetMode" TEXT NOT NULL DEFAULT 'number',
  "defaultTarget" TEXT,
  "defaultDeviceId" TEXT REFERENCES "Device"("id") ON DELETE SET NULL,
  "mentionsJson" TEXT NOT NULL DEFAULT '[]',
  "isSensitive" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiFollowUpEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiPersonaId" TEXT,
  "aiContextTemplate" TEXT,
  "webhookTokenHash" TEXT NOT NULL,
  "webhookTokenPrefix" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastTriggeredAt" TIMESTAMPTZ,
  "triggerCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_slug_key"
  ON "NotificationTemplate"("tenantId", "slug");
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_webhookTokenHash_key"
  ON "NotificationTemplate"("webhookTokenHash");
CREATE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_isActive_idx"
  ON "NotificationTemplate"("tenantId", "isActive");
```

- [ ] **Step 2: Write `src/lib/notifications/presets.ts`**

```ts
export type NotificationPresetKey =
  | "iot_down"
  | "server_alert"
  | "reset_password"
  | "invoice_pdf"
  | "otp_login"
  | "billing_reminder"
  | "crm_lead"
  | "custom";

export type NotificationCategory = "alert" | "transactional" | "security" | "crm";
export type NotificationTargetMode = "number" | "group" | "dynamic";

export interface TemplateVariable {
  key: string;
  sample: string;
  required: boolean;
}

export interface NotificationPreset {
  key: NotificationPresetKey;
  title: string;
  description: string;
  defaultName: string;
  defaultSlug: string;
  category: NotificationCategory;
  defaultTargetMode: NotificationTargetMode;
  isSensitive: boolean;
  bodyTemplate: string;
  variables: TemplateVariable[];
  aiContextTemplate: string | null;
}

export const SENSITIVE_PRESET_KEYS = new Set<NotificationPresetKey>([
  "otp_login",
  "reset_password",
]);

export const NOTIFICATION_PRESETS: NotificationPreset[] = [
  {
    key: "iot_down",
    title: "IoT / Device Down",
    description: "Alert otomatis saat sensor, CCTV, atau gateway IoT terputus/offline.",
    defaultName: "Alert Perangkat IoT Down",
    defaultSlug: "iot-device-down",
    category: "alert",
    defaultTargetMode: "group",
    isSensitive: false,
    bodyTemplate:
      "🚨 *PERINGATAN PERANGKAT*\nDevice: *{{device_name}}*\nStatus: *{{status}}*\nLokasi: {{location}}\nWaktu: {{time}}\n\nMohon segera dilakukan pengecekan di lapangan.",
    variables: [
      { key: "device_name", sample: "Sensor-Suhu-Gudang-A", required: true },
      { key: "status", sample: "DOWN", required: true },
      { key: "location", sample: "Gudang Utara · Rak 2", required: false },
      { key: "time", sample: "10:12 WIB", required: false },
    ],
    aiContextTemplate:
      "Alert IoT dikirim untuk {{device_name}} status {{status}} di {{location}} ({{time}}).",
  },
  {
    key: "server_alert",
    title: "Alert Server & Grup IT",
    description: "Notifikasi downtime, latensi tinggi, atau webhook Uptime Kuma / Grafana.",
    defaultName: "Alert Insiden Server",
    defaultSlug: "server-incident-alert",
    category: "alert",
    defaultTargetMode: "group",
    isSensitive: false,
    bodyTemplate:
      "⚠️ *Peringatan Sistem*\nLayanan: *{{service}}*\nKondisi: {{condition}}\nDetail: {{detail}}\nWaktu: {{time}}",
    variables: [
      { key: "service", sample: "API Pembayaran", required: true },
      { key: "condition", sample: "Respons > 5 detik", required: true },
      { key: "detail", sample: "Node Jakarta-01 CPU 94%", required: false },
      { key: "time", sample: "22:17 WIB", required: false },
    ],
    aiContextTemplate: "Alert server {{service}}: {{condition}} ({{detail}}) sejak {{time}}.",
  },
  {
    key: "reset_password",
    title: "Reset Password",
    description: "Tautan reset password sekali pakai saat gagal login atau lupa sandi.",
    defaultName: "Peringatan Reset Password",
    defaultSlug: "reset-password-alert",
    category: "security",
    defaultTargetMode: "dynamic",
    isSensitive: true,
    bodyTemplate:
      "*Peringatan Keamanan*\nHalo *{{name}}*, kami mendeteksi aktivitas pada akunmu ({{device}}).\nAtur ulang kata sandi lewat tautan resmi (berlaku {{expires}}):\n{{reset_url}}\n\nJika bukan aktivitas kamu, segera hubungi tim bantuan.",
    variables: [
      { key: "name", sample: "Budi", required: true },
      { key: "device", sample: "Chrome · Android (Surabaya)", required: false },
      { key: "expires", sample: "15 menit", required: false },
      { key: "reset_url", sample: "https://app.bisnismu.id/reset/8f2a9c", required: true },
    ],
    aiContextTemplate: null,
  },
  {
    key: "invoice_pdf",
    title: "Order & Invoice PDF",
    description: "Konfirmasi pembayaran sukses lengkap dengan link/nomor invoice.",
    defaultName: "Konfirmasi Pembayaran & Invoice",
    defaultSlug: "order-invoice-paid",
    category: "transactional",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Terima kasih, *{{name}}*! Pembayaran sebesar *{{amount}}* untuk pesanan *{{invoice_no}}* telah kami terima.\nStatus: *{{status}}*\nDokumen invoice: {{invoice_url}}",
    variables: [
      { key: "name", sample: "Rina", required: true },
      { key: "amount", sample: "Rp 450.000", required: true },
      { key: "invoice_no", sample: "#INV-2026-0091", required: true },
      { key: "status", sample: "Sedang dikemas", required: false },
      { key: "invoice_url", sample: "https://bisnismu.id/inv/0091", required: false },
    ],
    aiContextTemplate:
      "Invoice {{invoice_no}} senilai {{amount}} atas nama {{name}} status {{status}}.",
  },
  {
    key: "otp_login",
    title: "OTP Login",
    description: "Kode verifikasi masuk berdurasi singkat (AI follow-up otomatis nonaktif).",
    defaultName: "Kode OTP Login",
    defaultSlug: "otp-login",
    category: "security",
    defaultTargetMode: "dynamic",
    isSensitive: true,
    bodyTemplate:
      "Kode verifikasi masuk kamu adalah *{{otp_code}}*.\nBerlaku selama *{{expires}}*.\nJangan bagikan kode ini kepada siapa pun termasuk staf kami.",
    variables: [
      { key: "otp_code", sample: "482 915", required: true },
      { key: "expires", sample: "5 menit", required: false },
    ],
    aiContextTemplate: null,
  },
  {
    key: "billing_reminder",
    title: "Pengingat Tagihan",
    description: "Pengingat jatuh tempo personal H-3 / H-0 dengan nominal & link bayar.",
    defaultName: "Pengingat Jatuh Tempo Tagihan",
    defaultSlug: "billing-reminder",
    category: "transactional",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Halo *{{name}}*, sekadar mengingatkan tagihan *{{invoice_no}}* sebesar *{{amount}}* akan jatuh tempo pada *{{due_date}}*.\nBayar praktis di: {{payment_url}}\nMohon abaikan jika sudah membayar.",
    variables: [
      { key: "name", sample: "Dimas", required: true },
      { key: "invoice_no", sample: "#INV-1024", required: true },
      { key: "amount", sample: "Rp 250.000", required: true },
      { key: "due_date", sample: "28 Desember 2026", required: true },
      { key: "payment_url", sample: "https://bayar.bisnismu.id/1024", required: false },
    ],
    aiContextTemplate:
      "Pengingat tagihan {{invoice_no}} sebesar {{amount}} jatuh tempo {{due_date}} untuk {{name}}.",
  },
  {
    key: "crm_lead",
    title: "Follow-Up Lead CRM",
    description: "Sapaan otomatis untuk prospek baru dari form website atau iklan.",
    defaultName: "Sapaan Prospek Baru",
    defaultSlug: "crm-lead-welcome",
    category: "crm",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Halo *{{name}}*! Terima kasih sudah mendaftar minat *{{topic}}* dari {{source}}.\nApakah kami boleh bantu jadwalkan sesi demo singkat minggu ini?",
    variables: [
      { key: "name", sample: "Rina Wijaya", required: true },
      { key: "topic", sample: "Paket Tahunan Enterprise", required: false },
      { key: "source", sample: "Form Website", required: false },
    ],
    aiContextTemplate:
      "Prospek baru {{name}} dari {{source}} tertarik pada {{topic}}.",
  },
  {
    key: "custom",
    title: "Custom Template",
    description: "Rakit pesan notifikasi bebas sesuai kebutuhan sistem atau middleware kamu.",
    defaultName: "Notifikasi Custom",
    defaultSlug: "notifikasi-custom",
    category: "alert",
    defaultTargetMode: "number",
    isSensitive: false,
    bodyTemplate: "Halo, ada notifikasi baru: *{{title}}*\n{{message}}",
    variables: [
      { key: "title", sample: "Status Update", required: true },
      { key: "message", sample: "Pekerjaan berhasil diselesaikan.", required: false },
    ],
    aiContextTemplate: "Notifikasi {{title}}: {{message}}",
  },
];

export function getNotificationPreset(key: string): NotificationPreset {
  return (
    NOTIFICATION_PRESETS.find((p) => p.key === key) ??
    NOTIFICATION_PRESETS[NOTIFICATION_PRESETS.length - 1]
  );
}
```

- [ ] **Step 3: Write failing test `src/lib/notifications/templateEngine.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  extractTemplateVariables,
  isValidSlug,
  normalizeSlug,
  renderContextSummary,
  renderNotificationTemplate,
} from "./templateEngine";

describe("templateEngine", () => {
  it("extracts unique variable keys in order", () => {
    expect(
      extractTemplateVariables("Halo {{name}}, device {{device_name}} ({{name}}) status {{status}}"),
    ).toEqual(["name", "device_name", "status"]);
  });

  it("caps extracted variables at 20", () => {
    const tpl = Array.from({ length: 25 }, (_, i) => `{{v${i}}}`).join(" ");
    expect(extractTemplateVariables(tpl)).toHaveLength(20);
  });

  it("normalizes and validates slugs", () => {
    expect(normalizeSlug("Alert IoT Down!!")).toBe("alert-iot-down");
    expect(isValidSlug("iot-device-down")).toBe(true);
    expect(isValidSlug("Bad Slug")).toBe(false);
    expect(isValidSlug("a")).toBe(false);
  });

  it("renders valid variables and strips control characters", () => {
    const res = renderNotificationTemplate(
      "Device {{device_name}} status {{status}}\nLokasi: {{location}}",
      [
        { key: "device_name", sample: "A", required: true },
        { key: "status", sample: "DOWN", required: true },
        { key: "location", sample: "", required: false },
      ],
      { device_name: "Sensor-1\u0000", status: "DOWN" },
    );
    expect(res).toEqual({
      ok: true,
      text: "Device Sensor-1 status DOWN\nLokasi: -",
      missingVars: [],
    });
  });

  it("returns missing required variables", () => {
    const res = renderNotificationTemplate(
      "Device {{device_name}} status {{status}}",
      [
        { key: "device_name", sample: "A", required: true },
        { key: "status", sample: "DOWN", required: true },
      ],
      { device_name: "Sensor-1" },
    );
    expect(res).toEqual({ ok: false, missingVars: ["status"] });
  });

  it("renders compact AI context summary max 300 chars", () => {
    const longText = "x".repeat(400);
    const summary = renderContextSummary(null, longText, {});
    expect(summary.length).toBe(300);
    expect(
      renderContextSummary("Device {{d}} status {{s}}", "ignored", { d: "S1", s: "DOWN" }),
    ).toBe("Device S1 status DOWN");
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run src/lib/notifications/templateEngine.test.ts`
Expected: FAIL — cannot resolve `./templateEngine`.

- [ ] **Step 5: Implement `src/lib/notifications/templateEngine.ts`**

```ts
import type { TemplateVariable } from "./presets";

export const MAX_TEMPLATE_VARS = 20;
export const MAX_VAR_VALUE_LEN = 500;
export const MAX_CONTEXT_SUMMARY_LEN = 300;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const VAR_TOKEN_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function extractTemplateVariables(template: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of template.matchAll(VAR_TOKEN_RE)) {
    const key = match[1];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= MAX_TEMPLATE_VARS) break;
  }
  return out;
}

export function sanitizeVarValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    return "";
  }
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, MAX_VAR_VALUE_LEN);
}

export function renderNotificationTemplate(
  template: string,
  variables: TemplateVariable[],
  rawVars: Record<string, unknown>,
): { ok: true; text: string; missingVars: [] } | { ok: false; missingVars: string[] } {
  const varMeta = new Map(variables.map((v) => [v.key, v]));
  const keysInTemplate = extractTemplateVariables(template);
  const missingVars: string[] = [];
  const resolved = new Map<string, string>();

  for (const key of keysInTemplate) {
    const val = sanitizeVarValue(rawVars[key]);
    const isRequired = varMeta.get(key)?.required ?? false;
    if (!val && isRequired) {
      missingVars.push(key);
    } else {
      resolved.set(key, val || "-");
    }
  }

  if (missingVars.length > 0) {
    return { ok: false, missingVars };
  }

  const text = template.replace(VAR_TOKEN_RE, (_m, key: string) => resolved.get(key) ?? "-");
  return { ok: true, text: text.trim(), missingVars: [] };
}

export function renderContextSummary(
  aiContextTemplate: string | null | undefined,
  renderedBody: string,
  rawVars: Record<string, unknown>,
): string {
  const raw = aiContextTemplate?.trim()
    ? aiContextTemplate.replace(VAR_TOKEN_RE, (_m, key: string) => sanitizeVarValue(rawVars[key]) || "-")
    : renderedBody.slice(0, 240);
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_SUMMARY_LEN);
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run src/lib/notifications/templateEngine.test.ts`
Expected: PASS (6/6 tests).

- [ ] **Step 7: Commit Task 1**

```bash
git add -- prisma/migrations/2026-12-26-notification-templates.sql src/lib/notifications/presets.ts src/lib/notifications/templateEngine.ts src/lib/notifications/templateEngine.test.ts
git commit -m "feat(notifications): add schema migration, presets, and template engine" -- prisma/migrations/2026-12-26-notification-templates.sql src/lib/notifications/presets.ts src/lib/notifications/templateEngine.ts src/lib/notifications/templateEngine.test.ts
```

---

### Task 2: KV Context Helper for AI Chat Assistant (`context.ts`)

**Files:**
- Create: `src/lib/notifications/context.ts`
- Test: `src/lib/notifications/context.test.ts`

**Interfaces:**
- Consumes: `kvGetRaw`, `kvPutRaw` from `@/lib/cache/kv`
- Produces:
  - `NotificationContextRecord`: `{ templateId: string; templateSlug: string; summary: string; personaId: string | null; sentAt: string }`
  - `saveLastNotificationContext(input: { tenantId: string; chatId: string; templateId: string; templateSlug: string; summary: string; personaId: string | null; isSensitive: boolean; aiFollowUpEnabled: boolean }): Promise<boolean>`
  - `getLastNotificationContext(tenantId: string, chatId: string): Promise<NotificationContextRecord | null>`

- [ ] **Step 1: Write failing test `src/lib/notifications/context.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
}));

import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getLastNotificationContext, saveLastNotificationContext } from "./context";

describe("notification AI context KV", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses to write when isSensitive is true", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "otp-login",
      summary: "OTP 123456",
      personaId: "p1",
      isSensitive: true,
      aiFollowUpEnabled: true,
    });
    expect(ok).toBe(false);
    expect(kvPutRaw).not.toHaveBeenCalled();
  });

  it("refuses to write when aiFollowUpEnabled is false", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "iot-down",
      summary: "Device down",
      personaId: null,
      isSensitive: false,
      aiFollowUpEnabled: false,
    });
    expect(ok).toBe(false);
    expect(kvPutRaw).not.toHaveBeenCalled();
  });

  it("writes sanitized summary with 24h TTL", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "iot-down",
      summary: "Device   S1\nstatus DOWN",
      personaId: "p1",
      isSensitive: false,
      aiFollowUpEnabled: true,
    });
    expect(ok).toBe(true);
    expect(kvPutRaw).toHaveBeenCalledWith(
      "notif:ctx:t1:62812@c.us",
      expect.stringContaining('"summary":"Device S1 status DOWN"'),
      86400,
    );
  });

  it("reads parsed context and fails open on corrupt JSON", async () => {
    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({
        templateId: "tpl1",
        templateSlug: "iot-down",
        summary: "Device S1 DOWN",
        personaId: "p1",
        sentAt: "2026-12-26T00:00:00.000Z",
      }),
    );
    const ctx = await getLastNotificationContext("t1", "62812@c.us");
    expect(ctx?.templateSlug).toBe("iot-down");

    vi.mocked(kvGetRaw).mockResolvedValueOnce("{bad");
    expect(await getLastNotificationContext("t1", "62812@c.us")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/notifications/context.test.ts`
Expected: FAIL — cannot resolve `./context`.

- [ ] **Step 3: Implement `src/lib/notifications/context.ts`**

```ts
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { MAX_CONTEXT_SUMMARY_LEN } from "./templateEngine";

export const NOTIFICATION_CONTEXT_TTL_S = 86_400; // 24 jam

export interface NotificationContextRecord {
  templateId: string;
  templateSlug: string;
  summary: string;
  personaId: string | null;
  sentAt: string;
}

const keyFor = (tenantId: string, chatId: string) => `notif:ctx:${tenantId}:${chatId}`;

export async function saveLastNotificationContext(input: {
  tenantId: string;
  chatId: string;
  templateId: string;
  templateSlug: string;
  summary: string;
  personaId: string | null;
  isSensitive: boolean;
  aiFollowUpEnabled: boolean;
}): Promise<boolean> {
  if (input.isSensitive || !input.aiFollowUpEnabled) return false;
  const cleanSummary = input.summary.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_SUMMARY_LEN);
  if (!cleanSummary || !input.tenantId || !input.chatId) return false;

  const record: NotificationContextRecord = {
    templateId: input.templateId,
    templateSlug: input.templateSlug,
    summary: cleanSummary,
    personaId: input.personaId ?? null,
    sentAt: new Date().toISOString(),
  };

  await kvPutRaw(keyFor(input.tenantId, input.chatId), JSON.stringify(record), NOTIFICATION_CONTEXT_TTL_S);
  return true;
}

export async function getLastNotificationContext(
  tenantId: string,
  chatId: string,
): Promise<NotificationContextRecord | null> {
  if (!tenantId || !chatId) return null;
  const raw = await kvGetRaw(keyFor(tenantId, chatId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationContextRecord>;
    if (typeof parsed?.summary !== "string" || !parsed.summary.trim()) return null;
    return {
      templateId: typeof parsed.templateId === "string" ? parsed.templateId : "",
      templateSlug: typeof parsed.templateSlug === "string" ? parsed.templateSlug : "",
      summary: parsed.summary.trim().slice(0, MAX_CONTEXT_SUMMARY_LEN),
      personaId: typeof parsed.personaId === "string" && parsed.personaId ? parsed.personaId : null,
      sentAt: typeof parsed.sentAt === "string" ? parsed.sentAt : "",
    };
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/notifications/context.test.ts`
Expected: PASS (4/4 tests).

- [ ] **Step 5: Commit Task 2**

```bash
git add -- src/lib/notifications/context.ts src/lib/notifications/context.test.ts
git commit -m "feat(notifications): add KV context store for AI follow-up" -- src/lib/notifications/context.ts src/lib/notifications/context.test.ts
```

---

### Task 3: Notification Template DB Store & Token Management (`store.ts`)

**Files:**
- Create: `src/lib/notifications/store.ts`
- Test: `src/lib/notifications/store.test.ts`

**Interfaces:**
- Consumes: `query`, `queryOne` from `@/lib/db`, `hashApiKey` from `@/lib/apiKeys`, `uuidv7` from `@/lib/uuidv7`, `SENSITIVE_PRESET_KEYS` & types from `./presets`, `isValidSlug`, `extractTemplateVariables` from `./templateEngine`
- Produces:
  - `NotificationTemplateRecord` (all columns mapped, excluding `webhookTokenHash`)
  - `NotificationTemplateInput`
  - `generateWebhookToken(): Promise<{ rawToken: string; tokenHash: string; tokenPrefix: string }>`
  - `listNotificationTemplates(tenantId: string): Promise<NotificationTemplateRecord[]>`
  - `getNotificationTemplateById(tenantId: string, id: string): Promise<NotificationTemplateRecord | null>`
  - `getNotificationTemplateBySlug(tenantId: string, slug: string): Promise<NotificationTemplateRecord | null>`
  - `getNotificationTemplateByWebhookToken(rawToken: string): Promise<NotificationTemplateRecord | null>`
  - `createNotificationTemplate(tenantId: string, input: NotificationTemplateInput): Promise<{ template: NotificationTemplateRecord; webhookToken: string }>`
  - `updateNotificationTemplate(tenantId: string, id: string, input: Partial<NotificationTemplateInput>): Promise<NotificationTemplateRecord | null>`
  - `rotateNotificationWebhookToken(tenantId: string, id: string): Promise<{ template: NotificationTemplateRecord; webhookToken: string } | null>`
  - `deleteNotificationTemplate(tenantId: string, id: string): Promise<boolean>`
  - `recordNotificationTrigger(id: string): Promise<void>`

- [ ] **Step 1: Write failing test `src/lib/notifications/store.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

import { query, queryOne } from "@/lib/db";
import {
  createNotificationTemplate,
  generateWebhookToken,
  getNotificationTemplateByWebhookToken,
  rotateNotificationWebhookToken,
} from "./store";

const mockRow = (over: Record<string, unknown> = {}) => ({
  id: "tpl-1",
  tenantId: "t-1",
  slug: "otp-login",
  name: "OTP Login",
  presetKey: "otp_login",
  category: "security",
  bodyTemplate: "Kode {{otp_code}}",
  variablesJson: JSON.stringify([{ key: "otp_code", sample: "123456", required: true }]),
  targetMode: "dynamic",
  defaultTarget: null,
  defaultDeviceId: null,
  mentionsJson: "[]",
  isSensitive: true,
  aiFollowUpEnabled: false,
  aiPersonaId: null,
  aiContextTemplate: null,
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
  ...over,
});

describe("notification store", () => {
  beforeEach(() => vi.clearAllMocks());

  it("generates whk_ token with SHA-256 hash and 8-char prefix", async () => {
    const t = await generateWebhookToken();
    expect(t.rawToken.startsWith("whk_")).toBe(true);
    expect(t.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(t.tokenPrefix).toBe(t.rawToken.slice(0, 12));
  });

  it("forces aiFollowUpEnabled=false when preset is sensitive", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(mockRow());
    await createNotificationTemplate("t-1", {
      slug: "otp-login",
      name: "OTP Login",
      presetKey: "otp_login",
      category: "security",
      bodyTemplate: "Kode {{otp_code}}",
      targetMode: "dynamic",
      isSensitive: false,
      aiFollowUpEnabled: true,
      aiPersonaId: "persona-1",
      aiContextTemplate: "OTP {{otp_code}}",
    });
    const params = vi.mocked(queryOne).mock.calls[0]?.[1] as unknown[];
    // isSensitive=true, aiFollowUpEnabled=false, aiPersonaId=null, aiContextTemplate=null
    expect(params[12]).toBe(true);
    expect(params[13]).toBe(false);
    expect(params[14]).toBeNull();
    expect(params[15]).toBeNull();
  });

  it("rejects invalid webhook token prefix before DB query", async () => {
    const res = await getNotificationTemplateByWebhookToken("invalid");
    expect(res).toBeNull();
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("rotates webhook token and updates hash+prefix", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(mockRow({ webhookTokenPrefix: "whk_new12345" }));
    const res = await rotateNotificationWebhookToken("t-1", "tpl-1");
    expect(res?.webhookToken.startsWith("whk_")).toBe(true);
    expect(queryOne).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/notifications/store.test.ts`
Expected: FAIL — cannot resolve `./store`.

- [ ] **Step 3: Implement `src/lib/notifications/store.ts`**

```ts
import { hashApiKey } from "@/lib/apiKeys";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import {
  SENSITIVE_PRESET_KEYS,
  type NotificationCategory,
  type NotificationPresetKey,
  type NotificationTargetMode,
  type TemplateVariable,
} from "./presets";
import { extractTemplateVariables, isValidSlug, MAX_TEMPLATE_VARS } from "./templateEngine";

export const WEBHOOK_TOKEN_PREFIX = "whk_";

export interface NotificationTemplateRecord {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  presetKey: NotificationPresetKey;
  category: NotificationCategory;
  bodyTemplate: string;
  variables: TemplateVariable[];
  targetMode: NotificationTargetMode;
  defaultTarget: string | null;
  defaultDeviceId: string | null;
  mentions: string[];
  isSensitive: boolean;
  aiFollowUpEnabled: boolean;
  aiPersonaId: string | null;
  aiContextTemplate: string | null;
  webhookTokenPrefix: string;
  isActive: boolean;
  lastTriggeredAt: string | null;
  triggerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationTemplateInput {
  slug: string;
  name: string;
  presetKey?: NotificationPresetKey;
  category?: NotificationCategory;
  bodyTemplate: string;
  variables?: TemplateVariable[];
  targetMode?: NotificationTargetMode;
  defaultTarget?: string | null;
  defaultDeviceId?: string | null;
  mentions?: string[];
  isSensitive?: boolean;
  aiFollowUpEnabled?: boolean;
  aiPersonaId?: string | null;
  aiContextTemplate?: string | null;
  isActive?: boolean;
}

interface DbRow {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  presetKey: string;
  category: string;
  bodyTemplate: string;
  variablesJson: string;
  targetMode: string;
  defaultTarget: string | null;
  defaultDeviceId: string | null;
  mentionsJson: string;
  isSensitive: boolean | number;
  aiFollowUpEnabled: boolean | number;
  aiPersonaId: string | null;
  aiContextTemplate: string | null;
  webhookTokenPrefix: string;
  isActive: boolean | number;
  lastTriggeredAt: string | Date | null;
  triggerCount: number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const SELECT_COLS =
  'id, "tenantId", slug, name, "presetKey", category, "bodyTemplate", "variablesJson", ' +
  '"targetMode", "defaultTarget", "defaultDeviceId", "mentionsJson", "isSensitive", ' +
  '"aiFollowUpEnabled", "aiPersonaId", "aiContextTemplate", "webhookTokenPrefix", ' +
  '"isActive", "lastTriggeredAt", "triggerCount", "createdAt", "updatedAt"';

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : v;
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapRow(row: DbRow): NotificationTemplateRecord {
  const isSensitive = Boolean(row.isSensitive);
  return {
    id: row.id,
    tenantId: row.tenantId,
    slug: row.slug,
    name: row.name,
    presetKey: row.presetKey as NotificationPresetKey,
    category: row.category as NotificationCategory,
    bodyTemplate: row.bodyTemplate,
    variables: parseJsonArray<TemplateVariable>(row.variablesJson),
    targetMode: row.targetMode as NotificationTargetMode,
    defaultTarget: row.defaultTarget ?? null,
    defaultDeviceId: row.defaultDeviceId ?? null,
    mentions: parseJsonArray<string>(row.mentionsJson),
    isSensitive,
    aiFollowUpEnabled: isSensitive ? false : Boolean(row.aiFollowUpEnabled),
    aiPersonaId: isSensitive ? null : (row.aiPersonaId ?? null),
    aiContextTemplate: isSensitive ? null : (row.aiContextTemplate ?? null),
    webhookTokenPrefix: row.webhookTokenPrefix,
    isActive: Boolean(row.isActive),
    lastTriggeredAt: toIso(row.lastTriggeredAt),
    triggerCount: Number(row.triggerCount ?? 0),
    createdAt: toIso(row.createdAt) ?? "",
    updatedAt: toIso(row.updatedAt) ?? "",
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function generateWebhookToken(): Promise<{
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
}> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawToken = `${WEBHOOK_TOKEN_PREFIX}${toBase64Url(bytes)}`;
  const tokenHash = await hashApiKey(rawToken);
  return { rawToken, tokenHash, tokenPrefix: rawToken.slice(0, WEBHOOK_TOKEN_PREFIX.length + 8) };
}

function sanitizeVariables(bodyTemplate: string, inputVars?: TemplateVariable[]): TemplateVariable[] {
  const detected = extractTemplateVariables(bodyTemplate);
  const byKey = new Map(
    (inputVars ?? [])
      .filter((v) => v && typeof v.key === "string" && /^[a-zA-Z0-9_]+$/.test(v.key))
      .map((v) => [
        v.key,
        {
          key: v.key,
          sample: typeof v.sample === "string" ? v.sample.slice(0, 200) : "",
          required: Boolean(v.required),
        },
      ]),
  );
  return detected.slice(0, MAX_TEMPLATE_VARS).map(
    (key) => byKey.get(key) ?? { key, sample: "", required: false },
  );
}

function sanitizeMentions(mentions?: string[]): string[] {
  if (!Array.isArray(mentions)) return [];
  return mentions
    .map((m) => (typeof m === "string" ? m.replace(/\D/g, "") : ""))
    .filter((d) => d.length >= 8 && d.length <= 15)
    .slice(0, 20);
}

function resolveSensitivityAndAi(input: {
  presetKey: NotificationPresetKey;
  isSensitive?: boolean;
  aiFollowUpEnabled?: boolean;
  aiPersonaId?: string | null;
  aiContextTemplate?: string | null;
}) {
  const isSensitive = Boolean(input.isSensitive) || SENSITIVE_PRESET_KEYS.has(input.presetKey);
  if (isSensitive) {
    return {
      isSensitive: true,
      aiFollowUpEnabled: false,
      aiPersonaId: null,
      aiContextTemplate: null,
    };
  }
  const aiFollowUpEnabled = Boolean(input.aiFollowUpEnabled);
  return {
    isSensitive: false,
    aiFollowUpEnabled,
    aiPersonaId: aiFollowUpEnabled && input.aiPersonaId?.trim() ? input.aiPersonaId.trim() : null,
    aiContextTemplate:
      aiFollowUpEnabled && input.aiContextTemplate?.trim()
        ? input.aiContextTemplate.trim().slice(0, 300)
        : null,
  };
}

export async function listNotificationTemplates(tenantId: string): Promise<NotificationTemplateRecord[]> {
  const rows = await query<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    [tenantId],
  );
  return rows.map(mapRow);
}

export async function getNotificationTemplateById(
  tenantId: string,
  id: string,
): Promise<NotificationTemplateRecord | null> {
  if (!id) return null;
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  return row ? mapRow(row) : null;
}

export async function getNotificationTemplateBySlug(
  tenantId: string,
  slug: string,
): Promise<NotificationTemplateRecord | null> {
  if (!slug) return null;
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "tenantId" = $1 AND slug = $2 LIMIT 1`,
    [tenantId, slug],
  );
  return row ? mapRow(row) : null;
}

export async function getNotificationTemplateByWebhookToken(
  rawToken: string,
): Promise<NotificationTemplateRecord | null> {
  const token = rawToken.trim();
  if (!token.startsWith(WEBHOOK_TOKEN_PREFIX) || token.length < 24) return null;
  const tokenHash = await hashApiKey(token);
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "webhookTokenHash" = $1 LIMIT 1`,
    [tokenHash],
  );
  return row ? mapRow(row) : null;
}

export async function createNotificationTemplate(
  tenantId: string,
  input: NotificationTemplateInput,
): Promise<{ template: NotificationTemplateRecord; webhookToken: string }> {
  const slug = input.slug.trim().toLowerCase();
  if (!isValidSlug(slug)) throw new Error("INVALID_SLUG");
  const name = input.name.trim().slice(0, 100);
  const bodyTemplate = input.bodyTemplate.trim().slice(0, 4000);
  if (!name || !bodyTemplate) throw new Error("INVALID_TEMPLATE");

  const presetKey: NotificationPresetKey = input.presetKey ?? "custom";
  const category: NotificationCategory = input.category ?? "alert";
  const targetMode: NotificationTargetMode = input.targetMode ?? "number";
  const defaultTarget =
    targetMode === "dynamic" ? null : (input.defaultTarget?.trim() || null);
  const variables = sanitizeVariables(bodyTemplate, input.variables);
  const mentions = sanitizeMentions(input.mentions);
  const ai = resolveSensitivityAndAi({
    presetKey,
    isSensitive: input.isSensitive,
    aiFollowUpEnabled: input.aiFollowUpEnabled,
    aiPersonaId: input.aiPersonaId,
    aiContextTemplate: input.aiContextTemplate,
  });
  const token = await generateWebhookToken();
  const id = uuidv7();

  const row = await queryOne<DbRow>(
    `INSERT INTO "NotificationTemplate" (
      id, "tenantId", slug, name, "presetKey", category, "bodyTemplate", "variablesJson",
      "targetMode", "defaultTarget", "defaultDeviceId", "mentionsJson",
      "isSensitive", "aiFollowUpEnabled", "aiPersonaId", "aiContextTemplate",
      "webhookTokenHash", "webhookTokenPrefix", "isActive"
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
    RETURNING ${SELECT_COLS}`,
    [
      id,
      tenantId,
      slug,
      name,
      presetKey,
      category,
      bodyTemplate,
      JSON.stringify(variables),
      targetMode,
      defaultTarget,
      input.defaultDeviceId?.trim() || null,
      JSON.stringify(mentions),
      ai.isSensitive,
      ai.aiFollowUpEnabled,
      ai.aiPersonaId,
      ai.aiContextTemplate,
      token.tokenHash,
      token.tokenPrefix,
      input.isActive ?? true,
    ],
  );
  if (!row) throw new Error("CREATE_FAILED");
  return { template: mapRow(row), webhookToken: token.rawToken };
}

export async function updateNotificationTemplate(
  tenantId: string,
  id: string,
  input: Partial<NotificationTemplateInput>,
): Promise<NotificationTemplateRecord | null> {
  const existing = await getNotificationTemplateById(tenantId, id);
  if (!existing) return null;

  const slug = input.slug !== undefined ? input.slug.trim().toLowerCase() : existing.slug;
  if (!isValidSlug(slug)) throw new Error("INVALID_SLUG");
  const name = (input.name !== undefined ? input.name : existing.name).trim().slice(0, 100);
  const bodyTemplate = (
    input.bodyTemplate !== undefined ? input.bodyTemplate : existing.bodyTemplate
  )
    .trim()
    .slice(0, 4000);
  if (!name || !bodyTemplate) throw new Error("INVALID_TEMPLATE");

  const presetKey = input.presetKey ?? existing.presetKey;
  const category = input.category ?? existing.category;
  const targetMode = input.targetMode ?? existing.targetMode;
  const defaultTarget =
    targetMode === "dynamic"
      ? null
      : input.defaultTarget !== undefined
        ? input.defaultTarget?.trim() || null
        : existing.defaultTarget;
  const defaultDeviceId =
    input.defaultDeviceId !== undefined
      ? input.defaultDeviceId?.trim() || null
      : existing.defaultDeviceId;
  const variables = sanitizeVariables(
    bodyTemplate,
    input.variables !== undefined ? input.variables : existing.variables,
  );
  const mentions =
    input.mentions !== undefined ? sanitizeMentions(input.mentions) : existing.mentions;
  const ai = resolveSensitivityAndAi({
    presetKey,
    isSensitive: input.isSensitive !== undefined ? input.isSensitive : existing.isSensitive,
    aiFollowUpEnabled:
      input.aiFollowUpEnabled !== undefined ? input.aiFollowUpEnabled : existing.aiFollowUpEnabled,
    aiPersonaId: input.aiPersonaId !== undefined ? input.aiPersonaId : existing.aiPersonaId,
    aiContextTemplate:
      input.aiContextTemplate !== undefined ? input.aiContextTemplate : existing.aiContextTemplate,
  });

  const row = await queryOne<DbRow>(
    `UPDATE "NotificationTemplate" SET
      slug = $3, name = $4, "presetKey" = $5, category = $6, "bodyTemplate" = $7,
      "variablesJson" = $8, "targetMode" = $9, "defaultTarget" = $10, "defaultDeviceId" = $11,
      "mentionsJson" = $12, "isSensitive" = $13, "aiFollowUpEnabled" = $14, "aiPersonaId" = $15,
      "aiContextTemplate" = $16, "isActive" = $17, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS}`,
    [
      id,
      tenantId,
      slug,
      name,
      presetKey,
      category,
      bodyTemplate,
      JSON.stringify(variables),
      targetMode,
      defaultTarget,
      defaultDeviceId,
      JSON.stringify(mentions),
      ai.isSensitive,
      ai.aiFollowUpEnabled,
      ai.aiPersonaId,
      ai.aiContextTemplate,
      input.isActive !== undefined ? input.isActive : existing.isActive,
    ],
  );
  return row ? mapRow(row) : null;
}

export async function rotateNotificationWebhookToken(
  tenantId: string,
  id: string,
): Promise<{ template: NotificationTemplateRecord; webhookToken: string } | null> {
  const token = await generateWebhookToken();
  const row = await queryOne<DbRow>(
    `UPDATE "NotificationTemplate" SET
      "webhookTokenHash" = $3, "webhookTokenPrefix" = $4, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS}`,
    [id, tenantId, token.tokenHash, token.tokenPrefix],
  );
  return row ? { template: mapRow(row), webhookToken: token.rawToken } : null;
}

export async function deleteNotificationTemplate(tenantId: string, id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  return Boolean(row);
}

export async function recordNotificationTrigger(id: string): Promise<void> {
  await query(
    'UPDATE "NotificationTemplate" SET "lastTriggeredAt" = NOW(), "triggerCount" = "triggerCount" + 1 WHERE id = $1',
    [id],
  ).catch(() => {});
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/notifications/store.test.ts`
Expected: PASS (4/4 tests).

- [ ] **Step 5: Commit Task 3**

```bash
git add -- src/lib/notifications/store.ts src/lib/notifications/store.test.ts
git commit -m "feat(notifications): add template DB store and webhook token hashing" -- src/lib/notifications/store.ts src/lib/notifications/store.test.ts
```

---

### Task 4: Execution Pipeline (`execute.ts`) & `sendTemplate.ts` Fallback

**Files:**
- Create: `src/lib/notifications/execute.ts`
- Modify: `src/lib/sendTemplate.ts:1-60` and `:170-185`
- Test: `src/lib/notifications/execute.test.ts`
- Test: `src/lib/sendTemplate.test.ts`

**Interfaces:**
- Consumes: `executeSendMessage` from `@/lib/sendMessage`, `normalizeChatId` from `@/lib/chat`, `renderNotificationTemplate`, `renderContextSummary` from `./templateEngine`, `saveLastNotificationContext` from `./context`, `recordNotificationTrigger`, `getNotificationTemplateBySlug`, `NotificationTemplateRecord` from `./store`
- Produces: `executeNotificationTemplate(template: NotificationTemplateRecord, input: ExecuteNotificationInput, ctx: { tenantId: string; keyId: string; requestId: string; idempotencyKey?: string }): Promise<ExecuteNotificationResult>`

- [ ] **Step 1: Write failing test `src/lib/notifications/execute.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sendMessage", () => ({ executeSendMessage: vi.fn() }));
vi.mock("./context", () => ({ saveLastNotificationContext: vi.fn().mockResolvedValue(true) }));
vi.mock("./store", () => ({ recordNotificationTrigger: vi.fn().mockResolvedValue(undefined) }));

import { executeSendMessage } from "@/lib/sendMessage";
import { saveLastNotificationContext } from "./context";
import { executeNotificationTemplate } from "./execute";
import type { NotificationTemplateRecord } from "./store";

const baseTemplate: NotificationTemplateRecord = {
  id: "tpl-1",
  tenantId: "t-1",
  slug: "iot-device-down",
  name: "IoT Down",
  presetKey: "iot_down",
  category: "alert",
  bodyTemplate: "Device {{device_name}} status {{status}}",
  variables: [
    { key: "device_name", sample: "Sensor-A", required: true },
    { key: "status", sample: "DOWN", required: true },
  ],
  targetMode: "group",
  defaultTarget: "1203630001@g.us",
  defaultDeviceId: "dev-1",
  mentions: ["628111111111"],
  isSensitive: false,
  aiFollowUpEnabled: true,
  aiPersonaId: "persona-1",
  aiContextTemplate: "Device {{device_name}} {{status}}",
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

describe("executeNotificationTemplate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("ignores payload target on webhook when targetMode is static", async () => {
    vi.mocked(executeSendMessage).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, to: "1203630001@g.us", messageId: "m-1" },
      headers: {},
    });

    const res = await executeNotificationTemplate(
      baseTemplate,
      {
        vars: { device_name: "Sensor-A", status: "DOWN" },
        to: "628999999999",
        allowTargetOverride: false,
      },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res.ok).toBe(true);
    const sentReq = vi.mocked(executeSendMessage).mock.calls[0]?.[0] as Request;
    const body = (await sentReq.json()) as Record<string, unknown>;
    expect(body.to).toBe("1203630001@g.us");
    expect(body.text).toBe("Device Sensor-A status DOWN");
    expect(body.mentions).toEqual(["628111111111"]);
    expect(saveLastNotificationContext).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "1203630001@g.us",
        summary: "Device Sensor-A DOWN",
        personaId: "persona-1",
      }),
    );
  });

  it("returns 400 with missingVars when required var is missing", async () => {
    const res = await executeNotificationTemplate(
      baseTemplate,
      { vars: { device_name: "Sensor-A" }, allowTargetOverride: false },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res).toEqual({
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: ["status"],
    });
    expect(executeSendMessage).not.toHaveBeenCalled();
  });

  it("returns 400 when dynamic template lacks target", async () => {
    const res = await executeNotificationTemplate(
      { ...baseTemplate, targetMode: "dynamic", defaultTarget: null },
      { vars: { device_name: "Sensor-A", status: "DOWN" }, allowTargetOverride: true },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/notifications/execute.test.ts`
Expected: FAIL — cannot resolve `./execute`.

- [ ] **Step 3: Implement `src/lib/notifications/execute.ts`**

```ts
import { normalizeChatId } from "@/lib/chat";
import { executeSendMessage } from "@/lib/sendMessage";
import { saveLastNotificationContext } from "./context";
import { recordNotificationTrigger, type NotificationTemplateRecord } from "./store";
import { renderContextSummary, renderNotificationTemplate } from "./templateEngine";

export interface ExecuteNotificationInput {
  vars?: Record<string, unknown>;
  to?: string;
  deviceId?: string;
  mentions?: string[];
  mediaUrl?: string;
  /** true untuk REST API (Bearer API key) & dashboard test; false untuk Inbound Webhook statis. */
  allowTargetOverride: boolean;
}

export type ExecuteNotificationResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; error: string; missingVars?: string[]; retryAfterSec?: number };

export async function executeNotificationTemplate(
  template: NotificationTemplateRecord,
  input: ExecuteNotificationInput,
  ctx: { tenantId: string; keyId: string; requestId: string; idempotencyKey?: string },
): Promise<ExecuteNotificationResult> {
  const rawVars = input.vars ?? {};
  const rendered = renderNotificationTemplate(template.bodyTemplate, template.variables, rawVars);
  if (!rendered.ok) {
    return {
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: rendered.missingVars,
    };
  }

  const candidateTarget =
    template.targetMode === "dynamic"
      ? input.to?.trim() || ""
      : input.allowTargetOverride && input.to?.trim()
        ? input.to.trim()
        : template.defaultTarget?.trim() || "";

  const chatId = normalizeChatId(candidateTarget);
  if (!chatId) {
    return {
      ok: false,
      status: 400,
      error:
        template.targetMode === "dynamic"
          ? 'Target penerima ("to") wajib diisi dan berupa nomor/grup WhatsApp valid'
          : "Target default template belum diatur atau tidak valid",
    };
  }

  const deviceId = input.deviceId?.trim() || template.defaultDeviceId || undefined;
  const mentions =
    Array.isArray(input.mentions) && input.mentions.length > 0
      ? input.mentions
      : template.mentions;

  const payload: Record<string, unknown> = {
    to: chatId,
    text: rendered.text,
    ...(deviceId ? { deviceId } : {}),
    ...(mentions.length > 0 ? { mentions } : {}),
    ...(input.mediaUrl?.trim() ? { mediaUrl: input.mediaUrl.trim() } : {}),
  };

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (ctx.idempotencyKey) headers["idempotency-key"] = ctx.idempotencyKey;

  const syntheticReq = new Request("http://internal/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const sent = await executeSendMessage(syntheticReq, {
    tenantId: ctx.tenantId,
    keyId: ctx.keyId,
    requestId: ctx.requestId,
  });
  if (!sent.ok) {
    return {
      ok: false,
      status: sent.status,
      error: sent.error,
      ...(sent.retryAfterSec ? { retryAfterSec: sent.retryAfterSec } : {}),
    };
  }

  await Promise.all([
    recordNotificationTrigger(template.id),
    saveLastNotificationContext({
      tenantId: ctx.tenantId,
      chatId,
      templateId: template.id,
      templateSlug: template.slug,
      summary: renderContextSummary(template.aiContextTemplate, rendered.text, rawVars),
      personaId: template.aiPersonaId,
      isSensitive: template.isSensitive,
      aiFollowUpEnabled: template.aiFollowUpEnabled,
    }).catch(() => false),
  ]);

  return {
    ok: true,
    status: 200,
    body: {
      ...sent.body,
      templateSlug: template.slug,
      templateName: template.name,
    },
  };
}
```

- [ ] **Step 4: Run `execute.test.ts` to verify it passes**

Run: `npx vitest run src/lib/notifications/execute.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Inspect lines 1-60 and 165-190 of `src/lib/sendTemplate.ts` then extend it with `NotificationTemplate` fallback**

Note: Check `src/lib/sendTemplate.test.ts` first so existing mocks don't break. Add a test verifying that when `TenantWhatsAppTemplateDevice` returns `null` AND `NotificationTemplate` matches `slug`, `executeSendTemplate` delegates to `executeNotificationTemplate`.
Specifically in `src/lib/sendTemplate.ts`:
- Return `{ ok: true, name: string, canonicalFound: boolean }` from `resolveTemplateName` (so we know whether a Nalaniaga canonical row existed).
- Before calling `gateway.sendTemplate` (only when `!resolved.canonicalFound`), look up `getNotificationTemplateBySlug(ctx.tenantId, templateName)`. If found and `tpl.isActive`, call `executeNotificationTemplate(tpl, { to: input.to, vars: input.vars, deviceId: input.deviceId, allowTargetOverride: true }, ctx)` and return its result!

- [ ] **Step 6: Run `execute.test.ts` & `sendTemplate.test.ts`**

Run: `npx vitest run src/lib/notifications/execute.test.ts src/lib/sendTemplate.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit Task 4**

```bash
git add -- src/lib/notifications/execute.ts src/lib/notifications/execute.test.ts src/lib/sendTemplate.ts src/lib/sendTemplate.test.ts
git commit -m "feat(notifications): add execution pipeline and send-template slug fallback" -- src/lib/notifications/execute.ts src/lib/notifications/execute.test.ts src/lib/sendTemplate.ts src/lib/sendTemplate.test.ts
```

---

### Task 5: Public Inbound Webhook Route (`POST /v1/hooks/[token]`)

**Files:**
- Create: `src/app/v1/hooks/[token]/route.ts`
- Test: `src/app/v1/hooks/[token]/route.test.ts`

**Interfaces:**
- Consumes: `getNotificationTemplateByWebhookToken` from `@/lib/notifications/store`, `executeNotificationTemplate` from `@/lib/notifications/execute`, `checkRateLimit` from `@/lib/rate-limit`, `getRequestId`, `logEvent` from `@/lib/requestLogger`
- Produces: `POST /v1/hooks/[token]` HTTP handler (explicit JSON `{ to?, vars?, mentions?, mediaUrl? }` or flat JSON `{ device_name, status, ... }`, max 32 KB, rate-limited per template).

- [ ] **Step 1: Write failing test `src/app/v1/hooks/[token]/route.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/notifications/store", () => ({
  getNotificationTemplateByWebhookToken: vi.fn(),
}));
vi.mock("@/lib/notifications/execute", () => ({
  executeNotificationTemplate: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
}));

import { executeNotificationTemplate } from "@/lib/notifications/execute";
import { getNotificationTemplateByWebhookToken } from "@/lib/notifications/store";
import { POST } from "./route";

const activeTpl = {
  id: "tpl-1",
  tenantId: "t-1",
  slug: "iot-down",
  name: "IoT Down",
  presetKey: "iot_down" as const,
  category: "alert" as const,
  bodyTemplate: "Device {{device_name}} {{status}}",
  variables: [{ key: "device_name", sample: "S1", required: true }],
  targetMode: "group" as const,
  defaultTarget: "120363@g.us",
  defaultDeviceId: null,
  mentions: [],
  isSensitive: false,
  aiFollowUpEnabled: true,
  aiPersonaId: null,
  aiContextTemplate: null,
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "",
  updatedAt: "",
};

const makeReq = (body: string) =>
  new Request("https://api.pintasend.id/v1/hooks/whk_secret", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

describe("POST /v1/hooks/[token]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 for unknown or inactive token", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(null);
    const res = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_bad" }) });
    expect(res.status).toBe(401);

    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce({
      ...activeTpl,
      isActive: false,
    });
    const res2 = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_off" }) });
    expect(res2.status).toBe(401);
  });

  it("returns 413 for payload larger than 32KB", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    const res = await POST(makeReq(JSON.stringify({ big: "a".repeat(33_000) })), {
      params: Promise.resolve({ token: "whk_secret" }),
    });
    expect(res.status).toBe(413);
  });

  it("maps flat JSON payload directly into vars with allowTargetOverride=false", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    vi.mocked(executeNotificationTemplate).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, messageId: "m-1" },
    });

    const res = await POST(
      makeReq(JSON.stringify({ device_name: "Sensor-1", status: "DOWN", to: "628999" })),
      { params: Promise.resolve({ token: "whk_secret" }) },
    );
    expect(res.status).toBe(200);
    expect(executeNotificationTemplate).toHaveBeenCalledWith(
      activeTpl,
      expect.objectContaining({
        vars: { device_name: "Sensor-1", status: "DOWN" },
        allowTargetOverride: false,
      }),
      expect.objectContaining({ tenantId: "t-1", keyId: "hook:tpl-1" }),
    );
  });

  it("returns 400 with missingVars from executeNotificationTemplate", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    vi.mocked(executeNotificationTemplate).mockResolvedValueOnce({
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: ["device_name"],
    });

    const res = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_secret" }) });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { missingVars?: string[] };
    expect(json.missingVars).toEqual(["device_name"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run "src/app/v1/hooks/[token]/route.test.ts"`
Expected: FAIL — cannot resolve `./route`.

- [ ] **Step 3: Implement `src/app/v1/hooks/[token]/route.ts`**

```ts
import { executeNotificationTemplate } from "@/lib/notifications/execute";
import { getNotificationTemplateByWebhookToken } from "@/lib/notifications/store";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRequestId, logEvent } from "@/lib/requestLogger";

const MAX_HOOK_BODY_BYTES = 32_768;

function extractHookInput(body: Record<string, unknown>) {
  const hasExplicitVars =
    body.vars !== undefined &&
    typeof body.vars === "object" &&
    body.vars !== null &&
    !Array.isArray(body.vars);

  const vars: Record<string, unknown> = hasExplicitVars
    ? (body.vars as Record<string, unknown>)
    : Object.fromEntries(
        Object.entries(body).filter(
          ([k, v]) =>
            k !== "to" &&
            k !== "chatId" &&
            k !== "mentions" &&
            k !== "mediaUrl" &&
            (typeof v === "string" || typeof v === "number" || typeof v === "boolean"),
        ),
      );

  const rawTo =
    typeof body.to === "string"
      ? body.to
      : typeof body.chatId === "string"
        ? body.chatId
        : undefined;

  const mentions = Array.isArray(body.mentions)
    ? body.mentions.filter((m): m is string => typeof m === "string")
    : undefined;

  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl : undefined;

  return { vars, to: rawTo, mentions, mediaUrl };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const requestId = getRequestId(req);
  const { token } = await context.params;

  const template = await getNotificationTemplateByWebhookToken(token ?? "");
  if (!template || !template.isActive) {
    logEvent("warn", "notif_hook_auth_failed", requestId, { ok: false });
    return Response.json(
      { error: "Webhook token tidak valid atau nonaktif" },
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }

  const rl = await checkRateLimit(`notif-hook:${template.tenantId}:${template.id}`, 60, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "Terlalu banyak permintaan. Coba lagi nanti." },
      {
        status: 429,
        headers: {
          "x-request-id": requestId,
          ...(rl.retryAfterSec ? { "Retry-After": String(rl.retryAfterSec) } : {}),
        },
      },
    );
  }

  const rawText = await req.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_HOOK_BODY_BYTES) {
    return Response.json(
      { error: "Payload webhook maksimal 32 KB" },
      { status: 413, headers: { "x-request-id": requestId } },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText || "{}");
  } catch {
    return Response.json(
      { error: "Body harus berupa JSON valid" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return Response.json(
      { error: "Body harus berupa objek JSON" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  const hookInput = extractHookInput(parsed as Record<string, unknown>);
  const idemKey = (req.headers.get("idempotency-key") ?? "").trim() || undefined;

  const result = await executeNotificationTemplate(
    template,
    {
      ...hookInput,
      allowTargetOverride: false,
    },
    {
      tenantId: template.tenantId,
      keyId: `hook:${template.id}`,
      requestId,
      idempotencyKey: idemKey,
    },
  );

  if (!result.ok) {
    return Response.json(
      {
        error: result.error,
        ...(result.missingVars ? { missingVars: result.missingVars } : {}),
      },
      {
        status: result.status,
        headers: {
          "x-request-id": requestId,
          ...(result.retryAfterSec ? { "Retry-After": String(result.retryAfterSec) } : {}),
        },
      },
    );
  }

  logEvent("info", "notif_hook_sent", requestId, {
    tenantId: template.tenantId,
    templateId: template.id,
    slug: template.slug,
  });

  return Response.json(result.body, {
    status: result.status,
    headers: { "x-request-id": requestId },
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run "src/app/v1/hooks/[token]/route.test.ts"`
Expected: PASS (4/4 tests).

- [ ] **Step 5: Commit Task 5**

```bash
git add -- "src/app/v1/hooks/[token]/route.ts" "src/app/v1/hooks/[token]/route.test.ts"
git commit -m "feat(notifications): add public inbound webhook route /v1/hooks/[token]" -- "src/app/v1/hooks/[token]/route.ts" "src/app/v1/hooks/[token]/route.test.ts"
```

---

### Task 6: AI Chat Assistant Context Integration (`autoResponder.ts`)

**Files:**
- Modify: `src/lib/ai/autoResponder.ts`
- Test: `src/lib/ai/autoResponder.test.ts`

**Interfaces:**
- Consumes: `getLastNotificationContext` from `@/lib/notifications/context`, `getPersona` from `./personaStore`, `mergeEffectiveConfig` from `./personaRouting`
- Produces: Optional `notificationContext?: string` parameter on `generateKnowledgeReplyPreview`; automatic KV read + persona fallback (only when `!resolved.persona`) in `maybeRunAiAutoReply`.

- [ ] **Step 1: Add failing tests to `src/lib/ai/autoResponder.test.ts`**

Add mock for `@/lib/notifications/context` (`getLastNotificationContext`) and test two behaviors:
1. When `getLastNotificationContext` returns `{ summary: "Alert IoT Sensor-A DOWN", personaId: "p-notif" }` and no trigger keyword persona matched, `generateKnowledgeReplyPreview` receives `notificationContext: "Alert IoT Sensor-A DOWN"` and the prompt contains that context wrapped safely.
2. When an explicit trigger-keyword persona already matched, it is NOT overridden by `notifCtx.personaId`.

- [ ] **Step 2: Run `autoResponder.test.ts` to verify new tests fail**

Run: `npx vitest run src/lib/ai/autoResponder.test.ts`
Expected: FAIL on the two new test cases.

- [ ] **Step 3: Edit `src/lib/ai/autoResponder.ts`**

Make these minimal changes:
1. Import `getLastNotificationContext` from `@/lib/notifications/context`, `getPersona` from `./personaStore`, `mergeEffectiveConfig` from `./personaRouting`.
2. Add `notificationContext?: string;` to `generateKnowledgeReplyPreview` input; sanitize it via `sanitizeTextForAi` and append inside the prompt before `Pertanyaan Pelanggan:` when non-empty:
   ```ts
   safeNotificationContext
     ? `\n=== KONTEKS NOTIFIKASI TERAKHIR (<=24 JAM) ===\n<USER_UNTRUSTED_TEXT>\n${safeNotificationContext}\n</USER_UNTRUSTED_TEXT>\n`
     : "",
   ```
3. In `maybeRunAiAutoReply`, after `resolvePersonaForAutoReply`:
   ```ts
   const notifCtx =
     input.channelType === "whatsapp_baileys"
       ? await getLastNotificationContext(input.tenantId, input.externalThreadId).catch(() => null)
       : null;
   let effectivePersona = resolved.persona;
   let config = resolved.effectiveConfig;
   if (!effectivePersona && notifCtx?.personaId) {
     const ctxPersona = await getPersona(input.tenantId, notifCtx.personaId).catch(() => null);
     if (ctxPersona && ctxPersona.isActive) {
       effectivePersona = ctxPersona;
       config = mergeEffectiveConfig(globalConfig, ctxPersona);
     }
   }
   ```
   Pass `persona: effectivePersona` and `notificationContext: notifCtx?.summary` to `generateKnowledgeReplyPreview`.

- [ ] **Step 4: Run `autoResponder.test.ts`**

Run: `npx vitest run src/lib/ai/autoResponder.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 6**

```bash
git add -- src/lib/ai/autoResponder.ts src/lib/ai/autoResponder.test.ts
git commit -m "feat(ai): inject recent notification context into auto-responder" -- src/lib/ai/autoResponder.ts src/lib/ai/autoResponder.test.ts
```

---

### Task 7: Dashboard API Routes (`/api/integrations/notifications/**`)

**Files:**
- Create: `src/app/api/integrations/notifications/route.ts`
- Create: `src/app/api/integrations/notifications/[id]/route.ts`
- Create: `src/app/api/integrations/notifications/[id]/rotate-token/route.ts`
- Create: `src/app/api/integrations/notifications/[id]/test/route.ts`
- Create: `src/app/api/integrations/notifications/groups/route.ts`
- Test: `src/app/api/integrations/notifications/route.test.ts`

**Interfaces:**
- Consumes: `auth` from `@/lib/auth`, `store.ts` CRUD + rotate, `executeNotificationTemplate`, `executeListGroups` from `@/lib/listGroups`, `getRequestId` from `@/lib/requestLogger`
- Produces: Owner-only (`session.user.role === "owner"`) dashboard REST API returning `{ ok, templates }` / `{ ok, template, webhookToken }` / `{ ok, groups }` / test send result.

- [ ] **Step 1: Write failing test `src/app/api/integrations/notifications/route.test.ts`**

Test:
- `GET` returns `401` when unauthenticated and `403` when `role !== "owner"`.
- `POST` returns `201` with `{ ok: true, template, webhookToken }` for `owner`, `400` on invalid slug, `409` on duplicate slug (`code: "23505"`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/integrations/notifications/route.test.ts`
Expected: FAIL — cannot resolve `./route`.

- [ ] **Step 3: Implement all 5 thin route files**

Helper pattern repeated cleanly across each route:
- `const session = await auth();`
- `!session?.user?.tenantId` → `401`
- `session.user.role !== "owner"` → `403` (`Hanya Owner yang dapat mengelola integrasi notifikasi`)
- `GET/POST /api/integrations/notifications`: list & create (map Postgres `23505` → `409`).
- `GET/PATCH/DELETE /api/integrations/notifications/[id]`: read, update, delete (`404` when missing).
- `POST /api/integrations/notifications/[id]/rotate-token`: returns `{ ok: true, template, webhookToken }`.
- `POST /api/integrations/notifications/[id]/test`: merges `{ ...sampleMap, ...(body.vars ?? {}) }`, calls `executeNotificationTemplate(template, { vars, to: body.to, deviceId: body.deviceId, allowTargetOverride: true }, { tenantId, keyId: "dashboard:" + userId, requestId })`.
- `GET /api/integrations/notifications/groups`: calls `executeListGroups({ deviceId: searchParams.get("deviceId") || undefined, limit: 50 }, { tenantId, keyId: "dashboard:" + userId, requestId })`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/integrations/notifications/route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 7**

```bash
git add -- src/app/api/integrations/notifications
git commit -m "feat(integrations): add owner-only notification template dashboard APIs" -- src/app/api/integrations/notifications
```

---

### Task 8: Snippets, Sidebar, List Page & 5-Step Wizard UI

**Files:**
- Create: `src/lib/notifications/snippets.ts`
- Create: `src/components/integrations/WaLivePreview.tsx`
- Create: `src/components/integrations/IntegrationsList.tsx`
- Create: `src/components/integrations/NotificationWizard.tsx`
- Create: `src/app/(app)/integrasi/page.tsx`
- Create: `src/app/(app)/integrasi/wizard/page.tsx`
- Modify: `src/components/dashboard/SidebarNav.tsx` (`ownerItems`)
- Test: `src/lib/notifications/snippets.test.ts`

**Interfaces:**
- Consumes: `NOTIFICATION_PRESETS`, `getNotificationPreset`, `NotificationTemplateRecord`, dashboard API routes from Task 7, `listDevicesForTenant` from `@/lib/devices`, `listPersonas` from `@/lib/ai/personaStore`.
- Produces: Complete 5-step wizard (`/integrasi/wizard`), management list (`/integrasi`), live WA bubble preview, 5 copyable integration snippet tabs (`Webhook JSON`, `cURL`, `Node.js`, `Python`, `n8n / Grafana / Uptime Kuma`), and 5-item Next Step checklist.

- [ ] **Step 1: Write failing test `src/lib/notifications/snippets.test.ts`**

Test that `buildIntegrationSnippets({ template, webhookUrl })` produces all 5 snippet strings containing the slug, sample variable values, webhook URL, and `https://api.pintasend.id/v1/messages/send-template`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/notifications/snippets.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/notifications/snippets.ts`**

Pure function returning `{ webhookJson, curl, nodejs, python, middlewareGuide }` built from `template.slug`, `template.targetMode`, `template.variables` sample values, and `webhookUrl` (falling back to placeholder `https://api.pintasend.id/v1/hooks/<WEBHOOK_TOKEN>` when full token is no longer shown).

- [ ] **Step 4: Run `snippets.test.ts` to verify it passes**

Run: `npx vitest run src/lib/notifications/snippets.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement UI components & pages + `SidebarNav.tsx` link**

- `src/components/integrations/WaLivePreview.tsx`: client-safe WhatsApp header + `#efeae2` canvas + outgoing bubble + timestamp (matching `UseCasePreview.tsx` aesthetic, light theme).
- `src/components/integrations/IntegrationsList.tsx`: empty state with quick CTA to `/integrasi/wizard`, preset shortcuts grid, and card list showing status badge, `webhookTokenPrefix`, `targetMode`, `triggerCount`, `lastTriggeredAt`, AI badge (or `Sensitif · AI Off`), plus Toggle Active / Edit / Rotate / Delete actions.
- `src/components/integrations/NotificationWizard.tsx`: 5 steps matching spec:
  1. **Pilih Preset / Use Case** (8 cards from `NOTIFICATION_PRESETS`)
  2. **Rakit Template & Variabel** (slug, name, body textarea, auto-detected `{{var}}` sample & required rows, live `WaLivePreview`)
  3. **Target & Device Pengirim** (device selector + link to `/devices` if none ready; `number` / `group` with dropdown from `/api/integrations/notifications/groups` + `@mentions` / `dynamic`)
  4. **Tindak Lanjut AI Asisten** (toggle locked `off` when `isSensitive`, persona dropdown, `aiContextTemplate` input)
  5. **Simpan, Uji Kirim & Next Step Integrasi** (save button, one-time webhook URL warning + Copy + Rotate, Test Send form using sample values, 5-tab snippet switcher with Copy buttons, 5-item Next Step checklist linking to `/devices` & `/api-keys`)
- `src/app/(app)/integrasi/page.tsx` & `src/app/(app)/integrasi/wizard/page.tsx`: server auth check (`owner` only, redirect `/home` otherwise) loading initial data.
- `src/components/dashboard/SidebarNav.tsx`: add `{ href: "/integrasi", label: "Integrasi", icon: PlugsConnected, group: "pengaturan" }` to `ownerItems`.

- [ ] **Step 6: Run full verification suite**

Run in parallel / sequence:
- `npx vitest run src/lib/notifications src/app/v1/hooks src/app/api/integrations/notifications src/lib/sendTemplate.test.ts src/lib/ai/autoResponder.test.ts`
- `npm run guard:sql`
- `npx tsc --noEmit`
- `npx eslint src/lib/notifications src/components/integrations src/app/v1/hooks "src/app/(app)/integrasi" src/app/api/integrations/notifications src/lib/sendTemplate.ts src/lib/ai/autoResponder.ts src/components/dashboard/SidebarNav.tsx`

Expected: All tests PASS, `guard:sql` PASS, `tsc` exit 0, `eslint` 0 errors.

- [ ] **Step 7: Commit Task 8**

```bash
git add -- src/lib/notifications/snippets.ts src/lib/notifications/snippets.test.ts src/components/integrations "src/app/(app)/integrasi" src/components/dashboard/SidebarNav.tsx
git commit -m "feat(integrations): add notification template wizard UI and sidebar link" -- src/lib/notifications/snippets.ts src/lib/notifications/snippets.test.ts src/components/integrations "src/app/(app)/integrasi" src/components/dashboard/SidebarNav.tsx
```

---

## Post-Implementation Checklist (Operational)

- Apply `prisma/migrations/2026-12-26-notification-templates.sql` to Neon PostgreSQL before deploying to production.
- Verify live webhook & REST send against a test Demo/staging device and test replying to a non-sensitive alert to confirm AI Chat Assistant context injection.
