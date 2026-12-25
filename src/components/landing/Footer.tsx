import Link from "next/link";
import { Logo } from "@/components/Logo";

const columns = [
  {
    title: "Produk",
    links: [
      { label: "Fitur", href: "#fitur" },
      { label: "Cara Kerja", href: "#cara-kerja" },
      { label: "Paket", href: "#paket" },
      { label: "Demo Gratis 14 Hari", href: "/register?mode=demo" },
      { label: "Masuk", href: "/login" },
    ],
  },
  {
    title: "Solusi",
    links: [
      { label: "Reset Password & Keamanan", href: "/docs/use-cases#reset-password" },
      { label: "Order & Invoice PDF", href: "/docs/use-cases#order-invoice" },
      { label: "OTP & Alert Login", href: "/docs/use-cases#otp-login" },
      { label: "Reminder Tagihan", href: "/docs/use-cases#reminder-tagihan" },
      { label: "Alert Grup IT", href: "/docs/use-cases#alert-grup" },
      { label: "Segmentasi Lead CRM", href: "/docs/use-cases#segmentasi-lead" },
    ],
  },
  {
    title: "Developer",
    links: [
      { label: "Dokumentasi", href: "/docs" },
      { label: "Use Case & Contoh", href: "/docs/use-cases" },
      { label: "Referensi API", href: "/docs/api" },
      { label: "API Playground", href: "https://api.pintasend.id/docs" },
      { label: "Integrasi Pihak Ketiga", href: "/docs/integrations" },
    ],
  },
  {
    title: "Perusahaan",
    links: [
      { label: "Kebijakan Privasi", href: "/privacy" },
      { label: "Syarat & Ketentuan", href: "/terms" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-line-soft">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 md:grid-cols-[1fr_2.4fr]">
        <div>
          <Logo className="h-11 md:h-12" />
          <p className="mt-4 max-w-[34ch] text-sm leading-relaxed text-fg-faint">
            AI Gateway multi-kanal (WhatsApp, Telegram Bot, SMS) untuk bisnis Indonesia. Dibuat oleh Satu Pintu Digital.
          </p>
          <p className="mt-6 flex items-center gap-2 font-mono text-xs text-fg-muted">
            <span className="bk-live-dot h-1.5 w-1.5 rounded-full bg-accent-bright" />
            Semua sistem operasional
          </p>
        </div>

        <div className="grid grid-cols-2 gap-10 lg:grid-cols-4">
          {columns.map((col) => (
            <div key={col.title}>
              <h3 className="text-sm font-semibold text-fg">{col.title}</h3>
              <ul className="mt-4 space-y-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      className="inline-block py-1.5 text-sm text-fg-muted transition-colors hover:text-fg"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-line-soft px-5 py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-xs text-fg-faint sm:flex-row">
          <p>© 2026 PintaSend · Satu Pintu Digital</p>
          <p className="font-mono">Dibuat di Indonesia 🇮🇩</p>
        </div>
      </div>
    </footer>
  );
}
