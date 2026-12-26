import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

import { query, queryOne } from "@/lib/db";
import {
  createNotificationTemplate,
  generateWebhookToken,
  getNotificationTemplateByWebhookToken,
  rotateNotificationWebhookToken,
} from "./store";

const mockRow = (over: Record<string, unknown> = {}) => ({
  id: "tpl-1",
  tenantId: "t-1",
  slug: "otp-login",
  name: "OTP Login",
  presetKey: "otp_login",
  category: "security",
  bodyTemplate: "Kode {{otp_code}}",
  variablesJson: JSON.stringify([{ key: "otp_code", sample: "123456", required: true }]),
  targetMode: "dynamic",
  defaultTarget: null,
  defaultDeviceId: null,
  mentionsJson: "[]",
  isSensitive: true,
  aiFollowUpEnabled: false,
  aiPersonaId: null,
  aiContextTemplate: null,
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
  ...over,
});

describe("notification store", () => {
  beforeEach(() => vi.clearAllMocks());

  it("generates whk_ token with SHA-256 hash and 8-char prefix", async () => {
    const t = await generateWebhookToken();
    expect(t.rawToken.startsWith("whk_")).toBe(true);
    expect(t.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(t.tokenPrefix).toBe(t.rawToken.slice(0, 12));
  });

  it("forces aiFollowUpEnabled=false when preset is sensitive", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(mockRow());
    await createNotificationTemplate("t-1", {
      slug: "otp-login",
      name: "OTP Login",
      presetKey: "otp_login",
      category: "security",
      bodyTemplate: "Kode {{otp_code}}",
      targetMode: "dynamic",
      isSensitive: false,
      aiFollowUpEnabled: true,
      aiPersonaId: "persona-1",
      aiContextTemplate: "OTP {{otp_code}}",
    });
    const params = vi.mocked(queryOne).mock.calls[0]?.[1] as unknown[];
    // isSensitive=true, aiFollowUpEnabled=false, aiPersonaId=null, aiContextTemplate=null
    expect(params[12]).toBe(true);
    expect(params[13]).toBe(false);
    expect(params[14]).toBeNull();
    expect(params[15]).toBeNull();
  });

  it("rejects invalid webhook token prefix before DB query", async () => {
    const res = await getNotificationTemplateByWebhookToken("invalid");
    expect(res).toBeNull();
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("rotates webhook token and updates hash+prefix", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(mockRow({ webhookTokenPrefix: "whk_new12345" }));
    const res = await rotateNotificationWebhookToken("t-1", "tpl-1");
    expect(res?.webhookToken.startsWith("whk_")).toBe(true);
    expect(queryOne).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
  });
});
