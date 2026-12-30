import {
  type OpenApiPaths,
  arr,
  bool,
  chatIdProp,
  deviceIdProp,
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

export const messagesAddonsRetentionPaths: OpenApiPaths = {
  "/v1/messages": {
    post: {
      tags: ["Messages"],
      summary: "Kirim pesan teks atau media WhatsApp",
      description:
        "Mendukung `application/json` (teks, `mediaUrl`, atau `mediaBase64`) serta `multipart/form-data` (upload file hingga 25 MB ke R2). Gunakan header `Idempotency-Key` (8–128 karakter `[A-Za-z0-9._-]`) untuk mencegah kirim ganda.",
      operationId: "sendMessage",
      parameters: [
        {
          name: "Idempotency-Key",
          in: "header",
          required: false,
          description: "Kunci idempotensi opsional (8–128 karakter `[A-Za-z0-9._-]`). Replay menyertakan header `x-pintasend-idempotent-replay: true`.",
          schema: str(undefined, { minLength: 8, maxLength: 128 }),
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: obj(
              {
                to: chatIdProp,
                text: str("Isi pesan teks (maks 4096 karakter) atau caption media (maks 1024 karakter).", { maxLength: 4096 }),
                deviceId: deviceIdProp,
                mentions: arr(str(), "Daftar nomor yang di-mention (maks 50).", { maxItems: 50 }),
                replyTo: str("ID pesan yang dikutip (maks 300 karakter).", { maxLength: 300 }),
                mediaType: str("Jenis media (wajib jika mengirim media).", {
                  enum: ["image", "video", "audio", "document", "sticker"],
                }),
                mediaUrl: str("URL publik http(s) media (maks 2048 karakter). Eksklusif dengan `mediaBase64`.", { maxLength: 2048 }),
                mediaBase64: str("Payload media base64 tanpa prefix `data:...;base64,`. Maks 20.000.000 karakter.", { maxLength: 20_000_000 }),
                mimetype: str("MIME type media (wajib jika memakai `mediaBase64`)."),
                filename: str("Nama file media (maks 255 karakter).", { maxLength: 255 }),
              },
              ["to"],
            ),
            example: {
              to: "6281234567890",
              text: "Halo! Pesanan #INV-1001 sedang diproses.",
            },
          },
          "multipart/form-data": {
            schema: obj(
              {
                to: chatIdProp,
                file: str("File media (maks 25 MB).", { format: "binary" }),
                mediaType: str("Jenis media.", { enum: ["image", "video", "audio", "document", "sticker"] }),
                text: str("Caption media (maks 1024 karakter).", { maxLength: 1024 }),
                deviceId: deviceIdProp,
                replyTo: str("ID pesan yang dikutip."),
                filename: str("Nama file opsional."),
              },
              ["to", "file", "mediaType"],
            ),
          },
        },
      },
      responses: {
        "200": jsonResp(
          "Pesan berhasil dikirim.",
          obj({
            ok: bool(),
            deviceId: str(),
            to: str(),
            messageId: str(),
            watermark: bool("True jika footnote watermark diterapkan."),
            delayMs: int("Delay acak (ms) bila addon aktif."),
            mediaType: str(),
            stored: bool("True jika file diunggah ke R2."),
          }),
          { ok: true, deviceId: "0195a...", to: "6281234567890@c.us", messageId: "3EB0...", watermark: true },
        ),
        ...errResponses(400, 401, 402, 404, 409, 413, 429, 500, 502),
      },
    },
  },
  "/v1/messages/{chatId}/history": {
    get: {
      tags: ["Messages"],
      summary: "Baca riwayat pesan chat",
      description: "Membaca riwayat pesan dari database lokal gateway. Parameter `offset` dan `after` bersifat saling eksklusif.",
      operationId: "getChatHistory",
      parameters: [
        pathParam("chatId", "Nomor telepon atau JID (URL-encoded).", "6281234567890@c.us"),
        queryParam("limit", int(undefined, { minimum: 1, maximum: 100 }), "Jumlah pesan (min 1, diklem maks 100)."),
        queryParam("offset", int(undefined, { minimum: 0 }), "Offset paginasi (>= 0; eksklusif dengan `after`)."),
        queryParam("after", str(), "Cursor message ID untuk keyset pagination (eksklusif dengan `offset`)."),
        queryParam("inlineMedia", str(undefined, { enum: ["true", "false"] }), "Set `false` untuk menghilangkan base64 media."),
      ],
      responses: {
        "200": jsonResp(
          "Daftar pesan berhasil diambil.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messages: arr(obj({})) }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/batch/{batchId}": {
    get: {
      tags: ["Messages"],
      summary: "Cek status batch broadcast async",
      operationId: "getMessageBatchStatus",
      parameters: [pathParam("batchId", "ID batch hasil `POST /v1/messages/send-bulk`.")],
      responses: {
        "200": jsonResp(
          "Status batch broadcast.",
          obj({
            batch: obj({
              batchId: str(),
              status: str(),
              progress: obj({}),
              results: arr(obj({})),
              startedAt: str(undefined, { nullable: true }),
              completedAt: str(undefined, { nullable: true }),
            }),
          }),
        ),
        ...errResponses(400, 401, 404, 502),
      },
    },
  },
  "/v1/messages/contact": {
    post: {
      tags: ["Messages"],
      summary: "Kirim kartu kontak WhatsApp",
      operationId: "sendContactMessage",
      requestBody: jsonBody(
        obj(
          {
            to: chatIdProp,
            contactName: str("Nama tampilan kontak (maks 255 karakter).", { maxLength: 255 }),
            contactNumber: str("Nomor telepon kontak (maks 30 karakter).", { maxLength: 30 }),
            replyTo: str("ID pesan yang dikutip."),
            deviceId: deviceIdProp,
          },
          ["to", "contactName", "contactNumber"],
        ),
        { to: "6281234567890", contactName: "CS PintaSend", contactNumber: "628111222333" },
      ),
      responses: {
        "200": jsonResp(
          "Kartu kontak terkirim.",
          obj({ ok: bool(), deviceId: str(), to: str(), messageId: str(), kind: str(undefined, { example: "contact" }) }),
        ),
        ...errResponses(400, 401, 402, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/delete": {
    post: {
      tags: ["Messages"],
      summary: "Hapus atau tarik (revoke) pesan",
      operationId: "deleteMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageId: str("ID pesan yang akan dihapus."),
            forEveryone: bool("True (default) untuk menghapus untuk semua orang.", { default: true }),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Pesan dihapus.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), deleted: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/edit": {
    post: {
      tags: ["Messages"],
      summary: "Sunting teks pesan terkirim",
      operationId: "editMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageId: str("ID pesan yang disunting."),
            text: str("Teks pengganti (maks 4096 karakter).", { maxLength: 4096 }),
            mentions: arr(str(), "Nomor/JID yang di-mention."),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId", "text"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Pesan berhasil disunting.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), edited: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/forward": {
    post: {
      tags: ["Messages"],
      summary: "Teruskan pesan ke chat lain",
      operationId: "forwardMessage",
      requestBody: jsonBody(
        obj(
          {
            fromChatId: str("Chat sumber (nomor atau JID)."),
            toChatId: str("Chat tujuan (nomor atau JID)."),
            messageId: str("ID pesan yang diteruskan."),
            deviceId: deviceIdProp,
          },
          ["fromChatId", "toChatId", "messageId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Pesan berhasil diteruskan.",
          obj({
            ok: bool(),
            deviceId: str(),
            fromChatId: str(),
            toChatId: str(),
            messageId: str("ID pesan baru atau null.", { nullable: true }),
            forwarded: bool(),
          }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/location": {
    post: {
      tags: ["Messages"],
      summary: "Kirim pesan lokasi geografis",
      operationId: "sendLocationMessage",
      requestBody: jsonBody(
        obj(
          {
            to: chatIdProp,
            latitude: num("Lintang (-90 sampai 90).", { minimum: -90, maximum: 90 }),
            longitude: num("Bujur (-180 sampai 180).", { minimum: -180, maximum: 180 }),
            description: str("Label lokasi."),
            address: str("Alamat lengkap."),
            replyTo: str("ID pesan yang dikutip."),
            deviceId: deviceIdProp,
          },
          ["to", "latitude", "longitude"],
        ),
        { to: "6281234567890", latitude: -6.2088, longitude: 106.8456, description: "Kantor Pusat" },
      ),
      responses: {
        "200": jsonResp(
          "Lokasi terkirim.",
          obj({ ok: bool(), deviceId: str(), to: str(), messageId: str(), kind: str(undefined, { example: "location" }) }),
        ),
        ...errResponses(400, 401, 402, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/pin": {
    post: {
      tags: ["Messages"],
      summary: "Sematkan (pin) pesan di chat",
      operationId: "pinMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageId: str("ID pesan yang di-pin."),
            durationSeconds: int("Durasi pin dalam detik (24j, 7h, atau 30h).", {
              enum: [86400, 604800, 2592000],
              default: 86400,
            }),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Pesan disematkan.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), pinned: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/unpin": {
    post: {
      tags: ["Messages"],
      summary: "Lepas sematan (unpin) pesan",
      operationId: "unpinMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageId: str("ID pesan yang di-unpin."),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Sematan dilepas.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), unpinned: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/poll": {
    post: {
      tags: ["Messages"],
      summary: "Kirim polling WhatsApp",
      operationId: "sendPollMessage",
      requestBody: jsonBody(
        obj(
          {
            to: chatIdProp,
            name: str("Pertanyaan polling (maks 255 karakter).", { maxLength: 255 }),
            options: arr(str(undefined, { minLength: 1, maxLength: 100 }), "2–12 pilihan jawaban.", {
              minItems: 2,
              maxItems: 12,
            }),
            allowMultipleAnswers: bool("Izinkan memilih lebih dari satu jawaban."),
            replyTo: str("ID pesan yang dikutip."),
            deviceId: deviceIdProp,
          },
          ["to", "name", "options"],
        ),
        { to: "6281234567890", name: "Jadwal demo?", options: ["Pagi", "Siang", "Sore"] },
      ),
      responses: {
        "200": jsonResp(
          "Polling terkirim.",
          obj({ ok: bool(), deviceId: str(), to: str(), messageId: str(), kind: str(undefined, { example: "poll" }) }),
        ),
        ...errResponses(400, 401, 402, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/react": {
    post: {
      tags: ["Messages"],
      summary: "Beri atau hapus reaksi emoji pada pesan",
      operationId: "reactToMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: str("Full chat JID (tidak dinormalisasi otomatis)."),
            messageId: str("ID pesan target."),
            emoji: str("Emoji reaksi (maks 32 karakter). String kosong menghapus reaksi.", { maxLength: 32, default: "" }),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId"],
        ),
        { chatId: "6281234567890@c.us", messageId: "3EB0...", emoji: "👍" },
      ),
      responses: {
        "200": jsonResp(
          "Reaksi diperbarui.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), emoji: str() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/reply": {
    post: {
      tags: ["Messages"],
      summary: "Balas (quoted reply) pesan",
      operationId: "replyToMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            quotedMessageId: str("ID pesan yang dibalas."),
            text: str("Isi balasan (maks 4096 karakter).", { maxLength: 4096 }),
            mentions: arr(str(), "Nomor/JID yang di-mention."),
            deviceId: deviceIdProp,
          },
          ["chatId", "quotedMessageId", "text"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Balasan terkirim.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(undefined, { nullable: true }), replied: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/send-bulk": {
    post: {
      tags: ["Messages"],
      summary: "Antrekan broadcast massal async (1–100 pesan)",
      operationId: "sendBulkMessages",
      requestBody: jsonBody(
        obj(
          {
            messages: arr(
              obj(
                {
                  to: chatIdProp,
                  type: str("Tipe pesan.", { enum: ["text", "image", "video", "audio", "document"] }),
                  content: obj({ text: str(undefined, { maxLength: 4096 }) }, undefined, "Konten pesan sesuai `type`."),
                  variables: obj({}, undefined, "Variabel substitusi template (`Record<string, string>`)."),
                },
                ["to", "type", "content"],
              ),
              "Daftar pesan (1–100 item).",
              { minItems: 1, maxItems: 100 },
            ),
            delayBetweenMessages: int("Jeda antar pesan dalam ms (1000–60000).", { minimum: 1000, maximum: 60000 }),
            randomizeDelay: bool("Acak jeda antar pesan."),
            stopOnError: bool("Hentikan batch saat error pertama."),
            deviceId: deviceIdProp,
          },
          ["messages"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Batch berhasil diantrekan.",
          obj({
            ok: bool(),
            deviceId: str(),
            batchId: str(),
            status: str(),
            totalMessages: int(),
            estimatedCompletionTime: str(),
          }),
        ),
        ...errResponses(400, 401, 402, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/send-template": {
    post: {
      tags: ["Messages"],
      summary: "Kirim pesan template tersimpan dengan variabel",
      operationId: "sendTemplateMessage",
      requestBody: jsonBody(
        obj(
          {
            to: chatIdProp,
            templateName: str("Nama template kanonis atau legacy (maks 100 karakter).", { maxLength: 100 }),
            vars: obj({}, undefined, "Pasangan kunci-nilai variabel string (maks 50 kunci)."),
            deviceId: deviceIdProp,
          },
          ["to", "templateName"],
        ),
        { to: "6281234567890", templateName: "sapaan_pelanggan", vars: { nama: "Budi" } },
      ),
      responses: {
        "200": jsonResp(
          "Template terkirim.",
          obj({ ok: bool(), deviceId: str(), to: str(), messageId: str(), templateName: str(), watermark: bool() }),
        ),
        ...errResponses(400, 401, 402, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/messages/star": {
    post: {
      tags: ["Messages"],
      summary: "Tandai bintang / hapus bintang pada pesan",
      operationId: "starMessage",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageId: str("ID pesan."),
            star: bool("True (default) untuk bintang, false untuk hapus.", { default: true }),
            deviceId: deviceIdProp,
          },
          ["chatId", "messageId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Status bintang diperbarui.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), messageId: str(), starred: bool() }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/addons/remove-watermark": {
    get: {
      tags: ["Addons"],
      summary: "Cek status addon hapus watermark",
      operationId: "getRemoveWatermarkAddon",
      responses: {
        "200": jsonResp(
          "Status addon tenant.",
          obj({ ok: bool(), addon: str(undefined, { example: "remove_watermark" }), active: bool(), watermark: bool() }),
        ),
        ...errResponses(401, 429, 500),
      },
    },
    post: {
      tags: ["Addons"],
      summary: "Aktifkan atau nonaktifkan watermark pesan",
      operationId: "setRemoveWatermarkAddon",
      requestBody: jsonBody(
        obj({ active: bool("`true` menghapus watermark, `false` memulihkannya.") }, ["active"]),
        { active: true },
      ),
      responses: {
        "200": jsonResp(
          "Status addon diperbarui.",
          obj({ ok: bool(), addon: str(undefined, { example: "remove_watermark" }), active: bool(), watermark: bool() }),
        ),
        ...errResponses(400, 401, 404, 429, 500),
      },
    },
  },
  "/v1/hooks/{token}": {
    post: {
      tags: ["Messages"],
      summary: "Trigger notifikasi template lewat inbound webhook token",
      operationId: "triggerNotificationHook",
      security: [],
      parameters: [
        {
          name: "token",
          in: "path",
          required: true,
          schema: { type: "string" },
          description: "Token inbound webhook (`whk_...`) milik NotificationTemplate aktif.",
        },
      ],
      requestBody: jsonBody(
        obj({
          to: str("Tujuan penerima (hanya untuk mode target dynamic)."),
          vars: obj({}),
          mentions: arr(str()),
          mediaUrl: str("URL media opsional."),
        }),
        { vars: { name: "Mahasiswa Baru" } },
      ),
      responses: {
        "200": jsonResp("Notifikasi berhasil dikirim.", obj({ ok: bool(), messageId: str() })),
        ...errResponses(400, 401, 429, 500, 502),
      },
    },
  },
  "/v1/retention-requests": {
    get: {
      tags: ["Retention"],
      summary: "Ambil durasi retensi efektif & riwayat pengajuan",
      operationId: "listRetentionRequests",
      responses: {
        "200": jsonResp(
          "Konfigurasi retensi & daftar pengajuan.",
          obj({
            retentionDays: int(),
            defaultRetentionDays: int(undefined, { example: 30 }),
            maxRetentionDays: int(undefined, { example: 365 }),
            requests: arr(obj({})),
          }),
        ),
        ...errResponses(401, 500),
      },
    },
    post: {
      tags: ["Retention"],
      summary: "Ajukan perpanjangan retensi pesan (30–365 hari)",
      operationId: "createRetentionRequest",
      requestBody: jsonBody(
        obj(
          {
            reason: str("Alasan tertulis pengajuan (1–1000 karakter).", { minLength: 1, maxLength: 1000 }),
            retentionDays: int("Durasi retensi yang diminta (30–365 hari).", { minimum: 30, maximum: 365 }),
          },
          ["reason", "retentionDays"],
        ),
        { reason: "Kepatuhan audit transaksi 6 bulan.", retentionDays: 180 },
      ),
      responses: {
        "201": jsonResp("Pengajuan berhasil dibuat.", obj({ id: str(), status: str(undefined, { example: "pending" }), retentionDays: int() })),
        ...errResponses(400, 401, 409, 500),
      },
    },
  },
};
