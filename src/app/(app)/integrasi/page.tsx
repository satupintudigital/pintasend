import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listNotificationTemplates } from "@/lib/notifications/store";
import { IntegrationsList } from "@/components/integrations/IntegrationsList";

export const metadata = {
  title: "Integrasi & Template Notifikasi — PintaSend",
  description: "Kelola template notifikasi WhatsApp, Inbound Webhook, dan integrasi API.",
};

export default async function IntegrasiPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "owner" || !session.user.tenantId) redirect("/home");

  const templates = await listNotificationTemplates(session.user.tenantId).catch(() => []);

  return (
    <IntegrationsList
      initialTemplates={templates}
      webhookOrigin="https://api.pintasend.id"
    />
  );
}
