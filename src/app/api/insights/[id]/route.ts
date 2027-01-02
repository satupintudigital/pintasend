import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import {
  canViewInsights,
  deleteInsightSnapshot,
  getInsightSnapshot,
  isSuperadminImpersonating,
  resolveInsightAccess,
} from "@/lib/ai/insightsEngine";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
    const { principal } = authResult;

    if (!canViewInsights(principal)) {
      return forbidden("Anda tidak memiliki akses ke insight AI.");
    }

    const requestedScope = new URL(req.url).searchParams.get("scope");
    const access = resolveInsightAccess(principal, requestedScope);

    const snapshot = await getInsightSnapshot(principal.tenantId, id, {
      scope: access.scope,
      ownerUserId: access.ownerUserId,
    });
    if (!snapshot) {
      return Response.json(
        { ok: false, error: "Snapshot insight tidak ditemukan" },
        { status: 404 },
      );
    }

    return Response.json({ ok: true, data: snapshot });
  } catch (err) {
    console.error("api/insights/[id] GET:", err);
    return Response.json(
      { ok: false, error: "Gagal memuat snapshot insight" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
    const { principal } = authResult;

    const requestedScope = new URL(req.url).searchParams.get("scope");
    const superImp = isSuperadminImpersonating(principal);
    let deleted: boolean;

    if (superImp) {
      if (requestedScope === "tenant") {
        return forbidden(
          "Tidak dapat menghapus snapshot milik tenant dalam mode impersonasi.",
        );
      }
      deleted = await deleteInsightSnapshot(principal.tenantId, id, {
        scope: "sandbox",
        ownerUserId: principal.id,
      });
    } else {
      if (requestedScope === "sandbox") {
        return forbidden(
          "Ruang sandbox hanya tersedia untuk superadmin dalam mode impersonasi.",
        );
      }
      const access = resolveInsightAccess(principal, "tenant");
      if (!access.canDelete) {
        const isImpersonating = Boolean(
          principal.impersonatedTenantId || principal.role === "platform_admin",
        );
        return forbidden(
          isImpersonating
            ? "Tidak dapat menghapus snapshot insight dalam mode impersonasi."
            : "Hanya owner atau admin tenant yang dapat menghapus snapshot insight.",
        );
      }
      deleted = await deleteInsightSnapshot(principal.tenantId, id, {
        scope: "tenant",
        ownerUserId: null,
      });
    }

    if (!deleted) {
      return Response.json(
        { ok: false, error: "Snapshot insight tidak ditemukan" },
        { status: 404 },
      );
    }

    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/insights/[id] DELETE:", err);
    return Response.json(
      { ok: false, error: "Gagal menghapus snapshot insight" },
      { status: 500 },
    );
  }
}
