import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  cancelPlatformBroadcast,
  deleteOrCancelPlatformBroadcast,
  getPlatformBroadcast,
  startPlatformBroadcast,
  updatePlatformBroadcastDraft,
} from "@/lib/platformBroadcast";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError, parseJsonBody } from "@/lib/api/validate";
import {
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  forbidden,
  type SessionLike,
} from "@/lib/abac";

const patchBroadcastSchema = z
  .object({
    name: z.string().trim().min(1, "Nama broadcast wajib diisi").max(160).optional(),
    messageBody: z.string().trim().min(1, "Isi pesan wajib diisi").max(4096).optional(),
    targetMode: z.enum(["ready_devices", "tenant_ids"]).optional(),
    tenantIds: z.array(z.string().trim().min(1)).optional(),
    scheduledAt: z.union([z.string().datetime({ offset: true }), z.null()]).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.messageBody !== undefined ||
      v.targetMode !== undefined ||
      v.tenantIds !== undefined ||
      v.scheduledAt !== undefined,
    { message: "Tidak ada field valid untuk diubah" },
  );

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

// Detail broadcast + ringkasan job per status.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  try {
    const bc = await getPlatformBroadcast(id);
    if (!bc) return Response.json({ error: "Broadcast tidak ditemukan" }, { status: 404 });
    return Response.json({ broadcast: bc });
  } catch (e) {
    console.error("platform/broadcasts/[id] GET:", e);
    return Response.json({ error: "Gagal memuat broadcast" }, { status: 500 });
  }
}

// Start (draft → snapshot job) / cancel (running) broadcast.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "start" && action !== "cancel") {
    return Response.json({ error: 'action harus "start" atau "cancel"' }, { status: 400 });
  }

  try {
    if (action === "start") {
      const res = await startPlatformBroadcast(id);
      if (!res.ok) {
        return Response.json({ error: res.reason ?? "Gagal start" }, { status: 400 });
      }
      await recordAuditFromSession(session, {
        tenantId: null,
        action: "broadcast.start",
        targetType: "broadcast",
        targetId: id,
        meta: { jobs: res.jobs ?? 0 },
      });
      return Response.json({ ok: true, jobs: res.jobs });
    }
    const res = await cancelPlatformBroadcast(id);
    if (!res.ok) {
      return Response.json({ error: res.reason ?? "Gagal cancel" }, { status: 400 });
    }
    await recordAuditFromSession(session, {
      tenantId: null,
      action: "broadcast.cancel",
      targetType: "broadcast",
      targetId: id,
    });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("platform/broadcasts/[id] POST:", e);
    return Response.json({ error: "Gagal memproses broadcast" }, { status: 500 });
  }
}

// Update broadcast (khusus status draft) — platform_admin.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const parsed = await parseJsonBody(req, patchBroadcastSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  try {
    const res = await updatePlatformBroadcastDraft(id, parsed.data);
    if (!res.ok) {
      if (res.reason === "not_found") {
        return apiError(404, "Broadcast tidak ditemukan");
      }
      return apiError(
        409,
        `Broadcast berstatus '${res.status ?? "non-draft"}' — hanya draft yang bisa diubah`,
      );
    }

    await recordAuditFromSession(session, {
      tenantId: null,
      action: "broadcast.update",
      targetType: "broadcast",
      targetId: id,
      meta: parsed.data,
    });

    return Response.json({ ok: true, id: res.id });
  } catch (e) {
    console.error("platform/broadcasts/[id] PATCH:", e);
    return apiError(500, "Gagal memperbarui broadcast");
  }
}

// Hapus broadcast draft (hard-delete) atau batalkan running/scheduled (soft-cancel).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  try {
    const res = await deleteOrCancelPlatformBroadcast(id);
    if (!res.ok) {
      if (res.reason === "not_found") {
        return apiError(404, "Broadcast tidak ditemukan");
      }
      return apiError(
        409,
        `Broadcast berstatus '${res.status ?? "unknown"}' tidak dapat dihapus atau dibatalkan`,
      );
    }

    await recordAuditFromSession(session, {
      tenantId: null,
      action: res.mode === "deleted" ? "broadcast.delete" : "broadcast.cancel",
      targetType: "broadcast",
      targetId: id,
      meta: { mode: res.mode },
    });

    return Response.json({ ok: true, mode: res.mode });
  } catch (e) {
    console.error("platform/broadcasts/[id] DELETE:", e);
    return apiError(500, "Gagal menghapus/membatalkan broadcast");
  }
}
