import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { acknowledgePricingNotice } from "@/lib/ai/modelAliases";

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengelola notifikasi tarif AI.");
  }

  const body = (await req.json().catch(() => null)) as { changeId?: unknown } | null;
  const changeId = typeof body?.changeId === "string" ? body.changeId.trim() : "";
  if (!changeId) {
    return Response.json({ error: "changeId wajib diisi" }, { status: 400 });
  }

  try {
    await acknowledgePricingNotice(principal.tenantId, changeId, principal.id);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/bot/ai-usage/ack-pricing POST:", err);
    return Response.json({ error: "Gagal menyimpan status konfirmasi tarif AI" }, { status: 500 });
  }
}
