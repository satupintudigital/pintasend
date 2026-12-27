import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { query } from "@/lib/db";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { uuidv7 } from "@/lib/uuidv7";

const LEAD_STATUS_VALUES = ["new", "contacted", "qualified", "closed"] as const;
const VALID_LEAD_STATUSES = new Set<string>(LEAD_STATUS_VALUES);

const createLeadSchema = z.object({
  name: z.string().trim().min(1, "Nama lead wajib diisi").max(120, "Nama maksimal 120 karakter"),
  phone: z
    .string()
    .trim()
    .min(1, "Nomor telepon wajib diisi")
    .max(40, "Nomor telepon maksimal 40 karakter"),
  email: z
    .string()
    .trim()
    .max(160, "Email maksimal 160 karakter")
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Format email tidak valid")
    .nullable()
    .optional(),
  company: z.string().trim().max(120, "Nama usaha maksimal 120 karakter").nullable().optional(),
  need: z.string().trim().max(500, "Kebutuhan maksimal 500 karakter").nullable().optional(),
  rawReply: z.string().trim().max(1000, "Catatan maksimal 1000 karakter").optional(),
  channelType: z.string().trim().min(1).max(40).optional(),
  externalThreadId: z.string().trim().max(120).optional(),
  status: z.enum(LEAD_STATUS_VALUES).optional(),
});

interface MarketingLeadRow {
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
}

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat melihat leads");
  }

  try {
    const d1 = await getChatD1();
    const rows = d1
      ? await queryChatD1<MarketingLeadRow>(
          'SELECT id, "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt" ' +
            'FROM "MarketingLead" WHERE "tenantId" = ?1 ORDER BY "updatedAt" DESC LIMIT 200',
          [principal.tenantId],
          d1,
        )
      : await query<MarketingLeadRow>(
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

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat menambahkan leads");
  }

  const parsed = await parseJsonBody(req, createLeadSchema);
  if (!parsed.ok) return parsed.response;

  const id = uuidv7();
  const now = new Date().toISOString();
  const email = parsed.data.email ? parsed.data.email || null : null;
  const company = parsed.data.company ? parsed.data.company || null : null;
  const need = parsed.data.need ? parsed.data.need || null : null;
  const rawReply = parsed.data.rawReply ?? "";
  const channelType = parsed.data.channelType ?? "manual";
  const externalThreadId = parsed.data.externalThreadId ?? "";
  const status = parsed.data.status ?? "new";

  try {
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'INSERT INTO "MarketingLead" (id, "tenantId", "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt") ' +
          "VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        [
          id,
          principal.tenantId,
          channelType,
          externalThreadId,
          parsed.data.name,
          parsed.data.phone,
          email,
          company,
          need,
          rawReply,
          status,
          now,
          now,
        ],
        d1,
      );
      const created: MarketingLeadRow = {
        id,
        conversationId: null,
        channelType,
        externalThreadId,
        name: parsed.data.name,
        phone: parsed.data.phone,
        email,
        company,
        need,
        rawReply,
        status,
        createdAt: now,
        updatedAt: now,
      };
      return apiOk({ ok: true, data: created }, 201);
    }

    const rows = await query<MarketingLeadRow>(
      'INSERT INTO "MarketingLead" (id, "tenantId", "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status) ' +
        "VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11) " +
        'RETURNING id, "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt"',
      [
        id,
        principal.tenantId,
        channelType,
        externalThreadId,
        parsed.data.name,
        parsed.data.phone,
        email,
        company,
        need,
        rawReply,
        status,
      ],
    );
    return apiOk({ ok: true, data: rows[0] }, 201);
  } catch (err) {
    console.error("api/inbox/leads POST:", err);
    return apiError(500, "Gagal menambahkan lead");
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
