import { setConversationPersona } from "@/lib/inbox/conversationStore";
import { getLivechatWidgetByChannelAccountId } from "@/lib/inbox/livechatStore";
import type { AiBotConfigRecord } from "./knowledgeStore";
import { getPersona, listPersonas } from "./personaStore";
import {
  matchTriggerPersona,
  mergeEffectiveConfig,
  type AiPersonaRecord,
} from "./personaRouting";

export interface ResolvePersonaInput {
  tenantId: string;
  conversationId: string;
  channelType: string;
  channelAccountId: string;
  boundPersonaId: string | null;
  incomingText: string;
}

export interface ResolvedPersona {
  persona: AiPersonaRecord | null;
  effectiveConfig: AiBotConfigRecord;
}

async function bindPersona(
  input: ResolvePersonaInput,
  persona: AiPersonaRecord,
  globalConfig: AiBotConfigRecord,
): Promise<ResolvedPersona> {
  await setConversationPersona({
    tenantId: input.tenantId,
    conversationId: input.conversationId,
    personaId: persona.id,
  }).catch(() => {});
  return { persona, effectiveConfig: mergeEffectiveConfig(globalConfig, persona) };
}

export async function resolvePersonaForAutoReply(
  input: ResolvePersonaInput,
  globalConfig: AiBotConfigRecord,
): Promise<ResolvedPersona> {
  const globalResult: ResolvedPersona = { persona: null, effectiveConfig: globalConfig };

  if (input.boundPersonaId) {
    const bound = await getPersona(input.tenantId, input.boundPersonaId).catch(() => null);
    if (bound && bound.isActive) {
      return { persona: bound, effectiveConfig: mergeEffectiveConfig(globalConfig, bound) };
    }
    console.warn(
      "ai persona terikat tidak valid/nonaktif; memakai persona global:",
      input.tenantId,
      input.boundPersonaId,
    );
    return globalResult;
  }

  if (input.channelType === "livechat") {
    const widget = await getLivechatWidgetByChannelAccountId(input.channelAccountId).catch(() => null);
    if (widget?.aiPersonaId) {
      const persona = await getPersona(input.tenantId, widget.aiPersonaId).catch(() => null);
      if (persona && persona.isActive) return bindPersona(input, persona, globalConfig);
    }
    return globalResult;
  }

  if (input.channelType === "whatsapp_baileys") {
    const personas = await listPersonas(input.tenantId, true).catch(() => []);
    const matched = matchTriggerPersona(personas, input.incomingText);
    if (matched) return bindPersona(input, matched, globalConfig);
  }

  return globalResult;
}
