import { auth } from "@/lib/auth";
import {
  createLlmModelMapping,
  listLlmModelMappings,
  parseAllowedFeatures,
  validateAllowedFeaturesInput,
  type AiFeatureKey,
} from "@/lib/ai/modelAliases";
import {
  getProviderKeyStatus,
  isValidBaseUrl,
  isValidEnvName,
} from "@/lib/ai/providers/registry";

async function enrichModelWithKeyStatus<
  T extends { provider: string; apiKeyEnv?: string | null },
>(model: T) {
  const status = await getProviderKeyStatus({
    provider: model.provider,
    apiKeyEnv: model.apiKeyEnv ?? null,
  });
  return {
    ...model,
    allowedFeatures: parseAllowedFeatures(
      (model as { allowedFeaturesJson?: string | null }).allowedFeaturesJson,
    ),
    apiKeyConfigured: status.configured,
    apiKeyEnvName: status.envName,
  };
}

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  try {
    const rawModels = await listLlmModelMappings();
    const models = await Promise.all(rawModels.map(enrichModelWithKeyStatus));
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
    realInputCostPer1MUsd?: unknown;
    realOutputCostPer1MUsd?: unknown;
    isDefault?: unknown;
    baseUrl?: unknown;
    apiKeyEnv?: unknown;
    aiWeight?: unknown;
    allowedFeatures?: unknown;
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

  const rawBaseUrl = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
  if (rawBaseUrl && !isValidBaseUrl(rawBaseUrl)) {
    return Response.json(
      { error: "baseUrl harus menggunakan protokol https:// yang valid" },
      { status: 400 },
    );
  }

  const rawApiKeyEnv = typeof body?.apiKeyEnv === "string" ? body.apiKeyEnv.trim() : "";
  if (rawApiKeyEnv && !isValidEnvName(rawApiKeyEnv)) {
    return Response.json(
      { error: "apiKeyEnv harus berupa nama environment variable valid (contoh: OPENAI_API_KEY)" },
      { status: 400 },
    );
  }

  let allowedFeatures: AiFeatureKey[] | undefined;
  if (body?.allowedFeatures !== undefined) {
    const validated = validateAllowedFeaturesInput(body.allowedFeatures);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400 });
    }
    allowedFeatures = validated.features;
  }
  if (body?.isDefault === true && allowedFeatures && !allowedFeatures.includes("auto_reply")) {
    return Response.json(
      { error: "Model default wajib mengizinkan fitur Auto Reply WA / Livechat." },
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
      realInputCostPer1MUsd:
        typeof body?.realInputCostPer1MUsd === "number" ? body.realInputCostPer1MUsd : undefined,
      realOutputCostPer1MUsd:
        typeof body?.realOutputCostPer1MUsd === "number" ? body.realOutputCostPer1MUsd : undefined,
      isDefault: typeof body?.isDefault === "boolean" ? body.isDefault : undefined,
      baseUrl: rawBaseUrl || null,
      apiKeyEnv: rawApiKeyEnv || null,
      aiWeight: typeof body?.aiWeight === "number" ? body.aiWeight : undefined,
      allowedFeatures,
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
    const model = await enrichModelWithKeyStatus(res.data);
    return Response.json({ ok: true, model }, { status: 201 });
  } catch (err) {
    console.error("platform/llm-models POST:", err);
    return Response.json({ error: "Gagal membuat mapping model LLM" }, { status: 500 });
  }
}
