# Inbound Media Restriction & Prompt-Injection Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Membatasi input user menjadi teks saja selama percakapan masih ditangani AI/auto-response (`assignedAgentId === null`), serta mencegah script berbahaya & prompt-injection diproses LLM.

**Architecture:** Modul murni `src/lib/ai/inputGuard.ts` menyediakan `detectMaliciousInput`, `sanitizeTextForAi`, dan konstanta pesan penolakan. Guard diterapkan di Livechat (`POST /api/public/livechat/messages`), WhatsApp webhook (`POST /api/webhooks/gateway`), `src/lib/ai/autoResponder.ts`, dan `src/lib/ai/chatAudit.ts`.

**Tech Stack:** TypeScript, Next.js 16 App Router, Cloudflare KV (`PINTSEND_CACHE`), Vitest.

---

### Task 1: `src/lib/ai/inputGuard.ts` + Unit Tests (`src/lib/ai/inputGuard.test.ts`)
- [ ] Tulis failing tests untuk script injection (`<script>`, `eval(`, `UNION SELECT`), prompt injection (`ignore previous instructions`, `[SYSTEM]`), teks normal bahasa Indonesia (tidak false-positive), dan `sanitizeTextForAi`.
- [ ] Implementasikan `src/lib/ai/inputGuard.ts` dan pastikan tests GREEN.

### Task 2: Media Gate di Livechat & WhatsApp Webhook
- [ ] `src/app/api/public/livechat/messages/route.ts`: cek `assignedAgentId` percakapan aktif; jika `null` dan payload berisi `mediaUrl` atau `type !== "text"`, kembalikan `403`.
- [ ] `src/app/api/webhooks/gateway/route.ts`: jika `isMedia && conv && conv.assignedAgentId === null`, blokir `BotRule` dan `maybeRunAiAutoReply`, lalu kirim balasan sopan sekali per 5 menit (KV cooldown).

### Task 3: Prompt-Injection Guard & Delimiter Hardening di `autoResponder.ts` & `chatAudit.ts`
- [ ] `src/lib/ai/autoResponder.ts`: jalankan `detectMaliciousInput(text)` sebelum `callGeminiJson` — jika positif, terapkan `applyTrustPenalty` dan balas penolakan statis aman tanpa memanggil LLM; bungkus teks user dengan `sanitizeTextForAi` + `<USER_UNTRUSTED_TEXT>`.
- [ ] `src/lib/ai/chatAudit.ts`: sanitasi transkrip dengan `sanitizeTextForAi` dan bungkus dengan `<USER_UNTRUSTED_TEXT>`.
- [ ] Tambah test di `src/lib/ai/autoResponder.test.ts`, jalankan `npx eslint`, `npx vitest run`, dan `npm run deploy`.
