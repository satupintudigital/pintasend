import { z } from "zod";
import { auth } from "@/lib/auth";
import { renameApiKey, revokeApiKey } from "@/lib/authStore";
import { recordAuditFromSession } from "@/lib/audit";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import {
  canManageTenantMembers,
  parsePrincipal,
  unauthorized,
  forbidden,
  type SessionLike,
} from "@/lib/abac";

function requireMemberManager(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!canManageTenantMembers(p, p.tenantId)) {
    return forbidden("Forbidden — hanya owner atau tenant_admin");
  }
  return null;
}

const patchApiKeySchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label wajib diisi")
    .max(80, "Label maksimal 80 karakter"),
});

// Ubah label API key — owner & tenant_admin (write-through Neon → D1).
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const p = parsePrincipal(session);
  const tenantId = p?.tenantId ?? "";

  const id = (await params).id.trim();
  if (!id) return apiError(400, "ID tidak valid.");

  const parsed = await parseJsonBody(req, patchApiKeySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await renameApiKey(id, tenantId, parsed.data.label);
    if (!result.updated) return apiError(404, "API key tidak ditemukan");
    await recordAuditFromSession(session, {
      tenantId,
      action: "apikey.update",
      targetType: "apikey",
      targetId: id,
      meta: { label: parsed.data.label },
    });
    return apiOk({ ok: true, id, label: parsed.data.label });
  } catch (e) {
    console.error("admin/api-keys PATCH:", e);
    return apiError(500, "Gagal memperbarui API key");
  }
}

// Revoke (cabut) API key — owner & tenant_admin. Key yang dicabut langsung
// ditolak verifikasi (auth baca D1, write-through Neon → D1).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const p = parsePrincipal(session);
  const tenantId = p?.tenantId ?? "";

  const { id } = await params;
  try {
    const ok = await revokeApiKey(id, tenantId);
    if (!ok) return Response.json({ error: "API key tidak ditemukan" }, { status: 404 });
    await recordAuditFromSession(session, {
      tenantId,
      action: "apikey.revoke",
      targetType: "apikey",
      targetId: id,
    });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("admin/api-keys DELETE:", e);
    return Response.json({ error: "Gagal mencabut API key" }, { status: 500 });
  }
}
