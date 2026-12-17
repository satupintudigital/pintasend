import { describe, expect, it } from "vitest";
import {
  defaultSchedule,
  getZonedParts,
  isWithinBusinessHours,
  normalizeSchedule,
  type BusinessHoursConfig,
} from "./businessHours";

function cfg(overrides: Partial<BusinessHoursConfig> = {}): BusinessHoursConfig {
  return {
    tenantId: "t1",
    timezone: "Asia/Jakarta",
    schedule: defaultSchedule(),
    greetingMessage: "Halo",
    offHoursMessage: "Offline",
    isEnabled: true,
    ...overrides,
  };
}

describe("businessHours", () => {
  it("getZonedParts memkonversi UTC ke WIB", () => {
    // 2026-12-17 02:30 UTC = Kamis 09:30 WIB
    const parts = getZonedParts(new Date("2026-12-17T02:30:00.000Z"), "Asia/Jakarta");
    expect(parts.day).toBe("4");
    expect(parts.minutes).toBe(9 * 60 + 30);
  });

  it("dalam jam kerja Senin-Jumat 09:00-17:00 WIB", () => {
    // Kamis 10:00 WIB
    expect(isWithinBusinessHours(cfg(), new Date("2026-12-17T03:00:00.000Z"))).toBe(true);
    // Kamis 18:00 WIB
    expect(isWithinBusinessHours(cfg(), new Date("2026-12-17T11:00:00.000Z"))).toBe(false);
    // Minggu 10:00 WIB (default libur)
    expect(isWithinBusinessHours(cfg(), new Date("2026-12-20T03:00:00.000Z"))).toBe(false);
  });

  it("fitur nonaktif selalu dianggap dalam jam kerja", () => {
    expect(isWithinBusinessHours(cfg({ isEnabled: false }), new Date("2026-12-20T20:00:00.000Z"))).toBe(true);
  });

  it("normalizeSchedule mengisi nilai tidak valid dengan default", () => {
    const sched = normalizeSchedule({ "1": { enabled: false, open: "xx", close: "18:00" } });
    expect(sched["1"].enabled).toBe(false);
    expect(sched["1"].open).toBe("09:00");
    expect(sched["1"].close).toBe("18:00");
    expect(sched["2"].open).toBe("09:00");
  });
});
