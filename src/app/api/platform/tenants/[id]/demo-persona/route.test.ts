import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLATFORM_DEMO_TENANT_ID } from "@/lib/ai/demoPersonaAccess";

const mockAuth = vi.fn();
const mockGetAiBotConfig = vi.fn();
const mockApplyDemoPersonaTemplate = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: () => mockAuth(),
}));

vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: (tenantId: string) => mockGetAiBotConfig(tenantId),
}));

vi.mock("@/lib/ai/demoPersonaSwitch", () => ({
  applyDemoPersonaTemplate: (input: unknown) => mockApplyDemoPersonaTemplate(input),
}));

import { GET, POST } from "./route";

function makePostReq(body: unknown) {
  return new Request("http://localhost/api/platform/tenants/t1/demo-persona", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("/api/platform/tenants/[id]/demo-persona", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await POST(makePostReq({ templateKey: "toko_online" }), makeCtx("t1"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for tenant owner even on demo tenant", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    const res = await POST(
      makePostReq({ templateKey: "toko_online" }),
      makeCtx(DEFAULT_PLATFORM_DEMO_TENANT_ID),
    );
    expect(res.status).toBe(403);
    expect(mockApplyDemoPersonaTemplate).not.toHaveBeenCalled();
  });

  it("returns 200 on GET for platform_admin", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    mockGetAiBotConfig.mockResolvedValue({
      templateKey: "booking_rs",
      enabledIntegrations: [],
    });

    const res = await GET(new Request("http://localhost/api/platform/tenants/t1/demo-persona"), makeCtx("t1"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.activeTemplateKey).toBe("booking_rs");
    expect(json.templates).toHaveLength(8);
  });

  it("returns 400 on POST for invalid templateKey", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    const res = await POST(makePostReq({ templateKey: "" }), makeCtx("t1"));
    expect(res.status).toBe(400);
    expect(mockApplyDemoPersonaTemplate).not.toHaveBeenCalled();
  });

  it("returns 200 on POST for platform_admin", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    mockApplyDemoPersonaTemplate.mockResolvedValue({
      template: { key: "toko_online", label: "Toko Online & Retail" },
      enabledIntegrations: [],
      seededKbCount: 3,
    });

    const res = await POST(
      makePostReq({ templateKey: "toko_online", seedSampleKb: true }),
      makeCtx("t1"),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(mockApplyDemoPersonaTemplate).toHaveBeenCalledWith({
      tenantId: "t1",
      templateKey: "toko_online",
      seedSampleKb: true,
      enableNalaniaga: undefined,
      nalaniagaConfig: undefined,
    });
  });
});
