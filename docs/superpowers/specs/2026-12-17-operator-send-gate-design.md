# Design: Gate Operator — Kirim Pesan Hanya Setelah Assign / Permintaan User

Tanggal: 2026-12-17
Status: Disetujui (design), menunggu eksekusi

## Latar Belakang

Operator multi-agent inbox saat ini dapat membalas pelanggan pada percakapan yang
bukan miliknya dan pada percakapan yang belum pernah diminta pelanggan. Gate yang
ada di `POST /api/inbox/conversations/[id]/messages` hanya memeriksa:

- ada baris `AgentWaitingQueue` berstatus `waiting`/`claimed` (`hasOperatorRequest`), atau
- percakapan di-assign ke **agen mana pun** (tidak harus pengirim),

dan endpoint `POST .../messages/retry` tidak memiliki gate sama sekali. UI composer
tidak mencegah apa pun sehingga operator mengetik balasan panjang baru kemudian
gagal karena 409.

Aturan baru (disetujui, tiga keputusan "opsi A"):

1. Hanya operator yang ditugaskan pada percakapan (`assignedAgentId === principal.id`)
   yang boleh mengirim balasan keluar. Supervisor/tenant admin/owner juga wajib
   claim terlebih dahulu.
2. Permintaan eksplisit user ke operator (`AgentWaitingQueue` berstatus `waiting`,
   percakapan unassigned) mengizinkan tepat satu balasan pertama yang sekaligus
   meng-auto-claim percakapan kepada pengirim.
3. UI mencegah (bukan hanya menampilkan error): composer terkunci ke mode
   Internal Note saat operator belum berhak membalas.

## Aturan Otorisasi (sumber tunggal)

Pesan keluar non-internal-note ke kontak pada inbox diizinkan hanya bila:

1. `Conversation.assignedAgentId === principal.id` **dan** `Conversation.status !== "resolved"`, atau
2. terdapat permintaan user terbuka (`AgentWaitingQueue` berstatus `waiting`) **dan**
   percakapan belum di-assign. Arm ini hanya mengotorisasi balasan pertama yang
   meng-auto-assign percakapan kepada pengirim; setelah itu arm 1 yang berlaku.

Catatan batas:

- Catatan internal (`isInternalNote`) selalu diizinkan — tidak pernah dikirim ke kanal.
- Kirim ke percakapan `resolved` tetap ditolak (konflik status), konsisten dengan perilaku saat ini.
- `platform_admin` dikecualikan dari syarat assignment karena baris user-nya tidak
  selalu ada di `User` tenant tujuan (assignment akan tidak valid); selain itu semua
  role wajib claim.
- Kiriman bot/sistem (auto-greeting, bot rule, AI auto-reply, CSAT prompt) tidak
  terpengaruh — jalur tersebut tidak mengautentikasi sebagai operator.

## Penegakan Server

### Helper bersama

Modul baru `src/lib/inbox/sendGate.ts`:

```ts
export interface SendGateConv {
  assignedAgentId: string | null;
  status: string;
  hasWaitingRequest: boolean; // EXISTS AgentWaitingQueue status = 'waiting'
}
export function evaluateOperatorSendGate(
  principal: { id: string; role: string },
  conv: SendGateConv,
): { allowed: boolean; reason: "not_owner" | "resolved" | null };
```

Semantik alur (dipakai kedua endpoint):

- `platform_admin` → allowed (tidak pernah `not_owner`; resolved tetap dicek).
- Arm 1: assign ke pengirim dan status bukan `resolved`.
- Arm 2: `hasWaitingRequest && assignedAgentId == null` (balasan pertama; auto-claim).

Alasan `not_owner` dipetakan ke 409 dengan pesan:
`"Percakapan belum ditugaskan kepada Anda. Claim percakapan terlebih dahulu sebelum membalas pelanggan."`
`resolved` dipetakan ke 409 dengan pesan konflik status serupa pola yang ada.

### `POST /api/inbox/conversations/[id]/messages`

- Ganti blok `hasOperatorConnection` dengan `evaluateOperatorSendGate`.
- Query percakapan (cabang D1 `?N` dan Neon `$N`) mengubah subquery
  `hasOperatorRequest` menjadi eksplisit `status = 'waiting'` (baris `claimed`
  saja tidak lagi mengotorisasi kirim).
- Saat kirim lolos via arm 2, UPDATE `Conversation` pasca-kirim juga men-set
  `"assignedAgentId" = COALESCE("assignedAgentId", senderId)` di kedua cabang SQL,
  berdampingan dengan klaim baris antrean (`claimedByUserId`), `botPaused = 1`,
  dan transisi `pending → open` yang sudah ada.

### `POST .../messages/retry`

- Tambahkan select `EXISTS (... status = 'waiting')` pada kedua cabang query
  percakapan, lalu panggil `evaluateOperatorSendGate` setelah load; tolak dengan
  409 pesan sama. Retry hanya boleh dilakukan operator yang ditugaskan (catatan
  internal tidak dapat di-retry — sudah ditolak hari ini).

## Pencegahan di UI (kosmetik; server tetap otoritatif)

`src/components/inbox/ChatThread.tsx`:

- Hitung `canReply`:
  - true bila `conversation.assignedAgentId === currentUser.id && conversation.status !== "resolved"`;
  - true bila percakapan unassigned dan ada permintaan terbuka (proksi klien:
    `conversation.status === "pending" || conversation.waitingStatus === "waiting"`);
  - false lainnya (termasuk `platform_admin` yang bukan assignee — proksi klien
    tidak punya pengecualian role; mereka tetap bisa lewat server bila perlu).
- Saat `!canReply`:
  - toggle Reply/Internal Note terkunci ke Internal Note; tombol kirim menyimpan note;
  - placeholder textarea menjadi "Claim percakapan untuk membalas pelanggan…";
  - tombol Claim pada header diberi gaya aksen agar terlihat;
  - tombol kirim-ulang pesan gagal dinonaktifkan.
- Kasus waiting-request memakai jalur kirim normal — server meng-auto-claim dalam
  request yang sama; tidak ada round-trip tambahan.

## Model Data

Tanpa perubahan skema. Semantik `AgentWaitingQueue` diperketat:

- `waiting` = permintaan terbuka (mengotorisasi satu balasan pertama);
- `claimed` = terkonsumsi; `claimedByUserId` tetap mencatat siapa konsumennya.

## Testing

Perbarui/perluji test route yang ada (`route.test.ts` di samping kedua endpoint,
serta `inbox-routes.test.ts` bila relevan):

1. Member mengirim saat unassigned tanpa baris waiting → 409.
2. Member mengirim di percakapan milik agen lain → 409, termasuk saat baris antrean
   berstatus `claimed` (tidak lagi lolos).
3. Member mengirim dengan baris `waiting` dan percakapan unassigned → 201 dan UPDATE
   men-set `assignedAgentId` ke pengirim (assert SQL/argumen).
4. Supervisor/admin belum claim → 409; setelah assignment ke dirinya → 201.
5. Percakapan `resolved` milik sendiri → 409.
6. Catatan internal selalu 201 walau unassigned.
7. Endpoint retry: mirror kasus 1–3 (unassigned → 409; milik sendiri → sukses).
8. `evaluateOperatorSendGate` unit-test murni untuk matriks role × kondisi.
