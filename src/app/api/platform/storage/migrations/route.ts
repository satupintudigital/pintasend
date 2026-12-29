import { z } from "zod";
import { recordAuditFromSession } from "@/lib/audit";
import {
  createStorageMigrationJob,
  listStorageMigrationJobs,
  StorageMigrationError,
} from "@/lib/storage/migration";
import { extractClientIp, requirePlatformAdmin } from "../_auth";

const createMigrationSchema = z.object({
  sourceStorageId: z.string().trim().min(1, "Source storage wajib dipilih."),
  targetStorageId: z.string().trim().min(1, "Target storage wajib dipilih."),
  filterTenantId: z.string().trim().min(1).nullable().optional(),
  normalizeKeys: z.boolean().optional(),
});

export async function GET(req: Request) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  const url = new URL(req.url);
  const rawLimit = url.searchParams.get("limit");
  let limit = 50;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
      return Response.json(
        { error: "Parameter limit harus bilangan bulat 1-200." },
        { status: 400 },
      );
    }
    limit = parsedLimit;
  }

  try {
    const jobs = await listStorageMigrationJobs(limit);
    return Response.json({ ok: true, jobs });
  } catch (err) {
    console.error("api/platform/storage/migrations GET:", err);
    return Response.json(
      { error: "Gagal memuat daftar migrasi storage" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = createMigrationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Payload tidak valid.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  try {
    const job = await createStorageMigrationJob({
      ...parsed.data,
      createdByUserId: authRes.principal.id,
    });

    await recordAuditFromSession(authRes.session, {
      tenantId: job.filterTenantId ?? null,
      action: "storage_migration.create",
      targetType: "storage_migration_job",
      targetId: job.id,
      meta: {
        sourceStorageId: job.sourceStorageId,
        targetStorageId: job.targetStorageId,
        filterTenantId: job.filterTenantId,
        normalizeKeys: job.normalizeKeys,
        totalCount: job.totalCount,
      },
      ip: extractClientIp(req),
    });

    return Response.json({ ok: true, job }, { status: 201 });
  } catch (err) {
    if (err instanceof StorageMigrationError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    const pgCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    if (pgCode === "23503") {
      return Response.json(
        { error: "Tenant filter tidak ditemukan." },
        { status: 400 },
      );
    }
    console.error("api/platform/storage/migrations POST:", err);
    return Response.json(
      { error: "Gagal membuat job migrasi storage" },
      { status: 500 },
    );
  }
}
