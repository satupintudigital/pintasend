#!/usr/bin/env node
// ─── Deploy worker Cloudflare dengan guard SQL ────────────────────────────
// Worker tidak punya type-safety: query SQL-nya hanya string, sehingga nama
// kolom yang salah baru ketahuan saat worker jalan di produksi (pernah terjadi:
// `b.physicalTemplateName` tanpa kutip dan `UPDATE … LIMIT`). Script ini
// menjalankan guard `workers/sql-schema.test.ts` (PREPARE ke schema Neon) lebih
// dulu, membatalkan deploy bila ada statement yang tidak valid, lalu memastikan
// versi yang aktif setelah deploy memang versi yang baru di-upload.
//
// Pemakaian:
//   node scripts/deploy-worker.mjs template-sync
//   node scripts/deploy-worker.mjs campaign-dispatch webhook-delivery
//   node scripts/deploy-worker.mjs template-sync --skip-guard   # darurat saja
//
// Guard butuh DATABASE_URL (env atau .env). Tanpa itu deploy dibatalkan, bukan
// dilanjutkan tanpa validasi.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GUARD_TEST = "workers/sql-schema.test.ts";
const IS_WINDOWS = process.platform === "win32";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: IS_WINDOWS,
    ...options,
  });
}

function log(message) {
  console.log(`[deploy-worker] ${message}`);
}

function fail(message) {
  console.error(`[deploy-worker] ✖ ${message}`);
  process.exit(1);
}

function hasDatabaseUrl() {
  if (String(process.env.DATABASE_URL ?? "").trim()) return true;
  // .env dibaca hanya untuk memastikan guard tidak di-skip, nilainya tidak dicetak.
  const envFile = path.join(ROOT, ".env");
  if (!existsSync(envFile)) return false;
  return /^\s*DATABASE_URL\s*=\s*\S/m.test(readFileSync(envFile, "utf8"));
}

function configFor(name) {
  const config = path.join("workers", name, "wrangler.jsonc");
  if (!existsSync(path.join(ROOT, config))) {
    const available = readdirSync(path.join(ROOT, "workers"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(ROOT, "workers", entry.name, "wrangler.jsonc")))
      .map((entry) => entry.name)
      .join(", ");
    fail(`worker "${name}" tidak punya ${config}. Pilihan: ${available}`);
  }
  return config;
}

const args = process.argv.slice(2);
const skipGuard = args.includes("--skip-guard");
const names = args.filter((arg) => !arg.startsWith("--"));

if (names.length === 0) {
  fail("sebutkan nama worker, mis. `node scripts/deploy-worker.mjs template-sync`");
}

const configs = names.map((name) => ({ name, config: configFor(name) }));

if (skipGuard) {
  log("⚠ guard SQL dilewati (--skip-guard) — pastikan SQL sudah divalidasi manual");
} else {
  if (!hasDatabaseUrl()) {
    fail(`DATABASE_URL tidak ditemukan (env atau .env) — guard SQL tidak bisa dijalankan sehingga deploy dibatalkan.`);
  }
  log(`menjalankan guard SQL (${GUARD_TEST})…`);
  const guard = run("npx", ["vitest", "run", GUARD_TEST], { stdio: "inherit", encoding: undefined });
  if (guard.status !== 0) {
    fail("guard SQL gagal — deploy dibatalkan. Perbaiki statement di atas lalu ulangi.");
  }
  log("guard SQL lolos");
}

for (const { name, config } of configs) {
  log(`deploy ${name}…`);
  const deploy = run("npx", ["wrangler", "deploy", "--config", config]);
  process.stdout.write(deploy.stdout ?? "");
  process.stderr.write(deploy.stderr ?? "");
  if (deploy.status !== 0) fail(`wrangler deploy ${name} gagal (exit ${deploy.status}).`);

  const uploaded = /Current Version ID:\s*([0-9a-f-]+)/i.exec(deploy.stdout ?? "")?.[1];
  if (!uploaded) fail(`tidak menemukan "Current Version ID" pada output deploy ${name}.`);

  // Pastikan versi yang melayani 100% traffic = versi yang baru di-upload.
  const status = run("npx", ["wrangler", "deployments", "status", "--config", config]);
  if (status.status !== 0) {
    process.stdout.write(status.stdout ?? "");
    process.stderr.write(status.stderr ?? "");
    fail(`gagal membaca status deployment ${name}.`);
  }
  const active = /\(100%\)\s*([0-9a-f-]+)/i.exec(status.stdout ?? "")?.[1];
  if (!active) fail(`tidak menemukan versi aktif (100%) untuk ${name}.`);
  if (active !== uploaded) {
    fail(`${name}: versi aktif ${active} ≠ versi yang di-upload ${uploaded} — deployment belum final.`);
  }

  log(`✔ ${name} live pada versi ${active}`);
}

log("selesai");
