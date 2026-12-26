import { auth } from "@/lib/auth";

export type OwnerSessionResult =
  | { ok: true; tenantId: string; userId: string }
  | { ok: false; response: Response };

/**
 * Verifies an authenticated owner session for notification integration routes.
 */
export async function requireOwnerSession(): Promise<OwnerSessionResult> {
  const session = await auth();
  if (!session?.user?.tenantId) {
    return {
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (session.user.role !== "owner") {
    return {
      ok: false,
      response: Response.json(
        { error: "Hanya Owner yang dapat mengelola integrasi notifikasi" },
        { status: 403 },
      ),
    };
  }
  return {
    ok: true,
    tenantId: session.user.tenantId,
    userId: session.user.id || "owner",
  };
}

/**
 * Parses a JSON request body into a plain object, returning 400 on invalid input.
 */
export async function parseJsonObject(
  req: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const parsed = await req.json().catch(() => null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: Response.json({ error: "Body JSON tidak valid" }, { status: 400 }),
    };
  }
  return { ok: true, data: parsed as Record<string, unknown> };
}

/**
 * Maps store validation and unique-constraint errors to HTTP responses.
 */
export function mapTemplateStoreError(err: unknown, contextLabel: string, fallback: string): Response {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "23505") {
    return Response.json(
      { error: "Slug notifikasi sudah digunakan di workspace ini" },
      { status: 409 },
    );
  }
  if (err instanceof Error && err.message === "INVALID_SLUG") {
    return Response.json(
      { error: "Slug tidak valid (3-64 karakter: huruf kecil, angka, dan tanda hubung)" },
      { status: 400 },
    );
  }
  if (err instanceof Error && err.message === "INVALID_TEMPLATE") {
    return Response.json(
      { error: "Nama dan isi template notifikasi wajib diisi" },
      { status: 400 },
    );
  }
  console.error(contextLabel, err);
  return Response.json({ error: fallback }, { status: 500 });
}
