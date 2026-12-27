import { describe, expect, it } from "vitest";
import { getStatusMeta, getStatusToneClasses } from "./statusMeta";

describe("statusMeta", () => {
  it("maps known enum values to Indonesian labels and tones", () => {
    expect(getStatusMeta("device", "ready")).toEqual({ label: "Terhubung", tone: "success" });
    expect(getStatusMeta("messageDirection", "incoming")).toEqual({ label: "Masuk", tone: "info" });
    expect(getStatusMeta("order", "paid")).toEqual({ label: "Lunas", tone: "success" });
    expect(getStatusMeta("channelType", "whatsapp_baileys").label).toBe("WhatsApp");
    expect(getStatusMeta("aiFeature", "auto_reply").label).toBe("Auto-Reply");
  });

  it("humanizes unknown enum slugs instead of leaking raw snake_case", () => {
    const meta = getStatusMeta("auditAction", "custom_tenant_sync");
    expect(meta.label).toBe("Custom tenant sync");
    expect(meta.tone).toBe("neutral");
  });

  it("returns light-mode high-contrast Tailwind classes for every tone", () => {
    for (const tone of ["neutral", "success", "warning", "danger", "info", "accent"] as const) {
      const cls = getStatusToneClasses(tone);
      expect(cls).toContain("text-");
      expect(cls).toContain("bg-");
      expect(cls).not.toMatch(/text-(amber|emerald|rose|sky|slate)-[23]00/);
    }
  });
});
