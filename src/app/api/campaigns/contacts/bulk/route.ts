import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { bulkUpdateContacts } from "@/lib/contacts";

const bulkContactsSchema = z
  .object({
    chatIds: z
      .array(z.string().trim().min(1, "chatId tidak boleh kosong").max(120))
      .min(1, "Minimal 1 kontak harus dipilih.")
      .max(200, "Maksimal 200 kontak per aksi bulk."),
    action: z.enum(["opt_out", "opt_in", "delete", "add_tag", "remove_tag", "reset_outreach"]),
    tag: z.string().trim().max(60, "Tag maksimal 60 karakter").optional(),
  })
  .superRefine((val, ctx) => {
    if ((val.action === "add_tag" || val.action === "remove_tag") && !val.tag?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["tag"],
        message: 'Field "tag" wajib diisi untuk aksi add_tag atau remove_tag.',
      });
    }
  });

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat melakukan aksi massal kontak");
  }

  const parsed = await parseJsonBody(req, bulkContactsSchema);
  if (!parsed.ok) return parsed.response;

  const uniqueChatIds = Array.from(new Set(parsed.data.chatIds));
  const tag =
    parsed.data.action === "add_tag" || parsed.data.action === "remove_tag"
      ? parsed.data.tag?.trim()
      : undefined;

  try {
    const affected = await bulkUpdateContacts(
      principal.tenantId,
      uniqueChatIds,
      parsed.data.action,
      tag,
    );
    return apiOk({ ok: true, affected });
  } catch (err) {
    console.error("campaigns/contacts/bulk POST:", err);
    return apiError(500, "Gagal menjalankan aksi massal kontak.");
  }
}
