import {
  deleteNotificationTemplate,
  getNotificationTemplateById,
  updateNotificationTemplate,
  type NotificationTemplateInput,
} from "@/lib/notifications/store";
import {
  mapTemplateStoreError,
  parseJsonObject,
  requireOwnerSession,
  validateTemplateOptionalFields,
} from "../_auth";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  try {
    const template = await getNotificationTemplateById(guard.tenantId, id);
    if (!template) {
      return Response.json({ error: "Template notifikasi tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true, template });
  } catch (err) {
    console.error("integrations/notifications/[id] GET:", err);
    return Response.json({ error: "Gagal memuat detail template" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  if (body.slug !== undefined && typeof body.slug !== "string") {
    return Response.json({ error: "Slug template tidak valid" }, { status: 400 });
  }
  if (
    (body.name !== undefined && typeof body.name !== "string") ||
    (body.bodyTemplate !== undefined && typeof body.bodyTemplate !== "string")
  ) {
    return Response.json({ error: "Nama dan isi template harus berupa teks" }, { status: 400 });
  }
  const fieldError = validateTemplateOptionalFields(body);
  if (fieldError) {
    return Response.json({ error: fieldError }, { status: 400 });
  }

  const { id } = await context.params;
  try {
    const template = await updateNotificationTemplate(
      guard.tenantId,
      id,
      body as unknown as Partial<NotificationTemplateInput>,
    );
    if (!template) {
      return Response.json({ error: "Template notifikasi tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true, template });
  } catch (err) {
    return mapTemplateStoreError(
      err,
      "integrations/notifications/[id] PATCH:",
      "Gagal memperbarui template notifikasi",
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  try {
    const deleted = await deleteNotificationTemplate(guard.tenantId, id);
    if (!deleted) {
      return Response.json({ error: "Template notifikasi tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch (err) {
    console.error("integrations/notifications/[id] DELETE:", err);
    return Response.json({ error: "Gagal menghapus template notifikasi" }, { status: 500 });
  }
}
