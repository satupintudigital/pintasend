import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { canViewChatAudit } from "@/lib/ai/chatAudit";
import { AnalyticsPanel } from "@/components/dashboard/AnalyticsPanel";

export const metadata = {
  title: "Analitik Inbox — PintaSend",
  description: "Ringkasan performa inbox: SLA, respons agen, dan CSAT.",
};

export default async function AnalyticsPage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) redirect("/login");
  if (!hasPermission(principal, "inbox:manage")) redirect("/home");

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
          Pengaturan
        </p>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
          Analitik Inbox
        </h1>
        <p className="mt-2 max-w-[56ch] text-sm text-fg-muted">
          Pantau waktu respons, penanganan operator, kepatuhan SLA, dan kepuasan
          pelanggan (CSAT) lintas kanal.
        </p>
      </div>
      <AnalyticsPanel canAuditChat={canViewChatAudit(principal)} />
    </div>
  );
}
