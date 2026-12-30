import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, roleAtLeast, unauthorized } from "@/lib/abac";
import { getTenantConfig } from "@/lib/tenantConfig";
import {
  BYOK_PROVIDERS,
  deleteTenantByokConfig,
  getTenantByokRecord,
  saveTenantByokConfig,
  toPublicByok,
} from "@/lib/ai/byok";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return forbidden("Hanya owner atau tenant admin yang dapat mengelola BYOK.");
  }
  const [cfg, record] = await Promise.all([
    getTenantConfig(principal.tenantId),
    getTenantByokRecord(principal.tenantId),
  ]);
  return Response.json({
    ok: true,
    entitled: Boolean(cfg.addons.byok),
    providers: BYOK_PROVIDERS,
    config: record ? toPublicByok(record) : null,
  });
}

export async function PUT(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return forbidden("Hanya owner atau tenant admin yang dapat mengelola BYOK.");
  }
  const cfg = await getTenantConfig(principal.tenantId);
  if (!cfg.addons.byok) {
    return forbidden("Add-on BYOK (Rp 249.000/bln) belum aktif untuk akun ini.");
  }
  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    model?: unknown;
    baseUrl?: unknown;
    apiKey?: unknown;
    isActive?: unknown;
  } | null;
  if (!body || typeof body.provider !== "string" || typeof body.model !== "string") {
    return Response.json({ error: "Provider dan model wajib diisi." }, { status: 400 });
  }
  const res = await saveTenantByokConfig({
    tenantId: principal.tenantId,
    provider: body.provider,
    model: body.model,
    baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : null,
    apiKey: typeof body.apiKey === "string" ? body.apiKey : null,
    isActive: typeof body.isActive === "boolean" ? body.isActive : true,
    userId: principal.id,
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
  return Response.json({ ok: true, config: res.data });
}

export async function DELETE() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return forbidden("Hanya owner atau tenant admin yang dapat mengelola BYOK.");
  }
  await deleteTenantByokConfig(principal.tenantId);
  return Response.json({ ok: true });
}
