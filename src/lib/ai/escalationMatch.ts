// ─── Word-Boundary & Intent-Aware Escalation Keyword Matching ────────────────
// Mencegah false positive seperti substring "min" di dalam "minta"/"mimin",
// atau sapaan sopan seperti "Teknik kimia min" / "Selamat siang admin".

const AMBIGUOUS_ADDRESS_KEYWORDS = new Set(["min", "admin", "cs"]);

const HANDOFF_INTENT_PREFIX =
  "(?:hubungi|hubungkan|sambung(?:kan)?|bicara|ngobrol|chat|oper|alih(?:kan)?|butuh|panggil|minta\\s+(?:tolong\\s+)?(?:ke|disambungkan|dihubungkan|bicara|chat))";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildWordBoundaryRegex(keyword: string): RegExp {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(keyword)}(?:$|[^\\p{L}\\p{N}])`, "iu");
}

function isStandaloneMatch(text: string, keyword: string): boolean {
  const stripped = text.replace(/[^\p{L}\p{N}\s]+/gu, " ").trim().replace(/\s+/g, " ").toLowerCase();
  return stripped === keyword;
}

function hasExplicitHandoffIntent(text: string, keyword: string): boolean {
  const pattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])${HANDOFF_INTENT_PREFIX}\\s+(?:ke\\s+|dengan\\s+|sama\\s+)?(?:tim\\s+)?${escapeRegExp(keyword)}(?:$|[^\\p{L}\\p{N}])`,
    "iu",
  );
  return pattern.test(text);
}

export function matchesEscalationKeyword(text: string, keywords: string[]): boolean {
  const trimmed = text.trim();
  if (!trimmed || keywords.length === 0) return false;

  return keywords.some((kw) => {
    const k = kw.trim().toLowerCase();
    if (!k) return false;
    if (!buildWordBoundaryRegex(k).test(trimmed)) return false;

    if (AMBIGUOUS_ADDRESS_KEYWORDS.has(k)) {
      return isStandaloneMatch(trimmed, k) || hasExplicitHandoffIntent(trimmed, k);
    }

    return true;
  });
}
