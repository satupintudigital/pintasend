import { queryD1 } from "@/lib/d1";
import { query } from "@/lib/db";
import { invalidateAiQuotaCache } from "@/lib/quota";
import { uuidv7 } from "@/lib/uuidv7";
import { tenantAddonActiveWhere, invalidateTenantConfig } from "@/lib/tenantConfig";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";

export type TenantListStatus = "all" | "active" | "suspended" | "archived";
export type TenantSortBy = "name" | "createdAt" | "planName" | "devices" | "users" | "messages";
export type TenantSortDir = "asc" | "desc";

export class DuplicateNalaniagaStoreIdError extends Error {
  constructor(message = "nalaniagaStoreId sudah digunakan tenant lain") {
    super(message);
    this.name = "DuplicateNalaniagaStoreIdError";
  }
}

const TENANT_SORT_COLUMNS: Record<TenantSortBy, string> = {
  name: "t.name",
  createdAt: 't."createdAt"',
  planName: "p.name",
  devices: "devices",
  users: "users",
  messages: "messages",
};

function buildTenantListWhere(params: {
  q?: string;
  status?: string;
  planId?: string;
}): { where: string; whereArgs: unknown[] } {
  const clauses: string[] = [];
  const whereArgs: unknown[] = [];

  const q = (params.q ?? "").trim();
  if (q) {
    // Escape wildcard LIKE (% _ \) agar input dicari literal.
    const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
    whereArgs.push(`%${escaped}%`);
    clauses.push(`t.name ILIKE $${whereArgs.length}`);
  }

  const status = (params.status ?? "all").trim();
  if (status === "active") {
    clauses.push('t."suspendedAt" IS NULL AND t."archivedAt" IS NULL');
  } else if (status === "suspended") {
    clauses.push('t."suspendedAt" IS NOT NULL AND t."archivedAt" IS NULL');
  } else if (status === "archived") {
    clauses.push('t."archivedAt" IS NOT NULL');
  }

  const planId = (params.planId ?? "").trim();
  if (planId) {
    whereArgs.push(planId);
    clauses.push(`t."planId" = $${whereArgs.length}`);
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    whereArgs,
  };
}

export interface TenantListRow {
  id: string;
  name: string;
  nalaniagaStoreId?: string | null;
  catalogScope?: string;
  createdAt: string;
  suspendedAt: string | null;
  archivedAt: string | null;
  planId: string | null;
  planName: string | null;
  delayEnabled: boolean;
  devices: number;
  users: number;
  messages: number;
}

// Daftar tenant + statistik (platform admin). Baca Neon (source of truth).
// Jalur admin berfrekuensi rendah — tidak terikat aturan 0-koneksi jalur hot.
export async function listTenants(params: {
  q?: string;
  status?: TenantListStatus;
  planId?: string;
  sortBy?: TenantSortBy;
  sortDir?: TenantSortDir;
  page?: number;
  limit?: number;
}): Promise<{ tenants: TenantListRow[]; total: number }> {
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));
  const page = Math.max(1, params.page ?? 1);
  const offset = limit * (page - 1);
  const { where, whereArgs } = buildTenantListWhere(params);

  const sortCol =
    params.sortBy && Object.prototype.hasOwnProperty.call(TENANT_SORT_COLUMNS, params.sortBy)
      ? TENANT_SORT_COLUMNS[params.sortBy]
      : TENANT_SORT_COLUMNS.createdAt;
  const sortDir = params.sortDir === "asc" ? "ASC" : "DESC";

  const [countRows, tenantRows] = await Promise.all([
    query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "Tenant" t ${where}`,
      whereArgs,
    ),
    query<TenantListRow>(
      `SELECT t.id, t.name, t."nalaniagaStoreId", t."catalogScope", t."createdAt", t."suspendedAt", t."archivedAt",
              t."planId", p.name AS "planName", t."delayEnabled",
              (SELECT COUNT(*)::int FROM "Device" d WHERE d."tenantId" = t.id) AS devices,
              (SELECT COUNT(*)::int FROM "User" u WHERE u."tenantId" = t.id) AS users,
              (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."tenantId" = t.id) AS messages
       FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId"
       ${where} ORDER BY ${sortCol} ${sortDir} LIMIT $${whereArgs.length + 1} OFFSET $${whereArgs.length + 2}`,
      [...whereArgs, limit, offset],
    ),
  ]);

  return { tenants: tenantRows, total: Number(countRows[0]?.count ?? 0) };
}

export async function listTenantsForExport(params: {
  q?: string;
  status?: string;
  planId?: string;
}): Promise<TenantListRow[]> {
  const { where, whereArgs } = buildTenantListWhere(params);
  return query<TenantListRow>(
    `SELECT t.id, t.name, t."nalaniagaStoreId", t."catalogScope", t."createdAt", t."suspendedAt", t."archivedAt",
            t."planId", p.name AS "planName", t."delayEnabled",
            (SELECT COUNT(*)::int FROM "Device" d WHERE d."tenantId" = t.id) AS devices,
            (SELECT COUNT(*)::int FROM "User" u WHERE u."tenantId" = t.id) AS users,
            (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."tenantId" = t.id) AS messages
     FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId"
     ${where} ORDER BY t."createdAt" DESC LIMIT 5000`,
    whereArgs,
  );
}

export async function getTenantStatusCounts(): Promise<{
  total: number;
  active: number;
  suspended: number;
  archived: number;
}> {
  const rows = await query<{
    total: number;
    active: number;
    suspended: number;
    archived: number;
  }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE "suspendedAt" IS NULL AND "archivedAt" IS NULL)::int AS active,
            COUNT(*) FILTER (WHERE "suspendedAt" IS NOT NULL AND "archivedAt" IS NULL)::int AS suspended,
            COUNT(*) FILTER (WHERE "archivedAt" IS NOT NULL)::int AS archived
     FROM "Tenant"`,
  );
  const r = rows[0];
  return {
    total: Number(r?.total ?? 0),
    active: Number(r?.active ?? 0),
    suspended: Number(r?.suspended ?? 0),
    archived: Number(r?.archived ?? 0),
  };
}

export interface TenantDetailRow {
  id: string;
  name: string;
  nalaniagaStoreId?: string | null;
  catalogScope?: string;
  createdAt: string;
  suspendedAt: string | null;
  archivedAt: string | null;
  planId: string | null;
  planName: string | null;
  delayEnabled: boolean;
  delayAddonActive: boolean;
  watermarkAddonActive: boolean;
  messageRetentionDays: number;
  devices: number;
  users: number;
  messages: number;
}

export async function getTenantDetail(id: string): Promise<TenantDetailRow | null> {
  const rows = await query<TenantDetailRow>(
    `SELECT t.id, t.name, t."nalaniagaStoreId", t."catalogScope", t."createdAt", t."suspendedAt", t."archivedAt",
            t."planId", p.name AS "planName",
            t."delayEnabled",
            COALESCE(t."messageRetentionDays", 30) AS "messageRetentionDays",
            EXISTS(SELECT 1 FROM "TenantAddon" a
                   WHERE a."tenantId" = t.id AND a.key = 'random_delay' AND ${tenantAddonActiveWhere("a")}) AS "delayAddonActive",
            EXISTS(SELECT 1 FROM "TenantAddon" a
                   WHERE a."tenantId" = t.id AND a.key = 'remove_watermark' AND ${tenantAddonActiveWhere("a")}) AS "watermarkAddonActive",
            (SELECT COUNT(*)::int FROM "Device" d WHERE d."tenantId" = t.id) AS devices,
            (SELECT COUNT(*)::int FROM "User" u WHERE u."tenantId" = t.id) AS users,
            (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."tenantId" = t.id) AS messages
     FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "23505" || e.code === "P2002") return true;
  if (typeof e.message === "string") {
    const msg = e.message.toLowerCase();
    return msg.includes("duplicate key") || msg.includes("unique constraint");
  }
  return false;
}

export async function updateTenant(
  id: string,
  patch: { name?: string; nalaniagaStoreId?: string | null; catalogScope?: "umkm" | "campus" },
): Promise<TenantDetailRow | null> {
  const sets: string[] = [];
  const args: unknown[] = [];

  if (patch.name !== undefined) {
    args.push(patch.name);
    sets.push(`name = $${args.length}`);
  }
  if (patch.nalaniagaStoreId !== undefined) {
    args.push(patch.nalaniagaStoreId);
    sets.push(`"nalaniagaStoreId" = $${args.length}`);
  }
  if (patch.catalogScope !== undefined) {
    args.push(patch.catalogScope);
    sets.push(`"catalogScope" = $${args.length}`);
  }

  if (sets.length === 0) {
    return getTenantDetail(id);
  }

  args.push(id);
  try {
    const rows = await query<{ id: string }>(
      `UPDATE "Tenant" SET ${sets.join(", ")} WHERE id = $${args.length} RETURNING id`,
      args,
    );
    if (rows.length === 0) return null;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new DuplicateNalaniagaStoreIdError();
    }
    throw err;
  }

  await invalidateTenantConfig(id);
  return getTenantDetail(id);
}

export async function archiveTenant(
  id: string,
): Promise<{ ok: true; archivedAt: string } | { ok: false; reason: "not_found" | "already_archived" }> {
  const existing = await query<{ id: string; archivedAt: string | null }>(
    'SELECT id, "archivedAt" FROM "Tenant" WHERE id = $1',
    [id],
  );
  if (existing.length === 0) {
    return { ok: false, reason: "not_found" };
  }
  if (existing[0].archivedAt) {
    return { ok: false, reason: "already_archived" };
  }

  const rows = await query<{ archivedAt: Date | string }>(
    'UPDATE "Tenant" SET "archivedAt" = NOW(), "suspendedAt" = COALESCE("suspendedAt", NOW()) WHERE id = $1 AND "archivedAt" IS NULL RETURNING "archivedAt"',
    [id],
  );
  if (rows.length === 0) {
    return { ok: false, reason: "already_archived" };
  }

  await invalidateTenantConfig(id);
  const archivedAt =
    rows[0].archivedAt instanceof Date
      ? rows[0].archivedAt.toISOString()
      : String(rows[0].archivedAt);
  return { ok: true, archivedAt };
}

export interface PlanRow {
  id: string;
  name: string;
  tagline: string;
  priceDisplay: string;
  priceMonthly: number | null;
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
  maxStorageMb: number;
  maxFaq: number | null;
  maxMonthlyActiveUsers: number | null;
  maxContacts: number | null;
  maxAiRepliesPerMonth: number | null;
  maxCampaignsPerMonth: number | null;
  maxBroadcastRecipients: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay: boolean;
  isActive: boolean;
  /** Jenis plan: "subscription" (bulanan) | "prepaid" (per pesan). */
  kind: string;
  /** Segmen katalog paket: "umkm" | "campus". */
  catalogScope?: string;
  /** Tampil di katalog publik / halaman harga. */
  isPublic: boolean;
  /** Urutan tampil katalog (kecil = lebih dulu). */
  sortOrder: number;
}

export async function listPlans(): Promise<PlanRow[]> {
  return query<PlanRow>(
    'SELECT id, name, tagline, "priceDisplay", "priceMonthly", "maxDevices", "maxUsers", "maxMessagesPerMonth", "maxStorageMb", "maxFaq", "maxMonthlyActiveUsers", "maxContacts", "maxAiRepliesPerMonth", "maxCampaignsPerMonth", "maxBroadcastRecipients", "includedInsightsStandardPerMonth", "includedInsightsDeepPerMonth", "includesDelay", "isActive", kind, "catalogScope", "isPublic", "sortOrder" FROM "Plan" ORDER BY "sortOrder" ASC, name ASC',
  );
}

export interface PlatformOrderRow {
  id: string;
  tenantId: string;
  tenantName: string;
  kind: string;
  status: string;
  amount: number;
  payMethod: string | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
}

export type OrderSortBy = "createdAt" | "amount" | "status" | "kind" | "tenantName" | "paidAt";
export type OrderSortDir = "asc" | "desc";

const ORDER_SORT_COLUMNS: Record<OrderSortBy, string> = {
  createdAt: 'o."createdAt"',
  amount: "o.amount",
  status: "o.status",
  kind: "o.kind",
  tenantName: "t.name",
  paidAt: 'o."paidAt"',
};

function buildOrderListWhere(params: {
  q?: string;
  status?: string;
  kind?: string;
}): { where: string; args: unknown[] } {
  const clauses: string[] = [];
  const args: unknown[] = [];

  const q = (params.q ?? "").trim();
  if (q) {
    const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
    args.push(`%${escaped}%`);
    const p = `$${args.length}`;
    clauses.push(`(o.id ILIKE ${p} OR t.name ILIKE ${p} OR COALESCE(o."payMethod", '') ILIKE ${p})`);
  }

  const status = (params.status ?? "").trim();
  if (status && status !== "all") {
    args.push(status);
    clauses.push(`o.status = $${args.length}`);
  }

  const kind = (params.kind ?? "").trim();
  if (kind && kind !== "all") {
    args.push(kind);
    clauses.push(`o.kind = $${args.length}`);
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    args,
  };
}

// Daftar semua order (platform admin) — opsional filter status. Dipakai
// halaman /platform/orders + tombol Resync (POST /api/billing/sync).
export async function listPlatformOrders(status?: string, limit = 200): Promise<PlatformOrderRow[]> {
  return query<PlatformOrderRow>(
    `SELECT o.id, o."tenantId", t.name AS "tenantName", o.kind, o.status, o.amount,
            o."payMethod", o."createdAt", o."paidAt", o."expiresAt"
     FROM "Order" o JOIN "Tenant" t ON t.id = o."tenantId"
     WHERE ($1::text IS NULL OR o.status = $1)
     ORDER BY o."createdAt" DESC LIMIT $2`,
    [status ?? null, Math.min(500, Math.max(1, limit))],
  );
}

export async function listPlatformOrdersPaginated(params: {
  q?: string;
  status?: string;
  kind?: string;
  sortBy?: OrderSortBy;
  sortDir?: OrderSortDir;
  page?: number;
  pageSize?: number;
}): Promise<{ orders: PlatformOrderRow[]; total: number; page: number; pageSize: number }> {
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const page = Math.max(1, params.page ?? 1);
  const offset = pageSize * (page - 1);
  const { where, args } = buildOrderListWhere(params);

  const sortCol =
    params.sortBy && Object.prototype.hasOwnProperty.call(ORDER_SORT_COLUMNS, params.sortBy)
      ? ORDER_SORT_COLUMNS[params.sortBy]
      : ORDER_SORT_COLUMNS.createdAt;
  const sortDir = params.sortDir === "asc" ? "ASC" : "DESC";

  const [countRows, orderRows] = await Promise.all([
    query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "Order" o JOIN "Tenant" t ON t.id = o."tenantId" ${where}`,
      args,
    ),
    query<PlatformOrderRow>(
      `SELECT o.id, o."tenantId", t.name AS "tenantName", o.kind, o.status, o.amount,
              o."payMethod", o."createdAt", o."paidAt", o."expiresAt"
       FROM "Order" o JOIN "Tenant" t ON t.id = o."tenantId"
       ${where} ORDER BY ${sortCol} ${sortDir} LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, pageSize, offset],
    ),
  ]);

  return {
    orders: orderRows,
    total: Number(countRows[0]?.count ?? 0),
    page,
    pageSize,
  };
}

export async function listPlatformOrdersForExport(params: {
  q?: string;
  status?: string;
  kind?: string;
}): Promise<PlatformOrderRow[]> {
  const { where, args } = buildOrderListWhere(params);
  return query<PlatformOrderRow>(
    `SELECT o.id, o."tenantId", t.name AS "tenantName", o.kind, o.status, o.amount,
            o."payMethod", o."createdAt", o."paidAt", o."expiresAt"
     FROM "Order" o JOIN "Tenant" t ON t.id = o."tenantId"
     ${where} ORDER BY o."createdAt" DESC LIMIT 5000`,
    args,
  );
}

export async function cancelPlatformOrder(
  id: string,
): Promise<
  | { ok: true }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "not_pending"; status?: string }
> {
  const existing = await query<{ id: string; status: string }>(
    'SELECT id, status FROM "Order" WHERE id = $1',
    [id],
  );
  if (existing.length === 0) {
    return { ok: false, reason: "not_found" };
  }
  if (existing[0].status !== "pending") {
    return { ok: false, reason: "not_pending", status: existing[0].status };
  }

  const updated = await query<{ id: string }>(
    `UPDATE "Order" SET status = 'cancelled' WHERE id = $1 AND status = 'pending' RETURNING id`,
    [id],
  );
  if (updated.length === 0) {
    return { ok: false, reason: "not_pending" };
  }
  return { ok: true };
}

/** Plan aktif tenant saat ini (undefined = tenant tidak ditemukan). */
export async function getTenantPlanId(tenantId: string): Promise<string | null | undefined> {
  const rows = await query<{ planId: string | null }>(
    'SELECT "planId" FROM "Tenant" WHERE id = $1',
    [tenantId],
  );
  return rows[0]?.planId;
}

// Assign plan ke tenant (null = tanpa plan / tanpa kuota).
// Saat berpindah ke plan berbayar (non-demo), hapus trialEndsAt agar akun
// tidak ikut terblokir saat masa demo 14 hari berakhir, pastikan activatedAt terisi,
// sinkronkan ke D1, dan invalidate cache KV quota + tenantConfig.
export async function setTenantPlan(tenantId: string, planId: string | null): Promise<boolean> {
  const isPaidPlan = Boolean(planId && planId !== DEMO_PLAN_ID);
  const rows = isPaidPlan
    ? await query<{ id: string }>(
        'UPDATE "Tenant" SET "planId" = $1, "planAssignedAt" = now(), "trialEndsAt" = NULL, "activatedAt" = COALESCE("activatedAt", now()) WHERE id = $2 RETURNING id',
        [planId, tenantId],
      )
    : await query<{ id: string }>(
        'UPDATE "Tenant" SET "planId" = $1, "planAssignedAt" = now() WHERE id = $2 RETURNING id',
        [planId, tenantId],
      );
  if (rows.length > 0) {
    await Promise.all([
      isPaidPlan
        ? queryD1(
            'UPDATE Tenant SET planId = ?, trialEndsAt = NULL, activatedAt = COALESCE(activatedAt, ?) WHERE id = ?',
            [planId, new Date().toISOString(), tenantId],
          ).catch((e) => console.error("platform: sync planId D1 gagal:", e))
        : queryD1("UPDATE Tenant SET planId = ? WHERE id = ?", [planId, tenantId]).catch((e) =>
            console.error("platform: sync planId D1 gagal:", e),
          ),
      invalidateAiQuotaCache(tenantId),
      invalidateTenantConfig(tenantId),
    ]);
    return true;
  }
  return false;
}

// Toggle config delay per tenant (platform admin).
export async function setTenantDelayEnabled(tenantId: string, enabled: boolean): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'UPDATE "Tenant" SET "delayEnabled" = $1 WHERE id = $2 RETURNING id',
    [enabled, tenantId],
  );
  if (rows.length > 0) {
    await invalidateTenantConfig(tenantId);
    return true;
  }
  return false;
}

// Grant/revoke addon tenant (upsert). Key di-whitelist di lapisan route.
// Grant (active=true) = permanen → activeUntil di-reset NULL. Revoke
// (active=false) mempertahankan activeUntil lama (bila addon dibeli mandiri
// lalu dicabut admin, pembelian aslinya tidak hilang).
export async function setTenantAddon(
  tenantId: string,
  key: string,
  active: boolean,
): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'INSERT INTO "TenantAddon" (id, "tenantId", key, active) VALUES ($1, $2, $3, $4) ' +
      'ON CONFLICT ("tenantId", key) DO UPDATE SET active = EXCLUDED.active, ' +
      '"activeUntil" = CASE WHEN EXCLUDED.active THEN NULL ELSE "TenantAddon"."activeUntil" END, ' +
      '"updatedAt" = now() ' +
      "RETURNING id",
    [uuidv7(), tenantId, key, active],
  );
  if (rows.length > 0) {
    await Promise.all([
      invalidateAiQuotaCache(tenantId),
      invalidateTenantConfig(tenantId),
    ]);
    return true;
  }
  return false;
}

// Tenant internal/demo bawaan seed — aktivitasnya tetap dihitung sebagai
// pemakaian platform, tetapi TIDAK dihitung sebagai pelanggan berbayar/MRR.
export const PLATFORM_INTERNAL_TENANT_IDS = [
  "00000000-0000-7000-8000-000000000001", // PintaSend Demo
  "00000000-0000-7000-8000-000000000002", // Wavio/PintaSend Platform
] as const;

export const PLATFORM_METRIC_RANGES = [7, 30, 90] as const;
export type PlatformMetricRange = (typeof PLATFORM_METRIC_RANGES)[number];

/** Normalisasi input rentang hari dari query string; default 30 hari. */
export function parsePlatformMetricRange(raw: unknown): PlatformMetricRange {
  const n = Number(raw);
  return n === 7 || n === 90 ? n : 30;
}

export interface PlatformDailyMessagePoint {
  day: string;
  incoming: number;
  outgoing: number;
  failed: number;
  total: number;
}

export interface PlatformTenantUsage {
  id: string;
  name: string;
  messages: number;
  planName: string | null;
  isInternal: boolean;
}

export interface PlatformDeliveryStatus {
  status: string;
  count: number;
}

export type PlatformDeviceStatus = PlatformDeliveryStatus;

export interface PlatformConversationSummary {
  total: number;
  open: number;
  pending: number;
  resolved: number;
  other: number;
  resolutionRate: number | null;
}

export interface PlatformAiUsage {
  totalRequests: number;
  successRequests: number;
  errorRequests: number;
  successRate: number | null;
  totalTokens: number;
  avgLatencyMs: number | null;
  byFeature: { feature: string; requests: number; tokens: number }[];
}

export interface PlatformPlanDistributionRow {
  planName: string;
  kind: string;
  priceMonthly: number | null;
  tenants: number;
}

export interface PlatformSubscriptionRow {
  tenantId: string;
  tenantName: string;
  planName: string;
  planKind: string;
  priceMonthly: number | null;
  periodEnd: string | null;
  suspended: boolean;
  isInternal: boolean;
}

export interface PlatformDeviceAttentionRow {
  id: string;
  label: string;
  tenantName: string;
  status: string;
  hasRestriction: boolean;
  updatedAt: string;
}

export interface PlatformMetricsSummary {
  totalMessages: number;
  incomingMessages: number;
  outgoingMessages: number;
  failedMessages: number;
  deliverySuccessRate: number | null;
  previousTotalMessages: number;
  messageDeltaPct: number | null;
  activeTenants: number;
  totalTenants: number;
  suspendedTenants: number;
  payingTenants: number;
  newTenants: number;
  onlineDevices: number;
  totalDevices: number;
  attentionDevices: number;
}

export interface PlatformMetrics {
  /** Rentang hari yang dipilih (7/30/90), selalu termasuk hari ini (WIB). */
  rangeDays: PlatformMetricRange;
  generatedAt: string;
  messagesPerDay: { day: string; count: number }[];
  deviceStatus: PlatformDeviceStatus[];
  topTenants: PlatformTenantUsage[];
  financial: {
    mrr: number;
    totalRevenueMtd: number;
    totalOrdersPaid: number;
    prepaidVolume: number;
  };
  summary: PlatformMetricsSummary;
  dailyBreakdown: PlatformDailyMessagePoint[];
  deliveryBreakdown: PlatformDeliveryStatus[];
  conversations: PlatformConversationSummary;
  aiUsage: PlatformAiUsage;
  planDistribution: PlatformPlanDistributionRow[];
  subscriptions: PlatformSubscriptionRow[];
  deviceAttention: PlatformDeviceAttentionRow[];
}

const WIB_TIME_ZONE = "Asia/Jakarta";

function wibDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: WIB_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function shiftDay(day: string, deltaDays: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/** Daftar tanggal WIB (YYYY-MM-DD) berurutan, berakhir di hari ini. */
function buildWibDaySeries(days: number, now: Date): string[] {
  const today = wibDateKey(now);
  const [y, m, d] = today.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  return Array.from({ length: days }, (_, i) =>
    new Date(base - (days - 1 - i) * 86400000).toISOString().slice(0, 10),
  );
}

function wibDayStartIso(day: string): string {
  return `${day}T00:00:00+07:00`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

interface DailyMessageRow {
  day: string;
  incoming: number;
  outgoing: number;
  failed: number;
}

interface PrevCountRow {
  count: number;
}

interface DeliveryStatusRow {
  status: string;
  count: number;
}

interface TopTenantRow {
  id: string;
  name: string;
  planName: string | null;
  messages: number;
}

interface DeviceStatusRow {
  status: string;
  count: number;
}

interface DeviceAttentionDbRow {
  id: string;
  label: string;
  status: string;
  restriction: string | null;
  tenantName: string;
  updatedAt: string;
}

interface FinancialRow {
  mrr: number;
  totalRevenueMtd: number;
  totalOrdersPaid: number;
  prepaidVolume: number;
}

interface TenantPlanDbRow {
  id: string;
  name: string;
  planName: string | null;
  planKind: string | null;
  priceMonthly: number | null;
  suspended: number | boolean;
  createdDate: string;
  planPeriodEndLabel: string | null;
}

interface ConversationStatusRow {
  status: string;
  count: number;
}

interface AiUsageDbRow {
  feature: string;
  requests: number;
  success: number;
  errors: number;
  tokens: number;
  latencyMs: number;
}

// Metrik lintas tenant — agregasi Neon. Dipakai halaman /platform (ringkasan)
// dan /platform/metrics. Jalur admin, bukan hot path.
//
// Catatan zona waktu: MessageLog.createdAt & Device.updatedAt bertipe
// `timestamp without time zone` dan menyimpan jam UTC, sedangkan createdAt
// Tenant/AiUsageLog dan Order.paidAt sudah timestamptz. Konversi ke WIB
// dilakukan eksplisit agar pengelompokan hari tidak bergeser 7 jam.
export async function getPlatformMetrics(options?: {
  days?: number;
  now?: Date;
}): Promise<PlatformMetrics> {
  const now = options?.now ?? new Date();
  const rangeDays = parsePlatformMetricRange(options?.days ?? 30);
  const daySeries = buildWibDaySeries(rangeDays, now);
  const startDay = daySeries[0];
  const startIso = wibDayStartIso(startDay);
  const prevStartIso = wibDayStartIso(shiftDay(startDay, -rangeDays));
  const todayWib = wibDateKey(now);
  const rangeEndIso = wibDayStartIso(shiftDay(todayWib, 1));
  const monthStartIso = `${todayWib.slice(0, 7)}-01T00:00:00+07:00`;
  const messageTsExpr = `COALESCE(m."triggeredAt", (m."createdAt" AT TIME ZONE 'UTC'))`;

  const [
    dailyRows,
    prevRows,
    deliveryRows,
    topTenantRows,
    deviceStatusRows,
    deviceAttentionRows,
    financialRows,
    tenantRows,
    conversationRows,
    aiRows,
  ] = await Promise.all([
    query<DailyMessageRow>(
      `SELECT TO_CHAR((${messageTsExpr} AT TIME ZONE '${WIB_TIME_ZONE}'), 'YYYY-MM-DD') AS day,
              COUNT(*) FILTER (WHERE m.direction = 'incoming')::int AS incoming,
              COUNT(*) FILTER (WHERE m.direction = 'outgoing')::int AS outgoing,
              COUNT(*) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'failed')::int AS failed
       FROM "MessageLog" m
       WHERE COALESCE(m."isInternalNote", false) = false
         AND ${messageTsExpr} >= $1::timestamptz
         AND ${messageTsExpr} < $2::timestamptz
       GROUP BY 1 ORDER BY 1 ASC`,
      [startIso, rangeEndIso],
    ),
    query<PrevCountRow>(
      `SELECT COUNT(*)::int AS count
       FROM "MessageLog" m
       WHERE COALESCE(m."isInternalNote", false) = false
         AND ${messageTsExpr} >= $1::timestamptz
         AND ${messageTsExpr} < $2::timestamptz`,
      [prevStartIso, startIso],
    ),
    query<DeliveryStatusRow>(
      `SELECT COALESCE(NULLIF(m.status, ''), 'unknown') AS status, COUNT(*)::int AS count
       FROM "MessageLog" m
       WHERE COALESCE(m."isInternalNote", false) = false
         AND m.direction = 'outgoing'
         AND ${messageTsExpr} >= $1::timestamptz
         AND ${messageTsExpr} < $2::timestamptz
       GROUP BY 1 ORDER BY count DESC, status ASC`,
      [startIso, rangeEndIso],
    ),
    query<TopTenantRow>(
      `SELECT t.id, t.name, p.name AS "planName", COUNT(m.id)::int AS messages
       FROM "MessageLog" m
       JOIN "Tenant" t ON t.id = m."tenantId"
       LEFT JOIN "Plan" p ON p.id = t."planId"
       WHERE COALESCE(m."isInternalNote", false) = false
         AND ${messageTsExpr} >= $1::timestamptz
         AND ${messageTsExpr} < $2::timestamptz
       GROUP BY t.id, t.name, p.name
       ORDER BY messages DESC, t.name ASC
       LIMIT 5`,
      [startIso, rangeEndIso],
    ),
    query<DeviceStatusRow>(
      'SELECT status, COUNT(*)::int AS count FROM "Device" GROUP BY status ORDER BY count DESC, status ASC',
    ),
    query<DeviceAttentionDbRow>(
      `SELECT d.id, d.label, d.status, d.restriction,
              COALESCE(t.name, 'Tanpa tenant') AS "tenantName",
              TO_CHAR(d."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
       FROM "Device" d
       LEFT JOIN "Tenant" t ON t.id = d."tenantId"
       WHERE d.status NOT IN ('ready', 'connected')
          OR (d.restriction IS NOT NULL AND d.restriction <> '')
       ORDER BY d."updatedAt" DESC
       LIMIT 50`,
    ),
    query<FinancialRow>(
      `SELECT
         (SELECT COALESCE(SUM(COALESCE(p."priceMonthly", 0)), 0)::int
            FROM "Tenant" t JOIN "Plan" p ON p.id = t."planId"
           WHERE t."suspendedAt" IS NULL AND p.kind = 'subscription'
             AND t.id NOT IN ($2, $3)
             AND (t."planPeriodEnd" IS NULL OR t."planPeriodEnd" > now())) AS mrr,
         (SELECT COALESCE(SUM(amount), 0)::int
            FROM "Order"
           WHERE status = 'paid' AND "paidAt" >= $1::timestamptz) AS "totalRevenueMtd",
         (SELECT COUNT(*)::int
            FROM "Order"
           WHERE status = 'paid' AND "paidAt" >= $1::timestamptz) AS "totalOrdersPaid",
         (SELECT COALESCE(SUM("creditMessages"), 0)::int
            FROM "Order"
           WHERE status = 'paid' AND kind = 'topup' AND "paidAt" >= $1::timestamptz) AS "prepaidVolume"`,
      [monthStartIso, ...PLATFORM_INTERNAL_TENANT_IDS],
    ),
    query<TenantPlanDbRow>(
      `SELECT t.id, t.name, p.name AS "planName", p.kind AS "planKind", p."priceMonthly",
              CASE WHEN t."suspendedAt" IS NOT NULL THEN 1 ELSE 0 END AS suspended,
              TO_CHAR(((t."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE '${WIB_TIME_ZONE}'), 'YYYY-MM-DD') AS "createdDate",
              TO_CHAR(t."planPeriodEnd" AT TIME ZONE '${WIB_TIME_ZONE}', 'YYYY-MM-DD') AS "planPeriodEndLabel"
       FROM "Tenant" t
       LEFT JOIN "Plan" p ON p.id = t."planId"
       ORDER BY t."createdAt" ASC`,
    ),
    query<ConversationStatusRow>(
      `SELECT COALESCE(NULLIF(c.status, ''), 'unknown') AS status, COUNT(*)::int AS count
       FROM "Conversation" c
       WHERE c."createdAt" >= $1::timestamptz
         AND c."createdAt" < $2::timestamptz
       GROUP BY 1 ORDER BY count DESC, status ASC`,
      [startIso, rangeEndIso],
    ),
    query<AiUsageDbRow>(
      `SELECT a.feature,
              COUNT(*)::int AS requests,
              COUNT(*) FILTER (WHERE a.status = 'success')::int AS success,
              COUNT(*) FILTER (WHERE a.status <> 'success')::int AS errors,
              COALESCE(SUM(a."totalTokens"), 0)::int AS tokens,
              COALESCE(SUM(a."latencyMs"), 0)::int AS "latencyMs"
       FROM "AiUsageLog" a
       WHERE a."createdAt" >= $1::timestamptz
         AND a."createdAt" < $2::timestamptz
       GROUP BY a.feature
       ORDER BY requests DESC, a.feature ASC`,
      [startIso, rangeEndIso],
    ),
  ]);

  // Hari tanpa pesan tetap dikembalikan dengan nilai 0 agar grafik tidak bolong.
  const dailyByDay = new Map<string, DailyMessageRow>();
  for (const r of dailyRows) dailyByDay.set(r.day, r);
  const dailyBreakdown: PlatformDailyMessagePoint[] = daySeries.map((day) => {
    const r = dailyByDay.get(day);
    const incoming = Number(r?.incoming ?? 0);
    const outgoing = Number(r?.outgoing ?? 0);
    const failed = Number(r?.failed ?? 0);
    return { day, incoming, outgoing, failed, total: incoming + outgoing };
  });

  const incomingMessages = dailyBreakdown.reduce((s, d) => s + d.incoming, 0);
  const outgoingMessages = dailyBreakdown.reduce((s, d) => s + d.outgoing, 0);
  const failedMessages = dailyBreakdown.reduce((s, d) => s + d.failed, 0);
  const totalMessages = incomingMessages + outgoingMessages;
  const deliverySuccessRate =
    outgoingMessages > 0
      ? round1(((outgoingMessages - failedMessages) / outgoingMessages) * 100)
      : null;
  const previousTotalMessages = Number(prevRows[0]?.count ?? 0);
  const messageDeltaPct =
    previousTotalMessages > 0
      ? round1(((totalMessages - previousTotalMessages) / previousTotalMessages) * 100)
      : null;

  const deviceStatus: PlatformDeviceStatus[] = deviceStatusRows.map((r) => ({
    status: r.status,
    count: Number(r.count),
  }));
  const totalDevices = deviceStatus.reduce((s, d) => s + d.count, 0);
  const onlineDevices = deviceStatus
    .filter((d) => d.status === "ready" || d.status === "connected")
    .reduce((s, d) => s + d.count, 0);
  const deviceAttention: PlatformDeviceAttentionRow[] = deviceAttentionRows.map((r) => ({
    id: r.id,
    label: r.label,
    tenantName: r.tenantName || "Tanpa tenant",
    status: r.status,
    hasRestriction: Boolean(r.restriction && r.restriction.trim() !== ""),
    updatedAt: r.updatedAt,
  }));

  const internalIds = new Set<string>(PLATFORM_INTERNAL_TENANT_IDS);
  const totalTenants = tenantRows.length;
  const suspendedTenants = tenantRows.filter((r) => Boolean(Number(r.suspended))).length;
  const activeTenants = totalTenants - suspendedTenants;
  const newTenants = tenantRows.filter((r) => r.createdDate >= startDay).length;
  const payingTenants = tenantRows.filter(
    (r) =>
      !internalIds.has(r.id) &&
      Number(r.suspended) !== 1 &&
      r.planKind === "subscription" &&
      r.planName !== null &&
      (r.planPeriodEndLabel === null || r.planPeriodEndLabel >= todayWib),
  ).length;

  const planMap = new Map<string, PlatformPlanDistributionRow>();
  for (const r of tenantRows) {
    const planName = r.planName ?? "Tanpa plan";
    const existing = planMap.get(planName);
    if (existing) {
      existing.tenants += 1;
    } else {
      planMap.set(planName, {
        planName,
        kind: r.planKind ?? "none",
        priceMonthly: r.priceMonthly !== null && r.priceMonthly !== undefined ? Number(r.priceMonthly) : null,
        tenants: 1,
      });
    }
  }
  const planDistribution = [...planMap.values()].sort((a, b) => {
    const priceDiff = (b.priceMonthly ?? -1) - (a.priceMonthly ?? -1);
    return priceDiff !== 0 ? priceDiff : b.tenants - a.tenants;
  });

  const subscriptions: PlatformSubscriptionRow[] = tenantRows
    .filter((r) => r.planName !== null)
    .map((r) => ({
      tenantId: r.id,
      tenantName: r.name,
      planName: r.planName as string,
      planKind: r.planKind ?? "subscription",
      priceMonthly: r.priceMonthly !== null && r.priceMonthly !== undefined ? Number(r.priceMonthly) : null,
      periodEnd: r.planPeriodEndLabel,
      suspended: Boolean(Number(r.suspended)),
      isInternal: internalIds.has(r.id),
    }))
    .sort(
      (a, b) =>
        Number(a.isInternal) - Number(b.isInternal) ||
        (b.priceMonthly ?? 0) - (a.priceMonthly ?? 0) ||
        a.tenantName.localeCompare(b.tenantName),
    );

  const topTenants: PlatformTenantUsage[] = topTenantRows.map((r) => ({
    id: r.id,
    name: r.name,
    messages: Number(r.messages),
    planName: r.planName,
    isInternal: internalIds.has(r.id),
  }));

  const aiTotalRequests = aiRows.reduce((s, r) => s + Number(r.requests), 0);
  const aiSuccessRequests = aiRows.reduce((s, r) => s + Number(r.success), 0);
  const aiErrorRequests = aiRows.reduce((s, r) => s + Number(r.errors), 0);
  const aiTotalTokens = aiRows.reduce((s, r) => s + Number(r.tokens), 0);
  const aiTotalLatencyMs = aiRows.reduce((s, r) => s + Number(r.latencyMs), 0);
  const aiUsage: PlatformAiUsage = {
    totalRequests: aiTotalRequests,
    successRequests: aiSuccessRequests,
    errorRequests: aiErrorRequests,
    successRate: aiTotalRequests > 0 ? round1((aiSuccessRequests / aiTotalRequests) * 100) : null,
    totalTokens: aiTotalTokens,
    avgLatencyMs: aiTotalRequests > 0 ? Math.round(aiTotalLatencyMs / aiTotalRequests) : null,
    byFeature: aiRows.map((r) => ({
      feature: r.feature,
      requests: Number(r.requests),
      tokens: Number(r.tokens),
    })),
  };

  const conversationCount = (status: string) =>
    Number(conversationRows.find((r) => r.status === status)?.count ?? 0);
  const conversationTotal = conversationRows.reduce((s, r) => s + Number(r.count), 0);
  const conversationOpen = conversationCount("open");
  const conversationPending = conversationCount("pending");
  const conversationResolved = conversationCount("resolved");
  const conversations: PlatformConversationSummary = {
    total: conversationTotal,
    open: conversationOpen,
    pending: conversationPending,
    resolved: conversationResolved,
    other: Math.max(
      0,
      conversationTotal - conversationOpen - conversationPending - conversationResolved,
    ),
    resolutionRate:
      conversationTotal > 0 ? round1((conversationResolved / conversationTotal) * 100) : null,
  };

  const fin = financialRows[0] || {
    mrr: 0,
    totalRevenueMtd: 0,
    totalOrdersPaid: 0,
    prepaidVolume: 0,
  };

  return {
    rangeDays,
    generatedAt: now.toISOString(),
    messagesPerDay: dailyBreakdown.map((d) => ({ day: d.day, count: d.total })),
    deviceStatus,
    topTenants,
    financial: {
      mrr: Number(fin.mrr || 0),
      totalRevenueMtd: Number(fin.totalRevenueMtd || 0),
      totalOrdersPaid: Number(fin.totalOrdersPaid || 0),
      prepaidVolume: Number(fin.prepaidVolume || 0),
    },
    summary: {
      totalMessages,
      incomingMessages,
      outgoingMessages,
      failedMessages,
      deliverySuccessRate,
      previousTotalMessages,
      messageDeltaPct,
      activeTenants,
      totalTenants,
      suspendedTenants,
      payingTenants,
      newTenants,
      onlineDevices,
      totalDevices,
      attentionDevices: deviceAttention.length,
    },
    dailyBreakdown,
    deliveryBreakdown: deliveryRows.map((r) => ({ status: r.status, count: Number(r.count) })),
    conversations,
    aiUsage,
    planDistribution,
    subscriptions,
    deviceAttention,
  };
}

export interface PlanPatch {
  name?: string;
  tagline?: string;
  priceDisplay?: string;
  kind?: string;
  catalogScope?: "umkm" | "campus";
  priceMonthly?: number | null;
  maxDevices?: number;
  maxUsers?: number;
  maxMessagesPerMonth?: number | null;
  maxStorageMb?: number;
  maxFaq?: number | null;
  maxMonthlyActiveUsers?: number | null;
  maxContacts?: number | null;
  maxAiRepliesPerMonth?: number | null;
  maxCampaignsPerMonth?: number | null;
  maxBroadcastRecipients?: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay?: boolean;
  isActive?: boolean;
  isPublic?: boolean;
  sortOrder?: number;
}

// Update sebagian kuota plan. Hanya kolom yang di-set yang diubah.
export async function updatePlan(id: string, patch: PlanPatch): Promise<boolean> {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.name !== undefined) {
    args.push(patch.name);
    sets.push(`name = $${args.length}`);
  }
  if (patch.tagline !== undefined) {
    args.push(patch.tagline);
    sets.push(`tagline = $${args.length}`);
  }
  if (patch.priceDisplay !== undefined) {
    args.push(patch.priceDisplay);
    sets.push(`"priceDisplay" = $${args.length}`);
  }
  if (patch.kind !== undefined) {
    args.push(patch.kind);
    sets.push(`kind = $${args.length}`);
  }
  if (patch.catalogScope !== undefined) {
    args.push(patch.catalogScope);
    sets.push(`"catalogScope" = $${args.length}`);
  }
  if (patch.priceMonthly !== undefined) {
    args.push(patch.priceMonthly);
    sets.push(`"priceMonthly" = $${args.length}`);
  }
  if (patch.maxDevices !== undefined) {
    args.push(patch.maxDevices);
    sets.push(`"maxDevices" = $${args.length}`);
  }
  if (patch.maxUsers !== undefined) {
    args.push(patch.maxUsers);
    sets.push(`"maxUsers" = $${args.length}`);
  }
  if (patch.maxMessagesPerMonth !== undefined) {
    args.push(patch.maxMessagesPerMonth);
    sets.push(`"maxMessagesPerMonth" = $${args.length}`);
  }
  if (patch.maxStorageMb !== undefined) {
    args.push(Math.max(0, Math.floor(patch.maxStorageMb)));
    sets.push(`"maxStorageMb" = $${args.length}`);
  }
  if (patch.maxFaq !== undefined) {
    args.push(patch.maxFaq === null ? null : Math.max(0, Math.floor(patch.maxFaq)));
    sets.push(`"maxFaq" = $${args.length}`);
  }
  if (patch.maxMonthlyActiveUsers !== undefined) {
    args.push(
      patch.maxMonthlyActiveUsers === null
        ? null
        : Math.max(0, Math.floor(patch.maxMonthlyActiveUsers)),
    );
    sets.push(`"maxMonthlyActiveUsers" = $${args.length}`);
  }
  if (patch.maxContacts !== undefined) {
    args.push(patch.maxContacts === null ? null : Math.max(0, Math.floor(patch.maxContacts)));
    sets.push(`"maxContacts" = $${args.length}`);
  }
  if (patch.maxAiRepliesPerMonth !== undefined) {
    args.push(
      patch.maxAiRepliesPerMonth === null
        ? null
        : Math.max(0, Math.floor(patch.maxAiRepliesPerMonth)),
    );
    sets.push(`"maxAiRepliesPerMonth" = $${args.length}`);
  }
  if (patch.maxCampaignsPerMonth !== undefined) {
    args.push(
      patch.maxCampaignsPerMonth === null
        ? null
        : Math.max(0, Math.floor(patch.maxCampaignsPerMonth)),
    );
    sets.push(`"maxCampaignsPerMonth" = $${args.length}`);
  }
  if (patch.maxBroadcastRecipients !== undefined) {
    args.push(
      patch.maxBroadcastRecipients === null
        ? null
        : Math.max(0, Math.floor(patch.maxBroadcastRecipients)),
    );
    sets.push(`"maxBroadcastRecipients" = $${args.length}`);
  }
  if (patch.includedInsightsStandardPerMonth !== undefined) {
    args.push(Math.max(0, Math.floor(patch.includedInsightsStandardPerMonth)));
    sets.push(`"includedInsightsStandardPerMonth" = $${args.length}`);
  }
  if (patch.includedInsightsDeepPerMonth !== undefined) {
    args.push(Math.max(0, Math.floor(patch.includedInsightsDeepPerMonth)));
    sets.push(`"includedInsightsDeepPerMonth" = $${args.length}`);
  }
  if (patch.includesDelay !== undefined) {
    args.push(patch.includesDelay);
    sets.push(`"includesDelay" = $${args.length}`);
  }
  if (patch.isActive !== undefined) {
    args.push(patch.isActive);
    sets.push(`"isActive" = $${args.length}`);
  }
  if (patch.isPublic !== undefined) {
    args.push(patch.isPublic);
    sets.push(`"isPublic" = $${args.length}`);
  }
  if (patch.sortOrder !== undefined) {
    args.push(Math.floor(patch.sortOrder));
    sets.push(`"sortOrder" = $${args.length}`);
  }
  if (!sets.length) return false;
  args.push(id);
  const rows = await query<{ id: string }>(
    `UPDATE "Plan" SET ${sets.join(", ")} WHERE id = $${args.length} RETURNING id`,
    args,
  );
  return rows.length > 0;
}

// ─── Kelola katalog plan & addon (platform admin, P1) ───────────────────────
// Kolom isActive/isPublic sudah ada (tidak butuh migrasi). Catalog publik
// (src/lib/catalog.ts) otomatis memfilter isActive=true & isPublic=true, jadi
// mengarsipkan plan/addon langsung menghilangkannya dari halaman harga/checkout
// tanpa menyentuh tenant yang sudah memakai.

/** Validasi input create plan dari body request. Pure — mudah di-unit-test. */
export function parsePlanCreateBody(
  raw: unknown,
): { ok: true; plan: PlanCreateInput } | { ok: false; error: string } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name || name.length > 80) return { ok: false, error: "Nama plan wajib 1–80 karakter" };
  if (
    b.kind !== undefined &&
    b.kind !== "subscription" &&
    b.kind !== "prepaid"
  ) {
    return { ok: false, error: "kind harus 'subscription' atau 'prepaid'" };
  }
  const kind = b.kind === "prepaid" ? "prepaid" : "subscription";
  if (
    b.catalogScope !== undefined &&
    b.catalogScope !== "umkm" &&
    b.catalogScope !== "campus"
  ) {
    return { ok: false, error: "catalogScope harus 'umkm' atau 'campus'" };
  }
  const catalogScope: "umkm" | "campus" = b.catalogScope === "campus" ? "campus" : "umkm";
  const int = (v: unknown, d: number, label: string): number => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.floor(v);
    if (v === undefined) return d;
    throw new Error(`${label} harus angka ≥ 0`);
  };
  const optInt = (v: unknown, label: string): number | null => {
    if (v === undefined || v === null) return null;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.floor(v);
    throw new Error(`${label} harus angka ≥ 0 atau null`);
  };
  try {
    const plan: PlanCreateInput = {
      name,
      kind,
      catalogScope,
      tagline: typeof b.tagline === "string" ? b.tagline.trim() : "",
      priceDisplay: typeof b.priceDisplay === "string" ? b.priceDisplay.trim() : name,
      priceMonthly:
        b.priceMonthly === null || b.priceMonthly === undefined
          ? null
          : int(b.priceMonthly, 0, "priceMonthly"),
      maxDevices: int(b.maxDevices, 1, "maxDevices"),
      maxUsers: int(b.maxUsers, 1, "maxUsers"),
      maxMessagesPerMonth:
        b.maxMessagesPerMonth === null || b.maxMessagesPerMonth === undefined
          ? null
          : int(b.maxMessagesPerMonth, 0, "maxMessagesPerMonth"),
      maxStorageMb: int(b.maxStorageMb, 1024, "maxStorageMb"),
      maxFaq: optInt(b.maxFaq, "maxFaq"),
      maxMonthlyActiveUsers: optInt(b.maxMonthlyActiveUsers, "maxMonthlyActiveUsers"),
      maxContacts: optInt(b.maxContacts, "maxContacts"),
      maxAiRepliesPerMonth: optInt(b.maxAiRepliesPerMonth, "maxAiRepliesPerMonth"),
      maxCampaignsPerMonth: optInt(b.maxCampaignsPerMonth, "maxCampaignsPerMonth"),
      maxBroadcastRecipients: optInt(b.maxBroadcastRecipients, "maxBroadcastRecipients"),
      includedInsightsStandardPerMonth: int(
        b.includedInsightsStandardPerMonth,
        0,
        "includedInsightsStandardPerMonth",
      ),
      includedInsightsDeepPerMonth: int(
        b.includedInsightsDeepPerMonth,
        0,
        "includedInsightsDeepPerMonth",
      ),
      includesDelay: b.includesDelay === true,
      isActive: b.isActive !== false,
      isPublic: b.isPublic !== false,
      sortOrder: typeof b.sortOrder === "number" && b.sortOrder >= 0 ? Math.floor(b.sortOrder) : 0,
    };
    return { ok: true, plan };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Input plan tidak valid" };
  }
}

export interface PlanCreateInput {
  name: string;
  kind: string;
  catalogScope?: "umkm" | "campus";
  tagline: string;
  priceDisplay: string;
  priceMonthly: number | null;
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
  maxStorageMb: number;
  maxFaq: number | null;
  maxMonthlyActiveUsers: number | null;
  maxContacts: number | null;
  maxAiRepliesPerMonth: number | null;
  maxCampaignsPerMonth: number | null;
  maxBroadcastRecipients: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay: boolean;
  isActive: boolean;
  isPublic: boolean;
  sortOrder: number;
}

/** Buat plan baru (platform admin). Mengembalikan baris lengkap bila sukses. */
export async function createPlan(input: PlanCreateInput): Promise<PlanRow | null> {
  const rows = await query<PlanRow>(
         `INSERT INTO "Plan" (id, name, tagline, "priceDisplay", "priceMonthly", kind,
       "catalogScope", "isPublic", "sortOrder", "maxDevices", "maxUsers", "maxMessagesPerMonth",
       "maxStorageMb", "maxFaq", "maxMonthlyActiveUsers", "maxContacts",
       "maxAiRepliesPerMonth", "maxCampaignsPerMonth", "maxBroadcastRecipients",
       "includedInsightsStandardPerMonth", "includedInsightsDeepPerMonth",
       "includesDelay", "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, now(), now())
     RETURNING id, name, tagline, "priceDisplay", "priceMonthly", "maxDevices",
       "maxUsers", "maxMessagesPerMonth", "maxStorageMb", "maxFaq", "maxMonthlyActiveUsers",
       "maxContacts", "maxAiRepliesPerMonth", "maxCampaignsPerMonth", "maxBroadcastRecipients",
       "includedInsightsStandardPerMonth", "includedInsightsDeepPerMonth",
       "includesDelay", "isActive", kind, "catalogScope", "isPublic", "sortOrder"`,
    [
      uuidv7(),
      input.name,
      input.tagline,
      input.priceDisplay,
      input.priceMonthly,
      input.kind,
      input.catalogScope === "campus" ? "campus" : "umkm",
      input.isPublic,
      input.sortOrder,
      input.maxDevices,
      input.maxUsers,
      input.maxMessagesPerMonth,
      input.maxStorageMb,
      input.maxFaq,
      input.maxMonthlyActiveUsers,
      input.maxContacts,
      input.maxAiRepliesPerMonth,
      input.maxCampaignsPerMonth,
      input.maxBroadcastRecipients,
      Math.max(0, Math.floor(input.includedInsightsStandardPerMonth ?? 0)),
      Math.max(0, Math.floor(input.includedInsightsDeepPerMonth ?? 0)),
      input.includesDelay,
      input.isActive,
    ],
  );
  return rows[0] ?? null;
}

export interface AddonRow {
  key: string;
  name: string;
  tagline: string;
  priceMonthly: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface AddonPatch {
  name?: string;
  tagline?: string;
  priceMonthly?: number | null;
  isActive?: boolean;
}

/** Daftar semua addon (termasuk non-aktif) — platform admin. */
export async function listAddons(): Promise<AddonRow[]> {
  return query<AddonRow>(
    'SELECT key, name, tagline, "priceMonthly", "isActive", "createdAt" FROM "Addon" ORDER BY "isActive" DESC, name ASC',
  );
}

export interface AddonCreateInput {
  key: string;
  name: string;
  tagline: string;
  priceMonthly: number | null;
  isActive: boolean;
}

/** Validasi input addon dari body request. Pure — mudah di-unit-test. */
export function parseAddonCreateBody(
  raw: unknown,
): { ok: true; addon: AddonCreateInput } | { ok: false; error: string } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const key = typeof b.key === "string" ? b.key.trim().toLowerCase() : "";
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!/^[a-z0-9_]{2,64}$/.test(key)) {
    return { ok: false, error: "key addon wajib 2–64 karakter (huruf kecil, angka, underscore)" };
  }
  if (!name || name.length > 80) return { ok: false, error: "Nama addon wajib 1–80 karakter" };
  let priceMonthly: number | null = null;
  if (b.priceMonthly !== null && b.priceMonthly !== undefined) {
    if (typeof b.priceMonthly !== "number" || !Number.isFinite(b.priceMonthly) || b.priceMonthly < 0) {
      return { ok: false, error: "priceMonthly harus angka ≥ 0 atau null" };
    }
    priceMonthly = Math.floor(b.priceMonthly);
  }
  return {
    ok: true,
    addon: {
      key,
      name,
      tagline: typeof b.tagline === "string" ? b.tagline.trim() : "",
      priceMonthly,
      isActive: b.isActive !== false,
    },
  };
}

/** Buat addon baru. Konflik key → false. */
export async function createAddon(input: AddonCreateInput): Promise<boolean> {
  const rows = await query<{ key: string }>(
    `INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())
     ON CONFLICT (key) DO NOTHING RETURNING key`,
    [uuidv7(), input.key, input.name, input.tagline, input.priceMonthly, input.isActive],
  );
  return rows.length > 0;
}

/** Update sebagian addon. Hanya kolom yang di-set yang diubah. */
export async function updateAddon(key: string, patch: AddonPatch): Promise<boolean> {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.name !== undefined) {
    args.push(patch.name);
    sets.push(`name = $${args.length}`);
  }
  if (patch.tagline !== undefined) {
    args.push(patch.tagline);
    sets.push(`tagline = $${args.length}`);
  }
  if (patch.priceMonthly !== undefined) {
    args.push(patch.priceMonthly);
    sets.push(`"priceMonthly" = $${args.length}`);
  }
  if (patch.isActive !== undefined) {
    args.push(patch.isActive);
    sets.push(`"isActive" = $${args.length}`);
  }
  if (!sets.length) return false;
  args.push(key);
  const rows = await query<{ key: string }>(
    `UPDATE "Addon" SET ${sets.join(", ")}, "updatedAt" = now() WHERE key = $${args.length} RETURNING key`,
    args,
  );
  return rows.length > 0;
}

export interface PlatformDeviceRow {
  id: string;
  label: string;
  tenantId: string;
  tenantName: string;
  status: string;
  phoneNumber: string | null;
  sessionId: string;
  messagesIn: number;
  messagesOut: number;
  messagesTotal: number;
  updatedAt: string;
  createdAt: string;
}

export async function listAllPlatformDevices(params: {
  q?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<{ devices: PlatformDeviceRow[]; total: number; page: number; limit: number }> {
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));
  const page = Math.max(1, params.page ?? 1);
  const offset = limit * (page - 1);
  const q = (params.q ?? "").trim();
  const status = (params.status ?? "").trim();

  const conditions: string[] = [];
  const args: unknown[] = [];

  if (status) {
    args.push(status);
    conditions.push(`d.status = $${args.length}`);
  }

  if (q) {
    const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
    args.push(`%${escaped}%`);
    const p = `$${args.length}`;
    conditions.push(`(d.label ILIKE ${p} OR d.phone ILIKE ${p} OR t.name ILIKE ${p})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [countRows, deviceRows] = await Promise.all([
    query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "Device" d JOIN "Tenant" t ON t.id = d."tenantId" ${where}`,
      args,
    ),
    query<PlatformDeviceRow>(
      `SELECT d.id, d.label, d."tenantId", t.name AS "tenantName", d.status, d.phone AS "phoneNumber", d."sessionId", d."updatedAt", d."createdAt",
              (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."deviceId" = d.id AND m.direction = 'incoming') AS "messagesIn",
              (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."deviceId" = d.id AND m.direction = 'outgoing') AS "messagesOut",
              (SELECT COUNT(*)::int FROM "MessageLog" m WHERE m."deviceId" = d.id) AS "messagesTotal"
       FROM "Device" d JOIN "Tenant" t ON t.id = d."tenantId"
       ${where} ORDER BY d."updatedAt" DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, limit, offset],
    ),
  ]);

  return {
    devices: deviceRows,
    total: Number(countRows[0]?.count ?? 0),
    page,
    limit,
  };
}
