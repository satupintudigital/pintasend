import { z } from "zod";
import { canDeleteCannedResponse, forbidden } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { queryOne } from "@/lib/db";
import { requireInboxPrincipal } from "../../_access";

interface CannedResponseRow {
  id: string;
  tenantId: string;
  shortcut: string;
  title: string;
  body: string;
  scope: string;
  channelTypesJson: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const patchCannedResponseSchema = z
  .object({
    shortcut: z
      .string()
      .transform((v) => v.trim().replace(/^\/+/, ""))
      .pipe(z.string().min(1, "Shortcut wajib diisi").max(60, "Shortcut maksimal 60 karakter"))
      .optional(),
    title: z
      .string()
      .trim()
      .min(1, "Judul wajib diisi")
      .max(120, "Judul maksimal 120 karakter")
      .optional(),
    body: z
      .string()
      .trim()
      .min(1, "Isi template wajib diisi")
      .max(4000, "Isi template maksimal 4.000 karakter")
      .optional(),
    channelTypes: z.array(z.string().trim().min(1)).max(20).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "Minimal satu field harus diubah.",
  });

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const id = (await params).id.trim();
  if (!id) return apiError(400, "ID tidak valid.");

  const parsed = await parseJsonBody(req, patchCannedResponseSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const existing = await queryOne<CannedResponseRow>(
      'SELECT id, "tenantId", shortcut, title, body, scope, "channelTypesJson", "createdBy", "createdAt", "updatedAt" ' +
        'FROM "CannedResponse" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [id, principal.tenantId],
    );

    if (!existing) {
      return apiError(404, "Template tidak ditemukan.");
    }

    if (!canDeleteCannedResponse(principal, existing)) {
      return forbidden("Anda tidak memiliki izin mengubah template milik user lain atau template Shared.");
    }

    const nextShortcut = parsed.data.shortcut ?? existing.shortcut;
    const nextTitle = parsed.data.title ?? existing.title;
    const nextBody = parsed.data.body ?? existing.body;
    const nextChannelTypesJson =
      parsed.data.channelTypes !== undefined
        ? JSON.stringify(parsed.data.channelTypes)
        : existing.channelTypesJson;

    if (parsed.data.shortcut !== undefined) {
      const conflictSql =
        existing.scope === "personal"
          ? 'SELECT id FROM "CannedResponse" WHERE "tenantId" = $1 AND scope = \'personal\' AND "createdBy" = $2 AND LOWER(shortcut) = LOWER($3) AND id <> $4 LIMIT 1'
          : 'SELECT id FROM "CannedResponse" WHERE "tenantId" = $1 AND scope = \'shared\' AND LOWER(shortcut) = LOWER($2) AND id <> $3 LIMIT 1';
      const conflictParams =
        existing.scope === "personal"
          ? [principal.tenantId, existing.createdBy, nextShortcut, id]
          : [principal.tenantId, nextShortcut, id];
      const conflict = await queryOne<{ id: string }>(conflictSql, conflictParams);
      if (conflict) {
        return apiError(409, "Shortcut sudah digunakan oleh template lain.");
      }
    }

    const updated = await queryOne<CannedResponseRow>(
      'UPDATE "CannedResponse" ' +
        'SET shortcut = $1, title = $2, body = $3, "channelTypesJson" = $4, "updatedAt" = NOW() ' +
        'WHERE id = $5 AND "tenantId" = $6 ' +
        'RETURNING id, "tenantId", shortcut, title, body, scope, "channelTypesJson", "createdBy", "createdAt", "updatedAt"',
      [nextShortcut, nextTitle, nextBody, nextChannelTypesJson, id, principal.tenantId],
    );

    if (!updated) {
      return apiError(404, "Template tidak ditemukan.");
    }

    return apiOk({ ok: true, data: updated });
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (code === "23505") {
      return apiError(409, "Shortcut sudah digunakan oleh template lain.");
    }
    console.error("api/inbox/canned-responses/[id] PATCH:", err);
    return apiError(500, "Gagal memperbarui canned response.");
  }
}
