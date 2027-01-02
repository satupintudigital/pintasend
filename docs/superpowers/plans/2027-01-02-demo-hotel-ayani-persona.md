# Ayani Hotel Demo Persona Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a verified Ayani Hotel Banda Aceh AI assistant template (`hotel_ayani`) and an idempotent database seed script mapping its complete scraped knowledge base and isolated `AiPersona` to the `PintaSend Demo` tenant.

**Architecture:** Extends the existing `personaTemplates.ts` catalog with a 9th reusable template (`hotel_ayani`, aliases `hotel`/`ayani`/`hospitality`) so superadmin can switch templates from `DemoPersonaSwitcherCard` or via `#persona hotel`/`#persona ayani` without pairing a new WhatsApp number. Separately, `prisma/seed-demo-hotel-ayani.mjs` seeds 14 verified KB entries under `createdBy = 'seed-demo:hotel-ayani'` (protected from `persona-template:%` wipes) and upserts an `AiPersona` scoped via `kbCategoriesJson` and `kbEntryIdsJson` with brand-specific `triggerKeywords` (`ayani`, `ayani hotel`, `ayanihotel`).

**Tech Stack:** TypeScript, Vitest, Node.js ESM (`.mjs`), `@neondatabase/serverless`, `dotenv/config`, existing `./uuidv7.mjs`

## Global Constraints

- Target demo tenant: `process.env.PLATFORM_DEMO_TENANT_ID?.trim() || "00000000-0000-7000-8000-000000000001"`.
- Source of truth for hotel data: verified public pages and posts from `https://ayanihotel.com/` fetched via `/wp-json/wp/v2/` on 2027-01-02 (Ayani Hotel Banda Aceh).
- Do NOT fabricate prices, discounts, check-in/out times not published on the website, or real-time room availability.
- Template field bounds enforced by `src/lib/ai/personaTemplates.test.ts`: `defaultName.length <= 80`, `systemPrompt.length > 50 && <= 2500`, `sampleKbEntries.length > 0 && <= 6`, `supportsCommerceConnector === false`, all `key` and `aliases` globally unique.
- Do NOT modify existing `persona-template:%` delete behavior or PintaSend SaaS KB entries.
- Do NOT touch unrelated modified files in the working tree when committing.
- Do NOT run the seed script against a live database without explicit user confirmation of `DATABASE_URL` target environment; `--dry-run` may be run freely.

## File Structure

- Modify: `src/lib/ai/personaTemplates.test.ts` — Update template count (`8` → `9`) and add tests for `hotel_ayani` aliases, guardrails, `#persona hotel`/`#persona ayani`, and `formatPersonaListReply("hotel_ayani")`.
- Modify: `src/lib/ai/personaTemplates.ts` — Add `"hotel_ayani"` to `PersonaTemplateKey`, update `ps_demo` button copy from `8` to `9` templates, and append the complete `hotel_ayani` template object.
- Create: `prisma/seed-demo-hotel-ayani.mjs` — Idempotent seed script storing 14 verified Ayani Hotel KB entries (`createdBy = 'seed-demo:hotel-ayani'`) and upserting the isolated `AiPersona` (`templateKey = 'hotel_ayani'`), supporting `--dry-run` and `--prune`.

---

### Task 1: Add `hotel_ayani` Template to `personaTemplates.ts` (TDD)

**Files:**
- Modify: `src/lib/ai/personaTemplates.test.ts`
- Modify: `src/lib/ai/personaTemplates.ts`

**Interfaces:**
- Consumes: `FallbackButtonItem` from `./buttonFallback`.
- Produces: `PersonaTemplateKey` union including `"hotel_ayani"`, template record accessible via `listPersonaTemplates()`, `getPersonaTemplateByKey("hotel_ayani")`, `resolvePersonaTemplateAlias("hotel" | "ayani" | "hospitality")`, `parsePersonaCommand("#persona hotel" | "#persona ayani")`, and `formatPersonaListReply("hotel_ayani")`.

- [ ] **Step 1: Update `src/lib/ai/personaTemplates.test.ts` with failing tests for `hotel_ayani`**

Update the file with these exact edits:

```ts
  it("exposes all 9 required templates with unique keys and aliases", () => {
    const templates = listPersonaTemplates();
    expect(templates).toHaveLength(9);
    const keys = new Set(templates.map((t) => t.key));
    expect(keys.size).toBe(9);
    const seenAliases = new Set<string>();
    for (const t of templates) {
      expect(t.defaultName.length).toBeGreaterThan(0);
      expect(t.defaultName.length).toBeLessThanOrEqual(80);
      expect(t.systemPrompt.length).toBeGreaterThan(50);
      expect(t.systemPrompt.length).toBeLessThanOrEqual(2500);
      expect(t.sampleKbEntries.length).toBeGreaterThan(0);
      expect(t.sampleKbEntries.length).toBeLessThanOrEqual(6);
      for (const alias of t.aliases) {
        expect(seenAliases.has(alias)).toBe(false);
        seenAliases.add(alias);
      }
    }
  });
```

Add the guardrail test block right after the medical guardrail test:

```ts
  it("enforces reservation disclaimer and official handoff on hotel_ayani template", () => {
    const t = getPersonaTemplateByKey("hotel_ayani");
    expect(t).not.toBeNull();
    expect(t!.supportsCommerceConnector).toBe(false);
    expect(t!.defaultName).toBe("Aya — Asisten Ayani Hotel");
    expect(t!.systemPrompt.toLowerCase()).toContain("ketersediaan");
    expect(t!.systemPrompt.toLowerCase()).toContain("check-in");
    expect(t!.systemPrompt.toLowerCase()).toContain("check-out");
    expect(t!.fallbackButtons).toHaveLength(4);
    expect(t!.fallbackButtons.some((b) => b.action === "escalate_operator")).toBe(true);
  });
```

Update alias and command/list assertions:

```ts
    expect(resolvePersonaTemplateAlias("HOTEL")?.key).toBe("hotel_ayani");
    expect(resolvePersonaTemplateAlias("ayani")?.key).toBe("hotel_ayani");
    expect(resolvePersonaTemplateAlias("hospitality")?.key).toBe("hotel_ayani");
```

```ts
    expect(parsePersonaCommand("#persona hotel")).toEqual({ type: "switch", alias: "hotel" });
    expect(parsePersonaCommand("#persona ayani")).toEqual({ type: "switch", alias: "ayani" });
```

```ts
    const hotelMsg = formatPersonaListReply("hotel_ayani");
    expect(hotelMsg).toContain("#persona hotel");
    expect(hotelMsg).toContain("Ayani Hotel & Hospitality (Aktif)");
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/personaTemplates.test.ts`  
Expected: FAIL — `templates` has length 8 instead of 9, `hotel_ayani` is `null`.

- [ ] **Step 3: Implement `hotel_ayani` template in `src/lib/ai/personaTemplates.ts`**

1. Extend `PersonaTemplateKey`:
```ts
export type PersonaTemplateKey =
  | "pintasend_saas"
  | "toko_online"
  | "pmb_kampus"
  | "booking_rs"
  | "booking_klinik"
  | "resto_kafe"
  | "properti"
  | "jasa_servis"
  | "hotel_ayani";
```

2. Update the `ps_demo` fallback button `replyText`:
```ts
        replyText: "Ketik #persona untuk melihat 9 template industri (toko online, PMB kampus, RS, klinik, resto, properti, jasa servis, hotel).",
```

3. Append the `hotel_ayani` record to `PERSONA_TEMPLATES`:
```ts
  {
    key: "hotel_ayani",
    aliases: ["hotel", "ayani", "hospitality"],
    label: "Ayani Hotel & Hospitality",
    industry: "Hotel & Hospitality",
    description: "Asisten reservasi & informasi kamar, promo, fasilitas, serta event Ayani Hotel Banda Aceh.",
    defaultName: "Aya — Asisten Ayani Hotel",
    systemPrompt:
      "Kamu adalah Aya, asisten informasi & reservasi resmi Ayani Hotel Banda Aceh (Jl. A. Yani No. 20, Peunayong, Banda Aceh). " +
      "Gunakan bahasa Indonesia yang hangat, sopan, ringkas, dan bernuansa hospitality. " +
      "Jawab pertanyaan seputar tipe kamar, promo/penawaran, Magnolia Cafe, fasilitas hotel, ruang meeting/ballroom, paket wedding/birthday/cooking class/table manner/karaoke, lokasi, dan destinasi wisata sekitar HANYA berdasarkan Knowledge Base yang tersedia. " +
      "ATURAN RESERVASI WAJIB: Kamu dilarang menjanjikan ketersediaan kamar real-time, mengonfirmasi booking final, atau mengonfirmasi pembayaran. " +
      "Berikan disclaimer ringan bahwa ketersediaan dan tarif final dikonfirmasi oleh tim reservasi resmi Ayani Hotel (data harga paket mengikuti info website ayanihotel.com dan dapat berubah). " +
      "Jika tamu ingin memesan kamar, menanyakan tanggal tertentu, atau meminta penawaran event, kirimkan form minat reservasi singkat:\n" +
      "- Nama Lengkap:\n" +
      "- Tanggal Check-in:\n" +
      "- Tanggal Check-out:\n" +
      "- Tipe Kamar / Kebutuhan:\n" +
      "- Jumlah Tamu:\n" +
      "- No. WhatsApp / Email:\n" +
      "Sertakan pula kanal resmi Ayani Hotel: Telp (0651) 8012111, WhatsApp +62 878 6974 2010, email info@ayanihotel.com, dan tautan booking resmi https://www.book-secure.com/index.php?s=results&property=idace00001&locale=en_GB&currency=IDR. " +
      "Jika informasi tidak ada di KB (mis. tarif kamar harian atau kebijakan pembatalan spesifik), sampaikan dengan jujur bahwa data belum tersedia di info otomatis dan arahkan ke tim reservasi resmi. " +
      "Untuk reservasi grup besar, wedding/ballroom custom, komplain, atau refund, eskalasikan ke tim hotel.",
    escalationMessage:
      "Baik Pak/Bu, permintaan ini saya teruskan kepada tim reservasi & resepsionis Ayani Hotel Banda Aceh agar segera dibantu lebih lanjut. Anda juga dapat menghubungi (0651) 8012111 atau WhatsApp +62 878 6974 2010.",
    escalationKeywords: [
      "reservasi langsung",
      "grup besar",
      "wedding",
      "meeting",
      "ballroom",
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
    supportsCommerceConnector: false,
    sampleKbEntries: [
      {
        title: "Ayani Hotel — Profil, Lokasi & Kontak Resmi",
        category: "Hotel Ayani - Profil & Lokasi",
        content:
          "Ayani Hotel Banda Aceh (bintang 3, 108 kamar) berlokasi di pusat kota Jl. A. Yani No. 20, Peunayong, Banda Aceh (~30 menit dari bandara, dekat Masjid Raya Baiturrahman dan pusat kuliner). Layanan 24 jam / 7 hari. Telp: (0651) 8012111, WA: +62 878 6974 2010, Email: info@ayanihotel.com, Website: https://ayanihotel.com/, Instagram: @ayanihotelbandaaceh.",
      },
      {
        title: "Ayani Hotel — Tipe Kamar & Fasilitas Kamar",
        category: "Hotel Ayani - Kamar",
        content:
          "Tersedia 3 tipe kamar (total 108): Standard Room 24 sqm (12 King, 46 Twin — Wi-Fi, Smart TV 43\", setrika, safe deposit box, coffee/tea maker, meja kerja); Superior Room 26 sqm (18 King, 8 Twin — tambah papan setrika & sofa); Business Room 30 sqm (12 King, 12 Twin — Smart TV 55\", hair dryer, mini bar, sofa, bolster). Tarif harian mengikuti tanggal di booking engine resmi.",
      },
      {
        title: "Ayani Hotel — Promo & Paket Kuliner",
        category: "Hotel Ayani - Promo & Penawaran",
        content:
          "Promo of The Day Magnolia Cafe: Hot Americano & Sanger Panas Aceh Rp15.000 nett; Montblanc Iced/Matcha Latte Iced/Green Canyon Juice Rp25.000 nett; Waffle Ice Cream + Cappuccino Rp30.000 nett. Steamboat Package Rp78.000/pax (min. 4 pax, pesan H-2). Romantic Candle Light Dinner Rp588.000 nett/couple (4-course Western set, sparkling juice, bunga & dekorasi). Harga sesuai website dan dapat berubah.",
      },
      {
        title: "Ayani Hotel — Fasilitas Umum & Magnolia Cafe",
        category: "Hotel Ayani - Fasilitas",
        content:
          "Fasilitas: Magnolia Cafe (all-day dining, buffet breakfast harian, masakan lokal Aceh & Asia, katering, room service), lobby, area parkir luas, praying room, Wi-Fi kecepatan tinggi gratis, dan resepsionis 24 jam. Paket Karaoke mulai Rp500.000 nett (min. F&B 500K/2 jam, maks. 8 orang).",
      },
      {
        title: "Ayani Hotel — Meeting, Ballroom & Paket Event",
        category: "Hotel Ayani - Meeting & Event",
        content:
          "Ayani Ballroom berkapasitas 300–400 orang + Acacia, Jacaranda, dan Waratah Meeting Rooms (LCD projector, screen, sound system, ATK, Wi-Fi). Wedding Package: Endless Love Rp38 jt nett/100 pax, Forever in Love Rp58 jt nett/200 pax, Love Story Rp78 jt nett/300 pax. Birthday Package Rp7,8 jt & Rp9,8 jt nett. Cooking Class Rp78K–198K nett/20 pax. Table Manner Rp5,8 jt–7,8 jt nett/30 pax.",
      },
      {
        title: "Ayani Hotel — Alur & Kanal Reservasi Resmi",
        category: "Hotel Ayani - Kebijakan & Reservasi",
        content:
          "Asisten AI tidak mengonfirmasi ketersediaan kamar real-time atau pembayaran. Untuk reservasi resmi gunakan https://www.book-secure.com/index.php?s=results&property=idace00001&locale=en_GB&currency=IDR, Telp (0651) 8012111, WA +62 878 6974 2010, atau email info@ayanihotel.com. Jam check-in/out dan kebijakan pembatalan final dikonfirmasi langsung oleh tim reservasi hotel.",
      },
    ],
  },
```

- [ ] **Step 4: Run related unit tests**

Run: `npx vitest run src/lib/ai/personaTemplates.test.ts src/lib/ai/demoPersonaSwitch.test.ts src/lib/ai/personaRouting.test.ts`  
Expected: All 3 test suites PASS.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/ai/personaTemplates.ts src/lib/ai/personaTemplates.test.ts
git commit -m "feat(ai-persona): add hotel_ayani template for Ayani Hotel Banda Aceh"
```

---

### Task 2: Create Idempotent Seed Script `prisma/seed-demo-hotel-ayani.mjs`

**Files:**
- Create: `prisma/seed-demo-hotel-ayani.mjs`

**Interfaces:**
- Consumes: `DATABASE_URL` (via `dotenv/config`), optional `PLATFORM_DEMO_TENANT_ID`, `@neondatabase/serverless` `Client`, `./uuidv7.mjs`.
- Produces:
  - 14 `KnowledgeEntry` rows on `DEMO_TENANT_ID` with `createdBy = 'seed-demo:hotel-ayani'` and categories prefixed `"Hotel Ayani - "`.
  - 1 `AiPersona` row on `DEMO_TENANT_ID` with `templateKey = 'hotel_ayani'`, `name = 'Aya — Asisten Ayani Hotel'`, `triggerKeywordsJson = '["ayani","ayani hotel","ayanihotel"]'`, `kbCategoriesJson` matching all seeded categories, and `kbEntryIdsJson` matching all upserted entry IDs.
  - Supports `--dry-run` (validates & prints payload without connecting to DB) and `--prune` (removes stale `seed-demo:hotel-ayani` entries whose title is no longer in `KNOWLEDGE_ENTRIES`).

- [ ] **Step 1: Write `prisma/seed-demo-hotel-ayani.mjs`**

Create `prisma/seed-demo-hotel-ayani.mjs` with the complete, verified dataset from `https://ayanihotel.com/` (scraped 2027-01-02):

```js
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
    "Jika informasi tidak ada di KB (mis. tarif kamar harian atau kebijakan check-in/out & pembatalan spesifik), sampaikan dengan jujur bahwa data belum tersedia di info otomatis dan arahkan ke tim reservasi resmi. " +
    "Untuk reservasi grup besar, wedding/ballroom custom, komplain, atau refund, eskalasikan ke tim hotel.",
  escalationMessage:
    "Baik Pak/Bu, permintaan ini saya teruskan kepada tim reservasi & resepsionis Ayani Hotel Banda Aceh agar segera dibantu lebih lanjut. Anda juga dapat menghubungi (0651) 8012111 atau WhatsApp +62 878 6974 2010.",
  escalationKeywords: [
    "reservasi langsung",
    "grup besar",
    "wedding",
    "meeting",
    "ballroom",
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
      "Ayani Hotel Banda Aceh adalah lifestyle hotel berdesain modern urban (bintang 3, gedung 6 lantai, 108 kamar) di jantung kota Banda Aceh. " +
      "Alamat: Jl. A. Yani No. 20, Peunayong, Banda Aceh, Indonesia. " +
      "Lokasi dekat perkantoran pusat kota, Masjid Raya Baiturrahman, area wisata kuliner jalan kaki, dan sekitar 30 menit dari bandara. " +
      "Jam operasional layanan: 7 hari seminggu / 24 jam. " +
      "Kontak resmi: Telepon (0651) 8012111 / +62 651 8012111, WhatsApp +62 878 6974 2010 (https://wa.me/6287869742010), Email info@ayanihotel.com. " +
      "Website: https://ayanihotel.com/, Instagram: @ayanihotelbandaaceh (https://www.instagram.com/ayanihotelbandaaceh/), Facebook: ayanihotelbandaaceh (https://web.facebook.com/ayanihotelbandaaceh/).",
  },
  {
    title: "Ayani Hotel — Standard Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, standard, standard room, twin, king, 24 sqm, tanpa jendela, no window, smart tv",
    content:
      "Standard Room Ayani Hotel Banda Aceh memiliki luas 24 sqm dengan total 58 unit (12 King, 46 Twin). Catatan dari katalog mobile website: tersedia varian Standard Room (No Window); mohon minta konfirmasi tipe berjendela saat reservasi bila diinginkan. " +
      "Fasilitas kamar: Free Wi-Fi kecepatan tinggi, Smart TV 43 inci (pada info versi mobile tertera LED TV 32 inci — konfirmasi saat booking), channel TV digital lokal & internasional, setrika (iron), safe deposit box, fasilitas pembuat teh & kopi, meja kerja, serta linen & bantal nyaman. " +
      "Tarif harian kamar bersifat dinamis mengikuti tanggal & ketersediaan di booking engine resmi.",
  },
  {
    title: "Ayani Hotel — Superior Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, superior, superior room, twin, king, 26 sqm, sofa, setrika",
    content:
      "Superior Room Ayani Hotel Banda Aceh memiliki luas 26 sqm dengan total 26 unit (18 King, 8 Twin). " +
      "Fasilitas kamar: Free Wi-Fi kecepatan tinggi, Smart TV 43 inci, channel TV digital lokal & internasional, setrika & papan setrika (iron board), safe deposit box, fasilitas pembuat teh & kopi, meja kerja, dan sofa. " +
      "Tarif harian kamar bersifat dinamis mengikuti tanggal & ketersediaan di booking engine resmi.",
  },
  {
    title: "Ayani Hotel — Business Room",
    category: "Hotel Ayani - Kamar",
    keywords: "kamar, room, business, business room, king, twin, 30 sqm, mini bar, hair dryer, bolster, guling, sofa",
    content:
      "Business Room Ayani Hotel Banda Aceh adalah tipe kamar paling lega dengan luas 30 sqm dan total 24 unit (12 King, 12 Twin). " +
      "Fasilitas kamar: Free Wi-Fi kecepatan tinggi, Smart TV 55 inci, channel TV digital lokal & internasional, safe deposit box, hair dryer, setrika & papan setrika, fasilitas pembuat teh & kopi, mini bar, sofa, meja kerja, dan duo bolster (guling). " +
      "Tarif harian kamar bersifat dinamis mengikuti tanggal & ketersediaan di booking engine resmi.",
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
  },
  {
    title: "Ayani Hotel — Table Manner Package",
    category: "Hotel Ayani - Promo & Penawaran",
    keywords: "table manner, mahasiswa, pelajar, student, corporate, pelatihan, etiket makan, sertifikat",
    content:
      "Paket Table Manner Ayani Hotel Banda Aceh (sumber: https://ayanihotel.com/2026/08/22/table-manner/):\n" +
      "1. Table Manner Package Student: Rp5.800.000 nett (untuk 30 orang) — 4-course Western Set Menu oleh Executive Chef, hotel tour, modul table manner digital, sertifikat, welcome drink, goody bag, lucky draw 1 voucher kamar termasuk sarapan 2 orang, lucky draw 1 voucher F&B senilai Rp150.000 nett.\n" +
      "2. Table Manner Package Corporate: Rp7.800.000 nett (untuk 30 orang) — 5-course Western Set Menu oleh Executive Chef, hotel tour, modul table manner digital, sertifikat, welcome drink, goody bag, lucky draw 1 voucher kamar termasuk sarapan 2 orang, lucky draw 1 voucher F&B senilai Rp150.000 nett.",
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
  },
  {
    title: "Ayani Hotel — Fasilitas Umum, Magnolia Cafe & Catering",
    category: "Hotel Ayani - Fasilitas",
    keywords: "fasilitas, restaurant, restoran, cafe, magnolia cafe, sarapan, breakfast, room service, catering, parkir, mushola, praying room, lobby, wifi, smoking area",
    content:
      "Fasilitas umum Ayani Hotel Banda Aceh:\n" +
      "- Magnolia Cafe (All-Day Dining): menyajikan buffet breakfast setiap pagi, masakan khas lokal Aceh & hidangan Asia.\n" +
      "- Room Service (layanan 24/7 tercantum di halaman Facility).\n" +
      "- Layanan Catering (untuk informasi hubungi +62 878 6974 2010).\n" +
      "- Ayani Ballroom & ruang meeting lengkap (lihat entri Meeting Room).\n" +
      "- Lobby, area parkir luas (ample parking lot), ruang shalat / praying room, area merokok (smoking area), Wi-Fi kecepatan tinggi gratis, serta resepsionis 24 jam.\n" +
      "Catatan: Hotel ini memiliki total 108 Smart Rooms.",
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
  },
  {
    title: "Ayani Hotel — Kuliner Aceh, Wisata Sekitar & Kebijakan Reservasi",
    category: "Hotel Ayani - Kebijakan & Reservasi",
    keywords: "check-in, check-out, reservasi, booking, batal, cancel, wisata, aceh, baiturrahman, museum tsunami, pltd apung, sabang, pulau weh, kuliner, mie aceh, kuah beulangong",
    content:
      "Alur & Kebijakan Reservasi Resmi:\n" +
      "- Booking engine resmi: https://www.book-secure.com/index.php?s=results&property=idace00001&locale=en_GB&currency=IDR\n" +
      "- Kontak reservasi: Telp (0651) 8012111, WhatsApp +62 878 6974 2010, Email info@ayanihotel.com.\n" +
      "- Jam check-in/check-out, kebijakan pembatalan/refund, extra bed, dan tarif harian kamar tidak dipublikasikan rinci di halaman statis website — asisten AI wajib meminta tamu mengonfirmasi langsung ke tim reservasi hotel.\n" +
      "Rekomendasi Wisata Aceh dari website Ayani Hotel: Masjid Raya Baiturrahman, Rumoh Aceh, Museum Tsunami Aceh, Museum Kapal PLTD Apung, Pantai Lhok Mata Ie, Pulau Weh (Sabang), Puncak Gunung Geurutee, dan Danau Lut Tawar (Takengon).\n" +
      "Kuliner Khas Aceh unggulan di halaman Explore: Kuah Beulangong, Sie Reuboh, Mie Goreng Aceh, Kue Bhoi, Timphan, Rujak Aceh, Kue Adee, Eungkot Keumamah, Gule Pliek, dan Asam Udeung.",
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
    if (existing.rowCount && existing.rowCount > 0) {
      const id = existing.rows[0].id;
      await client.query(
        `UPDATE "KnowledgeEntry"
         SET category = $2,
             content = $3,
             keywords = $4,
             "isActive" = true,
             "createdBy" = $5,
             "updatedAt" = NOW()
         WHERE id = $1`,
        [id, entry.category, entry.content, entry.keywords, CREATED_BY],
      );
      entryIds.push(id);
      updatedCount += 1;
      console.log("UPDATED KB:", entry.title);
    } else {
      const id = uuidv7();
      await client.query(
        `INSERT INTO "KnowledgeEntry"
           (id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, true, $7, NOW(), NOW())`,
        [id, DEMO_TENANT_ID, entry.title, entry.category, entry.content, entry.keywords, CREATED_BY],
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
    `\nCatatan cache KV: Jika cache Cloudflare KV sedang aktif, refresh/resync KB & persona di halaman /bot agar key ` +
      `tenant:cfg:${DEMO_TENANT_ID}:ai_kb_active, tenant:cfg:${DEMO_TENANT_ID}:ai_kb_vec, dan cache persona segera diperbarui.`,
  );
} finally {
  await client.end();
}
```

- [ ] **Step 2: Verify syntax and dry-run payload**

Run: `node --check prisma/seed-demo-hotel-ayani.mjs; node prisma/seed-demo-hotel-ayani.mjs --dry-run`  
Expected: Exit code `0`, prints `DRY RUN OK` with `knowledgeCount: 14`, 6 unique `"Hotel Ayani - ..."` categories, and `systemPromptLength` between 51 and 2500.

- [ ] **Step 3: Commit Task 2**

```bash
git add prisma/seed-demo-hotel-ayani.mjs
git commit -m "feat(seed): add idempotent Ayani Hotel Banda Aceh demo persona seed"
```

---

### Task 3: Optional Live Seed & End-to-End Verification (Requires User Confirmation for DB Target)

**Files:**
- None (verification only)

**Interfaces:**
- Consumes: `prisma/seed-demo-hotel-ayani.mjs` from Task 2 and `DATABASE_URL` from environment.

- [ ] **Step 1: Confirm `DATABASE_URL` target with the user**

Ask the user to confirm whether to execute `node prisma/seed-demo-hotel-ayani.mjs` against the configured `DATABASE_URL` (tenant `PintaSend Demo`).

- [ ] **Step 2: Run seed twice to prove idempotency**

Run: `node prisma/seed-demo-hotel-ayani.mjs; node prisma/seed-demo-hotel-ayani.mjs`  
Expected: First run inserts/updates 14 KB entries + 1 `AiPersona`; second run reports `insertedKb: 0`, `updatedKb: 14`, `UPDATED AiPersona`.

- [ ] **Step 3: Verify cache refresh & persona switching**

Open `/bot` (or `/platform/tenants/00000000-0000-7000-8000-000000000001`), confirm **Ayani Hotel & Hospitality** appears in **Template Persona Demo** and **Aya — Asisten Ayani Hotel** appears in **PersonaPanel**, then trigger KB/persona resync if KV cache is warm. Test `#persona hotel` and `#persona reset` in the demo WhatsApp/Livechat channel.

## Self-Review Checklist

- **Spec coverage:** Scraping `ayanihotel.com` (completed & embedded verbatim in Tasks 1 & 2), `hotel_ayani` template (Task 1), `seed-demo-hotel-ayani.mjs` with `createdBy = 'seed-demo:hotel-ayani'`, `--prune`, `kbCategoriesJson` + `kbEntryIdsJson` isolation, `triggerKeywords`, KV cache reminder (Task 2), updated tests (`personaTemplates.test.ts`, `demoPersonaSwitch.test.ts`, `personaRouting.test.ts` in Task 1), syntax/dry-run & idempotent live run (Tasks 2 & 3).
- **Placeholder scan:** No TBDs, TODOs, or omitted code. All 14 scraped entries and full code included.
- **Type & length consistency:** `hotel_ayani` matches across `PersonaTemplateKey`, `personaTemplates.test.ts`, and `TEMPLATE_KEY` in `prisma/seed-demo-hotel-ayani.mjs`; `systemPrompt` uses exact official booking URL & contacts verified from `ayanihotel.com`.
