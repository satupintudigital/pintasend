import { DurableObject } from "cloudflare:workers";

function base64UrlDecode(str) {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function verifyJwtHs256(token, secret) {
  if (!token || typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
  } catch {
    return null;
  }
  if (!header || header.alg !== "HS256" || !payload || typeof payload !== "object") {
    return null;
  }
  if (typeof payload.exp !== "number" || Math.floor(Date.now() / 1000) >= payload.exp) {
    return null;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const sigBytes = base64UrlDecode(sigB64);
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, signingInput);
  return ok ? payload : null;
}

async function verifyHmac(secret, rawBody, signatureHeader) {
  if (!secret || !signatureHeader) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = "sha256=" + Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(signatureHeader);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function broadcastToWebSockets(ctx, bodyText) {
  const sockets = ctx.getWebSockets();
  for (const ws of sockets) {
    try {
      ws.send(bodyText);
    } catch {}
  }
  return sockets.length;
}

export class TenantHubDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/publish" && request.method === "POST") {
      const bodyText = await request.text();
      const delivered = broadcastToWebSockets(this.ctx, bodyText);
      return Response.json({ ok: true, delivered });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const userId = url.searchParams.get("userId") || "unknown";
    this.ctx.acceptWebSocket(server, [userId]);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    try {
      const data = JSON.parse(typeof message === "string" ? message : "");
      if (data.type === "conversation.typing" || data.type === "conversation.focus") {
        const payload = JSON.stringify(data);
        for (const peer of this.ctx.getWebSockets()) {
          if (peer !== ws) {
            try {
              peer.send(payload);
            } catch {}
          }
        }
      }
    } catch {}
  }
}

export class LivechatSessionDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/publish" && request.method === "POST") {
      const bodyText = await request.text();
      broadcastToWebSockets(this.ctx, bodyText);
      return Response.json({ ok: true });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/publish" && request.method === "POST") {
      const raw = await request.text();
      const valid = await verifyHmac(env.REALTIME_INTERNAL_SECRET, raw, request.headers.get("x-realtime-signature"));
      if (!valid) return new Response("Unauthorized", { status: 401 });

      let evt;
      try {
        evt = JSON.parse(raw);
      } catch {
        return new Response("Invalid JSON", { status: 400 });
      }
      if (!evt || typeof evt !== "object") {
        return new Response("Invalid payload", { status: 400 });
      }
      if (evt.livechatSessionKey !== undefined) {
        if (typeof evt.livechatSessionKey !== "string" || !evt.livechatSessionKey) {
          return new Response("Invalid livechatSessionKey", { status: 400 });
        }
      } else if (typeof evt.tenantId !== "string" || !evt.tenantId) {
        return new Response("Missing or invalid tenantId", { status: 400 });
      }

      const target = evt.livechatSessionKey
        ? env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(evt.livechatSessionKey))
        : env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(evt.tenantId));
      return target.fetch(new Request("https://do/publish", { method: "POST", body: raw }));
    }

    if (url.pathname === "/ws/agent") {
      const secret =
        env.REALTIME_JWT_SECRET ||
        env.AUTH_SECRET ||
        env.REALTIME_INTERNAL_SECRET ||
        (env.ENVIRONMENT === "production" ? "" : "dev-inbox-ws-secret");
      if (!secret) return new Response("Server misconfigured", { status: 500 });

      const token = url.searchParams.get("token");
      if (!token) return new Response("Unauthorized", { status: 401 });

      const claims = await verifyJwtHs256(token, secret);
      if (!claims || typeof claims.tenantId !== "string" || !claims.tenantId) {
        return new Response("Unauthorized", { status: 401 });
      }

      const tenantIdParam = url.searchParams.get("tenantId");
      if (tenantIdParam && tenantIdParam !== claims.tenantId) {
        return new Response("Unauthorized", { status: 401 });
      }

      const doUrl = new URL(request.url);
      doUrl.searchParams.set("userId", typeof claims.sub === "string" && claims.sub ? claims.sub : "unknown");
      const stub = env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(claims.tenantId));
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    if (url.pathname === "/ws/livechat") {
      const secret =
        env.LIVECHAT_JWT_SECRET ||
        env.AUTH_SECRET ||
        (env.ENVIRONMENT === "production" ? "" : "dev-livechat-jwt-secret");
      if (!secret) return new Response("Server misconfigured", { status: 500 });

      const token = url.searchParams.get("token");
      if (!token) return new Response("Unauthorized", { status: 401 });

      const claims = await verifyJwtHs256(token, secret);
      if (
        !claims ||
        typeof claims.tenantId !== "string" ||
        !claims.tenantId ||
        typeof claims.visitorSessionId !== "string" ||
        !claims.visitorSessionId
      ) {
        return new Response("Unauthorized", { status: 401 });
      }

      const derivedSessionKey = `${claims.tenantId}:${claims.visitorSessionId}`;
      const sessionKeyParam = url.searchParams.get("sessionKey");
      if (sessionKeyParam && sessionKeyParam !== derivedSessionKey) {
        return new Response("Unauthorized", { status: 401 });
      }

      const stub = env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(derivedSessionKey));
      return stub.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};

export default worker;
