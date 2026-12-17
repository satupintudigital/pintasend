import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { generateKnowledgeReplyPreview } from "@/lib/ai/autoResponder";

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

  const res = await generateKnowledgeReplyPreview({
    tenantId: principal.tenantId,
    userId: principal.id,
    question,
    feature: "playground",
  });

  if (!res.ok) {
    return Response.json(
      { error: res.error ?? "Gagal menjalankan simulasi AI" },
      { status: res.error?.includes("GEMINI_API_KEY") ? 503 : 502 },
    );
  }

  return Response.json({
    ok: true,
    data: {
      reply: res.reply ?? "",
      shouldEscalate: Boolean(res.shouldEscalate),
      usedEntries: res.usedEntries,
    },
  });
}
