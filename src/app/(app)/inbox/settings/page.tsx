import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { InboxSettingsPanel } from "@/components/inbox/InboxSettingsPanel";

export const metadata = {
  title: "Pengaturan Inbox — PintaSend",
  description: "Kelola tim, routing, jam kerja, dan kebijakan SLA inbox.",
};

export default async function InboxSettingsPage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) redirect("/login");
  if (!hasPermission(principal, "inbox:manage")) redirect("/inbox");

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
          Pengaturan
        </p>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
          Pengaturan Inbox
        </h1>
        <p className="mt-2 max-w-[56ch] text-sm text-fg-muted">
          Atur tim dan strategi routing, jam kerja, serta target SLA untuk
          percakapan pelanggan.
        </p>
      </div>
      <InboxSettingsPanel />
    </div>
  );
}
