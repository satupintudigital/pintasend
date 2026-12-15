import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";
import { StandaloneWebchatClient } from "@/components/chat/StandaloneWebchatClient";

export const dynamic = "force-dynamic";

export default async function StandaloneWebchatPage({
  params,
}: {
  params: Promise<{ widgetKey: string }>;
}) {
  const { widgetKey } = await params;
  const widget = await getLivechatWidgetByKey(widgetKey).catch(() => null);

  if (!widget || !widget.isActive) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-ink-2 p-6">
        <div className="max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-sm">
          <h1 className="font-display text-lg font-semibold text-fg">
            Livechat Tidak Tersedia
          </h1>
          <p className="mt-2 text-sm text-fg-muted">
            Tautan webchat ini tidak ditemukan atau sedang dinonaktifkan oleh pemiliknya.
          </p>
        </div>
      </main>
    );
  }

  const theme = (widget.theme ?? {}) as Record<string, unknown>;
  const preChat = (widget.preChatForm ?? {}) as Record<string, unknown>;
  const fields = Array.isArray(preChat.fields)
    ? preChat.fields.filter((f): f is string => typeof f === "string")
    : ["name", "phone"];

  return (
    <StandaloneWebchatClient
      widgetKey={widget.widgetKey}
      title={typeof theme.title === "string" && theme.title ? theme.title : "Chat dengan Kami"}
      greeting={
        typeof theme.greeting === "string" && theme.greeting
          ? theme.greeting
          : "Halo! Ada yang bisa kami bantu?"
      }
      primaryColor={
        typeof theme.primaryColor === "string" && theme.primaryColor
          ? theme.primaryColor
          : "#10b981"
      }
      offlineMessage={widget.offlineMessage}
      preChatEnabled={typeof preChat.enabled === "boolean" ? preChat.enabled : true}
      preChatFields={fields}
      wsBaseUrl={
        process.env.NEXT_PUBLIC_REALTIME_WS_URL ??
        "wss://realtime-hub-pintasend.satupintudigital.workers.dev"
      }
    />
  );
}
