# Spesifikasi Desain: LLM Auto-Reply, Knowledge Base & AI Usage Tracking

**Tanggal:** 2026-12-15  
**Status:** Disetujui  
**Model Default:** `gemini-3.5-flash-lite`

---

## 1. Ringkasan & Tujuan
Menambahkan sistem **Auto-Reply berbasis LLM (Gemini) & Knowledge Base** lintas channel (`whatsapp_baileys` dan `livechat`) yang otomatis mengambil alih percakapan saat belum ditangani operator, dilepas oleh operator (*unassigned*), atau setelah ditandai selesai (*resolved*). Setiap pemakaian API LLM dicatat lengkap dengan metrik token (`AiUsageLog`) untuk kebutuhan perhitungan biaya (*cost accounting*) per tenant.

---

## 2. Arsitektur & Alur Handover

```mermaid
flowchart TD
    Inbound["Pesan Masuk (WhatsApp / Livechat)"] --> Reopen["Resolve Conversation (Reopen jika status=resolved)"]
    Reopen --> Gate{"assignedAgentId == null AND botPaused == false?"}
    Gate -->|"Tidak (Ditangani Operator)"| WaitAgent["Masuk Inbox Operator"]
    Gate -->|"Ya"| RuleCheck{"Cocok BotRule Keyword?"}
    RuleCheck -->|"Ya"| SendRule["Kirim Balasan BotRule"]
    RuleCheck -->|"Tidak"| AiCheck{"AiBotConfig.isActive?"}
    AiCheck -->|"Tidak"| WaitAgent
    AiCheck -->|"Ya"| EscalateKw{"Cocok Keyword Eskalasi?"}
    EscalateKw -->|"Ya"| DoEscalate["Kirim EscalationMsg + botPaused=true + status=pending"]
    EscalateKw -->|"Tidak"| CallGemini["Retrieval KnowledgeEntry + 12 Pesan Terakhir -> Gemini"]
    CallGemini --> LogUsage["Catat Token ke AiUsageLog"]
    LogUsage --> GeminiEscalate{"shouldEscalate?"}
    GeminiEscalate -->|"Ya"| DoEscalate
    GeminiEscalate -->|"Tidak"| SendAi["Kirim Balasan AI + MessageLog(bot) + Realtime Push"]
```

### Aturan Siklus Handover
1. **Operator Melepas / Menyelesaikan Chat (`PATCH /api/inbox/conversations/[id]/assign`):**
   - Jika `assignedAgentId` diubah ke `null` **atau** `status` diubah ke `"resolved"`, sistem otomatis mengatur `botPaused = false`.
2. **Pesan Baru Masuk (`resolveOrCreateConversation`):**
   - Jika percakapan sebelumnya berstatus `"resolved"`, pesan baru dari pelanggan akan membuat/membuka percakapan aktif (`botPaused = false`, `assignedAgentId = null`), sehingga AI langsung aktif.
3. **Operator Membalas / Mengambil Chat:**
   - Saat operator mengirim balasan di Inbox (`POST /api/inbox/conversations/[id]/messages`), `botPaused = true` diset otomatis.
   - Operator juga dapat menjeda/mengaktifkan AI secara manual pada header `ChatThread` (`PATCH /api/inbox/conversations/[id]/assign` dengan `botPaused: boolean`).

---

## 3. Skema Database (Neon PostgreSQL)

1. **`AiBotConfig`** (`tenantId` unique):
   - `id`, `tenantId` (unique, FK → `Tenant`), `isActive` (Boolean, default `false`), `personaName` (default `"Asisten AI"`), `systemPrompt`, `escalationMessage`, `escalationKeywordsJson` (JSON array string), `channelsJson` (JSON array string, default `'["whatsapp_baileys","livechat"]'`), `createdAt`, `updatedAt`.
2. **`KnowledgeEntry`**:
   - `id`, `tenantId` (FK → `Tenant`), `title`, `category`, `content`, `keywords`, `isActive` (Boolean, default `true`), `createdBy`, `createdAt`, `updatedAt`.
3. **`AiUsageLog`** (pencatatan biaya/token setiap panggilan LLM):
   - `id`, `tenantId` (FK → `Tenant`), `userId` (nullable), `conversationId` (nullable), `feature` (`"auto_reply" | "template_generate" | "playground"`), `model`, `promptTokens` (Int), `candidatesTokens` (Int), `totalTokens` (Int), `latencyMs` (Int), `status` (`"success" | "error"`), `errorMessage` (nullable), `createdAt`.
   - Index: `(tenantId, createdAt DESC)` dan `(tenantId, feature, createdAt DESC)`.

---

## 4. Retrieval Knowledge Base & Gemini Client
- **Smart Chunk Retrieval (`selectRelevantKnowledge`):** Mengambil entri `KnowledgeEntry` aktif milik tenant, memberi skor relevansi berdasarkan kecocokan token pertanyaan user pada `title`, `keywords`, `category`, dan `content`, lalu mengambil maksimal 8 entri paling relevan (dengan batas total karakter aman untuk prompt).
- **Gemini Client (`src/lib/ai/gemini.ts`):** Memanggil `gemini-3.5-flash-lite` (atau `GEMINI_MODEL`), mem-parsing `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`), serta selalu memanggil `recordAiUsage(...)` secara best-effort (baik saat `success` maupun `error`) — termasuk dari endpoint `POST /api/inbox/canned-responses/generate` yang sudah ada.

---

## 5. RBAC & UI Manajemen
- **RBAC (`src/lib/abac.ts`):** Menambahkan permission `"bot:manage"` untuk role `supervisor`, `tenant_admin`, `owner`, dan `platform_admin`.
- **Dashboard `/dashboard/bot`:**
  - Tab **Pengaturan AI & Persona** (`GET/PUT /api/bot/ai-config`)
  - Tab **Knowledge Base** (`GET/POST/DELETE /api/bot/knowledge`, import massal teks/CSV, **Test Playground** `POST /api/bot/ai-test`, dan ringkasan **Pemakaian Token AI** `GET /api/bot/ai-usage`)
  - Tab **Rule Keyword** (`BotRule` existing tetap dipertahankan)
- **Inbox (`ChatThread.tsx`):** Indikator status AI (**AI Aktif** / **AI Dijeda**) dengan tombol toggle cepat di header percakapan.
