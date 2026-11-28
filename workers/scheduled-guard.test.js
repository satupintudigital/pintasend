// Guard fungsional: cron pada worker ber-Neon HANYA boleh menyentuh Neon bila
// sinyal pekerjaan di KV menyatakan ada pekerjaan yang jatuh tempo. Test ini
// memanggil handler `scheduled` langsung tanpa binding DATABASE_URL: bila guard
// bocor, worker akan mencoba connect dan hasilnya berbeda.
import { afterEach, describe, expect, it, vi } from "vitest";

import campaignWorker from "./campaign-dispatch/worker.js";
import retentionWorker from "./message-retention/worker.js";
import deliveryWorker from "./webhook-delivery/worker.js";
import { WORK_KEYS } from "./shared/work.js";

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

afterEach(() => {
  vi.useRealTimers();
});

describe("campaign-dispatch scheduled", () => {
  it("tanpa binding KV → idle, tanpa menyentuh Neon", async () => {
    const result = await campaignWorker.scheduled({ cron: "* * * * *" }, {});
    expect(result).toMatchObject({ skipped: "idle" });
  });

  it("sinyal kosong → idle, tanpa menyentuh Neon", async () => {
    const kv = kvStub(null);
    const result = await campaignWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(result).toMatchObject({ skipped: "idle" });
    expect(kv.state.puts).toHaveLength(0);
  });

  it("sinyal belum jatuh tempo → tidak query Neon dan tidak menulis KV", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-11-15T01:00:00Z").getTime();
    vi.setSystemTime(now);
    const at = now + 3 * 3600 * 1000;
    const kv = kvStub(JSON.stringify({ at }));

    const result = await campaignWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });

    expect(result).toMatchObject({ skipped: "not-due" });
    // TTL saat mark sudah menutupi at + kelonggaran → tick ini cukup baca.
    expect(kv.state.puts).toHaveLength(0);
  });

  it("sinyal jatuh tempo → menjalankan dispatch (terbukti sampai cek DATABASE_URL)", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() - 1_000 }));
    const result = await campaignWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(result.ok).toBe(false);
    expect(String(result.errors?.[0] ?? "")).toContain("DATABASE_URL");
  });

  it("secret belum lengkap → sinyal jadi idle (tidak retry 5 menit tanpa akhir, tanpa delete)", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() - 1_000 }));
    await campaignWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(kv.state.deletes).toBe(0);
    // Key tetap ada, tapi tidak jatuh tempo → cron berikutnya tidak menyentuh Neon.
    expect(await kv.get()).not.toBeNull();
    expect(JSON.parse(await kv.get()).at).toBeGreaterThan(Date.now());
  });
});

describe("webhook-delivery scheduled", () => {
  it("tanpa binding KV → idle, tanpa menyentuh Neon", async () => {
    const result = await deliveryWorker.scheduled({ cron: "* * * * *" }, {});
    expect(result).toMatchObject({ skipped: "idle" });
  });

  it("sinyal kosong → idle, tanpa menyentuh Neon", async () => {
    const kv = kvStub(null);
    const result = await deliveryWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(result).toMatchObject({ skipped: "idle" });
    expect(kv.state.puts).toHaveLength(0);
  });

  it("sinyal belum jatuh tempo → tidak query Neon, tidak menulis KV", async () => {
    const at = Date.now() + 30_000;
    const kv = kvStub(JSON.stringify({ at }));
    const result = await deliveryWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(result).toMatchObject({ skipped: "not-due" });
    expect(kv.state.puts).toHaveLength(0);
  });

  it("sinyal jatuh tempo → menjalankan retry delivery (terbukti sampai cek DATABASE_URL)", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() - 1_000 }));
    const result = await deliveryWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(result.ok).toBe(false);
    expect(String(result.errors?.[0] ?? "")).toContain("DATABASE_URL");
  });

  it("secret belum lengkap → idle, bukan dijadwalkan ulang & bukan delete", async () => {
    const kv = kvStub(JSON.stringify({ at: Date.now() - 1_000 }));
    await deliveryWorker.scheduled({ cron: "* * * * *" }, { PINTSEND_CACHE: kv });
    expect(kv.state.deletes).toBe(0);
    expect(JSON.parse(await kv.get()).at).toBeGreaterThan(Date.now());
  });
});

describe("message-retention scheduled", () => {
  it("handler tersedia dan menjalankan retensi (terbukti sampai cek DATABASE_URL)", async () => {
    const result = await retentionWorker.scheduled({ cron: "0 20 1 * *" }, {});
    expect(result.ok).toBe(false);
    expect(String(result.errors?.[0] ?? "")).toContain("DATABASE_URL");
  });

  it("tidak membaca sinyal KV — retensi sengaja bulanan (1 bangun/bulan)", async () => {
    const kv = kvStub(null);
    const result = await retentionWorker.scheduled({ cron: "0 20 1 * *" }, { PINTSEND_CACHE: kv });
    expect(result.ok).toBe(false);
    expect(kv.state.puts).toHaveLength(0);
  });
});

describe("kunci sinyal dipakai konsisten", () => {
  it("worker memakai kunci yang sama dengan app", () => {
    expect(WORK_KEYS.campaignDispatch).toBe("work:campaign-dispatch");
    expect(WORK_KEYS.webhookDelivery).toBe("work:webhook-delivery");
  });
});
