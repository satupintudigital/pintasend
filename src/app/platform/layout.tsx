import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { PlatformSidebar } from "@/components/platform/PlatformSidebar";
import { PlatformSidebarShell } from "@/components/platform/PlatformSidebarShell";
import { SignOutButton } from "@/components/dashboard/SignOutButton";


export default async function PlatformLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  if (session?.user?.role !== "platform_admin") redirect("/home");

  const name = session.user.name ?? session.user.email ?? "Platform Admin";
  const initial = (name ?? "?").charAt(0).toUpperCase();
  const email = session.user.email ?? "";

  return (
    <div className="min-h-[100dvh] bg-ink">
      <div className="md:flex min-h-[100dvh]">
        {/* Sidebar — desktop (collapsible rail) */}
        <PlatformSidebarShell name={name} email={email} initial={initial} />

        {/* Top bar — mobile */}
        <div className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-3 md:hidden">
          <div className="flex items-center justify-between">
            <span className="font-display text-base font-semibold text-fg">Panel Platform</span>
            <div className="flex items-center gap-2">
              <Link
                href="/platform/profile"
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-fg-muted transition-colors hover:bg-line/50 hover:text-fg"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 256 256" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M230.91,172A8,8,0,0,1,228,182.91l-96,56a8,8,0,0,1-8.06,0l-96-56A8,8,0,0,1,36,169.09l92,53.65,92-53.65A8,8,0,0,1,230.91,172Z" />
                </svg>
                Profil
              </Link>
              <div className="h-6 w-px bg-line" />
              <SignOutButton compact />
            </div>
          </div>
          <div className="mt-2">
            <PlatformSidebar horizontal />
          </div>
        </div>

        <main className="min-w-0 flex-1 bg-ink-2 p-4 sm:p-6 lg:px-8 lg:py-7">
          <div className="mx-auto w-full max-w-[1680px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
