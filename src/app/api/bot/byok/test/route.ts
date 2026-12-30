import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, roleAtLeast, unauthorized } from "@/lib/abac";
import { getTenantConfig } from "@/lib/tenantConfig";
import {
  executeByokLlmJson,
  getTenantByokRecord,
  recordByokTestResult,
} from "@/lib/ai/byok";

export async function POST() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return forbidden("Hanya owner atau tenant admin yang dapat menguji BYOK.");
  }
  const cfg = await getTenantConfig(principal.tenantId);
  if (!cfg.addons.byok) {
    return forbidden("Add-on BYOK belum aktif untuk akun ini.");
  }
  const record = await getTenantByokRecord(principal.tenantId);
  if (!record) {
    return Response.json({ error: "Konfigurasi BYOK belum disimpan." }, { status: 404 });
  }
  const res = await executeByokLlmJson<{ ok?: boolean }>(record, {
    prompt: 'Balas JSON valid persis: {"ok": true}',
    temperature: 0,
  });
  if (!res.ok) {
    await recordByokTestResult(principal.tenantId, "error", res.error ?? "Gagal");
    return Response.json(
      { ok: false, error: res.error ?? "Koneksi BYOK gagal", latencyMs: res.latencyMs },
      { status: 502 },
    );
  }
  await recordByokTestResult(principal.tenantId, "ok", null);
  return Response.json({ ok: true, latencyMs: res.latencyMs, model: record.model, provider: record.provider });
}
