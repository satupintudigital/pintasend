export type JsonSchema = Record<string, unknown>;

export interface OpenApiOperation {
  tags: string[];
  summary: string;
  description?: string;
  operationId: string;
  security?: Array<Record<string, string[]>>;
  parameters?: Array<Record<string, unknown>>;
  requestBody?: Record<string, unknown>;
  responses: Record<string, Record<string, unknown>>;
}

export type OpenApiPaths = Record<string, Partial<Record<"get" | "post" | "put" | "patch" | "delete", OpenApiOperation>>>;

export const BEARER_SECURITY = [{ BearerAuth: [] }];

export function str(description?: string, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: "string", ...(description ? { description } : {}), ...extra };
}

export function int(description?: string, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: "integer", ...(description ? { description } : {}), ...extra };
}

export function num(description?: string, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: "number", ...(description ? { description } : {}), ...extra };
}

export function bool(description?: string, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: "boolean", ...(description ? { description } : {}), ...extra };
}

export function arr(items: JsonSchema, description?: string, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: "array", items, ...(description ? { description } : {}), ...extra };
}

export function obj(
  properties: Record<string, JsonSchema>,
  required: string[] = [],
  description?: string,
): JsonSchema {
  return {
    type: "object",
    ...(description ? { description } : {}),
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

export function pathParam(name: string, description: string, example?: string): Record<string, unknown> {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string", ...(example ? { example } : {}) },
  };
}

export function queryParam(
  name: string,
  schema: JsonSchema,
  description: string,
  required = false,
): Record<string, unknown> {
  return { name, in: "query", required, description, schema };
}

export function jsonBody(schema: JsonSchema, example?: unknown, required = true): Record<string, unknown> {
  return {
    required,
    content: {
      "application/json": {
        schema,
        ...(example !== undefined ? { example } : {}),
      },
    },
  };
}

export function jsonResp(description: string, schema: JsonSchema, example?: unknown): Record<string, unknown> {
  return {
    description,
    content: {
      "application/json": {
        schema,
        ...(example !== undefined ? { example } : {}),
      },
    },
  };
}

export function errResponses(...codes: number[]): Record<string, Record<string, unknown>> {
  const map: Record<number, string> = {
    400: "Permintaan tidak valid (JSON rusak, field kurang, atau format salah).",
    401: "API key tidak ada, tidak valid, atau sudah dicabut.",
    402: "Saldo kredit prepaid tidak mencukupi.",
    403: "Addon atau hak akses belum aktif untuk tenant ini.",
    404: "Resource (device, kontak, label, campaign) tidak ditemukan.",
    409: "Konflik state (tidak ada device ready, duplikat, atau transisi tidak valid).",
    413: "Kuota penyimpanan media R2 terlampaui.",
    429: "Rate limit terlampaui (cek header Retry-After) atau kuota bulanan habis.",
    500: "Kesalahan internal server.",
    502: "Gateway WhatsApp upstream gagal merespons.",
  };
  const out: Record<string, Record<string, unknown>> = {};
  for (const code of codes) {
    out[String(code)] = {
      description: map[code] ?? "Error.",
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/ErrorResponse" },
        },
      },
    };
  }
  return out;
}

export const deviceIdProp = str(
  "ID device spesifik. Jika dikosongkan, sistem memilih device terbaru berstatus ready.",
);

export const chatIdProp = str(
  "Nomor telepon Indonesia (mis. `6281234567890` / `081234567890`) atau JID penuh (`...@c.us`, `...@g.us`, `...@lid`).",
  { example: "6281234567890" },
);
