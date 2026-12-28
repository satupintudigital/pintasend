import { sanitizeTextForAi } from "@/lib/ai/inputGuard";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryOne } from "@/lib/db";
import {
  bufferToFloatArray,
  embedGeminiContent,
  floatArrayToBuffer,
} from "@/lib/ocr/geminiVision";
import {
  OCR_BUSINESS_PRESETS,
  OCR_FIELD_TYPES,
  OCR_REPLY_MODES,
  getOcrPreset,
  type OcrBusinessPreset,
  type OcrEscalationRules,
  type OcrFieldDef,
  type OcrFieldType,
  type OcrReplyMode,
  type OcrReplyTemplates,
} from "@/lib/ocr/presets";

export const OCR_CONFIG_CACHE_TTL_S = 60;
export const OCR_WIZARD_TOTAL_STEPS = 5;

const OCR_FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_OCR_FIELDS = 15;
const MAX_ENUM_OPTIONS = 12;
const MAX_ESCALATION_KEYWORDS = 20;
const MAX_SYSTEM_PROMPT_CHARS = 2500;
const MAX_PURPOSE_CHARS = 500;
const MAX_BUSINESS_NAME_CHARS = 200;
const MAX_TEMPLATE_CHARS = 1500;

const DEFAULT_MIN_DOC_SIMILARITY = 0.35;
const DEFAULT_DUP_EMBEDDING_THRESHOLD = 0.995;
const DEFAULT_MIN_CONFIDENCE = 0.8;

const MIN_DOC_SIM_BOUNDS: readonly [number, number] = [0.1, 0.95];
const DUP_EMB_BOUNDS: readonly [number, number] = [0.85, 0.9999];
const MIN_CONFIDENCE_BOUNDS: readonly [number, number] = [0.1, 0.99];

export interface OcrTenantConfigRecord {
  tenantId: string;
  isActive: boolean;
  businessPreset: OcrBusinessPreset;
  businessName: string;
  purpose: string;
  systemPrompt: string;
  fields: OcrFieldDef[];
  escalationRules: OcrEscalationRules;
  replyTemplates: OcrReplyTemplates;
  replyMode: OcrReplyMode;
  referenceFieldKey: string | null;
  minDocSimilarity: number;
  dupEmbeddingThreshold: number;
  anchorEmbedding: Float32Array | null;
  wizardStep: number;
  wizardCompletedAt: string | null;
  wizardDismissedAt: string | null;
  updatedAt: string | null;
}

export interface OcrTenantConfigPatch {
  isActive?: boolean;
  businessPreset?: OcrBusinessPreset;
  businessName?: string;
  purpose?: string;
  systemPrompt?: string;
  fields?: OcrFieldDef[];
  escalationRules?: Partial<OcrEscalationRules>;
  replyTemplates?: Partial<OcrReplyTemplates>;
  replyMode?: OcrReplyMode;
  referenceFieldKey?: string | null;
  minDocSimilarity?: number;
  dupEmbeddingThreshold?: number;
  wizardStep?: number;
  wizardCompleted?: boolean;
  wizardDismissed?: boolean;
}

type TimestampValue = string | Date | null | undefined;

interface DbOcrConfigRow {
  tenantId: string;
  isActive: boolean;
  businessPreset: string;
  businessName: string;
  purpose: string;
  systemPrompt: string;
  fieldsJson: string;
  escalationRulesJson: string;
  replyTemplatesJson: string;
  replyMode: string;
  referenceFieldKey: string | null;
  minDocSimilarity: number | string;
  dupEmbeddingThreshold: number | string;
  anchorEmbedding?: unknown;
  wizardStep: number | string;
  wizardCompletedAt: TimestampValue;
  wizardDismissedAt: TimestampValue;
  updatedAt: TimestampValue;
}

function ocrConfigCacheKey(tenantId: string): string {
  return `ocr:cfg:${tenantId}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function normalizeTimestamp(value: TimestampValue): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function cloneFields(fields: OcrFieldDef[]): OcrFieldDef[] {
  return fields.map((f) => ({
    ...f,
    ...(f.options ? { options: [...f.options] } : {}),
  }));
}

function cloneEscalationRules(rules: OcrEscalationRules): OcrEscalationRules {
  return {
    escalateOnMissingRequired: rules.escalateOnMissingRequired,
    escalateOnLowConfidence: rules.escalateOnLowConfidence,
    minConfidence: rules.minConfidence,
    escalateOnNoteKeywords: [...rules.escalateOnNoteKeywords],
    numericCheck: rules.numericCheck ? { ...rules.numericCheck } : null,
  };
}

function normalizePreset(value: unknown): OcrBusinessPreset {
  if (typeof value === "string" && (OCR_BUSINESS_PRESETS as readonly string[]).includes(value)) {
    return value as OcrBusinessPreset;
  }
  return "dokumen_umum";
}

function normalizeReplyMode(value: unknown): OcrReplyMode {
  if (typeof value === "string" && (OCR_REPLY_MODES as readonly string[]).includes(value)) {
    return value as OcrReplyMode;
  }
  return "hybrid";
}

function decodeEmbeddingBytes(raw: unknown): Float32Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) {
    return raw.byteLength >= 4 ? bufferToFloatArray(raw) : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("\\x") || trimmed.startsWith("0x")) {
      const hex = trimmed.slice(2);
      if (hex.length >= 8 && hex.length % 2 === 0) {
        const buf = Buffer.from(hex, "hex");
        return buf.byteLength >= 4 ? bufferToFloatArray(buf) : null;
      }
    }
  }
  return null;
}

/** Validasi langkah wizard OCR (1..5). Mengembalikan null jika tidak valid. */
export function parseOcrWizardStep(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > OCR_WIZARD_TOTAL_STEPS) return null;
  return value;
}

/** Mengembalikan konfigurasi OCR default berbasis preset `dokumen_umum`. */
export function getDefaultOcrTenantConfig(tenantId: string): OcrTenantConfigRecord {
  const preset = getOcrPreset("dokumen_umum");
  return {
    tenantId,
    isActive: false,
    businessPreset: "dokumen_umum",
    businessName: "",
    purpose: preset.purpose,
    systemPrompt: preset.systemPrompt,
    fields: cloneFields(preset.fields),
    escalationRules: cloneEscalationRules(preset.escalationRules),
    replyTemplates: { ...preset.replyTemplates },
    replyMode: "hybrid",
    referenceFieldKey: preset.referenceFieldKey,
    minDocSimilarity: DEFAULT_MIN_DOC_SIMILARITY,
    dupEmbeddingThreshold: DEFAULT_DUP_EMBEDDING_THRESHOLD,
    anchorEmbedding: null,
    wizardStep: 1,
    wizardCompletedAt: null,
    wizardDismissedAt: null,
    updatedAt: null,
  };
}

function validateFieldsList(
  raw: unknown,
): { ok: true; value: OcrFieldDef[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "fields harus berupa array." };
  }
  if (raw.length > MAX_OCR_FIELDS) {
    return { ok: false, error: `Maksimal ${MAX_OCR_FIELDS} field ekstraksi.` };
  }

  const seenKeys = new Set<string>();
  const normalized: OcrFieldDef[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `Field ke-${i + 1} harus berupa objek.` };
    }

    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!OCR_FIELD_KEY_REGEX.test(key)) {
      return {
        ok: false,
        error: `Key field "${key || `#${i + 1}`}" tidak valid (harus huruf kecil, angka, atau underscore, awalan huruf, maks 40 karakter).`,
      };
    }
    if (seenKeys.has(key)) {
      return { ok: false, error: `Key field "${key}" duplikat.` };
    }
    seenKeys.add(key);

    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (!label || label.length > 100) {
      return { ok: false, error: `Label field "${key}" wajib diisi (maks 100 karakter).` };
    }

    const type = item.type;
    if (typeof type !== "string" || !(OCR_FIELD_TYPES as readonly string[]).includes(type)) {
      return { ok: false, error: `Tipe field "${key}" tidak valid.` };
    }

    if (item.required !== undefined && typeof item.required !== "boolean") {
      return { ok: false, error: `Properti required field "${key}" harus boolean.` };
    }
    if (item.description !== undefined && typeof item.description !== "string") {
      return { ok: false, error: `Deskripsi field "${key}" harus berupa string.` };
    }
    const description = (item.description ?? "").trim().slice(0, 300);

    const fieldDef: OcrFieldDef = {
      key,
      label,
      type: type as OcrFieldType,
      required: Boolean(item.required),
      description,
    };

    if (type === "enum") {
      if (!Array.isArray(item.options) || item.options.length === 0) {
        return { ok: false, error: `Field enum "${key}" wajib memiliki minimal 1 opsi.` };
      }
      if (item.options.length > MAX_ENUM_OPTIONS) {
        return {
          ok: false,
          error: `Field enum "${key}" maksimal memiliki ${MAX_ENUM_OPTIONS} opsi.`,
        };
      }
      const cleanOptions: string[] = [];
      for (const opt of item.options) {
        if (typeof opt !== "string" || !opt.trim()) {
          return { ok: false, error: `Semua opsi field enum "${key}" harus teks non-kosong.` };
        }
        cleanOptions.push(opt.trim());
      }
      fieldDef.options = cleanOptions;
    }

    normalized.push(fieldDef);
  }

  return { ok: true, value: normalized };
}

function validateEscalationRulesPatch(
  raw: unknown,
  fieldKeys?: Set<string>,
): { ok: true; value: Partial<OcrEscalationRules> } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "escalationRules harus berupa objek." };
  }

  const out: Partial<OcrEscalationRules> = {};

  if (raw.escalateOnMissingRequired !== undefined) {
    if (typeof raw.escalateOnMissingRequired !== "boolean") {
      return { ok: false, error: "escalateOnMissingRequired harus boolean." };
    }
    out.escalateOnMissingRequired = raw.escalateOnMissingRequired;
  }

  if (raw.escalateOnLowConfidence !== undefined) {
    if (typeof raw.escalateOnLowConfidence !== "boolean") {
      return { ok: false, error: "escalateOnLowConfidence harus boolean." };
    }
    out.escalateOnLowConfidence = raw.escalateOnLowConfidence;
  }

  if (raw.minConfidence !== undefined) {
    if (!isFiniteInRange(raw.minConfidence, MIN_CONFIDENCE_BOUNDS[0], MIN_CONFIDENCE_BOUNDS[1])) {
      return {
        ok: false,
        error: `minConfidence harus berada di rentang ${MIN_CONFIDENCE_BOUNDS[0]}..${MIN_CONFIDENCE_BOUNDS[1]}.`,
      };
    }
    out.minConfidence = raw.minConfidence;
  }

  if (raw.escalateOnNoteKeywords !== undefined) {
    if (!Array.isArray(raw.escalateOnNoteKeywords)) {
      return { ok: false, error: "escalateOnNoteKeywords harus berupa array." };
    }
    if (raw.escalateOnNoteKeywords.length > MAX_ESCALATION_KEYWORDS) {
      return {
        ok: false,
        error: `escalateOnNoteKeywords maksimal ${MAX_ESCALATION_KEYWORDS} kata kunci.`,
      };
    }
    const keywords: string[] = [];
    for (const kw of raw.escalateOnNoteKeywords) {
      if (typeof kw !== "string") {
        return { ok: false, error: "Setiap item escalateOnNoteKeywords harus string." };
      }
      const trimmed = kw.trim();
      if (trimmed) keywords.push(trimmed);
    }
    out.escalateOnNoteKeywords = keywords;
  }

  if (raw.numericCheck !== undefined) {
    if (raw.numericCheck === null) {
      out.numericCheck = null;
    } else if (!isPlainObject(raw.numericCheck)) {
      return { ok: false, error: "numericCheck harus berupa objek atau null." };
    } else {
      const ncField =
        typeof raw.numericCheck.field === "string" ? raw.numericCheck.field.trim() : "";
      if (!OCR_FIELD_KEY_REGEX.test(ncField)) {
        return { ok: false, error: "numericCheck.field tidak valid." };
      }
      if (fieldKeys && !fieldKeys.has(ncField)) {
        return { ok: false, error: `numericCheck.field "${ncField}" tidak ada di daftar field.` };
      }
      const minVal = raw.numericCheck.expectedMin;
      const maxVal = raw.numericCheck.expectedMax;
      if (minVal !== undefined && minVal !== null && (typeof minVal !== "number" || !Number.isFinite(minVal))) {
        return { ok: false, error: "numericCheck.expectedMin harus angka valid atau null." };
      }
      if (maxVal !== undefined && maxVal !== null && (typeof maxVal !== "number" || !Number.isFinite(maxVal))) {
        return { ok: false, error: "numericCheck.expectedMax harus angka valid atau null." };
      }
      if (typeof minVal === "number" && typeof maxVal === "number" && minVal > maxVal) {
        return { ok: false, error: "numericCheck.expectedMin tidak boleh melebihi expectedMax." };
      }
      out.numericCheck = {
        field: ncField,
        expectedMin: minVal ?? null,
        expectedMax: maxVal ?? null,
      };
    }
  }

  return { ok: true, value: out };
}

function validateReplyTemplatesPatch(
  raw: unknown,
): { ok: true; value: Partial<OcrReplyTemplates> } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "replyTemplates harus berupa objek." };
  }
  const keys: Array<keyof OcrReplyTemplates> = [
    "valid",
    "needsReview",
    "duplicate",
    "nonDocument",
    "failed",
  ];
  const out: Partial<OcrReplyTemplates> = {};
  for (const k of keys) {
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== "string") {
        return { ok: false, error: `replyTemplates.${k} harus berupa string.` };
      }
      if (raw[k].length > MAX_TEMPLATE_CHARS) {
        return {
          ok: false,
          error: `replyTemplates.${k} maksimal ${MAX_TEMPLATE_CHARS} karakter.`,
        };
      }
      out[k] = raw[k].trim();
    }
  }
  return { ok: true, value: out };
}

/** Validasi ketat payload pembaruan OcrTenantConfig. */
export function validateOcrConfigPatch(
  patch: unknown,
): { ok: true; value: OcrTenantConfigPatch } | { ok: false; error: string } {
  if (!isPlainObject(patch)) {
    return { ok: false, error: "Payload konfigurasi OCR harus berupa objek JSON." };
  }

  const out: OcrTenantConfigPatch = {};

  if (patch.isActive !== undefined) {
    if (typeof patch.isActive !== "boolean") {
      return { ok: false, error: "isActive harus boolean." };
    }
    out.isActive = patch.isActive;
  }

  if (patch.businessPreset !== undefined) {
    if (
      typeof patch.businessPreset !== "string" ||
      !(OCR_BUSINESS_PRESETS as readonly string[]).includes(patch.businessPreset)
    ) {
      return { ok: false, error: "businessPreset tidak valid." };
    }
    out.businessPreset = patch.businessPreset as OcrBusinessPreset;
  }

  if (patch.businessName !== undefined) {
    if (typeof patch.businessName !== "string") {
      return { ok: false, error: "businessName harus string." };
    }
    const trimmed = patch.businessName.trim();
    if (trimmed.length > MAX_BUSINESS_NAME_CHARS) {
      return { ok: false, error: `businessName maksimal ${MAX_BUSINESS_NAME_CHARS} karakter.` };
    }
    out.businessName = trimmed;
  }

  if (patch.purpose !== undefined) {
    if (typeof patch.purpose !== "string") {
      return { ok: false, error: "purpose harus string." };
    }
    const trimmed = patch.purpose.trim();
    if (trimmed.length > MAX_PURPOSE_CHARS) {
      return { ok: false, error: `purpose maksimal ${MAX_PURPOSE_CHARS} karakter.` };
    }
    out.purpose = trimmed;
  }

  if (patch.systemPrompt !== undefined) {
    if (typeof patch.systemPrompt !== "string") {
      return { ok: false, error: "systemPrompt harus string." };
    }
    const trimmed = patch.systemPrompt.trim();
    if (trimmed.length > MAX_SYSTEM_PROMPT_CHARS) {
      return { ok: false, error: `systemPrompt maksimal ${MAX_SYSTEM_PROMPT_CHARS} karakter.` };
    }
    out.systemPrompt = trimmed;
  }

  let validatedFieldKeys: Set<string> | undefined;
  if (patch.fields !== undefined) {
    const fieldsRes = validateFieldsList(patch.fields);
    if (!fieldsRes.ok) return fieldsRes;
    out.fields = fieldsRes.value;
    validatedFieldKeys = new Set(fieldsRes.value.map((f) => f.key));
  }

  if (patch.referenceFieldKey !== undefined) {
    if (patch.referenceFieldKey === null || patch.referenceFieldKey === "") {
      out.referenceFieldKey = null;
    } else if (typeof patch.referenceFieldKey !== "string") {
      return { ok: false, error: "referenceFieldKey harus string atau null." };
    } else {
      const refKey = patch.referenceFieldKey.trim();
      if (!OCR_FIELD_KEY_REGEX.test(refKey)) {
        return { ok: false, error: "referenceFieldKey tidak sesuai format key field." };
      }
      if (validatedFieldKeys && !validatedFieldKeys.has(refKey)) {
        return {
          ok: false,
          error: `referenceFieldKey "${refKey}" tidak ditemukan dalam daftar fields.`,
        };
      }
      out.referenceFieldKey = refKey;
    }
  }

  if (patch.escalationRules !== undefined) {
    const rulesRes = validateEscalationRulesPatch(patch.escalationRules, validatedFieldKeys);
    if (!rulesRes.ok) return rulesRes;
    out.escalationRules = rulesRes.value;
  }

  if (patch.replyTemplates !== undefined) {
    const tplRes = validateReplyTemplatesPatch(patch.replyTemplates);
    if (!tplRes.ok) return tplRes;
    out.replyTemplates = tplRes.value;
  }

  if (patch.replyMode !== undefined) {
    if (
      typeof patch.replyMode !== "string" ||
      !(OCR_REPLY_MODES as readonly string[]).includes(patch.replyMode)
    ) {
      return { ok: false, error: "replyMode tidak valid." };
    }
    out.replyMode = patch.replyMode as OcrReplyMode;
  }

  if (patch.minDocSimilarity !== undefined) {
    if (!isFiniteInRange(patch.minDocSimilarity, MIN_DOC_SIM_BOUNDS[0], MIN_DOC_SIM_BOUNDS[1])) {
      return {
        ok: false,
        error: `minDocSimilarity harus di rentang ${MIN_DOC_SIM_BOUNDS[0]}..${MIN_DOC_SIM_BOUNDS[1]}.`,
      };
    }
    out.minDocSimilarity = patch.minDocSimilarity;
  }

  if (patch.dupEmbeddingThreshold !== undefined) {
    if (!isFiniteInRange(patch.dupEmbeddingThreshold, DUP_EMB_BOUNDS[0], DUP_EMB_BOUNDS[1])) {
      return {
        ok: false,
        error: `dupEmbeddingThreshold harus di rentang ${DUP_EMB_BOUNDS[0]}..${DUP_EMB_BOUNDS[1]}.`,
      };
    }
    out.dupEmbeddingThreshold = patch.dupEmbeddingThreshold;
  }

  if (patch.wizardStep !== undefined) {
    const step = parseOcrWizardStep(patch.wizardStep);
    if (step === null) {
      return { ok: false, error: `wizardStep harus bilangan bulat 1..${OCR_WIZARD_TOTAL_STEPS}.` };
    }
    out.wizardStep = step;
  }

  if (patch.wizardCompleted !== undefined) {
    if (typeof patch.wizardCompleted !== "boolean") {
      return { ok: false, error: "wizardCompleted harus boolean." };
    }
    out.wizardCompleted = patch.wizardCompleted;
  }

  if (patch.wizardDismissed !== undefined) {
    if (typeof patch.wizardDismissed !== "boolean") {
      return { ok: false, error: "wizardDismissed harus boolean." };
    }
    out.wizardDismissed = patch.wizardDismissed;
  }

  return { ok: true, value: out };
}

function parseFieldsFromJson(raw: string | null | undefined, fallback: OcrFieldDef[]): OcrFieldDef[] {
  if (!raw) return cloneFields(fallback);
  try {
    const parsed = JSON.parse(raw);
    const res = validateFieldsList(parsed);
    if (res.ok) return res.value;
  } catch {}
  return cloneFields(fallback);
}

function parseEscalationRulesFromJson(
  raw: string | null | undefined,
  fallback: OcrEscalationRules,
): OcrEscalationRules {
  const base = cloneEscalationRules(fallback);
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw);
    const res = validateEscalationRulesPatch(parsed);
    if (res.ok) {
      return {
        ...base,
        ...res.value,
        escalateOnNoteKeywords: res.value.escalateOnNoteKeywords ?? base.escalateOnNoteKeywords,
        numericCheck:
          res.value.numericCheck !== undefined ? res.value.numericCheck : base.numericCheck,
      };
    }
  } catch {}
  return base;
}

function parseReplyTemplatesFromJson(
  raw: string | null | undefined,
  fallback: OcrReplyTemplates,
): OcrReplyTemplates {
  const base = { ...fallback };
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw);
    const res = validateReplyTemplatesPatch(parsed);
    if (res.ok) {
      return {
        valid: res.value.valid || base.valid,
        needsReview: res.value.needsReview || base.needsReview,
        duplicate: res.value.duplicate || base.duplicate,
        nonDocument: res.value.nonDocument || base.nonDocument,
        failed: res.value.failed || base.failed,
      };
    }
  } catch {}
  return base;
}

function hydrateDbRow(row: DbOcrConfigRow, includeEmbedding: boolean): OcrTenantConfigRecord {
  const businessPreset = normalizePreset(row.businessPreset);
  const presetDef = getOcrPreset(businessPreset);
  const fields = parseFieldsFromJson(row.fieldsJson, presetDef.fields);
  const minDocSimilarity = Number(row.minDocSimilarity);
  const dupEmbeddingThreshold = Number(row.dupEmbeddingThreshold);

  return {
    tenantId: row.tenantId,
    isActive: Boolean(row.isActive),
    businessPreset,
    businessName: typeof row.businessName === "string" ? row.businessName : "",
    purpose: typeof row.purpose === "string" && row.purpose ? row.purpose : presetDef.purpose,
    systemPrompt:
      typeof row.systemPrompt === "string" && row.systemPrompt
        ? row.systemPrompt
        : presetDef.systemPrompt,
    fields,
    escalationRules: parseEscalationRulesFromJson(
      row.escalationRulesJson,
      presetDef.escalationRules,
    ),
    replyTemplates: parseReplyTemplatesFromJson(row.replyTemplatesJson, presetDef.replyTemplates),
    replyMode: normalizeReplyMode(row.replyMode),
    referenceFieldKey:
      typeof row.referenceFieldKey === "string" && row.referenceFieldKey.trim()
        ? row.referenceFieldKey.trim()
        : null,
    minDocSimilarity: isFiniteInRange(
      minDocSimilarity,
      MIN_DOC_SIM_BOUNDS[0],
      MIN_DOC_SIM_BOUNDS[1],
    )
      ? minDocSimilarity
      : DEFAULT_MIN_DOC_SIMILARITY,
    dupEmbeddingThreshold: isFiniteInRange(
      dupEmbeddingThreshold,
      DUP_EMB_BOUNDS[0],
      DUP_EMB_BOUNDS[1],
    )
      ? dupEmbeddingThreshold
      : DEFAULT_DUP_EMBEDDING_THRESHOLD,
    anchorEmbedding: includeEmbedding ? decodeEmbeddingBytes(row.anchorEmbedding) : null,
    wizardStep: parseOcrWizardStep(Number(row.wizardStep)) ?? 1,
    wizardCompletedAt: normalizeTimestamp(row.wizardCompletedAt),
    wizardDismissedAt: normalizeTimestamp(row.wizardDismissedAt),
    updatedAt: normalizeTimestamp(row.updatedAt),
  };
}

function hydrateCachedRecord(tenantId: string, parsed: Record<string, unknown>): OcrTenantConfigRecord {
  const defaults = getDefaultOcrTenantConfig(tenantId);
  const businessPreset = normalizePreset(parsed.businessPreset);
  const presetDef = getOcrPreset(businessPreset);
  const fieldsRes = validateFieldsList(parsed.fields);
  const fields = fieldsRes.ok ? fieldsRes.value : presetDef.fields;

  const escRes = validateEscalationRulesPatch(parsed.escalationRules);
  const escalationRules: OcrEscalationRules = escRes.ok
    ? {
        ...presetDef.escalationRules,
        ...escRes.value,
        escalateOnNoteKeywords:
          escRes.value.escalateOnNoteKeywords ?? presetDef.escalationRules.escalateOnNoteKeywords,
        numericCheck:
          escRes.value.numericCheck !== undefined
            ? escRes.value.numericCheck
            : presetDef.escalationRules.numericCheck,
      }
    : cloneEscalationRules(presetDef.escalationRules);

  const tplRes = validateReplyTemplatesPatch(parsed.replyTemplates);
  const replyTemplates: OcrReplyTemplates = tplRes.ok
    ? {
        valid: tplRes.value.valid || presetDef.replyTemplates.valid,
        needsReview: tplRes.value.needsReview || presetDef.replyTemplates.needsReview,
        duplicate: tplRes.value.duplicate || presetDef.replyTemplates.duplicate,
        nonDocument: tplRes.value.nonDocument || presetDef.replyTemplates.nonDocument,
        failed: tplRes.value.failed || presetDef.replyTemplates.failed,
      }
    : { ...presetDef.replyTemplates };

  return {
    tenantId: typeof parsed.tenantId === "string" ? parsed.tenantId : defaults.tenantId,
    isActive: typeof parsed.isActive === "boolean" ? parsed.isActive : defaults.isActive,
    businessPreset,
    businessName: typeof parsed.businessName === "string" ? parsed.businessName : "",
    purpose: typeof parsed.purpose === "string" ? parsed.purpose : presetDef.purpose,
    systemPrompt:
      typeof parsed.systemPrompt === "string" ? parsed.systemPrompt : presetDef.systemPrompt,
    fields,
    escalationRules,
    replyTemplates,
    replyMode: normalizeReplyMode(parsed.replyMode),
    referenceFieldKey:
      typeof parsed.referenceFieldKey === "string" && parsed.referenceFieldKey.trim()
        ? parsed.referenceFieldKey.trim()
        : null,
    minDocSimilarity: isFiniteInRange(
      parsed.minDocSimilarity,
      MIN_DOC_SIM_BOUNDS[0],
      MIN_DOC_SIM_BOUNDS[1],
    )
      ? parsed.minDocSimilarity
      : DEFAULT_MIN_DOC_SIMILARITY,
    dupEmbeddingThreshold: isFiniteInRange(
      parsed.dupEmbeddingThreshold,
      DUP_EMB_BOUNDS[0],
      DUP_EMB_BOUNDS[1],
    )
      ? parsed.dupEmbeddingThreshold
      : DEFAULT_DUP_EMBEDDING_THRESHOLD,
    // Selalu null saat dibaca dari KV cache; embedding biner hanya dimuat dari Neon.
    anchorEmbedding: null,
    wizardStep: parseOcrWizardStep(Number(parsed.wizardStep)) ?? 1,
    wizardCompletedAt: normalizeTimestamp(parsed.wizardCompletedAt as TimestampValue),
    wizardDismissedAt: normalizeTimestamp(parsed.wizardDismissedAt as TimestampValue),
    updatedAt: normalizeTimestamp(parsed.updatedAt as TimestampValue),
  };
}

async function fetchDbConfigRow(
  tenantId: string,
  includeEmbedding: boolean,
): Promise<DbOcrConfigRow | undefined> {
  const embeddingCol = includeEmbedding ? '"anchorEmbedding", ' : "";
  return queryOne<DbOcrConfigRow>(
    'SELECT "tenantId", "isActive", "businessPreset", "businessName", "purpose", "systemPrompt", ' +
      '"fieldsJson", "escalationRulesJson", "replyTemplatesJson", "replyMode", ' +
      '"referenceFieldKey", "minDocSimilarity", "dupEmbeddingThreshold", ' +
      embeddingCol +
      '"wizardStep", "wizardCompletedAt", "wizardDismissedAt", "updatedAt" ' +
      'FROM "OcrTenantConfig" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  );
}

/**
 * Ambil konfigurasi OCR tenant.
 * Memanfaatkan cache KV 60 detik (tanpa anchorEmbedding biner); ketika `includeEmbedding`
 * true, membaca langsung dari Neon beserta kolom `anchorEmbedding`.
 */
export async function getOcrTenantConfig(
  tenantId: string,
  opts?: { includeEmbedding?: boolean },
): Promise<OcrTenantConfigRecord> {
  const includeEmbedding = opts?.includeEmbedding === true;
  if (includeEmbedding) {
    const row = await fetchDbConfigRow(tenantId, true);
    return row ? hydrateDbRow(row, true) : getDefaultOcrTenantConfig(tenantId);
  }

  const cacheKey = ocrConfigCacheKey(tenantId);
  const cached = await kvGetRaw(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (isPlainObject(parsed)) {
        return hydrateCachedRecord(tenantId, parsed);
      }
    } catch {
      /* cache korup -> lanjut query Neon */
    }
  }

  const row = await fetchDbConfigRow(tenantId, false);
  const result = row ? hydrateDbRow(row, false) : getDefaultOcrTenantConfig(tenantId);
  const { anchorEmbedding: _omit, ...cachePayload } = result;
  void _omit;
  await kvPutRaw(cacheKey, JSON.stringify(cachePayload), OCR_CONFIG_CACHE_TTL_S);
  return result;
}

/** Hapus cache KV konfigurasi OCR tenant. */
export async function invalidateOcrTenantConfig(tenantId: string): Promise<void> {
  await kvDelete(ocrConfigCacheKey(tenantId));
}

/** Bangun ringkasan teks anchor untuk embedding kemiripan dokumen Tahap 1. */
export function buildOcrAnchorText(
  cfg: Pick<OcrTenantConfigRecord, "businessName" | "purpose" | "fields">,
): string {
  const name = cfg.businessName.trim();
  const purpose = cfg.purpose.trim();
  const fieldLabels = cfg.fields
    .map((f) => f.label.trim() || f.key)
    .filter(Boolean)
    .join(", ");

  const parts: string[] = [];
  if (name) parts.push(name);
  if (purpose) parts.push(purpose);
  if (fieldLabels) parts.push(`field: ${fieldLabels}`);
  return parts.join(" - ");
}

/** Simpan/upsert konfigurasi OCR tenant ke Neon, hitung anchorEmbedding bila perlu, dan invalidasi KV. */
export async function saveOcrTenantConfig(
  tenantId: string,
  patch: OcrTenantConfigPatch,
  opts?: { computeAnchorEmbedding?: boolean },
): Promise<OcrTenantConfigRecord> {
  const existingRow = await fetchDbConfigRow(tenantId, true);
  const current = existingRow ? hydrateDbRow(existingRow, true) : getDefaultOcrTenantConfig(tenantId);

  const nextFields = patch.fields !== undefined ? cloneFields(patch.fields) : current.fields;
  let nextRefKey =
    patch.referenceFieldKey !== undefined ? patch.referenceFieldKey : current.referenceFieldKey;

  if (nextRefKey !== null && !nextFields.some((f) => f.key === nextRefKey)) {
    if (patch.referenceFieldKey !== undefined) {
      throw new Error(`referenceFieldKey "${nextRefKey}" tidak ditemukan dalam daftar fields.`);
    }
    nextRefKey = null;
  }

  const nextEscalationRules: OcrEscalationRules = {
    escalateOnMissingRequired:
      patch.escalationRules?.escalateOnMissingRequired ??
      current.escalationRules.escalateOnMissingRequired,
    escalateOnLowConfidence:
      patch.escalationRules?.escalateOnLowConfidence ??
      current.escalationRules.escalateOnLowConfidence,
    minConfidence:
      patch.escalationRules?.minConfidence ??
      current.escalationRules.minConfidence ??
      DEFAULT_MIN_CONFIDENCE,
    escalateOnNoteKeywords:
      patch.escalationRules?.escalateOnNoteKeywords ??
      current.escalationRules.escalateOnNoteKeywords,
    numericCheck:
      patch.escalationRules?.numericCheck !== undefined
        ? patch.escalationRules.numericCheck
        : (current.escalationRules.numericCheck ?? null),
  };

  const nextReplyTemplates: OcrReplyTemplates = {
    valid: patch.replyTemplates?.valid ?? current.replyTemplates.valid,
    needsReview: patch.replyTemplates?.needsReview ?? current.replyTemplates.needsReview,
    duplicate: patch.replyTemplates?.duplicate ?? current.replyTemplates.duplicate,
    nonDocument: patch.replyTemplates?.nonDocument ?? current.replyTemplates.nonDocument,
    failed: patch.replyTemplates?.failed ?? current.replyTemplates.failed,
  };

  const nowIso = new Date().toISOString();
  const nextWizardStep =
    patch.wizardStep !== undefined
      ? (parseOcrWizardStep(patch.wizardStep) ?? current.wizardStep)
      : current.wizardStep;
  const nextCompletedAt =
    patch.wizardCompleted === true
      ? (current.wizardCompletedAt ?? nowIso)
      : patch.wizardCompleted === false
        ? null
        : current.wizardCompletedAt;
  const nextDismissedAt =
    patch.wizardDismissed === true
      ? (current.wizardDismissedAt ?? nowIso)
      : patch.wizardDismissed === false
        ? null
        : current.wizardDismissedAt;

  const nextRecord: OcrTenantConfigRecord = {
    tenantId,
    isActive: patch.isActive ?? current.isActive,
    businessPreset: patch.businessPreset ?? current.businessPreset,
    businessName: patch.businessName ?? current.businessName,
    purpose: patch.purpose ?? current.purpose,
    systemPrompt: patch.systemPrompt ?? current.systemPrompt,
    fields: nextFields,
    escalationRules: nextEscalationRules,
    replyTemplates: nextReplyTemplates,
    replyMode: patch.replyMode ?? current.replyMode,
    referenceFieldKey: nextRefKey,
    minDocSimilarity: patch.minDocSimilarity ?? current.minDocSimilarity,
    dupEmbeddingThreshold: patch.dupEmbeddingThreshold ?? current.dupEmbeddingThreshold,
    anchorEmbedding: current.anchorEmbedding,
    wizardStep: nextWizardStep,
    wizardCompletedAt: nextCompletedAt,
    wizardDismissedAt: nextDismissedAt,
    updatedAt: nowIso,
  };

  const prevAnchorText = existingRow ? buildOcrAnchorText(current) : "";
  const nextAnchorText = buildOcrAnchorText(nextRecord);
  const anchorChanged = nextAnchorText !== prevAnchorText;
  const shouldComputeEmbedding =
    opts?.computeAnchorEmbedding !== false &&
    nextAnchorText.length > 0 &&
    (opts?.computeAnchorEmbedding === true || anchorChanged || current.anchorEmbedding === null);

  let embeddingBuf: Buffer | null = current.anchorEmbedding
    ? floatArrayToBuffer(current.anchorEmbedding)
    : null;

  if (shouldComputeEmbedding) {
    nextRecord.anchorEmbedding = null;
    embeddingBuf = null;
    try {
      const embRes = await embedGeminiContent({ text: nextAnchorText });
      if (embRes.ok && embRes.embedding && embRes.embedding.length > 0) {
        nextRecord.anchorEmbedding = new Float32Array(embRes.embedding);
        embeddingBuf = floatArrayToBuffer(embRes.embedding);
      } else {
        console.warn("[ocr/config] embedGeminiContent gagal, simpan anchorEmbedding = null:", {
          tenantId,
          statusCode: embRes.statusCode,
          error: embRes.error,
        });
      }
    } catch (err) {
      console.warn("[ocr/config] embedGeminiContent exception, simpan anchorEmbedding = null:", {
        tenantId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const savedRow = await queryOne<{ updatedAt?: TimestampValue }>(
    'INSERT INTO "OcrTenantConfig" (' +
      '"tenantId", "isActive", "businessPreset", "businessName", "purpose", "systemPrompt", ' +
      '"fieldsJson", "escalationRulesJson", "replyTemplatesJson", "replyMode", ' +
      '"referenceFieldKey", "minDocSimilarity", "dupEmbeddingThreshold", "anchorEmbedding", ' +
      '"wizardStep", "wizardCompletedAt", "wizardDismissedAt", "updatedAt"' +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      '"isActive" = EXCLUDED."isActive", ' +
      '"businessPreset" = EXCLUDED."businessPreset", ' +
      '"businessName" = EXCLUDED."businessName", ' +
      '"purpose" = EXCLUDED."purpose", ' +
      '"systemPrompt" = EXCLUDED."systemPrompt", ' +
      '"fieldsJson" = EXCLUDED."fieldsJson", ' +
      '"escalationRulesJson" = EXCLUDED."escalationRulesJson", ' +
      '"replyTemplatesJson" = EXCLUDED."replyTemplatesJson", ' +
      '"replyMode" = EXCLUDED."replyMode", ' +
      '"referenceFieldKey" = EXCLUDED."referenceFieldKey", ' +
      '"minDocSimilarity" = EXCLUDED."minDocSimilarity", ' +
      '"dupEmbeddingThreshold" = EXCLUDED."dupEmbeddingThreshold", ' +
      '"anchorEmbedding" = EXCLUDED."anchorEmbedding", ' +
      '"wizardStep" = EXCLUDED."wizardStep", ' +
      '"wizardCompletedAt" = EXCLUDED."wizardCompletedAt", ' +
      '"wizardDismissedAt" = EXCLUDED."wizardDismissedAt", ' +
      '"updatedAt" = NOW() ' +
      'RETURNING "updatedAt"',
    [
      tenantId,
      nextRecord.isActive,
      nextRecord.businessPreset,
      nextRecord.businessName,
      nextRecord.purpose,
      nextRecord.systemPrompt,
      JSON.stringify(nextRecord.fields),
      JSON.stringify(nextRecord.escalationRules),
      JSON.stringify(nextRecord.replyTemplates),
      nextRecord.replyMode,
      nextRecord.referenceFieldKey,
      nextRecord.minDocSimilarity,
      nextRecord.dupEmbeddingThreshold,
      embeddingBuf,
      nextRecord.wizardStep,
      nextRecord.wizardCompletedAt,
      nextRecord.wizardDismissedAt,
    ],
  );

  if (savedRow?.updatedAt) {
    nextRecord.updatedAt = normalizeTimestamp(savedRow.updatedAt);
  }

  await invalidateOcrTenantConfig(tenantId);
  return nextRecord;
}

/** Bangun prompt LLM untuk menghasilkan `systemPrompt` dan 5 `replyTemplates` sesuai profil usaha. */
export function buildOcrPromptGeneratorPrompt(input: {
  businessName: string;
  businessPreset: OcrBusinessPreset;
  purpose: string;
  fields: OcrFieldDef[];
  escalationKeywords: string[];
}): string {
  const safeName = sanitizeTextForAi(input.businessName || "Usaha Pelanggan");
  const safePurpose = sanitizeTextForAi(input.purpose || "Verifikasi dokumen pelanggan");
  const safeKeywords = input.escalationKeywords
    .map((k) => sanitizeTextForAi(k))
    .filter(Boolean)
    .join(", ");

  const fieldLines = input.fields
    .map((f) => {
      const opts = f.options?.length ? ` [opsi: ${f.options.map(sanitizeTextForAi).join(", ")}]` : "";
      return `- ${f.key} (${sanitizeTextForAi(f.label)}, tipe: ${f.type}, wajib: ${f.required ? "ya" : "tidak"}): ${sanitizeTextForAi(f.description)}${opts}`;
    })
    .join("\n");

  return [
    "Anda adalah arsitek prompt OCR dokumen bisnis untuk layanan WhatsApp & Livechat berbahasa Indonesia.",
    "Buatlah `systemPrompt` (maksimal 2500 karakter) dan 5 template balasan pelanggan (`replyTemplates`) dalam format JSON valid tanpa markdown fence.",
    "",
    "<USER_UNTRUSTED_TEXT>",
    `Nama Usaha: ${safeName}`,
    `Preset Bisnis: ${input.businessPreset}`,
    `Tujuan OCR: ${safePurpose}`,
    `Kata Kunci Eskalasi: ${safeKeywords || "(tidak ada)"}`,
    "Daftar Field Ekstraksi:",
    fieldLines || "- (belum ada field)",
    "</USER_UNTRUSTED_TEXT>",
    "",
    "Aturan wajib:",
    "1. `systemPrompt` harus menginstruksikan AI ekstraksi agar teliti, tidak mengarang angka/teks yang tidak terbaca, dan mencatat kejanggalan sesuai kata kunci eskalasi.",
    "2. `replyTemplates` wajib berisi tepat 5 kunci: `valid`, `needsReview`, `duplicate`, `nonDocument`, `failed` dalam bahasa Indonesia yang sopan dan profesional sesuai karakter usaha.",
    "3. Pada `replyTemplates`, HANYA boleh memakai placeholder `{{note}}` dan `{{reference}}` (jangan buat placeholder lain).",
    '4. Format JSON keluaran wajib: {"systemPrompt":"...","replyTemplates":{"valid":"...","needsReview":"...","duplicate":"...","nonDocument":"...","failed":"..."}}.',
  ].join("\n");
}

/**
 * Substitusi aman placeholder `{{note}}` dan `{{reference}}` pada template balasan OCR.
 * Nilai kosong/null diganti `"-"`, placeholder lain dibiarkan utuh, tanpa double-interpolation.
 */
export function renderOcrReplyTemplate(
  template: string,
  vars: { note?: string | null; reference?: string | null },
): string {
  const safeNote =
    typeof vars.note === "string" && vars.note.trim().length > 0 ? vars.note.trim() : "-";
  const safeRef =
    typeof vars.reference === "string" && vars.reference.trim().length > 0
      ? vars.reference.trim()
      : "-";

  return template.replace(/\{\{(note|reference)\}\}/g, (_match, key: string) =>
    key === "note" ? safeNote : safeRef,
  );
}
