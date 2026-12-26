import {
  createNotificationTemplate,
  listNotificationTemplates,
  type NotificationTemplateInput,
} from "@/lib/notifications/store";
import {
  mapTemplateStoreError,
  parseJsonObject,
  requireOwnerSession,
  validateTemplateOptionalFields,
} from "./_auth";

export async function GET() {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  try {
    const templates = await listNotificationTemplates(guard.tenantId);
    return Response.json({ ok: true, templates });
  } catch (err) {
    console.error("integrations/notifications GET:", err);
    return Response.json({ error: "Gagal memuat template notifikasi" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  if (typeof body.slug !== "string") {
    return Response.json({ error: "Slug template wajib diisi" }, { status: 400 });
  }
  if (typeof body.name !== "string" || typeof body.bodyTemplate !== "string") {
    return Response.json(
      { error: "Nama dan isi template notifikasi wajib diisi" },
      { status: 400 },
    );
  }
  const fieldError = validateTemplateOptionalFields(body);
  if (fieldError) {
    return Response.json({ error: fieldError }, { status: 400 });
  }

  try {
    const { template, webhookToken } = await createNotificationTemplate(
      guard.tenantId,
      body as unknown as NotificationTemplateInput,
    );
    return Response.json({ ok: true, template, webhookToken }, { status: 201 });
  } catch (err) {
    return mapTemplateStoreError(
      err,
      "integrations/notifications POST:",
      "Gagal membuat template notifikasi",
    );
  }
}
