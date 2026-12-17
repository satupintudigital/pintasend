/**
 * Gate otorisasi kirim pesan keluar operator pada inbox multi-agent.
 * Aturan (lihat docs/superpowers/specs/2026-12-17-operator-send-gate-design.md):
 * 1. Percakapan `resolved` tidak boleh dibalas (harus dibuka kembali).
 * 2. platform_admin dikecualikan dari syarat assignment (user-nya bisa jadi bukan
 *    anggota `User` tenant tujuan sehingga assignment tidak valid).
 * 3. Arm assignment: hanya agen yang ditugaskan pada percakapan.
 * 4. Arm permintaan user: satu balasan pertama pada percakapan unassigned dengan
 *    baris AgentWaitingQueue berstatus 'waiting' — pemanggil wajib meng-auto-claim
 *    percakapan kepada pengirim pada UPDATE pasca-kirim.
 */
export interface SendGateConv {
  assignedAgentId: string | null;
  status: string;
  /** EXISTS AgentWaitingQueue row with status = 'waiting' */
  hasWaitingRequest: boolean;
}

export type SendGateDecision =
  | { allowed: true }
  | { allowed: false; reason: "not_owner" | "resolved" };

export function evaluateOperatorSendGate(
  principal: { id: string; role: string },
  conv: SendGateConv,
): SendGateDecision {
  if (conv.status === "resolved") {
    return { allowed: false, reason: "resolved" };
  }
  if (principal.role === "platform_admin") {
    return { allowed: true };
  }
  if (conv.assignedAgentId === principal.id) {
    return { allowed: true };
  }
  if (conv.assignedAgentId === null && conv.hasWaitingRequest) {
    return { allowed: true };
  }
  return { allowed: false, reason: "not_owner" };
}

export const SEND_GATE_NOT_OWNER_MESSAGE =
  "Percakapan belum ditugaskan kepada Anda. Claim percakapan terlebih dahulu sebelum membalas pelanggan.";
export const SEND_GATE_RESOLVED_MESSAGE =
  "Percakapan sudah diselesaikan. Buka kembali percakapan sebelum membalas pelanggan.";
