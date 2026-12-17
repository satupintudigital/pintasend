import { forbidden, hasPermission } from "@/lib/abac";
import { ROUTING_STRATEGIES, deleteTeam, updateTeam, type RoutingStrategy } from "@/lib/inbox/routing";
import { requireInboxPrincipal } from "../../_access";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    routingStrategy?: unknown;
    memberIds?: unknown;
    channelAccountIds?: unknown;
  } | null;
  if (!body) return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });

  if (body.routingStrategy !== undefined) {
    if (
      typeof body.routingStrategy !== "string" ||
      !ROUTING_STRATEGIES.includes(body.routingStrategy as RoutingStrategy)
    ) {
      return Response.json({ error: "Strategi routing tidak valid" }, { status: 400 });
    }
  }

  try {
    const team = await updateTeam(principal.tenantId, id, {
      name: typeof body.name === "string" ? body.name : undefined,
      routingStrategy:
        typeof body.routingStrategy === "string"
          ? (body.routingStrategy as RoutingStrategy)
          : undefined,
      memberIds: Array.isArray(body.memberIds)
        ? body.memberIds.filter((v): v is string => typeof v === "string")
        : undefined,
      channelAccountIds: Array.isArray(body.channelAccountIds)
        ? body.channelAccountIds.filter((v): v is string => typeof v === "string")
        : undefined,
    });
    if (!team) return Response.json({ error: "Tim tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, data: team });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/unique|duplicate/i.test(msg)) {
      return Response.json({ error: "Nama tim sudah dipakai" }, { status: 409 });
    }
    console.error("api/inbox/teams PATCH:", err);
    return Response.json({ error: "Gagal memperbarui tim" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();
  const { id } = await context.params;
  try {
    const ok = await deleteTeam(principal.tenantId, id);
    if (!ok) return Response.json({ error: "Tim tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/inbox/teams DELETE:", err);
    return Response.json({ error: "Gagal menghapus tim" }, { status: 500 });
  }
}
