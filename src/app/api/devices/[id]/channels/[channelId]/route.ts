import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { queryD1One } from "@/lib/d1";
import { gateway, GatewayError } from "@/lib/gateway";
import { assertTenantCanOperate } from "@/lib/tenantGate";

const UNSUPPORTED_MESSAGE = "Gateway belum mendukung ubah/hapus channel WhatsApp";

function unsupportedResponse(): NextResponse {
  return NextResponse.json(
    { ok: false, code: "GATEWAY_UNSUPPORTED", error: UNSUPPORTED_MESSAGE },
    { status: 501 },
  );
}

const patchChannelSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama channel wajib diisi")
      .max(120, "Nama channel maksimal 120 karakter")
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, "Deskripsi channel maksimal 500 karakter")
      .optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, {
    message: "Minimal satu field (name atau description) harus diisi.",
  });

type GatewayChannelMutations = typeof gateway & {
  updateChannel?: (
    sessionId: string,
    channelId: string,
    body: { name?: string; description?: string },
  ) => Promise<unknown>;
  deleteChannel?: (sessionId: string, channelId: string) => Promise<unknown>;
};

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; channelId: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return apiError(401, "Unauthorized");
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengelola channel device");
  }

  const gate = await assertTenantCanOperate(tenantId);
  if (!gate.ok) {
    return apiError(403, gate.error);
  }

  const { id, channelId: rawChannelId } = await params;
  const deviceId = id?.trim() ?? "";
  const channelId = rawChannelId?.trim() ?? "";
  if (!deviceId || !channelId) {
    return apiError(400, "ID device dan channel wajib diisi.");
  }

  const parsed = await parseJsonBody(req, patchChannelSchema);
  if (!parsed.ok) return parsed.response;

  const device = await queryD1One<{ id: string; sessionId: string; status: string }>(
    "SELECT id, sessionId, status FROM Device WHERE id = ? AND tenantId = ?",
    [deviceId, tenantId],
  );
  if (!device) return apiError(404, "Device tidak ditemukan");

  const gw = gateway as GatewayChannelMutations;
  if (typeof gw.updateChannel !== "function") {
    return unsupportedResponse();
  }
  if (device.status !== "ready") {
    return apiError(409, "Device tidak siap");
  }

  try {
    const channel = await gw.updateChannel(device.sessionId, channelId, parsed.data);
    return apiOk({ ok: true, channel });
  } catch (e) {
    if (e instanceof GatewayError && (e.status === 404 || e.status === 501)) {
      return unsupportedResponse();
    }
    return apiError(502, "Gagal mengubah channel");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; channelId: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return apiError(401, "Unauthorized");
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengelola channel device");
  }

  const gate = await assertTenantCanOperate(tenantId);
  if (!gate.ok) {
    return apiError(403, gate.error);
  }

  const { id, channelId: rawChannelId } = await params;
  const deviceId = id?.trim() ?? "";
  const channelId = rawChannelId?.trim() ?? "";
  if (!deviceId || !channelId) {
    return apiError(400, "ID device dan channel wajib diisi.");
  }

  const device = await queryD1One<{ id: string; sessionId: string; status: string }>(
    "SELECT id, sessionId, status FROM Device WHERE id = ? AND tenantId = ?",
    [deviceId, tenantId],
  );
  if (!device) return apiError(404, "Device tidak ditemukan");

  const gw = gateway as GatewayChannelMutations;
  if (typeof gw.deleteChannel !== "function") {
    return unsupportedResponse();
  }
  if (device.status !== "ready") {
    return apiError(409, "Device tidak siap");
  }

  try {
    await gw.deleteChannel(device.sessionId, channelId);
    return apiOk({ ok: true });
  } catch (e) {
    if (e instanceof GatewayError && (e.status === 404 || e.status === 501)) {
      return unsupportedResponse();
    }
    return apiError(502, "Gagal menghapus channel");
  }
}
