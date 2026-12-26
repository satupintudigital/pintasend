import type { NotificationTemplateRecord } from "./store";

export const DEFAULT_WEBHOOK_URL_PLACEHOLDER =
  "https://api.pintasend.id/v1/hooks/<WEBHOOK_TOKEN>";
export const REST_SEND_TEMPLATE_ENDPOINT =
  "https://api.pintasend.id/v1/messages/send-template";

export interface IntegrationSnippets {
  webhookJson: string;
  curl: string;
  nodejs: string;
  python: string;
  middlewareGuide: string;
}

export type SnippetTemplateShape = Pick<
  NotificationTemplateRecord,
  "slug" | "targetMode" | "defaultTarget" | "variables"
>;

function buildSampleVarsMap(template: SnippetTemplateShape): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const v of template.variables) {
    if (!v.key) continue;
    vars[v.key] = v.sample?.trim() || `contoh_${v.key}`;
  }
  return vars;
}

function resolveExampleTarget(template: SnippetTemplateShape): string {
  if (template.targetMode === "group") {
    return template.defaultTarget?.trim() || "120363000111222333@g.us";
  }
  if (template.targetMode === "number") {
    return template.defaultTarget?.trim() || "6281234567890";
  }
  return "6281234567890";
}

/**
 * Menghasilkan 5 contoh integrasi siap salin untuk template notifikasi.
 */
export function buildIntegrationSnippets(input: {
  template: SnippetTemplateShape;
  webhookUrl?: string | null;
}): IntegrationSnippets {
  const { template } = input;
  const webhookUrl = input.webhookUrl?.trim() || DEFAULT_WEBHOOK_URL_PLACEHOLDER;
  const sampleVars = buildSampleVarsMap(template);
  const exampleTarget = resolveExampleTarget(template);
  const isDynamic = template.targetMode === "dynamic";

  const webhookPayloadObj: Record<string, unknown> = isDynamic
    ? { to: exampleTarget, ...sampleVars }
    : { ...sampleVars };
  const webhookJson = JSON.stringify(webhookPayloadObj, null, 2);

  const restPayloadObj = {
    to: exampleTarget,
    templateName: template.slug,
    vars: sampleVars,
  };
  const restPayloadJson = JSON.stringify(restPayloadObj, null, 2);
  const compactWebhookJson = JSON.stringify(webhookPayloadObj);

  const curl = [
    "# 1. Jalur Inbound Webhook (tanpa header Authorization)",
    `curl -X POST "${webhookUrl}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${compactWebhookJson}'`,
    "",
    "# 2. Jalur REST API (memakai API Key tenant)",
    `curl -X POST "${REST_SEND_TEMPLATE_ENDPOINT}" \\`,
    `  -H "Authorization: Bearer <PINTASEND_API_KEY>" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify(restPayloadObj)}'`,
  ].join("\n");

  const nodejs = [
    `// Jalur REST API (${REST_SEND_TEMPLATE_ENDPOINT})`,
    `const response = await fetch("${REST_SEND_TEMPLATE_ENDPOINT}", {`,
    `  method: "POST",`,
    `  headers: {`,
    `    "Authorization": \`Bearer \${process.env.PINTASEND_API_KEY}\`,`,
    `    "Content-Type": "application/json",`,
    `  },`,
    `  body: JSON.stringify(${restPayloadJson.replace(/\n/g, "\n  ")}),`,
    `});`,
    `const result = await response.json();`,
    `console.log(result);`,
    ``,
    `// Atau via Inbound Webhook (tanpa API Key):`,
    `// await fetch("${webhookUrl}", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(${compactWebhookJson}) });`,
  ].join("\n");

  const python = [
    `import os`,
    `import requests`,
    ``,
    `# Jalur REST API (${REST_SEND_TEMPLATE_ENDPOINT})`,
    `res = requests.post(`,
    `    "${REST_SEND_TEMPLATE_ENDPOINT}",`,
    `    headers={`,
    `        "Authorization": f"Bearer {os.environ['PINTASEND_API_KEY']}",`,
    `        "Content-Type": "application/json",`,
    `    },`,
    `    json=${JSON.stringify(restPayloadObj, null, 4)},`,
    `    timeout=15,`,
    `)`,
    `print(res.status_code, res.json())`,
    ``,
    `# Atau via Inbound Webhook (tanpa API Key):`,
    `# requests.post("${webhookUrl}", json=${JSON.stringify(webhookPayloadObj)}, timeout=15)`,
  ].join("\n");

  const targetHint =
    template.targetMode === "dynamic"
      ? `Sertakan field "to" (nomor 628... atau JID grup @g.us) pada body JSON.`
      : `Target terkunci otomatis ke ${template.targetMode === "group" ? "grup WhatsApp" : "nomor"} default (${exampleTarget}); field "to" pada webhook diabaikan demi keamanan.`;

  const middlewareGuide = [
    `Panduan Middleware (n8n, Grafana, Uptime Kuma, Make, Zapier)`,
    `Template Slug : ${template.slug}`,
    `Inbound URL   : ${webhookUrl}`,
    `REST API URL  : ${REST_SEND_TEMPLATE_ENDPOINT} (Header: Authorization: Bearer <API_KEY>)`,
    `Aturan Target : ${targetHint}`,
    ``,
    `1. n8n (HTTP Request Node)`,
    `   - Method: POST | URL: ${webhookUrl}`,
    `   - Authentication: None | Send Body: JSON`,
    `   - Body JSON:`,
    webhookJson
      .split("\n")
      .map((line) => `     ${line}`)
      .join("\n"),
    ``,
    `2. Grafana Alerting (Webhook Contact Point)`,
    `   - URL: ${webhookUrl}`,
    `   - HTTP Method: POST`,
    `   - Pastikan field template/variabel memetakan key JSON sesuai body di atas.`,
    ``,
    `3. Uptime Kuma / Make / Zapier`,
    `   - Pilih Notification Type "Webhook" (POST JSON) ke ${webhookUrl}`,
    `   - Atau panggil REST API ${REST_SEND_TEMPLATE_ENDPOINT} dengan templateName "${template.slug}".`,
  ].join("\n");

  return {
    webhookJson,
    curl,
    nodejs,
    python,
    middlewareGuide,
  };
}
