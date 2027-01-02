import { describe, expect, it } from "vitest";
import {
  buildAgentWsUrl,
  buildRealtimeMessageItem,
  canReplyInConversation,
  channelBadgeLabel,
  extractSlashQuery,
  extractTemplateVariables,
  filterCannedResponses,
  filterActivePeerPresence,
  isDuplicateRealtimeMessage,
  renderTemplatePreview,
} from "./inboxHelpers";
import {
  formatBadgeCount,
  formatTitleWithWaitingCount,
} from "../notifications/notificationHelpers";
import { shouldShowSummaryNudge } from "./chatSummaryHelpers";

describe("inboxHelpers", () => {
  it("buildAgentWsUrl menyusun URL WebSocket dengan tenantId, token, dan userId", () => {
    expect(buildAgentWsUrl("wss://rt.example.com/", "t1", "tok123", "u1")).toBe(
      "wss://rt.example.com/ws/agent?tenantId=t1&token=tok123&userId=u1",
    );
    expect(buildAgentWsUrl(null, "t1", "tok123", "u1")).toBeNull();
    expect(buildAgentWsUrl("", "t1", "tok123", "u1")).toBeNull();
  });

  it("extractSlashQuery mendeteksi /shortcut di awal input", () => {
    expect(extractSlashQuery("/halo")).toBe("halo");
    expect(extractSlashQuery("/")).toBe("");
    expect(extractSlashQuery("halo dunia")).toBeNull();
    expect(extractSlashQuery("/halo dunia")).toBeNull();
  });

  it("filterCannedResponses memfilter berdasarkan shortcut atau title", () => {
    const list = [
      { id: "1", shortcut: "salam", title: "Salam Pembuka", body: "Halo kak!" },
      { id: "2", shortcut: "ongkir", title: "Cek Ongkir", body: "Ongkir gratis." },
    ];
    expect(filterCannedResponses(list, "sal").map((x) => x.id)).toEqual(["1"]);
    expect(filterCannedResponses(list, "ongkir").map((x) => x.id)).toEqual(["2"]);
    expect(filterCannedResponses(list, "").length).toBe(2);
  });

  it("filterActivePeerPresence menyaring agen lain pada percakapan aktif yang belum kadaluarsa", () => {
    const now = 100_000;
    const peers = [
      { userId: "me", userName: "Saya", conversationId: "c1", mode: "typing" as const, updatedAt: now - 1000 },
      { userId: "other1", userName: "Budi", conversationId: "c1", mode: "typing" as const, updatedAt: now - 2000 },
      { userId: "other2", userName: "Siti", conversationId: "c1", mode: "focus" as const, updatedAt: now - 20_000 },
      { userId: "other3", userName: "Andi", conversationId: "c2", mode: "focus" as const, updatedAt: now - 1000 },
    ];
    const active = filterActivePeerPresence(peers, "c1", "me", now, 10_000);
    expect(active.map((p) => p.userId)).toEqual(["other1"]);
  });

  it("channelBadgeLabel mengembalikan WA atau Livechat", () => {
    expect(channelBadgeLabel("whatsapp_baileys")).toBe("WA");
    expect(channelBadgeLabel("whatsapp_cloud")).toBe("WA");
    expect(channelBadgeLabel("livechat")).toBe("Livechat");
    expect(channelBadgeLabel(undefined)).toBe("Kanal");
  });

  it("buildRealtimeMessageItem mempertahankan id lokal + messageId agar gambar masuk dirender via proxy media", () => {
    const item = buildRealtimeMessageItem({
      id: "ml-local-1",
      messageId: "wamid-img-1",
      conversationId: "conv-1",
      body: "",
      type: "image",
      direction: "incoming",
      senderType: "contact",
      mimetype: "image/jpeg",
      createdAt: "2026-12-17T08:37:34.110Z",
    });
    expect(item.id).toBe("ml-local-1");
    expect(item.messageId).toBe("wamid-img-1");
    expect(item.direction).toBe("incoming");
    expect(item.mimetype).toBe("image/jpeg");
    // Path proxy media memakai item.id (baris MessageLog lokal), bukan id pesan WA.
    expect(`/api/inbox/conversations/conv-1/messages/${item.id}/media`).toBe(
      "/api/inbox/conversations/conv-1/messages/ml-local-1/media",
    );
  });

  it("isDuplicateRealtimeMessage mendeteksi duplikat berdasarkan id lokal maupun messageId", () => {
    const existing = [{ id: "ml-1", messageId: "wamid-1" }];
    expect(isDuplicateRealtimeMessage(existing, { id: "ml-1" })).toBe(true);
    expect(isDuplicateRealtimeMessage(existing, { messageId: "wamid-1" })).toBe(true);
    expect(isDuplicateRealtimeMessage(existing, { id: "ml-2", messageId: "wamid-2" })).toBe(false);
    expect(isDuplicateRealtimeMessage(existing, {})).toBe(false);
  });

  it("extractTemplateVariables dan renderTemplatePreview memproses format variabel template", () => {
    const body = "Halo {{nama}}, pesanan {{no_order}} sebesar {{nominal}} sudah dikonfirmasi oleh {{nama}}.";
    expect(extractTemplateVariables(body)).toEqual(["nama", "no_order", "nominal"]);
    expect(
      renderTemplatePreview(body, { nama: "Budi", no_order: "INV-101" }),
    ).toBe("Halo Budi, pesanan INV-101 sebesar {{nominal}} sudah dikonfirmasi oleh Budi.");
  });

  it("canReplyInConversation hanya mengizinkan assignee atau permintaan waiting pertama", () => {
    const me = { id: "m1" };
    expect(canReplyInConversation(me, null)).toBe(false);
    expect(
      canReplyInConversation(me, { assignedAgentId: "m1", status: "open", waitingStatus: null }),
    ).toBe(true);
    expect(
      canReplyInConversation(me, { assignedAgentId: "m1", status: "resolved", waitingStatus: null }),
    ).toBe(false);
    expect(
      canReplyInConversation(me, { assignedAgentId: null, status: "open", waitingStatus: null }),
    ).toBe(false);
    expect(
      canReplyInConversation(me, { assignedAgentId: null, status: "pending", waitingStatus: "waiting" }),
    ).toBe(true);
    expect(
      canReplyInConversation(me, { assignedAgentId: null, status: "open", waitingStatus: "waiting" }),
    ).toBe(true);
    expect(
      canReplyInConversation(me, { assignedAgentId: "u2", status: "pending", waitingStatus: "waiting" }),
    ).toBe(false);
  });
});

describe("notificationHelpers", () => {
  it("formatBadgeCount memformat angka badge waiting queue", () => {
    expect(formatBadgeCount(0)).toBe("");
    expect(formatBadgeCount(5)).toBe("5");
    expect(formatBadgeCount(99)).toBe("99");
    expect(formatBadgeCount(120)).toBe("99+");
  });

  it("formatTitleWithWaitingCount menambah, memperbarui, atau menghapus prefix jumlah menunggu", () => {
    expect(formatTitleWithWaitingCount("PintaSend — Inbox", 0)).toBe("PintaSend — Inbox");
    expect(formatTitleWithWaitingCount("PintaSend — Inbox", 3)).toBe("(3) PintaSend — Inbox");
    expect(formatTitleWithWaitingCount("(2) PintaSend — Inbox", 5)).toBe("(5) PintaSend — Inbox");
    expect(formatTitleWithWaitingCount("(2) PintaSend — Inbox", 0)).toBe("PintaSend — Inbox");
  });
});

describe("chatSummaryHelpers", () => {
  it("shouldShowSummaryNudge hanya tampil saat > 10 interaksi dan belum diringkas / ada > 10 pesan baru", () => {
    // <= 10 interaksi -> tidak tampil
    expect(
      shouldShowSummaryNudge({
        messageCount: 10,
        hasSummary: false,
        summaryMessageCount: null,
        hasNewMessages: false,
        dismissedAtCount: null,
      }),
    ).toBe(false);
    // > 10 interaksi, belum ada ringkasan -> tampil
    expect(
      shouldShowSummaryNudge({
        messageCount: 11,
        hasSummary: false,
        summaryMessageCount: null,
        hasNewMessages: false,
        dismissedAtCount: null,
      }),
    ).toBe(true);
    // Sudah ada ringkasan & tidak ada pesan baru -> tidak tampil
    expect(
      shouldShowSummaryNudge({
        messageCount: 15,
        hasSummary: true,
        summaryMessageCount: 15,
        hasNewMessages: false,
        dismissedAtCount: null,
      }),
    ).toBe(false);
    // Sudah ada ringkasan & pesan baru <= 10 -> tidak tampil
    expect(
      shouldShowSummaryNudge({
        messageCount: 20,
        hasSummary: true,
        summaryMessageCount: 12,
        hasNewMessages: true,
        dismissedAtCount: null,
      }),
    ).toBe(false);
    // Sudah ada ringkasan & pesan baru > 10 -> tampil lagi
    expect(
      shouldShowSummaryNudge({
        messageCount: 23,
        hasSummary: true,
        summaryMessageCount: 12,
        hasNewMessages: true,
        dismissedAtCount: null,
      }),
    ).toBe(true);
    // Sudah di-dismiss di 12 pesan, sekarang 20 pesan -> tetap sembunyi
    expect(
      shouldShowSummaryNudge({
        messageCount: 20,
        hasSummary: false,
        summaryMessageCount: null,
        hasNewMessages: false,
        dismissedAtCount: 12,
      }),
    ).toBe(false);
    // Sudah di-dismiss di 12 pesan, sekarang 23 pesan (+11) -> muncul kembali
    expect(
      shouldShowSummaryNudge({
        messageCount: 23,
        hasSummary: false,
        summaryMessageCount: null,
        hasNewMessages: false,
        dismissedAtCount: 12,
      }),
    ).toBe(true);
  });
});
