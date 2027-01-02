import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLATFORM_DEMO_TENANT_ID } from "@/lib/ai/demoPersonaAccess";

const mockAuth = vi.fn();
const mockGetAiBotConfig = vi.fn();
const mockApplyDemoPersonaTemplate = vi.fn();
const mockGetApprovedPersonaTemplates = vi.fn();
const mockSetApprovedPersonaTemplates = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: () => mockAuth(),
}));

vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: (tenantId: string) => mockGetAiBotConfig(tenantId),
}));

vi.mock("@/lib/ai/demoPersonaSwitch", () => ({
  applyDemoPersonaTemplate: (input: unknown) => mockApplyDemoPersonaTemplate(input),
}));

vi.mock("@/lib/ai/demoPersonaAccess", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/demoPersonaAccess")>(
    "@/lib/ai/demoPersonaAccess",
  );
  return {
    ...actual,
    getApprovedPersonaTemplates: (tenantId: string) => mockGetApprovedPersonaTemplates(tenantId),
    setApprovedPersonaTemplates: (tenantId: string, keys: string[]) =>
      mockSetApprovedPersonaTemplates(tenantId, keys),
  };
});

import { GET, POST, PUT } from "./route";

function makePostReq(body: unknown) {
  return new Request("http://localhost/api/platform/tenants/t1/demo-persona", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makePutReq(body: unknown) {
  return new Request("http://localhost/api/platform/tenants/t1/demo-persona", {
    method: "PUT",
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

  it("returns 200 on GET for platform_admin with enriched template flags", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    mockGetAiBotConfig.mockResolvedValue({
      templateKey: "booking_rs",
      enabledIntegrations: [],
    });
    mockGetApprovedPersonaTemplates.mockResolvedValue([]);

    const res = await GET(new Request("http://localhost/api/platform/tenants/t1/demo-persona"), makeCtx("t1"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.activeTemplateKey).toBe("booking_rs");
    expect(json.approvedTemplateKeys).toEqual([]);
    expect(json.templates).toHaveLength(9);

    const ayani = json.templates.find((t: { key: string }) => t.key === "hotel_ayani");
    expect(ayani).toMatchObject({
      isExclusive: true,
      isApprovedForTenant: false,
      canUseForTenant: false,
    });
    const toko = json.templates.find((t: { key: string }) => t.key === "toko_online");
    expect(toko).toMatchObject({
      isExclusive: false,
      isApprovedForTenant: false,
      canUseForTenant: true,
    });
  });

  it("returns 403 on POST when template is not approved for tenant", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    mockApplyDemoPersonaTemplate.mockRejectedValue(new Error("TEMPLATE_NOT_APPROVED"));

    const res = await POST(makePostReq({ templateKey: "hotel_ayani" }), makeCtx("t1"));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json).toEqual({
      ok: false,
      error: "Approve akses template eksklusif ini terlebih dahulu untuk tenant ini.",
    });
  });

  it("approves and revokes exclusive templates on PUT for platform_admin", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    mockGetApprovedPersonaTemplates.mockResolvedValueOnce([]);
    mockSetApprovedPersonaTemplates.mockResolvedValueOnce(["hotel_ayani"]);

    const approveRes = await PUT(
      makePutReq({ templateKey: "hotel_ayani", approved: true }),
      makeCtx("t1"),
    );
    expect(approveRes.status).toBe(200);
    expect(mockSetApprovedPersonaTemplates).toHaveBeenCalledWith("t1", ["hotel_ayani"]);
    const approveJson = await approveRes.json();
    expect(approveJson.approvedTemplateKeys).toEqual(["hotel_ayani"]);
    const approvedAyani = approveJson.templates.find(
      (t: { key: string }) => t.key === "hotel_ayani",
    );
    expect(approvedAyani).toMatchObject({
      isExclusive: true,
      isApprovedForTenant: true,
      canUseForTenant: true,
    });

    mockGetApprovedPersonaTemplates.mockResolvedValueOnce(["hotel_ayani"]);
    mockSetApprovedPersonaTemplates.mockResolvedValueOnce([]);

    const revokeRes = await PUT(
      makePutReq({ templateKey: "hotel_ayani", approved: false }),
      makeCtx("t1"),
    );
    expect(revokeRes.status).toBe(200);
    expect(mockSetApprovedPersonaTemplates).toHaveBeenCalledWith("t1", []);
    const revokeJson = await revokeRes.json();
    expect(revokeJson.approvedTemplateKeys).toEqual([]);
  });

  it("returns 400 for unknown template and 404 for missing tenant on PUT", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "admin1", role: "platform_admin", tenantId: null },
    });
    const unknownRes = await PUT(
      makePutReq({ templateKey: "tidak_ada", approved: true }),
      makeCtx("t1"),
    );
    expect(unknownRes.status).toBe(400);

    mockGetApprovedPersonaTemplates.mockResolvedValueOnce([]);
    mockSetApprovedPersonaTemplates.mockRejectedValueOnce(new Error("TENANT_NOT_FOUND"));
    const missingRes = await PUT(
      makePutReq({ templateKey: "hotel_ayani", approved: true }),
      makeCtx("missing"),
    );
    expect(missingRes.status).toBe(404);
  });

  it("returns 401/403 properly on PUT", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await PUT(makePutReq({ templateKey: "hotel_ayani", approved: true }), makeCtx("t1"))).status).toBe(401);

    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: DEFAULT_PLATFORM_DEMO_TENANT_ID },
    });
    expect((await PUT(makePutReq({ templateKey: "hotel_ayani", approved: true }), makeCtx("t1"))).status).toBe(403);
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
