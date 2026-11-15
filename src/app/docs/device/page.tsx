import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowsClockwise,
  CheckCircle,
  Plugs,
  ShieldWarning,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Device & Pairing — PintaSend",
  description:
    "Kelola device WhatsApp PintaSend: arti setiap status, cara pairing QR, routing antar-device, reconnect dan logout, pembatasan akun, serta pemantauan kesehatan device.",
};

const linkClass =
  "font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent";

const statuses = [
  ["qr_ready", "QR tersedia dan menunggu di-scan. Refresh QR bila kedaluwarsa.", "Scan dari HP dalam ±1 menit."],
  ["initializing", "Sesi baru dibuat, sedang menyiapkan koneksi WhatsApp (kadang dilaporkan sebagai created).", "Tunggu 5–20 detik; jangan buat device baru."],
  ["ready", "Sesi aktif dan siap dipakai kirim/terima pesan.", "Tidak ada tindakan. Ini satu-satunya status yang bisa memancarkan pesan."],
  ["disconnected", "Sesi terputus: HP offline, WhatsApp di-unlink, atau jaringan bermasalah.", "Buka device → sambungkan ulang / scan QR baru."],
  ["failed", "Sesi gagal dibuat atau gagal dipulihkan.", "Coba mulai ulang sesi; bila berulang, logout lalu pairing ulang."],
];

const restrictionKinds = [
  ["reachout_timelock", "WhatsApp membatasi siapa yang boleh dihubungi untuk sementara.", "Hentikan broadcast, balas hanya pelanggan yang menulis lebih dulu, tunggu masa berlaku berakhir."],
  ["tos_block", "Akun dianggap melanggar ketentuan WhatsApp.", "Hentikan pengiriman massal, tinjau materi & pola kirim, tunggu peninjauan."],
  ["proxy_block", "Koneksi melalui proxy/VPN ditolak.", "Matikan proxy/VPN di jalur keluar gateway, lalu sambungkan ulang device."],
];

export default function DocsDevices() {
  return (
    <div>
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Panduan
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Device &amp; pairing
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Device adalah sesi WhatsApp yang tertaut lewat scan QR. Semua pengiriman bergantung
        pada sehatnya sesi ini, jadi memahami status dan cara memulihkannya adalah bagian
        terpenting dari operasional harian.
      </p>

      <div className="mt-12 space-y-14">
        {/* Konsep */}
        <section>
          <Reveal>
            <Anchor id="apa-itu">Apa yang dimaksud device</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Device bukan nomor virtual dan bukan nomor baru dari PintaSend: ia adalah{" "}
              <strong>sesi perangkat tertaut</strong> pada nomor WhatsApp milikmu — sama
              seperti WhatsApp Web, hanya saja berjalan di server sehingga bisa dipakai
              aplikasi. Konsekuensinya:
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>HP pemilik nomor harus tetap menyala dan terhubung internet.</li>
              <li>Satu nomor sebaiknya hanya ditautkan ke satu device PintaSend.</li>
              <li>
                Semua pesan yang dikirim device tercatat di riwayat, dan balasan pelanggan
                masuk sebagai <code className="font-mono">message.received</code>.
              </li>
              <li>
                Logout dari HP (atau memilih &quot;keluarkan&quot; pada perangkat tertaut)
                langsung mematikan sesi dan menghentikan pengiriman.
              </li>
            </ul>
            <div className="mt-4">
              <Callout type="info" title="Satu tenant boleh punya banyak device">
                Batasnya mengikuti paket: Espresso 1, Latte 3, Mocha 10 device. Device
                berguna untuk memisahkan kanal per cabang, merek, atau jenis komunikasi.
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Status */}
        <section>
          <Reveal>
            <Anchor id="status">Arti setiap status</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Status yang tampil di dashboard adalah hasil rekonsiliasi dengan kondisi live
              mesin WhatsApp, bukan sekadar nilai tersimpan. Kalau status tampak tidak
              berubah padahal kamu baru scan, tunggu beberapa detik — gateway menyegarkan
              status saat ada event <code className="font-mono">session.status</code>.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {statuses.map(([name, meaning, action], i) => (
                <div
                  key={name}
                  className={`grid gap-2 px-4 py-3 sm:grid-cols-[130px_1fr_1fr] sm:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-accent-bright">{name}</code>
                  <span className="text-sm leading-relaxed text-fg-muted">{meaning}</span>
                  <span className="text-sm leading-relaxed text-fg-faint">{action}</span>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Callout type="warning" title="Status ready tidak berarti nomor sehat selamanya">
                <p>
                  WhatsApp bisa membatasi akun tanpa memutus sesi. Karena itu PintaSend juga
                  mencatat <em>restriction</em> terpisah dari status (lihat bagian{" "}
                  <a href="#restriction" className={linkClass}>
                    pembatasan akun
                  </a>
                  ).
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Pairing */}
        <section>
          <Reveal>
            <Anchor id="pairing">Melakukan pairing</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Ada dua jalur masuk, keduanya berakhir di pemindaian QR yang sama.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  Langsung di dashboard
                </p>
                <ol className="mt-3 space-y-2 text-sm text-fg-muted">
                  <li>1. Buka Dashboard → Device → Tambah.</li>
                  <li>2. Beri label yang dikenali tim (mis. Toko Utama).</li>
                  <li>3. Di HP: WhatsApp → Pengaturan → Perangkat tertaut → Tautkan perangkat.</li>
                  <li>4. Scan QR, tunggu status berubah ke ready.</li>
                </ol>
              </div>
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  Lewat integrasi /connect
                </p>
                <ol className="mt-3 space-y-2 text-sm text-fg-muted">
                  <li>1. Produk pemanggil mengirim pengguna dengan token SSO.</li>
                  <li>2. PintaSend memverifikasi token dan membuat/menemukan tenant.</li>
                  <li>3. Pengguna melihat QR dan menautkan nomornya.</li>
                  <li>4. Saat ready, kredensial dikirim balik ke produk pemanggil.</li>
                </ol>
                <p className="mt-3 text-xs leading-relaxed text-fg-faint">
                  Detail alurnya di{" "}
                  <Link href="/docs/integrations" className={linkClass}>
                    Panduan Integrasi
                  </Link>
                  .
                </p>
              </div>
            </div>
            <h3 className="mt-6 text-sm font-semibold text-fg">Bila QR tidak muncul atau gagal</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>Muat ulang halaman device; QR yang sama bisa dipakai sampai kedaluwarsa.</li>
              <li>
                Pastikan jam di HP benar — selisih waktu yang besar membuat QR ditolak
                WhatsApp.
              </li>
              <li>
                Keluarkan sesi lama di HP pada daftar perangkat tertaut agar tidak bentrok
                dengan sesi baru.
              </li>
              <li>
                Bila status macet di <code className="font-mono">initializing</code> lebih
                dari satu menit, mulai ulang sesi lalu pairing ulang.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Routing */}
        <section>
          <Reveal>
            <Anchor id="routing">Device mana yang dipakai saat kirim</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Bila request tidak menyebut device, gateway memilih device berstatus{" "}
              <code className="font-mono">ready</code> pertama pada tenant. Bila tidak ada
              satu pun yang siap, request ditolak dengan{" "}
              <code className="font-mono">409</code> dan pesan{" "}
              <em>&quot;Belum ada device yang tersambung (status ready)&quot;</em>.
            </p>
            <div className="mt-4">
              <CodeBlock
                lang="json"
                code={`{
  "to": "6281234567890",
  "text": "Halo dari cabang Bandung",
  "deviceId": "01j5c4b3a-…"
}`}
              />
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Kirim <code className="font-mono">deviceId</code> eksplisit bila pesan harus
                keluar dari nomor tertentu (faktur cabang, nomor CS, dsb.).
              </li>
              <li>
                <code className="font-mono">deviceId</code> yang tidak dimiliki tenant
                menghasilkan 404 — isolasi tenant berlaku ketat.
              </li>
              <li>
                Untuk membaca riwayat dan grup, device yang dipilih juga menentukan data
                yang terlihat.
              </li>
            </ul>
            <div className="mt-4">
              <Callout type="info" title="Pola aman untuk multi-cabang">
                Simpan pemetaan cabang → deviceId di sistemmu, bukan mengandalkan urutan
                device. Dengan begitu penambahan device baru tidak mengubah nomor pengirim
                secara tak terduga.
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Reconnect & logout */}
        <section>
          <Reveal>
            <Anchor id="reconnect">Reconnect, mulai ulang, dan logout</Anchor>
            <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-fg-muted">
              Tiga tindakan berbeda dengan konsekuensi berbeda — pilih yang paling ringan
              lebih dulu.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {[
                [
                  "Sambungkan ulang",
                  "Memulihkan koneksi sesi yang masih tersimpan (mis. setelah HP offline sebentar).",
                  "Data sesi tetap ada. Tidak perlu scan ulang.",
                ],
                [
                  "Mulai ulang sesi",
                  "Membangun kembali sesi dari kredensial yang tersimpan setelah status failed.",
                  "Bila kredensial masih valid, device kembali ready tanpa scan.",
                ],
                [
                  "Logout",
                  "Memutus tautan perangkat dari nomor WhatsApp.",
                  "Sesi dihapus; pairing berikutnya wajib scan QR baru.",
                ],
              ].map(([title, desc, effect], i) => (
                <div
                  key={title}
                  className={`px-4 py-3 ${i > 0 ? "border-t border-line-soft" : ""}`}
                >
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <p className="text-sm font-semibold text-fg">{title}</p>
                    <p className="text-xs text-fg-faint">{effect}</p>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-fg-muted">{desc}</p>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Callout type="warning" title="Logout tidak menghapus riwayat">
                <p>
                  Riwayat pesan, kontak, dan label tetap tersimpan sesuai kebijakan retensi
                  (default 30 hari). Yang hilang hanyalah sesi WhatsApp pada nomor tersebut.
                </p>
              </Callout>
            </div>
            <p className="mt-4 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Untuk pemantauan otomatis, gunakan{" "}
              <code className="font-mono">GET /v1/devices/status</code>: endpoint ini
              merekonsiliasi status live dan mengembalikan device terbaru.
            </p>
            <div className="mt-3">
              <CodeBlock
                lang="bash"
                code={`curl -s -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://pintasend.satupintudigital.co.id/v1/devices/status

# {
#   "connected": true,
#   "status": "ready",
#   "phone": "6281234567890",
#   "deviceId": "01j5…",
#   "label": "Toko Utama"
# }`}
              />
            </div>
          </Reveal>
        </section>

        {/* Restriction */}
        <section>
          <Reveal>
            <Anchor id="restriction">Pembatasan akun (restriction)</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              WhatsApp bisa memberi batasan pada akun tanpa memutus sesi. PintaSend menerima
              event <code className="font-mono">session.restriction</code> dan menyimpannya
              pada device, sehingga masalah ini terlihat di dashboard, bukan hanya terasa
              lewat pesan yang tidak sampai.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {restrictionKinds.map(([kind, meaning, action], i) => (
                <div
                  key={kind}
                  className={`grid gap-2 px-4 py-3 sm:grid-cols-[150px_1fr_1fr] sm:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-xs text-amber-300">{kind}</code>
                  <span className="text-sm leading-relaxed text-fg-muted">{meaning}</span>
                  <span className="text-sm leading-relaxed text-fg-faint">{action}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
              <ShieldWarning size={18} weight="fill" className="mt-0.5 shrink-0 text-amber-300" />
              <p className="text-sm leading-relaxed text-fg-muted">
                Saat restriction aktif, jangan menambah volume kirim untuk &quot;mengejar
                target&quot;. Itu memperpanjang pembatasan. Turunkan volume, kirim hanya ke
                kontak yang menunggu balasan, dan catat tanggal mulai restriction agar bisa
                dievaluasi.
              </p>
            </div>
          </Reveal>
        </section>

        {/* Channels */}
        <section>
          <Reveal>
            <Anchor id="channels">Channel WhatsApp (opsional)</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Device yang sudah ready juga bisa mengelola{" "}
              <strong>Channel WhatsApp</strong> (siaran satu arah) dari{" "}
              <strong>Dashboard → Channels</strong>: melihat daftar channel dan membuat
              channel baru. Fitur ini bergantung pada dukungan mesin WhatsApp, jadi sebagian
              device bisa menerima respons{" "}
              <code className="font-mono">501 Fitur channels belum tersedia untuk device ini</code>
              . Bila itu terjadi, gunakan device lain atau kelola channel langsung dari HP.
            </p>
          </Reveal>
        </section>

        {/* Best practices */}
        <section>
          <Reveal>
            <Anchor id="praktik">Praktik operasional yang terbukti</Anchor>
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {[
                "Gunakan nomor khusus bisnis, bukan nomor pribadi yang sering dipakai chat manual.",
                "Matikan optimasi baterai untuk WhatsApp di HP agar sesi tidak diputus saat layar mati.",
                "Tetapkan satu device per kanal (CS, notifikasi transaksi, cabang) agar pesan tidak tercampur.",
                "Pantau GET /v1/devices/status tiap beberapa menit dan buat alert saat connected=false.",
                "Beri label device sesuai fungsi, bukan nomor — label muncul di riwayat dan memudahkan audit.",
                "Jangan logout device produksi untuk pengujian; pakai device terpisah untuk eksperimen.",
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

        {/* Navigasi lanjut */}
        <section>
          <Reveal>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href="/docs/pesan"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <Plugs size={13} className="text-accent-bright" /> Lanjut
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Mengirim pesan: teks, media, template, broadcast
                </p>
              </Link>
              <Link
                href="/docs/bantuan#device"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <ArrowsClockwise size={13} className="text-accent-bright" /> Jika bermasalah
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Troubleshooting device: 409, QR berulang, sesi putus
                </p>
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
