import { auth } from "@/lib/auth";
import type {
  NotificationCategory,
  NotificationPresetKey,
  NotificationTargetMode,
} from "@/lib/notifications/presets";

const VALID_PRESET_KEYS = new Set<NotificationPresetKey>([
  "iot_down",
  "server_alert",
  "reset_password",
  "invoice_pdf",
  "otp_login",
  "billing_reminder",
  "crm_lead",
  "custom",
]);
const VALID_CATEGORIES = new Set<NotificationCategory>([
  "alert",
  "transactional",
  "security",
  "crm",
]);
const VALID_TARGET_MODES = new Set<NotificationTargetMode>(["number", "group", "dynamic"]);

/**
 * Runtime validation for enum/boolean/string optional fields on create/patch.
 */
export function validateTemplateOptionalFields(
  body: Record<string, unknown>,
): string | null {
  if (body.presetKey !== undefined && !VALID_PRESET_KEYS.has(body.presetKey as NotificationPresetKey)) {
    return "presetKey tidak valid";
  }
  if (body.category !== undefined && !VALID_CATEGORIES.has(body.category as NotificationCategory)) {
    return "category tidak valid";
  }
  if (body.targetMode !== undefined && !VALID_TARGET_MODES.has(body.targetMode as NotificationTargetMode)) {
    return "targetMode harus salah satu dari: number, group, dynamic";
  }
  for (const field of ["isActive", "isSensitive", "aiFollowUpEnabled"] as const) {
    if (body[field] !== undefined && typeof body[field] !== "boolean") {
      return `${field} harus berupa boolean`;
    }
  }
  for (const field of ["defaultTarget", "defaultDeviceId", "aiPersonaId", "aiContextTemplate"] as const) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
      return `${field} harus berupa string atau null`;
    }
  }
  if (body.mentions !== undefined && !Array.isArray(body.mentions)) {
    return "mentions harus berupa array nomor";
  }
  if (body.variables !== undefined && !Array.isArray(body.variables)) {
    return "variables harus berupa array";
  }
  return null;
}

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
  if (code === "23503") {
    return Response.json(
      { error: "Perangkat default tidak ditemukan" },
      { status: 400 },
    );
  }
  if (err instanceof Error && err.message === "INVALID_SLUG") {
    return Response.json(
      { error: "Slug tidak valid (3-64 karakter: huruf kecil, angka, dan tanda hubung)" },
      { status: 400 },
    );
  }
  if (err instanceof Error && err.message === "INVALID_TARGET") {
    return Response.json(
      { error: "Target default wajib diisi untuk mode nomor atau grup" },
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
