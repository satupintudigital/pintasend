import {
  type OpenApiPaths,
  arr,
  bool,
  errResponses,
  int,
  jsonBody,
  jsonResp,
  num,
  obj,
  pathParam,
  queryParam,
  str,
} from "./types";

export const devicesContactsCampaignsPaths: OpenApiPaths = {
  "/v1/devices/status": {
    get: {
      tags: ["Devices"],
      summary: "Cek status koneksi device terbaru tenant",
      operationId: "getDeviceStatus",
      responses: {
        "200": jsonResp(
          "Status device.",
          obj({
            connected: bool(),
            status: str(),
            phone: str(undefined, { nullable: true }),
            deviceId: str(undefined, { nullable: true }),
            label: str(),
          }),
          { connected: true, status: "ready", phone: "6281234567890", deviceId: "0195a...", label: "WA Utama" },
        ),
        ...errResponses(401),
      },
    },
  },
  "/v1/devices/{deviceId}/channels": {
    get: {
      tags: ["Devices"],
      summary: "Daftar WhatsApp Channels pada device",
      operationId: "listDeviceChannels",
      parameters: [pathParam("deviceId", "ID device.")],
      responses: {
        "200": jsonResp(
          "Daftar channel.",
          obj({
            ok: bool(),
            deviceId: str(),
            channels: arr(obj({ id: str(), name: str(), description: str(), subscriberCount: int() })),
          }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    post: {
      tags: ["Devices"],
      summary: "Buat WhatsApp Channel baru",
      operationId: "createDeviceChannel",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(obj({ name: str("Nama channel."), description: str("Deskripsi opsional.") }, ["name"])),
      responses: {
        "200": jsonResp("Channel dibuat.", obj({ ok: bool(), deviceId: str(), channel: obj({ id: str(), name: str() }) })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/config": {
    get: {
      tags: ["Devices"],
      summary: "Ambil konfigurasi sesi device",
      operationId: "getDeviceConfig",
      parameters: [pathParam("deviceId", "ID device.")],
      responses: {
        "200": jsonResp(
          "Konfigurasi device.",
          obj({
            ok: bool(),
            deviceId: str(),
            config: obj({
              autoRejectCalls: bool(),
              maxReconnectAttempts: int(undefined, { nullable: true }),
              reconnectBaseDelay: int(),
            }),
          }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    patch: {
      tags: ["Devices"],
      summary: "Perbarui sebagian konfigurasi sesi device",
      operationId: "updateDeviceConfig",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(
        obj({
          autoRejectCalls: bool("Tolak panggilan masuk otomatis."),
          maxReconnectAttempts: int("Maks percobaan reconnect (>= 0 atau null).", { nullable: true, minimum: 0 }),
          reconnectBaseDelay: int("Delay dasar reconnect dalam ms (>= 1000).", { minimum: 1000 }),
        }),
      ),
      responses: {
        "200": jsonResp("Konfigurasi diperbarui.", obj({ ok: bool(), deviceId: str(), config: obj({}) })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/pairing-code": {
    post: {
      tags: ["Devices"],
      summary: "Minta kode pairing 8 digit WhatsApp",
      operationId: "requestPairingCode",
      parameters: [pathParam("deviceId", "ID device (tidak harus berstatus ready).")],
      requestBody: jsonBody(
        obj({ phoneNumber: str("Nomor telepon 10–15 digit (tanpa spasi/simbol).", { example: "6281234567890" }) }, ["phoneNumber"]),
      ),
      responses: {
        "200": jsonResp(
          "Kode pairing diterbitkan.",
          obj({ ok: bool(), deviceId: str(), pairingCode: str(), status: str() }),
        ),
        ...errResponses(400, 401, 404, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/presence": {
    patch: {
      tags: ["Devices"],
      summary: "Atur status presence global online/offline",
      operationId: "setDevicePresence",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(obj({ available: bool("True (default) untuk online, false untuk offline.", { default: true }) })),
      responses: {
        "200": jsonResp("Presence diperbarui.", obj({ ok: bool(), deviceId: str(), available: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/presence/subscribe": {
    post: {
      tags: ["Devices"],
      summary: "Subscribe pembaruan presence chat",
      operationId: "subscribeChatPresence",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(obj({ chatId: str("JID chat target.") }, ["chatId"])),
      responses: {
        "200": jsonResp("Berhasil subscribe.", obj({ ok: bool(), deviceId: str(), chatId: str(), subscribed: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/presence/{chatId}": {
    get: {
      tags: ["Devices"],
      summary: "Ambil status presence terakhir chat",
      operationId: "getChatPresence",
      parameters: [
        pathParam("deviceId", "ID device."),
        pathParam("chatId", "JID chat (URL-encoded)."),
      ],
      responses: {
        "200": jsonResp(
          "Status presence.",
          obj({
            ok: bool(),
            deviceId: str(),
            presence: obj(
              {
                chatId: str(),
                participants: arr(obj({ id: str(), state: str(), lastSeen: int() })),
                observedAt: str(),
              },
              undefined,
            ),
          }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/profile": {
    get: {
      tags: ["Devices"],
      summary: "Ambil profil akun WhatsApp device",
      operationId: "getDeviceProfile",
      parameters: [pathParam("deviceId", "ID device.")],
      responses: {
        "200": jsonResp(
          "Profil WhatsApp.",
          obj({ ok: bool(), deviceId: str(), profile: obj({ name: str(), about: str(), phone: str() }) }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    patch: {
      tags: ["Devices"],
      summary: "Perbarui nama atau bio akun WhatsApp",
      operationId: "updateDeviceProfile",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(obj({ name: str("Nama tampilan baru."), about: str("Teks bio/about baru.") })),
      responses: {
        "200": jsonResp(
          "Profil diperbarui.",
          obj({ ok: bool(), deviceId: str(), profile: obj({ name: str(), about: str(), phone: str() }) }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/devices/{deviceId}/profile/picture": {
    get: {
      tags: ["Devices"],
      summary: "Unduh stream foto profil WhatsApp",
      operationId: "getDeviceProfilePicture",
      parameters: [pathParam("deviceId", "ID device.")],
      responses: {
        "200": {
          description: "Binary stream gambar (fallback `image/jpeg`).",
          content: { "image/jpeg": { schema: { type: "string", format: "binary" } } },
        },
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    post: {
      tags: ["Devices"],
      summary: "Pasang foto profil WhatsApp",
      operationId: "setDeviceProfilePicture",
      parameters: [pathParam("deviceId", "ID device.")],
      requestBody: jsonBody(
        obj(
          {
            imageBase64: str("Data gambar ter-encode base64."),
            mimetype: str("MIME type gambar.", { example: "image/jpeg" }),
          },
          ["imageBase64", "mimetype"],
        ),
      ),
      responses: {
        "200": jsonResp("Foto profil diperbarui.", obj({ ok: bool(), deviceId: str(), success: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    delete: {
      tags: ["Devices"],
      summary: "Hapus foto profil WhatsApp",
      operationId: "deleteDeviceProfilePicture",
      parameters: [pathParam("deviceId", "ID device.")],
      responses: {
        "200": jsonResp("Foto profil dihapus.", obj({ ok: bool(), deviceId: str(), success: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/contacts": {
    get: {
      tags: ["Contacts"],
      summary: "Daftar kontak audiens campaign",
      operationId: "listContacts",
      parameters: [
        queryParam("q", str(), "Pencarian substring pada `chatId` atau `name`."),
        queryParam("tag", str(), "Filter berdasarkan nama tag."),
        queryParam("optedOut", str(undefined, { enum: ["true", "false"] }), "Filter status opt-out."),
        queryParam("page", int(undefined, { default: 1, minimum: 1 }), "Nomor halaman."),
        queryParam("limit", int(undefined, { default: 20, minimum: 1, maximum: 100 }), "Jumlah per halaman (1–100)."),
      ],
      responses: {
        "200": jsonResp(
          "Daftar kontak.",
          obj({
            ok: bool(),
            contacts: arr(
              obj({
                id: str(),
                chatId: str(undefined, { nullable: true }),
                name: str(undefined, { nullable: true }),
                tags: str("String array JSON."),
                optedOut: bool(),
                notes: str(undefined, { nullable: true }),
                createdAt: str(),
              }),
            ),
            total: int(),
            page: int(),
          }),
        ),
        ...errResponses(401),
      },
    },
    post: {
      tags: ["Contacts"],
      summary: "Upsert satu kontak atau impor massal CSV",
      description:
        "Kirim `{ csv }` untuk impor bulk RFC4180 (maks 5 MB / 10.000 baris; header wajib salah satu: `phone|nomor|no|wa|whatsapp|notelp|notelepon|msisdn`), atau kirim `{ chatId/nomor, name?, tags?, notes? }` untuk upsert tunggal (`201`).",
      operationId: "upsertOrImportContacts",
      requestBody: jsonBody(
        obj({
          csv: str("Payload CSV untuk mode bulk import (eksklusif dengan upsert tunggal).", { maxLength: 5_000_000 }),
          chatId: str("Nomor WhatsApp atau JID (wajib untuk mode tunggal kecuali `nomor` diisi)."),
          nomor: str("Alias opsional untuk `chatId`."),
          name: str("Nama kontak."),
          tags: arr(str(), "Daftar tag."),
          notes: str("Catatan opsional."),
        }),
        { chatId: "6281234567890", name: "Budi", tags: ["vip", "jakarta"] },
      ),
      responses: {
        "200": jsonResp("Bulk CSV import selesai.", obj({ ok: bool(), inserted: int(), updated: int(), skipped: int(), invalid: int() })),
        "201": jsonResp("Kontak tunggal tersimpan.", obj({ ok: bool(), chatId: str() })),
        ...errResponses(400, 401),
      },
    },
  },
  "/v1/contacts/{id}": {
    patch: {
      tags: ["Contacts"],
      summary: "Perbarui kontak audiens",
      operationId: "updateContact",
      parameters: [pathParam("id", "ID kontak.")],
      requestBody: jsonBody(
        obj({
          name: str("Nama kontak (maks 100 karakter).", { nullable: true, maxLength: 100 }),
          tags: arr(str(), "Daftar tag (maks 10).", { maxItems: 10 }),
          optedOut: bool("Flag opt-out."),
          notes: str("Catatan (maks 500 karakter).", { nullable: true, maxLength: 500 }),
        }),
      ),
      responses: {
        "200": jsonResp("Kontak diperbarui.", obj({ ok: bool() })),
        ...errResponses(400, 401, 404),
      },
    },
    delete: {
      tags: ["Contacts"],
      summary: "Hapus kontak audiens",
      operationId: "deleteContact",
      parameters: [pathParam("id", "ID kontak.")],
      responses: {
        "200": jsonResp("Kontak dihapus.", obj({ ok: bool() })),
        ...errResponses(401, 404),
      },
    },
  },
  "/v1/contacts/{id}/block": {
    post: {
      tags: ["Contacts"],
      summary: "Blokir kontak WhatsApp",
      operationId: "blockContact",
      parameters: [
        pathParam("id", "Nomor telepon (`628...`/`08...`) atau JID kontak.", "6281234567890"),
        queryParam("deviceId", str(), "ID device spesifik (opsional)."),
      ],
      responses: {
        "200": jsonResp("Kontak diblokir.", obj({ ok: bool(), deviceId: str(), contactId: str(), blocked: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
    delete: {
      tags: ["Contacts"],
      summary: "Buka blokir kontak WhatsApp",
      operationId: "unblockContact",
      parameters: [
        pathParam("id", "Nomor telepon (`628...`/`08...`) atau JID kontak.", "6281234567890"),
        queryParam("deviceId", str(), "ID device spesifik (opsional)."),
      ],
      responses: {
        "200": jsonResp("Blokir dibuka.", obj({ ok: bool(), deviceId: str(), contactId: str(), blocked: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/contacts/check/{number}": {
    get: {
      tags: ["Contacts"],
      summary: "Cek apakah nomor terdaftar di WhatsApp",
      operationId: "checkWhatsAppNumber",
      parameters: [
        pathParam("number", "Nomor telepon (`08...` atau `628...`).", "6281234567890"),
        queryParam("deviceId", str(), "ID device spesifik (opsional)."),
      ],
      responses: {
        "200": jsonResp(
          "Hasil pengecekan.",
          obj({
            ok: bool(),
            deviceId: str(),
            number: str(),
            exists: bool(),
            whatsappId: str(undefined, { nullable: true }),
          }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/campaigns": {
    get: {
      tags: ["Campaigns"],
      summary: "Daftar campaign tenant",
      operationId: "listCampaigns",
      parameters: [queryParam("limit", int(undefined, { default: 20, minimum: 1, maximum: 50 }), "Jumlah campaign (1–50).")],
      responses: {
        "200": jsonResp(
          "Daftar campaign.",
          obj({
            ok: bool(),
            campaigns: arr(
              obj({
                id: str(),
                name: str(),
                status: str(undefined, { enum: ["draft", "scheduled", "running", "paused", "completed", "failed", "cancelled"] }),
                deviceLabel: str(),
                totalRecipients: int(),
                sentCount: int(),
                failedCount: int(),
                skippedCount: int(),
                scheduledAt: str(undefined, { nullable: true }),
                createdAt: str(),
              }),
            ),
          }),
        ),
        ...errResponses(401),
      },
    },
    post: {
      tags: ["Campaigns"],
      summary: "Buat draft campaign blast baru",
      description: "Memerlukan addon `campaign` aktif pada tenant (`403` jika belum aktif).",
      operationId: "createCampaign",
      requestBody: jsonBody(
        obj(
          {
            name: str("Nama campaign (maks 100 karakter).", { maxLength: 100 }),
            messageBody: str("Template pesan mendukung `{{var}}` (maks 4096 karakter).", { maxLength: 4096 }),
            deviceId: str("ID device target (opsional saat draft)."),
            mediaType: str("Jenis media opsional (wajib jika `mediaUrl` diisi).", { enum: ["image", "video", "audio", "document"] }),
            mediaUrl: str("URL publik http(s) media (wajib jika `mediaType` diisi)."),
            filename: str("Nama file lampiran (maks 200 karakter).", { maxLength: 200 }),
            audienceTag: str("Filter audiens berdasarkan tag.", { nullable: true }),
            minDelaySec: num("Delay minimum antar pesan (3–60 dtk).", { minimum: 3, maximum: 60, default: 5 }),
            maxDelaySec: num("Delay maksimum antar pesan (3–60 dtk, >= `minDelaySec`).", { minimum: 3, maximum: 60, default: 15 }),
            scheduledAt: str("Timestamp ISO masa depan (opsional).", { nullable: true }),
          },
          ["name", "messageBody"],
        ),
      ),
      responses: {
        "201": jsonResp(
          "Draft campaign dibuat.",
          obj({ ok: bool(), campaignId: str(), status: str(undefined, { example: "draft" }), variables: arr(str()) }),
        ),
        ...errResponses(400, 401, 403, 404),
      },
    },
  },
  "/v1/campaigns/{id}": {
    get: {
      tags: ["Campaigns"],
      summary: "Detail campaign beserta daftar penerima (maks 1000)",
      operationId: "getCampaign",
      parameters: [pathParam("id", "ID campaign.")],
      responses: {
        "200": jsonResp("Detail campaign.", obj({ ok: bool(), campaign: obj({ id: str(), name: str(), status: str(), recipients: arr(obj({})) }) })),
        ...errResponses(400, 401, 404),
      },
    },
  },
  "/v1/campaigns/{id}/{action}": {
    post: {
      tags: ["Campaigns"],
      summary: "Ubah status lifecycle campaign (start/pause/resume/cancel)",
      description: "Memerlukan addon `campaign` aktif (`403` jika belum aktif).",
      operationId: "transitionCampaign",
      parameters: [
        pathParam("id", "ID campaign."),
        {
          name: "action",
          in: "path",
          required: true,
          description: "Aksi transisi status.",
          schema: { type: "string", enum: ["start", "pause", "resume", "cancel"] },
        },
      ],
      responses: {
        "200": jsonResp(
          "Transisi berhasil.",
          obj({
            ok: bool(),
            campaignId: str(),
            status: str(undefined, { enum: ["scheduled", "running", "paused", "cancelled"] }),
            totalRecipients: int(),
            scheduledAt: str(undefined, { nullable: true }),
          }),
        ),
        ...errResponses(400, 401, 403, 404, 409, 429),
      },
    },
  },
};
