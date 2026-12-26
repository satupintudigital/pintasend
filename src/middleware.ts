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
  ],
};
