import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { changesChatD1, getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query } from "@/lib/db";

const LEAD_STATUS_VALUES = ["new", "contacted", "qualified", "closed"] as const;

const patchLeadSchema = z
  .object({
    name: z.string().trim().min(1, "Nama lead wajib diisi").max(120, "Nama maksimal 120 karakter").nullable().optional(),
    phone: z.string().trim().max(40, "Nomor telepon maksimal 40 karakter").nullable().optional(),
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
    status: z.enum(LEAD_STATUS_VALUES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "Minimal satu field harus diubah.",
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

const SELECT_COLS =
  'id, "conversationId", "channelType", "externalThreadId", name, phone, email, company, need, "rawReply", status, "createdAt", "updatedAt"';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat mengubah leads");
  }

  const id = (await params).id?.trim() ?? "";
  if (!id) return apiError(400, "ID lead tidak valid.");

  const parsed = await parseJsonBody(req, patchLeadSchema);
  if (!parsed.ok) return parsed.response;

  const data = parsed.data;

  try {
    const d1 = await getChatD1();
    if (d1) {
      const existing = await queryChatD1One<MarketingLeadRow>(
        `SELECT ${SELECT_COLS} FROM "MarketingLead" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1`,
        [id, principal.tenantId],
        d1,
      );
      if (!existing) return apiError(404, "Lead tidak ditemukan.");

      const now = new Date().toISOString();
      const updated: MarketingLeadRow = {
        ...existing,
        name: data.name !== undefined ? data.name : existing.name,
        phone: data.phone !== undefined ? (data.phone || null) : existing.phone,
        email: data.email !== undefined ? (data.email || null) : existing.email,
        company: data.company !== undefined ? (data.company || null) : existing.company,
        need: data.need !== undefined ? (data.need || null) : existing.need,
        rawReply: data.rawReply !== undefined ? data.rawReply : existing.rawReply,
        channelType: data.channelType !== undefined ? data.channelType : existing.channelType,
        status: data.status !== undefined ? data.status : existing.status,
        updatedAt: now,
      };

      await queryChatD1(
        'UPDATE "MarketingLead" ' +
          'SET name = ?1, phone = ?2, email = ?3, company = ?4, need = ?5, "rawReply" = ?6, "channelType" = ?7, status = ?8, "updatedAt" = ?9 ' +
          'WHERE id = ?10 AND "tenantId" = ?11',
        [
          updated.name,
          updated.phone,
          updated.email,
          updated.company,
          updated.need,
          updated.rawReply,
          updated.channelType,
          updated.status,
          now,
          id,
          principal.tenantId,
        ],
        d1,
      );
      return apiOk({ ok: true, data: updated });
    }

    const sets: string[] = ['"updatedAt" = NOW()'];
    const args: unknown[] = [id, principal.tenantId];
    const addSet = (col: string, val: unknown) => {
      args.push(val);
      sets.push(`${col} = $${args.length}`);
    };
    if (data.name !== undefined) addSet("name", data.name);
    if (data.phone !== undefined) addSet("phone", data.phone || null);
    if (data.email !== undefined) addSet("email", data.email || null);
    if (data.company !== undefined) addSet("company", data.company || null);
    if (data.need !== undefined) addSet("need", data.need || null);
    if (data.rawReply !== undefined) addSet('"rawReply"', data.rawReply);
    if (data.channelType !== undefined) addSet('"channelType"', data.channelType);
    if (data.status !== undefined) addSet("status", data.status);

    const rows = await query<MarketingLeadRow>(
      `UPDATE "MarketingLead" SET ${sets.join(", ")} WHERE id = $1 AND "tenantId" = $2 RETURNING ${SELECT_COLS}`,
      args,
    );
    if (rows.length === 0) return apiError(404, "Lead tidak ditemukan.");
    return apiOk({ ok: true, data: rows[0] });
  } catch (err) {
    console.error("api/inbox/leads/[id] PATCH:", err);
    return apiError(500, "Gagal memperbarui lead.");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "leads:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat menghapus leads");
  }

  const id = (await params).id?.trim() ?? "";
  if (!id) return apiError(400, "ID lead tidak valid.");

  try {
    const d1 = await getChatD1();
    if (d1) {
      const deleted = await changesChatD1(
        'DELETE FROM "MarketingLead" WHERE id = ?1 AND "tenantId" = ?2',
        [id, principal.tenantId],
        d1,
      );
      if (deleted === 0) return apiError(404, "Lead tidak ditemukan.");
      return apiOk({ ok: true });
    }

    const rows = await query<{ id: string }>(
      'DELETE FROM "MarketingLead" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
      [id, principal.tenantId],
    );
    if (rows.length === 0) return apiError(404, "Lead tidak ditemukan.");
    return apiOk({ ok: true });
  } catch (err) {
    console.error("api/inbox/leads/[id] DELETE:", err);
    return apiError(500, "Gagal menghapus lead.");
  }
}
