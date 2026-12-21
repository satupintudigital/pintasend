import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { getAiBotConfig, listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import {
  getAiSetupProgress,
  parseSetupStep,
  saveAiSetupProgress,
} from "@/lib/ai/setupWizard";
import { queryOne } from "@/lib/db";
import { listDevicesForTenant } from "@/lib/devices";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuka Setup Wizard AI.");
  }

  try {
    const [config, entries, tenant, progress, devices] = await Promise.all([
      getAiBotConfig(principal.tenantId),
      listKnowledgeEntries(principal.tenantId, false).catch(() => []),
      queryOne<{ name: string }>('SELECT name FROM "Tenant" WHERE id = $1 LIMIT 1', [
        principal.tenantId,
      ]).catch(() => null),
      getAiSetupProgress(principal.tenantId),
      listDevicesForTenant(principal.tenantId).catch(() => []),
    ]);

    return Response.json({
      ok: true,
      canManage: hasPermission(principal, "bot:manage"),
      tenantName: tenant?.name ?? null,
      progress,
      config,
      entries,
      deviceReady: devices.some((d) => d.status === "ready"),
    });
  } catch (err) {
    console.error("api/bot/ai-setup GET:", err);
    return Response.json({ error: "Gagal memuat data Setup Wizard" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengubah Setup Wizard AI.");
  }

  const raw = (await req.json().catch(() => null)) as {
    currentStep?: unknown;
    completed?: unknown;
    dismissed?: unknown;
  } | null;

  if (!raw || typeof raw !== "object") {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const hasStep = raw.currentStep !== undefined;
  const hasCompleted = typeof raw.completed === "boolean";
  const hasDismissed = typeof raw.dismissed === "boolean";

  if (!hasStep && !hasCompleted && !hasDismissed) {
    return Response.json(
      { error: "Minimal satu field: currentStep, completed, atau dismissed" },
      { status: 400 },
    );
  }

  if (hasStep && parseSetupStep(raw.currentStep) === null) {
    return Response.json(
      { error: "currentStep harus bilangan bulat 1 sampai 5" },
      { status: 400 },
    );
  }

  try {
    const progress = await saveAiSetupProgress(principal.tenantId, {
      ...(hasStep ? { currentStep: raw.currentStep } : {}),
      ...(hasCompleted ? { completed: raw.completed } : {}),
      ...(hasDismissed ? { dismissed: raw.dismissed } : {}),
    });
    return Response.json({ ok: true, progress });
  } catch (err) {
    console.error("api/bot/ai-setup PATCH:", err);
    return Response.json({ error: "Gagal menyimpan progres Setup Wizard" }, { status: 500 });
  }
}
