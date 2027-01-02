import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getTenantActivation } from "@/lib/tenantGate";
import { runAfterResponse } from "@/lib/cf";
import { stopTenantDevicesForExpiredTrial } from "@/lib/trialEnforcement";
import { TrialExpiredPopup } from "@/components/TrialExpiredPopup";

// Halaman yang ditunjuk middleware saat tenant masa demo habis.
// Tampilkan popup upgrade; jika tenant belum expired, redirect home.
export default async function UpgradePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const tenantId = session.user.tenantId ?? session.user.impersonatedTenantId ?? null;
  if (!tenantId) redirect("/home");
  const activation = await getTenantActivation(tenantId).catch(() => null);
  if (!activation || !activation.trialExpired) redirect("/home");
  // Trial habis: putuskan koneksi WhatsApp tenant (best-effort).
  if (session.user.tenantId) {
    runAfterResponse(
      stopTenantDevicesForExpiredTrial(session.user.tenantId).catch(() => {}),
    );
  }
  return <TrialExpiredPopup />;
}
