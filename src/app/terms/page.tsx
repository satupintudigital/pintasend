import Link from "next/link";
import { TOS_LAST_UPDATED_LABEL, TOS_VERSION, TOS_PATH } from "@/lib/tos";

export const metadata = {
  title: "Syarat & Ketentuan — PintaSend",
  description: `Syarat & Ketentuan PintaSend, terakhir diperbarui ${TOS_LAST_UPDATED_LABEL}.`,
};

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-20 md:py-28">
      <Link
        href="/"
        className="inline-block py-2 font-mono text-xs uppercase tracking-[0.18em] text-accent-bright transition-color-colors hover:text-fg"
      >
        ← Kembali ke beranda
      </Link>
      <h1 className="mt-6 text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Syarat &amp; Ketentuan
      </h1>
      <p className="mt-2 text-sm text-fg-faint">
        Terakhir diperbarui: {TOS_LAST_UPDATED_LABEL} (versi {TOS_VERSION})
        {" "}
        <Link href={TOS_PATH} className="text-accent-bright hover:underline">
          {TOS_PATH}
        </Link>
      </p>

      <div className="mt-10 space-y-8 text-sm leading-relaxed text-fg-muted">
        {/* 1. Penerimaan */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            1. Penerimaan Ketentuan
          </h2>
          <p className="mt-3">
            Dengan membuat akun atau menggunakan layanan PintaSend, Anda menyetujui seluruh
            ketentuan ini, Kebijakan Privasi, dan Kebijakan Penggunaan WhatsApp Business.
            Jika Anda tidak setuju, jangan gunakan layanan.
          </p>
        </section>

        {/* 2. Deskripsi Layanan */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            2. Deskripsi Layanan
          </h2>
          <p className="mt-3">
            PintaSend menyediakan platform AI gateway multi-kanal — antarmuka REST API dan
            dashboard untuk bisnis mengirim serta menerima pesan WhatsApp. PintaSend hanya
            menyediakan platform. Setiap pengguna (tenant) memiliki perangkat WhatsApp yang
            diisolasi dan dihubungkan melalui pemindaian QR.
          </p>
        </section>

        {/* 3. Sifat Layanan WhatsApp */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            3. Sifat Layanan WhatsApp, Risiko Pemblokiran, dan Biaya Meta
          </h2>
          <p className="mt-3">
            PintaSend menyediakan gateway WhatsApp yang bersifat <strong>tidak resmi
            (unofficial)</strong>. Layanan ini tidak berafiliasi dengan, tidak disponsori oleh,
            dan tidak memiliki persetujuan dari Meta Platforms, Inc. maupun WhatsApp LLC.
          </p>
          <p className="mt-3">
            PintaSend tidak menjamin akun WhatsApp Pengguna bebas dari pembatasan,
            penangguhan, atau pemblokiran oleh WhatsApp. Risiko tersebut melekat pada
            penggunaan layanan unofficial dan menjadi risiko Pengguna. Tidak ada penyedia
            yang dapat menjamin akun bebas dari pemblokiran.
          </p>
          <p className="mt-3">
            Keputusan WhatsApp untuk membatasi, menangguhkan, atau memblokir akun sepenuhnya
            merupakan kewenangan WhatsApp. PintaSend tidak mengendalikan kebijakan tersebut
            dan tidak dapat membatalkan atau memulihkan akun yang diblokir.
          </p>
          <p className="mt-3">
            Pola pemakaian Pengguna, termasuk namun tidak terbatas pada pengiriman pesan
            massal, frekuensi pengiriman, isi pesan, laporan dari penerima, dan penggunaan
            nomor pribadi untuk operasional bisnis, sepenuhnya menjadi tanggung jawab
            Pengguna. PintaSend tidak bertanggung jawab atas kerugian, kehilangan pelanggan,
            kehilangan data, atau kerugian lain akibat pembatasan, penangguhan, atau
            pemblokiran akun WhatsApp Pengguna.
          </p>
          <p className="mt-3">
            PintaSend menyediakan fitur dan panduan untuk mengurangi risiko, seperti jeda
            pengiriman dan batas volume. Fitur tersebut membantu mengurangi risiko, tetapi
            tidak menghilangkan risiko pemblokiran.
          </p>
          <p className="mt-3">
            <strong>Biaya Meta.</strong> Pengguna hanya membayar biaya platform kepada
            PintaSend sesuai paket yang dipilih. Segala biaya tambahan yang ditetapkan Meta
            Platforms, Inc. atau WhatsApp LLC di luar biaya platform PintaSend — termasuk namun
            tidak terbatas pada biaya pesan, biaya template, verifikasi bisnis, atau biaya lain
            yang timbul dari kebijakan Meta — sepenuhnya menjadi tanggung jawab Pengguna dan
            dibayar Pengguna langsung kepada Meta. PintaSend tidak menagih, tidak memungut,
            dan tidak menanggung biaya tersebut.
          </p>
        </section>

        {/* 4. Kewajiban dan Hak Pengguna */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            4. Kewajiban dan Hak Pengguna
          </h2>
          <p className="mt-3">
            <strong>Hak Pengguna:</strong> mengakses dan menggunakan layanan sesuai paket yang
            berlangganan; mendapatkan dukungan teknis; mengekspor data pengiriman dan
            perangkat.
          </p>
          <p className="mt-3">
            <strong>Kewajiban Pengguna:</strong>
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Memastikan setiap pesan yang dikirim melalui PintaSend memiliki <strong>persetujuan
              penerima</strong> sesuai kebijakan WhatsApp Business dan peraturan perundang-undangan.
            </li>
            <li>
              Tidak menggunakan layanan untuk mengirim konten yang <strong>dilarang</strong> oleh
              hukum Indonesia atau kebijakan WhatsApp, termasuk namun tidak terbatas pada:
              spam, phishing, penipuan, terorisme, pornografi, perjudian, ujaran kebencian,
              atau konten yang meresahkan masyarakat.
            </li>
            <li>
              Menjaga kerahasiaan API key dan kredensial akunnya masing-masing.
            </li>
            <li>
              Mematuhi seluruh ketentuan hukum yang berlaku terkait pengiriman pesan dan
              pelindungan data pribadi.
            </li>
          </ul>
        </section>

        {/* 5. Pertanggungjawaban Konten */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            5. Pertanggungjawaban terhadap Konten
          </h2>
          <p className="mt-3">
            Pengguna bertanggung jawab penuh atas seluruh Informasi Elektronik dan/atau
            Dokumen Elektronik (termasuk pesan, media, dan broadcast) yang dikirim atau
            diteruskan melalui layanan PintaSend. PintaSend hanya bertindak sebagai perantara
            pengiriman dan tidak bertanggung jawab atas isi pesan yang dikirim oleh Pengguna.
          </p>
          <p className="mt-3">
            Namun, PintaSend berhak melakukan tindakan yang diperlukan terhadap pesan atau akun
            yang terindikasi melanggar hukum atau ketentuan ini, termasuk penangguhan atau
            penghentian akses tanpa pemberitahuan sebelumnya dalam hal mendesak.
          </p>
        </section>

        {/* 6. Penggunaan yang Wajar */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            6. Penggunaan yang Wajar
          </h2>
          <p className="mt-3">
            Dilarang menggunakan layanan untuk aktivitas berikut:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Pengiriman spam atau pesan massal tanpa persetujuan penerima</li>
            <li>Phishing, penipuan, atau aktivitas kriminal lainnya</li>
            <li>Distribusi konten yang dilarang peraturan perundang-undangan</li>
            <li>Upaya peretasan, pemindaian keamanan, atau aktivitas yang merusak sistem</li>
            <li>Pelanggaran terhadap kebijakan WhatsApp Business Policy</li>
          </ul>
          <p className="mt-3">
            Pelanggaran dapat menyebabkan penangguhan atau penghentian akun tanpa
            pemberitahuan dan tanpa pengembalian biaya.
          </p>
        </section>

        {/* 7. Mekanisme Pelaporan Konten Ilegal */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            7. Mekanisme Pelaporan dan Penanganan Konten yang Dilarang
          </h2>
          <p className="mt-3">
            Sesuai Peraturan Menteri Komunikasi dan Informatika Nomor 5 Tahun 2020 tentang
            Penyelenggara Sistem Elektronik Lingkup Privat, PintaSend menyediakan mekanisme
            pelaporan untuk setiap Informasi Elektronik dan/atau Dokumen Elektronik yang
            dilarang.
          </p>
          <p className="mt-3">
            <strong>Sarana pelaporan</strong> dapat diakses oleh publik melalui:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Email:{" "}
              <a
                href="mailto:report@pintasend.id"
                className="text-accent-bright hover:underline"
              >
                report@pintasend.id
              </a>{" "}
              — untuk pelaporan konten/aktivitas ilegal
            </li>
            <li>
              Form pelaporan online:{" "}
              <a href="/report" className="text-accent-bright hover:underline">
                pintasend.id/report
              </a>
            </li>
          </ul>
          <p className="mt-3">
            Pelaporan minimal memuat: identitas pelapor, deskripsi konten/aktivitas yang
            dilaporkan, tautan atau data pendukung, dan alasan pelaporan.
          </p>
        </section>

        {/* 8. Kebijakan Takedown */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            8. Kebijakan Penghentian Akses terhadap Konten yang Dilarang (Take Down)
          </h2>
          <p className="mt-3">
            Berdasarkan Peraturan Menteri Komunikasi dan Informatika Nomor 5 Tahun 2020:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Atas perintah dari Menteri atau instansi berwenang, PintaSend wajib melakukan take
              down terhadap konten yang dilarang <strong>paling lambat 1×24 jam</strong> sejak
              perintah diterima.
            </li>
            <li>
              Untuk konten yang bersifat <strong>mendesak</strong> (terorisme, pornografi anak,
              atau konten yang meresahkan masyarakat), take down dilakukan{" "}
              <strong>paling lambat 4 jam</strong> sejak peringatan diterima.
            </li>
            <li>
              PintaSend dapat melakukan tindakan serupa atas inisiatif sendiri terhadap akun atau
              aktivitas yang terindikasi melanggar hukum, dengan pemberitahuan kepada pengguna
              terdampak.
            </li>
          </ul>
        </section>

        {/* 9. Tagihan & Pembatalan */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            9. Tagihan &amp; Pembatalan
          </h2>
          <p className="mt-3">
            Paket bulanan ditagih di awal periode dan dapat dibatalkan kapan saja; layanan
            tetap aktif hingga akhir periode berjalan. Paket per-pesan (Espresso) ditagih
            sesuai pemakaian. Biaya aktivasi berlaku sekali dan tidak dapat dikembalikan.
          </p>
        </section>

        {/* 10. Akun Demo, Data Pelatihan AI & Masking PII */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            10. Akun Demo, Data Pelatihan Model AI, dan Masking PII
          </h2>
          <p className="mt-3">
            <strong>Akun demo</strong> adalah paket uji coba gratis 14 hari dengan kuota
            terbatas. Akun demo hanya dibuat setelah kamu menyetujui Syarat &amp; Ketentuan
            ini. PintaSend dapat menonaktifkan atau membatasi akun demo kapan saja.
          </p>
          <p className="mt-3">
            <strong>Penggunaan data untuk pelatihan model AI.</strong> Data pada akun demo —
            termasuk pesan, percakapan, interaksi dengan fitur AI, dan umpan balik — dapat
            kami gunakan untuk melatih dan meningkatkan model AI PintaSend. Data akun
            berbayar tidak digunakan untuk pelatihan model AI.
          </p>
          <p className="mt-3">
            <strong>Masking PII.</strong> Sebelum data demo dipakai untuk pelatihan, kami
            melakukan masking (pemastian penghapusan atau penyamaran) terhadap Data Pribadi
            (PII), termasuk nama, nomor telepon atau WhatsApp, email, alamat, nomor
            identitas, dan pengenal akun. Data mentah tanpa masking tidak dipakai untuk
            pelatihan model.
          </p>
          <p className="mt-3">
            <strong>Hak dan penarikan.</strong> Data pesan dan log tetap mengikuti retensi
            pada Kebijakan Privasi (maksimal 30 hari, kecuali diminta lebih lama). Kamu dapat
            menarik persetujuan penggunaan data demo untuk pelatihan model AI kapan saja
            melalui kanal privasi di bawah; penarikan tidak memengaruhi akun demo yang sudah
            dibuat, kecuali ditentukan lain oleh hukum.
          </p>
        </section>

        {/* 11. Ketersediaan Layanan */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            11. Ketersediaan Layanan
          </h2>
          <p className="mt-3">
            Kami berupaya menjaga ketersediaan layanan tetapi tidak menjamin bebas gangguan.
            PintaSend tidak bertanggung jawab atas kerugian tidak langsung akibat keterlambatan
            atau kegagalan pengiriman pesan.
          </p>
          <p className="mt-3">
            PintaSend tidak bertanggung jawab atas perubahan kebijakan, tarif, atau layanan
            yang ditetapkan Meta Platforms, Inc. atau WhatsApp LLC, termasuk perubahan yang
            memengaruhi pengiriman pesan atau biaya yang harus dibayar Pengguna kepada Meta.
          </p>
        </section>

        {/* 12. Perubahan Ketentuan */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            12. Perubahan Ketentuan
          </h2>
          <p className="mt-3">
            PintaSend berhak mengubah ketentuan ini sewaktu-waktu. Perubahan material akan
            diberitahukan melalui email atau notifikasi di dashboard setidaknya 7 hari sebelum
            berlaku efektif. Penggunaan layanan setelah perubahan berlaku merupakan
            penerimaan atas ketentuan yang diperbarui.
          </p>
        </section>

        {/* 13. Hukum yang Berlaku */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">
            13. Hukum yang Berlaku &amp; Penyelesaian Sengketa
          </h2>
          <p className="mt-3">
            Ketentuan ini tunduk pada hukum Republik Indonesia (UU No. 11/2008 tentang ITE
            sebagaimana diubah, PP No. 71/2019 tentang PSTE, Permenkominfo No. 5/2020, dan
            UU No. 27/2022 tentang Pelindungan Data Pribadi). Sengketa diselesaikan melalui
            musyawarah; bila gagal, melalui pengadilan negeri yang berwenang.
          </p>
        </section>

        {/* 14. Kontak */}
        <section>
          <h2 className="font-display text-lg font-semibold text-fg">14. Kontak</h2>
          <p className="mt-3">
            Pertanyaan, laporan pelanggaran, atau permintaan terkait ketentuan ini:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Umum:{" "}
              <a
                href="mailto:halo@pintasend.id"
                className="text-accent-bright hover:underline"
              >
                halo@pintasend.id
              </a>
            </li>
            <li>
              Pelaporan konten ilegal:{" "}
              <a
                href="mailto:report@pintasend.id"
                className="text-accent-bright hover:underline"
              >
                report@pintasend.id
              </a>
            </li>
            <li>
              Privasi &amp; Data Pribadi:{" "}
              <a
                href="mailto:privacy@satupintudigital.co.id"
                className="text-accent-bright hover:underline"
              >
                privacy@satupintudigital.co.id
              </a>
            </li>
          </ul>
        </section>
      </div>
    </main>
  );
}
