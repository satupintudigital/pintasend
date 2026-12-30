import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";
import { auth } from "@/lib/auth";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn(), queryChatD1One: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ getPersona: vi.fn() }));
vi.mock("@/lib/inbox/conversationStore", () => ({ setConversationPersona: vi.fn() }));
vi.mock("@/lib/inbox/memberAccess", () => ({
  readMemberAccessCache: vi.fn().mockResolvedValue(null),
  writeMemberAccessCache: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;

function req(body: unknown): Request {
  return new Request("http://localhost/api/inbox/conversations/c1/persona", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ id: "c1" }) };

describe("PATCH /api/inbox/conversations/[id]/persona", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(req({ personaId: "p1" }), ctx);
    expect(res.status).toBe(401);
  });

  it("rejects persona from another tenant", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(null as never);
    vi.mocked(queryOne).mockResolvedValue({
      id: "c1",
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
    } as never);
    vi.mocked(getPersona).mockResolvedValue(null);
    const res = await PATCH(req({ personaId: "p-other" }), ctx);
    expect(res.status).toBe(400);
    expect(setConversationPersona).not.toHaveBeenCalled();
  });

  it("sets persona null and returns ok", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(null as never);
    vi.mocked(queryOne).mockResolvedValue({
      id: "c1",
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
    } as never);
    vi.mocked(setConversationPersona).mockResolvedValue(true);
    const res = await PATCH(req({ personaId: null }), ctx);
    expect(res.status).toBe(200);
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: null,
    });
  });
});
