import { z } from "zod";
import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError, parseJsonBody } from "@/lib/api/validate";
import { createManualInvoice, listInvoices } from "@/lib/invoices";
import {
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  forbidden,
  type SessionLike,
} from "@/lib/abac";

const createInvoiceSchema = z.object({
  tenantId: z.string().trim().min(1, "tenantId wajib diisi"),
  planId: z.union([z.string().trim().min(1), z.null()]).optional(),
  planName: z.string().trim().min(1, "planName wajib diisi").max(120),
  priceMonthly: z.union([z.number().int().min(0), z.null()]).optional(),
  periodStart: z.string().trim().min(1, "periodStart wajib diisi"),
  periodEnd: z.string().trim().min(1, "periodEnd wajib diisi"),
});

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

// Daftar invoice — khusus platform_admin. Filter: tenantId, status, year+month.
export async function GET(req: Request) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const url = new URL(req.url);
  const page = Number(url.searchParams.get("page") ?? "1");
  const limit = Number(url.searchParams.get("limit") ?? "25");
  if (!Number.isFinite(page) || page < 1) {
    return Response.json({ error: "page harus angka >= 1" }, { status: 400 });
  }
  if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
    return Response.json({ error: "limit harus 1..100" }, { status: 400 });
  }

  const yearRaw = url.searchParams.get("year");
  const monthRaw = url.searchParams.get("month");

  try {
    const { invoices, total } = await listInvoices({
      tenantId: url.searchParams.get("tenantId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      year: yearRaw ? Number(yearRaw) : undefined,
      month: monthRaw ? Number(monthRaw) : undefined,
      page: Math.floor(page),
      limit: Math.floor(limit),
    });
    return Response.json({ invoices, total, page: Math.floor(page), limit: Math.floor(limit) });
  } catch (e) {
    console.error("platform/invoices GET:", e);
    return Response.json({ error: "Gagal memuat invoice" }, { status: 500 });
  }
}

// Buat invoice manual — khusus platform_admin.
export async function POST(req: Request) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const parsed = await parseJsonBody(req, createInvoiceSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const periodStartDate = new Date(parsed.data.periodStart);
    const periodEndDate = new Date(parsed.data.periodEnd);
    if (Number.isNaN(periodStartDate.getTime()) || Number.isNaN(periodEndDate.getTime())) {
      return apiError(400, "periodStart dan periodEnd harus berupa tanggal valid");
    }
    if (periodEndDate <= periodStartDate) {
      return apiError(400, "periodEnd harus lebih besar dari periodStart");
    }

    const res = await createManualInvoice({
      tenantId: parsed.data.tenantId,
      planId: parsed.data.planId ?? null,
      planName: parsed.data.planName,
      priceMonthly: parsed.data.priceMonthly ?? null,
      periodStart: periodStartDate.toISOString(),
      periodEnd: periodEndDate.toISOString(),
    });
    if (!res.ok) {
      if (res.reason === "tenant_not_found") {
        return apiError(404, "Tenant tidak ditemukan");
      }
      return apiError(409, "Invoice untuk tenant dan periode ini sudah ada");
    }

    await recordAuditFromSession(session, {
      tenantId: parsed.data.tenantId,
      action: "invoice.create",
      targetType: "invoice",
      targetId: res.invoice.id,
      meta: {
        planName: res.invoice.planName,
        priceMonthly: res.invoice.priceMonthly,
        periodStart: res.invoice.periodStart,
      },
    });

    return Response.json({ invoice: res.invoice }, { status: 201 });
  } catch (e) {
    console.error("platform/invoices POST:", e);
    return apiError(500, "Gagal membuat invoice");
  }
}
