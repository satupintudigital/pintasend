import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { getOptionalBinding } from "@/lib/cf";
import { getDeviceForTenant } from "@/lib/devices";
import { gateway, GatewayError } from "@/lib/gateway";

// Gateway v0.31 tidak menyediakan GET /profile: nama & nomor dibaca dari objek
// session, sedangkan `about` hanya bisa DITULIS (PUT /profile/status). Nilai
// about yang diset lewat PintaSend karena itu di-cache di KV agar tetap tampil
// setelah reload (umur 30 hari, per tenant+device).
interface ProfileCache {
  name?: string;
  about?: string;
}

interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

const PROFILE_CACHE_TTL_S = 60 * 60 * 24 * 30;
const NAME_MAX = 25; // batas WhatsApp (SetProfileNameDto)
const ABOUT_MAX = 139; // batas WhatsApp (SetProfileStatusDto)

function cacheKey(tenantId: string, deviceId: string): string {
  return `device:${tenantId}:${deviceId}:profile`;
}

async function readCache(tenantId: string, deviceId: string): Promise<ProfileCache | null> {
  try {
    const kv = await getOptionalBinding<KvLike>("PINTSEND_CACHE");
    if (!kv) return null;
    const raw = await kv.get(cacheKey(tenantId, deviceId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProfileCache;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function writeCache(tenantId: string, deviceId: string, value: ProfileCache): Promise<void> {
  try {
    const kv = await getOptionalBinding<KvLike>("PINTSEND_CACHE");
    if (kv) {
      await kv.put(cacheKey(tenantId, deviceId), JSON.stringify(value), {
        expirationTtl: PROFILE_CACHE_TTL_S,
      });
    }
  } catch {
    /* best-effort — kegagalan cache tidak boleh menggagalkan update profil */
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat melihat profil device");
  }

  const { id: deviceId } = await params;

  const device = await getDeviceForTenant(deviceId, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });
  if (device.status !== "ready") return Response.json({ error: "Device tidak siap" }, { status: 409 });

  try {
    const live = await gateway.getProfile(device.sessionId);
    const cached = await readCache(tenantId, device.id);
    return Response.json({
      profile: {
        name: cached?.name || live.name,
        about: cached?.about ?? "",
        phone: live.phone,
      },
    });
  } catch (e) {
    if (e instanceof GatewayError) {
      if (e.status === 404) {
        return Response.json({ error: "Fitur profil belum tersedia untuk device ini" }, { status: 501 });
      }
      return Response.json({ error: "Gagal mengambil profil" }, { status: 502 });
    }
    return Response.json({ error: "Gagal mengambil profil" }, { status: 502 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengubah profil device");
  }

  const { id: deviceId } = await params;
  const body = (await req.json().catch(() => null)) as { name?: unknown; about?: unknown } | null;

  const device = await getDeviceForTenant(deviceId, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });
  if (device.status !== "ready") return Response.json({ error: "Device tidak siap" }, { status: 409 });

  const input: { name?: string; about?: string } = {};
  if (typeof body?.name === "string") {
    const name = body.name.trim();
    if (name.length > NAME_MAX) {
      return Response.json({ error: `Nama maksimal ${NAME_MAX} karakter (batas WhatsApp)` }, { status: 400 });
    }
    input.name = name;
  }
  if (typeof body?.about === "string") {
    const about = body.about.trim();
    if (about.length > ABOUT_MAX) {
      return Response.json({ error: `About maksimal ${ABOUT_MAX} karakter (batas WhatsApp)` }, { status: 400 });
    }
    input.about = about;
  }
  if (input.name === undefined && input.about === undefined) {
    return Response.json({ error: "Tidak ada perubahan profil" }, { status: 400 });
  }

  try {
    const updated = await gateway.patchProfile(device.sessionId, input);
    const cached = await readCache(tenantId, device.id);
    const next: ProfileCache = {
      name: input.name ?? cached?.name,
      about: input.about ?? cached?.about,
    };
    await writeCache(tenantId, device.id, next);
    return Response.json({
      profile: {
        name: next.name || updated.name,
        about: next.about ?? updated.about,
        phone: updated.phone,
      },
    });
  } catch (e) {
    if (e instanceof GatewayError) {
      if (e.status === 404) {
        return Response.json({ error: "Fitur profil belum tersedia untuk device ini" }, { status: 501 });
      }
      return Response.json({ error: "Gagal memperbarui profil" }, { status: 502 });
    }
    return Response.json({ error: "Gagal memperbarui profil" }, { status: 502 });
  }
}
