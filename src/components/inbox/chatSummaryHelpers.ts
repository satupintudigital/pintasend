export const SUMMARY_NUDGE_THRESHOLD = 10;

export const SUMMARY_NUDGE_STORAGE_PREFIX = "pintasend.summary.nudge.dismissed:";

export interface SummaryNudgeInput {
  messageCount: number;
  hasSummary: boolean;
  summaryMessageCount: number | null;
  hasNewMessages: boolean;
  dismissedAtCount: number | null;
}

/**
 * Menentukan apakah pop-out tooltip promosi Ringkasan AI perlu ditampilkan.
 * Muncul saat total pesan teks non-internal > 10 dan ringkasan belum ada,
 * atau ada > 10 pesan baru sejak ringkasan terakhir. Jika pernah di-dismiss,
 * hanya muncul lagi setelah ada > 10 pesan baru sejak titik dismiss.
 */
export function shouldShowSummaryNudge(input: SummaryNudgeInput): boolean {
  const count = Number.isFinite(input.messageCount) ? Math.max(0, Math.floor(input.messageCount)) : 0;
  if (count <= SUMMARY_NUDGE_THRESHOLD) return false;

  if (
    input.dismissedAtCount !== null &&
    Number.isFinite(input.dismissedAtCount) &&
    count - input.dismissedAtCount <= SUMMARY_NUDGE_THRESHOLD
  ) {
    return false;
  }

  if (!input.hasSummary) return true;

  if (!input.hasNewMessages) return false;
  const baseCount =
    input.summaryMessageCount !== null && Number.isFinite(input.summaryMessageCount)
      ? Math.max(0, Math.floor(input.summaryMessageCount))
      : 0;
  return count - baseCount > SUMMARY_NUDGE_THRESHOLD;
}

export function readDismissedSummaryCount(conversationId: string): number | null {
  if (typeof window === "undefined" || !conversationId) return null;
  try {
    const raw = window.localStorage.getItem(SUMMARY_NUDGE_STORAGE_PREFIX + conversationId);
    if (raw === null || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  } catch {
    return null;
  }
}

export function writeDismissedSummaryCount(conversationId: string, count: number): void {
  if (typeof window === "undefined" || !conversationId) return;
  try {
    const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    window.localStorage.setItem(SUMMARY_NUDGE_STORAGE_PREFIX + conversationId, String(safe));
  } catch {
    // ignore storage errors
  }
}
