import {
  cleanupOldMedia,
  getStorageAutoCleanup,
  getStorageQuota,
  listMediaAssets,
  maybeRunAutoCleanup,
  setStorageAutoCleanup,
} from "@/lib/storage";
import { requireInboxPrincipal } from "@/app/api/inbox/_access";

// Storage manager tenant — dapat diakses semua user tenant (termasuk operator).
// Isolasi data tetap dijaga lewat principal.tenantId pada setiap query.

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const sortRaw = url.searchParams.get("sort");
  const sort = sortRaw === "largest" || sortRaw === "oldest" || sortRaw === "newest" ? sortRaw : "newest";

  try {
    await maybeRunAutoCleanup(principal.tenantId);
    const [quota, assets, autoCleanup] = await Promise.all([
      getStorageQuota(principal.tenantId),
      listMediaAssets(principal.tenantId, { limit: 500, sort }),
      getStorageAutoCleanup(principal.tenantId),
    ]);
    const sanitizedAssets = assets.map((asset) => {
      const { storageId, objectKey, legacyKey, ...rest } = asset;
      void storageId;
      void objectKey;
      void legacyKey;
      return rest;
    });
    return Response.json({ ok: true, data: { quota, assets: sanitizedAssets, autoCleanup } });
  } catch (err) {
    console.error("api/storage GET:", err);
    return Response.json({ error: "Gagal memuat data storage" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const body = (await req.json().catch(() => null)) as { autoCleanup?: unknown } | null;
  if (!body || typeof body.autoCleanup !== "boolean") {
    return Response.json({ error: "Body harus berisi autoCleanup boolean" }, { status: 400 });
  }
  try {
    await setStorageAutoCleanup(principal.tenantId, body.autoCleanup);
    return Response.json({ ok: true, data: { autoCleanup: body.autoCleanup } });
  } catch (err) {
    console.error("api/storage PATCH:", err);
    return Response.json({ error: "Gagal menyimpan pengaturan storage" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    olderThanDays?: unknown;
  } | null;
  if (!body || body.action !== "cleanup") {
    return Response.json({ error: "Aksi tidak dikenal" }, { status: 400 });
  }
  const daysRaw = Number(body.olderThanDays ?? 90);
  const olderThanDays = Number.isFinite(daysRaw) ? Math.min(365, Math.max(1, Math.trunc(daysRaw))) : 90;
  try {
    const result = await cleanupOldMedia(principal.tenantId, olderThanDays);
    return Response.json({ ok: true, data: result });
  } catch (err) {
    console.error("api/storage POST cleanup:", err);
    return Response.json({ error: "Gagal membersihkan media lama" }, { status: 500 });
  }
}
