import { query, queryOne } from "@/lib/db";

export const AI_SETUP_TOTAL_STEPS = 5;

export interface AiSetupProgress {
  currentStep: number;
  completedAt: string | null;
  dismissedAt: string | null;
}

const DEFAULT_PROGRESS: AiSetupProgress = {
  currentStep: 1,
  completedAt: null,
  dismissedAt: null,
};

type TimestampValue = string | Date | null | undefined;

function normalizeTimestamp(value: TimestampValue): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Validasi langkah wizard 1..5. Mengembalikan null jika tidak valid. */
export function parseSetupStep(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > AI_SETUP_TOTAL_STEPS) return null;
  return value;
}

/** Wizard perlu ditampilkan jika belum selesai, belum dilewati, dan AI belum aktif. */
export function isAiSetupPending(progress: AiSetupProgress, isActive: boolean): boolean {
  return !progress.completedAt && !progress.dismissedAt && !isActive;
}

export async function getAiSetupProgress(tenantId: string): Promise<AiSetupProgress> {
  try {
    const row = await queryOne<{
      currentStep: number | string | null;
      completedAt: TimestampValue;
      dismissedAt: TimestampValue;
    }>(
      'SELECT "currentStep", "completedAt", "dismissedAt" FROM "TenantAiSetup" WHERE "tenantId" = $1 LIMIT 1',
      [tenantId],
    );
    if (!row) return { ...DEFAULT_PROGRESS };
    const step = parseSetupStep(Number(row.currentStep));
    return {
      currentStep: step ?? DEFAULT_PROGRESS.currentStep,
      completedAt: normalizeTimestamp(row.completedAt),
      dismissedAt: normalizeTimestamp(row.dismissedAt),
    };
  } catch (err) {
    console.error("setupWizard getAiSetupProgress:", err);
    return { ...DEFAULT_PROGRESS };
  }
}

export interface AiSetupProgressPatch {
  currentStep?: unknown;
  completed?: unknown;
  dismissed?: unknown;
}

export async function saveAiSetupProgress(
  tenantId: string,
  patch: AiSetupProgressPatch,
): Promise<AiSetupProgress> {
  const current = await getAiSetupProgress(tenantId);

  let currentStep = current.currentStep;
  if (patch.currentStep !== undefined) {
    const step = parseSetupStep(patch.currentStep);
    if (step === null) {
      throw new Error("Langkah wizard tidak valid");
    }
    currentStep = step;
  }

  let completedAt = current.completedAt;
  if (patch.completed === true) {
    completedAt = completedAt ?? new Date().toISOString();
  } else if (patch.completed === false) {
    completedAt = null;
  }

  let dismissedAt = current.dismissedAt;
  if (patch.dismissed === true) {
    dismissedAt = dismissedAt ?? new Date().toISOString();
  } else if (patch.dismissed === false) {
    dismissedAt = null;
  }

  await query(
    'INSERT INTO "TenantAiSetup" ("tenantId", "currentStep", "completedAt", "dismissedAt", "updatedAt") ' +
      'VALUES ($1, $2, $3, $4, NOW()) ' +
      'ON CONFLICT ("tenantId") DO UPDATE SET "currentStep" = EXCLUDED."currentStep", ' +
      '"completedAt" = EXCLUDED."completedAt", "dismissedAt" = EXCLUDED."dismissedAt", "updatedAt" = NOW()',
    [tenantId, currentStep, completedAt, dismissedAt],
  );

  return { currentStep, completedAt, dismissedAt };
}
