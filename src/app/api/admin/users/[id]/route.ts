import { z } from "zod";
import { auth } from "@/lib/auth";
import { canManageTenantMembers, parsePrincipal, unauthorized, forbidden, type SessionLike } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import {
  removeTenantMember,
  updateTenantMemberProfile,
  updateTenantMemberRole,
} from "@/lib/tenantMembers";
import { checkRateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import { recordAuditFromSession } from "@/lib/audit";

function requireMemberManager(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!canManageTenantMembers(p, p.tenantId)) {
    return forbidden("Forbidden — hanya owner atau tenant_admin");
  }
  return null;
}

const MANAGEABLE_ROLES = ["member", "supervisor", "tenant_admin"] as const;

const patchMemberSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama wajib diisi")
      .max(60, "Nama maksimal 60 karakter")
      .optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(120, "Email maksimal 120 karakter")
      .pipe(z.email("Email tidak valid"))
      .optional(),
    role: z
      .enum(MANAGEABLE_ROLES, {
        message: "Role tidak valid — hanya member, supervisor, atau tenant_admin.",
      })
      .optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.email !== undefined || v.role !== undefined,
    { message: "Minimal satu field (name, email, atau role) wajib diisi." },
  );

// Ubah profil/role user — tenant pemilik sesi.
// Body: { name?, email?, role? } (minimal satu field).
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const p = parsePrincipal(session) as NonNullable<ReturnType<typeof parsePrincipal>>;

  const rl = await checkRateLimit(`admin-user-patch:${p.tenantId}:${clientIp(req)}`, 60, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await params;
  const parsed = await parseJsonBody(req, patchMemberSchema);
  if (!parsed.ok) return parsed.response;

  const { name, email, role } = parsed.data;
  const roleOnly = name === undefined && email === undefined && role !== undefined;

  try {
    if (roleOnly) {
      const result = await updateTenantMemberRole(id, p.tenantId, role);
      if (!result.ok) {
        return apiError(result.status ?? 400, result.error ?? "Gagal mengubah role");
      }
      await recordAuditFromSession(session, {
        tenantId: p.tenantId,
        action: "user.role.update",
        targetType: "user",
        targetId: id,
        meta: { role },
      });
      return apiOk({ ok: true, role, d1Ok: result.data?.d1Ok });
    }

    const result = await updateTenantMemberProfile(id, p.tenantId, { name, email, role });
    if (!result.ok) {
      return apiError(result.status ?? 400, result.error ?? "Gagal memperbarui profil user");
    }
    await recordAuditFromSession(session, {
      tenantId: p.tenantId,
      action: "user.update",
      targetType: "user",
      targetId: id,
      meta: {
        ...(name !== undefined ? { name } : {}),
        ...(email !== undefined ? { email } : {}),
        ...(role !== undefined ? { role } : {}),
      },
    });
    return apiOk({
      ok: true,
      ...(role !== undefined ? { role } : {}),
      user: result.data?.user,
      d1Ok: result.data?.d1Ok,
    });
  } catch (e) {
    console.error("admin/users/[id] PATCH:", e);
    return apiError(500, "Gagal memperbarui user");
  }
}

// Hapus user dari tenant (bukan hapus diri sendiri / owner — dijaga service).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const p = parsePrincipal(session) as NonNullable<ReturnType<typeof parsePrincipal>>;

  const rl = await checkRateLimit(`admin-user-delete:${p.tenantId}:${clientIp(_req)}`, 30, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await params;
  try {
    const result = await removeTenantMember(id, p.tenantId, p);
    if (!result.ok) {
      return Response.json(
        { error: result.error ?? "Gagal menghapus user" },
        { status: result.status ?? 400 },
      );
    }
    await recordAuditFromSession(session, {
      tenantId: p.tenantId,
      action: "user.remove",
      targetType: "user",
      targetId: id,
    });
    return Response.json({ ok: true, d1Ok: result.data?.d1Ok });
  } catch (e) {
    console.error("admin/users/[id] DELETE:", e);
    return Response.json({ error: "Gagal menghapus user" }, { status: 500 });
  }
}
