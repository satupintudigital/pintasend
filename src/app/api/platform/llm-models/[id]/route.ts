import { auth } from "@/lib/auth";
import {
  deleteLlmModelMapping,
  listLlmModelMappings,
  modelSupportsFeature,
  parseAllowedFeatures,
  updateLlmModelMapping,
  validateAllowedFeaturesInput,
  type AiFeatureKey,
} from "@/lib/ai/modelAliases";
import {
  getProviderKeyStatus,
  isValidBaseUrl,
  isValidEnvName,
} from "@/lib/ai/providers/registry";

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
    realInputCostPer1MUsd?: unknown;
    realOutputCostPer1MUsd?: unknown;
    isDefault?: unknown;
    baseUrl?: unknown;
    apiKeyEnv?: unknown;
    aiWeight?: unknown;
    allowedFeatures?: unknown;
    isActive?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  let baseUrlPatch: string | null | undefined;
  if (body.baseUrl === null) {
    baseUrlPatch = null;
  } else if (typeof body.baseUrl === "string") {
    const trimmed = body.baseUrl.trim();
    if (!trimmed) {
      baseUrlPatch = null;
    } else if (!isValidBaseUrl(trimmed)) {
      return Response.json(
        { error: "baseUrl harus menggunakan protokol https:// yang valid" },
        { status: 400 },
      );
    } else {
      baseUrlPatch = trimmed;
    }
  }

  let apiKeyEnvPatch: string | null | undefined;
  if (body.apiKeyEnv === null) {
    apiKeyEnvPatch = null;
  } else if (typeof body.apiKeyEnv === "string") {
    const trimmed = body.apiKeyEnv.trim();
    if (!trimmed) {
      apiKeyEnvPatch = null;
    } else if (!isValidEnvName(trimmed)) {
      return Response.json(
        { error: "apiKeyEnv harus berupa nama environment variable valid (contoh: OPENAI_API_KEY)" },
        { status: 400 },
      );
    } else {
      apiKeyEnvPatch = trimmed;
    }
  }

  let allowedFeaturesPatch: AiFeatureKey[] | undefined;
  if (body.allowedFeatures !== undefined) {
    const validated = validateAllowedFeaturesInput(body.allowedFeatures);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400 });
    }
    allowedFeaturesPatch = validated.features;
  }

  try {
    if (allowedFeaturesPatch !== undefined || body.isDefault === true) {
      const all = await listLlmModelMappings();
      const current = all.find((m) => m.id === id);
      if (current) {
        const nextIsDefault = typeof body.isDefault === "boolean" ? body.isDefault : current.isDefault;
        const nextAllowsAutoReply =
          allowedFeaturesPatch !== undefined
            ? allowedFeaturesPatch.includes("auto_reply")
            : modelSupportsFeature(current, "auto_reply");
        if (nextIsDefault && !nextAllowsAutoReply) {
          return Response.json(
            { error: "Model default wajib mengizinkan fitur Auto Reply WA / Livechat." },
            { status: 400 },
          );
        }
      }
    }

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
      ...(typeof body.realInputCostPer1MUsd === "number"
        ? { realInputCostPer1MUsd: body.realInputCostPer1MUsd }
        : {}),
      ...(typeof body.realOutputCostPer1MUsd === "number"
        ? { realOutputCostPer1MUsd: body.realOutputCostPer1MUsd }
        : {}),
      ...(typeof body.isDefault === "boolean" ? { isDefault: body.isDefault } : {}),
      ...(baseUrlPatch !== undefined ? { baseUrl: baseUrlPatch } : {}),
      ...(apiKeyEnvPatch !== undefined ? { apiKeyEnv: apiKeyEnvPatch } : {}),
      ...(typeof body.aiWeight === "number" ? { aiWeight: body.aiWeight } : {}),
      ...(allowedFeaturesPatch !== undefined ? { allowedFeatures: allowedFeaturesPatch } : {}),
      ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
    });
    if (!updated) {
      return Response.json({ error: "Mapping model tidak ditemukan" }, { status: 404 });
    }
    const status = await getProviderKeyStatus({
      provider: updated.provider,
      apiKeyEnv: updated.apiKeyEnv ?? null,
    });
    return Response.json({
      ok: true,
      model: {
        ...updated,
        allowedFeatures: parseAllowedFeatures(updated.allowedFeaturesJson),
        apiKeyConfigured: status.configured,
        apiKeyEnvName: status.envName,
      },
    });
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
