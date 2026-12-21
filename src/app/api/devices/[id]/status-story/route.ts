import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryOne } from "@/lib/db";
import { gateway, GatewayError } from "@/lib/gateway";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const device = await queryOne<{ sessionId: string }>(
    'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, principal.tenantId],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  try {
    const statuses = await gateway.listStatuses(device.sessionId);
    return Response.json({ ok: true, data: statuses });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal memuat status WhatsApp" }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const device = await queryOne<{ sessionId: string }>(
    'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, principal.tenantId],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as {
    type?: unknown;
    text?: unknown;
    url?: unknown;
    caption?: unknown;
    backgroundColor?: unknown;
    font?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Body wajib JSON" }, { status: 400 });
  }

  try {
    const kind = typeof body.type === "string" ? body.type : "text";
    if (kind === "image" && typeof body.url === "string" && body.url.trim()) {
      const res = await gateway.sendStatusImage(device.sessionId, {
        url: body.url.trim(),
        ...(typeof body.caption === "string" ? { caption: body.caption } : {}),
      });
      return Response.json({ ok: true, data: res }, { status: 201 });
    }
    if (kind === "video" && typeof body.url === "string" && body.url.trim()) {
      const res = await gateway.sendStatusVideo(device.sessionId, {
        url: body.url.trim(),
        ...(typeof body.caption === "string" ? { caption: body.caption } : {}),
      });
      return Response.json({ ok: true, data: res }, { status: 201 });
    }
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return Response.json({ error: "Teks status wajib diisi" }, { status: 400 });
    const res = await gateway.sendStatusText(device.sessionId, {
      text,
      ...(typeof body.backgroundColor === "string" ? { backgroundColor: body.backgroundColor } : {}),
      ...(typeof body.font === "number" && Number.isFinite(body.font) ? { font: body.font } : {}),
    });
    return Response.json({ ok: true, data: res }, { status: 201 });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal mengirim status WhatsApp" }, { status: 500 });
  }
}
