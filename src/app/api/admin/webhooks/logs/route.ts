import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  canManageTenantMembers,
  forbidden,
  parsePrincipal,
  unauthorized,
  type SessionLike,
} from "@/lib/abac";
import { apiError, apiOk, parseSearchParams } from "@/lib/api/validate";
import {
  listWebhookDeliveriesForTenant,
  type WebhookDeliverySortBy,
} from "@/lib/webhookDelivery";

function requireMemberManager(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!canManageTenantMembers(p, p.tenantId)) {
    return forbidden("Forbidden — hanya owner atau tenant_admin");
  }
  return null;
}

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const SORT_KEYS = [
  "createdAt",
  "updatedAt",
  "lastAttemptAt",
  "nextAttemptAt",
  "status",
  "event",
  "attempts",
] as const satisfies readonly WebhookDeliverySortBy[];

const webhookLogsQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(100).default(20),
  ),
  status: z.preprocess(
    emptyToUndefined,
    z.enum(["pending", "delivered", "failed"]).optional(),
  ),
  event: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  sortBy: z.preprocess(emptyToUndefined, z.enum(SORT_KEYS).default("createdAt")),
  sortDir: z.preprocess(emptyToUndefined, z.enum(["asc", "desc"]).default("desc")),
});

export async function GET(req: Request) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const tenantId = parsePrincipal(session)?.tenantId ?? "";

  const parsed = parseSearchParams(req.url, webhookLogsQuerySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await listWebhookDeliveriesForTenant(tenantId, parsed.data);
    return apiOk({ ok: true, ...result });
  } catch (e) {
    console.error("admin/webhooks/logs GET:", e);
    return apiError(500, "Gagal memuat log delivery webhook");
  }
}
