import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  MAX_KB_IMPORT_ROWS,
  type ParsedKnowledgeRow,
} from "@/lib/ai/knowledgeImport";
import { bulkCreateKnowledgeEntries } from "@/lib/ai/knowledgeStore";

const entrySchema = z.object({
  rowNumber: z.number().int().min(1).optional(),
  title: z.string(),
  category: z.string().optional().default("Umum"),
  keywords: z.string().optional().default(""),
  content: z.string(),
  isActive: z.boolean().optional().default(true),
  parseError: z.string().optional(),
});

const importKnowledgeSchema = z.object({
  entries: z.array(entrySchema).min(1).max(MAX_KB_IMPORT_ROWS),
});

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengimpor Knowledge Base.");
  }

  const raw = await req.json().catch(() => null);
  const parsed = importKnowledgeSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Payload import Knowledge Base tidak valid.",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  const entries: ParsedKnowledgeRow[] = parsed.data.entries.map((entry, idx) => ({
    rowNumber: entry.rowNumber ?? idx + 2,
    title: entry.title,
    category: entry.category,
    keywords: entry.keywords,
    content: entry.content,
    isActive: entry.isActive,
    ...(entry.parseError ? { parseError: entry.parseError } : {}),
  }));

  try {
    const result = await bulkCreateKnowledgeEntries({
      tenantId: principal.tenantId,
      entries,
      createdBy: principal.id,
    });
    return Response.json({
      ok: true,
      data: {
        inserted: result.inserted,
        summary: result.summary,
        warnings: result.warnings,
      },
      quota: result.quota,
    });
  } catch (err) {
    console.error("api/bot/knowledge/import POST:", err);
    return Response.json({ error: "Gagal mengimpor Knowledge Base" }, { status: 500 });
  }
}
