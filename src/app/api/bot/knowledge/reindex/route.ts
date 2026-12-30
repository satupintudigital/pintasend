import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  enqueueAllKnowledgeReindex,
  getRagIndexStatus,
  processDueRagIndexJobs,
} from "@/lib/ai/kbIndexer";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat status indeks FAQ.");
  }

  try {
    const [status, entries] = await Promise.all([
      getRagIndexStatus(principal.tenantId),
      listKnowledgeEntries(principal.tenantId, true),
    ]);
    return Response.json({
      ok: true,
      data: {
        ...status,
        totalActive: entries.length,
      },
    });
  } catch (err) {
    console.error("api/bot/knowledge/reindex GET:", err);
    return Response.json({ error: "Gagal memuat status indeks FAQ" }, { status: 500 });
  }
}

export async function POST() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat menjalankan re-index FAQ.");
  }

  try {
    const entries = await listKnowledgeEntries(principal.tenantId, true);
    const { enqueued } = await enqueueAllKnowledgeReindex(principal.tenantId, entries);
    // Proses batch kecil (<= 10) langsung supaya tenant kecil segera merasakan efeknya;
    // sisanya dilanjutkan cron /api/internal/rag-index/process (anti HTTP 429).
    const processed = await processDueRagIndexJobs(Math.min(10, Math.max(1, enqueued)));
    const status = await getRagIndexStatus(principal.tenantId);

    return Response.json({
      ok: true,
      data: {
        enqueued,
        totalActive: entries.length,
        batch: processed,
        status,
      },
    });
  } catch (err) {
    console.error("api/bot/knowledge/reindex POST:", err);
    return Response.json({ error: "Gagal menjadwalkan re-index FAQ" }, { status: 500 });
  }
}
