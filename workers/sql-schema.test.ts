// ─── Guard SQL worker terhadap schema Neon ────────────────────────────────
// Worker tidak punya type-safety: query ditulis sebagai template string, jadi
// kesalahan nama kolom (mis. `b.physicalTemplateName` tanpa tanda kutip → di-fold
// Postgres jadi `physicaltemplatename`) atau sintaks yang tidak valid baru
// ketahuan saat worker benar-benar jalan di produksi.
//
// Test ini memindai setiap statement SQL di workers/**/*.js lalu mem-PREPARE-nya
// ke database Neon. PREPARE menjalankan parse + analyze, sehingga sintaks salah,
// tabel hilang, dan kolom tidak ada langsung gagal — tanpa mengeksekusi query,
// tanpa menulis/mengubah satu baris pun. Tabel database berasal dari DATABASE_URL
// (env atau .env); bila tidak tersedia test di-skip agar suite tetap jalan di CI
// tanpa secret.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const DATABASE_URL = String(process.env.DATABASE_URL ?? "").trim();
const SQL_KEYWORD = /^(select|insert|update|delete|with)\b/i;

interface WorkerSql {
  file: string;
  line: number;
  sql: string;
}

/**
 * Ambil seluruh literal SQL dari source worker.
 *
 * Literal dianggap SQL bila diawali kata kunci SQL, tidak dipakai sebagai D1
 * (`.prepare(...)` — SQLite, bukan Postgres), dan tidak berisi interpolasi di
 * dalam identifier (`"${spec.table}"`) yang tidak bisa diresolusi statis.
 * Interpolasi angka seperti `LIMIT ${BATCH_LIMIT}` diganti placeholder agar
 * statement tetap bisa divalidasi.
 */
export function extractWorkerSql(file: string, source: string): WorkerSql[] {
  const found: WorkerSql[] = [];
  const lineAt = (index: number) => source.slice(0, index).split("\n").length;

  let i = 0;
  while (i < source.length) {
    const ch = source[i];

    // Lewati komentar agar contoh SQL di dokumentasi tidak ikut diuji.
    if (ch === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      i = end === -1 ? source.length : end + 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (ch !== "`" && ch !== "'" && ch !== '"') {
      i++;
      continue;
    }

    // Baca satu literal (template atau string biasa).
    const start = i;
    const quote = ch;
    let j = i + 1;
    let raw = "";
    while (j < source.length) {
      if (source[j] === "\\") {
        raw += source.slice(j, j + 2);
        j += 2;
        continue;
      }
      if (source[j] === quote) break;
      raw += source[j];
      j++;
    }
    i = j + 1;

    const text = raw.replace(/\\`/g, "`").replace(/\\"/g, '"').replace(/\\'/g, "'");
    if (!SQL_KEYWORD.test(text.trim())) continue;

    // D1 memakai `.prepare(...)` — bukan Postgres, jangan divalidasi ke Neon.
    const callName = /([A-Za-z_.$]+)\(\s*$/.exec(source.slice(Math.max(0, start - 60), start));
    if (callName?.[1]?.endsWith(".prepare")) continue;

    // Interpolasi di dalam identifier (mis. FROM "${spec.neonTable}") dinamis —
    // tidak bisa diuji statis. Interpolasi nilai (LIMIT ${BATCH_LIMIT}) aman.
    if (/"\$\{[^}]*\}"/.test(text)) continue;

    found.push({
      file,
      line: lineAt(start),
      sql: text.replace(/\$\{[^}]*\}/g, "1").trim(),
    });
  }

  return found;
}

/** Kumpulkan SQL dari worker.js tiap worker + helper bersama. */
export function collectWorkerSql(rootDir: string): WorkerSql[] {
  const workersDir = path.join(rootDir, "workers");
  const files: string[] = [path.join(workersDir, "shared", "work.js"), path.join(workersDir, "shared", "quota.js")];

  for (const entry of readdirSync(workersDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    files.push(path.join(workersDir, entry.name, "worker.js"));
  }

  const statements: WorkerSql[] = [];
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue; // helper opsional tidak ada
    }
    statements.push(...extractWorkerSql(path.relative(rootDir, file), source));
  }

  // Query identik di beberapa worker cukup divalidasi sekali.
  const seen = new Set<string>();
  return statements.filter((statement) => {
    if (seen.has(statement.sql)) return false;
    seen.add(statement.sql);
    return true;
  });
}

describe("pemindai SQL worker", () => {
  it("mengenali query yang memakai identifier berkutip", () => {
    const source = [
      "// contoh di komentar: SELECT \"x\" FROM \"Y\"",
      "await client.query(`SELECT id, \"tenantId\" FROM \"Campaign\" WHERE id = $1`, [id]);",
      "await d1.prepare(`INSERT OR REPLACE INTO devices (id) VALUES (?)`).bind(id).run();",
      "await client.query('BEGIN');",
    ].join("\n");

    const statements = extractWorkerSql("contoh.js", source);
    expect(statements).toHaveLength(1);
    expect(statements[0].line).toBe(2);
    expect(statements[0].sql).toContain('FROM "Campaign"');
  });

  it("mengabaikan SQL yang identifier-nya dinamis", () => {
    const source = 'await client.query(`SELECT ${spec.neonColumns} FROM "${spec.neonTable}"`);';
    expect(extractWorkerSql("d1-resync.js", source)).toHaveLength(0);
  });

  it("tidak melewatkan SQL worker di repo ini", () => {
    // Jaring pengaman: bila format source berubah sampai pemindai kehilangan
    // semua query, test ini gagal alih-alih diam-diam hijau tanpa coverage.
    const root = path.resolve(__dirname, "..");
    const statements = collectWorkerSql(root);
    const files = new Set(statements.map((statement) => statement.file));

    expect(statements.length).toBeGreaterThan(20);
    for (const expected of [
      "workers/campaign-dispatch/worker.js",
      "workers/platform-broadcast/worker.js",
      "workers/template-sync/worker.js",
      "workers/webhook-delivery/worker.js",
      "workers/message-retention/worker.js",
    ]) {
      expect(files.has(path.normalize(expected))).toBe(true);
    }
  });
});

describe.skipIf(!DATABASE_URL)("SQL worker valid terhadap schema Neon", () => {
  let client: Client;
  let statements: WorkerSql[];

  beforeAll(async () => {
    statements = collectWorkerSql(path.resolve(__dirname, ".."));
    client = new Client(DATABASE_URL);
    await client.connect();
    await client.query("DEALLOCATE ALL").catch(() => {});
  }, 30_000);

  afterAll(async () => {
    if (!client) return;
    await client.query("DEALLOCATE ALL").catch(() => {});
    await client.end();
  });

  it("setiap statement bisa di-PREPARE (sintaks + tabel + kolom)", async () => {
    const failures: string[] = [];
    const runId = Date.now().toString(36);

    for (const [index, statement] of statements.entries()) {
      const name = `sqlcheck_${runId}_${index}`;
      try {
        // PREPARE = parse + analyze saja: tidak ada baris yang dibaca/ditulis.
        await client.query(`PREPARE ${name} AS ${statement.sql}`);
      } catch (error) {
        const pg = error as { code?: string; message?: string };
        failures.push(`${statement.file}:${statement.line} [${pg.code ?? "?"}] ${pg.message ?? String(error)}`);
      } finally {
        await client.query(`DEALLOCATE ${name}`).catch(() => {});
      }
    }

    expect(failures, `SQL worker yang tidak cocok dengan schema:\n${failures.join("\n")}`).toEqual([]);
  }, 60_000);
});
