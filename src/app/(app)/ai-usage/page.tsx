import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { AiUsagePanel } from "@/components/ai/AiUsagePanel";

export default async function AiUsagePage() {
  const principal = parsePrincipal(await auth());
  if (!principal) redirect("/login");
  if (!hasPermission(principal, "bot:manage")) {
    redirect("/home");
  }
  const canViewCost = principal.role === "owner" || principal.role === "tenant_admin";
  return <AiUsagePanel canViewCost={canViewCost} showHeader />;
}
