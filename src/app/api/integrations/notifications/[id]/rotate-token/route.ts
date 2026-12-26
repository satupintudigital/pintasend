import { rotateNotificationWebhookToken } from "@/lib/notifications/store";
import { requireOwnerSession } from "../../_auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  try {
    const rotated = await rotateNotificationWebhookToken(guard.tenantId, id);
    if (!rotated) {
      return Response.json({ error: "Template notifikasi tidak ditemukan" }, { status: 404 });
    }
    return Response.json({
      ok: true,
      template: rotated.template,
      webhookToken: rotated.webhookToken,
    });
  } catch (err) {
    console.error("integrations/notifications/[id]/rotate-token POST:", err);
    return Response.json({ error: "Gagal merotasi webhook token" }, { status: 500 });
  }
}
