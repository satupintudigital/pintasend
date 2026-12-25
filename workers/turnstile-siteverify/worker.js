// Managed Turnstile siteverify worker (pola turnstile-spin).
// Browser → worker ini (POST { token }) → https://challenges.cloudflare.com/turnstile/v0/siteverify
// Secret TURNSTILE_SECRET_KEY disimpan di secret worker, tidak pernah ke browser.
//
// CORS: worker ini dipanggil dari origin lain (pintasend.xolution.workers.dev), jadi
// semua respons wajib menyertakan Access-Control-Allow-Origin + handler OPTIONS
// untuk preflight (POST + Content-Type: application/json memicu preflight).
const ALLOWED_ORIGINS = new Set([
  "https://pintasend.id",
  "https://pintasend.satupintudigital.co.id",
  "https://pintasend.xolution.workers.dev",
  "http://localhost:3000",
]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") ?? "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://pintasend.id";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const worker = {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      return Response.json(
        { success: false, error: "Method not allowed" },
        { status: 405, headers },
      );
    }
    try {
      const body = await request.json();
      const token = typeof body?.token === "string" ? body.token : "";
      if (!token) {
        return Response.json(
          { success: false, error: "missing-input-response" },
          { status: 400, headers },
        );
      }

      const form = new FormData();
      form.append("secret", env.TURNSTILE_SECRET_KEY);
      form.append("response", token);
      const ip = request.headers.get("CF-Connecting-IP");
      if (ip) form.append("remoteip", ip);

      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: form,
      });
      const outcome = await res.json();

      return Response.json(
        { success: Boolean(outcome?.success), "error-codes": outcome?.["error-codes"] ?? [] },
        { status: outcome?.success ? 200 : 400, headers },
      );
    } catch (e) {
      return Response.json(
        { success: false, error: String(e && e.message ? e.message : e) },
        { status: 500, headers },
      );
    }
  },
};

export default worker;