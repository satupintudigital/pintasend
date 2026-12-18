import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { query } from "@/lib/db";
import { getPollResults } from "@/lib/polls";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  try {
    const res = await getPollResults(principal.tenantId, id);
    if (!res) return Response.json({ error: "Polling tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, data: res });
  } catch (err) {
    console.error("api/polls/[id] GET:", err);
    return Response.json({ error: "Gagal memuat rekapan polling" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Body harus JSON" }, { status: 400 });
  }

  const sets: string[] = [];
  const params: unknown[] = [id, principal.tenantId];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };

  if (typeof body.isActive === "boolean") push('"isActive"', body.isActive);
  if (typeof body.autoSendOnResolve === "boolean") push('"autoSendOnResolve"', body.autoSendOnResolve);
  if (body.autoSendDelayMin !== undefined) {
    push('"autoSendDelayMin"', Math.max(0, Math.min(10080, Math.trunc(Number(body.autoSendDelayMin) || 0))));
  }
  if (typeof body.title === "string" && body.title.trim()) push("title", body.title.trim());
  if (typeof body.question === "string" && body.question.trim()) {
    push("question", body.question.trim().slice(0, 255));
  }
  if (Array.isArray(body.options)) {
    const cleanOpts = body.options
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 100))
      .slice(0, 12);
    if (cleanOpts.length >= 2) push('"optionsJson"', JSON.stringify(cleanOpts));
  }

  if (sets.length === 0) {
    return Response.json({ error: "Tidak ada perubahan" }, { status: 400 });
  }

  try {
    await query(
      `UPDATE "PollTemplate" SET ${sets.join(", ")}, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2`,
      params,
    );
    const updated = await getPollResults(principal.tenantId, id);
    if (!updated) return Response.json({ error: "Polling tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, data: updated.template });
  } catch (err) {
    console.error("api/polls/[id] PATCH:", err);
    return Response.json({ error: "Gagal memperbarui polling" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  try {
    await query('DELETE FROM "PollTemplate" WHERE id = $1 AND "tenantId" = $2', [
      id,
      principal.tenantId,
    ]);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/polls/[id] DELETE:", err);
    return Response.json({ error: "Gagal menghapus polling" }, { status: 500 });
  }
}
