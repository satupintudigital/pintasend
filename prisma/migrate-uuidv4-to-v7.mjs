// Migrasi idempoten UUIDv4 → UUIDv7 untuk data existing.
//
// Cara kerja:
//   1. Kumpulkan semua nilai UUIDv4 di kolom `id` Neon + D1 (auth & chat).
//   2. Petakan tiap UUIDv4 → UUIDv7 baru dengan timestamp diambil dari
//      `createdAt` baris (fallback: waktu sekarang), jadi urutan tetap benar.
//   3. Terapkan ke Neon dalam satu transaksi (FK dibuat deferrable sementara),
//      lalu terapkan mapping yang sama ke D1 auth & chat.
//
// Hanya baris UUIDv4 yang disentuh. Aman dijalankan ulang (no-op bila sudah 0).
//
// Pemakaian:
//   node prisma/migrate-uuidv4-to-v7.mjs --dry-run
//   node prisma/migrate-uuidv4-to-v7.mjs
import { Client } from "@neondatabase/serverless";
import { execFileSync } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import "dotenv/config";
import { uuidv7FromTimestamp } from "./uuidv7.mjs";

const V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const V4_SQL = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
const DRY_RUN = process.argv.includes("--dry-run");
const D1_AUTH_DB = "pintasend-auth";
const D1_CHAT_DB = "pintasend-chat";

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function toMs(value) {
  if (!value) return Date.now();
  const t = new Date(value).getTime();
  return Number.isFinite(t) && t > 0 ? t : Date.now();
}

const WRANGLER_BIN = "node_modules/wrangler/bin/wrangler.js";

function runWranglerD1(args) {
  return execFileSync(process.execPath, [WRANGLER_BIN, "d1", "execute", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function parseWranglerRows(out) {
  const start = out.indexOf("[");
  if (start < 0) throw new Error(`Output wrangler bukan JSON: ${out.slice(0, 200)}`);
  const parsed = JSON.parse(out.slice(start));
  const rows = [];
  for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
    if (Array.isArray(item?.results)) rows.push(...item.results);
  }
  return rows;
}

/** SELECT tunggal via --command (--file tidak mengembalikan rows). */
function d1Query(db, sql) {
  return parseWranglerRows(
    runWranglerD1([db, "--remote", "--json", "--command", sql]),
  );
}

/** Multi-statement tulis via --file. */
function d1RunSql(db, sql) {
  const tmp = `prisma/.uuid-migrate-${db}-${Date.now()}-${Math.random().toString(36).slice(2)}.sql`;
  writeFileSync(tmp, sql.endsWith(";") ? sql + "\n" : sql + ";\n");
  try {
    runWranglerD1([db, "--remote", "--json", "--file", tmp]);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function d1Tables(db) {
  const rows = d1Query(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
  );
  return rows.map((r) => r.name);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL tidak diset");
  const client = new Client(url);
  await client.connect();

  // ── 1. Kumpulkan UUIDv4 dari Neon ─────────────────────────────────────────
  const neonTables = (
    await client.query(
      `SELECT c.table_name,
              EXISTS(
                SELECT 1 FROM information_schema.columns x
                WHERE x.table_schema = 'public' AND x.table_name = c.table_name
                  AND x.column_name = 'createdAt'
              ) AS has_created_at
       FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.column_name = 'id'
         AND c.data_type IN ('text', 'character varying')
       ORDER BY c.table_name`,
    )
  ).rows;

  /** @type {Map<string, number>} oldId → timestamp ms */
  const oldToMs = new Map();
  for (const { table_name: table, has_created_at: hasCreatedAt } of neonTables) {
    const rows = (
      await client.query(
        `SELECT id${hasCreatedAt ? ', "createdAt" AS created_at' : ", NULL AS created_at"} FROM ${quoteIdent(table)} WHERE id ~* $1`,
        [V4_SQL],
      )
    ).rows;
    for (const row of rows) {
      if (!V4_RE.test(row.id)) continue;
      if (!oldToMs.has(row.id)) oldToMs.set(row.id, toMs(row.created_at));
    }
  }

  // ── 2. Kumpulkan UUIDv4 dari D1 ───────────────────────────────────────────
  // Kumpulkan dulu semua kandidat; baru setelah mapping dibangun kita pilih
  // nilai yang benar-benar id internal (kolom *Id juga bisa berisi id eksternal
  // seperti Device.sessionId / ChannelAccount.externalId yang tidak boleh diubah).
  /** @type {Array<{db:string, table:string, column:string, value:string}>} */
  const d1RawValues = [];
  for (const db of [D1_AUTH_DB, D1_CHAT_DB]) {
    const tables = d1Tables(db).filter((t) => !/backup/i.test(t));
    for (const table of tables) {
      // Satu SELECT * per tabel agar tidak memanggil wrangler per kolom.
      const rows = d1Query(db, `SELECT * FROM ${quoteIdent(table)}`);
      for (const row of rows) {
        for (const [col, v] of Object.entries(row)) {
          if (col !== "id" && !/Id$/.test(col)) continue;
          if (typeof v !== "string" || !V4_RE.test(v)) continue;
          d1RawValues.push({ db, table, column: col, value: v });
          if (!oldToMs.has(v) && col === "id") {
            oldToMs.set(v, toMs(row.createdAt));
          }
        }
      }
    }
  }

  if (oldToMs.size === 0) {
    console.log("Tidak ada UUIDv4. Tidak ada yang perlu dimigrasikan.");
    await client.end();
    return;
  }

  // ── 3. Bangun mapping v4 → v7 ─────────────────────────────────────────────
  const allIds = new Set(oldToMs.keys());
  // Tambahkan id yang sudah ada (v7) agar tidak tabrakan.
  for (const { table_name: table } of neonTables) {
    const rows = await client.query(`SELECT id FROM ${quoteIdent(table)}`);
    for (const r of rows.rows) allIds.add(r.id);
  }

  /** @type {Map<string, string>} */
  const mapping = new Map();
  for (const [oldId, ms] of oldToMs) {
    let next = uuidv7FromTimestamp(ms);
    while (allIds.has(next)) next = uuidv7FromTimestamp(ms);
    allIds.add(next);
    mapping.set(oldId, next);
  }

  // Hanya nilai D1 yang cocok dengan id internal yang dimigrasikan.
  const d1Values = d1RawValues.filter((d) => mapping.has(d.value));
  const d1OldIds = new Set(
    d1RawValues.filter((d) => d.column === "id").map((d) => d.value),
  );

  console.log(
    `Mapping ${mapping.size} UUIDv4 → UUIDv7 ` +
      `(Neon ${oldToMs.size - d1OldIds.size} hanya-Neon, ` +
      `D1 ${d1OldIds.size} id di ${d1Values.length} nilai kolom).`,
  );
  if (DRY_RUN) {
    for (const [o, n] of mapping) console.log(`  ${o} → ${n}`);
    await client.end();
    return;
  }

  // ── 4. Terapkan ke Neon (satu transaksi) ──────────────────────────────────
  const fks = (
    await client.query(
      `SELECT conrelid::regclass::text AS tbl, conname, condeferrable
       FROM pg_constraint
       WHERE contype = 'f' AND connamespace = 'public'::regnamespace`,
    )
  ).rows;

  await client.query("BEGIN");
  try {
    for (const fk of fks) {
      if (!fk.condeferrable) {
        await client.query(
          `ALTER TABLE ${fk.tbl} ALTER CONSTRAINT ${quoteIdent(fk.conname)} DEFERRABLE INITIALLY DEFERRED`,
        );
      }
    }
    await client.query("SET CONSTRAINTS ALL DEFERRED");

    await client.query(
      "CREATE TEMP TABLE _uuid_map (old_id text PRIMARY KEY, new_id text NOT NULL) ON COMMIT DROP",
    );
    for (const [oldId, newId] of mapping) {
      await client.query("INSERT INTO _uuid_map (old_id, new_id) VALUES ($1, $2)", [oldId, newId]);
    }

    for (const { table_name: table } of neonTables) {
      await client.query(
        `UPDATE ${quoteIdent(table)} AS t SET id = m.new_id ` +
          `FROM _uuid_map m WHERE t.id = m.old_id`,
      );
    }

    // Update semua kolom referensi teks yang nilainya persis UUIDv4 lama.
    const refCols = (
      await client.query(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND data_type IN ('text', 'character varying')
           AND (column_name = 'id' OR column_name ~ 'Id$')`,
      )
    ).rows;
    for (const { table_name: table, column_name: col } of refCols) {
      if (col === "id") continue;
      await client.query(
        `UPDATE ${quoteIdent(table)} AS t SET ${quoteIdent(col)} = m.new_id ` +
          `FROM _uuid_map m WHERE t.${quoteIdent(col)} = m.old_id`,
      );
    }

    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
    throw err;
  }

  // Kembalikan FK ke sifat semula (NOT DEFERRABLE INITIALLY IMMEDIATE).
  for (const fk of fks) {
    if (!fk.condeferrable) {
      await client.query(
        `ALTER TABLE ${fk.tbl} ALTER CONSTRAINT ${quoteIdent(fk.conname)} NOT DEFERRABLE INITIALLY IMMEDIATE`,
      );
    }
  }

  // ── 5. Terapkan mapping yang sama ke D1 ──────────────────────────────────
  for (const db of [D1_AUTH_DB, D1_CHAT_DB]) {
    const stmts = [];
    const seen = new Set();
    for (const item of d1Values.filter((d) => d.db === db)) {
      const key = `${item.table}.${item.column}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const pairs = d1Values
        .filter((d) => d.db === db && d.table === item.table && d.column === item.column)
        .map((d) => `WHEN '${d.value.replace(/'/g, "''")}' THEN '${mapping.get(d.value)}'`)
        .join(" ");
      const olds = d1Values
        .filter((d) => d.db === db && d.table === item.table && d.column === item.column)
        .map((d) => `'${d.value.replace(/'/g, "''")}'`)
        .join(", ");
      stmts.push(
        `UPDATE ${quoteIdent(item.table)} SET ${quoteIdent(item.column)} = CASE ${quoteIdent(item.column)} ${pairs} END ` +
          `WHERE ${quoteIdent(item.column)} IN (${olds})`,
      );
    }
    if (stmts.length === 0) continue;
    // D1 menolak BEGIN/COMMIT lewat wrangler; execute file bersifat atomik per statement.
    const sql = stmts.join(";\n") + ";";
    d1RunSql(db, sql);
    console.log(`D1 ${db}: ${stmts.length} statement diterapkan.`);
  }

  // ── 6. Verifikasi ─────────────────────────────────────────────────────────
  let remaining = 0;
  for (const { table_name: table } of neonTables) {
    const r = await client.query(
      `SELECT count(*)::int AS n FROM ${quoteIdent(table)} WHERE id ~* $1`,
      [V4_SQL],
    );
    remaining += r.rows[0].n;
  }
  console.log(`Selesai. Sisa UUIDv4 di Neon: ${remaining}`);
  await client.end();
}

await main();
