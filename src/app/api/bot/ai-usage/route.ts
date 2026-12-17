import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { getAiUsageSummary } from "@/lib/ai/knowledgeStore";

export async function GET(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat pemakaian AI.");
  }

  const url = new URL(req.url);
  const feature = url.searchParams.get("feature") ?? undefined;
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw ? Number(limitRaw) : undefined;

  try {
    const summary = await getAiUsageSummary(principal.tenantId, { feature, limit });
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/bot/ai-usage GET:", err);
    return Response.json({ error: "Gagal memuat statistik pemakaian AI" }, { status: 500 });
  }
}
