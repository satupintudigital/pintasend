import { z } from "zod";
import { auth } from "@/lib/auth";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import {
  countTenantAdmins,
  deleteUser,
  getUserInTenant,
  updateUserProfile,
} from "@/lib/authStore";
import { recordAuditFromSession } from "@/lib/audit";

const PLATFORM_MANAGEABLE_ROLES = ["member", "tenant_admin", "owner"] as const;

const patchTenantUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama wajib diisi")
      .max(60, "Nama maksimal 60 karakter")
      .optional(),
    role: z
      .enum(PLATFORM_MANAGEABLE_ROLES, {
        message: "Role tidak valid — hanya member, tenant_admin, atau owner.",
      })
      .optional(),
  })
  .refine((v) => v.name !== undefined || v.role !== undefined, {
    message: "Minimal satu field (name atau role) wajib diisi.",
  });

function isAdminRole(role: string): boolean {
  return role === "tenant_admin" || role === "owner";
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  const session = await auth();
  if (!session?.user) return apiError(401, "Unauthorized");
  if (session.user.role !== "platform_admin") {
    return apiError(403, "Forbidden — khusus platform admin");
  }

  const { id, userId } = await params;
  const parsed = await parseJsonBody(req, patchTenantUserSchema);
  if (!parsed.ok) return parsed.response;

  const { name, role } = parsed.data;

  try {
    const existing = await getUserInTenant(userId, id);
    if (!existing) {
      return apiError(404, "User tidak ditemukan di tenant ini.");
    }

    if (role !== undefined && role === "member" && isAdminRole(existing.role)) {
      const adminCount = await countTenantAdmins(id);
      if (adminCount <= 1) {
        return apiError(
          409,
          "Tidak dapat menurunkan admin/owner terakhir pada tenant ini.",
        );
      }
    }

    const result = await updateUserProfile(userId, id, {
      ...(name !== undefined ? { name } : {}),
      ...(role !== undefined ? { role } : {}),
    });
    if (!result.updated || !result.user) {
      return apiError(404, "User tidak ditemukan di tenant ini.");
    }

    await recordAuditFromSession(session, {
      tenantId: id,
      action: "user.update",
      targetType: "user",
      targetId: userId,
      meta: {
        ...(name !== undefined ? { name } : {}),
        ...(role !== undefined ? { role } : {}),
        by: "platform",
      },
    });

    return apiOk({ ok: true, user: result.user, d1Ok: result.d1Ok });
  } catch (e) {
    console.error("platform/tenants/[id]/users/[userId] PATCH:", e);
    return apiError(500, "Gagal memperbarui user");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  const session = await auth();
  if (!session?.user) return apiError(401, "Unauthorized");
  if (session.user.role !== "platform_admin") {
    return apiError(403, "Forbidden — khusus platform admin");
  }

  const { id, userId } = await params;
  if (session.user.id === userId) {
    return apiError(400, "Tidak dapat menghapus akun sendiri.");
  }

  try {
    const existing = await getUserInTenant(userId, id);
    if (!existing) {
      return apiError(404, "User tidak ditemukan di tenant ini.");
    }

    if (isAdminRole(existing.role)) {
      const adminCount = await countTenantAdmins(id);
      if (adminCount <= 1) {
        return apiError(
          409,
          "Tidak dapat menghapus admin/owner terakhir pada tenant ini.",
        );
      }
    }

    const result = await deleteUser(userId, id);
    if (!result.deleted) {
      return apiError(404, "User tidak ditemukan di tenant ini.");
    }

    await recordAuditFromSession(session, {
      tenantId: id,
      action: "user.delete",
      targetType: "user",
      targetId: userId,
      meta: {
        email: existing.email,
        role: existing.role,
        by: "platform",
      },
    });

    return apiOk({ ok: true, d1Ok: result.d1Ok });
  } catch (e) {
    console.error("platform/tenants/[id]/users/[userId] DELETE:", e);
    return apiError(500, "Gagal menghapus user");
  }
}
