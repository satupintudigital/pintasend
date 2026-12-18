import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, unauthorized } from "@/lib/abac";
import { parseItems, type OrderItem } from "@/lib/billing";
import { query } from "@/lib/db";

export type BillingInvoiceStatus = "unpaid" | "paid" | "expired";

export interface BillingInvoiceItem {
  id: string;
  invoiceNumber: string;
  source: "order" | "invoice";
  kind: string;
  title: string;
  items: OrderItem[];
  amount: number;
  status: BillingInvoiceStatus;
  rawStatus: string;
  payMethod: string | null;
  payCode: string | null;
  checkoutUrl: string | null;
  paidAt: string | null;
  expiresAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
}

interface RawOrderRow {
  id: string;
  kind: string;
  status: string;
  invoiceId: string | null;
  amount: number;
  itemsJson: string;
  periodStart: string | Date | null;
  periodEnd: string | Date | null;
  payMethod: string | null;
  payCode: string | null;
  checkoutUrl: string | null;
  expiresAt: string | Date | null;
  paidAt: string | Date | null;
  createdAt: string | Date;
}

interface RawInvoiceRow {
  id: string;
  planId: string | null;
  planName: string;
  priceMonthly: number | null;
  periodStart: string | Date;
  periodEnd: string | Date;
  status: string;
  paidAt: string | Date | null;
  createdAt: string | Date;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function mapOrderStatus(status: string): BillingInvoiceStatus {
  const s = status.toLowerCase();
  if (s === "paid") return "paid";
  if (s === "pending") return "unpaid";
  return "expired";
}

function mapInvoiceStatus(status: string): BillingInvoiceStatus {
  const s = status.toLowerCase();
  if (s === "paid") return "paid";
  if (s === "issued" || s === "unpaid" || s === "pending" || s === "open") return "unpaid";
  return "expired";
}

function formatCodeSuffix(id: string): string {
  return id.replace(/-/g, "").slice(-6).toUpperCase();
}

function formatYm(iso: string | null): string {
  if (!iso) return "000000";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "000000";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}${m}`;
}

export async function GET(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal) return unauthorized();
  if (principal.role !== "owner" && principal.role !== "tenant_admin") {
    return forbidden("Forbidden — khusus owner / tenant admin");
  }

  const url = new URL(req.url);
  const statusFilter = (url.searchParams.get("status") ?? "all").toLowerCase();
  const kindFilter = (url.searchParams.get("kind") ?? "all").toLowerCase();
  const searchFilter = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page") ?? 1) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(url.searchParams.get("pageSize") ?? 10) || 10)));

  try {
    const [orderRows, invoiceRows] = await Promise.all([
      query<RawOrderRow>(
        'SELECT id, kind, status, "invoiceId", amount, "itemsJson", "periodStart", "periodEnd", ' +
          '"payMethod", "payCode", "checkoutUrl", "expiresAt", "paidAt", "createdAt" ' +
          'FROM "Order" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 200',
        [principal.tenantId],
      ),
      query<RawInvoiceRow>(
        'SELECT id, "planId", "planName", "priceMonthly", "periodStart", "periodEnd", status, "paidAt", "createdAt" ' +
          'FROM "Invoice" WHERE "tenantId" = $1 ORDER BY "periodStart" DESC LIMIT 200',
        [principal.tenantId],
      ),
    ]);

    const linkedInvoiceIds = new Set(
      orderRows.map((o) => o.invoiceId).filter((id): id is string => Boolean(id)),
    );

    const unified: BillingInvoiceItem[] = [];

    for (const o of orderRows) {
      const items = parseItems(o.itemsJson);
      const createdAt = toIso(o.createdAt) ?? new Date().toISOString();
      const title =
        items.length > 0
          ? items.map((i) => i.name).join(" + ")
          : o.kind === "topup"
            ? "Top-up Kredit Pesan"
            : o.kind === "addon"
              ? "Add-on Layanan"
              : "Langganan PintaSend";
      unified.push({
        id: o.id,
        invoiceNumber: `ORD-${formatYm(createdAt)}-${formatCodeSuffix(o.id)}`,
        source: "order",
        kind: o.kind,
        title,
        items,
        amount: Number(o.amount ?? 0),
        status: mapOrderStatus(o.status),
        rawStatus: o.status,
        payMethod: o.payMethod ?? null,
        payCode: o.payCode ?? null,
        checkoutUrl: o.checkoutUrl ?? null,
        paidAt: toIso(o.paidAt),
        expiresAt: toIso(o.expiresAt),
        periodStart: toIso(o.periodStart),
        periodEnd: toIso(o.periodEnd),
        createdAt,
      });
    }

    for (const inv of invoiceRows) {
      if (linkedInvoiceIds.has(inv.id)) continue;
      const amount = Number(inv.priceMonthly ?? 0);
      const periodStart = toIso(inv.periodStart);
      const periodEnd = toIso(inv.periodEnd);
      const createdAt = toIso(inv.createdAt) ?? periodStart ?? new Date().toISOString();
      unified.push({
        id: inv.id,
        invoiceNumber: `INV-${formatYm(periodStart)}-${formatCodeSuffix(inv.id)}`,
        source: "invoice",
        kind: "monthly_invoice",
        title: `Tagihan Bulanan · ${inv.planName}`,
        items: [
          {
            type: "plan",
            refId: inv.planId,
            name: inv.planName,
            quantity: 1,
            unitPrice: amount,
          },
        ],
        amount,
        status: mapInvoiceStatus(inv.status),
        rawStatus: inv.status,
        payMethod: null,
        payCode: null,
        checkoutUrl: null,
        paidAt: toIso(inv.paidAt),
        expiresAt: null,
        periodStart,
        periodEnd,
        createdAt,
      });
    }

    unified.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    let unpaidCount = 0;
    let unpaidAmount = 0;
    let paidCount = 0;
    let paidAmount = 0;
    for (const item of unified) {
      if (item.status === "unpaid") {
        unpaidCount += 1;
        unpaidAmount += item.amount;
      } else if (item.status === "paid") {
        paidCount += 1;
        paidAmount += item.amount;
      }
    }

    const filtered = unified.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (kindFilter !== "all" && item.kind.toLowerCase() !== kindFilter) return false;
      if (searchFilter) {
        const hay = `${item.invoiceNumber} ${item.id} ${item.title} ${item.payMethod ?? ""}`.toLowerCase();
        if (!hay.includes(searchFilter)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return Response.json({
      ok: true,
      data: {
        summary: {
          unpaidCount,
          unpaidAmount,
          paidCount,
          paidAmount,
          totalCount: unified.length,
        },
        items,
        pagination: {
          page: safePage,
          pageSize,
          total,
          totalPages,
        },
      },
    });
  } catch (err) {
    console.error("billing/invoices GET:", err);
    return Response.json({ error: "Gagal memuat daftar invoice" }, { status: 500 });
  }
}
