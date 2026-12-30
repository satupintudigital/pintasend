import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
  embedGeminiContent: vi.fn(),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: mocks.kvGetRaw,
  kvPutRaw: mocks.kvPutRaw,
  kvDelete: mocks.kvDelete,
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mocks.getChatD1,
  queryChatD1: mocks.queryChatD1,
  queryChatD1One: mocks.queryChatD1One,
}));

vi.mock("@/lib/ocr/geminiVision", () => ({
  embedGeminiContent: mocks.embedGeminiContent,
}));

import { packInt8Base64, quantizeInt8 } from "./faqVector";
import {
  matchExactFaq,
  matchFaqInstantOrRag,
  upsertKnowledgeVector,
  type CachedKbVectorPack,
} from "./faqMatcher";
import type { KnowledgeEntryRecord } from "./knowledgeStore";

function vecPair(baseAngle: number) {
  return Array.from({ length: 16 }, (_, i) => Math.cos(i * 0.4 + baseAngle));
}

function makePack(items: Array<{
  id: string;
  title: string;
  content: string;
  keywords?: string;
  sampleQuestions?: string;
  directReplyEnabled: boolean;
  vec: number[];
}>): CachedKbVectorPack {
  return {
    v: 1,
    embeddingModel: "gemini-embedding-2",
    dims: 16,
    updatedAt: "2026-12-29T14:00:00.000Z",
    items: items.map((it) => {
      const { int8, scale } = quantizeInt8(it.vec);
      return {
        id: it.id,
        title: it.title,
        category: "PMB",
        content: it.content,
        keywords: it.keywords ?? "",
        sampleQuestions: it.sampleQuestions ?? "",
        directReplyEnabled: it.directReplyEnabled,
        scaleF32: scale,
        vecB64: packInt8Base64(int8),
      };
    }),
  };
}

describe("faqMatcher (D1+KV 0 CU Neon)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getChatD1.mockResolvedValue({});
    mocks.kvDelete.mockResolvedValue(undefined);
    mocks.kvPutRaw.mockResolvedValue(undefined);
  });

  it("Layer 0A: exact matches title/sampleQuestions with 0 embedding calls", async () => {
    const v1 = vecPair(0);
    const pack = makePack([
      {
        id: "e1",
        title: "Alamat Kampus",
        content: "Jl. Rumah Sakit Haji No. 12, Medan.",
        sampleQuestions: "lokasi kampus dimana\nalamat lengkap",
        directReplyEnabled: true,
        vec: v1,
      },
    ]);
    mocks.kvGetRaw.mockResolvedValue(JSON.stringify(pack));

    const res = await matchFaqInstantOrRag({
      tenantId: "t1",
      query: "Lokasi kampus dimana?",
    });

    expect(res.mode).toBe("direct_exact");
    expect(res.entry?.id).toBe("e1");
    expect(res.embedTokens).toBe(0);
    expect(mocks.embedGeminiContent).not.toHaveBeenCalled();
    expect(mocks.queryChatD1).not.toHaveBeenCalled();
  });

  it("Layer 0B: returns direct_semantic (0 credit) when score >= 0.84, margin ok, guard pass", async () => {
    const vAlamat = vecPair(0.0);
    const vUkt = vecPair(2.4);
    const pack = makePack([
      {
        id: "e1",
        title: "Alamat Kampus",
        content: "Jl. Contoh No. 1, Medan.",
        keywords: "alamat,lokasi",
        directReplyEnabled: true,
        vec: vAlamat,
      },
      {
        id: "e2",
        title: "Biaya UKT S1",
        content: "UKT mulai Rp 4.000.000/semester.",
        keywords: "ukt,biaya",
        directReplyEnabled: true,
        vec: vUkt,
      },
    ]);
    mocks.kvGetRaw.mockResolvedValue(JSON.stringify(pack));
    // Query vector almost identical to vAlamat
    mocks.embedGeminiContent.mockResolvedValue({
      ok: true,
      model: "gemini-embedding-2",
      embedding: vAlamat.map((x, i) => x + (i % 2 === 0 ? 0.01 : -0.01)),
      usage: { promptTokens: 9, candidatesTokens: 0, totalTokens: 9 },
      latencyMs: 120,
    });

    const res = await matchFaqInstantOrRag({
      tenantId: "t1",
      query: "Tolong share posisi kampus ya",
    });

    expect(res.mode).toBe("direct_semantic");
    expect(res.entry?.id).toBe("e1");
    expect(res.score).toBeGreaterThanOrEqual(0.84);
    expect(res.guardReason).toBeNull();
  });

  it("blocks direct reply when entity guard fails and falls back to rag_candidates", async () => {
    const vGel1 = vecPair(0.0);
    const vOther = vecPair(2.5);
    const pack = makePack([
      {
        id: "gel1",
        title: "Jadwal PMB Gelombang 1",
        content: "Gelombang 1 dibuka Jan–Mar 2026.",
        keywords: "jadwal,gelombang 1,pmb",
        directReplyEnabled: true,
        vec: vGel1,
      },
      {
        id: "other",
        title: "Nomor Rekening",
        content: "Bank ABC 123456.",
        directReplyEnabled: true,
        vec: vOther,
      },
    ]);
    mocks.kvGetRaw.mockResolvedValue(JSON.stringify(pack));
    mocks.embedGeminiContent.mockResolvedValue({
      ok: true,
      model: "gemini-embedding-2",
      embedding: vGel1,
      usage: { promptTokens: 10, candidatesTokens: 0, totalTokens: 10 },
      latencyMs: 110,
    });

    const res = await matchFaqInstantOrRag({
      tenantId: "t1",
      query: "Jadwal PMB Gelombang 2 kapan?",
    });

    expect(res.mode).toBe("rag_candidates");
    expect(res.guardReason).toBe("entity_mismatch:gelombang 2");
  });

  it("degrades gracefully to mode='none' when embedding API fails", async () => {
    const pack = makePack([
      {
        id: "e1",
        title: "Jam Operasional",
        content: "Senin–Jumat 08:00–16:00.",
        directReplyEnabled: true,
        vec: vecPair(0),
      },
    ]);
    mocks.kvGetRaw.mockResolvedValue(JSON.stringify(pack));
    mocks.embedGeminiContent.mockResolvedValue({
      ok: false,
      model: "gemini-embedding-2",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 4000,
      statusCode: 504,
      error: "timeout",
    });

    const res = await matchFaqInstantOrRag({
      tenantId: "t1",
      query: "kapan kantor buka?",
    });
    expect(res.mode).toBe("none");
    expect(res.guardReason).toBe("embed_unavailable");
  });

  it("skips re-embedding in upsertKnowledgeVector when contentHash matches", async () => {
    const entry: KnowledgeEntryRecord = {
      id: "kb1",
      tenantId: "t1",
      title: "Jam Buka",
      category: "Umum",
      content: "08.00–16.00 WIB",
      keywords: "jam",
      isActive: true,
      directReplyEnabled: true,
      sampleQuestions: "buka jam berapa",
      createdBy: null,
      createdAt: "2026-12-29T00:00:00Z",
      updatedAt: "2026-12-29T00:00:00Z",
    };

    const { buildEmbedTextForEntry, computeKbContentHash, FAQ_EMBEDDING_MODEL } = await import(
      "./faqVector"
    );
    const sameHash = await computeKbContentHash(
      buildEmbedTextForEntry(entry),
      FAQ_EMBEDDING_MODEL,
    );
    mocks.queryChatD1One.mockResolvedValue({ contentHash: sameHash });
    mocks.queryChatD1.mockResolvedValue([]);

    const res = await upsertKnowledgeVector(entry);
    expect(res).toEqual({ ok: true, skipped: true });
    expect(mocks.embedGeminiContent).not.toHaveBeenCalled();
    expect(mocks.kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_kb_vec");
  });

  it("ignores directReplyEnabled=false during exact match", () => {
    const entry: KnowledgeEntryRecord = {
      id: "kb1",
      tenantId: "t1",
      title: "Perbandingan Jalur Masuk",
      category: "PMB",
      content: "Tersedia jalur prestasi dan reguler.",
      keywords: "",
      isActive: true,
      directReplyEnabled: false,
      createdBy: null,
      createdAt: "",
      updatedAt: "",
    };
    expect(matchExactFaq("Perbandingan Jalur Masuk", [entry])).toBeNull();
  });
});
