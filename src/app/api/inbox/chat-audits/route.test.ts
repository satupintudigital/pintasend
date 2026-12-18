import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireInboxPrincipal, mockListChatAudits, mockRunTenantChatAudit } = vi.hoisted(() => ({
  mockRequireInboxPrincipal: vi.fn(),
  mockListChatAudits: vi.fn(),
  mockRunTenantChatAudit: vi.fn(),
}));

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: mockRequireInboxPrincipal,
}));

vi.mock("@/lib/ai/chatAudit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/chatAudit")>();
  return {
    ...actual,
    listChatAudits: mockListChatAudits,
    runTenantChatAudit: mockRunTenantChatAudit,
  };
});

import { GET, POST } from "./route";

describe("/api/inbox/chat-audits RBAC", () => {
  beforeEach(() => vi.clearAllMocks());

  it("blocks member and supervisor with 403 Forbidden", async () => {
    mockRequireInboxPrincipal.mockResolvedValueOnce({
      ok: true,
      principal: { id: "m1", tenantId: "t1", role: "member" },
    });
    const res1 = await GET(new Request("https://pintasend.test/api/inbox/chat-audits"));
    expect(res1.status).toBe(403);

    mockRequireInboxPrincipal.mockResolvedValueOnce({
      ok: true,
      principal: { id: "s1", tenantId: "t1", role: "supervisor" },
    });
    const res2 = await POST();
    expect(res2.status).toBe(403);
    expect(mockListChatAudits).not.toHaveBeenCalled();
  });

  it("allows owner to read and trigger chat audits", async () => {
    mockRequireInboxPrincipal.mockResolvedValue({
      ok: true,
      principal: { id: "o1", tenantId: "t1", role: "owner" },
    });
    mockListChatAudits.mockResolvedValueOnce({
      summary: { totalAudited: 1, neglectedLeads: 1, needsImprovement: 0, avgScore: 40 },
      byOperator: [],
      items: [],
    });
    const resGet = await GET(new Request("https://pintasend.test/api/inbox/chat-audits"));
    expect(resGet.status).toBe(200);

    mockRunTenantChatAudit.mockResolvedValueOnce({ audited: 2, intervalMs: 60_000 });
    const resPost = await POST();
    expect(resPost.status).toBe(200);
  });
});
