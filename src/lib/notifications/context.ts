import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { MAX_CONTEXT_SUMMARY_LEN } from "./templateEngine";

export const NOTIFICATION_CONTEXT_TTL_S = 86_400; // 24 jam

export interface NotificationContextRecord {
  templateId: string;
  templateSlug: string;
  summary: string;
  personaId: string | null;
  sentAt: string;
}

const canonicalizeChatId = (chatId: string): string => {
  const trimmed = chatId.trim().toLowerCase();
  return trimmed.endsWith("@s.whatsapp.net")
    ? `${trimmed.slice(0, -"@s.whatsapp.net".length)}@c.us`
    : trimmed;
};

const keyFor = (tenantId: string, chatId: string) =>
  `notif:ctx:${tenantId}:${canonicalizeChatId(chatId)}`;

export async function saveLastNotificationContext(input: {
  tenantId: string;
  chatId: string;
  templateId: string;
  templateSlug: string;
  summary: string;
  personaId: string | null;
  isSensitive: boolean;
  aiFollowUpEnabled: boolean;
}): Promise<boolean> {
  if (input.isSensitive || !input.aiFollowUpEnabled) return false;
  const cleanSummary = input.summary.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_SUMMARY_LEN);
  if (!cleanSummary || !input.tenantId || !input.chatId) return false;

  const record: NotificationContextRecord = {
    templateId: input.templateId,
    templateSlug: input.templateSlug,
    summary: cleanSummary,
    personaId: input.personaId ?? null,
    sentAt: new Date().toISOString(),
  };

  await kvPutRaw(keyFor(input.tenantId, input.chatId), JSON.stringify(record), NOTIFICATION_CONTEXT_TTL_S);
  return true;
}

export async function getLastNotificationContext(
  tenantId: string,
  chatId: string,
): Promise<NotificationContextRecord | null> {
  if (!tenantId || !chatId) return null;
  const raw = await kvGetRaw(keyFor(tenantId, chatId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationContextRecord>;
    if (typeof parsed?.summary !== "string" || !parsed.summary.trim()) return null;
    return {
      templateId: typeof parsed.templateId === "string" ? parsed.templateId : "",
      templateSlug: typeof parsed.templateSlug === "string" ? parsed.templateSlug : "",
      summary: parsed.summary.trim().slice(0, MAX_CONTEXT_SUMMARY_LEN),
      personaId: typeof parsed.personaId === "string" && parsed.personaId ? parsed.personaId : null,
      sentAt: typeof parsed.sentAt === "string" ? parsed.sentAt : "",
    };
  } catch {
    return null;
  }
}
