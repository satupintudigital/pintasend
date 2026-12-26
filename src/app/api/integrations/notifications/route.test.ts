import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/notifications/store", () => ({
  listNotificationTemplates: vi.fn(),
  createNotificationTemplate: vi.fn(),
  getNotificationTemplateById: vi.fn(),
  updateNotificationTemplate: vi.fn(),
  deleteNotificationTemplate: vi.fn(),
  rotateNotificationWebhookToken: vi.fn(),
}));
vi.mock("@/lib/notifications/execute", () => ({
  executeNotificationTemplate: vi.fn(),
}));
vi.mock("@/lib/listGroups", () => ({
  executeListGroups: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { executeListGroups } from "@/lib/listGroups";
import { executeNotificationTemplate } from "@/lib/notifications/execute";
import {
  createNotificationTemplate,
  deleteNotificationTemplate,
  getNotificationTemplateById,
  listNotificationTemplates,
  rotateNotificationWebhookToken,
  updateNotificationTemplate,
} from "@/lib/notifications/store";
import { GET, POST } from "./route";
import { DELETE as DELETE_BY_ID, GET as GET_BY_ID, PATCH as PATCH_BY_ID } from "./[id]/route";
import { POST as ROTATE_TOKEN } from "./[id]/rotate-token/route";
import { POST as TEST_TEMPLATE } from "./[id]/test/route";
import { GET as GET_GROUPS } from "./groups/route";

const ownerSession = {
  user: { id: "u-1", email: "owner@x.id", name: "Owner", role: "owner", tenantId: "t-1" },
};

const adminSession = {
  user: { id: "u-2", email: "admin@x.id", name: "Admin", role: "tenant_admin", tenantId: "t-1" },
};

const sampleTemplate = {
  id: "tpl-1",
  tenantId: "t-1",
  slug: "iot-down",
  name: "IoT Down",
  presetKey: "iot_down" as const,
  category: "alert" as const,
  bodyTemplate: "Device {{device_name}} {{status}}",
  variables: [
    { key: "device_name", sample: "Sensor-A", required: true },
    { key: "status", sample: "DOWN", required: false },
  ],
  targetMode: "group" as const,
  defaultTarget: "120363@g.us",
  defaultDeviceId: "dev-1",
  mentions: [],
  isSensitive: false,
  aiFollowUpEnabled: true,
  aiPersonaId: null,
  aiContextTemplate: null,
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

describe("Dashboard notification integration routes", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("GET /api/integrations/notifications", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null as never);
      const res = await GET();
      expect(res.status).toBe(401);
    });

    it("returns 403 when role is not owner", async () => {
      vi.mocked(auth).mockResolvedValueOnce(adminSession as never);
      const res = await GET();
      expect(res.status).toBe(403);
    });

    it("returns 200 with templates list for owner", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(listNotificationTemplates).mockResolvedValueOnce([sampleTemplate]);

      const res = await GET();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, templates: [sampleTemplate] });
      expect(listNotificationTemplates).toHaveBeenCalledWith("t-1");
    });
  });

  describe("POST /api/integrations/notifications", () => {
    it("returns 201 with { ok: true, template, webhookToken } for owner", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(createNotificationTemplate).mockResolvedValueOnce({
        template: sampleTemplate,
        webhookToken: "whk_secret_token",
      });

      const req = new Request("http://localhost/api/integrations/notifications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "iot-down",
          name: "IoT Down",
          bodyTemplate: "Device {{device_name}} {{status}}",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        ok: true,
        template: sampleTemplate,
        webhookToken: "whk_secret_token",
      });
    });

    it("returns 400 on invalid slug", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(createNotificationTemplate).mockRejectedValueOnce(new Error("INVALID_SLUG"));

      const req = new Request("http://localhost/api/integrations/notifications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "BAD SLUG!",
          name: "Bad",
          bodyTemplate: "Hello",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("returns 409 on duplicate slug (code 23505)", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(createNotificationTemplate).mockRejectedValueOnce(
        Object.assign(new Error("duplicate key value"), { code: "23505" }),
      );

      const req = new Request("http://localhost/api/integrations/notifications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "iot-down",
          name: "IoT Down",
          bodyTemplate: "Hello",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(409);
    });
  });

  describe("/api/integrations/notifications/[id]", () => {
    it("GET returns 404 when missing and 200 when found", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(getNotificationTemplateById).mockResolvedValueOnce(null);
      const res404 = await GET_BY_ID(new Request("http://localhost/api/integrations/notifications/missing"), {
        params: Promise.resolve({ id: "missing" }),
      });
      expect(res404.status).toBe(404);

      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(getNotificationTemplateById).mockResolvedValueOnce(sampleTemplate);
      const res200 = await GET_BY_ID(new Request("http://localhost/api/integrations/notifications/tpl-1"), {
        params: Promise.resolve({ id: "tpl-1" }),
      });
      expect(res200.status).toBe(200);
      expect(await res200.json()).toEqual({ ok: true, template: sampleTemplate });
    });

    it("PATCH updates template and returns 409 on duplicate slug", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(updateNotificationTemplate).mockResolvedValueOnce({
        ...sampleTemplate,
        name: "Updated",
      });
      const res = await PATCH_BY_ID(
        new Request("http://localhost/api/integrations/notifications/tpl-1", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Updated" }),
        }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );
      expect(res.status).toBe(200);

      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(updateNotificationTemplate).mockRejectedValueOnce(
        Object.assign(new Error("duplicate"), { code: "23505" }),
      );
      const res409 = await PATCH_BY_ID(
        new Request("http://localhost/api/integrations/notifications/tpl-1", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slug: "existing" }),
        }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );
      expect(res409.status).toBe(409);
    });

    it("DELETE returns 404 when missing and 200 when deleted", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(deleteNotificationTemplate).mockResolvedValueOnce(false);
      const res404 = await DELETE_BY_ID(
        new Request("http://localhost/api/integrations/notifications/tpl-1", { method: "DELETE" }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );
      expect(res404.status).toBe(404);

      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(deleteNotificationTemplate).mockResolvedValueOnce(true);
      const res200 = await DELETE_BY_ID(
        new Request("http://localhost/api/integrations/notifications/tpl-1", { method: "DELETE" }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );
      expect(res200.status).toBe(200);
      expect(await res200.json()).toEqual({ ok: true });
    });
  });

  describe("POST /api/integrations/notifications/[id]/rotate-token", () => {
    it("rotates webhook token for owner", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(rotateNotificationWebhookToken).mockResolvedValueOnce({
        template: sampleTemplate,
        webhookToken: "whk_new_token",
      });

      const res = await ROTATE_TOKEN(
        new Request("http://localhost/api/integrations/notifications/tpl-1/rotate-token", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true,
        template: sampleTemplate,
        webhookToken: "whk_new_token",
      });
    });
  });

  describe("POST /api/integrations/notifications/[id]/test", () => {
    it("merges sample vars + body vars and calls executeNotificationTemplate with allowTargetOverride=true", async () => {
      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(getNotificationTemplateById).mockResolvedValueOnce(sampleTemplate);
      vi.mocked(executeNotificationTemplate).mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { ok: true, messageId: "m-1" },
      });

      const res = await TEST_TEMPLATE(
        new Request("http://localhost/api/integrations/notifications/tpl-1/test", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            vars: { status: "RECOVERED" },
            to: "6281234567890",
            deviceId: "dev-2",
          }),
        }),
        { params: Promise.resolve({ id: "tpl-1" }) },
      );

      expect(res.status).toBe(200);
      expect(executeNotificationTemplate).toHaveBeenCalledWith(
        sampleTemplate,
        {
          vars: { device_name: "Sensor-A", status: "RECOVERED" },
          to: "6281234567890",
          deviceId: "dev-2",
          allowTargetOverride: true,
        },
        expect.objectContaining({
          tenantId: "t-1",
          keyId: "dashboard:u-1",
        }),
      );
    });
  });

  describe("GET /api/integrations/notifications/groups", () => {
    it("enforces owner role and delegates to executeListGroups", async () => {
      vi.mocked(auth).mockResolvedValueOnce(adminSession as never);
      const res403 = await GET_GROUPS(
        new Request("http://localhost/api/integrations/notifications/groups"),
      );
      expect(res403.status).toBe(403);

      vi.mocked(auth).mockResolvedValueOnce(ownerSession as never);
      vi.mocked(executeListGroups).mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { ok: true, deviceId: "dev-1", count: 1, groups: [{ id: "120363@g.us", subject: "IT" }] },
      });

      const res = await GET_GROUPS(
        new Request("http://localhost/api/integrations/notifications/groups?deviceId=dev-1"),
      );
      expect(res.status).toBe(200);
      expect(executeListGroups).toHaveBeenCalledWith(
        { deviceId: "dev-1", limit: 50 },
        expect.objectContaining({ tenantId: "t-1", keyId: "dashboard:u-1" }),
      );
    });
  });
});
