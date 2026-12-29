import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQuery,
  mockQueryOne,
  mockGetStorageProviderRecordById,
  mockGetObjectByStorage,
  mockPutObjectToStorage,
  mockHeadObjectByStorage,
  mockDeleteObjectByStorage,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
  mockGetStorageProviderRecordById: vi.fn(),
  mockGetObjectByStorage: vi.fn(),
  mockPutObjectToStorage: vi.fn(),
  mockHeadObjectByStorage: vi.fn(),
  mockDeleteObjectByStorage: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  queryOne: (...args: unknown[]) => mockQueryOne(...args),
}));

vi.mock("./providers", () => ({
  getStorageProviderRecordById: (...args: unknown[]) =>
    mockGetStorageProviderRecordById(...args),
}));

vi.mock("./router", () => ({
  getObjectByStorage: (...args: unknown[]) => mockGetObjectByStorage(...args),
  putObjectToStorage: (...args: unknown[]) => mockPutObjectToStorage(...args),
  headObjectByStorage: (...args: unknown[]) => mockHeadObjectByStorage(...args),
  deleteObjectByStorage: (...args: unknown[]) => mockDeleteObjectByStorage(...args),
}));

import {
  CLEANUP_BATCH_MAX_ITEMS,
  createStorageMigrationJob,
  getStorageMigrationJobDetail,
  listStorageMigrationJobs,
  MIGRATION_BATCH_MAX_BYTES,
  MIGRATION_BATCH_MAX_ITEMS,
  performStorageMigrationAction,
  runNextPendingStorageMigrationStep,
  runStorageMigrationStep,
  StorageMigrationError,
  type StorageMigrationJobRow,
} from "./migration";

const SRC_ID = "01900000-0000-7000-8000-000000000001";
const DST_ID = "01900000-0000-7000-8000-000000000002";
const JOB_ID = "01900000-0000-7000-8000-000000000100";

function makeProvider(id: string, isActive = true) {
  return {
    id,
    slug: id === SRC_ID ? "r2-default" : "b2-target",
    name: id === SRC_ID ? "R2 Default" : "Backblaze B2",
    kind: id === SRC_ID ? "r2_binding" : "s3_compatible",
    isSystem: id === SRC_ID,
    isDefault: id === SRC_ID,
    isActive,
    endpoint: null,
    region: "auto",
    bucket: null,
    keyPrefix: null,
    forcePathStyle: true,
    accessKeyId: null,
    secretAccessKeyEnc: null,
    lastTestStatus: null,
    lastTestAt: null,
    lastTestError: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
  };
}

function makeJobRow(overrides: Partial<StorageMigrationJobRow> = {}): StorageMigrationJobRow {
  return {
    id: JOB_ID,
    sourceStorageId: SRC_ID,
    targetStorageId: DST_ID,
    filterTenantId: null,
    normalizeKeys: true,
    status: "pending",
    totalCount: 2,
    copiedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    copiedBytes: 0,
    sourceCleanedAt: null,
    lockedUntil: null,
    lastError: null,
    createdByUserId: "user-1",
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    finishedAt: null,
    ...overrides,
  };
}

describe("storage migration engine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetStorageProviderRecordById.mockImplementation(async (id: string) => {
      if (id === SRC_ID) return makeProvider(SRC_ID, true);
      if (id === DST_ID) return makeProvider(DST_ID, true);
      return null;
    });
  });

  it("exports expected batch constants", () => {
    expect(MIGRATION_BATCH_MAX_ITEMS).toBe(10);
    expect(MIGRATION_BATCH_MAX_BYTES).toBe(20 * 1024 * 1024);
    expect(CLEANUP_BATCH_MAX_ITEMS).toBe(25);
  });

  it("rejects job creation when source equals target or target is inactive", async () => {
    await expect(
      createStorageMigrationJob({
        sourceStorageId: SRC_ID,
        targetStorageId: SRC_ID,
      }),
    ).rejects.toMatchObject({ status: 400 });

    mockGetStorageProviderRecordById.mockImplementation(async (id: string) => {
      if (id === SRC_ID) return makeProvider(SRC_ID, true);
      if (id === DST_ID) return makeProvider(DST_ID, false);
      return null;
    });

    await expect(
      createStorageMigrationJob({
        sourceStorageId: SRC_ID,
        targetStorageId: DST_ID,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("snapshots matching MediaAsset rows into StorageMigrationItem with canonical keys when normalizeKeys=true", async () => {
    const assets = [
      {
        id: "asset-1",
        tenantId: "tenant-a",
        storageId: SRC_ID,
        r2Key: "legacy/inbox/foto.jpg",
        objectKey: "legacy/inbox/foto.jpg",
        filename: "foto.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1024,
        sha256: null,
        source: "inbox",
        createdAt: "2026-12-10T00:00:00.000Z",
      },
      {
        id: "asset-2",
        tenantId: "tenant-a",
        storageId: SRC_ID,
        r2Key: "ocr/old-receipt.png",
        objectKey: "ocr/old-receipt.png",
        filename: "receipt.png",
        mimeType: "image/png",
        sizeBytes: 2048,
        sha256: "abcdef1234567890",
        source: "ocr",
        createdAt: "2026-12-11T00:00:00.000Z",
      },
    ];

    mockQuery.mockResolvedValueOnce(assets); // SELECT MediaAsset
    mockQueryOne.mockResolvedValueOnce(makeJobRow({ totalCount: 2 })); // INSERT job
    mockQuery.mockResolvedValueOnce([]); // INSERT items

    const job = await createStorageMigrationJob({
      sourceStorageId: SRC_ID,
      targetStorageId: DST_ID,
      filterTenantId: "tenant-a",
      normalizeKeys: true,
      createdByUserId: "user-1",
    });

    expect(job.totalCount).toBe(2);
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FROM "MediaAsset"'),
      [SRC_ID, "tenant-a"],
    );

    const insertItemsCall = mockQuery.mock.calls[1];
    expect(String(insertItemsCall[0])).toContain('INSERT INTO "StorageMigrationItem"');
    const insertParams = insertItemsCall[1] as unknown[];
    // Each row has 8 params: id, jobId, mediaAssetId, sourceStorageId, sourceKey, targetStorageId, targetKey, sizeBytes
    expect(String(insertParams[6])).toMatch(/^tenants\/tenant-a\/inbox\//);
    expect(String(insertParams[14])).toMatch(/^tenants\/tenant-a\/ocr\/2026-12\/abcdef123456-asset-2\.png$/);
  });

  it("runStorageMigrationStep claims lease, copies, verifies HEAD, flips pointer preserving legacyKey, releases lease, and completes", async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const item = {
      id: "item-1",
      jobId: JOB_ID,
      mediaAssetId: "asset-1",
      sourceStorageId: SRC_ID,
      sourceKey: "legacy/foto.jpg",
      targetStorageId: DST_ID,
      targetKey: "tenants/t1/inbox/inbox/kontak/2026-12/asset-1-foto.jpg",
      sizeBytes: payload.byteLength,
      status: "pending",
      error: null,
      updatedAt: "2026-12-29T00:00:00.000Z",
    };

    const claimedJob = makeJobRow({ status: "running", totalCount: 1 });
    const completedJob = makeJobRow({
      status: "completed",
      totalCount: 1,
      copiedCount: 1,
      copiedBytes: payload.byteLength,
      finishedAt: "2026-12-29T00:01:00.000Z",
    });

    mockQueryOne
      .mockResolvedValueOnce(claimedJob) // claim lease UPDATE ... RETURNING
      .mockResolvedValueOnce({
        id: "asset-1",
        storageId: SRC_ID,
        r2Key: "legacy/foto.jpg",
        objectKey: "legacy/foto.jpg",
        legacyKey: null,
        mimeType: "image/jpeg",
        sizeBytes: payload.byteLength,
        sha256: null,
      }) // SELECT live MediaAsset
      .mockResolvedValueOnce({ cnt: 0 }) // remaining pending items
      .mockResolvedValueOnce(completedJob); // final UPDATE job

    mockQuery
      .mockResolvedValueOnce([item]) // SELECT pending items
      .mockResolvedValueOnce([{ id: "asset-1" }]) // UPDATE MediaAsset pointer RETURNING id
      .mockResolvedValueOnce([]) // UPDATE item copied
      .mockResolvedValueOnce([]); // finally release lease

    mockGetObjectByStorage.mockResolvedValueOnce({
      data: payload,
      contentType: "image/jpeg",
      contentLength: payload.byteLength,
    });
    mockPutObjectToStorage.mockResolvedValueOnce({
      storageId: DST_ID,
      objectKey: item.targetKey,
      sizeBytes: payload.byteLength,
      sha256: "deadbeef1234",
    });
    mockHeadObjectByStorage.mockResolvedValueOnce({
      contentLength: payload.byteLength,
      contentType: "image/jpeg",
    });

    const result = await runStorageMigrationStep(JOB_ID);

    expect(result).toEqual({
      job: completedJob,
      processed: 1,
      copied: 1,
      skipped: 0,
      failed: 0,
      done: true,
    });

    // Never deletes source during copy
    expect(mockDeleteObjectByStorage).not.toHaveBeenCalled();

    // Flips MediaAsset pointer with optimistic sourceStorageId guard while preserving legacyKey = COALESCE("legacyKey", "r2Key")
    const flipCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE "MediaAsset"'),
    );
    expect(flipCall).toBeDefined();
    expect(String(flipCall?.[0])).toContain('COALESCE("legacyKey", "r2Key")');
    expect(String(flipCall?.[0])).toContain('AND "storageId" = $5');
    expect(String(flipCall?.[0])).toContain("RETURNING id");
    expect(flipCall?.[1]).toEqual([
      "asset-1",
      DST_ID,
      item.targetKey,
      "deadbeef1234",
      SRC_ID,
    ]);

    // Releases lease in finally
    const releaseCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes('"lockedUntil" = NULL'),
    );
    expect(releaseCall).toBeDefined();
  });

  it("skips deleted or already-migrated assets and records source 404 as failed without aborting other items", async () => {
    const items = [
      {
        id: "item-1",
        jobId: JOB_ID,
        mediaAssetId: "asset-deleted",
        sourceStorageId: SRC_ID,
        sourceKey: "k1",
        targetStorageId: DST_ID,
        targetKey: "tk1",
        sizeBytes: 10,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "item-2",
        jobId: JOB_ID,
        mediaAssetId: "asset-moved",
        sourceStorageId: SRC_ID,
        sourceKey: "k2",
        targetStorageId: DST_ID,
        targetKey: "tk2",
        sizeBytes: 10,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "item-3",
        jobId: JOB_ID,
        mediaAssetId: "asset-404",
        sourceStorageId: SRC_ID,
        sourceKey: "k3",
        targetStorageId: DST_ID,
        targetKey: "tk3",
        sizeBytes: 10,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "item-4",
        jobId: JOB_ID,
        mediaAssetId: "asset-ok",
        sourceStorageId: SRC_ID,
        sourceKey: "k4",
        targetStorageId: DST_ID,
        targetKey: "tk4",
        sizeBytes: 4,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ];

    const finishedJob = makeJobRow({
      status: "completed_with_errors",
      totalCount: 4,
      copiedCount: 1,
      skippedCount: 2,
      failedCount: 1,
      copiedBytes: 4,
      lastError: "source_not_found",
    });

    mockQueryOne
      .mockResolvedValueOnce(makeJobRow({ status: "running", totalCount: 4 })) // claim
      .mockResolvedValueOnce(undefined) // asset-deleted
      .mockResolvedValueOnce({
        id: "asset-moved",
        storageId: DST_ID,
        r2Key: "tk2",
        objectKey: "tk2",
        legacyKey: "k2",
        mimeType: "image/png",
        sizeBytes: 10,
        sha256: null,
      }) // asset-moved
      .mockResolvedValueOnce({
        id: "asset-404",
        storageId: SRC_ID,
        r2Key: "k3",
        objectKey: "k3",
        legacyKey: null,
        mimeType: "image/png",
        sizeBytes: 10,
        sha256: null,
      }) // asset-404
      .mockResolvedValueOnce({
        id: "asset-ok",
        storageId: SRC_ID,
        r2Key: "k4",
        objectKey: "k4",
        legacyKey: null,
        mimeType: "image/png",
        sizeBytes: 4,
        sha256: null,
      }) // asset-ok
      .mockResolvedValueOnce({ cnt: 0 }) // remaining
      .mockResolvedValueOnce(finishedJob); // final UPDATE

    mockQuery
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([]) // asset-deleted skipped
      .mockResolvedValueOnce([]) // asset-moved skipped
      .mockResolvedValueOnce([]) // asset-404 failed
      .mockResolvedValueOnce([{ id: "asset-ok" }]) // asset-ok UPDATE MediaAsset RETURNING id
      .mockResolvedValue([]);

    mockGetObjectByStorage
      .mockResolvedValueOnce(null) // asset-404 missing
      .mockResolvedValueOnce({
        data: new Uint8Array([9, 8, 7, 6]),
        contentType: "image/png",
        contentLength: 4,
      });
    mockPutObjectToStorage.mockResolvedValueOnce({
      storageId: DST_ID,
      objectKey: "tk4",
      sizeBytes: 4,
      sha256: "sha4",
    });
    mockHeadObjectByStorage.mockResolvedValueOnce({
      contentLength: 4,
      contentType: "image/png",
    });

    const res = await runStorageMigrationStep(JOB_ID);
    expect(res.processed).toBe(4);
    expect(res.skipped).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.copied).toBe(1);
    expect(res.done).toBe(true);
    expect(res.job.status).toBe("completed_with_errors");

    const failedUpdate = mockQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE "StorageMigrationItem"') &&
        c[1]?.[0] === "item-3",
    );
    expect(failedUpdate?.[1]).toEqual(["item-3", "failed", "source_not_found"]);
  });

  it("stops early after processing at least 1 item when MIGRATION_BATCH_MAX_BYTES is reached", async () => {
    const bigData = new Uint8Array(MIGRATION_BATCH_MAX_BYTES + 10);
    const items = [
      {
        id: "item-big",
        jobId: JOB_ID,
        mediaAssetId: "asset-big",
        sourceStorageId: SRC_ID,
        sourceKey: "big",
        targetStorageId: DST_ID,
        targetKey: "tbig",
        sizeBytes: bigData.byteLength,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "item-next",
        jobId: JOB_ID,
        mediaAssetId: "asset-next",
        sourceStorageId: SRC_ID,
        sourceKey: "next",
        targetStorageId: DST_ID,
        targetKey: "tnext",
        sizeBytes: 10,
        status: "pending",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ];

    const runningJob = makeJobRow({
      status: "running",
      totalCount: 2,
      copiedCount: 1,
      copiedBytes: bigData.byteLength,
    });

    mockQueryOne
      .mockResolvedValueOnce(makeJobRow({ status: "running", totalCount: 2 }))
      .mockResolvedValueOnce({
        id: "asset-big",
        storageId: SRC_ID,
        r2Key: "big",
        objectKey: "big",
        legacyKey: null,
        mimeType: "application/octet-stream",
        sizeBytes: bigData.byteLength,
        sha256: null,
      })
      .mockResolvedValueOnce({ cnt: 1 })
      .mockResolvedValueOnce(runningJob);

    mockQuery
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([{ id: "asset-big" }])
      .mockResolvedValue([]);

    mockGetObjectByStorage.mockResolvedValueOnce({
      data: bigData,
      contentType: "application/octet-stream",
      contentLength: bigData.byteLength,
    });
    mockPutObjectToStorage.mockResolvedValueOnce({
      storageId: DST_ID,
      objectKey: "tbig",
      sizeBytes: bigData.byteLength,
      sha256: "bigsha",
    });
    mockHeadObjectByStorage.mockResolvedValueOnce({
      contentLength: bigData.byteLength,
      contentType: "application/octet-stream",
    });

    const res = await runStorageMigrationStep(JOB_ID);
    expect(res.processed).toBe(1);
    expect(res.copied).toBe(1);
    expect(res.done).toBe(false);
    expect(mockGetObjectByStorage).toHaveBeenCalledTimes(1);
  });

  it("retry_failed rejects with 409 when status is running or lease is active, and retries atomically otherwise", async () => {
    mockQueryOne.mockResolvedValueOnce(
      makeJobRow({ status: "running", failedCount: 1 }),
    );
    await expect(
      performStorageMigrationAction(JOB_ID, "retry_failed"),
    ).rejects.toMatchObject({ status: 409 });

    const futureLease = new Date(Date.now() + 60_000).toISOString();
    mockQueryOne.mockResolvedValueOnce(
      makeJobRow({
        status: "completed_with_errors",
        failedCount: 1,
        lockedUntil: futureLease,
      }),
    );
    await expect(
      performStorageMigrationAction(JOB_ID, "retry_failed"),
    ).rejects.toMatchObject({ status: 409 });

    // Race case: SQL atomic claim returns null
    mockQueryOne
      .mockResolvedValueOnce(
        makeJobRow({
          status: "completed_with_errors",
          failedCount: 1,
          lockedUntil: null,
        }),
      )
      .mockResolvedValueOnce(undefined);
    await expect(
      performStorageMigrationAction(JOB_ID, "retry_failed"),
    ).rejects.toMatchObject({ status: 409 });

    // Verify SQL WHERE clause includes status and lease guard
    const claimCall = mockQueryOne.mock.calls.find((c) =>
      String(c[0]).includes("status = 'completed_with_errors'"),
    );
    expect(String(claimCall?.[0])).toContain(
      '("lockedUntil" IS NULL OR "lockedUntil" < NOW())',
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("cleanup_source rejects with 409 when status !== completed, failedCount > 0, or already cleaned", async () => {
    mockQueryOne.mockResolvedValueOnce(makeJobRow({ status: "running" }));
    await expect(
      performStorageMigrationAction(JOB_ID, "cleanup_source"),
    ).rejects.toMatchObject({ status: 409 });

    mockQueryOne.mockResolvedValueOnce(
      makeJobRow({ status: "completed", failedCount: 1 }),
    );
    await expect(
      performStorageMigrationAction(JOB_ID, "cleanup_source"),
    ).rejects.toMatchObject({ status: 409 });

    mockQueryOne.mockResolvedValueOnce(
      makeJobRow({
        status: "completed",
        failedCount: 0,
        sourceCleanedAt: "2026-12-29T01:00:00.000Z",
      }),
    );
    await expect(
      performStorageMigrationAction(JOB_ID, "cleanup_source"),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("cleanup_source verifies target HEAD, deletes source in chunks, and sets sourceCleanedAt when remainingToClean === 0", async () => {
    const completedJob = makeJobRow({
      status: "completed",
      totalCount: 2,
      copiedCount: 2,
      failedCount: 0,
      sourceCleanedAt: null,
    });
    const cleanedJob = makeJobRow({
      ...completedJob,
      sourceCleanedAt: "2026-12-29T02:00:00.000Z",
    });

    const copiedItems = [
      {
        id: "item-1",
        jobId: JOB_ID,
        mediaAssetId: "a1",
        sourceStorageId: SRC_ID,
        sourceKey: "s1",
        targetStorageId: DST_ID,
        targetKey: "t1",
        sizeBytes: 100,
        status: "copied",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "item-2",
        jobId: JOB_ID,
        mediaAssetId: "a2",
        sourceStorageId: SRC_ID,
        sourceKey: "s2",
        targetStorageId: DST_ID,
        targetKey: "t2",
        sizeBytes: 200,
        status: "copied",
        error: null,
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ];

    mockQueryOne
      .mockResolvedValueOnce(completedJob) // initial read
      .mockResolvedValueOnce(completedJob) // claim lease
      .mockResolvedValueOnce({ remaining: 0, stuck: 0 }) // remainingToClean & stuckCount
      .mockResolvedValueOnce(cleanedJob); // mark sourceCleanedAt

    mockQuery
      .mockResolvedValueOnce(copiedItems) // SELECT copied items AND error IS NULL LIMIT 25
      .mockResolvedValue([]); // updates + lease release

    mockHeadObjectByStorage
      .mockResolvedValueOnce({ contentLength: 100, contentType: "image/jpeg" })
      .mockResolvedValueOnce({ contentLength: 200, contentType: "image/jpeg" });
    mockDeleteObjectByStorage.mockResolvedValue(undefined);

    const res = await performStorageMigrationAction(JOB_ID, "cleanup_source");
    expect(res).toMatchObject({
      deletedCount: 2,
      remainingToClean: 0,
      stuckCount: 0,
      sourceCleanedAt: "2026-12-29T02:00:00.000Z",
    });
    expect(String(mockQuery.mock.calls[0]?.[0])).toContain("AND error IS NULL");
    expect(mockHeadObjectByStorage).toHaveBeenCalledTimes(2);
    expect(mockDeleteObjectByStorage).toHaveBeenCalledWith(SRC_ID, "s1");
    expect(mockDeleteObjectByStorage).toHaveBeenCalledWith(SRC_ID, "s2");
  });

  it("cleanup_source skips deleting source when target HEAD is missing and does not set sourceCleanedAt when stuckCount > 0", async () => {
    const completedJob = makeJobRow({
      status: "completed",
      totalCount: 1,
      copiedCount: 1,
      failedCount: 0,
      sourceCleanedAt: null,
    });

    mockQueryOne
      .mockResolvedValueOnce(completedJob)
      .mockResolvedValueOnce(completedJob)
      .mockResolvedValueOnce({ remaining: 0, stuck: 1 }); // 0 remaining, 1 stuck

    mockQuery
      .mockResolvedValueOnce([
        {
          id: "item-1",
          jobId: JOB_ID,
          mediaAssetId: "a1",
          sourceStorageId: SRC_ID,
          sourceKey: "s1",
          targetStorageId: DST_ID,
          targetKey: "t1",
          sizeBytes: 100,
          status: "copied",
          error: null,
          updatedAt: "2026-12-29T00:00:00.000Z",
        },
      ])
      .mockResolvedValue([]);

    mockHeadObjectByStorage.mockResolvedValueOnce(null);

    const res = await performStorageMigrationAction(JOB_ID, "cleanup_source");
    expect(res).toMatchObject({
      deletedCount: 0,
      remainingToClean: 0,
      stuckCount: 1,
      sourceCleanedAt: null,
    });
    expect(mockDeleteObjectByStorage).not.toHaveBeenCalled();
  });

  it("marks migration item skipped when optimistic storageId guard updates 0 rows", async () => {
    const payload = new Uint8Array([1, 2, 3]);
    const item = {
      id: "item-race",
      jobId: JOB_ID,
      mediaAssetId: "asset-race",
      sourceStorageId: SRC_ID,
      sourceKey: "legacy/race.jpg",
      targetStorageId: DST_ID,
      targetKey: "tenants/t1/inbox/race.jpg",
      sizeBytes: payload.byteLength,
      status: "pending",
      error: null,
      updatedAt: "2026-12-29T00:00:00.000Z",
    };

    mockQueryOne
      .mockResolvedValueOnce(makeJobRow({ status: "running", totalCount: 1 }))
      .mockResolvedValueOnce({
        id: "asset-race",
        storageId: SRC_ID,
        r2Key: "legacy/race.jpg",
        objectKey: "legacy/race.jpg",
        legacyKey: null,
        mimeType: "image/jpeg",
        sizeBytes: payload.byteLength,
        sha256: null,
      })
      .mockResolvedValueOnce({ cnt: 0 })
      .mockResolvedValueOnce(
        makeJobRow({ status: "completed", totalCount: 1, skippedCount: 1 }),
      );

    mockQuery
      .mockResolvedValueOnce([item]) // SELECT pending items
      .mockResolvedValueOnce([]) // optimistic UPDATE MediaAsset returns 0 rows
      .mockResolvedValueOnce([]) // UPDATE item skipped
      .mockResolvedValueOnce([]); // release lease

    mockGetObjectByStorage.mockResolvedValueOnce({
      data: payload,
      contentType: "image/jpeg",
      contentLength: payload.byteLength,
    });
    mockPutObjectToStorage.mockResolvedValueOnce({
      storageId: DST_ID,
      objectKey: item.targetKey,
      sizeBytes: payload.byteLength,
      sha256: "racesha",
    });
    mockHeadObjectByStorage.mockResolvedValueOnce({
      contentLength: payload.byteLength,
      contentType: "image/jpeg",
    });

    const res = await runStorageMigrationStep(JOB_ID);
    expect(res).toMatchObject({
      processed: 1,
      copied: 0,
      skipped: 1,
      failed: 0,
      done: true,
    });

    const skipUpdate = mockQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE "StorageMigrationItem"') &&
        c[1]?.[0] === "item-race",
    );
    expect(skipUpdate?.[1]).toEqual([
      "item-race",
      "skipped",
      "source_storage_changed",
    ]);
  });

  it("lists jobs, fetches detail, and handles runNextPendingStorageMigrationStep", async () => {
    const job = makeJobRow();
    mockQuery.mockResolvedValueOnce([job]);
    const list = await listStorageMigrationJobs(20);
    expect(list).toHaveLength(1);

    mockQueryOne
      .mockResolvedValueOnce(job)
      .mockResolvedValueOnce({ cnt: 3 });
    mockQuery.mockResolvedValueOnce([]);
    const detail = await getStorageMigrationJobDetail(JOB_ID);
    expect(detail?.copiedPendingCleanupCount).toBe(3);

    mockQueryOne.mockResolvedValueOnce(undefined);
    const none = await runNextPendingStorageMigrationStep();
    expect(none).toEqual({ ran: false });

    expect(new StorageMigrationError("conflict", 409).status).toBe(409);
  });
});
