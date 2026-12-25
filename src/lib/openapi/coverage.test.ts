import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OPENAPI_SPEC } from "./spec";

const V1_ROOT = path.resolve(process.cwd(), "src/app/v1");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function collectRouteFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectRouteFiles(full));
    } else if (entry === "route.ts") {
      results.push(full);
    }
  }
  return results;
}

function fileToOpenApiPath(file: string): string {
  const rel = path.relative(V1_ROOT, path.dirname(file)).replace(/\\/g, "/");
  const normalized = rel
    .split("/")
    .filter(Boolean)
    .map((seg) => (seg.startsWith("[") && seg.endsWith("]") ? `{${seg.slice(1, -1)}}` : seg))
    .join("/");
  return normalized ? `/v1/${normalized}` : "/v1";
}

function extractExportedMethods(source: string): string[] {
  const found: string[] = [];
  for (const method of METHODS) {
    const re = new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b|export\\s+const\\s+${method}\\b`);
    if (re.test(source)) found.push(method.toLowerCase());
  }
  return found;
}

function canonicalShape(p: string): string {
  return p.replace(/\{[^}]+\}/g, "{}");
}

describe("OpenAPI 3.1 /v1 coverage guard", () => {
  it("documents every exported HTTP method in src/app/v1/**/route.ts and has no stale paths", () => {
    const actual = new Set<string>();
    for (const file of collectRouteFiles(V1_ROOT)) {
      const apiPath = canonicalShape(fileToOpenApiPath(file));
      const methods = extractExportedMethods(readFileSync(file, "utf8"));
      for (const m of methods) actual.add(`${m} ${apiPath}`);
    }

    const documented = new Set<string>();
    const operationIds = new Set<string>();
    for (const [apiPath, pathItem] of Object.entries(OPENAPI_SPEC.paths)) {
      for (const [method, op] of Object.entries(pathItem)) {
        if (!op) continue;
        documented.add(`${method.toLowerCase()} ${canonicalShape(apiPath)}`);
        expect(operationIds.has(op.operationId), `Duplicate operationId: ${op.operationId}`).toBe(false);
        operationIds.add(op.operationId);
      }
    }

    const missing = [...actual].filter((entry) => !documented.has(entry)).sort();
    const stale = [...documented].filter((entry) => !actual.has(entry)).sort();

    expect(missing, `Endpoints missing from OpenAPI spec: ${missing.join(", ")}`).toEqual([]);
    expect(stale, `Stale endpoints in OpenAPI spec: ${stale.join(", ")}`).toEqual([]);
    expect(OPENAPI_SPEC.openapi).toBe("3.1.0");
  });
});
