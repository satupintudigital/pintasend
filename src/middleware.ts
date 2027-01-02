import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

// Semua halaman aplikasi (butuh login). URL lama /dashboard/* dialihkan oleh
// redirects di next.config.ts sebelum mencapai middleware.
const PROTECTED = [
  "/home",
  "/inbox",
  "/analytics",
  "/devices",
  "/pesan",
  "/kontak",
  "/labels",
  "/bot",
  "/channels",
  "/profile",
  "/langganan",
  "/storage",
  "/members",
  "/api-keys",
  "/webhook",
  "/integrasi",
  "/campaign",
  "/platform",
  "/ai-usage",
  "/billing",
  "/insights",
  "/ocr",
  "/polls",
  "/upgrade",
  "/checkout",
];

// Halaman yang tetap terbuka untuk tenant masa demo habis (bisa upgrade).
const TRIAL_ALLOWED_PAGES = new Set(["/langganan", "/upgrade"]);

// API yang perlu tetap bisa diakses bila masa demo habis:
// /api/auth (NextAuth, ada sendiri karena matcher tidak ikut), /api/billing
// (checkout paket), /api/webhooks, /api/internal, /api/public, /api/health.
const TRIAL_ALLOWED_API_PREFIXES = [
  "/api/billing",
  "/api/auth",
  "/api/webhooks",
  "/api/internal",
  "/api/public",
  "/api/health",
];

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isProtected = PROTECTED.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  // Belum login → arahkan ke /login dengan callbackUrl.
  if (!req.auth && isProtected) {
    const url = new URL("/login", req.url);
    url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }

  const user = req.auth?.user as { trialExpired?: boolean; role?: string; originalAdminRole?: string | null } | undefined;
  if (user?.trialExpired) {
    // API: blokir semua /api/* kecuali allowlist di atas.
    if (pathname.startsWith("/api/")) {
      const allowed = TRIAL_ALLOWED_API_PREFIXES.some(
        (p) => pathname === p || pathname.startsWith(`${p}/`),
      );
      if (!allowed) {
        return NextResponse.json(
          {
            error: "Silakan upgrade ke akun berbayar untuk melanjutkan pemakaian aplikasi.",
          },
          { status: 403 },
        );
      }
    }
    // Halaman: halaman yang tidak di-allowlist dialihkan ke /upgrade popup.
    const isPlatformAdminImpersonation = user?.role === "platform_admin" || user?.originalAdminRole === "platform_admin";
    if (
      isProtected &&
      !isPlatformAdminImpersonation &&
      !TRIAL_ALLOWED_PAGES.has(pathname) &&
      !pathname.startsWith("/langganan/") &&
      !pathname.startsWith("/platform/")
    ) {
      return NextResponse.redirect(new URL("/upgrade", req.url));
    }
  }

  return NextResponse.next();
});

export const config = {
  // /api/auth TIDAK termasuk matcher: route handler [...nextauth] menangani
  // cookie csrf-nya sendiri. Membungkusnya di middleware (edge) memicu dua
  // Set-Cookie csrf berbeda → login gagal "MissingCSRF".
  matcher: [
    "/home/:path*",
    "/inbox/:path*",
    "/analytics/:path*",
    "/devices/:path*",
    "/pesan/:path*",
    "/kontak/:path*",
    "/labels/:path*",
    "/bot/:path*",
    "/channels/:path*",
    "/profile/:path*",
    "/langganan/:path*",
    "/storage/:path*",
    "/members/:path*",
    "/api-keys/:path*",
    "/webhook/:path*",
    "/integrasi/:path*",
    "/campaign/:path*",
    "/platform/:path*",
    "/ai-usage/:path*",
    "/billing/:path*",
    "/insights/:path*",
    "/ocr/:path*",
    "/polls/:path*",
    "/upgrade/:path*",
    "/checkout/:path*",
    "/api/admin/:path*",
    "/api/bot/:path*",
    "/api/campaigns/:path*",
    "/api/channels/:path*",
    "/api/connect/:path*",
    "/api/devices/:path*",
    "/api/email/:path*",
    "/api/inbox/:path*",
    "/api/insights/:path*",
    "/api/integrations/:path*",
    "/api/labels/:path*",
    "/api/media/:path*",
    "/api/messages/:path*",
    "/api/ocr/:path*",
    "/api/platform/:path*",
    "/api/polls/:path*",
    "/api/report/:path*",
    "/api/send-template/:path*",
    "/api/storage/:path*",
    "/api/templates/:path*",
  ],
};
