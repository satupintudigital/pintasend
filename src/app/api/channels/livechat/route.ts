import { canManageInboxSettings, parsePrincipal, unauthorized } from "@/lib/abac";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { syncLivechatWidgetToD1, type LivechatWidgetConfig } from "@/lib/inbox/livechatStore";
import { uuidv7 } from "@/lib/uuidv7";

interface LivechatWidgetRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  widgetKey: string;
  name?: string | null;
  allowedDomainsJson: string;
  themeJson: string;
  preChatFormJson: string;
  offlineMessage: string;
  isActive: boolean;
  aiPersonaId: string | null;
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) {
    return unauthorized();
  }

  const canEdit = canManageInboxSettings(principal, principal.tenantId);

  try {
    const row = await queryOne<LivechatWidgetRow>(
      'SELECT lw.id, lw."tenantId", lw."channelAccountId", lw."widgetKey", ca.name, ' +
        'lw."allowedDomainsJson", lw."themeJson", lw."preChatFormJson", lw."offlineMessage", lw."isActive", lw."aiPersonaId" ' +
        'FROM "LivechatWidget" lw ' +
        'LEFT JOIN "ChannelAccount" ca ON ca.id = lw."channelAccountId" ' +
        'WHERE lw."tenantId" = $1 LIMIT 1',
      [principal.tenantId],
    );

    if (!row) {
      return Response.json({ ok: true, canEdit, data: null });
    }

    return Response.json({
      ok: true,
      canEdit,
      data: {
        tenantId: row.tenantId,
        channelAccountId: row.channelAccountId,
        widgetKey: row.widgetKey,
        name: row.name ?? "Livechat Website",
        allowedDomains: parseJsonArray(row.allowedDomainsJson),
        theme: parseJsonObject(row.themeJson),
        preChatForm: parseJsonObject(row.preChatFormJson),
        offlineMessage: row.offlineMessage ?? "",
        isActive: Boolean(row.isActive),
        aiPersonaId: row.aiPersonaId ?? null,
      },
    });
  } catch (err) {
    console.error("api/channels/livechat GET:", err);
    return Response.json({ error: "Gagal memuat konfigurasi livechat" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) {
    return unauthorized();
  }
  if (!canManageInboxSettings(principal, principal.tenantId)) {
    return Response.json(
      { error: "Hanya Owner atau Admin Tenant yang dapat mengubah pengaturan Livechat Widget." },
      { status: 403 },
    );
  }

  const raw = (await req.json().catch(() => null)) as {
    name?: unknown;
    allowedDomains?: unknown;
    theme?: unknown;
    preChatForm?: unknown;
    offlineMessage?: unknown;
    isActive?: unknown;
    aiPersonaId?: unknown;
  } | null;

  if (!raw || !isPlainObject(raw)) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const name =
    typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : "Livechat Website";
  const allowedDomains = Array.isArray(raw.allowedDomains)
    ? raw.allowedDomains
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
  const theme = isPlainObject(raw.theme) ? raw.theme : {};
  const preChatForm = isPlainObject(raw.preChatForm)
    ? raw.preChatForm
    : { enabled: true, fields: ["name", "phone"] };
  const offlineMessage =
    typeof raw.offlineMessage === "string"
      ? raw.offlineMessage.trim()
      : "Tim kami sedang offline. Tinggalkan pesan Anda.";
  const isActive = typeof raw.isActive === "boolean" ? raw.isActive : true;

  let aiPersonaId: string | null = null;
  if (raw.aiPersonaId !== undefined && raw.aiPersonaId !== null && raw.aiPersonaId !== "") {
    if (typeof raw.aiPersonaId !== "string") {
      return Response.json({ error: "Persona AI tidak valid" }, { status: 400 });
    }
    const persona = await getPersona(principal.tenantId, raw.aiPersonaId).catch(() => null);
    if (!persona) {
      return Response.json({ error: "Persona AI tidak ditemukan pada tenant ini" }, { status: 400 });
    }
    aiPersonaId = persona.id;
  }

  const allowedDomainsJson = JSON.stringify(allowedDomains);
  const themeJson = JSON.stringify(theme);
  const preChatFormJson = JSON.stringify(preChatForm);
  const accountStatus = isActive ? "active" : "inactive";

  try {
    const existing = await queryOne<{
      id: string;
      tenantId: string;
      channelAccountId: string;
      widgetKey: string;
    }>(
      'SELECT id, "tenantId", "channelAccountId", "widgetKey" FROM "LivechatWidget" WHERE "tenantId" = $1 LIMIT 1',
      [principal.tenantId],
    );

    let channelAccountId: string;
    let widgetKey: string;

    if (existing) {
      channelAccountId = existing.channelAccountId;
      widgetKey = existing.widgetKey;

      await query(
        'UPDATE "ChannelAccount" SET name = $1, status = $2, "updatedAt" = NOW() WHERE id = $3 AND "tenantId" = $4',
        [name, accountStatus, channelAccountId, principal.tenantId],
      );

      await query(
        'UPDATE "LivechatWidget" SET ' +
          '"allowedDomainsJson" = $1, "themeJson" = $2, "preChatFormJson" = $3, ' +
          '"offlineMessage" = $4, "isActive" = $5, "aiPersonaId" = $6, "updatedAt" = NOW() ' +
          'WHERE id = $7 AND "tenantId" = $8',
        [
          allowedDomainsJson,
          themeJson,
          preChatFormJson,
          offlineMessage,
          isActive,
          aiPersonaId,
          existing.id,
          principal.tenantId,
        ],
      );
    } else {
      channelAccountId = uuidv7();
      const widgetId = uuidv7();
      widgetKey = `lc_${uuidv7().replace(/-/g, "").slice(0, 16)}`;

      await query(
        'INSERT INTO "ChannelAccount" (id, "tenantId", type, name, "externalId", status) ' +
          "VALUES ($1, $2, 'livechat', $3, $4, $5)",
        [channelAccountId, principal.tenantId, name, widgetKey, accountStatus],
      );

      await query(
        'INSERT INTO "LivechatWidget" ' +
          '(id, "tenantId", "channelAccountId", "widgetKey", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId") ' +
          "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        [
          widgetId,
          principal.tenantId,
          channelAccountId,
          widgetKey,
          allowedDomainsJson,
          themeJson,
          preChatFormJson,
          offlineMessage,
          isActive,
          aiPersonaId,
        ],
      );
    }

    const config: LivechatWidgetConfig = {
      tenantId: principal.tenantId,
      channelAccountId,
      widgetKey,
      allowedDomains,
      theme,
      preChatForm,
      offlineMessage,
      isActive,
      aiPersonaId,
    };

    await syncLivechatWidgetToD1(config);

    return Response.json({
      ok: true,
      data: {
        ...config,
        name,
      },
    });
  } catch (err) {
    console.error("api/channels/livechat PUT:", err);
    return Response.json({ error: "Gagal menyimpan konfigurasi livechat" }, { status: 500 });
  }
}
