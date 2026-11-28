// Unit test helper kuota bersama worker — bulan WIB, seed idempoten, dan
// increment atomik ke tabel D1 MessageQuota (bukan read-modify-write KV).
import { describe, it, expect } from "vitest";
import {
  bumpQuota,
  monthKeyWib,
  readQuotaUsed,
  seedQuota,
} from "./quota.js";

// D1 palsu: hanya mengerti tiga statement yang dipakai helper kuota.
function memoryD1() {
  const rows = new Map();
  const rowKey = (tenantId, month) => `${tenantId}:${month}`;
  return {
    rows,
    prepare(sql) {
      const stmt = {
        args: [],
        bind(...args) {
          stmt.args = args;
          return stmt;
        },
        async all() {
          if (!sql.includes("SELECT used")) throw new Error(`SQL tak terduga: ${sql}`);
          const [tenantId, month] = stmt.args;
          const row = rows.get(rowKey(tenantId, month));
          return { results: row ? [{ used: row.used }] : [] };
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO MessageQuota")) {
            const [tenantId, month, used, updatedAt] = stmt.args;
            const key = rowKey(tenantId, month);
            const existed = rows.has(key);
            if (!existed) rows.set(key, { tenantId, month, used, updatedAt });
            return { meta: { changes: existed ? 0 : 1 } };
          }
          if (sql.includes("UPDATE MessageQuota SET used = used +")) {
            const [count, updatedAt, tenantId, month] = stmt.args;
            const row = rows.get(rowKey(tenantId, month));
            if (!row) return { meta: { changes: 0 } };
            row.used += count;
            row.updatedAt = updatedAt;
            return { meta: { changes: 1 } };
          }
          throw new Error(`SQL tak terduga: ${sql}`);
        },
      };
      return stmt;
    },
  };
}

const NOW = new Date("2026-11-15T00:00:00+07:00");

describe("monthKeyWib", () => {
  it("memakai bulan WIB, bukan UTC", () => {
    // 31 Des 2026 17:30 UTC = 1 Jan 2027 00:30 WIB.
    expect(monthKeyWib(new Date("2026-12-31T17:30:00Z"))).toBe("2027-01");
  });
});

describe("readQuotaUsed / seedQuota / bumpQuota", () => {
  it("baris bulan ini kosong → null (pemanggil wajib fallback ke Neon)", async () => {
    expect(await readQuotaUsed(memoryD1(), "t1", NOW)).toBeNull();
  });

  it("seed menyimpan nilai awal, lalu terbaca kembali", async () => {
    const db = memoryD1();
    expect(await seedQuota(db, "t1", 10, NOW)).toBe(10);
    expect(await readQuotaUsed(db, "t1", NOW)).toBe(10);
    expect(db.rows.get("t1:2026-11")).toMatchObject({
      tenantId: "t1",
      month: "2026-11",
      used: 10,
    });
  });

  it("seed kedua tidak menimpa counter yang sudah berjalan", async () => {
    const db = memoryD1();
    await seedQuota(db, "t1", 10, NOW);
    expect(await seedQuota(db, "t1", 40, NOW)).toBe(10);
  });

  it("bump menambah secara atomik (akumulatif)", async () => {
    const db = memoryD1();
    await seedQuota(db, "t1", 10, NOW);
    expect(await bumpQuota(db, "t1", 3, NOW)).toBe(true);
    expect(await bumpQuota(db, "t1", 2, NOW)).toBe(true);
    expect(await readQuotaUsed(db, "t1", NOW)).toBe(15);
  });

  it("bump tanpa baris → false dan tidak membuat baris setengah jadi", async () => {
    const db = memoryD1();
    expect(await bumpQuota(db, "t1", 5, NOW)).toBe(false);
    expect(db.rows.size).toBe(0);
  });

  it("tanpa binding D1 → no-op (tidak melempar)", async () => {
    expect(await readQuotaUsed(null, "t1")).toBeNull();
    expect(await seedQuota(null, "t1", 5)).toBeNull();
    expect(await bumpQuota(null, "t1", 1)).toBe(false);
  });
});
