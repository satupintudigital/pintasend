import type { Metadata } from "next";
import { ChatCircleSlash } from "@phosphor-icons/react/dist/ssr";
import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";
import { StandaloneWebchatClient } from "@/components/chat/StandaloneWebchatClient";

export const dynamic = "force-dynamic";

const FALLBACK_TITLE = "Livechat";

async function resolveWidget(widgetKey: string) {
  try {
    return await getLivechatWidgetByKey(widgetKey);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ widgetKey: string }>;
}): Promise<Metadata> {
  const { widgetKey } = await params;
  const widget = await resolveWidget(widgetKey);
  const theme = (widget?.theme ?? {}) as Record<string, unknown>;
  const title =
    typeof theme.title === "string" && theme.title.trim()
      ? theme.title.trim()
      : FALLBACK_TITLE;
  const description =
    typeof theme.greeting === "string" && theme.greeting.trim()
      ? theme.greeting.trim()
      : `Livechat resmi ${title}`;

  return {
    title: `${title} — PintaSend`,
    description,
    robots: { index: false, follow: false },
    openGraph: { title: `${title} — PintaSend`, description },
  };
}

export default async function StandaloneWebchatPage({
  params,
}: {
  params: Promise<{ widgetKey: string }>;
}) {
  const { widgetKey } = await params;
  const widget = await resolveWidget(widgetKey);

  if (!widget || !widget.isActive) {
    return (
      <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ink-2 p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(60% 55% at 50% 35%, rgba(16, 185, 129, 0.10) 0%, rgba(16, 185, 129, 0.04) 45%, rgba(16, 185, 129, 0) 75%)",
          }}
        />
        <div className="relative w-full max-w-sm rounded-2xl border border-line bg-surface p-8 text-center shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)]">
          <span
            aria-hidden="true"
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/10 text-accent-bright"
          >
            <ChatCircleSlash size={28} weight="duotone" />
          </span>
          <h1 className="mt-5 font-display text-xl font-semibold tracking-tight text-fg">
            Livechat Tidak Tersedia
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-muted">
            Tautan webchat ini tidak ditemukan atau sedang dinonaktifkan oleh pemiliknya.
          </p>
        </div>
        <p className="absolute inset-x-0 bottom-6 text-center text-xs text-fg-faint">
          Powered by{" "}
          <span className="font-medium text-fg-muted">PintaSend</span>
        </p>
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
