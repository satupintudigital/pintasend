import { canViewConversation, forbidden } from "@/lib/abac";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const body = (await req.json().catch(() => null)) as { personaId?: unknown } | null;
  if (!body || !("personaId" in body)) {
    return Response.json({ error: "personaId wajib diisi (boleh null)" }, { status: 400 });
  }
  const personaIdRaw = body.personaId;
  if (personaIdRaw !== null && typeof personaIdRaw !== "string") {
    return Response.json({ error: "personaId tidak valid" }, { status: 400 });
  }
  const personaId =
    typeof personaIdRaw === "string" && personaIdRaw.trim() ? personaIdRaw.trim() : null;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{
          id: string;
          tenantId: string;
          assignedAgentId: string | null;
          teamId: string | null;
        }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<{
          id: string;
          tenantId: string;
          assignedAgentId: string | null;
          teamId: string | null;
        }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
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

    if (personaId) {
      const persona = await getPersona(principal.tenantId, personaId);
      if (!persona) {
        return Response.json({ error: "Persona tidak ditemukan" }, { status: 400 });
      }
    }

    const ok = await setConversationPersona({
      tenantId: principal.tenantId,
      conversationId: id,
      personaId,
    });
    if (!ok) {
      return Response.json({ error: "Gagal menyimpan persona percakapan" }, { status: 500 });
    }

    return Response.json({ ok: true, data: { conversationId: id, personaId } });
  } catch (err) {
    console.error("PATCH conversation persona:", err);
    return Response.json({ error: "Gagal mengganti persona percakapan" }, { status: 500 });
  }
}
