import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listPersonas } from "@/lib/ai/personaStore";
import { listDevicesForTenant } from "@/lib/devices";
import { getNotificationTemplateById } from "@/lib/notifications/store";
import { NotificationWizard } from "@/components/integrations/NotificationWizard";

export const metadata = {
  title: "Wizard Template Notifikasi — PintaSend",
  description: "Rakit template notifikasi WhatsApp otomatis, webhook, dan tindak lanjut AI.",
};

export default async function IntegrasiWizardPage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string; edit?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "owner" || !session.user.tenantId) redirect("/home");

  const tenantId = session.user.tenantId;
  const { preset, edit } = await searchParams;
  const editId = edit?.trim() || "";

  const [devices, personas, initialTemplate] = await Promise.all([
    listDevicesForTenant(tenantId).catch(() => []),
    listPersonas(tenantId, false).catch(() => []),
    editId ? getNotificationTemplateById(tenantId, editId).catch(() => null) : Promise.resolve(null),
  ]);

  if (editId && !initialTemplate) {
    redirect("/integrasi");
  }

  return (
    <NotificationWizard
      devices={devices}
      personas={personas}
      initialTemplate={initialTemplate}
      initialPresetKey={preset}
      webhookOrigin="https://api.pintasend.id"
    />
  );
}
