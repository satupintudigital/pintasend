# Button Auto-Reply Fallback (When AI Reply Is Disabled) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ketika AI Auto-Reply dinonaktifkan (`AiBotConfig.isActive = false` atau channel tidak mengaktifkan AI) dan percakapan belum di-assign ke operator (`assignedAgentId === null`, `!botPaused`), pesan masuk otomatis dibalas menggunakan **menu tombol interaktif terkonfigurasi** (0 token LLM) — baik sebagai tombol klik langsung di Livechat/Webchat, maupun sebagai menu bernomor / WhatsApp Poll di WhatsApp, lengkap dengan aksi otomatis (balas teks, eskalasi ke Waiting List operator, atau kirim tautan).

**Architecture:** Konfigurasi menu tombol disimpan pada `AiBotConfig` (`fallbackMenuEnabled`, `fallbackMenuGreeting`, `fallbackButtonsJson`) dan di-cache di `PINTSEND_CACHE` bersama `getAiBotConfig`. Helper murni `src/lib/ai/buttonFallback.ts` menangani parsing konfigurasi, pencocokan pilihan tombol (angka `1..5`, ID tombol, atau label tombol), format pesan WhatsApp, dan cooldown KV (agar greeting menu tidak dikirim berulang dalam jeda singkat). Integrasi berjalan pada jalur pesan masuk WhatsApp (`src/app/api/webhooks/gateway/route.ts`) dan Livechat (`src/lib/inbox/livechatStore.ts` / `autoResponder.ts`), serta UI editor + live preview di `/bot` (`src/components/bot/AiKnowledgePanel.tsx`).

**Tech Stack:** Next.js 16 App Router, Neon Postgres + Cloudflare D1 (`pintasend-chat`), Cloudflare KV (`PINTSEND_CACHE`), React + Tailwind CSS, Vitest.

---

## Global Constraints
- **0 token LLM:** Fitur ini hanya berjalan ketika AI nonaktif (`!config.isActive` atau channel tidak memakai AI) dan tidak boleh memanggil Gemini/LLM.
- **Kompatibilitas Channel:**
  - **Livechat & Standalone Webchat:** kirim payload tombol terstruktur (`metadataJson` / `buttons`) agar dirender sebagai tombol klik interaktif di bawah bubble bot.
  - **WhatsApp (`whatsapp_baileys`):** kirim sebagai menu bernomor yang rapi (`1. ...`, `2. ...`) atau `gateway.sendPoll` (opsional per setting `whatsappMode: "text_menu" | "poll"`), karena native button Baileys sering diblokir oleh klien WhatsApp reguler.
- **Integrasi Operator Send Gate:** Aksi tombol `escalate_operator` harus membuat baris `AgentWaitingQueue` berstatus `'waiting'` sehingga operator dapat langsung membalas balasan pertama (auto-claim) sesuai aturan Operator Send Gate.
- **Migrasi DB Neon:** Gunakan `npx prisma validate` + `node prisma/apply-migration.mjs <file.sql>` (jangan `prisma migrate`).

---

### Task 1: Schema & KV-Cached Config (`AiBotConfig` Extension)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/2026-12-17-button-autoreply-fallback.sql`
- Modify: `src/lib/ai/knowledgeStore.ts`
- Modify: `src/app/api/bot/ai-config/route.ts`

**Schema Changes:**
Tambahkan pada `model AiBotConfig`:
```prisma
  fallbackMenuEnabled  Boolean  @default(false)
  fallbackMenuGreeting String   @default("")
  fallbackButtonsJson  String   @default("[]")
  fallbackWhatsappMode String   @default("text_menu") // text_menu | poll
```

- [ ] **Step 1:** Tambahkan kolom di `prisma/schema.prisma` dan buat file migrasi SQL `ALTER TABLE "AiBotConfig" ADD COLUMN IF NOT EXISTS ...`.
- [ ] **Step 2:** Jalankan `npx prisma validate` dan `node prisma/apply-migration.mjs prisma/migrations/2026-12-17-button-autoreply-fallback.sql`.
- [ ] **Step 3:** Perbarui `AiBotConfigData`, `getAiBotConfig()`, dan `upsertAiBotConfig()` di `src/lib/ai/knowledgeStore.ts` (tetap di-cache di `PINTSEND_CACHE` dengan write-through invalidation).
- [ ] **Step 4:** Perbarui validasi `PATCH /api/bot/ai-config` di `src/app/api/bot/ai-config/route.ts` untuk menerima & memvalidasi maks 5 tombol (`id`, `label`, `action`: `"reply" | "escalate_operator" | "open_url"`, `replyText`, `url`).

---

### Task 2: Pure Button Fallback Engine + Unit Tests (`src/lib/ai/buttonFallback.ts`)

**Files:**
- Create: `src/lib/ai/buttonFallback.ts`
- Create: `src/lib/ai/buttonFallback.test.ts`

**Interfaces:**
```ts
export type FallbackButtonAction = "reply" | "escalate_operator" | "open_url";

export interface FallbackButtonItem {
  id: string;
  label: string;
  action: FallbackButtonAction;
  replyText?: string;
  url?: string;
}

export function parseFallbackButtons(rawJson: string | null | undefined): FallbackButtonItem[];
export function matchFallbackButton(buttons: FallbackButtonItem[], incomingText: string): FallbackButtonItem | null;
export function formatWhatsappNumberedMenu(greeting: string, buttons: FallbackButtonItem[]): string;
```

- [ ] **Step 1:** Tulis unit test di `src/lib/ai/buttonFallback.test.ts` untuk:
  - Parsing aman JSON valid/korup/melebihi batas 5 tombol.
  - Pencocokan pilihan berdasarkan angka (`"1"`, `"2."`), ID tombol, atau label tombol (case-insensitive).
  - Format menu WhatsApp bernomor yang rapi.
- [ ] **Step 2:** Jalankan `npx vitest run src/lib/ai/buttonFallback.test.ts` (verify RED).
- [ ] **Step 3:** Implementasikan `src/lib/ai/buttonFallback.ts` termasuk `maybeRunButtonFallbackAutoReply(input)` dengan:
  - Guard: `assignedAgentId !== null || botPaused` → skip.
  - Guard: hanya jalan jika `config.fallbackMenuEnabled && (!config.isActive || !config.channels.includes(input.channelType))`.
  - Jika `matchFallbackButton` cocok: jalankan aksi tombol (`reply` kirim teks statis, `open_url` kirim teks + URL, `escalate_operator` panggil `enqueueWaitingList` agar masuk Waiting List).
  - Jika tidak cocok & tidak dalam cooldown KV (`kvGetRaw` key `btn-fallback:${tenantId}:${conversationId}`, TTL 600s): kirim greeting + daftar tombol, lalu set cooldown KV.
- [ ] **Step 4:** Jalankan `npx vitest run src/lib/ai/buttonFallback.test.ts` (verify GREEN).

---

### Task 3: Inbound Pipeline Integration (WhatsApp & Livechat)

**Files:**
- Modify: `src/app/api/webhooks/gateway/route.ts`
- Modify: `src/lib/ai/autoResponder.ts` (atau panggil `maybeRunButtonFallbackAutoReply` dari `maybeRunAiAutoReply` saat `!config.isActive || !config.channels.includes(...)`)
- Modify: `src/app/api/public/livechat/messages/route.ts` (sertakan `buttons` jika pesan bot memiliki metadata tombol)
- Modify: `src/components/chat/StandaloneWebchatClient.tsx` & `public/widget/pintasend-chat.js` (render tombol klik interaktif di bawah bubble bot)

**Key Design Note:**
Menempatkan fallback check di dalam `maybeRunAiAutoReply` (tepat saat `if (!config.isActive || !config.channels.includes(input.channelType))`) membuat jalur **WhatsApp** dan **Livechat** otomatis mendapatkan fitur ini tanpa duplikasi kode di dua webhook!

- [ ] **Step 1:** Integrasikan `maybeRunButtonFallbackAutoReply` di `maybeRunAiAutoReply` saat AI nonaktif.
- [ ] **Step 2:** Pada WhatsApp (`whatsapp_baileys`), jika `fallbackWhatsappMode === "poll"` dan tombol `2..5`, kirim via `gateway.sendPoll(...)`; selain itu kirim `gateway.sendText(...)` dengan `formatWhatsappNumberedMenu`.
- [ ] **Step 3:** Pada Livechat/Standalone Webchat, sertakan daftar tombol pada response/realtime event agar widget menampilkan tombol klik yang langsung mengirim label tombol saat diklik.
- [ ] **Step 4:** Tambah test di `src/lib/ai/autoResponder.test.ts` untuk memastikan saat `isActive: false` dan `fallbackMenuEnabled: true`, LLM tidak dipanggil dan menu tombol dikirim.

---

### Task 4: UI Editor & Live Preview di `/bot` (`AiKnowledgePanel.tsx`)

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx`

- [ ] **Step 1:** Tambahkan section **"Auto-Reply Tombol (Fallback saat AI Nonaktif)"** di halaman `/bot`:
  - Toggle aktif/nonaktif (`fallbackMenuEnabled`).
  - Pilihan mode WhatsApp (`Menu Angka Teks` vs `WhatsApp Poll`).
  - Input teks sambutan (`fallbackMenuGreeting`).
  - Builder daftar tombol (maks 5): Label Tombol, Tipe Aksi (`Balas Teks`, `Hubungkan ke Operator`, `Kirim Tautan`), dan input `replyText` / `url`.
  - Live preview tampilan bubble chat + tombol interaktif.
- [ ] **Step 2:** Verifikasi dengan `npx eslint`, `npx vitest run`, dan `npm run deploy`.
