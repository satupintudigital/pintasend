import { describe, it, expect } from "vitest";
import { parseUserAgent } from "./userAgent";

describe("parseUserAgent", () => {
  it("kosong/null → semua null", () => {
    expect(parseUserAgent(null)).toEqual({
      browser: null,
      os: null,
      device: null,
      summary: null,
    });
    expect(parseUserAgent("   ").summary).toBeNull();
  });

  it("Chrome di Windows → Desktop", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const info = parseUserAgent(ua);
    expect(info.browser).toBe("Chrome 131");
    expect(info.os).toBe("Windows 10/11");
    expect(info.device).toBe("Desktop");
    expect(info.summary).toBe("Chrome 131 · Windows 10/11 · Desktop");
  });

  it("Edge tidak salah dikenali sebagai Chrome", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86";
    const info = parseUserAgent(ua);
    expect(info.browser).toBe("Edge 131");
    expect(info.device).toBe("Desktop");
  });

  it("Safari di iPhone → Mobile", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
    const info = parseUserAgent(ua);
    expect(info.browser).toBe("Safari 17");
    expect(info.os).toBe("iOS 17");
    expect(info.device).toBe("Mobile");
  });

  it("Chrome di Android tablet → Tablet", () => {
    const ua =
      "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const info = parseUserAgent(ua);
    expect(info.browser).toBe("Chrome 131");
    expect(info.os).toBe("Android 14");
    expect(info.device).toBe("Tablet");
  });

  it("Firefox di Linux → Desktop", () => {
    const ua =
      "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";
    const info = parseUserAgent(ua);
    expect(info.browser).toBe("Firefox 132");
    expect(info.os).toBe("Linux");
    expect(info.device).toBe("Desktop");
  });

  it("klien HTTP/bot terdeteksi sebagai Bot", () => {
    expect(parseUserAgent("curl/8.5.0")).toMatchObject({
      browser: "curl 8",
      device: "Bot",
    });
    expect(parseUserAgent("Googlebot/2.1 (+http://www.google.com/bot.html)")).toMatchObject({
      browser: "Googlebot 2",
      device: "Bot",
    });
  });

  it("UA tak dikenal tetap Desktop tanpa browser/OS", () => {
    const info = parseUserAgent("SomeCustomClient");
    expect(info.browser).toBeNull();
    expect(info.os).toBeNull();
    expect(info.device).toBe("Desktop");
    expect(info.summary).toBe("Desktop");
  });
});
