import { registerTenantOwner, validateRegisterInput, EmailAlreadyTakenError } from "@/lib/register";
import { signIn } from "@/lib/auth";
import { getCatalogForScope, normalizeCatalogScope } from "@/lib/catalog";
import { postJson } from "@/lib/http";
import { TOS_VERSION } from "@/lib/tos";

// Turnstile siteverify — bila env belum terisi (dev/sandbox), izinkan.
async function verifyTurnstile(token: unknown): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_TURNSTILE_SITEVERIFY_URL;
  if (!url) return true; // belum dikonfigurasi → izinkan utk dev/sandbox
  if (typeof token !== "string" || !token) return false;
  try {
    // postJson menjamin body JSON { token } + Content-Type json — kontrak
    // worker siteverify (sama seperti login page). Regresi: dulu body dikirim
    // raw string → request.json() di worker gagal → captcha selalu ditolak.
    const res = await postJson(url, { token });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as
    | {
        name?: unknown;
        email?: unknown;
        password?: unknown;
        tenantName?: unknown;
        catalogScope?: unknown;
        turnstileToken?: unknown;
        plan?: unknown;
        addon?: unknown;
        demo?: unknown;
        termsAccepted?: unknown;
      }
    | null;
  if (!body) return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });

  const catalogScope = normalizeCatalogScope(body.catalogScope);
  const input = {
    name: typeof body.name === "string" ? body.name : "",
    email: typeof body.email === "string" ? body.email : "",
    password: typeof body.password === "string" ? body.password : "",
    tenantName: typeof body.tenantName === "string" ? body.tenantName : "",
    catalogScope,
  };
  const validationError = validateRegisterInput(input);
  if (validationError) return Response.json({ error: validationError }, { status: 400 });

  const turnstileOk = await verifyTurnstile(body.turnstileToken);
  if (!turnstileOk) {
    return Response.json({ error: "Verifikasi captcha gagal, coba lagi" }, { status: 400 });
  }

  // Mode demo gratis 14 hari: langsung aktif, tanpa checkout.
  const isDemo = body.demo === true;
  const termsAccepted = body.termsAccepted === true;
  // Gerbang persetujuan TOS: akun demo hanya dibuat setelah user setuju.
  if (isDemo && !termsAccepted) {
    return Response.json(
      { error: "Kamu harus menyetujui Syarat & Ketentuan sebelum membuat akun demo" },
      { status: 400 },
    );
  }

  // Redirect target: /checkout dgn query yang dikirim client (whitelist plan/addon valid).
  let redirectTo = isDemo ? "/home" : "/checkout";
  if (!isDemo) {
    const catalog = await getCatalogForScope(catalogScope).catch(() => null);
    const planId = typeof body.plan === "string" ? body.plan : "";
    const addon = typeof body.addon === "string" ? body.addon : "";
    const params = new URLSearchParams();
    const matchedPlan = planId ? catalog?.plans.find((p) => p.id === planId) : undefined;
    if (matchedPlan) {
      params.set("plan", matchedPlan.id);
      if (catalogScope === "campus" || matchedPlan.waiveActivationFee) {
        params.set("term", "3");
      }
    }
    if (addon && catalog?.addons.some((a) => a.key === addon)) params.set("addon", addon);
    const qs = params.toString();
    if (qs) redirectTo += `?${qs}`;
  }

  try {
    const { tenantId } = isDemo
      ? await registerTenantOwner(input, { demo: true, termsAccepted: true, termsVersion: TOS_VERSION })
      : termsAccepted
        ? await registerTenantOwner(input, { termsAccepted: true, termsVersion: TOS_VERSION })
        : await registerTenantOwner(input);
    // Auto sign-in → langsung masuk dashboard/checkout (tenant pending tetap
    // boleh login — gate pending hanya utk operasi WhatsApp, bukan login).
    await signIn("credentials", { email: input.email, password: input.password, redirect: false });
    return Response.json({ ok: true, tenantId, redirectTo });
  } catch (e) {
    if (e instanceof EmailAlreadyTakenError) {
      return Response.json({ error: e.message }, { status: 409 });
    }
    console.error("register: gagal:", e);
    return Response.json({ error: "Gagal membuat akun" }, { status: 500 });
  }
}