import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ShieldWarning } from "@phosphor-icons/react/ssr";
import { Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Use Case & Contoh Implementasi — PintaSend",
  description:
    "Kumpulan resep siap pakai PintaSend REST API: alert & broadcast reset password (indikasi akun diretas), notifikasi order & PDF invoice, OTP login, reminder jatuh tempo, alert grup IT, dan segmentasi lead CRM.",
};

const quickIndex = [
  ["#reset-password", "01", "Alert & Broadcast Reset Password", "Keamanan"],
  ["#order-invoice", "02", "Notifikasi Order & Invoice PDF", "E-Commerce"],
  ["#otp-login", "03", "OTP & Alert Login Perangkat Baru", "Autentikasi"],
  ["#reminder-tagihan", "04", "Reminder Jatuh Tempo & Campaign", "Billing"],
  ["#alert-grup", "05", "Alert Sistem ke Grup WhatsApp", "Operasional"],
  ["#segmentasi-lead", "06", "Triage & Segmentasi Lead CRM", "Sales / CRM"],
] as const;

export default function DocsUseCases() {
  return (
    <div>
      {/* Hero */}
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Panduan Praktis
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Use Case &amp; Contoh Implementasi
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Enam pola penggunaan nyata yang bisa langsung disalin ke backend-mu. Semua contoh
        memakai endpoint produksi{" "}
        <code className="font-mono text-accent-bright">https://api.pintasend.id</code>{" "}
        dan bisa diuji langsung lewat{" "}
        <a
          href="https://api.pintasend.id/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent-bright underline decoration-accent/40 underline-offset-4 hover:decoration-accent-bright"
        >
          Interactive API Playground (Scalar)
        </a>
        .
      </p>

      {/* Quick index */}
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {quickIndex.map(([href, num, title, tag]) => (
          <a
            key={href}
            href={href}
            className="group rounded-xl border border-line-soft bg-surface-1 p-4 transition-colors hover:border-accent/40 hover:bg-surface-2/70"
          >
            <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider">
              <span className="text-accent-bright">{num}</span>
              <span className="text-fg-faint">{tag}</span>
            </div>
            <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
              {title}
            </p>
          </a>
        ))}
      </div>

      <div className="mt-14 space-y-16">
        {/* ── Use Case 1: Reset Password / Insiden Akun ── */}
        <section id="reset-password" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              01 · Keamanan &amp; Insiden
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Alert &amp; Broadcast Reset Password (Indikasi Akun Diretas / Lupa Password)
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Saat sistem keamanan mendeteksi percobaan login gagal berulang, login mencurigakan,
              indikasi <em>credential stuffing</em>, atau insiden kebocoran akun, kamu dapat segera
              mengirim tautan reset password sekali pakai ke WhatsApp pengguna — baik untuk{" "}
              <strong>1 pengguna</strong> secara real-time maupun <strong>broadcast massal</strong>{" "}
              hingga 100 penerima per batch.
            </p>

            <div className="mt-4">
              <Callout type="warning" title="Praktik keamanan wajib (jangan kirim password!)">
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    <strong>Jangan pernah</strong> mengirim password sementara/plaintext lewat WhatsApp.
                    Kirim tautan reset sekali pakai ber-TTL singkat (mis. 15 menit).
                  </li>
                  <li>
                    Cantumkan waktu kejadian, perkiraan perangkat/lokasi, serta instruksi jelas bila
                    pengguna tidak merasa meminta reset.
                  </li>
                  <li>
                    Gunakan header <code className="font-mono">Idempotency-Key</code> agar retry
                    antrean tidak mengirim pesan ganda ke pengguna yang sama.
                  </li>
                </ul>
              </Callout>
            </div>

            <h3 className="mt-6 text-sm font-semibold text-fg">
              A. Satu pengguna (prioritas tinggi, idempoten)
            </h3>
            <div className="mt-3">
              <CodeBlock
                lang="js"
                code={`// POST /v1/messages — kirim tautan reset ke 1 pengguna terindikasi kompromi
async function sendPasswordResetAlert({ phone, name, resetUrl, incidentId, deviceInfo }) {
  const res = await fetch("https://api.pintasend.id/v1/messages", {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${process.env.PINTSEND_KEY}\`,
      "Content-Type": "application/json",
      // Cegah kirim ganda bila worker melakukan retry (8–128 karakter [A-Za-z0-9._-])
      "Idempotency-Key": \`pwd-reset-\${incidentId}\`,
    },
    body: JSON.stringify({
      to: phone, // "6281234567890"
      text: [
        \`[PERINGATAN KEAMANAN]\`,
        \`Halo \${name}, kami mendeteksi aktivitas login mencurigakan pada akunmu.\`,
        \`Perangkat/Info: \${deviceInfo}\`,
        \`\`,
        \`Segera reset password melalui tautan resmi (berlaku 15 menit):\`,
        resetUrl,
        \`\`,
        \`Jika ini bukan kamu, segera ganti password dan hubungi tim keamanan kami.\`,
      ].join("\\n"),
    }),
  });

  if (!res.ok) throw new Error(\`Gagal kirim alert (\${res.status}): \${await res.text()}\`);
  return res.json();
}`}
              />
            </div>

            <h3 className="mt-6 text-sm font-semibold text-fg">
              B. Broadcast insiden massal (batch 1–100 akun + jeda acak + tracking status)
            </h3>
            <p className="mt-1.5 text-sm text-fg-muted">
              Untuk banyak akun sekaligus (mis. force-reset pasca insiden), gunakan{" "}
              <code className="font-mono text-accent-bright">POST /v1/messages/send-bulk</code>{" "}
              dengan <code className="font-mono">delayBetweenMessages</code> dan{" "}
              <code className="font-mono">randomizeDelay</code> agar pengiriman tidak dianggap spam
              oleh WhatsApp. Rate limit: <strong>10 request/menit</strong> per API key.
            </p>
            <div className="mt-3">
              <CodeBlock
                lang="bash"
                code={`# 1. Antrekan batch reset password massal (1–100 pesan per request)
curl -X POST https://api.pintasend.id/v1/messages/send-bulk \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "delayBetweenMessages": 4000,
    "randomizeDelay": true,
    "stopOnError": false,
    "messages": [
      {
        "to": "6281234567890",
        "type": "text",
        "content": {
          "text": "Halo Budi, demi keamanan akunmu pasca aktivitas mencurigakan, silakan reset password di https://app.domainmu.id/reset?t=tok_a1b2 (berlaku 15 menit)."
        }
      },
      {
        "to": "6289876543210",
        "type": "text",
        "content": {
          "text": "Halo Siti, demi keamanan akunmu pasca aktivitas mencurigakan, silakan reset password di https://app.domainmu.id/reset?t=tok_c3d4 (berlaku 15 menit)."
        }
      }
    ]
  }'

# 2. Pantau progress batch dari batchId yang dikembalikan
curl -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://api.pintasend.id/v1/messages/batch/BATCH_ID`}
              />
            </div>
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-fg-faint">
              <ShieldWarning size={14} className="text-accent-bright" />
              Untuk insiden &gt; 100 pengguna, pecah daftar menjadi beberapa chunk berisi maksimal
              100 item atau gunakan modul Campaign (Use Case 04).
            </p>
          </Reveal>
        </section>

        {/* ── Use Case 2: Order & Invoice PDF ── */}
        <section id="order-invoice" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              02 · E-Commerce &amp; Transaksi
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Notifikasi Order, Konfirmasi Bayar &amp; Kirim Invoice PDF
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Setelah webhook payment gateway menyatakan transaksi <code>PAID</code>, kirim
              ringkasan pesanan beserta file invoice PDF langsung ke WhatsApp pelanggan.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`curl -X POST https://api.pintasend.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: invoice-INV-2026-0091" \\
  -d '{
    "to": "6281234567890",
    "mediaType": "document",
    "mediaUrl": "https://cdn.tokomu.id/invoices/INV-2026-0091.pdf",
    "filename": "INV-2026-0091.pdf",
    "text": "Terima kasih! Pembayaran INV-2026-0091 sebesar Rp 450.000 telah diterima. Berikut invoice resmi Anda."
  }'`}
              />
            </div>
          </Reveal>
        </section>

        {/* ── Use Case 3: OTP & Login Perangkat Baru ── */}
        <section id="otp-login" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              03 · Autentikasi &amp; Verifikasi
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              OTP &amp; Alert Login Perangkat Baru
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Verifikasi terlebih dahulu apakah nomor terdaftar di WhatsApp memakai{" "}
              <code className="font-mono text-accent-bright">GET /v1/contacts/check/&#123;number&#125;</code>{" "}
              sebelum mengirim kode OTP atau peringatan login baru — sehingga bila nomor tidak aktif
              di WhatsApp, sistemmu bisa langsung fallback ke SMS atau email.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="js"
                code={`async function sendOtpOrFallback(phone, code, requestId) {
  const headers = { Authorization: \`Bearer \${process.env.PINTSEND_KEY}\` };

  const checkRes = await fetch(\`https://api.pintasend.id/v1/contacts/check/\${phone}\`, { headers });
  const check = await checkRes.json();
  if (!check.exists) {
    return fallbackToEmailOrSms(phone, code);
  }

  const sendRes = await fetch("https://api.pintasend.id/v1/messages", {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "Idempotency-Key": \`otp-\${requestId}\`,
    },
    body: JSON.stringify({
      to: check.whatsappId ?? phone,
      text: \`Kode OTP masuk kamu: *\${code}* (berlaku 5 menit). Jangan bagikan kode ini kepada siapa pun.\`,
    }),
  });

  if (sendRes.status === 409 || sendRes.status === 429) {
    return fallbackToEmailOrSms(phone, code);
  }
  return sendRes.json();
}`}
              />
            </div>
          </Reveal>
        </section>

        {/* ── Use Case 4: Reminder Tagihan & Campaign ── */}
        <section id="reminder-tagihan" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              04 · Billing &amp; Retensi
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Reminder Jatuh Tempo &amp; Campaign Terjadwal
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Untuk pengingat personal per pelanggan, gunakan template tersimpan via{" "}
              <code className="font-mono text-accent-bright">POST /v1/messages/send-template</code>.
              Untuk pengingat massal terjadwal ke segmen tag tertentu (memerlukan addon{" "}
              <code className="font-mono">campaign</code>), buat draft lalu mulai lewat{" "}
              <code className="font-mono text-accent-bright">POST /v1/campaigns</code>.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# A. Kirim template personal
curl -X POST https://api.pintasend.id/v1/messages/send-template \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "6281234567890",
    "templateName": "reminder_jatuh_tempo",
    "vars": {
      "nama": "Budi",
      "invoice": "INV-1024",
      "jatuh_tempo": "28 Des 2026"
    }
  }'

# B. Buat campaign terjadwal untuk audiens bertag "tagihan-desember"
curl -X POST https://api.pintasend.id/v1/campaigns \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Reminder Tagihan Desember",
    "messageBody": "Halo {{nama}}, tagihan bulan Desember Anda jatuh tempo dalam 3 hari. Mohon abaikan bila sudah membayar.",
    "audienceTag": "tagihan-desember",
    "minDelaySec": 5,
    "maxDelaySec": 15,
    "scheduledAt": "2026-12-28T02:00:00.000Z"
  }'

# Mulai / jadwalkan campaign (ganti CAMPAIGN_ID)
curl -X POST -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://api.pintasend.id/v1/campaigns/CAMPAIGN_ID/start`}
              />
            </div>
          </Reveal>
        </section>

        {/* ── Use Case 5: Alert Sistem ke Grup WhatsApp ── */}
        <section id="alert-grup" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              05 · Operasional &amp; Tim IT
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Alert Insiden Server / Jadwal Layanan ke Grup WhatsApp
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Ambil ID grup target dari{" "}
              <code className="font-mono text-accent-bright">GET /v1/groups</code>, kirim notifikasi
              dengan <code className="font-mono">mentions</code> ke engineer on-call, lalu beri
              reaksi emoji otomatis sebagai tanda status ditangani lewat{" "}
              <code className="font-mono text-accent-bright">POST /v1/messages/react</code>.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# 1. Cari JID grup operasional
curl -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://api.pintasend.id/v1/groups

# 2. Kirim alert dengan mention engineer on-call
curl -X POST https://api.pintasend.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "120363012345678901@g.us",
    "mentions": ["628111222333"],
    "text": "[DOWNTIME] Latency API > 5s pada region SGP. Mohon dicek @628111222333."
  }'

# 3. Tandai pesan sudah diakui tim (perhatikan: /react wajib JID penuh)
curl -X POST https://api.pintasend.id/v1/messages/react \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "chatId": "120363012345678901@g.us",
    "messageId": "MESSAGE_ID_DARI_LANGKAH_2",
    "emoji": "👀"
  }'`}
              />
            </div>
          </Reveal>
        </section>

        {/* ── Use Case 6: Segmentasi Lead CRM ── */}
        <section id="segmentasi-lead" className="scroll-mt-24">
          <Reveal>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent-bright">
              06 · Sales &amp; CRM
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Triage &amp; Segmentasi Lead Otomatis dengan Label
            </h2>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Setiap kali ada prospek baru masuk dari form landing page atau iklan, simpan kontak ke
              audiens campaign dan beri label CRM (mis. <code>Hot Lead</code>) agar tim sales mudah
              memfilter percakapan di inbox.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# 1. Upsert kontak prospek ke audiens campaign
curl -X POST https://api.pintasend.id/v1/contacts \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "chatId": "6281234567890",
    "name": "Rina Wijaya",
    "tags": ["webinar-des", "enterprise"],
    "notes": "Minta demo paket tahunan"
  }'

# 2. Buat label CRM (sekali saja saat setup)
curl -X POST https://api.pintasend.id/v1/labels \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "Hot Lead", "color": "#10b981", "sync": false }'

# 3. Tempelkan label ke chat prospek (ganti LABEL_ID)
curl -X POST https://api.pintasend.id/v1/labels/LABEL_ID/chats \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "chatId": "6281234567890@c.us" }'`}
              />
            </div>
          </Reveal>
        </section>

        {/* Footer CTA */}
        <section className="rounded-2xl border border-line-soft bg-surface-1 p-6 sm:p-8">
          <h2 className="font-display text-xl font-semibold tracking-tight">
            Siap mencoba langsung dengan API key-mu?
          </h2>
          <p className="mt-2 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
            Buka playground interaktif untuk mengetes seluruh 62 operasi{" "}
            <code className="font-mono">/v1/*</code> langsung dari browser (same-origin di{" "}
            <code className="font-mono">api.pintasend.id</code>), atau impor OpenAPI JSON ke Postman /
            Insomnia.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href="https://api.pintasend.id/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition hover:bg-accent-bright"
            >
              Buka Scalar Playground
              <ArrowUpRight size={15} />
            </a>
            <Link
              href="/docs/api"
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-5 py-2.5 text-sm font-medium text-fg-muted transition hover:bg-surface-2 hover:text-fg"
            >
              Lihat Referensi API
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
