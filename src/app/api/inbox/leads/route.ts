import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { query } from "@/lib/db";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";

const VALID_LEAD_STATUSES = new Set(["new", "contacted", "qualified", "closed"]);

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat melihat leads");
  }

  try {
    const d1 = await getChatD1();
    const rows = d1
      ? await queryChatD1<{
          id: string;
          conversationId: string | null;
          channelType: string;
          externalThreadId: string;
          name: string | null;
          phone: string | null;
          email: string | null;
          company: string | null;
          need: string | null;
          rawReply: string;
          status: string;
          createdAt: string;
          updatedAt: string;
        }>(
          'SELECT id, "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt" ' +
            'FROM "MarketingLead" WHERE "tenantId" = ?1 ORDER BY "updatedAt" DESC LIMIT 200',
          [principal.tenantId],
          d1,
        )
      : await query<{
          id: string;
          conversationId: string | null;
          channelType: string;
          externalThreadId: string;
          name: string | null;
          phone: string | null;
          email: string | null;
          company: string | null;
          need: string | null;
          rawReply: string;
          status: string;
          createdAt: string;
          updatedAt: string;
        }>(
          'SELECT id, "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt" ' +
            'FROM "MarketingLead" WHERE "tenantId" = $1 ORDER BY "updatedAt" DESC LIMIT 200',
          [principal.tenantId],
        );
    return Response.json({ ok: true, data: rows });
  } catch (err) {
    console.error("api/inbox/leads GET:", err);
    return Response.json({ error: "Gagal memuat daftar leads" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat mengubah status leads");
  }

  const body = (await req.json().catch(() => null)) as { id?: unknown; status?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  const status = typeof body?.status === "string" ? body.status.trim() : "";

  if (!id || !VALID_LEAD_STATUSES.has(status)) {
    return Response.json({ error: "id dan status lead tidak valid" }, { status: 400 });
  }

  try {
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'UPDATE "MarketingLead" SET status = ?1, "updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
        [status, new Date().toISOString(), id, principal.tenantId],
        d1,
      );
    } else {
      await query(
        'UPDATE "MarketingLead" SET status = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
        [status, id, principal.tenantId],
      );
    }
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/inbox/leads PATCH:", err);
    return Response.json({ error: "Gagal memperbarui status lead" }, { status: 500 });
  }
}
