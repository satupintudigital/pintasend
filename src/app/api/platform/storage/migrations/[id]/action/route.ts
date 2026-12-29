import { z } from "zod";
import { recordAuditFromSession } from "@/lib/audit";
import {
  performStorageMigrationAction,
  StorageMigrationError,
} from "@/lib/storage/migration";
import { extractClientIp, requirePlatformAdmin } from "../../../_auth";

const migrationActionSchema = z.object({
  action: z.enum([
    "pause",
    "resume",
    "cancel",
    "retry_failed",
    "cleanup_source",
  ]),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  if (!id?.trim()) {
    return Response.json({ error: "Job ID tidak valid." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = migrationActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Aksi migrasi tidak valid.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  try {
    const result = await performStorageMigrationAction(id, parsed.data.action);

    await recordAuditFromSession(authRes.session, {
      tenantId: result.job.filterTenantId ?? null,
      action: "storage_migration.action",
      targetType: "storage_migration_job",
      targetId: result.job.id,
      meta: {
        action: parsed.data.action,
        status: result.job.status,
        ...(result.retriedCount !== undefined
          ? { retriedCount: result.retriedCount }
          : {}),
        ...(result.deletedCount !== undefined
          ? { deletedCount: result.deletedCount }
          : {}),
        ...(result.remainingToClean !== undefined
          ? { remainingToClean: result.remainingToClean }
          : {}),
        ...(result.stuckCount !== undefined
          ? { stuckCount: result.stuckCount }
          : {}),
      },
      ip: extractClientIp(req),
    });

    return Response.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof StorageMigrationError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    console.error("api/platform/storage/migrations/[id]/action POST:", err);
    return Response.json(
      { error: "Gagal menjalankan aksi migrasi storage" },
      { status: 500 },
    );
  }
}
