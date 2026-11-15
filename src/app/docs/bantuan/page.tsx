import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Bug,
  CheckCircle,
  DeviceMobile,
  Gauge,
  Lifebuoy,
  PaperPlaneTilt,
  Question,
  WarningCircle,
  WebhooksLogo,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";

export const metadata: Metadata = {
  title: "Troubleshooting & FAQ — PintaSend",
  description:
    "Panduan memecahkan masalah PintaSend: arti kode status, device terputus, pesan tidak sampai, webhook gagal, kuota habis, matriks batasan, FAQ, dan glosarium.",
};

const linkClass =
  "font-medium text-accent-bright underline decoration-accent/30 underline-offset-2 transition-colors hover:decoration-accent";

const statusCodes = [
  ["400", "Body bukan JSON valid atau field wajib tidak lengkap/formatnya salah.", "Cek Content-Type: application/json dan nama field (peka huruf besar-kecil)."],
  ["401", "API key kosong, salah, atau sudah dicabut.", "Pastikan header Authorization: Bearer <key> tanpa spasi tambahan; buat key baru bila ragu."],
  ["404", "Path salah, atau deviceId/chatId bukan milik tenant ini.", "Cek URL dan pastikan deviceId berasal dari tenant yang sama dengan API key."],
  ["409", "Tidak ada device berstatus ready untuk tenant.", "Sambungkan ulang device (lihat bagian device), lalu kirim lagi."],
  ["429", "Rate limit (60 request/menit/API key) atau kuota bulanan/saldo habis.", "Baca Retry-After dan isi pesan error; jangan retry membabi buta."],
  ["500", "Kesalahan internal saat memproses request.", "Retry sekali dengan Idempotency-Key. Bila berulang, laporkan dengan x-request-id."],
  ["502", "Gagal berkomunikasi dengan mesin WhatsApp / OpenWA.", "Periksa status device dan coba lagi beberapa saat; bukan masalah payload."],
];

const limits: [string, string, string][] = [
  ["Teks pesan", "4.096 karakter", "Lebih dari ini ditolak 400"],
  ["Caption media", "1.024 karakter", "Berlaku untuk text pada pengiriman media"],
  ["Nama file", "255 karakter", "mediaUrl maupun multipart"],
  ["Media base64", "±15 MB", "Base64 membengkak ±33% dari ukuran file asli"],
  ["Upload multipart", "25 MB", "Disimpan ke R2 dan tercatat di riwayat"],
  ["Batch send-bulk", "1–100 item", "Lebih dari 100 pecah ke beberapa batch"],
  ["delayBetweenMessages", "1.000–60.000 ms", "Default 3.000 ms"],
  ["Mentions per pesan", "50 nomor", "Nomor harus ada di teks sebagai @<nomor>"],
  ["Poll", "2–12 pilihan", "Nama poll ≤255, tiap pilihan ≤100 karakter"],
  ["Kartu kontak", "Nama ≤255, nomor ≤30", "contactName & contactNumber wajib"],
  ["Lokasi", "Deskripsi ≤1.024", "Lintang −90…90, bujur −180…180"],
  ["Rate limit", "60 request/menit/API key", "Header Retry-After menunjukkan sisa detik"],
  ["Daftar grup", "limit 1–1.000", "Default 1.000, offset ≥0"],
  ["Riwayat chat", "limit 1–100", "Default 50"],
  ["Tandai dibaca", "100 messageIds", "Tanpa messageIds: hanya pesan terbaru"],
  ["Idempotency-Key", "8–128 karakter", "Huruf, angka, . _ - · disimpan 24 jam"],
  ["Webhook", "timeout 5 dtk · 3 percobaan", "Jeda ±30 dtk lalu ±5 mnt"],
  ["Retensi data", "30 hari (default)", "Perpanjangan lewat /v1/retention-requests"],
];

const faq = [
  [
    "Apakah saya perlu WhatsApp Business API resmi dari Meta?",
    "Tidak. PintaSend memakai sesi WhatsApp biasa lewat scan QR, sehingga bisa dipakai tanpa pengajuan template ke Meta. Konsekuensinya, Anda bertanggung jawab menjaga pola kirim agar tidak dibatasi WhatsApp.",
  ],
  [
    "Bolehkah memakai nomor pribadi?",
    "Secara teknis bisa, tapi tidak disarankan. Nomor pribadi sering dipakai chat manual, dan logout dari HP akan langsung mematikan sesi PintaSend. Gunakan nomor khusus bisnis agar operasional stabil.",
  ],
  [
    "Bisakah menerima pesan pelanggan?",
    "Ya. Pesan masuk tersimpan di Dashboard → Riwayat Pesan dan dikirim sebagai event message.received ke webhook Anda (bila diaktifkan).",
  ],
  [
    "Bisakah mengirim ke grup WhatsApp?",
    "Ya, gunakan JID grup (berakhiran @g.us) pada field to. Mention dan reply didukung. Pastikan device memang anggota grup tersebut.",
  ],
  [
    "Kenapa pesan sukses (200) tapi tidak diterima?",
    "PintaSend meneruskan pesan ke WhatsApp; penerimaan akhir ditentukan WhatsApp. Penyebab umum: nomor tidak terdaftar, penerima memblokir nomor, atau format nomor salah. Validasi dengan GET /v1/contacts/check/:number.",
  ],
  [
    "Apakah pesan bisa terkirim dua kali?",
    "Hanya bila klien melakukan retry tanpa Idempotency-Key. Dengan key yang sama, request ulang mengembalikan respons asli tanpa mengirim pesan baru.",
  ],
  [
    "Bagaimana menghilangkan footnote \"via PintaSend\"?",
    "Aktifkan addon Hapus Watermark lewat POST /v1/addons/remove-watermark atau minta admin platform. Respons sukses saat addon aktif tidak menyertakan field watermark.",
  ],
  [
    "Berapa lama data pesan disimpan?",
    "Default 30 hari. Anda bisa mengajukan perpanjangan retensi; permintaan tersebut menunggu persetujuan platform.",
  ],
  [
    "Apakah ada SDK resmi?",
    "Belum. API-nya REST + JSON biasa, jadi cukup memakai fetch/requests/curl. Contoh untuk Node.js, Python, PHP, dan cURL tersedia di panduan integrasi.",
  ],
];

const glossary = [
  ["Tenant", "Ruang kerja bisnis Anda. Semua data (device, pesan, kontak, kuota) terisolasi per tenant."],
  ["Device", "Sesi WhatsApp yang tertaut lewat scan QR. Sumber semua pengiriman."],
  ["API key", "Kredensial Bearer untuk /v1/*. Ditampilkan sekali saat dibuat dan bisa dicabut."],
  ["JID", "ID WhatsApp, mis. 62812…@c.us untuk perorangan atau …@g.us untuk grup."],
  ["Ack", "Laporan status pengiriman dari WhatsApp: sent, delivered, read, failed."],
  ["Idempotency-Key", "Header untuk mencegah pesan ganda saat retry; respons pertama diputar ulang."],
  ["Watermark", "Footnote iklan \"via PintaSend\" di akhir pesan keluar; bisa dihapus dengan addon."],
  ["Batch", "Sekumpulan pesan dalam send-bulk, dilacak dengan batchId."],
  ["Campaign", "Blast bertahap berbasis audiens kontak dengan opt-out dan penjadwalan."],
  ["Outbox", "Antrean pengiriman webhook di sisi PintaSend sebelum event sampai ke endpoint Anda."],
  ["Restriction", "Pembatasan akun oleh WhatsApp (mis. reachout_timelock) yang dicatat pada device."],
  ["Opt-out", "Status kontak yang meminta berhenti; campaign melewati kontak ini."],
  ["Retensi", "Masa simpan pesan/log; default 30 hari."],
  ["Rate limit", "Batas laju request (60/menit/API key), terpisah dari kuota pesan."],
];

export default function DocsHelp() {
  return (
    <div>
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Bantuan
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Troubleshooting &amp; FAQ
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Mulai dari kode status yang Anda terima. Sebagian besar masalah PintaSend jatuh ke
        empat kelompok: kredensial, device, kuota, dan webhook — masing-masing punya
        perbaikan yang jelas.
      </p>

      <div className="bk-enter-blur mt-7 flex flex-wrap gap-2" style={{ animationDelay: "160ms" }}>
        {[
          ["#error", "Kode status"],
          ["#device", "Device"],
          ["#pengiriman", "Pesan"],
          ["#webhook", "Webhook"],
          ["#kuota", "Kuota"],
          ["#batasan", "Batasan"],
          ["#faq", "FAQ"],
          ["#glosarium", "Glosarium"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-full border border-line bg-surface-2/40 px-3 py-1.5 font-mono text-xs text-fg-muted transition-colors hover:border-accent/40 hover:text-fg"
          >
            {label}
          </a>
        ))}
      </div>

      <div className="mt-12 space-y-14">
        {/* Kode status */}
        <section>
          <Reveal>
            <Anchor id="error">Kode status → arti → tindakan</Anchor>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {statusCodes.map(([code, meaning, action], i) => (
                <div
                  key={code}
                  className={`grid gap-1.5 px-4 py-3 md:grid-cols-[70px_1fr_1fr] md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <code className="font-mono text-sm text-accent-bright">{code}</code>
                  <span className="text-sm leading-relaxed text-fg-muted">{meaning}</span>
                  <span className="text-sm leading-relaxed text-fg-faint">{action}</span>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <Callout type="info" title="Selalu simpan x-request-id">
                <p>
                  Setiap respons API memuat header <code className="font-mono">x-request-id</code>.
                  Sertakan ID itu saat melapor — log internal bisa ditelusuri persis sampai
                  request Anda.
                </p>
              </Callout>
            </div>
            <h3 className="mt-6 text-sm font-semibold text-fg">Contoh error yang sering muncul</h3>
            <div className="mt-3">
              <CodeBlock
                lang="json"
                code={`// 401 — key salah / dicabut
{ "error": "API key tidak valid atau telah dicabut" }

// 409 — belum ada device ready
{ "error": "Belum ada device yang tersambung (status ready)" }

// 429 — rate limit
{ "error": "Terlalu banyak permintaan. Coba lagi dalam 12 detik." }

// 400 — payload tidak sesuai
{ "error": "Body harus berupa JSON" }`}
              />
            </div>
          </Reveal>
        </section>

        {/* Device */}
        <section>
          <Reveal>
            <Anchor id="device">Masalah device &amp; pairing</Anchor>
            <div className="mt-4 space-y-3">
              {[
                {
                  symptom: "QR terus berubah / ditolak WhatsApp",
                  cause: "QR kedaluwarsa atau jam HP tidak sinkron.",
                  fix: "Muat ulang QR di dashboard, aktifkan waktu otomatis di HP, lalu scan dalam satu menit.",
                },
                {
                  symptom: "Status macet di initializing",
                  cause: "Koneksi ke mesin WhatsApp belum selesai atau sesi lama masih tertaut.",
                  fix: "Tunggu 20 detik; bila tetap, mulai ulang sesi lalu pairing ulang. Keluarkan perangkat lama dari daftar di HP.",
                },
                {
                  symptom: "Device tiba-tiba disconnected",
                  cause: "HP offline, WhatsApp di-unlink dari HP, atau optimasi baterai mematikan aplikasi.",
                  fix: "Nyalakan HP & internet, matikan optimasi baterai untuk WhatsApp, lalu sambungkan ulang device dan pastikan status ready.",
                },
                {
                  symptom: "API mengembalikan 409 padahal device terlihat hijau",
                  cause: "Status dashboard belum tersegarkan setelah putus.",
                  fix: "Panggil GET /v1/devices/status untuk rekonsiliasi; bila connected=false, reconnect device.",
                },
                {
                  symptom: "Pesan keluar dari nomor yang salah",
                  cause: "Tidak ada deviceId sehingga gateway memilih device ready pertama.",
                  fix: "Kirim deviceId eksplisit dan simpan pemetaan kanal → device di aplikasi Anda.",
                },
              ].map((item) => (
                <div key={item.symptom} className="rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-start gap-2 text-sm font-semibold text-fg">
                    <WarningCircle size={15} className="mt-0.5 shrink-0 text-amber-300" />
                    {item.symptom}
                  </p>
                  <p className="mt-2 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Penyebab: </span>
                    {item.cause}
                  </p>
                  <p className="mt-1 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Perbaikan: </span>
                    {item.fix}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-fg-faint">
              Latar belakang status dan tindakan pemulihan:{" "}
              <Link href="/docs/device" className={linkClass}>
                Device &amp; Pairing
              </Link>
              .
            </p>
          </Reveal>
        </section>

        {/* Pengiriman */}
        <section>
          <Reveal>
            <Anchor id="pengiriman">Pesan tidak sampai, ganda, atau media gagal</Anchor>
            <div className="mt-4 space-y-3">
              {[
                {
                  symptom: "200 OK, tapi pesan tidak diterima",
                  cause: "Nomor tidak terdaftar di WhatsApp, penerima memblokir nomor, atau penerima baru mengganti nomor.",
                  fix: "Validasi dengan GET /v1/contacts/check/:number. Bila exists=false, jangan kirim ke nomor itu.",
                },
                {
                  symptom: "Status stuck di sent",
                  cause: "HP penerima offline cukup lama, atau notifikasi tertahan.",
                  fix: "Tidak semua device penerima mengirim ack delivered. Cek ulang beberapa jam kemudian; jangan resend otomatis tanpa Idempotency-Key baru.",
                },
                {
                  symptom: "Pesan terkirim dua kali",
                  cause: "Retry dari klien setelah timeout tanpa Idempotency-Key.",
                  fix: "Tambahkan header Idempotency-Key unik per operasi. Untuk yang sudah terjadi, sampaikan permintaan maaf dan hentikan retry otomatis sementara.",
                },
                {
                  symptom: "Kirim media gagal / 502",
                  cause: "URL media tidak publik, file terlalu besar, atau mimetype tidak sesuai.",
                  fix: "Cek ukuran (base64 ±15 MB, multipart 25 MB), pastikan URL dapat diakses dari internet, dan gunakan multipart untuk file besar.",
                },
                {
                  symptom: "Caption terpotong",
                  cause: "Caption media dibatasi 1.024 karakter.",
                  fix: "Persingkat caption; kirim detail sebagai teks terpisah bila perlu.",
                },
                {
                  symptom: "Footnote iklan muncul padahal sudah beli addon",
                  cause: "Addon belum aktif atau aktif pada tenant lain.",
                  fix: "Cek GET /v1/addons/remove-watermark — aktifkan bila active=false, lalu kirim ulang (pesan baru).",
                },
              ].map((item) => (
                <div key={item.symptom} className="rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-start gap-2 text-sm font-semibold text-fg">
                    <PaperPlaneTilt size={15} className="mt-0.5 shrink-0 text-accent-bright" />
                    {item.symptom}
                  </p>
                  <p className="mt-2 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Penyebab: </span>
                    {item.cause}
                  </p>
                  <p className="mt-1 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Perbaikan: </span>
                    {item.fix}
                  </p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Webhook */}
        <section>
          <Reveal>
            <Anchor id="webhook">Webhook tidak masuk atau signature gagal</Anchor>
            <div className="mt-4 space-y-3">
              {[
                {
                  symptom: "Tidak ada request sama sekali",
                  cause: "URL belum disimpan, event tidak dipilih, atau URL tidak bisa dijangkau dari internet.",
                  fix: "Simpan ulang konfigurasi di Dashboard → Webhook, uji URL dari luar jaringan (tunnel), dan pastikan HTTPS valid.",
                },
                {
                  symptom: "Signature selalu tidak cocok",
                  cause: "Verifikasi memakai JSON yang sudah di-parse/di-stringify ulang, atau secret berbeda.",
                  fix: "Hitung HMAC-SHA256 atas raw body (Buffer/bytes) dengan secret dari dashboard, bandingkan sebagai sha256=<hex>.",
                },
                {
                  symptom: "Event diterima dua kali",
                  cause: "Retry karena endpoint tidak membalas 2xx dalam 5 detik.",
                  fix: "Balas 2xx lebih dulu, proses berat di antrean, dan dedupe berdasarkan data.id / messageId.",
                },
                {
                  symptom: "Event berhenti setelah beberapa kali gagal",
                  cause: "Percobaan habis (maksimal 3) karena endpoint terus error.",
                  fix: "Perbaiki endpoint, lalu rekonsiliasi data dari riwayat pesan. Pastikan handler tidak melempar error untuk event yang tidak dikenal.",
                },
                {
                  symptom: "message.received hilang untuk sebagian chat",
                  cause: "Smart filter terlalu ketat (semua kondisi digabung AND).",
                  fix: "Longgarkan filter atau kosongkan; event status device selalu diteruskan dan bisa dipakai sebagai pembanding.",
                },
              ].map((item) => (
                <div key={item.symptom} className="rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-start gap-2 text-sm font-semibold text-fg">
                    <WebhooksLogo size={15} className="mt-0.5 shrink-0 text-accent-bright" />
                    {item.symptom}
                  </p>
                  <p className="mt-2 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Penyebab: </span>
                    {item.cause}
                  </p>
                  <p className="mt-1 pl-6 text-sm leading-relaxed text-fg-muted">
                    <span className="font-medium text-fg-faint">Perbaikan: </span>
                    {item.fix}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-fg-faint">
              Detail event, retry, dan contoh verifikasi:{" "}
              <Link href="/docs/webhook" className={linkClass}>
                Webhook &amp; Event
              </Link>
              .
            </p>
          </Reveal>
        </section>

        {/* Kuota */}
        <section>
          <Reveal>
            <Anchor id="kuota">429: rate limit atau kuota habis?</Anchor>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                  <Gauge size={15} className="text-accent-bright" /> Rate limit
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Terjadi saat request lebih dari 60/menit per API key. Ciri: muncul tiba-tiba
                  saat burst, dan pulih setelah menunggu.
                </p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  Solusi: hormati header <code className="font-mono">Retry-After</code>, antrekan
                  pengiriman, atau turunkan konkurensi. Bila butuh laju lebih tinggi untuk
                  broadcast, pakai send-bulk/campaign yang mengatur jeda sendiri.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                  <WarningCircle size={15} className="text-amber-300" /> Kuota habis
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Terjadi saat pemakaian bulanan mencapai batas paket, atau saldo Espresso
                  habis. Ciri: pesan error menyebut kuota/saldo, dan tidak pulih walau menunggu.
                </p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  Solusi: cek Dashboard → Langganan, lalu top-up atau upgrade. Campaign yang
                  terhenti menandai penerima sisa sebagai{" "}
                  <code className="font-mono">skipped</code> dan bisa dijalankan lagi.
                </p>
              </div>
            </div>
          </Reveal>
        </section>

        {/* Batasan */}
        <section>
          <Reveal>
            <Anchor id="batasan">Matriks batasan</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Satu tabel untuk semua angka yang biasanya baru dicari saat error terjadi.
            </p>
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-xs uppercase tracking-wider text-fg-faint">
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-4 py-2.5">Batas</th>
                    <th className="px-4 py-2.5">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {limits.map(([item, limit, note]) => (
                    <tr key={item} className="border-b border-line-soft/60 last:border-0">
                      <td className="px-4 py-2.5 text-fg-muted">{item}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-fg">
                        {limit}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-fg-faint">{note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>
        </section>

        {/* FAQ */}
        <section>
          <Reveal>
            <Anchor id="faq">Pertanyaan yang sering diajukan</Anchor>
            <div className="mt-4 space-y-3">
              {faq.map(([q, a]) => (
                <details
                  key={q}
                  className="group rounded-xl border border-line bg-surface p-4 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-fg">
                    <span className="flex items-start gap-2">
                      <Question size={15} className="mt-0.5 shrink-0 text-accent-bright" />
                      {q}
                    </span>
                    <span className="font-mono text-xs text-fg-faint transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 pl-6 text-sm leading-relaxed text-fg-muted">{a}</p>
                </details>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Glosarium */}
        <section>
          <Reveal>
            <Anchor id="glosarium">Glosarium</Anchor>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {glossary.map(([term, def]) => (
                <div key={term} className="rounded-xl border border-line bg-surface p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                    <BookOpen size={14} className="text-accent-bright" />
                    {term}
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{def}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Bantuan */}
        <section>
          <Reveal>
            <Anchor id="support">Masih tersendat? Kirim informasi ini</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Laporan yang lengkap memangkas waktu penyelesaian. Sertakan tujuh hal berikut
              agar tim bisa menelusuri log tanpa bertanya balik.
            </p>
            <ul className="mt-4 grid gap-3 md:grid-cols-2">
              {[
                "Nilai header x-request-id dari respons yang gagal.",
                "Waktu kejadian (tanggal + jam WIB) dan zona waktunya.",
                "Endpoint dan method yang dipanggil (mis. POST /v1/messages).",
                "deviceId dan label device yang dipakai.",
                "messageId atau batchId bila terkait pengiriman tertentu.",
                "Status device saat kejadian (ready / disconnected / restriction).",
                "Langkah reproduksi singkat dan respons mentah (sensor API key).",
              ].map((item) => (
                <li
                  key={item}
                  className="flex gap-3 rounded-xl border border-line bg-surface p-4 text-sm leading-relaxed text-fg-muted"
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
            <div className="mt-5 rounded-2xl border border-accent/20 bg-accent/5 p-5">
              <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-accent-bright">
                <Lifebuoy size={13} /> Cek mandiri dulu
              </p>
              <h2 className="mt-2 font-display text-lg font-semibold tracking-tight">
                Dua pemeriksaan yang menjawab separuh kasus
              </h2>
              <div className="mt-3">
                <CodeBlock
                  lang="bash"
                  code={`# 1. Apakah layanan dan device sehat?
curl -s https://pintasend.satupintudigital.co.id/api/health
curl -s -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://pintasend.satupintudigital.co.id/v1/devices/status

# 2. Apakah nomor tujuan benar-benar ada di WhatsApp?
curl -s -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://pintasend.satupintudigital.co.id/v1/contacts/check/6281234567890`}
                />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">
                Bila keduanya sehat, masalahnya hampir pasti ada di payload, kuota, atau
                endpoint webhook — bukan pada nomor atau gateway.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/docs/memulai"
                className="inline-flex items-center gap-2 rounded-full border border-line bg-ink-2/60 px-4 py-2 text-sm font-medium text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
              >
                <Bug size={14} /> Ulangi dari panduan memulai
              </Link>
              <Link
                href="/docs/api#kode-status"
                className="inline-flex items-center gap-2 rounded-full border border-line bg-ink-2/60 px-4 py-2 text-sm font-medium text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
              >
                Daftar kode status lengkap
                <ArrowUpRight size={14} />
              </Link>
              <Link
                href="/docs/device"
                className="inline-flex items-center gap-2 rounded-full border border-line bg-ink-2/60 px-4 py-2 text-sm font-medium text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
              >
                <DeviceMobile size={14} /> Kelola device
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
