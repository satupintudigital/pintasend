import { auth } from "@/lib/auth";
import { createLlmModelMapping, listLlmModelMappings } from "@/lib/ai/modelAliases";

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  try {
    const models = await listLlmModelMappings();
    return Response.json({ ok: true, models });
  } catch (err) {
    console.error("platform/llm-models GET:", err);
    return Response.json({ error: "Gagal memuat mapping model LLM" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    realModel?: unknown;
    displayName?: unknown;
    inputCostPer1MUsd?: unknown;
    outputCostPer1MUsd?: unknown;
    isActive?: unknown;
  } | null;

  const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
  const realModel = typeof body?.realModel === "string" ? body.realModel.trim() : "";
  const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";
  if (!provider || !realModel || !displayName) {
    return Response.json(
      { error: "provider, realModel, dan displayName wajib diisi" },
      { status: 400 },
    );
  }

  try {
    const res = await createLlmModelMapping({
      provider,
      realModel,
      displayName,
      inputCostPer1MUsd:
        typeof body?.inputCostPer1MUsd === "number" ? body.inputCostPer1MUsd : undefined,
      outputCostPer1MUsd:
        typeof body?.outputCostPer1MUsd === "number" ? body.outputCostPer1MUsd : undefined,
      isActive: typeof body?.isActive === "boolean" ? body.isActive : true,
    });
    if (!res.ok) {
      if (res.conflict) {
        return Response.json(
          { error: `Model '${realModel}' sudah terdaftar` },
          { status: 409 },
        );
      }
      return Response.json({ error: "Gagal menyimpan mapping model" }, { status: 500 });
    }
    return Response.json({ ok: true, model: res.data }, { status: 201 });
  } catch (err) {
    console.error("platform/llm-models POST:", err);
    return Response.json({ error: "Gagal membuat mapping model LLM" }, { status: 500 });
  }
}
