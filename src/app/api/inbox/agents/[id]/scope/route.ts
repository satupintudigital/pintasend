import { INBOX_SCOPES, forbidden, hasPermission, type InboxScope } from "@/lib/abac";
import { query, queryOne } from "@/lib/db";
import { invalidateMemberInboxAccess } from "@/lib/inbox/memberAccess";
import { requireInboxPrincipal } from "../../../_access";

// PATCH /api/inbox/agents/[id]/scope — atur visibilitas percakapan per agen.
// Berlaku untuk role member (operator): "mine_only" = hanya percakapan saya,
// "assigned_only" = belum ditugaskan + milik saya, "team" = tim saya,
// "all" = semua percakapan tenant.
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const { id } = await context.params;
  if (!id) return Response.json({ error: "ID agen tidak valid" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { inboxScope?: unknown } | null;
  const scope = typeof body?.inboxScope === "string" ? body.inboxScope : "";
  if (!INBOX_SCOPES.includes(scope as InboxScope)) {
    return Response.json(
      { error: "inboxScope tidak valid (all | team | assigned_only | mine_only)" },
      { status: 400 },
    );
  }

  try {
    const existing = await queryOne<{ id: string; role: string }>(
      'SELECT id, role FROM "User" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [id, principal.tenantId],
    );
    if (!existing) {
      return Response.json({ error: "Agen tidak ditemukan" }, { status: 404 });
    }

    await query(
      'UPDATE "User" SET "inboxScope" = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
      [scope, id, principal.tenantId],
    );
    await invalidateMemberInboxAccess(principal.tenantId, [id]);

    return Response.json({ ok: true, data: { id, inboxScope: scope } });
  } catch (err) {
    console.error("PATCH /api/inbox/agents/[id]/scope:", err);
    return Response.json({ error: "Gagal menyimpan visibilitas agen" }, { status: 500 });
  }
}
