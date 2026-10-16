# CORM Cache Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the layered KV → D1 → Neon read/write cache abstraction (`src/lib/cache/`) that lets PintaSend serve all reads from D1+KV while Neon stays write-once (SSOT), eliminating hot-path Neon reads.

**Architecture:** Three-layer cache. `readCached` checks KV (hot, short TTL) → D1 (replica) → Neon (cold-miss only, then write-through to D1). `writeThrough` runs a Neon mutation, warms D1, then invalidates KV. KV uses the codebase's existing embedded-`ts` TTL pattern (KV `expirationTtl` is only a 60s safety net; the logical TTL lives in the stored payload). This task builds the foundation only — no existing consumers are migrated yet.

**Tech Stack:** TypeScript (ESM), Vitest, Cloudflare bindings `PINTSEND_CACHE` (KV) and `PINTSEND_AUTH_DB` (D1), Neon via `@/lib/db`.

## Global Constraints

- Path alias `@/` → `src/` (already configured in `vitest.config.ts` and `tsconfig.json`).
- Test runner: Vitest. Run a single file with `npx vitest run <path>`; full suite `npm test`.
- Cloudflare bindings resolved through `getBinding` from `@/lib/cf`. KV binding name: `PINTSEND_CACHE`. D1 binding name: `PINTSEND_AUTH_DB`.
- D1 statements must use prepared statements with bound params (never interpolate values into SQL). This is enforced by the existing `@/lib/d1` helpers — reuse `queryD1` / `queryD1One` / `changesD1`; do not hand-roll D1 calls.
- KV `expirationTtl` minimum is 60 seconds. The logical TTL is stored inside the payload as an embedded `ts` field and checked on read (pattern established in `src/lib/deviceCache.ts` and `src/lib/tenantConfig.ts`). Replicate that pattern exactly.
- Graceful degradation: if a Cloudflare binding is unavailable (dev/unit tests), KV operations no-op safely and reads fall through to the next layer. Never throw for a missing binding.
- No new runtime dependencies.
- Follow existing code style: TypeScript interfaces for shapes, `async`/`await`, Indonesian comments are acceptable (codebase mixes id/en) — keep comments minimal and only where logic is non-obvious.
- Neon is the SSOT. Never read from Neon on a warm cache. Only `readCached`'s cold-miss path and the `mutate()` callback in `writeThrough` touch Neon.

---

## File Structure

- **`src/lib/cache/kv.ts`** — Safe KV access helpers (`kvGetRaw`, `kvPutRaw`, `kvDelete`, `getKv`). Wraps `getBinding("PINTSEND_CACHE")` with try/catch so an unavailable binding degrades to no-op/null. One responsibility: KV I/O.
- **`src/lib/cache/keys.ts`** — Canonical cache-key builders (`cacheKeys`). Pure functions, no I/O. Locks the key namespace.
- **`src/lib/cache/readCached.ts`** — `readCached<T>()`: the KV → D1 → Neon layered read with embedded-`ts` TTL and write-through to D1 on Neon hit. Depends on `kv.ts`.
- **`src/lib/cache/writeThrough.ts`** — `writeThrough<T>()`: run Neon mutation → warm D1 → invalidate KV. Depends on `kv.ts`.
- **`src/lib/cache/index.ts`** — Barrel re-export of the public surface (created in the final task).

**Tests:** `src/lib/cache/kv.test.ts`, `src/lib/cache/keys.test.ts`, `src/lib/cache/readCached.test.ts`, `src/lib/cache/writeThrough.test.ts`. Tests mock `@/lib/cf` (`getBinding`) to inject a fake KV (same technique as `src/lib/deviceCache.test.ts`).

---

### Task 1: KV access helpers (`src/lib/cache/kv.ts`)

**Files:**
- Create: `src/lib/cache/kv.ts`
- Test: `src/lib/cache/kv.test.ts`

**Interfaces:**
- Consumes: `getBinding` from `@/lib/cf`.
- Produces (used by Task 3 & 4):
  - `getKv(): Promise<KvLike | null>` — returns the KV binding or `null` when unavailable.
  - `kvGetRaw(key: string): Promise<string | null>` — raw string value or `null`.
  - `kvPutRaw(key: string, value: string, ttlSeconds: number): Promise<void>` — writes with `expirationTtl = max(60, ceil(ttlSeconds))`.
  - `kvDelete(key: string): Promise<void>` — deletes a key.
  - `interface KvLike { get(key): Promise<string|null>; put(key, value, opts?: {expirationTtl?: number}): Promise<void>; delete(key): Promise<void> }`

- [ ] **Step 1: Write the failing test**

Create `src/lib/cache/kv.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { getKv, kvGetRaw, kvPutRaw, kvDelete } from "./kv";

const fakeKv = {
  store: new Map<string, string>(),
  lastPut: null as { key: string; ttl?: number } | null,
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string, opts?: { expirationTtl?: number }) => {
    fakeKv.store.set(k, v);
    fakeKv.lastPut = { key: k, ttl: opts?.expirationTtl };
  }),
  delete: vi.fn(async (k: string) => {
    fakeKv.store.delete(k);
  }),
};

let bindingAvailable = true;
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (!bindingAvailable) throw new Error("binding tidak tersedia");
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

describe("cache/kv", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    fakeKv.lastPut = null;
    bindingAvailable = true;
    vi.clearAllMocks();
  });

  it("kvGetRaw mengembalikan nilai yang tersimpan", async () => {
    fakeKv.store.set("k", "hello");
    expect(await kvGetRaw("k")).toBe("hello");
  });

  it("kvGetRaw untuk key kosong → null", async () => {
    expect(await kvGetRaw("missing")).toBeNull();
  });

  it("kvPutRaw menyimpan nilai dengan expirationTtl >= 60", async () => {
    await kvPutRaw("k", "v", 30);
    expect(fakeKv.store.get("k")).toBe("v");
    expect(fakeKv.lastPut?.ttl).toBeGreaterThanOrEqual(60);
  });

  it("kvPutRaw menghormati TTL > 60", async () => {
    await kvPutRaw("k", "v", 120);
    expect(fakeKv.lastPut?.ttl).toBe(120);
  });

  it("kvDelete menghapus key", async () => {
    fakeKv.store.set("k", "v");
    await kvDelete("k");
    expect(fakeKv.store.has("k")).toBe(false);
  });

  it("binding tidak tersedia → semua operasi no-op aman (tidak throw)", async () => {
    bindingAvailable = false;
    expect(await getKv()).toBeNull();
    expect(await kvGetRaw("k")).toBeNull();
    await expect(kvPutRaw("k", "v", 60)).resolves.toBeUndefined();
    await expect(kvDelete("k")).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/cache/kv.test.ts`
Expected: FAIL — `Failed to resolve import "./kv"` (module does not exist yet).

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/cache/kv.ts`:

```ts
import { getBinding } from "@/lib/cf";

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

// KV expirationTtl minimum 60 detik — hanya jaring pengaman; TTL logis
// dijaga oleh payload (embedded `ts`) di pembaca.
const KV_MIN_TTL_S = 60;

export async function getKv(): Promise<KvLike | null> {
  try {
    return await getBinding<KvLike>("PINTSEND_CACHE");
  } catch {
    return null;
  }
}

export async function kvGetRaw(key: string): Promise<string | null> {
  const kv = await getKv();
  if (!kv) return null;
  try {
    return await kv.get(key);
  } catch {
    return null;
  }
}

export async function kvPutRaw(key: string, value: string, ttlSeconds: number): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  try {
    await kv.put(key, value, {
      expirationTtl: Math.max(KV_MIN_TTL_S, Math.ceil(ttlSeconds)),
    });
  } catch {
    /* ignore — degrade ke miss */
  }
}

export async function kvDelete(key: string): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    /* ignore */
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/cache/kv.test.ts`
Expected: PASS (all 6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/cache/kv.ts src/lib/cache/kv.test.ts
git commit -m "feat(cache): add graceful KV access helpers"
```

---

### Task 2: Cache key builders (`src/lib/cache/keys.ts`)

**Files:**
- Create: `src/lib/cache/keys.ts`
- Test: `src/lib/cache/keys.test.ts`

**Interfaces:**
- Consumes: none.
- Produces (canonical key namespace; used by later migration tasks):
  - `cacheKeys.apiKeyByHash(keyHash: string): string` → `apikey:hash:<keyHash>`
  - `cacheKeys.tenantConfig(tenantId: string): string` → `tenant:<tenantId>:config`
  - `cacheKeys.deviceById(tenantId: string, deviceId: string): string` → `device:id:<tenantId>:<deviceId>`
  - `cacheKeys.deviceBySession(openwaSessionId: string): string` → `device:session:<openwaSessionId>`
  - `cacheKeys.deviceList(tenantId: string): string` → `devices:<tenantId>:list`
  - `cacheKeys.msgCount(tenantId: string, month: string): string` → `quota:msgcount:<tenantId>:<month>` (month = `YYYY-MM`)
  - `cacheKeys.planAll(): string` → `plan:all`
  - `cacheKeys.platformSettings(): string` → `platform:settings`

- [ ] **Step 1: Write the failing test**

Create `src/lib/cache/keys.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { cacheKeys } from "./keys";

describe("cache/keys", () => {
  it("apiKeyByHash", () => {
    expect(cacheKeys.apiKeyByHash("abc123")).toBe("apikey:hash:abc123");
  });
  it("tenantConfig", () => {
    expect(cacheKeys.tenantConfig("t1")).toBe("tenant:t1:config");
  });
  it("deviceById menyertakan tenantId dan deviceId", () => {
    expect(cacheKeys.deviceById("t1", "d1")).toBe("device:id:t1:d1");
  });
  it("deviceBySession", () => {
    expect(cacheKeys.deviceBySession("owa-1")).toBe("device:session:owa-1");
  });
  it("deviceList", () => {
    expect(cacheKeys.deviceList("t1")).toBe("devices:t1:list");
  });
  it("msgCount menyertakan bulan YYYY-MM", () => {
    expect(cacheKeys.msgCount("t1", "2026-10")).toBe("quota:msgcount:t1:2026-10");
  });
  it("planAll", () => {
    expect(cacheKeys.planAll()).toBe("plan:all");
  });
  it("platformSettings", () => {
    expect(cacheKeys.platformSettings()).toBe("platform:settings");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/cache/keys.test.ts`
Expected: FAIL — `Failed to resolve import "./keys"`.

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/cache/keys.ts`:

```ts
// Canonical cache-key namespace. Kunci harus deterministik per entity + bentuk
// lookup agar invalidation (writeThrough) dan read (readCached) selalu cocok.
export const cacheKeys = {
  apiKeyByHash: (keyHash: string) => `apikey:hash:${keyHash}`,
  tenantConfig: (tenantId: string) => `tenant:${tenantId}:config`,
  deviceById: (tenantId: string, deviceId: string) => `device:id:${tenantId}:${deviceId}`,
  deviceBySession: (openwaSessionId: string) => `device:session:${openwaSessionId}`,
  deviceList: (tenantId: string) => `devices:${tenantId}:list`,
  msgCount: (tenantId: string, month: string) => `quota:msgcount:${tenantId}:${month}`,
  planAll: () => `plan:all`,
  platformSettings: () => `platform:settings`,
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/cache/keys.test.ts`
Expected: PASS (all 8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/cache/keys.ts src/lib/cache/keys.test.ts
git commit -m "feat(cache): add canonical cache key builders"
```

---

### Task 3: Layered read (`src/lib/cache/readCached.ts`)

**Files:**
- Create: `src/lib/cache/readCached.ts`
- Test: `src/lib/cache/readCached.test.ts`

**Interfaces:**
- Consumes: `kvGetRaw`, `kvPutRaw` from `./kv` (Task 1).
- Produces (used by migration tasks):
  - `interface ReadCachedOptions<T> { key: string; ttlSeconds: number; fromD1: () => Promise<T | null | undefined>; fromNeon: () => Promise<T | null | undefined>; toD1?: (value: T) => Promise<void> }`
  - `readCached<T>(opts: ReadCachedOptions<T>): Promise<T | null>` — KV hit → return; else D1 hit → cache in KV, return; else Neon hit → `toD1(value)` then cache in KV, return; else `null`. Neon is called only on cold miss.

- [ ] **Step 1: Write the failing test**

Create `src/lib/cache/readCached.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readCached } from "./readCached";

const fakeKv = {
  store: new Map<string, string>(),
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string) => {
    fakeKv.store.set(k, v);
  }),
  delete: vi.fn(async (k: string) => {
    fakeKv.store.delete(k);
  }),
};
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

const KEY = "device:id:t1:d1";
const TTL = 60;

describe("cache/readCached", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    vi.clearAllMocks();
  });

  it("KV hit (fresh) → return tanpa memanggil D1/Neon", async () => {
    fakeKv.store.set(KEY, JSON.stringify({ v: "cached", ts: Date.now() }));
    const fromD1 = vi.fn();
    const fromNeon = vi.fn();
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon });
    expect(out).toBe("cached");
    expect(fromD1).not.toHaveBeenCalled();
    expect(fromNeon).not.toHaveBeenCalled();
  });

  it("KV miss → D1 hit → return nilai D1, isi KV, TANPA ke Neon", async () => {
    const fromD1 = vi.fn(async () => "from-d1");
    const fromNeon = vi.fn();
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon });
    expect(out).toBe("from-d1");
    expect(fromD1).toHaveBeenCalledTimes(1);
    expect(fromNeon).not.toHaveBeenCalled();
    expect(fakeKv.store.has(KEY)).toBe(true);
  });

  it("KV + D1 miss → Neon hit → return nilai Neon, panggil toD1, isi KV", async () => {
    const fromD1 = vi.fn(async () => null);
    const fromNeon = vi.fn(async () => "from-neon");
    const toD1 = vi.fn(async () => {});
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon, toD1 });
    expect(out).toBe("from-neon");
    expect(fromNeon).toHaveBeenCalledTimes(1);
    expect(toD1).toHaveBeenCalledWith("from-neon");
    expect(fakeKv.store.has(KEY)).toBe(true);
  });

  it("semua miss → null dan tidak cache apa pun", async () => {
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => null,
      fromNeon: async () => null,
    });
    expect(out).toBeNull();
    expect(fakeKv.store.has(KEY)).toBe(false);
  });

  it("KV stale (TTL lewat) → dianggap miss, jatuh ke D1", async () => {
    vi.useFakeTimers();
    fakeKv.store.set(KEY, JSON.stringify({ v: "old", ts: Date.now() }));
    vi.advanceTimersByTime((TTL + 1) * 1000);
    const fromD1 = vi.fn(async () => "fresh");
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon: vi.fn() });
    expect(out).toBe("fresh");
    expect(fromD1).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("D1 hit TIDAK memanggil toD1 (hanya path Neon yang write-through ke D1)", async () => {
    const toD1 = vi.fn(async () => {});
    await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => "from-d1",
      fromNeon: vi.fn(),
      toD1,
    });
    expect(toD1).not.toHaveBeenCalled();
  });

  it("tanpa toD1 → Neon hit tetap return nilai", async () => {
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => null,
      fromNeon: async () => "no-tod1",
    });
    expect(out).toBe("no-tod1");
  });

  it("undefined dari D1 diperlakukan sebagai miss", async () => {
    const fromNeon = vi.fn(async () => "from-neon");
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => undefined,
      fromNeon,
    });
    expect(out).toBe("from-neon");
    expect(fromNeon).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/cache/readCached.test.ts`
Expected: FAIL — `Failed to resolve import "./readCached"`.

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/cache/readCached.ts`:

```ts
import { kvGetRaw, kvPutRaw } from "./kv";

export interface ReadCachedOptions<T> {
  /** Cache key (pakai builder dari ./keys). */
  key: string;
  /** TTL logis (detik) untuk lapisan KV. */
  ttlSeconds: number;
  /** Query replica D1. Kembalikan null/undefined bila miss. */
  fromD1: () => Promise<T | null | undefined>;
  /** Query Neon (SSOT) — hanya dipanggil saat D1 miss. */
  fromNeon: () => Promise<T | null | undefined>;
  /** Opsional: setelah Neon hit, write-through ke D1 agar D1 hangat utk read berikutnya. */
  toD1?: (value: T) => Promise<void>;
}

interface Stored<T> {
  v: T;
  ts: number;
}

function isFresh(ts: number, ttlSeconds: number): boolean {
  return Date.now() - ts <= ttlSeconds * 1000;
}

/**
 * Baca berlapis: KV (hot) → D1 (replica) → Neon (cold miss saja).
 * Neon hanya disentuh saat KV dan D1 sama-sama miss. Hasil Neon di-
 * write-through ke D1 lalu ke KV agar read berikutnya bebas Neon.
 */
export async function readCached<T>(opts: ReadCachedOptions<T>): Promise<T | null> {
  // 1. KV hot layer.
  const raw = await kvGetRaw(opts.key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Stored<T>;
      if (isFresh(parsed.ts, opts.ttlSeconds)) return parsed.v;
    } catch {
      /* payload korup → anggap miss */
    }
  }

  // 2. D1 replica.
  const d1Val = await opts.fromD1();
  if (d1Val !== null && d1Val !== undefined) {
    await kvPutRaw(opts.key, JSON.stringify({ v: d1Val, ts: Date.now() }), opts.ttlSeconds);
    return d1Val;
  }

  // 3. Neon — hanya saat cold miss.
  const neonVal = await opts.fromNeon();
  if (neonVal !== null && neonVal !== undefined) {
    if (opts.toD1) {
      try {
        await opts.toD1(neonVal);
      } catch {
        /* kegagalan write-through D1 dipulihkan oleh d1-resync */
      }
    }
    await kvPutRaw(opts.key, JSON.stringify({ v: neonVal, ts: Date.now() }), opts.ttlSeconds);
    return neonVal;
  }

  return null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/cache/readCached.test.ts`
Expected: PASS (all 8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/cache/readCached.ts src/lib/cache/readCached.test.ts
git commit -m "feat(cache): add layered KV->D1->Neon readCached"
```

---

### Task 4: Write-through + barrel (`src/lib/cache/writeThrough.ts`, `src/lib/cache/index.ts`)

**Files:**
- Create: `src/lib/cache/writeThrough.ts`
- Create: `src/lib/cache/index.ts`
- Test: `src/lib/cache/writeThrough.test.ts`

**Interfaces:**
- Consumes: `kvDelete` from `./kv` (Task 1); re-exports `readCached` (Task 3), `cacheKeys` (Task 2).
- Produces (used by migration tasks):
  - `interface WriteThroughOptions<T> { mutate: () => Promise<T>; invalidateKeys: string[]; toD1?: (value: T) => Promise<void> }`
  - `writeThrough<T>(opts: WriteThroughOptions<T>): Promise<T>` — runs `mutate()` against Neon (SSOT), warms D1 via `toD1(result)` (best-effort), then deletes each `invalidateKeys` entry from KV. On `mutate()` failure: rethrows and does NOT invalidate/warm.
  - `src/lib/cache/index.ts` re-exports: `readCached`, `ReadCachedOptions`, `writeThrough`, `WriteThroughOptions`, `cacheKeys`, `kvGetRaw`, `kvPutRaw`, `kvDelete`, `KvLike`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/cache/writeThrough.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { writeThrough } from "./writeThrough";

const fakeKv = {
  store: new Map<string, string>(),
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string) => {
    fakeKv.store.set(k, v);
  }),
  delete: vi.fn(async (k: string) => {
    fakeKv.store.delete(k);
  }),
};
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

describe("cache/writeThrough", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    vi.clearAllMocks();
  });

  it("mutate dijalankan sekali dan hasilnya dikembalikan", async () => {
    const mutate = vi.fn(async () => "result");
    const out = await writeThrough({ mutate, invalidateKeys: [] });
    expect(out).toBe("result");
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("meng-invalidate semua key yang diminta", async () => {
    fakeKv.store.set("a", "1");
    fakeKv.store.set("b", "2");
    await writeThrough({ mutate: async () => null, invalidateKeys: ["a", "b"] });
    expect(fakeKv.store.has("a")).toBe(false);
    expect(fakeKv.store.has("b")).toBe(false);
  });

  it("toD1 dipanggil dengan hasil mutate", async () => {
    const toD1 = vi.fn(async () => {});
    await writeThrough({ mutate: async () => "res", invalidateKeys: [], toD1 });
    expect(toD1).toHaveBeenCalledWith("res");
  });

  it("mutate throw → error diteruskan, TIDAK invalidate / TIDAK toD1", async () => {
    fakeKv.store.set("a", "1");
    const toD1 = vi.fn(async () => {});
    await expect(
      writeThrough({
        mutate: async () => {
          throw new Error("neon down");
        },
        invalidateKeys: ["a"],
        toD1,
      }),
    ).rejects.toThrow("neon down");
    expect(fakeKv.store.has("a")).toBe(true);
    expect(toD1).not.toHaveBeenCalled();
  });

  it("toD1 throw → tetap invalidate KV dan tetap kembalikan hasil (best-effort)", async () => {
    fakeKv.store.set("a", "1");
    const out = await writeThrough({
      mutate: async () => "res",
      invalidateKeys: ["a"],
      toD1: async () => {
        throw new Error("d1 down");
      },
    });
    expect(out).toBe("res");
    expect(fakeKv.store.has("a")).toBe(false);
  });

  it("tanpa toD1 → tetap invalidate dan kembalikan hasil", async () => {
    fakeKv.store.set("a", "1");
    const out = await writeThrough({ mutate: async () => "res", invalidateKeys: ["a"] });
    expect(out).toBe("res");
    expect(fakeKv.store.has("a")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/cache/writeThrough.test.ts`
Expected: FAIL — `Failed to resolve import "./writeThrough"`.

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/cache/writeThrough.ts`:

```ts
import { kvDelete } from "./kv";

export interface WriteThroughOptions<T> {
  /** Mutasi terhadap Neon (SSOT). Dijalankan tepat sekali. */
  mutate: () => Promise<T>;
  /** Kunci KV yang harus di-invalidate setelah mutasi sukses. */
  invalidateKeys: string[];
  /** Opsional: setelah mutasi sukses, hangatkan D1 agar read berikutnya bebas Neon. */
  toD1?: (value: T) => Promise<void>;
}

/**
 * Create Once Read Many: tulis ke Neon sekali, lalu jaga cache tetap benar.
 * Urutan: mutate (Neon) → hangatkan D1 → invalidate KV. Invalidate KV terakhir
 * agar read konkuren berikutnya mengisi ulang dari D1 yang sudah hangat.
 * Bila mutate gagal, error diteruskan tanpa menyentuh cache (tidak ada perubahan).
 */
export async function writeThrough<T>(opts: WriteThroughOptions<T>): Promise<T> {
  const result = await opts.mutate();

  if (opts.toD1) {
    try {
      await opts.toD1(result);
    } catch {
      /* kegagalan write-through D1 dipulihkan oleh d1-resync */
    }
  }

  for (const key of opts.invalidateKeys) {
    await kvDelete(key);
  }

  return result;
}
```

Create `src/lib/cache/index.ts`:

```ts
export { readCached, type ReadCachedOptions } from "./readCached";
export { writeThrough, type WriteThroughOptions } from "./writeThrough";
export { cacheKeys } from "./keys";
export { getKv, kvGetRaw, kvPutRaw, kvDelete, type KvLike } from "./kv";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/cache/writeThrough.test.ts`
Expected: PASS (all 6 tests).

- [ ] **Step 5: Verify barrel compiles + full cache suite green**

Run: `npx vitest run src/lib/cache`
Expected: PASS (kv + keys + readCached + writeThrough all green).

Run: `npx tsc --noEmit`
Expected: no type errors (confirms `index.ts` re-exports resolve).

- [ ] **Step 6: Commit**

```bash
git add src/lib/cache/writeThrough.ts src/lib/cache/index.ts src/lib/cache/writeThrough.test.ts
git commit -m "feat(cache): add writeThrough mutation helper and barrel export"
```

---

## Self-Review notes

- **Spec coverage:** This plan covers spec decomposition item 1 (cache core: `readCached` + `writeThrough` + `keys` + binding helpers). Sub-projects 2–6 (migrating consumers, tenant upsert + msgCount counter, workers, OpenWA backup) are intentionally out of scope — each becomes its own plan. No gap: this plan is the foundation those build on.
- **Placeholders:** None — every step has concrete code and exact test content.
- **Type consistency:** `ReadCachedOptions<T>`/`readCached` and `WriteThroughOptions<T>`/`writeThrough` signatures match across the Produces blocks, implementation, and barrel. `kvGetRaw`/`kvPutRaw`/`kvDelete` names are consistent between Task 1 and their use in Tasks 3–4.
