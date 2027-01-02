import { readVapidConfig } from "@/lib/notifications/webPush";
import { requireInboxPrincipal } from "../../_access";

export async function GET(): Promise<Response> {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;

  const config = await readVapidConfig();
  return Response.json({
    ok: true,
    enabled: Boolean(config),
    publicKey: config?.publicKey ?? null,
  });
}
