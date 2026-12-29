import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  recordAuditFromSession: vi.fn(),
}));

vi.mock("@/lib/storage/providers", () => ({
  listStorageProviders: vi.fn(),
  createStorageProvider: vi.fn(),
  updateStorageProvider: vi.fn(),
  deleteStorageProvider: vi.fn(),
  setDefaultStorageProvider: vi.fn(),
  getStorageProviderRecordById: vi.fn(),
}));

vi.mock("@/lib/storage/router", () => ({
  testProviderConnection: vi.fn(),
}));

vi.mock("@/lib/storage/migration", () => {
  class StorageMigrationError extends Error {
    readonly status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "StorageMigrationError";
      this.status = status;
    }
  }
  return {
    StorageMigrationError,
    listStorageMigrationJobs: vi.fn(),
    createStorageMigrationJob: vi.fn(),
    getStorageMigrationJobDetail: vi.fn(),
    runStorageMigrationStep: vi.fn(),
    performStorageMigrationAction: vi.fn(),
    runNextPendingStorageMigrationStep: vi.fn(),
  };
});

import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
import {
  createStorageProvider,
  deleteStorageProvider,
  getStorageProviderRecordById,
  listStorageProviders,
  setDefaultStorageProvider,
  updateStorageProvider,
} from "@/lib/storage/providers";
import { testProviderConnection } from "@/lib/storage/router";
import {
  createStorageMigrationJob,
  getStorageMigrationJobDetail,
  listStorageMigrationJobs,
  performStorageMigrationAction,
  runNextPendingStorageMigrationStep,
  runStorageMigrationStep,
  StorageMigrationError,
} from "@/lib/storage/migration";

import {
  GET as GET_PROVIDERS,
  POST as POST_PROVIDERS,
} from "./providers/route";
import {
  DELETE as DELETE_PROVIDER,
  PATCH as PATCH_PROVIDER,
} from "./providers/[id]/route";
import { POST as POST_TEST_PROVIDER } from "./providers/[id]/test/route";
import { POST as POST_SET_DEFAULT } from "./providers/[id]/set-default/route";
import {
  GET as GET_MIGRATIONS,
  POST as POST_MIGRATIONS,
} from "./migrations/route";
import { GET as GET_MIGRATION_DETAIL } from "./migrations/[id]/route";
import { POST as POST_MIGRATION_STEP } from "./migrations/[id]/step/route";
import { POST as POST_MIGRATION_ACTION } from "./migrations/[id]/action/route";
import { POST as POST_INTERNAL_MIGRATE } from "@/app/api/internal/storage/migrate/route";

const mockedAuth = vi.mocked(auth);
const mockedAudit = vi.mocked(recordAuditFromSession);
const mockedListProviders = vi.mocked(listStorageProviders);
const mockedCreateProvider = vi.mocked(createStorageProvider);
const mockedUpdateProvider = vi.mocked(updateStorageProvider);
const mockedDeleteProvider = vi.mocked(deleteStorageProvider);
const mockedSetDefault = vi.mocked(setDefaultStorageProvider);
const mockedGetProviderRecord = vi.mocked(getStorageProviderRecordById);
const mockedTestConn = vi.mocked(testProviderConnection);
const mockedListJobs = vi.mocked(listStorageMigrationJobs);
const mockedCreateJob = vi.mocked(createStorageMigrationJob);
const mockedGetJobDetail = vi.mocked(getStorageMigrationJobDetail);
const mockedRunStep = vi.mocked(runStorageMigrationStep);
const mockedPerformAction = vi.mocked(performStorageMigrationAction);
const mockedRunNextStep = vi.mocked(runNextPendingStorageMigrationStep);

const platformSession = {
  user: {
    id: "u-platform",
    email: "admin@pintasend.test",
    role: "platform_admin",
    tenantId: "t-platform",
  },
};

const ownerSession = {
  user: {
    id: "u-owner",
    email: "owner@tenant.test",
    role: "owner",
    tenantId: "t-1",
  },
};

const samplePublicProvider = {
  id: "01900000-0000-7000-8000-000000000002",
  slug: "s3-archive",
  name: "S3 Archive",
  kind: "s3_compatible" as const,
  isSystem: false,
  isDefault: false,
  isActive: true,
  endpoint: "https://s3.ap-southeast-1.amazonaws.com",
  region: "ap-southeast-1",
  bucket: "pintasend-media",
  keyPrefix: null,
  forcePathStyle: true,
  accessKeyIdMasked: "AKIA...WXYZ",
  hasSecret: true,
  lastTestStatus: "ok" as const,
  lastTestAt: "2026-12-29T00:00:00.000Z",
  lastTestError: null,
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
  assetCount: 42,
  totalBytes: 102400,
};

const sampleJob = {
  id: "01900000-0000-7000-8000-000000000099",
  sourceStorageId: "01900000-0000-7000-8000-000000000001",
  targetStorageId: "01900000-0000-7000-8000-000000000002",
  filterTenantId: null,
  normalizeKeys: true,
  status: "pending" as const,
  totalCount: 10,
  copiedCount: 0,
  skippedCount: 0,
  failedCount: 0,
  copiedBytes: 0,
  sourceCleanedAt: null,
  lockedUntil: null,
  lastError: null,
  createdByUserId: "u-platform",
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
  finishedAt: null,
};

const origCronSecret = process.env.CRON_SECRET;
const origInternalCronSecret = process.env.INTERNAL_CRON_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.CRON_SECRET;
  delete process.env.INTERNAL_CRON_SECRET;
});

afterEach(() => {
  if (origCronSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = origCronSecret;
  if (origInternalCronSecret === undefined) delete process.env.INTERNAL_CRON_SECRET;
  else process.env.INTERNAL_CRON_SECRET = origInternalCronSecret;
});

describe("Platform Storage Providers API", () => {
  it("GET returns 401 when unauthenticated", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const res = await GET_PROVIDERS();
    expect(res.status).toBe(401);
  });

  it("GET returns 403 for non-platform_admin", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    const res = await GET_PROVIDERS();
    expect(res.status).toBe(403);
    expect(mockedListProviders).not.toHaveBeenCalled();
  });

  it("GET returns providers with stats and without secrets", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedListProviders.mockResolvedValue([
      {
        ...samplePublicProvider,
        secretAccessKeyEnc: "SHOULD_NEVER_LEAK",
        secretAccessKey: "SHOULD_NEVER_LEAK_2",
      } as never,
    ]);

    const res = await GET_PROVIDERS();
    expect(res.status).toBe(200);
    expect(mockedListProviders).toHaveBeenCalledWith({ includeStats: true });

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.providers).toHaveLength(1);
    expect(body.providers[0].accessKeyIdMasked).toBe("AKIA...WXYZ");
    expect(body.providers[0].secretAccessKeyEnc).toBeUndefined();
    expect(body.providers[0].secretAccessKey).toBeUndefined();
  });

  it("POST rejects invalid payload with 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const req = new Request("http://x/api/platform/storage/providers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "BAD SLUG!", name: "" }),
    });
    const res = await POST_PROVIDERS(req);
    expect(res.status).toBe(400);
    expect(mockedCreateProvider).not.toHaveBeenCalled();
  });

  it("POST rejects SSRF / non-HTTPS endpoint with 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const req = new Request("http://x/api/platform/storage/providers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: "local-ssrf",
        name: "Local SSRF",
        endpoint: "http://169.254.169.254/latest/meta-data",
        region: "auto",
        bucket: "bucket-a",
        accessKeyId: "AKIA1234567890",
        secretAccessKey: "secret-value",
      }),
    });
    const res = await POST_PROVIDERS(req);
    expect(res.status).toBe(400);
    expect(mockedCreateProvider).not.toHaveBeenCalled();
  });

  it("POST creates provider and writes audit log without secret", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreateProvider.mockResolvedValue(samplePublicProvider);

    const req = new Request("http://x/api/platform/storage/providers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: "s3-archive",
        name: "S3 Archive",
        endpoint: "https://s3.ap-southeast-1.amazonaws.com",
        region: "ap-southeast-1",
        bucket: "pintasend-media",
        accessKeyId: "AKIA12345678WXYZ",
        secretAccessKey: "super-secret-do-not-audit",
      }),
    });
    const res = await POST_PROVIDERS(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.provider.id).toBe(samplePublicProvider.id);

    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        tenantId: null,
        action: "storage_provider.create",
        targetType: "storage_provider",
        targetId: samplePublicProvider.id,
      }),
    );
    const auditMeta = JSON.stringify(mockedAudit.mock.calls[0]?.[1]?.meta ?? {});
    expect(auditMeta).not.toContain("super-secret-do-not-audit");
  });

  it("PATCH updates provider and audits change", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedUpdateProvider.mockResolvedValue({
      ...samplePublicProvider,
      name: "S3 Archive Renamed",
    });

    const req = new Request(`http://x/api/platform/storage/providers/${samplePublicProvider.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "S3 Archive Renamed", secretAccessKey: "" }),
    });
    const res = await PATCH_PROVIDER(req, {
      params: Promise.resolve({ id: samplePublicProvider.id }),
    });
    expect(res.status).toBe(200);
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_provider.update",
        targetId: samplePublicProvider.id,
      }),
    );
  });

  it("POST rejects invalid bucket name with 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const req = new Request("http://x/api/platform/storage/providers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: "bad-bucket",
        name: "Bad Bucket",
        endpoint: "https://s3.ap-southeast-1.amazonaws.com",
        region: "ap-southeast-1",
        bucket: "BAD_BUCKET",
        forcePathStyle: false,
        accessKeyId: "AKIA1234567890",
        secretAccessKey: "secret-value",
      }),
    });
    const res = await POST_PROVIDERS(req);
    expect(res.status).toBe(400);
    expect(mockedCreateProvider).not.toHaveBeenCalled();
  });

  it("DELETE returns 409 when provider is system/default/non-empty", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedDeleteProvider.mockResolvedValue({
      ok: false,
      status: 409,
      error: "Provider masih digunakan oleh 42 objek media dan tidak dapat dihapus.",
    });

    const res = await DELETE_PROVIDER(
      new Request(`http://x/api/platform/storage/providers/${samplePublicProvider.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: samplePublicProvider.id }) },
    );
    expect(res.status).toBe(409);
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it("DELETE maps PostgreSQL 23503 FK violation to 409", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedDeleteProvider.mockRejectedValue(
      Object.assign(new Error("foreign key violation"), { code: "23503" }),
    );

    const res = await DELETE_PROVIDER(
      new Request(`http://x/api/platform/storage/providers/${samplePublicProvider.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: samplePublicProvider.id }) },
    );
    expect(res.status).toBe(409);
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it("DELETE deletes empty non-system provider and audits", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedDeleteProvider.mockResolvedValue({ ok: true });

    const res = await DELETE_PROVIDER(
      new Request(`http://x/api/platform/storage/providers/${samplePublicProvider.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: samplePublicProvider.id }) },
    );
    expect(res.status).toBe(200);
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_provider.delete",
        targetId: samplePublicProvider.id,
      }),
    );
  });

  it("POST /test returns healthcheck result and audits", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedGetProviderRecord.mockResolvedValue({
      ...samplePublicProvider,
      accessKeyId: "AKIA12345678WXYZ",
      secretAccessKeyEnc: "enc:abc",
    });
    mockedTestConn.mockResolvedValue({ ok: true, latencyMs: 123 });

    const res = await POST_TEST_PROVIDER(
      new Request(`http://x/api/platform/storage/providers/${samplePublicProvider.id}/test`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: samplePublicProvider.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, latencyMs: 123 });
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_provider.test",
        targetId: samplePublicProvider.id,
      }),
    );
  });

  it("POST /set-default switches default and writes audit log", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedSetDefault.mockResolvedValue({
      ...samplePublicProvider,
      isDefault: true,
    });

    const res = await POST_SET_DEFAULT(
      new Request(
        `http://x/api/platform/storage/providers/${samplePublicProvider.id}/set-default`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ id: samplePublicProvider.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.provider.isDefault).toBe(true);
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_provider.set_default",
        targetId: samplePublicProvider.id,
      }),
    );
  });
});

describe("Platform Storage Migrations API", () => {
  it("GET /migrations returns jobs list", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedListJobs.mockResolvedValue([sampleJob]);

    const res = await GET_MIGRATIONS(
      new Request("http://x/api/platform/storage/migrations?limit=25"),
    );
    expect(res.status).toBe(200);
    expect(mockedListJobs).toHaveBeenCalledWith(25);
    const body = await res.json();
    expect(body.jobs).toHaveLength(1);
  });

  it("POST /migrations creates job and audits", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreateJob.mockResolvedValue(sampleJob);

    const req = new Request("http://x/api/platform/storage/migrations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceStorageId: sampleJob.sourceStorageId,
        targetStorageId: sampleJob.targetStorageId,
        normalizeKeys: true,
      }),
    });
    const res = await POST_MIGRATIONS(req);
    expect(res.status).toBe(201);
    expect(mockedCreateJob).toHaveBeenCalledWith({
      sourceStorageId: sampleJob.sourceStorageId,
      targetStorageId: sampleJob.targetStorageId,
      normalizeKeys: true,
      createdByUserId: platformSession.user.id,
    });
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_migration.create",
        targetId: sampleJob.id,
      }),
    );
  });

  it("POST /migrations maps PostgreSQL 23503 FK error to 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreateJob.mockRejectedValue(
      Object.assign(new Error("insert or update violates foreign key"), {
        code: "23503",
      }),
    );

    const req = new Request("http://x/api/platform/storage/migrations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceStorageId: sampleJob.sourceStorageId,
        targetStorageId: sampleJob.targetStorageId,
        filterTenantId: "missing-tenant",
      }),
    });
    const res = await POST_MIGRATIONS(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Tenant filter tidak ditemukan");
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it("GET /migrations/[id] returns 404 when missing", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedGetJobDetail.mockResolvedValue(null);

    const res = await GET_MIGRATION_DETAIL(
      new Request("http://x/api/platform/storage/migrations/missing"),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(res.status).toBe(404);
  });

  it("POST /migrations/[id]/step runs one batch step", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedRunStep.mockResolvedValue({
      job: { ...sampleJob, status: "running", copiedCount: 5 },
      processed: 5,
      copied: 5,
      skipped: 0,
      failed: 0,
      done: false,
    });

    const res = await POST_MIGRATION_STEP(
      new Request(`http://x/api/platform/storage/migrations/${sampleJob.id}/step`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: sampleJob.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.copied).toBe(5);
  });

  it("POST /migrations/[id]/action rejects invalid action with 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const req = new Request(
      `http://x/api/platform/storage/migrations/${sampleJob.id}/action`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "drop_bucket" }),
      },
    );
    const res = await POST_MIGRATION_ACTION(req, {
      params: Promise.resolve({ id: sampleJob.id }),
    });
    expect(res.status).toBe(400);
    expect(mockedPerformAction).not.toHaveBeenCalled();
  });

  it("POST /migrations/[id]/action maps StorageMigrationError 409", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedPerformAction.mockRejectedValue(
      new StorageMigrationError("Cleanup ditolak.", 409),
    );
    const req = new Request(
      `http://x/api/platform/storage/migrations/${sampleJob.id}/action`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cleanup_source" }),
      },
    );
    const res = await POST_MIGRATION_ACTION(req, {
      params: Promise.resolve({ id: sampleJob.id }),
    });
    expect(res.status).toBe(409);
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it("POST /migrations/[id]/action performs action and audits", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedPerformAction.mockResolvedValue({
      job: { ...sampleJob, status: "paused" },
    });
    const req = new Request(
      `http://x/api/platform/storage/migrations/${sampleJob.id}/action`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "pause" }),
      },
    );
    const res = await POST_MIGRATION_ACTION(req, {
      params: Promise.resolve({ id: sampleJob.id }),
    });
    expect(res.status).toBe(200);
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({
        action: "storage_migration.action",
        targetId: sampleJob.id,
      }),
    );
  });
});

describe("POST /api/internal/storage/migrate", () => {
  it("returns 401 when cron secret missing or mismatched", async () => {
    process.env.CRON_SECRET = "expected-secret";
    const res = await POST_INTERNAL_MIGRATE(
      new Request("http://x/api/internal/storage/migrate", {
        method: "POST",
        headers: { "x-cron-secret": "wrong-secret" },
      }),
    );
    expect(res.status).toBe(401);
    expect(mockedRunNextStep).not.toHaveBeenCalled();
  });

  it("runs next migration step when x-cron-secret matches", async () => {
    process.env.INTERNAL_CRON_SECRET = "internal-secret";
    mockedRunNextStep.mockResolvedValue({
      ran: true,
      jobId: sampleJob.id,
      result: {
        job: sampleJob,
        processed: 2,
        copied: 2,
        skipped: 0,
        failed: 0,
        done: false,
      },
    });

    const res = await POST_INTERNAL_MIGRATE(
      new Request("http://x/api/internal/storage/migrate", {
        method: "POST",
        headers: { "x-cron-secret": "internal-secret" },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.ran).toBe(true);
  });
});
