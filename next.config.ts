import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const securityHeaders = [
  // Cegah clickjacking.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // MIME sniffing.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // HSTS — semua traffic harus HTTPS (termasuk subdomain).
  // Catatan: `preload` baru efektif setelah domain didaftarkan manual ke
  // https://hstspreload.org — tanpa itu, direktif ini inert (tidak merusak).
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // Privasi referrer.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Batasi permission browser yang tidak dipakai.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  experimental: { cpus: 2, memoryBasedWorkersCount: true },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    // URL lama /dashboard/* dialihkan ke route root yang baru.
    // /dashboard → /home, sedangkan sub-path (termasuk nested seperti
    // /dashboard/labels/[labelId]) dipetakan langsung ke path yang sama tanpa prefix.
    return [
      { source: "/dashboard", destination: "/home", permanent: false },
      { source: "/dashboard/:path*", destination: "/:path*", permanent: false },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "satupintudigital",
  project: process.env.SENTRY_PROJECT ?? "pintasend",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  widenClientFileUpload: true,
});
