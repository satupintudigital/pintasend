import { describe, expect, it } from "vitest";
import { pickAgentForRouting } from "./routing";

describe("pickAgentForRouting", () => {
  const members = [
    { userId: "u1", availability: "online" },
    { userId: "u2", availability: "online" },
    { userId: "u3", availability: "offline" },
  ];

  it("manual tidak pernah memilih agen", () => {
    expect(pickAgentForRouting({ strategy: "manual", members })).toBeNull();
  });

  it("round_robin memilih agen online berikutnya setelah lastAssignedUserId", () => {
    expect(
      pickAgentForRouting({ strategy: "round_robin", members, lastAssignedUserId: "u1" }),
    ).toBe("u2");
    expect(
      pickAgentForRouting({ strategy: "round_robin", members, lastAssignedUserId: "u2" }),
    ).toBe("u1");
    expect(pickAgentForRouting({ strategy: "round_robin", members })).toBe("u1");
  });

  it("round_robin fallback ke semua member bila tidak ada yang online", () => {
    const offline = [
      { userId: "u1", availability: "offline" },
      { userId: "u2", availability: "offline" },
    ];
    expect(pickAgentForRouting({ strategy: "round_robin", members: offline, lastAssignedUserId: "u1" })).toBe(
      "u2",
    );
  });

  it("least_busy memilih agen dengan beban paling sedikit", () => {
    expect(
      pickAgentForRouting({
        strategy: "least_busy",
        members,
        openCounts: { u1: 5, u2: 2 },
      }),
    ).toBe("u2");
    expect(
      pickAgentForRouting({
        strategy: "least_busy",
        members,
        openCounts: { u1: 1, u2: 3 },
      }),
    ).toBe("u1");
  });
});
