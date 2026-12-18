import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { processDuePollDispatches, scheduleGroupPollDispatches } from "@/lib/polls";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const body = (await req.json().catch(() => ({}))) as {
    groupId?: unknown;
    deviceId?: unknown;
    scheduledAt?: unknown;
    sendNow?: unknown;
  };

  try {
    const res = await scheduleGroupPollDispatches(principal.tenantId, id, {
      groupId: typeof body.groupId === "string" ? body.groupId : null,
      deviceId: typeof body.deviceId === "string" ? body.deviceId : null,
      scheduledAt: typeof body.scheduledAt === "string" ? body.scheduledAt : null,
    });

    let dispatchSummary = null;
    if (body.sendNow === true || !body.scheduledAt) {
      dispatchSummary = await processDuePollDispatches(30);
    }

    return Response.json({ ok: true, data: { ...res, dispatchSummary } });
  } catch (err) {
    console.error("api/polls/[id]/dispatch POST:", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Gagal menjadwalkan polling" },
      { status: 400 },
    );
  }
}
