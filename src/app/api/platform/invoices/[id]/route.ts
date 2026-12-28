import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { markInvoicePaid, voidInvoice } from "@/lib/invoices";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError } from "@/lib/api/validate";
import {
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  forbidden,
  type SessionLike,
} from "@/lib/abac";

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

// Aksi invoice: void | mark_paid — khusus platform_admin.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "void" && action !== "mark_paid") {
    return Response.json({ error: 'action harus "void" atau "mark_paid"' }, { status: 400 });
  }

  try {
    const res =
      action === "void"
        ? await voidInvoice(id)
        : await markInvoicePaid(id);
    if (!res.ok) {
      return Response.json({ error: res.reason ?? "Gagal memproses" }, { status: 400 });
    }
    await recordAuditFromSession(session, {
      tenantId: null,
      action: action === "void" ? "invoice.void" : "invoice.mark_paid",
      targetType: "invoice",
      targetId: id,
    });
    return Response.json({ ok: true, action });
  } catch (e) {
    console.error("platform/invoices/[id]:", e);
    return Response.json({ error: "Gagal memproses invoice" }, { status: 500 });
  }
}

// Void invoice (void-only: tolak invoice paid) — khusus platform_admin.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  try {
    const existing = await query<{ id: string; status: string }>(
      'SELECT id, status FROM "Invoice" WHERE id = $1',
      [id],
    );
    if (existing.length === 0) {
      return apiError(404, "Invoice tidak ditemukan");
    }
    if (existing[0].status === "paid") {
      return apiError(409, "Invoice berstatus paid tidak dapat di-void");
    }

    const res = await voidInvoice(id);
    if (!res.ok) {
      return apiError(409, res.reason ?? "Invoice tidak dapat di-void");
    }

    await recordAuditFromSession(session, {
      tenantId: null,
      action: "invoice.void",
      targetType: "invoice",
      targetId: id,
    });

    return Response.json({ ok: true });
  } catch (e) {
    console.error("platform/invoices/[id] DELETE:", e);
    return apiError(500, "Gagal membatalkan invoice");
  }
}
