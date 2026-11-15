# Design: Create Once Read Many (CORM) Cache Layer

**Date:** 2026-10-16
**Status:** Approved (design), pending implementation plan
**Goal:** Eliminate continuous NeonDB compute (CU) usage. Neon free tier (~100 CU/month) must not be exhausted before month end.

## Problem

NeonDB is used as the live read source across the PintaSend Cloudflare worker (Next.js App Router via OpenNext) and its cron workers. The current Neon query stats show:

- 673× per-connection bookkeeping queries (`RESET ALL`, `DEALLOCATE ALL`, `DISCARD TEMP`, `CLOSE ALL`, `UNLISTEN *`, `SET SESSION AUTHORIZATION DEFAULT`) — driven by the `@neondatabase/serverless` HTTP driver doing transaction bookkeeping per call. Each adds round-trips/compute.
- 164× `INSERT INTO "Tenant" … ON CONFLICT DO NOTHING` — a check-and-seed upsert run on nearly every request.
- 158× `SELECT … FROM "Device" WHERE id = $1 AND "tenantId" = $2`, 96× `SELECT … FROM "Device" WHERE "openwaSessionId" = $1`.
- 6× heavy combined `SELECT` from Tenant+Plan+TenantAddon+`COUNT(*) MessageLog` (tenant config).
- 6× `SELECT … FROM "ApiKey" LEFT JOIN "Tenant"` (auth on every authenticated request).

The overwhelmingly hot path is reads. If all reads are served from cache, the vast majority of Neon compute disappears.

## Scope

**In scope:** Cloudflare side only — the Next.js worker and its cron workers (d1-resync, campaign dispatch, template-sync, webhook-delivery, message-retention).

**Out of scope:** OpenWA (Ionos VPS). Verified read-only on 2026-10-16 that the openwa-api container runs on its own SQLite (`/app/data/openwa.sqlite`, `main.sqlite`), has no Postgres/Redis running, and holds no connection to Neon port 5432. The `backup/.neon.env` on that host is a leftover from a one-time import. OpenWA consumes zero Neon CU and needs no changes.

Neon remains the SSOT (single source of truth). Prisma schema is unchanged.

## Principle: Create Once Read Many

- **Write** to Neon exactly once per state change (create/insert/update). Never read back from Neon on the hot path.
- **Read** always from D1 (Cloudflare D1, replicated subset of Neon) + KV (hot cache).
- On cold cache miss only, fall through to Neon once, then write-through to D1 + KV.

## Architecture

### Read abstraction — `src/lib/cache/readCached.ts`

```
readCached<T>(key, { d1Sql, neonSql, ttlSeconds, kind }): Promise<T | null>
  1. KV hot cache lookup (per-entity key)     → hit? return
  2. D1 replica query                         → hit? write KV, return
  3. Neon (ONLY on cold miss)                 → write-through D1 + KV, return
  4. Return null on miss
```

### Write abstraction — `src/lib/cache/writeThrough.ts`

```
writeThrough<T>(key, mutation: () => Promise<T>): Promise<T>
  1. Execute mutation against Neon (SSOT)
  2. Invalidate the corresponding KV key(s)
  3. Upsert/update the corresponding D1 row(s) (from mutation result)
  4. Return result
```

D1 is kept warm via write-through, so reads almost never fall to Neon. The periodic `d1-resync` remains as a safety net.

### Key builders — `src/lib/cache/keys.ts`

Deterministic cache keys per entity and lookup shape, e.g.:
- `apikey:hash:<keyHash>`
- `tenant:config:<tenantId>`
- `device:id:<tenantId>:<deviceId>`
- `device:session:<openwaSessionId>`
- `device:list:<tenantId>`
- `quota:msgcount:<tenantId>:<YYYY-MM>` — counter akuntansi (TTL sampai awal bulan berikutnya, bukan 60 dtk). Hanya pesan **keluar non-gagal** yang menambah; KV miss dihitung ulang dari Neon lalu di-seed (`src/lib/quotaCounter.ts`, `workers/shared/quota.js`).
- `plan:all`, `platform:settings`

## Consistency model (chosen to maximize CU savings)

| Data | Read source | TTL | Invalidation | Rationale |
|---|---|---|---|---|
| ApiKey + Tenant (auth) | D1 + KV | 30s | write-through on revoke / suspend | Security-sensitive; 30s revocation lag acceptable |
| Device + Device.status | D1 + KV | 60s | on device write + status webhook | Already event-driven |
| Tenant plan / addon / quota | D1 + KV | 60s | on admin mutation | |
| MessageLog `msgCount` (monthly quota) | **D1 counter** incremented on insert | 60s | — | Removes the live `COUNT(*)` aggregate |
| Plan / PlatformSetting | D1 + KV | 5min | on admin mutation | Near-static config |
| WebhookDelivery / Template sync jobs | none (worker-internal) | — | — | Write-only queue, no hot reads |

All reads are **eventually consistent** (bounded by TTL, and further bounded by write-through invalidation on mutation). No value requires live-exact reads.

## The three biggest CU wins

1. **Kill the live `COUNT(*) MessageLog`** (msg quota) — replace with a D1 counter (`quota:msgcount:<tenantId>:<YYYY-MM>`) incremented on each `MessageLog` insert. The tenant-config combined query no longer aggregates MessageLog.
2. **Kill the 164× Tenant check-and-seed upsert** — introduce a KV negative-lookup (60s TTL) keyed by `nalaniagaStoreId`. Run the `INSERT … ON CONFLICT` exactly once on true cold-create; never re-run for an existing tenant.
3. **Eliminate connection-overhead queries** (`RESET ALL` / `DEALLOCATE ALL` / `DISCARD …` ×673) — most originate from per-call transaction bookkeeping on every Neon call. Removing ~all hot-path Neon reads removes most of these. Remaining writes use a single batched `query` call where possible.

## d1-resync hardening

Change the current 4-hour full `d1-resync` to an **incremental sync every 5–15 minutes** using an `updatedAt` watermark, so D1 drift is small and the Neon fallback on D1 miss stays a rare safety net (cold start, cache purge).

## Decomposition (each becomes its own plan → implementation cycle)

1. **`src/lib/cache/` core** — `readCached` + `writeThrough` + `keys` + D1/KV binding helpers. Foundation; no behavior change yet.
2. **Migrate hot read paths** — `authStore` (verifyApiKey), `deviceCache`, `tenantConfig`, `credit`/`billing`, `catalog`, `platformSettings`.
3. **Tenant upsert + msgCount counter** — KV negative-lookup for tenant seed, D1 counter for monthly message quota.
4. **Workers migration** — incremental `d1-resync`, and read-path migration in campaign dispatch / template-sync / webhook-delivery / message-retention.
5. **Remove remaining direct `@/lib/db` reads** on hot paths; route through `readCached`.
6. **OpenWA SQLite → D1 audit backup** — Worker ingestion endpoint + D1 `openwa_backup` tables + VPS `export-to-d1` agent (hourly cron + device-add trigger).

## Audit-trail backup: OpenWA SQLite → D1

OpenWA's data lives only in SQLite on the Ionos VPS (`/app/data/openwa.sqlite`, `/app/data/main.sqlite`). For audit trail and disaster recovery, this must be backed up automatically to D1.

**Constraint:** D1 is bound to the PintaSend Cloudflare Worker (`PINTSEND_AUTH_DB`); the VPS cannot write to D1 directly. The backup therefore **pushes from the VPS → Worker ingestion endpoint → D1**.

### Backup agent (VPS side) — `export-to-d1` script (pm2 / cron)
- Reads the audit-relevant tables **incrementally** by `rowid` watermark since the last successful export (append-only, no full snapshot).
- Batches rows as JSON and `POST`s to `https://pintasend.satupintudigital.co.id/api/internal/openwa-backup` with a shared-secret header.
- Idempotent: safe to re-run; skips already-exported `rowid`s.
- Guarded with `flock` to prevent overlapping runs.

**Tables backed up (append-only logs):** `messages`, `sessions`, `templates`, `status_updates`, `ingress_events`, `message_batches`, `webhook_delivery_failures`, `webhook_outbox_events`, and `audit_logs` (from `main.sqlite`). Skipped: FTS index tables (`messages_fts*`), `migrations`.

### Triggers
1. **Guaranteed baseline:** VPS cron every **1 hour** (`flock`-guarded) → incremental export.
2. **On device add (tighter freshness):** after the worker provisions a device, it calls a small authenticated VPS endpoint `POST /export-now` (pm2-managed) which runs the same export immediately. **Confirmed** (Option A) — gives device logs in D1 within seconds of provisioning.

### Worker ingestion endpoint — `POST /api/internal/openwa-backup`
- Authenticated via a shared secret (`OPENWA_BACKUP_TOKEN`) — the VPS holds only this narrow token, never the Cloudflare API token.
- Upserts rows into a D1 append-only table and advances a per-table watermark.

**D1 schema:**
```sql
CREATE TABLE openwa_backup (
  sourceTable TEXT NOT NULL,
  sourceRowid INTEGER NOT NULL,
  payload     TEXT NOT NULL,       -- JSON of the source row
  capturedAt  TEXT NOT NULL,
  batchId     TEXT,
  PRIMARY KEY (sourceTable, sourceRowid)
);
CREATE TABLE openwa_backup_watermark (
  sourceTable TEXT PRIMARY KEY,
  lastRowid   INTEGER NOT NULL,
  syncedAt    TEXT NOT NULL
);
```
Dedup by `(sourceTable, sourceRowid)` via upsert, so re-runs never duplicate.

### Retention note
D1 has a 10 GB account cap and `webhook_delivery_failures` grows quickly. The design is append-only for audit integrity. If growth becomes a concern, add a rollup/archive policy (e.g. move rows older than N days to R2) — flagged here, not built in the first pass.

## Decisions recorded after whole-branch review

- **Negative caching approach (sub-project 2 prereq):** decided on the **sentinel-wrapper** pattern — cache an explicit `{ found: false }` marker for absent entities (invalid API keys, unknown sessions) so misses do not hit Neon on every request. No core change in sub-project 1 (YAGNI; the foundation has no consumers); apply during the auth-path migration of sub-project 2. The alternative (`negativeTtlSeconds` option in `readCached`) is recorded for reconsideration if a later consumer needs a different TTL for negatives.

## Error handling

- **D1/KV unavailable:** fall through to the next layer (KV → D1 → Neon). Neon is always the final fallback, so correctness is preserved even if the cache layer fails; the cost is only higher CU during the incident.
- **D1 miss after mutation (write-through failure):** `d1-resync` reconciliation repairs drift within the sync interval. The KV layer covers the gap meanwhile.
- **Counter drift (msgCount):** the counter is re-derived from Neon (`COUNT(*)`) on the periodic resync, so drift is bounded and self-healing.

## Testing

- Unit tests for `readCached` layer ordering (KV hit short-circuits; D1 hit writes KV; Neon only on miss) using mocked bindings.
- Unit tests for `writeThrough` (mutation runs once against Neon, KV invalidated, D1 updated).
- Unit tests for the msgCount counter increment and KV negative-lookup for tenant seed.
- Integration tests for `verifyApiKey`, device lookup, and tenant-config read paths confirming no Neon query on warm cache.

## Success criteria

- Warm-cache hot path issues **zero** Neon queries (read or write) per request.
- Neon query count per day drops by >90% vs. the current baseline.
- Monthly CU usage stays well under the free-tier limit for the full month under normal traffic.
