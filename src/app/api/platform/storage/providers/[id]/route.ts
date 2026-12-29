import { z } from "zod";
import { recordAuditFromSession } from "@/lib/audit";
import {
  deleteStorageProvider,
  updateStorageProvider,
} from "@/lib/storage/providers";
import { validateBucketName, validateS3Endpoint } from "@/lib/storage/s3Client";
import {
  extractClientIp,
  requirePlatformAdmin,
  stripProviderSecrets,
} from "../../_auth";

const updateProviderSchema = z
  .object({
    name: z.string().trim().min(1, "Nama provider tidak boleh kosong.").max(120).optional(),
    endpoint: z.string().trim().min(1).max(500).optional(),
    region: z.string().trim().max(64).optional(),
    bucket: z.string().trim().min(1).max(128).optional(),
    keyPrefix: z.string().trim().max(200).nullable().optional(),
    forcePathStyle: z.boolean().optional(),
    accessKeyId: z.string().trim().min(1).max(256).optional(),
    secretAccessKey: z.string().trim().max(512).optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.bucket !== undefined) {
      const check = validateBucketName(data.bucket, data.forcePathStyle ?? true);
      if (!check.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["bucket"],
          message: check.error,
        });
      }
    }
  });

function mapUpdateErrorStatus(err: unknown): { status: number; message: string } {
  const message =
    err instanceof Error ? err.message : "Gagal memperbarui provider storage.";
  if (/tidak ditemukan/i.test(message)) {
    return { status: 404, message };
  }
  if (/default tidak dapat dinonaktifkan/i.test(message)) {
    return { status: 409, message };
  }
  if (
    /tidak valid|tidak boleh kosong|HTTPS|endpoint|SSRF|kredensial|localhost|privat|loopback|bucket|virtual-hosted|wajib diisi|DNS label/i.test(
      message,
    )
  ) {
    return { status: 400, message };
  }
  return { status: 500, message: "Gagal memperbarui provider storage." };
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  if (!id?.trim()) {
    return Response.json({ error: "Provider ID tidak valid." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateProviderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Payload tidak valid.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  if (parsed.data.endpoint !== undefined) {
    const endpointCheck = validateS3Endpoint(parsed.data.endpoint);
    if (!endpointCheck.ok) {
      return Response.json({ error: endpointCheck.error }, { status: 400 });
    }
  }

  try {
    const provider = await updateStorageProvider(id, parsed.data);
    const changedFields = Object.keys(parsed.data).filter(
      (k) => k !== "secretAccessKey",
    );
    await recordAuditFromSession(authRes.session, {
      tenantId: null,
      action: "storage_provider.update",
      targetType: "storage_provider",
      targetId: provider.id,
      meta: {
        changedFields,
        secretRotated: Boolean(parsed.data.secretAccessKey?.trim()),
      },
      ip: extractClientIp(req),
    });

    return Response.json({
      ok: true,
      provider: stripProviderSecrets(
        provider as unknown as Record<string, unknown>,
      ),
    });
  } catch (err) {
    const mapped = mapUpdateErrorStatus(err);
    if (mapped.status === 500) {
      console.error("api/platform/storage/providers/[id] PATCH:", err);
    }
    return Response.json({ error: mapped.message }, { status: mapped.status });
  }
}

export async function DELETE(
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
    const result = await deleteStorageProvider(id);
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }

    await recordAuditFromSession(authRes.session, {
      tenantId: null,
      action: "storage_provider.delete",
      targetType: "storage_provider",
      targetId: id,
      meta: { deletedId: id },
      ip: extractClientIp(req),
    });

    return Response.json({ ok: true, deletedId: id });
  } catch (err) {
    const pgCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    if (pgCode === "23503") {
      return Response.json(
        {
          error:
            "Provider masih direferensikan oleh job migrasi atau aset media dan tidak dapat dihapus.",
        },
        { status: 409 },
      );
    }
    console.error("api/platform/storage/providers/[id] DELETE:", err);
    return Response.json(
      { error: "Gagal menghapus provider storage" },
      { status: 500 },
    );
  }
}
