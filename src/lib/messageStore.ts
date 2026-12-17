// Riwayat pesan (MessageLog) — NEON ONLY (source of truth).
//
// Keputusan desain: tidak ada replika D1. Berbeda dari User/ApiKey/Device/
// Webhook yang punya jalur baca panas (auth per request, polling device,
// ingest), halaman riwayat pesan hanya diakses user saat membuka dashboard —
// bukan hot-path. Replika D1 malah membuat d1-resync worker memindai tabel
// yang terus tumbuh tiap 15 menit. Writes (1 insert per pesan masuk/keluar)
// dan reads (pagination dashboard) langsung ke Neon.
//
// Catatan retensi: MVP tanpa job pembersihan — tabel akan terus tumbuh sesuai
// volume pesan. Hapus data lama di luar fitur bila diperlukan.

import { changesChatD1, getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { runAfterResponse } from "@/lib/cf";
import { incrementMessageCount } from "./quotaCounter";
import { sleep } from "@/lib/delay";
import { uuidv7 } from "@/lib/uuidv7";
import { recordConversationMessage } from "@/lib/inbox/conversationStore";

// Kompatibilitas impor lama (tenantConfig, dll.) — sumber asli di quotaCounter.
export { currentMonthKey } from "./quotaCounter";

export type MessageDirection = "incoming" | "outgoing";

// Batas panjang isi pesan yang disimpan — jaga ukuran baris dan berat respons
// halaman daftar (20 baris/halaman). Sesuai limit text API (4.096 karakter).
const MAX_BODY_LENGTH = 4096;
const INBOUND_DEDUP_TTL_MS = 10 * 60_000;
const INBOUND_DEDUP_MAX_KEYS = 5_000;
const recentInboundIds = new Map<string, number>();

function rememberInboundExternalId(tenantId: string, externalMessageId: string | null | undefined): void {
  const id = externalMessageId?.trim();
  if (!id) return;
  if (recentInboundIds.size >= INBOUND_DEDUP_MAX_KEYS) {
    const firstKey = recentInboundIds.keys().next().value;
    if (firstKey) recentInboundIds.delete(firstKey);
  }
  recentInboundIds.set(`${tenantId}:${id}`, Date.now() + INBOUND_DEDUP_TTL_MS);
}

export interface MessageLogInput {
  tenantId: string;
  deviceId?: string | null;
  deviceLabel?: string | null;
  direction: MessageDirection;
  chatId: string;
  body: string;
  type?: string | null;
  status?: string | null;
  messageId?: string | null;
  mediaUrl?: string | null;
  mimetype?: string | null;
  mediaKey?: string | null;
  triggeredAt?: Date | string | null;
  sentAt?: Date | string | null;
  /** true = footnote iklan platform disisipkan ke pesan keluar (lihat watermark.ts). */
  watermark?: boolean | null;
  /**
   * Jumlah pesan yang diwakili baris ini untuk kuota bulanan (default 1).
   * Baris ringkasan send-bulk mewakili N pesan → isi N. Hanya dihitung untuk
   * pesan keluar non-gagal; pesan masuk/gagal tidak memakan kuota.
   */
  quotaCount?: number;
  conversationId?: string | null;
  channelAccountId?: string | null;
  senderType?: string | null;
  senderUserId?: string | null;
  isInternalNote?: boolean | null;
  externalMessageId?: string | null;
}

/** Cek apakah pesan masuk dengan externalMessageId/messageId yang sama sudah tercatat (deduplikasi webhook). */
export async function hasInboundMessageByExternalId(
  tenantId: string,
  externalMessageId: string | null | undefined,
): Promise<boolean> {
  const id = externalMessageId?.trim();
  if (!id) return false;
  const memKey = `${tenantId}:${id}`;
  const exp = recentInboundIds.get(memKey);
  if (exp !== undefined) {
    if (exp > Date.now()) return true;
    recentInboundIds.delete(memKey);
  }
  const d1 = await getChatD1();
  if (d1) {
    const row = await queryChatD1One<{ id: string }>(
      'SELECT id FROM "MessageLog" WHERE "tenantId" = ?1 AND direction = \'incoming\' AND ("externalMessageId" = ?2 OR "messageId" = ?2) LIMIT 1',
      [tenantId, id],
      d1,
    );
    if (row) {
      rememberInboundExternalId(tenantId, id);
      return true;
    }
    return false;
  }
  const row = await queryOne<{ id: string }>(
    'SELECT id FROM "MessageLog" WHERE "tenantId" = $1 AND direction = \'incoming\' AND ("externalMessageId" = $2 OR "messageId" = $2) LIMIT 1',
    [tenantId, id],
  );
  if (row) {
    rememberInboundExternalId(tenantId, id);
    return true;
  }
  return false;
}

/** Catat satu pesan (masuk/keluar) — best-effort oleh pemanggil. Mengembalikan id baris MessageLog. */
export async function insertMessageLog(input: MessageLogInput): Promise<string> {
  const isInternalNote = input.isInternalNote ?? false;
  const now = new Date();
  const nowIso = now.toISOString();
  // Dashboard menghitung & mengurutkan pesan berdasarkan triggeredAt. Jalur inbox/
  // omnichannel tidak mengirim triggeredAt, jadi isi dengan waktu sekarang alih-alih
  // NULL agar aktivitas baru langsung terlihat di dashboard.
  const triggeredAt = input.triggeredAt ? new Date(input.triggeredAt) : now;
  const id = uuidv7();
  const d1 = await getChatD1();
  if (d1) {
    await queryChatD1(
      'INSERT INTO "MessageLog" (id, "tenantId", "deviceId", "deviceLabel", direction, "chatId", body, type, status, "messageId", "mediaUrl", mimetype, "mediaKey", "triggeredAt", "sentAt", watermark, "conversationId", "channelAccountId", "senderType", "senderUserId", "isInternalNote", "externalMessageId", "createdAt", "updatedAt") ' +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)",
      [
        id,
        input.tenantId,
        input.deviceId ?? null,
        input.deviceLabel ?? null,
        input.direction,
        input.chatId,
        input.body.slice(0, MAX_BODY_LENGTH),
        input.type ?? null,
        input.status ?? null,
        input.messageId ?? null,
        input.mediaUrl ?? null,
        input.mimetype ?? null,
        input.mediaKey ?? null,
        triggeredAt.toISOString(),
        input.sentAt ? new Date(input.sentAt).toISOString() : null,
        isInternalNote ? 0 : input.watermark ? 1 : 0,
        input.conversationId ?? null,
        input.channelAccountId ?? null,
        input.senderType ?? null,
        input.senderUserId ?? null,
        isInternalNote ? 1 : 0,
        input.externalMessageId ?? null,
        nowIso,
        nowIso,
      ],
      d1,
    );
  } else {
    await query(
      'INSERT INTO "MessageLog" (id, "tenantId", "deviceId", "deviceLabel", direction, "chatId", body, type, status, "messageId", "mediaUrl", mimetype, "mediaKey", "triggeredAt", "sentAt", watermark, "conversationId", "channelAccountId", "senderType", "senderUserId", "isInternalNote", "externalMessageId") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)",
      [
        id,
        input.tenantId,
        input.deviceId ?? null,
        input.deviceLabel ?? null,
        input.direction,
        input.chatId,
        input.body.slice(0, MAX_BODY_LENGTH),
        input.type ?? null,
        input.status ?? null,
        input.messageId ?? null,
        input.mediaUrl ?? null,
        input.mimetype ?? null,
        input.mediaKey ?? null,
        triggeredAt,
        input.sentAt ? new Date(input.sentAt) : null,
        input.watermark ?? false,
        input.conversationId ?? null,
        input.channelAccountId ?? null,
        input.senderType ?? null,
        input.senderUserId ?? null,
        isInternalNote,
        input.externalMessageId ?? null,
      ],
    );
  }
  if (input.direction === "incoming") {
    rememberInboundExternalId(input.tenantId, input.externalMessageId ?? input.messageId);
  }
  if (input.conversationId) {
    await recordConversationMessage({
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      direction: input.direction,
      preview: input.body,
      // Respons AI/bot (termasuk auto-greeting) = SLA respons AI.
      firstResponse: input.direction === "outgoing" && !isInternalNote && input.senderType === "bot",
      // Balasan agen = awal SLA penanganan operator.
      operatorHandled: input.direction === "outgoing" && !isInternalNote && input.senderType === "agent",
    });
  }
  // Best-effort: hanya pesan keluar non-gagal yang memakan kuota bulanan.
  // Pesan masuk (balasan pelanggan) dan kiriman gagal tidak boleh mengurangi
  // jatah tenant. Internal note juga tidak memakan kuota.
  const quotaCount = isInternalNote ? 0 : (input.quotaCount ?? 1);
  if (input.direction === "outgoing" && input.status !== "failed" && quotaCount > 0) {
    // Increment TIDAK boleh menambah latensi kirim, tapi juga tidak boleh
    // hilang: `void` saja dibatalkan Worker saat response selesai, sehingga
    // counter D1 tidak pernah bertambah. runAfterResponse mendaftarkannya ke
    // ctx.waitUntil (fallback: ditunggu langsung di luar runtime Worker).
    const increment = incrementMessageCount(input.tenantId, quotaCount).catch((e) =>
      console.error("messageStore: incrementMessageCount gagal:", e),
    );
    await runAfterResponse(increment);
  }
  return id;
}

// ── Pelacakan status kirim (sent → delivered → read / failed) ──────────────
// Gateway mengirim ack asinkron lewat webhook `message.ack` (status delivered/
// read) dan `message.failed` (status failed). Kita memajukan kolom
// MessageLog.status dengan guard FORWARD-ONLY agar ack yang datang terlambat/
// tak berurutan tidak menurunkan status (mis. delivered tiba setelah read).
// Status `sent`/`pending` dari ack diabaikan — pesan keluar sudah tercatat
// `sent` sejak dikirim (sendMessage.ts).

export type MessageDeliveryStatus = "delivered" | "read" | "failed";

/** Status ack Gateway yang memajukan status tersimpan (sent/pending = no-op). */
export function isMessageDeliveryStatus(s: string): s is MessageDeliveryStatus {
  return s === "delivered" || s === "read" || s === "failed";
}

// Jeda reconcile — ack bisa tiba SEBELUM INSERT MessageLog (jalur kirim) commit;
// retry sekali setelah jeda singkat (pola Gateway ACK_RECONCILE_DELAY_MS = 750).
export const ACK_RECONCILE_DELAY_MS = 750;

/**
 * Majukan status satu pesan keluar (dicari via messageId + tenantId) dengan
 * guard forward-only. Mengembalikan true bila ada baris yang berubah.
 * Guard: delivered ← sent · read ← sent/delivered · failed ← sent.
 */
export async function applyMessageDeliveryStatus(
  tenantId: string,
  messageId: string,
  status: MessageDeliveryStatus,
): Promise<boolean> {
  const d1 = await getChatD1();
  if (d1) {
    const changed = await changesChatD1(
      'UPDATE "MessageLog" SET status = ?3, "updatedAt" = ?4 ' +
        'WHERE "tenantId" = ?1 AND "messageId" = ?2 AND (' +
        "(?3 = 'delivered' AND status = 'sent') OR " +
        "(?3 = 'read' AND status IN ('sent', 'delivered')) OR " +
        "(?3 = 'failed' AND status = 'sent'))",
      [tenantId, messageId, status, new Date().toISOString()],
      d1,
    );
    return changed > 0;
  }
  const rows = await query<{ id: string }>(
    'UPDATE "MessageLog" SET status = $3 ' +
      'WHERE "tenantId" = $1 AND "messageId" = $2 AND (' +
      "($3 = 'delivered' AND status = 'sent') OR " +
      "($3 = 'read' AND status IN ('sent', 'delivered')) OR " +
      "($3 = 'failed' AND status = 'sent')) " +
      "RETURNING id",
    [tenantId, messageId, status],
  );
  return rows.length > 0;
}

/**
 * Update status kirim + reconcile SEKALI bila belum match (race ack vs insert
 * log kirim). Dipakai ingest webhook — best-effort oleh pemanggil.
 */
export async function updateMessageDeliveryStatus(
  tenantId: string,
  messageId: string,
  status: MessageDeliveryStatus,
): Promise<boolean> {
  if (await applyMessageDeliveryStatus(tenantId, messageId, status)) return true;
  await sleep(ACK_RECONCILE_DELAY_MS);
  return applyMessageDeliveryStatus(tenantId, messageId, status);
}

// ── Reaksi pesan (message.reaction) ─────────────────────────────────────────
// Kolom `reaction` = JSON map senderId → emoji (mis. {"62812@c.us":"👍"}).
// Gateway mengirim event `message.reaction` dengan data { messageId, senderId,
// reaction ("" = hapus), reactions? (snapshot lengkap semua sender) }. Snapshot
// dipakai bila tersedia; selain itu merge satu sender (read-modify-write).

function parseReactionMap(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const obj: unknown = JSON.parse(raw);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (typeof v === "string" && v.length > 0) out[k] = v;
      }
      return out;
    }
  } catch {
    /* korup → anggap kosong */
  }
  return {};
}

function serializeReactionMap(map: Record<string, string>): string | null {
  const keys = Object.keys(map);
  return keys.length === 0 ? null : JSON.stringify(map);
}

/** Tulis snapshot reaksi lengkap (atau NULL bila kosong). */
export async function setMessageReactions(
  tenantId: string,
  messageId: string,
  reactions: Record<string, string>,
): Promise<boolean> {
  const value = serializeReactionMap(reactions);
  const d1 = await getChatD1();
  if (d1) {
    const changed = await changesChatD1(
      'UPDATE "MessageLog" SET reaction = ?3, "updatedAt" = ?4 WHERE "tenantId" = ?1 AND "messageId" = ?2',
      [tenantId, messageId, value, new Date().toISOString()],
      d1,
    );
    return changed > 0;
  }
  const rows = await query<{ id: string }>(
    'UPDATE "MessageLog" SET reaction = $3 WHERE "tenantId" = $1 AND "messageId" = $2 RETURNING id',
    [tenantId, messageId, value],
  );
  return rows.length > 0;
}

/** Merge satu reaksi (read-modify-write) — reaction "" = hapus sender. */
export async function mergeMessageReaction(
  tenantId: string,
  messageId: string,
  senderId: string,
  reaction: string,
): Promise<boolean> {
  const d1 = await getChatD1();
  if (d1) {
    const row = await queryChatD1One<{ id: string; reaction: string | null }>(
      'SELECT id, reaction FROM "MessageLog" WHERE "tenantId" = ?1 AND "messageId" = ?2',
      [tenantId, messageId],
      d1,
    );
    if (!row) return false;
    const map = parseReactionMap(row.reaction);
    if (reaction === "") delete map[senderId];
    else map[senderId] = reaction;
    await queryChatD1(
      'UPDATE "MessageLog" SET reaction = ?2, "updatedAt" = ?3 WHERE id = ?1',
      [row.id, serializeReactionMap(map), new Date().toISOString()],
      d1,
    );
    return true;
  }
  const row = await queryOne<{ id: string; reaction: string | null }>(
    'SELECT id, reaction FROM "MessageLog" WHERE "tenantId" = $1 AND "messageId" = $2',
    [tenantId, messageId],
  );
  if (!row) return false;
  const map = parseReactionMap(row.reaction);
  if (reaction === "") delete map[senderId];
  else map[senderId] = reaction;
  await query('UPDATE "MessageLog" SET reaction = $2 WHERE id = $1', [row.id, serializeReactionMap(map)]);
  return true;
}

export interface MessageLogRow {
  id: string;
  tenantId: string;
  deviceId: string | null;
  deviceLabel: string | null;
  direction: string;
  chatId: string;
  body: string;
  type: string | null;
  status: string | null;
  messageId: string | null;
  mediaUrl: string | null;
  mimetype: string | null;
  mediaKey: string | null;
  reaction: string | null;
  watermark: boolean;
  triggeredAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface ListMessagesParams {
  tenantId: string;
  query?: string;
  direction?: string;
  deviceId?: string;
  status?: string;
  page?: number;
  limit?: number;
}
const MESSAGE_COLUMNS = `id, "tenantId", "deviceId", "deviceLabel", direction, "chatId", body, type, status, "messageId", "mediaUrl", mimetype, "mediaKey", reaction, watermark, "triggeredAt", "sentAt", "createdAt"`;

/** Daftar riwayat pesan tenant — pencarian (body/chatId) + filter arah + pagination. */
export async function listMessagesPaginated(
  params: ListMessagesParams,
): Promise<{ messages: MessageLogRow[]; total: number }> {
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const page = Math.max(1, params.page ?? 1);
  const offset = (page - 1) * limit;
  const q = (params.query ?? "").trim();

  const d1 = await getChatD1();
  if (d1) {
    const conds: string[] = ['"tenantId" = ?1'];
    const d1Args: unknown[] = [params.tenantId];
    if (q) {
      const escaped = q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`);
      d1Args.push(`%${escaped}%`);
      const p = `?${d1Args.length}`;
      conds.push(`(LOWER(body) LIKE ${p} ESCAPE '\\' OR LOWER("chatId") LIKE ${p} ESCAPE '\\')`);
    }
    if (params.direction === "incoming" || params.direction === "outgoing") {
      d1Args.push(params.direction);
      conds.push(`direction = ?${d1Args.length}`);
    }
    if (params.deviceId) {
      d1Args.push(params.deviceId);
      conds.push(`"deviceId" = ?${d1Args.length}`);
    }
    if (params.status) {
      d1Args.push(params.status);
      conds.push(`status = ?${d1Args.length}`);
    }
    const where = conds.join(" AND ");
    const [countRow, rows] = await Promise.all([
      queryChatD1One<{ count: number }>(`SELECT COUNT(*) AS count FROM "MessageLog" WHERE ${where}`, d1Args, d1),
      queryChatD1<MessageLogRow & { watermark: number | boolean }>(
        `SELECT ${MESSAGE_COLUMNS} FROM "MessageLog" WHERE ${where} ` +
          `ORDER BY "createdAt" DESC LIMIT ?${d1Args.length + 1} OFFSET ?${d1Args.length + 2}`,
        [...d1Args, limit, offset],
        d1,
      ),
    ]);
    return {
      messages: rows.map((r) => ({ ...r, watermark: Boolean(r.watermark) })),
      total: Number(countRow?.count ?? 0),
    };
  }

  const conditions: string[] = ['"tenantId" = $1'];
  const args: unknown[] = [params.tenantId];

  if (q) {
    // Escape wildcard LIKE agar input user dicari literal, bukan pola SQL.
    // ESCAPE eksplisit: bound parameter tidak melewati literal parsing SQL,
    // sehingga backslash hanya dianggap "escape char" bila klausa ESCAPE
    // dinyatakan. Wildcard %/_ milik user di-escape agar dicari literal.
    const escaped = q.replace(/[%_\\]/g, (m) => `\\${m}`);
    const n = args.length + 1;
    conditions.push(`(body ILIKE $${n} ESCAPE '\\' OR "chatId" ILIKE $${n} ESCAPE '\\')`);
    args.push(`%${escaped}%`);
  }
  if (params.direction === "incoming" || params.direction === "outgoing") {
    const n = args.length + 1;
    conditions.push(`direction = $${n}`);
    args.push(params.direction);
  }
  if (params.deviceId) {
    const n = args.length + 1;
    conditions.push(`"deviceId" = $${n}`);
    args.push(params.deviceId);
  }
  if (params.status) {
    const n = args.length + 1;
    conditions.push(`status = $${n}`);
    args.push(params.status);
  }
  const where = conditions.join(" AND ");
  const [countRows, rows] = await Promise.all([
    query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM "MessageLog" WHERE ${where}`, args),
    query<MessageLogRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM "MessageLog" WHERE ${where} ` +
        `ORDER BY "createdAt" DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, limit, offset],
    ),
  ]);

  return {
    messages: rows,
    total: Number(countRows[0]?.count ?? 0),
  };
}
