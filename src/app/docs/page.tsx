import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Buildings,
  Code,
  DeviceMobile,
  Key,
  Lightning,
  PaperPlaneTilt,
  QrCode,
  Receipt,
  ShieldCheck,
} from "@phosphor-icons/react/ssr";
import { Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";
import { AmbientParallax } from "@/components/AmbientParallax";

export const metadata: Metadata = {
  title: "Dokumentasi — PintaSend",
  description:
    "Panduan lengkap PintaSend: konsep dasar, onboarding langkah demi langkah, pengelolaan device WhatsApp, cara mengirim pesan, webhook, paket & kuota, serta troubleshooting.",
};

/* ── Konsep inti: enam kotak yang membentuk model mental produk ── */

const concepts = [
  {
    icon: Buildings,
    name: "Tenant",
    desc: "Ruang kerja terisolasi. Satu bisnis = satu tenant, lengkap dengan member, device, API key, dan kuota sendiri.",
  },
  {
    icon: DeviceMobile,
    name: "Device",
    desc: "Sesi WhatsApp yang tertaut lewat scan QR dari HP-mu. Bukan nomor virtual — nomormu tetap nomor asli.",
  },
  {
    icon: Key,
    name: "API key",
    desc: "Kredensial Bearer untuk memanggil API. Hanya ditampilkan sekali saat dibuat, bisa dicabut kapan saja.",
  },
  {
    icon: PaperPlaneTilt,
    name: "Pesan",
    desc: "Teks, media, template, broadcast, atau campaign. Semua lewat satu header Authorization yang sama.",
  },
  {
    icon: Receipt,
    name: "Kuota",
    desc: "Dihitung per pesan terkirim per penerima, per bulan kalender WIB. Espresso memakai saldo pulsa prabayar.",
  },
  {
    icon: ShieldCheck,
    name: "Footnote iklan",
    desc: "Watermark \"via PintaSend\" di akhir pesan keluar. Bisa dihapus lewat addon Hapus Watermark.",
  },
];

/* ── Jalur belajar: tiga pembaca berbeda, tiga titik masuk ── */

const paths = [
  {
    icon: BookOpen,
    kicker: "Pemilik bisnis",
    title: "Saya ingin nomor WhatsApp terhubung hari ini",
    desc: "Mulai dari panduan langkah demi langkah: registrasi, pilih paket, buat API key, scan QR, sampai pesan pertama terkirim.",
    href: "/docs/memulai",
    cta: "Panduan memulai",
  },
  {
    icon: Code,
    kicker: "Developer",
    title: "Saya mau memanggil API dari aplikasi",
    desc: "Referensi endpoint lengkap dengan skema field, contoh request/response, idempotency, dan penanganan error.",
    href: "/docs/api",
    cta: "Referensi API",
  },
  {
    icon: QrCode,
    kicker: "Integrator platform",
    title: "Saya menyambungkan produk lain ke PintaSend",
    desc: "Alur SSO /connect, callback kredensial otomatis, contoh kode per bahasa, dan verifikasi webhook.",
    href: "/docs/integrations",
    cta: "Panduan integrasi",
  },
];

/* ── Peta dokumentasi ── */

const docMap = [
  {
    section: "Memulai",
    items: [
      ["/docs/memulai", "Panduan memulai", "Onboarding end-to-end + checklist go-live"],
      ["/docs", "Ringkasan & konsep", "Model mental produk dalam 5 menit"],
    ],
  },
  {
    section: "Panduan",
    items: [
      ["/docs/device", "Device & pairing", "Status, scan QR, reconnect, pembatasan akun"],
      ["/docs/pesan", "Mengirim pesan", "Pilih jalur kirim, deliverability, status pesan"],
      ["/docs/use-cases", "Use case & contoh", "Reset password, invoice PDF, OTP, reminder, grup & CRM"],
      ["/docs/webhook", "Webhook & event", "Event, signature, retry, smart filters"],
      ["/docs/kuota", "Paket, kuota & billing", "Batas paket, perhitungan kuota, pembayaran"],
    ],
  },
  {
    section: "Referensi",
    items: [["/docs/api", "Referensi API", "Semua endpoint, field, dan kode status"]],
  },
  {
    section: "Bantuan",
    items: [
      ["/docs/bantuan", "Troubleshooting & FAQ", "Gejala → penyebab → perbaikan, glosarium"],
      ["/docs/integrations", "Panduan integrasi", "Studi kasus NalaNiaga & contoh kode"],
    ],
  },
];

const quickLimits = [
  ["Teks", "≤ 4.096 karakter"],
  ["Caption media", "≤ 1.024 karakter"],
  ["Multipart upload", "≤ 25 MB"],
  ["Rate limit", "60 request/menit/API key"],
  ["Broadcast (send-bulk)", "1–100 penerima per batch"],
  ["Retensi riwayat", "30 hari (bisa diperpanjang)"],
];

export default function DocsIndex() {
  return (
    <div>
      {/* Hero */}
      <div className="relative overflow-hidden">
        {/* Glow hero dengan parallax sendiri — faktor 0.5, lebih cepat dari
            ambient layout (0.12/0.28) → lapisan ketiga yang terasa paling
            dekat dan "ditinggalkan" saat halaman discroll. */}
        <AmbientParallax className="h-[420px]">
          <div
            data-parallax="0.5"
            className="absolute -right-24 -top-20 h-[360px] w-[360px] rounded-full bg-accent/5 blur-[120px] will-change-transform"
          />
        </AmbientParallax>
        <div className="relative">
          <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Dokumentasi
          </p>
          <h1 className="bk-enter-blur mt-3 max-w-[18ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
            WhatsApp API untuk bisnismu
          </h1>
          <p
            className="bk-enter-blur mt-5 max-w-[58ch] leading-relaxed text-fg-muted"
            style={{ animationDelay: "80ms" }}
          >
            PintaSend menghubungkan nomor WhatsApp ke aplikasi apa pun lewat satu API.
            Halaman ini menjelaskan cara kerja produknya; panduan langkah demi langkah,
            referensi endpoint, dan troubleshooting ada di halaman terpisah agar mudah
            ditemukan saat dibutuhkan.
          </p>

          <div
            className="bk-enter-blur mt-8 flex flex-wrap gap-3"
            style={{ animationDelay: "160ms" }}
          >
            <Link
              href="/docs/memulai"
              className="bk-shimmer group inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink shadow-[0_0_28px_-10px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright active:scale-[0.98]"
            >
              Mulai dari nol
              <ArrowRight
                size={15}
                weight="bold"
                className="transition-transform group-hover:translate-x-0.5"
              />
            </Link>
            <Link
              href="/docs/api"
              className="inline-flex items-center gap-2 rounded-full border border-line bg-ink-2/60 px-5 py-2.5 text-sm font-medium text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
            >
              Referensi API
            </Link>
          </div>

          <div
            className="bk-enter-blur mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-fg-faint"
            style={{ animationDelay: "240ms" }}
          >
            <span className="flex items-center gap-2">
              <span className="bk-live-dot h-1.5 w-1.5 rounded-full bg-accent-bright" />
              Semua sistem operasional
            </span>
            <span aria-hidden className="hidden h-3 w-px bg-line sm:block" />
            <span>REST · JSON · Auth Bearer</span>
            <span aria-hidden className="hidden h-3 w-px bg-line sm:block" />
            <span>Rate limit 60/menit</span>
          </div>
        </div>
      </div>

      {/* Konsep inti */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              Enam konsep yang perlu kamu tahu
            </h2>
            <span className="hidden font-mono text-[10px] text-fg-faint sm:block">
              Baca 2 menit
            </span>
          </div>
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
            Hampir semua pertanyaan soal PintaSend bisa dijawab dengan memahami enam hal
            ini. Istilah lengkapnya ada di{" "}
            <Link
              href="/docs/bantuan#glosarium"
              className="font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent"
            >
              glosarium
            </Link>
            .
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {concepts.map((c) => (
              <div
                key={c.name}
                className="bk-lift rounded-2xl border border-line bg-surface p-5 hover:border-accent/30"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent-bright">
                  <c.icon size={17} />
                </span>
                <h3 className="mt-3.5 text-sm font-semibold text-fg">{c.name}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{c.desc}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      {/* Arsitektur */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            Bagaimana satu pesan mengalir
          </h2>
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
            Kamu memanggil API; gateway memeriksa kredensial, kuota, dan device yang siap,
            lalu meneruskan perintah ke mesin WhatsApp. Balasan pelanggan menempuh jalur
            sebaliknya lewat webhook.
          </p>

          <div className="mt-6 grid gap-2 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
            {[
              {
                step: "01",
                title: "Aplikasimu",
                body: "POST /v1/messages dengan Bearer API key",
              },
              {
                step: "02",
                title: "Gateway PintaSend",
                body: "Auth · rate limit · kuota · pemilihan device",
              },
              {
                step: "03",
                title: "Device WhatsApp",
                body: "Sesi WhatsApp di server mengirim ke nomor tujuan",
              },
            ].map((b, i) => (
              <div key={b.step} className="contents">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-mono text-[10px] text-fg-faint">{b.step}</p>
                  <p className="mt-1.5 text-sm font-semibold text-fg">{b.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-muted">{b.body}</p>
                </div>
                {i < 2 && (
                  <ArrowRight
                    aria-hidden
                    size={16}
                    className="mx-auto rotate-90 text-accent-bright md:rotate-0"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-accent/20 bg-accent/5 p-4">
              <p className="text-sm font-semibold text-fg">Jalur masuk (webhook)</p>
              <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                Pelanggan membalas → device menerima → PintaSend menyimpan ke riwayat dan
                mem-POST event bertanda tangan ke URL webhook-mu.
              </p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-sm font-semibold text-fg">Status kirim (ack)</p>
              <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                WhatsApp melaporkan <code className="font-mono">sent</code> →{" "}
                <code className="font-mono">delivered</code> →{" "}
                <code className="font-mono">read</code>. Status ini tampil di riwayat dan
                dikirim sebagai event.
              </p>
            </div>
          </div>
        </Reveal>
      </div>

      {/* Jalur belajar */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            Pilih titik masukmu
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {paths.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="bk-lift group flex flex-col rounded-2xl border border-line bg-surface p-5 hover:border-accent/40"
              >
                <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <p.icon size={13} className="text-accent-bright" />
                  {p.kicker}
                </span>
                <h3 className="mt-2.5 font-display text-base font-semibold leading-snug tracking-tight">
                  {p.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">{p.desc}</p>
                <span className="mt-4 flex items-center gap-1.5 text-sm font-medium text-accent-bright">
                  {p.cta}
                  <ArrowUpRight
                    size={14}
                    weight="bold"
                    className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </span>
              </Link>
            ))}
          </div>
        </Reveal>
      </div>

      {/* Quickstart */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <div className="flex items-center gap-2">
            <Lightning size={18} weight="fill" className="text-accent-bright" />
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              Mulai Cepat
            </h2>
          </div>
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
            Tiga langkah minimum. Versi rinci beserta prasyarat, halaman dashboard, dan
            checklist produksi ada di{" "}
            <Link
              href="/docs/memulai"
              className="font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent"
            >
              Panduan Memulai
            </Link>
            .
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ["01", "Buat API key", "Dashboard → API Key → Buat. Key hanya muncul sekali."],
              ["02", "Sambungkan device", "Dashboard → Device → Tambah → scan QR dari WhatsApp di HP."],
              ["03", "Panggil API", "POST /v1/messages dengan header Authorization Bearer."],
            ].map(([num, title, desc]) => (
              <div key={num} className="rounded-xl border border-line bg-surface p-4">
                <p className="font-mono text-[10px] text-fg-faint">{num}</p>
                <p className="mt-1.5 text-sm font-semibold text-fg">{title}</p>
                <p className="mt-1 text-sm leading-relaxed text-fg-muted">{desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <CodeBlock
              lang="bash"
              code={`# Ganti dengan API key milikmu (dashboard → API Key)
PINTSEND_KEY="pintasend_2f9c8a1b4d7e0a3c"

curl -X POST https://api.pintasend.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "6281234567890",
    "text": "Pesanan #1234 sudah dikirim"
  }'`}
            />
          </div>
        </Reveal>

        <div className="mt-8 space-y-4">
          <Callout type="info" title="Respons sukses bernilai 200">
            <p>
              Body-nya{" "}
              <code className="font-mono">
                {`{ "ok": true, "deviceId": "01j5…", "to": "6281234567890@c.us", "messageId": "3EB0F2A1…" }`}
              </code>
              . Simpan <code className="font-mono">messageId</code> bila ingin melacak
              status <em>delivered</em>/<em>read</em> lewat webhook.
            </p>
          </Callout>
          <Callout type="warning" title="Nomor harus terdaftar di WhatsApp">
            <p>
              Gunakan format <code className="font-mono">62812…</code> atau{" "}
              <code className="font-mono">0812…</code> (dinormalisasi otomatis). Untuk
              memastikan nomor aktif, panggil{" "}
              <code className="font-mono">GET /v1/contacts/check/:number</code> sebelum
              kirim massal.
            </p>
          </Callout>
        </div>
      </div>

      {/* Peta dokumentasi */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            Peta dokumentasi
          </h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            {docMap.map((group) => (
              <div key={group.section} className="rounded-2xl border border-line bg-surface p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-faint">
                  {group.section}
                </p>
                <ul className="mt-3 space-y-2.5">
                  {group.items.map(([href, label, desc]) => (
                    <li key={href}>
                      <Link href={href} className="group flex items-start gap-2.5">
                        <ArrowUpRight
                          size={13}
                          className="mt-1 shrink-0 text-accent-bright opacity-0 transition-opacity group-hover:opacity-100"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-fg transition-colors group-hover:text-accent-bright">
                            {label}
                          </span>
                          <span className="mt-0.5 block text-xs leading-relaxed text-fg-faint">
                            {desc}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      {/* Batasan cepat */}
      <div className="mt-16 md:mt-20">
        <Reveal>
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            Batasan yang cepat terasa
          </h2>
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
            Angka lengkap beserta artinya ada di{" "}
            <Link
              href="/docs/bantuan#batasan"
              className="font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent"
            >
              matriks batasan
            </Link>
            .
          </p>
          <div className="mt-4 overflow-hidden rounded-xl border border-line">
            {quickLimits.map(([label, value], i) => (
              <div
                key={label}
                className={`flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm ${
                  i > 0 ? "border-t border-line-soft" : ""
                }`}
              >
                <span className="text-fg-muted">{label}</span>
                <code className="ml-auto font-mono text-xs text-fg">{value}</code>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
