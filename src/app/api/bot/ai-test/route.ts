import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { generateKnowledgeReplyPreview } from "@/lib/ai/autoResponder";
import { matchFaqInstantOrRag } from "@/lib/ai/faqMatcher";

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat menjalankan simulasi AI.");
  }

  const raw = (await req.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof raw?.question === "string" ? raw.question.trim() : "";
  if (!question || question.length > 1000) {
    return Response.json(
      { error: "Pertanyaan simulasi wajib diisi (maks 1000 karakter)" },
      { status: 400 },
    );
  }

  const faqMatch = await matchFaqInstantOrRag({
    tenantId: principal.tenantId,
    query: question,
  }).catch(() => ({
    mode: "none" as const,
    entry: null,
    score: 0,
    topEntries: [],
    embedTokens: 0,
    latencyMs: 0,
    model: null,
    guardReason: "matcher_error",
  }));

  if (
    (faqMatch.mode === "direct_exact" || faqMatch.mode === "direct_semantic") &&
    faqMatch.entry
  ) {
    return Response.json({
      ok: true,
      data: {
        reply: faqMatch.entry.content.trim(),
        shouldEscalate: false,
        usedEntries: [{ id: faqMatch.entry.id, title: faqMatch.entry.title }],
        answerSource:
          faqMatch.mode === "direct_exact" ? "faq_instant_exact" : "faq_instant_semantic",
        faqScore: faqMatch.score,
        guardReason: null,
        creditsUsed: 0,
      },
    });
  }

  const res = await generateKnowledgeReplyPreview({
    tenantId: principal.tenantId,
    userId: principal.id,
    question,
    feature: "playground",
    kbEntriesOverride:
      faqMatch.mode === "rag_candidates" && faqMatch.topEntries.length > 0
        ? faqMatch.topEntries.map((r) => r.entry)
        : undefined,
    answerSourceMeta:
      faqMatch.mode === "rag_candidates" && faqMatch.topEntries.length > 0
        ? {
            answerSource: "rag_llm",
            faqScore: faqMatch.score,
            guardReason: faqMatch.guardReason,
          }
        : undefined,
  });

  if (!res.ok) {
    if (res.error?.includes("Spend Cap")) {
      return Response.json(
        { error: "Batas pemakaian AI bulanan (Spend Cap) telah tercapai. Hubungi admin billing." },
        { status: 429 },
      );
    }
    const status = res.error?.includes("GEMINI_API_KEY") ? 503 : 502;
    const error =
      status === 503
        ? "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat lagi."
        : "Gagal menjalankan simulasi AI. Coba lagi beberapa saat lagi.";
    return Response.json({ error }, { status });
  }

  return Response.json({
    ok: true,
    data: {
      reply: res.reply ?? "",
      shouldEscalate: Boolean(res.shouldEscalate),
      usedEntries: res.usedEntries,
      answerSource: res.answerSource ?? "keyword_llm",
      faqScore: res.faqScore ?? (faqMatch.score || undefined),
      guardReason: res.guardReason ?? faqMatch.guardReason ?? null,
      creditsUsed: 1,
    },
  });
}
