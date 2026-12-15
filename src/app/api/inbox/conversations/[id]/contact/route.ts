import { canViewConversation, forbidden } from "@/lib/abac";
import { query, queryOne } from "@/lib/db";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  let body: { name?: unknown; notes?: unknown };
  try {
    body = (await req.json()) as { name?: unknown; notes?: unknown };
  } catch {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  try {
    const conv = await queryOne<{
      id: string;
      tenantId: string;
      contactId: string;
      assignedAgentId: string | null;
      teamId: string | null;
    }>(
      'SELECT id, "tenantId", "contactId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [id, principal.tenantId],
    );
    if (!conv) {
      return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });
    }

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    const nextName =
      typeof body.name === "string" ? body.name.trim().slice(0, 120) || null : undefined;
    const nextNotes =
      typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) || null : undefined;

    if (nextName === undefined && nextNotes === undefined) {
      return Response.json({ error: "Tidak ada perubahan" }, { status: 400 });
    }

    if (nextName !== undefined && nextNotes !== undefined) {
      await query(
        'UPDATE "Contact" SET name = $1, notes = $2, "updatedAt" = NOW() WHERE id = $3 AND "tenantId" = $4',
        [nextName, nextNotes, conv.contactId, conv.tenantId],
      );
    } else if (nextName !== undefined) {
      await query(
        'UPDATE "Contact" SET name = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
        [nextName, conv.contactId, conv.tenantId],
      );
    } else if (nextNotes !== undefined) {
      await query(
        'UPDATE "Contact" SET notes = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
        [nextNotes, conv.contactId, conv.tenantId],
      );
    }

    return Response.json({
      ok: true,
      data: {
        contactId: conv.contactId,
        ...(nextName !== undefined ? { contactName: nextName } : {}),
        ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
      },
    });
  } catch (err) {
    console.error("PATCH /api/inbox/conversations/[id]/contact error:", err);
    return Response.json({ error: "Gagal memperbarui kontak" }, { status: 500 });
  }
}
