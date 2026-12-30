import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { listBotRules, type BotRule } from "@/lib/botRules";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";
import { getAiSetupProgress, isAiSetupPending } from "@/lib/ai/setupWizard";
import { AiKnowledgePanel } from "@/components/bot/AiKnowledgePanel";
import { DemoPersonaSwitcherCard } from "@/components/bot/DemoPersonaSwitcherCard";
import { PersonaPanel } from "@/components/bot/PersonaPanel";
import { canSwitchDemoPersona } from "@/lib/ai/demoPersonaAccess";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";
import { Robot, Sparkle } from "@phosphor-icons/react/dist/ssr";

export const metadata = {
  title: "Auto-Reply Bot — PintaSend",
  description:
    "Kelola asisten AI, Knowledge Base, leads, dan aturan keyword untuk WhatsApp dan livechat.",
};

export default async function BotRulesPage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) {
    redirect("/login");
  }

  // Arahkan tenant baru ke Setup Wizard bila AI belum aktif dan wizard belum selesai/dilewati.
  if (hasPermission(principal, "bot:manage")) {
    try {
      const [progress, config] = await Promise.all([
        getAiSetupProgress(principal.tenantId),
        getAiBotConfig(principal.tenantId),
      ]);
      if (isAiSetupPending(progress, config.isActive)) {
        redirect("/bot/setup");
      }
    } catch (e) {
      console.error("Gagal memeriksa status setup wizard:", e);
    }
  }

  // Preload initial rules di server component
  let initialRules: BotRule[] = [];
  try {
    initialRules = await listBotRules(principal.tenantId);
  } catch (e) {
    console.error("Gagal memuat bot rules di server:", e);
  }

  const canManage = hasPermission(principal, "bot:manage");
  const canSwitchDemo = canSwitchDemoPersona(principal, principal.tenantId);
  const activation = await getTenantActivation(principal.tenantId, {
    includePlanId: true,
  }).catch(() => null);
  const isDemoPlan = activation?.planId === DEMO_PLAN_ID;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden
            className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-accent-bright"
          >
            <Robot size={22} weight="fill" />
          </span>
          <div>
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-fg md:text-4xl">
              Auto-Reply Bot
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-muted">
              Kelola asisten AI, Knowledge Base, leads, dan aturan keyword untuk WhatsApp dan
              livechat secara real-time.
            </p>
          </div>
        </div>
        {canManage && (
          <Link
            href="/bot/setup"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-accent/40 bg-accent/10 px-4 py-2 text-xs font-semibold text-accent-bright transition hover:border-accent hover:bg-accent/15 sm:self-auto"
          >
            <Sparkle size={14} weight="fill" />
            Setup Wizard
          </Link>
        )}
      </div>
      {!isDemoPlan && canSwitchDemo && <DemoPersonaSwitcherCard />}
      {!isDemoPlan && <PersonaPanel canManage={canManage} />}
      <AiKnowledgePanel initialRules={initialRules} />
    </div>
  );
}
