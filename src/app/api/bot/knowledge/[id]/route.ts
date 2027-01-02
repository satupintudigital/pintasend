import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  DuplicateKnowledgeTitleError,
  InvalidDirectReplyError,
  deleteKnowledgeEntry,
  updateKnowledgeEntry,
} from "@/lib/ai/knowledgeStore";
import {
  MAX_KB_MEDIA_ITEMS,
  sanitizeKnowledgeMediaItems,
} from "@/lib/ai/knowledgeMedia";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";

const knowledgeMediaItemSchema = z.object({
  url: z.string().trim().min(1, "URL gambar wajib diisi").max(1000, "URL gambar terlalu panjang"),
  caption: z.string().trim().max(200, "Keterangan maksimal 200 karakter").optional(),
});

const patchKnowledgeSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Judul wajib diisi")
      .max(200, "Judul maksimal 200 karakter")
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, "Konten wajib diisi")
      .max(10000, "Konten maksimal 10.000 karakter")
      .optional(),
    category: z
      .string()
      .trim()
      .min(1, "Kategori wajib diisi")
      .max(80, "Kategori maksimal 80 karakter")
      .optional(),
    keywords: z.string().trim().max(500, "Kata kunci maksimal 500 karakter").optional(),
    directReplyEnabled: z.boolean().optional(),
    sampleQuestions: z.string().trim().max(2000, "Variasi pertanyaan maksimal 2.000 karakter").optional(),
    mediaUrls: z
      .array(knowledgeMediaItemSchema)
      .max(MAX_KB_MEDIA_ITEMS, `Maksimal ${MAX_KB_MEDIA_ITEMS} gambar per entri`)
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "Minimal satu field harus diubah.",
  });

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengelola Knowledge Base.");
  }

  const id = (await params).id.trim();
  if (!id) return apiError(400, "ID tidak valid.");

  const parsed = await parseJsonBody(req, patchKnowledgeSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const payload = {
      ...parsed.data,
      ...(parsed.data.mediaUrls !== undefined
        ? { mediaUrls: sanitizeKnowledgeMediaItems(parsed.data.mediaUrls) }
        : {}),
    };
    const updated = await updateKnowledgeEntry(principal.tenantId, id, payload);
    if (!updated) {
      return apiError(404, "Entri Knowledge Base tidak ditemukan.");
    }
    return apiOk({ ok: true, data: updated });
  } catch (err) {
    if (err instanceof DuplicateKnowledgeTitleError) {
      return apiError(409, err.message);
    }
    if (err instanceof InvalidDirectReplyError) {
      return apiError(400, err.message);
    }
    console.error("api/bot/knowledge/[id] PATCH:", err);
    return apiError(500, "Gagal memperbarui Knowledge Base.");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat menghapus Knowledge Base.");
  }

  const id = (await params).id.trim();
  if (!id) return apiError(400, "ID tidak valid.");

  try {
    const deleted = await deleteKnowledgeEntry(principal.tenantId, id);
    if (!deleted) {
      return apiError(404, "Entri Knowledge Base tidak ditemukan.");
    }
    return apiOk({ ok: true });
  } catch (err) {
    console.error("api/bot/knowledge/[id] DELETE:", err);
    return apiError(500, "Gagal menghapus Knowledge Base.");
  }
}
