import { uuidv7 } from "@/lib/uuidv7";
import { query } from "@/lib/db";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import { kvDelete } from "@/lib/cache/kv";
import {
  canTenantUsePersonaTemplate,
  getApprovedPersonaTemplates,
  isPlatformDemoTenant,
} from "./demoPersonaAccess";
import {
  DEFAULT_DEMO_NALANIAGA_CONFIG,
  getNalaniagaConnector,
  upsertNalaniagaConnector,
  validateNalaniagaConfig,
} from "@/lib/integrations/nalaniaga/connectorStore";
import { upsertAiBotConfig } from "./knowledgeStore";
import type { AiPersonaRecord } from "./personaRouting";
import {
  createPersona,
  invalidatePersonaCache,
  listPersonas,
  updatePersona,
} from "./personaStore";
import {
  getPersonaTemplateByKey,
  resolvePersonaTemplateAlias,
  type PersonaTemplateRecord,
} from "./personaTemplates";

export interface ApplyDemoPersonaInput {
  tenantId: string;
  templateKey: string;
  seedSampleKb?: boolean;
  enableNalaniaga?: boolean;
  nalaniagaConfig?: Record<string, unknown>;
}

export interface ApplyDemoPersonaResult {
  template: PersonaTemplateRecord;
  enabledIntegrations: string[];
  seededKbCount: number;
}

export interface SwitchConversationTemplateInput {
  tenantId: string;
  conversationId: string;
  alias: string;
}

export type SwitchConversationTemplateResult =
  | {
      ok: true;
      persona: AiPersonaRecord;
      template: PersonaTemplateRecord;
      confirmationText: string;
    }
  | {
      ok: false;
      error: "DEMO_ONLY" | "TEMPLATE_NOT_FOUND" | "TEMPLATE_NOT_APPROVED";
    };

export async function applyDemoPersonaTemplate(
  input: ApplyDemoPersonaInput,
): Promise<ApplyDemoPersonaResult> {
  const template = getPersonaTemplateByKey(input.templateKey);
  if (!template) {
    throw new Error("TEMPLATE_NOT_FOUND");
  }

  const approvedKeys = await getApprovedPersonaTemplates(input.tenantId);
  if (!canTenantUsePersonaTemplate(template, input.tenantId, approvedKeys)) {
    throw new Error("TEMPLATE_NOT_APPROVED");
  }

  const enabledIntegrations =
    template.supportsCommerceConnector && input.enableNalaniaga ? ["nalaniaga"] : [];

  await upsertAiBotConfig(input.tenantId, {
    personaName: template.defaultName,
    systemPrompt: template.systemPrompt,
    escalationMessage: template.escalationMessage,
    escalationKeywords: template.escalationKeywords,
    fallbackMenuEnabled: true,
    fallbackMenuGreeting: template.fallbackMenuGreeting,
    fallbackButtons: template.fallbackButtons,
    templateKey: template.key,
    enabledIntegrations,
    isActive: true,
  });

  let seededKbCount = 0;
  if (input.seedSampleKb) {
    await query(
      `DELETE FROM "KnowledgeEntry" WHERE "tenantId" = $1 AND "createdBy" LIKE 'persona-template:%'`,
      [input.tenantId],
    );
    const createdBy = `persona-template:${template.key}`;
    for (const entry of template.sampleKbEntries) {
      await query(
        'INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "isActive", "createdBy") ' +
          "VALUES ($1, $2, $3, $4, $5, $6, true, $7)",
        [uuidv7(), input.tenantId, entry.title, entry.category, entry.content, "", createdBy],
      );
      seededKbCount += 1;
    }
    await kvDelete(`tenant:cfg:${input.tenantId}:ai_kb_active`);
  }

  await invalidatePersonaCache(input.tenantId);

  if (template.supportsCommerceConnector && input.enableNalaniaga !== undefined) {
    const existingConnector = await getNalaniagaConnector(input.tenantId);
    const mergedRaw = {
      ...(existingConnector?.config ?? DEFAULT_DEMO_NALANIAGA_CONFIG),
      ...(input.nalaniagaConfig ?? {}),
    };
    const validated = validateNalaniagaConfig(mergedRaw);
    const nextConfig = validated.ok
      ? validated.data
      : (existingConnector?.config ?? DEFAULT_DEMO_NALANIAGA_CONFIG);
    await upsertNalaniagaConnector(input.tenantId, {
      isEnabled: Boolean(input.enableNalaniaga),
      config: nextConfig,
    });
  }

  return {
    template,
    enabledIntegrations,
    seededKbCount,
  };
}

export async function switchConversationToTemplate(
  input: SwitchConversationTemplateInput,
): Promise<SwitchConversationTemplateResult> {
  if (!isPlatformDemoTenant(input.tenantId)) {
    return { ok: false, error: "DEMO_ONLY" };
  }

  const template = resolvePersonaTemplateAlias(input.alias) ?? getPersonaTemplateByKey(input.alias);
  if (!template) {
    return { ok: false, error: "TEMPLATE_NOT_FOUND" };
  }

  const approvedKeys = await getApprovedPersonaTemplates(input.tenantId);
  if (!canTenantUsePersonaTemplate(template, input.tenantId, approvedKeys)) {
    return { ok: false, error: "TEMPLATE_NOT_APPROVED" };
  }

  const existingList = await listPersonas(input.tenantId, false);
  const existing = existingList.find((p) => p.templateKey === template.key);

  let target: AiPersonaRecord;
  if (!existing) {
    target = await createPersona(input.tenantId, {
      name: template.defaultName,
      systemPrompt: template.systemPrompt,
      escalationMessage: template.escalationMessage,
      escalationKeywords: template.escalationKeywords,
      triggerKeywords: [],
      fallbackMenuEnabled: true,
      fallbackMenuGreeting: template.fallbackMenuGreeting,
      fallbackButtons: template.fallbackButtons,
      isActive: true,
      templateKey: template.key,
      enabledIntegrations: template.supportsCommerceConnector ? ["nalaniaga"] : [],
    });
  } else if (!existing.isActive) {
    target =
      (await updatePersona(input.tenantId, existing.id, { isActive: true })) ?? existing;
  } else {
    target = existing;
  }

  await setConversationPersona({
    tenantId: input.tenantId,
    conversationId: input.conversationId,
    personaId: target.id,
  });

  const confirmationText = `Persona percakapan ini telah diubah ke *${template.label}* (${template.defaultName}).\n\nKetik #persona untuk daftar template lain, atau #persona reset untuk kembali ke default.`;

  return {
    ok: true,
    persona: target,
    template,
    confirmationText,
  };
}
