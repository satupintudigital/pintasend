import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { getCampaignDetail } from "@/lib/campaigns";

// Dashboard — detail campaign + progress per penerima.

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengakses campaign");
  }

  const { id } = await params;
  try {
    const campaign = await getCampaignDetail(id?.trim() ?? "", tenantId);
    if (!campaign) return Response.json({ error: "Campaign tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, campaign });
  } catch (e) {
    console.error("campaigns/[id] GET:", e);
    return Response.json({ error: "Gagal memuat campaign" }, { status: 500 });
  }
}
