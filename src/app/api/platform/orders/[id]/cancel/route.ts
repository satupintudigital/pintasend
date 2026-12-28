import { auth } from "@/lib/auth";
import {
  forbidden,
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  type SessionLike,
} from "@/lib/abac";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError } from "@/lib/api/validate";
import { cancelPlatformOrder } from "@/lib/platform";

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  try {
    const res = await cancelPlatformOrder(id);
    if (!res.ok) {
      if (res.reason === "not_found") {
        return apiError(404, "Order tidak ditemukan");
      }
      return apiError(
        409,
        `Order berstatus '${res.status ?? "non-pending"}' — hanya order pending yang dapat dibatalkan`,
      );
    }

    await recordAuditFromSession(session, {
      tenantId: null,
      action: "order.cancel",
      targetType: "order",
      targetId: id,
    });

    return Response.json({ ok: true });
  } catch (e) {
    console.error("platform/orders/[id]/cancel POST:", e);
    return apiError(500, "Gagal membatalkan order");
  }
}
