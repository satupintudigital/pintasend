import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn().mockResolvedValue([]),
  queryD1One: vi.fn().mockResolvedValue(undefined),
}));

import { queryD1, queryD1One } from "@/lib/d1";
import { query, queryOne } from "@/lib/db";
import {
  createNotificationTemplate,
  deleteNotificationTemplate,
  generateWebhookToken,
  getNotificationTemplateByWebhookToken,
  listNotificationTemplates,
  recordNotificationTrigger,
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
  webhookTokenHash: "a".repeat(64),
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
  ...over,
});

describe("notification store (Neon main + D1 daily driver)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("generates whk_ token with SHA-256 hash and 8-char prefix", async () => {
    const t = await generateWebhookToken();
    expect(t.rawToken.startsWith("whk_")).toBe(true);
    expect(t.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(t.tokenPrefix).toBe(t.rawToken.slice(0, 12));
  });

  it("forces aiFollowUpEnabled=false when sensitive and writes through Neon -> D1", async () => {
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
    expect(queryD1).toHaveBeenCalledWith(
      expect.stringContaining("INSERT OR REPLACE INTO NotificationTemplate"),
      expect.any(Array),
    );
  });

  it("rejects static targetMode without defaultTarget", async () => {
    await expect(
      createNotificationTemplate("t-1", {
        slug: "iot-down",
        name: "IoT Down",
        bodyTemplate: "Alert {{x}}",
        targetMode: "group",
        defaultTarget: "",
      }),
    ).rejects.toThrow("INVALID_TARGET");
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("reads exclusively from D1 (0 Neon queries)", async () => {
    vi.mocked(queryD1).mockResolvedValueOnce([mockRow({ isSensitive: 1, isActive: 1 })]);
    const list = await listNotificationTemplates("t-1");
    expect(list).toHaveLength(1);
    expect(query).not.toHaveBeenCalled();
    expect(queryOne).not.toHaveBeenCalled();

    const validToken = "whk_" + "a".repeat(32);
    vi.mocked(queryD1One).mockResolvedValueOnce(mockRow({ isSensitive: 0, isActive: 1 }));
    const found = await getNotificationTemplateByWebhookToken(validToken);
    expect(found?.slug).toBe("otp-login");
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("rejects invalid webhook token prefix before DB query", async () => {
    const res = await getNotificationTemplateByWebhookToken("invalid");
    expect(res).toBeNull();
    expect(queryD1One).not.toHaveBeenCalled();
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("rotates webhook token in Neon and clones to D1", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(mockRow({ webhookTokenPrefix: "whk_new12345" }));
    const res = await rotateNotificationWebhookToken("t-1", "tpl-1");
    expect(res?.webhookToken.startsWith("whk_")).toBe(true);
    expect(queryOne).toHaveBeenCalledTimes(1);
    expect(queryD1).toHaveBeenCalledWith(
      expect.stringContaining("INSERT OR REPLACE INTO NotificationTemplate"),
      expect.any(Array),
    );
  });

  it("deletes from Neon and removes replica from D1", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: "tpl-1" });
    const ok = await deleteNotificationTemplate("t-1", "tpl-1");
    expect(ok).toBe(true);
    expect(queryD1).toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM NotificationTemplate"),
      ["tpl-1", "t-1"],
    );
  });

  it("records trigger stats on D1 only (0 Neon writes)", async () => {
    await recordNotificationTrigger("tpl-1");
    expect(queryD1).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE NotificationTemplate SET lastTriggeredAt"),
      expect.arrayContaining(["tpl-1"]),
    );
    expect(query).not.toHaveBeenCalled();
    expect(queryOne).not.toHaveBeenCalled();
  });
});
