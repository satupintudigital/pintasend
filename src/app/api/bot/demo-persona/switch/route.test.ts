import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLATFORM_DEMO_TENANT_ID } from "@/lib/ai/demoPersonaAccess";

const mockAuth = vi.fn();
const mockApplyDemoPersonaTemplate = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: () => mockAuth(),
}));

vi.mock("@/lib/ai/demoPersonaSwitch", () => ({
  applyDemoPersonaTemplate: (input: unknown) => mockApplyDemoPersonaTemplate(input),
}));

import { POST } from "./route";

function makeReq(body: unknown) {
  return new Request("http://localhost/api/bot/demo-persona/switch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/bot/demo-persona/switch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await POST(makeReq({ templateKey: "toko_online" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for non-demo tenant owner", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: "tenant-biasa" },
    });
    const res = await POST(makeReq({ templateKey: "toko_online" }));
    expect(res.status).toBe(403);
    expect(mockApplyDemoPersonaTemplate).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid payload", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    const res = await POST(makeReq({ templateKey: "" }));
    expect(res.status).toBe(400);
    expect(mockApplyDemoPersonaTemplate).not.toHaveBeenCalled();
  });

  it("returns 400 when template is not found", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    mockApplyDemoPersonaTemplate.mockRejectedValue(new Error("TEMPLATE_NOT_FOUND"));
    const res = await POST(makeReq({ templateKey: "tidak_ada" }));
    expect(res.status).toBe(400);
  });

  it("returns 403 when template requires superadmin approval", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    mockApplyDemoPersonaTemplate.mockRejectedValue(new Error("TEMPLATE_NOT_APPROVED"));
    const res = await POST(makeReq({ templateKey: "hotel_ayani" }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json).toEqual({
      ok: false,
      error: "Template persona ini memerlukan persetujuan superadmin.",
    });
  });

  it("returns 200 and applies template for demo tenant owner", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    mockApplyDemoPersonaTemplate.mockResolvedValue({
      template: { key: "toko_online", label: "Toko Online & Retail" },
      enabledIntegrations: ["nalaniaga"],
      seededKbCount: 3,
    });

    const res = await POST(
      makeReq({ templateKey: "toko_online", seedSampleKb: true, enableNalaniaga: true }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.seededKbCount).toBe(3);
    expect(mockApplyDemoPersonaTemplate).toHaveBeenCalledWith({
      tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID,
      templateKey: "toko_online",
      seedSampleKb: true,
      enableNalaniaga: true,
      nalaniagaConfig: undefined,
    });
  });
});
