import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { POST } from "./route";
import {
  issueCommerceConnectToken,
  issueConnectToken,
} from "@/lib/nalaniagaSso";

const tenantMock = vi.fn();
const upsertConnectorMock = vi.fn();
const getBotConfigMock = vi.fn();
const upsertBotConfigMock = vi.fn();

vi.mock("@/lib/tenantStore", () => ({
  findOrCreateTenantByNalaniaga: (...a: unknown[]) => tenantMock(...a),
}));
vi.mock("@/lib/integrations/nalaniaga/connectorStore", () => ({
  upsertCommerceConnector: (...a: unknown[]) => upsertConnectorMock(...a),
}));
vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: (...a: unknown[]) => getBotConfigMock(...a),
  upsertAiBotConfig: (...a: unknown[]) => upsertBotConfigMock(...a),
}));

const fakeKv = {
  store: new Map<string, string>(),
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string) => {
    fakeKv.store.set(k, v);
  }),
};

vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`unexpected binding: ${name}`);
  }),
}));

function postJson(body: Record<string, unknown>, headers?: Record<string, string>) {
  return POST(
    new Request("http://x/api/connect/commerce", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const sampleClaims = {
  purpose: "commerce_connect" as const,
  storeId: "store-1",
  storeName: "Toko Maju",
  storeSlug: "toko-maju",
  storefrontBaseUrl: "https://toko-maju.nalaniaga.id",
  apiBaseUrl: "https://toko-maju.nalaniaga.id/api/commerce/v1",
  commerceApiKey: "nn_live_secret_123456",
  keyPrefix: "nn_live_secr",
  returnUrl: "https://toko-maju.nalaniaga.id/admin/integrations",
  jti: "jti-commerce-1",
};

beforeEach(() => {
  process.env.NALANIAGA_SSO_SECRET = "test-sso-secret-32-chars-minimum!!";
  vi.clearAllMocks();
  fakeKv.store.clear();
  tenantMock.mockResolvedValue({ id: "ten-1" });
  upsertConnectorMock.mockResolvedValue({
    provider: "nalaniaga",
    isEnabled: true,
    config: {
      storeId: sampleClaims.storeId,
      storeSlug: sampleClaims.storeSlug,
      storefrontBaseUrl: sampleClaims.storefrontBaseUrl,
      apiBaseUrl: sampleClaims.apiBaseUrl,
      apiKeyPrefix: "nn_live_secr",
      attachToPersonaKeys: ["toko_online"],
    },
  });
  getBotConfigMock.mockResolvedValue({
    tenantId: "ten-1",
    templateKey: "toko_online",
    enabledIntegrations: [],
  });
  upsertBotConfigMock.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/connect/commerce", () => {
  it("returns 401 for invalid token or wrong purpose token", async () => {
    const resInvalid = await postJson({ token: "not-a-jwt" });
    expect(resInvalid.status).toBe(401);

    const wrongPurposeToken = await issueConnectToken({
      storeId: "store-1",
      storeName: "Toko Maju",
      callbackUrl: "https://toko-maju.nalaniaga.id/callback",
      webhookUrl: "https://toko-maju.nalaniaga.id/webhook",
      jti: "jti-wrong-purpose",
    });
    const resWrong = await postJson({ token: wrongPurposeToken });
    expect(resWrong.status).toBe(401);
  });

  it("returns 200 on valid token and provisions connector + attaches integration", async () => {
    const token = await issueCommerceConnectToken(sampleClaims);
    const res = await postJson({ token });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      tenantId: "ten-1",
      storeSlug: "toko-maju",
      keyPrefix: "nn_live_secr",
      returnUrl: "https://toko-maju.nalaniaga.id/admin/integrations",
    });
    expect(tenantMock).toHaveBeenCalledWith("store-1", "Toko Maju");
    expect(upsertConnectorMock).toHaveBeenCalledWith("ten-1", "nalaniaga", {
      isEnabled: true,
      config: {
        storeId: "store-1",
        storeSlug: "toko-maju",
        storefrontBaseUrl: "https://toko-maju.nalaniaga.id",
        apiBaseUrl: "https://toko-maju.nalaniaga.id/api/commerce/v1",
        attachToPersonaKeys: ["toko_online"],
      },
      apiKey: "nn_live_secret_123456",
    });
    expect(upsertBotConfigMock).toHaveBeenCalledWith(
      "ten-1",
      expect.objectContaining({
        templateKey: "toko_online",
        enabledIntegrations: ["nalaniaga"],
      }),
    );
  });

  it("returns 409 on replayed jti", async () => {
    const token = await issueCommerceConnectToken(sampleClaims);
    const first = await postJson({ token });
    expect(first.status).toBe(200);

    const second = await postJson({ token });
    expect(second.status).toBe(409);
  });
});
