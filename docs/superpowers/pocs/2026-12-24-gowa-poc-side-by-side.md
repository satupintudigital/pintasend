# PoC Side-by-Size: GOWA + OpenWA pada VPS aizen

**Tanggal:** 2026-12-24  
**Status:** ✅ Berhasil di-deploy ke production  
**Versi Deploy:** `0c5e51cc-6992-4b4e-a0c7-619f27b07cb1`

## Ringkasan

PoC berhasil menunjukkan bahwa PintaSend dapat berjalan dengan dua backend WhatsApp (OpenWA dan GOWA) secara side-by-side di VPS aizen. OpenWA tetap berjalan seperti biasa pada port 2785, sementara GOWA ditambahkan pada port 2786 dengan tunnel Cloudflare terpisah.

## Arsitektur

```
PintaSend (Next.js + OpenNext Workers)
    ↓
Gateway Router (src/lib/gateway/router.ts)
    ↓
    ├─→ OpenWA Backend (port 2785, existing, unchanged)
    │      ↓
    │   OpenwaGatewayService
    │      ↓
    │   HTTP ke http://localhost:2785 (X-API-Key)
    │
    └─→ GOWA Backend (port 2786, new)
           ↓
        GowaGatewayService
           ↓
        HTTPS ke https://follow-logistics-normal-announce.trycloudflare.com (Basic Auth)
```

## Konfigurasi

### VPS aizen (38.46.205.19)

| Komponen | Port | Status | Tunnel |
|----------|------|--------|--------|
| OpenWA | 2785 | ✅ Running (existing) | Cloudflare (existing) |
| GOWA | 2786 | ✅ Running (new) | `https://follow-logistics-normal-announce.trycloudflare.com` |

### Perintah Docker GOWA

```bash
docker run -d \
  --name gowa-api \
  --restart unless-stopped \
  -p 2786:8000 \
  -v /opt/gowa/data:/app/data \
  -e APP_PORT=8000 \
  -e APP_BASE_PATH= \
  -e APP_BASIC_AUTH_USER=gowa_admin \
  -e APP_BASIC_AUTH_PASS=DOsHOZHrjqFUaBymvYhSKtEJg/+6iVZK \
  -e DB_URI=file:/app/data/database.db \
  -e MEDIA_DIR=/app/data/media \
  ghcr.io/aldinokemal/go-whatsapp-web-multidevice:latest
```

### Wrangler Secrets (PintaSend Worker)

| Secret | Value |
|--------|-------|
| `GOWA_BASE_URL` | `https://follow-logistics-normal-announce.trycloudflare.com` |
| `GOWA_BASIC_AUTH_USER` | `gowa_admin` |
| `GOWA_BASIC_AUTH_PASS` | `DOsHOZHrjqFUaBymvYhSKtEJg/+6iVZK` |

## Implementasi

### 1. Shared Contract

`src/lib/gateway/contract.ts` mendefinisikan interface `GatewayService` yang harus diimplementasikan oleh kedua backend.

### 2. OpenWA Backend

- **Lokasi:** `src/lib/gateway/openwa/`
- **Status:** ✅ Tidak diubah — kode existing tetap dipakai
- **Auth:** `X-API-Key` header
- **Path:** `/api/sessions/:sessionId/...`
- **Webhook:** `x-openwa-signature` (HMAC-SHA256)

### 3. GOWA Backend

- **Lokasi:** `src/lib/gateway/gowa/`
- **Status:** ✅ Baru
- **Auth:** HTTP Basic Auth (`Authorization: Basic base64(user:pass)`)
- **Path:** `/devices/:device_id/...` dengan `X-Device-Id` header
- **Webhook:** `X-Hub-Signature-256` atau `X-Webhook-Signature-256` + `X-Webhook-Timestamp`
- **Envelope:** `{code, message, results}` (unwrap dari `results`)

### 4. Router

`src/lib/gateway/router.ts`:
```typescript
export function getGatewayService(backend: "openwa" | "gowa"): GatewayService {
  if (backend === "gowa") return gowaService;
  return openwaService; // default
}
```

### 5. Skema Database

`prisma/schema.prisma` — kolom baru pada model `Device`:
```prisma
model Device {
  // ... existing fields ...
  backend String @default("openwa") // "openwa" | "gowa"
}
```

Migration: `prisma/migrations/2026-12-24-add-device-backend.sql`

### 6. Device Creation

`src/lib/devices.ts` — `createDeviceAndStart` menerima parameter `backend`:
```typescript
export async function createDeviceAndStart(
  label: string,
  tenantId: string,
  backend: "openwa" | "gowa" = "openwa",
): Promise<{ id: string; sessionId: string; status: string }>
```

- `backend="openwa"`: alur existing, seed template, register webhook OpenWA
- `backend="gowa"`: alur baru, webhook di-set per device (tidak ada register endpoint terpisah)

### 7. Webhook Ingest

`src/app/api/webhooks/gateway/route.ts` — dual signature verification:
- Lookup device by `sessionId` → dapatkan `backend`
- Jika `openwa`: verifikasi `x-openwa-signature`, parse envelope OpenWA
- Jika `gowa`: verifikasi `X-Hub-Signature-256`/`X-Webhook-Signature-256`, parse envelope GOWA
- Map event keduanya ke taksonomi PintaSend yang sama

## Hasil Test

| Test File | Hasil | Catatan |
|-----------|-------|---------|
| `src/lib/gateway/openwa/service.test.ts` | ✅ 10/10 passed | Contract compliance |
| `src/lib/gateway/gowa/service.test.ts` | ✅ 10/10 passed | Contract compliance |
| `src/lib/gateway/router.test.ts` | ✅ 4/4 passed | Backend routing |
| `src/lib/devices.test.ts` | ✅ 24/24 passed | Backend-aware creation |
| `src/lib/devices.seed.test.ts` | ✅ 5/5 passed | Template seeding (OpenWA only) |
| Full test suite | 12 failed, 1540 passed | **Semua failure pre-existing** (diverifikasi via git stash) |

## Pre-existing Failures (tidak terkait PoC ini)

1. `src/app/api/inbox/inbox-routes.test.ts` — 6 failed
2. `src/app/api/webhooks/gateway/route.test.ts` — 5 failed (3 restriction + 2 assign/CTWA)
3. `src/app/api/inbox/canned-responses/generate/route.test.ts` — 1 failed (gemini 502)

## GOWA Gaps yang Di-handle

| Fitur GOWA | Status | Implementasi |
|------------|--------|--------------|
| Template server-side | ⚠️ Render di PintaSend | Kirim sebagai pesan biasa/interactive |
| Katalog/produk | ❌ Drop | Tidak ada endpoint catalog di GOWA |
| Album outbound | ⚠️ Kirim terpisah | Kirim beberapa media terpisah |
| Status story list/hapus | ❌ Drop | Hanya kirim ke `status@broadcast` |
| Clear chat riwayat | ❌ Drop | Tidak didukung |
| Presence snapshot | ❌ Drop | Tidak didukung |
| Config sesi | ⚠️ Env global | Proxy per-device |

## Rollback Plan

Jika PoC ini bermasalah:

1. **Hentikan container GOWA:**
   ```bash
   ssh root@38.46.205.19 "docker stop gowa-api && docker rm gowa-api"
   ```

2. **Hapus tunnel:**
   ```bash
   # Di VPS aizen, hentikan cloudflared untuk GOWA
   pkill -f "cloudflared tunnel --url http://localhost:2786"
   ```

3. **Hapus wrangler secrets:**
   ```bash
   npx wrangler secret delete GOWA_BASE_URL
   npx wrangler secret delete GOWA_BASIC_AUTH_USER
   npx wrangler secret delete GOWA_BASIC_AUTH_PASS
   ```

4. **Rollback database migration (opsional):**
   ```sql
   ALTER TABLE "Device" DROP COLUMN "backend";
   ```

5. **Revert commit:**
   ```bash
   git revert 862178c 957a331 242d62d
   ```

6. **Deploy ulang versi lama:**
   ```bash
   npm run build && npx wrangler deploy
   ```

## Next Steps

1. **Monitoring:** Pantau resource usage GOWA di VPS aizen (CPU, RAM, disk)
2. **Testing:** Lakukan end-to-end test dengan device GOWA yang sebenarnya (scan QR, kirim pesan)
3. **Webhook verification:** Pastikan webhook dari GOWA masuk dengan benar ke `/api/webhooks/gateway`
4. **Package routing:** Implementasi logika routing tenant → backend berdasarkan paket produk (Espresso/Latte → OpenWA, Mocha/Enterprise → GOWA)
5. **Documentation:** Update `AGENTS.md` dengan informasi `Device.backend` dan arsitektur multi-backend

## Referensi

- Spec: `docs/superpowers/specs/2026-12-24-multi-backend-gateway-design.md`
- Plan: `docs/superpowers/plans/2026-12-24-multi-backend-gateway-plan.md`
- Analisa: `docs/gowa-vs-openwa-analysis.md`