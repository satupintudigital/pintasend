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

export const chatsLabelsGroupsPaths: OpenApiPaths = {
  "/v1/chats/archive": {
    post: {
      tags: ["Chats"],
      summary: "Arsipkan atau batalkan arsip chat",
      operationId: "archiveChat",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            archive: bool("True (default) untuk arsip, false untuk unarchive.", { default: true }),
            deviceId: deviceIdProp,
          },
          ["chatId"],
        ),
      ),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str(), archived: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/clear": {
    post: {
      tags: ["Chats"],
      summary: "Bersihkan seluruh pesan di dalam chat",
      operationId: "clearChat",
      requestBody: jsonBody(obj({ chatId: chatIdProp, deviceId: deviceIdProp }, ["chatId"])),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/delete": {
    post: {
      tags: ["Chats"],
      summary: "Hapus chat dari sesi WhatsApp",
      operationId: "deleteChat",
      requestBody: jsonBody(obj({ chatId: chatIdProp, deviceId: deviceIdProp }, ["chatId"])),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/list": {
    get: {
      tags: ["Chats"],
      summary: "Daftar chat aktif dengan paginasi",
      operationId: "listChats",
      parameters: [
        queryParam("deviceId", str(), "ID device spesifik (opsional)."),
        queryParam("limit", int(undefined, { default: 100, minimum: 1, maximum: 1000 }), "Maks jumlah chat (1–1000)."),
        queryParam("offset", int(undefined, { default: 0, minimum: 0 }), "Offset paginasi (>= 0)."),
      ],
      responses: {
        "200": jsonResp("Daftar chat.", obj({ ok: bool(), deviceId: str(), chats: arr(obj({})) })),
        ...errResponses(401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/mute": {
    post: {
      tags: ["Chats"],
      summary: "Bisukan atau aktifkan notifikasi chat",
      operationId: "muteChat",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            muteUntil: num("Timestamp epoch hingga kapan dibisukan. Kirim `null` untuk unmute.", { nullable: true, default: null }),
            deviceId: deviceIdProp,
          },
          ["chatId"],
        ),
      ),
      responses: {
        "200": jsonResp(
          "Status mute diperbarui.",
          obj({ ok: bool(), deviceId: str(), chatId: str(), muted: bool(), muteUntil: num(undefined, { nullable: true }) }),
        ),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/pin": {
    post: {
      tags: ["Chats"],
      summary: "Sematkan atau lepas sematan chat",
      operationId: "pinChat",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            pin: bool("True (default) untuk pin, false untuk unpin.", { default: true }),
            deviceId: deviceIdProp,
          },
          ["chatId"],
        ),
      ),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str(), pinned: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/read": {
    post: {
      tags: ["Chats"],
      summary: "Tandai chat atau pesan tertentu sudah dibaca",
      operationId: "markChatRead",
      requestBody: jsonBody(
        obj(
          {
            chatId: chatIdProp,
            messageIds: arr(str(), "Daftar ID pesan spesifik (opsional, maks 100).", { maxItems: 100 }),
            deviceId: deviceIdProp,
          },
          ["chatId"],
        ),
      ),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str(), read: bool() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/chats/typing": {
    post: {
      tags: ["Chats"],
      summary: "Kirim indikator sedang mengetik ke chat",
      operationId: "sendChatTyping",
      requestBody: jsonBody(obj({ chatId: chatIdProp, deviceId: deviceIdProp }, ["chatId"])),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), deviceId: str(), chatId: str() })),
        ...errResponses(400, 401, 404, 409, 429, 500, 502),
      },
    },
  },
  "/v1/labels": {
    get: {
      tags: ["Labels"],
      summary: "Daftar label aktif tenant beserta jumlah kontak",
      operationId: "listLabels",
      responses: {
        "200": jsonResp(
          "Daftar label.",
          obj({
            ok: bool(),
            labels: arr(
              obj({
                id: str(),
                name: str(),
                color: str(),
                contactCount: int(),
                synced: bool(),
                isActive: bool(),
                createdAt: str(),
                updatedAt: str(),
              }),
            ),
          }),
        ),
        ...errResponses(401, 429),
      },
    },
    post: {
      tags: ["Labels"],
      summary: "Buat label baru (opsional sinkron ke Gateway)",
      operationId: "createLabel",
      requestBody: jsonBody(
        obj(
          {
            name: str("Nama label (unik per tenant)."),
            color: str("Warna hex label (default `#6366f1`).", { default: "#6366f1" }),
            sync: bool("Sinkronkan label ke WhatsApp via Gateway."),
            deviceId: deviceIdProp,
          },
          ["name"],
        ),
        { name: "VIP", color: "#10b981", sync: false },
      ),
      responses: {
        "200": jsonResp(
          "Label berhasil dibuat.",
          obj({ ok: bool(), label: obj({ id: str(), name: str(), color: str(), synced: bool() }) }),
        ),
        ...errResponses(400, 401, 409, 429),
      },
    },
  },
  "/v1/labels/{labelId}": {
    put: {
      tags: ["Labels"],
      summary: "Perbarui nama atau warna label",
      operationId: "updateLabel",
      parameters: [pathParam("labelId", "ID label.")],
      requestBody: jsonBody(obj({ name: str(), color: str(), deviceId: deviceIdProp })),
      responses: {
        "200": jsonResp("Label diperbarui.", obj({ ok: bool(), labelId: str() })),
        ...errResponses(400, 401, 404, 409, 429),
      },
    },
    delete: {
      tags: ["Labels"],
      summary: "Nonaktifkan (soft-delete) label",
      operationId: "deleteLabel",
      parameters: [pathParam("labelId", "ID label.")],
      responses: {
        "200": jsonResp("Label dihapus.", obj({ ok: bool(), labelId: str() })),
        ...errResponses(400, 401, 404, 429),
      },
    },
  },
  "/v1/labels/{labelId}/chats": {
    get: {
      tags: ["Labels"],
      summary: "Daftar chat yang memiliki label",
      operationId: "listLabelChats",
      parameters: [
        pathParam("labelId", "ID label."),
        queryParam("limit", int(undefined, { default: 50, minimum: 1, maximum: 1000 }), "Jumlah data (1–1000)."),
        queryParam("offset", int(undefined, { default: 0, minimum: 0 }), "Offset paginasi."),
      ],
      responses: {
        "200": jsonResp(
          "Daftar chat pada label.",
          obj({
            ok: bool(),
            label: obj({ id: str(), name: str(), color: str() }),
            chats: arr(obj({ chatId: str(), addedAt: str() })),
          }),
        ),
        ...errResponses(400, 401, 404, 429),
      },
    },
    post: {
      tags: ["Labels"],
      summary: "Tambahkan satu chat ke label",
      operationId: "assignChatToLabel",
      parameters: [pathParam("labelId", "ID label.")],
      requestBody: jsonBody(obj({ chatId: str("Chat ID."), deviceId: deviceIdProp }, ["chatId"])),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), added: bool(), reason: str() })),
        ...errResponses(400, 401, 404, 429),
      },
    },
  },
  "/v1/labels/{labelId}/chats/bulk": {
    post: {
      tags: ["Labels"],
      summary: "Tambahkan hingga 100 chat ke label sekaligus",
      operationId: "bulkAssignChatsToLabel",
      parameters: [pathParam("labelId", "ID label.")],
      requestBody: jsonBody(
        obj(
          {
            chatIds: arr(str(), "Daftar chat ID (1–100 item).", { minItems: 1, maxItems: 100 }),
            deviceId: deviceIdProp,
          },
          ["chatIds"],
        ),
      ),
      responses: {
        "200": jsonResp("Berhasil.", obj({ ok: bool(), added: int(), skipped: int() })),
        ...errResponses(400, 401, 404, 429),
      },
    },
  },
  "/v1/labels/{labelId}/chats/{chatId}": {
    delete: {
      tags: ["Labels"],
      summary: "Hapus chat dari label",
      operationId: "removeChatFromLabel",
      parameters: [
        pathParam("labelId", "ID label."),
        pathParam("chatId", "Chat ID (URL-encoded)."),
      ],
      responses: {
        "200": jsonResp("Chat dilepas dari label.", obj({ ok: bool(), removed: bool() })),
        ...errResponses(400, 401, 404, 429),
      },
    },
  },
  "/v1/groups": {
    get: {
      tags: ["Groups"],
      summary: "Daftar grup WhatsApp pada device ready",
      operationId: "listGroups",
      parameters: [
        queryParam("deviceId", str(), "ID device spesifik (opsional)."),
        queryParam("limit", int(undefined, { default: 1000, minimum: 1, maximum: 1000 }), "Maks grup (1–1000)."),
        queryParam("offset", int(undefined, { default: 0, minimum: 0 }), "Offset paginasi."),
      ],
      responses: {
        "200": jsonResp(
          "Daftar grup.",
          obj({
            ok: bool(),
            deviceId: str(),
            count: int(),
            groups: arr(
              obj({
                id: str(),
                name: str(),
                participantsCount: int(),
                isAdmin: bool(),
                linkedParentJID: str(),
              }),
            ),
          }),
        ),
        ...errResponses(401, 404, 409, 429, 500, 502),
      },
    },
  },
};
