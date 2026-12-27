import { NextResponse } from "next/server";
import type { z } from "zod";

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_root";
    if (!map[key]) map[key] = issue.message;
  }
  return map;
}

export function apiOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function apiError(
  status: number,
  error: string,
  fieldErrors?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    fieldErrors ? { error, fieldErrors } : { error },
    { status },
  );
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: apiError(400, "Payload JSON tidak valid.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    const firstMsg = parsed.error.issues[0]?.message ?? "Data tidak valid.";
    return { ok: false, response: apiError(400, firstMsg, fieldErrors) };
  }
  return { ok: true, data: parsed.data };
}

export function parseSearchParams<T>(
  url: string | URL,
  schema: z.ZodType<T>,
): { ok: true; data: T } | { ok: false; response: NextResponse } {
  const parsedUrl = typeof url === "string" ? new URL(url) : url;
  const obj: Record<string, string> = {};
  parsedUrl.searchParams.forEach((value, key) => {
    obj[key] = value;
  });
  const parsed = schema.safeParse(obj);
  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    const firstMsg = parsed.error.issues[0]?.message ?? "Parameter kueri tidak valid.";
    return { ok: false, response: apiError(400, firstMsg, fieldErrors) };
  }
  return { ok: true, data: parsed.data };
}
