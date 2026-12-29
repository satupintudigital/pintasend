import { recordAuditFromSession } from "@/lib/audit";
import { setDefaultStorageProvider } from "@/lib/storage/providers";
import {
  extractClientIp,
  requirePlatformAdmin,
  stripProviderSecrets,
} from "../../../_auth";

function mapSetDefaultErrorStatus(err: unknown): {
  status: number;
  message: string;
} {
  const message =
    err instanceof Error
      ? err.message
      : "Gagal menetapkan provider storage default.";
  if (/tidak ditemukan/i.test(message)) {
    return { status: 404, message };
  }
  if (/tidak aktif/i.test(message)) {
    return { status: 409, message };
  }
  return { status: 500, message: "Gagal menetapkan provider storage default." };
}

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
    const provider = await setDefaultStorageProvider(id);
    await recordAuditFromSession(authRes.session, {
      tenantId: null,
      action: "storage_provider.set_default",
      targetType: "storage_provider",
      targetId: provider.id,
      meta: { slug: provider.slug, name: provider.name },
      ip: extractClientIp(req),
    });

    return Response.json({
      ok: true,
      provider: stripProviderSecrets(
        provider as unknown as Record<string, unknown>,
      ),
    });
  } catch (err) {
    const mapped = mapSetDefaultErrorStatus(err);
    if (mapped.status === 500) {
      console.error("api/platform/storage/providers/[id]/set-default POST:", err);
    }
    return Response.json({ error: mapped.message }, { status: mapped.status });
  }
}
