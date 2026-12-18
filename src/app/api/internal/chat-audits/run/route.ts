import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import { canViewChatAudit, runAdaptiveChatAuditAllTenants } from "@/lib/ai/chatAudit";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
    if (!canViewChatAudit(authResult.principal)) {
      return forbidden();
    }
  }

  try {
    const summary = await runAdaptiveChatAuditAllTenants();
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/internal/chat-audits/run POST:", err);
    return Response.json({ error: "Gagal menjalankan adaptive chat audit" }, { status: 500 });
  }
}
