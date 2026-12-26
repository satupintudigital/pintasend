import { auth } from "@/lib/auth";
import {
  AI_FEATURES,
  listAiFeatureModelRoutes,
  upsertAiFeatureModelRoutes,
  type AiFeatureKey,
} from "@/lib/ai/modelAliases";

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  try {
    const routes = await listAiFeatureModelRoutes();
    return Response.json({ ok: true, features: AI_FEATURES, routes });
  } catch (err) {
    console.error("platform/llm-routes GET:", err);
    return Response.json({ error: "Gagal memuat routing model AI" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    routes?: Array<{
      feature?: unknown;
      modelId?: unknown;
      fallbackModelId?: unknown;
    }>;
  } | null;

  if (!body || !Array.isArray(body.routes)) {
    return Response.json({ error: "Body routes harus berupa array" }, { status: 400 });
  }

  const validRoutes: Array<{
    feature: AiFeatureKey;
    modelId: string;
    fallbackModelId?: string | null;
  }> = [];

  for (const item of body.routes) {
    const feature = typeof item?.feature === "string" ? item.feature.trim() : "";
    const modelId = typeof item?.modelId === "string" ? item.modelId.trim() : "";
    if (!AI_FEATURES.includes(feature as AiFeatureKey)) {
      return Response.json(
        { error: `Fitur AI tidak valid: '${feature}'` },
        { status: 400 },
      );
    }
    if (!modelId) {
      return Response.json(
        { error: `modelId wajib diisi untuk fitur '${feature}'` },
        { status: 400 },
      );
    }
    const fallbackModelId =
      typeof item?.fallbackModelId === "string" && item.fallbackModelId.trim()
        ? item.fallbackModelId.trim()
        : null;
    validRoutes.push({
      feature: feature as AiFeatureKey,
      modelId,
      fallbackModelId,
    });
  }

  try {
    const routes = await upsertAiFeatureModelRoutes(validRoutes);
    return Response.json({ ok: true, features: AI_FEATURES, routes });
  } catch (err) {
    console.error("platform/llm-routes PUT:", err);
    return Response.json({ error: "Gagal menyimpan routing model AI" }, { status: 500 });
  }
}
