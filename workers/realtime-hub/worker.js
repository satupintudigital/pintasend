import { DurableObject } from "cloudflare:workers";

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
      if (!evt || (!evt.livechatSessionKey && !evt.tenantId)) {
        return new Response("Missing target identifier", { status: 400 });
      }

      const target = evt.livechatSessionKey
        ? env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(evt.livechatSessionKey))
        : env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(evt.tenantId));
      return target.fetch(new Request("https://do/publish", { method: "POST", body: raw }));
    }

    if (url.pathname === "/ws/agent") {
      const tenantId = url.searchParams.get("tenantId");
      if (!tenantId) return new Response("Missing tenantId", { status: 400 });
      const stub = env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(tenantId));
      return stub.fetch(request);
    }

    if (url.pathname === "/ws/livechat") {
      const sessionKey = url.searchParams.get("sessionKey");
      if (!sessionKey) return new Response("Missing sessionKey", { status: 400 });
      const stub = env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(sessionKey));
      return stub.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};

export default worker;
