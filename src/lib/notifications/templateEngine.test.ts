import { describe, expect, it } from "vitest";
import {
  extractTemplateVariables,
  isValidSlug,
  normalizeSlug,
  renderContextSummary,
  renderNotificationTemplate,
} from "./templateEngine";

describe("templateEngine", () => {
  it("extracts unique variable keys in order", () => {
    expect(
      extractTemplateVariables("Halo {{name}}, device {{device_name}} ({{name}}) status {{status}}"),
    ).toEqual(["name", "device_name", "status"]);
  });

  it("caps extracted variables at 20", () => {
    const tpl = Array.from({ length: 25 }, (_, i) => `{{v${i}}}`).join(" ");
    expect(extractTemplateVariables(tpl)).toHaveLength(20);
  });

  it("normalizes and validates slugs", () => {
    expect(normalizeSlug("Alert IoT Down!!")).toBe("alert-iot-down");
    expect(isValidSlug("iot-device-down")).toBe(true);
    expect(isValidSlug("Bad Slug")).toBe(false);
    expect(isValidSlug("a")).toBe(false);
  });

  it("renders valid variables and strips control characters", () => {
    const res = renderNotificationTemplate(
      "Device {{device_name}} status {{status}}\nLokasi: {{location}}",
      [
        { key: "device_name", sample: "A", required: true },
        { key: "status", sample: "DOWN", required: true },
        { key: "location", sample: "", required: false },
      ],
      { device_name: "Sensor-1\u0000", status: "DOWN" },
    );
    expect(res).toEqual({
      ok: true,
      text: "Device Sensor-1 status DOWN\nLokasi: -",
      missingVars: [],
    });
  });

  it("returns missing required variables", () => {
    const res = renderNotificationTemplate(
      "Device {{device_name}} status {{status}}",
      [
        { key: "device_name", sample: "A", required: true },
        { key: "status", sample: "DOWN", required: true },
      ],
      { device_name: "Sensor-1" },
    );
    expect(res).toEqual({ ok: false, missingVars: ["status"] });
  });

  it("renders compact AI context summary max 300 chars", () => {
    const longText = "x".repeat(400);
    const summary = renderContextSummary(null, longText, {});
    expect(summary.length).toBe(300);
    expect(
      renderContextSummary("Device {{d}} status {{s}}", "ignored", { d: "S1", s: "DOWN" }),
    ).toBe("Device S1 status DOWN");
  });
});
