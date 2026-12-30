// Perhitungan analitik inbox (dipakai dashboard /api/inbox/analytics dan
// export CSV laporan performa agen). Sumber: Neon (hasil sync cron 2 jam).

import { query } from "@/lib/db";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { getSlaPolicyCached } from "@/lib/inbox/sla";
import { parseAttributionJson } from "@/lib/inbox/attribution";

interface ConvRow {
  id: string;
  status: string;
  createdAt: string | Date;
  firstResponseAt: string | Date | null;
  operatorHandledAt: string | Date | null;
  resolvedAt: string | Date | null;
  assignedAgentId: string | null;
  channelType: string;
  attributionJson?: string | null;
  agentName: string | null;
  agentEmail: string | null;
}

export interface AgentPerformanceRow {
  agentId: string;
  name: string;
  conversations: number;
  resolved: number;
  avgFrtSec: number | null;
  avgOperatorSec: number | null;
  avgResolutionSec: number | null;
  slaCompliancePct: number | null;
  csatAvg: number | null;
  csatCount: number;
}

export interface InboxAnalytics {
  rangeDays: number;
  policy: { firstResponseTargetMin: number; resolutionTargetMin: number; isActive: boolean };
  totalConversations: number;
  respondedCount: number;
  operatorHandledCount: number;
  resolvedCount: number;
  avgFrtSec: number | null;
  avgOperatorSec: number | null;
  avgResolutionSec: number | null;
  slaCompliancePct: number | null;
  csatAvg: number | null;
  csatCount: number;
  channels: Array<{ type: string; count: number }>;
  attribution: Array<{ source: string; count: number }>;
  agents: AgentPerformanceRow[];
}

function toMs(v: string | Date | null | undefined): number | null {
  if (!v) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

export async function computeInboxAnalytics(
  tenantId: string,
  daysInput: number,
): Promise<InboxAnalytics> {
  const days = Number.isFinite(daysInput) ? Math.min(90, Math.max(1, Math.trunc(daysInput))) : 30;
  const policy = await getSlaPolicyCached(tenantId);
  const frtTargetSec = policy.isActive === false ? 0 : policy.firstResponseTargetMin * 60;
  const resTargetSec = policy.isActive === false ? 0 : policy.resolutionTargetMin * 60;

  const d1 = await getChatD1();
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const [convRows, csatRows] = await Promise.all([
    query<ConvRow>(
      'SELECT c.id, c.status, c."createdAt", c."firstResponseAt", c."operatorHandledAt", c."resolvedAt", c."assignedAgentId", ' +
        'c."attributionJson", ca.type AS "channelType", u.name AS "agentName", u.email AS "agentEmail" ' +
        'FROM "Conversation" c ' +
        'LEFT JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
        'LEFT JOIN "User" u ON u.id = c."assignedAgentId" ' +
        'WHERE c."tenantId" = $1 AND c."createdAt" >= NOW() - ($2::int * INTERVAL \'1 day\') ' +
        'ORDER BY c."createdAt" ASC',
      [tenantId, days],
    ),
    d1
      ? queryChatD1<{ agentId: string | null; rating: number }>(
          'SELECT "agentId", rating FROM "CsatResponse" WHERE "tenantId" = ?1 AND "createdAt" >= ?2',
          [tenantId, cutoff],
          d1,
        )
      : query<{ agentId: string | null; rating: number }>(
          'SELECT "agentId", rating FROM "CsatResponse" WHERE "tenantId" = $1 AND "createdAt" >= NOW() - ($2::int * INTERVAL \'1 day\')',
          [tenantId, days],
        ),
  ]);

  const frts: number[] = [];
  const operatorSecs: number[] = [];
  const resolutions: number[] = [];
  let resolvedCount = 0;
  let respondedCount = 0;
  let operatorHandledCount = 0;
  let complianceEligible = 0;
  let complianceMet = 0;
  const channelCounts = new Map<string, number>();
  const attributionCounts = new Map<string, number>();
  const agentMap = new Map<
    string,
    {
      agentId: string;
      name: string;
      conversations: number;
      resolved: number;
      frts: number[];
      operatorSecs: number[];
      resolutions: number[];
      met: number;
      eligible: number;
    }
  >();

  for (const row of convRows) {
    const channel = row.channelType || "unknown";
    channelCounts.set(channel, (channelCounts.get(channel) ?? 0) + 1);
    const attrSource = parseAttributionJson(row.attributionJson)?.source ?? "direct";
    attributionCounts.set(attrSource, (attributionCounts.get(attrSource) ?? 0) + 1);

    const created = toMs(row.createdAt);
    const first = toMs(row.firstResponseAt);
    const handled = toMs(row.operatorHandledAt);
    const resolved = toMs(row.resolvedAt);
    const frtSec = created !== null && first !== null ? Math.max(0, (first - created) / 1000) : null;
    const operatorSec =
      handled !== null && resolved !== null ? Math.max(0, (resolved - handled) / 1000) : null;
    const resSec = created !== null && resolved !== null ? Math.max(0, (resolved - created) / 1000) : null;
    if (frtSec !== null) {
      frts.push(frtSec);
      respondedCount++;
    }
    if (handled !== null) operatorHandledCount++;
    if (operatorSec !== null) operatorSecs.push(operatorSec);
    if (resolved !== null) {
      resolutions.push(resSec ?? 0);
      resolvedCount++;
    }

    const metFrt = frtSec === null ? false : frtSec <= frtTargetSec;
    const resolveTargetSec = handled !== null ? operatorSec : resSec;
    const metRes = resolved === null ? true : (resolveTargetSec ?? Infinity) <= resTargetSec;

    if (policy.isActive !== false) {
      if (frtSec !== null || resolved !== null) {
        complianceEligible++;
        if (metFrt && metRes) complianceMet++;
      }
    }

    const agentId = row.assignedAgentId ?? "__unassigned__";
    const name = row.agentName || row.agentEmail || "Belum di-assign";
    const entry =
      agentMap.get(agentId) ??
      { agentId, name, conversations: 0, resolved: 0, frts: [], operatorSecs: [], resolutions: [], met: 0, eligible: 0 };
    entry.conversations++;
    if (frtSec !== null) entry.frts.push(frtSec);
    if (operatorSec !== null) entry.operatorSecs.push(operatorSec);
    if (resolved !== null) {
      entry.resolved++;
      entry.resolutions.push(resSec ?? 0);
    }
    if (policy.isActive !== false && (frtSec !== null || resolved !== null)) {
      entry.eligible++;
      if (metFrt && metRes) entry.met++;
    }
    agentMap.set(agentId, entry);
  }

  const csatByAgent = new Map<string, number[]>();
  const allRatings: number[] = [];
  for (const r of csatRows) {
    const rating = Number(r.rating);
    if (!Number.isFinite(rating)) continue;
    allRatings.push(rating);
    const key = r.agentId ?? "__unassigned__";
    const list = csatByAgent.get(key) ?? [];
    list.push(rating);
    csatByAgent.set(key, list);
  }

  const agents = Array.from(agentMap.values())
    .map((a) => ({
      agentId: a.agentId,
      name: a.name,
      conversations: a.conversations,
      resolved: a.resolved,
      avgFrtSec: avg(a.frts),
      avgOperatorSec: avg(a.operatorSecs),
      avgResolutionSec: avg(a.resolutions),
      slaCompliancePct:
        policy.isActive !== false && a.eligible > 0
          ? Math.round((a.met / a.eligible) * 1000) / 10
          : null,
      csatAvg: avg(csatByAgent.get(a.agentId) ?? []),
      csatCount: (csatByAgent.get(a.agentId) ?? []).length,
    }))
    .sort((x, y) => y.conversations - x.conversations);

  return {
    rangeDays: days,
    policy: {
      firstResponseTargetMin: policy.firstResponseTargetMin,
      resolutionTargetMin: policy.resolutionTargetMin,
      isActive: policy.isActive !== false,
    },
    totalConversations: convRows.length,
    respondedCount,
    operatorHandledCount,
    resolvedCount,
    avgFrtSec: avg(frts),
    avgOperatorSec: avg(operatorSecs),
    avgResolutionSec: avg(resolutions),
    slaCompliancePct:
      policy.isActive !== false && complianceEligible > 0
        ? Math.round((complianceMet / complianceEligible) * 1000) / 10
        : null,
    csatAvg: avg(allRatings),
    csatCount: allRatings.length,
    channels: Array.from(channelCounts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
    attribution: Array.from(attributionCounts.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
    agents,
  };
}
