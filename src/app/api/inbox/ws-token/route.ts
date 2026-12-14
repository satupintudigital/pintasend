import { SignJWT } from "jose";
import { requireInboxPrincipal } from "../_access";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const secret =
    process.env.REALTIME_JWT_SECRET ??
    process.env.AUTH_SECRET ??
    process.env.NEXTAUTH_SECRET;
  if (!secret) {
    return Response.json({ error: "Realtime JWT secret belum dikonfigurasi" }, { status: 500 });
  }

  const token = await new SignJWT({
    sub: principal.id,
    tenantId: principal.tenantId,
    role: principal.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(secret));

  return Response.json({
    ok: true,
    token,
    expiresIn: 900,
    tenantId: principal.tenantId,
    wsUrl: process.env.NEXT_PUBLIC_REALTIME_WS_URL ?? null,
  });
}
