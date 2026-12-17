// Logika SLA murni (tanpa DB) — dipakai server & komponen client.
//
// Dua hitungan SLA terpisah:
// 1. Respons AI/bot (first response): createdAt → firstResponseAt.
// 2. Penanganan operator: operatorHandledAt → resolvedAt (hanya jika ada operator).
// Total waktu percakapan: createdAt → resolvedAt (atau sampai sekarang).

export interface SlaPolicyLike {
  firstResponseTargetMin: number;
  resolutionTargetMin: number;
  isActive?: boolean;
}

export type SlaState = "on_track" | "warning" | "breached" | "done";

export interface SlaMetric {
  key: "ai_first_response" | "operator_handling";
  label: string;
  state: SlaState;
  targetMin: number;
  startedAt: string;
  endedAt: string | null;
  elapsedSec: number;
  remainingSec: number;
  percent: number;
  dueAt: string;
  met?: boolean;
}

export interface SlaStatus extends SlaMetric {
  metric: "first_response" | "resolution";
}

export interface SlaMetrics {
  ai: SlaMetric;
  operator: SlaMetric | null;
  totalSec: number;
  totalDone: boolean;
  /** SLA yang sedang berjalan (belum selesai). Null jika tidak ada. */
  active: SlaMetric | null;
}

const DEFAULT_POLICY: SlaPolicyLike = {
  firstResponseTargetMin: 5,
  resolutionTargetMin: 60,
  isActive: true,
};

export function defaultSlaPolicy(): SlaPolicyLike {
  return { ...DEFAULT_POLICY };
}

function computeMetric(input: {
  key: SlaMetric["key"];
  label: string;
  startMs: number;
  endMs: number | null;
  targetMin: number;
  nowMs: number;
}): SlaMetric {
  const targetSec = Math.max(1, input.targetMin) * 60;
  const effectiveEnd = input.endMs ?? input.nowMs;
  const elapsedSec = Math.max(0, Math.floor((effectiveEnd - input.startMs) / 1000));
  const remainingSec = Math.max(0, targetSec - elapsedSec);
  const percent = targetSec > 0 ? Math.min(999, Math.round((elapsedSec / targetSec) * 100)) : 0;
  const done = input.endMs !== null;
  const breached = elapsedSec > targetSec;
  const state: SlaState = done
    ? "done"
    : breached
      ? "breached"
      : percent >= 75
        ? "warning"
        : "on_track";
  return {
    key: input.key,
    label: input.label,
    state,
    targetMin: Math.max(1, input.targetMin),
    startedAt: new Date(input.startMs).toISOString(),
    endedAt: done ? new Date(input.endMs as number).toISOString() : null,
    elapsedSec,
    remainingSec,
    percent,
    dueAt: new Date(input.startMs + targetSec * 1000).toISOString(),
    ...(done ? { met: !breached } : {}),
  };
}

export function computeSlaMetrics(input: {
  status: string | null | undefined;
  createdAt: string | null | undefined;
  firstResponseAt?: string | null;
  operatorHandledAt?: string | null;
  resolvedAt?: string | null;
  policy?: SlaPolicyLike | null;
  now?: number;
}): SlaMetrics | null {
  if (!input.createdAt) return null;
  const createdMs = Date.parse(input.createdAt);
  if (Number.isNaN(createdMs)) return null;
  const policy =
    input.policy && input.policy.isActive !== false ? input.policy : DEFAULT_POLICY;
  const nowMs = input.now ?? Date.now();
  const resolvedMs = input.resolvedAt ? Date.parse(input.resolvedAt) : null;
  const isResolved = (input.status ?? "").toLowerCase() === "resolved" || resolvedMs !== null;
  const resolvedAtMs = resolvedMs !== null && !Number.isNaN(resolvedMs) ? resolvedMs : null;
  const firstMs = input.firstResponseAt ? Date.parse(input.firstResponseAt) : null;
  const firstValid = firstMs !== null && !Number.isNaN(firstMs) ? firstMs : null;
  const handledMs = input.operatorHandledAt ? Date.parse(input.operatorHandledAt) : null;
  const handledValid = handledMs !== null && !Number.isNaN(handledMs) ? handledMs : null;

  const ai = computeMetric({
    key: "ai_first_response",
    label: "Respons AI",
    startMs: createdMs,
    endMs: firstValid ?? (isResolved ? resolvedAtMs : null),
    targetMin: policy.firstResponseTargetMin || 5,
    nowMs,
  });

  const operator = handledValid
    ? computeMetric({
        key: "operator_handling",
        label: "Penanganan operator",
        startMs: handledValid,
        endMs: isResolved ? resolvedAtMs : null,
        targetMin: policy.resolutionTargetMin || 60,
        nowMs,
      })
    : null;

  const totalEnd = isResolved && resolvedAtMs !== null ? resolvedAtMs : null;
  const totalSec = Math.max(0, Math.floor(((totalEnd ?? nowMs) - createdMs) / 1000));

  let active: SlaMetric | null = null;
  if (!isResolved) {
    if (!firstValid) active = ai;
    else if (operator) active = operator;
  }

  return { ai, operator, totalSec, totalDone: totalEnd !== null, active };
}

/**
 * Kompatibilitas: kembalikan SLA aktif dalam bentuk lama.
 * @deprecated Gunakan computeSlaMetrics untuk dua hitungan terpisah.
 */
export function computeSlaStatus(input: {
  status: string | null | undefined;
  createdAt: string | null | undefined;
  firstResponseAt?: string | null;
  operatorHandledAt?: string | null;
  resolvedAt?: string | null;
  policy?: SlaPolicyLike | null;
  now?: number;
}): SlaStatus | null {
  const metrics = computeSlaMetrics(input);
  if (!metrics || !metrics.active) return null;
  const m = metrics.active;
  return {
    ...m,
    metric: m.key === "ai_first_response" ? "first_response" : "resolution",
  };
}

export function formatSlaRemaining(remainingSec: number): string {
  const s = Math.max(0, Math.floor(remainingSec));
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h}j ${m}m`;
  }
  if (s >= 60) return `${Math.floor(s / 60)}m`;
  return `${s}d`;
}
