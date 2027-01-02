import { forbidden, isImpersonating } from "@/lib/abac";
import { changesChatD1, getChatD1 } from "@/lib/d1Chat";
import { base64UrlDecode } from "@/lib/notifications/webPush";
import { isSafeWebhookUrl } from "@/lib/ssrf";
import { requireInboxPrincipal } from "../../_access";

const MAX_ENDPOINT_LEN = 2048;
const MAX_P256DH_LEN = 200;
const MAX_AUTH_LEN = 100;
const MAX_USER_AGENT_LEN = 512;
const P256_UNCOMPRESSED_LEN = 65;
const AUTH_SECRET_LEN = 16;
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

interface SubscribeBody {
  endpoint?: unknown;
  keys?: {
    p256dh?: unknown;
    auth?: unknown;
  };
  userAgent?: unknown;
}

function isValidPushEndpoint(raw: string): boolean {
  if (!raw || raw.length > MAX_ENDPOINT_LEN) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (!isSafeWebhookUrl(raw)) return false;

  // Normalisasi trailing dot agar host internal seperti "localhost." tetap tertolak.
  const normalizedHost = parsed.hostname.replace(/\.+$/, "");
  if (normalizedHost !== parsed.hostname) {
    const normalized = new URL(raw);
    normalized.hostname = normalizedHost;
    if (!isSafeWebhookUrl(normalized.toString())) return false;
  }
  return true;
}

function isValidP256dhKey(raw: string): boolean {
  if (!raw || raw.length > MAX_P256DH_LEN || !BASE64URL_RE.test(raw)) return false;
  try {
    const bytes = base64UrlDecode(raw);
    return bytes.byteLength === P256_UNCOMPRESSED_LEN && bytes[0] === 0x04;
  } catch {
    return false;
  }
}

function isValidAuthSecret(raw: string): boolean {
  if (!raw || raw.length > MAX_AUTH_LEN || !BASE64URL_RE.test(raw)) return false;
  try {
    const bytes = base64UrlDecode(raw);
    return bytes.byteLength === AUTH_SECRET_LEN;
  } catch {
    return false;
  }
}

export async function POST(req: Request): Promise<Response> {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  if (isImpersonating(principal)) {
    return forbidden("Tidak dapat mengaktifkan notifikasi push saat mode impersonasi");
  }

  let body: SubscribeBody;
  try {
    body = (await req.json()) as SubscribeBody;
  } catch {
    return Response.json({ ok: false, error: "Payload JSON tidak valid" }, { status: 400 });
  }

  const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  const p256dh = typeof body.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
  const auth = typeof body.keys?.auth === "string" ? body.keys.auth.trim() : "";

  let userAgent: string | null = null;
  if (body.userAgent !== undefined && body.userAgent !== null) {
    if (typeof body.userAgent !== "string") {
      return Response.json(
        { ok: false, error: "userAgent harus berupa teks" },
        { status: 400 },
      );
    }
    const trimmedUa = body.userAgent.trim();
    if (trimmedUa.length > MAX_USER_AGENT_LEN) {
      return Response.json(
        { ok: false, error: `userAgent maksimal ${MAX_USER_AGENT_LEN} karakter` },
        { status: 400 },
      );
    }
    userAgent = trimmedUa || null;
  } else {
    const headerUa = req.headers.get("user-agent")?.trim();
    userAgent = headerUa ? headerUa.slice(0, MAX_USER_AGENT_LEN) : null;
  }

  if (!isValidPushEndpoint(endpoint)) {
    return Response.json(
      { ok: false, error: "Endpoint push harus berupa URL https publik yang valid" },
      { status: 400 },
    );
  }
  if (!isValidP256dhKey(p256dh)) {
    return Response.json(
      { ok: false, error: "Kunci p256dh tidak valid (wajib base64url P-256 uncompressed 65 byte)" },
      { status: 400 },
    );
  }
  if (!isValidAuthSecret(auth)) {
    return Response.json(
      { ok: false, error: "Kunci auth tidak valid (wajib base64url 16 byte)" },
      { status: 400 },
    );
  }

  const d1 = await getChatD1();
  if (!d1) {
    return Response.json(
      { ok: false, error: "Penyimpanan notifikasi belum tersedia" },
      { status: 503 },
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await changesChatD1(
    'INSERT INTO "PushSubscription" (id, "tenantId", "userId", endpoint, p256dh, auth, "userAgent", "createdAt", "updatedAt") ' +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8) " +
      'ON CONFLICT(endpoint) DO UPDATE SET ' +
      '"tenantId" = excluded."tenantId", ' +
      '"userId" = excluded."userId", ' +
      'p256dh = excluded.p256dh, ' +
      'auth = excluded.auth, ' +
      '"userAgent" = excluded."userAgent", ' +
      '"updatedAt" = excluded."updatedAt"',
    [id, principal.tenantId, principal.id, endpoint, p256dh, auth, userAgent, now],
    d1,
  );

  return Response.json({ ok: true, id });
}

export async function DELETE(req: Request): Promise<Response> {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  let body: { endpoint?: unknown };
  try {
    body = (await req.json()) as { endpoint?: unknown };
  } catch {
    return Response.json({ ok: false, error: "Payload JSON tidak valid" }, { status: 400 });
  }

  const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint || endpoint.length > MAX_ENDPOINT_LEN) {
    return Response.json(
      { ok: false, error: "Endpoint push wajib diisi dan maksimal 2048 karakter" },
      { status: 400 },
    );
  }

  const d1 = await getChatD1();
  if (!d1) {
    return Response.json({ ok: true, deleted: 0 });
  }

  const deleted = await changesChatD1(
    'DELETE FROM "PushSubscription" WHERE "tenantId" = ?1 AND "userId" = ?2 AND endpoint = ?3',
    [principal.tenantId, principal.id, endpoint],
    d1,
  );

  return Response.json({ ok: true, deleted });
}
