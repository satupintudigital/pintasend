import { beforeEach, describe, expect, it, vi } from "vitest";

const mockQueryOne = vi.hoisted(() => vi.fn());
const mockKvGetRaw = vi.hoisted(() => vi.fn());
const mockKvPutRaw = vi.hoisted(() => vi.fn());
const mockKvDelete = vi.hoisted(() => vi.fn());
const mockEmbedGeminiContent = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  queryOne: mockQueryOne,
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: mockKvGetRaw,
  kvPutRaw: mockKvPutRaw,
  kvDelete: mockKvDelete,
}));

vi.mock("@/lib/ocr/geminiVision", async () => {
  const actual = await vi.importActual<typeof import("./geminiVision")>("./geminiVision");
  return {
    ...actual,
    embedGeminiContent: mockEmbedGeminiContent,
  };
});

import { getOcrPreset } from "./presets";
import { floatArrayToBuffer } from "./geminiVision";
import {
  OCR_CONFIG_CACHE_TTL_S,
  OCR_WIZARD_TOTAL_STEPS,
  buildOcrAnchorText,
  buildOcrPromptGeneratorPrompt,
  getDefaultOcrTenantConfig,
  getOcrTenantConfig,
  invalidateOcrTenantConfig,
  parseOcrWizardStep,
  renderOcrReplyTemplate,
  saveOcrTenantConfig,
  validateOcrConfigPatch,
} from "./config";

describe("parseOcrWizardStep", () => {
  it("accepts integers 1..5 and rejects invalid values", () => {
    expect(OCR_WIZARD_TOTAL_STEPS).toBe(5);
    for (let i = 1; i <= 5; i++) {
      expect(parseOcrWizardStep(i)).toBe(i);
    }
    expect(parseOcrWizardStep(0)).toBeNull();
    expect(parseOcrWizardStep(6)).toBeNull();
    expect(parseOcrWizardStep(2.5)).toBeNull();
    expect(parseOcrWizardStep("1")).toBeNull();
    expect(parseOcrWizardStep(null)).toBeNull();
    expect(parseOcrWizardStep(undefined)).toBeNull();
  });
});

describe("validateOcrConfigPatch", () => {
  it("accepts a valid kampus_ukt config patch", () => {
    const preset = getOcrPreset("kampus_ukt");
    const res = validateOcrConfigPatch({
      isActive: true,
      businessPreset: "kampus_ukt",
      businessName: "Universitas Satu Pintu",
      purpose: preset.purpose,
      systemPrompt: preset.systemPrompt,
      fields: preset.fields,
      escalationRules: preset.escalationRules,
      replyTemplates: preset.replyTemplates,
      replyMode: "hybrid",
      referenceFieldKey: "no_referensi",
      minDocSimilarity: 0.35,
      dupEmbeddingThreshold: 0.995,
      wizardStep: 5,
      wizardCompleted: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.businessPreset).toBe("kampus_ukt");
      expect(res.value.fields).toHaveLength(preset.fields.length);
      expect(res.value.referenceFieldKey).toBe("no_referensi");
      expect(res.value.wizardStep).toBe(5);
      expect(res.value.wizardCompleted).toBe(true);
    }
  });

  it("rejects non-object patch", () => {
    expect(validateOcrConfigPatch(null).ok).toBe(false);
    expect(validateOcrConfigPatch([]).ok).toBe(false);
    expect(validateOcrConfigPatch("invalid").ok).toBe(false);
  });

  it("rejects > 15 fields", () => {
    const fields = Array.from({ length: 16 }, (_, i) => ({
      key: `field_${i}`,
      label: `Field ${i}`,
      type: "string",
      required: false,
      description: "desc",
    }));
    const res = validateOcrConfigPatch({ fields });
    expect(res.ok).toBe(false);
  });

  it("rejects invalid field key regex and duplicate field keys", () => {
    const badStart = validateOcrConfigPatch({
      fields: [
        { key: "123abc", label: "Bad", type: "string", required: true, description: "" },
      ],
    });
    expect(badStart.ok).toBe(false);

    const badSpace = validateOcrConfigPatch({
      fields: [
        { key: "bad key", label: "Bad", type: "string", required: true, description: "" },
      ],
    });
    expect(badSpace.ok).toBe(false);

    const dup = validateOcrConfigPatch({
      fields: [
        { key: "nominal", label: "Nominal 1", type: "number", required: true, description: "" },
        { key: "nominal", label: "Nominal 2", type: "number", required: false, description: "" },
      ],
    });
    expect(dup.ok).toBe(false);
  });

  it("rejects empty or >12 enum options", () => {
    const emptyEnum = validateOcrConfigPatch({
      fields: [
        { key: "status", label: "Status", type: "enum", required: true, description: "", options: [] },
      ],
    });
    expect(emptyEnum.ok).toBe(false);

    const blankEnum = validateOcrConfigPatch({
      fields: [
        { key: "status", label: "Status", type: "enum", required: true, description: "", options: ["  "] },
      ],
    });
    expect(blankEnum.ok).toBe(false);

    const tooManyEnum = validateOcrConfigPatch({
      fields: [
        {
          key: "status",
          label: "Status",
          type: "enum",
          required: true,
          description: "",
          options: Array.from({ length: 13 }, (_, i) => `opt_${i}`),
        },
      ],
    });
    expect(tooManyEnum.ok).toBe(false);
  });

  it("rejects invalid referenceFieldKey", () => {
    const badSyntax = validateOcrConfigPatch({
      referenceFieldKey: "123-bad",
    });
    expect(badSyntax.ok).toBe(false);

    const missingInFields = validateOcrConfigPatch({
      fields: [
        { key: "nominal", label: "Nominal", type: "number", required: true, description: "" },
      ],
      referenceFieldKey: "no_referensi",
    });
    expect(missingInFields.ok).toBe(false);
  });

  it("rejects out-of-range minDocSimilarity, dupEmbeddingThreshold, and minConfidence", () => {
    expect(validateOcrConfigPatch({ minDocSimilarity: 0.05 }).ok).toBe(false);
    expect(validateOcrConfigPatch({ minDocSimilarity: 0.96 }).ok).toBe(false);
    expect(validateOcrConfigPatch({ minDocSimilarity: Number.NaN }).ok).toBe(false);

    expect(validateOcrConfigPatch({ dupEmbeddingThreshold: 0.84 }).ok).toBe(false);
    expect(validateOcrConfigPatch({ dupEmbeddingThreshold: 1.0 }).ok).toBe(false);

    expect(
      validateOcrConfigPatch({ escalationRules: { minConfidence: 0.05 } }).ok,
    ).toBe(false);
    expect(
      validateOcrConfigPatch({ escalationRules: { minConfidence: 1.0 } }).ok,
    ).toBe(false);
    expect(
      validateOcrConfigPatch({
        escalationRules: {
          escalateOnNoteKeywords: Array.from({ length: 21 }, (_, i) => `kw${i}`),
        },
      }).ok,
    ).toBe(false);
  });

  it("rejects invalid replyMode, systemPrompt > 2500 chars, purpose > 500 chars, and invalid wizardStep", () => {
    expect(validateOcrConfigPatch({ replyMode: "auto_magic" }).ok).toBe(false);
    expect(validateOcrConfigPatch({ systemPrompt: "a".repeat(2501) }).ok).toBe(false);
    expect(validateOcrConfigPatch({ purpose: "a".repeat(501) }).ok).toBe(false);
    expect(validateOcrConfigPatch({ wizardStep: 0 }).ok).toBe(false);
    expect(validateOcrConfigPatch({ wizardStep: 6 }).ok).toBe(false);
  });
});

describe("getOcrTenantConfig & cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKvGetRaw.mockResolvedValue(null);
    mockKvPutRaw.mockResolvedValue(undefined);
    mockKvDelete.mockResolvedValue(undefined);
  });

  it("returns default dokumen_umum config when no DB row exists", async () => {
    mockQueryOne.mockResolvedValueOnce(undefined);

    const cfg = await getOcrTenantConfig("t_new");
    expect(cfg).toEqual(getDefaultOcrTenantConfig("t_new"));
    expect(cfg.businessPreset).toBe("dokumen_umum");
    expect(cfg.isActive).toBe(false);
    expect(cfg.replyMode).toBe("hybrid");
    expect(cfg.anchorEmbedding).toBeNull();
    expect(mockKvGetRaw).toHaveBeenCalledWith("ocr:cfg:t_new");
    expect(mockKvPutRaw).toHaveBeenCalledWith(
      "ocr:cfg:t_new",
      expect.any(String),
      OCR_CONFIG_CACHE_TTL_S,
    );
  });

  it("returns KV-cached config without touching Neon and excludes anchorEmbedding", async () => {
    const preset = getOcrPreset("toko_transfer");
    mockKvGetRaw.mockResolvedValueOnce(
      JSON.stringify({
        tenantId: "t_cached",
        isActive: true,
        businessPreset: "toko_transfer",
        businessName: "Toko Maju",
        purpose: preset.purpose,
        systemPrompt: preset.systemPrompt,
        fields: preset.fields,
        escalationRules: preset.escalationRules,
        replyTemplates: preset.replyTemplates,
        replyMode: "template",
        referenceFieldKey: "no_referensi",
        minDocSimilarity: 0.4,
        dupEmbeddingThreshold: 0.99,
        anchorEmbedding: [0.1, 0.2],
        wizardStep: 5,
        wizardCompletedAt: "2026-12-28T00:00:00.000Z",
        wizardDismissedAt: null,
        updatedAt: "2026-12-28T00:00:00.000Z",
      }),
    );

    const cfg = await getOcrTenantConfig("t_cached");
    expect(mockQueryOne).not.toHaveBeenCalled();
    expect(cfg.businessPreset).toBe("toko_transfer");
    expect(cfg.businessName).toBe("Toko Maju");
    expect(cfg.replyMode).toBe("template");
    expect(cfg.anchorEmbedding).toBeNull();
  });

  it("loads anchorEmbedding directly from Neon when includeEmbedding is true", async () => {
    const vec = Array.from({ length: 768 }, (_, i) => (i % 7) * 0.1);
    const buf = floatArrayToBuffer(vec);
    const preset = getOcrPreset("kampus_ukt");

    mockQueryOne.mockResolvedValueOnce({
      tenantId: "t_emb",
      isActive: true,
      businessPreset: "kampus_ukt",
      businessName: "Kampus A",
      purpose: preset.purpose,
      systemPrompt: preset.systemPrompt,
      fieldsJson: JSON.stringify(preset.fields),
      escalationRulesJson: JSON.stringify(preset.escalationRules),
      replyTemplatesJson: JSON.stringify(preset.replyTemplates),
      replyMode: "hybrid",
      referenceFieldKey: "no_referensi",
      minDocSimilarity: 0.35,
      dupEmbeddingThreshold: 0.995,
      anchorEmbedding: buf,
      wizardStep: 5,
      wizardCompletedAt: new Date("2026-12-28T00:00:00.000Z"),
      wizardDismissedAt: null,
      updatedAt: new Date("2026-12-28T01:00:00.000Z"),
    });

    const cfg = await getOcrTenantConfig("t_emb", { includeEmbedding: true });
    expect(mockKvGetRaw).not.toHaveBeenCalled();
    expect(cfg.anchorEmbedding).toBeInstanceOf(Float32Array);
    expect(cfg.anchorEmbedding?.length).toBe(768);
    expect(cfg.anchorEmbedding?.[1]).toBeCloseTo(0.1, 5);
  });

  it("does not include anchorEmbedding inside KV payload when caching from Neon", async () => {
    const preset = getOcrPreset("dokumen_umum");
    mockQueryOne.mockResolvedValueOnce({
      tenantId: "t_db",
      isActive: true,
      businessPreset: "dokumen_umum",
      businessName: "PT ABC",
      purpose: preset.purpose,
      systemPrompt: preset.systemPrompt,
      fieldsJson: JSON.stringify(preset.fields),
      escalationRulesJson: JSON.stringify(preset.escalationRules),
      replyTemplatesJson: JSON.stringify(preset.replyTemplates),
      replyMode: "hybrid",
      referenceFieldKey: "no_referensi",
      minDocSimilarity: 0.35,
      dupEmbeddingThreshold: 0.995,
      wizardStep: 5,
      wizardCompletedAt: null,
      wizardDismissedAt: null,
      updatedAt: "2026-12-28T00:00:00.000Z",
    });

    const cfg = await getOcrTenantConfig("t_db");
    expect(cfg.anchorEmbedding).toBeNull();
    expect(mockKvPutRaw).toHaveBeenCalledTimes(1);
    const cachedJson = mockKvPutRaw.mock.calls[0][1] as string;
    expect(cachedJson).not.toContain("anchorEmbedding");
  });
});

describe("saveOcrTenantConfig & invalidateOcrTenantConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKvDelete.mockResolvedValue(undefined);
  });

  it("upserts Neon row, computes anchorEmbedding when missing or changed, and invalidates KV", async () => {
    const preset = getOcrPreset("kampus_ukt");
    const vec = Array.from({ length: 768 }, () => 0.25);

    mockQueryOne
      .mockResolvedValueOnce(undefined) // initial fetch
      .mockResolvedValueOnce({ updatedAt: "2026-12-28T02:00:00.000Z" }); // upsert

    mockEmbedGeminiContent.mockResolvedValueOnce({
      ok: true,
      embedding: vec,
      model: "gemini-embedding-2",
      usage: { promptTokens: 10, candidatesTokens: 0, totalTokens: 10 },
      latencyMs: 50,
    });

    const saved = await saveOcrTenantConfig("t_save", {
      isActive: true,
      businessPreset: "kampus_ukt",
      businessName: "Universitas Negeri",
      purpose: preset.purpose,
      systemPrompt: preset.systemPrompt,
      fields: preset.fields,
      escalationRules: preset.escalationRules,
      replyTemplates: preset.replyTemplates,
      referenceFieldKey: "no_referensi",
      wizardStep: 5,
      wizardCompleted: true,
    });

    expect(mockEmbedGeminiContent).toHaveBeenCalledTimes(1);
    expect(mockEmbedGeminiContent).toHaveBeenCalledWith({
      text: expect.stringContaining("Universitas Negeri"),
    });
    expect(saved.anchorEmbedding).toBeInstanceOf(Float32Array);
    expect(saved.anchorEmbedding?.length).toBe(768);
    expect(saved.wizardCompletedAt).toBeTruthy();
    expect(mockQueryOne).toHaveBeenCalledTimes(2);
    expect(mockKvDelete).toHaveBeenCalledWith("ocr:cfg:t_save");
  });

  it("tolerates embedGeminiContent failure and still saves config with anchorEmbedding = null", async () => {
    mockQueryOne
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ updatedAt: "2026-12-28T02:00:00.000Z" });

    mockEmbedGeminiContent.mockResolvedValueOnce({
      ok: false,
      model: "gemini-embedding-2",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 20,
      statusCode: 503,
      error: "Service unavailable",
    });

    const saved = await saveOcrTenantConfig("t_fail_emb", {
      businessName: "Klinik Sehat",
      purpose: "Cek kwitansi berobat",
      isActive: true,
    });

    expect(saved.anchorEmbedding).toBeNull();
    expect(saved.businessName).toBe("Klinik Sehat");
    expect(mockQueryOne).toHaveBeenCalledTimes(2);
    expect(mockKvDelete).toHaveBeenCalledWith("ocr:cfg:t_fail_emb");
  });

  it("skips recomputing anchorEmbedding when anchor text is unchanged and embedding exists", async () => {
    const preset = getOcrPreset("dokumen_umum");
    const existingBuf = floatArrayToBuffer(Array.from({ length: 768 }, () => 0.5));

    mockQueryOne
      .mockResolvedValueOnce({
        tenantId: "t_unchanged",
        isActive: false,
        businessPreset: "dokumen_umum",
        businessName: "Toko Jaya",
        purpose: preset.purpose,
        systemPrompt: preset.systemPrompt,
        fieldsJson: JSON.stringify(preset.fields),
        escalationRulesJson: JSON.stringify(preset.escalationRules),
        replyTemplatesJson: JSON.stringify(preset.replyTemplates),
        replyMode: "hybrid",
        referenceFieldKey: "no_referensi",
        minDocSimilarity: 0.35,
        dupEmbeddingThreshold: 0.995,
        anchorEmbedding: existingBuf,
        wizardStep: 4,
        wizardCompletedAt: null,
        wizardDismissedAt: null,
        updatedAt: "2026-12-28T01:00:00.000Z",
      })
      .mockResolvedValueOnce({ updatedAt: "2026-12-28T02:00:00.000Z" });

    const saved = await saveOcrTenantConfig("t_unchanged", {
      isActive: true,
      replyMode: "template",
      wizardStep: 5,
      wizardCompleted: true,
    });

    expect(mockEmbedGeminiContent).not.toHaveBeenCalled();
    expect(saved.anchorEmbedding).toBeInstanceOf(Float32Array);
    expect(saved.anchorEmbedding?.[0]).toBeCloseTo(0.5, 5);
    expect(mockKvDelete).toHaveBeenCalledWith("ocr:cfg:t_unchanged");
  });

  it("invalidateOcrTenantConfig deletes KV key", async () => {
    await invalidateOcrTenantConfig("t_inv");
    expect(mockKvDelete).toHaveBeenCalledWith("ocr:cfg:t_inv");
  });
});

describe("builders and renderOcrReplyTemplate", () => {
  it("builds anchor text and prompt generator prompt cleanly", () => {
    const preset = getOcrPreset("kampus_ukt");
    const anchor = buildOcrAnchorText({
      businessName: "Universitas Demo",
      purpose: "Cek bukti UKT",
      fields: preset.fields.slice(0, 2),
    });
    expect(anchor).toBe(
      "Universitas Demo - Cek bukti UKT - field: Status Pembayaran, Bank / Kanal",
    );

    const prompt = buildOcrPromptGeneratorPrompt({
      businessName: "Universitas Demo",
      businessPreset: "kampus_ukt",
      purpose: "Verifikasi pembayaran UKT",
      fields: preset.fields,
      escalationKeywords: ["cicilan", "pending"],
    });
    expect(prompt).toContain("Universitas Demo");
    expect(prompt).toContain("kampus_ukt");
    expect(prompt).toContain("no_referensi");
    expect(prompt).toContain("cicilan");
    expect(prompt).toContain("{{note}}");
    expect(prompt).toContain("{{reference}}");
  });

  it("renderOcrReplyTemplate replaces only {{note}} and {{reference}} safely with '-' fallback", () => {
    const tpl =
      "Hasil: {{note}} | Ref: {{reference}} | Abaikan: {{unknown}} ${process.env}";

    expect(renderOcrReplyTemplate(tpl, { note: "Nominal sesuai", reference: "TRX-123" })).toBe(
      "Hasil: Nominal sesuai | Ref: TRX-123 | Abaikan: {{unknown}} ${process.env}",
    );

    expect(renderOcrReplyTemplate(tpl, { note: "", reference: null })).toBe(
      "Hasil: - | Ref: - | Abaikan: {{unknown}} ${process.env}",
    );

    // Prevent double-interpolation if note contains {{reference}}
    expect(
      renderOcrReplyTemplate("Note={{note}} Ref={{reference}}", {
        note: "lihat {{reference}}",
        reference: "ABC",
      }),
    ).toBe("Note=lihat {{reference}} Ref=ABC");
  });
});
