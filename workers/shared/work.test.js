import { describe, expect, it, vi } from "vitest";

import {
  WORK_KEYS,
  applyWorkSignal,
  idleWorkSignalAt,
  isWorkSignalDue,
  markWorkIdle,
  markWorkSignal,
  readWorkSignal,
  readWorkSignalState,
  workSignalExpirySeconds,
  workSignalTtlSeconds,
} from "../shared/work.js";

function kvStub(initial = null) {
  const state = { value: initial, puts: [], deletes: 0 };
  return {
    state,
    async get() {
      return state.value;
    },
    async put(key, value, opts) {
      state.puts.push({ key, value, opts });
      state.value = value;
    },
    async delete() {
      state.deletes += 1;
      state.value = null;
    },
  };
}

describe("readWorkSignal", () => {
  it("tanpa binding KV → null (worker harus keluar tanpa menyentuh Neon)", async () => {
    expect(await readWorkSignal(null, WORK_KEYS.campaignDispatch)).toBeNull();
  });

  it("membaca timestamp 'at' dari JSON", async () => {
    const kv = kvStub(JSON.stringify({ at: 1_763_000_000_000 }));
    expect(await readWorkSignal(kv, WORK_KEYS.campaignDispatch)).toBe(1_763_000_000_000);
  });

  it("JSON rusak / at bukan angka → null", async () => {
    expect(await readWorkSignal(kvStub("bukan-json"), WORK_KEYS.webhookDelivery)).toBeNull();
    expect(await readWorkSignal(kvStub(JSON.stringify({ at: "x" })), WORK_KEYS.webhookDelivery)).toBeNull();
  });

  it("state tanpa 'exp' (penulis versi lama) → exp null, bukan menebak", async () => {
    const kv = kvStub(JSON.stringify({ at: 1_763_000_000_000 }));
    expect(await readWorkSignalState(kv, WORK_KEYS.webhookDelivery)).toEqual({
      at: 1_763_000_000_000,
      exp: null,
    });
  });
});

describe("markWorkSignal", () => {
  it("menyimpan { at, exp } dengan TTL yang menutupi waktu bangun + 1 jam", async () => {
    const kv = kvStub();
    const now = 1_763_000_000_000;
    vi.useFakeTimers();
    vi.setSystemTime(now);
    await markWorkSignal(kv, WORK_KEYS.campaignDispatch, now + 2 * 24 * 3600 * 1000);
    vi.useRealTimers();

    const put = kv.state.puts.at(-1);
    const at = now + 2 * 24 * 3600 * 1000;
    expect(put.key).toBe("work:campaign-dispatch");
    expect(JSON.parse(put.value)).toEqual({ at, exp: now + (2 * 24 * 3600 + 3600) * 1000 });
    expect(put.opts.expirationTtl).toBe(2 * 24 * 3600 + 3600);
  });

  it("waktu bangun jauh di masa lalu → TTL minimum 60 detik (batas KV)", () => {
    expect(workSignalTtlSeconds(Date.now() - 2 * 3600 * 1000)).toBe(60);
  });

  it("sinyal yang jatuh tempo sekarang diberi umur panjang agar tidak ditulis tiap menit", () => {
    const now = 1_763_000_000_000;
    expect(workSignalExpirySeconds(now - 1_000, now)).toBe(6 * 3600);
  });

  it("tanpa binding KV tidak melempar", async () => {
    await expect(markWorkSignal(null, WORK_KEYS.campaignDispatch)).resolves.toBeUndefined();
  });
});

describe("markWorkIdle", () => {
  it("menulis sinyal jauh di depan, BUKAN delete (delete kunci kosong tetap ditagih)", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() }));
    const now = 1_763_000_000_000;
    await markWorkIdle(kv, WORK_KEYS.webhookDelivery, now);

    expect(kv.state.deletes).toBe(0);
    const put = kv.state.puts.at(-1);
    expect(JSON.parse(put.value).at).toBe(idleWorkSignalAt(now));
    const at = await readWorkSignal(kv, WORK_KEYS.webhookDelivery);
    expect(at).toBe(idleWorkSignalAt(now));
    expect(isWorkSignalDue(at, now)).toBe(false);
  });
});

describe("applyWorkSignal", () => {
  const now = 1_763_000_000_000;

  it("tidak ada pekerjaan → idle, tanpa delete", async () => {
    const kv = kvStub(JSON.stringify({ at: now }));
    await applyWorkSignal(kv, WORK_KEYS.campaignDispatch, null, null, now);
    expect(kv.state.deletes).toBe(0);
    expect(JSON.parse(kv.state.puts.at(-1).value).at).toBe(idleWorkSignalAt(now));
  });

  it("pekerjaan berikutnya di masa depan → tulis jadwalnya", async () => {
    const kv = kvStub(JSON.stringify({ at: now }));
    await applyWorkSignal(kv, WORK_KEYS.campaignDispatch, now + 60_000, null, now);
    expect(JSON.parse(kv.state.puts.at(-1).value).at).toBe(now + 60_000);
  });

  it("masih due & TTL segar → tidak menulis apa pun (campaign berjalan)", async () => {
    const kv = kvStub(JSON.stringify({ at: now - 1_000, exp: now + 5 * 3600 * 1000 }));
    const seen = await readWorkSignalState(kv, WORK_KEYS.campaignDispatch);
    await applyWorkSignal(kv, WORK_KEYS.campaignDispatch, now, seen, now);
    expect(kv.state.puts).toHaveLength(0);
    expect(kv.state.deletes).toBe(0);
  });

  it("masih due tapi TTL hampir habis → perpanjang", async () => {
    const kv = kvStub(JSON.stringify({ at: now - 1_000, exp: now + 5 * 60 * 1000 }));
    const seen = await readWorkSignalState(kv, WORK_KEYS.campaignDispatch);
    await applyWorkSignal(kv, WORK_KEYS.campaignDispatch, now, seen, now);
    expect(kv.state.puts).toHaveLength(1);
  });

  it("penulis lama tanpa 'exp' → tetap ditulis ulang (jangan menebak sisa TTL)", async () => {
    const kv = kvStub(JSON.stringify({ at: now - 1_000 }));
    const seen = await readWorkSignalState(kv, WORK_KEYS.campaignDispatch);
    await applyWorkSignal(kv, WORK_KEYS.campaignDispatch, now, seen, now);
    expect(kv.state.puts).toHaveLength(1);
  });
});

describe("isWorkSignalDue", () => {
  it("null = tidak ada pekerjaan; timestamp masa depan = belum waktunya", () => {
    const now = 1_763_000_000_000;
    expect(isWorkSignalDue(null, now)).toBe(false);
    expect(isWorkSignalDue(now + 1, now)).toBe(false);
    expect(isWorkSignalDue(now, now)).toBe(true);
    expect(isWorkSignalDue(now - 1, now)).toBe(true);
  });
});
