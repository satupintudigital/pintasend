import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { syncLivechatWidgetToD1 } from "@/lib/inbox/livechatStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ getPersona: vi.fn() }));
vi.mock("@/lib/inbox/livechatStore", () => ({
  syncLivechatWidgetToD1: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;

function putReq(body: unknown): Request {
  return new Request("http://localhost/api/channels/livechat", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/channels/livechat persona", () => {
  beforeEach(() => vi.clearAllMocks());

  it("PUT rejects unknown persona", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue(null);
    const res = await PUT(putReq({ name: "Web", aiPersonaId: "p-x" }));
    expect(res.status).toBe(400);
  });

  it("PUT saves persona id and syncs widget", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue({ id: "p1" } as never);
    vi.mocked(queryOne).mockResolvedValue({
      id: "w1",
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
    } as never);
    vi.mocked(query).mockResolvedValue([] as never);
    const res = await PUT(putReq({ name: "Web", aiPersonaId: "p1" }));
    expect(res.status).toBe(200);
    expect(syncLivechatWidgetToD1).toHaveBeenCalledWith(
      expect.objectContaining({ aiPersonaId: "p1" }),
    );
  });

  it("GET returns aiPersonaId of the widget", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(queryOne).mockResolvedValue({
      id: "w1",
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
      name: "Web",
      allowedDomainsJson: "[]",
      themeJson: "{}",
      preChatFormJson: "{}",
      offlineMessage: "",
      isActive: true,
      aiPersonaId: "p1",
    } as never);
    const res = await GET();
    const json = (await res.json()) as { data: { aiPersonaId: string | null } };
    expect(res.status).toBe(200);
    expect(json.data.aiPersonaId).toBe("p1");
  });
});
