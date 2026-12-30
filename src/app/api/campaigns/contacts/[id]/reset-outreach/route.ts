import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { apiError, apiOk } from "@/lib/api/validate";
import { resetContactOutreach } from "@/lib/outreachGate";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mereset status outreach kontak");
  }

  const { id } = await params;
  const contactId = id?.trim() ?? "";
  if (!contactId) {
    return apiError(400, "ID kontak tidak valid.");
  }

  try {
    const affected = await resetContactOutreach(principal.tenantId, [contactId]);
    return apiOk({ ok: true, affected });
  } catch (err) {
    console.error("campaigns/contacts/[id]/reset-outreach POST:", err);
    return apiError(500, "Gagal mereset status outreach kontak.");
  }
}
