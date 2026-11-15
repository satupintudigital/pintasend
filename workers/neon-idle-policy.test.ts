import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Kebijakan Neon scale-to-zero:
//  - Worker ber-Neon hanya boleh punya cron bila cron TIDAK menyentuh Neon saat
//    idle. Caranya: handler `scheduled` membaca sinyal KV `work:*` lebih dulu dan
//    keluar tanpa connect bila sinyal kosong / belum jatuh tempo
//    (lihat workers/shared/work.js + workers/scheduled-guard.test.js).
//  - Retensi dikecualikan: memang harus berkala, dijadwalkan bulanan agar biaya
//    bangun Neon minimum (1×/bulan).
//  - Worker tanpa guard (template-sync) tetap dilarang punya cron.

const signalGuardedWorkers = ["campaign-dispatch", "webhook-delivery"];

function readWorkerFile(directory: string, file: string): string {
  return readFileSync(path.resolve(__dirname, directory, file), "utf8");
}

describe("Neon idle policy", () => {
  it("worker tanpa guard sinyal tidak boleh punya cron", () => {
    const config = readWorkerFile("template-sync", "wrangler.jsonc");
    expect(config, "template-sync/wrangler.jsonc").not.toMatch(/"triggers"\s*:/);
    expect(config, "template-sync/wrangler.jsonc").not.toMatch(/"crons"\s*:/);

    const worker = readWorkerFile("template-sync", "worker.js");
    expect(worker, "template-sync/worker.js").not.toMatch(/async\s+scheduled\s*\(/);
  });

  it("cron worker retry membaca sinyal KV sebelum menyentuh Neon", () => {
    for (const directory of signalGuardedWorkers) {
      const config = readWorkerFile(directory, "wrangler.jsonc");
      expect(config, `${directory}/wrangler.jsonc`).toMatch(/"crons"\s*:\s*\[\s*"\* \* \* \* \*"\s*\]/);
      expect(config, `${directory}/wrangler.jsonc`).toMatch(/"binding"\s*:\s*"PINTSEND_CACHE"/);

      const worker = readWorkerFile(directory, "worker.js");
      expect(worker, `${directory}/worker.js`).toMatch(/async\s+scheduled\s*\(/);
      // Guard harus muncul di dalam handler scheduled, sebelum run* dipanggil.
      expect(worker, `${directory}/worker.js`).toMatch(
        /async\s+scheduled[\s\S]{0,400}readWorkSignal[\s\S]{0,900}run(?:Dispatch|Delivery)\(env\)/,
      );
    }
  });

  it("retensi memakai cron bulanan (bukan tiap menit)", () => {
    const config = readWorkerFile("message-retention", "wrangler.jsonc");
    expect(config, "message-retention/wrangler.jsonc").toMatch(/"crons"\s*:\s*\[\s*"0 20 1 \* \*"\s*\]/);

    const worker = readWorkerFile("message-retention", "worker.js");
    expect(worker, "message-retention/worker.js").toMatch(/async\s+scheduled\s*\(/);
  });

  it("d1-resync tetap worker otonom ber-cron (D1, bukan Neon)", () => {
    const config = readWorkerFile("d1-resync", "wrangler.jsonc");
    expect(config, "d1-resync/wrangler.jsonc").toMatch(/"triggers"\s*:/);
    expect(config, "d1-resync/wrangler.jsonc").toMatch(/"crons"\s*:/);

    const worker = readWorkerFile("d1-resync", "worker.js");
    expect(worker, "d1-resync/worker.js").toMatch(/async\s+scheduled\s*\(/);
  });
});
