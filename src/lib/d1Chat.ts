import { getOptionalBinding } from "@/lib/cf";

export interface D1ChatStatement {
  bind(...args: unknown[]): {
    all(): Promise<{ results: unknown[]; meta?: { changes?: number } }>;
  };
}

export interface D1ChatDatabaseLike {
  prepare(sql: string): D1ChatStatement;
}

export function d1ChatValue(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === undefined) return null;
  return v;
}

export async function getChatD1(): Promise<D1ChatDatabaseLike | null> {
  return getOptionalBinding<D1ChatDatabaseLike>("PINTSEND_CHAT_DB");
}

export async function queryChatD1<T extends object>(
  sql: string,
  params: unknown[] = [],
  dbOverride?: D1ChatDatabaseLike,
): Promise<T[]> {
  const db = dbOverride ?? (await getChatD1());
  if (!db) throw new Error("Cloudflare binding PINTSEND_CHAT_DB tidak tersedia");
  const stmt = db.prepare(sql).bind(...params.map(d1ChatValue));
  const { results } = await stmt.all();
  return results as T[];
}

export async function queryChatD1One<T extends object>(
  sql: string,
  params: unknown[] = [],
  dbOverride?: D1ChatDatabaseLike,
): Promise<T | undefined> {
  const rows = await queryChatD1<T>(sql, params, dbOverride);
  return rows[0];
}

export async function changesChatD1(
  sql: string,
  params: unknown[] = [],
  dbOverride?: D1ChatDatabaseLike,
): Promise<number> {
  const db = dbOverride ?? (await getChatD1());
  if (!db) throw new Error("Cloudflare binding PINTSEND_CHAT_DB tidak tersedia");
  const stmt = db.prepare(sql).bind(...params.map(d1ChatValue));
  const { meta } = await stmt.all();
  return meta?.changes ?? 0;
}
