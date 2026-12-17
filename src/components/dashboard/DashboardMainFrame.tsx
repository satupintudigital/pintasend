"use client";

import { usePathname } from "next/navigation";

export function DashboardMainFrame({
  children,
  banners,
}: {
  children: React.ReactNode;
  banners?: React.ReactNode;
}) {
  const pathname = usePathname();
  const isFullPageInbox =
    pathname === "/inbox" ||
    (pathname.startsWith("/inbox/") && !pathname.startsWith("/inbox/settings"));

  if (isFullPageInbox) {
    return (
      <main className="flex h-[calc(100dvh-4.5rem)] min-w-0 flex-1 flex-col overflow-hidden bg-ink-2 md:h-[100dvh]">
        {banners && (
          <div className="shrink-0 space-y-2 border-b border-line bg-surface px-4 py-2">
            {banners}
          </div>
        )}
        <div className="min-h-0 flex-1">{children}</div>
      </main>
    );
  }

  return (
    <main className="min-w-0 flex-1 bg-ink-2 p-6 md:p-10">
      <div className="mx-auto max-w-6xl space-y-6">
        {banners}
        {children}
      </div>
    </main>
  );
}
