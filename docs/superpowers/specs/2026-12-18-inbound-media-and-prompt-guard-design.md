# Inbound Media Restriction & Prompt-Injection Guard Design

**Date:** 2026-12-18  
**Status:** Approved

---

## 1. Tujuan
Mencegah user mengirim media/file non-teks maupun payload script/prompt-injection ketika percakapan masih ditangani oleh AI / Auto-Response (`assignedAgentId === null`), agar AI tidak memproses file/caption berbahaya sebagai instruksi.

---

## 2. Pertahanan 3 Lapis (`src/lib/ai/inputGuard.ts`)

1. **Lapis 1 — Pembatasan Media Saat Ditangani AI/Auto-Response (`assignedAgentId === null`):**
   - **Livechat (`POST /api/public/livechat/messages`):** Tolak `403` jika percakapan belum di-assign ke operator dan payload berisi `mediaUrl` atau `type !== "text"`.
   - **WhatsApp (`POST /api/webhooks/gateway`):** Jika pesan masuk bertipe media (`image`, `video`, `audio`, `voice`, `document`, `sticker`) dan `conv.assignedAgentId === null`, jangan teruskan ke `maybeRunAiAutoReply` / `BotRule`. Kirim balasan sopan (cooldown KV 5 menit `media-guard:<tenantId>:<convId>`) agar user tahu hanya pesan teks yang diproses sebelum terhubung ke operator.
   - Setelah percakapan di-claim operator (`assignedAgentId !== null`), media tetap diterima normal.

2. **Lapis 2 — Deteksi Script & Prompt Injection (`detectMaliciousInput`):**
   - Memeriksa pola script/code injection (`<script`, `javascript:`, `onerror=`, `onload=`, `eval(`, `Function(`, `process.env`, `child_process`, `<?php`, `UNION SELECT`, `DROP TABLE`) dan prompt-injection (`ignore previous instructions`, `ignore all above`, `system prompt`, `reveal your instructions`, `jailbreak`, `[SYSTEM]`, `[OPERATOR]`, `bypass rules`).
   - Jika terdeteksi di `maybeRunAiAutoReply`: blokir pemanggilan LLM (0 token), berikan penalti `applyTrustPenalty` pada Contact Trust Level (auto-lock 72 jam jika Level 1), dan balas pesan penolakan aman.

3. **Lapis 3 — Hardened Prompt Delimiter (`sanitizeTextForAi`):**
   - Menghapus/menetralkan tag delimiter XML/kontrol, serta membungkus input pelanggan di `autoResponder.ts` dan `chatAudit.ts` dengan `<USER_UNTRUSTED_TEXT>...</USER_UNTRUSTED_TEXT>` disertai instruksi tegas agar LLM hanya memperlakukannya sebagai data mentah.
