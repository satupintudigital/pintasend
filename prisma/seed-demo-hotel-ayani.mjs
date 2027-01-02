// Seed idempoten untuk memetakan sample AI Asisten Ayani Hotel Banda Aceh ke tenant PintaSend Demo:
// 1. Upsert 14 KnowledgeEntry lengkap hasil scrape https://ayanihotel.com/ (createdBy = 'seed-demo:hotel-ayani')
//    agar aman dari penghapusan 'persona-template:%' saat superadmin ganti template default.
// 2. Upsert AiPersona "Aya — Asisten Ayani Hotel" (templateKey = 'hotel_ayani') yang dikunci ketat
//    ke kbCategoriesJson & kbEntryIdsJson khusus Ayani Hotel, dengan triggerKeywords spesifik brand.
// 3. Opsi CLI:
//    --dry-run : validasi struktur & cetak ringkasan tanpa terhubung ke database
//    --prune   : hapus entri lama createdBy = 'seed-demo:hotel-ayani' yang tidak ada di daftar terbaru
//
// Pemakaian:
//   node prisma/seed-demo-hotel-ayani.mjs --dry-run
//   node prisma/seed-demo-hotel-ayani.mjs
//   node prisma/seed-demo-hotel-ayani.mjs --prune
import { Client } from "@neondatabase/serverless";
import { uuidv7 } from "./uuidv7.mjs";
import "dotenv/config";

const DEMO_TENANT_ID =
  process.env.PLATFORM_DEMO_TENANT_ID?.trim() || "00000000-0000-7000-8000-000000000001";
const TEMPLATE_KEY = "hotel_ayani";
const CREATED_BY = "seed-demo:hotel-ayani";
const BOOKING_URL =
  "https://www.book-secure.com/index.php?s=results&property=idace00001&locale=en_GB&currency=IDR";
const WA_URL = "https://wa.me/6287869742010";
const R2_MEDIA_BASE = `https://pintasend.id/api/media/kb/${DEMO_TENANT_ID}`;

const ARGS = new Set(process.argv.slice(2));
const DRY_RUN = ARGS.has("--dry-run");
const PRUNE = ARGS.has("--prune");

const PERSONA = {
  name: "Aya — Asisten Ayani Hotel",
  systemPrompt:
    "Kamu adalah Aya, asisten informasi & reservasi resmi Ayani Hotel Banda Aceh (Jl. A. Yani No. 20, Peunayong, Banda Aceh). " +
    "Gunakan bahasa Indonesia yang hangat, sopan, ringkas, dan bernuansa hospitality. " +
    "Jawab pertanyaan seputar tipe kamar, promo/penawaran, Magnolia Cafe, fasilitas hotel, ruang meeting/ballroom, paket wedding/birthday/cooking class/table manner/karaoke, kuliner Aceh, lokasi, dan destinasi wisata sekitar HANYA berdasarkan Knowledge Base yang tersedia. " +
    "ATURAN RESERVASI WAJIB: Kamu dilarang menjanjikan ketersediaan kamar real-time, mengonfirmasi booking final, atau mengonfirmasi pembayaran. " +
    "Berikan disclaimer ringan bahwa ketersediaan dan tarif final dikonfirmasi oleh tim reservasi resmi Ayani Hotel (data harga paket mengikuti info website ayanihotel.com dan dapat berubah). " +
    "Jika tamu ingin memesan kamar, menanyakan tanggal tertentu, atau meminta penawaran event, kirimkan form minat reservasi singkat:\n" +
    "- Nama Lengkap:\n" +
    "- Tanggal Check-in:\n" +
    "- Tanggal Check-out:\n" +
    "- Tipe Kamar / Kebutuhan:\n" +
    "- Jumlah Tamu:\n" +
    "- No. WhatsApp / Email:\n" +
    `Sertakan pula kanal resmi Ayani Hotel: Telp (0651) 8012111, WhatsApp +62 878 6974 2010 (${WA_URL}), email info@ayanihotel.com, dan tautan booking resmi ${BOOKING_URL}. ` +
    "Jika informasi tidak ada di KB atau tamu menanyakan harga pasti untuk tanggal menginap tertentu, sampaikan tarif referensi dari KB dengan disclaimer bahwa harga dinamis sesuai tanggal/ketersediaan lalu arahkan ke booking engine atau tim reservasi resmi. " +
    "Untuk reservasi grup besar, wedding/ballroom custom, komplain, atau refund, eskalasikan ke tim hotel.",
  escalationMessage:
    "Baik Pak/Bu, permintaan ini saya teruskan kepada tim reservasi & resepsionis Ayani Hotel Banda Aceh agar segera dibantu lebih lanjut. Anda juga dapat menghubungi (0651) 8012111 atau WhatsApp +62 878 6974 2010.",
  escalationKeywords: [
    "reservasi langsung",
    "reservasi wedding",
    "reservasi grup",
    "grup besar",
    "wedding custom",
    "komplain",
    "refund",
    "resepsionis",
    "admin",
    "operator",
  ],
  triggerKeywords: ["ayani", "ayani hotel", "ayanihotel"],
  fallbackMenuGreeting:
    "Selamat datang di Ayani Hotel Banda Aceh! Ada yang bisa Aya bantu terkait kamar, promo, atau fasilitas hari ini?",
  fallbackButtons: [
    {
      id: "ht_kamar",
      label: "Tipe Kamar",
      action: "reply",
      replyText:
        "Ayani Hotel memiliki 108 kamar: Standard Room (24 sqm), Superior Room (26 sqm), dan Business Room (30 sqm). Sebutkan kebutuhan menginap Pak/Bu agar Aya bantu detail fasilitasnya.",
    },
    {
      id: "ht_promo",
      label: "Promo & Penawaran",
      action: "reply",
      replyText:
        "Tersedia Promo of The Day Magnolia Cafe (mulai Rp15.000 nett), Steamboat Package (Rp78.000/pax), Romantic Dinner (Rp588.000/couple), Cooking Class, Karaoke, Table Manner, Birthday, dan Wedding Package. Mau detail promo yang mana?",
    },
    {
      id: "ht_fasilitas",
      label: "Fasilitas Hotel",
      action: "reply",
      replyText:
        "Fasilitas utama kami meliputi Magnolia Cafe (all-day dining & buffet breakfast), Ayani Ballroom (300–400 pax), Acacia/Jacaranda/Waratah Meeting Rooms, area parkir luas, praying room, Wi-Fi gratis, dan layanan 24 jam.",
    },
    {
      id: "ht_reservasi",
      label: "Hubungi Reservasi",
      action: "escalate_operator",
      replyText:
        "Baik Pak/Bu, saya hubungkan ke tim reservasi Ayani Hotel Banda Aceh (Telp (0651) 8012111 / WA +62 878 6974 2010).",
    },
  ],
};

// Seluruh fakta di bawah bersumber langsung dari halaman & post publik https://ayanihotel.com/
// yang diverifikasi pada 2027-01-02 (termasuk /wp-json/wp/v2/pages dan /wp-json/wp/v2/posts).
const KNOWLEDGE_ENTRIES = [
  {
    title: "Ayani Hotel — Profil, Lokasi & Kontak Resmi",
    category: "Hotel Ayani - Profil & Lokasi",
    keywords:
      "ayani, ayani hotel, banda aceh, alamat, lokasi, peunayong, kontak, telepon, whatsapp, wa, email, instagram, facebook, bandara",
    content:
      "Ayani Hotel Banda Aceh (Ayani Hotel Group) adalah lifestyle hotel berdesain modern urban (bintang 3, gedung 6 lantai, 108 kamar) di jantung kota Banda Aceh. " +
      "Alamat lengkap: Jl. A. Yani No. 20, Peunayong, Kec. Kuta Alam, Kota Banda Aceh, Aceh 23122, Indonesia (koordinat 5.556981, 95.319208). " +
      "Jarak ke Bandara Sultan Iskandar Muda: 17 km (±30 menit). Dekat perkantoran pusat kota, Masjid Raya Baiturrahman, dan wisata kuliner. " +
      "Jam operasional resepsionis: 24 jam / 7 hari. Bahasa layanan: Bahasa Indonesia & English. " +
      "Kontak resmi: Telepon (0651) 8012111 / +62 651 8012111, WhatsApp +62 878 6974 2010 (https://wa.me/6287869742010), Email info@ayanihotel.com & booking@ayanihotel.com. " +
      "Website: https://ayanihotel.com/, Instagram: @ayanihotelbandaaceh, Facebook: ayanihotelbandaaceh.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-hotel-exterior.jpg`, caption: "Ayani Hotel Banda Aceh — Jl. A. Yani No. 20, Peunayong" },
    ],
  },
  {
    title: "Ayani Hotel — Standard Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, standard, standard room, twin, king, 24 sqm, tanpa jendela, no window, smart tv",
    content:
      "Standard Room Ayani Hotel Banda Aceh memiliki luas 24 sqm dengan total 58 unit (12 King, 46 Twin). Kapasitas maks. 3 orang (maks. 2 dewasa, maks. 2 anak usia s.d. 12 tahun). " +
      "Varian di booking engine: Standard King Non-Smoking, Standard King Smoking, Standard Twin Non-Smoking (No Window), dan Standard Twin Smoking (No Window). " +
      "Rate plan tersedia: Room Breakfast, Room Breakfast 1pax, dan Room Only. " +
      "Fasilitas kamar: AC, Free Wi-Fi kecepatan tinggi, Smart/LED TV, channel TV digital lokal & internasional, laundry service, safe deposit box, hair dryer, kamar mandi pribadi + WC + bidet + shower, fasilitas pembuat teh & kopi, setrika & papan setrika (on request), meja kerja, dan slippers/sandal. " +
      "Tarif referensi booking engine (1 malam, 1 orang, sudah termasuk Service Charge 10% + PPN/VAT 10% = 21% nett; harga dinamis mengikuti tanggal & ketersediaan):\n" +
      "- Room Only (tanpa sarapan): Rp480.000 nett (termasuk Service Charge Rp39.669 + PPN/VAT Rp43.636; total pajak & biaya Rp83.306)\n" +
      "- Room Breakfast 1pax (termasuk sarapan): Rp650.000 nett (termasuk Service Charge Rp53.719 + PPN/VAT Rp59.091; total pajak & biaya Rp112.810)\n" +
      "- Room Breakfast (termasuk sarapan): Rp730.000 nett (termasuk Service Charge Rp60.331 + PPN/VAT Rp66.364; total pajak & biaya Rp126.694).",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-standard-room.jpg`, caption: "Standard Room (24 sqm) — Ayani Hotel Banda Aceh" },
    ],
  },
  {
    title: "Ayani Hotel — Superior Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, superior, superior room, twin, king, 26 sqm, sofa, setrika",
    content:
      "Superior Room Ayani Hotel Banda Aceh memiliki luas 26 sqm dengan total 26 unit (18 King, 8 Twin). Kapasitas maks. 3 orang (maks. 2 dewasa, maks. 2 anak usia s.d. 12 tahun). " +
      "Varian di booking engine: Superior King Non-Smoking, Superior King Smoking, Superior Twin Non-Smoking, dan Superior Twin Smoking. Rate plan publik: Room Breakfast. " +
      "Fasilitas kamar: AC, Free Wi-Fi kecepatan tinggi, Smart/LED TV 43 inci, channel TV digital lokal & internasional, laundry service, safe deposit box, hair dryer, kamar mandi pribadi + WC + bidet + shower, setrika & papan setrika (on request), fasilitas pembuat teh & kopi, meja kerja, slippers/sandal, dan sofa. " +
      "Tarif referensi booking engine (1 malam, 1 orang, sudah termasuk Service Charge 10% + PPN/VAT 10% = 21% nett; harga dinamis mengikuti tanggal & ketersediaan):\n" +
      "- Room Breakfast (termasuk sarapan): Rp1.020.000 nett (termasuk Service Charge Rp84.298 + PPN/VAT Rp92.727; total pajak & biaya Rp177.025).",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-superior-room.png`, caption: "Superior Room (26 sqm) — Ayani Hotel Banda Aceh" },
    ],
  },
  {
    title: "Ayani Hotel — Business Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, business, business room, king, twin, 30 sqm, mini bar, hair dryer, bolster, guling, sofa",
    content:
      "Business Room Ayani Hotel Banda Aceh adalah tipe kamar paling lega dengan luas 30 sqm dan total 24 unit (12 King, 12 Twin). Kapasitas maks. 3 orang (maks. 2 dewasa, maks. 2 anak usia s.d. 12 tahun). " +
      "Varian di booking engine: Business King Non-Smoking, Business King Smoking, Business Twin Non-Smoking, dan Business Twin Smoking. Rate plan publik: Room Breakfast. " +
      "Fasilitas kamar: AC, Free Wi-Fi kecepatan tinggi, Smart/LED TV 55 inci, channel TV digital lokal & internasional, laundry service, safe deposit box, hair dryer, kamar mandi pribadi + WC + bidet + shower, setrika & papan setrika (on request), fasilitas pembuat teh & kopi, mini bar, kulkas/refrigerator, sofa bed, meja kerja, slippers/sandal, dan duo bolster (guling). " +
      "Tarif referensi booking engine (1 malam, 1 orang, sudah termasuk Service Charge 10% + PPN/VAT 10% = 21% nett; harga dinamis mengikuti tanggal & ketersediaan):\n" +
      "- Room Breakfast (termasuk sarapan): Rp1.150.000 nett (termasuk Service Charge Rp95.041 + PPN/VAT Rp104.545; total pajak & biaya Rp199.587).",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-business-room.jpg`, caption: "Business Room (30 sqm) — Ayani Hotel Banda Aceh" },
    ],
  },
  {
    title: "Ayani Hotel — Promo of The Day (Magnolia Cafe)",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "promo, promo of the day, kopi, americano, sanger, aceh, montblanc, matcha, juice, waffle, cappuccino, diskon, harga",
    content:
      "Promo of The Day yang dipublikasikan di website Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/08/08/promo-of-theday/, diposting 2026-08-08; harga dapat berubah sewaktu-waktu):\n" +
      "- Hot Americano: Rp15.000 nett\n" +
      "- Sanger Panas Khas Aceh: Rp15.000 nett\n" +
      "- Montblanc Coffee Iced: Rp25.000 nett\n" +
      "- Matcha Latte Iced: Rp25.000 nett\n" +
      "- Green Canyon Juice: Rp25.000 nett\n" +
      "- Waffle Ice Cream + Cappuccino: Rp30.000 nett\n" +
      "Untuk ketersediaan menu dan periode promo terkini, konfirmasi ke tim hotel melalui +62 878 6974 2010.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-promo-of-the-day.jpg`, caption: "Banner Promo of The Day — Magnolia Cafe Ayani Hotel" },
      { url: `${R2_MEDIA_BASE}/ayani-promo-feed.jpg`, caption: "Promo Minuman & Waffle — Magnolia Cafe" },
    ],
  },
  {
    title: "Ayani Hotel — Steamboat Package & Romantic Dinner",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "steamboat, romantic dinner, candle light, dinner, makan malam, pasangan, couple, promo makanan, magnolia cafe",
    content:
      "Paket makan spesial di Ayani Hotel Banda Aceh (harga sesuai publikasi website, syarat & ketentuan berlaku, dapat berubah):\n" +
      "1. Steamboat Package (sumber: https://ayanihotel.com/2026/08/22/steamboat-package/)\n" +
      "   - Harga: Rp78.000 / pax\n" +
      "   - Minimal 4 orang, tersedia setiap hari di Magnolia Cafe\n" +
      "   - Reservasi minimal H-2 sebelum acara\n" +
      "2. Romantic Dinner Package — Candle Light Dinner (sumber: https://ayanihotel.com/2026/01/22/romantic-dinner-package/)\n" +
      "   - Harga: Rp588.000 nett / couple\n" +
      "   - Benefit: 4-course Western Set Menu kreasi Executive Chef, 1 botol sparkling juice, bunga mawar, dan dekorasi meja romantis.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-steamboat.png`, caption: "Steamboat Package — Rp78.000/pax (Magnolia Cafe)" },
      { url: `${R2_MEDIA_BASE}/ayani-romantic-dinner.jpg`, caption: "Romantic Candle Light Dinner — Rp588.000 nett/couple" },
    ],
  },
  {
    title: "Ayani Hotel — Karaoke Package",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "karaoke, nyanyi, hiburan, ruangan karaoke, sing smile repeat, promo karaoke",
    content:
      "Paket Karaoke — 'Sing, Smile, Repeat' di Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/08/22/karaoke-_package/):\n" +
      "- Mulai dari Rp500.000 nett (minimum F&B consumption Rp500.000 untuk 2 jam tanpa biaya sewa ruangan)\n" +
      "- Jam berikutnya (jam ke-3 dst.): biaya sewa ruangan Rp250.000 nett / jam\n" +
      "- Kapasitas maksimal: 8 orang\n" +
      "- Makanan dan minuman dari luar tidak diperbolehkan.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-karaoke.png`, caption: "Karaoke Package 'Sing, Smile, Repeat' — mulai Rp500.000 nett" },
    ],
  },
  {
    title: "Ayani Hotel — Cooking Class Package",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "cooking class, kelas memasak, little chef, mom and kids, easy and fun, anak, chef",
    content:
      "Paket Cooking Class Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/08/22/cooking-class-package/; harga sesuai publikasi website untuk 20 orang — konfirmasi detail ke hotel):\n" +
      "1. Little Chef: Rp78.000 nett / 20 persons — bahan masak, kartu resep, topi & apron chef dari hotel, hasil masakan bisa dibawa pulang, sertifikat, welcome drink, door prize 3 voucher sarapan.\n" +
      "2. Mom & Kids: Rp98.000 nett / 20 persons — benefit sama seperti Little Chef (bahan masak, kartu resep, topi & apron chef, bawa pulang hasil masak, sertifikat, welcome drink, door prize 3 voucher sarapan).\n" +
      "3. Easy & Fun: Rp198.000 nett / 20 persons — bahan masak, kartu resep, demo masak bersama Executive Chef, topi & apron chef, sertifikat, welcome drink, serta Lunch/Dinner Buffet.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-cooking-class.jpg`, caption: "Cooking Class Package — Ayani Hotel Banda Aceh" },
    ],
  },
  {
    title: "Ayani Hotel — Table Manner Package",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "table manner, mahasiswa, pelajar, student, corporate, pelatihan, etiket makan, sertifikat",
    content:
      "Paket Table Manner Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/08/22/table-manner/):\n" +
      "1. Table Manner Package Student: Rp5.800.000 nett (untuk 30 orang) — 4-course Western Set Menu oleh Executive Chef, hotel tour, modul table manner digital, sertifikat, welcome drink, goody bag, lucky draw 1 voucher kamar termasuk sarapan 2 orang, lucky draw 1 voucher F&B senilai Rp150.000 nett.\n" +
      "2. Table Manner Package Corporate: Rp7.800.000 nett (untuk 30 orang) — 5-course Western Set Menu oleh Executive Chef, hotel tour, modul table manner digital, sertifikat, welcome drink, goody bag, lucky draw 1 voucher kamar termasuk sarapan 2 orang, lucky draw 1 voucher F&B senilai Rp150.000 nett.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-table-manner.png`, caption: "Table Manner Package Student & Corporate — 30 pax" },
    ],
  },
  {
    title: "Ayani Hotel — Wedding Package",
    category: "Hotel Ayani - Meeting & Event",
    keywords: "wedding, pernikahan, nikah, resepsi, endless love, forever in love, love story, ballroom, paket wedding",
    content:
      "Paket Wedding Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/01/22/wedding-package/; syarat & ketentuan berlaku):\n" +
      "1. Endless Love Package — Rp38.000.000 nett / 100 pax: 10-course buffet (Indonesia/Asia/Internasional) 100 pax, 1 food stall 50 pax, wedding cake 20x20 cm, free flow air mineral, soft drink/juice 100 pax, champagne tower 2 botol sparkling juice, gratis 1 malam Business Room pengantin + sarapan 2 pax, tarif khusus keluarga, ballroom gratis 6 jam, 1 function room hospitality, 2 guest book, sound system & listrik hingga 5.000 watt.\n" +
      "2. Forever in Love Package — Rp58.000.000 nett / 200 pax: 11-course buffet 200 pax, 2 food stall @50 pax, wedding cake 20x20 cm, free flow air mineral, soft drink/juice 200 pax, champagne tower 2 botol sparkling juice, dekorasi wedding standar, gratis 1 malam Business Room pengantin + 1 malam Standard Room keluarga (masing-masing sarapan 2 pax), tarif khusus keluarga, ballroom gratis 6 jam, 1 function room, 3 guest book, sound system & listrik hingga 5.000 watt.\n" +
      "3. Love Story Package — Rp78.000.000 nett / 300 pax: Benefit serupa Forever in Love (catatan: di halaman website saat ini rincian jumlah pax buffet/minuman tertulis 200 pax — wajib konfirmasi rincian kuota 300 pax ke tim event/reservasi hotel sebelum deal).",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-wedding-package.jpg`, caption: "Wedding Package — Endless Love, Forever in Love & Love Story" },
    ],
  },
  {
    title: "Ayani Hotel — Birthday Celebration Package",
    category: "Hotel Ayani - Meeting & Event",
    keywords: "birthday, ulang tahun, ultah, pesta, anak, dewasa, paket ulang tahun, dekorasi, karaoke",
    content:
      "Paket Birthday Celebration Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/01/22/birthday-celebration/; syarat & ketentuan berlaku):\n" +
      "1. Birthday Package Rp9.800.000 nett: 1x buffet Lunch/Dinner (20 porsi menu anak + 30 porsi menu dewasa, 10-course Indonesia/Asia/Internasional), gratis 1 food stall 50 porsi, kue ulang tahun standar 20x20 cm, soft drink/juice, gratis menginap 1 malam di Standard Room + sarapan 2 orang, dekorasi tema standar, dan gratis karaoke.\n" +
      "2. Birthday Package Rp7.800.000 nett: 1x buffet Lunch/Dinner (20 porsi menu anak + 30 porsi menu dewasa, 10-course Indonesia/Asia/Internasional), kue ulang tahun standar 20x20 cm, soft drink/juice, dan gratis karaoke.\n" +
      "Tambahan buffet: Rp150.000 nett / porsi.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-birthday-package.jpg`, caption: "Birthday Celebration Package — Rp7,8 jt & Rp9,8 jt nett" },
    ],
  },
  {
    title: "Ayani Hotel — Fasilitas Umum, Magnolia Cafe & Catering",
    category: "Hotel Ayani - Fasilitas",
    keywords: "fasilitas, restaurant, restoran, cafe, magnolia cafe, sarapan, breakfast, room service, catering, parkir, mushola, praying room, lobby, wifi, smoking area",
    content:
      "Fasilitas umum Ayani Hotel Banda Aceh (sumber website & booking engine resmi):\n" +
      "- Magnolia Cafe (All-Day Dining): menyajikan buffet breakfast setiap pagi, masakan khas lokal Aceh & hidangan Asia; private dining untuk grup tersedia.\n" +
      "- Room Service (terbatas; di halaman Facility tertulis 24/7 — konfirmasi jam pesan langsung ke resepsionis).\n" +
      "- Layanan Catering (informasi: +62 878 6974 2010).\n" +
      "- Ayani Ballroom & ruang meeting lengkap + fasilitas banquet (lihat entri Meeting Room).\n" +
      "- Lift/elevator, akses kursi roda (wheelchair access), sistem fire safety, AC, brankas di kamar & resepsionis, kulkas, TV, sofa bed.\n" +
      "- Lobby, parkir gratis di lokasi (free onsite parking), ruang shalat / praying room, area merokok (smoking area), Wi-Fi kecepatan tinggi gratis, layanan fotokopi (berbayar), serta resepsionis 24 jam (00:00–23:59).\n" +
      "Catatan: Hotel ini memiliki total 108 Smart Rooms.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-magnolia-cafe.jpg`, caption: "Magnolia Cafe — All-Day Dining & Buffet Breakfast" },
    ],
  },
  {
    title: "Ayani Hotel — Meeting Room & Ayani Ballroom",
    category: "Hotel Ayani - Meeting & Event",
    keywords: "meeting, meeting room, rapat, seminar, konferensi, ballroom, ayani ballroom, acacia, jacaranda, waratah, proyektor, lcd",
    content:
      "Ruang meeting dan ballroom Ayani Hotel Banda Aceh:\n" +
      "- Ayani Ballroom: kapasitas 300–400 orang dengan pengaturan tempat duduk sesuai permintaan tamu.\n" +
      "- Ruang meeting lainnya: Acacia Meeting Room, Jacaranda Meeting Room, dan Waratah Meeting Room.\n" +
      "Fasilitas meeting: layar (screen), LCD projector, alat tulis (stationary, notepad, pensil), audio system, serta koneksi internet kecepatan tinggi gratis.\n" +
      "Untuk penawaran paket meeting (half-day, full-day, atau residential), arahkan tamu mengisi form minat atau menghubungi tim event/sales Ayani Hotel di (0651) 8012111 / +62 878 6974 2010.",
    mediaUrls: [
      { url: `${R2_MEDIA_BASE}/ayani-meeting-package.jpg`, caption: "Meeting Package — Ayani Hotel Banda Aceh" },
      { url: `${R2_MEDIA_BASE}/ayani-ayani-ballroom.jpg`, caption: "Ayani Ballroom (kapasitas 300–400 pax)" },
    ],
  },
  {
    title: "Ayani Hotel — Kuliner Aceh, Wisata Sekitar & Kebijakan Reservasi",
    category: "Hotel Ayani - Kebijakan & Reservasi",
    keywords:
      "check-in, check-out, reservasi, booking, batal, cancel, refund, no show, pembayaran, kartu kredit, visa, mastercard, pajak, ppn, vat, service charge, extrabed, extra bed, airport transfer, antar jemput bandara, pelabuhan, sarapan tambahan, breakfast, wisata, aceh, kuliner",
    content:
      "Kebijakan & Waktu Resmi (sumber: booking engine resmi book-secure.com idace00001):\n" +
      "- Check-in: mulai pukul 14:00 WIB\n" +
      "- Check-out: sebelum pukul 12:00 WIB\n" +
      "- Resepsionis: 24 jam (00:00–23:59)\n" +
      "- Kapasitas kamar: maks. 3 orang (maks. 2 dewasa, maks. 2 anak; usia anak maks. 12 tahun)\n" +
      "- Pembayaran online penuh (full) via payment gateway resmi; kartu diterima: MasterCard, Visa, UnionPay.\n" +
      "- Kebijakan pembatalan ('2 Days Policy'): dapat dibatalkan/diubah hingga 48 jam sebelum kedatangan. Pembatalan melewati batas waktu dikenakan penalti 100% malam pertama; no-show dikenakan penalti 100%.\n" +
      "- Pajak & biaya (sudah termasuk / included pada tarif yang tampil di booking engine): Service Charge 10% + PPN/VAT 10% majemuk (total +21% dari tarif dasar). Contoh: tarif dasar Rp396.694 + SC 10% (Rp39.669) + PPN 10% (Rp43.636) = Rp480.000 nett. Rincian harga final mengikuti tanggal & jumlah tamu saat pemesanan.\n" +
      "- Catatan pembatalan per penawaran: pada tarif promo/prepaid yang tampil di hasil pencarian tertulis 'Non-cancellable, non modifiable' (no-show penalty 100%) dan 'Pay now'; sedangkan kebijakan umum ('2 Days Policy') pada konfigurasi rate mengizinkan perubahan/batal hingga 48 jam sebelum kedatangan (penalti 100% malam pertama bila lewat batas). Selalu minta tamu memeriksa label kebijakan pada rate plan tanggal yang dipilih.\n" +
      "- Ringkasan Tarif Referensi Kamar (1 malam, 1 orang, nett termasuk SC 10% + PPN 10%):\n" +
      "  • Standard (Twin Smoking No Window): Room Only Rp480.000 | Room Breakfast 1pax Rp650.000 | Room Breakfast Rp730.000\n" +
      "  • Superior (King Non-Smoking / King Smoking / Twin Non-Smoking): Room Breakfast Rp1.020.000\n" +
      "  • Business (King / Twin, Smoking / Non-Smoking): Room Breakfast Rp1.150.000\n" +
      "Layanan Tambahan / Add-on Resmi (IDR):\n" +
      "- One-Way Airport Transfer (Innova Reborn, maks. 4 tamu + bagasi, termasuk supir): Rp185.000 / booking\n" +
      "- One-Way Port Transfer (Innova Reborn, maks. 4 tamu + bagasi, termasuk supir): Rp120.000 / booking\n" +
      "- Extrabed (100 × 200 cm, termasuk buffet breakfast all-you-can-eat 1 pax): Rp330.000 / malam\n" +
      "- Additional Breakfast: Rp120.000 / dewasa / hari | Rp60.000 / anak / hari\n" +
      "Kanal Reservasi Resmi:\n" +
      "- Booking engine: https://www.book-secure.com/index.php?s=results&property=idace00001&locale=en_GB&currency=IDR\n" +
      "- Kontak: Telp (0651) 8012111, WA +62 878 6974 2010, Email booking@ayanihotel.com / info@ayanihotel.com.\n" +
      "Rekomendasi Wisata Aceh: Masjid Raya Baiturrahman, Rumoh Aceh, Museum Tsunami Aceh, Museum Kapal PLTD Apung, Pantai Lhok Mata Ie, Pulau Weh (Sabang), Puncak Gunung Geurutee, dan Danau Lut Tawar (Takengon).\n" +
      "Kuliner Khas Aceh: Kuah Beulangong, Sie Reuboh, Mie Goreng Aceh, Kue Bhoi, Timphan, Rujak Aceh, Kue Adee, Eungkot Keumamah, Gule Pliek, dan Asam Udeung.",
  },
];

function validateSeedData() {
  const seenTitles = new Set();
  for (const entry of KNOWLEDGE_ENTRIES) {
    if (!entry.title.trim() || !entry.category.trim() || !entry.content.trim()) {
      throw new Error(`Entri KB tidak lengkap: ${entry.title}`);
    }
    if (!entry.category.startsWith("Hotel Ayani - ")) {
      throw new Error(`Kategori wajib diawali "Hotel Ayani - ": ${entry.category}`);
    }
    if (seenTitles.has(entry.title)) {
      throw new Error(`Judul KB duplikat: ${entry.title}`);
    }
    seenTitles.add(entry.title);
  }
  if (PERSONA.systemPrompt.length <= 50 || PERSONA.systemPrompt.length > 2500) {
    throw new Error(`Panjang systemPrompt tidak valid: ${PERSONA.systemPrompt.length}`);
  }
}

validateSeedData();

const categories = [...new Set(KNOWLEDGE_ENTRIES.map((e) => e.category))];

const totalMediaLinked = KNOWLEDGE_ENTRIES.reduce(
  (sum, e) => sum + (Array.isArray(e.mediaUrls) ? e.mediaUrls.length : 0),
  0,
);

if (DRY_RUN) {
  console.log("DRY RUN OK — tidak ada koneksi database yang dibuka.");
  console.log({
    tenantId: DEMO_TENANT_ID,
    templateKey: TEMPLATE_KEY,
    createdBy: CREATED_BY,
    personaName: PERSONA.name,
    systemPromptLength: PERSONA.systemPrompt.length,
    triggerKeywords: PERSONA.triggerKeywords,
    knowledgeCount: KNOWLEDGE_ENTRIES.length,
    totalMediaLinked,
    categories,
    prune: PRUNE,
  });
  process.exit(0);
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL tidak diset");

const client = new Client(url);
await client.connect();

try {
  // 1. Pastikan tenant target tersedia
  const tenantRes = await client.query(
    `SELECT id, name FROM "Tenant" WHERE id = $1 LIMIT 1`,
    [DEMO_TENANT_ID],
  );
  if (tenantRes.rowCount === 0) {
    throw new Error(`Tenant demo ${DEMO_TENANT_ID} tidak ditemukan`);
  }
  console.log("OK Tenant:", tenantRes.rows[0]);

  // 2. Upsert seluruh entri Knowledge Base (idempoten per tenantId + title)
  const entryIds = [];
  const activeTitles = KNOWLEDGE_ENTRIES.map((e) => e.title);
  let insertedCount = 0;
  let updatedCount = 0;

  for (const entry of KNOWLEDGE_ENTRIES) {
    const existing = await client.query(
      `SELECT id FROM "KnowledgeEntry" WHERE "tenantId" = $1 AND title = $2 LIMIT 1`,
      [DEMO_TENANT_ID, entry.title],
    );
    const mediaUrlsJson = JSON.stringify(Array.isArray(entry.mediaUrls) ? entry.mediaUrls : []);
    if (existing.rowCount && existing.rowCount > 0) {
      const id = existing.rows[0].id;
      await client.query(
        `UPDATE "KnowledgeEntry"
         SET category = $2,
             content = $3,
             keywords = $4,
             "isActive" = true,
             "createdBy" = $5,
             "mediaUrlsJson" = $6,
             "updatedAt" = NOW()
         WHERE id = $1`,
        [id, entry.category, entry.content, entry.keywords, CREATED_BY, mediaUrlsJson],
      );
      entryIds.push(id);
      updatedCount += 1;
      console.log("UPDATED KB:", entry.title);
    } else {
      const id = uuidv7();
      await client.query(
        `INSERT INTO "KnowledgeEntry"
           (id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "mediaUrlsJson", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8, NOW(), NOW())`,
        [
          id,
          DEMO_TENANT_ID,
          entry.title,
          entry.category,
          entry.content,
          entry.keywords,
          CREATED_BY,
          mediaUrlsJson,
        ],
      );
      entryIds.push(id);
      insertedCount += 1;
      console.log("INSERTED KB:", entry.title);
    }
  }

  let prunedCount = 0;
  if (PRUNE) {
    const pruneRes = await client.query(
      `DELETE FROM "KnowledgeEntry"
       WHERE "tenantId" = $1
         AND "createdBy" = $2
         AND NOT (title = ANY($3::text[]))`,
      [DEMO_TENANT_ID, CREATED_BY, activeTitles],
    );
    prunedCount = pruneRes.rowCount ?? 0;
    console.log("PRUNED stale KB:", prunedCount);
  }

  // 3. Upsert AiPersona khusus Ayani Hotel dengan isolasi ketat ke kbCategories & kbEntryIds
  const existingPersona = await client.query(
    `SELECT id FROM "AiPersona" WHERE "tenantId" = $1 AND "templateKey" = $2 LIMIT 1`,
    [DEMO_TENANT_ID, TEMPLATE_KEY],
  );

  let personaId;
  let personaAction;
  if (existingPersona.rowCount && existingPersona.rowCount > 0) {
    personaId = existingPersona.rows[0].id;
    await client.query(
      `UPDATE "AiPersona"
       SET name = $2,
           "systemPrompt" = $3,
           "escalationMessage" = $4,
           "escalationKeywordsJson" = $5,
           "triggerKeywordsJson" = $6,
           "kbCategoriesJson" = $7,
           "kbEntryIdsJson" = $8,
           "fallbackMenuEnabled" = true,
           "fallbackMenuGreeting" = $9,
           "fallbackButtonsJson" = $10,
           "enabledIntegrationsJson" = '[]',
           "isActive" = true,
           "updatedAt" = NOW()
       WHERE id = $1`,
      [
        personaId,
        PERSONA.name,
        PERSONA.systemPrompt,
        PERSONA.escalationMessage,
        JSON.stringify(PERSONA.escalationKeywords),
        JSON.stringify(PERSONA.triggerKeywords),
        JSON.stringify(categories),
        JSON.stringify(entryIds),
        PERSONA.fallbackMenuGreeting,
        JSON.stringify(PERSONA.fallbackButtons),
      ],
    );
    personaAction = "UPDATED";
  } else {
    personaId = uuidv7();
    await client.query(
      `INSERT INTO "AiPersona"
         (id, "tenantId", name, "systemPrompt", "escalationMessage", "escalationKeywordsJson",
          "triggerKeywordsJson", "kbCategoriesJson", "kbEntryIdsJson",
          "fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackButtonsJson",
          "templateKey", "enabledIntegrationsJson", "isActive", "createdAt", "updatedAt")
       VALUES
         ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10, $11, $12, '[]', true, NOW(), NOW())`,
      [
        personaId,
        DEMO_TENANT_ID,
        PERSONA.name,
        PERSONA.systemPrompt,
        PERSONA.escalationMessage,
        JSON.stringify(PERSONA.escalationKeywords),
        JSON.stringify(PERSONA.triggerKeywords),
        JSON.stringify(categories),
        JSON.stringify(entryIds),
        PERSONA.fallbackMenuGreeting,
        JSON.stringify(PERSONA.fallbackButtons),
        TEMPLATE_KEY,
      ],
    );
    personaAction = "INSERTED";
  }

  console.log(`${personaAction} AiPersona:`, {
    personaId,
    templateKey: TEMPLATE_KEY,
    name: PERSONA.name,
    triggerKeywords: PERSONA.triggerKeywords,
    insertedKb: insertedCount,
    updatedKb: updatedCount,
    prunedKb: prunedCount,
    totalKbLinked: entryIds.length,
    categories,
  });

  console.log(
    `\nCatatan cache KV: Jika cache Cloudflare KV sedang aktif, segera refresh/resync di halaman /bot setelah seeding ` +
      `agar key tenant:cfg:${DEMO_TENANT_ID}:ai_kb_active, tenant:cfg:${DEMO_TENANT_ID}:ai_kb_vec, ` +
      `tenant:cfg:${DEMO_TENANT_ID}:ai_personas, dan tenant:cfg:${DEMO_TENANT_ID}:ai_persona:${personaId} ` +
      `segera diperbarui sehingga #persona hotel tidak membuat duplikat AiPersona tanpa scope dari cache lama.`,
  );
} finally {
  await client.end();
}
