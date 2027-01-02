# Exclusive Persona Templates & AI KB Media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restrict exclusive persona templates (starting with `hotel_ayani`) to `PintaSend Demo` or superadmin-approved tenants, and enable the AI assistant to attach and send up to 2 relevant R2-hosted Knowledge Base images per reply (seeded with official Ayani Hotel promo banners).

**Architecture:** Adds two idempotent columns (`Tenant.approvedPersonaTemplatesJson` and `KnowledgeEntry.mediaUrlsJson`), centralizes template approval checks in `demoPersonaAccess.ts` (enforced across tenant APIs, platform APIs, `demoPersonaSwitch.ts`, and `#persona` commands), centralizes KB image sanitization/allowlist filtering in `knowledgeMedia.ts`, adds `POST /api/bot/knowledge/media` uploading to R2 `PINTSEND_MEDIA`, hydrates `mediaUrls` from KV `ai_kb_active` (zero D1 migration), extends `autoResponder.ts` to send 0/1/2 validated images, and re-hosts Ayani Hotel's official banners into R2.

**Tech Stack:** Next.js 16, TypeScript, Prisma / Neon PostgreSQL, Cloudflare R2 (`PINTSEND_MEDIA`) & KV (`PINTSEND_CACHE`), Vitest, Zod, Node.js `.mjs`, Wrangler CLI.

## Global Constraints

- `hotel_ayani` MUST have `exclusive: true` and be accessible ONLY to `isPlatformDemoTenant(tenantId)` or tenants whose `Tenant.approvedPersonaTemplatesJson` includes `"hotel_ayani"`.
- Superadmin manages approvals via `PUT /api/platform/tenants/[id]/demo-persona` (platform admin only) and `DemoPersonaSwitcherCard.tsx` (platform mode only).
- `KnowledgeEntry.mediaUrlsJson` stores JSON array of `{ url: string, caption?: string }`, max **5 items** per entry, accepting ONLY `https://` or `/api/media/` URLs (reject `http://`, `javascript:`, `data:`).
- `POST /api/bot/knowledge/media`: requires `bot:manage`, max **5 MB**, MIME in `image/jpeg`, `image/png`, `image/webp`, `image/gif`, rate-limited, storage-quota checked (fail-open), stores at `kb/${tenantId}/${assetId}.${ext}` via `putObjectToDefault()`, records `MediaAsset` (`source: "knowledge_base"`), returns `201` `{ ok: true, url: buildMediaProxyUrl(assetId), filename, mimeType, sizeBytes }`.
- LLM output `mediaUrls` MUST be validated strictly against an allowlist built from the retrieved `relevant` KB entries (or matched FAQ entry for direct reply), deduplicated, and capped at **2 images**.
- Sending behavior: `0` images → text only; `1` image → 1 image message with `finalReply` as caption; `2` images → image 1 with `finalReply` as caption, then image 2 with its KB `caption` (or `""`).
- Do NOT modify or stage the 15 pre-existing modified + 6 untracked WIP files in the working tree.
- Do NOT run live DB migrations, R2 uploads, or production deploys without explicit user confirmation (already approved in design for this session? Wait for final Task 6 confirmation before mutating live DB if needed, or follow user's explicit instruction).

---

### Task 1: DB Migration & Prisma Schema

**Files:**
- Create: `prisma/migrations/2027-01-02-tenant-approved-templates-and-kb-media.sql`
- Modify: `prisma/schema.prisma`

- [ ] **Step 1:** Create `prisma/migrations/2027-01-02-tenant-approved-templates-and-kb-media.sql`:
  ```sql
  ALTER TABLE "Tenant"
    ADD COLUMN IF NOT EXISTS "approvedPersonaTemplatesJson" TEXT NOT NULL DEFAULT '[]';

  ALTER TABLE "KnowledgeEntry"
    ADD COLUMN IF NOT EXISTS "mediaUrlsJson" TEXT NOT NULL DEFAULT '[]';
  ```
- [ ] **Step 2:** Add `approvedPersonaTemplatesJson String @default("[]")` to `model Tenant` and `mediaUrlsJson String @default("[]")` to `model KnowledgeEntry` in `prisma/schema.prisma`.
- [ ] **Step 3:** Run `npx prisma validate` (no DB mutation) to confirm schema validity.
- [ ] **Step 4:** Commit only those 2 files: `feat(db): add approvedPersonaTemplatesJson and KnowledgeEntry mediaUrlsJson`.

---

### Task 2: Exclusive Persona Template Access Control & APIs

**Files:**
- Modify: `src/lib/ai/personaTemplates.ts`
- Modify: `src/lib/ai/demoPersonaAccess.ts`
- Modify: `src/lib/ai/demoPersonaSwitch.ts`
- Modify: `src/app/api/bot/demo-persona/route.ts`
- Modify: `src/app/api/bot/demo-persona/switch/route.ts`
- Modify: `src/app/api/platform/tenants/[id]/demo-persona/route.ts`
- Modify: `src/lib/ai/autoResponder.ts` (`#persona list` and `#persona <alias>` error handling only)
- Modify: `src/lib/ai/personaTemplates.test.ts`, `src/lib/ai/demoPersonaAccess.test.ts`, `src/lib/ai/demoPersonaSwitch.test.ts`, `src/app/api/bot/demo-persona/switch/route.test.ts`, `src/app/api/platform/tenants/[id]/demo-persona/route.test.ts`

- [ ] **Step 1:** In `src/lib/ai/personaTemplates.ts`:
  - Add `exclusive?: boolean` to `PersonaTemplateRecord`.
  - Set `exclusive: true` on `hotel_ayani`.
  - Update `formatPersonaListReply(activeTemplateKey?: string | null, allowedTemplates?: PersonaTemplateRecord[])` to use `allowedTemplates ?? PERSONA_TEMPLATES`.
- [ ] **Step 2:** In `src/lib/ai/demoPersonaAccess.ts`:
  - Add `approvedTemplatesCacheKey(tenantId)`, `getApprovedPersonaTemplates(tenantId)`, `setApprovedPersonaTemplates(tenantId, templateKeys)`, `canTenantUsePersonaTemplate(template, tenantId, approvedKeys)`, `listPersonaTemplatesForTenant(tenantId, approvedKeys)`.
  - `getApprovedPersonaTemplates` reads KV `tenant:cfg:${tenantId}:approved_templates` (TTL 3600s), falls back to `SELECT "approvedPersonaTemplatesJson" FROM "Tenant" WHERE id = $1`.
  - `setApprovedPersonaTemplates` validates every key exists in `listPersonaTemplates()`, updates `Tenant`, deletes KV `approved_templates` and `ai_bot`.
  - Note: keep `demoPersonaAccess.ts` safe for tests (mock `@/lib/db` and `@/lib/cache/kv` in unit tests).
- [ ] **Step 3:** In `src/lib/ai/demoPersonaSwitch.ts`:
  - In `applyDemoPersonaTemplate`: call `getApprovedPersonaTemplates(input.tenantId)` and throw `new Error("TEMPLATE_NOT_APPROVED")` if `!canTenantUsePersonaTemplate(template, input.tenantId, approvedKeys)`.
  - In `switchConversationToTemplate`: check `canTenantUsePersonaTemplate`; return `{ ok: false, error: "TEMPLATE_NOT_APPROVED" }` if denied.
- [ ] **Step 4:** Update API routes:
  - `GET /api/bot/demo-persona`: load `approvedKeys` and return only `listPersonaTemplatesForTenant(p.tenantId, approvedKeys)`.
  - `POST /api/bot/demo-persona/switch`: catch `"TEMPLATE_NOT_APPROVED"` → HTTP `403`.
  - `GET /api/platform/tenants/[id]/demo-persona`: return all templates enriched with `isExclusive`, `isApprovedForTenant`, `canUseForTenant`, plus `approvedTemplateKeys`.
  - `PUT /api/platform/tenants/[id]/demo-persona`: platform admin only, Zod `{ templateKey: z.string().min(1), approved: z.boolean() }`, updates tenant's `approvedPersonaTemplatesJson` and returns updated `approvedTemplateKeys` and enriched `templates`.
  - `POST /api/platform/tenants/[id]/demo-persona`: catch `"TEMPLATE_NOT_APPROVED"` → HTTP `403` with clear message to approve access first.
- [ ] **Step 5:** Update `#persona list` and `#persona <alias>` in `src/lib/ai/autoResponder.ts` to filter by `listPersonaTemplatesForTenant` and handle `TEMPLATE_NOT_APPROVED` cleanly.
- [ ] **Step 6:** Update & add unit tests across all 5 test files, run them with `npx vitest run`.
- [ ] **Step 7:** Commit only Task 2 files: `feat(ai-persona): gate exclusive templates behind superadmin approval`.

---

### Task 3: Superadmin Approval UI in `DemoPersonaSwitcherCard.tsx`

**Files:**
- Modify: `src/components/bot/DemoPersonaSwitcherCard.tsx`

- [ ] **Step 1:** Extend `TemplateItem` interface with optional `isExclusive?: boolean`, `isApprovedForTenant?: boolean`, `canUseForTenant?: boolean`.
- [ ] **Step 2:** Detect platform mode (`const isPlatformMode = !canManageNalaniaga;` i.e. `/api/platform/tenants/[id]/demo-persona`).
- [ ] **Step 3:** On exclusive template cards (`tpl.isExclusive`), render an amber badge **`Eksklusif`** and (in platform mode) an inline status + button **`Approve Akses`** / **`Cabut Akses`** calling `PUT ${apiBasePath}` with `{ templateKey: tpl.key, approved: !tpl.isApprovedForTenant }`. Refresh card state after success and show toast via `notify.success`.
- [ ] **Step 4:** Disable **Terapkan Persona** button when `selectedTemplate?.canUseForTenant === false` with a concise inline hint telling superadmin to approve access first.
- [ ] **Step 5:** Run `npx eslint src/components/bot/DemoPersonaSwitcherCard.tsx` and `npx tsc --noEmit`.
- [ ] **Step 6:** Commit only `src/components/bot/DemoPersonaSwitcherCard.tsx`: `feat(platform-ui): add approve/revoke controls for exclusive persona templates`.

---

### Task 4: KB Media Helper, Upload Endpoint, `knowledgeStore.ts`, KB APIs & `AiKnowledgePanel.tsx`

**Files:**
- Create: `src/lib/ai/knowledgeMedia.ts`
- Create: `src/lib/ai/knowledgeMedia.test.ts`
- Create: `src/app/api/bot/knowledge/media/route.ts`
- Modify: `src/lib/ai/knowledgeStore.ts`
- Modify: `src/app/api/bot/knowledge/route.ts`
- Modify: `src/app/api/bot/knowledge/[id]/route.ts`
- Modify: `src/components/bot/AiKnowledgePanel.tsx`

- [ ] **Step 1:** Create `src/lib/ai/knowledgeMedia.ts` exporting:
  - `MAX_KB_MEDIA_ITEMS = 5`, `MAX_AI_REPLY_MEDIA_ITEMS = 2`.
  - `KnowledgeMediaItem = { url: string; caption?: string }`.
  - `isAllowedKnowledgeMediaUrl(url: string): boolean` (`https://` or `/api/media/...` only; reject `http://`, `javascript:`, `data:`).
  - `sanitizeKnowledgeMediaItems(raw: unknown): KnowledgeMediaItem[]` (dedupe by URL, trim caption max 200 chars, max 5).
  - `parseKnowledgeMediaJson(raw: string | null | undefined): KnowledgeMediaItem[]`.
  - `selectValidatedMediaItems(llmUrls: unknown, allowedEntries: Array<{ mediaUrls?: KnowledgeMediaItem[] }>, maxItems = 2): KnowledgeMediaItem[]` (strict allowlist lookup returning `{ url, caption }[]`).
- [ ] **Step 2:** Create `src/lib/ai/knowledgeMedia.test.ts` testing valid/invalid URLs, deduplication, 5-item cap, JSON parsing, LLM allowlist filtering (drops hallucinated URLs), and 2-item cap. Run `npx vitest run src/lib/ai/knowledgeMedia.test.ts`.
- [ ] **Step 3:** Create `src/app/api/bot/knowledge/media/route.ts` (`POST`): auth `bot:manage`, rate limit `kb-media:${tenantId}:${userId}` (20/60s), `multipart/form-data`, max 5 MB, MIME strictly `image/jpeg | image/png | image/webp | image/gif`, fail-open `checkStorageQuota`, object key `kb/${tenantId}/${assetId}.${ext}`, `putObjectToDefault`, `recordMediaAsset({ ..., source: "knowledge_base" })`, return `201 { ok: true, url: buildMediaProxyUrl(assetId), filename, mimeType, sizeBytes }`.
- [ ] **Step 4:** Update `src/lib/ai/knowledgeStore.ts`:
  - Add `mediaUrls?: KnowledgeMediaItem[]` to `KnowledgeEntryRecord`.
  - Read/parse `"mediaUrlsJson"` in `listKnowledgeEntries` / `getKnowledgeEntry` / create / update.
  - Accept & sanitize `mediaUrls` in `createKnowledgeEntry` and `updateKnowledgeEntry` (invalidating `ai_kb_active`).
  - Add defensive fallback so if `"mediaUrlsJson"` column isn't in an old query mock, it defaults to `[]`.
- [ ] **Step 5:** Update `POST /api/bot/knowledge` and `PATCH /api/bot/knowledge/[id]` to accept optional `mediaUrls`.
- [ ] **Step 6:** Update `src/components/bot/AiKnowledgePanel.tsx`:
  - Add compact **Lampiran Gambar (Opsional)** editor in create/edit form (upload file to `POST /api/bot/knowledge/media`, add URL manually, optional caption, thumbnail preview, remove button, max 5).
  - Show small image count badge on entries that have `mediaUrls.length > 0`.
- [ ] **Step 7:** Run `npx vitest run src/lib/ai/knowledgeMedia.test.ts src/app/api/bot/knowledge/[id]/route.test.ts` + `npx eslint` on changed files.
- [ ] **Step 8:** Commit only Task 4 files: `feat(ai-kb): support R2 image attachments on Knowledge Base entries`.

---

### Task 5: AI LLM Media Selection, Strict Allowlist & 0/1/2-Image Sending in `autoResponder.ts`

**Files:**
- Modify: `src/lib/ai/autoResponder.ts`
- Modify: `src/lib/ai/autoResponder.test.ts`

- [ ] **Step 1:** Extend `AiReplyJson` with `mediaUrls?: unknown` and `generateKnowledgeReplyPreview` return type with `mediaItems?: KnowledgeMediaItem[]`.
- [ ] **Step 2:** When `kbEntriesOverride` is passed into `generateKnowledgeReplyPreview`, hydrate `mediaUrls` from `listKnowledgeEntries(input.tenantId, true)` (KV `ai_kb_active` cache) keyed by `id`.
- [ ] **Step 3:** Build `mediaBlock` from `relevant` entries that have `mediaUrls` and append instruction asking LLM to return optional `"mediaUrls": []` (max 2 relevant URLs from that list only).
- [ ] **Step 4:** Validate `res.data.mediaUrls` via `selectValidatedMediaItems(res.data.mediaUrls, relevant, 2)`.
- [ ] **Step 5:** Add helper `sendReplyWithOptionalMedia(input, replyText, mediaItems)`:
  - `0` items → `sendAndRecordBotMessage(input, replyText)`
  - `1` item → `sendAndRecordBotMessage(input, replyText, { mediaUrl: mediaItems[0].url, mediaType: "image" })` (fallback to text-only if image send returns `false`)
  - `2` items → send item 0 with `body: replyText` (fallback to text-only if item 0 fails); if item 0 succeeds, send item 1 with `body: mediaItems[1].caption ?? ""`
- [ ] **Step 6:** Apply `sendReplyWithOptionalMedia` to BOTH the LLM reply path AND the `faq_instant` direct reply path (hydrating `faqMatch.entry.mediaUrls` from KV `ai_kb_active`).
- [ ] **Step 7:** Add focused unit tests in `src/lib/ai/autoResponder.test.ts` covering 0/1/2 images, hallucinated URL rejection, and FAQ instant media. Run `npx vitest run src/lib/ai/autoResponder.test.ts`.
- [ ] **Step 8:** Commit only Task 5 files: `feat(ai-reply): send up to 2 validated KB images with replies`.

---

### Task 6: Re-host Ayani Hotel Promo Banners to R2, Update Seed, Migrate DB, Seed & Deploy

**Files:**
- Modify: `prisma/seed-demo-hotel-ayani.mjs`

- [ ] **Step 1:** Download verified Ayani Hotel banner images from `https://ayanihotel.com/wp-content/uploads/...` to scratch, verify HTTP 200 & image MIME, and upload each to Cloudflare R2 `PINTSEND_MEDIA` under `kb/00000000-0000-7000-8000-000000000001/ayani-<slug>.<ext>` via `npx wrangler r2 object put --remote`.
- [ ] **Step 2:** Attach the permanent `https://pintasend.id/api/media/kb/00000000-0000-7000-8000-000000000001/ayani-<slug>.<ext>` URLs + concise Indonesian captions as `mediaUrls` on matching `KNOWLEDGE_ENTRIES` in `prisma/seed-demo-hotel-ayani.mjs`, and update the `INSERT`/`UPDATE` SQL in `seed-demo-hotel-ayani.mjs` to write `"mediaUrlsJson"`.
- [ ] **Step 3:** Verify `node --check prisma/seed-demo-hotel-ayani.mjs; node prisma/seed-demo-hotel-ayani.mjs --dry-run`.
- [ ] **Step 4:** Commit `prisma/seed-demo-hotel-ayani.mjs`.
- [ ] **Step 5:** Apply SQL migration `prisma/migrations/2027-01-02-tenant-approved-templates-and-kb-media.sql` to Neon DB, run `node prisma/seed-demo-hotel-ayani.mjs` twice (confirm idempotency), push `main` to `origin/main`, deploy cleanly from detached worktree at `HEAD`, delete remote KV cache keys, verify `/api/health` and sample banner URL `https://pintasend.id/api/media/kb/00000000-0000-7000-8000-000000000001/...` returns HTTP `200 image/*`.
