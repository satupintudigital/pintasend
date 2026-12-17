import { forbidden, hasPermission } from "@/lib/abac";
import { computeInboxAnalytics } from "@/lib/inbox/analytics";
import { requireInboxPrincipal } from "../_access";

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const url = new URL(req.url);
  const daysRaw = Number(url.searchParams.get("days") ?? 30);

  try {
    const data = await computeInboxAnalytics(principal.tenantId, daysRaw);
    return Response.json({ ok: true, data });
  } catch (err) {
    console.error("api/inbox/analytics GET:", err);
    return Response.json({ error: "Gagal memuat analitik inbox" }, { status: 500 });
  }
}
