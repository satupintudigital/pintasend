import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { getAiBotConfig, listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { getAiSetupProgress } from "@/lib/ai/setupWizard";
import { queryOne } from "@/lib/db";
import { listDevicesForTenant } from "@/lib/devices";
import { AiSetupWizard } from "@/components/bot/AiSetupWizard";

export const metadata = {
  title: "Setup Wizard AI Bot — PintaSend",
  description: "Ikuti langkah demi langkah untuk menyiapkan AI Auto-Responder.",
};

export default async function AiSetupPage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal || !principal.tenantId) {
    redirect("/login");
  }

  const tenantId = principal.tenantId;
  const canManage = hasPermission(principal, "bot:manage");

  const [config, entries, tenant, progress, devices] = await Promise.all([
    getAiBotConfig(tenantId).catch(() => null),
    listKnowledgeEntries(tenantId, false).catch(() => []),
    queryOne<{ name: string }>('SELECT name FROM "Tenant" WHERE id = $1 LIMIT 1', [tenantId]).catch(
      () => null,
    ),
    getAiSetupProgress(tenantId),
    listDevicesForTenant(tenantId).catch(() => []),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
          <span>Automation</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-fg md:text-4xl">
          Setup Wizard AI Bot
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-fg-muted">
          Ikuti langkah demi langkah sampai AI Auto-Responder siap membalas pelanggan.
        </p>
      </div>
      <AiSetupWizard
        initialConfig={
          config
            ? {
                isActive: config.isActive,
                personaName: config.personaName,
                systemPrompt: config.systemPrompt,
                escalationMessage: config.escalationMessage,
                escalationKeywords: config.escalationKeywords,
                channels: config.channels,
              }
            : {
                isActive: false,
                personaName: "Asisten AI",
                systemPrompt: "",
                escalationMessage: "",
                escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
                channels: ["whatsapp_baileys", "livechat"],
              }
        }
        initialEntries={entries.map((e) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          keywords: e.keywords,
          content: e.content,
          isActive: e.isActive,
        }))}
        initialProgress={progress}
        tenantName={tenant?.name ?? ""}
        deviceReady={devices.some((d) => d.status === "ready")}
        canManage={canManage}
      />
    </div>
  );
}
