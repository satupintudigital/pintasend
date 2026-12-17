// Supervisor Live Monitor (P0.5): antrean aktif, status agen online/sibuk,
// dan percakapan berisiko SLA. Data dari Neon (sync cron 2 jam).

import { forbidden, hasPermission } from "@/lib/abac";
import { query } from "@/lib/db";
import { getSlaPolicyCached } from "@/lib/inbox/sla";
import { computeSlaMetrics } from "@/lib/inbox/slaMath";
import { requireInboxPrincipal } from "../_access";

interface ActiveConvRow {
  id: string;
  status: string;
  priority: string;
  createdAt: string | Date;
  firstResponseAt: string | Date | null;
  operatorHandledAt: string | Date | null;
  resolvedAt: string | Date | null;
  lastMessageAt: string | Date;
  lastMessagePreview: string | null;
  assignedAgentId: string | null;
  agentName: string | null;
  channelType: string | null;
  contactName: string | null;
  contactChatId: string | null;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return v;
}

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  try {
    const [policy, convRows, waitingRows, users] = await Promise.all([
      getSlaPolicyCached(principal.tenantId),
      query<ActiveConvRow>(
        'SELECT c.id, c.status, c.priority, c."createdAt", c."firstResponseAt", c."operatorHandledAt", ' +
          'c."resolvedAt", c."lastMessageAt", c."lastMessagePreview", c."assignedAgentId", ' +
          'u.name AS "agentName", ca.type AS "channelType", ct.name AS "contactName", ct."chatId" AS "contactChatId" ' +
          'FROM "Conversation" c ' +
          'LEFT JOIN "User" u ON u.id = c."assignedAgentId" ' +
          'LEFT JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          'WHERE c."tenantId" = $1 AND c.status IN (\'open\', \'pending\') ' +
          'ORDER BY c."createdAt" ASC LIMIT 300',
        [principal.tenantId],
      ),
      query<{ conversationId: string }>(
        'SELECT "conversationId" FROM "AgentWaitingQueue" WHERE "tenantId" = $1 AND status = \'waiting\'',
        [principal.tenantId],
      ).catch(() => []),
      query<{
        id: string;
        name: string;
        email: string;
        role: string;
        availability: string;
        maxConcurrentChats: number;
      }>(
        'SELECT id, name, email, role, availability, "maxConcurrentChats" FROM "User" WHERE "tenantId" = $1 ORDER BY name ASC',
        [principal.tenantId],
      ),
    ]);

    const waitingSet = new Set(waitingRows.map((w) => w.conversationId));
    const activeByAgent = new Map<string, number>();

    const queue = convRows.map((row) => {
      const createdIso = toIso(row.createdAt);
      const metrics = computeSlaMetrics({
        status: row.status,
        createdAt: createdIso,
        firstResponseAt: toIso(row.firstResponseAt),
        operatorHandledAt: toIso(row.operatorHandledAt),
        resolvedAt: toIso(row.resolvedAt),
        policy,
      });
      const active = metrics?.active ?? null;
      if (row.assignedAgentId) {
        activeByAgent.set(row.assignedAgentId, (activeByAgent.get(row.assignedAgentId) ?? 0) + 1);
      }
      return {
        id: row.id,
        status: row.status,
        priority: row.priority,
        channelType: row.channelType ?? "unknown",
        contactName: row.contactName ?? null,
        contactChatId: row.contactChatId ?? null,
        assignedAgentId: row.assignedAgentId,
        assignedAgentName: row.agentName,
        waiting: waitingSet.has(row.id),
        lastMessageAt: toIso(row.lastMessageAt),
        lastMessagePreview: row.lastMessagePreview ?? "",
        createdAt: createdIso,
        sla: active
          ? {
              state: active.state,
              key: active.key,
              label: active.label,
              targetMin: active.targetMin,
              remainingSec: active.remainingSec,
              percent: active.percent,
            }
          : null,
      };
    });

    const slaRisk = queue
      .filter((q) => q.sla && (q.sla.state === "warning" || q.sla.state === "breached"))
      .sort((a, b) => {
        const aBreached = a.sla?.state === "breached" ? 0 : 1;
        const bBreached = b.sla?.state === "breached" ? 0 : 1;
        if (aBreached !== bBreached) return aBreached - bBreached;
        return (a.sla?.percent ?? 0) < (b.sla?.percent ?? 0) ? 1 : -1;
      });

    const agents = users
      .filter((u) => u.role !== "platform_admin")
      .map((u) => {
        const activeCount = activeByAgent.get(u.id) ?? 0;
        const availability = (u.availability || "offline").toLowerCase();
        const max = Number(u.maxConcurrentChats) || 10;
        let status: "online" | "busy" | "offline" = "offline";
        if (availability !== "offline") {
          status = availability === "busy" || activeCount >= max ? "busy" : "online";
        }
        return {
          userId: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          availability,
          activeCount,
          maxConcurrentChats: max,
          status,
        };
      })
      .sort((a, b) => {
        const order = { busy: 0, online: 1, offline: 2 } as const;
        return order[a.status] - order[b.status] || a.name.localeCompare(b.name);
      });

    return Response.json({
      ok: true,
      data: {
        generatedAt: new Date().toISOString(),
        policy: {
          firstResponseTargetMin: policy.firstResponseTargetMin,
          resolutionTargetMin: policy.resolutionTargetMin,
          isActive: policy.isActive !== false,
        },
        counts: {
          active: queue.length,
          waiting: queue.filter((q) => q.waiting).length,
          slaRisk: slaRisk.length,
          agentsOnline: agents.filter((a) => a.status === "online").length,
          agentsBusy: agents.filter((a) => a.status === "busy").length,
          agentsOffline: agents.filter((a) => a.status === "offline").length,
        },
        agents,
        queue,
        slaRisk,
      },
    });
  } catch (err) {
    console.error("api/inbox/monitor GET:", err);
    return Response.json({ error: "Gagal memuat live monitor" }, { status: 500 });
  }
}
