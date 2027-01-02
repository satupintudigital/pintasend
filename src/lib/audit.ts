// ─── Audit log (Neon only, platform/tenant admin) ───────────────────────────
// Mencatat aksi admin & mutasi kunci dengan actor, tenant, action, meta JSON,
// dan IP. recordAudit NEVER-THROW: kegagalan menulis audit tidak boleh
// menggagalkan operasi utama (pola sama dengan webhook log di ingest).
//
// Hanya Neon (query via src/lib/db) — jalur admin frekuensi rendah; tidak ada
// replika D1. query() dengan RETURNING id untuk deteksi + konsistensi.

import { headers } from "next/headers";
import { query } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { parsePrincipal, type SessionLike } from "@/lib/abac";

const MAX_IP_LENGTH = 64;
const MAX_USER_AGENT_LENGTH = 512;

function normalizeHeader(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[\r\n\t]+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

// Konteks request (IP + User-Agent) dibaca otomatis dari header Next.js agar
// semua route yang memanggil recordAuditFromSession ikut tercatat tanpa perlu
// mengoper req satu per satu. Aman di luar request scope (unit test) → null.
async function readRequestContext(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const h = await headers();
    const ip =
      normalizeHeader(h.get("cf-connecting-ip"), MAX_IP_LENGTH) ??
      normalizeHeader(h.get("x-forwarded-for")?.split(",")[0], MAX_IP_LENGTH);
    const userAgent = normalizeHeader(h.get("user-agent"), MAX_USER_AGENT_LENGTH);
    return { ip, userAgent };
  } catch {
    return { ip: null, userAgent: null };
  }
}

export interface AuditActor {
  id?: string | null;
  email: string;
  role: string;
}

export interface AuditEntryInput {
  /** null = aksi platform-wide (tanpa tenant). */
  tenantId?: string | null;
  actor: AuditActor;
  /** action snake_case, lihat daftar di instrumentasi route (Task 7). */
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditLogRow {
  id: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditQuery {
  action?: string;
  tenantId?: string;
  actorEmail?: string;
  from?: string; // ISO date
  to?: string;
  q?: string; // LIKE pada action/targetId/meta (nilai pencarian longgar)
  page?: number;
  limit?: number;
}

// Never-throw: dipanggil await di akhir operasi sukses; error ditangkap &
// di-log saja — audit tidak boleh mematahkan alur utama.
export async function recordAudit(input: AuditEntryInput): Promise<void> {
  try {
    const meta = JSON.stringify(input.meta ?? {});
    await query(
      `INSERT INTO "AuditLog"
         (id, "tenantId", "actorUserId", "actorEmail", "actorRole", action,
          "targetType", "targetId", meta, ip, "userAgent")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        uuidv7(),
        input.tenantId ?? null,
        input.actor.id ?? null,
        input.actor.email,
        input.actor.role,
        input.action,
        input.targetType ?? null,
        input.targetId ?? null,
        meta,
        input.ip ?? null,
        input.userAgent ?? null,
      ],
    );
  } catch (e) {
    console.error("audit: record gagal (diabaikan):", e);
  }
}

// Variant route-friendly: actor di-derivasi dari session via parsePrincipal.
// Dipakai instrumentasi 1-baris di route (Task 7) — tenantId tetap diambil dari
// target route (bukan session) oleh caller.
export async function recordAuditFromSession(
  session: SessionLike | null,
  fields: Omit<AuditEntryInput, "actor">,
): Promise<void> {
  const principal = parsePrincipal(session);
  if (!principal) return;
  const ctx = await readRequestContext();
  await recordAudit({
    ...fields,
    ip: fields.ip ?? ctx.ip,
    userAgent: fields.userAgent ?? ctx.userAgent,
    actor: {
      id: principal.id,
      email: principal.email ?? principal.id,
      role: principal.role,
    },
  });
}

function escapeLike(v: string): string {
  return v.replace(/[%_\\]/g, (m) => `\\${m}`);
}

export async function listAuditLogs(
  params: AuditQuery = {},
): Promise<{ logs: AuditLogRow[]; total: number }> {
  const limit = Math.min(100, Math.max(1, params.limit ?? 25));
  const page = Math.max(1, params.page ?? 1);
  const offset = (page - 1) * limit;

  const clauses: string[] = [];
  const args: unknown[] = [];

  if (params.action) {
    clauses.push("action = $" + (args.length + 1));
    args.push(params.action);
  }
  if (params.tenantId) {
    clauses.push('"tenantId" = $' + (args.length + 1));
    args.push(params.tenantId);
  }
  if (params.actorEmail) {
    clauses.push('"actorEmail" = $' + (args.length + 1));
    args.push(params.actorEmail);
  }
  if (params.from) {
    clauses.push('"createdAt" >= $' + (args.length + 1));
    args.push(params.from);
  }
  if (params.to) {
    clauses.push('"createdAt" <= $' + (args.length + 1));
    args.push(params.to);
  }
  if (params.q) {
    const like = `%${escapeLike(params.q.trim())}%`;
    clauses.push(`(action ILIKE $${args.length + 1} OR "targetId" ILIKE $${args.length + 2} OR meta ILIKE $${args.length + 3})`);
    args.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const [countRows, logRows] = await Promise.all([
    query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM "AuditLog" ${where}`, args),
    query<AuditLogRow>(
      `SELECT id, "tenantId", "actorUserId", "actorEmail", "actorRole", action,
              "targetType", "targetId", meta, ip, "userAgent", "createdAt"
       FROM "AuditLog" ${where} ORDER BY "createdAt" DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, limit, offset],
    ),
  ]);

  return { logs: logRows, total: Number(countRows[0]?.count ?? 0) };
}

// CSV row escape (koma, quote, newline) — helper pure, ter-test.
export function csvEscape(value: string | null | undefined): string {
  const s = (value ?? "").replace(/\r?\n/g, " ").trim();
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export const AUDIT_CSV_HEADER =
  "waktu,actorEmail,actorRole,action,targetType,targetId,tenantId,meta,ip,userAgent";

/** Serialisasi banyak baris audit → CSV lengkap (header + baris). */
export function toAuditCsv(rows: AuditLogRow[]): string {
  return [AUDIT_CSV_HEADER, ...rows.map(auditRowToCsv)].join("\n") + "\n";
}

/** Serialisasi baris audit → CSV string (helper pure). */
export function auditRowToCsv(row: AuditLogRow): string {
  return [
    csvEscape(row.createdAt),
    csvEscape(row.actorEmail),
    csvEscape(row.actorRole),
    csvEscape(row.action),
    csvEscape(row.targetType),
    csvEscape(row.targetId),
    csvEscape(row.tenantId),
    csvEscape(row.meta),
    csvEscape(row.ip),
    csvEscape(row.userAgent),
  ].join(",");
}
