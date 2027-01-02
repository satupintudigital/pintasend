import { canViewConversation, forbidden } from "@/lib/abac";
import {
  generateConversationSummary,
  getConversationSummary,
  resolveChatSummaryCreditCost,
} from "@/lib/ai/chatSummary";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { checkAiCreditBalance } from "@/lib/quota";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

interface ConversationAccessRow {
  id: string;
  tenantId: string;
  assignedAgentId: string | null;
  teamId: string | null;
}

async function authorizeConversationAccess(conversationId: string) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return { ok: false as const, response: authResult.response };
  const { principal } = authResult;

  const d1 = await getChatD1();
  const conv = d1
    ? await queryChatD1One<ConversationAccessRow>(
        'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
        [conversationId, principal.tenantId],
        d1,
      )
    : await queryOne<ConversationAccessRow>(
        'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
        [conversationId, principal.tenantId],
      );

  if (!conv) {
    return {
      ok: false as const,
      response: Response.json({ ok: false, error: "Percakapan tidak ditemukan" }, { status: 404 }),
    };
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
    return { ok: false as const, response: forbidden() };
  }

  return { ok: true as const, principal, conv, d1 };
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const access = await authorizeConversationAccess(id);
    if (!access.ok) return access.response;
    const { principal, conv, d1 } = access;

    const [summary, creditCost, latestMsg, msgCountRow] = await Promise.all([
      getConversationSummary(principal.tenantId, conv.id),
      resolveChatSummaryCreditCost(principal.tenantId),
      d1
        ? queryChatD1One<{ id: string }>(
            'SELECT id FROM "MessageLog" WHERE "tenantId" = ?1 AND "conversationId" = ?2 ' +
              'AND COALESCE("isInternalNote", 0) = 0 ' +
              "AND TRIM(COALESCE(body, '')) <> '' " +
              'ORDER BY "createdAt" DESC LIMIT 1',
            [principal.tenantId, conv.id],
            d1,
          )
        : Promise.resolve(undefined),
      d1
        ? queryChatD1One<{ count: number }>(
            'SELECT COUNT(*) AS count FROM "MessageLog" WHERE "tenantId" = ?1 AND "conversationId" = ?2 ' +
              'AND COALESCE("isInternalNote", 0) = 0 ' +
              "AND TRIM(COALESCE(body, '')) <> ''",
            [principal.tenantId, conv.id],
            d1,
          )
        : Promise.resolve(undefined),
    ]);

    let canGenerate = true;
    if (creditCost > 0) {
      const [creditCheck, spendCheck] = await Promise.all([
        checkAiCreditBalance(principal.tenantId, creditCost),
        checkTenantSpendCap(principal.tenantId).catch(() => ({ allowed: true })),
      ]);
      canGenerate = creditCheck.ok && spendCheck.allowed;
    }

    const latestId = latestMsg?.id ?? null;
    const messageCount = Math.max(0, Number(msgCountRow?.count ?? 0) || 0);
    const hasNewMessages = Boolean(summary && latestId && summary.lastMessageId !== latestId);

    return Response.json({
      ok: true,
      data: {
        summary,
        creditCost,
        canGenerate,
        hasNewMessages,
        messageCount,
      },
    });
  } catch (err) {
    console.error("api/inbox/conversations/[id]/summary GET:", err);
    return Response.json(
      { ok: false, error: "Gagal memuat ringkasan percakapan" },
      { status: 500 },
    );
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const access = await authorizeConversationAccess(id);
    if (!access.ok) return access.response;
    const { principal, conv } = access;

    const result = await generateConversationSummary({
      tenantId: principal.tenantId,
      conversationId: conv.id,
      userId: principal.id,
      trigger: "manual",
    });

    if (result.ok) {
      return Response.json({
        ok: true,
        data: {
          summary: result.summary,
          creditCost: result.creditCost,
        },
      });
    }

    if (result.code === "quota_exceeded") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: `Saldo kredit AI tidak mencukupi untuk membuat ringkasan (butuh ${result.creditCost} kredit).`,
          creditCost: result.creditCost,
        },
        { status: 402 },
      );
    }

    if (result.code === "spend_cap_exceeded") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: "Batas pengeluaran AI bulanan telah tercapai.",
          creditCost: result.creditCost,
        },
        { status: 402 },
      );
    }

    if (result.code === "no_messages") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: "Belum ada pesan teks yang dapat diringkas pada percakapan ini.",
        },
        { status: 400 },
      );
    }

    return Response.json(
      {
        ok: false,
        code: result.code,
        error: "Gagal membuat ringkasan percakapan. Kredit tidak dipotong, silakan coba lagi.",
      },
      { status: 502 },
    );
  } catch (err) {
    console.error("api/inbox/conversations/[id]/summary POST:", err);
    return Response.json(
      { ok: false, error: "Gagal membuat ringkasan percakapan" },
      { status: 500 },
    );
  }
}
