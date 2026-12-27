import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseJsonBody, parseSearchParams } from "./validate";

describe("api/validate", () => {
  const bodySchema = z.object({ label: z.string().min(2, "Terlalu pendek") });

  it("parses valid JSON body", async () => {
    const req = new Request("http://test/api", {
      method: "POST",
      body: JSON.stringify({ label: "CS Utama" }),
    });
    const res = await parseJsonBody(req, bodySchema);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.label).toBe("CS Utama");
  });

  it("returns 400 with fieldErrors on invalid JSON body", async () => {
    const req = new Request("http://test/api", {
      method: "POST",
      body: JSON.stringify({ label: "x" }),
    });
    const res = await parseJsonBody(req, bodySchema);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(400);
      const json = await res.response.json();
      expect(json.fieldErrors.label).toBe("Terlalu pendek");
    }
  });

  it("parses search params cleanly", () => {
    const qsSchema = z.object({ page: z.coerce.number().int().min(1).default(1) });
    const res = parseSearchParams("http://test/api?page=3", qsSchema);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.page).toBe(3);
  });
});
