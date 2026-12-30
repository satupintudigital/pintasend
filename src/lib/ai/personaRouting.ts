import type { FallbackButtonItem, FallbackMediaType, FallbackWhatsappMode } from "./buttonFallback";
import type { AiBotConfigRecord, KnowledgeEntryRecord } from "./knowledgeStore";

export const MAX_PERSONAS_PER_TENANT = 20;
export const MAX_KEYWORDS_PER_PERSONA = 20;

export interface AiPersonaRecord {
  id: string;
  tenantId: string;
  name: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  triggerKeywords: string[];
  kbCategories: string[];
  kbEntryIds: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: FallbackWhatsappMode;
  templateKey?: string | null;
  enabledIntegrations?: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeKeywordList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const k = raw.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= MAX_KEYWORDS_PER_PERSONA) break;
  }
  return out;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function matchTriggerPersona(personas: AiPersonaRecord[], text: string): AiPersonaRecord | null {
  const haystack = normalizeText(text);
  if (!haystack) return null;
  let best: { persona: AiPersonaRecord; length: number } | null = null;

  for (const p of personas) {
    if (!p.isActive) continue;
    let matchedLength = 0;
    for (const raw of p.triggerKeywords) {
      const keyword = normalizeText(raw);
      if (keyword && haystack.includes(keyword) && keyword.length > matchedLength) {
        matchedLength = keyword.length;
      }
    }
    if (matchedLength === 0) continue;
    if (
      !best ||
      matchedLength > best.length ||
      (matchedLength === best.length &&
        (p.createdAt < best.persona.createdAt ||
          (p.createdAt === best.persona.createdAt && p.id < best.persona.id)))
    ) {
      best = { persona: p, length: matchedLength };
    }
  }
  return best?.persona ?? null;
}

export function filterKnowledgeForPersona(
  entries: KnowledgeEntryRecord[],
  persona: AiPersonaRecord,
): KnowledgeEntryRecord[] {
  const active = entries.filter((e) => e.isActive);
  const categories = new Set(persona.kbCategories.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const ids = new Set(persona.kbEntryIds.map((id) => id.trim()).filter(Boolean));
  if (categories.size === 0 && ids.size === 0) return active;
  return active.filter(
    (e) => categories.has((e.category ?? "").trim().toLowerCase()) || ids.has(e.id),
  );
}

export function mergeEffectiveConfig(
  globalConfig: AiBotConfigRecord,
  persona: AiPersonaRecord,
): AiBotConfigRecord {
  return {
    ...globalConfig,
    personaName: persona.name,
    systemPrompt: persona.systemPrompt,
    escalationMessage: persona.escalationMessage,
    escalationKeywords: persona.escalationKeywords,
    fallbackMenuEnabled: persona.fallbackMenuEnabled,
    fallbackMenuGreeting: persona.fallbackMenuGreeting,
    fallbackMenuMediaUrl: persona.fallbackMenuMediaUrl,
    fallbackMenuMediaType: persona.fallbackMenuMediaType,
    fallbackButtons: persona.fallbackButtons,
    fallbackWhatsappMode: persona.fallbackWhatsappMode,
    templateKey: persona.templateKey ?? null,
    enabledIntegrations: Array.isArray(persona.enabledIntegrations) ? persona.enabledIntegrations : [],
  };
}
