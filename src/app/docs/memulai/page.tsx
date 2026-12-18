import type { Metadata } from "next";
import Link from "next/link";
import {
  CheckCircle,
  Clock,
  Key,
  PaperPlaneTilt,
  QrCode,
  Receipt,
  ShieldCheck,
  Users,
  WebhooksLogo,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Panduan Memulai — PintaSend",
  description:
    "Panduan onboarding PintaSend dari nol: prasyarat, registrasi & paket, API key, pairing device WhatsApp, pesan pertama, webhook, sampai checklist go-live.",
};

const linkClass =
  "font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent";

const prerequisites = [
  ["Nomor WhatsApp aktif", "Nomor yang bisa kamu pegang HP-nya selama pairing — bisa nomor pribadi maupun nomor khusus bisnis."],
  ["Akses dashboard", "Akun PintaSend (dibuat lewat registrasi, atau disediakan integrator lewat alur SSO /connect)."],
  ["Kredensial pembayaran", "Untuk paket berlangganan atau top-up saldo prabayar Espresso."],
  ["Endpoint penerima webhook", "Opsional, tapi sangat disarankan: URL HTTPS publik tempat event dikirim."],
];

const steps = [
  {
    num: "01",
    icon: Users,
    id: "registrasi",
    title: "Buat akun & pilih paket",
    body: "Registrasi publik memakai verifikasi Turnstile. Setelah akun jadi, tenantmu langsung punya peran owner.",
  },
  {
    num: "02",
    icon: Key,
    id: "api-key",
    title: "Terbitkan API key",
    body: "API key adalah satu-satunya kredensial yang dipakai integrasi. Key ditampilkan sekali — simpan di secret manager.",
  },
  {
    num: "03",
    icon: QrCode,
    id: "device",
    title: "Sambungkan device WhatsApp",
    body: "Scan QR dari menu Perangkat Tertaut di WhatsApp. Setelah status ready, nomor siap memancarkan pesan.",
  },
  {
    num: "04",
    icon: PaperPlaneTilt,
    id: "pesan-pertama",
    title: "Kirim pesan pertama",
    body: "Satu request POST ke /v1/messages. Cek hasilnya di riwayat agar yakin pesan benar-benar terkirim.",
  },
  {
    num: "05",
    icon: WebhooksLogo,
    id: "webhook",
    title: "Aktifkan webhook",
    body: "Terima pesan masuk dan status pengiriman secara realtime, lengkap dengan tanda tangan HMAC.",
  },
  {
    num: "06",
    icon: ShieldCheck,
    id: "checklist",
    title: "Checklist sebelum produksi",
    body: "Idempotency, retry, opt-in, pemantauan kuota, dan health check — semuanya sekali jalan.",
  },
];

const goLive = [
  "API key disimpan di environment variable / secret manager, tidak pernah di kode atau repo.",
  "Header Idempotency-Key dikirim untuk setiap operasi kirim yang bisa di-retry.",
  "Penanganan 409 (device belum siap) memakai retry eksponensial, bukan retry instan.",
  "Penanganan 429 membaca header Retry-After sebelum mencoba lagi.",
  "Nomor tujuan divalidasi (contacts/check) sebelum broadcast pertama ke audiens baru.",
  "Webhook memverifikasi x-pintasend-signature atas raw body dan membalas 2xx secepatnya.",
  "Pemantauan GET /api/health plus peringatan saat kuota bulanan mendekati batas.",
  "Ada daftar opt-out: pelanggan yang minta berhenti tidak dimasukkan lagi ke campaign.",
];

const roles = [
  ["member", "Kirim pesan, kelola device & kontak milik tenant sendiri."],
  ["tenant_admin", "Semua akses member + kelola member, API key, dan webhook tenant."],
  ["owner", "Akses penuh tenant, termasuk aturan satu owner per tenant."],
  ["platform_admin", "Operator platform: tenant, plan, addon, audit log, invoice bulanan."],
];

export default function DocsGettingStarted() {
  return (
    <div>
      {/* Hero */}
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Memulai
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Dari akun kosong sampai pesan terkirim
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Enam langkah, rata-rata 15 menit untuk sampai pesan pertama. Setiap langkah
        menyebutkan halaman dashboard yang dipakai dan hal yang paling sering membuat
        orang tersendat.
      </p>

      <div
        className="bk-enter-blur mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-fg-faint"
        style={{ animationDelay: "160ms" }}
      >
        <span className="flex items-center gap-2">
          <Clock size={13} className="text-accent-bright" />±15 menit
        </span>
        <span aria-hidden className="hidden h-3 w-px bg-line sm:block" />
        <span>Tanpa kartu kredit untuk mencoba Espresso</span>
        <span aria-hidden className="hidden h-3 w-px bg-line sm:block" />
        <span>Butuh HP dengan WhatsApp aktif</span>
      </div>

      {/* Peta langkah */}
      <div className="mt-12">
        <Reveal>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((s) => (
              <a
                key={s.num}
                href={`#${s.id}`}
                className="bk-lift group rounded-xl border border-line bg-surface p-4 hover:border-accent/35"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent-bright">
                    <s.icon size={15} />
                  </span>
                  <span className="font-mono text-[10px] text-fg-faint">{s.num}</span>
                </div>
                <p className="mt-3 text-sm font-semibold text-fg">{s.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">{s.body}</p>
              </a>
            ))}
          </div>
        </Reveal>
      </div>

      <div className="mt-14 space-y-14">
        {/* Prasyarat */}
        <section>
          <Reveal>
            <Anchor id="prasyarat">Sebelum mulai</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Empat hal ini menentukan lancar tidaknya proses pairing. Siapkan dulu supaya
              tidak berhenti di tengah jalan.
            </p>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {prerequisites.map(([title, desc]) => (
                <li
                  key={title}
                  className="flex gap-3 rounded-xl border border-line bg-surface p-4 text-sm"
                >
                  <CheckCircle
                    size={18}
                    weight="fill"
                    className="mt-0.5 shrink-0 text-accent-bright"
                  />
                  <span>
                    <span className="block font-medium text-fg">{title}</span>
                    <span className="mt-0.5 block leading-relaxed text-fg-muted">{desc}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <Callout type="warning" title="Jangan pakai nomor yang sedang dipakai WhatsApp Web di banyak tempat">
                <p>
                  Satu nomor hanya boleh punya satu sesi aktif yang dipakai PintaSend.
                  Menautkan nomor yang sama ke beberapa gateway membuat sesi saling
                  memutus (lihat{" "}
                  <Link href="/docs/device#status" className={linkClass}>
                    status device
                  </Link>
                  ).
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* 1. Registrasi */}
        <section>
          <Reveal>
            <Anchor id="registrasi">Langkah 1 — Registrasi &amp; pilih paket</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Buka halaman{" "}
              <Link href="/register" className={linkClass}>
                registrasi
              </Link>
              , isi data bisnis dan email, lalu selesaikan verifikasi Turnstile. Pendaftar
              pertama otomatis menjadi <code className="font-mono">owner</code> tenant.
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <strong>Espresso</strong> — prabayar, saldo pulsa Rp 600/pesan. Cocok untuk
                uji coba atau volume kecil tak beraturan.
              </li>
              <li>
                <strong>Latte</strong> — langganan bulanan Rp 599.000 dengan 2.000 pesan,
                AI 500 balasan/bulan, FAQ 10, dan 1 device.
              </li>
              <li>
                <strong>Mocha</strong> — langganan bulanan Rp 899.000 dengan 25.000 pesan,
                AI 2.000 balasan/bulan, FAQ 30, 2 device, dan random delay sudah termasuk.
              </li>
            </ul>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Pembayaran diproses lewat Tripay: order dibuat dari dashboard, kamu
              diarahkan ke halaman checkout, lalu status diperbarui setelah pembayaran
              diterima. Rincian paket, kuota, dan alur pembayaran ada di{" "}
              <Link href="/docs/kuota" className={linkClass}>
                Paket, Kuota &amp; Billing
              </Link>
              .
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Cek katalog paket & addon (publik, tanpa auth)
curl https://pintasend.satupintudigital.co.id/api/public/catalog`}
              />
            </div>
          </Reveal>
        </section>

        {/* 2. API key */}
        <section>
          <Reveal>
            <Anchor id="api-key">Langkah 2 — Terbitkan API key</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Masuk ke <strong>Dashboard → API Key</strong>, klik <strong>Buat</strong>, beri
              nama yang mudah dikenali (mis. <code className="font-mono">produksi-toko-utama</code>).
              Key lengkap hanya muncul sekali di layar — salin saat itu juga.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Simpan sebagai environment variable, jangan hard-code
export PINTSEND_KEY="pintasend_2f9c8a1b4d7e0a3c5b8f1d2e4a6c7b9d"

# Uji cepat: key valid atau tidak
curl -s -o /dev/null -w "%{http_code}\\n" \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://pintasend.satupintudigital.co.id/v1/devices/status`}
              />
            </div>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Respons <code className="font-mono">200</code> berarti key dikenali.{" "}
              <code className="font-mono">401</code> berarti key salah, sudah dicabut, atau
              ada spasi/karakter hilang saat menyalin.
            </p>
            <div className="mt-4">
              <Callout type="info" title="Satu key per aplikasi">
                Buat key terpisah untuk tiap sistem (toko online, kasir, CRM). Saat salah
                satu bocor atau dipensiunkan, kamu cukup mencabut key itu tanpa mengganggu
                integrasi lain.
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* 3. Device */}
        <section>
          <Reveal>
            <Anchor id="device">Langkah 3 — Sambungkan device</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Buka <strong>Dashboard → Device → Tambah</strong>, beri label (mis.{" "}
              <em>Toko Utama</em>), lalu QR akan muncul. Di HP:{" "}
              <strong>WhatsApp → Pengaturan → Perangkat tertaut → Tautkan perangkat</strong>,
              scan QR tersebut.
            </p>
            <ol className="mt-4 space-y-2 text-sm text-fg-muted">
              {[
                "QR berlaku sekitar satu menit. Bila kedaluwarsa, klik muat ulang QR — tidak perlu membuat device baru.",
                "Setelah scan, status bergerak dari qr_ready → initializing → ready. Biasanya butuh 5–20 detik.",
                "Saat status ready, nomor dan label muncul di daftar device beserta badge hijau.",
              ].map((item, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-accent/20 bg-surface-2 font-mono text-[10px] text-accent-bright">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Pemilik toko yang datang lewat integrasi pihak ketiga tidak perlu membuat akun
              manual: mereka memakai alur{" "}
              <Link href="/docs/integrations" className={linkClass}>
                SSO /connect
              </Link>{" "}
              yang berakhir di halaman QR yang sama.
            </p>
            <div className="mt-4">
              <Callout type="warning" title="Jangan tutup aplikasi WhatsApp setelah pairing">
                <p>
                  Device tetap online selama HP menyala, terhubung internet, dan WhatsApp
                  tidak di-logout. Bila HP dimatikan atau WhatsApp di-unlink, device berubah
                  ke <code className="font-mono">disconnected</code> dan pengiriman gagal
                  dengan 409. Detail pemulihan ada di{" "}
                  <Link href="/docs/device#reconnect" className={linkClass}>
                    Device &amp; Pairing
                  </Link>
                  .
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* 4. Pesan pertama */}
        <section>
          <Reveal>
            <Anchor id="pesan-pertama">Langkah 4 — Kirim pesan pertama</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Kirim ke nomor yang kamu pegang sendiri lebih dulu supaya mudah memverifikasi
              isi pesan, footnote, dan status kirim.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`curl -X POST https://pintasend.satupintudigital.co.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: uji-pertama-001" \\
  -d '{"to":"6281234567890","text":"Halo dari PintaSend!"}'`}
              />
            </div>
            <p className="mt-3 text-sm text-fg-muted">
              Respons sukses:
            </p>
            <div className="mt-2">
              <CodeBlock
                lang="json"
                code={`{
  "ok": true,
  "deviceId": "01j5…",
  "to": "6281234567890@c.us",
  "messageId": "3EB0F2A1…",
  "watermark": true
}`}
              />
            </div>
            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Pesan seharusnya diterima dalam hitungan detik. Bila belum, buka{" "}
                <strong>Dashboard → Riwayat Pesan</strong> untuk melihat status terakhir
                (<code className="font-mono">sent</code>,{" "}
                <code className="font-mono">delivered</code>, atau{" "}
                <code className="font-mono">failed</code>).
              </li>
              <li>
                Field <code className="font-mono">watermark: true</code> menandakan footnote
                iklan disisipkan. Tenant dengan addon Hapus Watermark tidak menerima field
                ini.
              </li>
              <li>
                Nomor tujuan tidak terdaftar di WhatsApp tetap menghasilkan{" "}
                <code className="font-mono">200</code> — validasi dulu dengan{" "}
                <code className="font-mono">GET /v1/contacts/check/:number</code>.
              </li>
            </ul>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Variasi pengiriman (media, template, broadcast, campaign) ada di{" "}
              <Link href="/docs/pesan" className={linkClass}>
                Mengirim Pesan
              </Link>
              .
            </p>
          </Reveal>
        </section>

        {/* 5. Webhook */}
        <section>
          <Reveal>
            <Anchor id="webhook">Langkah 5 — Aktifkan webhook</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Tanpa webhook, kamu hanya tahu pesan keluar berhasil dikirim — bukan apakah
              sudah dibaca, dan tidak tahu ada balasan masuk. Buka{" "}
              <strong>Dashboard → Webhook</strong>, isi URL HTTPS, pilih event, lalu simpan
              secret untuk verifikasi.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="json"
                code={`{
  "event": "message.received",
  "deviceId": "01j5…",
  "sessionId": "8f3c2b1a-…",
  "tenantId": "01j4…",
  "timestamp": 1722000000000,
  "data": {
    "id": "true_62812…_3EB0ABCD",
    "chatId": "6281234567890@c.us",
    "from": "6281234567890@c.us",
    "body": "Halo, pesanan saya sudah sampai?",
    "type": "text",
    "direction": "incoming"
  }
}`}
              />
            </div>
            <div className="mt-4">
              <Callout type="warning" title="Verifikasi signature atas raw body">
                <p>
                  Bandingkan header{" "}
                  <code className="font-mono">x-pintasend-signature</code> (
                  <code className="font-mono">sha256=&lt;hex&gt;</code>) dengan HMAC-SHA256
                  dari body mentah. Jangan memverifikasi JSON yang sudah di-parse lalu
                  di-stringify ulang. Panduan lengkap:{" "}
                  <Link href="/docs/webhook" className={linkClass}>
                    Webhook &amp; Event
                  </Link>
                  .
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* 6. Checklist */}
        <section>
          <Reveal>
            <Anchor id="checklist">Langkah 6 — Checklist go-live</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Semua poin di bawah ini murah dilakukan sekarang dan mahal diperbaiki setelah
              produksi berjalan.
            </p>
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {goLive.map((item) => (
                <li
                  key={item}
                  className="flex gap-3 rounded-xl border border-line bg-surface p-4 text-sm leading-relaxed text-fg-muted transition-colors hover:border-accent/25"
                >
                  <CheckCircle
                    size={17}
                    weight="fill"
                    className="mt-0.5 shrink-0 text-accent-bright"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-xl border border-line bg-surface p-4">
              <p className="text-sm font-semibold text-fg">Verifikasi cepat setelah deploy</p>
              <div className="mt-3">
                <CodeBlock
                  lang="bash"
                  code={`# 1. Layanan hidup?
curl -s https://pintasend.satupintudigital.co.id/api/health

# 2. Device siap dan nomor benar?
curl -s -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://pintasend.satupintudigital.co.id/v1/devices/status

# 3. Kirim uji dengan idempotency agar aman di-retry
curl -X POST https://pintasend.satupintudigital.co.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: smoke-$(date +%s)" \\
  -d '{"to":"6281234567890","text":"Smoke test"}'`}
                />
              </div>
            </div>
          </Reveal>
        </section>

        {/* Tim & peran */}
        <section>
          <Reveal>
            <Anchor id="tim-peran">Mengundang tim &amp; peran</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Setelah alur teknis jalan, biasanya yang dibutuhkan berikutnya adalah akses
              untuk tim. Undang mereka di <strong>Dashboard → Members</strong>.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-ink-2">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-xs uppercase tracking-wider text-fg-faint">
                    <th className="px-4 py-2.5">Peran</th>
                    <th className="px-4 py-2.5">Cakupan</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map(([role, desc]) => (
                    <tr key={role} className="border-b border-line-soft/60 last:border-0">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-accent-bright">
                        {role}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-fg-muted">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4">
              <Callout type="info" title="Jumlah peran dibatasi paket">
                <p>
                  Batas user per paket: Espresso 1, Latte 3, Mocha 5. Bila undangan gagal
                  dengan pesan batas user, lihat{" "}
                  <Link href="/docs/kuota" className={linkClass}>
                    Paket, Kuota &amp; Billing
                  </Link>
                  .
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Bantuan */}
        <section>
          <Reveal>
            <div className="rounded-2xl border border-accent/20 bg-accent/5 p-5">
              <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-accent-bright">
                <Receipt size={13} /> Bila tersendat
              </p>
              <h2 className="mt-2 font-display text-lg font-semibold tracking-tight">
                Gejala, penyebab, dan perbaikannya
              </h2>
              <p className="mt-1.5 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
                Halaman troubleshooting memetakan error 401/409/429/502, masalah QR,
                webhook yang tidak masuk, sampai kasus pesan ganda — lengkap dengan langkah
                perbaikannya.
              </p>
              <Link
                href="/docs/bantuan"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-all hover:bg-accent-bright active:scale-[0.98]"
              >
                Buka troubleshooting
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
