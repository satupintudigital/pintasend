# Persona AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Satu tenant dapat memakai beberapa persona AI (system prompt, menu fallback, dan Knowledge Base berbeda) lewat satu nomor WhatsApp terpusat dan widget livechat.

**Architecture:** `AiBotConfig` tetap menjadi persona global. Persona tambahan disimpan di tabel Neon `AiPersona`. `Conversation.aiPersonaId` menyimpan ikatan persona per percakapan, dan `LivechatWidget.aiPersonaId` menyimpan persona widget. Modul murni `personaRouting.ts` menangani pencocokan kata kunci, filter KB, dan merge konfigurasi. `maybeRunAiAutoReply` memakai persona efektif tanpa mengubah alur kuota, trust level, atau audit.

**Tech Stack:** Next.js 16 App Router, TypeScript, Neon Postgres (raw SQL `@/lib/db`), Cloudflare D1 (`pintasend-chat` & `pintasend-auth`), KV cache, Vitest, Tailwind CSS, Phosphor icons.

## Global Constraints

- Jangan commit, push, deploy, atau menjalankan migrasi remote kecuali diminta pengguna.
- Jangan menambah dependency runtime baru.
- Semua teks UI tidak boleh menyebut Gemini/LLM (pakai "AI").
- Tabel `AiPersona` hanya di Neon. D1 hanya menerima kolom `Conversation.aiPersonaId` (DB `pintasend-chat`) dan `LivechatWidgetCache.aiPersonaId` (DB `pintasend-auth`).
- `AiBotConfig.isActive` tetap saklar utama AI. Persona tidak mengubah `isActive` atau `channels` global.
- Batas 20 persona per tenant. Kata kunci pemicu/eskalasi maksimal 20 item per persona.
- Semua query baru harus memakai parameter terikat (`$1`/`?1`), bukan interpolasi string.
- Referensi spec: `docs/superpowers/specs/2026-12-22-ai-personas-design.md`.

---

### Task 1: Skema, migrasi, dan sinkronisasi D1

**Files:**
- Modify: `prisma/schema.prisma` (model `Tenant`, `Conversation` sekitar baris 754-786, `LivechatWidget` sekitar baris 817-834, tambah model `AiPersona` setelah `AiBotConfig` baris 854)
- Create: `prisma/migrations/2026-12-22-ai-personas.sql`
- Create: `prisma/d1-migrations/2026-12-22-conversation-persona.sql`
- Create: `prisma/d1-migrations/2026-12-22-livechat-widget-persona.sql`
- Modify: `prisma/d1-chat-schema.sql` (`Conversation`)
- Modify: `prisma/d1-schema.sql` (`LivechatWidgetCache`)
- Modify: `workers/chat-sync/worker.js` (daftar kolom + mapper `Conversation` sekitar baris 134-141)

**Interfaces:**
- Produces: tabel `AiPersona`, kolom `Conversation.aiPersonaId`, `LivechatWidget.aiPersonaId`, `LivechatWidgetCache.aiPersonaId`.

- [ ] **Step 1: Tambah model Prisma**

Di `prisma/schema.prisma` tambahkan relasi di `model Tenant`:
```prisma
  aiPersonas          AiPersona[]
```
Di `model Conversation` tambahkan:
```prisma
  aiPersonaId        String?
  aiPersona          AiPersona? @relation(fields: [aiPersonaId], references: [id], onDelete: SetNull)
```
Di `model LivechatWidget` tambahkan:
```prisma
  aiPersonaId       String?
  aiPersona         AiPersona? @relation(fields: [aiPersonaId], references: [id], onDelete: SetNull)
```
Setelah `model AiBotConfig` tambahkan:
```prisma
model AiPersona {
  id                     String   @id @default(uuid(7))
  tenantId               String
  tenant                 Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  name                   String
  systemPrompt           String
  escalationMessage      String   @default("Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.")
  escalationKeywordsJson String   @default("[\"cs\",\"admin\",\"operator\",\"manusia\",\"komplain\"]")
  triggerKeywordsJson    String   @default("[]")
  kbCategoriesJson       String   @default("[]")
  kbEntryIdsJson         String   @default("[]")
  fallbackMenuEnabled    Boolean  @default(false)
  fallbackMenuGreeting   String   @default("")
  fallbackMenuMediaUrl   String?
  fallbackMenuMediaType  String?
  fallbackButtonsJson    String   @default("[]")
  fallbackWhatsappMode   String   @default("text_menu")
  isActive               Boolean  @default(true)
  createdAt              DateTime @default(now())
  updatedAt              DateTime @updatedAt @default(now())

  conversations   Conversation[]
  livechatWidgets LivechatWidget[]

  @@index([tenantId, isActive])
  @@index([tenantId, createdAt])
}
```

- [ ] **Step 2: Buat migrasi Neon**

`prisma/migrations/2026-12-22-ai-personas.sql`:
```sql
-- Persona AI: beberapa persona per tenant dengan prompt dan KB berbeda.
CREATE TABLE IF NOT EXISTS "AiPersona" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "systemPrompt" TEXT NOT NULL,
  "escalationMessage" TEXT NOT NULL DEFAULT 'Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.',
  "escalationKeywordsJson" TEXT NOT NULL DEFAULT '["cs","admin","operator","manusia","komplain"]',
  "triggerKeywordsJson" TEXT NOT NULL DEFAULT '[]',
  "kbCategoriesJson" TEXT NOT NULL DEFAULT '[]',
  "kbEntryIdsJson" TEXT NOT NULL DEFAULT '[]',
  "fallbackMenuEnabled" BOOLEAN NOT NULL DEFAULT false,
  "fallbackMenuGreeting" TEXT NOT NULL DEFAULT '',
  "fallbackMenuMediaUrl" TEXT,
  "fallbackMenuMediaType" TEXT,
  "fallbackButtonsJson" TEXT NOT NULL DEFAULT '[]',
  "fallbackWhatsappMode" TEXT NOT NULL DEFAULT 'text_menu',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiPersona_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiPersona_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AiPersona_tenantId_isActive_idx" ON "AiPersona"("tenantId", "isActive");
CREATE INDEX IF NOT EXISTS "AiPersona_tenantId_createdAt_idx" ON "AiPersona"("tenantId", "createdAt");

ALTER TABLE "Conversation" ADD COLUMN IF NOT EXISTS "aiPersonaId" TEXT;
ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_aiPersonaId_fkey";
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_aiPersonaId_fkey"
  FOREIGN KEY ("aiPersonaId") REFERENCES "AiPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Conversation_aiPersonaId_idx" ON "Conversation"("aiPersonaId");

ALTER TABLE "LivechatWidget" ADD COLUMN IF NOT EXISTS "aiPersonaId" TEXT;
ALTER TABLE "LivechatWidget" DROP CONSTRAINT IF EXISTS "LivechatWidget_aiPersonaId_fkey";
ALTER TABLE "LivechatWidget" ADD CONSTRAINT "LivechatWidget_aiPersonaId_fkey"
  FOREIGN KEY ("aiPersonaId") REFERENCES "AiPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "LivechatWidget_aiPersonaId_idx" ON "LivechatWidget"("aiPersonaId");
```

- [ ] **Step 3: Buat migrasi D1**

`prisma/d1-migrations/2026-12-22-conversation-persona.sql`:
```sql
-- Persona AI pada Conversation (D1 pintasend-chat).
ALTER TABLE "Conversation" ADD COLUMN "aiPersonaId" TEXT;
```
`prisma/d1-migrations/2026-12-22-livechat-widget-persona.sql`:
```sql
-- Persona AI pada cache widget livechat (D1 pintasend-auth).
ALTER TABLE "LivechatWidgetCache" ADD COLUMN "aiPersonaId" TEXT;
```

- [ ] **Step 4: Perbarui skema D1**

Di `prisma/d1-chat-schema.sql`, pada `CREATE TABLE IF NOT EXISTS "Conversation"`, setelah baris `"attributionJson" TEXT NOT NULL DEFAULT '{}',` tambahkan:
```sql
  "aiPersonaId" TEXT,
```
Di `prisma/d1-schema.sql`, pada `CREATE TABLE IF NOT EXISTS "LivechatWidgetCache"`, setelah `"isActive" INTEGER NOT NULL DEFAULT 1,` tambahkan:
```sql
  "aiPersonaId" TEXT,
```

- [ ] **Step 5: Perbarui sinkronisasi `chat-sync`**

Di `workers/chat-sync/worker.js`, tambahkan `"aiPersonaId"` ke daftar kolom `Conversation` (sekitar baris 134) dan `r.aiPersonaId ?? null` ke array nilai (sekitar baris 141), sesuai urutan kolom:
```js
      ["id", "tenantId", "channelAccountId", "contactId", "externalThreadId", "status", "priority", "assignedAgentId", "teamId", "unreadCount", "botPaused", "lastMessageAt", "lastMessagePreview", "lastDirection", "attributionJson", "aiPersonaId", "firstResponseAt", "operatorHandledAt", "resolvedAt", "snoozedUntil", "createdAt", "updatedAt"],
```
```js
        r.lastDirection ?? "incoming", r.attributionJson ?? "{}", r.aiPersonaId ?? null, r.firstResponseAt, r.operatorHandledAt ?? null, r.resolvedAt, r.snoozedUntil, r.createdAt, r.updatedAt,
```

- [ ] **Step 6: Verifikasi**

Run: `npx prisma validate`
Expected: schema valid tanpa error.
Run: `npx tsc --noEmit`
Expected: exit 0.

---

### Task 2: Modul murni `personaRouting`

**Files:**
- Create: `src/lib/ai/personaRouting.ts`
- Test: `src/lib/ai/personaRouting.test.ts`

**Interfaces:**
- Produces: `AiPersonaRecord`, `MAX_PERSONAS_PER_TENANT`, `normalizeKeywordList(values: string[]): string[]`, `matchTriggerPersona(personas: AiPersonaRecord[], text: string): AiPersonaRecord | null`, `filterKnowledgeForPersona(entries: KnowledgeEntryRecord[], persona: AiPersonaRecord): KnowledgeEntryRecord[]`, `mergeEffectiveConfig(globalConfig: AiBotConfigRecord, persona: AiPersonaRecord): AiBotConfigRecord`.

- [ ] **Step 1: Tulis test yang gagal**

`src/lib/ai/personaRouting.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  filterKnowledgeForPersona,
  matchTriggerPersona,
  mergeEffectiveConfig,
  normalizeKeywordList,
  type AiPersonaRecord,
} from "./personaRouting";
import type { AiBotConfigRecord, KnowledgeEntryRecord } from "./knowledgeStore";

function persona(overrides: Partial<AiPersonaRecord> = {}): AiPersonaRecord {
  return {
    id: "p1",
    tenantId: "t1",
    name: "Klinik",
    systemPrompt: "Prompt klinik",
    escalationMessage: "Eskalasi klinik",
    escalationKeywords: ["cs"],
    triggerKeywords: ["klinik"],
    kbCategories: [],
    kbEntryIds: [],
    fallbackMenuEnabled: false,
    fallbackMenuGreeting: "",
    fallbackMenuMediaUrl: null,
    fallbackMenuMediaType: null,
    fallbackButtons: [],
    fallbackWhatsappMode: "text_menu",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function kb(overrides: Partial<KnowledgeEntryRecord>): KnowledgeEntryRecord {
  return {
    id: "k1",
    tenantId: "t1",
    title: "Jam buka",
    category: "Umum",
    content: "Buka 08.00",
    keywords: "",
    isActive: true,
    createdBy: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const globalConfig: AiBotConfigRecord = {
  tenantId: "t1",
  isActive: true,
  personaName: "Global",
  systemPrompt: "Prompt global",
  escalationMessage: "Eskalasi global",
  escalationKeywords: ["admin"],
  channels: ["whatsapp_baileys", "livechat"],
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "Halo",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  fallbackWhatsappMode: "text_menu",
};

describe("personaRouting", () => {
  it("normalizes, lowercases, deduplicates, and limits keywords", () => {
    expect(normalizeKeywordList([" CLINIK ", "klinik", "", "PROMO"])).toEqual(["clinik", "promo"]);
    expect(normalizeKeywordList(Array.from({ length: 25 }, (_, i) => `k${i}`))).toHaveLength(20);
  });

  it("matches active persona by partial keyword case-insensitively", () => {
    const p = persona({ triggerKeywords: ["halo klinik"] });
    expect(matchTriggerPersona([p], "HALO KLINIK selamat pagi")?.id).toBe("p1");
    expect(matchTriggerPersona([p], "selamat pagi") ).toBeNull();
  });

  it("picks the longest keyword and then the older persona", () => {
    const short = persona({ id: "p-short", triggerKeywords: ["promo"], createdAt: "2026-01-01T00:00:00.000Z" });
    const long = persona({ id: "p-long", triggerKeywords: ["promo klinik"], createdAt: "2026-02-01T00:00:00.000Z" });
    expect(matchTriggerPersona([short, long], "info promo klinik")?.id).toBe("p-long");

    const older = persona({ id: "p-old", triggerKeywords: ["promo"], createdAt: "2026-01-01T00:00:00.000Z" });
    const newer = persona({ id: "p-new", triggerKeywords: ["promo"], createdAt: "2026-02-01T00:00:00.000Z" });
    expect(matchTriggerPersona([newer, older], "promo")?.id).toBe("p-old");
  });

  it("ignores inactive personas", () => {
    expect(matchTriggerPersona([persona({ isActive: false, triggerKeywords: ["klinik"] })], "klinik")).toBeNull();
  });

  it("filters active KB by categories or entry ids; empty filters mean all active", () => {
    const entries = [
      kb({ id: "k1", category: "Klinik" }),
      kb({ id: "k2", category: "Umum" }),
      kb({ id: "k3", category: "Klinik", isActive: false }),
    ];
    expect(filterKnowledgeForPersona(entries, persona()).map((e) => e.id)).toEqual(["k1", "k2"]);
    expect(filterKnowledgeForPersona(entries, persona({ kbCategories: ["klinik"] })).map((e) => e.id)).toEqual(["k1"]);
    expect(filterKnowledgeForPersona(entries, persona({ kbEntryIds: ["k2"] })).map((e) => e.id)).toEqual(["k2"]);
    expect(
      filterKnowledgeForPersona(entries, persona({ kbCategories: ["Klinik"], kbEntryIds: ["k2"] })).map((e) => e.id),
    ).toEqual(["k1", "k2"]);
  });

  it("merges persona settings over global config but keeps isActive and channels", () => {
    const merged = mergeEffectiveConfig(globalConfig, persona({ name: "Asisten Klinik", fallbackMenuEnabled: true }));
    expect(merged.personaName).toBe("Asisten Klinik");
    expect(merged.systemPrompt).toBe("Prompt klinik");
    expect(merged.isActive).toBe(true);
    expect(merged.channels).toEqual(["whatsapp_baileys", "livechat"]);
    expect(merged.fallbackMenuEnabled).toBe(true);
  });
});
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `npx vitest run src/lib/ai/personaRouting.test.ts`
Expected: FAIL karena modul `personaRouting` belum ada.

- [ ] **Step 3: Implementasi modul**

`src/lib/ai/personaRouting.ts`:
```ts
import type { FallbackButtonItem, FallbackMediaType, FallbackWhatsappMode } from "./buttonFallback";
import type { AiBotConfigRecord, KnowledgeEntryRecord } from "./knowledgeStore";

export const MAX_PERSONAS_PER_TENANT = 20;
export const MAX_KEYWORDS_PER_PERSONA = 20;

export interface AiPersonaRecord {
  id: string;
  tenantId: string;
  name: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  triggerKeywords: string[];
  kbCategories: string[];
  kbEntryIds: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: FallbackWhatsappMode;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeKeywordList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const k = raw.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= MAX_KEYWORDS_PER_PERSONA) break;
  }
  return out;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function matchTriggerPersona(personas: AiPersonaRecord[], text: string): AiPersonaRecord | null {
  const haystack = normalizeText(text);
  if (!haystack) return null;
  let best: { persona: AiPersonaRecord; length: number } | null = null;

  for (const p of personas) {
    if (!p.isActive) continue;
    let matchedLength = 0;
    for (const raw of p.triggerKeywords) {
      const keyword = normalizeText(raw);
      if (keyword && haystack.includes(keyword) && keyword.length > matchedLength) {
        matchedLength = keyword.length;
      }
    }
    if (matchedLength === 0) continue;
    if (
      !best ||
      matchedLength > best.length ||
      (matchedLength === best.length &&
        (p.createdAt < best.persona.createdAt ||
          (p.createdAt === best.persona.createdAt && p.id < best.persona.id)))
    ) {
      best = { persona: p, length: matchedLength };
    }
  }
  return best?.persona ?? null;
}

export function filterKnowledgeForPersona(
  entries: KnowledgeEntryRecord[],
  persona: AiPersonaRecord,
): KnowledgeEntryRecord[] {
  const active = entries.filter((e) => e.isActive);
  const categories = new Set(persona.kbCategories.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const ids = new Set(persona.kbEntryIds.map((id) => id.trim()).filter(Boolean));
  if (categories.size === 0 && ids.size === 0) return active;
  return active.filter(
    (e) => categories.has((e.category ?? "").trim().toLowerCase()) || ids.has(e.id),
  );
}

export function mergeEffectiveConfig(
  globalConfig: AiBotConfigRecord,
  persona: AiPersonaRecord,
): AiBotConfigRecord {
  return {
    ...globalConfig,
    personaName: persona.name,
    systemPrompt: persona.systemPrompt,
    escalationMessage: persona.escalationMessage,
    escalationKeywords: persona.escalationKeywords,
    fallbackMenuEnabled: persona.fallbackMenuEnabled,
    fallbackMenuGreeting: persona.fallbackMenuGreeting,
    fallbackMenuMediaUrl: persona.fallbackMenuMediaUrl,
    fallbackMenuMediaType: persona.fallbackMenuMediaType,
    fallbackButtons: persona.fallbackButtons,
    fallbackWhatsappMode: persona.fallbackWhatsappMode,
  };
}
```

- [ ] **Step 4: Jalankan test, pastikan lulus**

Run: `npx vitest run src/lib/ai/personaRouting.test.ts`
Expected: semua test lulus.

---

### Task 3: Penyimpanan persona (`personaStore`)

**Files:**
- Create: `src/lib/ai/personaStore.ts`
- Test: `src/lib/ai/personaStore.test.ts`

**Interfaces:**
- Consumes: `AiPersonaRecord`, `MAX_PERSONAS_PER_TENANT`, `normalizeKeywordList` from `./personaRouting`.
- Produces:
  - `PersonaInput` (field opsional: `name`, `systemPrompt`, `escalationMessage`, `escalationKeywords`, `triggerKeywords`, `kbCategories`, `kbEntryIds`, `fallbackMenuEnabled`, `fallbackMenuGreeting`, `fallbackMenuMediaUrl`, `fallbackMenuMediaType`, `fallbackButtons`, `fallbackWhatsappMode`, `isActive`)
  - `listPersonas(tenantId: string, onlyActive?: boolean): Promise<AiPersonaRecord[]>`
  - `getPersona(tenantId: string, id: string): Promise<AiPersonaRecord | null>`
  - `createPersona(tenantId: string, input: PersonaInput): Promise<AiPersonaRecord>`
  - `updatePersona(tenantId: string, id: string, patch: PersonaInput): Promise<AiPersonaRecord | null>`
  - `deletePersona(tenantId: string, id: string): Promise<boolean>`
  - `invalidatePersonaCache(tenantId: string, id?: string): Promise<void>`

- [ ] **Step 1: Tulis test yang gagal**

`src/lib/ai/personaStore.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPersona,
  deletePersona,
  getPersona,
  listPersonas,
  updatePersona,
} from "./personaStore";
import { query, queryOne } from "@/lib/db";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

const row = {
  id: "p1",
  tenantId: "t1",
  name: "Klinik",
  systemPrompt: "Prompt",
  escalationMessage: "Eskalasi",
  escalationKeywordsJson: '["cs"]',
  triggerKeywordsJson: '["klinik"]',
  kbCategoriesJson: '["Klinik"]',
  kbEntryIdsJson: '["k1"]',
  fallbackMenuEnabled: 1,
  fallbackMenuGreeting: "Halo",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtonsJson: '[{"id":"b1","label":"Info","action":"reply","replyText":"Info"}]',
  fallbackWhatsappMode: "text_menu",
  isActive: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("personaStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(kvGetRaw).mockResolvedValue(null);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
    vi.mocked(kvDelete).mockResolvedValue(undefined);
  });

  it("reads persona list from Neon and caches it", async () => {
    vi.mocked(query).mockResolvedValue([row]);
    const list = await listPersonas("t1");
    expect(list[0]).toMatchObject({ id: "p1", name: "Klinik", triggerKeywords: ["klinik"], isActive: true });
    expect(kvPutRaw).toHaveBeenCalledWith(
      "tenant:cfg:t1:ai_personas",
      expect.stringContaining('"id":"p1"'),
      3600,
    );
  });

  it("filters active personas from cached list", async () => {
    vi.mocked(kvGetRaw).mockResolvedValue(
      JSON.stringify([{ id: "p1", isActive: true }, { id: "p2", isActive: false }]),
    );
    const list = await listPersonas("t1", true);
    expect(list.map((p) => p.id)).toEqual(["p1"]);
    expect(query).not.toHaveBeenCalled();
  });

  it("creates persona, enforces max 20, and invalidates cache", async () => {
    vi.mocked(query).mockResolvedValueOnce(Array.from({ length: 20 }, (_, i) => ({ ...row, id: `p${i}` })));
    await expect(createPersona("t1", { name: "X", systemPrompt: "Y" })).rejects.toThrow("PERSONA_LIMIT");

    vi.mocked(query).mockReset();
    vi.mocked(query).mockResolvedValueOnce([]); // list before create
    vi.mocked(query).mockResolvedValueOnce([]); // INSERT
    vi.mocked(queryOne).mockResolvedValue(row);
    const created = await createPersona("t1", { name: " Klinik ", systemPrompt: "Prompt", triggerKeywords: [" KLINIK "] });
    expect(created.id).toBe("p1");
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_personas");
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_persona:p1");
  });

  it("updates persona and returns null when not found", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null);
    expect(await updatePersona("t1", "missing", { name: "Baru" })).toBeNull();

    vi.mocked(queryOne).mockResolvedValueOnce(row);
    vi.mocked(query).mockResolvedValue([]);
    const updated = await updatePersona("t1", "p1", { name: "Baru", isActive: false });
    expect(updated?.isActive).toBe(false);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_persona:p1");
  });

  it("deletes persona and invalidates cache", async () => {
    vi.mocked(query).mockResolvedValue([{ id: "p1" }]);
    expect(await deletePersona("t1", "p1")).toBe(true);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_persona:p1");
  });
});
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run: `npx vitest run src/lib/ai/personaStore.test.ts`
Expected: FAIL karena modul belum ada.

- [ ] **Step 3: Implementasi `personaStore`**

`src/lib/ai/personaStore.ts`:
```ts
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import {
  MAX_PERSONAS_PER_TENANT,
  normalizeKeywordList,
  type AiPersonaRecord,
} from "./personaRouting";
import {
  normalizeFallbackMediaType,
  parseFallbackButtons,
  sanitizeFallbackButtons,
  type FallbackButtonItem,
  type FallbackMediaType,
  type FallbackWhatsappMode,
} from "./buttonFallback";

const PERSONA_CACHE_TTL_S = 3600;
const listCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:ai_personas`;
const itemCacheKey = (tenantId: string, id: string) => `tenant:cfg:${tenantId}:ai_persona:${id}`;

export interface PersonaInput {
  name?: string;
  systemPrompt?: string;
  escalationMessage?: string;
  escalationKeywords?: string[];
  triggerKeywords?: string[];
  kbCategories?: string[];
  kbEntryIds?: string[];
  fallbackMenuEnabled?: boolean;
  fallbackMenuGreeting?: string;
  fallbackMenuMediaUrl?: string | null;
  fallbackMenuMediaType?: FallbackMediaType | null;
  fallbackButtons?: FallbackButtonItem[];
  fallbackWhatsappMode?: FallbackWhatsappMode;
  isActive?: boolean;
}

interface PersonaRow {
  id: string;
  tenantId: string;
  name: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywordsJson: string;
  triggerKeywordsJson: string;
  kbCategoriesJson: string;
  kbEntryIdsJson: string;
  fallbackMenuEnabled: boolean | number;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: string | null;
  fallbackButtonsJson: string;
  fallbackWhatsappMode: string;
  isActive: boolean | number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const DEFAULTS = {
  escalationMessage:
    "Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.",
  escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
  fallbackMenuGreeting: "",
  fallbackWhatsappMode: "text_menu" as FallbackWhatsappMode,
};

const SELECT_COLUMNS =
  'id, "tenantId", name, "systemPrompt", "escalationMessage", "escalationKeywordsJson", "triggerKeywordsJson", ' +
  '"kbCategoriesJson", "kbEntryIdsJson", "fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", ' +
  '"fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "isActive", "createdAt", "updatedAt"';

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapRow(row: PersonaRow): AiPersonaRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    systemPrompt: row.systemPrompt,
    escalationMessage: row.escalationMessage,
    escalationKeywords: parseStringArray(row.escalationKeywordsJson),
    triggerKeywords: parseStringArray(row.triggerKeywordsJson),
    kbCategories: parseStringArray(row.kbCategoriesJson),
    kbEntryIds: parseStringArray(row.kbEntryIdsJson),
    fallbackMenuEnabled: Boolean(row.fallbackMenuEnabled),
    fallbackMenuGreeting: row.fallbackMenuGreeting ?? "",
    fallbackMenuMediaUrl: row.fallbackMenuMediaUrl ?? null,
    fallbackMenuMediaType: normalizeFallbackMediaType(
      row.fallbackMenuMediaType === "video" || row.fallbackMenuMediaType === "document"
        ? row.fallbackMenuMediaType
        : row.fallbackMenuMediaType
          ? "image"
          : null,
    ),
    fallbackButtons: parseFallbackButtons(row.fallbackButtonsJson),
    fallbackWhatsappMode: row.fallbackWhatsappMode === "poll" ? "poll" : "text_menu",
    isActive: Boolean(row.isActive),
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export async function listPersonas(tenantId: string, onlyActive = false): Promise<AiPersonaRecord[]> {
  const cached = await kvGetRaw(listCacheKey(tenantId));
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as AiPersonaRecord[];
      if (Array.isArray(parsed)) {
        return onlyActive ? parsed.filter((p) => p.isActive) : parsed;
      }
    } catch {}
  }
  const rows = await query<PersonaRow>(
    `SELECT ${SELECT_COLUMNS} FROM "AiPersona" WHERE "tenantId" = $1 ORDER BY "createdAt" ASC, id ASC LIMIT 100`,
    [tenantId],
  );
  const personas = rows.map(mapRow);
  await kvPutRaw(listCacheKey(tenantId), JSON.stringify(personas), PERSONA_CACHE_TTL_S).catch(() => {});
  return onlyActive ? personas.filter((p) => p.isActive) : personas;
}

export async function getPersona(tenantId: string, id: string): Promise<AiPersonaRecord | null> {
  if (!id) return null;
  const cached = await kvGetRaw(itemCacheKey(tenantId, id));
  if (cached) {
    try {
      return JSON.parse(cached) as AiPersonaRecord;
    } catch {}
  }
  const row = await queryOne<PersonaRow>(
    `SELECT ${SELECT_COLUMNS} FROM "AiPersona" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  if (!row) return null;
  const persona = mapRow(row);
  await kvPutRaw(itemCacheKey(tenantId, id), JSON.stringify(persona), PERSONA_CACHE_TTL_S).catch(() => {});
  return persona;
}

export async function invalidatePersonaCache(tenantId: string, id?: string): Promise<void> {
  await kvDelete(listCacheKey(tenantId)).catch(() => {});
  if (id) await kvDelete(itemCacheKey(tenantId, id)).catch(() => {});
}

function buildRecord(tenantId: string, id: string, input: PersonaInput, existing?: AiPersonaRecord): AiPersonaRecord {
  const now = new Date().toISOString();
  const name = input.name !== undefined ? input.name.trim() : existing?.name ?? "";
  const systemPrompt = input.systemPrompt !== undefined ? input.systemPrompt.trim() : existing?.systemPrompt ?? "";
  if (!name || !systemPrompt) throw new Error("INVALID_PERSONA");
  const mediaTypeRaw =
    input.fallbackMenuMediaType !== undefined ? input.fallbackMenuMediaType : existing?.fallbackMenuMediaType ?? null;
  return {
    id,
    tenantId,
    name: name.slice(0, 80),
    systemPrompt: systemPrompt.slice(0, 8000),
    escalationMessage:
      input.escalationMessage !== undefined
        ? input.escalationMessage.trim()
        : existing?.escalationMessage ?? DEFAULTS.escalationMessage,
    escalationKeywords: normalizeKeywordList(
      input.escalationKeywords !== undefined
        ? input.escalationKeywords
        : existing?.escalationKeywords ?? DEFAULTS.escalationKeywords,
    ),
    triggerKeywords: normalizeKeywordList(
      input.triggerKeywords !== undefined ? input.triggerKeywords : existing?.triggerKeywords ?? [],
    ),
    kbCategories: (input.kbCategories !== undefined ? input.kbCategories : existing?.kbCategories ?? [])
      .map((c) => c.trim())
      .filter(Boolean),
    kbEntryIds: (input.kbEntryIds !== undefined ? input.kbEntryIds : existing?.kbEntryIds ?? [])
      .map((c) => c.trim())
      .filter(Boolean),
    fallbackMenuEnabled:
      input.fallbackMenuEnabled !== undefined
        ? input.fallbackMenuEnabled
        : existing?.fallbackMenuEnabled ?? false,
    fallbackMenuGreeting:
      input.fallbackMenuGreeting !== undefined
        ? input.fallbackMenuGreeting.trim().slice(0, 500)
        : existing?.fallbackMenuGreeting ?? DEFAULTS.fallbackMenuGreeting,
    fallbackMenuMediaUrl:
      input.fallbackMenuMediaUrl !== undefined
        ? input.fallbackMenuMediaUrl?.trim() || null
        : existing?.fallbackMenuMediaUrl ?? null,
    fallbackMenuMediaType: mediaTypeRaw,
    fallbackButtons: sanitizeFallbackButtons(
      input.fallbackButtons !== undefined ? input.fallbackButtons : existing?.fallbackButtons ?? [],
    ),
    fallbackWhatsappMode:
      input.fallbackWhatsappMode !== undefined
        ? input.fallbackWhatsappMode
        : existing?.fallbackWhatsappMode ?? DEFAULTS.fallbackWhatsappMode,
    isActive: input.isActive !== undefined ? input.isActive : existing?.isActive ?? true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export async function createPersona(tenantId: string, input: PersonaInput): Promise<AiPersonaRecord> {
  const existingList = await listPersonas(tenantId);
  if (existingList.length >= MAX_PERSONAS_PER_TENANT) throw new Error("PERSONA_LIMIT");
  const id = uuidv7();
  const record = buildRecord(tenantId, id, input);
  const now = new Date().toISOString();
  await query(
    'INSERT INTO "AiPersona" (id, "tenantId", name, "systemPrompt", "escalationMessage", "escalationKeywordsJson", ' +
      '"triggerKeywordsJson", "kbCategoriesJson", "kbEntryIdsJson", "fallbackMenuEnabled", "fallbackMenuGreeting", ' +
      '"fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "isActive", ' +
      '"createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
    [
      record.id,
      record.tenantId,
      record.name,
      record.systemPrompt,
      record.escalationMessage,
      JSON.stringify(record.escalationKeywords),
      JSON.stringify(record.triggerKeywords),
      JSON.stringify(record.kbCategories),
      JSON.stringify(record.kbEntryIds),
      record.fallbackMenuEnabled,
      record.fallbackMenuGreeting,
      record.fallbackMenuMediaUrl,
      record.fallbackMenuMediaType,
      JSON.stringify(record.fallbackButtons),
      record.fallbackWhatsappMode,
      record.isActive,
      now,
      now,
    ],
  );
  await invalidatePersonaCache(tenantId, id);
  return record;
}

export async function updatePersona(
  tenantId: string,
  id: string,
  patch: PersonaInput,
): Promise<AiPersonaRecord | null> {
  const current = await getPersona(tenantId, id);
  if (!current) return null;
  const record = buildRecord(tenantId, id, patch, current);
  await query(
    'UPDATE "AiPersona" SET name = $1, "systemPrompt" = $2, "escalationMessage" = $3, ' +
      '"escalationKeywordsJson" = $4, "triggerKeywordsJson" = $5, "kbCategoriesJson" = $6, "kbEntryIdsJson" = $7, ' +
      '"fallbackMenuEnabled" = $8, "fallbackMenuGreeting" = $9, "fallbackMenuMediaUrl" = $10, ' +
      '"fallbackMenuMediaType" = $11, "fallbackButtonsJson" = $12, "fallbackWhatsappMode" = $13, ' +
      '"isActive" = $14, "updatedAt" = $15 WHERE id = $16 AND "tenantId" = $17',
    [
      record.name,
      record.systemPrompt,
      record.escalationMessage,
      JSON.stringify(record.escalationKeywords),
      JSON.stringify(record.triggerKeywords),
      JSON.stringify(record.kbCategories),
      JSON.stringify(record.kbEntryIds),
      record.fallbackMenuEnabled,
      record.fallbackMenuGreeting,
      record.fallbackMenuMediaUrl,
      record.fallbackMenuMediaType,
      JSON.stringify(record.fallbackButtons),
      record.fallbackWhatsappMode,
      record.isActive,
      record.updatedAt,
      id,
      tenantId,
    ],
  );
  await invalidatePersonaCache(tenantId, id);
  return record;
}

export async function deletePersona(tenantId: string, id: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'DELETE FROM "AiPersona" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  if (rows.length === 0) return false;
  await invalidatePersonaCache(tenantId, id);
  return true;
}
```

Catatan: cek signature `parseFallbackButtons` dan `normalizeFallbackMediaType` di `buttonFallback.ts` sebelum menulis; bila `parseFallbackButtons` menerima string JSON langsung, pakai sesuai signature yang ada. Bila `sanitizeFallbackButtons` membutuhkan input array, kode di atas sudah sesuai.

- [ ] **Step 4: Jalankan test, pastikan lulus**

Run: `npx vitest run src/lib/ai/personaStore.test.ts`
Expected: semua test lulus.

---

### Task 4: Persona pada widget livechat

**Files:**
- Modify: `src/lib/inbox/livechatStore.ts`
- Modify: `src/app/api/channels/livechat/route.ts`
- Test: `src/lib/inbox/livechatStore.test.ts`
- Test: `src/app/api/channels/livechat/route.test.ts` (baru)

**Interfaces:**
- Consumes: `getPersona` dari `@/lib/ai/personaStore`.
- Produces: `LivechatWidgetConfig.aiPersonaId: string | null`, `getLivechatWidgetByChannelAccountId(channelAccountId: string): Promise<LivechatWidgetConfig | null>`.

- [ ] **Step 1: Perbarui `livechatStore.ts`**

Ubah `LivechatWidgetConfig`:
```ts
export interface LivechatWidgetConfig {
  tenantId: string;
  channelAccountId: string;
  widgetKey: string;
  allowedDomains: string[];
  theme: Record<string, unknown>;
  preChatForm: Record<string, unknown>;
  offlineMessage: string;
  isActive: boolean;
  aiPersonaId: string | null;
}
```
Tambahkan `aiPersonaId: string | null;` ke `RawWidgetRow`, dan di `mapWidgetRow`:
```ts
    aiPersonaId: row.aiPersonaId ?? null,
```
Di semua `SELECT` (`LivechatWidgetCache` dan `LivechatWidget`), tambahkan kolom `"aiPersonaId"` ke daftar kolom. Di `syncLivechatWidgetToD1`, tambahkan kolom `"aiPersonaId"` ke `INSERT` dan `ON CONFLICT DO UPDATE`, serta nilai `config.aiPersonaId` di array parameter (urutan sesuai kolom sebelum `"updatedAt"`).

Tambahkan cache key dan helper:
```ts
const widgetByChannelKey = (channelAccountId: string) => `tenant:cfg:widget:ca:${channelAccountId}`;

export async function getLivechatWidgetByChannelAccountId(
  channelAccountId: string,
): Promise<LivechatWidgetConfig | null> {
  if (!channelAccountId) return null;
  const raw = await kvGetRaw(widgetByChannelKey(channelAccountId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: LivechatWidgetConfig; ts?: number };
      if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < WIDGET_KV_TTL_S * 1000) {
        return parsed.v;
      }
    } catch {}
  }
  try {
    const d1Row = await queryD1One<RawWidgetRow>(
      'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
        'FROM "LivechatWidgetCache" WHERE "channelAccountId" = ? LIMIT 1',
      [channelAccountId],
    );
    if (d1Row) {
      const config = mapWidgetRow(d1Row);
      await kvPutRaw(widgetByChannelKey(channelAccountId), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
      return config;
    }
  } catch {}
  const neonRow = await queryOne<RawWidgetRow>(
    'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
      'FROM "LivechatWidget" WHERE "channelAccountId" = $1 LIMIT 1',
    [channelAccountId],
  );
  if (!neonRow) return null;
  const config = mapWidgetRow(neonRow);
  await kvPutRaw(widgetByChannelKey(channelAccountId), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
  return config;
}
```
Di `syncLivechatWidgetToD1`, setelah `kvPutRaw(widgetCacheKey(...))`, tambahkan:
```ts
  await kvPutRaw(
    widgetByChannelKey(config.channelAccountId),
    JSON.stringify({ v: config, ts: Date.now() }),
    WIDGET_KV_TTL_S,
  ).catch(() => {});
```

- [ ] **Step 2: Perbarui route `/api/channels/livechat`**

Di GET, tambahkan `lw."aiPersonaId"` ke `SELECT`, ke `LivechatWidgetRow` (`aiPersonaId: string | null`), dan ke objek `data` response:
```ts
        aiPersonaId: row.aiPersonaId ?? null,
```
Di PUT, tambahkan import `getPersona` dari `@/lib/ai/personaStore`, lalu:
- Tambah `aiPersonaId?: unknown` ke tipe body.
- Setelah parsing body, tambahkan:
```ts
  let aiPersonaId: string | null = null;
  if (raw.aiPersonaId !== undefined && raw.aiPersonaId !== null && raw.aiPersonaId !== "") {
    if (typeof raw.aiPersonaId !== "string") {
      return Response.json({ error: "Persona AI tidak valid" }, { status: 400 });
    }
    const persona = await getPersona(principal.tenantId, raw.aiPersonaId).catch(() => null);
    if (!persona) {
      return Response.json({ error: "Persona AI tidak ditemukan pada tenant ini" }, { status: 400 });
    }
    aiPersonaId = persona.id;
  }
```
- Query existing juga ambil `aiPersonaId` (boleh tidak perlu); UPDATE `LivechatWidget` tambahkan `"aiPersonaId" = $6` dan geser parameter `updatedAt`/`id`/`tenantId`; INSERT tambahkan kolom `"aiPersonaId"` dan parameter `aiPersonaId`.
- Objek `config` tambahkan `aiPersonaId`.

- [ ] **Step 3: Perbarui test livechatStore**

Di `src/lib/inbox/livechatStore.test.ts`, tambahkan `aiPersonaId: null` ke objek hasil yang diharapkan dan fixture baris, lalu tambahkan test:
```ts
  it("reads widget persona from D1 cache by channelAccountId", async () => {
    vi.mocked(queryD1One).mockResolvedValue({
      widgetKey: "lc_3",
      tenantId: "t3",
      channelAccountId: "ca3",
      allowedDomainsJson: "[]",
      themeJson: "{}",
      preChatFormJson: "{}",
      offlineMessage: "",
      isActive: 1,
      aiPersonaId: "p1",
    });
    const res = await getLivechatWidgetByChannelAccountId("ca3");
    expect(res?.aiPersonaId).toBe("p1");
  });
```
Import `getLivechatWidgetByChannelAccountId` di file test.

- [ ] **Step 4: Buat test route livechat**

`src/app/api/channels/livechat/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { syncLivechatWidgetToD1 } from "@/lib/inbox/livechatStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ getPersona: vi.fn() }));
vi.mock("@/lib/inbox/livechatStore", () => ({
  syncLivechatWidgetToD1: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;

function putReq(body: unknown): Request {
  return new Request("http://localhost/api/channels/livechat", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/channels/livechat persona", () => {
  beforeEach(() => vi.clearAllMocks());

  it("PUT rejects unknown persona", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue(null);
    const res = await PUT(putReq({ name: "Web", aiPersonaId: "p-x" }));
    expect(res.status).toBe(400);
  });

  it("PUT saves persona id and syncs widget", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue({ id: "p1" } as never);
    vi.mocked(queryOne).mockResolvedValue({
      id: "w1",
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
    } as never);
    vi.mocked(query).mockResolvedValue([] as never);
    const res = await PUT(putReq({ name: "Web", aiPersonaId: "p1" }));
    expect(res.status).toBe(200);
    expect(syncLivechatWidgetToD1).toHaveBeenCalledWith(
      expect.objectContaining({ aiPersonaId: "p1" }),
    );
  });
});
```

- [ ] **Step 5: Jalankan test**

Run: `npx vitest run src/lib/inbox/livechatStore.test.ts src/app/api/channels/livechat/route.test.ts`
Expected: semua lulus.

---

### Task 5: Penyimpanan persona percakapan + API ganti persona

**Files:**
- Modify: `src/lib/inbox/conversationStore.ts`
- Create: `src/app/api/inbox/conversations/[id]/persona/route.ts`
- Create: `src/app/api/inbox/personas/route.ts`
- Test: `src/app/api/inbox/conversations/[id]/persona/route.test.ts`

**Interfaces:**
- Produces:
  - `ConversationRow.aiPersonaId?: string | null`
  - `setConversationPersona(input: { tenantId: string; conversationId: string; personaId: string | null }): Promise<boolean>`
  - `PATCH /api/inbox/conversations/[id]/persona` body `{ personaId: string | null }`
  - `GET /api/inbox/personas` → `{ ok: true, data: Array<{ id: string; name: string; isActive: boolean }> }`

- [ ] **Step 1: Perbarui `conversationStore.ts`**

Tambahkan `aiPersonaId?: string | null;` ke `ConversationRow`. Di semua `SELECT` `Conversation` pada `resolveOrCreateConversation` (D1 dan Neon, empat query), tambahkan `"aiPersonaId"` ke daftar kolom. `INSERT` tidak perlu diubah karena kolom nullable.

Tambahkan fungsi:
```ts
export async function setConversationPersona(input: {
  tenantId: string;
  conversationId: string;
  personaId: string | null;
}): Promise<boolean> {
  const d1 = await getChatD1();
  if (d1) {
    const changed = await changesChatD1(
      'UPDATE "Conversation" SET "aiPersonaId" = ?1, "updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
      [input.personaId, new Date().toISOString(), input.conversationId, input.tenantId],
      d1,
    );
    if (changed > 0) {
      await query(
        'UPDATE "Conversation" SET "aiPersonaId" = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
        [input.personaId, input.conversationId, input.tenantId],
      ).catch(() => {});
      return true;
    }
    return false;
  }
  const rows = await query<{ id: string }>(
    'UPDATE "Conversation" SET "aiPersonaId" = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3 RETURNING id',
    [input.personaId, input.conversationId, input.tenantId],
  );
  return rows.length > 0;
}
```

- [ ] **Step 2: Buat route ganti persona**

`src/app/api/inbox/conversations/[id]/persona/route.ts`:
```ts
import { canViewConversation, forbidden } from "@/lib/abac";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { getPersona } from "@/lib/ai/personaStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const body = (await req.json().catch(() => null)) as { personaId?: unknown } | null;
  if (!body || !("personaId" in body)) {
    return Response.json({ error: "personaId wajib diisi (boleh null)" }, { status: 400 });
  }
  const personaIdRaw = body.personaId;
  if (personaIdRaw !== null && typeof personaIdRaw !== "string") {
    return Response.json({ error: "personaId tidak valid" }, { status: 400 });
  }
  const personaId = typeof personaIdRaw === "string" && personaIdRaw.trim() ? personaIdRaw.trim() : null;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{ id: string; tenantId: string; assignedAgentId: string | null; teamId: string | null }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<{ id: string; tenantId: string; assignedAgentId: string | null; teamId: string | null }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
          [id, principal.tenantId],
        );
    if (!conv) return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    if (personaId) {
      const persona = await getPersona(principal.tenantId, personaId);
      if (!persona) return Response.json({ error: "Persona tidak ditemukan" }, { status: 400 });
    }

    const ok = await setConversationPersona({
      tenantId: principal.tenantId,
      conversationId: id,
      personaId,
    });
    if (!ok) return Response.json({ error: "Gagal menyimpan persona percakapan" }, { status: 500 });

    return Response.json({ ok: true, data: { conversationId: id, personaId } });
  } catch (err) {
    console.error("PATCH conversation persona:", err);
    return Response.json({ error: "Gagal mengganti persona percakapan" }, { status: 500 });
  }
}
```
- [ ] **Step 3: Buat route daftar persona untuk Inbox**

`src/app/api/inbox/personas/route.ts`:
```ts
import { listPersonas } from "@/lib/ai/personaStore";
import { requireInboxPrincipal } from "../_access";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  try {
    const personas = await listPersonas(authResult.principal.tenantId);
    return Response.json({
      ok: true,
      data: personas.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive })),
    });
  } catch (err) {
    console.error("GET /api/inbox/personas:", err);
    return Response.json({ error: "Gagal memuat persona" }, { status: 500 });
  }
}
```

- [ ] **Step 4: Tulis test route persona percakapan**

`src/app/api/inbox/conversations/[id]/persona/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";
import { auth } from "@/lib/auth";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { getPersona } from "@/lib/ai/personaStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn(), queryChatD1One: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ getPersona: vi.fn() }));
vi.mock("@/lib/inbox/conversationStore", () => ({ setConversationPersona: vi.fn() }));
vi.mock("@/lib/inbox/memberAccess", () => ({
  readMemberAccessCache: vi.fn().mockResolvedValue(null),
  writeMemberAccessCache: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;

function req(body: unknown): Request {
  return new Request("http://localhost/api/inbox/conversations/c1/persona", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ id: "c1" }) };

describe("PATCH /api/inbox/conversations/[id]/persona", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(req({ personaId: "p1" }), ctx);
    expect(res.status).toBe(401);
  });

  it("rejects persona from another tenant", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(null as never);
    vi.mocked(queryChatD1One).mockResolvedValue(undefined as never);
    const { queryOne } = await import("@/lib/db");
    vi.mocked(queryOne).mockResolvedValue({ id: "c1", tenantId: "t1", assignedAgentId: null, teamId: null } as never);
    vi.mocked(getPersona).mockResolvedValue(null);
    const res = await PATCH(req({ personaId: "p-other" }), ctx);
    expect(res.status).toBe(400);
    expect(setConversationPersona).not.toHaveBeenCalled();
  });

  it("sets persona null and returns ok", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(null as never);
    const { queryOne } = await import("@/lib/db");
    vi.mocked(queryOne).mockResolvedValue({ id: "c1", tenantId: "t1", assignedAgentId: null, teamId: null } as never);
    vi.mocked(setConversationPersona).mockResolvedValue(true);
    const res = await PATCH(req({ personaId: null }), ctx);
    expect(res.status).toBe(200);
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: null,
    });
  });
});
```

- [ ] **Step 5: Jalankan test**

Run: `npx vitest run src/app/api/inbox/conversations/[id]/persona/route.test.ts`
Expected: semua lulus.

---

### Task 6: Resolver persona + integrasi auto-reply

**Files:**
- Create: `src/lib/ai/personaResolver.ts`
- Modify: `src/lib/ai/autoResponder.ts`
- Test: `src/lib/ai/personaResolver.test.ts`
- Test: `src/lib/ai/autoResponder.test.ts`

**Interfaces:**
- Consumes: `listPersonas`, `getPersona`; `matchTriggerPersona`, `mergeEffectiveConfig`, `filterKnowledgeForPersona`, `AiPersonaRecord`; `getLivechatWidgetByChannelAccountId`; `setConversationPersona`.
- Produces:
  - `resolvePersonaForAutoReply(input: ResolvePersonaInput, globalConfig: AiBotConfigRecord): Promise<{ persona: AiPersonaRecord | null; effectiveConfig: AiBotConfigRecord }>`
  - `AutoReplyInput.aiPersonaId?: string | null`
  - `generateKnowledgeReplyPreview` menerima `persona?: AiPersonaRecord | null`.

- [ ] **Step 1: Tulis test resolver**

`src/lib/ai/personaResolver.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePersonaForAutoReply } from "./personaResolver";
import { getPersona, listPersonas } from "./personaStore";
import { getLivechatWidgetByChannelAccountId } from "@/lib/inbox/livechatStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import type { AiBotConfigRecord } from "./knowledgeStore";
import type { AiPersonaRecord } from "./personaRouting";

vi.mock("./personaStore", () => ({ getPersona: vi.fn(), listPersonas: vi.fn() }));
vi.mock("@/lib/inbox/livechatStore", () => ({ getLivechatWidgetByChannelAccountId: vi.fn() }));
vi.mock("@/lib/inbox/conversationStore", () => ({ setConversationPersona: vi.fn().mockResolvedValue(true) }));

const globalConfig: AiBotConfigRecord = {
  tenantId: "t1",
  isActive: true,
  personaName: "Global",
  systemPrompt: "Global",
  escalationMessage: "Eskalasi",
  escalationKeywords: ["cs"],
  channels: ["whatsapp_baileys", "livechat"],
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  fallbackWhatsappMode: "text_menu",
};

function persona(overrides: Partial<AiPersonaRecord> = {}): AiPersonaRecord {
  return {
    id: "p1",
    tenantId: "t1",
    name: "Klinik",
    systemPrompt: "Prompt klinik",
    escalationMessage: "Eskalasi",
    escalationKeywords: ["cs"],
    triggerKeywords: ["klinik"],
    kbCategories: [],
    kbEntryIds: [],
    fallbackMenuEnabled: false,
    fallbackMenuGreeting: "",
    fallbackMenuMediaUrl: null,
    fallbackMenuMediaType: null,
    fallbackButtons: [],
    fallbackWhatsappMode: "text_menu",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const base = {
  tenantId: "t1",
  conversationId: "c1",
  channelType: "whatsapp_baileys",
  channelAccountId: "ca1",
  boundPersonaId: null as string | null,
  incomingText: "halo",
};

describe("resolvePersonaForAutoReply", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses bound active persona without matching keywords", async () => {
    vi.mocked(getPersona).mockResolvedValue(persona());
    const res = await resolvePersonaForAutoReply({ ...base, boundPersonaId: "p1" }, globalConfig);
    expect(res.persona?.id).toBe("p1");
    expect(res.effectiveConfig.personaName).toBe("Klinik");
    expect(listPersonas).not.toHaveBeenCalled();
    expect(setConversationPersona).not.toHaveBeenCalled();
  });

  it("falls back to global when bound persona is missing or inactive", async () => {
    vi.mocked(getPersona).mockResolvedValue(persona({ isActive: false }));
    const res = await resolvePersonaForAutoReply({ ...base, boundPersonaId: "p1" }, globalConfig);
    expect(res.persona).toBeNull();
    expect(res.effectiveConfig.personaName).toBe("Global");
  });

  it("binds livechat conversation to widget persona", async () => {
    vi.mocked(getLivechatWidgetByChannelAccountId).mockResolvedValue({ aiPersonaId: "p1" } as never);
    vi.mocked(getPersona).mockResolvedValue(persona());
    const res = await resolvePersonaForAutoReply({ ...base, channelType: "livechat" }, globalConfig);
    expect(res.persona?.id).toBe("p1");
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: "p1",
    });
  });

  it("binds WhatsApp conversation when trigger keyword matches and otherwise uses global", async () => {
    vi.mocked(listPersonas).mockResolvedValue([persona()]);
    const matched = await resolvePersonaForAutoReply({ ...base, incomingText: "info klinik" }, globalConfig);
    expect(matched.persona?.id).toBe("p1");
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: "p1",
    });

    vi.mocked(setConversationPersona).mockClear();
    const plain = await resolvePersonaForAutoReply({ ...base, incomingText: "halo" }, globalConfig);
    expect(plain.persona).toBeNull();
    expect(setConversationPersona).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Implementasi `personaResolver.ts`**

```ts
import { getLivechatWidgetByChannelAccountId } from "@/lib/inbox/livechatStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import type { AiBotConfigRecord } from "./knowledgeStore";
import { getPersona, listPersonas } from "./personaStore";
import {
  matchTriggerPersona,
  mergeEffectiveConfig,
  type AiPersonaRecord,
} from "./personaRouting";

export interface ResolvePersonaInput {
  tenantId: string;
  conversationId: string;
  channelType: string;
  channelAccountId: string;
  boundPersonaId: string | null;
  incomingText: string;
}

export interface ResolvedPersona {
  persona: AiPersonaRecord | null;
  effectiveConfig: AiBotConfigRecord;
}

async function bindPersona(
  input: ResolvePersonaInput,
  persona: AiPersonaRecord,
  globalConfig: AiBotConfigRecord,
): Promise<ResolvedPersona> {
  await setConversationPersona({
    tenantId: input.tenantId,
    conversationId: input.conversationId,
    personaId: persona.id,
  }).catch(() => {});
  return { persona, effectiveConfig: mergeEffectiveConfig(globalConfig, persona) };
}

export async function resolvePersonaForAutoReply(
  input: ResolvePersonaInput,
  globalConfig: AiBotConfigRecord,
): Promise<ResolvedPersona> {
  const globalResult: ResolvedPersona = { persona: null, effectiveConfig: globalConfig };

  if (input.boundPersonaId) {
    const bound = await getPersona(input.tenantId, input.boundPersonaId).catch(() => null);
    if (bound && bound.isActive) {
      return { persona: bound, effectiveConfig: mergeEffectiveConfig(globalConfig, bound) };
    }
    console.warn(
      "ai persona terikat tidak valid/nonaktif; memakai persona global:",
      input.tenantId,
      input.boundPersonaId,
    );
    return globalResult;
  }

  if (input.channelType === "livechat") {
    const widget = await getLivechatWidgetByChannelAccountId(input.channelAccountId).catch(() => null);
    if (widget?.aiPersonaId) {
      const persona = await getPersona(input.tenantId, widget.aiPersonaId).catch(() => null);
      if (persona && persona.isActive) return bindPersona(input, persona, globalConfig);
    }
    return globalResult;
  }

  if (input.channelType === "whatsapp_baileys") {
    const personas = await listPersonas(input.tenantId, true).catch(() => []);
    const matched = matchTriggerPersona(personas, input.incomingText);
    if (matched) return bindPersona(input, matched, globalConfig);
  }

  return globalResult;
}
```

- [ ] **Step 3: Integrasi `autoResponder.ts`**

1) `AutoReplyInput` tambahkan `aiPersonaId?: string | null;` dan impor:
```ts
import { filterKnowledgeForPersona, type AiPersonaRecord } from "./personaRouting";
import { resolvePersonaForAutoReply } from "./personaResolver";
```
2) `generateKnowledgeReplyPreview` input tambah `persona?: AiPersonaRecord | null;`, lalu ubah blok awal:
```ts
  const [baseConfig, allEntries, spendCap] = await Promise.all([
    getAiBotConfig(input.tenantId),
    listKnowledgeEntries(input.tenantId, true),
    checkTenantSpendCap(input.tenantId).catch(() => ({ allowed: true })),
  ]);
  const config = input.persona
    ? mergeEffectiveConfig(baseConfig, input.persona)
    : baseConfig;
  const entries = input.persona
    ? filterKnowledgeForPersona(allEntries, input.persona)
    : allEntries;
```
Ganti `selectRelevantKnowledge(allEntries, ...)` menjadi `selectRelevantKnowledge(entries, ...)`.
Import `mergeEffectiveConfig`.
3) Di `maybeRunAiAutoReply`, setelah `const config = await getAiBotConfig(input.tenantId);` tambahkan:
```ts
  const resolved = await resolvePersonaForAutoReply(
    {
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      channelType: input.channelType,
      channelAccountId: input.channelAccountId,
      boundPersonaId: input.aiPersonaId ?? null,
      incomingText: text,
    },
    config,
  );
  const effectiveConfig = resolved.effectiveConfig;
```
Lalu ganti semua pemakaian `config.` setelah baris itu (cek `aiAllowed`, fallback menu, `matchesEscalationKeyword`, `escalationMessage`) menjadi `effectiveConfig.`. Panggilan `generateKnowledgeReplyPreview` tambahkan `persona: resolved.persona`.

- [ ] **Step 4: Perbarui test autoResponder**

Di `src/lib/ai/autoResponder.test.ts`:
- Tambahkan mock modul:
```ts
vi.mock("./personaResolver", () => ({
  resolvePersonaForAutoReply: vi.fn(async (_input, config) => ({ persona: null, effectiveConfig: config })),
}));
```
- Import `resolvePersonaForAutoReply` from `./personaResolver` dan `mergeEffectiveConfig` from `./personaRouting` (bila perlu).
- Tambahkan `aiPersonaId: null` ke `baseInput`.
- Tambahkan test baru:
```ts
  it("uses persona config and filtered KB when persona is resolved", async () => {
    const persona = {
      id: "p1", tenantId: "t1", name: "Klinik", systemPrompt: "Prompt klinik",
      escalationMessage: "Eskalasi klinik", escalationKeywords: ["cs"],
      triggerKeywords: ["klinik"], kbCategories: ["Klinik"], kbEntryIds: [],
      fallbackMenuEnabled: false, fallbackMenuGreeting: "", fallbackMenuMediaUrl: null,
      fallbackMenuMediaType: null, fallbackButtons: [], fallbackWhatsappMode: "text_menu",
      isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    } as never;
    vi.mocked(getAiBotConfig).mockResolvedValueOnce({
      tenantId: "t1", isActive: true, personaName: "Global", systemPrompt: "Global",
      escalationMessage: "Eskalasi", escalationKeywords: [], channels: ["livechat"],
      fallbackMenuEnabled: false, fallbackMenuGreeting: "", fallbackMenuMediaUrl: null,
      fallbackMenuMediaType: null, fallbackButtons: [], fallbackWhatsappMode: "text_menu",
    });
    vi.mocked(listKnowledgeEntries).mockResolvedValueOnce([
      { id: "k1", tenantId: "t1", title: "Jam Klinik", category: "Klinik", content: "Buka 08.00", keywords: "", isActive: true, createdBy: null, createdAt: "", updatedAt: "" },
      { id: "k2", tenantId: "t1", title: "Umum", category: "Umum", content: "Lain", keywords: "", isActive: true, createdBy: null, createdAt: "", updatedAt: "" },
    ]);
    const { resolvePersonaForAutoReply } = await import("./personaResolver");
    vi.mocked(resolvePersonaForAutoReply).mockResolvedValueOnce({
      persona,
      effectiveConfig: {
        tenantId: "t1", isActive: true, personaName: "Klinik", systemPrompt: "Prompt klinik",
        escalationMessage: "Eskalasi klinik", escalationKeywords: ["cs"], channels: ["livechat"],
        fallbackMenuEnabled: false, fallbackMenuGreeting: "", fallbackMenuMediaUrl: null,
        fallbackMenuMediaType: null, fallbackButtons: [], fallbackWhatsappMode: "text_menu",
      },
    });
    vi.mocked(getChannelAdapter).mockReturnValue({ type: "livechat", normalizeInbound: vi.fn(), sendMessage: vi.fn().mockResolvedValue({ status: "sent", externalMessageId: "m1" }) });
    vi.mocked(callGeminiJson).mockResolvedValueOnce({
      ok: true, model: "m", usage: {}, latencyMs: 1,
      data: { reply: "Buka 08.00", shouldEscalate: false, isOffTopic: false, leadCapture: null },
    } as never);
    const res = await maybeRunAiAutoReply({ ...baseInput, aiPersonaId: "p1" });
    expect(res.handled).toBe(true);
    const prompt = vi.mocked(callGeminiJson).mock.calls[0][0].prompt as string;
    expect(prompt).toContain("Persona: Klinik");
    expect(prompt).toContain("Jam Klinik");
  });
```
Perhatikan: test autoResponder yang sudah ada memakai `getAiBotConfig` mock per-test; karena resolver dimock mengembalikan `effectiveConfig: config`, semua test lama harus tetap lulus. Jika ada test yang mengharapkan `resolvePersonaForAutoReply` tidak dipanggil saat `assignedAgentId` terisi, tetap aman karena resolver dipanggil setelah guard awal.

- [ ] **Step 5: Jalankan test**

Run: `npx vitest run src/lib/ai/personaResolver.test.ts src/lib/ai/autoResponder.test.ts`
Expected: semua lulus.

---

### Task 7: Caller auto-reply mengirim `aiPersonaId`

**Files:**
- Modify: `src/app/api/webhooks/gateway/route.ts` (panggilan `maybeRunAiAutoReply` sekitar baris 574 dan 766)
- Modify: `src/lib/channels/livechat.ts` (panggilan sekitar baris 181)
- Test: `src/app/api/webhooks/gateway/route.test.ts`

**Interfaces:**
- Consumes: `ConversationRow.aiPersonaId` dari Task 5; `AutoReplyInput.aiPersonaId` dari Task 6.

- [ ] **Step 1: Perbarui tiga caller**

Di `gateway/route.ts` dua panggilan `maybeRunAiAutoReply({...})`, tambahkan:
```ts
              aiPersonaId: conv.aiPersonaId ?? null,
```
Di `src/lib/channels/livechat.ts`, panggilan `maybeRunAiAutoReply({...})` tambahkan:
```ts
      aiPersonaId: conversation.aiPersonaId ?? null,
```

- [ ] **Step 2: Verifikasi query percakapan menyertakan kolom**

Pastikan `resolveOrCreateConversation` (Task 5) mengembalikan `aiPersonaId`. Di `gateway/route.ts`, `conv` berasal dari `resolveOrCreateConversation` sehingga otomatis punya kolom itu. Di `livechat.ts`, `conversation` juga dari fungsi yang sama.

- [ ] **Step 3: Jalankan test terkait**

Run: `npx vitest run src/app/api/webhooks/gateway/route.test.ts src/lib/channels/livechat.test.ts`
Expected: test yang relevan lulus. Tiga test `session.restriction` yang sudah gagal sebelumnya bukan regresi.

---

### Task 8: API CRUD persona

**Files:**
- Create: `src/lib/ai/personaInput.ts`
- Test: `src/lib/ai/personaInput.test.ts`
- Create: `src/app/api/bot/personas/route.ts`
- Create: `src/app/api/bot/personas/[id]/route.ts`
- Test: `src/app/api/bot/personas/route.test.ts`
- Test: `src/app/api/bot/personas/[id]/route.test.ts`

**Interfaces:**
- Consumes: `listPersonas`, `getPersona`, `createPersona`, `updatePersona`, `deletePersona`, `PersonaInput`; `listKnowledgeEntries`.
- Produces:
  - `parsePersonaPayload(raw: unknown, opts: { requireCore: boolean; validCategories: Set<string>; validEntryIds: Set<string> }): { ok: true; data: PersonaInput } | { ok: false; error: string }`
  - `GET/POST /api/bot/personas`, `PATCH/DELETE /api/bot/personas/[id]`.

- [ ] **Step 1: Tulis test parser**

`src/lib/ai/personaInput.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { parsePersonaPayload } from "./personaInput";

const opts = {
  requireCore: true,
  validCategories: new Set(["Klinik", "Umum"]),
  validEntryIds: new Set(["k1"]),
};

describe("parsePersonaPayload", () => {
  it("accepts a valid persona", () => {
    const res = parsePersonaPayload(
      {
        name: " Klinik ",
        systemPrompt: " Prompt klinik ",
        triggerKeywords: [" KLINIK ", "klinik", ""],
        kbCategories: ["Klinik"],
        kbEntryIds: ["k1"],
      },
      opts,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.name).toBe("Klinik");
      expect(res.data.triggerKeywords).toEqual(["klinik"]);
    }
  });

  it("rejects missing core fields", () => {
    expect(parsePersonaPayload({ name: "", systemPrompt: "x" }, opts).ok).toBe(false);
    expect(parsePersonaPayload({ name: "X", systemPrompt: "" }, opts).ok).toBe(false);
  });

  it("rejects unknown KB category or entry id", () => {
    expect(parsePersonaPayload({ name: "X", systemPrompt: "Y", kbCategories: ["Lain"] }, opts).ok).toBe(false);
    expect(parsePersonaPayload({ name: "X", systemPrompt: "Y", kbEntryIds: ["k2"] }, opts).ok).toBe(false);
  });

  it("accepts partial payload when requireCore is false", () => {
    const res = parsePersonaPayload({ isActive: false }, { ...opts, requireCore: false });
    expect(res).toEqual({ ok: true, data: { isActive: false } });
  });
});
```

- [ ] **Step 2: Implementasi parser**

`src/lib/ai/personaInput.ts`:
```ts
import { sanitizeFallbackButtons } from "./buttonFallback";
import { normalizeKeywordList } from "./personaRouting";
import type { PersonaInput } from "./personaStore";

interface ParseOptions {
  requireCore: boolean;
  validCategories: Set<string>;
  validEntryIds: Set<string>;
}

function stringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((x): x is string => typeof x === "string");
}

export function parsePersonaPayload(
  raw: unknown,
  opts: ParseOptions,
): { ok: true; data: PersonaInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Body harus berupa JSON" };
  }
  const obj = raw as Record<string, unknown>;
  const data: PersonaInput = {};

  if (obj.name !== undefined) {
    if (typeof obj.name !== "string" || !obj.name.trim()) return { ok: false, error: "Nama persona wajib diisi" };
    data.name = obj.name.trim().slice(0, 80);
  } else if (opts.requireCore) {
    return { ok: false, error: "Nama persona wajib diisi" };
  }

  if (obj.systemPrompt !== undefined) {
    if (typeof obj.systemPrompt !== "string" || !obj.systemPrompt.trim()) {
      return { ok: false, error: "System prompt wajib diisi" };
    }
    data.systemPrompt = obj.systemPrompt.trim().slice(0, 8000);
  } else if (opts.requireCore) {
    return { ok: false, error: "System prompt wajib diisi" };
  }

  if (obj.escalationMessage !== undefined) {
    if (typeof obj.escalationMessage !== "string") return { ok: false, error: "Pesan eskalasi tidak valid" };
    data.escalationMessage = obj.escalationMessage.trim().slice(0, 1000);
  }
  if (obj.escalationKeywords !== undefined) {
    const arr = stringArray(obj.escalationKeywords);
    if (!arr) return { ok: false, error: "Kata kunci eskalasi tidak valid" };
    data.escalationKeywords = normalizeKeywordList(arr);
  }
  if (obj.triggerKeywords !== undefined) {
    const arr = stringArray(obj.triggerKeywords);
    if (!arr) return { ok: false, error: "Kata kunci pemicu tidak valid" };
    data.triggerKeywords = normalizeKeywordList(arr);
  }
  if (obj.kbCategories !== undefined) {
    const arr = stringArray(obj.kbCategories);
    if (!arr) return { ok: false, error: "Kategori KB tidak valid" };
    const cats = arr.map((c) => c.trim()).filter(Boolean);
    if (cats.some((c) => !opts.validCategories.has(c))) {
      return { ok: false, error: "Kategori KB tidak ditemukan pada tenant ini" };
    }
    data.kbCategories = Array.from(new Set(cats));
  }
  if (obj.kbEntryIds !== undefined) {
    const arr = stringArray(obj.kbEntryIds);
    if (!arr) return { ok: false, error: "Entri KB tidak valid" };
    const ids = arr.map((id) => id.trim()).filter(Boolean);
    if (ids.some((id) => !opts.validEntryIds.has(id))) {
      return { ok: false, error: "Entri KB tidak ditemukan pada tenant ini" };
    }
    data.kbEntryIds = Array.from(new Set(ids));
  }
  if (obj.fallbackMenuEnabled !== undefined) {
    if (typeof obj.fallbackMenuEnabled !== "boolean") return { ok: false, error: "Menu fallback tidak valid" };
    data.fallbackMenuEnabled = obj.fallbackMenuEnabled;
  }
  if (obj.fallbackMenuGreeting !== undefined) {
    if (typeof obj.fallbackMenuGreeting !== "string") return { ok: false, error: "Sapaan fallback tidak valid" };
    data.fallbackMenuGreeting = obj.fallbackMenuGreeting.trim().slice(0, 500);
  }
  if (obj.fallbackMenuMediaUrl !== undefined) {
    if (obj.fallbackMenuMediaUrl !== null && typeof obj.fallbackMenuMediaUrl !== "string") {
      return { ok: false, error: "Media fallback tidak valid" };
    }
    data.fallbackMenuMediaUrl = obj.fallbackMenuMediaUrl;
  }
  if (obj.fallbackMenuMediaType !== undefined) {
    if (obj.fallbackMenuMediaType === null) data.fallbackMenuMediaType = null;
    else if (obj.fallbackMenuMediaType === "image" || obj.fallbackMenuMediaType === "video" || obj.fallbackMenuMediaType === "document") {
      data.fallbackMenuMediaType = obj.fallbackMenuMediaType;
    } else return { ok: false, error: "Tipe media fallback tidak valid" };
  }
  if (obj.fallbackButtons !== undefined) {
    if (!Array.isArray(obj.fallbackButtons)) return { ok: false, error: "Tombol fallback tidak valid" };
    data.fallbackButtons = sanitizeFallbackButtons(obj.fallbackButtons);
  }
  if (obj.fallbackWhatsappMode !== undefined) {
    if (obj.fallbackWhatsappMode !== "poll" && obj.fallbackWhatsappMode !== "text_menu") {
      return { ok: false, error: "Mode WhatsApp fallback tidak valid" };
    }
    data.fallbackWhatsappMode = obj.fallbackWhatsappMode;
  }
  if (obj.isActive !== undefined) {
    if (typeof obj.isActive !== "boolean") return { ok: false, error: "Status aktif tidak valid" };
    data.isActive = obj.isActive;
  }
  return { ok: true, data };
}
```

- [ ] **Step 3: Buat route koleksi persona**

`src/app/api/bot/personas/route.ts`:
```ts
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { createPersona, listPersonas } from "@/lib/ai/personaStore";
import { parsePersonaPayload } from "@/lib/ai/personaInput";
import { MAX_PERSONAS_PER_TENANT } from "@/lib/ai/personaRouting";

async function loadKbContext(tenantId: string) {
  const entries = await listKnowledgeEntries(tenantId, false);
  return {
    entries,
    validCategories: new Set(entries.map((e) => e.category).filter(Boolean)),
    validEntryIds: new Set(entries.map((e) => e.id)),
  };
}

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat persona AI.");
  }
  try {
    const [personas, kb] = await Promise.all([
      listPersonas(principal.tenantId),
      loadKbContext(principal.tenantId),
    ]);
    return Response.json({
      ok: true,
      data: personas,
      maxPersonas: MAX_PERSONAS_PER_TENANT,
      kb: {
        categories: Array.from(kb.validCategories),
        entries: kb.entries.map((e) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          isActive: e.isActive,
        })),
      },
    });
  } catch (err) {
    console.error("GET /api/bot/personas:", err);
    return Response.json({ error: "Gagal memuat persona AI" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuat persona AI.");
  }
  const raw = await req.json().catch(() => null);
  try {
    const kb = await loadKbContext(principal.tenantId);
    const parsed = parsePersonaPayload(raw, {
      requireCore: true,
      validCategories: kb.validCategories,
      validEntryIds: kb.validEntryIds,
    });
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

    const existing = await listPersonas(principal.tenantId);
    if (existing.length >= MAX_PERSONAS_PER_TENANT) {
      return Response.json({ error: `Maksimal ${MAX_PERSONAS_PER_TENANT} persona per tenant` }, { status: 400 });
    }
    const created = await createPersona(principal.tenantId, parsed.data);
    return Response.json({ ok: true, data: created }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message === "PERSONA_LIMIT") {
      return Response.json({ error: `Maksimal ${MAX_PERSONAS_PER_TENANT} persona per tenant` }, { status: 400 });
    }
    console.error("POST /api/bot/personas:", err);
    return Response.json({ error: "Gagal membuat persona AI" }, { status: 500 });
  }
}
```

- [ ] **Step 4: Buat route per persona**

`src/app/api/bot/personas/[id]/route.ts`:
```ts
import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { deletePersona, getPersona, updatePersona } from "@/lib/ai/personaStore";
import { parsePersonaPayload } from "@/lib/ai/personaInput";

async function loadKbSets(tenantId: string) {
  const entries = await listKnowledgeEntries(tenantId, false);
  return {
    validCategories: new Set(entries.map((e) => e.category).filter(Boolean)),
    validEntryIds: new Set(entries.map((e) => e.id)),
  };
}

async function requireManager() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return { error: unauthorized() } as const;
  if (!hasPermission(principal, "bot:manage")) {
    return { error: forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengubah persona AI.") } as const;
  }
  return { principal } as const;
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const authResult = await requireManager();
  if ("error" in authResult) return authResult.error;
  const { principal } = authResult;
  const { id } = await context.params;
  const raw = await req.json().catch(() => null);

  try {
    const existing = await getPersona(principal.tenantId, id);
    if (!existing) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    const kb = await loadKbSets(principal.tenantId);
    const parsed = parsePersonaPayload(raw, {
      requireCore: false,
      validCategories: kb.validCategories,
      validEntryIds: kb.validEntryIds,
    });
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const updated = await updatePersona(principal.tenantId, id, parsed.data);
    if (!updated) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, data: updated });
  } catch (err) {
    console.error("PATCH /api/bot/personas/[id]:", err);
    return Response.json({ error: "Gagal menyimpan persona AI" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const authResult = await requireManager();
  if ("error" in authResult) return authResult.error;
  const { principal } = authResult;
  const { id } = await context.params;
  try {
    const deleted = await deletePersona(principal.tenantId, id);
    if (!deleted) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/bot/personas/[id]:", err);
    return Response.json({ error: "Gagal menghapus persona AI" }, { status: 500 });
  }
}
```

- [ ] **Step 5: Buat test route persona**

`src/app/api/bot/personas/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { auth } from "@/lib/auth";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { createPersona, listPersonas } from "@/lib/ai/personaStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/knowledgeStore", () => ({ listKnowledgeEntries: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ listPersonas: vi.fn(), createPersona: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

function postReq(body: unknown): Request {
  return new Request("http://localhost/api/bot/personas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/bot/personas", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GET returns 401/403 for unauthenticated or member", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await GET()).status).toBe(401);
    vi.mocked(auth).mockResolvedValue(MEMBER);
    expect((await GET()).status).toBe(403);
  });

  it("GET returns personas and KB options", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listPersonas).mockResolvedValue([{ id: "p1", name: "Klinik" }] as never);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([
      { id: "k1", title: "Jam", category: "Klinik", isActive: true },
    ] as never);
    const res = await GET();
    const json = (await res.json()) as { ok: boolean; data: unknown[]; kb: { categories: string[] } };
    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.kb.categories).toEqual(["Klinik"]);
  });

  it("POST returns 400 for unknown KB category", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    const res = await POST(postReq({ name: "X", systemPrompt: "Y", kbCategories: ["Lain"] }));
    expect(res.status).toBe(400);
  });

  it("POST creates persona and returns 201", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([
      { id: "k1", title: "Jam", category: "Klinik", isActive: true },
    ] as never);
    vi.mocked(listPersonas).mockResolvedValue([] as never);
    vi.mocked(createPersona).mockResolvedValue({ id: "p1", name: "Klinik" } as never);
    const res = await POST(postReq({ name: "Klinik", systemPrompt: "Prompt", kbCategories: ["Klinik"] }));
    expect(res.status).toBe(201);
    expect(createPersona).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ name: "Klinik", kbCategories: ["Klinik"] }),
    );
  });
});
```

`src/app/api/bot/personas/[id]/route.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "./route";
import { auth } from "@/lib/auth";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { deletePersona, getPersona, updatePersona } from "@/lib/ai/personaStore";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/knowledgeStore", () => ({ listKnowledgeEntries: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({
  getPersona: vi.fn(),
  updatePersona: vi.fn(),
  deletePersona: vi.fn(),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const ctx = { params: Promise.resolve({ id: "p1" }) };

describe("/api/bot/personas/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("PATCH returns 404 when persona not found", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue(null);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    expect((await PATCH(req, ctx)).status).toBe(404);
  });

  it("PATCH updates persona", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue({ id: "p1", name: "Klinik" } as never);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    vi.mocked(updatePersona).mockResolvedValue({ id: "p1", name: "Baru", isActive: false } as never);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(200);
    expect(updatePersona).toHaveBeenCalledWith("t1", "p1", { isActive: false });
  });

  it("DELETE removes persona and returns 404 when missing", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(deletePersona).mockResolvedValueOnce(true);
    expect((await DELETE(new Request("http://localhost"), ctx)).status).toBe(200);
    vi.mocked(deletePersona).mockResolvedValueOnce(false);
    expect((await DELETE(new Request("http://localhost"), ctx)).status).toBe(404);
  });
});
```

- [ ] **Step 6: Jalankan test**

Run: `npx vitest run src/lib/ai/personaInput.test.ts src/app/api/bot/personas/route.test.ts src/app/api/bot/personas/[id]/route.test.ts`
Expected: semua lulus.

---

### Task 9: UI panel Persona di `/bot`

**Files:**
- Create: `src/components/bot/PersonaPanel.tsx`
- Modify: `src/app/(app)/bot/page.tsx`

**Interfaces:**
- Consumes: `GET/POST /api/bot/personas`, `PATCH/DELETE /api/bot/personas/[id]`.

- [ ] **Step 1: Buat komponen `PersonaPanel.tsx`**

Komponen client sederhana yang memuat daftar persona + opsi KB dari GET, menampilkan daftar, form tambah/ubah, toggle aktif, dan hapus. Field form:
```ts
interface PersonaForm {
  id: string | null;
  name: string;
  systemPrompt: string;
  triggerKeywordsText: string; // pisah koma
  kbCategories: string[];
  kbEntryIds: string[];
  escalationMessage: string;
  escalationKeywordsText: string; // pisah koma
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  isActive: boolean;
}
```
Implementasi kunci:
- `useEffect` memuat `GET /api/bot/personas` → simpan `personas`, `kb`, `maxPersonas`.
- Tombol "Persona Baru" membuka form kosong.
- Submit: `POST /api/bot/personas` (baru) atau `PATCH /api/bot/personas/[id]` (ubah) dengan body:
```ts
{
  name: form.name,
  systemPrompt: form.systemPrompt,
  triggerKeywords: splitCsv(form.triggerKeywordsText),
  kbCategories: form.kbCategories,
  kbEntryIds: form.kbEntryIds,
  escalationMessage: form.escalationMessage,
  escalationKeywords: splitCsv(form.escalationKeywordsText),
  fallbackMenuEnabled: form.fallbackMenuEnabled,
  fallbackMenuGreeting: form.fallbackMenuGreeting,
  isActive: form.isActive,
}
```
- Setelah sukses, muat ulang daftar.
- Toggle aktif memanggil `PATCH /api/bot/personas/[id]` body `{ isActive: !p.isActive }`.
- Hapus memakai `confirm(...)` lalu `DELETE /api/bot/personas/[id]`.
- Checkbox kategori dari `kb.categories`; checkbox entri dari `kb.entries` dengan label `${title} (${category})`.
- `canManage` dari props; jika false semua tombol disabled.
- Style mengikuti kelas Tailwind yang sudah dipakai di `AiKnowledgePanel.tsx` (`rounded-2xl border border-line bg-surface ...`).
- Teks UI memakai istilah "Persona AI", "Knowledge Base", tanpa "Gemini/LLM".

- [ ] **Step 2: Pasang panel di `/bot`**

Di `src/app/(app)/bot/page.tsx`, tambahkan import:
```tsx
import { PersonaPanel } from "@/components/bot/PersonaPanel";
```
Render panel tepat sebelum `<AiKnowledgePanel initialRules={initialRules} />`:
```tsx
      <PersonaPanel canManage={canManage} />
      <AiKnowledgePanel initialRules={initialRules} />

- [ ] **Step 3: Verifikasi build**

Run: `npx tsc --noEmit`
Expected: exit 0.

---

### Task 10: UI livechat dan Inbox

**Files:**
- Modify: `src/app/(app)/channels/livechat/page.tsx`
- Modify: `src/components/inbox/types.ts` (definisi `ConversationItem`)
- Modify: `src/components/inbox/ConversationList.tsx`
- Modify: `src/components/inbox/ChatThread.tsx`
- Modify: `src/components/inbox/InboxWorkspace.tsx` (jika perlu kirim peta nama persona)
- Modify: `src/app/api/inbox/conversations/route.ts` (sertakan `aiPersonaId` di select/response)

**Interfaces:**
- Consumes: `GET /api/inbox/personas`, `PATCH /api/inbox/conversations/[id]/persona`.

- [ ] **Step 1: Tambah pilihan Persona di halaman Livechat**

Di `src/app/(app)/channels/livechat/page.tsx`:
- Tambahkan `aiPersonaId: string | null` ke `LivechatFormState`, default `null`.
- Muat daftar persona saat mount: `fetch("/api/bot/personas")`; bila `res.ok`, simpan `res.data` ke state `personaOptions: Array<{ id: string; name: string; isActive: boolean }>`; abaikan error (mis. 403).
- Saat mengisi form dari `GET /api/channels/livechat`, set `aiPersonaId: typeof d.aiPersonaId === "string" ? d.aiPersonaId : null`.
- Saat `PUT /api/channels/livechat`, tambahkan `aiPersonaId: form.aiPersonaId` ke body.
- Render `<select>` setelah field Nama:
```tsx
<select
  value={form.aiPersonaId ?? ""}
  onChange={(e) => setForm((prev) => ({ ...prev, aiPersonaId: e.target.value || null }))}
  disabled={!canEdit}
  className="..."
>
  <option value="">Global (semua Knowledge Base)</option>
  {personaOptions
    .filter((p) => p.isActive || p.id === form.aiPersonaId)
    .map((p) => (
      <option key={p.id} value={p.id}>{p.name}{p.isActive ? "" : " (nonaktif)"}</option>
    ))}
</select>
```

- [ ] **Step 2: Sertakan `aiPersonaId` di daftar percakapan**

Di `src/app/api/inbox/conversations/route.ts`:
- Tambahkan `aiPersonaId?: string | null;` ke `ConversationListRow`.
- Tambahkan `c."aiPersonaId"` ke `SELECT` query Neon (dan D1 bila ada jalur D1).
- Pastikan objek item response menyertakan `aiPersonaId: row.aiPersonaId ?? null`.

- [ ] **Step 3: Tipe dan badge di Inbox**

- Di tipe `ConversationItem` tambahkan `aiPersonaId?: string | null;`.
- Di `InboxWorkspace.tsx`, muat `GET /api/inbox/personas` sekali (state `personaNames: Record<string, string>`), kirim ke `ConversationList` dan `ChatThread` sebagai prop opsional `personaNames`.
- Di `ConversationList.tsx`, bila `conv.aiPersonaId` dan `personaNames?.[conv.aiPersonaId]`, render badge kecil berisi nama persona di dekat badge channel/atribusi.
- Di `ChatThread.tsx`, di header percakapan (dekat tampilan atribusi/`parseAttributionJson`):
  - Tampilkan badge nama persona aktif (dari `personaNames[conversation.aiPersonaId]`).
  - Tampilkan `<select>` kecil dengan opsi "Global (default)" + daftar persona (`GET /api/inbox/personas` boleh diteruskan lewat props yang sama).
  - Saat berubah, panggil:
```ts
await fetch(`/api/inbox/conversations/${conversation.id}/persona`, {
  method: "PATCH",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ personaId: value || null }),
});
onConversationUpdated({ id: conversation.id, aiPersonaId: value || null });
```
  - Tampilkan pesan error kecil bila request gagal.

- [ ] **Step 4: Verifikasi**

Run: `npx tsc --noEmit`
Expected: exit 0.
Run: `npx eslint src/components/bot/PersonaPanel.tsx src/app/\(app\)/channels/livechat/page.tsx src/components/inbox/ChatThread.tsx src/components/inbox/ConversationList.tsx`
Expected: tidak ada error baru.

---

### Task 11: Migrasi, deploy, dan validasi (hanya setelah diminta pengguna)

**Files:**
- Apply: `prisma/migrations/2026-12-22-ai-personas.sql`
- Apply: `prisma/d1-migrations/2026-12-22-conversation-persona.sql`
- Apply: `prisma/d1-migrations/2026-12-22-livechat-widget-persona.sql`

- [ ] **Step 1: Jalankan seluruh test terfokus**

Run: `npx vitest run src/lib/ai/personaRouting.test.ts src/lib/ai/personaStore.test.ts src/lib/ai/personaResolver.test.ts src/lib/ai/personaInput.test.ts src/lib/ai/autoResponder.test.ts src/lib/inbox/livechatStore.test.ts src/app/api/bot/personas src/app/api/channels/livechat src/app/api/inbox/personas src/app/api/inbox/conversations`
Expected: semua lulus. Catat test lama gateway `session.restriction` yang memang sudah gagal sebelumnya.

- [ ] **Step 2: Terapkan migrasi Neon**

Run: `npx prisma db execute --file prisma/migrations/2026-12-22-ai-personas.sql --schema prisma/schema.prisma`
Expected: `Script executed successfully.`
Verifikasi dengan query informasi kolom/tabel: `AiPersona` ada, `Conversation.aiPersonaId` dan `LivechatWidget.aiPersonaId` ada.

- [ ] **Step 3: Terapkan migrasi D1**

Run: `npx wrangler d1 execute pintasend-chat --remote --file=prisma/d1-migrations/2026-12-22-conversation-persona.sql`
Run: `npx wrangler d1 execute pintasend-auth --remote --file=prisma/d1-migrations/2026-12-22-livechat-widget-persona.sql`
Expected: keduanya sukses tanpa error.

- [ ] **Step 4: Deploy worker `chat-sync` dan aplikasi**

Run: `npm run deploy:worker chat-sync`
Run: `NEXT_PUBLIC_REALTIME_WS_URL="wss://realtime-hub-pintasend.satupintudigital.workers.dev" npm run deploy`
Expected: versi baru aktif 100%.

- [ ] **Step 5: Validasi live**

- `GET https://pintasend.satupintudigital.co.id/api/bot/personas` tanpa login → 401.
- `POST https://pintasend.satupintudigital.co.id/api/bot/personas` tanpa login → 401.
- `GET https://pintasend.satupintudigital.co.id/api/inbox/personas` tanpa login → 401.
- `PATCH https://pintasend.satupintudigital.co.id/api/inbox/conversations/<id>/persona` tanpa login → 401.
- `/api/health` → 200.
- Setelah login: buat 1 persona dengan kategori KB, set widget ke persona itu, lalu uji chat livechat dan WhatsApp memakai kata kunci pemicu. Catat hasil bahwa UI dan alur end-to-end belum diverifikasi bila tidak ada sesi login.
