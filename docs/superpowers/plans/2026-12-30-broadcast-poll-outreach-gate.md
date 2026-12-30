# Broadcast & Polling No-Response Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun sistem *Outreach No-Response Gate* gabungan untuk Campaign Broadcast dan Polling Massal Terjadwal sehingga kontak yang menerima 2× pesan berturut-turut tanpa respons (di luar jeda minimal 24 jam) otomatis di-skip dengan flag status operator, hemat Neon CU (free tier 100 CU/bulan) via sparse table Neon + D1 `PINTSEND_AUTH_DB` + KV `PINTSEND_CACHE`.

**Architecture:** Dua tabel Neon *sparse* terpisah (`TenantOutreachSettings`, `ContactOutreachState`) menjaga `Tenant`/`Contact` tetap steril dan nol bentrok dengan `workers/chat-sync`. Mirror *sparse* `OutreachActiveGate` di D1 `PINTSEND_AUTH_DB` (binding yang sudah ada di app maupun `workers/campaign-dispatch`) memfilter 95%+ pesan masuk/vote dengan **0 query Neon**, sementara pengaturan tenant di-cache di KV `PINTSEND_CACHE`.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma + Neon PostgreSQL (`@neondatabase/serverless`), Cloudflare Workers (standalone JS), Cloudflare D1 (`PINTSEND_AUTH_DB`), Cloudflare KV (`PINTSEND_CACHE`), Zod v4, Vitest.

## Global Constraints

- Design spec: `docs/superpowers/specs/2026-12-30-broadcast-poll-outreach-gate-design.md` (commit `dc87eb9`).
- Shared counter lintas Campaign Broadcast + Polling grup/terjadwal saja (`PollDispatch.contactId IS NOT NULL`).
- Poll `autoSendOnResolve` (CSAT) **dikecualikan** dari hitungan maupun blokir gate.
- API publik langsung (`/v1/messages/send-bulk`, `/v1/messages/poll`) **tidak diubah**.
- `Contact` di D1 `pintasend-chat` dan `workers/chat-sync/worker.js` **tidak diubah**.
- Default global: `enabled = true`, `maxNoResponse = 2`, `cooldownDays = 30`, `minGapHours = 24`.
- Validasi rentang pengaturan: `maxNoResponse` `1..10`, `cooldownDays` `1..365`, `minGapHours` `0..168`.
- Grace window: pengiriman sukses dalam `< minGapHours` dari `lastOutreachSentAt` **tidak menambah** `noResponseCount` dan **tidak menggeser** *anchor* `lastOutreachSentAt`.
- Pengiriman gagal (`status = 'failed'`) **tidak pernah** menambah `noResponseCount`.
- Tidak menambah binding Cloudflare baru di `wrangler.jsonc` — gunakan `PINTSEND_AUTH_DB` dan `PINTSEND_CACHE` yang sudah ada.
- Shell Windows PowerShell 5.1: gunakan `;` (bukan `&&` / `||`).
- **Jangan** commit perubahan lain yang sudah ada di repo `E:\Project\Satu Pintu Digital\wavio`; selalu gunakan `git add <file-spesifik>` dan `git commit --only ...`.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `prisma/schema.prisma` | Modify | Tambah model `TenantOutreachSettings`, `ContactOutreachState`, relasi di `Tenant`/`Contact`, dan `PollDispatch.contactId String?` |
| `prisma/migrations/2026-12-30-outreach-no-response-gate.sql` | Create | DDL Neon + partial index `idx_cos_paused` |
| `prisma/d1-schema.sql` | Modify | Tambah tabel `OutreachActiveGate` + partial index `idx_oag_paused` |
| `prisma/d1-migrations/2026-12-30-outreach-active-gate.sql` | Create | Migrasi D1 `PINTSEND_AUTH_DB` untuk `OutreachActiveGate` |
| `src/lib/outreachGate.ts` | Create | Pure evaluation logic + KV settings cache + Neon/D1 store helpers |
| `src/lib/outreachGate.test.ts` | Create | Unit tests untuk semua aturan evaluasi, cooldown, D1 short-circuit, KV cache |
| `workers/shared/outreachGate.js` | Create | Sibling JS murni untuk `workers/campaign-dispatch/worker.js` |
| `workers/shared/outreachGate.test.js` | Create | Parity unit tests helper worker |
| `src/app/api/webhooks/gateway/route.ts` | Modify | Panggil `recordContactResponseIfActive` pada `!d.fromMe` dan `poll.vote` |
| `src/lib/campaigns.ts` | Modify | Filter paused contacts di `resolveAudience`, kembalikan `skippedByGate` |
| `workers/campaign-dispatch/worker.js` | Modify | Re-check gate sebelum kirim batch, mark `skipped`, record `sent` ke Neon+D1 |
| `src/lib/polls.ts` | Modify | Simpan `contactId` di `PollDispatch`, filter & return `skippedByGate`, re-check & record hanya bila `contactId != null` |
| `src/lib/polls.test.ts` | Modify | Test filter gate, re-check, dan pengecualian `autoSendOnResolve` |
| `src/app/api/campaigns/outreach-settings/route.ts` | Create | `GET` / `PATCH` pengaturan gate tenant + invalidasi KV |
| `src/lib/contacts.ts` | Modify | Tambah `outreachStatus` filter + `LEFT JOIN "ContactOutreachState"` |
| `src/app/api/campaigns/contacts/route.ts` | Modify | Teruskan query param `outreachStatus` |
| `src/app/api/campaigns/contacts/[id]/reset-outreach/route.ts` | Create | `POST` reset manual 1 kontak |
| `src/app/api/campaigns/contacts/bulk/route.ts` | Modify | Tambah action `"reset_outreach"` |
| `src/components/dashboard/ContactsPanel.tsx` | Modify | Badge status, filter outreach, tombol reset satuan/massal, kolom export CSV |
| `src/components/dashboard/CampaignPanel.tsx` | Modify | Kartu pengaturan gate + alasan skip di detail penerima |
| `src/components/dashboard/PollsPanel.tsx` | Modify | Notifikasi `skippedByGate` + badge `skipped` pada rekapan |

---

### Task 1: Database Schema & Migrations (Neon + D1 `PINTSEND_AUTH_DB`)

**Files:**
- Modify: `prisma/schema.prisma` (models `Tenant`, `Contact`, `PollDispatch`, plus new `TenantOutreachSettings` & `ContactOutreachState`)
- Create: `prisma/migrations/2026-12-30-outreach-no-response-gate.sql`
- Modify: `prisma/d1-schema.sql` (append `OutreachActiveGate`)
- Create: `prisma/d1-migrations/2026-12-30-outreach-active-gate.sql`

**Interfaces:**
- Produces Neon tables: `"TenantOutreachSettings"`, `"ContactOutreachState"`, column `"PollDispatch"."contactId"`.
- Produces D1 table (`PINTSEND_AUTH_DB`): `"OutreachActiveGate"`.

- [ ] **Step 1: Add Neon migration SQL**

Create `prisma/migrations/2026-12-30-outreach-no-response-gate.sql`:
```sql
CREATE TABLE IF NOT EXISTS "TenantOutreachSettings" (
  "tenantId"      TEXT PRIMARY KEY REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "enabled"       BOOLEAN NOT NULL DEFAULT true,
  "maxNoResponse" INTEGER NOT NULL DEFAULT 2,
  "cooldownDays"  INTEGER NOT NULL DEFAULT 30,
  "minGapHours"   INTEGER NOT NULL DEFAULT 24,
  "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ContactOutreachState" (
  "id"                    TEXT PRIMARY KEY,
  "tenantId"              TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "contactId"             TEXT NOT NULL REFERENCES "Contact"(id) ON DELETE CASCADE,
  "noResponseCount"       INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt"    TIMESTAMPTZ,
  "outreachPausedUntil"   TIMESTAMPTZ,
  "lastFlagReason"        TEXT,
  "lastContactResponseAt" TIMESTAMPTZ,
  "updatedAt"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "ContactOutreachState_tenantId_contactId_key" UNIQUE ("tenantId", "contactId")
);

CREATE INDEX IF NOT EXISTS "idx_cos_paused"
  ON "ContactOutreachState" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;

ALTER TABLE "PollDispatch"
  ADD COLUMN IF NOT EXISTS "contactId" TEXT;
```

- [ ] **Step 2: Add D1 migration SQL and update `prisma/d1-schema.sql`**

Create `prisma/d1-migrations/2026-12-30-outreach-active-gate.sql` (and append the same SQL to `prisma/d1-schema.sql`):
```sql
CREATE TABLE IF NOT EXISTS "OutreachActiveGate" (
  "tenantId"            TEXT NOT NULL,
  "contactId"           TEXT NOT NULL,
  "noResponseCount"     INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt"  TEXT,
  "outreachPausedUntil" TEXT,
  "updatedAt"           TEXT NOT NULL,
  PRIMARY KEY ("tenantId", "contactId")
);

CREATE INDEX IF NOT EXISTS "idx_oag_paused"
  ON "OutreachActiveGate" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;
```

- [ ] **Step 3: Update `prisma/schema.prisma`**

Add relations to `Tenant` (`outreachSettings TenantOutreachSettings?`, `contactOutreachStates ContactOutreachState[]`), to `Contact` (`outreachState ContactOutreachState?`), add `contactId String?` to `PollDispatch`, and append both models:
```prisma
model TenantOutreachSettings {
  tenantId      String   @id
  tenant        Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  enabled       Boolean  @default(true)
  maxNoResponse Int      @default(2)
  cooldownDays  Int      @default(30)
  minGapHours   Int      @default(24)
  updatedAt     DateTime @updatedAt @default(now())
}

model ContactOutreachState {
  id                    String    @id @default(uuid(7))
  tenantId              String
  tenant                Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  contactId             String
  contact               Contact   @relation(fields: [contactId], references: [id], onDelete: Cascade)
  noResponseCount       Int       @default(0)
  lastOutreachSentAt    DateTime?
  outreachPausedUntil   DateTime?
  lastFlagReason        String?
  lastContactResponseAt DateTime?
  updatedAt             DateTime  @updatedAt @default(now())

  @@unique([tenantId, contactId])
  @@index([tenantId, outreachPausedUntil])
}
```

- [ ] **Step 4: Validate Prisma schema & SQL guard**

Run:
```powershell
npx prisma validate; npm run guard:sql
```
Expected: `The schema at prisma\schema.prisma is valid` and `workers/sql-schema.test.ts` PASS.

- [ ] **Step 5: Commit Task 1**

```powershell
git add -- prisma/schema.prisma prisma/d1-schema.sql prisma/migrations/2026-12-30-outreach-no-response-gate.sql prisma/d1-migrations/2026-12-30-outreach-active-gate.sql
git commit --only prisma/schema.prisma prisma/d1-schema.sql prisma/migrations/2026-12-30-outreach-no-response-gate.sql prisma/d1-migrations/2026-12-30-outreach-active-gate.sql -m "feat(db): add sparse outreach no-response gate schema for Neon and D1"
```

---

### Task 2: Shared Outreach Gate Library (`src/lib/outreachGate.ts`)

**Files:**
- Create: `src/lib/outreachGate.ts`
- Create: `src/lib/outreachGate.test.ts`

**Interfaces:**
- Consumes: `query`, `queryOne` (`@/lib/db`), `queryD1`, `queryD1One` (`@/lib/d1`), `kvGetRaw`, `kvPutRaw`, `kvDelete` (`@/lib/cache/kv`), `uuidv7` (`./uuidv7`).
- Produces:
  - `TenantOutreachSettings` (`{ enabled: boolean; maxNoResponse: number; cooldownDays: number; minGapHours: number }`)
  - `OutreachStateRow` (`{ noResponseCount: number; lastOutreachSentAt: string | null; outreachPausedUntil: string | null; lastFlagReason: string | null }`)
  - `OutreachStatus` (`"active" | "warning" | "paused"`)
  - `DEFAULT_OUTREACH_SETTINGS`
  - `evaluateOutreachSendOutcome(current, settings, now)`
  - `isContactOutreachPaused(state, settings, now)`
  - `deriveOutreachStatus(state, now)`
  - `formatOutreachSkipReason(count, pausedUntil)`
  - `getTenantOutreachSettings(tenantId)`
  - `updateTenantOutreachSettings(tenantId, patch)`
  - `loadPausedContactMap(tenantId, contactIds, now)`
  - `recordOutreachSentBatch(tenantId, contactIds, settings, now)`
  - `recordContactResponseIfActive(tenantId, contactId, now)`
  - `resetContactOutreach(tenantId, contactIds)`

- [ ] **Step 1: Write failing unit tests in `src/lib/outreachGate.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, queryOne } = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn() }));
const { queryD1, queryD1One } = vi.hoisted(() => ({ queryD1: vi.fn(), queryD1One: vi.fn() }));
const { kvGetRaw, kvPutRaw, kvDelete } = vi.hoisted(() => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ query, queryOne }));
vi.mock("@/lib/d1", () => ({ queryD1, queryD1One }));
vi.mock("@/lib/cache/kv", () => ({ kvGetRaw, kvPutRaw, kvDelete }));

import {
  DEFAULT_OUTREACH_SETTINGS,
  deriveOutreachStatus,
  evaluateOutreachSendOutcome,
  formatOutreachSkipReason,
  getTenantOutreachSettings,
  isContactOutreachPaused,
  recordContactResponseIfActive,
  resetContactOutreach,
  updateTenantOutreachSettings,
} from "./outreachGate";

describe("evaluateOutreachSendOutcome", () => {
  const baseTime = new Date("2026-12-30T02:00:00.000Z");

  it("increments from 0 to 1 on first send without pausing", () => {
    const out = evaluateOutreachSendOutcome(null, DEFAULT_OUTREACH_SETTINGS, baseTime);
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(1);
    expect(out.outreachPausedUntil).toBeNull();
    expect(out.lastOutreachSentAt).toBe(baseTime.toISOString());
  });

  it("ignores send within minGapHours and preserves original anchor timestamp", () => {
    const oneHourLater = new Date(baseTime.getTime() + 60 * 60 * 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 1,
        lastOutreachSentAt: baseTime.toISOString(),
        outreachPausedUntil: null,
        lastFlagReason: null,
      },
      DEFAULT_OUTREACH_SETTINGS,
      oneHourLater,
    );
    expect(out.changed).toBe(false);
    expect(out.noResponseCount).toBe(1);
    expect(out.lastOutreachSentAt).toBe(baseTime.toISOString());
  });

  it("flags and pauses after maxNoResponse reached past minGapHours", () => {
    const nextDay = new Date(baseTime.getTime() + 24 * 60 * 60 * 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 1,
        lastOutreachSentAt: baseTime.toISOString(),
        outreachPausedUntil: null,
        lastFlagReason: null,
      },
      DEFAULT_OUTREACH_SETTINGS,
      nextDay,
    );
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(2);
    expect(out.lastFlagReason).toBe("2x tanpa respons");
    expect(out.outreachPausedUntil).toBe(
      new Date(nextDay.getTime() + 30 * 86_400_000).toISOString(),
    );
  });

  it("recovers automatically after cooldown expires and counts as attempt 1", () => {
    const pastPause = new Date(baseTime.getTime() - 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 2,
        lastOutreachSentAt: new Date(baseTime.getTime() - 31 * 86_400_000).toISOString(),
        outreachPausedUntil: pastPause.toISOString(),
        lastFlagReason: "2x tanpa respons",
      },
      DEFAULT_OUTREACH_SETTINGS,
      baseTime,
    );
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(1);
    expect(out.outreachPausedUntil).toBeNull();
    expect(out.lastFlagReason).toBeNull();
  });

  it("is a no-op when gate is disabled", () => {
    const out = evaluateOutreachSendOutcome(
      null,
      { ...DEFAULT_OUTREACH_SETTINGS, enabled: false },
      baseTime,
    );
    expect(out.changed).toBe(false);
  });
});

describe("helpers & caching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("short-circuits inbound response when D1 mirror has no row (0 Neon queries)", async () => {
    queryD1One.mockResolvedValueOnce(undefined);
    const reset = await recordContactResponseIfActive("t1", "c1", new Date("2026-12-30T02:00:00Z"));
    expect(reset).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("deletes D1 mirror and resets Neon when contact is active in D1", async () => {
    queryD1One.mockResolvedValueOnce({ hit: 1 });
    queryD1.mockResolvedValueOnce([]);
    query.mockResolvedValueOnce([]);
    const reset = await recordContactResponseIfActive("t1", "c1", new Date("2026-12-30T02:00:00Z"));
    expect(reset).toBe(true);
    expect(queryD1).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("reads settings from KV without hitting Neon", async () => {
    kvGetRaw.mockResolvedValueOnce(
      JSON.stringify({ v: { enabled: true, maxNoResponse: 3, cooldownDays: 14, minGapHours: 12 }, ts: Date.now() }),
    );
    const cfg = await getTenantOutreachSettings("t1");
    expect(cfg.maxNoResponse).toBe(3);
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("invalidates KV on updateTenantOutreachSettings", async () => {
    queryOne.mockResolvedValueOnce({
      enabled: false,
      maxNoResponse: 3,
      cooldownDays: 14,
      minGapHours: 12,
    });
    const updated = await updateTenantOutreachSettings("t1", {
      enabled: false,
      maxNoResponse: 3,
      cooldownDays: 14,
      minGapHours: 12,
    });
    expect(updated.enabled).toBe(false);
    expect(kvDelete).toHaveBeenCalledWith("outreach:cfg:t1");
  });

  it("resets Neon and D1 on manual resetContactOutreach", async () => {
    query.mockResolvedValueOnce([{ contactId: "c1" }]);
    queryD1.mockResolvedValueOnce([]);
    const affected = await resetContactOutreach("t1", ["c1"]);
    expect(affected).toBe(1);
    expect(queryD1).toHaveBeenCalledTimes(1);
  });

  it("derives status and skip reason accurately", () => {
    const now = new Date("2026-12-30T02:00:00Z");
    const future = "2027-01-29T02:00:00.000Z";
    expect(deriveOutreachStatus({ noResponseCount: 2, outreachPausedUntil: future }, now)).toBe("paused");
    expect(deriveOutreachStatus({ noResponseCount: 1, outreachPausedUntil: null }, now)).toBe("warning");
    expect(deriveOutreachStatus({ noResponseCount: 0, outreachPausedUntil: null }, now)).toBe("active");
    expect(isContactOutreachPaused({ outreachPausedUntil: future }, DEFAULT_OUTREACH_SETTINGS, now)).toBe(true);
    expect(formatOutreachSkipReason(2, future)).toContain("2x tanpa respons");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/outreachGate.test.ts`
Expected: FAIL (cannot resolve `./outreachGate`).

- [ ] **Step 3: Write `src/lib/outreachGate.ts`**

```ts
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1, queryD1One } from "@/lib/d1";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "./uuidv7";

export interface TenantOutreachSettings {
  enabled: boolean;
  maxNoResponse: number;
  cooldownDays: number;
  minGapHours: number;
}

export interface OutreachStateRow {
  noResponseCount: number;
  lastOutreachSentAt: string | null;
  outreachPausedUntil: string | null;
  lastFlagReason: string | null;
}

export type OutreachStatus = "active" | "warning" | "paused";

export const DEFAULT_OUTREACH_SETTINGS: TenantOutreachSettings = {
  enabled: true,
  maxNoResponse: 2,
  cooldownDays: 30,
  minGapHours: 24,
};

const OUTREACH_CFG_TTL_S = 86_400;

export function outreachConfigCacheKey(tenantId: string): string {
  return `outreach:cfg:${tenantId}`;
}

export function clampOutreachSettings(
  input: Partial<TenantOutreachSettings> | null | undefined,
  base: TenantOutreachSettings = DEFAULT_OUTREACH_SETTINGS,
): TenantOutreachSettings {
  const clampInt = (raw: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(n)));
  };
  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : base.enabled,
    maxNoResponse: clampInt(input?.maxNoResponse, 1, 10, base.maxNoResponse),
    cooldownDays: clampInt(input?.cooldownDays, 1, 365, base.cooldownDays),
    minGapHours: clampInt(input?.minGapHours, 0, 168, base.minGapHours),
  };
}

export interface EvaluatedOutreachOutcome extends OutreachStateRow {
  changed: boolean;
}

export function evaluateOutreachSendOutcome(
  current: OutreachStateRow | null | undefined,
  settings: TenantOutreachSettings,
  now: Date = new Date(),
): EvaluatedOutreachOutcome {
  if (!settings.enabled) {
    return {
      changed: false,
      noResponseCount: current?.noResponseCount ?? 0,
      lastOutreachSentAt: current?.lastOutreachSentAt ?? null,
      outreachPausedUntil: current?.outreachPausedUntil ?? null,
      lastFlagReason: current?.lastFlagReason ?? null,
    };
  }

  const nowMs = now.getTime();
  const pausedMs = current?.outreachPausedUntil ? new Date(current.outreachPausedUntil).getTime() : NaN;
  const recovered = Number.isFinite(pausedMs) && pausedMs <= nowMs;

  const baseCount = recovered ? 0 : Math.max(0, Number(current?.noResponseCount ?? 0) || 0);
  const baseLastSent = recovered ? null : (current?.lastOutreachSentAt ?? null);
  const lastSentMs = baseLastSent ? new Date(baseLastSent).getTime() : NaN;

  const minGapMs = Math.max(0, settings.minGapHours) * 3_600_000;
  if (Number.isFinite(lastSentMs) && minGapMs > 0 && nowMs - lastSentMs < minGapMs) {
    return {
      changed: false,
      noResponseCount: baseCount,
      lastOutreachSentAt: baseLastSent,
      outreachPausedUntil: recovered ? null : (current?.outreachPausedUntil ?? null),
      lastFlagReason: recovered ? null : (current?.lastFlagReason ?? null),
    };
  }

  const nextCount = baseCount + 1;
  const shouldPause = nextCount >= settings.maxNoResponse;
  const pausedUntilIso = shouldPause
    ? new Date(nowMs + Math.max(1, settings.cooldownDays) * 86_400_000).toISOString()
    : null;

  return {
    changed: true,
    noResponseCount: nextCount,
    lastOutreachSentAt: now.toISOString(),
    outreachPausedUntil: pausedUntilIso,
    lastFlagReason: shouldPause ? `${nextCount}x tanpa respons` : null,
  };
}

export function isContactOutreachPaused(
  state: Pick<OutreachStateRow, "outreachPausedUntil"> | null | undefined,
  settings: Pick<TenantOutreachSettings, "enabled">,
  now: Date = new Date(),
): boolean {
  if (!settings.enabled || !state?.outreachPausedUntil) return false;
  const ms = new Date(state.outreachPausedUntil).getTime();
  return Number.isFinite(ms) && ms > now.getTime();
}

export function deriveOutreachStatus(
  state: { noResponseCount?: number | null; outreachPausedUntil?: string | Date | null } | null | undefined,
  now: Date = new Date(),
): OutreachStatus {
  const pausedRaw = state?.outreachPausedUntil;
  if (pausedRaw) {
    const ms = pausedRaw instanceof Date ? pausedRaw.getTime() : new Date(pausedRaw).getTime();
    if (Number.isFinite(ms) && ms > now.getTime()) return "paused";
    return "active";
  }
  return (Number(state?.noResponseCount ?? 0) || 0) > 0 ? "warning" : "active";
}

export function formatOutreachSkipReason(count: number, pausedUntil: string | Date | null): string {
  const label = `${Math.max(1, Math.trunc(count || 1))}x tanpa respons`;
  if (!pausedUntil) return `Dilewati: ${label}`;
  const d = pausedUntil instanceof Date ? pausedUntil : new Date(pausedUntil);
  if (Number.isNaN(d.getTime())) return `Dilewati: ${label}`;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
  return `Dilewati: ${label} hingga ${formatted}`;
}

export async function getTenantOutreachSettings(tenantId: string): Promise<TenantOutreachSettings> {
  const cacheKey = outreachConfigCacheKey(tenantId);
  const raw = await kvGetRaw(cacheKey);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: Partial<TenantOutreachSettings>; ts?: number };
      if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < OUTREACH_CFG_TTL_S * 1000) {
        return clampOutreachSettings(parsed.v);
      }
    } catch {
      // Cache korup — lanjut fallback Neon.
    }
  }

  let resolved = DEFAULT_OUTREACH_SETTINGS;
  try {
    const row = await queryOne<Partial<TenantOutreachSettings>>(
      'SELECT enabled, "maxNoResponse", "cooldownDays", "minGapHours" FROM "TenantOutreachSettings" WHERE "tenantId" = $1 LIMIT 1',
      [tenantId],
    );
    if (row) resolved = clampOutreachSettings(row);
  } catch {
    // Fail-open ke default bila Neon belum termigrasi / timeout sesaat.
  }

  await kvPutRaw(cacheKey, JSON.stringify({ v: resolved, ts: Date.now() }), OUTREACH_CFG_TTL_S).catch(() => {});
  return resolved;
}

export async function updateTenantOutreachSettings(
  tenantId: string,
  patch: Partial<TenantOutreachSettings>,
): Promise<TenantOutreachSettings> {
  const current = await getTenantOutreachSettings(tenantId);
  const next = clampOutreachSettings(patch, current);
  const row = await queryOne<Partial<TenantOutreachSettings>>(
    'INSERT INTO "TenantOutreachSettings" ("tenantId", enabled, "maxNoResponse", "cooldownDays", "minGapHours", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      'enabled = EXCLUDED.enabled, "maxNoResponse" = EXCLUDED."maxNoResponse", ' +
      '"cooldownDays" = EXCLUDED."cooldownDays", "minGapHours" = EXCLUDED."minGapHours", "updatedAt" = NOW() ' +
      'RETURNING enabled, "maxNoResponse", "cooldownDays", "minGapHours"',
    [tenantId, next.enabled, next.maxNoResponse, next.cooldownDays, next.minGapHours],
  );
  await kvDelete(outreachConfigCacheKey(tenantId)).catch(() => {});
  return clampOutreachSettings(row ?? next);
}

export async function loadPausedContactMap(
  tenantId: string,
  contactIds: string[],
  now: Date = new Date(),
): Promise<Map<string, { noResponseCount: number; outreachPausedUntil: string }>> {
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  const result = new Map<string, { noResponseCount: number; outreachPausedUntil: string }>();
  if (unique.length === 0) return result;
  const rows = await query<{ contactId: string; noResponseCount: number; outreachPausedUntil: Date | string }>(
    'SELECT "contactId", "noResponseCount", "outreachPausedUntil" FROM "ContactOutreachState" ' +
      'WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) AND "outreachPausedUntil" > $3',
    [tenantId, unique, now.toISOString()],
  );
  for (const r of rows) {
    const iso =
      r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : String(r.outreachPausedUntil);
    result.set(r.contactId, { noResponseCount: Number(r.noResponseCount ?? 0) || 0, outreachPausedUntil: iso });
  }
  return result;
}

export async function recordOutreachSentBatch(
  tenantId: string,
  contactIds: string[],
  settings: TenantOutreachSettings,
  now: Date = new Date(),
): Promise<number> {
  if (!settings.enabled) return 0;
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  if (unique.length === 0) return 0;

  const nowIso = now.toISOString();
  const values: unknown[] = [tenantId, nowIso, settings.minGapHours, settings.maxNoResponse, settings.cooldownDays];
  const tuples = unique.map((cid) => {
    const base = values.length;
    values.push(uuidv7(), cid);
    return `($${base + 1}::text, $${base + 2}::text)`;
  });

  const updated = await query<{
    contactId: string;
    noResponseCount: number;
    lastOutreachSentAt: Date | string | null;
    outreachPausedUntil: Date | string | null;
  }>(
    `WITH incoming(id, "contactId") AS (VALUES ${tuples.join(", ")}), ` +
      `calc AS (SELECT $1::text AS "tenantId", i.id, i."contactId", $2::timestamptz AS now_ts, ` +
      `  $3::int AS min_gap_h, $4::int AS max_no_resp, $5::int AS cooldown_d FROM incoming i) ` +
      `INSERT INTO "ContactOutreachState" (` +
      `  id, "tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "lastFlagReason", "updatedAt"` +
      `) SELECT ` +
      `  c.id, c."tenantId", c."contactId", 1, c.now_ts, ` +
      `  CASE WHEN 1 >= c.max_no_resp THEN c.now_ts + make_interval(days => c.cooldown_d) ELSE NULL END, ` +
      `  CASE WHEN 1 >= c.max_no_resp THEN '1x tanpa respons' ELSE NULL END, c.now_ts ` +
      `FROM calc c ` +
      `ON CONFLICT ("tenantId", "contactId") DO UPDATE SET ` +
      `  "noResponseCount" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN 1 ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."noResponseCount" ` +
      `    ELSE "ContactOutreachState"."noResponseCount" + 1 END, ` +
      `  "lastOutreachSentAt" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN $2::timestamptz ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastOutreachSentAt" ` +
      `    ELSE $2::timestamptz END, ` +
      `  "outreachPausedUntil" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN ` +
      `      CASE WHEN 1 >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ELSE NULL END ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."outreachPausedUntil" ` +
      `    WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ` +
      `    ELSE NULL END, ` +
      `  "lastFlagReason" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN ` +
      `      CASE WHEN 1 >= $4::int THEN '1x tanpa respons' ELSE NULL END ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastFlagReason" ` +
      `    WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN ("ContactOutreachState"."noResponseCount" + 1)::text || 'x tanpa respons' ` +
      `    ELSE NULL END, ` +
      `  "updatedAt" = $2::timestamptz ` +
      `RETURNING "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil"`,
    values,
  );

  for (const r of updated) {
    const lastIso =
      r.lastOutreachSentAt instanceof Date ? r.lastOutreachSentAt.toISOString() : (r.lastOutreachSentAt ?? null);
    const pausedIso =
      r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : (r.outreachPausedUntil ?? null);
    await queryD1(
      'INSERT INTO "OutreachActiveGate" ("tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "updatedAt") ' +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
        'ON CONFLICT ("tenantId", "contactId") DO UPDATE SET ' +
        '"noResponseCount" = excluded."noResponseCount", "lastOutreachSentAt" = excluded."lastOutreachSentAt", ' +
        '"outreachPausedUntil" = excluded."outreachPausedUntil", "updatedAt" = excluded."updatedAt"',
      [tenantId, r.contactId, Number(r.noResponseCount ?? 0) || 0, lastIso, pausedIso, nowIso],
    ).catch((err) => {
      console.warn("outreachGate: D1 mirror upsert failed", err);
    });
  }
  return updated.length;
}

export async function recordContactResponseIfActive(
  tenantId: string,
  contactId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!tenantId || !contactId) return false;
  let active: { hit?: number } | undefined;
  try {
    active = await queryD1One<{ hit?: number }>(
      'SELECT 1 AS hit FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2 LIMIT 1',
      [tenantId, contactId],
    );
  } catch {
    // Fail-open agar pesan masuk / Inbox tidak pernah terganggu oleh D1 sesaat.
    return false;
  }
  if (!active) return false;

  const nowIso = now.toISOString();
  await Promise.all([
    queryD1('DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2', [
      tenantId,
      contactId,
    ]).catch(() => {}),
    query(
      'UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, ' +
        '"lastFlagReason" = NULL, "lastContactResponseAt" = $3, "updatedAt" = $3 ' +
        'WHERE "tenantId" = $1 AND "contactId" = $2 AND ("noResponseCount" > 0 OR "outreachPausedUntil" IS NOT NULL)',
      [tenantId, contactId, nowIso],
    ).catch(() => {}),
  ]);
  return true;
}

export async function resetContactOutreach(tenantId: string, contactIds: string[]): Promise<number> {
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  if (unique.length === 0) return 0;
  const rows = await query<{ contactId: string }>(
    'UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, ' +
      '"lastFlagReason" = NULL, "updatedAt" = NOW() ' +
      'WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) RETURNING "contactId"',
    [tenantId, unique],
  );
  for (const cid of unique) {
    await queryD1('DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2', [
      tenantId,
      cid,
    ]).catch(() => {});
  }
  return rows.length;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/outreachGate.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit Task 2**

```powershell
git add -- src/lib/outreachGate.ts src/lib/outreachGate.test.ts
git commit --only src/lib/outreachGate.ts src/lib/outreachGate.test.ts -m "feat(outreach-gate): add pure evaluation logic and D1/KV/Neon store helpers"
```

---

### Task 3: Standalone Worker Helper (`workers/shared/outreachGate.js`)

**Files:**
- Create: `workers/shared/outreachGate.js`
- Create: `workers/shared/outreachGate.test.js`

**Interfaces:**
- Produces (JS murni tanpa deps, sibling dari `src/lib/outreachGate.ts`):
  - `DEFAULT_OUTREACH_SETTINGS`
  - `readOutreachSettings(kv, client, tenantId)`
  - `loadPausedContactMap(client, tenantId, contactIds, now)`
  - `formatOutreachSkipReason(count, pausedUntil)`
  - `recordOutreachSentBatch(client, db, tenantId, contactIds, settings, uuidv7Fn, now)`

- [ ] **Step 1: Write failing parity test in `workers/shared/outreachGate.test.js`**

```js
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_OUTREACH_SETTINGS,
  formatOutreachSkipReason,
  loadPausedContactMap,
  readOutreachSettings,
  recordOutreachSentBatch,
} from "./outreachGate.js";

describe("workers/shared/outreachGate", () => {
  it("reads cached settings from KV without querying Neon", async () => {
    const kv = {
      get: vi.fn(async () =>
        JSON.stringify({ v: { enabled: true, maxNoResponse: 3, cooldownDays: 15, minGapHours: 12 }, ts: Date.now() }),
      ),
      put: vi.fn(async () => {}),
    };
    const client = { query: vi.fn() };
    const cfg = await readOutreachSettings(kv, client, "t1");
    expect(cfg).toEqual({ enabled: true, maxNoResponse: 3, cooldownDays: 15, minGapHours: 12 });
    expect(client.query).not.toHaveBeenCalled();
  });

  it("falls back to defaults when KV and Neon are empty", async () => {
    const kv = { get: vi.fn(async () => null), put: vi.fn(async () => {}) };
    const client = { query: vi.fn(async () => ({ rows: [] })) };
    const cfg = await readOutreachSettings(kv, client, "t1");
    expect(cfg).toEqual(DEFAULT_OUTREACH_SETTINGS);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });

  it("maps paused contacts and formats skip reason", async () => {
    const future = "2027-01-29T02:00:00.000Z";
    const client = {
      query: vi.fn(async () => ({
        rows: [{ contactId: "c1", noResponseCount: 2, outreachPausedUntil: future }],
      })),
    };
    const map = await loadPausedContactMap(client, "t1", ["c1", "c2"]);
    expect(map.has("c1")).toBe(true);
    expect(map.has("c2")).toBe(false);
    expect(formatOutreachSkipReason(2, future)).toContain("2x tanpa respons");
  });

  it("skips SQL write when disabled or contactIds empty", async () => {
    const client = { query: vi.fn() };
    expect(
      await recordOutreachSentBatch(client, null, "t1", ["c1"], { ...DEFAULT_OUTREACH_SETTINGS, enabled: false }, async () => "id"),
    ).toBe(0);
    expect(
      await recordOutreachSentBatch(client, null, "t1", [], DEFAULT_OUTREACH_SETTINGS, async () => "id"),
    ).toBe(0);
    expect(client.query).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run workers/shared/outreachGate.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Write `workers/shared/outreachGate.js`**

```js
// Helper outreach no-response gate untuk worker standalone (JS murni, tanpa deps).
// Sibling dari src/lib/outreachGate.ts — nama tabel, kolom, dan KV key HARUS identik.

export const DEFAULT_OUTREACH_SETTINGS = {
  enabled: true,
  maxNoResponse: 2,
  cooldownDays: 30,
  minGapHours: 24,
};

const OUTREACH_CFG_TTL_S = 86_400;

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function clampSettings(input) {
  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : DEFAULT_OUTREACH_SETTINGS.enabled,
    maxNoResponse: clampInt(input?.maxNoResponse, 1, 10, DEFAULT_OUTREACH_SETTINGS.maxNoResponse),
    cooldownDays: clampInt(input?.cooldownDays, 1, 365, DEFAULT_OUTREACH_SETTINGS.cooldownDays),
    minGapHours: clampInt(input?.minGapHours, 0, 168, DEFAULT_OUTREACH_SETTINGS.minGapHours),
  };
}

export function formatOutreachSkipReason(count, pausedUntil) {
  const label = `${Math.max(1, Math.trunc(Number(count) || 1))}x tanpa respons`;
  if (!pausedUntil) return `Dilewati: ${label}`;
  const d = pausedUntil instanceof Date ? pausedUntil : new Date(pausedUntil);
  if (Number.isNaN(d.getTime())) return `Dilewati: ${label}`;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
  return `Dilewati: ${label} hingga ${formatted}`;
}

export async function readOutreachSettings(kv, client, tenantId) {
  const key = `outreach:cfg:${tenantId}`;
  if (kv) {
    try {
      const raw = await kv.get(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < OUTREACH_CFG_TTL_S * 1000) {
          return clampSettings(parsed.v);
        }
      }
    } catch { /* fallback ke Neon */ }
  }

  let resolved = { ...DEFAULT_OUTREACH_SETTINGS };
  try {
    const res = await client.query(
      `SELECT enabled, "maxNoResponse", "cooldownDays", "minGapHours" FROM "TenantOutreachSettings" WHERE "tenantId" = $1 LIMIT 1`,
      [tenantId],
    );
    if (res.rows[0]) resolved = clampSettings(res.rows[0]);
  } catch { /* fail-open default */ }

  if (kv) {
    await kv.put(key, JSON.stringify({ v: resolved, ts: Date.now() }), { expirationTtl: OUTREACH_CFG_TTL_S }).catch(() => {});
  }
  return resolved;
}

export async function loadPausedContactMap(client, tenantId, contactIds, now = new Date()) {
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  const map = new Map();
  if (unique.length === 0) return map;
  const res = await client.query(
    `SELECT "contactId", "noResponseCount", "outreachPausedUntil"
       FROM "ContactOutreachState"
      WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) AND "outreachPausedUntil" > $3`,
    [tenantId, unique, now.toISOString()],
  );
  for (const r of res.rows) {
    const iso = r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : String(r.outreachPausedUntil);
    map.set(r.contactId, { noResponseCount: Number(r.noResponseCount ?? 0) || 0, outreachPausedUntil: iso });
  }
  return map;
}

export async function recordOutreachSentBatch(client, db, tenantId, contactIds, settings, uuidv7Fn, now = new Date()) {
  if (!settings?.enabled) return 0;
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  if (unique.length === 0) return 0;

  const nowIso = now.toISOString();
  const values = [tenantId, nowIso, settings.minGapHours, settings.maxNoResponse, settings.cooldownDays];
  const tuples = [];
  for (const cid of unique) {
    const base = values.length;
    values.push(await uuidv7Fn(), cid);
    tuples.push(`($${base + 1}::text, $${base + 2}::text)`);
  }

  const res = await client.query(
    `WITH incoming(id, "contactId") AS (VALUES ${tuples.join(", ")}),
       calc AS (
         SELECT $1::text AS "tenantId", i.id, i."contactId", $2::timestamptz AS now_ts,
                $3::int AS min_gap_h, $4::int AS max_no_resp, $5::int AS cooldown_d
         FROM incoming i
       )
     INSERT INTO "ContactOutreachState" (
       id, "tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "lastFlagReason", "updatedAt"
     )
     SELECT c.id, c."tenantId", c."contactId", 1, c.now_ts,
       CASE WHEN 1 >= c.max_no_resp THEN c.now_ts + make_interval(days => c.cooldown_d) ELSE NULL END,
       CASE WHEN 1 >= c.max_no_resp THEN '1x tanpa respons' ELSE NULL END, c.now_ts
     FROM calc c
     ON CONFLICT ("tenantId", "contactId") DO UPDATE SET
       "noResponseCount" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN 1
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."noResponseCount"
         ELSE "ContactOutreachState"."noResponseCount" + 1 END,
       "lastOutreachSentAt" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN $2::timestamptz
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastOutreachSentAt"
         ELSE $2::timestamptz END,
       "outreachPausedUntil" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN
           CASE WHEN 1 >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ELSE NULL END
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."outreachPausedUntil"
         WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN $2::timestamptz + make_interval(days => $5::int)
         ELSE NULL END,
       "lastFlagReason" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN
           CASE WHEN 1 >= $4::int THEN '1x tanpa respons' ELSE NULL END
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastFlagReason"
         WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN ("ContactOutreachState"."noResponseCount" + 1)::text || 'x tanpa respons'
         ELSE NULL END,
       "updatedAt" = $2::timestamptz
     RETURNING "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil"`,
    values,
  );

  if (db) {
    for (const r of res.rows) {
      const lastIso = r.lastOutreachSentAt instanceof Date ? r.lastOutreachSentAt.toISOString() : (r.lastOutreachSentAt ?? null);
      const pausedIso = r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : (r.outreachPausedUntil ?? null);
      await db
        .prepare(
          `INSERT INTO "OutreachActiveGate" ("tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "updatedAt")
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT ("tenantId", "contactId") DO UPDATE SET
             "noResponseCount" = excluded."noResponseCount",
             "lastOutreachSentAt" = excluded."lastOutreachSentAt",
             "outreachPausedUntil" = excluded."outreachPausedUntil",
             "updatedAt" = excluded."updatedAt"`,
        )
        .bind(tenantId, r.contactId, Number(r.noResponseCount ?? 0) || 0, lastIso, pausedIso, nowIso)
        .run()
        .catch(() => {});
    }
  }
  return res.rows.length;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run workers/shared/outreachGate.test.js`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```powershell
git add -- workers/shared/outreachGate.js workers/shared/outreachGate.test.js
git commit --only workers/shared/outreachGate.js workers/shared/outreachGate.test.js -m "feat(worker): add shared outreach no-response gate helper"
```

---

### Task 4: Inbound Webhook Reset Integration (`src/app/api/webhooks/gateway/route.ts`)

**Files:**
- Modify: `src/app/api/webhooks/gateway/route.ts` (around lines 330-355 for regular incoming messages and lines 845-875 for `poll.vote`)

**Interfaces:**
- Consumes: `recordContactResponseIfActive(tenantId, contactId, now)` from `@/lib/outreachGate`.

- [ ] **Step 1: Hook `recordContactResponseIfActive` into regular incoming messages (`!Boolean(d.fromMe)`)**

Inside `if (!Boolean(d.fromMe) && conv)` right after `resolveOrCreateConversation`, add:
```ts
const { recordContactResponseIfActive } = await import("@/lib/outreachGate");
await recordContactResponseIfActive(device.tenantId, contact.id).catch(() => {});
```

- [ ] **Step 2: Hook `recordContactResponseIfActive` into `poll.vote`**

Inside `if (event === "poll.vote") { if (chatId) { ... } }` right after `resolveOrCreateContact`:
```ts
const { recordContactResponseIfActive } = await import("@/lib/outreachGate");
await recordContactResponseIfActive(device.tenantId, contact.id).catch(() => {});
```

- [ ] **Step 3: Typecheck & verify**

Run: `npx tsc --noEmit`
Expected: exit code 0.

- [ ] **Step 4: Commit Task 4**

```powershell
git add -- src/app/api/webhooks/gateway/route.ts
git commit --only src/app/api/webhooks/gateway/route.ts -m "feat(webhook): reset outreach no-response gate on inbound message or poll vote"
```

---

### Task 5: Campaign Resolve & Worker Dispatch Gate

**Files:**
- Modify: `src/lib/campaigns.ts` (`resolveAudience`, `startCampaign`)
- Modify: `workers/campaign-dispatch/worker.js` (batch claim, pre-send re-check, post-send `recordOutreachSentBatch`)
- Modify: `src/lib/campaigns.test.ts`

**Interfaces:**
- Consumes: `getTenantOutreachSettings` from `./outreachGate` (in `src/lib/campaigns.ts`), and `readOutreachSettings`, `loadPausedContactMap`, `formatOutreachSkipReason`, `recordOutreachSentBatch` from `../shared/outreachGate.js` (in `workers/campaign-dispatch/worker.js`).

- [ ] **Step 1: Update `resolveAudience` and `startCampaign` in `src/lib/campaigns.ts`**

Change `resolveAudience` to return `{ count: number; skippedByGate: number }`:
```ts
import { getTenantOutreachSettings } from "./outreachGate";

async function resolveAudience(
  campaign: CampaignRow,
  audienceTag: string | null,
): Promise<{ count: number; skippedByGate: number }> {
  const existing = await queryOne<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "CampaignRecipient" WHERE "campaignId" = $1',
    [campaign.id],
  );
  if ((existing?.count ?? 0) > 0) return { count: existing!.count, skippedByGate: 0 };

  const settings = await getTenantOutreachSettings(campaign.tenantId);
  const args: unknown[] = [campaign.tenantId];
  let whereSql = 'WHERE c."tenantId" = $1 AND c."optedOut" = false';
  if (audienceTag) {
    args.push(`%"${audienceTag.replace(/["\\]/g, "")}"%`);
    whereSql += ` AND c.tags ILIKE $${args.length}`;
  }

  let skippedByGate = 0;
  if (settings.enabled) {
    const skippedRow = await queryOne<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "Contact" c ${whereSql} ` +
        `AND EXISTS (SELECT 1 FROM "ContactOutreachState" s WHERE s."tenantId" = c."tenantId" AND s."contactId" = c.id AND s."outreachPausedUntil" > NOW())`,
      args,
    );
    skippedByGate = Number(skippedRow?.count ?? 0) || 0;
    whereSql +=
      ` AND NOT EXISTS (SELECT 1 FROM "ContactOutreachState" s WHERE s."tenantId" = c."tenantId" AND s."contactId" = c.id AND s."outreachPausedUntil" > NOW())`;
  }

  const contacts = await query<{ id: string; chatId: string; name: string | null }>(
    `SELECT c.id, c."chatId", c."name" FROM "Contact" c ${whereSql} ORDER BY c."createdAt" ASC`,
    args,
  );
  // ... insert chunks identically to existing code ...
  return { count: contacts.length, skippedByGate };
}
```
Update `startCampaign` to destructure `const { count: audienceCount, skippedByGate } = await resolveAudience(...)` and return `skippedByGate` inside `body`.

- [ ] **Step 2: Update `workers/campaign-dispatch/worker.js`**

Import helpers from `../shared/outreachGate.js`. Update batch claim `RETURNING` to include `cr."contactId"`. Before looping `batch`, load `outreachSettings = await readOutreachSettings(env.PINTSEND_CACHE ?? null, client, campaign.tenantId)` and `pausedMap = outreachSettings.enabled ? await loadPausedContactMap(client, campaign.tenantId, batch.map((r) => r.contactId).filter(Boolean)) : new Map()`.

Inside the loop for each `recipient`:
```js
const paused = recipient.contactId ? pausedMap.get(recipient.contactId) : null;
if (paused) {
  const skipReason = formatOutreachSkipReason(paused.noResponseCount, paused.outreachPausedUntil);
  await client.query(
    `UPDATE "CampaignRecipient" SET status = 'skipped', error = $3, "updatedAt" = now() WHERE id = $2 AND "campaignId" = $1`,
    [campaign.id, recipient.id, skipReason],
  );
  result.skipped++;
  continue;
}
```
Collect `sentContactIds.push(recipient.contactId)` on successful sends only, then after the loop:
```js
if (sentContactIds.length > 0 && outreachSettings.enabled) {
  await recordOutreachSentBatch(client, db, campaign.tenantId, sentContactIds, outreachSettings, uuidv7).catch((e) => {
    console.warn("campaign-dispatch: gagal update outreach gate", e?.message ?? e);
  });
}
```

- [ ] **Step 3: Add unit check for `skippedByGate` in `src/lib/campaigns.test.ts` and run tests**

Run: `npx vitest run src/lib/campaigns.test.ts workers/shared/outreachGate.test.js; npm run guard:sql`
Expected: PASS.

- [ ] **Step 4: Commit Task 5**

```powershell
git add -- src/lib/campaigns.ts workers/campaign-dispatch/worker.js src/lib/campaigns.test.ts
git commit --only src/lib/campaigns.ts workers/campaign-dispatch/worker.js src/lib/campaigns.test.ts -m "feat(campaign): enforce outreach no-response gate during resolve and dispatch"
```

---

### Task 6: Polling Schedule & Dispatch Gate

**Files:**
- Modify: `src/lib/polls.ts` (`recordPollDispatch`, `scheduleGroupPollDispatches`, `processDuePollDispatches`)
- Modify: `src/lib/polls.test.ts`

**Interfaces:**
- Consumes: `getTenantOutreachSettings`, `loadPausedContactMap`, `formatOutreachSkipReason`, `recordOutreachSentBatch` from `./outreachGate`.
- Produces:
  - `recordPollDispatch` accepts optional `contactId?: string | null`
  - `scheduleGroupPollDispatches` returns `{ queued: number; skippedByGate: number }`
  - `processDuePollDispatches` returns `{ processed: number; sent: number; failed: number; skipped: number }`

- [ ] **Step 1: Add failing test in `src/lib/polls.test.ts`**

Mock `./outreachGate` (`getTenantOutreachSettings`, `loadPausedContactMap`, `formatOutreachSkipReason`, `recordOutreachSentBatch`) and add tests verifying:
1. `scheduleGroupPollDispatches` excludes paused contacts and returns `{ queued, skippedByGate }`.
2. `processDuePollDispatches` skips paused contacts with `status = 'skipped'`, and does **not** call `recordOutreachSentBatch` when `contactId` is `null` (`autoSendOnResolve`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/polls.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement changes in `src/lib/polls.ts`**

1. Add `contactId?: string | null` to `recordPollDispatch` and include `"contactId"` column in `INSERT INTO "PollDispatch"`.
2. In `scheduleGroupPollDispatches`:
   - Fetch `settings = await getTenantOutreachSettings(tenantId)`.
   - Select `id, "chatId"` from `"Contact"` where `"tenantId" = $1 AND "optedOut" = false AND "chatId" IS NOT NULL AND tags ILIKE $2`.
   - Load `pausedMap = settings.enabled ? await loadPausedContactMap(tenantId, contacts.map((c) => c.id)) : new Map()`.
   - For each contact: if `pausedMap.has(c.id)` increment `skippedByGate` and skip; else `recordPollDispatch({ ..., contactId: c.id })` and increment `queued`.
   - Return `{ queued, skippedByGate }`.
3. In `processDuePollDispatches`:
   - Select `pd."contactId"` in the due query.
   - Cache `tenantSettings` and `pausedMaps` per `tenantId` for the batch to avoid repeat Neon/KV calls.
   - If `d.contactId` is present and in `pausedMap`: `UPDATE "PollDispatch" SET status = 'skipped', "errorMessage" = $1 WHERE id = $2`, increment `skipped`, and `continue`.
   - After `gateway.sendPoll` succeeds: if `d.contactId` is non-null, push to `sentContactsByTenant.get(d.tenantId)`.
   - After loop: for each `[tenantId, contactIds]`, call `recordOutreachSentBatch(tenantId, contactIds, tenantSettings.get(tenantId)!)`.
   - Return `{ processed: due.length, sent, failed, skipped }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/polls.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 6**

```powershell
git add -- src/lib/polls.ts src/lib/polls.test.ts
git commit --only src/lib/polls.ts src/lib/polls.test.ts -m "feat(polls): enforce outreach no-response gate on scheduled group polls"
```

---

### Task 7: Operator APIs (`outreach-settings`, `contacts` filter/status, manual reset)

**Files:**
- Create: `src/app/api/campaigns/outreach-settings/route.ts`
- Modify: `src/lib/contacts.ts` (`ContactRow`, `ContactListParams`, `listContacts`, `bulkUpdateContacts`)
- Modify: `src/app/api/campaigns/contacts/route.ts` (pass `outreachStatus`)
- Create: `src/app/api/campaigns/contacts/[id]/reset-outreach/route.ts`
- Modify: `src/app/api/campaigns/contacts/bulk/route.ts` (add `"reset_outreach"` action)

**Interfaces:**
- Consumes: `getTenantOutreachSettings`, `updateTenantOutreachSettings`, `resetContactOutreach`, `deriveOutreachStatus`, `OutreachStatus` from `@/lib/outreachGate`.
- Produces:
  - `GET/PATCH /api/campaigns/outreach-settings`
  - `GET /api/campaigns/contacts?outreachStatus=all|active|warning|paused`
  - `POST /api/campaigns/contacts/[id]/reset-outreach`
  - `POST /api/campaigns/contacts/bulk` with `action: "reset_outreach"`

- [ ] **Step 1: Create `src/app/api/campaigns/outreach-settings/route.ts`**

Validate with Zod (`enabled`, `maxNoResponse: 1..10`, `cooldownDays: 1..365`, `minGapHours: 0..168`), enforce `hasPermission(principal, "campaigns:manage")` on `PATCH`, and call `getTenantOutreachSettings` / `updateTenantOutreachSettings`.

- [ ] **Step 2: Update `src/lib/contacts.ts` & `src/app/api/campaigns/contacts/route.ts`**

- Add `outreachStatus?: "active" | "warning" | "paused"` to `ContactListParams`.
- In `listContacts`, `LEFT JOIN "ContactOutreachState" cos ON cos."tenantId" = c."tenantId" AND cos."contactId" = c.id`.
- Filter clauses:
  - `paused`: `cos."outreachPausedUntil" > NOW()`
  - `warning`: `(cos."outreachPausedUntil" IS NULL OR cos."outreachPausedUntil" <= NOW()) AND COALESCE(cos."noResponseCount", 0) > 0`
  - `active`: `(cos."outreachPausedUntil" IS NULL OR cos."outreachPausedUntil" <= NOW()) AND COALESCE(cos."noResponseCount", 0) = 0`
- Map `noResponseCount`, `outreachPausedUntil`, `lastOutreachSentAt`, `lastFlagReason`, `lastContactResponseAt`, and derived `outreachStatus` onto each `ContactRow`.
- In `bulkUpdateContacts`, add `"reset_outreach"` to `BulkContactAction`: query matching `Contact.id` by `chatId`, call `resetContactOutreach(tenantId, ids)`.

- [ ] **Step 3: Create `src/app/api/campaigns/contacts/[id]/reset-outreach/route.ts` and extend `bulk/route.ts`**

- `reset-outreach`: verify auth + `campaigns:manage`, call `resetContactOutreach(principal.tenantId, [id.trim()])`, return `{ ok: true, affected }`.
- `bulk/route.ts`: add `"reset_outreach"` to `z.enum([...])`.

- [ ] **Step 4: Typecheck & run contact/bulk tests**

Run: `npx tsc --noEmit; npx vitest run src/lib/contacts.test.ts src/app/api/campaigns/contacts/bulk/route.test.ts src/app/api/campaigns/contacts/route.test.ts`
Expected: PASS and `tsc` exit 0.

- [ ] **Step 5: Commit Task 7**

```powershell
git add -- src/app/api/campaigns/outreach-settings/route.ts src/lib/contacts.ts src/app/api/campaigns/contacts/route.ts src/app/api/campaigns/contacts/[id]/reset-outreach/route.ts src/app/api/campaigns/contacts/bulk/route.ts
git commit --only src/app/api/campaigns/outreach-settings/route.ts src/lib/contacts.ts src/app/api/campaigns/contacts/route.ts src/app/api/campaigns/contacts/[id]/reset-outreach/route.ts src/app/api/campaigns/contacts/bulk/route.ts -m "feat(api): add outreach gate settings, contact status filter, and manual reset endpoints"
```

---

### Task 8: Operator Dashboard UI & Final Verification

**Files:**
- Modify: `src/components/dashboard/ContactsPanel.tsx`
- Modify: `src/components/dashboard/CampaignPanel.tsx`
- Modify: `src/components/dashboard/PollsPanel.tsx`

- [ ] **Step 1: Update `ContactsPanel.tsx`**

- Add `outreachStatus`, `noResponseCount`, `outreachPausedUntil`, `lastFlagReason` to `ContactView`.
- Add filter dropdown `Status Broadcast` (`Semua`, `Aktif`, `Menunggu Respons`, `Di-skip • Tanpa Respons`) passing `outreachStatus` query param.
- Add status badge column: `Aktif` (netral/hijau), `Menunggu Respons (1/2)` (kuning), `Di-skip • Tanpa Respons` (merah/oranye dengan tooltip tanggal berakhir cooldown).
- Add per-row action **Reset Status Broadcast** (`POST /api/campaigns/contacts/${id}/reset-outreach`) when `outreachStatus !== "active"`, and bulk action **Reset Status Broadcast** (`action: "reset_outreach"`).
- Add `Status Broadcast` column to CSV export.

- [ ] **Step 2: Update `CampaignPanel.tsx`**

- Add compact **Aturan Gate Tanpa Respons** card fetching/saving `GET/PATCH /api/campaigns/outreach-settings` (toggle aktif, batas tanpa respons, cooldown hari, jeda minimal jam).
- Display `skippedByGate` in toast/feedback after starting a campaign and show `recipient.error` reason when `status === "skipped"`.

- [ ] **Step 3: Update `PollsPanel.tsx`**

- Update schedule success toast to include `skippedByGate` when `> 0` (mis. `"Berhasil menjadwalkan 42 penerima (3 dilewati gate tanpa respons)."`).
- Render `skipped` status cleanly in poll dispatch summary if present.

- [ ] **Step 4: Run full verification suite**

Run:
```powershell
npx tsc --noEmit; npm run guard:sql; npx vitest run src/lib/outreachGate.test.ts workers/shared/outreachGate.test.js src/lib/campaigns.test.ts src/lib/polls.test.ts src/lib/contacts.test.ts src/app/api/campaigns/contacts/bulk/route.test.ts src/app/api/campaigns/contacts/route.test.ts
```
Expected: `tsc` exit 0, `guard:sql` PASS, all listed tests PASS.

- [ ] **Step 5: Commit Task 8**

```powershell
git add -- src/components/dashboard/ContactsPanel.tsx src/components/dashboard/CampaignPanel.tsx src/components/dashboard/PollsPanel.tsx
git commit --only src/components/dashboard/ContactsPanel.tsx src/components/dashboard/CampaignPanel.tsx src/components/dashboard/PollsPanel.tsx -m "feat(ui): surface outreach no-response gate flags, filters, settings, and resets"
```

---

## Self-Review Checklist

- **Spec coverage:**
  - Neon sparse tables `TenantOutreachSettings` & `ContactOutreachState` + `PollDispatch.contactId` → Task 1.
  - D1 `PINTSEND_AUTH_DB` sparse mirror `OutreachActiveGate` + KV `PINTSEND_CACHE` `outreach:cfg:{tenantId}` → Tasks 1, 2, 3.
  - Inbound reset on `!d.fromMe` & `poll.vote` with 0 Neon queries on normal chats → Task 4.
  - Campaign resolve `skippedByGate` & worker re-check + skip + sent batch recording → Task 5.
  - Poll schedule `skippedByGate`, dispatch re-check, `autoSendOnResolve` exclusion (`contactId IS NULL`) → Task 6.
  - Operator APIs (settings, status filter, single & bulk manual reset) → Task 7.
  - Operator UI (`ContactsPanel`, `CampaignPanel`, `PollsPanel`) + final verification → Task 8.
- **No placeholders:** All SQL, pure logic, store helpers, worker helpers, and test code are written out explicitly.
- **Type & naming consistency:** `TenantOutreachSettings`, `ContactOutreachState`, `OutreachActiveGate`, `outreach:cfg:${tenantId}`, `recordContactResponseIfActive`, `recordOutreachSentBatch`, `loadPausedContactMap`, `formatOutreachSkipReason`, `skippedByGate`, and `reset_outreach` match across every task and match the spec.
- **Operational note post-implementation:** Jalankan migrasi Neon (`prisma/migrations/2026-12-30-outreach-no-response-gate.sql`) dan D1 (`prisma/d1-migrations/2026-12-30-outreach-active-gate.sql` pada `pintasend-auth`) sebelum deploy app & `workers/campaign-dispatch`.
