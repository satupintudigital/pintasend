import { recordAuditFromSession } from "@/lib/audit";
import { getStorageProviderRecordById } from "@/lib/storage/providers";
import { testProviderConnection } from "@/lib/storage/router";
import { extractClientIp, requirePlatformAdmin } from "../../../_auth";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  if (!id?.trim()) {
    return Response.json({ error: "Provider ID tidak valid." }, { status: 400 });
  }

  try {
    const provider = await getStorageProviderRecordById(id);
    if (!provider) {
      return Response.json(
        { error: "Provider storage tidak ditemukan." },
        { status: 404 },
      );
    }

    const result = await testProviderConnection(provider);
    await recordAuditFromSession(authRes.session, {
      tenantId: null,
      action: "storage_provider.test",
      targetType: "storage_provider",
      targetId: provider.id,
      meta: {
        slug: provider.slug,
        ok: result.ok,
        latencyMs: result.latencyMs,
        ...(result.ok ? {} : { error: result.error }),
      },
      ip: extractClientIp(req),
    });

    return Response.json(
      result.ok
        ? { ok: true, latencyMs: result.latencyMs }
        : { ok: false, error: result.error, latencyMs: result.latencyMs },
    );
  } catch (err) {
    console.error("api/platform/storage/providers/[id]/test POST:", err);
    return Response.json(
      { error: "Gagal menguji koneksi provider storage" },
      { status: 500 },
    );
  }
}
