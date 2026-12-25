import { OPENAPI_SPEC } from "./openapi/spec";
import { renderScalarHtml } from "./openapi/scalarHtml";

export const CANONICAL_WEB_ORIGIN = "https://pintasend.id";
export const CANONICAL_API_ORIGIN = "https://api.pintasend.id";
const LEGACY_HOST = "pintasend.satupintudigital.co.id";
const API_HOST = "api.pintasend.id";
const WWW_HOST = "www.pintasend.id";

export type HostRouteDecision =
  | { action: "forward"; extraHeaders?: Record<string, string> }
  | { action: "respond"; response: Response };

export interface HostRoutingEnv {
  LEGACY_WEB_REDIRECT_ENABLED?: string;
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isAllowedOnApiHost(pathname: string): boolean {
  return (
    matchesPrefix(pathname, "/v1") ||
    pathname === "/api/health" ||
    matchesPrefix(pathname, "/api/webhooks") ||
    matchesPrefix(pathname, "/api/public")
  );
}

function isLegacyBypassPath(pathname: string): boolean {
  return (
    matchesPrefix(pathname, "/v1") ||
    matchesPrefix(pathname, "/api") ||
    matchesPrefix(pathname, "/internal") ||
    matchesPrefix(pathname, "/widget") ||
    matchesPrefix(pathname, "/connect")
  );
}

function isReadMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === "GET" || m === "HEAD";
}

function redirectPermanent(origin: string, url: URL): Response {
  return new Response(null, {
    status: 301,
    headers: { Location: `${origin}${url.pathname}${url.search}` },
  });
}

export function evaluateHostRouting(
  request: Request,
  env: HostRoutingEnv = {},
): HostRouteDecision {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const { pathname } = url;

  if (host === WWW_HOST) {
    if (isReadMethod(request.method)) {
      return { action: "respond", response: redirectPermanent(CANONICAL_WEB_ORIGIN, url) };
    }
    return {
      action: "respond",
      response: Response.json({ error: "Use https://pintasend.id" }, { status: 404 }),
    };
  }

  if (host === API_HOST) {
    if (pathname === "/" && isReadMethod(request.method)) {
      return {
        action: "respond",
        response: Response.json(
          {
            status: "ok",
            service: "pintasend-api",
            docs: `${CANONICAL_API_ORIGIN}/docs`,
            openapi: `${CANONICAL_API_ORIGIN}/openapi.json`,
          },
          { status: 200 },
        ),
      };
    }
    if (pathname === "/openapi.json" && isReadMethod(request.method)) {
      return {
        action: "respond",
        response: Response.json(OPENAPI_SPEC, {
          status: 200,
          headers: { "Cache-Control": "public, max-age=300" },
        }),
      };
    }
    if ((pathname === "/docs" || pathname === "/docs/") && isReadMethod(request.method)) {
      return {
        action: "respond",
        response: new Response(renderScalarHtml(), {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        }),
      };
    }
    if (isAllowedOnApiHost(pathname)) {
      return { action: "forward" };
    }
    const isInternalOrApi = matchesPrefix(pathname, "/api") || matchesPrefix(pathname, "/internal");
    if (!isInternalOrApi && isReadMethod(request.method)) {
      return { action: "respond", response: redirectPermanent(CANONICAL_WEB_ORIGIN, url) };
    }
    return {
      action: "respond",
      response: Response.json(
        { error: "Endpoint not available on api.pintasend.id" },
        { status: 404 },
      ),
    };
  }

  if (host === LEGACY_HOST) {
    if (matchesPrefix(pathname, "/v1")) {
      return {
        action: "forward",
        extraHeaders: {
          Deprecation: "true",
          Link: `<${CANONICAL_API_ORIGIN}>; rel="alternate"`,
        },
      };
    }
    if (isLegacyBypassPath(pathname)) {
      return { action: "forward" };
    }
    if (env.LEGACY_WEB_REDIRECT_ENABLED === "true" && isReadMethod(request.method)) {
      return { action: "respond", response: redirectPermanent(CANONICAL_WEB_ORIGIN, url) };
    }
    return { action: "forward" };
  }

  return { action: "forward" };
}

export function applyExtraHeaders(
  response: Response,
  extraHeaders?: Record<string, string>,
): Response {
  if (!extraHeaders || Object.keys(extraHeaders).length === 0) return response;
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
