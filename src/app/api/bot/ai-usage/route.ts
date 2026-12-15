import { auth } from "@/lib/auth";
import { parsePrincipal, unauthorized } from "@/lib/abac";
import { getAiUsageSummary } from "@/lib/ai/knowledgeStore";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();

  try {
    const summary = await getAiUsageSummary(principal.tenantId);
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/bot/ai-usage GET:", err);
    return Response.json({ error: "Gagal memuat statistik pemakaian AI" }, { status: 500 });
  }
}
