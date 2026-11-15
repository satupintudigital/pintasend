import { describe, expect, it, vi } from "vitest";

import {
  WORK_KEYS,
  clearWorkSignal,
  isWorkSignalDue,
  markWorkSignal,
  readWorkSignal,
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
});

describe("markWorkSignal", () => {
  it("menyimpan { at } dengan TTL yang menutupi waktu bangun + 1 jam", async () => {
    const kv = kvStub();
    const now = 1_763_000_000_000;
    vi.useFakeTimers();
    vi.setSystemTime(now);
    await markWorkSignal(kv, WORK_KEYS.campaignDispatch, now + 2 * 24 * 3600 * 1000);
    vi.useRealTimers();

    const put = kv.state.puts.at(-1);
    expect(put.key).toBe("work:campaign-dispatch");
    expect(JSON.parse(put.value)).toEqual({ at: now + 2 * 24 * 3600 * 1000 });
    expect(put.opts.expirationTtl).toBe(2 * 24 * 3600 + 3600);
  });

  it("waktu bangun jauh di masa lalu → TTL minimum 60 detik (batas KV)", async () => {
    expect(workSignalTtlSeconds(Date.now() - 2 * 3600 * 1000)).toBe(60);
  });

  it("tanpa binding KV tidak melempar", async () => {
    await expect(markWorkSignal(null, WORK_KEYS.campaignDispatch)).resolves.toBeUndefined();
  });
});

describe("clearWorkSignal", () => {
  it("menghapus kunci agar cron berikutnya tidak membangunkan Neon", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() }));
    await clearWorkSignal(kv, WORK_KEYS.webhookDelivery);
    expect(kv.state.deletes).toBe(1);
    expect(await readWorkSignal(kv, WORK_KEYS.webhookDelivery)).toBeNull();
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
