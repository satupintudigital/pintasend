import { canViewConversation, forbidden, hasPermission } from "@/lib/abac";
import { setContactTrustLevel } from "@/lib/ai/trustLevel";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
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

  let body: { name?: unknown; notes?: unknown; trustLevel?: unknown; unlockAi?: unknown };
  try {
    body = (await req.json()) as {
      name?: unknown;
      notes?: unknown;
      trustLevel?: unknown;
      unlockAi?: unknown;
    };
  } catch {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{
          id: string;
          tenantId: string;
          contactId: string;
          assignedAgentId: string | null;
          teamId: string | null;
        }>(
          'SELECT id, "tenantId", "contactId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<{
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
    const unlockAi = body.unlockAi === true;
    const nextTrustLevel =
      typeof body.trustLevel === "number" && Number.isFinite(body.trustLevel)
        ? body.trustLevel
        : unlockAi
          ? 5
          : undefined;

    if (nextName === undefined && nextNotes === undefined && nextTrustLevel === undefined && !unlockAi) {
      return Response.json({ error: "Tidak ada perubahan" }, { status: 400 });
    }

    let trustResult: { trustLevel: number; aiLockedUntil: string | null } | undefined;
    if (nextTrustLevel !== undefined || unlockAi) {
      if (!hasPermission(principal, "bot:manage")) {
        return forbidden("Hanya supervisor atau admin yang dapat mengubah level kepercayaan kontak");
      }
      trustResult = await setContactTrustLevel(
        conv.tenantId,
        conv.contactId,
        nextTrustLevel ?? 5,
        unlockAi,
      );
    }

    if (d1) {
      const now = new Date().toISOString();
      if (nextName !== undefined && nextNotes !== undefined) {
        await queryChatD1(
          'UPDATE "Contact" SET name = ?1, notes = ?2, "updatedAt" = ?3 WHERE id = ?4 AND "tenantId" = ?5',
          [nextName, nextNotes, now, conv.contactId, conv.tenantId],
          d1,
        );
      } else if (nextName !== undefined) {
        await queryChatD1(
          'UPDATE "Contact" SET name = ?1, "updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
          [nextName, now, conv.contactId, conv.tenantId],
          d1,
        );
      } else if (nextNotes !== undefined) {
        await queryChatD1(
          'UPDATE "Contact" SET notes = ?1, "updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
          [nextNotes, now, conv.contactId, conv.tenantId],
          d1,
        );
      }
    } else if (nextName !== undefined && nextNotes !== undefined) {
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
        ...(trustResult
          ? {
              contactTrustLevel: trustResult.trustLevel,
              contactAiLockedUntil: trustResult.aiLockedUntil,
            }
          : {}),
      },
    });
  } catch (err) {
    console.error("PATCH /api/inbox/conversations/[id]/contact error:", err);
    return Response.json({ error: "Gagal memperbarui kontak" }, { status: 500 });
  }
}
