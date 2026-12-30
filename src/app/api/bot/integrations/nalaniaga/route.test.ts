import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";

const mockAuth = vi.fn();
const mockGetConnector = vi.fn();
const mockUpsertConnector = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: (...args: unknown[]) => mockAuth(...args),
}));

vi.mock("@/lib/integrations/nalaniaga/connectorStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integrations/nalaniaga/connectorStore")>();
  return {
    ...actual,
    getCommerceConnector: (...args: unknown[]) => mockGetConnector(...args),
    upsertCommerceConnector: (...args: unknown[]) => mockUpsertConnector(...args),
    getNalaniagaConnector: (...args: unknown[]) => mockGetConnector(...args),
    upsertNalaniagaConnector: (...args: unknown[]) => mockUpsertConnector(...args),
  };
});

describe("/api/bot/integrations/nalaniaga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 when principal lacks bot:manage", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "agent", tenantId: "tenant-1" },
    });
    const res = await PUT(
      new Request("https://app.pintasend.id/api/bot/integrations/nalaniaga", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: true, config: {} }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 on invalid http:// URL", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: "tenant-1" },
    });
    const res = await PUT(
      new Request("https://app.pintasend.id/api/bot/integrations/nalaniaga", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isEnabled: true,
          config: {
            storeId: "store-1",
            storeSlug: "babykita",
            storefrontBaseUrl: "http://babykita.nalaniaga.id",
            apiBaseUrl: "https://api.nalaniaga.id",
            attachToPersonaKeys: ["toko_online"],
          },
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect(mockUpsertConnector).not.toHaveBeenCalled();
  });

  it("GET never exposes raw apiKey or apiKeyCipher", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: "tenant-1" },
    });
    mockGetConnector.mockResolvedValue({
      provider: "nalaniaga",
      isEnabled: true,
      config: {
        storeId: "01a00243-57f4-7267-a05c-6d38ec43cad1",
        storeSlug: "babykita",
        storefrontBaseUrl: "https://babykita.nalaniaga.id",
        apiBaseUrl: "https://api.nalaniaga.id",
        apiKeyCipher: "v1:secret-iv:secret-ct",
        apiKeyPrefix: "nl_sk_a1b2",
        attachToPersonaKeys: ["toko_online"],
      },
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.hasApiKey).toBe(true);
    expect(data.apiKeyPrefix).toBe("nl_sk_a1b2");
    expect(data.config.apiKeyCipher).toBeUndefined();
    expect(data.config.apiKey).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain("secret-ct");
  });

  it("returns 200 on valid PUT and persists connector config with optional apiKey", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", role: "owner", tenantId: "tenant-1" },
    });
    const config = {
      storeId: "01a00243-57f4-7267-a05c-6d38ec43cad1",
      storeSlug: "babykita",
      storefrontBaseUrl: "https://babykita.nalaniaga.id",
      apiBaseUrl: "https://api.nalaniaga.id",
      attachToPersonaKeys: ["toko_online"],
    };
    mockUpsertConnector.mockResolvedValue({
      provider: "nalaniaga",
      isEnabled: true,
      config: {
        ...config,
        apiKeyCipher: "v1:iv:ct",
        apiKeyPrefix: "nl_sk_dead",
      },
    });

    const res = await PUT(
      new Request("https://app.pintasend.id/api/bot/integrations/nalaniaga", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: true, apiKey: "nl_sk_deadbeef1234", config }),
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.isEnabled).toBe(true);
    expect(data.hasApiKey).toBe(true);
    expect(data.apiKeyPrefix).toBe("nl_sk_dead");
    expect(data.config).toEqual(config);
    expect(mockUpsertConnector).toHaveBeenCalledWith("tenant-1", "nalaniaga", {
      isEnabled: true,
      config,
      apiKey: "nl_sk_deadbeef1234",
    });
  });
});
