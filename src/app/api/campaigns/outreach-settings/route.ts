import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { apiError, apiOk, parseJsonBody } from "@/lib/api/validate";
import { getTenantOutreachSettings, updateTenantOutreachSettings } from "@/lib/outreachGate";

const outreachSettingsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    maxNoResponse: z
      .number()
      .int("maxNoResponse harus berupa bilangan bulat.")
      .min(1, "maxNoResponse minimal 1.")
      .max(10, "maxNoResponse maksimal 10.")
      .optional(),
    cooldownDays: z
      .number()
      .int("cooldownDays harus berupa bilangan bulat.")
      .min(1, "cooldownDays minimal 1.")
      .max(365, "cooldownDays maksimal 365.")
      .optional(),
    minGapHours: z
      .number()
      .int("minGapHours harus berupa bilangan bulat.")
      .min(0, "minGapHours minimal 0.")
      .max(168, "minGapHours maksimal 168.")
      .optional(),
  })
  .refine(
    (val) =>
      val.enabled !== undefined ||
      val.maxNoResponse !== undefined ||
      val.cooldownDays !== undefined ||
      val.minGapHours !== undefined,
    { message: "Minimal satu pengaturan harus diisi." },
  );

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();

  try {
    const settings = await getTenantOutreachSettings(principal.tenantId);
    return apiOk({ ok: true, ...settings });
  } catch (err) {
    console.error("campaigns/outreach-settings GET:", err);
    return apiError(500, "Gagal memuat pengaturan outreach gate.");
  }
}

export async function PATCH(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "campaigns:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat mengubah pengaturan outreach gate");
  }

  const parsed = await parseJsonBody(req, outreachSettingsPatchSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const settings = await updateTenantOutreachSettings(principal.tenantId, parsed.data);
    return apiOk({ ok: true, ...settings });
  } catch (err) {
    console.error("campaigns/outreach-settings PATCH:", err);
    return apiError(500, "Gagal menyimpan pengaturan outreach gate.");
  }
}
