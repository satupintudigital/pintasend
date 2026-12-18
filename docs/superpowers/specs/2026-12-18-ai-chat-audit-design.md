# AI Chat Quality & Lead Neglect Audit Design

**Date:** 2026-12-18  
**Status:** Approved  
**Parent Spec:** `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md`

---

## 1. Tujuan
Memberikan visibilitas penuh kepada **Tenant Admin / Owner** atas kualitas respons operator/member dan potensi **leads terbengkalai** (*neglected leads*), secara otomatis dan adaptif tanpa membebani operator maupun membuang kuota LLM saat sepi.

---

## 2. Mekanisme Adaptive Interval (1–10 Menit)
- **Trigger:** Cron ringan tiap 1 menit (`*/1 * * * *`) atau endpoint `POST /api/internal/chat-audits/run` (dilindungi `x-cron-secret` / Admin session).
- **Zero-Neon Idle Check:**
  - Cek jumlah pesan baru dalam 15 menit terakhir dari **D1 `pintasend-chat`** (`MessageLog`).
  - Hitung interval adaptif berdasarkan intensitas pesan 15 menit terakhir:
    - `>= 20` pesan → **1 menit**
    - `5–19` pesan → **5 menit**
    - `1–4` pesan → **10 menit**
    - `0` pesan baru → **skip total** (0 panggilan LLM).
  - Cek key KV `audit:last_run:<tenantId>`: jika `now - lastRun < intervalMs`, skip tenant tersebut.
- **Per-Conversation Deduplication:**
  - Hanya mengaudit percakapan yang `lastMessageId` terbarunya berbeda dari `ChatAuditResult.lastAuditedMessageId` (dan memiliki pesan dari pelanggan atau operator).
  - Setiap panggilan LLM menggunakan `callGeminiJson` + `recordAiUsage(..., feature: "chat_audit")` agar biaya token tercatat di `AiUsageLog`.

---

## 3. Data Model (`ChatAuditResult` di Neon Postgres)
```prisma
model ChatAuditResult {
  id                   String   @id @default(uuid(7))
  tenantId             String
  tenant               Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  conversationId       String   @unique
  agentUserId          String?
  agentName            String?
  contactName          String?
  channelType          String   @default("whatsapp_baileys")
  score                Int      @default(0) // 0..100
  grade                String   @default("good") // good | needs_improvement | neglected_lead
  isLeadProspect       Boolean  @default(false)
  neglectedReason      String?
  recommendation       String?
  lastAuditedMessageId String?
  auditedMessageCount  Int      @default(0)
  auditedAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt @default(now())

  @@index([tenantId, grade, auditedAt(sort: Desc)])
  @@index([tenantId, agentUserId])
}
```

---

## 4. RBAC & Visibilitas Ketat (Admin-Only)
- **Role yang diizinkan:** `owner`, `admin`, `tenant_admin`, `platform_admin` (`canViewChatAudit(principal)`).
- **Role yang diblokir (`403 Forbidden`):** `member`, `agent`, `supervisor` — tidak bisa memanggil `/api/inbox/chat-audits` dan tidak melihat tab **Audit Chat AI** di `/analytics`.

---

## 5. UI Dashboard (`/analytics` → Tab `Audit Chat AI`)
- **KPI Summary Cards:** Total Percakapan Diaudit, **Prospek Terbengkalai (`neglected_lead`)**, **Perlu Perbaikan (`needs_improvement`)**, dan Rata-rata Skor Kualitas (`0–100`).
- **Rekap per Operator:** Skor rata-rata, jumlah chat, dan jumlah `neglected_lead` per operator.
- **Daftar Temuan Audit:** Filter (`Semua`, `Prospek Terbengkalai`, `Perlu Perbaikan`, `Baik`), alasan terbengkalai, rekomendasi AI, tombol **Buka Percakapan** (`/inbox?conversationId=...`), serta tombol **Audit Sekarang** untuk pemicu manual.
