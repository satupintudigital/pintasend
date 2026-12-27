import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import {
  deleteOrCancelCampaign,
  getCampaignDetail,
  updateCampaignDraft,
} from "@/lib/campaigns";

// Dashboard — detail, sunting (draft only), dan hapus/batalkan campaign.

const patchCampaignSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama campaign wajib diisi")
      .max(100, "Nama maksimal 100 karakter")
      .optional(),
    messageBody: z
      .string()
      .min(1, "Isi pesan wajib diisi")
      .max(4096, "Isi pesan maksimal 4096 karakter")
      .refine((v) => v.trim().length > 0, "Isi pesan wajib diisi")
      .optional(),
    mediaType: z.enum(["image", "video", "audio", "document"]).nullable().optional(),
    mediaUrl: z.string().trim().max(2048, "URL media terlalu panjang").nullable().optional(),
    filename: z.string().trim().max(200, "Nama file maksimal 200 karakter").nullable().optional(),
    audienceTag: z.string().trim().max(100, "Tag audiens maksimal 100 karakter").nullable().optional(),
    minDelaySec: z
      .number()
      .finite()
      .min(3, "Jeda minimum minimal 3 detik")
      .max(60, "Jeda minimum maksimal 60 detik")
      .optional(),
    maxDelaySec: z
      .number()
      .finite()
      .min(3, "Jeda maksimum minimal 3 detik")
      .max(60, "Jeda maksimum maksimal 60 detik")
      .optional(),
    scheduledAt: z.string().trim().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "Minimal satu field harus diubah.",
  });

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengakses campaign");
  }

  const { id } = await params;
  try {
    const campaign = await getCampaignDetail(id?.trim() ?? "", tenantId);
    if (!campaign) return Response.json({ error: "Campaign tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, campaign });
  } catch (e) {
    console.error("campaigns/[id] GET:", e);
    return Response.json({ error: "Gagal memuat campaign" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return apiError(401, "Unauthorized");
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengubah campaign");
  }

  const id = (await params).id?.trim() ?? "";
  if (!id) return apiError(400, "ID campaign tidak valid");

  const parsed = await parseJsonBody(req, patchCampaignSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await updateCampaignDraft(id, parsed.data, {
      tenantId,
      keyId: `session:${session.user.id ?? "owner"}`,
      requestId: crypto.randomUUID(),
    });
    if (!result.ok) return apiError(result.status, result.error);
    return apiOk(result.body, result.status);
  } catch (e) {
    console.error("campaigns/[id] PATCH:", e);
    return apiError(500, "Gagal memperbarui campaign");
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return apiError(401, "Unauthorized");
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat menghapus campaign");
  }

  const id = (await params).id?.trim() ?? "";
  if (!id) return apiError(400, "ID campaign tidak valid");

  try {
    const result = await deleteOrCancelCampaign(id, {
      tenantId,
      keyId: `session:${session.user.id ?? "owner"}`,
      requestId: crypto.randomUUID(),
    });
    if (!result.ok) return apiError(result.status, result.error);
    return apiOk(result.body, result.status);
  } catch (e) {
    console.error("campaigns/[id] DELETE:", e);
    return apiError(500, "Gagal menghapus campaign");
  }
}
