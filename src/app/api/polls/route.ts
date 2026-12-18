import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { createPollTemplate, listPollTemplates } from "@/lib/polls";

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const onlyActive = url.searchParams.get("active") === "1";

  try {
    const items = await listPollTemplates(principal.tenantId, onlyActive);
    return Response.json({ ok: true, data: items });
  } catch (err) {
    console.error("api/polls GET:", err);
    return Response.json({ error: "Gagal memuat daftar polling" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const body = (await req.json().catch(() => null)) as {
    title?: unknown;
    question?: unknown;
    options?: unknown;
    allowMultipleAnswers?: unknown;
    autoSendOnResolve?: unknown;
    autoSendDelayMin?: unknown;
    scheduledAt?: unknown;
    scheduleTargetGroupId?: unknown;
    scheduleDeviceId?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const options = Array.isArray(body.options)
    ? body.options.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
    : [];

  if (!title || !question || options.length < 2 || options.length > 12) {
    return Response.json(
      { error: "Judul, pertanyaan, dan 2–12 opsi polling wajib diisi" },
      { status: 400 },
    );
  }

  try {
    const created = await createPollTemplate({
      tenantId: principal.tenantId,
      title,
      question,
      options,
      allowMultipleAnswers: Boolean(body.allowMultipleAnswers),
      autoSendOnResolve: Boolean(body.autoSendOnResolve),
      autoSendDelayMin: Number(body.autoSendDelayMin ?? 0) || 0,
      scheduledAt: typeof body.scheduledAt === "string" ? body.scheduledAt : null,
      scheduleTargetGroupId:
        typeof body.scheduleTargetGroupId === "string" ? body.scheduleTargetGroupId : null,
      scheduleDeviceId:
        typeof body.scheduleDeviceId === "string" ? body.scheduleDeviceId : null,
      createdByUserId: principal.id,
    });
    return Response.json({ ok: true, data: created }, { status: 201 });
  } catch (err) {
    console.error("api/polls POST:", err);
    return Response.json({ error: "Gagal membuat template polling" }, { status: 500 });
  }
}
