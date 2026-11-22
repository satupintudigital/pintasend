<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 🧭 PintaSend (f.k.a. Wavio) — Panduan AI Agent & Memory

> Platform WhatsApp Gateway multi-tenant terdistribusi (Cloudflare Workers + Gateway Baileys on Ionos VPS).

## ⚡ Fakta Kunci & Arsitektur
- **Frontend / API Gateway:** Next.js 16 (App Router) + OpenNext deployed as Cloudflare Worker (`pintasend.satupintudigital.co.id`).
- **Database:** Neon PostgreSQL + Cloudflare D1 (`pintasend-auth`) + Cloudflare KV (`PINTSEND_CACHE`, `PINTSEND_RATE_LIMIT`).
- **Gateway Engine:** Container Docker Baileys di VPS Ionos (`165.22.100.x` / Frankfurt, Jerman) via Cloudflare Tunnel (`gateway.satupintudigital.co.id`).
- **Cloudflare Account:** `27dcf7fd21465b182eb50ef0e0474a12` (profil wrangler `satupintudigital`).
- **Watermark Format:** `via PintaSend\nhttps://pintasend.satupintudigital.co.id` (menggunakan pemisah baris baru agar tidak terpotong di bubble chat WhatsApp).
- **Latency Optimization:** Pemeriksaan pra-kirim (`checkRateLimit`, `getTenantConfig`, `resolveReadyDeviceForTenant`, `resolveWatermarkFootnote`) dan pencatatan pasca-kirim (`insertMessageLog`, `spendCredit`, `setIdempotencyRecord`) dieksekusi secara paralel (`Promise.all`).
- **Connect Flow:** `/connect` page menerima query `storeUrl` atau `redirectUrl` untuk mengarahkan pengguna kembali ke dashboard admin toko pemanggil setelah pairing/QR code.

## 🦋 Bend — Bahasa Formal & Bukti Kebenaran untuk Agent (bendlang/bend)

Bend (https://github.com/bendlang/bend) adalah bahasa dependently-typed, affine yang diperiksa dalam satu lalang bersebelahan dan berjalan massively parallel di CPU threads dan GPU. Lewat `LAWS.bend`, aturan aplikasi dinyatakan sebagai hukum dan dipaksa secara matematis oleh compiler — AI tidak dapat meng-commit pelanggaran hukum.

Setup agent ini untuk Bend:

- **Install (Windows, native — tanpa WSL/Linux):** Bend CLI adalah TypeScript dan berjalan di Bun. Sudah terpasang di `C:\Users\synar\.bend\`; shim `bend`, `bend-lint`, `bend-fmt` ada di `C:\Users\synar\.bend\bin` dan sudah masuk PATH. Detail + cara update: `C:\Users\synar\.bend\README.md`
- **Tersedia:** `bend file.bend` (check + run lane JS), `bend file.bend --check-only`, `bend PROOF.bend`, `bend PROOF.bend --verdict` (kernel Lean 4.34.0 native via elan, ~0,7 dtk), `bend guide`, `bend base`, `-o file.js`, `-o file.c`, `bend-lint`, `bend-fmt`
- **Butuh Linux/macOS/WSL:** biner native (`-o file` tanpa ekstensi: C-nya memakai `pthread.h`/`sys/mman.h`/`poll.h`), GPU `!` (Metal/CUDA), dan `--publish` (path guard POSIX-only, by design)
- **Pelajari:** jalankan `bend guide`
- **Hukum:** tulis aturan tak-terlanggar di `LAWS.bend`, contoh: `law saldo_nol: for acc: List<Account> { sum(acc.balance) == 0n : Bool }`
- **Sebelum commit:** jalankan `bend PROOF.bend`
- **Parallelisme:** bagi tugas menjadi dua, biarkan Beng menyebarkan panggilan ke semua core, lalu gabungkan kembali
- **Kunci repo Bend:** `bend2/bend.ts` (bahasa: parser, theory, checker — human-written, **JANGAN diedit**); `bend2/comp.ts` (compiler: C runtime, C emitter, JS emitter); `bend2/main.ts` (CLI); `bend2/base.bend` (prelude); `bendtt.lean` (kernel terverifikasi Lean, v4.34.0)
- **Target:** C, Metal, CUDA, JavaScript. Batasan: tanpa U64/I64/F64, tanpa TLS/HTTP/JSON/regex bawaan, nilai affine, rekursi harus mengakhiri

Referensi: `README.md`, `AGENTS.md` (repo bend), `guide/GUIDE.md`, `paper/` (BendTT.pdf, BendRT.pdf)

