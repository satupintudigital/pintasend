import { describe, expect, it, vi, afterEach } from "vitest";
import {
  describeSessionFailure,
  GATEWAY_REQUEST_TIMEOUT_MS,
  GatewayError,
  gateway,
  publicGatewayError,
} from "./gateway";

// Helper pembocor detail: pesan publik harus GENERIK, detail hanya di log.
// (gateway.ts memakai import relatif "./apiKeys" — aman di vitest.)

afterEach(() => {
  vi.restoreAllMocks();
});

describe("request Gateway — batas waktu", () => {
  it("membatalkan request yang menggantung dan melempar 504, bukan menunggu selamanya", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          }),
      ),
    );

    const pending = gateway.listSessions();
    const assertion = expect(pending).rejects.toMatchObject({ status: 504 });
    await vi.advanceTimersByTimeAsync(GATEWAY_REQUEST_TIMEOUT_MS + 1);
    await assertion;

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("publicGatewayError — mask detail internal dari respons publik", () => {
  it("GatewayError → pesan generik (tanpa detail message/status)", () => {
    const e = new GatewayError(502, "Connection refused: 10.0.0.5:2785 session abc-123");
    const msg = publicGatewayError(e, "test-context");

    expect(msg).not.toContain("10.0.0.5");
    expect(msg).not.toContain("abc-123");
    expect(msg).not.toContain("502");
    expect(msg).toMatch(/gateway|Gagal/i);
  });

  it("error non-Gateway → pesan generik juga", () => {
    const msg = publicGatewayError(new Error("secrets internal"), "test-context");
    expect(msg).not.toContain("secrets");
    expect(msg).toMatch(/gateway|Gagal/i);
  });

  it("detail lengkap dicatat ke console.error (utk debugging internal)", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const e = new GatewayError(500, "detail rahasia server");

    publicGatewayError(e, "kirim-pesan");

    expect(spy).toHaveBeenCalledTimes(1);
    const logged = String(spy.mock.calls[0]);
    expect(logged).toContain("kirim-pesan");
    expect(logged).toContain("detail rahasia server");
    expect(logged).toContain("500");
  });

  it("status GatewayError tetap bisa dibaca pemanggil (utk logika 404 vs 502)", () => {
    const e = new GatewayError(404, "session not found");
    expect(e.status).toBe(404);
    const msg = publicGatewayError(e, "test");
    expect(msg).not.toContain("404");
  });
});

describe("describeSessionFailure — alasan penolakan yang bisa ditindaklanjuti", () => {
  it("menyebut nomor terikat dan nomor yang dipindai saat rebind ditolak", () => {
    const msg = describeSessionFailure(
      "Link rejected: this session is bound to 6281776753715, but a different WhatsApp number (6282272580831) scanned its QR. Re-pair the original number, or delete the session to bind a new one.",
    );
    expect(msg).toContain("6281776753715");
    expect(msg).toContain("6282272580831");
    expect(msg).toMatch(/scan ulang|hapus device/i);
  });

  it("null bila tidak ada error", () => {
    expect(describeSessionFailure(null)).toBeNull();
    expect(describeSessionFailure(undefined)).toBeNull();
  });

  it("menjelaskan koneksi yang terputus", () => {
    expect(describeSessionFailure("Session disconnected: logged out")).toMatch(/terputus/i);
  });

  it("tidak membocorkan pesan mentah untuk error tak dikenal", () => {
    const msg = describeSessionFailure("ENOTEMPTY: rmdir data/baileys/abc-123");
    expect(msg).not.toContain("ENOTEMPTY");
    expect(msg).not.toContain("abc-123");
    expect(msg).toMatch(/gagal|mulai/i);
  });
});
