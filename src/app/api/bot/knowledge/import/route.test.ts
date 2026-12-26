import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { GET as GET_KNOWLEDGE } from "../route";
import { auth } from "@/lib/auth";
import { kvDelete } from "@/lib/cache/kv";
import { query } from "@/lib/db";
import { checkFaqQuota } from "@/lib/quota";
import { MAX_KB_IMPORT_ROWS } from "@/lib/ai/knowledgeImport";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({
  kvDelete: vi.fn().mockResolvedValue(undefined),
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
vi.mock("@/lib/quota", () => ({
  checkFaqQuota: vi.fn(),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const SUPERVISOR = { user: { id: "u3", tenantId: "t1", role: "supervisor" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;
const NO_TENANT = { user: { id: "u4", tenantId: "", role: "owner" } } as never;

function postImport(body: unknown): Request {
  return new Request("http://localhost/api/bot/knowledge/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/bot/knowledge/import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated or missing tenantId", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res1 = await POST(
      postImport({ entries: [{ rowNumber: 2, title: "A", content: "B" }] }),
    );
    expect(res1.status).toBe(401);

    vi.mocked(auth).mockResolvedValue(NO_TENANT);
    const res2 = await POST(
      postImport({ entries: [{ rowNumber: 2, title: "A", content: "B" }] }),
    );
    expect(res2.status).toBe(401);
  });

  it("returns 403 when principal lacks bot:manage permission", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await POST(
      postImport({ entries: [{ rowNumber: 2, title: "A", content: "B" }] }),
    );
    expect(res.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON, empty entries, invalid shape, or >200 rows", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);

    const malformed = await POST(postImport("{not-json"));
    expect(malformed.status).toBe(400);

    const empty = await POST(postImport({ entries: [] }));
    expect(empty.status).toBe(400);

    const invalidShape = await POST(postImport({ entries: [{ title: 123 }] }));
    expect(invalidShape.status).toBe(400);

    const tooMany = await POST(
      postImport({
        entries: Array.from({ length: MAX_KB_IMPORT_ROWS + 1 }, (_, i) => ({
          rowNumber: i + 2,
          title: `Judul ${i}`,
          content: `Konten ${i}`,
        })),
      }),
    );
    expect(tooMany.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("imports ready rows in 1 multi-row INSERT, invalidates cache once, and skips duplicates/over-quota with warnings", async () => {
    vi.mocked(auth).mockResolvedValue(SUPERVISOR);
    vi.mocked(checkFaqQuota).mockResolvedValue({ ok: true, used: 18, max: 20 });

    const now = "2026-12-26T10:00:00.000Z";
    const insertedRows = [
      {
        id: "kb-1",
        tenantId: "t1",
        title: "Promo Akhir Tahun",
        category: "Promo",
        content: "Diskon 20%",
        keywords: "promo, diskon",
        isActive: true,
        createdBy: "u3",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "kb-2",
        tenantId: "t1",
        title: "Cara Bayar",
        category: "Umum",
        content: "Transfer VA atau QRIS",
        keywords: "bayar, qris",
        isActive: false,
        createdBy: "u3",
        createdAt: now,
        updatedAt: now,
      },
    ];

    vi.mocked(query)
      .mockResolvedValueOnce([{ norm_title: "jam operasional" }] as never)
      .mockResolvedValueOnce(insertedRows as never);

    const res = await POST(
      postImport({
        entries: [
          {
            rowNumber: 2,
            title: "  Jam Operasional  ",
            category: "Umum",
            keywords: "jam",
            content: "Sudah ada di DB",
            isActive: true,
          },
          {
            rowNumber: 3,
            title: "Promo Akhir Tahun",
            category: "Promo",
            keywords: "promo, diskon",
            content: "Diskon 20%",
            isActive: true,
          },
          {
            rowNumber: 4,
            title: "promo akhir tahun",
            category: "Promo",
            keywords: "",
            content: "Duplikat dalam file",
            isActive: true,
          },
          {
            rowNumber: 5,
            title: "",
            category: "Umum",
            keywords: "",
            content: "Judul kosong",
            isActive: true,
          },
          {
            rowNumber: 6,
            title: "Cara Bayar",
            category: "",
            keywords: "bayar, qris",
            content: "Transfer VA atau QRIS",
            isActive: false,
          },
          {
            rowNumber: 7,
            title: "Garansi Produk",
            category: "Garansi",
            keywords: "garansi",
            content: "Kelebihan kuota karena tersisa 2 slot",
            isActive: true,
          },
        ],
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: {
        inserted: typeof insertedRows;
        summary: {
          total: number;
          imported: number;
          skippedDuplicate: number;
          skippedQuota: number;
          skippedInvalid: number;
        };
        warnings: Array<{ rowNumber: number; title: string; status: string; reason: string }>;
      };
      quota: { used: number; max: number | null };
    };

    expect(json.ok).toBe(true);
    expect(json.data.inserted).toHaveLength(2);
    expect(json.data.summary).toEqual({
      total: 6,
      imported: 2,
      skippedDuplicate: 2,
      skippedQuota: 1,
      skippedInvalid: 1,
    });
    expect(json.data.warnings).toHaveLength(4);
    expect(json.data.warnings.map((w) => [w.rowNumber, w.status])).toEqual([
      [2, "duplicate_db"],
      [4, "duplicate_file"],
      [5, "invalid"],
      [7, "over_quota"],
    ]);
    expect(json.quota).toEqual({ used: 20, max: 20 });

    // Exactly 2 DB calls: 1 SELECT existing titles + 1 multi-row INSERT
    expect(query).toHaveBeenCalledTimes(2);
    const [selectSql, selectParams] = vi.mocked(query).mock.calls[0]!;
    expect(selectSql).toContain('LOWER(TRIM(title)) AS norm_title');
    expect(selectParams).toEqual(["t1"]);

    const [insertSql, insertParams] = vi.mocked(query).mock.calls[1]!;
    expect(insertSql).toContain('INSERT INTO "KnowledgeEntry"');
    expect(insertSql).toContain("VALUES ($1, $2, $3, $4, $5, $6, $7, $8), ($9, $10, $11, $12, $13, $14, $15, $16)");
    expect(insertParams).toBeDefined();
    expect(insertParams).toHaveLength(16);
    expect(insertParams?.[1]).toBe("t1");
    expect(insertParams?.[2]).toBe("Promo Akhir Tahun");
    expect(insertParams?.[6]).toBe(true);
    expect(insertParams?.[7]).toBe("u3");
    expect(insertParams?.[10]).toBe("Cara Bayar");
    expect(insertParams?.[11]).toBe("Umum");
    expect(insertParams?.[14]).toBe(false);

    // Exactly 1 kvDelete for active KB cache
    expect(kvDelete).toHaveBeenCalledTimes(1);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_kb_active");
  });

  it("returns 200 with imported=0 and full warnings without INSERT or kvDelete when all rows are skipped", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(checkFaqQuota).mockResolvedValue({ ok: false, used: 10, max: 10 });
    vi.mocked(query).mockResolvedValueOnce([{ norm_title: "existing faq" }] as never);

    const res = await POST(
      postImport({
        entries: [
          {
            rowNumber: 2,
            title: "Existing FAQ",
            category: "Umum",
            keywords: "",
            content: "Duplikat",
            isActive: true,
          },
          {
            rowNumber: 3,
            title: "FAQ Baru",
            category: "Umum",
            keywords: "",
            content: "Kuota habis",
            isActive: true,
          },
        ],
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: {
        inserted: unknown[];
        summary: {
          total: number;
          imported: number;
          skippedDuplicate: number;
          skippedQuota: number;
          skippedInvalid: number;
        };
        warnings: Array<{ rowNumber: number; status: string }>;
      };
      quota: { used: number; max: number | null };
    };

    expect(json.ok).toBe(true);
    expect(json.data.inserted).toEqual([]);
    expect(json.data.summary).toEqual({
      total: 2,
      imported: 0,
      skippedDuplicate: 1,
      skippedQuota: 1,
      skippedInvalid: 0,
    });
    expect(json.data.warnings).toHaveLength(2);
    expect(json.quota).toEqual({ used: 10, max: 10 });

    // Only SELECT existing titles was called, no INSERT, no kvDelete
    expect(query).toHaveBeenCalledTimes(1);
    expect(kvDelete).not.toHaveBeenCalled();
  });
});

describe("GET /api/bot/knowledge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns entries together with quota { used, max }", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(query).mockResolvedValueOnce([
      {
        id: "k1",
        tenantId: "t1",
        title: "Jam Buka",
        category: "Umum",
        content: "09:00 - 17:00",
        keywords: "jam",
        isActive: true,
        createdBy: "u1",
        createdAt: "2026-12-26T00:00:00.000Z",
        updatedAt: "2026-12-26T00:00:00.000Z",
      },
    ] as never);
    vi.mocked(checkFaqQuota).mockResolvedValueOnce({ ok: true, used: 1, max: 20 });

    const res = await GET_KNOWLEDGE();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      canManage: boolean;
      data: unknown[];
      quota: { used: number; max: number | null };
    };
    expect(json.ok).toBe(true);
    expect(json.canManage).toBe(true);
    expect(json.data).toHaveLength(1);
    expect(json.quota).toEqual({ used: 1, max: 20 });
  });
});
