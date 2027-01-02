// ─── Parser User-Agent ringan (pure, aman untuk client & server) ────────────
// Dipakai UI Audit Log untuk menampilkan ringkasan browser/OS/perangkat dari
// kolom userAgent. Tidak bergantung pada pustaka eksternal agar bundle tetap
// kecil dan deterministik untuk unit test.

export type UserAgentDevice = "Desktop" | "Mobile" | "Tablet" | "Bot";

export interface UserAgentInfo {
  browser: string | null;
  os: string | null;
  device: UserAgentDevice | null;
  /** Ringkasan siap tampil, mis. "Chrome 131 · Windows 10/11 · Desktop". */
  summary: string | null;
}

const BOT_PATTERNS: Array<[RegExp, string]> = [
  [/googlebot(?:\/([\d.]+))?/i, "Googlebot"],
  [/bingbot(?:\/([\d.]+))?/i, "Bingbot"],
  [/duckduckbot(?:\/([\d.]+))?/i, "DuckDuckBot"],
  [/yandexbot(?:\/([\d.]+))?/i, "YandexBot"],
  [/baiduspider(?:\/([\d.]+))?/i, "Baiduspider"],
  [/facebookexternalhit(?:\/([\d.]+))?/i, "FacebookBot"],
  [/twitterbot(?:\/([\d.]+))?/i, "Twitterbot"],
  [/slackbot(?:\/([\d.]+))?/i, "Slackbot"],
  [/telegrambot(?:\/([\d.]+))?/i, "TelegramBot"],
  [/whatsapp(?:\/([\d.]+))?/i, "WhatsApp"],
  [/curl\/([\d.]+)/i, "curl"],
  [/wget\/([\d.]+)/i, "Wget"],
  [/postmanruntime\/([\d.]+)/i, "Postman"],
  [/insomnia\/([\d.]+)/i, "Insomnia"],
  [/python-requests\/([\d.]+)/i, "python-requests"],
  [/node-fetch|undici|axios/i, "HTTP client"],
];

function major(version: string | undefined): string {
  const head = version?.split(".")[0];
  return head ? ` ${head}` : "";
}

function detectBot(ua: string): string | null {
  for (const [re, label] of BOT_PATTERNS) {
    const m = ua.match(re);
    if (m) return label + major(m[1]);
  }
  if (/bot|crawler|spider/i.test(ua)) return "Bot";
  return null;
}

function detectBrowser(ua: string): string | null {
  const patterns: Array<[RegExp, string]> = [
    [/Edg(?:e|A|iOS)?\/([\d.]+)/, "Edge"],
    [/OPR\/([\d.]+)/, "Opera"],
    [/Opera[ /]([\d.]+)/, "Opera"],
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
    [/Chromium\/([\d.]+)/, "Chromium"],
    [/Chrome\/([\d.]+)/, "Chrome"],
    [/FxiOS\/([\d.]+)/, "Firefox"],
    [/Firefox\/([\d.]+)/, "Firefox"],
    [/Version\/([\d.]+).*Safari\//, "Safari"],
    [/Trident\/.*rv:([\d.]+)/, "Internet Explorer"],
    [/MSIE ([\d.]+)/, "Internet Explorer"],
  ];
  for (const [re, label] of patterns) {
    const m = ua.match(re);
    if (m) return label + major(m[1]);
  }
  return null;
}

function detectOs(ua: string): string | null {
  const android = ua.match(/Android\s+([\d.]+)/i);
  if (android) return "Android" + major(android[1]);

  if (/iPhone|iPad|iPod/i.test(ua)) {
    const ios = ua.match(/OS (\d+)[_\d]*/);
    return ios ? `iOS ${ios[1]}` : "iOS";
  }

  if (/Windows Phone/i.test(ua)) return "Windows Phone";
  if (/Windows NT 10\.0/i.test(ua)) return "Windows 10/11";
  if (/Windows NT 6\.3/i.test(ua)) return "Windows 8.1";
  if (/Windows NT 6\.1/i.test(ua)) return "Windows 7";
  if (/Windows/i.test(ua)) return "Windows";

  if (/CrOS/i.test(ua)) return "ChromeOS";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/Linux|X11/i.test(ua)) return "Linux";
  return null;
}

function detectDevice(ua: string, isBot: boolean): UserAgentDevice {
  if (isBot) return "Bot";
  if (
    /iPad/i.test(ua) ||
    /Tablet/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua))
  ) {
    return "Tablet";
  }
  if (/Mobi|iPhone|iPod|Windows Phone|Android/i.test(ua)) return "Mobile";
  return "Desktop";
}

export function parseUserAgent(raw: string | null | undefined): UserAgentInfo {
  const ua = (raw ?? "").replace(/[\r\n\t]+/g, " ").trim();
  if (!ua) {
    return { browser: null, os: null, device: null, summary: null };
  }
  const bot = detectBot(ua);
  const browser = bot ?? detectBrowser(ua);
  const os = detectOs(ua);
  const device = detectDevice(ua, Boolean(bot));
  const summary = [browser, os, device].filter(Boolean).join(" · ") || null;
  return { browser, os, device, summary };
}
