import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { isBenignClosingOrAckLine } from "./turnFilter";

export const DEFAULT_TRUST_LEVEL = 5;
export const MIN_TRUST_LEVEL = 1;
export const MAX_TRUST_LEVEL = 5;
export const AI_LOCK_HOURS = 72;

export interface ContactTrustState {
  contactId: string;
  trustLevel: number;
  aiLockedUntil: string | null;
  violationCount: number;
}

export interface SpamDetectionResult {
  isSpam: boolean;
  reason?: "burst_spam" | "repeated_spam" | "gibberish";
}

function normalizeForSpam(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function detectLocalSpamOrGibberish(
  incomingText: string,
  recentIncomingMessages: Array<{ body: string; createdAt?: string | Date | null }>,
  nowMs: number = Date.now(),
): SpamDetectionResult {
  const trimmed = incomingText.trim();
  if (!trimmed) return { isSpam: false };

  // 1. Symbol-only or repeated single-character noise (e.g. "????", "aaaaaa")
  const hasAlphaNum = /[\p{L}\p{N}]/u.test(trimmed);
  if (!hasAlphaNum) {
    return { isSpam: true, reason: "gibberish" };
  }
  const compact = trimmed.replace(/\s+/g, "").toLowerCase();
  const uniqueChars = new Set(compact).size;
  if (compact.length >= 6 && uniqueChars <= 3 && /(.)\1{5,}/u.test(compact)) {
    return { isSpam: true, reason: "gibberish" };
  }

  // 2. Burst flood: >= 8 non-benign incoming messages within 30 seconds (including current)
  // Ucapan terima kasih / doa / penutup sopan tidak dihitung sebagai spam.
  if (!isBenignClosingOrAckLine(trimmed)) {
    const nonBenignWithin30s = recentIncomingMessages.filter((m) => {
      const ts = m.createdAt ? new Date(m.createdAt).getTime() : 0;
      return ts > 0 && nowMs - ts <= 30_000 && !isBenignClosingOrAckLine(m.body);
    });
    if (nonBenignWithin30s.length >= 7) {
      return { isSpam: true, reason: "burst_spam" };
    }
  }

  // 3. Repeated identical text: >= 3 identical messages within 5 minutes (including current)
  const normCurrent = normalizeForSpam(trimmed);
  const sameWithin5m = recentIncomingMessages.filter((m) => {
    const ts = m.createdAt ? new Date(m.createdAt).getTime() : 0;
    return ts > 0 && nowMs - ts <= 5 * 60_000 && normalizeForSpam(m.body) === normCurrent;
  });
  if (sameWithin5m.length >= 2) {
    return { isSpam: true, reason: "repeated_spam" };
  }

  return { isSpam: false };
}

export async function getContactTrustState(
  tenantId: string,
  conversationId: string,
): Promise<ContactTrustState | null> {
  const d1 = await getChatD1();
  if (d1) {
    const row = await queryChatD1One<{
      contactId: string;
      trustLevel: number | null;
      aiLockedUntil: string | null;
      violationCount: number | null;
    }>(
      'SELECT ct.id AS "contactId", ct."trustLevel", ct."aiLockedUntil", ct."violationCount" ' +
        'FROM "Conversation" c ' +
        'JOIN "Contact" ct ON ct.id = c."contactId" ' +
        'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
      [conversationId, tenantId],
      d1,
    );
    if (!row) return null;
    return {
      contactId: row.contactId,
      trustLevel: Math.min(MAX_TRUST_LEVEL, Math.max(MIN_TRUST_LEVEL, Number(row.trustLevel ?? DEFAULT_TRUST_LEVEL))),
      aiLockedUntil: row.aiLockedUntil ?? null,
      violationCount: Math.max(0, Number(row.violationCount ?? 0)),
    };
  }

  const row = await queryOne<{
    contactId: string;
    trustLevel: number | null;
    aiLockedUntil: string | Date | null;
    violationCount: number | null;
  }>(
    'SELECT ct.id AS "contactId", ct."trustLevel", ct."aiLockedUntil", ct."violationCount" ' +
      'FROM "Conversation" c ' +
      'JOIN "Contact" ct ON ct.id = c."contactId" ' +
      'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
    [conversationId, tenantId],
  );
  if (!row) return null;
  return {
    contactId: row.contactId,
    trustLevel: Math.min(MAX_TRUST_LEVEL, Math.max(MIN_TRUST_LEVEL, Number(row.trustLevel ?? DEFAULT_TRUST_LEVEL))),
    aiLockedUntil: row.aiLockedUntil ? new Date(row.aiLockedUntil).toISOString() : null,
    violationCount: Math.max(0, Number(row.violationCount ?? 0)),
  };
}

export async function checkAndRecoverAiLock(
  tenantId: string,
  contactId: string,
  state: ContactTrustState,
  nowMs: number = Date.now(),
): Promise<{ locked: boolean; recovered: boolean; trustLevel: number; lockedUntil: string | null }> {
  if (!state.aiLockedUntil) {
    return { locked: false, recovered: false, trustLevel: state.trustLevel, lockedUntil: null };
  }
  const lockEndMs = new Date(state.aiLockedUntil).getTime();
  if (Number.isFinite(lockEndMs) && lockEndMs > nowMs) {
    return {
      locked: true,
      recovered: false,
      trustLevel: state.trustLevel,
      lockedUntil: new Date(lockEndMs).toISOString(),
    };
  }

  // 72h lock has expired -> auto-recover to Level 5
  const d1 = await getChatD1();
  if (d1) {
    await queryChatD1(
      'UPDATE "Contact" SET "trustLevel" = 5, "aiLockedUntil" = NULL, "updatedAt" = ?1 WHERE id = ?2 AND "tenantId" = ?3',
      [new Date(nowMs).toISOString(), contactId, tenantId],
      d1,
    );
  } else {
    await query(
      'UPDATE "Contact" SET "trustLevel" = 5, "aiLockedUntil" = NULL, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
      [contactId, tenantId],
    );
  }
  return { locked: false, recovered: true, trustLevel: DEFAULT_TRUST_LEVEL, lockedUntil: null };
}

export async function applyTrustPenalty(
  tenantId: string,
  contactId: string,
  currentLevel: number,
  currentViolations: number,
  nowMs: number = Date.now(),
): Promise<{ trustLevel: number; aiLockedUntil: string | null; violationCount: number; justLocked: boolean }> {
  const nextLevel = Math.max(MIN_TRUST_LEVEL, Math.min(MAX_TRUST_LEVEL, currentLevel) - 1);
  const nextViolations = Math.max(0, currentViolations) + 1;
  const justLocked = nextLevel <= MIN_TRUST_LEVEL;
  const aiLockedUntil = justLocked
    ? new Date(nowMs + AI_LOCK_HOURS * 3600_000).toISOString()
    : null;

  const d1 = await getChatD1();
  if (d1) {
    await queryChatD1(
      'UPDATE "Contact" SET "trustLevel" = ?1, "aiLockedUntil" = ?2, "violationCount" = ?3, "updatedAt" = ?4 WHERE id = ?5 AND "tenantId" = ?6',
      [nextLevel, aiLockedUntil, nextViolations, new Date(nowMs).toISOString(), contactId, tenantId],
      d1,
    );
  } else {
    await query(
      'UPDATE "Contact" SET "trustLevel" = $1, "aiLockedUntil" = $2, "violationCount" = $3, "updatedAt" = NOW() WHERE id = $4 AND "tenantId" = $5',
      [nextLevel, aiLockedUntil, nextViolations, contactId, tenantId],
    );
  }

  return { trustLevel: nextLevel, aiLockedUntil, violationCount: nextViolations, justLocked };
}

export async function setContactTrustLevel(
  tenantId: string,
  contactId: string,
  level: number,
  unlockAi?: boolean,
): Promise<{ trustLevel: number; aiLockedUntil: string | null }> {
  const clamped = Math.max(MIN_TRUST_LEVEL, Math.min(MAX_TRUST_LEVEL, Math.round(level)));
  const shouldLock = clamped <= MIN_TRUST_LEVEL && !unlockAi;
  const finalLevel = unlockAi && clamped <= MIN_TRUST_LEVEL ? DEFAULT_TRUST_LEVEL : clamped;
  const aiLockedUntil = shouldLock
    ? new Date(Date.now() + AI_LOCK_HOURS * 3600_000).toISOString()
    : null;

  const d1 = await getChatD1();
  if (d1) {
    await queryChatD1(
      'UPDATE "Contact" SET "trustLevel" = ?1, "aiLockedUntil" = ?2, "updatedAt" = ?3 WHERE id = ?4 AND "tenantId" = ?5',
      [finalLevel, aiLockedUntil, new Date().toISOString(), contactId, tenantId],
      d1,
    );
  } else {
    await query(
      'UPDATE "Contact" SET "trustLevel" = $1, "aiLockedUntil" = $2, "updatedAt" = NOW() WHERE id = $3 AND "tenantId" = $4',
      [finalLevel, aiLockedUntil, contactId, tenantId],
    );
  }
  return { trustLevel: finalLevel, aiLockedUntil };
}
