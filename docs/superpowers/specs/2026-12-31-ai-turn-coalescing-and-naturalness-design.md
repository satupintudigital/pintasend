# Spec: Optimasi AI Turn Coalescing, Escalation Precision, Anti-Spam & Naturalness

**Date:** 2026-12-31  
**Status:** Draft (Menunggu Review)  
**Basis Data Riset:** 540 pesan nyata tenant ITSI (`01a29b75-dc1c-78de-9af5-3a306f373ff0`, 23 percakapan aktif sejak 28 Des 2026, sampel detail 135 pesan masuk & 127 balasan bot).

---

## 1. Masalah yang Ditemukan dari Data Produksi

1. **Multi-bubble tidak di-debounce:** User sering mengirim 2–5 bubble dalam jeda **1,3–11,6 detik** (mis. salam → pertanyaan inti). Sistem langsung memanggil AI per bubble → konteks terpotong, kuota terbuang, dan muncul **9 kejadian** bot mengirim 2 balasan beruntun < 20 detik.
2. **False-positive keyword eskalasi:** `matchesEscalationKeyword()` memakai `lower.includes(k)`, sehingga `"min"` cocok di dalam `"minta"`, `"mimin"`, `"Teknik kimia min"`, `"Biaya nya berapa min"`, `"Selamat siang min"`. **8/8 kecocokan keyword di sampel ITSI adalah false positive.**
3. **False-positive anti-spam (`burst_spam`):** `detectLocalSpamOrGibberish()` memberi penalti bila ada ≥ 5 bubble dalam 30 detik tanpa melihat isi. Kasus nyata `naii🎀`: 5 bubble ucapan terima kasih & doa dalam 24 detik memicu peringatan kasar `(Level: 4/5)`.
4. **Ack/closing chatter & echo copy-paste bot:** **20/135 (~15%)** pesan masuk berupa ack/penutup pendek (`"Okeyy"`, `"Okeyy Terima kasih"`, `"Sebntar ya kak"`, `"aamiin"`). Ditemukan juga 2 kasus user menyalin & mengirim balik teks template bot sendiri.

---

## 2. Desain Arsitektur (4 Pilar)

### Pilar A — Smart Debounce / Turn Coalescing (`ctx.waitUntil` + D1 `AiTurnLock`)
- **Modul baru:** `src/lib/ai/turnCoalescer.ts` (dipanggil dari `src/app/api/webhooks/gateway/route.ts` khusus untuk pesan teks masuk WhatsApp; `poll.vote` dan `AiRetryJob` tetap memanggil `maybeRunAiAutoReply()` langsung).
- **Tabel lock ringan D1 (`pintasend-chat`):** `prisma/d1-migrations/2026-12-31-ai-turn-lock.sql`
  ```sql
  CREATE TABLE IF NOT EXISTS "AiTurnLock" (
    "conversationId" TEXT PRIMARY KEY,
    "lockedUntil" TEXT NOT NULL,
    "lastProcessedMessageId" TEXT,
    "updatedAt" TEXT NOT NULL
  );
  ```
- **Parameter default:**
  - `AI_DEBOUNCE_MS = 8_000` (tunggu 8 detik setelah bubble masuk untuk memberi ruang user menyelesaikan kalimat).
  - `AI_DEBOUNCE_MAX_WAIT_MS = 16_000` (batas tunggu maksimum sejak bubble pertama yang belum dibalas agar user yang mengetik terus tidak membuat bot diam selamanya; aman di bawah batas `ctx.waitUntil` 30 detik).
  - `AI_TURN_LOCK_TTL_MS = 25_000` (lock saat eksekusi AI berlangsung; dilepas di `finally`).
- **Alur eksekusi per webhook pesan teks:**
  1. Pesan sudah tersimpan di D1 `MessageLog` dengan `id` & `createdAt`.
  2. Sleep `AI_DEBOUNCE_MS`.
  3. Baca bubble masuk terbaru (non-internal note) di `MessageLog` untuk percakapan tersebut, serta bubble masuk tertua sejak balasan outgoing terakhir.
  4. Jika ada bubble masuk lebih baru dari `triggerMessageId` **DAN** `(now - oldestUnansweredMs) < AI_DEBOUNCE_MAX_WAIT_MS` → **keluar diam-diam** (biarkan invocation bubble terbaru membalas seluruh rangkaian).
  5. Klaim lock atomik di `AiTurnLock` (`WHERE lockedUntil <= now` dan `lastProcessedMessageId IS NOT latestIncomingId`). Jika gagal klaim → keluar diam-diam.
  6. Kumpulkan semua bubble masuk beruntun (maks 10, dedup baris identik berturut-turut) sejak outgoing terakhir menjadi **1 `incomingText` gabungan** (`\n`).
  7. Jalankan filter Pilar D (bot-echo & ack/closing) lalu `maybeRunAiAutoReply()`.
  8. Simpan `lastProcessedMessageId = latestIncomingId` dan lepaskan `lockedUntil = now` di `finally`.

### Pilar B — Word-Boundary & Intent-Aware Escalation Matching
- **Helper murni:** `matchesEscalationKeyword()` di `src/lib/ai/escalationMatch.ts` (diimpor `autoResponder.ts`).
- Gunakan batas kata Unicode (`(?:^|[^\p{L}\p{N}])kw(?:$|[^\p{L}\p{N}])`, flag `iu`) — `"min"` tidak akan pernah cocok dengan `"minta"`, `"mimin"`, `"peminat"`, `"aamiin"`.
- Kata sapaan ambigu (`"min"`, `"admin"`, `"cs"`):
  - **Tidak** memicu hard-escalation saat dipakai sebagai sapaan/kalimat tanya biasa (`"Teknik kimia min"`, `"Biaya nya berapa min"`, `"Selamat siang min, mau tanya..."`).
  - Memicu hard-escalation **hanya** jika berdiri sendiri (exact match seperti `"admin"` / `"cs"`) **atau** berpasangan dengan frasa permintaan handoff eksplisit (`hubungi`, `sambung`, `sambungkan`, `bicara`, `chat`, `minta`, `oper`, `alih`, `alihkan`, `butuh`, `panggil` + `admin`/`cs`/`operator`/`manusia`/`petugas`/`staff`/`min`).
- Keyword non-ambigu (mis. `"operator"`, `"manusia"`, `"komplain"`) tetap cocok via word-boundary.

### Pilar C — Perbaikan False-Positive Anti-Spam (`src/lib/ai/trustLevel.ts`)
- Tambahkan helper `isBenignChatter(text)` untuk mengenali sapaan, terima kasih, doa, dan ack pendek (`ok`, `oke`, `okeyy`, `iya`, `baik`, `makasih`, `terima kasih`, `aamiin`, `semoga`, `berharap`, `sebentar`, `sebntar`, `sip`, `siap`, dsb.).
- Abaikan pesan benign dari hitungan `burst_spam`.
- Naikkan ambang `burst_spam` dari `>= 4` bubble sebelumnya (`5 total`) menjadi `>= 7` bubble non-benign (`8 total`) dalam 30 detik.
- Pertahankan guard `gibberish` (simbol saja / huruf berulang ≥ 6) dan `repeated_spam` (teks identik ≥ 3× dalam 5 menit).

### Pilar D — Ack/Closing 0-Token, Bot-Echo Guard & Grouped Prompt Context
- **Helper murni:** `src/lib/ai/turnFilter.ts`
  1. **Bot-Echo Guard:** jika teks masuk (panjang ≥ 40 karakter) cocok ≥ 80% dengan salah satu dari 5 pesan outgoing bot terakhir → kirim balasan singkat 0-token (tanpa memanggil LLM): `"Sepertinya pesan tadi merupakan salinan pesan sebelumnya dari kami. Silakan tuliskan pertanyaan atau data yang ingin Kakak sampaikan ya."`
  2. **Ack / Closing Suppression (0 LLM tokens, 0 kuota AI):** jika seluruh `incomingText` gabungan hanya berisi filler/ack/terima kasih/penutup tanpa tanda tanya (`?`) **dan bukan jawaban afirmatif/negatif** (seperti `"ya"`, `"iya"`, `"iy"`, `"boleh"`, `"mau"`, `"bersedia"`, `"tidak"`, `"belum"` yang harus tetap masuk AI untuk alur lead/eskalasi):
     - Jika ada maksud **penutup/terima kasih/doa** (`terima kasih`, `makasih`, `cukup`, `selesai`, `semoga`, `aamiin`) dan bot **belum** mengirim balasan penutup dalam 10 menit terakhir → kirim 1 balasan penutup hangat 0-token: `"Sama-sama, Kak! Terima kasih sudah menghubungi kami. Jika nanti ada pertanyaan lagi, silakan chat kembali ya."`
     - Jika hanya filler (`ok`, `oke`, `okeyy`, `siap`, `sip`, `noted`, `sebntar ya kak`, `tunggu`) atau bot sudah mengirim penutup dalam 10 menit terakhir → **lewati tanpa membalas**.
- **Prompt & History Grouping (`src/lib/ai/autoResponder.ts`):**
  - Kelompokkan bubble beruntun dari pengirim yang sama di `historyText` menjadi satu blok agar konteks lebih rapat dan jelas.
  - Tambah 1 aturan wajib di prompt: *"Jika Pertanyaan Pelanggan terdiri dari beberapa baris (gabungan beberapa chat beruntun), pahami semuanya sebagai satu konteks utuh dan berikan SATU balasan alami yang menjawab seluruh poin penting secara berurutan."*
  - Pada `enqueueWaitingList`, hindari mengulang pesan tunggu `"Mohon tunggu sebentar..."` jika pesan serupa baru dikirim dalam 10 menit terakhir.

---

## 3. Batasan & Penanganan Error

- Bila `AiTurnLock` gagal diakses (mis. binding D1 tidak tersedia di dev/test), fallback ke eksekusi langsung tanpa memblokir balasan.
- Tidak ada operasi `KV.delete()` baru (patuh kebijakan kuota KV PintaSend).
- Tidak menambah perubahan pada `realtime-hub-pintasend` maupun Worker lain.
- Semua filter (eskalasi, benign chatter, ack/closing, echo) bersifat *pure functions* dan diuji penuh via unit test TDD.

---

## 4. Rencana Pengujian (TDD)

1. `src/lib/ai/escalationMatch.test.ts`: uji `"minta"`, `"mimin"`, `"Teknik kimia min"`, `"Biaya nya berapa min"`, `"Selamat siang min"` (false), vs `"admin"`, `"hubungi admin"`, `"sambungkan ke cs"`, `"bicara dengan manusia"`, `"komplain"` (true).
2. `src/lib/ai/turnFilter.test.ts`: uji bot-echo copy-paste, closing thank-you 1× vs dedup, pure filler ack skip, pesan multi-baris pertanyaan tetap diteruskan ke AI.
3. `src/lib/ai/trustLevel.test.ts`: uji skenario 5 pesan terima kasih/doa dalam 24 detik tidak kena `burst_spam`, sementara 8 pesan non-benign / spam berulang tetap kena.
4. `src/lib/ai/turnCoalescer.test.ts`: uji newer bubble menyebabkan yield diam-diam, coalescing multi-bubble menjadi 1 prompt, `maxWaitMs` mencegah starvation, lock atomik mencegah eksekusi ganda.
5. `src/lib/ai/autoResponder.test.ts`: uji integrasi word-boundary escalation, grouped history, dan no-op pada duplicate waiting message.
6. Verifikasi akhir: `npx vitest run` modul AI terkait + `npx tsc --noEmit`.
