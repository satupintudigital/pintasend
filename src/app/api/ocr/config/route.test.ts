import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  getOcrTenantConfig: vi.fn(),
  saveOcrTenantConfig: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));

vi.mock("@/lib/ocr/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ocr/config")>();
  return {
    ...actual,
    getOcrTenantConfig: (...args: unknown[]) => mocks.getOcrTenantConfig(...args),
    saveOcrTenantConfig: (...args: unknown[]) => mocks.saveOcrTenantConfig(...args),
  };
});

import { GET, PUT } from "./route";
import { getDefaultOcrTenantConfig } from "@/lib/ocr/config";

function makePrincipal(role: "member" | "supervisor" | "tenant_admin" | "owner" | "platform_admin" = "owner") {
  return {
    ok: true as const,
    principal: {
      id: "u1",
      email: "owner@example.com",
      name: "Owner",
      role,
      tenantId: "t-ocr-1",
    },
  };
}

function makePutRequest(body: unknown) {
  return new Request("http://localhost/api/ocr/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("GET /api/ocr/config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 200 with config (without anchorEmbedding) and presets for tenant member", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("member"));
    const cfg = getDefaultOcrTenantConfig("t-ocr-1");
    cfg.anchorEmbedding = new Float32Array([0.1, 0.2]);
    mocks.getOcrTenantConfig.mockResolvedValueOnce(cfg);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(mocks.getOcrTenantConfig).toHaveBeenCalledWith("t-ocr-1");

    const json = (await res.json()) as {
      ok: boolean;
      canManage: boolean;
      config: Record<string, unknown>;
      presets: Array<{ key: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.canManage).toBe(false);
    expect(json.config.tenantId).toBe("t-ocr-1");
    expect("anchorEmbedding" in json.config).toBe(false);
    expect(json.presets.map((p) => p.key)).toContain("dokumen_umum");
  });
});

describe("PUT /api/ocr/config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await PUT(makePutRequest({ businessName: "Toko Maju" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for member or supervisor roles", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("member"));
    const resMember = await PUT(makePutRequest({ businessName: "Toko Maju" }));
    expect(resMember.status).toBe(403);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("supervisor"));
    const resSupervisor = await PUT(makePutRequest({ businessName: "Toko Maju" }));
    expect(resSupervisor.status).toBe(403);
    expect(mocks.saveOcrTenantConfig).not.toHaveBeenCalled();
  });

  it("returns 400 on invalid JSON or validation error", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    const resBadJson = await PUT(makePutRequest("{not-json"));
    expect(resBadJson.status).toBe(400);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("tenant_admin"));
    const resBadStep = await PUT(makePutRequest({ wizardStep: 99 }));
    expect(resBadStep.status).toBe(400);
    expect(mocks.saveOcrTenantConfig).not.toHaveBeenCalled();
  });

  it("maps referenceFieldKey missing-in-stored-fields Error from saveOcrTenantConfig to HTTP 400", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.saveOcrTenantConfig.mockRejectedValueOnce(
      new Error('referenceFieldKey "kode_unik" tidak ditemukan dalam daftar fields.'),
    );

    const res = await PUT(makePutRequest({ referenceFieldKey: "kode_unik" }));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("referenceFieldKey");
  });

  it("returns 200 on valid update and ignores tenantId in body", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("platform_admin"));
    const saved = getDefaultOcrTenantConfig("t-ocr-1");
    saved.businessName = "Kampus Merdeka";
    saved.isActive = true;
    saved.wizardCompletedAt = "2026-12-28T10:00:00.000Z";
    saved.anchorEmbedding = new Float32Array([0.5, 0.5]);
    mocks.saveOcrTenantConfig.mockResolvedValueOnce(saved);

    const res = await PUT(
      makePutRequest({
        tenantId: "evil-other-tenant",
        businessName: "Kampus Merdeka",
        isActive: true,
        wizardCompleted: true,
        wizardStep: 5,
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.saveOcrTenantConfig).toHaveBeenCalledWith(
      "t-ocr-1",
      expect.objectContaining({
        businessName: "Kampus Merdeka",
        isActive: true,
        wizardCompleted: true,
        wizardStep: 5,
      }),
    );
    const json = (await res.json()) as {
      ok: boolean;
      config: Record<string, unknown>;
    };
    expect(json.ok).toBe(true);
    expect(json.config.tenantId).toBe("t-ocr-1");
    expect("anchorEmbedding" in json.config).toBe(false);
  });
});
