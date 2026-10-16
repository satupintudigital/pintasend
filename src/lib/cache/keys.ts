// Canonical cache-key namespace. Kunci harus deterministik per entity + bentuk
// lookup agar invalidation (writeThrough) dan read (readCached) selalu cocok.
// Catatan: argumen builder di bawah TIDAK boleh mengandung `:` — `:` dipakai
// sebagai delimiter format kunci, jadi ID berisi `:` bisa menabrakkan (collide) kunci.
export const cacheKeys = {
  apiKeyByHash: (keyHash: string) => `apikey:hash:${keyHash}`,
  tenantConfig: (tenantId: string) => `tenant:${tenantId}:config`,
  deviceById: (tenantId: string, deviceId: string) => `device:id:${tenantId}:${deviceId}`,
  deviceBySession: (openwaSessionId: string) => `device:session:${openwaSessionId}`,
  deviceList: (tenantId: string) => `devices:${tenantId}:list`,
  msgCount: (tenantId: string, month: string) => `quota:msgcount:${tenantId}:${month}`,
  planAll: () => `plan:all`,
  platformSettings: () => `platform:settings`,
};
