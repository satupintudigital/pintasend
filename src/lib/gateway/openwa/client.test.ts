import { describe, it, expect, vi, afterEach } from "vitest";
import { OpenwaClient } from "./client";

describe("OpenwaClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sendText posts to /api/sessions/:id/messages/send-text with X-API-Key", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ messageId: "msg_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const client = new OpenwaClient({ baseUrl: "https://gateway.example.com", apiKey: "k1" });
    const result = await client.sendText("sess_1", "62812@c.us", "hello");

    expect(result).toEqual({ messageId: "msg_1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://gateway.example.com/api/sessions/sess_1/messages/send-text",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-API-Key": "k1" }),
      })
    );
  });
});
