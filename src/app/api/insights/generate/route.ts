import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import {
  generateTenantInsights,
  isSuperadminImpersonating,
  resolveInsightAccess,
  type InsightMode,
  type InsightScope,
} from "@/lib/ai/insightsEngine";

export async function POST(req: Request) {
  try {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
    const { principal } = authResult;

    const rawBody = await req.json().catch(() => ({}));
    const body =
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? (rawBody as {
            scope?: unknown;
            mode?: unknown;
            rangeDays?: number;
            startDate?: string;
            endDate?: string;
          })
        : {};

    if (body.scope !== undefined && body.scope !== "tenant" && body.scope !== "sandbox") {
      return Response.json(
        { ok: false, code: "invalid_scope", error: "Parameter scope tidak valid." },
        { status: 422 },
      );
    }

    if (body.mode !== undefined && body.mode !== "standard" && body.mode !== "deep") {
      return Response.json(
        {
          ok: false,
          code: "invalid_mode",
          error: "Mode analisis harus 'standard' atau 'deep'.",
        },
        { status: 422 },
      );
    }

    const requestedScope = body.scope as InsightScope | undefined;
    const superImp = isSuperadminImpersonating(principal);
    let effectiveScope: InsightScope;

    if (superImp) {
      if (requestedScope === "tenant") {
        return forbidden(
          "Dalam mode impersonasi, Anda hanya dapat membuat insight di ruang sandbox pribadi.",
        );
      }
      effectiveScope = "sandbox";
    } else {
      if (requestedScope === "sandbox") {
        return forbidden(
          "Ruang sandbox hanya tersedia untuk superadmin dalam mode impersonasi.",
        );
      }
      const access = resolveInsightAccess(principal, "tenant");
      if (!access.canGenerate) {
        const isImpersonating = Boolean(
          principal.impersonatedTenantId || principal.role === "platform_admin",
        );
        return forbidden(
          isImpersonating
            ? "Tidak dapat membuat analisis AI dalam mode impersonasi."
            : "Hanya owner atau admin tenant yang dapat membuat analisis AI.",
        );
      }
      effectiveScope = "tenant";
    }

    const result = await generateTenantInsights(
      principal.tenantId,
      principal.id,
      {
        rangeDays: body.rangeDays,
        startDate: body.startDate,
        endDate: body.endDate,
        mode: body.mode as InsightMode | undefined,
      },
      { scope: effectiveScope },
    );

    if (result.ok) {
      return Response.json(
        {
          ok: true,
          data: result.snapshot,
          creditCost: result.creditCost,
          mode: result.mode,
          billingSource: result.billingSource,
          walletChargedIdr: result.walletChargedIdr,
          scope: effectiveScope,
        },
        { status: 201 },
      );
    }

    if (result.code === "invalid_range") {
      return Response.json(
        { ok: false, code: result.code, error: result.error },
        { status: 422 },
      );
    }

    if (result.code === "already_running") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: "Analisis AI sedang berjalan untuk tenant ini. Silakan tunggu beberapa saat.",
        },
        { status: 409 },
      );
    }

    if (result.code === "insufficient_data") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: "Data percakapan belum mencukupi untuk dianalisis (minimal 5 pesan masuk).",
          totalConversations: result.totalConversations,
          totalIncomingMessages: result.totalIncomingMessages,
        },
        { status: 422 },
      );
    }

    if (result.code === "quota_exceeded") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: `Saldo kredit AI tidak mencukupi untuk membuat analisis (butuh ${result.creditCost} kredit).`,
          creditCost: result.creditCost,
          used: result.used,
          max: result.max,
        },
        { status: 402 },
      );
    }

    if (result.code === "spend_cap_exceeded") {
      return Response.json(
        {
          ok: false,
          code: result.code,
          error: "Batas pengeluaran AI bulanan telah tercapai.",
          creditCost: result.creditCost,
        },
        { status: 402 },
      );
    }

    return Response.json(
      {
        ok: false,
        code: result.code,
        error: "Gagal membuat analisis AI. Kredit tidak dipotong, silakan coba lagi.",
        creditCost: result.creditCost,
      },
      { status: 502 },
    );
  } catch (err) {
    console.error("api/insights/generate POST:", err);
    return Response.json({ ok: false, error: "Gagal membuat analisis AI" }, { status: 500 });
  }
}
