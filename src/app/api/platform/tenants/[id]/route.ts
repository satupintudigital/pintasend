import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  archiveTenant,
  DuplicateNalaniagaStoreIdError,
  getTenantDetail,
  updateTenant,
} from "@/lib/platform";
import { listUsersPaginated } from "@/lib/authStore";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";

const patchTenantSchema = z
  .object({
    name: z.string().trim().min(1, "Nama tenant wajib diisi").max(120, "Nama tenant maks. 120 karakter").optional(),
    nalaniagaStoreId: z
      .union([z.string().trim().min(1).max(120), z.null()])
      .optional(),
    catalogScope: z.enum(["umkm", "campus"]).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.nalaniagaStoreId !== undefined ||
      v.catalogScope !== undefined,
    {
      message: "Minimal satu field (name, nalaniagaStoreId, atau catalogScope) wajib diisi",
    },
  );

const deleteTenantSchema = z.object({
  confirmName: z.string().min(1, "Konfirmasi nama tenant wajib diisi"),
});

// Detail tenant + statistik + daftar user — khusus platform_admin.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await params;
  const tenant = await getTenantDetail(id);
  if (!tenant) return Response.json({ error: "Tenant tidak ditemukan" }, { status: 404 });

  const { users, total } = await listUsersPaginated({ limit: 100, tenantId: id });
  return Response.json({ tenant, users, total });
}

// Update profil tenant (name, nalaniagaStoreId) — khusus platform_admin.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return apiError(401, "Unauthorized");
  if (session.user.role !== "platform_admin") {
    return apiError(403, "Forbidden — khusus platform admin");
  }

  const parsed = await parseJsonBody(req, patchTenantSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  const patch: {
    name?: string;
    nalaniagaStoreId?: string | null;
    catalogScope?: "umkm" | "campus";
  } = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.nalaniagaStoreId !== undefined) {
    patch.nalaniagaStoreId = parsed.data.nalaniagaStoreId;
  }
  if (parsed.data.catalogScope !== undefined) {
    patch.catalogScope = parsed.data.catalogScope;
  }

  try {
    const tenant = await updateTenant(id, patch);
    if (!tenant) return apiError(404, "Tenant tidak ditemukan");

    await recordAuditFromSession(session, {
      tenantId: id,
      action: "tenant.update",
      targetType: "tenant",
      targetId: id,
      meta: patch,
    });

    return apiOk({ ok: true, tenant });
  } catch (e) {
    if (e instanceof DuplicateNalaniagaStoreIdError) {
      return apiError(409, e.message);
    }
    console.error("platform/tenants/[id] PATCH:", e);
    return apiError(500, "Gagal memperbarui tenant");
  }
}

// Soft-archive tenant dengan konfirmasi nama exact — khusus platform_admin.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return apiError(401, "Unauthorized");
  if (session.user.role !== "platform_admin") {
    return apiError(403, "Forbidden — khusus platform admin");
  }

  const parsed = await parseJsonBody(req, deleteTenantSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  if (session.user.tenantId === id) {
    return apiError(403, "Tidak dapat mengarsipkan tenant milik sendiri");
  }

  try {
    const tenant = await getTenantDetail(id);
    if (!tenant) return apiError(404, "Tenant tidak ditemukan");

    if (parsed.data.confirmName !== tenant.name) {
      return apiError(400, "Nama konfirmasi tidak cocok dengan nama tenant");
    }

    const res = await archiveTenant(id);
    if (!res.ok) {
      if (res.reason === "not_found") return apiError(404, "Tenant tidak ditemukan");
      return apiError(409, "Tenant sudah diarsipkan");
    }

    await recordAuditFromSession(session, {
      tenantId: id,
      action: "tenant.archive",
      targetType: "tenant",
      targetId: id,
      meta: { name: tenant.name, archivedAt: res.archivedAt },
    });

    return apiOk({ ok: true, archivedAt: res.archivedAt });
  } catch (e) {
    console.error("platform/tenants/[id] DELETE:", e);
    return apiError(500, "Gagal mengarsipkan tenant");
  }
}
