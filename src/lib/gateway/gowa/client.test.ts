import { describe, it, expect, vi, afterEach } from "vitest";
import { GowaClient } from "./client";

describe("GowaClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sendText posts to /devices/:id/messages/send-text with Basic Auth and X-Device-Id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 200, message: "ok", results: { messageId: "msg_1" } }), {
        status: 200,
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new GowaClient({ baseUrl: "https://gowa.example.com", username: "u", password: "p" });
    const result = await client.sendText("dev_1", "62812@c.us", "hello");

    expect(result).toEqual({ messageId: "msg_1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://gowa.example.com/devices/dev_1/messages/send-text",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "X-Device-Id": "dev_1",
          Authorization: expect.stringMatching(/^Basic /),
        }),
      })
    );
  });

  it("unwraps {code, message, results} envelope", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 200, message: "ok", results: { messageId: "m1" } }), {
        status: 200,
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new GowaClient({ baseUrl: "https://gowa.example.com", username: "u", password: "p" });
    const result = await client.sendText("dev_1", "62812@c.us", "hello");

    expect(result).toEqual({ messageId: "m1" });
  });
});
