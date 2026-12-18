import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import { canViewChatAudit, listChatAudits, runTenantChatAudit } from "@/lib/ai/chatAudit";

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  if (!canViewChatAudit(principal)) {
    return forbidden("Hanya Owner / Tenant Admin yang dapat mengakses Audit Chat AI.");
  }

  const url = new URL(req.url);
  const grade = url.searchParams.get("grade");

  try {
    const data = await listChatAudits(principal.tenantId, grade);
    return Response.json({ ok: true, data });
  } catch (err) {
    console.error("api/inbox/chat-audits GET:", err);
    return Response.json({ error: "Gagal memuat hasil audit chat AI" }, { status: 500 });
  }
}

export async function POST() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  if (!canViewChatAudit(principal)) {
    return forbidden("Hanya Owner / Tenant Admin yang dapat menjalankan Audit Chat AI.");
  }

  try {
    const res = await runTenantChatAudit(principal.tenantId, { force: true, limit: 8 });
    return Response.json({ ok: true, data: res });
  } catch (err) {
    console.error("api/inbox/chat-audits POST:", err);
    return Response.json({ error: "Gagal menjalankan audit chat AI" }, { status: 500 });
  }
}
