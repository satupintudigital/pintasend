# Omnichannel Fase 1 (Multi-Agent Inbox & Embeddable Livechat MVP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun fondasi omnichannel PintaSend Fase 1: model `Conversation` & `ChannelAccount`, Multi-Agent Shared Inbox (`/dashboard/inbox`) dengan WebSocket real-time via Cloudflare Durable Objects (`workers/realtime-hub`), serta Embeddable Website Livechat Widget (`widget/v1.js`).

**Architecture:** Aplikasi Next.js 16 (OpenNext on Cloudflare Workers) tetap menangani REST API, webhook ingest, auth/ABAC, dan persistensi ke Neon PostgreSQL (via `src/lib/db.ts`) serta D1 (`PINTSEND_AUTH_DB`). Koneksi WebSocket agent (`TenantHubDO`) dan visitor livechat (`LivechatSessionDO`) diisolasi ke worker terpisah `workers/realtime-hub` menggunakan WebSocket Hibernation API dan dihubungkan via Cloudflare Service Binding (`REALTIME_HUB`). Seluruh endpoint `/v1/*`, `MessageLog`, `Device`, dan `BotRule` existing tetap backward-compatible.

**Tech Stack:** Next.js 16, TypeScript, Neon PostgreSQL (`@neondatabase/serverless`), Cloudflare D1/KV/R2/Durable Objects, `jose` (JWT), `zod`, Vitest, Tailwind CSS v4.

## Global Constraints

- **Runtime SQL:** Semua query Neon di app menggunakan `query`/`queryOne` dari `src/lib/db.ts` (HTTP stateless, BUKAN Prisma runtime client) agar ukuran bundle Worker tetap di bawah batas 3 MiB.
- **Backward Compatibility:** `POST /v1/messages/*`, `Campaign`, `BotRule`, dan `insertMessageLog()` harus tetap berfungsi tanpa breaking change pada kontrak API existing.
- **Quota Rule:** Pengiriman pesan `whatsapp_baileys` tetap memotong kuota/kredit; pesan `livechat` dan `isInternalNote = true` TIDAK memotong kuota pesan WhatsApp.
- **SQL Guard:** Semua SQL di `workers/**/*.js` harus lolos `npm run guard:sql` (nama kolom camelCase wajib diapit tanda kutip ganda, mis. `"tenantId"`).
- **Testing:** Jalankan `npx vitest run <file>` pada setiap task sebelum commit.

---

### Task 1: Skema Database Omnichannel (Prisma + Migrasi SQL Neon & D1)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/2026-12-14-omnichannel-fase1.sql`
- Modify: `prisma/d1-schema.sql`

**Interfaces:**
- Produces: Tabel Neon `ChannelAccount`, `ContactIdentity`, `Team`, `TeamMember`, `Conversation`, `ConversationEvent`, `CannedResponse`, `LivechatWidget`; kolom baru pada `Contact`, `MessageLog`, `User`; serta tabel D1 `LivechatWidgetCache`.

- [ ] **Step 1: Tambahkan model & ekstensi kolom di `prisma/schema.prisma`**

Tambahkan di akhir `prisma/schema.prisma` dan perbarui relasi pada `Tenant`, `User`, `Contact`, `MessageLog`:

```prisma
model ChannelAccount {
  id             String   @id @default(uuid(7))
  tenantId       String
  tenant         Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  type           String   // whatsapp_baileys | whatsapp_cloud | livechat | instagram | facebook | telegram | email | custom_webhook
  name           String
  externalId     String
  deviceId       String?
  credentialsEnc String?
  configJson     String   @default("{}")
  status         String   @default("active") // active | disconnected | pending
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt @default(now())
  conversations  Conversation[]
  livechatWidget LivechatWidget?

  @@unique([tenantId, type, externalId])
  @@index([tenantId, status])
}

model ContactIdentity {
  id             String   @id @default(uuid(7))
  tenantId       String
  contactId      String
  contact        Contact  @relation(fields: [contactId], references: [id], onDelete: Cascade)
  channelType    String
  externalUserId String
  displayName    String?
  avatarUrl      String?
  metadataJson   String   @default("{}")
  createdAt      DateTime @default(now())

  @@unique([tenantId, channelType, externalUserId])
  @@index([contactId])
}

model Team {
  id                 String   @id @default(uuid(7))
  tenantId           String
  tenant             Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  name               String
  routingStrategy    String   @default("manual") // manual | round_robin | least_busy
  lastAssignedUserId String?
  createdAt          DateTime @default(now())
  members            TeamMember[]
  conversations      Conversation[]

  @@unique([tenantId, name])
}

model TeamMember {
  id        String   @id @default(uuid(7))
  teamId    String
  userId    String
  team      Team     @relation(fields: [teamId], references: [id], onDelete: Cascade)
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())

  @@unique([teamId, userId])
}

model Conversation {
  id                 String    @id @default(uuid(7))
  tenantId           String
  tenant             Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  channelAccountId   String
  channelAccount     ChannelAccount @relation(fields: [channelAccountId], references: [id], onDelete: Cascade)
  contactId          String
  contact            Contact   @relation(fields: [contactId], references: [id], onDelete: Cascade)
  externalThreadId   String
  status             String    @default("open") // open | pending | resolved | snoozed
  priority           String    @default("normal") // low | normal | high | urgent
  assignedAgentId    String?
  teamId             String?
  team               Team?     @relation(fields: [teamId], references: [id], onDelete: SetNull)
  unreadCount        Int       @default(0)
  botPaused          Boolean   @default(false)
  lastMessageAt      DateTime  @default(now())
  lastMessagePreview String    @default("")
  lastDirection      String    @default("incoming")
  firstResponseAt    DateTime?
  resolvedAt         DateTime?
  snoozedUntil       DateTime?
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt @default(now())
  events             ConversationEvent[]

  @@index([tenantId, status, lastMessageAt(sort: Desc)])
  @@index([tenantId, assignedAgentId, status])
  @@index([tenantId, channelAccountId, externalThreadId])
}

model ConversationEvent {
  id             String   @id @default(uuid(7))
  tenantId       String
  conversationId String
  conversation   Conversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  actorUserId    String?
  eventType      String
  metaJson       String   @default("{}")
  createdAt      DateTime @default(now())

  @@index([conversationId, createdAt])
}

model CannedResponse {
  id               String   @id @default(uuid(7))
  tenantId         String
  tenant           Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  shortcut         String
  title            String
  body             String
  channelTypesJson String   @default("[]")
  createdBy        String?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt @default(now())

  @@unique([tenantId, shortcut])
}

model LivechatWidget {
  id                 String   @id @default(uuid(7))
  tenantId           String
  channelAccountId   String   @unique
  channelAccount     ChannelAccount @relation(fields: [channelAccountId], references: [id], onDelete: Cascade)
  widgetKey          String   @unique
  allowedDomainsJson String   @default("[]")
  themeJson          String   @default("{}")
  preChatFormJson    String   @default("{\"enabled\":true,\"fields\":[\"name\",\"phone\"]}")
  businessHoursJson  String   @default("{}")
  offlineMessage     String   @default("Tim kami sedang offline. Tinggalkan pesan Anda.")
  identitySecret     String?
  isActive           Boolean  @default(true)
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt @default(now())

  @@index([tenantId])
}
```

- [ ] **Step 2: Buat file migrasi SQL Neon `prisma/migrations/2026-12-14-omnichannel-fase1.sql`**

```sql
ALTER TABLE "Contact" ALTER COLUMN "chatId" DROP NOT NULL;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "inboxScope" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "maxConcurrentChats" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "availability" TEXT NOT NULL DEFAULT 'offline';

ALTER TABLE "MessageLog"
  ADD COLUMN IF NOT EXISTS "conversationId" TEXT,
  ADD COLUMN IF NOT EXISTS "channelAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "senderType" TEXT,
  ADD COLUMN IF NOT EXISTS "senderUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "isInternalNote" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "externalMessageId" TEXT;

CREATE TABLE IF NOT EXISTS "ChannelAccount" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "type" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "deviceId" TEXT,
  "credentialsEnc" TEXT,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "type", "externalId")
);
CREATE INDEX IF NOT EXISTS "ChannelAccount_tenantId_status_idx" ON "ChannelAccount"("tenantId", "status");

CREATE TABLE IF NOT EXISTS "ContactIdentity" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL REFERENCES "Contact"("id") ON DELETE CASCADE,
  "channelType" TEXT NOT NULL,
  "externalUserId" TEXT NOT NULL,
  "displayName" TEXT,
  "avatarUrl" TEXT,
  "metadataJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "channelType", "externalUserId")
);
CREATE INDEX IF NOT EXISTS "ContactIdentity_contactId_idx" ON "ContactIdentity"("contactId");

CREATE TABLE IF NOT EXISTS "Team" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "routingStrategy" TEXT NOT NULL DEFAULT 'manual',
  "lastAssignedUserId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "name")
);

CREATE TABLE IF NOT EXISTS "TeamMember" (
  "id" TEXT PRIMARY KEY,
  "teamId" TEXT NOT NULL REFERENCES "Team"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("teamId", "userId")
);

CREATE TABLE IF NOT EXISTS "Conversation" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "channelAccountId" TEXT NOT NULL REFERENCES "ChannelAccount"("id") ON DELETE CASCADE,
  "contactId" TEXT NOT NULL REFERENCES "Contact"("id") ON DELETE CASCADE,
  "externalThreadId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "assignedAgentId" TEXT,
  "teamId" TEXT REFERENCES "Team"("id") ON DELETE SET NULL,
  "unreadCount" INTEGER NOT NULL DEFAULT 0,
  "botPaused" BOOLEAN NOT NULL DEFAULT false,
  "lastMessageAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "lastMessagePreview" TEXT NOT NULL DEFAULT '',
  "lastDirection" TEXT NOT NULL DEFAULT 'incoming',
  "firstResponseAt" TIMESTAMPTZ,
  "resolvedAt" TIMESTAMPTZ,
  "snoozedUntil" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "Conversation_tenant_status_lastMsg_idx" ON "Conversation"("tenantId", "status", "lastMessageAt" DESC);
CREATE INDEX IF NOT EXISTS "Conversation_tenant_agent_status_idx" ON "Conversation"("tenantId", "assignedAgentId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_active_thread_uidx"
  ON "Conversation"("tenantId", "channelAccountId", "externalThreadId")
  WHERE "status" IN ('open', 'pending', 'snoozed');

CREATE TABLE IF NOT EXISTS "ConversationEvent" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "metaJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "ConversationEvent_conv_created_idx" ON "ConversationEvent"("conversationId", "createdAt");

CREATE TABLE IF NOT EXISTS "CannedResponse" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "shortcut" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "channelTypesJson" TEXT NOT NULL DEFAULT '[]',
  "createdBy" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "shortcut")
);

CREATE TABLE IF NOT EXISTS "LivechatWidget" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL UNIQUE REFERENCES "ChannelAccount"("id") ON DELETE CASCADE,
  "widgetKey" TEXT NOT NULL UNIQUE,
  "allowedDomainsJson" TEXT NOT NULL DEFAULT '[]',
  "themeJson" TEXT NOT NULL DEFAULT '{}',
  "preChatFormJson" TEXT NOT NULL DEFAULT '{"enabled":true,"fields":["name","phone"]}',
  "businessHoursJson" TEXT NOT NULL DEFAULT '{}',
  "offlineMessage" TEXT NOT NULL DEFAULT 'Tim kami sedang offline. Tinggalkan pesan Anda.',
  "identitySecret" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "LivechatWidget_tenantId_idx" ON "LivechatWidget"("tenantId");

CREATE INDEX IF NOT EXISTS "MessageLog_conversationId_createdAt_idx" ON "MessageLog"("conversationId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "MessageLog_channel_extMsg_uidx"
  ON "MessageLog"("channelAccountId", "externalMessageId")
  WHERE "externalMessageId" IS NOT NULL;
```

- [ ] **Step 3: Tambahkan tabel cache D1 di `prisma/d1-schema.sql`**

```sql
CREATE TABLE IF NOT EXISTS "LivechatWidgetCache" (
  "widgetKey" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL,
  "allowedDomainsJson" TEXT NOT NULL DEFAULT '[]',
  "themeJson" TEXT NOT NULL DEFAULT '{}',
  "preChatFormJson" TEXT NOT NULL DEFAULT '{}',
  "offlineMessage" TEXT NOT NULL DEFAULT '',
  "isActive" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TEXT NOT NULL
);
```

- [ ] **Step 4: Validasi schema & jalankan `guard:sql`**

Run: `npx prisma validate; npm run guard:sql`
Expected: PASS (0 errors).

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/2026-12-14-omnichannel-fase1.sql prisma/d1-schema.sql
git commit -m "feat(db): skema omnichannel fase 1 (ChannelAccount, Conversation, LivechatWidget)"
```

---

### Task 2: Ekstensi ABAC Inbox Scope & Agent Permissions

**Files:**
- Modify: `src/lib/abac.ts`
- Test: `src/lib/abac.test.ts`

**Interfaces:**
- Consumes: `Principal`, `isPlatformAdmin` dari `src/lib/abac.ts`
- Produces: `InboxScope`, `canViewConversation(p, inboxScope, conversation, teamIds)`, `canManageInboxSettings(p, tenantId)`

- [ ] **Step 1: Write failing tests di `src/lib/abac.test.ts`**

```typescript
import { describe, it, expect } from "vitest";
import { canViewConversation, canManageInboxSettings, type Principal } from "./abac";

const member: Principal = { id: "u1", email: "a@t.com", name: "A", role: "member", tenantId: "t1" };
const owner: Principal = { id: "u2", email: "o@t.com", name: "O", role: "owner", tenantId: "t1" };

describe("ABAC inbox helpers", () => {
  it("member with assigned_only can see unassigned or own conversations, not others", () => {
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: null, teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: "u1", teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(false);
  });

  it("member with team scope can see team conversations", () => {
    expect(canViewConversation(member, "team", { tenantId: "t1", assignedAgentId: "u9", teamId: "team-1" }, ["team-1"])).toBe(true);
    expect(canViewConversation(member, "team", { tenantId: "t1", assignedAgentId: "u9", teamId: "team-2" }, ["team-1"])).toBe(false);
  });

  it("owner can always view tenant conversations and manage inbox settings", () => {
    expect(canViewConversation(owner, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(true);
    expect(canManageInboxSettings(owner, "t1")).toBe(true);
    expect(canManageInboxSettings(member, "t1")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/abac.test.ts`
Expected: FAIL (`canViewConversation` not exported).

- [ ] **Step 3: Implement helpers di `src/lib/abac.ts`**

```typescript
export type InboxScope = "all" | "team" | "assigned_only";

export function canManageInboxSettings(p: Principal, tenantId: string | null | undefined): boolean {
  return canManageTenantMembers(p, tenantId);
}

export function canViewConversation(
  p: Principal,
  scope: InboxScope,
  conv: { tenantId: string; assignedAgentId: string | null; teamId: string | null },
  memberTeamIds: string[],
): boolean {
  if (isPlatformAdmin(p)) return true;
  if (conv.tenantId !== p.tenantId) return false;
  if (p.role === "owner" || p.role === "tenant_admin" || scope === "all") return true;
  if (conv.assignedAgentId === null || conv.assignedAgentId === p.id) return true;
  if (scope === "team" && conv.teamId && memberTeamIds.includes(conv.teamId)) return true;
  return false;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/abac.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/abac.ts src/lib/abac.test.ts
git commit -m "feat(abac): tambah helper canViewConversation dan canManageInboxSettings"
```

---

### Task 3: Channel Adapter Interface & WhatsApp Baileys Adapter

**Files:**
- Create: `src/lib/channels/adapter.ts`
- Create: `src/lib/channels/whatsappBaileys.ts`
- Create: `src/lib/channels/registry.ts`
- Test: `src/lib/channels/whatsappBaileys.test.ts`

**Interfaces:**
- Consumes: `gateway` dari `src/lib/gateway.ts`
- Produces: `ChannelAdapter`, `NormalizedInboundMessage`, `OutboundSendPayload`, `SendMessageResult`, `getChannelAdapter(type)`

- [ ] **Step 1: Write failing test di `src/lib/channels/whatsappBaileys.test.ts`**

```typescript
import { describe, it, expect, vi } from "vitest";
import { whatsappBaileysAdapter } from "./whatsappBaileys";
import { gateway } from "@/lib/gateway";

vi.mock("@/lib/gateway", () => ({
  gateway: {
    sendText: vi.fn().mockResolvedValue({ messageId: "wamid-123" }),
  },
}));

describe("whatsappBaileysAdapter", () => {
  it("normalizes incoming gateway message payload", async () => {
    const msg = await whatsappBaileysAdapter.normalizeInbound(
      {
        sessionId: "sess-1",
        data: {
          from: "628123456789@c.us",
          pushName: "Budi",
          body: "Halo admin",
          type: "text",
          id: "gw-msg-1",
        },
      },
      { id: "ca-1", tenantId: "t1", type: "whatsapp_baileys", externalId: "sess-1", configJson: "{}" },
    );

    expect(msg).toEqual({
      externalThreadId: "628123456789@c.us",
      externalUserId: "628123456789@c.us",
      senderName: "Budi",
      body: "Halo admin",
      type: "text",
      mediaUrl: null,
      mimetype: null,
      externalMessageId: "gw-msg-1",
      metadata: {},
    });
  });

  it("sends text message via gateway", async () => {
    const res = await whatsappBaileysAdapter.sendMessage(
      { id: "ca-1", tenantId: "t1", type: "whatsapp_baileys", externalId: "sess-1", configJson: "{}" },
      { id: "conv-1", externalThreadId: "628123456789@c.us" },
      { body: "Halo Budi", type: "text" },
    );
    expect(gateway.sendText).toHaveBeenCalledWith("sess-1", "628123456789@c.us", "Halo Budi");
    expect(res).toEqual({ externalMessageId: "wamid-123", status: "sent" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/channels/whatsappBaileys.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `adapter.ts`, `whatsappBaileys.ts`, dan `registry.ts`**

`src/lib/channels/adapter.ts`:
```typescript
export type ChannelType =
  | "whatsapp_baileys"
  | "whatsapp_cloud"
  | "livechat"
  | "instagram"
  | "facebook"
  | "telegram"
  | "email"
  | "custom_webhook";

export interface ChannelAccountContext {
  id: string;
  tenantId: string;
  type: ChannelType | string;
  externalId: string;
  configJson: string;
}

export interface NormalizedInboundMessage {
  externalThreadId: string;
  externalUserId: string;
  senderName: string | null;
  body: string;
  type: string;
  mediaUrl: string | null;
  mimetype: string | null;
  externalMessageId: string | null;
  metadata: Record<string, unknown>;
}

export interface OutboundSendPayload {
  body: string;
  type: "text" | "image" | "document" | "video" | "audio";
  mediaUrl?: string | null;
  filename?: string | null;
}

export interface SendMessageResult {
  externalMessageId: string | null;
  status: "sent" | "failed";
  error?: string;
}

export interface ChannelAdapter {
  type: ChannelType;
  normalizeInbound(raw: unknown, account: ChannelAccountContext): Promise<NormalizedInboundMessage>;
  sendMessage(
    account: ChannelAccountContext,
    conversation: { id: string; externalThreadId: string },
    payload: OutboundSendPayload,
  ): Promise<SendMessageResult>;
}
```

`src/lib/channels/whatsappBaileys.ts`:
```typescript
import { gateway } from "@/lib/gateway";
import type { ChannelAdapter, ChannelAccountContext, NormalizedInboundMessage, OutboundSendPayload } from "./adapter";

export const whatsappBaileysAdapter: ChannelAdapter = {
  type: "whatsapp_baileys",

  async normalizeInbound(raw: unknown, _account: ChannelAccountContext): Promise<NormalizedInboundMessage> {
    const obj = (raw ?? {}) as { data?: Record<string, unknown> };
    const d = obj.data ?? {};
    const from = typeof d.from === "string" ? d.from : "";
    return {
      externalThreadId: from,
      externalUserId: from,
      senderName: typeof d.pushName === "string" ? d.pushName : null,
      body: typeof d.body === "string" ? d.body : "",
      type: typeof d.type === "string" ? d.type : "text",
      mediaUrl: typeof d.mediaUrl === "string" ? d.mediaUrl : null,
      mimetype: typeof d.mimetype === "string" ? d.mimetype : null,
      externalMessageId: typeof d.id === "string" ? d.id : null,
      metadata: {},
    };
  },

  async sendMessage(account, conversation, payload: OutboundSendPayload) {
    const res = await gateway.sendText(account.externalId, conversation.externalThreadId, payload.body);
    return {
      externalMessageId: res?.messageId ?? null,
      status: "sent",
    };
  },
};
```

`src/lib/channels/registry.ts`:
```typescript
import type { ChannelAdapter } from "./adapter";
import { whatsappBaileysAdapter } from "./whatsappBaileys";

const adapters = new Map<string, ChannelAdapter>([[whatsappBaileysAdapter.type, whatsappBaileysAdapter]]);

export function registerChannelAdapter(adapter: ChannelAdapter): void {
  adapters.set(adapter.type, adapter);
}

export function getChannelAdapter(type: string): ChannelAdapter | null {
  return adapters.get(type) ?? null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/channels/whatsappBaileys.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/channels/adapter.ts src/lib/channels/whatsappBaileys.ts src/lib/channels/registry.ts src/lib/channels/whatsappBaileys.test.ts
git commit -m "feat(channels): abstraksi ChannelAdapter dan adapter whatsapp_baileys"
```

---

### Task 4: Conversation Store & Integrasi Backward-Compatible `MessageLog`

**Files:**
- Create: `src/lib/inbox/conversationStore.ts`
- Modify: `src/lib/messageStore.ts:28-76`
- Modify: `src/app/api/webhooks/gateway/route.ts`
- Test: `src/lib/inbox/conversationStore.test.ts`

**Interfaces:**
- Consumes: `query`, `queryOne` (`src/lib/db.ts`), `uuidv7` (`src/lib/uuidv7.ts`)
- Produces: `ensureDeviceChannelAccount(...)`, `resolveOrCreateContact(...)`, `resolveOrCreateConversation(...)`, `recordConversationMessage(...)`

- [ ] **Step 1: Write failing test di `src/lib/inbox/conversationStore.test.ts`**

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { resolveOrCreateConversation } from "./conversationStore";
import { queryOne, query } from "@/lib/db";

vi.mock("@/lib/db", () => ({
  queryOne: vi.fn(),
  query: vi.fn(),
}));

const mockedQueryOne = vi.mocked(queryOne);
const mockedQuery = vi.mocked(query);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveOrCreateConversation", () => {
  it("returns existing open conversation when found", async () => {
    mockedQueryOne.mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      botPaused: false,
    });

    const conv = await resolveOrCreateConversation({
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
    });

    expect(conv.id).toBe("conv-1");
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("creates new conversation when no active thread exists", async () => {
    mockedQueryOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "conv-new",
        tenantId: "t1",
        channelAccountId: "ca-1",
        contactId: "c-1",
        externalThreadId: "62812@c.us",
        status: "open",
        assignedAgentId: null,
        botPaused: false,
      });

    const conv = await resolveOrCreateConversation({
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
    });

    expect(conv.id).toBe("conv-new");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/inbox/conversationStore.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/inbox/conversationStore.ts`**

```typescript
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export interface ConversationRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
  status: string;
  assignedAgentId: string | null;
  botPaused: boolean;
}

export async function ensureDeviceChannelAccount(input: {
  tenantId: string;
  deviceId: string;
  sessionId: string;
  label: string;
}): Promise<{ id: string; tenantId: string; type: string; externalId: string; configJson: string }> {
  const existing = await queryOne<{
    id: string;
    tenantId: string;
    type: string;
    externalId: string;
    configJson: string;
  }>(
    'SELECT id, "tenantId", type, "externalId", "configJson" FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
    [input.tenantId, "whatsapp_baileys", input.sessionId],
  );
  if (existing) return existing;

  const id = uuidv7();
  await query(
    'INSERT INTO "ChannelAccount" (id, "tenantId", type, name, "externalId", "deviceId", status) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ("tenantId", type, "externalId") DO NOTHING',
    [id, input.tenantId, "whatsapp_baileys", input.label, input.sessionId, input.deviceId, "active"],
  );
  const created = await queryOne<{
    id: string;
    tenantId: string;
    type: string;
    externalId: string;
    configJson: string;
  }>(
    'SELECT id, "tenantId", type, "externalId", "configJson" FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
    [input.tenantId, "whatsapp_baileys", input.sessionId],
  );
  if (!created) throw new Error("Failed to resolve ChannelAccount");
  return created;
}

export async function resolveOrCreateContact(input: {
  tenantId: string;
  channelType: string;
  externalUserId: string;
  name?: string | null;
  chatId?: string | null;
}): Promise<{ id: string; name: string | null }> {
  const viaIdentity = await queryOne<{ contactId: string; name: string | null }>(
    'SELECT ci."contactId", c.name FROM "ContactIdentity" ci JOIN "Contact" c ON c.id = ci."contactId" WHERE ci."tenantId" = $1 AND ci."channelType" = $2 AND ci."externalUserId" = $3 LIMIT 1',
    [input.tenantId, input.channelType, input.externalUserId],
  );
  if (viaIdentity) return { id: viaIdentity.contactId, name: viaIdentity.name };

  let contactId: string | null = null;
  if (input.chatId) {
    const byChat = await queryOne<{ id: string }>(
      'SELECT id FROM "Contact" WHERE "tenantId" = $1 AND "chatId" = $2 LIMIT 1',
      [input.tenantId, input.chatId],
    );
    contactId = byChat?.id ?? null;
  }

  if (!contactId) {
    contactId = uuidv7();
    await query(
      'INSERT INTO "Contact" (id, "tenantId", "chatId", name) VALUES ($1, $2, $3, $4)',
      [contactId, input.tenantId, input.chatId ?? null, input.name ?? null],
    );
  }

  await query(
    'INSERT INTO "ContactIdentity" (id, "tenantId", "contactId", "channelType", "externalUserId", "displayName") VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("tenantId", "channelType", "externalUserId") DO NOTHING',
    [uuidv7(), input.tenantId, contactId, input.channelType, input.externalUserId, input.name ?? null],
  );
  return { id: contactId, name: input.name ?? null };
}

export async function resolveOrCreateConversation(input: {
  tenantId: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
}): Promise<ConversationRow> {
  const existing = await queryOne<ConversationRow>(
    'SELECT id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, "assignedAgentId", "botPaused" ' +
      'FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 AND status IN (\'open\', \'pending\', \'snoozed\') LIMIT 1',
    [input.tenantId, input.channelAccountId, input.externalThreadId],
  );
  if (existing) return existing;

  const id = uuidv7();
  const created = await queryOne<ConversationRow>(
    'INSERT INTO "Conversation" (id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status) ' +
      'VALUES ($1, $2, $3, $4, $5, \'open\') ' +
      'ON CONFLICT ("tenantId", "channelAccountId", "externalThreadId") WHERE status IN (\'open\', \'pending\', \'snoozed\') ' +
      'DO UPDATE SET "updatedAt" = NOW() ' +
      'RETURNING id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, "assignedAgentId", "botPaused"',
    [id, input.tenantId, input.channelAccountId, input.contactId, input.externalThreadId],
  );
  if (!created) throw new Error("Failed to create Conversation");
  return created;
}
```

- [ ] **Step 4: Perluas `MessageLogInput` di `src/lib/messageStore.ts` untuk menerima `conversationId`, `channelAccountId`, `senderType`, `senderUserId`, `isInternalNote`, `externalMessageId`**

Tambahkan field opsional pada `MessageLogInput` dan sertakan di `INSERT INTO "MessageLog"` (default `null` / `false` bila pemanggil lama tidak mengirimkannya) serta update `Conversation.lastMessageAt` & `unreadCount` bila `conversationId` terisi.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/lib/inbox/conversationStore.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/inbox/conversationStore.ts src/lib/inbox/conversationStore.test.ts src/lib/messageStore.ts
git commit -m "feat(inbox): tambah conversationStore dan ekstensi MessageLog backward-compatible"
```

---

### Task 5: Realtime Hub Worker (`workers/realtime-hub`) & Publisher Client

**Files:**
- Create: `workers/realtime-hub/worker.js`
- Create: `workers/realtime-hub/wrangler.jsonc`
- Create: `src/lib/realtime/publisher.ts`
- Modify: `wrangler.jsonc` (tambahkan `services` binding `REALTIME_HUB`)
- Test: `src/lib/realtime/publisher.test.ts`

**Interfaces:**
- Consumes: `jose` (verifikasi JWT di worker & signing di `ws-token`), `hmacSha256Hex` (`src/lib/hmac.ts`)
- Produces: Durable Objects `TenantHubDO` & `LivechatSessionDO`, serta `publishRealtimeEvent(tenantId, event)` di `src/lib/realtime/publisher.ts`

- [ ] **Step 1: Write failing test di `src/lib/realtime/publisher.test.ts`**

```typescript
import { describe, it, expect, vi } from "vitest";
import { publishRealtimeEvent } from "./publisher";

describe("publishRealtimeEvent", () => {
  it("skips gracefully when REALTIME_HUB binding is not configured", async () => {
    const res = await publishRealtimeEvent({ tenantId: "t1", type: "message.created", payload: { id: "m1" } });
    expect(res).toEqual({ ok: false, skipped: true });
  });

  it("posts signed JSON event to REALTIME_HUB binding when available", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const res = await publishRealtimeEvent(
      { tenantId: "t1", type: "message.created", payload: { id: "m1" } },
      { binding: { fetch: fetchMock }, secret: "test-secret" },
    );
    expect(res).toEqual({ ok: true, skipped: false });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/realtime/publisher.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `workers/realtime-hub/worker.js` & `workers/realtime-hub/wrangler.jsonc`**

`workers/realtime-hub/worker.js`:
```javascript
import { DurableObject } from "cloudflare:workers";

async function verifyHmac(secret, rawBody, signatureHeader) {
  if (!secret || !signatureHeader) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = "sha256=" + Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return expected === signatureHeader;
}

export class TenantHubDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/publish" && request.method === "POST") {
      const bodyText = await request.text();
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(bodyText);
        } catch {}
      }
      return Response.json({ ok: true, delivered: this.ctx.getWebSockets().length });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const userId = url.searchParams.get("userId") || "unknown";
    this.ctx.acceptWebSocket(server, [userId]);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    try {
      const data = JSON.parse(typeof message === "string" ? message : "");
      if (data.type === "conversation.typing" || data.type === "conversation.focus") {
        const payload = JSON.stringify(data);
        for (const peer of this.ctx.getWebSockets()) {
          if (peer !== ws) peer.send(payload);
        }
      }
    } catch {}
  }
}

export class LivechatSessionDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/publish" && request.method === "POST") {
      const bodyText = await request.text();
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(bodyText);
        } catch {}
      }
      return Response.json({ ok: true });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/publish" && request.method === "POST") {
      const raw = await request.text();
      const valid = await verifyHmac(env.REALTIME_INTERNAL_SECRET, raw, request.headers.get("x-realtime-signature"));
      if (!valid) return new Response("Unauthorized", { status: 401 });

      const evt = JSON.parse(raw);
      const target = evt.livechatSessionKey
        ? env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(evt.livechatSessionKey))
        : env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(evt.tenantId));
      return target.fetch(new Request("https://do/publish", { method: "POST", body: raw }));
    }

    if (url.pathname === "/ws/agent") {
      const tenantId = url.searchParams.get("tenantId");
      if (!tenantId) return new Response("Missing tenantId", { status: 400 });
      const stub = env.TENANT_HUB_DO.get(env.TENANT_HUB_DO.idFromName(tenantId));
      return stub.fetch(request);
    }

    if (url.pathname === "/ws/livechat") {
      const sessionKey = url.searchParams.get("sessionKey");
      if (!sessionKey) return new Response("Missing sessionKey", { status: 400 });
      const stub = env.LIVECHAT_SESSION_DO.get(env.LIVECHAT_SESSION_DO.idFromName(sessionKey));
      return stub.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
```

- [ ] **Step 4: Implement `src/lib/realtime/publisher.ts` & jalankan test**

```typescript
import { hmacSha256Hex } from "@/lib/hmac";

export interface RealtimePublishInput {
  tenantId: string;
  type: string;
  payload: Record<string, unknown>;
  livechatSessionKey?: string;
}

export async function publishRealtimeEvent(
  input: RealtimePublishInput,
  opts?: { binding?: { fetch: (req: Request) => Promise<Response> } | null; secret?: string },
): Promise<{ ok: boolean; skipped: boolean }> {
  const binding = opts?.binding ?? null;
  const secret = opts?.secret ?? process.env.REALTIME_INTERNAL_SECRET ?? "";
  if (!binding || !secret) return { ok: false, skipped: true };

  const body = JSON.stringify(input);
  const sig = "sha256=" + (await hmacSha256Hex(secret, body));
  const res = await binding.fetch(
    new Request("https://realtime-hub/internal/publish", {
      method: "POST",
      headers: { "content-type": "application/json", "x-realtime-signature": sig },
      body,
    }),
  );
  return { ok: res.ok, skipped: false };
}
```

Run: `npx vitest run src/lib/realtime/publisher.test.ts; npm run guard:sql`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/realtime-hub/worker.js workers/realtime-hub/wrangler.jsonc src/lib/realtime/publisher.ts src/lib/realtime/publisher.test.ts wrangler.jsonc
git commit -m "feat(realtime): tambah workers/realtime-hub (TenantHubDO, LivechatSessionDO) dan publisher"
```

---

### Task 6: Inbox REST API Routes (`/api/inbox/*`)

**Files:**
- Create: `src/app/api/inbox/conversations/route.ts`
- Create: `src/app/api/inbox/conversations/[id]/messages/route.ts`
- Create: `src/app/api/inbox/conversations/[id]/assign/route.ts`
- Create: `src/app/api/inbox/ws-token/route.ts`
- Create: `src/app/api/inbox/canned-responses/route.ts`
- Test: `src/app/api/inbox/conversations/route.test.ts`

**Interfaces:**
- Consumes: `auth` (`src/lib/auth.ts`), `parsePrincipal`, `canViewConversation` (`src/lib/abac.ts`), `getChannelAdapter` (`src/lib/channels/registry.ts`), `publishRealtimeEvent` (`src/lib/realtime/publisher.ts`)
- Produces: REST API untuk daftar percakapan, thread pesan (termasuk `isInternalNote`), assign/status update, canned responses, dan WS token (`jose`).

- [ ] **Step 1: Write failing test di `src/app/api/inbox/conversations/route.test.ts`**

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));

describe("GET /api/inbox/conversations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET(new Request("http://localhost/api/inbox/conversations"));
    expect(res.status).toBe(401);
  });

  it("returns tenant conversations for authenticated agent", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    vi.mocked(query).mockResolvedValueOnce([{ id: "conv-1", status: "open", lastMessagePreview: "Halo" }]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations?status=open"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: unknown[] };
    expect(json.ok).toBe(true);
    expect(json.data).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/inbox/conversations/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `/api/inbox/conversations/route.ts` dan endpoint inbox lainnya**

Implementasikan:
- `GET /api/inbox/conversations`: filter `status`, `filter` (`mine` | `unassigned` | `all`), `channelType`, `q`, terapkan `canViewConversation`.
- `GET/POST /api/inbox/conversations/[id]/messages`: list pesan + kirim balasan (`isInternalNote: false` memanggil `getChannelAdapter(channelType).sendMessage(...)`; `isInternalNote: true` hanya simpan ke `MessageLog` dan publish ke `TenantHubDO`). Reset `unreadCount = 0` saat agent membuka/membalas, serta set `botPaused = true`.
- `PATCH /api/inbox/conversations/[id]/assign`: update `assignedAgentId`, `teamId`, `status` (`open` | `pending` | `resolved`), catat `ConversationEvent`, publish ke `TenantHubDO`.
- `GET /api/inbox/ws-token`: terbitkan short-lived JWT (15 menit) menggunakan `SignJWT` dari `jose`.
- `GET/POST /api/inbox/canned-responses`: CRUD daftar template `/shortcut`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/inbox/conversations/route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/inbox
git commit -m "feat(api): endpoint REST inbox multi-agent, canned responses, dan ws-token"
```

---

### Task 7: Livechat Adapter, Widget Store & Public Livechat API

**Files:**
- Create: `src/lib/channels/livechat.ts`
- Create: `src/lib/inbox/livechatStore.ts`
- Create: `src/app/api/public/livechat/init/route.ts`
- Create: `src/app/api/public/livechat/messages/route.ts`
- Create: `src/app/api/internal/livechat/inbound/route.ts`
- Test: `src/app/api/public/livechat/init/route.test.ts`

**Interfaces:**
- Consumes: `publishRealtimeEvent`, `resolveOrCreateContact`, `resolveOrCreateConversation`, `SignJWT`/`jwtVerify` (`jose`)
- Produces: Public API `/api/public/livechat/init` & `/messages`, serta `livechatAdapter`

- [ ] **Step 1: Write failing test di `src/app/api/public/livechat/init/route.test.ts`**

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";

vi.mock("@/lib/inbox/livechatStore", () => ({
  getLivechatWidgetByKey: vi.fn(),
  isOriginAllowed: vi.fn((origin: string, allowed: string[]) => allowed.length === 0 || allowed.includes(origin)),
}));

describe("POST /api/public/livechat/init", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 404 for unknown widgetKey", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue(null);
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      body: JSON.stringify({ widgetKey: "lc_unknown" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(404);
  });

  it("returns 403 when Origin is not in allowedDomains", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      widgetKey: "lc_live_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: { enabled: true, fields: ["name"] },
      offlineMessage: "Offline",
      isActive: true,
    });
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: { origin: "https://evil.com" },
      body: JSON.stringify({ widgetKey: "lc_live_1" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/public/livechat/init/route.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `livechatStore.ts`, `livechat.ts`, dan route `/api/public/livechat/*`**

Pastikan:
- `getLivechatWidgetByKey` membaca D1 (`LivechatWidgetCache`) lebih dulu, fallback Neon `LivechatWidget`.
- `/api/public/livechat/init` memvalidasi `Origin` terhadap `allowedDomains`, mengembalikan `visitorSessionId`, `visitorToken` (JWT), `theme`, `preChatForm`, `offlineMessage`, dan CORS headers sesuai `Origin`.
- `POST /api/public/livechat/messages` dan `POST /api/internal/livechat/inbound` membuat `Contact` + `Conversation`, menyimpan `MessageLog` (`quotaCount: 0`), lalu publish ke `TenantHubDO`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/public/livechat/init/route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/channels/livechat.ts src/lib/inbox/livechatStore.ts src/app/api/public/livechat src/app/api/internal/livechat
git commit -m "feat(livechat): tambah adapter livechat, widget store D1/Neon, dan public API"
```

---

### Task 8: Embeddable Livechat Widget (`public/widget/v1.js`) & Konfigurator Dashboard

**Files:**
- Create: `public/widget/v1.js`
- Create: `src/app/dashboard/channels/livechat/page.tsx`
- Create: `src/app/api/channels/livechat/route.ts`

**Interfaces:**
- Consumes: `POST /api/public/livechat/init`, `GET/POST /api/public/livechat/messages`, WebSocket `/ws/livechat`
- Produces: Embeddable script `<script src=".../widget/v1.js" data-widget-key="...">` dengan Shadow DOM, `window.PintaSendChat` SDK, dan halaman setup snippet di `/dashboard/channels/livechat`.

- [ ] **Step 1: Implement `public/widget/v1.js` (Vanilla JS + Shadow DOM, < 25 KB)**

Sertakan:
- Pembacaan `data-widget-key` & `data-api-base` dari `document.currentScript`.
- Render tombol launcher + chat window di dalam `host.attachShadow({ mode: "open" })`.
- Persistensi `visitorSessionId` di `localStorage`.
- Pre-chat form, koneksi WebSocket ke `LivechatSessionDO` dengan fallback HTTP polling, serta ekspos `window.PintaSendChat = { open, close, toggle, identify, setContext }`.

- [ ] **Step 2: Buat API & UI `/dashboard/channels/livechat`**

- `GET/PUT /api/channels/livechat`: kelola widget (`themeJson`, `allowedDomainsJson`, `preChatFormJson`, `offlineMessage`, `isActive`) sekaligus sinkronkan ke D1 `LivechatWidgetCache`.
- `src/app/dashboard/channels/livechat/page.tsx`: form konfigurasi + live preview + tombol copy `<script>` embed snippet.

- [ ] **Step 3: Verifikasi build Next.js**

Run: `npm run lint`
Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add public/widget/v1.js src/app/dashboard/channels/livechat/page.tsx src/app/api/channels/livechat/route.ts
git commit -m "feat(widget): tambah embeddable livechat widget.js (Shadow DOM) dan halaman konfigurasi"
```

---

### Task 9: Shared Team Inbox UI (`/dashboard/inbox`)

**Files:**
- Create: `src/app/dashboard/inbox/page.tsx`
- Create: `src/components/inbox/ConversationList.tsx`
- Create: `src/components/inbox/ChatThread.tsx`
- Create: `src/components/inbox/ContactSidebar.tsx`
- Modify: `src/components/DashboardNav.tsx` (tambahkan menu **Inbox** di navigasi utama)

**Interfaces:**
- Consumes: `/api/inbox/conversations`, `/api/inbox/conversations/[id]/messages`, `/api/inbox/conversations/[id]/assign`, `/api/inbox/ws-token`, `/api/inbox/canned-responses`
- Produces: Halaman `/dashboard/inbox` 3-kolom real-time dengan filter *Mine / Unassigned / All / Resolved*, collision indicator, internal notes, `/shortcut` canned response, dan claim/assign agent.

- [ ] **Step 1: Implement komponen `ConversationList.tsx`, `ChatThread.tsx`, `ContactSidebar.tsx`**

Pastikan:
- `ChatThread.tsx` menghubungkan WebSocket ke `workers/realtime-hub` menggunakan token dari `/api/inbox/ws-token`, mengirim `conversation.focus` & `conversation.typing`, serta merender bubble *Internal Note* (kuning) berbeda dari balasan eksternal.
- `ContactSidebar.tsx` menampilkan badge channel, `ContactIdentity`, dan label kontak.

- [ ] **Step 2: Rangkai di `src/app/dashboard/inbox/page.tsx` dan tambahkan link di `DashboardNav.tsx`**

- [ ] **Step 3: Verifikasi lint, test suite, dan typecheck**

Run: `npm run lint; npm test`
Expected: Semua test PASS dan lint bersih.

- [ ] **Step 4: Commit**

```bash
git add src/app/dashboard/inbox src/components/inbox src/components/DashboardNav.tsx
git commit -m "feat(ui): tambah Shared Team Inbox 3-kolom real-time di /dashboard/inbox"
```
