import { describe, expect, it } from "vitest";
import { evaluateOperatorSendGate } from "./sendGate";

const member = { id: "m1", role: "member" };
const supervisor = { id: "s1", role: "supervisor" };
const platformAdmin = { id: "p1", role: "platform_admin" };

describe("evaluateOperatorSendGate", () => {
  it("blocks resolved conversations even for the assigned agent", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "m1", status: "resolved", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });

  it("allows the assigned agent regardless of role or waiting request", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "m1", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(supervisor, { assignedAgentId: "s1", status: "pending", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
  });

  it("blocks unassigned operators and other agents' conversations, even supervisors", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(supervisor, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "not_owner" });
  });

  it("allows exactly the first reply on an unassigned conversation with an open waiting request", () => {
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "pending", hasWaitingRequest: true }),
    ).toEqual({ allowed: true });
    // Waiting request does not rescue another agent's conversation or a resolved one.
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: "u2", status: "open", hasWaitingRequest: true }),
    ).toEqual({ allowed: false, reason: "not_owner" });
    expect(
      evaluateOperatorSendGate(member, { assignedAgentId: null, status: "resolved", hasWaitingRequest: true }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });

  it("exempts platform_admin from the assignment requirement but not from resolved", () => {
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: null, status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: "u2", status: "open", hasWaitingRequest: false }),
    ).toEqual({ allowed: true });
    expect(
      evaluateOperatorSendGate(platformAdmin, { assignedAgentId: null, status: "resolved", hasWaitingRequest: false }),
    ).toEqual({ allowed: false, reason: "resolved" });
  });
});
