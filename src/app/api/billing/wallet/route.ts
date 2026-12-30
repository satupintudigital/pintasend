import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, roleAtLeast, unauthorized } from "@/lib/abac";
import { getAiWalletBalance, listAiWalletLedger } from "@/lib/ai/wallet";
import { AI_WALLET_MIN_TOPUP_IDR, AI_WALLET_PREPAID_DISCOUNT } from "@/lib/addonKeys";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!roleAtLeast(principal.role, "tenant_admin")) {
    return forbidden("Hanya owner atau tenant admin yang dapat melihat saldo AI Wallet.");
  }

  try {
    const [balanceIdr, ledger] = await Promise.all([
      getAiWalletBalance(principal.tenantId),
      listAiWalletLedger(principal.tenantId, 30),
    ]);
    return Response.json({
      ok: true,
      balanceIdr,
      minTopupIdr: AI_WALLET_MIN_TOPUP_IDR,
      discountPercent: Math.round(AI_WALLET_PREPAID_DISCOUNT * 100),
      ledger,
    });
  } catch (err) {
    console.error("api/billing/wallet GET:", err);
    return Response.json({ error: "Gagal memuat saldo AI Wallet" }, { status: 500 });
  }
}
