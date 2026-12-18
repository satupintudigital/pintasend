import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { parsePrincipal } from "@/lib/abac";
import { BillingInvoicesPanel } from "@/components/dashboard/BillingInvoicesPanel";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const principal = parsePrincipal(await auth());
  if (!principal) redirect("/login");
  if (principal.role !== "owner" && principal.role !== "tenant_admin") {
    redirect("/home");
  }
  const sp = await searchParams;
  const initialTab = sp?.tab === "ai-usage" ? "ai-usage" : "invoices";
  return <BillingInvoicesPanel initialTab={initialTab} />;
}
