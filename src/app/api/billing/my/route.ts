import { auth } from "@/lib/auth";
import {
  forbidden,
  parsePrincipal,
  roleAtLeast,
  unauthorized,
  type Principal,
  type SessionLike,
} from "@/lib/abac";
import { getTenantActivation } from "@/lib/tenantGate";
import { ensureCurrentPeriod } from "@/lib/billingRenewal";
import { getBalance } from "@/lib/credit";
import { getAiWalletBalance } from "@/lib/ai/wallet";
import { listOrders } from "@/lib/billing";
import { listDevicesForTenant } from "@/lib/devices";
import { getCatalogForScope, normalizeCatalogScope } from "@/lib/catalog";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { checkOcrAccess } from "@/lib/ocr/gate";
import { queryOne } from "@/lib/db";

// ─── GET /api/billing/my ────────────────────────────────────────────────────
// Ringkasan langganan tenant sendiri (dashboard /langganan):
// katalog harga + plan aktif (join Tenant×Plan) + saldo prepaid + daftar order
// + flag pending + jumlah device. Sebelum membaca, periode yang sudah habis
// dipicu renewal lazy (ensureCurrentPeriod) supaya tagihan bulan baru tampil.

function guardTenantBilling(
  session: SessionLike | null,
): { ok: true; principal: Principal } | { ok: false; response: Response } {
  const principal = parsePrincipal(session);
  if (!principal) return { ok: false, response: unauthorized() };
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return { ok: false, response: forbidden("Forbidden — khusus owner / tenant admin") };
  }
  return { ok: true, principal };
}

export async function GET() {
  const session = await auth();
  const guard = guardTenantBilling(session);
  if (!guard.ok) return guard.response;

  try {
    const { tenantId } = guard.principal;

    // Renewal lazy: terbitkan invoice + order renewal bila periode sudah habis.
    const renewal = await ensureCurrentPeriod(tenantId);

    const [planRow, balance, aiWalletBalance, orders, devices, activation, ocr] = await Promise.all([
      queryOne<{
        planId: string | null;
        planName: string | null;
        planKind: string | null;
        priceMonthly: number | null;
        priceDisplay: string | null;
        maxMessagesPerMonth: number | null;
        maxAiRepliesPerDay: number | null;
        maxDevices: number | null;
        maxUsers: number | null;
        activatedAt: string | null;
        suspendedAt: string | null;
        planAssignedAt: string | null;
        planPeriodEnd: string | null;
        waiveActivationFee: boolean | null;
        catalogScope: string | null;
      }>(
        `SELECT t."planId", t."catalogScope", p.name AS "planName", p.kind AS "planKind",
                p."priceMonthly", p."priceDisplay", p."maxMessagesPerMonth",
                p."maxAiRepliesPerDay", p."maxDevices", p."maxUsers",
                p."waiveActivationFee",
                t."activatedAt", t."suspendedAt", t."planAssignedAt", t."planPeriodEnd"
         FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId"
         WHERE t.id = $1`,
        [tenantId],
      ),
      getBalance(tenantId),
      getAiWalletBalance(tenantId),
      listOrders(tenantId, 20),
      listDevicesForTenant(tenantId),
      getTenantActivation(tenantId),
      checkOcrAccess(tenantId),
    ]);

    const catalogScope = normalizeCatalogScope(
      planRow?.catalogScope === "campus" || planRow?.waiveActivationFee
        ? "campus"
        : "umkm",
    );
    const catalog = await getCatalogForScope(catalogScope);

    const isDemo = planRow?.planId === DEMO_PLAN_ID || Boolean(activation.trialEndsAt);

    return Response.json({
      catalogScope,
      catalog,
      plan: planRow ?? null,
      balance,
      aiWalletBalance,
      orders,
      pending: activation.pending,
      isDemo,
      trialEndsAt: activation.trialEndsAt,
      trialExpired: activation.trialExpired,
      deviceCount: devices.length,
      renewalTriggered: renewal.invoiceCreated || renewal.orderCreated,
      ocr,
    });
  } catch (e) {
    console.error("billing/my GET:", e);
    return Response.json({ error: "Gagal memuat data langganan" }, { status: 500 });
  }
}
