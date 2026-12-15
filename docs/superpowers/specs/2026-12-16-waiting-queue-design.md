# Desain Waiting List Agent & Persetujuan User (Opsi 2)

**Tanggal:** 2026-12-16
**Status:** Menunggu review & persetujuan user

## 1. Masalah yang Diselesaikan
1. Pertanyaan di luar Knowledge Base (mis. *"Siapa pendiri nya?"*) memicu `shouldEscalate: true` secara otomatis tanpa permintaan user, lalu langsung mengeset `botPaused = true` sehingga pertanyaan berikutnya (*"Dimana datacenter nya?"*) tidak dibalas AI.
2. Tidak ada mekanisme persetujuan user sebelum disambungkan ke agent, dan tidak ada antrean (waiting list) beserta pencatatan metrik waktu tunggu & lama penanganan operator.

## 2. Arsitektur & Model Data (`AgentWaitingQueue`)

Menambahkan model `AgentWaitingQueue` di `prisma/schema.prisma` dan migrasi SQL `prisma/migrations/2026-12-16-waiting-queue.sql`:

- `id` (`UUID`, PK)
- `tenantId` (`String`)
- `conversationId` (`String`)
- `channelType` (`String`)
- `reason` (`String`: `"user_approved"` | `"user_requested"` | `"keyword"`)
- `status` (`String`: `"waiting"` | `"claimed"` | `"resolved"` | `"cancelled"`)
- `requestedAt` (`DateTime`, default `NOW()`)
- `claimedAt` (`DateTime?`)
- `claimedByUserId` (`String?`)
- `resolvedAt` (`DateTime?`)
- `waitDurationSec` (`Int?` — `claimedAt - requestedAt` dalam detik)
- `handleDurationSec` (`Int?` — `resolvedAt - claimedAt` dalam detik)
- `createdAt`, `updatedAt` (`DateTime`)
- Index: `(tenantId, status, requestedAt)` dan `(tenantId, conversationId, status)`

## 3. Alur AI Auto-Responder (`src/lib/ai/autoResponder.ts`)

1. **Out-of-KB tanpa permintaan agent:**
   - AI **tidak** mengeset `shouldEscalate: true`.
   - AI menjawab jujur bahwa informasi belum tersedia dan **meminta persetujuan user** terlebih dahulu (contoh: *"Maaf Kak, informasi tersebut belum tersedia di sistem kami. Apakah Kakak ingin disambungkan ke tim agent / CS kami?"*).
   - `botPaused` tetap `false`, tidak masuk waiting list.
2. **User menyetujui atau meminta langsung ke agent:**
   - `shouldEscalate: true` hanya jika user secara eksplisit meminta agent/CS/admin, atau menjawab setuju (*"ya"*, *"mau"*, *"boleh"*, *"silakan"*) setelah AI menanyakan persetujuan sambung ke agent.
   - Sistem memanggil `enqueueWaitingList()` yang:
     - Membuat record `"AgentWaitingQueue"` dengan `status = 'waiting'` (idempoten: tidak membuat duplikat jika sudah ada entry `'waiting'` aktif pada percakapan yang sama).
     - Mengubah `Conversation.status = 'pending'`, **dengan tetap menjaga `botPaused = false`** agar user tetap bisa tanya-jawab dengan AI selama menunggu operator.
     - Mencatat `ConversationEvent` (`"ai_waiting_list"`) dan mengirim event realtime `conversation.updated`.
     - Mengirim konfirmasi bahwa permintaan sudah masuk ke daftar tunggu (waiting list) dan user tetap dapat bertanya ke AI sambil menunggu.

## 4. Siklus Claim & Resolve Operator

1. **Saat operator Claim (`PATCH /api/inbox/conversations/[id]/assign`) atau membalas pesan (`POST /api/inbox/conversations/[id]/messages`):**
   - Entry `"AgentWaitingQueue"` dengan `status = 'waiting'` diupdate menjadi `status = 'claimed'`, `claimedAt = NOW()`, `claimedByUserId = user.id`, `waitDurationSec = EXTRACT(EPOCH FROM (NOW() - "requestedAt"))::int`.
   - `Conversation.status` menjadi `'open'`, `assignedAgentId = user.id`, `botPaused = true`.
2. **Saat operator Resolve (`status = 'resolved'`):**
   - Entry `"AgentWaitingQueue"` dengan `status IN ('waiting', 'claimed')` diupdate menjadi `status = 'resolved'`, `resolvedAt = NOW()`, `handleDurationSec = CASE WHEN "claimedAt" IS NOT NULL THEN EXTRACT(EPOCH FROM (NOW() - "claimedAt"))::int ELSE NULL END`.

## 5. Inbox API & UI

- `GET /api/inbox/conversations`: mendukung `filter=waiting` (percakapan yang memiliki entry waiting list aktif / `status = 'pending'`) dan menyertakan field `waitingSince` dari `AgentWaitingQueue`.
- `ConversationList.tsx`: menambahkan tab filter **`Waiting`** serta badge **`Waiting List`** pada item percakapan yang sedang mengantre.
- `ChatThread.tsx`: menampilkan badge **`Waiting List`** di header percakapan saat status antrean aktif, berdampingan dengan status **`AI Aktif`**.
