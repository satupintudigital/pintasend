import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  forbidden,
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  type SessionLike,
} from "@/lib/abac";
import { apiError, parseSearchParams } from "@/lib/api/validate";
import {
  listPlatformOrdersPaginated,
  type OrderSortBy,
  type OrderSortDir,
} from "@/lib/platform";

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

const listOrdersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(32).optional(),
  kind: z.string().trim().max(64).optional(),
  sortBy: z
    .enum(["createdAt", "amount", "status", "kind", "tenantName", "paidAt"])
    .optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(req: Request) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const parsed = parseSearchParams(req.url, listOrdersSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await listPlatformOrdersPaginated({
      q: parsed.data.q || undefined,
      status: parsed.data.status || undefined,
      kind: parsed.data.kind || undefined,
      sortBy: parsed.data.sortBy as OrderSortBy | undefined,
      sortDir: parsed.data.sortDir as OrderSortDir | undefined,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    });
    return Response.json(result);
  } catch (e) {
    console.error("platform/orders GET:", e);
    return apiError(500, "Gagal memuat daftar order");
  }
}
