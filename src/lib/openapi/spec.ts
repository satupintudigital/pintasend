import { messagesAddonsRetentionPaths } from "./messages";
import { chatsLabelsGroupsPaths } from "./chats";
import { devicesContactsCampaignsPaths } from "./devices";
import { BEARER_SECURITY } from "./types";

export const OPENAPI_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "PintaSend REST API",
    version: "1.0.0",
    summary: "REST API multi-tenant PintaSend (WhatsApp Gateway, Campaigns, Labels, Contacts & Devices).",
    description: [
      "Referensi interaktif seluruh endpoint publik `/v1/*` PintaSend. Gunakan tombol **Test Request** untuk menguji langsung dari browser (same-origin di `api.pintasend.id`, tanpa kendala CORS).",
      "",
      "### Autentikasi",
      "Kirim API key tenant pada header `Authorization: Bearer <API_KEY>`. Buat atau kelola API key di **Dashboard PintaSend (`https://pintasend.id/api-keys`)**.",
      "",
      "### Format `chatId`",
      "Sebagian besar endpoint menerima nomor telepon Indonesia (`6281234567890`, `081234567890`, `81234567890`) maupun JID penuh (`...@c.us`, `...@g.us`, `...@lid`). Pengecualian (mis. `/v1/messages/react`, `/v1/labels/*`) dicatat pada deskripsi masing-masing endpoint.",
      "",
      "### Header & Error",
      "- Setiap respons (kecuali `/v1/devices/status`) menyertakan header `x-request-id`.",
      "- Error mengembalikan format JSON `{ \"error\": \"...\" }`.",
      "- Respons `429` karena rate limit menyertakan header `Retry-After` (detik).",
      "- `POST /v1/messages` mendukung header `Idempotency-Key` (8–128 karakter `[A-Za-z0-9._-]`).",
      "",
      "Panduan naratif, webhook HMAC, dan alur integrasi tersedia di [https://pintasend.id/docs/api](https://pintasend.id/docs/api).",
    ].join("\n"),
    contact: {
      name: "Tim PintaSend",
      url: "https://pintasend.id",
      email: "halo@pintasend.id",
    },
  },
  servers: [
    {
      url: "https://api.pintasend.id",
      description: "Production API Server",
    },
  ],
  security: BEARER_SECURITY,
  tags: [
    { name: "Messages", description: "Kirim teks, media, lokasi, kontak, polling, reaksi, balasan, edit, hapus, pin, star, template, riwayat & broadcast bulk." },
    { name: "Chats", description: "Manajemen chat aktif (daftar, baca, typing, pin, mute, arsip, clear, delete)." },
    { name: "Contacts", description: "Cek nomor WA, blokir/buka blokir, serta CRUD & impor CSV kontak audiens." },
    { name: "Devices", description: "Status device, pairing code, profil, foto profil, konfigurasi sesi, presence, dan WhatsApp Channels." },
    { name: "Groups", description: "Daftar grup WhatsApp pada device ready." },
    { name: "Labels", description: "Manajemen label chat tenant & sinkronisasi opsional ke Gateway." },
    { name: "Campaigns", description: "Manajemen campaign broadcast terjadwal (memerlukan addon `campaign`)." },
    { name: "Addons", description: "Status dan pengaturan addon tenant (mis. hapus watermark)." },
    { name: "Retention", description: "Pengajuan perpanjangan masa retensi pesan (30–365 hari)." },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "API Key",
        description: "API key tenant PintaSend (contoh: `pintasend_2f9c8a1b...`). Disimpan lokal di browser selama sesi pengujian.",
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string", description: "Pesan error." },
        },
        required: ["error"],
      },
    },
  },
  paths: {
    ...messagesAddonsRetentionPaths,
    ...chatsLabelsGroupsPaths,
    ...devicesContactsCampaignsPaths,
  },
};
