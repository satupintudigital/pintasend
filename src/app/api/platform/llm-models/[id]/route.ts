import { auth } from "@/lib/auth";
import { deleteLlmModelMapping, updateLlmModelMapping } from "@/lib/ai/modelAliases";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    realModel?: unknown;
    displayName?: unknown;
    inputCostPer1MUsd?: unknown;
    outputCostPer1MUsd?: unknown;
    isActive?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  try {
    const updated = await updateLlmModelMapping(id, {
      ...(typeof body.provider === "string" ? { provider: body.provider } : {}),
      ...(typeof body.realModel === "string" ? { realModel: body.realModel } : {}),
      ...(typeof body.displayName === "string" ? { displayName: body.displayName } : {}),
      ...(typeof body.inputCostPer1MUsd === "number"
        ? { inputCostPer1MUsd: body.inputCostPer1MUsd }
        : {}),
      ...(typeof body.outputCostPer1MUsd === "number"
        ? { outputCostPer1MUsd: body.outputCostPer1MUsd }
        : {}),
      ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
    });
    if (!updated) {
      return Response.json({ error: "Mapping model tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true, model: updated });
  } catch (err) {
    console.error("platform/llm-models PATCH:", err);
    return Response.json({ error: "Gagal memperbarui mapping model LLM" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const deleted = await deleteLlmModelMapping(id);
    if (!deleted) {
      return Response.json({ error: "Mapping model tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch (err) {
    console.error("platform/llm-models DELETE:", err);
    return Response.json({ error: "Gagal menghapus mapping model LLM" }, { status: 500 });
  }
}
