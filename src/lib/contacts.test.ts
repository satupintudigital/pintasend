import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("./outreachGate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./outreachGate")>();
  return { ...actual, resetContactOutreach: vi.fn() };
});

import { query } from "@/lib/db";
import { resetContactOutreach } from "./outreachGate";
import { bulkUpdateContacts, listContacts, splitCsvLine, parseContactsCsv } from "./contacts";

const mockedQuery = vi.mocked(query);
const mockedResetOutreach = vi.mocked(resetContactOutreach);

describe("splitCsvLine — RFC4180 ringkas", () => {
  it("baris sederhana", () => {
    expect(splitCsvLine("a,b,c")).toEqual(["a", "b", "c"]);
  });

  it("koma di dalam kutip tidak memecah sel", () => {
    expect(splitCsvLine('"Budi, S.H",0812,x')).toEqual(["Budi, S.H", "0812", "x"]);
  });

  it('escape "" di dalam kutip', () => {
    expect(splitCsvLine('"dia bilang ""hai""",b')).toEqual(['dia bilang "hai"', "b"]);
  });

  it("trim spasi di luar kutip", () => {
    expect(splitCsvLine("  a , b ")).toEqual(["a", "b"]);
  });
});

describe("parseContactsCsv — header fleksibel + normalisasi nomor", () => {
  const csv = [
    "nama,nomor,tags",
    "Budi Santoso,081234567890,vip;pelanggan",
    "Sari,628987654321,prospek",
    ",81123456789,",
    "Grup,1203630123456789@g.us,", // JID grup → dilewati
    "Tidak Valid,abc,",
  ].join("\n");

  it("parse baris valid, lewati nomor rusak & grup", () => {
    const res = parseContactsCsv(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows).toHaveLength(3);
    expect(res.skipped).toBe(2);
    expect(res.rows[0]).toEqual({
      chatId: "6281234567890@c.us",
      name: "Budi Santoso",
      tags: ["vip", "pelanggan"],
    });
    expect(res.rows[1].chatId).toBe("628987654321@c.us");
    expect(res.rows[2]).toEqual({ chatId: "6281123456789@c.us", name: null, tags: [] });
  });

  it("alias kolom phone/name/tag dikenali", () => {
    const res = parseContactsCsv("phone,name,tag\n081234567890,Budi,vip");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0].chatId).toBe("6281234567890@c.us");
  });

  it("header tanpa kolom nomor → error jelas", () => {
    const res = parseContactsCsv("nama,email\nBudi,b@x.com");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toContain("nomor");
  });

  it("file kosong / hanya header → error", () => {
    expect(parseContactsCsv("nama,nomor").ok).toBe(false);
    expect(parseContactsCsv("").ok).toBe(false);
  });

  it("semua baris tidak valid → error", () => {
    const res = parseContactsCsv("nama,nomor\nA,xyz");
    expect(res.ok).toBe(false);
  });

  it("BOM UTF-8 di header ditangani", () => {
    const res = parseContactsCsv("\uFEFFnomor,nama\n081234567890,Budi");
    expect(res.ok).toBe(true);
  });
});

describe("listContacts — outreachStatus filter & mapping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("aliases Contact as c, joins ContactOutreachState, and derives outreachStatus", async () => {
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    mockedQuery
      .mockResolvedValueOnce([{ count: 2 }] as never)
      .mockResolvedValueOnce([
        {
          id: "c1",
          chatId: "628111@c.us",
          name: "A",
          tags: "[]",
          optedOut: false,
          notes: null,
          createdAt: new Date("2026-10-01T00:00:00.000Z"),
          noResponseCount: 2,
          outreachPausedUntil: new Date(futureIso),
          lastOutreachSentAt: new Date("2026-09-30T00:00:00.000Z"),
          lastFlagReason: "2x tanpa respons",
          lastContactResponseAt: null,
        },
        {
          id: "c2",
          chatId: "628222@c.us",
          name: "B",
          tags: '["vip"]',
          optedOut: false,
          notes: null,
          createdAt: "2026-10-02T00:00:00.000Z",
          noResponseCount: 1,
          outreachPausedUntil: null,
          lastOutreachSentAt: "2026-10-01T00:00:00.000Z",
          lastFlagReason: null,
          lastContactResponseAt: "2026-09-01T00:00:00.000Z",
        },
      ] as never);

    const res = await listContacts("t1", {
      q: "A",
      tag: "vip",
      optedOut: false,
      outreachStatus: "paused",
    });

    expect(res.total).toBe(2);
    expect(res.contacts[0]).toMatchObject({
      id: "c1",
      createdAt: "2026-10-01T00:00:00.000Z",
      noResponseCount: 2,
      outreachPausedUntil: futureIso,
      lastOutreachSentAt: "2026-09-30T00:00:00.000Z",
      lastFlagReason: "2x tanpa respons",
      lastContactResponseAt: null,
      outreachStatus: "paused",
    });
    expect(res.contacts[1]).toMatchObject({
      id: "c2",
      noResponseCount: 1,
      outreachPausedUntil: null,
      outreachStatus: "warning",
    });

    const countSql = String(mockedQuery.mock.calls[0]?.[0] ?? "");
    const listSql = String(mockedQuery.mock.calls[1]?.[0] ?? "");
    for (const sql of [countSql, listSql]) {
      expect(sql).toContain('FROM "Contact" c LEFT JOIN "ContactOutreachState" cos ON cos."tenantId" = c."tenantId" AND cos."contactId" = c.id');
      expect(sql).toContain('c."tenantId" = $1');
      expect(sql).toContain('c."chatId" ILIKE');
      expect(sql).toContain('c.tags ILIKE');
      expect(sql).toContain('c."optedOut" =');
      expect(sql).toContain('cos."outreachPausedUntil" > NOW()');
    }
  });

  it("applies warning and active outreachStatus SQL clauses", async () => {
    mockedQuery.mockResolvedValue([] as never);
    await listContacts("t1", { outreachStatus: "warning" });
    expect(String(mockedQuery.mock.calls[0]?.[0] ?? "")).toContain(
      'cos."outreachPausedUntil" IS NULL AND COALESCE(cos."noResponseCount", 0) > 0',
    );

    vi.clearAllMocks();
    mockedQuery.mockResolvedValue([] as never);
    await listContacts("t1", { outreachStatus: "active" });
    expect(String(mockedQuery.mock.calls[0]?.[0] ?? "")).toContain(
      '((cos."outreachPausedUntil" IS NOT NULL AND cos."outreachPausedUntil" <= NOW()) OR (cos."outreachPausedUntil" IS NULL AND COALESCE(cos."noResponseCount", 0) = 0))',
    );
  });
});

describe("bulkUpdateContacts — reset_outreach", () => {
  beforeEach(() => vi.clearAllMocks());

  it("resolves Contact.id by chatId and delegates to resetContactOutreach", async () => {
    mockedQuery.mockResolvedValueOnce([{ id: "c1" }, { id: "c2" }] as never);
    mockedResetOutreach.mockResolvedValueOnce(2);

    const affected = await bulkUpdateContacts("t1", ["628111@c.us", "628222@c.us"], "reset_outreach");
    expect(affected).toBe(2);
    expect(mockedQuery).toHaveBeenCalledWith(
      'SELECT id FROM "Contact" WHERE "tenantId" = $1 AND "chatId" = ANY($2::text[])',
      ["t1", ["628111@c.us", "628222@c.us"]],
    );
    expect(mockedResetOutreach).toHaveBeenCalledWith("t1", ["c1", "c2"]);
  });

  it("returns 0 without calling resetContactOutreach when no contacts match", async () => {
    mockedQuery.mockResolvedValueOnce([] as never);
    const affected = await bulkUpdateContacts("t1", ["628999@c.us"], "reset_outreach");
    expect(affected).toBe(0);
    expect(mockedResetOutreach).not.toHaveBeenCalled();
  });
});
