import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  BellRinging,
  CheckCircle,
  Eye,
  Key,
  Receipt,
  ShieldWarning,
  Tag,
  UsersThree,
} from "@phosphor-icons/react/ssr";
import { Callout } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";
import {
  WaBubble,
  WaChatPreview,
  WaCrmBadgeStrip,
  WaFootnote,
  WaLink,
  WaPdfCard,
} from "@/components/docs/UseCasePreview";

export const metadata: Metadata = {
  title: "Use Case & Contoh Pesan — PintaSend",
  description:
    "Lihat langsung contoh tampilan pesan WhatsApp yang diterima pelanggan lewat PintaSend: peringatan & broadcast reset password, invoice PDF, OTP login, pengingat tagihan, alert grup IT, dan segmentasi lead CRM.",
};

const quickJump = [
  { href: "#reset-password", label: "Reset Password", icon: ShieldWarning },
  { href: "#order-invoice", label: "Invoice PDF", icon: Receipt },
  { href: "#otp-login", label: "OTP Login", icon: Key },
  { href: "#reminder-tagihan", label: "Tagihan", icon: BellRinging },
  { href: "#alert-grup", label: "Grup IT", icon: UsersThree },
  { href: "#segmentasi-lead", label: "Lead CRM", icon: Tag },
] as const;

function DevLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-medium text-fg-faint transition-colors hover:text-accent-bright"
    >
      {label}
      <ArrowUpRight size={13} />
    </a>
  );
}

function OutcomeList({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-2.5 text-sm leading-relaxed text-fg-muted">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5">
          <CheckCircle
            size={16}
            weight="fill"
            className="mt-0.5 shrink-0 text-accent-bright"
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function DocsUseCases() {
  return (
    <div>
      {/* Header halaman — tanpa eyebrow/kicker */}
      <h1 className="bk-enter-blur max-w-[18ch] font-display text-4xl font-semibold leading-[1.06] tracking-tight text-fg md:text-5xl">
        Contoh penggunaan nyata di bisnis
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] text-base leading-relaxed text-fg-muted"
        style={{ animationDelay: "60ms" }}
      >
        Begini tampilan pesan WhatsApp yang benar-benar diterima pelanggan dan timmu saat
        PintaSend terhubung ke sistem bisnismu — tanpa perlu membaca kode teknis untuk
        memahami alurnya.
      </p>

      {/* Navigasi lompat ringan berbasis pill */}
      <nav
        aria-label="Daftar contoh penggunaan"
        className="mt-6 flex flex-wrap gap-2 border-b border-line-soft pb-6"
      >
        {quickJump.map(({ href, label, icon: Icon }) => (
          <a
            key={href}
            href={href}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:border-accent/40 hover:bg-surface-2 hover:text-fg"
          >
            <Icon size={14} className="text-accent-bright" />
            {label}
          </a>
        ))}
      </nav>

      {/* Daftar skenario dengan pemisah whitespace & garis tipis */}
      <div className="divide-y divide-line-soft">
        {/* ── 1. Reset Password & Insiden Akun (tanpa Reveal agar langsung tampil di mobile) ── */}
        <section id="reset-password" className="scroll-mt-24 py-10">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Alert &amp; broadcast reset password saat akun dicurigai diretas
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Saat sistem mendeteksi percobaan masuk berulang, lupa password, atau login dari
                  perangkat asing, pelanggan langsung menerima peringatan di WhatsApp — jauh lebih
                  cepat terbaca dibanding email yang sering tertimbun. Bisa dikirim untuk{" "}
                  <strong className="font-semibold text-fg">satu akun secara instan</strong>{" "}
                  maupun <strong className="font-semibold text-fg">broadcast bertahap</strong>{" "}
                  saat terjadi insiden massal.
                </p>

                <OutcomeList
                  items={[
                    "Mengirim tautan reset sekali pakai berdurasi singkat (mis. 15 menit) — bukan password asli.",
                    "Mencantumkan waktu kejadian dan perangkat agar pemilik akun mudah mengenali aktivitas asing.",
                    "Broadcast massal otomatis diberi jeda acak agar pengiriman tetap aman dan tidak terduplikat.",
                  ]}
                />

                <div className="mt-6">
                  <Callout type="warning" title="Prinsip keamanan utama">
                    <p>
                      Jangan pernah mengirim password sementara dalam bentuk teks biasa lewat
                      WhatsApp. Selalu gunakan tautan reset resmi yang kedaluwarsa otomatis dan
                      berikan instruksi agar pengguna melapor bila tidak merasa meminta reset.
                    </p>
                  </Callout>
                </div>

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/messages"
                    label="Untuk tim teknis: coba kirim pesan & broadcast di API Playground"
                  />
                </div>
              </div>

              <WaChatPreview
                title="Keamanan Akun"
                subtitle="Akun Bisnis Resmi"
                avatar={<ShieldWarning size={18} weight="fill" />}
                avatarClassName="bg-[#d97706] text-white"
                caption="Contoh pesan peringatan reset password yang diterima pemilik akun."
              >
                <WaBubble direction="in" time="09:14">
                  <p className="font-semibold text-[#7c2d12]">Peringatan Keamanan</p>
                  <p>
                    Halo <strong>Budi</strong>, kami mendeteksi 5 kali percobaan masuk gagal pada
                    akunmu dari perangkat <strong>Chrome · Android (Surabaya)</strong>.
                  </p>
                  <p>
                    Demi keamanan, segera atur ulang kata sandi lewat tautan resmi berikut
                    (berlaku 15 menit):
                  </p>
                  <p>
                    <WaLink>https://app.bisnismu.id/reset/8f2a9c</WaLink>
                  </p>
                  <p className="text-[#475569]">
                    Jika ini bukan aktivitas kamu, abaikan permintaan tersebut dan hubungi tim
                    bantuan kami.
                  </p>
                  <WaFootnote />
                </WaBubble>
                <WaBubble direction="out" time="09:15" read>
                  <p>Terima kasih infonya, sudah saya ganti password sekarang.</p>
                </WaBubble>
              </WaChatPreview>
            </div>
        </section>

        {/* ── 2. Order & Invoice PDF ── */}
        <section id="order-invoice" className="scroll-mt-24 py-14">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Konfirmasi pesanan &amp; kirim invoice PDF otomatis
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Begitu pembayaran pelanggan terkonfirmasi, toko atau aplikasi kasirmu langsung
                  mengirim bukti pembayaran beserta lampiran invoice PDF yang bisa disimpan
                  pelanggan — mengurangi pertanyaan “pesanan saya sudah masuk belum?” ke tim CS.
                </p>

                <OutcomeList
                  items={[
                    "Lampiran PDF invoice, kuitansi, atau e-tiket terkirim rapi dalam satu pesan.",
                    "Pelanggan bisa langsung mengunduh dokumen tanpa login ulang ke web.",
                    "Aman dari kirim ganda walau sistem pembayaran mengirim notifikasi berulang.",
                  ]}
                />

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/messages/POST/v1/messages"
                    label="Untuk tim teknis: lihat parameter lampiran dokumen"
                  />
                </div>
              </div>

              <WaChatPreview
                title="Toko Nusantara"
                subtitle="Akun Bisnis Resmi"
                avatar="TN"
                avatarClassName="bg-[#0f766e] text-white"
                caption="Pelanggan langsung menerima ringkasan transaksi beserta file PDF invoice."
              >
                <WaBubble time="13:42" read>
                  <WaPdfCard filename="INV-2026-0091.pdf" meta="240 KB · Dokumen PDF" />
                  <p>
                    Terima kasih, <strong>Rina</strong>! Pembayaran sebesar{" "}
                    <strong>Rp 450.000</strong> untuk pesanan <strong>#INV-2026-0091</strong>{" "}
                    telah kami terima.
                  </p>
                  <p>Status saat ini: <strong>Sedang dikemas</strong>.</p>
                  <WaFootnote />
                </WaBubble>
              </WaChatPreview>
            </div>
          </Reveal>
        </section>

        {/* ── 3. OTP & Alert Login ── */}
        <section id="otp-login" className="scroll-mt-24 py-14">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Kode OTP masuk &amp; peringatan perangkat baru
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Pastikan hanya pemilik asli yang bisa masuk ke aplikasi. Sebelum mengirim kode,
                  sistem mengecek dulu apakah nomor tujuan aktif di WhatsApp — jika tidak aktif,
                  aplikasimu bisa otomatis mengalihkannya ke email atau SMS tanpa membuat pengguna
                  menunggu.
                </p>

                <OutcomeList
                  items={[
                    "Cek keaktifan nomor WhatsApp sebelum pesan dikirim agar biaya tetap efisien.",
                    "Mendukung fallback otomatis ke email/SMS bila nomor tidak terdaftar.",
                    "Cocok untuk verifikasi login, penarikan dana, dan perubahan nomor telepon.",
                  ]}
                />

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/contacts/GET/v1/contacts/check/{number}"
                    label="Untuk tim teknis: lihat endpoint cek nomor WA"
                  />
                </div>
              </div>

              <WaChatPreview
                title="Portal Pelanggan"
                subtitle="Verifikasi Otomatis"
                avatar={<Key size={17} weight="fill" />}
                avatarClassName="bg-[#0f172a] text-white"
                caption="Pesan singkat dan jelas sehingga pengguna langsung menyalin kode verifikasi."
              >
                <WaBubble time="20:05" read>
                  <p>
                    Kode verifikasi masuk kamu adalah{" "}
                    <strong className="tracking-wider text-[#0f172a]">482 915</strong>.
                  </p>
                  <p>Berlaku selama <strong>5 menit</strong>.</p>
                  <p className="text-[#54656f]">
                    Demi keamanan akun, jangan bagikan kode ini kepada siapa pun termasuk staf
                    kami.
                  </p>
                </WaBubble>
                <WaBubble time="20:06" read={false}>
                  <p className="font-semibold">Login perangkat baru berhasil</p>
                  <p>iPhone 15 · Jakarta · 20:06 WIB. Bukan kamu? Amankan akunmu segera.</p>
                </WaBubble>
              </WaChatPreview>
            </div>
          </Reveal>
        </section>

        {/* ── 4. Reminder Jatuh Tempo & Campaign ── */}
        <section id="reminder-tagihan" className="scroll-mt-24 py-14">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Pengingat jatuh tempo &amp; jadwal langganan
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Bantu pelanggan membayar tepat waktu dengan pengingat ramah H-3 dan H-0. Cocok
                  untuk sekolah, klinik, ISP, koperasi, gym, maupun SaaS berbasis langganan.
                  Gunakan template yang sama untuk ratusan penerima dengan nama dan nominal yang
                  menyesuaikan masing-masing pelanggan.
                </p>

                <OutcomeList
                  items={[
                    "Personalisasi otomatis nama, nomor tagihan, nominal, dan tanggal jatuh tempo.",
                    "Dijadwalkan di jam kerja agar terasa sopan dan meningkatkan tingkat baca.",
                    "Dilengkapi progres terkirim, gagal, atau dilewati di dashboard.",
                  ]}
                />

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/campaigns"
                    label="Untuk tim teknis: lihat modul Campaign & Template"
                  />
                </div>
              </div>

              <WaChatPreview
                title="Billing & Layanan"
                subtitle="Pengingat Terjadwal"
                avatar={<BellRinging size={17} weight="fill" />}
                avatarClassName="bg-[#059669] text-white"
                caption="Pengingat personal mengurangi keterlambatan bayar tanpa menagih manual."
              >
                <WaBubble time="09:00" read>
                  <p>
                    Halo <strong>Dimas</strong>, sekadar mengingatkan bahwa tagihan langganan{" "}
                    <strong>#INV-1024</strong> sebesar <strong>Rp 250.000</strong> akan jatuh
                    tempo pada <strong>28 Desember 2026</strong>.
                  </p>
                  <p>
                    Bayar praktis melalui tautan resmi:{" "}
                    <WaLink>https://bayar.bisnismu.id/1024</WaLink>
                  </p>
                  <p className="text-[#54656f]">
                    Mohon abaikan pesan ini jika pembayaran sudah dilakukan.
                  </p>
                  <WaFootnote />
                </WaBubble>
              </WaChatPreview>
            </div>
          </Reveal>
        </section>

        {/* ── 5. Alert Sistem ke Grup WhatsApp ── */}
        <section id="alert-grup" className="scroll-mt-24 py-14">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Alert insiden server &amp; jadwal operasional ke grup tim
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Saat terjadi gangguan sistem, antrean memanjang, atau jadwal jaga mendadak,
                  PintaSend langsung mengirim pemberitahuan ke grup WhatsApp operasional sambil
                  me-<em>mention</em> petugas yang sedang bertugas — lengkap dengan reaksi status
                  otomatis agar tim tahu siapa yang sudah menangani.
                </p>

                <OutcomeList
                  items={[
                    "Langsung menyebut (mention) penanggung jawab on-call di dalam grup.",
                    "Reaksi status otomatis memberi sinyal visual bahwa insiden sedang ditangani.",
                    "Berguna untuk tim IT, operasional logistik, hingga ruang jaga klinik/RS.",
                  ]}
                />

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/groups"
                    label="Untuk tim teknis: lihat endpoint grup & reaksi pesan"
                  />
                </div>
              </div>

              <WaChatPreview
                title="Tim Operasional IT"
                subtitle="8 anggota · Grup Internal"
                avatar={<UsersThree size={18} weight="fill" />}
                avatarClassName="bg-[#1e293b] text-white"
                verified={false}
                caption="Notifikasi otomatis langsung sampai ke grup yang sudah dipakai tim setiap hari."
              >
                <WaBubble
                  senderName="Monitor Bot"
                  time="22:18"
                  read
                  reaction={
                    <>
                      <Eye size={12} weight="bold" className="text-[#027eb5]" />
                      <span className="font-medium text-[#111b21]">1</span>
                    </>
                  }
                >
                  <p className="font-semibold text-[#b91c1c]">Peringatan Respons Lambat</p>
                  <p>
                    Waktu muat API pembayaran melewati <strong>5 detik</strong> di server Jakarta
                    sejak 22:17 WIB.
                  </p>
                  <p>
                    Mohon segera dicek{" "}
                    <span className="font-semibold text-[#027eb5]">@Arif On-Call</span>.
                  </p>
                </WaBubble>
                <WaBubble direction="in" senderName="Arif On-Call" time="22:19">
                  <p>Siap, sedang saya cek log database sekarang.</p>
                </WaBubble>
              </WaChatPreview>
            </div>
          </Reveal>
        </section>

        {/* ── 6. Segmentasi Lead CRM ── */}
        <section id="segmentasi-lead" className="scroll-mt-24 py-14">
          <Reveal>
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-[28px]">
                  Klasifikasi &amp; tindak lanjut lead otomatis di CRM
                </h2>
                <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-fg-muted">
                  Setiap prospek baru dari form website atau iklan langsung tersimpan di daftar
                  kontak dengan tag minatnya (mis. <em>webinar</em>, <em>enterprise</em>) dan
                  diberi label <strong>Hot Lead</strong>. Tim sales tinggal memfilter label di
                  inbox PintaSend dan memprioritaskan calon pelanggan paling potensial.
                </p>

                <OutcomeList
                  items={[
                    "Kontak baru otomatis tercatat rapi lengkap dengan sumber dan catatan kebutuhan.",
                    "Label memudahkan tim sales membagi prioritas tanpa spreadsheet terpisah.",
                    "Siap ditindaklanjuti manual maupun lewat campaign terjadwal berikutnya.",
                  ]}
                />

                <div className="mt-5">
                  <DevLink
                    href="https://api.pintasend.id/docs#tag/labels"
                    label="Untuk tim teknis: lihat endpoint kontak & label"
                  />
                </div>
              </div>

              <div className="mx-auto w-full max-w-[360px] space-y-3 lg:mx-0">
                <WaCrmBadgeStrip
                  name="Rina Wijaya"
                  label="Hot Lead"
                  tags={["webinar-des", "enterprise", "butuh-demo"]}
                />
                <WaChatPreview
                  title="Rina Wijaya"
                  subtitle="Terlabel · Hot Lead"
                  avatar="RW"
                  avatarClassName="bg-[#4f46e5] text-white"
                  verified={false}
                  caption="Tim sales langsung melihat konteks kebutuhan prospek dari pesan pertama."
                >
                  <WaBubble direction="in" time="10:31">
                    <p>
                      Halo, saya Rina dari form website. Ingin jadwal demo paket tahunan untuk 12
                      admin CS minggu ini.
                    </p>
                  </WaBubble>
                  <WaBubble direction="out" time="10:32" read>
                    <p>
                      Halo Bu Rina! Terima kasih sudah menghubungi kami. Kami jadwalkan sesi demo
                      singkat 20 menit — apakah besok pukul 10.00 WIB sesuai?
                    </p>
                  </WaBubble>
                </WaChatPreview>
              </div>
            </div>
          </Reveal>
        </section>
      </div>

      {/* Penutup halaman yang ramah bisnis + pintu ke API Playground */}
      <section className="mt-4 rounded-2xl border border-line bg-ink-2 p-6 sm:p-8">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-fg">
          Ingin mencoba langsung dengan nomor WhatsApp bisnismu?
        </h2>
        <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-fg-muted">
          Daftar demo gratis 14 hari untuk menautkan nomormu, atau serahkan tautan API Playground
          ke tim developer untuk pengujian teknis lengkap.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/register?mode=demo"
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink transition-colors hover:bg-accent-bright"
          >
            Coba Demo Gratis 14 Hari
          </Link>
          <a
            href="https://api.pintasend.id/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            API Playground (Developer)
            <ArrowUpRight size={15} />
          </a>
        </div>
      </section>
    </div>
  );
}
