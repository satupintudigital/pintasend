import { canDeleteCannedResponse, forbidden, hasPermission } from "@/lib/abac";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { requireInboxPrincipal } from "../_access";

interface CannedResponseRow {
  id: string;
  tenantId: string;
  shortcut: string;
  title: string;
  body: string;
  scope: string;
  channelTypesJson: string;
  createdBy: string | null;
  authorName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const canViewAll = hasPermission(principal, "template:view_all");
  const canPublishShared = hasPermission(principal, "template:publish_shared");
  const canManageAny = hasPermission(principal, "template:manage_any");

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();

  const params: unknown[] = [principal.tenantId];
  let where = 'cr."tenantId" = $1';

  if (!canViewAll) {
    params.push(principal.id);
    where += ` AND (cr.scope = 'shared' OR cr."createdBy" = $${params.length})`;
  }

  if (q) {
    params.push(`%${q}%`);
    where += ` AND (cr.shortcut ILIKE $${params.length} OR cr.title ILIKE $${params.length})`;
  }

  try {
    const rows = await query<CannedResponseRow>(
      `SELECT cr.id, cr."tenantId", cr.shortcut, cr.title, cr.body, cr.scope, cr."channelTypesJson", ` +
        `cr."createdBy", COALESCE(NULLIF(TRIM(u.name), ''), u.email) AS "authorName", cr."createdAt", cr."updatedAt" ` +
        `FROM "CannedResponse" cr ` +
        `LEFT JOIN "User" u ON u.id = cr."createdBy" ` +
        `WHERE ${where} ORDER BY cr.scope DESC, cr.shortcut ASC LIMIT 200`,
      params,
    );
    return Response.json({
      ok: true,
      data: rows,
      permissions: { canViewAll, canPublishShared, canManageAny },
    });
  } catch (err) {
    console.error("api/inbox/canned-responses GET:", err);
    return Response.json({ error: "Gagal memuat canned responses" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const raw = (await req.json().catch(() => null)) as {
    shortcut?: unknown;
    title?: unknown;
    body?: unknown;
    scope?: unknown;
    channelTypes?: unknown;
  } | null;

  if (!raw) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const shortcut = typeof raw.shortcut === "string" ? raw.shortcut.trim().replace(/^\/+/, "") : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  const channelTypes = Array.isArray(raw.channelTypes)
    ? raw.channelTypes.filter((x): x is string => typeof x === "string")
    : [];

  if (!shortcut || !title || !body) {
    return Response.json({ error: "shortcut, title, dan body wajib diisi" }, { status: 400 });
  }

  const canPublishShared = hasPermission(principal, "template:publish_shared");
  const requestedScope = raw.scope === "shared" || raw.scope === "personal" ? raw.scope : null;
  if (requestedScope === "shared" && !canPublishShared) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuat template Shared.");
  }
  const scope: "shared" | "personal" =
    requestedScope ?? (canPublishShared ? "shared" : "personal");

  const conflictClause =
    scope === "shared"
      ? 'ON CONFLICT ("tenantId", shortcut) WHERE scope = \'shared\' DO UPDATE SET '
      : 'ON CONFLICT ("tenantId", "createdBy", shortcut) WHERE scope = \'personal\' DO UPDATE SET ';

  try {
    const row = await queryOne<CannedResponseRow>(
      'INSERT INTO "CannedResponse" (id, "tenantId", shortcut, title, body, scope, "channelTypesJson", "createdBy") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8) " +
        conflictClause +
        'title = EXCLUDED.title, body = EXCLUDED.body, "channelTypesJson" = EXCLUDED."channelTypesJson", "updatedAt" = NOW() ' +
        'RETURNING id, "tenantId", shortcut, title, body, scope, "channelTypesJson", "createdBy", "createdAt", "updatedAt"',
      [uuidv7(), principal.tenantId, shortcut, title, body, scope, JSON.stringify(channelTypes), principal.id],
    );
    return Response.json(
      { ok: true, data: row ? { ...row, authorName: principal.name ?? principal.email } : row },
      { status: 201 },
    );
  } catch (err) {
    console.error("api/inbox/canned-responses POST:", err);
    return Response.json({ error: "Gagal menyimpan canned response" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!id) {
    return Response.json({ error: "Parameter id wajib diisi" }, { status: 400 });
  }

  try {
    const existing = await queryOne<{
      id: string;
      tenantId: string;
      scope: string;
      createdBy: string | null;
    }>(
      'SELECT id, "tenantId", scope, "createdBy" FROM "CannedResponse" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [id, principal.tenantId],
    );

    if (!existing) {
      return Response.json({ error: "Template tidak ditemukan" }, { status: 404 });
    }

    if (!canDeleteCannedResponse(principal, existing)) {
      return forbidden("Anda tidak memiliki izin menghapus template milik user lain atau template Shared.");
    }

    await query(
      'DELETE FROM "CannedResponse" WHERE id = $1 AND "tenantId" = $2',
      [id, principal.tenantId],
    );
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/inbox/canned-responses DELETE:", err);
    return Response.json({ error: "Gagal menghapus canned response" }, { status: 500 });
  }
}
