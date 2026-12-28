import { beforeEach, describe, expect, it, vi } from "vitest";

const mockQuery = vi.hoisted(() => vi.fn());
const mockQueryOne = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
}));

vi.mock("@/lib/uuidv7", () => ({
  uuidv7: () => "fp-uuid-1",
}));

import { floatArrayToBuffer } from "./geminiVision";
import {
  OCR_RETENTION_DAYS,
  OCR_VISUAL_SCAN_LIMIT,
  cleanupExpiredOcrFingerprints,
  computeSha256Hex,
  findBestVisualMatch,
  findDuplicateByReferenceKey,
  findDuplicateBySha256,
  getOcrFingerprintById,
  insertOcrFingerprint,
  listOcrFingerprints,
  normalizeReferenceKey,
} from "./fingerprint";

function makeCosinePair(targetCos: number, dims = 8): { a: number[]; b: number[] } {
  const a = new Array<number>(dims).fill(0);
  const b = new Array<number>(dims).fill(0);
  a[0] = 1;
  b[0] = targetCos;
  b[1] = Math.sqrt(Math.max(0, 1 - targetCos * targetCos));
  return { a, b };
}

describe("ocr/fingerprint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("computeSha256Hex", () => {
    it("mengembalikan hex SHA-256 64 karakter huruf kecil yang konsisten via Web Crypto", async () => {
      const emptyHex = await computeSha256Hex(new Uint8Array(0));
      expect(emptyHex).toBe(
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      );
      expect(emptyHex).toMatch(/^[0-9a-f]{64}$/);

      const helloBytes = new TextEncoder().encode("hello");
      const h1 = await computeSha256Hex(helloBytes);
      const h2 = await computeSha256Hex(helloBytes);
      expect(h1).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
      expect(h1).toBe(h2);
    });

    it("hanya meng-hash slice subarray tanpa membaca byte di luar batas", async () => {
      const full = new TextEncoder().encode("xxhelloyy");
      const sub = full.subarray(2, 7);
      const subHex = await computeSha256Hex(sub);
      expect(subHex).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    });
  });

  describe("normalizeReferenceKey", () => {
    it("menghapus spasi/tanda baca, mengubah ke huruf besar, mengembalikan null jika kosong, dan membatasi 80 karakter", () => {
      expect(normalizeReferenceKey(" inv-2026 / 001_a! ")).toBe("INV-2026001A");
      expect(normalizeReferenceKey("   ---   ")).toBe("---");
      expect(normalizeReferenceKey("")).toBeNull();
      expect(normalizeReferenceKey("   !@#$%^&*()   ")).toBeNull();
      expect(normalizeReferenceKey(null)).toBeNull();
      expect(normalizeReferenceKey(undefined)).toBeNull();
      expect(normalizeReferenceKey({})).toBeNull();
      expect(normalizeReferenceKey(123456)).toBe("123456");

      const longRaw = `ref-${"a".repeat(120)}`;
      const normalized = normalizeReferenceKey(longRaw);
      expect(normalized).toHaveLength(80);
      expect(normalized).toBe(`REF-${"A".repeat(76)}`);
    });
  });

  describe("findDuplicateBySha256", () => {
    it("mengembalikan id dan createdAt ISO ketika ditemukan dalam rentang retensi", async () => {
      const created = new Date("2026-12-01T10:00:00.000Z");
      mockQueryOne.mockResolvedValueOnce({ id: "fp-old", createdAt: created });

      const res = await findDuplicateBySha256("t1", "ABCD".repeat(16));
      expect(res).toEqual({ id: "fp-old", createdAt: "2026-12-01T10:00:00.000Z" });
      expect(mockQueryOne).toHaveBeenCalledWith(
        expect.stringContaining('FROM "OcrFingerprint"'),
        ["t1", "abcd".repeat(16), OCR_RETENTION_DAYS],
      );
    });

    it("mengembalikan null jika tidak ada kecocokan atau sha256 kosong", async () => {
      expect(await findDuplicateBySha256("t1", "   ")).toBeNull();
      expect(mockQueryOne).not.toHaveBeenCalled();

      mockQueryOne.mockResolvedValueOnce(undefined);
      expect(await findDuplicateBySha256("t1", "a".repeat(64), 30)).toBeNull();
      expect(mockQueryOne).toHaveBeenCalledWith(expect.any(String), ["t1", "a".repeat(64), 30]);
    });
  });

  describe("findDuplicateByReferenceKey", () => {
    it("menormalisasi referenceKey sebelum query dan mengembalikan duplikat bila cocok", async () => {
      mockQueryOne.mockResolvedValueOnce({ id: "fp-ref-1", createdAt: "2026-12-10T01:02:03.000Z" });

      const res = await findDuplicateByReferenceKey("t1", " trf #9988/bca ");
      expect(res).toEqual({ id: "fp-ref-1", createdAt: "2026-12-10T01:02:03.000Z" });
      expect(mockQueryOne).toHaveBeenCalledWith(
        expect.stringContaining('"referenceKey" = $2'),
        ["t1", "TRF9988BCA", OCR_RETENTION_DAYS],
      );
    });

    it("tidak melakukan query jika referenceKey kosong setelah normalisasi", async () => {
      const res = await findDuplicateByReferenceKey("t1", "   ///   ");
      expect(res).toBeNull();
      expect(mockQueryOne).not.toHaveBeenCalled();
    });
  });

  describe("findBestVisualMatch", () => {
    it("mengembalikan isDuplicateCandidate: false saat cosine 0.9908 vs threshold 0.995", async () => {
      const { a, b } = makeCosinePair(0.9908, 16);
      mockQuery.mockResolvedValueOnce([
        { id: "fp-near", embedding: floatArrayToBuffer(b) },
      ]);

      const res = await findBestVisualMatch("t1", a, 0.995);
      expect(res.id).toBe("fp-near");
      expect(res.maxSimilarity).toBeCloseTo(0.9908, 3);
      expect(res.isDuplicateCandidate).toBe(false);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("LIMIT $3"),
        ["t1", OCR_RETENTION_DAYS, OCR_VISUAL_SCAN_LIMIT],
      );
    });

    it("mengembalikan isDuplicateCandidate: true saat cosine >= 0.995 dan mendukung format BYTEA beragam", async () => {
      const { a, b: bLow } = makeCosinePair(0.9908, 16);
      const { b: bHigh } = makeCosinePair(0.9965, 16);
      const bufHigh = floatArrayToBuffer(bHigh);
      const hexHigh = `\\x${bufHigh.toString("hex")}`;
      const abLow = bufHigh.buffer.slice(0, 0); // empty ArrayBuffer ignored
      void abLow;

      const lowBuf = floatArrayToBuffer(bLow);
      const lowAb = lowBuf.buffer.slice(lowBuf.byteOffset, lowBuf.byteOffset + lowBuf.byteLength);

      mockQuery.mockResolvedValueOnce([
        { id: "fp-low-ab", embedding: lowAb },
        { id: "fp-high-hex", embedding: hexHigh },
      ]);

      const res = await findBestVisualMatch("t1", a, 0.995, 60);
      expect(res.id).toBe("fp-high-hex");
      expect(res.maxSimilarity).toBeCloseTo(0.9965, 3);
      expect(res.isDuplicateCandidate).toBe(true);
      expect(mockQuery).toHaveBeenCalledWith(expect.any(String), [
        "t1",
        60,
        OCR_VISUAL_SCAN_LIMIT,
      ]);
    });

    it("mengembalikan hasil kosong bila vektor kosong", async () => {
      const res = await findBestVisualMatch("t1", [], 0.995);
      expect(res).toEqual({ id: null, maxSimilarity: 0, isDuplicateCandidate: false });
      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  describe("insertOcrFingerprint", () => {
    it("menulis buffer embedding saat ada dan memotong summaryJson maksimal 4000 karakter", async () => {
      mockQuery.mockResolvedValueOnce([]);
      const longSummary = "x".repeat(4500);
      const vec = [0.25, -0.5, 0.75, 0.125];

      const id = await insertOcrFingerprint({
        tenantId: "t1",
        conversationId: "conv-1",
        messageId: "msg-1",
        sha256: "f".repeat(64),
        referenceKey: " inv-001 ",
        embedding: vec,
        r2Key: "t1/ocr/1.jpg",
        mimeType: "image/jpeg",
        status: "valid",
        confidence: 0.94,
        summaryJson: longSummary,
        reason: null,
        tier: "smart",
        modelUsed: "gemini-3.5-flash-lite",
      });

      expect(id).toBe("fp-uuid-1");
      expect(mockQuery).toHaveBeenCalledTimes(1);
      const [sqlText, params] = mockQuery.mock.calls[0] as [string, unknown[]];
      expect(sqlText).toContain('INSERT INTO "OcrFingerprint"');
      expect(params[0]).toBe("fp-uuid-1");
      expect(params[1]).toBe("t1");
      expect(params[5]).toBe("INV-001");
      expect(Buffer.isBuffer(params[6])).toBe(true);
      expect((params[6] as Buffer).byteLength).toBe(vec.length * 4);
      expect(typeof params[11]).toBe("string");
      expect((params[11] as string).length).toBe(4000);
      expect(params[13]).toBe("smart");
    });

    it("menyimpan embedding null bila tidak diberikan dan menserialisasi summaryJson objek", async () => {
      mockQuery.mockResolvedValueOnce([]);

      await insertOcrFingerprint({
        tenantId: "t1",
        sha256: "a".repeat(64),
        status: "duplicate",
        tier: "basic",
        modelUsed: "sha256",
        summaryJson: { extracted: { nominal: 100000 }, note: "ok" },
      });

      const [, params] = mockQuery.mock.calls[0] as [string, unknown[]];
      expect(params[6]).toBeNull();
      expect(params[11]).toBe('{"extracted":{"nominal":100000},"note":"ok"}');
    });
  });

  describe("listOcrFingerprints & getOcrFingerprintById", () => {
    it("listOcrFingerprints mendukung filter status, pagination, dan total", async () => {
      mockQueryOne.mockResolvedValueOnce({ total: 12 });
      mockQuery.mockResolvedValueOnce([
        {
          id: "fp-1",
          tenantId: "t1",
          conversationId: "c1",
          messageId: "m1",
          sha256: "a".repeat(64),
          referenceKey: "INV-1",
          r2Key: "t1/ocr/1.jpg",
          mimeType: "image/jpeg",
          status: "valid",
          confidence: 0.91,
          summaryJson: "{}",
          reason: null,
          tier: "standard",
          modelUsed: "gemini-4-helium",
          createdAt: new Date("2026-12-20T00:00:00.000Z"),
        },
      ]);

      const res = await listOcrFingerprints("t1", {
        status: "valid",
        limit: 500,
        offset: 10,
      });

      expect(res.total).toBe(12);
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0].createdAt).toBe("2026-12-20T00:00:00.000Z");
      expect(mockQueryOne).toHaveBeenCalledWith(
        expect.stringContaining('"status" = $2'),
        ["t1", "valid"],
      );
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("LIMIT $3 OFFSET $4"),
        ["t1", "valid", 100, 10],
      );
    });

    it("getOcrFingerprintById membatasi akses per tenantId", async () => {
      mockQueryOne.mockResolvedValueOnce(undefined);
      expect(await getOcrFingerprintById("t1", "fp-other")).toBeNull();
      expect(mockQueryOne).toHaveBeenCalledWith(
        expect.stringContaining('WHERE id = $1 AND "tenantId" = $2'),
        ["fp-other", "t1"],
      );
    });
  });

  describe("cleanupExpiredOcrFingerprints", () => {
    it("menjalankan DELETE dengan olderThanDays ter-clamp 1..365", async () => {
      mockQuery.mockResolvedValueOnce([{ id: "fp-1" }, { id: "fp-2" }]);
      const countDefault = await cleanupExpiredOcrFingerprints("t1");
      expect(countDefault).toBe(2);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM "OcrFingerprint"'),
        ["t1", 90],
      );

      mockQuery.mockResolvedValueOnce([]);
      await cleanupExpiredOcrFingerprints("t1", 0);
      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining('DELETE FROM "OcrFingerprint"'),
        ["t1", 1],
      );

      mockQuery.mockResolvedValueOnce([{ id: "fp-3" }]);
      await cleanupExpiredOcrFingerprints("t1", 999);
      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining('DELETE FROM "OcrFingerprint"'),
        ["t1", 365],
      );
    });
  });
});
