import { describe, expect, it } from "vitest";
import { applyExtraHeaders, evaluateHostRouting } from "./hostRouting";

function req(url: string, method = "GET"): Request {
  return new Request(url, { method });
}

describe("evaluateHostRouting", () => {
  it("redirects www.pintasend.id GET/HEAD to https://pintasend.id preserving query", () => {
    const d = evaluateHostRouting(req("https://www.pintasend.id/docs/api?tab=curl"));
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(301);
      expect(d.response.headers.get("location")).toBe("https://pintasend.id/docs/api?tab=curl");
    }
  });

  it("returns 404 JSON for non-GET/HEAD on www.pintasend.id", () => {
    const d = evaluateHostRouting(req("https://www.pintasend.id/v1/messages", "POST"));
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(404);
    }
  });

  it("returns 200 OK JSON on api.pintasend.id root GET/HEAD", async () => {
    const d = evaluateHostRouting(req("https://api.pintasend.id/", "GET"));
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(200);
      const body = (await d.response.json()) as Record<string, unknown>;
      expect(body.status).toBe("ok");
      expect(body.docs).toBe("https://api.pintasend.id/docs");
      expect(body.openapi).toBe("https://api.pintasend.id/openapi.json");
    }
  });

  it("serves OpenAPI 3.1 JSON at api.pintasend.id/openapi.json", async () => {
    const d = evaluateHostRouting(req("https://api.pintasend.id/openapi.json", "GET"));
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(200);
      expect(d.response.headers.get("content-type")).toContain("application/json");
      const body = (await d.response.json()) as { openapi: string; paths: Record<string, unknown> };
      expect(body.openapi).toBe("3.1.0");
      expect(body.paths["/v1/messages"]).toBeTruthy();
    }
  });

  it("serves Scalar API Reference HTML at api.pintasend.id/docs", async () => {
    for (const url of ["https://api.pintasend.id/docs", "https://api.pintasend.id/docs/"]) {
      const d = evaluateHostRouting(req(url, "GET"));
      expect(d.action).toBe("respond");
      if (d.action === "respond") {
        expect(d.response.status).toBe(200);
        expect(d.response.headers.get("content-type")).toContain("text/html");
        const html = await d.response.text();
        expect(html).toContain("@scalar/api-reference");
        expect(html).toContain("/openapi.json");
      }
    }
  });

  it("allows /v1/*, /api/health, /api/webhooks/*, /api/public/* on api.pintasend.id", () => {
    for (const url of [
      "https://api.pintasend.id/v1",
      "https://api.pintasend.id/v1/messages",
      "https://api.pintasend.id/api/health",
      "https://api.pintasend.id/api/webhooks/gateway",
      "https://api.pintasend.id/api/public/catalog",
    ]) {
      expect(evaluateHostRouting(req(url, "POST"))).toEqual({ action: "forward" });
    }
  });

  it("redirects web GET/HEAD on api.pintasend.id to pintasend.id", () => {
    const d = evaluateHostRouting(req("https://api.pintasend.id/login?next=/home"));
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(301);
      expect(d.response.headers.get("location")).toBe("https://pintasend.id/login?next=/home");
    }
  });

  it("returns 404 JSON for disallowed /api/*, /internal/*, or non-GET on api.pintasend.id", () => {
    for (const r of [
      req("https://api.pintasend.id/api/internal/metrics/snapshot", "GET"),
      req("https://api.pintasend.id/internal/nalaniaga/template-sync", "POST"),
      req("https://api.pintasend.id/api/admin/api-keys", "GET"),
      req("https://api.pintasend.id/login", "POST"),
    ]) {
      const d = evaluateHostRouting(r);
      expect(d.action).toBe("respond");
      if (d.action === "respond") {
        expect(d.response.status).toBe(404);
      }
    }
  });

  it("forwards legacy /v1/* with Deprecation and Link headers (never 301)", () => {
    const d = evaluateHostRouting(
      req("https://pintasend.satupintudigital.co.id/v1/messages", "POST"),
      { LEGACY_WEB_REDIRECT_ENABLED: "true" },
    );
    expect(d).toEqual({
      action: "forward",
      extraHeaders: {
        Deprecation: "true",
        Link: '<https://api.pintasend.id>; rel="alternate"',
      },
    });
  });

  it("forwards legacy /api/*, /internal/*, /widget/*, /connect even when redirect flag is true", () => {
    for (const url of [
      "https://pintasend.satupintudigital.co.id/api/webhooks/gateway",
      "https://pintasend.satupintudigital.co.id/api/billing/tripay/callback",
      "https://pintasend.satupintudigital.co.id/internal/nalaniaga/template-sync",
      "https://pintasend.satupintudigital.co.id/widget/v1.js",
      "https://pintasend.satupintudigital.co.id/connect?token=abc",
    ]) {
      expect(
        evaluateHostRouting(req(url, "GET"), { LEGACY_WEB_REDIRECT_ENABLED: "true" }),
      ).toEqual({ action: "forward" });
    }
  });

  it("forwards legacy web pages when LEGACY_WEB_REDIRECT_ENABLED is false", () => {
    expect(
      evaluateHostRouting(req("https://pintasend.satupintudigital.co.id/docs"), {
        LEGACY_WEB_REDIRECT_ENABLED: "false",
      }),
    ).toEqual({ action: "forward" });
  });

  it("redirects legacy web GET/HEAD when LEGACY_WEB_REDIRECT_ENABLED is true", () => {
    const d = evaluateHostRouting(
      req("https://pintasend.satupintudigital.co.id/docs?q=wa"),
      { LEGACY_WEB_REDIRECT_ENABLED: "true" },
    );
    expect(d.action).toBe("respond");
    if (d.action === "respond") {
      expect(d.response.status).toBe(301);
      expect(d.response.headers.get("location")).toBe("https://pintasend.id/docs?q=wa");
    }
  });

  it("forwards pintasend.id and workers.dev hosts untouched", () => {
    expect(evaluateHostRouting(req("https://pintasend.id/home"))).toEqual({ action: "forward" });
    expect(evaluateHostRouting(req("https://pintasend.id/v1/messages", "POST"))).toEqual({ action: "forward" });
    expect(evaluateHostRouting(req("https://pintasend.xolution.workers.dev/api/health"))).toEqual({ action: "forward" });
  });

  it("applyExtraHeaders returns a new Response with added headers", () => {
    const original = Response.json({ ok: true }, { status: 200 });
    const wrapped = applyExtraHeaders(original, { Deprecation: "true" });
    expect(wrapped.headers.get("Deprecation")).toBe("true");
    expect(wrapped.status).toBe(200);
  });
});
