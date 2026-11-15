import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Broadcast,
  ChatCircleText,
  CheckCircle,
  Clock,
  Image as ImageIcon,
  PaperPlaneTilt,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock, EndpointTable } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Mengirim Pesan — PintaSend",
  description:
    "Panduan memilih jalur kirim PintaSend: pesan tunggal, media, template, broadcast, campaign — plus watermark, random delay, status pesan, dan aturan deliverability.",
};

const linkClass =
  "font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent";

const routes = [
  {
    name: "POST /v1/messages",
    best: "Notifikasi transaksi, balasan CS, pesan satu lawan satu",
    notes: "Teks atau media, sinkron, hasil langsung diketahui",
  },
  {
    name: "POST /v1/messages/send-template",
    best: "Format pesan yang berulang dan harus konsisten",
    notes: "Template tersimpan + substitusi variabel",
  },
  {
    name: "POST /v1/messages/send-bulk",
    best: "Kirim cepat ke ≤100 penerima dari daftar yang sudah ada",
    notes: "Diproses asinkron, jeda antar pesan, hasil per penerima",
  },
  {
    name: "POST /v1/campaigns",
    best: "Blast ratusan–ribuan penerima dengan audiens tersimpan",
    notes: "Butuh addon campaign, menghormati opt-out, bisa dijadwalkan",
  },
  {
    name: "POST /v1/messages/react",
    best: "Reaksi emoji pada pesan lama",
    notes: "Tidak menghitung kuota pesan",
  },
];

const chatOps = [
  { method: "POST" as const, path: "/v1/chats/read", desc: "Tandai chat/pesan dibaca (maks 100 messageIds)" },
  { method: "POST" as const, path: "/v1/chats/typing", desc: "Indikator sedang mengetik di sebuah chat" },
  { method: "POST" as const, path: "/v1/chats/archive", desc: "Arsipkan / keluarkan chat dari arsip" },
  { method: "POST" as const, path: "/v1/chats/mute", desc: "Bisukan chat sampai waktu tertentu" },
  { method: "GET" as const, path: "/v1/chats/list", desc: "Daftar chat pada device" },
  { method: "POST" as const, path: "/v1/chats/clear", desc: "Bersihkan pesan pada sebuah chat" },
  { method: "POST" as const, path: "/v1/chats/delete", desc: "Hapus chat" },
  { method: "POST" as const, path: "/v1/messages/reply", desc: "Balas pesan tertentu (kontekstual)" },
  { method: "POST" as const, path: "/v1/messages/forward", desc: "Teruskan pesan ke chat lain" },
  { method: "POST" as const, path: "/v1/messages/edit", desc: "Sunting pesan yang sudah terkirim" },
  { method: "POST" as const, path: "/v1/messages/delete", desc: "Tarik / hapus pesan terkirim" },
  { method: "POST" as const, path: "/v1/messages/pin", desc: "Sematkan pesan di chat" },
  { method: "POST" as const, path: "/v1/messages/unpin", desc: "Lepas sematan pesan" },
  { method: "POST" as const, path: "/v1/messages/star", desc: "Tandai pesan berbintang" },
  { method: "GET" as const, path: "/v1/messages/:chatId/history", desc: "Baca riwayat chat (limit 1–100)" },
  { method: "GET" as const, path: "/v1/contacts/check/:number", desc: "Validasi nomor terdaftar WhatsApp" },
  { method: "GET" as const, path: "/v1/contacts", desc: "Daftar kontak audiens campaign" },
  { method: "POST" as const, path: "/v1/contacts", desc: "Tambah kontak / impor CSV" },
  { method: "PATCH" as const, path: "/v1/contacts/:id", desc: "Sunting nama, tag, opt-out, catatan" },
  { method: "DELETE" as const, path: "/v1/contacts/:id", desc: "Hapus kontak audiens" },
  { method: "POST" as const, path: "/v1/contacts/:number/block", desc: "Blokir kontak (moderasi spam)" },
  { method: "DELETE" as const, path: "/v1/contacts/:number/block", desc: "Buka blokir kontak" },
];

export default function DocsMessaging() {
  return (
    <div>
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Panduan
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Mengirim pesan
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        PintaSend punya beberapa jalur kirim dengan konsekuensi berbeda pada kuota, kecepatan,
        dan risiko pembatasan. Halaman ini membantu memilih jalur yang tepat, lalu menjaga
        pesan benar-benar sampai.
      </p>

      <div className="mt-12 space-y-14">
        {/* Pilih jalur */}
        <section>
          <Reveal>
            <Anchor id="pilih-jalur">Pilih jalur kirim</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Aturan praktisnya: makin besar volume dan makin tidak diminta penerima, makin
              besar kebutuhan akan jeda, opt-out, dan pemantauan.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {routes.map((r, i) => (
                <div
                  key={r.name}
                  className={`grid gap-1.5 px-4 py-3 md:grid-cols-[minmax(0,240px)_1fr_1fr] md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-accent-bright">{r.name}</code>
                  <span className="text-sm leading-relaxed text-fg-muted">{r.best}</span>
                  <span className="text-xs leading-relaxed text-fg-faint">{r.notes}</span>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Dasar */}
        <section>
          <Reveal>
            <Anchor id="dasar">Anatomi satu pengiriman</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Semua jalur memakai pola yang sama: header{" "}
              <code className="font-mono">Authorization: Bearer</code>, body JSON, dan
              respons yang memuat <code className="font-mono">messageId</code>.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  Request
                </p>
                <CodeBlock
                  lang="json"
                  code={`{
  "to": "6281234567890",
  "text": "Pesanan #1234 sudah dikirim",
  "deviceId": "01j5…"   // opsional
}`}
                />
              </div>
              <div>
                <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  Respons 200
                </p>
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
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <code className="font-mono">to</code> menerima{" "}
                <code className="font-mono">62812…</code>,{" "}
                <code className="font-mono">0812…</code>, JID{" "}
                <code className="font-mono">…@c.us</code>, atau JID grup{" "}
                <code className="font-mono">…@g.us</code>.
              </li>
              <li>
                Simpan <code className="font-mono">messageId</code>: itulah kunci untuk
                mencocokkan event <code className="font-mono">message.ack</code> dan
                menautkan riwayat.
              </li>
              <li>
                Bila ada beberapa device, kirim <code className="font-mono">deviceId</code>{" "}
                agar pesan keluar dari nomor yang benar.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Media */}
        <section>
          <Reveal>
            <Anchor id="media">Mengirim media</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Ada tiga cara mengirim file, dengan batas ukuran yang berbeda. Pilih yang paling
              murah untuk infrastrukturmu.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {[
                {
                  title: "URL publik",
                  body: "Gateway mengambil file (dengan proteksi SSRF berlapis), lalu mengirimnya. Paling ringan untuk aplikasimu.",
                  code: `{
  "to": "62812…",
  "mediaType": "image",
  "mediaUrl": "https://cdn.example.com/bukti.jpg",
  "text": "Bukti pembayaran #1234"
}`,
                },
                {
                  title: "Base64 inline",
                  body: "Untuk file hasil generate yang tidak punya URL. Mimetype wajib, tanpa prefix data:.",
                  code: `{
  "to": "62812…",
  "mediaType": "document",
  "mediaBase64": "JVBERi0xLjQK…",
  "mimetype": "application/pdf",
  "filename": "invoice-1234.pdf"
}`,
                },
                {
                  title: "multipart/form-data",
                  body: "Untuk file besar hingga 25 MB. Disimpan ke R2 dan dicatat di riwayat.",
                  code: `curl -X POST .../v1/messages \\
  -H "Authorization: Bearer $KEY" \\
  -F "to=62812…" \\
  -F "mediaType=document" \\
  -F "file=@invoice.pdf"`,
                },
              ].map((m) => (
                <div key={m.title} className="flex flex-col rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                    <ImageIcon size={15} className="text-accent-bright" />
                    {m.title}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">{m.body}</p>
                  <div className="mt-3">
                    <CodeBlock lang={m.code.startsWith("curl") ? "bash" : "json"} code={m.code} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Callout type="warning" title="caption ≠ text pada media">
                <p>
                  Untuk media, <code className="font-mono">text</code> menjadi caption dan
                  dibatasi 1.024 karakter (bukan 4.096). Stiker tidak mendukung caption,
                  sehingga footnote watermark juga tidak disisipkan.
                </p>
              </Callout>
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>Batas: base64 ±15 MB, multipart 25 MB, nama file ≤255 karakter.</li>
              <li>
                URL sumber harus bisa diakses publik dan bukan alamat internal — permintaan
                ke jaringan privat ditolak.
              </li>
              <li>
                Bila kirim media gagal berulang, cek status code gateway di respons dan
                ukuran file sebelum menyalahkan nomor tujuan.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Template */}
        <section>
          <Reveal>
            <Anchor id="template">Template &amp; variabel</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Template menghindari duplikasi teks dan menjaga nada pesan tetap konsisten.
              Placeholder <code className="font-mono">{`{{nama}}`}</code> diisi dari{" "}
              <code className="font-mono">vars</code>.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`curl -X POST https://pintasend.satupintudigital.co.id/v1/messages/send-template \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": "6281234567890",
    "templateName": "pesanan_baru",
    "vars": { "nama": "Budi", "orderId": "1234" }
  }'`}
              />
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Placeholder yang tidak punya nilai dibiarkan apa adanya — bantu tim dengan
                memberi nama variabel yang jelas.
              </li>
              <li>
                <code className="font-mono">{`{{watermark}}`}</code> diisi platform. Jangan
                mengirim <code className="font-mono">vars.watermark</code>; nilainya akan
                ditimpa keputusan watermark.
              </li>
              <li>Satu template terkirim = satu pesan kuota, sama seperti kirim teks.</li>
            </ul>
          </Reveal>
        </section>

        {/* Broadcast */}
        <section>
          <Reveal>
            <Anchor id="broadcast">Broadcast cepat (send-bulk)</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Gunakan saat kamu sudah punya daftar penerima dan ingin mengirim sekarang.
              Batch diterima lalu diproses asinkron: respons{" "}
              <code className="font-mono">200</code> berarti <em>diterima</em>, bukan
              terkirim.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="json"
                code={`{
  "messages": [
    {
      "to": "6281234567890",
      "type": "text",
      "content": { "text": "Halo {nama}, pesanan Anda sudah dikirim" },
      "variables": { "nama": "Budi" }
    },
    {
      "to": "6281199998888",
      "type": "text",
      "content": { "text": "Halo {nama}, pesanan Anda sudah dikirim" },
      "variables": { "nama": "Sari" }
    }
  ],
  "delayBetweenMessages": 3000,
  "randomizeDelay": true,
  "stopOnError": false
}`}
              />
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Maksimal 100 item per batch; <code className="font-mono">type</code> mendukung
                text, image, video, audio, document.
              </li>
              <li>
                <code className="font-mono">delayBetweenMessages</code> 1.000–60.000 ms
                (default 3.000). <code className="font-mono">randomizeDelay</code> menambah
                0–2 detik acak.
              </li>
              <li>
                Kuota dihitung <strong>per penerima</strong> — 100 penerima = 100 pesan
                kuota.
              </li>
              <li>
                Lacak progres lewat <code className="font-mono">GET /v1/messages/batch/:batchId</code>{" "}
                dengan status <code className="font-mono">processing</code> →{" "}
                <code className="font-mono">completed</code> /{" "}
                <code className="font-mono">failed</code> /{" "}
                <code className="font-mono">cancelled</code>.
              </li>
            </ul>
            <div className="mt-4">
              <Callout type="info" title="send-bulk vs campaign">
                <p>
                  <code className="font-mono">send-bulk</code> tidak menyimpan audiens dan
                  tidak menghormati opt-out — lewati kalau penerima tidak dipilih ulang
                  secara sadar. Untuk pengiriman berulang ke audiens yang sama, pakai{" "}
                  <a href="#campaign" className={linkClass}>
                    campaign
                  </a>
                  .
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Campaign */}
        <section>
          <Reveal>
            <Anchor id="campaign">Campaign — blast bertahap dengan opt-out</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Campaign menyimpan audiens sebagai kontak, dijalankan dispatcher bertahap, dan
              otomatis melewati kontak yang memilih berhenti. Fitur ini butuh addon{" "}
              <code className="font-mono">campaign</code>.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# 1. Siapkan audiens (impor CSV: nomor,nama,tags)
curl -X POST https://pintasend.satupintudigital.co.id/v1/contacts \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  --data-binary '{"csv":"nomor,nama,tags\\\\n081234567890,Budi,vip;pelanggan"}'

# 2. Buat campaign
curl -X POST https://pintasend.satupintudigital.co.id/v1/campaigns \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Promo Agustus",
    "messageBody": "Hai {{nama}}! Promo spesial untukmu hari ini.",
    "audienceTag": "vip",
    "minDelaySec": 5,
    "maxDelaySec": 15,
    "scheduledAt": "2026-08-22T09:00:00+07:00"
  }'

# 3. Jalankan
curl -X POST .../v1/campaigns/<id>/start -H "Authorization: Bearer $PINTSEND_KEY"`}
              />
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                <code className="font-mono">/pause</code>, <code className="font-mono">/cancel</code>,
                dan <code className="font-mono">/start</code> mengubah status campaign; sisa
                penerima yang dibatalkan berstatus <code className="font-mono">skipped</code>.
              </li>
              <li>
                Variabel tersedia: <code className="font-mono">{`{{nama}}`}</code>,{" "}
                <code className="font-mono">{`{{nomor}}`}</code>,{" "}
                <code className="font-mono">{`{{tanggal}}`}</code>.
              </li>
              <li>
                Dispatcher mengirim batch kecil per menit dengan jeda acak, punya cap harian
                per device, dan auto-pause bila device dibatasi WhatsApp.
              </li>
              <li>
                Saat selesai, event <code className="font-mono">campaign.completed</code>{" "}
                dikirim ke webhook tenant.
              </li>
            </ul>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Detail field dan contoh respons lengkap ada di{" "}
              <Link href="/docs/api#modul-campaign" className={linkClass}>
                Referensi API — Modul Campaign
              </Link>
              .
            </p>
          </Reveal>
        </section>

        {/* Watermark & delay */}
        <section>
          <Reveal>
            <Anchor id="watermark-delay">Watermark &amp; random delay</Anchor>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="text-sm font-semibold text-fg">Footnote iklan (watermark)</p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Setiap pesan keluar mendapat footnote{" "}
                  <code className="font-mono">via PintaSend</code> di baris baru. Respons
                  sukses menyertakan <code className="font-mono">watermark: true</code>,
                  dan statusnya dicatat di riwayat.
                </p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  Tenant dengan addon <strong>Hapus Watermark</strong> tidak mendapat footnote
                  dan tidak menerima field tersebut. Kelola sendiri lewat{" "}
                  <code className="font-mono">GET/POST /v1/addons/remove-watermark</code> atau
                  minta admin platform mengaktifkannya.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                  <Clock size={15} className="text-accent-bright" />
                  Random delay
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Menunda pengiriman acak 3–10 detik untuk mengurangi pola kirim yang
                  terlihat seperti bot. Request tetap sinkron: menunggu delay, lalu mengirim,
                  dan respons memuat <code className="font-mono">delayMs</code>.
                </p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  Termasuk gratis di Mocha; paket lain memakai addon Random Delay. Riwayat
                  menampilkan chip <code className="font-mono">delay X dtk</code>.
                </p>
              </div>
            </div>
          </Reveal>
        </section>

        {/* Idempotency */}
        <section>
          <Reveal>
            <Anchor id="idempotency">Idempotency — cegah pesan ganda</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Timeout jaringan adalah penyebab paling umum pesan terkirim dua kali: klien
              mengira gagal, lalu mengulang. Kirim{" "}
              <code className="font-mono">Idempotency-Key</code> unik per operasi dan masalah
              itu hilang.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`curl -X POST https://pintasend.satupintudigital.co.id/v1/messages \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: order-12345-shipped" \\
  -d '{"to":"6281234567890","text":"Pesanan #1234 sudah dikirim"}'`}
              />
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>Key 8–128 karakter (huruf, angka, <code className="font-mono">._-</code>).</li>
              <li>
                Respons disimpan 24 jam. Request ulang dengan key + body sama mengembalikan
                respons asli (header{" "}
                <code className="font-mono">x-pintasend-idempotent-replay: true</code>) tanpa
                mengirim ulang dan tanpa menghabiskan kuota.
              </li>
              <li>Key sama dengan payload berbeda ditolak 400.</li>
              <li>
                Pengiriman yang gagal (mis. 502) tidak direkam, jadi retry dengan key sama
                tetap dicoba.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Status pesan */}
        <section>
          <Reveal>
            <Anchor id="status-pesan">Melacak status pesan</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Setelah diterima WhatsApp, pesan bergerak melalui status ack. Riwayat dashboard
              menampilkan badge-nya; integrasi bisa mengikuti lewat webhook.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-4">
              {[
                ["sent", "Diterima server WhatsApp"],
                ["delivered", "Sampai ke HP penerima"],
                ["read", "Dibuka penerima"],
                ["failed", "Gagal dikirim"],
              ].map(([status, desc]) => (
                <div key={status} className="rounded-xl border border-line bg-surface p-3.5">
                  <code className="font-mono text-xs text-accent-bright">{status}</code>
                  <p className="mt-1 text-xs leading-relaxed text-fg-muted">{desc}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Event <code className="font-mono">message.ack</code> /{" "}
              <code className="font-mono">message.failed</code> membawa{" "}
              <code className="font-mono">messageId</code> dan{" "}
              <code className="font-mono">status</code>; cocokkan dengan{" "}
              <code className="font-mono">messageId</code> dari respons kirim. Baca{" "}
              <Link href="/docs/webhook" className={linkClass}>
                Webhook &amp; Event
              </Link>{" "}
              untuk urutan penanganannya.
            </p>
            <div className="mt-4">
              <Callout type="info" title="Tidak semua status datang berurutan">
                <p>
                  Jaringan bisa melewatkan <code className="font-mono">delivered</code> dan
                  langsung mengirim <code className="font-mono">read</code>. Simpan status
                  terakhir dengan perbandingan tingkat, jangan menimpa dengan status yang
                  lebih rendah.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Deliverability */}
        <section>
          <Reveal>
            <Anchor id="deliverability">Menjaga pesan tetap sampai</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              WhatsApp memantau pola kirim. Nomor baru yang langsung mengirim ratusan pesan
              tak diminta hampir pasti dibatasi. Perlakukan nomor seperti reputasi yang harus
              dibangun.
            </p>
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {[
                "Kumpulkan persetujuan eksplisit (opt-in) dan simpan buktinya, tidak hanya nomornya.",
                "Naikkan volume bertahap: puluhan pesan di hari pertama, bukan ribuan.",
                "Utamakan pesan yang diharapkan penerima (status pesanan, faktur, OTP).",
                "Personalisasi dengan data yang benar; placeholder kosong menurunkan kepercayaan.",
                "Hindari tautan pendek yang mencurigakan dan lampiran tak diminta.",
                "Hormati permintaan berhenti segera — masukkan ke opt-out, jangan tawar.",
                "Hentikan pengiriman massal begitu ada event session.restriction.",
                "Pantau rasio gagal/read harian; lonjakan gagal adalah sinyal awal masalah.",
              ].map((item) => (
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
          </Reveal>
        </section>

        {/* Operasi chat */}
        <section>
          <Reveal>
            <Anchor id="operasi-chat">Operasi chat, kontak, dan label</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Selain mengirim, API v1 juga mengelola percakapan: menandai dibaca, indikator
              mengetik, arsip, bisukan, sematkan, teruskan, sunting, sampai label dan blokir
              kontak. Operasi baca/tandai tidak menghitung kuota.
            </p>
            <div className="mt-4">
              <EndpointTable endpoints={chatOps} />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-fg-faint">
              Detail field per endpoint (termasuk <code className="font-mono">chatId</code>,{" "}
              <code className="font-mono">messageId</code>, dan{" "}
              <code className="font-mono">deviceId</code>) ada di{" "}
              <Link href="/docs/api" className={linkClass}>
                Referensi API
              </Link>
              .
            </p>
          </Reveal>
        </section>

        {/* Kesalahan umum */}
        <section>
          <Reveal>
            <Anchor id="kesalahan">Lima kesalahan yang paling mahal</Anchor>
            <div className="mt-4 space-y-3">
              {[
                ["Menganggap 200 berarti sudah dibaca", "200 hanya berarti diterima gateway. Status baca butuh webhook atau pengecekan riwayat."],
                ["Retry tanpa Idempotency-Key", "Satu timeout kecil bisa menjadi dua pesan yang benar-benar sampai ke pelanggan."],
                ["Broadcast ke daftar lama tanpa opt-out", "Penerima yang tidak mengenal nomor akan memblokir/melaporkan — reputasi nomor turun."],
                ["Mengandalkan urutan device", "Tanpa deviceId eksplisit, penambahan device baru bisa mengubah nomor pengirim tanpa disadari."],
                ["Mengirim media tanpa cek ukuran", "Base64 membengkak ±33%; file 12 MB bisa melewati batas dan gagal setelah upload panjang."],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-start gap-2 text-sm font-semibold text-fg">
                    <PaperPlaneTilt size={15} className="mt-0.5 shrink-0 text-amber-300" />
                    {title}
                  </p>
                  <p className="mt-1 pl-6 text-sm leading-relaxed text-fg-muted">{desc}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Lanjut */}
        <section>
          <Reveal>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href="/docs/webhook"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <Broadcast size={13} className="text-accent-bright" /> Lanjut
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Webhook: pesan masuk, status, dan event device
                </p>
              </Link>
              <Link
                href="/docs/api#kirim-pesan"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <ChatCircleText size={13} className="text-accent-bright" /> Referensi
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Skema field lengkap POST /v1/messages
                  <ArrowUpRight size={13} />
                </p>
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
