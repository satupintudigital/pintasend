import type { TemplateVariable } from "./presets";

export const MAX_TEMPLATE_VARS = 20;
export const MAX_VAR_VALUE_LEN = 500;
export const MAX_CONTEXT_SUMMARY_LEN = 300;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const VAR_TOKEN_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function extractTemplateVariables(template: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of template.matchAll(VAR_TOKEN_RE)) {
    const key = match[1];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= MAX_TEMPLATE_VARS) break;
  }
  return out;
}

export function sanitizeVarValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    return "";
  }
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, MAX_VAR_VALUE_LEN);
}

export function renderNotificationTemplate(
  template: string,
  variables: TemplateVariable[],
  rawVars: Record<string, unknown>,
): { ok: true; text: string; missingVars: [] } | { ok: false; missingVars: string[] } {
  const varMeta = new Map(variables.map((v) => [v.key, v]));
  const keysInTemplate = extractTemplateVariables(template);
  const missingVars: string[] = [];
  const resolved = new Map<string, string>();

  for (const key of keysInTemplate) {
    const val = sanitizeVarValue(rawVars[key]);
    const isRequired = varMeta.get(key)?.required ?? false;
    if (!val && isRequired) {
      missingVars.push(key);
    } else {
      resolved.set(key, val || "-");
    }
  }

  if (missingVars.length > 0) {
    return { ok: false, missingVars };
  }

  const text = template.replace(VAR_TOKEN_RE, (_m, key: string) => resolved.get(key) ?? "-");
  return { ok: true, text: text.trim(), missingVars: [] };
}

export function renderContextSummary(
  aiContextTemplate: string | null | undefined,
  renderedBody: string,
  rawVars: Record<string, unknown>,
): string {
  const raw = aiContextTemplate?.trim()
    ? aiContextTemplate.replace(VAR_TOKEN_RE, (_m, key: string) => sanitizeVarValue(rawVars[key]) || "-")
    : renderedBody;
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_SUMMARY_LEN);
}
