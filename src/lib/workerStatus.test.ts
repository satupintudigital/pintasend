import { describe, expect, it, vi } from "vitest";

import {
  buildWorkerStatuses,
  fetchCloudflareSnapshot,
  probeWorker,
  type CloudflareSnapshot,
  type WorkerSpec,
} from "./workerStatus";

const campaignSpec: WorkerSpec = {
  id: "campaign-dispatch",
  name: "campaign-dispatch-pintasend",
  purpose: "Dispatch campaign",
  endpoint: "https://campaign.example.workers.dev",
  cron: "* * * * *",
  bindings: ["KV PINTSEND_CACHE"],
  requiredSecrets: ["DATABASE_URL", "DISPATCH_TOKEN"],
};

function snapshot(overrides: Partial<CloudflareSnapshot> = {}): CloudflareSnapshot {
  return {
    scripts: ["campaign-dispatch-pintasend"],
    secrets: { "campaign-dispatch-pintasend": ["DATABASE_URL", "DISPATCH_TOKEN"] },
    schedules: { "campaign-dispatch-pintasend": ["* * * * *"] },
    ...overrides,
  };
}

describe("probeWorker", () => {
  it("401/405 = worker hidup (menolak tanpa token)", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    expect(await probeWorker("https://x", f)).toMatchObject({ reachable: true, status: 401, error: null });
  });

  it("404 = belum ter-deploy", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    expect(await probeWorker("https://x", f)).toMatchObject({ reachable: false, status: 404 });
  });

  it("5xx = hidup tetapi bermasalah", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
    expect(await probeWorker("https://x", f)).toMatchObject({ reachable: true, status: 503 });
  });

  it("gagal jaringan = tidak terjangkau", async () => {
    const f = vi.fn().mockRejectedValue(new Error("boom"));
    const probe = await probeWorker("https://x", f);
    expect(probe.reachable).toBe(false);
    expect(probe.error).toContain("boom");
  });
});

describe("buildWorkerStatuses — tanpa token Cloudflare", () => {
  it("worker hidup tanpa verifikasi secret → ok, secret tidak diklaim hilang", () => {
    const report = buildWorkerStatuses([campaignSpec], {
      probes: { "campaign-dispatch": { reachable: true, status: 401, error: null } },
      cloudflare: null,
      cloudflareError: null,
    });

    const w = report.workers[0];
    expect(w.state).toBe("ok");
    expect(w.secretNames).toBeNull();
    expect(w.missingSecrets).toEqual([]);
    expect(w.cronOk).toBeNull();
    expect(report.summary.ready).toBe(1);
    expect(report.summary.secretsUnverified).toBe(1);
    expect(report.cloudflareConfigured).toBe(false);
  });
});

describe("buildWorkerStatuses — dengan snapshot Cloudflare", () => {
  it("semua lengkap → ok", () => {
    const report = buildWorkerStatuses([campaignSpec], {
      probes: { "campaign-dispatch": { reachable: true, status: 401, error: null } },
      cloudflare: snapshot(),
      cloudflareError: null,
    });
    expect(report.workers[0].state).toBe("ok");
    expect(report.workers[0].missingSecrets).toEqual([]);
    expect(report.workers[0].cronOk).toBe(true);
  });

  it("secret belum diisi → warn + daftar secret yang hilang", () => {
    const report = buildWorkerStatuses([campaignSpec], {
      probes: { "campaign-dispatch": { reachable: true, status: 401, error: null } },
      cloudflare: snapshot({ secrets: { "campaign-dispatch-pintasend": [] } }),
      cloudflareError: null,
    });
    const w = report.workers[0];
    expect(w.state).toBe("warn");
    expect(w.missingSecrets).toEqual(["DATABASE_URL", "DISPATCH_TOKEN"]);
    expect(w.issues.join(" ")).toContain("DATABASE_URL");
    expect(report.summary.ready).toBe(0);
  });

  it("secret manual/opsional tidak dihitung sebagai kekurangan", () => {
    const spec: WorkerSpec = {
      ...campaignSpec,
      requiredSecrets: ["DATABASE_URL"],
      optionalSecrets: ["DISPATCH_TOKEN"],
    };
    const report = buildWorkerStatuses([spec], {
      probes: { "campaign-dispatch": { reachable: true, status: 401, error: null } },
      cloudflare: snapshot({ secrets: { "campaign-dispatch-pintasend": ["DATABASE_URL"] } }),
      cloudflareError: null,
    });
    expect(report.workers[0].missingSecrets).toEqual([]);
    expect(report.workers[0].state).toBe("ok");
  });

  it("cron tidak aktif → warn", () => {
    const report = buildWorkerStatuses([campaignSpec], {
      probes: { "campaign-dispatch": { reachable: true, status: 401, error: null } },
      cloudflare: snapshot({ schedules: { "campaign-dispatch-pintasend": [] } }),
      cloudflareError: null,
    });
    expect(report.workers[0].cronOk).toBe(false);
    expect(report.workers[0].state).toBe("warn");
    expect(report.workers[0].issues.join(" ")).toContain("cron");
  });

  it("script tidak ada di akun → error belum ter-deploy", () => {
    const report = buildWorkerStatuses([campaignSpec], {
      probes: { "campaign-dispatch": { reachable: false, status: 404, error: "HTTP 404" } },
      cloudflare: snapshot({ scripts: [], secrets: {}, schedules: {} }),
      cloudflareError: null,
    });
    const w = report.workers[0];
    expect(w.deployed).toBe(false);
    expect(w.state).toBe("error");
    expect(w.issues.join(" ")).toContain("belum ter-deploy");
    expect(report.summary.attention).toBe(1);
  });
});

describe("fetchCloudflareSnapshot", () => {
  it("mengambil daftar script, secret, dan jadwal", async () => {
    const f = vi.fn(async (url: string) => {
      if (url.endsWith("/workers/scripts")) {
        return Response.json({ success: true, result: [{ id: "campaign-dispatch-pintasend" }, { id: "lain" }] });
      }
      if (url.endsWith("/secrets")) {
        return Response.json({ success: true, result: [{ name: "DATABASE_URL", type: "secret_text" }] });
      }
      return Response.json({ success: true, result: { schedules: [{ cron: "* * * * *" }] } });
    });

    const snap = await fetchCloudflareSnapshot({
      accountId: "acc",
      token: "tok",
      scriptNames: ["campaign-dispatch-pintasend", "tidak-ada"],
      fetchImpl: f as unknown as typeof fetch,
    });

    expect(snap.scripts).toContain("campaign-dispatch-pintasend");
    expect(snap.secrets["campaign-dispatch-pintasend"]).toEqual(["DATABASE_URL"]);
    expect(snap.schedules["campaign-dispatch-pintasend"]).toEqual(["* * * * *"]);
    // Script yang tidak ada tidak dipanggil detailnya.
    expect(f).not.toHaveBeenCalledWith(
      expect.stringContaining("tidak-ada/secrets"),
      expect.anything(),
    );
  });

  it("gagal mengambil daftar script → melempar error (halaman menampilkan peringatan)", async () => {
    const f = vi.fn().mockResolvedValue(Response.json({ success: false }, { status: 403 }));
    await expect(
      fetchCloudflareSnapshot({
        accountId: "acc",
        token: "tok",
        scriptNames: ["campaign-dispatch-pintasend"],
        fetchImpl: f as unknown as typeof fetch,
      }),
    ).rejects.toThrow();
  });

  it("detail secret gagal untuk satu worker → null (tidak diklaim hilang)", async () => {
    const f = vi.fn(async (url: string) => {
      if (url.endsWith("/workers/scripts")) {
        return Response.json({ success: true, result: [{ id: "campaign-dispatch-pintasend" }] });
      }
      if (url.endsWith("/secrets")) return new Response("nope", { status: 500 });
      return Response.json({ success: true, result: { schedules: [] } });
    });

    const snap = await fetchCloudflareSnapshot({
      accountId: "acc",
      token: "tok",
      scriptNames: ["campaign-dispatch-pintasend"],
      fetchImpl: f as unknown as typeof fetch,
    });
    expect(snap.secrets["campaign-dispatch-pintasend"]).toBeUndefined();
  });
});
