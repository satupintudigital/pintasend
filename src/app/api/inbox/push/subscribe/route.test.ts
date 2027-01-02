import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";
import { auth } from "@/lib/auth";
import { changesChatD1, getChatD1 } from "@/lib/d1Chat";
import { base64UrlEncode } from "@/lib/notifications/webPush";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  changesChatD1: vi.fn(),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const IMPERSONATOR = {
  user: {
    id: "u-admin",
    tenantId: "t1",
    role: "platform_admin",
    impersonatedTenantId: "t1",
  },
} as never;
const FAKE_D1 = { prepare: vi.fn() } as never;

const VALID_ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc-123";
const VALID_P256DH = (() => {
  const bytes = new Uint8Array(65);
  bytes[0] = 0x04;
  bytes.fill(7, 1);
  return base64UrlEncode(bytes);
})();
const VALID_AUTH = (() => {
  const bytes = new Uint8Array(16);
  bytes.fill(9);
  return base64UrlEncode(bytes);
})();

function makePost(body: unknown, headers?: Record<string, string>) {
  return new Request("http://localhost/api/inbox/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/inbox/push/subscribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(changesChatD1).mockResolvedValue(1);
  });

  it("returns 403 when caller is impersonating a tenant", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATOR);
    const res = await POST(
      makePost({
        endpoint: VALID_ENDPOINT,
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      }),
    );
    expect(res.status).toBe(403);
    expect(changesChatD1).not.toHaveBeenCalled();
  });

  it("persists a valid https subscription with valid P-256 p256dh and 16-byte auth", async () => {
    const res = await POST(
      makePost(
        {
          endpoint: VALID_ENDPOINT,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
          userAgent: "Mozilla/5.0 PintaSend",
        },
        { "user-agent": "HeaderUA" },
      ),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(typeof json.id).toBe("string");
    expect(changesChatD1).toHaveBeenCalledTimes(1);
    const [, params] = vi.mocked(changesChatD1).mock.calls[0];
    expect(params?.[1]).toBe("t1");
    expect(params?.[2]).toBe("u1");
    expect(params?.[3]).toBe(VALID_ENDPOINT);
    expect(params?.[4]).toBe(VALID_P256DH);
    expect(params?.[5]).toBe(VALID_AUTH);
    expect(params?.[6]).toBe("Mozilla/5.0 PintaSend");
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://localhost/push",
    "https://localhost./push",
    "https://127.0.0.1/push",
    "https://[::1]/push",
    "https://[::]/push",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/push",
    "https://172.16.0.10/push",
    "https://192.168.1.1/push",
    "https://[::ffff:127.0.0.1]/push",
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://foo.internal/push",
    `https://fcm.googleapis.com/${"a".repeat(2049)}`,
    "not-a-url",
  ])("rejects unsafe or invalid endpoint %s with 400", async (endpoint) => {
    const res = await POST(
      makePost({
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      }),
    );
    expect(res.status).toBe(400);
    expect(changesChatD1).not.toHaveBeenCalled();
  });

  it("rejects malformed p256dh and auth keys with 400", async () => {
    const wrongPrefix = new Uint8Array(65);
    wrongPrefix[0] = 0x02;
    const wrongLenP256dh = new Uint8Array(32);
    wrongLenP256dh[0] = 0x04;
    const wrongLenAuth = new Uint8Array(15);

    const badCases = [
      { p256dh: base64UrlEncode(wrongPrefix), auth: VALID_AUTH },
      { p256dh: base64UrlEncode(wrongLenP256dh), auth: VALID_AUTH },
      { p256dh: "not+valid/base64url", auth: VALID_AUTH },
      { p256dh: "a".repeat(201), auth: VALID_AUTH },
      { p256dh: VALID_P256DH, auth: base64UrlEncode(wrongLenAuth) },
      { p256dh: VALID_P256DH, auth: "bad+auth/secret!" },
      { p256dh: VALID_P256DH, auth: "a".repeat(101) },
    ];

    for (const keys of badCases) {
      const res = await POST(makePost({ endpoint: VALID_ENDPOINT, keys }));
      expect(res.status).toBe(400);
    }
    expect(changesChatD1).not.toHaveBeenCalled();
  });

  it("rejects oversized userAgent in body with 400 and caps header user-agent at 512", async () => {
    const resTooLong = await POST(
      makePost({
        endpoint: VALID_ENDPOINT,
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        userAgent: "x".repeat(513),
      }),
    );
    expect(resTooLong.status).toBe(400);
    expect(changesChatD1).not.toHaveBeenCalled();

    const resHeader = await POST(
      makePost(
        {
          endpoint: VALID_ENDPOINT,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
        { "user-agent": "y".repeat(600) },
      ),
    );
    expect(resHeader.status).toBe(200);
    const [, params] = vi.mocked(changesChatD1).mock.calls[0];
    expect((params?.[6] as string).length).toBe(512);
  });

  it("handles DELETE with endpoint length guard", async () => {
    const badDel = await DELETE(
      new Request("http://localhost/api/inbox/push/subscribe", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: `https://fcm.googleapis.com/${"a".repeat(2049)}` }),
      }),
    );
    expect(badDel.status).toBe(400);

    const okDel = await DELETE(
      new Request("http://localhost/api/inbox/push/subscribe", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: VALID_ENDPOINT }),
      }),
    );
    expect(okDel.status).toBe(200);
    expect(await okDel.json()).toEqual({ ok: true, deleted: 1 });
  });
});
