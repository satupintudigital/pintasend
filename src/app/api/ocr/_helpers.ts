import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden, type Principal, type Role } from "@/lib/abac";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import {
  type OcrTenantConfigPatch,
  type OcrTenantConfigRecord,
} from "@/lib/ocr/config";

const OCR_MUTATION_ROLES = new Set<Role>(["owner", "tenant_admin", "platform_admin"]);
const ONE_HOUR_SECONDS = 3600;
const ONE_HOUR_MS = ONE_HOUR_SECONDS * 1000;

export function canManageOcrConfig(role: Role): boolean {
  return OCR_MUTATION_ROLES.has(role);
}

export async function requireOcrMutationPrincipal(): Promise<
  { ok: true; principal: Principal } | { ok: false; response: Response }
> {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult;
  if (!canManageOcrConfig(authResult.principal.role)) {
    return {
      ok: false,
      response: forbidden(
        "Hanya Admin Tenant atau Owner yang dapat mengubah konfigurasi OCR.",
      ),
    };
  }
  return authResult;
}

export function stripOcrAnchorEmbedding(
  cfg: OcrTenantConfigRecord,
): Omit<OcrTenantConfigRecord, "anchorEmbedding"> {
  const { anchorEmbedding: _omit, ...rest } = cfg;
  void _omit;
  return rest;
}

export function mergeOcrConfigPatch(
  base: OcrTenantConfigRecord,
  patch: OcrTenantConfigPatch,
): { ok: true; config: OcrTenantConfigRecord } | { ok: false; error: string } {
  const nextFields = patch.fields ?? base.fields;
  let nextRefKey =
    patch.referenceFieldKey !== undefined ? patch.referenceFieldKey : base.referenceFieldKey;

  if (nextRefKey !== null && !nextFields.some((f) => f.key === nextRefKey)) {
    if (patch.referenceFieldKey !== undefined) {
      return {
        ok: false,
        error: `referenceFieldKey "${nextRefKey}" tidak ditemukan dalam daftar fields.`,
      };
    }
    nextRefKey = null;
  }

  return {
    ok: true,
    config: {
      ...base,
      isActive: patch.isActive ?? base.isActive,
      businessPreset: patch.businessPreset ?? base.businessPreset,
      businessName: patch.businessName ?? base.businessName,
      purpose: patch.purpose ?? base.purpose,
      systemPrompt: patch.systemPrompt ?? base.systemPrompt,
      fields: nextFields,
      escalationRules: {
        escalateOnMissingRequired:
          patch.escalationRules?.escalateOnMissingRequired ??
          base.escalationRules.escalateOnMissingRequired,
        escalateOnLowConfidence:
          patch.escalationRules?.escalateOnLowConfidence ??
          base.escalationRules.escalateOnLowConfidence,
        minConfidence:
          patch.escalationRules?.minConfidence ?? base.escalationRules.minConfidence,
        escalateOnNoteKeywords:
          patch.escalationRules?.escalateOnNoteKeywords ??
          base.escalationRules.escalateOnNoteKeywords,
        numericCheck:
          patch.escalationRules?.numericCheck !== undefined
            ? patch.escalationRules.numericCheck
            : (base.escalationRules.numericCheck ?? null),
      },
      replyTemplates: {
        valid: patch.replyTemplates?.valid ?? base.replyTemplates.valid,
        needsReview: patch.replyTemplates?.needsReview ?? base.replyTemplates.needsReview,
        duplicate: patch.replyTemplates?.duplicate ?? base.replyTemplates.duplicate,
        nonDocument: patch.replyTemplates?.nonDocument ?? base.replyTemplates.nonDocument,
        failed: patch.replyTemplates?.failed ?? base.replyTemplates.failed,
      },
      replyMode: patch.replyMode ?? base.replyMode,
      referenceFieldKey: nextRefKey,
      minDocSimilarity: patch.minDocSimilarity ?? base.minDocSimilarity,
      dupEmbeddingThreshold: patch.dupEmbeddingThreshold ?? base.dupEmbeddingThreshold,
    },
  };
}

export async function checkOcrHourlyRateLimit(
  scope: "generate-prompt" | "test",
  tenantId: string,
  limit: number,
): Promise<{ allowed: true } | { allowed: false; response: Response }> {
  const now = Date.now();
  const hourBucket = Math.floor(now / ONE_HOUR_MS);
  const key = `ocr:rl:${scope}:${tenantId}:${hourBucket}`;

  const raw = await kvGetRaw(key);
  const parsed = raw ? Number(raw) : 0;
  const count = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;

  if (count >= limit) {
    const nextBucketMs = (hourBucket + 1) * ONE_HOUR_MS;
    const retryAfterSec = Math.max(1, Math.ceil((nextBucketMs - now) / 1000));
    return {
      allowed: false,
      response: Response.json(
        { error: "Batas permintaan per jam tercapai. Coba lagi nanti." },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSec) },
        },
      ),
    };
  }

  await kvPutRaw(key, String(count + 1), ONE_HOUR_SECONDS);
  return { allowed: true };
}
