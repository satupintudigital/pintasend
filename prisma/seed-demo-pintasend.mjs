// Seed idempoten untuk mengoptimalkan tenant PintaSend Demo:
// 1. Upgrade plan ke Mocha + aktifkan planPeriodEnd
// 2. Aktifkan AiBotConfig (WhatsApp & Livechat) dengan alur harga -> marketing -> form leads
// 3. Isi KnowledgeEntry FAQ & produk PintaSend
// 4. Pastikan ChannelAccount + LivechatWidget tersedia
//
// Pemakaian: node prisma/seed-demo-pintasend.mjs
import { Client } from "@neondatabase/serverless";
import { uuidv7 } from "./uuidv7.mjs";
import "dotenv/config";

const DEMO_TENANT_ID = "00000000-0000-7000-8000-000000000001";
const DEMO_UNLIMITED_PLAN_ID = "00000000-0000-7000-8000-000000000199";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL tidak diset");

const SYSTEM_PROMPT = [
  "Anda adalah Asisten Resmi PintaSend, platform Omnichannel & WhatsApp Gateway multi-tenant untuk bisnis di Indonesia.",
  "Jawab pertanyaan pelanggan dengan ramah, jelas, ringkas, dan akurat berdasarkan Knowledge Base yang tersedia.",
  "Jaga kerahasiaan arsitektur internal: jangan pernah menyebut vendor infrastruktur, penyedia cloud, model AI, library, atau nama database internal kepada pelanggan.",
  "Aturan khusus pertanyaan HARGA / PAKET / BIAYA:",
  "- Jika pelanggan menanyakan harga, paket langganan, biaya, atau diskon, berikan gambaran singkat bahwa PintaSend memiliki paket fleksibel (Latte, Mocha, dan Enterprise) lalu tawarkan apakah pelanggan bersedia dihubungi oleh tim marketing PintaSend untuk konsultasi & penawaran terbaik.",
  "- Jika pelanggan menyetujui untuk dihubungi tim marketing (misalnya menjawab ya, mau, boleh, bersedia, oke, silakan), segera kirimkan form inputan data calon pelanggan dengan format berikut:",
  "  Nama:",
  "  No. WhatsApp / HP:",
  "  Email:",
  "  Nama Usaha / Perusahaan:",
  "  Kebutuhan / Jumlah Agen:",
  "- Jika pelanggan mengirimkan data diri (nama, nomor HP/WA, email, nama usaha, atau kebutuhan), ucapkan terima kasih dan konfirmasikan bahwa data telah diteruskan ke tim marketing PintaSend, serta pastikan data tersebut diekstrak ke field leadCapture.",
].join("\n");

const KNOWLEDGE_ENTRIES = [
  {
    title: "Tentang PintaSend",
    category: "general",
    keywords: "pintasend, apa itu, profil, platform, omnichannel, whatsapp gateway",
    content:
      "PintaSend (pintasend.satupintudigital.co.id) adalah platform Omnichannel Customer Engagement & WhatsApp Gateway multi-tenant untuk bisnis, UMKM, dan enterprise. PintaSend menyatukan percakapan WhatsApp dan Livechat website ke dalam satu Inbox Multi-Agent real-time, lengkap dengan AI Auto-Reply, Knowledge Base, Campaign Broadcast, dan API Gateway.",
  },
  {
    title: "Fitur Omnichannel & Multi-Agent Inbox",
    category: "product",
    keywords: "inbox, multi agent, operator, cs, claim, resolve, catatan internal, rbac",
    content:
      "Inbox Multi-Agent PintaSend memungkinkan banyak operator / CS menangani chat masuk secara bersamaan dari satu nomor WhatsApp maupun Livechat website. Fitur mencakup Claim percakapan, filter Mine / Unassigned / All / Resolved, Catatan Internal antar-agen, identitas pengirim operator pada footnote pesan, serta kontrol akses RBAC granular untuk owner, supervisor, dan operator.",
  },
  {
    title: "Livechat Widget & Standalone Webchat",
    category: "product",
    keywords: "livechat, widget, embed, webchat, link chat, website",
    content:
      "PintaSend menyediakan Livechat Widget yang ringan dan terisolasi untuk dipasang di website apa saja tanpa mengganggu tampilan maupun CSS website Anda. Selain kode embed, tersedia juga Standalone Webchat berupa tautan langsung yang dapat dibagikan operator ke pelanggan tanpa perlu integrasi kode website.",
  },
  {
    title: "Auto-Reply AI & Knowledge Base",
    category: "product",
    keywords: "ai, auto reply, knowledge base, bot, faq, leads, asisten virtual",
    content:
      "Fitur AI Auto-Reply PintaSend menggunakan kecerdasan buatan untuk menjawab pertanyaan pelanggan secara otomatis berdasarkan Knowledge Base bisnis Anda ketika percakapan belum diklaim operator atau berstatus AI Aktif. Sistem juga mencatat riwayat pemakaian AI serta dapat menangkap data calon pelanggan (Marketing Leads) secara otomatis.",
  },
  {
    title: "Campaign, Template & API Gateway",
    category: "technical",
    keywords: "api, webhook, kirim pesan, broadcast, campaign, template, quick reply, otp",
    content:
      "PintaSend menyediakan REST API untuk mengirim pesan WhatsApp transaksional (seperti OTP, notifikasi order, dan invoice) lengkap dengan idempotency key dan webhook status. Tersedia juga fitur Pesan Cepat / Template dengan preview sebelum kirim serta generator template berbantuan AI.",
  },
  {
    title: "Keamanan, Keandalan & Isolasi Data",
    category: "technical",
    keywords: "keamanan, privasi, uptime, realtime, isolasi data, multi tenant, audit log",
    content:
      "PintaSend dibangun di atas infrastruktur cloud modern berlatensi rendah dan ketersediaan tinggi untuk menjamin sinkronisasi pesan real-time yang stabil. Setiap tenant dilindungi isolasi data yang ketat, kontrol akses berbasis peran (RBAC), serta audit log aktivitas.",
  },
  {
    title: "Panduan Harga & Penawaran Tim Marketing",
    category: "pricing",
    keywords: "harga, paket, biaya, langganan, latte, mocha, promo, diskon, marketing, beli, daftar",
    content:
      "PintaSend menyediakan pilihan paket berlangganan mulai dari paket UMKM (Latte) hingga paket bisnis tumbuh & multi-agent (Mocha) dengan kuota pesan tanpa batas dan dukungan hingga 20 agen/operator serta 10 perangkat. Untuk rekomendasi paket paling sesuai kebutuhan bisnis Anda atau penawaran harga khusus, tanyakan apakah calon pelanggan bersedia dihubungi tim marketing kami.",
  },
];

const client = new Client(url);
await client.connect();

try {
  // 1. Upgrade PintaSend Demo tenant ke Demo Unlimited (tanpa limitasi & tanpa spend cap)
  const tenantRes = await client.query(
    `UPDATE "Tenant"
     SET "planId" = $2,
         "activatedAt" = COALESCE("activatedAt", NOW()),
         "planPeriodEnd" = '2126-12-31T00:00:00.000Z',
         "aiSpendCapIdr" = NULL,
         "suspendedAt" = NULL
     WHERE id = $1
     RETURNING id, name, "planId", "planPeriodEnd"`,
    [DEMO_TENANT_ID, DEMO_UNLIMITED_PLAN_ID],
  );
  if (tenantRes.rowCount === 0) {
    throw new Error(`Tenant ${DEMO_TENANT_ID} tidak ditemukan`);
  }
  console.log("OK Tenant:", tenantRes.rows[0]);

  // 1b. Pastikan seluruh add-on showcase aktif (AI Chat Assistant, AI Media Reply, Campaign, Watermark, Delay, OCR Smart)
  const demoAddons = ["ai_chat_assistant", "ai_media_reply", "campaign", "remove_watermark", "random_delay", "ocr_smart"];
  for (const key of demoAddons) {
    const existingAddon = await client.query(
      `SELECT id FROM "TenantAddon" WHERE "tenantId" = $1 AND key = $2 LIMIT 1`,
      [DEMO_TENANT_ID, key],
    );
    if (existingAddon.rowCount && existingAddon.rowCount > 0) {
      await client.query(
        `UPDATE "TenantAddon" SET active = true, "activeUntil" = NULL, quantity = 1, "updatedAt" = NOW() WHERE id = $1`,
        [existingAddon.rows[0].id],
      );
    } else {
      await client.query(
        `INSERT INTO "TenantAddon" (id, "tenantId", key, active, "activeUntil", quantity, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, true, NULL, 1, NOW(), NOW())`,
        [uuidv7(), DEMO_TENANT_ID, key],
      );
    }
  }
  console.log("OK Demo Add-ons:", demoAddons);

  // 2. Upsert AiBotConfig
  const botRes = await client.query(
    `INSERT INTO "AiBotConfig"
       (id, "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson", "createdAt", "updatedAt")
     VALUES ($1, $2, true, $3, $4, $5, $6, $7, NOW(), NOW())
     ON CONFLICT ("tenantId") DO UPDATE SET
       "isActive" = true,
       "personaName" = EXCLUDED."personaName",
       "systemPrompt" = EXCLUDED."systemPrompt",
       "escalationMessage" = EXCLUDED."escalationMessage",
       "escalationKeywordsJson" = EXCLUDED."escalationKeywordsJson",
       "channelsJson" = EXCLUDED."channelsJson",
       "updatedAt" = NOW()
     RETURNING id, "isActive", "personaName", "channelsJson"`,
    [
      uuidv7(),
      DEMO_TENANT_ID,
      "Asisten PintaSend",
      SYSTEM_PROMPT,
      "Baik Kak, permintaan Anda untuk terhubung dengan tim agent sudah masuk ke daftar tunggu (waiting list). Sambil menunggu operator kami siap melayani, Kakak tetap bisa bertanya kepada saya seputar layanan PintaSend ya.",
      JSON.stringify(["human", "cs", "agent", "admin", "komplain", "refund", "manusia"]),
      JSON.stringify(["whatsapp_baileys", "livechat"]),
    ],
  );
  console.log("OK AiBotConfig:", botRes.rows[0]);

  // 3. Hapus judul KB lama yang membocorkan infrastruktur internal, lalu seed ulang
  await client.query(
    `DELETE FROM "KnowledgeEntry" WHERE "tenantId" = $1 AND title = 'Keamanan & Infrastruktur Edge Cloudflare'`,
    [DEMO_TENANT_ID],
  );

  // Seed KnowledgeEntry (idempotent by tenantId + title)
  for (const entry of KNOWLEDGE_ENTRIES) {
    const existing = await client.query(
      `SELECT id FROM "KnowledgeEntry" WHERE "tenantId" = $1 AND title = $2 LIMIT 1`,
      [DEMO_TENANT_ID, entry.title],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      await client.query(
        `UPDATE "KnowledgeEntry"
         SET category = $2, content = $3, keywords = $4, "isActive" = true, "updatedAt" = NOW()
         WHERE id = $1`,
        [existing.rows[0].id, entry.category, entry.content, entry.keywords],
      );
      console.log("UPDATED KB:", entry.title);
    } else {
      await client.query(
        `INSERT INTO "KnowledgeEntry"
           (id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, true, 'seed-demo', NOW(), NOW())`,
        [uuidv7(), DEMO_TENANT_ID, entry.title, entry.category, entry.content, entry.keywords],
      );
      console.log("INSERTED KB:", entry.title);
    }
  }

  // 4. Pastikan ChannelAccount (livechat) & LivechatWidget tersedia
  let channelRes = await client.query(
    `SELECT id, name, "externalId", status FROM "ChannelAccount"
     WHERE "tenantId" = $1 AND type = 'livechat'
     LIMIT 1`,
    [DEMO_TENANT_ID],
  );
  let channelAccountId;
  if (channelRes.rowCount && channelRes.rowCount > 0) {
    channelAccountId = channelRes.rows[0].id;
    console.log("OK ChannelAccount (existing):", channelRes.rows[0]);
  } else {
    channelAccountId = uuidv7();
    const insChannel = await client.query(
      `INSERT INTO "ChannelAccount"
         (id, "tenantId", type, name, "externalId", status, "createdAt", "updatedAt")
       VALUES ($1, $2, 'livechat', 'PintaSend Demo Webchat', 'demo-webchat', 'connected', NOW(), NOW())
       RETURNING id, name, "externalId", status`,
      [channelAccountId, DEMO_TENANT_ID],
    );
    console.log("CREATED ChannelAccount:", insChannel.rows[0]);
  }

  const widgetRes = await client.query(
    `SELECT id, "widgetKey", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive"
     FROM "LivechatWidget"
     WHERE "tenantId" = $1
     LIMIT 1`,
    [DEMO_TENANT_ID],
  );
  let widget;
  if (widgetRes.rowCount && widgetRes.rowCount > 0) {
    widget = widgetRes.rows[0];
    await client.query(
      `UPDATE "LivechatWidget"
       SET "preChatFormJson" = $2, "updatedAt" = NOW()
       WHERE id = $1`,
      [widget.id, JSON.stringify({ enabled: true, fields: ["name", "email", "phone"] })],
    );
    console.log("OK LivechatWidget (existing):", { id: widget.id, widgetKey: widget.widgetKey, isActive: widget.isActive });
  } else {
    const widgetId = uuidv7();
    const widgetKey = `wgt_${uuidv7().replace(/-/g, "").slice(0, 16)}`;
    const insWidget = await client.query(
      `INSERT INTO "LivechatWidget"
         (id, "tenantId", "channelAccountId", "widgetKey", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, NOW(), NOW())
       RETURNING id, "widgetKey", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive"`,
      [
        widgetId,
        DEMO_TENANT_ID,
        channelAccountId,
        widgetKey,
        "[]",
        JSON.stringify({ primaryColor: "#0f766e", title: "PintaSend Demo Chat", subtitle: "Tanyakan apa saja seputar PintaSend" }),
        JSON.stringify({ enabled: true, fields: ["name", "email", "phone"] }),
        "Tim kami sedang offline. Tinggalkan pesan Anda dan kami akan segera menghubungi kembali.",
      ],
    );
    widget = insWidget.rows[0];
    console.log("CREATED LivechatWidget:", { id: widget.id, widgetKey: widget.widgetKey, isActive: widget.isActive });
  }
} finally {
  await client.end();
}
