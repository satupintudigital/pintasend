import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  createKnowledgeEntry,
  deleteKnowledgeEntry,
  listKnowledgeEntries,
} from "@/lib/ai/knowledgeStore";
import { checkFaqQuota } from "@/lib/quota";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat Knowledge Base.");
  }

  try {
    const [entries, quota] = await Promise.all([
      listKnowledgeEntries(principal.tenantId, false),
      checkFaqQuota(principal.tenantId),
    ]);
    return Response.json({
      ok: true,
      canManage: hasPermission(principal, "bot:manage"),
      data: entries,
      quota: { used: quota.used, max: quota.max },
    });
  } catch (err) {
    console.error("api/bot/knowledge GET:", err);
    return Response.json({ error: "Gagal memuat Knowledge Base" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengelola Knowledge Base.");
  }

  const raw = (await req.json().catch(() => null)) as {
    title?: unknown;
    category?: unknown;
    content?: unknown;
    keywords?: unknown;
  } | null;

  const title = typeof raw?.title === "string" ? raw.title.trim() : "";
  const content = typeof raw?.content === "string" ? raw.content.trim() : "";
  const category = typeof raw?.category === "string" ? raw.category.trim() : "Umum";
  const keywords = typeof raw?.keywords === "string" ? raw.keywords.trim() : "";

  if (!title || !content) {
    return Response.json({ error: "Judul dan konten wajib diisi" }, { status: 400 });
  }

  try {
    const quota = await checkFaqQuota(principal.tenantId);
    if (!quota.ok) {
      return Response.json(
        {
          error: `Batas FAQ paket tercapai (${quota.used}/${quota.max}). Upgrade paket atau hapus FAQ yang tidak dipakai.`,
        },
        { status: 403 },
      );
    }
    const created = await createKnowledgeEntry({
      tenantId: principal.tenantId,
      title,
      category,
      content,
      keywords,
      createdBy: principal.id,
    });
    return Response.json({ ok: true, data: created }, { status: 201 });
  } catch (err) {
    console.error("api/bot/knowledge POST:", err);
    return Response.json({ error: "Gagal menyimpan Knowledge Base" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat menghapus Knowledge Base.");
  }

  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  if (!id) {
    return Response.json({ error: "Parameter id wajib diisi" }, { status: 400 });
  }

  try {
    await deleteKnowledgeEntry(principal.tenantId, id);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("api/bot/knowledge DELETE:", err);
    return Response.json({ error: "Gagal menghapus Knowledge Base" }, { status: 500 });
  }
}
