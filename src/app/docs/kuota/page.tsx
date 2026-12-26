import type { Metadata } from "next";
import Link from "next/link";
import {
  CalendarBlank,
  CheckCircle,
  Coins,
  CreditCard,
  Receipt,
  ShieldCheck,
} from "@phosphor-icons/react/ssr";
import { Anchor, Callout, CodeBlock } from "@/components/docs/primitives";
import { Reveal } from "@/components/Reveal";
import { getPublicCatalog, type PublicAddon, type PublicPlan } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Paket, Kuota & Billing — PintaSend",
  description:
    "Rincian paket Espresso, Latte, dan Mocha: batas device, user, kuota pesan, addon, perhitungan kuota per penerima, alur pembayaran, dan kebijakan retensi.",
};

interface PlanRow {
  name: string;
  kind: string;
  price: string;
  devices: string;
  users: string;
  quota: string;
  delay: string;
}

interface AddonCard {
  name: string;
  price: string;
  desc: string;
}

const FALLBACK_PLANS: PlanRow[] = [
  {
    name: "Espresso",
    kind: "Prabayar",
    price: "Hubungi kami",
    devices: "1",
    users: "1",
    quota: "Tanpa batas bulanan — saldo pulsa · FAQ 5 · AI 25 balasan / bulan",
    delay: "Addon",
  },
  {
    name: "Latte",
    kind: "Langganan",
    price: "Hubungi kami",
    devices: "1",
    users: "3",
    quota: "2.000 pesan / bulan · FAQ 10 · AI 500 balasan / bulan",
    delay: "Addon",
  },
  {
    name: "Mocha",
    kind: "Langganan",
    price: "Hubungi kami",
    devices: "2",
    users: "5",
    quota: "25.000 pesan / bulan · FAQ 30 · AI 2.000 balasan / bulan",
    delay: "Termasuk",
  },
];

const FALLBACK_ADDONS: AddonCard[] = [
  {
    name: "Extra AI 500 balasan",
    price: "Hubungi kami",
    desc: "Menambah kuota 500 balasan AI otomatis per bulan di luar limit paket.",
  },
  {
    name: "Extra FAQ 50 entri",
    price: "Hubungi kami",
    desc: "Menambah kuota 50 entri FAQ / Knowledge Base di luar limit paket.",
  },
  {
    name: "Random Delay",
    price: "Hubungi kami",
    desc: "Jeda acak 3–10 detik sebelum pesan benar-benar dikirim, mengurangi pola kirim yang terlihat seperti bot. Sudah termasuk di Mocha.",
  },
  {
    name: "Hapus Watermark",
    price: "Hubungi kami",
    desc: 'Menghapus footnote "via PintaSend" dari semua pesan keluar tenant. Bisa diaktifkan sendiri lewat API atau dashboard.',
  },
  {
    name: "Campaign",
    price: "Hubungi kami",
    desc: "Membuka modul blast bertahap dengan audiens kontak, opt-out, penjadwalan, dan event campaign.completed.",
  },
];

function mapPlanRow(p: PublicPlan): PlanRow {
  const isPrepaid = p.kind === "prepaid";
  const parts: string[] = [];
  if (isPrepaid) {
    parts.push("Tanpa batas bulanan — saldo pulsa");
  } else if (p.maxMessagesPerMonth != null) {
    parts.push(`${p.maxMessagesPerMonth.toLocaleString("id-ID")} pesan / bulan`);
  } else {
    parts.push("Unlimited pesan / bulan");
  }
  if (p.maxFaq != null) parts.push(`FAQ ${p.maxFaq.toLocaleString("id-ID")}`);
  if (p.maxAiRepliesPerMonth != null) {
    parts.push(`AI ${p.maxAiRepliesPerMonth.toLocaleString("id-ID")} balasan / bulan`);
  }
  return {
    name: p.name,
    kind: isPrepaid ? "Prabayar" : "Langganan",
    price: "Hubungi kami",
    devices: p.maxDevices.toLocaleString("id-ID"),
    users: p.maxUsers.toLocaleString("id-ID"),
    quota: parts.join(" · "),
    delay: p.includesDelay ? "Termasuk" : "Addon",
  };
}

function mapAddonCard(a: PublicAddon): AddonCard {
  return {
    name: a.name,
    price: "Hubungi kami",
    desc: a.tagline || "Addon opsional yang dapat diaktifkan sesuai kebutuhan.",
  };
}

const counting = [
  ["POST /v1/messages (teks atau media)", "1 pesan per penerima"],
  ["POST /v1/messages/send-template", "1 pesan"],
  ["POST /v1/messages/send-bulk", "1 pesan per penerima dalam batch"],
  ["Campaign", "1 pesan per penerima yang benar-benar dikirim"],
  ["Pesan yang sama diulang dengan Idempotency-Key", "0 — respons diputar ulang, tidak kirim ulang"],
  ["Reaksi emoji, tandai dibaca, indikator mengetik", "0 — bukan pesan baru"],
  ["Cek nomor, daftar grup, baca riwayat, kelola kontak & label", "0 — operasi baca/kelola"],
];

export default async function DocsBilling() {
  let plans: PlanRow[] = FALLBACK_PLANS;
  let addons: AddonCard[] = FALLBACK_ADDONS;

  try {
    const catalog = await getPublicCatalog();
    if (catalog.plans.length > 0) {
      plans = catalog.plans.map(mapPlanRow);
    }
    if (catalog.addons.length > 0) {
      addons = catalog.addons.map(mapAddonCard);
    }
  } catch {
    // Fallback to static snapshot when DB is unreachable
  }

  return (
    <div>
      <p className="bk-enter-blur font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
        Panduan
      </p>
      <h1 className="bk-enter-blur mt-3 max-w-[20ch] font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
        Paket, kuota &amp; billing
      </h1>
      <p
        className="bk-enter-blur mt-5 max-w-[62ch] leading-relaxed text-fg-muted"
        style={{ animationDelay: "80ms" }}
      >
        Kuota adalah sumber error 429 yang paling sering dikira masalah teknis. Halaman ini
        menjelaskan apa yang dihitung, kapan di-reset, dan bagaimana menambah kapasitas.
      </p>

      <div className="mt-12 space-y-14">
        {/* Paket */}
        <section>
          <Reveal>
            <Anchor id="paket">Tiga paket</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Semua paket memakai API dan dashboard yang sama; perbedaannya pada kapasitas,
              cara bayar, dan addon yang sudah termasuk.
            </p>
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-xs uppercase tracking-wider text-fg-faint">
                    <th className="px-4 py-2.5">Paket</th>
                    <th className="px-4 py-2.5">Harga</th>
                    <th className="px-4 py-2.5">Device</th>
                    <th className="px-4 py-2.5">User</th>
                    <th className="px-4 py-2.5">Kuota pesan</th>
                    <th className="px-4 py-2.5">Random delay</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.name} className="border-b border-line-soft/60 last:border-0">
                      <td className="px-4 py-3">
                        <span className="block font-medium text-fg">{p.name}</span>
                        <span className="text-xs text-fg-faint">{p.kind}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-fg-muted">{p.price}</td>
                      <td className="px-4 py-3 font-mono text-xs text-fg-muted">{p.devices}</td>
                      <td className="px-4 py-3 font-mono text-xs text-fg-muted">{p.users}</td>
                      <td className="px-4 py-3 text-xs text-fg-muted">{p.quota}</td>
                      <td className="px-4 py-3 text-xs text-fg-muted">{p.delay}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-fg-faint">
              Katalog harga resmi selalu tersedia publik di{" "}
              <code className="font-mono">GET /api/public/catalog</code> — pakai itu bila
              menampilkan harga di aplikasimu, jangan menyalin angka dari dokumen ini.
            </p>
            <div className="mt-4">
              <Callout type="info" title="Mana yang cocok?">
                <p>
                  Volume tidak teratur atau sedang menguji → <strong>Espresso</strong>. Notifikasi
                  transaksi harian dengan volume wajar → <strong>Latte</strong>. Banyak device,
                  broadcast rutin, dan ingin jeda acak tanpa addon →{" "}
                  <strong>Mocha</strong>.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Aktivasi */}
        <section>
          <Reveal>
            <Anchor id="aktivasi">Aktivasi akun</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Setelah registrasi, tenant berstatus <em>belum aktif</em>. Operasi operasional —
              menambah device, menyambungkan nomor, dan mengirim dari dashboard — ditolak
              dengan pesan yang jelas sampai order pertama dibayar. Owner tetap bisa login
              untuk menyelesaikan checkout.
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Pembayaran pertama memakai jenis order{" "}
                <code className="font-mono">first_subscription</code>.
              </li>
              <li>Perpanjangan memakai <code className="font-mono">renewal_subscription</code>.</li>
              <li>
                Espresso diisi dengan <code className="font-mono">topup</code> (saldo pulsa
                prabayar).
              </li>
              <li>
                Addon berbayar dibeli dengan <code className="font-mono">addon</code>.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Kuota */}
        <section>
          <Reveal>
            <Anchor id="kuota">Bagaimana kuota dihitung</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Kuota dihitung <strong>per pesan yang benar-benar dikirim, per penerima</strong>,
              dalam bulan kalender WIB. Broadcast ke 100 nomor memakai 100 kuota, bukan satu.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              {counting.map(([action, cost], i) => (
                <div
                  key={action}
                  className={`grid gap-1 px-4 py-2.5 text-sm md:grid-cols-[1fr_220px] md:items-center md:gap-4 ${
                    i > 0 ? "border-t border-line-soft" : ""
                  }`}
                >
                  <span className="text-fg-muted">{action}</span>
                  <code className="font-mono text-xs text-accent-bright">{cost}</code>
                </div>
              ))}
            </div>
            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Bulan baru dimulai tanggal 1 (WIB) — penghitung bulanan kembali dari nol,
                tidak ada carry-over.
              </li>
              <li>
                Pesan yang gagal sebelum diterima gateway tidak memotong kuota; pesan yang
                sudah diteruskan ke WhatsApp tetap dihitung.
              </li>
              <li>
                Bila kuota habis di tengah campaign, penerima yang belum diproses berstatus{" "}
                <code className="font-mono">skipped</code> — bukan gagal, dan bisa dijalankan
                lagi setelah kuota tersedia.
              </li>
            </ul>
            <div className="mt-4">
              <Callout type="warning" title="429 bisa berarti dua hal">
                <p>
                  <strong>Rate limit</strong> (60 request/menit/API key) pulih dalam hitungan
                  detik — baca header <code className="font-mono">Retry-After</code>.{" "}
                  <strong>Kuota habis</strong> tidak pulih sampai bulan berikutnya atau
                  setelah top-up/upgrade. Bedakan dari isi pesan error sebelum retry.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Prabayar */}
        <section>
          <Reveal>
            <Anchor id="prabayar">Espresso: saldo pulsa</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Espresso tidak memakai kuota bulanan. Setiap pengiriman memotong saldo sebesar
              harga per pesan, dan mutasinya tercatat di buku besar kredit (saldo awal,
              top-up, pemakaian). Pemakaian dicatat setelah pesan diterima gateway, sehingga
              saldo bisa tampak turun beberapa detik setelah respons.
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>Saldo habis → pengiriman ditolak (429) sampai ada top-up.</li>
              <li>
                Top-up tidak kedaluwarsa mengikuti periode langganan — hanya terpakai saat
                mengirim.
              </li>
              <li>
                Ingin pindah ke langganan bulanan? Order paket langganan akan mengubah jenis
                tagihan tenant; saldo prabayar yang tersisa tidak otomatis dikonversi.
              </li>
            </ul>
          </Reveal>
        </section>

        {/* Addon */}
        <section>
          <Reveal>
            <Anchor id="addon">Addon</Anchor>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {addons.map((a) => (
                <div key={a.name} className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">{a.name}</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-accent-bright">
                    {a.price}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">{a.desc}</p>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Cek status addon Hapus Watermark
curl -s -H "Authorization: Bearer $PINTSEND_KEY" \\
  https://api.pintasend.id/v1/addons/remove-watermark

# Aktifkan (footnote hilang dari pesan keluar)
curl -X POST https://api.pintasend.id/v1/addons/remove-watermark \\
  -H "Authorization: Bearer $PINTSEND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"active": true}'`}
              />
            </div>
          </Reveal>
        </section>

        {/* Pembayaran */}
        <section>
          <Reveal>
            <Anchor id="pembayaran">Alur pembayaran</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Pembayaran diproses Tripay. Alurnya selalu sama: buat order → arahkan pengguna ke
              halaman checkout → status berubah setelah pembayaran diterima.
            </p>
            <ol className="mt-4 space-y-2 text-sm text-fg-muted">
              {[
                "POST /api/billing/orders dengan kind (first_subscription, renewal_subscription, topup, addon) dan plan/planId atau addonKey yang dipilih.",
                "Respons memuat order dengan checkoutUrl (dan payCode bila channel pembayaran menghasilkan kode bayar).",
                "Pengguna membayar di halaman checkout Tripay. Order punya masa berlaku (orderExpiryMinutes); lewat dari itu order menjadi expired.",
                "Polling GET /api/billing/orders/:id untuk melihat status terbaru, atau dengarkan perubahan dari dashboard.",
                "Setelah lunas, langganan/saldo/addon aktif otomatis dan tercatat di audit.",
              ].map((item) => (
                <li key={item} className="flex gap-3">
                  <CheckCircle
                    size={16}
                    weight="fill"
                    className="mt-0.5 shrink-0 text-accent-bright"
                  />
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ol>
            <div className="mt-4">
              <CodeBlock
                lang="bash"
                code={`# Buat order perpanjangan (memakai sesi dashboard, bukan API key)
curl -X POST https://pintasend.id/api/billing/orders \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <sesi-login>" \\
  -d '{"kind":"renewal_subscription","planId":"<uuid-paket>"}'

# Cek status order
curl -s "https://pintasend.id/api/billing/orders/<order-id>" \\
  -H "Cookie: <sesi-login>"`}
              />
            </div>
            <div className="mt-4">
              <Callout type="info" title="Endpoint billing memakai sesi, bukan API key">
                <p>
                  <code className="font-mono">/api/billing/*</code> adalah API internal
                  dashboard dengan cookie sesi. Integrasi server-ke-server cukup memakai{" "}
                  <code className="font-mono">/v1/*</code>; pembelian paket dilakukan manusia
                  lewat dashboard. Ringkasan langganan &amp; saldo bisa dilihat di{" "}
                  <code className="font-mono">GET /api/billing/my</code>.
                </p>
              </Callout>
            </div>
          </Reveal>
        </section>

        {/* Retensi */}
        <section>
          <Reveal>
            <Anchor id="retensi">Retensi pesan &amp; media</Anchor>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-fg-muted">
              Default-nya pesan, log pengiriman, dan media disimpan maksimal{" "}
              <strong>30 hari</strong>. Kebijakan ini menjaga privasi pelanggan sekaligus
              membuat biaya penyimpanan tetap wajar.
            </p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
              <li>
                Butuh arsip lebih lama (kewajiban audit, rekap tahunan)? Ajukan lewat{" "}
                <code className="font-mono">POST /v1/retention-requests</code>; permintaan
                menunggu persetujuan platform admin.
              </li>
              <li>
                Status retensi efektif dan riwayat permintaan dibaca di{" "}
                <code className="font-mono">GET /v1/retention-requests</code>.
              </li>
              <li>
                Setelah masa retensi berakhir, data tidak bisa dipulihkan — ekspor yang
                penting lebih awal.
              </li>
            </ul>
            <div className="mt-4 flex gap-3 rounded-xl border border-accent/20 bg-accent/5 p-4">
              <ShieldCheck size={18} weight="fill" className="mt-0.5 shrink-0 text-accent-bright" />
              <p className="text-sm leading-relaxed text-fg-muted">
                Jangan menyimpan data pribadi pelanggan lebih lama dari yang dibutuhkan.
                Praktik yang aman: simpan <code className="font-mono">messageId</code> dan
                referensi order, bukan isi pesan lengkap, di sistemmu sendiri.
              </p>
            </div>
          </Reveal>
        </section>

        {/* Cek status */}
        <section>
          <Reveal>
            <Anchor id="cek-status">Melihat pemakaian &amp; status langganan</Anchor>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                  <Receipt size={15} className="text-accent-bright" />
                  Dashboard → Langganan
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Menampilkan paket aktif, sisa kuota bulan berjalan, saldo (Espresso), addon,
                  dan tombol perpanjangan/top-up. Ini tempat paling cepat untuk memastikan
                  apakah 429 berasal dari kuota.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                  <CalendarBlank size={15} className="text-accent-bright" />
                  Riwayat pesan
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  Jumlah pesan terkirim per hari bisa dipakai memperkirakan konsumsi kuota.
                  Ingat bahwa broadcast menghitung satu per penerima, bukan satu per request.
                </p>
              </div>
            </div>
            <div className="mt-4 flex gap-3 rounded-xl border border-line bg-surface p-4">
              <Coins size={18} weight="fill" className="mt-0.5 shrink-0 text-accent-bright" />
              <p className="text-sm leading-relaxed text-fg-muted">
                Perencanaan kapasitas: hitung puncak harian × 30. Bila fluktuatif dan sulit
                ditebak, Espresso lebih murah; bila stabil dan besar, Mocha menghindari
                kejutan kehabisan kuota di tengah bulan.
              </p>
            </div>
          </Reveal>
        </section>

        {/* FAQ singkat */}
        <section>
          <Reveal>
            <Anchor id="faq">Pertanyaan billing yang sering muncul</Anchor>
            <div className="mt-4 space-y-3">
              {[
                [
                  "Apakah kuota hangus jika tidak dipakai?",
                  "Ya untuk kuota bulanan berlangganan — tidak ada carry-over. Saldo prabayar Espresso tetap tersimpan sampai terpakai.",
                ],
                [
                  "Bisakah membuat device lebih banyak dari batas paket?",
                  "Tidak. Penambahan device ditolak saat batas paket tercapai; upgrade paket atau hapus device yang tidak dipakai.",
                ],
                [
                  "Apakah pesan yang gagal tetap dihitung?",
                  "Pesan yang ditolak sebelum diteruskan gateway tidak memotong kuota. Pesan yang sudah diteruskan ke WhatsApp dihitung meski pengiriman akhirnya gagal di sisi penerima.",
                ],
                [
                  "Bagaimana kalau pembayaran sudah dilakukan tapi status belum berubah?",
                  "Buka detail order dan cek statusnya. Bila masih pending padahal pembayaran sukses, simpan ID order lalu hubungi dukungan — jangan membuat order baru agar tidak terjadi pembayaran ganda.",
                ],
              ].map(([q, a]) => (
                <details
                  key={q}
                  className="group rounded-xl border border-line bg-surface p-4 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-fg">
                    {q}
                    <span className="font-mono text-xs text-fg-faint transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">{a}</p>
                </details>
              ))}
            </div>
          </Reveal>
        </section>

        {/* Lanjut */}
        <section>
          <Reveal>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href="/docs/bantuan#kuota"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <CreditCard size={13} className="text-accent-bright" /> Jika bermasalah
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  429: membedakan rate limit dan kuota habis
                </p>
              </Link>
              <Link
                href="/docs/pesan"
                className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
                  <Coins size={13} className="text-accent-bright" /> Hemat kuota
                </p>
                <p className="mt-2 text-sm font-medium text-fg group-hover:text-accent-bright">
                  Pilih jalur kirim yang sesuai volume
                </p>
              </Link>
            </div>
          </Reveal>
        </section>
      </div>
    </div>
  );
}
