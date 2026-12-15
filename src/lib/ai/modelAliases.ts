import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export interface LlmModelMapping {
  id: string;
  provider: string;
  realModel: string;
  displayName: string;
  inputCostPer1MUsd: number;
  outputCostPer1MUsd: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_FALLBACK_DISPLAY = "Basic LLM";

export async function listLlmModelMappings(): Promise<LlmModelMapping[]> {
  try {
    return await query<LlmModelMapping>(
      'SELECT id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt" ' +
        'FROM "LlmModelMapping" ORDER BY "createdAt" ASC',
    );
  } catch {
    return [];
  }
}

export async function createLlmModelMapping(input: {
  provider: string;
  realModel: string;
  displayName: string;
  inputCostPer1MUsd?: number;
  outputCostPer1MUsd?: number;
  isActive?: boolean;
}): Promise<{ ok: true; data: LlmModelMapping } | { ok: false; conflict: boolean }> {
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM "LlmModelMapping" WHERE LOWER("realModel") = LOWER($1) LIMIT 1',
    [input.realModel.trim()],
  );
  if (existing) return { ok: false, conflict: true };

  const row = await queryOne<LlmModelMapping>(
    'INSERT INTO "LlmModelMapping" (id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW()) " +
      'RETURNING id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt"',
    [
      uuidv7(),
      input.provider.trim(),
      input.realModel.trim(),
      input.displayName.trim(),
      Number(input.inputCostPer1MUsd ?? 0.075),
      Number(input.outputCostPer1MUsd ?? 0.3),
      input.isActive ?? true,
    ],
  );
  if (!row) return { ok: false, conflict: false };
  return { ok: true, data: row };
}

export async function updateLlmModelMapping(
  id: string,
  patch: Partial<{
    provider: string;
    realModel: string;
    displayName: string;
    inputCostPer1MUsd: number;
    outputCostPer1MUsd: number;
    isActive: boolean;
  }>,
): Promise<LlmModelMapping | null> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  if (typeof patch.provider === "string" && patch.provider.trim()) {
    params.push(patch.provider.trim());
    sets.push(`provider = $${params.length}`);
  }
  if (typeof patch.realModel === "string" && patch.realModel.trim()) {
    params.push(patch.realModel.trim());
    sets.push(`"realModel" = $${params.length}`);
  }
  if (typeof patch.displayName === "string" && patch.displayName.trim()) {
    params.push(patch.displayName.trim());
    sets.push(`"displayName" = $${params.length}`);
  }
  if (typeof patch.inputCostPer1MUsd === "number" && Number.isFinite(patch.inputCostPer1MUsd)) {
    params.push(Math.max(0, patch.inputCostPer1MUsd));
    sets.push(`"inputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.outputCostPer1MUsd === "number" && Number.isFinite(patch.outputCostPer1MUsd)) {
    params.push(Math.max(0, patch.outputCostPer1MUsd));
    sets.push(`"outputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.isActive === "boolean") {
    params.push(patch.isActive);
    sets.push(`"isActive" = $${params.length}`);
  }
  if (sets.length === 0) return null;
  sets.push('"updatedAt" = NOW()');

  return (
    (await queryOne<LlmModelMapping>(
      `UPDATE "LlmModelMapping" SET ${sets.join(", ")} WHERE id = $1 ` +
        'RETURNING id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt"',
      params,
    )) ?? null
  );
}

export async function deleteLlmModelMapping(id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "LlmModelMapping" WHERE id = $1 RETURNING id',
    [id],
  );
  return Boolean(row);
}

/**
 * Mengubah nama model/provider asli menjadi nama alias yang aman untuk tenant.
 * Jangan pernah membocorkan nama vendor/model asli ke tenant jika belum di-mapping.
 */
export function resolveMaskedModel(
  realModel: string,
  mappings: LlmModelMapping[],
): { displayName: string; inputCostPer1MUsd?: number; outputCostPer1MUsd?: number } {
  const normalized = (realModel || "").trim().toLowerCase();
  const found = mappings.find(
    (m) => m.isActive && m.realModel.trim().toLowerCase() === normalized,
  );
  if (found) {
    return {
      displayName: found.displayName,
      inputCostPer1MUsd: found.inputCostPer1MUsd,
      outputCostPer1MUsd: found.outputCostPer1MUsd,
    };
  }
  return { displayName: DEFAULT_FALLBACK_DISPLAY };
}

/**
 * Menyensor nama provider/model jika muncul di pesan error untuk tampilan tenant.
 */
export function sanitizeAiErrorForTenant(errorMessage: string | null): string | null {
  if (!errorMessage) return null;
  return errorMessage
    .replace(/Gemini API error\s*\((\d+)\)/gi, "Layanan AI error ($1)")
    .replace(/gemini-[a-z0-9.-]+/gi, "LLM")
    .replace(/\b(gemini|openai|anthropic|claude|deepseek|groq|gpt-[a-z0-9.-]+)\b/gi, "AI");
}
