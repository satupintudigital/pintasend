import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowsClockwise,
  CheckCircle,
  WebhooksLogo,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Webhook & Event — PintaSend",
  description:
    "Panduan webhook PintaSend: daftar event, format payload, verifikasi signature HMAC, kebijakan retry, smart filters, dan praktik receiver yang aman.",
};

const events = [
  ["message.received", "Pesan masuk dari pelanggan: teks, media, atau lainnya.", "message.received"],
  ["message.sent", "Pesan keluar berhasil dikirim dari device.", "message.sent"],
  ["message.ack", "Status kirim berubah: sent, delivered, read.", "message.ack"],
  ["message.failed", "Pesan keluar gagal terkirim.", "message.failed"],
  ["message.edited", "Pesan (masuk atau keluar) disunting; data memuat isi terbaru.", "message.edited"],
  ["message.reaction", "Reaksi emoji ditambahkan atau dihapus pada sebuah pesan.", "message.reaction"],
  ["message.revoked", "Pesan ditarik / dihapus (unsend) oleh pengirim.", "message.revoked"],
  ["session.status", "Status device berubah: ready, disconnected, qr_ready, failed.", "session.status"],
  ["session.restriction", "Akun dibatasi WhatsApp (reachout_timelock, tos_block, proxy_block).", "session.restriction"],
  ["campaign.completed", "Dispatcher menyelesaikan campaign (tersedia untuk tenant dengan addon campaign).", "campaign.completed"],
];

export default function DocsWebhook() {
  return (
    <div>
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Panduan
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Webhook &amp; event
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Webhook adalah satu-satunya cara mengetahui apa yang terjadi setelah pesan keluar dari
        tanganmu: balasan pelanggan, status baca, sampai device yang terputus.
      </p>

      <div className="mt-12 space-y-14">
        {/* Konsep */}
        <section>
          <Reveal>
            <Anchor id="konsep">Cara kerjanya</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              PintaSend mengirim <strong>HTTP POST JSON</strong> ke satu URL milikmu setiap
              ada event yang kamu pilih. Setiap pengiriman ditandatangani HMAC-SHA256 dan
              dicoba ulang bila endpoint-mu tidak membalas sukses. Event disimpan dulu sebagai
              outbox, jadi gangguan singkat di sisi penerima tidak langsung menghilangkan
              data.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                ["01", "Event terjadi", "Pesan masuk, ack, atau perubahan status device."],
                ["02", "Antrean outbox", "Delivery dicatat dengan status pending, lalu dikirim."],
                ["03", "Endpoint-mu", "Verifikasi signature, balas 2xx, proses asinkron."],
              ].map(([num, title, desc]) => (
                <div key={num} className="rounded-xl border border-line bg-surface p-4">
                  <p className="font-mono text-[10px] text-fg-faint">{num}</p>
                  <p className="mt-1.5 text-sm font-semibold text-fg">{title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-muted">{desc}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Setup */}
        <section>
          <Reveal>
            <Anchor id="setup">Menyiapkan endpoint</Anchor>
            <ol className="mt-2 space-y-3 text-sm text-fg-muted">
              {[
                "Sediakan URL HTTPS publik yang bisa menerima POST. HTTP biasa atau URL lokal tidak akan bisa dijangkau.",
                "Buka Dashboard → Webhook, tempel URL, lalu pilih event yang ingin diterima.",
                "Salin webhook secret ke environment variable aplikasimu — secret dipakai memverifikasi tanda tangan.",
                "Kirim satu pesan uji ke nomor device, lalu balas. Endpoint harus menerima message.received.",
                "Catat log request (header x-pintasend-event, delivery-at, dan status respons) untuk audit.",
              ].map((item, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-accent/20 bg-surface-2 font-mono text-[10px] text-accent-bright">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ol>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Header yang dikirim PintaSend ke endpoint-mu
POST /webhooks/pintasend HTTP/1.1
Content-Type: application/json
x-pintasend-signature: sha256=2f9c8a1b…
x-pintasend-event: message.received
x-pintasend-delivery-at: 2026-08-17T09:12:44.512Z
User-Agent: PintaSend-Webhook/1.0`}
              />
            </div>
            <div className="mt-4">
              <Callout type="info" title="Satu URL per tenant">
                Konfigurasi webhook berlaku untuk seluruh tenant. Bila kamu butuh merutekan
                event ke beberapa sistem, lakukan fan-out di endpoint penerima — jangan
                membuat beberapa tenant hanya untuk itu.
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Event catalog */}
        <section>
          <Reveal>
            <Anchor id="event">Katalog event</Anchor>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {events.map(([name, desc, header], i) => (
                <div
                  key={name}
                  className={`grid gap-1.5 px-4 py-3 md:grid-cols-[190px_1fr] md:items-baseline md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-accent-bright">{name}</code>
                  <div>
                    <p className="text-sm leading-relaxed text-fg-muted">{desc}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-fg-faint">
                      header: {header}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Payload */}
        <section>
          <Reveal>
            <Anchor id="payload">Bentuk payload</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Semua event memakai envelope yang sama. Isi{" "}
              <code className="font-mono">data</code> menyesuaikan jenis event.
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
    "to": "6289876543210@c.us",
    "body": "Halo, pesanan saya sudah sampai?",
    "type": "text",
    "direction": "incoming",
    "timestamp": 1722000000
  }
}`}
              />
            </div>
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-surface">
              {[
                ["message.received / message.edited", "Objek pesan lengkap (pengirim, chatId, body, type, media)."],
                ["message.ack / message.failed", "messageId + status (sent, delivered, read, failed)."],
                ["session.status", "data.status berisi status device terbaru."],
                ["session.restriction", "data.restriction berisi kind + code + expiresAt (bila ada)."],
                ["message.reaction", "messageId target, emoji baru, dan pengirim reaksi."],
                ["campaign.completed", "Ringkasan campaign: total, terkirim, gagal, skipped."],
              ].map(([ev, shape], i) => (
                <div
                  key={ev}
                  className={`grid gap-1 px-4 py-2.5 md:grid-cols-[230px_1fr] md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-fg">{ev}</code>
                  <span className="text-sm leading-relaxed text-fg-muted">{shape}</span>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Callout type="warning" title="Perlakukan data sebagai payload gateway">
                <p>
                  Field di dalam <code className="font-mono">data</code> berasal dari mesin
                  WhatsApp dan bisa bertambah antar versi. Baca yang kamu butuhkan, jangan
                  menolak request hanya karena ada field tak dikenal.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Verifikasi */}
        <section>
          <Reveal>
            <Anchor id="signature">Verifikasi signature</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Signature dihitung atas <strong>raw body</strong> persis seperti yang dikirim.
              Gunakan perbandingan waktu-konstan, dan tolak request tanpa signature valid.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="js"
                code={`import crypto from "node:crypto";
import express from "express";

const app = express();

// Raw body WAJIB — jangan pakai express.json() untuk route ini.
app.post(
  "/webhooks/pintasend",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const secret = process.env.PINTSEND_WEBHOOK_SECRET;
    const sig = req.headers["x-pintasend-signature"] ?? "";
    const expected =
      "sha256=" + crypto.createHmac("sha256", secret).update(req.body).digest("hex");

    const a = Buffer.from(String(sig));
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: "bad signature" });
    }

    const event = JSON.parse(req.body.toString("utf8"));

    // Balas cepat; proses berat dilakukan setelah respons.
    res.status(200).json({ ok: true });

    if (event.event === "message.received") {
      handleIncoming(event); // enqueue ke job/queue
    }
    if (event.event === "message.ack") {
      updateDeliveryStatus(event.data.messageId, event.data.status);
    }
  }
);`}
              />
            </div>
            <h3 className="mt-6 text-sm font-semibold text-fg">Python (FastAPI)</h3>
            <div className="mt-2">
              <CodeBlock
                lang="python"
                code={`import hashlib, hmac, os
from fastapi import FastAPI, Request, HTTPException

app = FastAPI()

@app.post("/webhooks/pintasend")
async def webhook(request: Request):
    raw = await request.body()
    sig = request.headers.get("x-pintasend-signature", "")
    secret = os.environ["PINTSEND_WEBHOOK_SECRET"].encode()
    expected = "sha256=" + hmac.new(secret, raw, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=401, detail="bad signature")

    event = await request.json()
    if event["event"] == "message.received":
        # enqueue, jangan proses lama di sini
        pass

    return {"ok": True}`}
              />
            </div>
            <div className="mt-4">
              <Callout type="warning" title="Jangan stringify ulang body">
                <p>
                  <code className="font-mono">JSON.parse</code> lalu{" "}
                  <code className="font-mono">JSON.stringify</code> mengubah spasi dan urutan
                  key. Signature-nya pasti gagal. Simpan body mentah (Buffer/bytes) khusus
                  untuk verifikasi.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Retry */}
        <section>
          <Reveal>
            <Anchor id="retry">Timeout, retry, dan dead-letter</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Endpoint-mu punya waktu <strong>5 detik</strong> untuk membalas. Bila tidak,
              PintaSend mencoba ulang otomatis: sekitar +30 detik, lalu +5 menit (maksimal 3
              percobaan). Setelah itu delivery ditandai gagal dan berhenti dicoba.
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>Balas 2xx secepat mungkin, lalu proses di latar belakang.</li>
              <li>
                Jangan mengandalkan urutan event: <code className="font-mono">message.ack</code>{" "}
                bisa tiba sebelum kamu selesai menyimpan pesan keluar.
              </li>
              <li>
                Retry berarti event bisa diterima lebih dari sekali. Buat handler idempoten
                (dedupe berdasarkan <code className="font-mono">data.id</code> atau pasangan{" "}
                <code className="font-mono">messageId</code> + status).
              </li>
              <li>
                Kegagalan berulang biasanya karena endpoint 500, sertifikat TLS tidak valid,
                atau URL menolak POST dari luar.
              </li>
            </ul>
            <div className="mt-4">
              <Callout type="info" title="Riwayat pesan tetap sumber kebenaran">
                <p>
                  Kalau event hilang, data pesan masuk dan keluar masih ada di{" "}
                  <strong>Dashboard → Riwayat Pesan</strong> sesuai masa retensi. Untuk
                  rekonsiliasi, bandingkan riwayat dengan data di sistemmu sekali sehari.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Smart filters */}
        <section>
          <Reveal>
            <Anchor id="filter">Smart filters</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Kalau hanya sebagian pesan yang relevan (mis. pesan berisi kata kunci atau dari
              nomor tertentu), saring di dashboard agar endpoint tidak kebanjiran. Semua
              kondisi digabung dengan <strong>AND</strong>; filter kosong berarti semua event
              diteruskan.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {[
                ["sender", "ID pengirim (di grup: author, bukan JID grup)", "is / isNot"],
                ["recipient", "ID penerima (to)", "is / isNot"],
                ["body", "Isi pesan atau caption", "contains / equals"],
                ["type", "text, image, video, audio, document, sticker, …", "is / isNot"],
                ["isGroup", "Pesan dari grup", "is true/false"],
                ["fromMe", "Pesan dari nomormu sendiri", "is true/false"],
                ["hasMedia", "Membawa media", "is true/false"],
              ].map(([field, desc, ops], i) => (
                <div
                  key={field}
                  className={`grid gap-1 px-4 py-2.5 text-sm md:grid-cols-[110px_1fr_120px] md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-accent-bright">{field}</code>
                  <span className="text-fg-muted">{desc}</span>
                  <code className="font-mono text-[10px] text-fg-faint">{ops}</code>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-fg-faint">
              Event non-konten (<code className="font-mono">session.status</code>,{" "}
              <code className="font-mono">message.ack</code>,{" "}
              <code className="font-mono">message.failed</code>,{" "}
              <code className="font-mono">session.restriction</code>) selalu diteruskan agar
              status device tidak pernah tersembunyi.
            </p>
          </Reveal>
        </section>

        {/* Receiver best practices */}
        <section>
          <Reveal>
            <Anchor id="receiver">Praktik receiver yang tahan banting</Anchor>
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {[
                "Verifikasi signature sebelum menyentuh data.",
                "Simpan event mentah (id, event, timestamp, body) untuk audit dan replay.",
                "Dedupe berdasarkan id event/pesan; retry membuat duplikat normal terjadi.",
                "Balas 2xx lebih dulu, proses berat masuk antrean.",
                "Gunakan status terakhir dengan urutan tingkat (sent < delivered < read) agar read tidak tertimpa delivered.",
                "Perlakukan session.restriction sebagai alarm: kirim notifikasi ke tim, bukan sekadar log.",
                "Batasi ukuran body yang dibaca dan validasi skema sebelum menyimpan.",
                "Uji endpoint dari luar jaringan kantor — firewall sering memblokir POST masuk.",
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

        {/* Uji lokal */}
        <section>
          <Reveal>
            <Anchor id="uji">Menguji tanpa menunggu produksi</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Buka tunnel HTTPS ke mesin lokal, daftarkan URL tunnel di dashboard, lalu
              sengaja picu event kecil (kirim pesan ke nomor sendiri dan balas).
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Cloudflare Tunnel (tanpa membuka port)
cloudflared tunnel --url http://localhost:3000

# atau ngrok
ngrok http 3000

# Daftarkan https://<subdomain>/webhooks/pintasend di Dashboard → Webhook`}
              />
            </div>
            <p className="mt-3 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Saat menguji, pastikan kalkulasi signature memakai raw body. Banyak kegagalan
              lokal berasal dari framework yang sudah mem-parse JSON sebelum handler
              menverifikasi.
            </p>
          </Reveal>
        </section>

        {/* Lanjut */}
        <section>
          <Reveal>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href="/docs/bantuan#webhook"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <ArrowsClockwise size={13} className="text-accent-bright" /> Jika bermasalah
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Webhook tidak masuk atau signature selalu gagal
                </p>
              </Link>
              <Link
                href="/docs/integrations"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <WebhooksLogo size={13} className="text-accent-bright" /> Contoh lengkap
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Receiver webhook di panduan integrasi
                </p>
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
