import * as Sentry from "@sentry/nextjs/cloudflare";
// @ts-ignore `.open-next/worker.js` is generated at build time
import handler from "./.open-next/worker.js";
import { applyExtraHeaders, evaluateHostRouting } from "./src/lib/hostRouting";

type WorkerEnv = {
  SENTRY_DSN?: string;
  LEGACY_WEB_REDIRECT_ENABLED?: string;
};

const routedHandler = {
  async fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
    const decision = evaluateHostRouting(request, env);
    if (decision.action === "respond") return decision.response;
    const response = await handler.fetch(request, env, ctx);
    return applyExtraHeaders(response, decision.extraHeaders);
  },
};

export default Sentry.withSentry(
  (env: WorkerEnv) =>
    env.SENTRY_DSN
      ? {
          dsn: env.SENTRY_DSN,
          tracesSampleRate: 0.1,
        }
      : undefined,
  routedHandler,
);
