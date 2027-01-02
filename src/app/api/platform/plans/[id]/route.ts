import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
import { query } from "@/lib/db";
import { updatePlan } from "@/lib/platform";

// Edit kuota plan — khusus platform_admin.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    tagline?: unknown;
    priceDisplay?: unknown;
    kind?: unknown;
    catalogScope?: unknown;
    priceMonthly?: unknown;
    maxDevices?: unknown;
    maxUsers?: unknown;
    maxMessagesPerMonth?: unknown;
    maxStorageMb?: unknown;
    maxFaq?: unknown;
    maxMonthlyActiveUsers?: unknown;
    maxContacts?: unknown;
    maxAiRepliesPerMonth?: unknown;
    maxCampaignsPerMonth?: unknown;
    maxBroadcastRecipients?: unknown;
    includedInsightsStandardPerMonth?: unknown;
    includedInsightsDeepPerMonth?: unknown;
    includesDelay?: unknown;
    isActive?: unknown;
    isPublic?: unknown;
    sortOrder?: unknown;
  } | null;

  const patch: Parameters<typeof updatePlan>[1] = {};
  if (typeof body?.name === "string" && body.name.trim()) {
    patch.name = body.name.trim().slice(0, 80);
  }
  if (typeof body?.tagline === "string") patch.tagline = body.tagline.trim();
  if (typeof body?.priceDisplay === "string") patch.priceDisplay = body.priceDisplay.trim();
  if (body?.kind === "subscription" || body?.kind === "prepaid") patch.kind = body.kind;
  if (body?.catalogScope === "umkm" || body?.catalogScope === "campus") {
    patch.catalogScope = body.catalogScope;
  }
  if (body?.priceMonthly === null) {
    patch.priceMonthly = null;
  } else if (typeof body?.priceMonthly === "number" && body.priceMonthly >= 0) {
    patch.priceMonthly = Math.floor(body.priceMonthly);
  }
  if (typeof body?.maxDevices === "number" && body.maxDevices >= 0) {
    patch.maxDevices = Math.floor(body.maxDevices);
  }
  if (typeof body?.maxUsers === "number" && body.maxUsers >= 0) {
    patch.maxUsers = Math.floor(body.maxUsers);
  }
  if (body?.maxMessagesPerMonth === null) {
    patch.maxMessagesPerMonth = null;
  } else if (
    typeof body?.maxMessagesPerMonth === "number" &&
    body.maxMessagesPerMonth >= 0
  ) {
    patch.maxMessagesPerMonth = Math.floor(body.maxMessagesPerMonth);
  }
  if (typeof body?.maxStorageMb === "number" && body.maxStorageMb >= 0) {
    patch.maxStorageMb = Math.floor(body.maxStorageMb);
  }
  const limitField = (v: unknown): number | null | undefined => {
    if (v === null) return null;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.floor(v);
    return undefined;
  };
  for (const key of [
    "maxFaq",
    "maxMonthlyActiveUsers",
    "maxContacts",
    "maxAiRepliesPerMonth",
    "maxCampaignsPerMonth",
    "maxBroadcastRecipients",
  ] as const) {
    const parsed = limitField(body?.[key]);
    if (parsed !== undefined) patch[key] = parsed;
  }
  for (const key of [
    "includedInsightsStandardPerMonth",
    "includedInsightsDeepPerMonth",
  ] as const) {
    const v = body?.[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      patch[key] = Math.floor(v);
    }
  }
  if (typeof body?.includesDelay === "boolean") patch.includesDelay = body.includesDelay;
  if (typeof body?.isActive === "boolean") patch.isActive = body.isActive;
  if (typeof body?.isPublic === "boolean") patch.isPublic = body.isPublic;
  if (typeof body?.sortOrder === "number" && body.sortOrder >= 0) {
    patch.sortOrder = Math.floor(body.sortOrder);
  }

  if (Object.keys(patch).length === 0) {
    return Response.json({ error: "Tidak ada field valid untuk diubah" }, { status: 400 });
  }

  const ok = await updatePlan(id, patch);
  if (!ok) return Response.json({ error: "Plan tidak ditemukan" }, { status: 404 });
  return Response.json({ ok: true });
}

// Soft-archive plan (isActive = false) — khusus platform_admin.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await params;
  try {
    const ok = await updatePlan(id, { isActive: false });
    if (!ok) return Response.json({ error: "Plan tidak ditemukan" }, { status: 404 });

    const countRows = await query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM "Tenant" WHERE "planId" = $1',
      [id],
    );
    const affectedTenants = Number(countRows[0]?.count ?? 0);

    await recordAuditFromSession(session, {
      tenantId: null,
      action: "plan.archive",
      targetType: "plan",
      targetId: id,
      meta: { affectedTenants },
    });

    return Response.json({ ok: true, archived: true, affectedTenants });
  } catch (e) {
    console.error("platform/plans/[id] DELETE:", e);
    return Response.json({ error: "Gagal mengarsipkan plan" }, { status: 500 });
  }
}
