// Internal service endpoint untuk aktivasi paket PintaSend dari Client Portal
// setelah invoice berstatus `paid` (otomatisasi settlement → assign plan).
//
// Auth mengikuti endpoint internal lain (metrics/snapshot & metrics/action):
// header `X-Portal-Service-Secret` dibandingkan constant-time dengan
// `PINTASEND_INTERNAL_SECRET || PORTAL_SERVICE_SECRET`. Bila secret belum
// dikonfigurasi route menjawab 404 (hidden).
//
// Semantik aktif mengikuti `finalizePaidOrder` (src/lib/billing.ts):
// set planId, planAssignedAt=now(), planPeriodEnd, activatedAt=COALESCE(now()),
// trialEndsAt=NULL, sync D1, invalidasi cache AI + config, dan audit.
// Idempoten: pemanggilan ulang untuk plan yang sama dengan periode yang sama
// (atau lebih pendek) tidak mengubah apa pun dan tidak memperpendek periode.

import { query, queryOne } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { syncTenantD1 } from "@/lib/tenantStore";
import { invalidateAiQuotaCache } from "@/lib/quota";
import { invalidateTenantConfig } from "@/lib/tenantConfig";
import { computeTermPeriodEnd, parseBillingTerm } from "@/lib/billingTerms";

function safeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function authorize(req: Request): Response | null {
  const expected = process.env.PINTASEND_INTERNAL_SECRET || process.env.PORTAL_SERVICE_SECRET;
  if (!expected) return Response.json({ error: "Not found" }, { status: 404 });
  const presented = req.headers.get("X-Portal-Service-Secret") || "";
  if (!presented || !safeEqual(presented, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

function cleanString(value: unknown, maxLen = 128): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

interface AssignPlanBody {
  tenant_id?: unknown;
  plan_id?: unknown;
  period_end?: unknown;
  term_months?: unknown;
  source?: unknown;
  reference?: unknown;
}

interface TenantRow {
  id: string;
  name: string;
  suspendedAt: string | null;
  planId: string | null;
  planAssignedAt: string | null;
  planPeriodEnd: string | null;
  activatedAt: string | null;
  trialEndsAt: string | null;
}

const TENANT_SELECT =
  'SELECT id, name, "suspendedAt", "planId", "planAssignedAt", "planPeriodEnd", ' +
  '"activatedAt", "trialEndsAt" FROM "Tenant" WHERE id = $1';

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as AssignPlanBody | null;
  const tenantId = cleanString(body?.tenant_id);
  const planId = cleanString(body?.plan_id);
  if (!tenantId || !planId) {
    return Response.json({ error: "tenant_id dan plan_id wajib diisi" }, { status: 400 });
  }

  // Tentukan akhir periode: period_end eksplisit (ISO) atau term_months.
  let periodEnd: Date | null = null;
  if (typeof body?.period_end === "string" && body.period_end.trim()) {
    const parsed = new Date(body.period_end);
    if (Number.isNaN(parsed.getTime())) {
      return Response.json({ error: "period_end tidak valid" }, { status: 400 });
    }
    periodEnd = parsed;
  } else if (body?.term_months !== undefined && body?.term_months !== null) {
    const term = parseBillingTerm(body.term_months, 1);
    if (!term) {
      return Response.json({ error: "term_months harus 1, 3, 6, atau 12" }, { status: 400 });
    }
    periodEnd = computeTermPeriodEnd(new Date(), term);
  }
  if (!periodEnd) {
    return Response.json({ error: "period_end atau term_months wajib diisi" }, { status: 400 });
  }

  const plan = await queryOne<{ id: string; name: string | null }>(
    'SELECT id, name FROM "Plan" WHERE id = $1 AND "isActive" = true',
    [planId],
  );
  if (!plan) {
    return Response.json({ error: "Plan tidak ditemukan atau tidak aktif" }, { status: 400 });
  }

  const tenant = await queryOne<TenantRow>(TENANT_SELECT, [tenantId]);
  if (!tenant) {
    return Response.json({ error: "Tenant tidak ditemukan" }, { status: 404 });
  }

  const targetMs = periodEnd.getTime();
  const currentEndMs = tenant.planPeriodEnd ? new Date(tenant.planPeriodEnd).getTime() : null;
  const alreadyAssigned =
    tenant.planId === planId &&
    currentEndMs !== null &&
    Number.isFinite(currentEndMs) &&
    currentEndMs >= targetMs &&
    !tenant.trialEndsAt;

  if (alreadyAssigned) {
    return Response.json({
      ok: true,
      action: "assign_plan",
      tenant_id: tenantId,
      plan_id: planId,
      plan_name: plan.name,
      period_end: new Date(tenant.planPeriodEnd as string).toISOString(),
      changed: false,
      idempotent: true,
    });
  }

  // Guard transisi: hanya update bila plan berbeda, periode belum ada / lebih
  // pendek, atau tenant masih trial. Request paralel yang kalah balapan
  // mendapat 0 baris dan dijawab idempoten.
  const updated = await query<{ id: string }>(
    `UPDATE "Tenant"
       SET "planId" = $2,
           "planAssignedAt" = now(),
           "planPeriodEnd" = $3,
           "activatedAt" = COALESCE("activatedAt", now()),
           "trialEndsAt" = NULL
     WHERE id = $1
       AND ("planId" IS DISTINCT FROM $2
            OR "planPeriodEnd" IS NULL
            OR "planPeriodEnd" < $3
            OR "trialEndsAt" IS NOT NULL)
     RETURNING id`,
    [tenantId, planId, periodEnd.toISOString()],
  );

  if (updated.length === 0) {
    const fresh = await queryOne<TenantRow>(TENANT_SELECT, [tenantId]);
    return Response.json({
      ok: true,
      action: "assign_plan",
      tenant_id: tenantId,
      plan_id: fresh?.planId ?? planId,
      plan_name: plan.name,
      period_end: fresh?.planPeriodEnd
        ? new Date(fresh.planPeriodEnd).toISOString()
        : periodEnd.toISOString(),
      changed: false,
      idempotent: true,
    });
  }

  const activatedAt = tenant.activatedAt ?? new Date().toISOString();
  const [d1Ok] = await Promise.all([
    syncTenantD1({
      id: tenant.id,
      name: tenant.name,
      suspendedAt: tenant.suspendedAt,
      activatedAt,
      trialEndsAt: null,
      planId,
    }).catch(() => false),
    invalidateAiQuotaCache(tenantId).catch(() => undefined),
    invalidateTenantConfig(tenantId).catch(() => undefined),
  ]);

  const reference =
    body?.reference && typeof body.reference === "object" && !Array.isArray(body.reference)
      ? (body.reference as Record<string, unknown>)
      : {};

  await recordAudit({
    tenantId,
    actor: { id: null, email: "system:client-portal", role: "system" },
    action: "billing.plan.assigned_by_portal",
    targetType: "Tenant",
    targetId: tenantId,
    meta: {
      plan_id: planId,
      plan_name: plan.name,
      period_end: periodEnd.toISOString(),
      previous_plan_id: tenant.planId,
      previous_period_end: tenant.planPeriodEnd,
      source: cleanString(body?.source, 64) ?? "internal",
      reference: {
        invoice_id: cleanString(reference.invoice_id),
        invoice_number: cleanString(reference.invoice_number),
        subscription_id: cleanString(reference.subscription_id),
        client_id: cleanString(reference.client_id),
      },
    },
  });

  return Response.json({
    ok: true,
    action: "assign_plan",
    tenant_id: tenantId,
    plan_id: planId,
    plan_name: plan.name,
    period_end: periodEnd.toISOString(),
    changed: true,
    idempotent: false,
    previous_plan_id: tenant.planId,
    previous_period_end: tenant.planPeriodEnd,
    d1_ok: d1Ok,
  });
}
