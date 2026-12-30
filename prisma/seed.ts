import "dotenv/config";
import { Client } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { uuidv7 } from "../src/lib/uuidv7";

// Seed hanya boleh berjalan di environment non-production. Penegakan ini
// mencegah kredensial demo (admin123 / demo123) tiba di database produksi.
const ALLOWED_SEED_ENVS = ["development", "test", "staging"];
const seedEnv = process.env.SEED_ENV ?? process.env.NODE_ENV ?? "development";
if (!ALLOWED_SEED_ENVS.includes(seedEnv)) {
  throw new Error(
    `Seed dibatasi di NODE_ENV="${seedEnv}". Set SEED_ENV=development/test/staging untuk melanjutkan.`,
  );
}

async function main() {
  const client = new Client(process.env.DATABASE_URL as string);
  await client.connect();

  const tenantId = "00000000-0000-7000-8000-000000000001";

  // Password superadmin + demo (digunakan untuk semua akun seed)
  const superadminPasswordHash = bcrypt.hashSync("admin123", 10);
  const demoPasswordHash = bcrypt.hashSync("demo123", 10);

  await client.query(
    'INSERT INTO "Tenant" (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
    [tenantId, "PintaSend Demo"],
  );

  // ─── Owner / Demo Tenant ──────────────────────────────────────────────────
  await client.query(
    'INSERT INTO "User" (id, "tenantId", email, name, "passwordHash", role) ' +
      "VALUES ($1, $2, $3, $4, $5, $6) " +
      'ON CONFLICT (email) DO NOTHING',
    [uuidv7(), tenantId, "owner@pintasend.test", "Owner PintaSend", superadminPasswordHash, "owner"],
  );

  // ─── Demo Account (untuk pengujian) ──────────────────────────────────────
  await client.query(
    'INSERT INTO "User" (id, "tenantId", email, name, "passwordHash", role) ' +
      "VALUES ($1, $2, $3, $4, $5, $6) " +
      'ON CONFLICT (email) DO NOTHING',
    [uuidv7(), tenantId, "demo@pintasend.test", "Demo User", demoPasswordHash, "member"],
  );

  // Plan (id statis agar seed idempoten). Espresso = prepaid (per pesan).
  const plans = [
    { id: "00000000-0000-7000-8000-000000000101", name: "Espresso", tagline: "Fleksibel sesuai pemakaian", priceDisplay: "Rp 600/pesan", kind: "prepaid", isPublic: true, sortOrder: 0, maxDevices: 1, maxUsers: 1, maxMessagesPerMonth: null, maxStorageMb: 500, maxFaq: 5, maxMonthlyActiveUsers: 100, maxContacts: 200, maxAiRepliesPerMonth: 25, maxAiRepliesPerDay: null, maxCampaignsPerMonth: 1, maxBroadcastRecipients: 50, includesDelay: false },
    { id: "00000000-0000-7000-8000-000000000102", name: "Latte", tagline: "Paling laris", priceDisplay: "Rp 599.000/bulan", kind: "subscription", isPublic: true, sortOrder: 1, maxDevices: 1, maxUsers: 3, maxMessagesPerMonth: 2000, maxStorageMb: 1024, maxFaq: 10, maxMonthlyActiveUsers: 1000, maxContacts: 500, maxAiRepliesPerMonth: 500, maxAiRepliesPerDay: null, maxCampaignsPerMonth: 20, maxBroadcastRecipients: 1000, includesDelay: false },
    { id: "00000000-0000-7000-8000-000000000103", name: "Mocha", tagline: "Unlimited", priceDisplay: "Rp 899.000/bulan", kind: "subscription", isPublic: true, sortOrder: 2, maxDevices: 2, maxUsers: 5, maxMessagesPerMonth: 25000, maxStorageMb: 2048, maxFaq: 30, maxMonthlyActiveUsers: 3000, maxContacts: 2000, maxAiRepliesPerMonth: 2000, maxAiRepliesPerDay: null, maxCampaignsPerMonth: null, maxBroadcastRecipients: 10000, includesDelay: true },
    { id: "00000000-0000-7000-8000-000000000104", name: "Demo 14 Hari", tagline: "Coba semua fitur gratis 14 hari", priceDisplay: "Gratis 14 hari", priceMonthly: null, kind: "subscription", isPublic: false, sortOrder: 99, maxDevices: 2, maxUsers: 1, maxMessagesPerMonth: null, maxStorageMb: 100, maxFaq: 10, maxMonthlyActiveUsers: 100, maxContacts: 50, maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50, maxCampaignsPerMonth: 1, maxBroadcastRecipients: 50, includesDelay: false, includesWatermarkRemoval: false, includesCampaign: false, includesAiAssistant: true, waiveActivationFee: false },
    { id: "00000000-0000-7000-8000-000000000105", name: "Kampus Starter", tagline: "1 unit / prodi / fakultas kecil", priceDisplay: "Rp 999.000/bulan", priceMonthly: 999000, kind: "subscription", isPublic: false, sortOrder: 10, maxDevices: 2, maxUsers: 5, maxMessagesPerMonth: 25000, maxStorageMb: 2048, maxFaq: 30, maxMonthlyActiveUsers: 3000, maxContacts: 2000, maxAiRepliesPerMonth: 2000, maxAiRepliesPerDay: null, maxCampaignsPerMonth: null, maxBroadcastRecipients: 10000, includesDelay: true, includesWatermarkRemoval: false, includesCampaign: true, includesAiAssistant: true, waiveActivationFee: true },
    { id: "00000000-0000-7000-8000-000000000106", name: "Kampus Pro (Mocha Plus)", tagline: "Tim PMB atau 2–3 unit utama", priceDisplay: "Rp 1.499.000/bulan", priceMonthly: 1499000, kind: "subscription", isPublic: false, sortOrder: 11, maxDevices: 2, maxUsers: 5, maxMessagesPerMonth: 25000, maxStorageMb: 7168, maxFaq: 80, maxMonthlyActiveUsers: 3000, maxContacts: 2000, maxAiRepliesPerMonth: 2500, maxAiRepliesPerDay: null, maxCampaignsPerMonth: null, maxBroadcastRecipients: 10000, includesDelay: true, includesWatermarkRemoval: true, includesCampaign: true, includesAiAssistant: true, waiveActivationFee: true },
  ];
  for (const p of plans) {
    const pp = p as typeof p & {
      priceMonthly?: number | null;
      includesWatermarkRemoval?: boolean;
      includesCampaign?: boolean;
      includesAiAssistant?: boolean;
      waiveActivationFee?: boolean;
    };
    await client.query(
      'INSERT INTO "Plan" (id, name, tagline, "priceDisplay", "priceMonthly", kind, "isPublic", "sortOrder", "maxDevices", "maxUsers", "maxMessagesPerMonth", "maxStorageMb", "maxFaq", "maxMonthlyActiveUsers", "maxContacts", "maxAiRepliesPerMonth", "maxAiRepliesPerDay", "maxCampaignsPerMonth", "maxBroadcastRecipients", "includesDelay", "includesWatermarkRemoval", "includesCampaign", "includesAiAssistant", "waiveActivationFee") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) ON CONFLICT (id) DO NOTHING',
      [p.id, p.name, p.tagline, p.priceDisplay, pp.priceMonthly ?? null, p.kind, p.isPublic, p.sortOrder, p.maxDevices, p.maxUsers, p.maxMessagesPerMonth, p.maxStorageMb, p.maxFaq, p.maxMonthlyActiveUsers, p.maxContacts, p.maxAiRepliesPerMonth, p.maxAiRepliesPerDay ?? null, p.maxCampaignsPerMonth, p.maxBroadcastRecipients, p.includesDelay, pp.includesWatermarkRemoval ?? false, pp.includesCampaign ?? false, pp.includesAiAssistant ?? false, pp.waiveActivationFee ?? false],
    );
  }

  // Katalog addon berbayar / grant manual (id statis, ON CONFLICT id DO NOTHING).
  const addons = [
    { id: "10000000-0000-7000-8000-000000000001", key: "random_delay", name: "Random delay", tagline: "Jeda acak 3–10 dtk antar kirim (anti-spam).", priceMonthly: 49000 },
    { id: "10000000-0000-7000-8000-000000000002", key: "remove_watermark", name: "Remove watermark", tagline: "Hapus footnote iklan dari pesan keluar tenant.", priceMonthly: 149000 },
    { id: "10000000-0000-7000-8000-000000000003", key: "campaign", name: "Campaign", tagline: "Modul blast massal WA Campaign.", priceMonthly: null },
    { id: "10000000-0000-7000-8000-000000000004", key: "extra_storage_5gb", name: "Extra Storage 5 GB", tagline: "Tambah kuota penyimpanan media 5 GB.", priceMonthly: 75000 },
    { id: "10000000-0000-7000-8000-000000000005", key: "extra_storage_10gb", name: "Extra Storage 10 GB", tagline: "Tambah kuota penyimpanan media 10 GB.", priceMonthly: 125000 },
    { id: "10000000-0000-7000-8000-000000000006", key: "extra_ai_500", name: "Extra AI 500 balasan", tagline: "Tambah kuota 500 balasan AI otomatis per bulan.", priceMonthly: 99000 },
    { id: "10000000-0000-7000-8000-000000000007", key: "extra_faq_50", name: "Extra FAQ 50 entri", tagline: "Tambah kuota 50 entri FAQ / Knowledge Base.", priceMonthly: 49000 },
    { id: "10000000-0000-7000-8000-000000000008", key: "ai_chat_assistant", name: "AI Chat Assistant", tagline: "Asisten chat AI yang membalas pelanggan otomatis 24/7 berdasarkan Knowledge Base.", priceMonthly: null },
    { id: "10000000-0000-7000-8000-000000000009", key: "ocr_basic", name: "OCR Basic", tagline: "Analisa gambar otomatis (1.000 gambar/bln, lebih Rp 250/gbr).", priceMonthly: 149000 },
    { id: "10000000-0000-7000-8000-000000000010", key: "ocr_standard", name: "OCR Standard", tagline: "Analisa gambar otomatis (500 gambar/bln, lebih Rp 1.000/gbr).", priceMonthly: 299000 },
    { id: "10000000-0000-7000-8000-000000000011", key: "ocr_smart", name: "OCR Smart", tagline: "Analisa gambar otomatis 3-tahap (1.000 gambar/bln, lebih Rp 1.500/gbr).", priceMonthly: 399000 },
    { id: "10000000-0000-7000-8000-000000000012", key: "byok", name: "BYOK (Bring Your Own Key)", tagline: "Gunakan API key LLM milik sendiri untuk model AI lanjutan.", priceMonthly: 249000 },
  ];
  for (const a of addons) {
    await client.query(
      'INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive") VALUES ($1,$2,$3,$4,$5,true) ON CONFLICT (id) DO NOTHING',
      [a.id, a.key, a.name, a.tagline, a.priceMonthly],
    );
  }

  // Tenant platform + platform admin.
  const platformTenantId = "00000000-0000-7000-8000-000000000002";
  await client.query(
    'INSERT INTO "Tenant" (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
    [platformTenantId, "PintaSend Platform"],
  );
  await client.query(
    'INSERT INTO "User" (id, "tenantId", email, name, "passwordHash", role) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING',
    [uuidv7(), platformTenantId, "platform@pintasend.test", "Platform Admin", superadminPasswordHash, "platform_admin"],
  );

  // Demo tenant diberi plan Latte.
  await client.query(
    'UPDATE "Tenant" SET "planId" = $1, "planAssignedAt" = now() WHERE id = $2',
    ["00000000-0000-7000-8000-000000000102", tenantId],
  );

  await client.end();
  console.log("Seed selesai:");
  console.log("  Superadmin (platform): platform@pintasend.test / admin123");
  console.log("  Owner/Demo tenant:    owner@pintasend.test / admin123");
  console.log("  Demo user:            demo@pintasend.test / demo123");
  // Catatan: D1 di-seed terpisah via wrangler (prisma/d1-seed.sql) karena
  // binding D1 hanya ada di runtime Worker. Pastikan passwordHash D1 = Neon
  // (keduanya hash bcrypt dari password yang sama → bcrypt.compare valid).
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
