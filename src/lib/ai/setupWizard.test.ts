import { beforeEach, describe, expect, it, vi } from "vitest";

const queryOne = vi.fn();
const query = vi.fn();

vi.mock("@/lib/db", () => ({
  queryOne: (...args: unknown[]) => queryOne(...args),
  query: (...args: unknown[]) => query(...args),
}));

import {
  AI_SETUP_TOTAL_STEPS,
  getAiSetupProgress,
  isAiSetupPending,
  parseSetupStep,
  saveAiSetupProgress,
} from "./setupWizard";

describe("setupWizard helpers", () => {
  beforeEach(() => {
    queryOne.mockReset();
    query.mockReset();
  });

  it("parseSetupStep accepts only integers 1..5", () => {
    expect(AI_SETUP_TOTAL_STEPS).toBe(5);
    expect(parseSetupStep(1)).toBe(1);
    expect(parseSetupStep(5)).toBe(5);
    expect(parseSetupStep(0)).toBeNull();
    expect(parseSetupStep(6)).toBeNull();
    expect(parseSetupStep(2.5)).toBeNull();
    expect(parseSetupStep("3")).toBeNull();
  });

  it("isAiSetupPending is true only when incomplete, not dismissed, and AI inactive", () => {
    const base = { currentStep: 1, completedAt: null, dismissedAt: null };
    expect(isAiSetupPending(base, false)).toBe(true);
    expect(isAiSetupPending(base, true)).toBe(false);
    expect(isAiSetupPending({ ...base, completedAt: "2026-12-21T00:00:00.000Z" }, false)).toBe(false);
    expect(isAiSetupPending({ ...base, dismissedAt: "2026-12-21T00:00:00.000Z" }, false)).toBe(false);
  });

  it("getAiSetupProgress returns defaults when no row exists", async () => {
    queryOne.mockResolvedValueOnce(undefined);
    await expect(getAiSetupProgress("t1")).resolves.toEqual({
      currentStep: 1,
      completedAt: null,
      dismissedAt: null,
    });
  });

  it("getAiSetupProgress normalizes row values", async () => {
    queryOne.mockResolvedValueOnce({
      currentStep: 3,
      completedAt: new Date("2026-12-21T01:00:00.000Z"),
      dismissedAt: null,
    });
    await expect(getAiSetupProgress("t1")).resolves.toEqual({
      currentStep: 3,
      completedAt: "2026-12-21T01:00:00.000Z",
      dismissedAt: null,
    });
  });

  it("saveAiSetupProgress rejects invalid currentStep", async () => {
    queryOne.mockResolvedValueOnce({
      currentStep: 1,
      completedAt: null,
      dismissedAt: null,
    });
    await expect(saveAiSetupProgress("t1", { currentStep: 9 })).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("saveAiSetupProgress upserts merged progress", async () => {
    queryOne.mockResolvedValueOnce({
      currentStep: 2,
      completedAt: null,
      dismissedAt: null,
    });
    query.mockResolvedValueOnce([]);
    const res = await saveAiSetupProgress("t1", { currentStep: 3, completed: true });
    expect(res.currentStep).toBe(3);
    expect(res.completedAt).toBeTruthy();
    expect(res.dismissedAt).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
