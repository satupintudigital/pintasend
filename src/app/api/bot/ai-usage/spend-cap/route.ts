import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, unauthorized } from "@/lib/abac";
import { resolveEffectiveAiPricing } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import { queryD1 } from "@/lib/d1";
import { query } from "@/lib/db";

const MIN_TENANT_CAP_IDR = 10_000;

export async function PUT(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (principal.role !== "owner" && principal.role !== "tenant_admin") {
    return forbidden("Hanya Owner atau Tenant Admin yang dapat mengatur Spend Cap AI.");
  }

  const body = (await req.json().catch(() => null)) as {
    monthlySpendCapIdr?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  const raw = body.monthlySpendCapIdr;
  let nextCap: number | null = null;
  if (raw !== null && raw !== "" && raw !== undefined) {
    const num = Math.round(Number(raw));
    if (!Number.isFinite(num) || num < MIN_TENANT_CAP_IDR) {
      return Response.json(
        {
          error: `Spend Cap minimal Rp ${MIN_TENANT_CAP_IDR.toLocaleString("id-ID")} (atau kosongkan untuk ikut default platform).`,
        },
        { status: 400 },
      );
    }
    nextCap = num;
  }

  try {
    const pricing = await resolveEffectiveAiPricing(principal.tenantId);
    const platformCap = pricing.monthlySpendCapIdr ?? null;
    if (nextCap !== null && platformCap !== null && platformCap > 0 && nextCap > platformCap) {
      return Response.json(
        {
          error: `Spend Cap tenant tidak boleh melebihi batas maksimal platform (Rp ${platformCap.toLocaleString("id-ID")}).`,
        },
        { status: 400 },
      );
    }

    await query(
      'UPDATE "Tenant" SET "aiSpendCapIdr" = $1 WHERE id = $2',
      [nextCap, principal.tenantId],
    );
    // Write-through ke D1 Tenant agar checkTenantSpendCap() tetap 0 Neon.
    await queryD1(
      "UPDATE Tenant SET aiSpendCapIdr = ? WHERE id = ?",
      [nextCap, principal.tenantId],
    ).catch((e) => console.error("spend-cap: clone D1 gagal:", e));

    const spendCap = await checkTenantSpendCap(principal.tenantId);
    return Response.json({ ok: true, data: spendCap });
  } catch (err) {
    console.error("api/bot/ai-usage/spend-cap PUT:", err);
    return Response.json({ error: "Gagal menyimpan pengaturan Spend Cap AI" }, { status: 500 });
  }
}
