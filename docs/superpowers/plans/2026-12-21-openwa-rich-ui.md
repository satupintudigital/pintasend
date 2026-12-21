# P1.4 OpenWA Rich UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tambahkan UI Status/Story (kirim, riwayat, hapus) dan Album multi-media (Inbox + Campaign) di atas API gateway OpenWA yang sudah ada.

**Architecture:** Validasi album dipisah ke helper murni (`src/lib/inbox/album.ts`, `src/lib/campaigns/mediaItems.ts`) agar bisa diuji tanpa DB/gateway. Route rich message memakai helper pertama; campaign memakai helper kedua; worker `campaign-dispatch` memilih `send-album` bila `mediaItemsJson` berisi ≥ 2 item. Status memakai komponen bersama `StatusComposerModal` yang dipakai di halaman Devices dan Inbox, dengan route hapus baru.

**Tech Stack:** Next.js 16 (App Router, route handler), React 19 client components, Prisma (Neon Postgres), Cloudflare Worker (campaign-dispatch), Vitest, Phosphor Icons, motion/react.

## Global Constraints

- Spesifikasi: `docs/superpowers/specs/2026-12-21-openwa-rich-ui-design.md`.
- Bahasa UI dan pesan error: Indonesia, kalimat pendek.
- Tanpa perubahan skema D1.
- Satu migrasi Neon baru: `prisma/migrations/2026-12-21-campaign-media-items.sql`.
- Album hanya untuk kanal `whatsapp_baileys`; 2–10 media `image`/`video`; URL wajib http/https.
- Upload memakai `POST /api/inbox/attachments` (maks 10 MB per file).
- Error gateway 501 (fitur belum didukung) ditampilkan sebagai "Gateway belum mendukung fitur ini." dengan status 501.
- Jangan commit/push kecuali diminta pengguna.
- Cek ringan setelah tiap task: `npx tsc --noEmit` dan `npx vitest run <file test terkait>`.
- Ikuti pola konvensi UI yang ada: kelas Tailwind `border-line`, `bg-surface`, `bg-ink-2`, `text-fg`, `text-fg-muted`, `bg-accent`, `text-accent-ink`.

---

### Task 1: Helper validasi album Inbox

**Files:**
- Create: `src/lib/inbox/album.ts`
- Test: `src/lib/inbox/album.test.ts`

**Interfaces:**
- Produces:
  - `interface AlbumMediaItem { type: "image" | "video"; url: string; mimetype?: string; filename?: string }`
  - `function parseAlbumMedia(raw: unknown): { ok: true; media: AlbumMediaItem[] } | { ok: false; error: string }`
  - Konstanta `ALBUM_MIN_ITEMS = 2`, `ALBUM_MAX_ITEMS = 10`

- [ ] **Step 1: Tulis test yang gagal**

`src/lib/inbox/album.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseAlbumMedia } from "./album";

const img = { type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg", filename: "a.jpg" };
const vid = { type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" };

describe("parseAlbumMedia", () => {
  it("menerima 2 media image/video", () => {
    const res = parseAlbumMedia([img, vid]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.media).toHaveLength(2);
      expect(res.media[0]).toEqual({ type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg", filename: "a.jpg" });
      expect(res.media[1]).toEqual({ type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" });
    }
  });

  it("menolak kurang dari 2 media", () => {
    expect(parseAlbumMedia([img])).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
    expect(parseAlbumMedia([])).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
  });

  it("menolak lebih dari 10 media", () => {
    const many = Array.from({ length: 11 }, () => img);
    expect(parseAlbumMedia(many)).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
  });

  it("menolak bukan array", () => {
    expect(parseAlbumMedia(undefined).ok).toBe(false);
    expect(parseAlbumMedia("x").ok).toBe(false);
  });

  it("menolak type selain image/video dengan nomor item", () => {
    const res = parseAlbumMedia([img, { type: "document", url: "https://example.com/c.pdf" }]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: type harus image atau video." });
  });

  it("menolak url non-http", () => {
    const res = parseAlbumMedia([img, { type: "image", url: "ftp://example.com/a.jpg" }]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: URL wajib http/https." });
  });

  it("menolak item bukan objek", () => {
    const res = parseAlbumMedia([img, null]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: harus objek." });
  });

  it("memangkas spasi url dan field opsional kosong", () => {
    const res = parseAlbumMedia([
      { type: "image", url: "  https://example.com/a.jpg  ", mimetype: " ", filename: "" },
      vid,
    ]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.media[0]).toEqual({ type: "image", url: "https://example.com/a.jpg" });
    }
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run src/lib/inbox/album.test.ts`
Expected: FAIL karena modul `./album` belum ada.

- [ ] **Step 3: Implementasi**

`src/lib/inbox/album.ts`:

```ts
export const ALBUM_MIN_ITEMS = 2;
export const ALBUM_MAX_ITEMS = 10;

export interface AlbumMediaItem {
  type: "image" | "video";
  url: string;
  mimetype?: string;
  filename?: string;
}

export type ParseAlbumResult =
  | { ok: true; media: AlbumMediaItem[] }
  | { ok: false; error: string };

/** Validasi daftar media album WhatsApp (2–10 image/video, URL http/https). */
export function parseAlbumMedia(raw: unknown): ParseAlbumResult {
  if (!Array.isArray(raw) || raw.length < ALBUM_MIN_ITEMS || raw.length > ALBUM_MAX_ITEMS) {
    return { ok: false, error: "Album harus berisi 2–10 media." };
  }
  const media: AlbumMediaItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const n = i + 1;
    const item = raw[i];
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Media ke-${n} tidak valid: harus objek.` };
    }
    const rec = item as Record<string, unknown>;
    if (rec.type !== "image" && rec.type !== "video") {
      return { ok: false, error: `Media ke-${n} tidak valid: type harus image atau video.` };
    }
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, error: `Media ke-${n} tidak valid: URL wajib http/https.` };
    }
    const mimetype =
      typeof rec.mimetype === "string" && rec.mimetype.trim() ? rec.mimetype.trim() : undefined;
    const filename =
      typeof rec.filename === "string" && rec.filename.trim() ? rec.filename.trim() : undefined;
    media.push({
      type: rec.type,
      url,
      ...(mimetype ? { mimetype } : {}),
      ...(filename ? { filename } : {}),
    });
  }
  return { ok: true, media };
}
```

- [ ] **Step 4: Jalankan test dan pastikan lulus**

Run: `npx vitest run src/lib/inbox/album.test.ts`
Expected: PASS semua.

---

### Task 2: Helper validasi media Campaign

**Files:**
- Create: `src/lib/campaigns/mediaItems.ts`
- Test: `src/lib/campaigns/mediaItems.test.ts`
- Consumes: `parseAlbumMedia`, `AlbumMediaItem` dari `src/lib/inbox/album.ts` (Task 1).

**Interfaces:**
- Produces:
  - `type CampaignMediaMode = { mode: "none" } | { mode: "single"; mediaType: string; mediaUrl: string; filename: string | null } | { mode: "album"; items: AlbumMediaItem[] }`
  - `function resolveCampaignMedia(input: { mediaType?: unknown; mediaUrl?: unknown; filename?: unknown; mediaItems?: unknown }): { ok: true; value: CampaignMediaMode } | { ok: false; error: string }`

Aturan:
- `mediaItems !== undefined` → jalur album (prioritas, mengabaikan `mediaType`/`mediaUrl`); validasi via `parseAlbumMedia`.
- Selain itu `mediaType !== undefined || mediaUrl !== undefined` → jalur tunggal dengan pesan validasi yang sama seperti kode lama.
- Selain itu → `{ mode: "none" }`.

- [ ] **Step 1: Tulis test yang gagal**

`src/lib/campaigns/mediaItems.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { resolveCampaignMedia } from "./mediaItems";

const img = { type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg" };
const vid = { type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" };

describe("resolveCampaignMedia", () => {
  it("tanpa media → mode none", () => {
    expect(resolveCampaignMedia({})).toEqual({ ok: true, value: { mode: "none" } });
  });

  it("media tunggal tetap didukung", () => {
    expect(
      resolveCampaignMedia({ mediaType: "image", mediaUrl: "https://example.com/a.jpg", filename: "a.jpg" }),
    ).toEqual({
      ok: true,
      value: { mode: "single", mediaType: "image", mediaUrl: "https://example.com/a.jpg", filename: "a.jpg" },
    });
  });

  it("media tunggal invalid → pesan lama", () => {
    expect(resolveCampaignMedia({ mediaType: "pdf", mediaUrl: "https://example.com/a.pdf" })).toEqual({
      ok: false,
      error: '"mediaType" harus image|video|audio|document',
    });
    expect(resolveCampaignMedia({ mediaType: "image", mediaUrl: "file://a.jpg" })).toEqual({
      ok: false,
      error: '"mediaUrl" wajib URL http(s) yang dapat diakses publik',
    });
  });

  it("album valid → mode album", () => {
    expect(resolveCampaignMedia({ mediaItems: [img, vid] })).toEqual({
      ok: true,
      value: { mode: "album", items: [img, vid] },
    });
  });

  it("album menang atas mediaType/mediaUrl", () => {
    const res = resolveCampaignMedia({
      mediaType: "image",
      mediaUrl: "https://example.com/old.jpg",
      mediaItems: [img, vid],
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.mode).toBe("album");
  });

  it("album invalid → error dari parseAlbumMedia", () => {
    expect(resolveCampaignMedia({ mediaItems: [img] })).toEqual({
      ok: false,
      error: "Album harus berisi 2–10 media.",
    });
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run src/lib/campaigns/mediaItems.test.ts`
Expected: FAIL karena modul belum ada.

- [ ] **Step 3: Implementasi**

`src/lib/campaigns/mediaItems.ts`:

```ts
import { parseAlbumMedia, type AlbumMediaItem } from "@/lib/inbox/album";

export const CAMPAIGN_MEDIA_TYPES = ["image", "video", "audio", "document"] as const;

export type CampaignMediaMode =
  | { mode: "none" }
  | { mode: "single"; mediaType: string; mediaUrl: string; filename: string | null }
  | { mode: "album"; items: AlbumMediaItem[] };

export type ResolveCampaignMediaResult =
  | { ok: true; value: CampaignMediaMode }
  | { ok: false; error: string };

/** Tentukan mode media campaign: album (mediaItems) menang atas media tunggal. */
export function resolveCampaignMedia(input: {
  mediaType?: unknown;
  mediaUrl?: unknown;
  filename?: unknown;
  mediaItems?: unknown;
}): ResolveCampaignMediaResult {
  if (input.mediaItems !== undefined) {
    const parsed = parseAlbumMedia(input.mediaItems);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, value: { mode: "album", items: parsed.media } };
  }
  if (input.mediaType !== undefined || input.mediaUrl !== undefined) {
    if (!CAMPAIGN_MEDIA_TYPES.includes(input.mediaType as (typeof CAMPAIGN_MEDIA_TYPES)[number])) {
      return { ok: false, error: '"mediaType" harus image|video|audio|document' };
    }
    const mediaUrl = typeof input.mediaUrl === "string" ? input.mediaUrl.trim() : "";
    if (!/^https?:\/\//i.test(mediaUrl)) {
      return { ok: false, error: '"mediaUrl" wajib URL http(s) yang dapat diakses publik' };
    }
    const filename =
      typeof input.filename === "string" && input.filename.trim()
        ? input.filename.trim().slice(0, 200)
        : null;
    return {
      ok: true,
      value: { mode: "single", mediaType: input.mediaType as string, mediaUrl, filename },
    };
  }
  return { ok: true, value: { mode: "none" } };
}
```

- [ ] **Step 4: Jalankan test dan pastikan lulus**

Run: `npx vitest run src/lib/campaigns/mediaItems.test.ts src/lib/campaigns.test.ts`
Expected: PASS.

---

### Task 3: Skema Neon + lib campaign + API campaign

**Files:**
- Create: `prisma/migrations/2026-12-21-campaign-media-items.sql`
- Modify: `prisma/schema.prisma` (model `Campaign`, sekitar baris 590–595)
- Modify: `src/lib/campaigns.ts` (`CreateCampaignInput` baris 92–103, `createCampaign` baris 123–170, `CampaignDetail` baris 424–440)
- Modify: `src/app/api/campaigns/route.ts` (POST, baris 40–55)
- Consumes: `resolveCampaignMedia` dari Task 2.

- [ ] **Step 1: Tulis migrasi**

`prisma/migrations/2026-12-21-campaign-media-items.sql`:

```sql
-- P1.4: Album multi-media untuk Campaign (2–10 item image/video).
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "mediaItemsJson" JSONB;
```

Catatan: jalankan migrasi ini ke Neon hanya bila diminta / sesuai proses deploy proyek. Jangan menjalankan perintah yang mengubah database produksi tanpa izin pengguna.

- [ ] **Step 2: Update `prisma/schema.prisma`**

Di model `Campaign`, setelah baris `filename        String?`, tambahkan:

```prisma
  mediaItemsJson  Json? // P1.4: daftar album [{type,url,mimetype,filename}] (2–10 image/video)
```

- [ ] **Step 3: Update `src/lib/campaigns.ts`**

Tambah import di atas file (gabung dengan import yang ada):

```ts
import { resolveCampaignMedia } from "./campaigns/mediaItems";
```

Di `CreateCampaignInput`, setelah `filename?: string;` tambahkan:

```ts
  mediaItems?: unknown;
```

Ganti blok validasi media di `createCampaign` (dari `let mediaType: CampaignMediaType | null = null;` sampai sebelum `const minDelaySec = ...`) menjadi:

```ts
  const resolvedMedia = resolveCampaignMedia({
    mediaType: input.mediaType,
    mediaUrl: input.mediaUrl,
    filename: input.filename,
    mediaItems: input.mediaItems,
  });
  if (!resolvedMedia.ok) return { ok: false, status: 400, error: resolvedMedia.error };

  let mediaType: CampaignMediaType | null = null;
  let mediaUrl: string | null = null;
  let filename: string | null = null;
  let mediaItemsJson: string | null = null;
  if (resolvedMedia.value.mode === "single") {
    mediaType = resolvedMedia.value.mediaType as CampaignMediaType;
    mediaUrl = resolvedMedia.value.mediaUrl;
    filename = resolvedMedia.value.filename;
  } else if (resolvedMedia.value.mode === "album") {
    mediaItemsJson = JSON.stringify(resolvedMedia.value.items);
  }
```

Ganti INSERT:

```ts
  await query(
    `INSERT INTO "Campaign" (id, "tenantId", "deviceId", name, status, "messageBody",
       "mediaType", "mediaUrl", "filename", "mediaItemsJson", "audienceTag", "minDelaySec", "maxDelaySec", "scheduledAt")
     VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13)`,
    [id, ctx.tenantId, deviceId, name, body, mediaType, mediaUrl, filename, mediaItemsJson,
     input.audienceTag?.trim() || null, minDelaySec, maxDelaySec, scheduledAt],
  );
```

Di `CampaignDetail`, setelah `mediaUrl: string | null;` tambahkan:

```ts
  mediaItemsJson: unknown;
```

Di `getCampaignDetail`, tambahkan `"mediaItemsJson"` ke SELECT:

```ts
  const campaign = await queryOne<Omit<CampaignDetail, "recipients">>(
    `SELECT id, name, status, "deviceLabel", "totalRecipients", "sentCount", "failedCount",
            "skippedCount", "scheduledAt", "createdAt", "messageBody", "mediaType", "mediaUrl",
            "mediaItemsJson", "startedAt", "completedAt", "failReason"
     FROM "Campaign" WHERE id = $1 AND "tenantId" = $2`,
    [id, tenantId],
  );
```

- [ ] **Step 4: Update `src/app/api/campaigns/route.ts` POST**

Di objek input `createCampaign`, setelah spread `...(typeof body.filename === "string" ? { filename: body.filename } : {}),` tambahkan:

```ts
        ...(body.mediaItems !== undefined ? { mediaItems: body.mediaItems } : {}),
```

- [ ] **Step 5: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 4: Worker `campaign-dispatch` kirim album

**Files:**
- Modify: `workers/campaign-dispatch/worker.js` (SELECT baris ~225; blok kirim baris ~397–410)

- [ ] **Step 1: Tambah kolom ke SELECT campaign**

Di query claim campaign (baris ~225), tambahkan `"mediaItemsJson"`:

```js
      `SELECT id, "tenantId", "deviceId", name, status, "messageBody", "mediaType", "mediaUrl",
              filename, "mediaItemsJson", "minDelaySec", "maxDelaySec", "totalRecipients"
       FROM "Campaign"
```

- [ ] **Step 2: Ganti blok kirim per penerima**

Ganti blok `try { let sendResult; if (campaign.mediaType && campaign.mediaUrl) { ... } else { ... } }` di dalam loop penerima menjadi:

```js
      try {
        let sendResult;
        const rawAlbum = campaign.mediaItemsJson;
        const parsedAlbum =
          typeof rawAlbum === "string"
            ? (() => { try { return JSON.parse(rawAlbum); } catch { return null; } })()
            : rawAlbum;
        const albumItems = Array.isArray(parsedAlbum) ? parsedAlbum : [];
        if (albumItems.length >= 2) {
          const albumCaption = caption
            ? applyFootnote ? withFootnote(caption, footnote(env)) : caption
            : "";
          sendResult = await gatewaySend(env, device.sessionId, "send-album", {
            chatId: recipient.chatId,
            media: albumItems.map((m) => ({
              type: m.type,
              url: m.url,
              ...(m.mimetype ? { mimetype: m.mimetype } : {}),
              ...(m.filename ? { filename: m.filename } : {}),
            })),
            ...(albumCaption ? { caption: albumCaption } : {}),
          });
        } else if (campaign.mediaType && campaign.mediaUrl) {
          const mediaPath = `send-${campaign.mediaType}`;
          sendResult = await gatewaySend(env, device.sessionId, mediaPath, {
            chatId: recipient.chatId,
            url: campaign.mediaUrl,
            ...(campaign.filename ? { filename: campaign.filename } : {}),
            ...(caption ? { caption: applyFootnote ? withFootnote(caption, footnote(env)) : caption } : {}),
          });
        } else {
          const text = applyFootnote ? withFootnote(caption, footnote(env)) : caption;
          sendResult = await gatewaySend(env, device.sessionId, "send-text", {
            chatId: recipient.chatId,
            text,
          });
        }
```

- [ ] **Step 3: Cek sintaks**

Run: `node --check workers/campaign-dispatch/worker.js`
Expected: tidak ada error.

---

### Task 5: Kind `album` di route rich message Inbox

**Files:**
- Modify: `src/app/api/inbox/conversations/[id]/messages/rich/route.ts`
- Consumes: `parseAlbumMedia` dari Task 1.

- [ ] **Step 1: Tambah import**

```ts
import { parseAlbumMedia } from "@/lib/inbox/album";
```

- [ ] **Step 2: Tambah cabang `album`**

Setelah cabang `else if (body.kind === "contact") { ... }` dan sebelum `else if (body.kind === "poll")`, tambahkan:

```ts
    } else if (body.kind === "album") {
      const parsed = parseAlbumMedia(body.media);
      if (!parsed.ok) {
        return Response.json({ error: parsed.error }, { status: 400 });
      }
      const caption = typeof body.caption === "string" ? body.caption.trim() : "";
      const res = await gateway.sendAlbum(sessionId, chatId, {
        media: parsed.media.map((m) => ({
          type: m.type,
          url: m.url,
          ...(m.mimetype ? { mimetype: m.mimetype } : {}),
        })),
        ...(caption ? { caption } : {}),
      });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "image";
      logBody = caption || `🖼️ Album (${parsed.media.length} media)`;
```

- [ ] **Step 3: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 6: Route Status/Story — hapus + perbaikan POST

**Files:**
- Create: `src/app/api/devices/[id]/status-story/[statusId]/route.ts`
- Modify: `src/app/api/devices/[id]/status-story/route.ts`

- [ ] **Step 1: Buat route DELETE**

`src/app/api/devices/[id]/status-story/[statusId]/route.ts`:

```ts
import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryOne } from "@/lib/db";
import { gateway, GatewayError } from "@/lib/gateway";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; statusId: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id, statusId } = await context.params;

  const device = await queryOne<{ sessionId: string }>(
    'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, principal.tenantId],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });
  const sid = typeof statusId === "string" ? statusId.trim() : "";
  if (!sid) return Response.json({ error: "ID status wajib diisi" }, { status: 400 });

  try {
    const res = await gateway.deleteStatus(device.sessionId, sid);
    return Response.json({ ok: true, data: res });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal menghapus status WhatsApp" }, { status: 500 });
  }
}
```

- [ ] **Step 2: Update route `status-story` POST**

Di tipe body, setelah `backgroundColor?: unknown;` tambahkan:

```ts
    font?: unknown;
```

Di cabang teks, tambahkan `font` bila angka:

```ts
    const res = await gateway.sendStatusText(device.sessionId, {
      text,
      ...(typeof body.backgroundColor === "string" ? { backgroundColor: body.backgroundColor } : {}),
      ...(typeof body.font === "number" && Number.isFinite(body.font) ? { font: body.font } : {}),
    });
```

Di blok `catch` POST, ganti menjadi:

```ts
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal mengirim status WhatsApp" }, { status: 500 });
  }
```

Di blok `catch` GET, ganti menjadi:

```ts
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal memuat status WhatsApp" }, { status: 500 });
  }
```

- [ ] **Step 3: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 7: Komponen `StatusComposerModal`

**Files:**
- Create: `src/components/status/StatusComposerModal.tsx`

**Interfaces:**
- Produces (dipakai Task 8):

```ts
export interface StatusDeviceOption {
  id: string;
  label: string;
}

export interface StatusComposerModalProps {
  open: boolean;
  onClose: () => void;
  /** Kunci device (halaman Devices). Kosong = pilih dari `devices`. */
  deviceId?: string;
  deviceLabel?: string;
  /** Daftar device siap pakai (halaman Inbox). */
  devices?: StatusDeviceOption[];
}
```

- [ ] **Step 1: Tulis komponen**

`src/components/status/StatusComposerModal.tsx`:

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CaretRight,
  Image as ImageIcon,
  SpinnerGap,
  Trash,
  VideoCamera,
  X,
} from "@phosphor-icons/react";
import { motion } from "motion/react";

export interface StatusDeviceOption {
  id: string;
  label: string;
}

export interface StatusComposerModalProps {
  open: boolean;
  onClose: () => void;
  deviceId?: string;
  deviceLabel?: string;
  devices?: StatusDeviceOption[];
}

type StatusTab = "text" | "image" | "video" | "history";

interface StatusUpload {
  url: string;
  filename: string;
  mimetype: string;
  size: number;
}

interface StatusHistoryItem {
  id: string;
  type: string;
  preview: string;
  timeLabel: string;
}

const BG_COLORS = ["#1f2937", "#0e7490", "#166534", "#9d174d", "#7c2d12", "#4c1d95"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function toHistoryItem(raw: unknown): StatusHistoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : typeof r.statusId === "string" ? r.statusId : "";
  if (!id) return null;
  const type = typeof r.type === "string" ? r.type : "text";
  const text =
    typeof r.text === "string" && r.text.trim()
      ? r.text.trim()
      : typeof r.caption === "string" && r.caption.trim()
        ? r.caption.trim()
        : typeof r.body === "string"
          ? r.body.trim()
          : `(${type})`;
  const tsRaw = r.timestamp ?? r.createdAt ?? r.time;
  let timeLabel = "";
  if (typeof tsRaw === "number") {
    const ms = tsRaw < 1e12 ? tsRaw * 1000 : tsRaw;
    timeLabel = new Date(ms).toLocaleString("id-ID");
  } else if (typeof tsRaw === "string" && tsRaw) {
    const d = new Date(tsRaw);
    if (!Number.isNaN(d.getTime())) timeLabel = d.toLocaleString("id-ID");
  }
  return { id, type, preview: text.slice(0, 120), timeLabel };
}

export function StatusComposerModal({
  open,
  onClose,
  deviceId,
  deviceLabel,
  devices = [],
}: StatusComposerModalProps) {
  const [tab, setTab] = useState<StatusTab>("text");
  const [selectedDeviceId, setSelectedDeviceId] = useState(deviceId ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");

  // Konten
  const [text, setText] = useState("");
  const [bgColor, setBgColor] = useState(BG_COLORS[0]);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [media, setMedia] = useState<StatusUpload | null>(null);

  // Riwayat
  const [history, setHistory] = useState<StatusHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeDeviceId = deviceId ?? selectedDeviceId;
  const locked = Boolean(deviceId);

  const loadHistory = useCallback(async (devId: string) => {
    if (!devId) return;
    setLoadingHistory(true);
    setErr("");
    try {
      const res = await fetch(`/api/devices/${devId}/status-story`);
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: unknown; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal memuat riwayat status");
      const list = Array.isArray(json.data) ? json.data : [];
      setHistory(list.map(toHistoryItem).filter((x): x is StatusHistoryItem => x !== null));
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal memuat riwayat status");
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (open && tab === "history" && activeDeviceId) {
      void loadHistory(activeDeviceId);
    }
  }, [open, tab, activeDeviceId, loadHistory]);

  if (!open) return null;

  function switchTab(next: StatusTab) {
    setTab(next);
    setErr("");
    setNotice("");
    setConfirmId(null);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>, expected: "image" | "video") {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErr("");
    setNotice("");
    if (file.size > MAX_FILE_BYTES) {
      setErr("Ukuran file maksimal 10 MB");
      return;
    }
    if (!file.type.startsWith(`${expected}/`)) {
      setErr(expected === "image" ? "File harus berupa gambar" : "File harus berupa video");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: StatusUpload & { type?: string };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah file");
      if (json.data.type && json.data.type !== expected) {
        throw new Error(expected === "image" ? "File harus berupa gambar" : "File harus berupa video");
      }
      setMedia(json.data);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengunggah file");
    } finally {
      setUploading(false);
    }
  }

  async function submitStatus(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uploading) return;
    if (!activeDeviceId) {
      setErr("Pilih device terlebih dahulu.");
      return;
    }
    let payload: Record<string, unknown>;
    if (tab === "text") {
      if (!text.trim()) {
        setErr("Teks status wajib diisi");
        return;
      }
      payload = { type: "text", text: text.trim(), backgroundColor: bgColor };
    } else {
      if (!media) {
        setErr(tab === "image" ? "Unggah gambar terlebih dahulu" : "Unggah video terlebih dahulu");
        return;
      }
      payload = {
        type: tab,
        url: media.url,
        ...(caption.trim() ? { caption: caption.trim() } : {}),
      };
    }
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      const res = await fetch(`/api/devices/${activeDeviceId}/status-story`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim status");
      setNotice("Status terkirim.");
      setText("");
      setCaption("");
      setMedia(null);
      if (tab === "history") void loadHistory(activeDeviceId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengirim status");
    } finally {
      setBusy(false);
    }
  }

  async function deleteStatus(statusId: string) {
    if (!activeDeviceId || deletingId) return;
    setDeletingId(statusId);
    setErr("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/devices/${activeDeviceId}/status-story/${encodeURIComponent(statusId)}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menghapus status");
      setHistory((prev) => prev.filter((h) => h.id !== statusId));
      setConfirmId(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal menghapus status");
    } finally {
      setDeletingId(null);
    }
  }

  const tabBtn = (value: StatusTab, label: string) => (
    <button
      type="button"
      onClick={() => switchTab(value)}
      className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
        tab === value ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
      }`}
    >
      {label}
    </button>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-fg">Status WhatsApp</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mb-4">
          {locked ? (
            <p className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted">
              Device: <span className="font-semibold text-fg">{deviceLabel ?? activeDeviceId}</span>
            </p>
          ) : (
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
            >
              <option value="">-- Pilih device --</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          )}
          {!locked && devices.length === 0 && (
            <p className="mt-2 text-xs text-amber-500">Belum ada device siap.</p>
          )}
        </div>

        <div className="mb-4 grid grid-cols-4 gap-1.5 rounded-xl border border-line bg-ink-2 p-1">
          {tabBtn("text", "Teks")}
          {tabBtn("image", "Gambar")}
          {tabBtn("video", "Video")}
          {tabBtn("history", "Riwayat")}
        </div>

        {err && (
          <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {err}
          </p>
        )}
        {notice && !err && (
          <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {notice}
          </p>
        )}

        {tab === "history" ? (
          <div className="space-y-2">
            {loadingHistory ? (
              <p className="flex items-center gap-2 py-4 text-xs text-fg-muted">
                <SpinnerGap size={14} className="animate-spin" /> Memuat riwayat…
              </p>
            ) : history.length === 0 ? (
              <p className="py-4 text-center text-xs text-fg-faint">Belum ada status.</p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {history.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 rounded-xl border border-line bg-ink-2 p-2.5"
                  >
                    <span className="mt-0.5 text-fg-muted">
                      {item.type === "image" ? (
                        <ImageIcon size={15} />
                      ) : item.type === "video" ? (
                        <VideoCamera size={15} />
                      ) : (
                        <CaretRight size={15} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-fg">{item.preview}</p>
                      <p className="font-mono text-[10px] text-fg-faint">
                        {item.type}
                        {item.timeLabel ? ` · ${item.timeLabel}` : ""}
                      </p>
                    </div>
                    {confirmId === item.id ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void deleteStatus(item.id)}
                          className="rounded-lg bg-rose-500 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-50"
                        >
                          {deletingId === item.id ? "…" : "Yakin hapus?"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmId(null)}
                          className="rounded-lg border border-line px-2 py-1 text-[10px] text-fg-muted"
                        >
                          Batal
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        title="Hapus status"
                        aria-label="Hapus status"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface hover:text-rose-500"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void submitStatus(e)} className="space-y-3">
            {tab === "text" && (
              <>
                <textarea
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Tulis status…"
                  className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <div>
                  <p className="mb-1.5 text-xs font-medium text-fg-muted">Warna latar</p>
                  <div className="flex flex-wrap gap-2">
                    {BG_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setBgColor(c)}
                        aria-label={`Warna ${c}`}
                        className={`h-7 w-7 rounded-full border-2 ${
                          bgColor === c ? "border-accent" : "border-transparent"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === "image" && (
              <>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleUpload(e, "image")}
                  disabled={uploading}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg"
                />
                {media && (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2">
                    <img
                      src={media.url}
                      alt={media.filename}
                      className="h-10 w-10 rounded-lg object-cover"
                    />
                    <p className="min-w-0 flex-1 truncate text-xs text-fg">{media.filename}</p>
                    <button
                      type="button"
                      onClick={() => setMedia(null)}
                      aria-label="Hapus gambar"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Caption (opsional)"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </>
            )}

            {tab === "video" && (
              <>
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => void handleUpload(e, "video")}
                  disabled={uploading}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg"
                />
                {media && (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface text-fg-muted">
                      <VideoCamera size={18} />
                    </span>
                    <p className="min-w-0 flex-1 truncate text-xs text-fg">{media.filename}</p>
                    <button
                      type="button"
                      onClick={() => setMedia(null)}
                      aria-label="Hapus video"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Caption (opsional)"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-line px-4 py-2 text-xs font-semibold text-fg-muted hover:text-fg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy || uploading || !activeDeviceId}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                {(busy || uploading) && <SpinnerGap size={13} className="animate-spin" />}
                Kirim Status
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </motion.div>
  );
}
```

- [ ] **Step 2: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 8: Titik masuk Status di Devices dan Inbox

**Files:**
- Modify: `src/app/(app)/devices/page.tsx` (imports baris 4–20, state ~baris 137, aksi device ~baris 505–514, render modal ~baris 685)
- Modify: `src/components/inbox/ChatThread.tsx` (imports, state ~baris 305, toolbar ~baris 1560–1590, render modal ~baris 1755–1774)

- [ ] **Step 1: Devices page — import dan state**

Di import phosphor, tambahkan `Broadcast`:

```ts
  Broadcast,
```

Tambahkan import:

```ts
import { StatusComposerModal } from "@/components/status/StatusComposerModal";
```

Setelah state `quickSendDevice`, tambahkan:

```ts
  const [statusDevice, setStatusDevice] = useState<Device | null>(null);
```

- [ ] **Step 2: Devices page — tombol Status di kartu device**

Di blok `isReady ? (<> ... </>)` aksi device (tepat setelah tombol "Kirim Uji Coba"), tambahkan:

```tsx
                      <button
                        onClick={() => setStatusDevice(d)}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-line bg-surface-2 px-2 text-xs font-medium text-fg hover:border-accent hover:text-accent-bright transition-colors"
                        title="Kirim Status WhatsApp"
                      >
                        <Broadcast size={12} />
                        Status
                      </button>
```

- [ ] **Step 3: Devices page — render modal**

Setelah blok `quickSendOpen && quickSendDevice`, tambahkan:

```tsx
      <StatusComposerModal
        open={statusDevice !== null}
        deviceId={statusDevice?.id}
        deviceLabel={statusDevice?.label}
        onClose={() => setStatusDevice(null)}
      />
```

- [ ] **Step 4: ChatThread — import, state, helper**

Di import phosphor ChatThread, tambahkan `Broadcast`. Tambahkan import:

```ts
import { StatusComposerModal } from "@/components/status/StatusComposerModal";
```

Setelah state `richModalOpen`, tambahkan:

```ts
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusDevices, setStatusDevices] = useState<Array<{ id: string; label: string }>>([]);
  const [statusDevicesLoading, setStatusDevicesLoading] = useState(false);
```

Setelah fungsi `handleFileSelect` (atau di dekat helper lain), tambahkan:

```ts
  async function openStatusModal() {
    setStatusModalOpen(true);
    if (statusDevices.length > 0 || statusDevicesLoading) return;
    setStatusDevicesLoading(true);
    try {
      const res = await fetch("/api/devices");
      const json = (await res.json().catch(() => ({}))) as {
        devices?: Array<{ id: string; label: string; status?: string }>;
      };
      const list = Array.isArray(json.devices) ? json.devices : [];
      setStatusDevices(
        list
          .filter((d) => d.status === "ready")
          .map((d) => ({ id: d.id, label: d.label })),
      );
    } catch {
      // biarkan daftar kosong; modal menampilkan "Belum ada device siap."
    } finally {
      setStatusDevicesLoading(false);
    }
  }
```

- [ ] **Step 5: ChatThread — tombol Status di toolbar composer**

Setelah blok tombol `+ Rich WA` (`{conversation.channelType === "whatsapp_baileys" && ...}`), tambahkan:

```tsx
            <button
              type="button"
              onClick={() => void openStatusModal()}
              title="Kirim Status WhatsApp"
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
            >
              <Broadcast size={13} />
              Status
            </button>
```

- [ ] **Step 6: ChatThread — render modal**

Di dalam `<section>` setelah `<AnimatePresence>` milik `RichMessageModal` (sebelum `</section>`), tambahkan:

```tsx
      <AnimatePresence>
        {statusModalOpen && (
          <StatusComposerModal
            open={statusModalOpen}
            devices={statusDevices}
            onClose={() => setStatusModalOpen(false)}
          />
        )}
      </AnimatePresence>
```

- [ ] **Step 7: Cek tipe dan lint file terkait**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 9: Tab Album di `RichMessageModal`

**Files:**
- Modify: `src/components/inbox/RichMessageModal.tsx`

- [ ] **Step 1: Perluas tab dan tambah state album**

Ganti definisi tab:

```ts
type RichTab = "poll" | "location" | "contact" | "album";

interface AlbumUploadItem {
  url: string;
  type: string;
  filename: string;
  mimetype: string;
  size: number;
}
```

Di import phosphor, tambahkan `Images` dan `Trash` (gabung dengan import yang ada):

```ts
import { ChartBar, Images, MapPin, SpinnerGap, Trash, UserPlus, X } from "@phosphor-icons/react";
```

Di dalam komponen, setelah state contact, tambahkan:

```ts
  // Album state
  const [albumItems, setAlbumItems] = useState<AlbumUploadItem[]>([]);
  const [albumCaption, setAlbumCaption] = useState("");
  const [albumUploading, setAlbumUploading] = useState(false);
```

- [ ] **Step 2: Tambah handler upload album**

Sebelum `submitRich`, tambahkan:

```ts
  async function handleAlbumFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setErr("");
    const remaining = 10 - albumItems.length;
    if (remaining <= 0) {
      setErr("Maksimal 10 file dalam album.");
      return;
    }
    const accepted = files.slice(0, remaining);
    let warning = files.length > remaining ? "Maksimal 10 file dalam album. File berlebih diabaikan." : "";
    setAlbumUploading(true);
    const uploaded: AlbumUploadItem[] = [];
    for (const file of accepted) {
      if (file.size > 10 * 1024 * 1024) {
        warning = `File ${file.name} lebih dari 10 MB dan dilewati.`;
        continue;
      }
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
        warning = `File ${file.name} bukan gambar/video dan dilewati.`;
        continue;
      }
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: AlbumUploadItem;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah file");
        uploaded.push(json.data);
      } catch (error) {
        warning = error instanceof Error ? error.message : "Gagal mengunggah file";
      }
    }
    if (uploaded.length > 0) {
      setAlbumItems((prev) => [...prev, ...uploaded].slice(0, 10));
    }
    if (warning) setErr(warning);
    setAlbumUploading(false);
  }
```

- [ ] **Step 3: Tambah cabang payload di `submitRich`**

Di dalam `submitRich`, setelah cabang `contact` (`} else { payload = { kind: "contact", ... }; }`), ubah menjadi:

```ts
      } else if (tab === "album") {
        payload = {
          kind: "album",
          caption: albumCaption.trim(),
          media: albumItems.map((m) => ({
            type: m.type,
            url: m.url,
            mimetype: m.mimetype,
            filename: m.filename,
          })),
        };
      } else {
        payload = {
          kind: "contact",
          contactName: contactName.trim(),
          contactNumber: contactNumber.trim(),
        };
      }
```

- [ ] **Step 4: Grid tab jadi 4 kolom + tombol Album**

Ganti `className="mb-4 grid grid-cols-3 gap-1.5 ..."` menjadi `grid-cols-4`, lalu setelah tombol Kontak tambahkan:

```tsx
          <button
            type="button"
            onClick={() => setTab("album")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === "album" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
            }`}
          >
            <Images size={13} /> Album
          </button>
```

- [ ] **Step 5: Isi form tab Album**

Setelah blok `{tab === "contact" && (...)}` dan sebelum `<div className="flex justify-end gap-2 pt-2">`, tambahkan:

```tsx
          {tab === "album" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  File album (2–10 gambar/video, maks 10 MB per file)
                </label>
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*"
                  disabled={albumUploading || albumItems.length >= 10}
                  onChange={(e) => void handleAlbumFiles(e)}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg disabled:opacity-60"
                />
                {albumUploading && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-muted">
                    <SpinnerGap size={12} className="animate-spin" /> Mengunggah…
                  </p>
                )}
              </div>
              {albumItems.length > 0 && (
                <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                  {albumItems.map((item, idx) => (
                    <li
                      key={`${item.url}-${idx}`}
                      className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-2.5 py-1.5"
                    >
                      <span className="truncate text-xs text-fg">{item.filename}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-fg-faint">
                        {item.type} · {(item.size / 1024).toFixed(0)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() => setAlbumItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Hapus ${item.filename}`}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg"
                      >
                        <Trash size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Caption album (opsional)
                </label>
                <textarea
                  rows={2}
                  value={albumCaption}
                  onChange={(e) => setAlbumCaption(e.target.value)}
                  placeholder="Tulis caption untuk album…"
                  className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </div>
            </>
          )}
```

- [ ] **Step 6: Nonaktifkan tombol kirim bila album belum valid**

Di tombol submit, ganti `disabled={busy}` menjadi:

```tsx
              disabled={busy || (tab === "album" && (albumUploading || albumItems.length < 2))}
```

- [ ] **Step 7: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 10: Multi-lampiran dan album di composer `ChatThread`

**Files:**
- Modify: `src/components/inbox/ChatThread.tsx`

- [ ] **Step 1: Ganti state lampiran tunggal menjadi daftar**

Ganti:

```ts
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
```

menjadi:

```ts
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
```

- [ ] **Step 2: Sesuaikan `sendMessageText`**

Di awal `sendMessageText`, ganti:

```ts
    const text = rawText.trim();
    const att = includeAttachment ? attachment : null;
    if (!conversation || (!text && !att) || sending) return;
```

menjadi:

```ts
    const text = rawText.trim();
    const att = includeAttachment && attachments.length === 1 ? attachments[0] : null;
    if (!conversation || (!text && !att) || sending) return;
```

Di akhir `sendMessageText` setelah berhasil, ganti:

```ts
      if (att) setAttachment(null);
```

menjadi:

```ts
      if (att) setAttachments([]);
```

- [ ] **Step 3: Tambah `sendAlbumMessage`**

Setelah `sendMessageText` (sebelum `handleFileSelect`), tambahkan:

```ts
  async function sendAlbumMessage(rawCaption: string) {
    if (!conversation || attachments.length < 2 || sending) return;
    const caption = rawCaption.trim();
    const replyAllowed = canReplyInConversation(currentUser, conversation);
    if (!replyAllowed || isInternalNote) {
      setError(
        "Album hanya untuk balasan WhatsApp. Kurangi jadi 1 lampiran atau matikan catatan internal.",
      );
      return;
    }
    if (conversation.channelType !== "whatsapp_baileys") {
      setError("Album hanya tersedia untuk kanal WhatsApp.");
      return;
    }
    if (attachments.some((a) => a.type !== "image" && a.type !== "video")) {
      setError("Album hanya mendukung gambar dan video.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/messages/rich`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "album",
          caption,
          media: attachments.map((a) => ({
            type: a.type,
            url: a.url,
            mimetype: a.mimetype,
            filename: a.filename,
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim album");
      setComposerText("");
      setAttachments([]);
      onRefreshList();
      void loadMessages(conversation.id, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim album");
    } finally {
      setSending(false);
    }
  }
```

- [ ] **Step 4: `handleSend` arahkan >1 lampiran ke album**

Ganti:

```ts
  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    await sendMessageText(composerText);
  }
```

menjadi:

```ts
  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (attachments.length > 1) {
      await sendAlbumMessage(composerText);
      return;
    }
    await sendMessageText(composerText);
  }
```

- [ ] **Step 5: `handleFileSelect` menerima banyak file**

Ganti seluruh fungsi `handleFileSelect` menjadi:

```ts
  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    const remaining = 10 - attachments.length;
    if (remaining <= 0) {
      setError("Maksimal 10 lampiran.");
      return;
    }
    const accepted = files.slice(0, remaining);
    let warning = files.length > remaining ? "Maksimal 10 lampiran. File berlebih diabaikan." : "";
    setUploading(true);
    setError("");
    const uploaded: PendingAttachment[] = [];
    for (const file of accepted) {
      if (file.size > 10 * 1024 * 1024) {
        warning = `Ukuran file ${file.name} lebih dari 10 MB`;
        continue;
      }
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: PendingAttachment;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah lampiran");
        uploaded.push(json.data);
      } catch (err) {
        warning = err instanceof Error ? err.message : "Gagal mengunggah lampiran";
      }
    }
    if (uploaded.length > 0) {
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 10));
    }
    if (warning) setError(warning);
    setUploading(false);
  }
```

- [ ] **Step 6: Lightbox pratinjau lampiran tertunda (hanya bila 1 gambar)**

Ganti:

```ts
  const lightboxImages: LightboxImageItem[] = previewPendingAttachment && attachment?.type === "image"
    ? [
        {
          id: "pending-attachment",
          url: attachment.url,
          title: attachment.filename,
          caption: attachment.filename,
          mimetype: attachment.mimetype,
          mediaType: "image",
          channelType: conversation.channelType,
          contactName: contactTitle,
          contactIdentifier: threadSub || conversation.externalThreadId,
        },
      ]
    : messages
```

menjadi:

```ts
  const pendingImage =
    attachments.length === 1 && attachments[0]?.type === "image" ? attachments[0] : null;
  const lightboxImages: LightboxImageItem[] = previewPendingAttachment && pendingImage
    ? [
        {
          id: "pending-attachment",
          url: pendingImage.url,
          title: pendingImage.filename,
          caption: pendingImage.filename,
          mimetype: pendingImage.mimetype,
          mediaType: "image",
          channelType: conversation.channelType,
          contactName: contactTitle,
          contactIdentifier: threadSub || conversation.externalThreadId,
        },
      ]
    : messages
```

- [ ] **Step 7: Input file jadi `multiple`**

Di `<input ref={fileInputRef} type="file" ...>` tambahkan prop:

```tsx
              multiple
```

- [ ] **Step 8: Area pratinjau lampiran menjadi daftar chip**

Ganti seluruh blok `{attachment && ( ... )}` (mulai `{attachment && (` sampai `)}` sebelum `<div className="flex items-end gap-2">`) menjadi:

```tsx
        {attachments.length > 0 && (
          <div className="mb-2 space-y-1.5">
            {attachments.map((att, idx) => (
              <div
                key={`${att.url}-${idx}`}
                className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2"
              >
                {att.type === "image" ? (
                  attachments.length === 1 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewPendingAttachment(true);
                        setLightboxIndex(0);
                      }}
                      title="Pratinjau gambar di Blackbox"
                      className="group relative h-10 w-10 shrink-0 overflow-hidden rounded-lg"
                    >
                      <img src={att.url} alt={att.filename} className="h-full w-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100">
                        <MagnifyingGlassPlus size={14} weight="bold" />
                      </span>
                    </button>
                  ) : (
                    <img
                      src={att.url}
                      alt={att.filename}
                      className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    />
                  )
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface text-fg-muted">
                    <FileIcon size={18} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-fg">{att.filename}</p>
                  <p className="font-mono text-[10px] text-fg-faint">
                    {att.type} · {(att.size / 1024).toFixed(0)} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  title="Hapus lampiran"
                  aria-label="Hapus lampiran"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface hover:text-fg"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {attachments.length > 1 && (
              <p className="text-[10px] text-fg-faint">
                {attachments.length} lampiran akan dikirim sebagai 1 album (gambar/video).
              </p>
            )}
          </div>
        )}
```

- [ ] **Step 9: Sesuaikan enter, tombol kirim, dan placeholder**

Di `onKeyDown` textarea, ganti:

```tsx
                if ((composerText.trim() || attachment) && !sending) {
```

menjadi:

```tsx
                if ((composerText.trim() || attachments.length > 0) && !sending) {
```

Di tombol submit, ganti:

```tsx
            disabled={sending || uploading || (!composerText.trim() && !attachment)}
```

menjadi:

```tsx
            disabled={sending || uploading || (!composerText.trim() && attachments.length === 0)}
```

- [ ] **Step 10: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru. Bila masih ada referensi `attachment` lama, perbaiki ke `attachments`.

---

### Task 11: Mode Album di `CampaignPanel`

**Files:**
- Modify: `src/components/dashboard/CampaignPanel.tsx` (state baris ~100–104, `createCampaign` baris ~155–195, form media baris ~290–315)

- [ ] **Step 1: Tambah tipe dan state**

Di atas `export function CampaignPanel`, tambahkan:

```ts
interface CampaignAlbumItem {
  url: string;
  type: string;
  filename: string;
  mimetype: string;
  size: number;
}
```

Di dalam komponen, setelah state `mediaUrl`, tambahkan:

```ts
  const [mediaMode, setMediaMode] = useState<"none" | "single" | "album">("none");
  const [albumItems, setAlbumItems] = useState<CampaignAlbumItem[]>([]);
  const [albumUploading, setAlbumUploading] = useState(false);
```

- [ ] **Step 2: Tambah handler upload album**

Sebelum `createCampaign`, tambahkan:

```ts
  async function handleAlbumFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setError("");
    const remaining = 10 - albumItems.length;
    if (remaining <= 0) {
      setError("Maksimal 10 file album.");
      return;
    }
    const accepted = files.slice(0, remaining);
    let warning = files.length > remaining ? "Maksimal 10 file album. File berlebih diabaikan." : "";
    setAlbumUploading(true);
    const uploaded: CampaignAlbumItem[] = [];
    for (const file of accepted) {
      if (file.size > 10 * 1024 * 1024) {
        warning = `Ukuran file ${file.name} lebih dari 10 MB`;
        continue;
      }
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
        warning = `File ${file.name} bukan gambar/video`;
        continue;
      }
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: CampaignAlbumItem;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah file");
        uploaded.push(json.data);
      } catch (err) {
        warning = err instanceof Error ? err.message : "Gagal mengunggah file";
      }
    }
    if (uploaded.length > 0) {
      setAlbumItems((prev) => [...prev, ...uploaded].slice(0, 10));
    }
    if (warning) setError(warning);
    setAlbumUploading(false);
  }
```

- [ ] **Step 3: Kirim `mediaItems` di `createCampaign`**

Di body JSON `createCampaign`, ganti:

```ts
          ...(mediaType && mediaUrl ? { mediaType, mediaUrl } : {}),
```

menjadi:

```ts
          ...(mediaMode === "single" && mediaType && mediaUrl ? { mediaType, mediaUrl } : {}),
          ...(mediaMode === "album" && albumItems.length >= 2
            ? {
                mediaItems: albumItems.map((m) => ({
                  type: m.type,
                  url: m.url,
                  mimetype: m.mimetype,
                  filename: m.filename,
                })),
              }
            : {}),
```

Setelah sukses (`setMediaUrl("");`), tambahkan:

```ts
      setMediaMode("none");
      setAlbumItems([]);
```

- [ ] **Step 4: Ganti UI pilihan media**

Ganti blok grid media (`<div className="grid gap-3 sm:grid-cols-[140px_1fr_220px]"> ... </div>` sampai sebelum `<div className="flex justify-end">`) menjadi:

```tsx
            <div className="grid gap-3 sm:grid-cols-[180px_1fr_220px]">
              <select
                className={fieldClass}
                value={mediaMode}
                onChange={(e) => setMediaMode(e.target.value as "none" | "single" | "album")}
              >
                <option value="none">Tanpa media</option>
                <option value="single">Media tunggal (URL)</option>
                <option value="album">Album (2–10 file)</option>
              </select>
              {mediaMode === "single" ? (
                <div className="grid grid-cols-[110px_1fr] gap-2">
                  <select className={fieldClass} value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
                    <option value="">Tipe</option>
                    <option value="image">Gambar</option>
                    <option value="video">Video</option>
                    <option value="audio">Audio</option>
                    <option value="document">Dokumen</option>
                  </select>
                  <input
                    className={fieldClass}
                    placeholder="URL media publik (https://…)"
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    disabled={!mediaType}
                  />
                </div>
              ) : mediaMode === "album" ? (
                <div className="space-y-1.5">
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    disabled={albumUploading || albumItems.length >= 10}
                    onChange={(e) => void handleAlbumFiles(e)}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg disabled:opacity-60"
                  />
                  {albumUploading && (
                    <p className="text-xs text-fg-faint">Mengunggah…</p>
                  )}
                  {albumItems.length > 0 && (
                    <ul className="max-h-32 space-y-1 overflow-y-auto">
                      {albumItems.map((item, idx) => (
                        <li
                          key={`${item.url}-${idx}`}
                          className="flex items-center gap-2 rounded-lg border border-line-soft bg-ink-2 px-2 py-1 text-[11px] text-fg"
                        >
                          <span className="truncate">{item.filename}</span>
                          <button
                            type="button"
                            onClick={() => setAlbumItems((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Hapus ${item.filename}`}
                            className="ml-auto shrink-0 text-fg-faint hover:text-fg"
                          >
                            <X size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {albumItems.length > 0 && albumItems.length < 2 && (
                    <p className="text-[11px] text-amber-400">Album butuh minimal 2 file.</p>
                  )}
                </div>
              ) : (
                <div />
              )}
              <label className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg-faint">
                Jadwal
                <input
                  type="datetime-local"
                  className="w-full bg-transparent text-sm text-fg outline-none"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </label>
            </div>
```

- [ ] **Step 5: Nonaktifkan tombol simpan bila album belum valid**

Ganti tombol Simpan Draft:

```tsx
              <button
                className={btnPrimary}
                onClick={() => void createCampaign()}
                disabled={
                  saving ||
                  !name.trim() ||
                  !messageBody.trim() ||
                  (mediaMode === "album" && (albumUploading || albumItems.length < 2))
                }
              >
```

- [ ] **Step 6: Cek tipe**

Run: `npx tsc --noEmit`
Expected: tidak ada error baru.

---

### Task 12: Verifikasi akhir dan update spec induk

**Files:**
- Modify: `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md` (baris 14 dan bagian P1.4 bila ada)

- [ ] **Step 1: Jalankan seluruh pengecekan**

Run:
```bash
npx tsc --noEmit
npx vitest run src/lib/inbox/album.test.ts src/lib/campaigns/mediaItems.test.ts src/lib/campaigns.test.ts
npm run lint
node --check workers/campaign-dispatch/worker.js
```
Expected: semua lulus tanpa error baru.

- [ ] **Step 2: Update spec induk**

Di tabel baris 14 (`Rich Messaging WA (Poll, Lokasi, Kontak, Album, Catalog, Status)`), ganti status PintaSend menjadi:

```
`[x] Go Live` (Poll/Lokasi/Kontak/Album/Status UI + API Catalog/Status aktif)
```

Di bagian Fase P1, ganti bullet P1.4 menjadi:

```
- **P1.4 OpenWA Rich UI Finishing:** `[x] Selesai` — UI WhatsApp Status / Story composer (Devices & Inbox, riwayat, hapus) & Multi-Image Album (`send-album`) di Inbox & Campaign. Spec: `docs/superpowers/specs/2026-12-21-openwa-rich-ui-design.md`.
```

- [ ] **Step 3: Laporan akhir**

Laporkan file yang diubah, perintah yang dijalankan dan hasilnya, serta hal yang belum diuji manual (mis. pengiriman nyata ke gateway, eksekusi migrasi Neon, campaign berjalan).
