// ─── Smart Debounce / Turn Coalescing (ctx.waitUntil + D1 AiTurnLock) ───────
// Menggabungkan beberapa bubble chat WhatsApp yang masuk beruntun dalam satu
// konteks (sliding window 8 dtk, max wait 16 dtk) agar AI membalas 1× secara utuh.

import { changesChatD1, getChatD1, queryChatD1 } from "@/lib/d1Chat";

export const AI_DEBOUNCE_MS = 8_000;
export const AI_DEBOUNCE_MAX_WAIT_MS = 16_000;
export const AI_TURN_LOCK_TTL_MS = 25_000;
const MAX_COALESCED_BUBBLES = 10;

interface TurnMessageRow {
  id: string;
  direction: string;
  body: string;
  createdAt: string;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dedupConsecutiveLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const prev = out[out.length - 1];
    if (prev && prev.replace(/\s+/g, " ").toLowerCase() === trimmed.replace(/\s+/g, " ").toLowerCase()) {
      continue;
    }
    out.push(trimmed);
  }
  return out;
}

export async function coalesceAndRunAiTurn(input: {
  tenantId: string;
  conversationId: string;
  triggerMessageId: string;
  fallbackText: string;
  debounceMs?: number;
  maxWaitMs?: number;
  nowMs?: number;
  runTurn: (combinedText: string, latestMessageId: string) => Promise<{ handled: boolean; escalated?: boolean }>;
}): Promise<{ coalesced: boolean; handled: boolean; escalated?: boolean }> {
  const debounceMs = input.debounceMs ?? AI_DEBOUNCE_MS;
  const maxWaitMs = input.maxWaitMs ?? AI_DEBOUNCE_MAX_WAIT_MS;

  const d1 = await getChatD1();
  if (!d1) {
    const res = await input.runTurn(input.fallbackText, input.triggerMessageId);
    return { coalesced: false, ...res };
  }

  await sleep(debounceMs);

  let recent: TurnMessageRow[] = [];
  try {
    recent = await queryChatD1<TurnMessageRow>(
      'SELECT id, direction, body, "createdAt" FROM "MessageLog" ' +
        'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND "isInternalNote" = 0 ' +
        'ORDER BY "createdAt" DESC, id DESC LIMIT 15',
      [input.conversationId, input.tenantId],
      d1,
    );
  } catch {
    const res = await input.runTurn(input.fallbackText, input.triggerMessageId);
    return { coalesced: false, ...res };
  }

  // Ambil semua bubble masuk beruntun sejak pesan outgoing terakhir.
  const unansweredDesc: TurnMessageRow[] = [];
  for (const row of recent) {
    if (row.direction !== "incoming") break;
    unansweredDesc.push(row);
    if (unansweredDesc.length >= MAX_COALESCED_BUBBLES) break;
  }

  if (unansweredDesc.length === 0) {
    return { coalesced: true, handled: false };
  }

  const latest = unansweredDesc[0];
  const oldest = unansweredDesc[unansweredDesc.length - 1];
  const nowMs = input.nowMs ?? Date.now();
  const oldestMs = Date.parse(oldest.createdAt);
  const exceededMaxWait = Number.isFinite(oldestMs) && nowMs - oldestMs >= maxWaitMs;

  if (latest.id !== input.triggerMessageId && !exceededMaxWait) {
    // Ada bubble lebih baru dan batas tunggu maksimal belum tercapai → biar invocation terbaru yang membalas.
    return { coalesced: true, handled: false };
  }

  const lockNowIso = new Date(nowMs).toISOString();
  const lockUntilIso = new Date(nowMs + AI_TURN_LOCK_TTL_MS).toISOString();

  let lockAcquired = true;
  try {
    const changes = await changesChatD1(
      'INSERT INTO "AiTurnLock" ("conversationId", "lockedUntil", "lastProcessedMessageId", "updatedAt") ' +
        "VALUES (?1, ?2, ?3, ?4) " +
        'ON CONFLICT("conversationId") DO UPDATE SET ' +
        '"lockedUntil" = excluded."lockedUntil", ' +
        '"lastProcessedMessageId" = excluded."lastProcessedMessageId", ' +
        '"updatedAt" = excluded."updatedAt" ' +
        'WHERE "AiTurnLock"."lockedUntil" <= ?4 ' +
        'AND COALESCE("AiTurnLock"."lastProcessedMessageId", \'\') <> ?3',
      [input.conversationId, lockUntilIso, latest.id, lockNowIso],
      d1,
    );
    lockAcquired = changes > 0;
  } catch {
    // Jika tabel AiTurnLock belum siap saat migrasi berlangsung, tetap lanjut tanpa memblokir AI.
    lockAcquired = true;
  }

  if (!lockAcquired) {
    return { coalesced: true, handled: false };
  }

  const combinedLines = dedupConsecutiveLines([...unansweredDesc].reverse().map((r) => r.body));
  const combinedText = combinedLines.join("\n") || input.fallbackText;

  try {
    const res = await input.runTurn(combinedText, latest.id);
    return { coalesced: false, ...res };
  } finally {
    await changesChatD1(
      'UPDATE "AiTurnLock" SET "lockedUntil" = ?1, "updatedAt" = ?1 WHERE "conversationId" = ?2',
      [new Date().toISOString(), input.conversationId],
      d1,
    ).catch(() => {});
  }
}
