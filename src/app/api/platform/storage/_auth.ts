import {
  forbidden,
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  type Principal,
  type SessionLike,
} from "@/lib/abac";
import { auth } from "@/lib/auth";

export type PlatformStorageAuthResult =
  | { ok: true; session: SessionLike; principal: Principal }
  | { ok: false; response: Response };

export async function requirePlatformAdmin(): Promise<PlatformStorageAuthResult> {
  const session = (await auth()) as SessionLike | null;
  const principal = parsePrincipal(session);
  if (!principal || !session) {
    return { ok: false, response: unauthorized() };
  }
  if (!isPlatformAdmin(principal)) {
    return {
      ok: false,
      response: forbidden(
        "Hanya platform_admin yang dapat mengakses pengaturan storage",
      ),
    };
  }
  return { ok: true, session, principal };
}

export function extractClientIp(req: Request): string | null {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return null;
}

export function stripProviderSecrets<T extends Record<string, unknown>>(
  provider: T,
): Omit<T, "secretAccessKey" | "secretAccessKeyEnc"> {
  const copy = { ...provider };
  delete copy.secretAccessKey;
  delete copy.secretAccessKeyEnc;
  return copy;
}
