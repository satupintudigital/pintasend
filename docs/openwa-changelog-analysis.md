# OpenWA Changelog Analysis — v0.31.0 → v0.41.2

> **Cara pakai file ini:** ini adalah hasil analisa CHANGELOG resmi OpenWA (github.com/rmyndharis/OpenWA) untuk rentang upgrade yang sudah dilakukan. Untuk update berikutnya, **patch file ini**: tambah section baru di atas "Status Upgrade" dengan pola yang sama (tabel ringkas → fitur baru → perubahan perilaku → perbaikan → optimasi → keamanan → catatan upgrade → dampak PintaSend → verifikasi), lalu perbarui baris "Rentang analisa" di bawah.
>
> **Rentang analisa:** v0.31.0 (2026-11-21) → v0.41.2 (2026-12-20) — 10 rilis minor, ~1355 commit.
> **Sumber:** CHANGELOG.md upstream (tag `v0.41.2`), dianalisa per slice rilis oleh subagent pada 2026-12-22.
> **Deployment yang dianalisa:** server `aizen` (38.46.205.19), `/home/apps/openwa`, single-node, Docker Compose, SQLite (`openwa.sqlite` + `main.sqlite`), engine Baileys, media S3 Backblaze B2 (`myopenwa`), 5 plugin eksternal (after-hours, chat-flow, faq-bot, gsheets-logger, http-action).

## Status Upgrade

| Item | Nilai |
|---|---|
| Versi sebelumnya | 0.31.0 (image build 2026-11-21) |
| Versi sekarang | **0.41.2** (image build 2026-12-20, revision `6c01a06`) |
| Tanggal upgrade | 2026-12-22 |
| Lokasi | `/home/apps/openwa` (compose project `openwa`) |
| Image | `ghcr.io/rmyndharis/openwa:latest` (digest `sha256:2f12b8c…`) |
| Backup pra-upgrade | `/home/backups/openwa-pre-upgrade-clean-20261222-101514/` (data-clean.tar.gz 71.5 MB, snapshot saat container stop) |
| Backup live pertama | `/home/backups/openwa-pre-upgrade-20261222-101233/` (saat container masih jalan — kurang konsisten, hanya cadangan) |
| Perubahan lokal server | Hanya untracked: `docker-compose.override.yml` (image rilis + bind `/home/apps/openwa/data`), `.env`, direktori data/backup, script probe lama (`data/dnsprobe.mjs`, `data/longprobe.mjs`). `docker-compose.yml` bersih upstream. |
| Prosedur upgrade | `git checkout v0.41.2` → `docker compose pull openwa-api` → stop → snapshot data → `docker compose up -d --remove-orphans` → hapus `openwa-docker-proxy` lama (v0.41.2 menjadikannya profile opsional) |

---

# Rilis 0.41.2 (2026-12-20) — patch hardening

**Fix:** PostgreSQL `sessionId`/`createdAt`/`id` di-double-quote di `enforceLimit()`; schema-qualification `options.schema` di `pg-schema-ddl`, `migrations-main/*`, `BuiltInFtsProvider`, `MessageService`, `postgres-restore-lock`, `InfraDataService`, `PluginInstanceService`, `main-connection`, `migrate-main-sqlite-to-postgres`; `SessionOwnershipService.releaseCaptured()` clear ownership sinkron sebelum COMMIT (fix phantom ownership & retired generation); webhook `claimedAt` filter di dead-letter row, job queue `stopLostCopy`/preflight refusal diselesaikan sebagai `'failed'`; `PluginInstanceService.regenerateSecret()` diserialisasi; import data: stop sesi yang dibuat antara pra-transaksi dan `DELETE FROM sessions`, parse `message_batches.created_at` UTC tanpa potong milidetik; fix sintaks SDK docs (PHP/Java).

**Dampak PintaSend:** tidak ada perubahan API. Single-node SQLite tidak terdampak item PostgreSQL.

---

# Rilis 0.41.1 (2026-12-20) — patch hardening

**Fix:** clear `proofInFlight` pada invalidasi peer proof (probe in-flight yang invalid re-verify sekali, bukan gagal 503 permanen); schema-qualification subquery `api_keys`/`lid_mappings` di `AuthService` dan `MessageMutationProjector`.

**Dampak PintaSend:** tidak ada.

---

# Rilis 0.41.0 (2026-12-20)

## Fitur baru

- **Unduh media channel `@newsletter` (keyless) via HTTPS** (Baileys) — session proxy dispatcher, cek URL/redirect, cap ukuran/timeout, verifikasi `fileSha256` 32 byte.
- **5 route POST baru menerima `Idempotency-Key`**: `status/send-text`, `status/send-image`, `status/send-video`, `status/send-voice`, `POST /groups` (di luar 14 route send yang sudah ada); reuse key beda route/payload → `422`.
- **Pagination opsional di `StatusStoreService.list()`** + index `IDX_status_updates_sessionId_expiresAt`.
- **Peringatan boot** bila `MESSAGE_RETENTION_DAYS=0` + inline DB media, atau `MESSAGE_INLINE_MEDIA=archive` + `CHAT_MEDIA_ARCHIVE_TTL_DAYS=0`.
- Helm: `NetworkPolicy` opt-in, `updateStrategy`, `topologySpreadConstraints`, penegakan `STORAGE_TYPE=s3` untuk `replicaCount>1` (tidak relevan single-node).

## Perubahan perilaku penting

- ⚠️ **`send-template` wajib capability `templates:read`** di samping `messages:send` pada API key capability-restricted. (PintaSend pakai admin key penuh → aman.)
- **Redrive endpoint**: `403` bila `sessionId` di luar `allowedSessions`; `503` bila antrean jenuh; batch redrive diserialisasi per sesi.
- **Boot produksi menolak placeholder secret** (`SESSION_PROXY_SECRET`, `API_KEY_PEPPER`, `change-me-to-a-long-random-string`) dan env timeout > `MAX_TIMER_MS`. (`.env` aizen tidak memakai secret placeholder → boot aman, terverifikasi.)
- **HTTP**: `Content-Length` tak kanonik/raksasa → `413` + `Connection: close`.
- **WebSocket**: `subscribe` putus `UNAUTHORIZED` instan bila field otorisasi key berubah sejak koneksi.
- **Idempotency key di-scope per `(sessionId, apiKeyId, idempotencyKey)`** — key berbeda tidak lagi bentrok (migrasi boot `ScopeSendIdempotencyKeyByApiKey…`).
- **Automation rules**: balasan otomatis ditekan pada chat handover `'human'`/`'closed'`; hanya balas saat `'bot'`/unset.
- **Baileys `message-secrets.json`** di-flush debounce 15 menit + saat sesi stop; SIGKILL antar flush bisa kehilangan entri terbaru.
- **Migrasi boot**: `AddOpenIntegrationDeliveryFailureUniqueIndex…` (dedup duplikat open unclaimed; revert tidak memulihkan), `AddStatusUpdatesSessionExpiresAtIndex…`, `ScopeSendIdempotencyKeyByApiKey…`, `DropMessagesCreatedAtIndex…` (redundan).
- Plugin capability argument budget: 50.000 expanded nodes / depth 32 / 4 MiB (128 MiB `ctx.net.fetch` & `ctx.conversations.send`); `ctx.storage.set` 100.000 nodes, tolak biner; maks 8 fetch concurrent per plugin.

## Perbaikan

- `inboundLimiter` pindah ke dalam `resolveInboundMedia` — teks/edit/revoke tidak antre di belakang unduhan media.
- Pesan/edit/reaction/vote saat reconnect catch-up tetap tersimpan & dikirim sekali sesi ready (hingga 7 hari).
- Unwrap `audioStickerMessage`; fallback media URL terverifikasi saat `directPath` channel 404/410.
- Batch `BaileysAuthStore.keys.get/set`; coalesce `persistLidMapping`; cache `BaileysVersionResolver` atomik.
- `SsrfBlockedError` tidak lagi mengunci idempotency key; `SendPacingService` pruning aman; normalisasi timestamp `PendingMessageReaperService`.
- `storage-transfer.ts` temp file ke data volume; probe `HeadBucket` throttled; kedua `S3Client` di-destroy saat shutdown.
- Dedup `integration_delivery_failures` saat backup import & `synchronize`.

## Optimasi

- Drop index `IDX_messages_createdAt` redundan (write amplification turun).
- Dashboard: virtualisasi daftar chat besar; `MetricsService` lazy sampling; `exceedsBodyNesting` iteratif; export chunk terbatas-byte.
- Budget decode media status agregat (`STATUS_COLLECT_MEDIA_BUDGET_BYTES`).

## Keamanan

- Otorisasi redrive `403` sebelum eksekusi; search scope intersect `query.sessionId` dengan scope pemanggil; signature ingress webhook timestamp `/^\d+$/`; placeholder secret ditolak; WS putus saat key menyimpang; `regenerateSecret()` diserialisasi; healthcheck PG pakai ekspansi env.

---

# Rilis 0.40.0 (2026-12-17)

## Fitur / perubahan

- **Idempotency-Key** di 5 route status/group (lihat 0.41.0).
- **Migrasi `AddSessionPairedCredential…`**: kolom nullable `sessions.pairedCredential`/`pairedCredentialAt`; sesi yang kredensialnya berbeda dari set terakhir `READY` tidak di-auto-start.
- **Auto-start & takeover sweep melewati sesi linked tanpa kredensial** (semua instalasi, dengan warning). `409 SESSION_CREDENTIALS_ON_OTHER_NODE` **hanya di node dengan `NODE_URL`** — single-node tanpa `NODE_URL` tidak terdampak.
- **Single-node**: start kedua untuk sesi yang sudah jalan → `400` sebelum cek penempatan kredensial; kontainer single-node yang dibuat ulang bisa pairing lagi; edit/reaction/status pulih dari recovery journal hingga lease TTL.
- **Baileys**: pesan/reaction/edit/delete/pin/status yang gagal sebelum write tidak lagi menjawab "mungkin terjadi" dan membebaskan Idempotency-Key.
- **Unduhan media inbound**: resolve tipe MMS via `WAWebMmsMediaTypes.getMsgMediaType` (fix pesan interactive WhatsApp Business); media yang belum ter-resolve diukur terhadap `MEDIA_DOWNLOAD_MAX_BYTES`.
- **SDK (5 bahasa, 0.20.0)**: constructor menolak `baseUrl`/`apiKey` kosong/tak terurai/tanpa host/karakter kontrol.
- **`scripts/backup.sh` & `restore.sh`**: staging default `$BACKUP_DIR` (bukan `/tmp`); restore butuh ruang salinan kedua; exit code baru.

## Perbaikan

- Balapan reconnect-drop saat startup; abort reconnect pada close terminal 440/403; `logout()` penuh sebelum socket; fencing atomic auth-store di seluruh jalur disconnect/destroy/purge.
- Error throttling 429 dipertahankan di `send()`/`sendProduct()`; `groupMetadata()` gagal dipetakan di `deleteMessage()`.
- Recovery journal: perbaiki `writeSync` parsial (torn lines), zero-byte write = kegagalan.
- Idempotency key dilepas saat penolakan pre-send (retry berikutnya sukses).
- `409` import setelah `stopOrphans` menyebut engine yang dihentikan.

---

# Rilis 0.39.x (0.39.0 2026-12-15, 0.39.1, 0.39.2 2026-12-16)

## Fitur / perubahan

- **`relink=true`** di `POST /sessions/:id/start` — pairing ulang eksplisit (berguna single-node saat container dibuat ulang).
- **Metrik `openwa_inbound_media_downloads_total{outcome}`** (`ok`/`omitted_cap`/`omitted_error`/`omitted_timeout`) + peringatan per-build WhatsApp Web.
- **Helper migrasi SQLite→PostgreSQL idempoten** (`npm run migrate:main-to-postgres`) — hanya relevan jika pindah ke PG.
- **Boot produksi menolak** integer > 2^53, `SESSION_LEASE_TTL_MS` > 36500 hari, secret whitespace-only (0.39.2).
- **Export/import storage tumpang-tindih → `409`**; URL katalog diblokir SSRF → `400`; video sticker audio-only → `400` (0.39.2).
- **Bulk**: `messageId` result dipotong 255 karakter, `pushName` 100 code points (0.39.2).
- **Inbound handler plugin** yang mengembalikan body/header non-string atau status di luar 100–599 tidak lagi menggagalkan delivery (0.39.2).
- ⚠️ **Message secrets pindah ke satu `message-secrets.json`** (LRU 10.000, TTL 30 hari); file `message-secret-*.json` legacy dihapus → **rollback ke 0.38.0 tidak bisa mendekripsi votes/edits pesan lama** (0.39.0).

## Perbaikan

- **Baileys**: media inbound dengan alamat expired (404/410) diminta ulang ke pengirim; retry receipt hanya dijawab dengan pesan yang benar-benar dikirim; Noise handshake verifikasi sertifikat server; media hasil unduhan hanya dari host media WhatsApp (termasuk redirect); file gagal cek MAC tidak disalurkan.
- **Webhooks/outbox**: retry ditunda pada error Redis/DB transien; perubahan pesan tersimpan dikonsultasikan sebelum mark stale; index `webhook_delivery_failures` di-scope per event; DLQ/BullMQ event ditandai `failed`, redrive skip duplikat.
- **Infra/DB**: insert audit/API key yang gagal di SQLite tidak me-rollback write lain; request tak terlayani DB → `503`; FTS build retry tanpa batas saat DB busy.
- **Plugins**: guard balasan error capability worker; CAS-gate dead-letter retirement; wildcard `plugin.config` ditahan dari instance konkret; secret dicabut saat instance wildcard dinonaktifkan/dihapus.
- **Dashboard**: klasifikasi `500` polos & body 2xx terpotong sebagai hasil uncertain; lampiran composer dipertahankan saat edit caption setelah 413/400.

## Keamanan

- Redirect chain URL media: maks 5 hop, tiap hop diverifikasi; `https→http` ditolak; redirect ber-kredensial → `400` (0.34.1, berlaku rentang ini).
- Dependensi: `undici` 8.14.1 (13 advisory), `@aws-sdk/client-s3` 3.1189.0, `bullmq` 6.7.13, `ioredis` 6.1.1, `sharp` 0.35.6 (0.37.0/0.38.0).
- Node.js 22.24.0 (rilis keamanan `http`/`http2`/`https`/`tls`/`crypto`); Chrome for Testing 159 (amd64).

---

# Rilis 0.38.0 (2026-12-14)

## Fitur baru

- **Iklan Click-to-WhatsApp (Meta)**: pesan dari kontak yang mengetuk iklan CTWA membawa `adReferral` (id iklan, link, headline, click id, conversion source) di `message.received` dan `metadata.adReferral` (engine Baileys).
- **Skala horizontal opt-in**: `MAIN_DATABASE_TYPE=postgres` memindahkan `api_keys`, `audit_logs`, `browser_sessions`, `plugin_registry`, `plugin_kv` ke PostgreSQL; Redis pub/sub untuk eviction antar replika; Helm `replicaCount > 1` (tidak relevan single-node).
- **Bulk result ke tabel anak `message_batch_results`** — tidak lagi menulis ulang JSON `message_batches.results` setiap kirim (migrasi boot).
- **Index komposit & parsial baru** di `messages` (`IDX_messages_createdAt_direction_sessionId`, `IDX_messages_sessionId_chatId_direction_createdAt`, `IDX_messages_mediaPath_createdAt_id`); index redundan `messages(status)` dibuang.
- **SDK**: generasi tipe wire OpenAPI deterministik (JS/Python/Go/Java/PHP) + CI drift check.
- **Plugin KV lokal**: async `fs.promises` ber-queue per plugin (non-blocking), drain saat teardown.

## Perubahan perilaku penting

- ⚠️ **`npm`/`npx`/`corepack` dihapus dari image produksi** — migrasi in-container kini `node --run migration:run:prod` (dan `migration:revert:prod` / `migration:show:prod`, varian `:main:prod`). Skrip deploy/CI/runbook yang memakai `npm run migration:*` harus diperbarui.
- **Migrasi DB utama**: `plugin_registry` + `plugin_kv` ditambahkan; rollback ke 0.37.0 dengan `main.sqlite` dipertahankan wajib `node --run migration:revert:main:prod` dulu.
- **Infra konkuren**: `PUT /api/infra/config` dan `GET /api/infra/storage/export` → `409` saat bertumpuk.
- **Baileys**: kirim image/product/status menolak **SVG dan gambar >50 MP dengan `400`** sebelum menyentuh socket.
- **Engine Baileys 7.2.0** (libsignal 7.0.1); patch ciphertext-retry dipensiunkan (sudah upstream).
- **Go/Java SDK**: `CreateCallLinkRequest.StartTime` `float64`/`Double` → `int64`/`Long`.

## Perbaikan

- Balapan reconnect-drop; fencing/drain penulisan atomic auth-store; agregasi group ack di-fence.
- RSVP dari pemosting event dilaporkan sebagai `event.response`.
- Webhook: retry ditunda pada error transien; baris outbox Note-to-Self diisolasi; balapan microtask `writeJobMarks` diperbaiki.
- Auth/API keys: login browser-session diserialisasi; sweep otorisasi hanya evict socket stale; filter query non-scalar/NUL ditolak di audit/webhook/messages/contacts/sessions/search; CIDR IPv4-mapped IPv6 diperbaiki.
- SQLite: rebuild `messages_fts` korup saat trigger cocok; busy timeout `openSqliteReader` dibatasi.
- Messages: `SendPacingService` cold-cap double counting; resolved number persisten lintas restart.

## Optimasi

- Bulk result ke tabel anak (lihat fitur).
- Plugin KV async ber-queue.

---

# Rilis 0.37.0 (2026-12-11)

## Fitur baru

- **Dashboard: notifikasi browser + nada suara** pesan masuk baru, per sesi (ikon lonceng di header daftar chat).
- **WebSocket `unsubscribe` dengan daftar `events`** — hanya room event itu yang ditinggalkan.
- **`chat.update` event** untuk perubahan mute/archive chat (webhook & WS), dengan `changedAt` untuk mengurutkan update terbalik; SDK JS/Python/Go/Java mencantumkannya.
- **Room WebSocket**: key chat-restricted satu room per nomor telepon → kapasitas koneksi 2× lipat.
- **`deletionFloor`** di `chat_states` (migrasi `AddChatStateDeletionFloor…`) — chat yang dihapus lalu dibuat ulang tidak muncul kosong.

## Perubahan perilaku penting

- ⚠️ **Rollback amd64 ke ≤0.36.0 menghapus login whatsapp-web.js** (sesi Baileys tidak terpengaruh).
- **Channel Baileys**: edit/hapus pesan channel bisa menunggu hingga 1 menit ack → timeout klien REST harus dinaikkan di atas 30 detik; hapus post channel pra-0.37.0 selalu `503`.
- **Kirim tanpa respons lookup penerima** gagal `503` ≤1 menit tanpa mengirim; Idempotency-Key dibebaskan.
- **Migrasi `AddChatStateDeletionFloor…`** berjalan otomatis; rollback ke ≤0.36.0 dengan DB dipertahankan wajib `npm run migration:revert:prod` di image 0.37.0.
- Chrome for Testing amd64 158 → 159.

## Perbaikan

- Mute/pin/archive chat hasil sinkron akun baru teraut dipertahankan; perubahan mute/archive/pin saat linking langsung diterapkan; banyak kasus chat terhapus (unlink, restart, pesan baru, nomor dialihkan, ejaan phone/lid, update lama, read mark) tidak lagi memunculkan chat kosong.
- Kirim/reaction/edit/delete/pin/status yang gagal sebelum write tidak lagi menjawab "mungkin terjadi".
- Delete sesi / import data membuang state in-memory yang sebelumnya menumpuk hingga restart.
- Liveness probe yang gagal saat gateway sendiri tertahan tidak lagi dihitung melawan sesi.
- Read lalu pin/archive/mute/rename tidak lagi menyembunyikan unread count pesan yang lebih baru.
- Recovery/journal: kept write yang keluar antrean tidak menetap di memori; kegagalan kept write dihitung sekali per pass.

## Keamanan

- Sesi Signal tidak lagi dicetak ke output proses; retry receipt hanya dijawab dengan pesan yang benar-benar dikirim; Noise handshake verifikasi sertifikat; media hanya dari host media WhatsApp; file gagal MAC tidak disalurkan.
- Rantai pasok: `unzipper` `^0.12.5` (path traversal), arsip Chrome dicek sha256 pinned, Node 22.24.0, Undici ditambal, `undici` 8.14.1 (13 advisory), `@aws-sdk/client-s3` 3.1185.0.

---

# Rilis 0.36.0 (2026-12-08)

## Fitur / perubahan

- **Normalisasi id chat**: kirim ke id huruf besar / suffix `:` / suffix agent `.0` / hosted kini di-file di bawah id yang ditulis WhatsApp; riwayat dibaca dengan id itu; pesan lama tetap di lokasi lama; hook `message:sending`/`persisted`/`failed` menerima chat id bentuk filed. Bulk entries beda kapitalisasi/suffix dianggap duplikat.
- **Validasi id telepon diperketat**: `.`/`_` di bagian user selain suffix `.0` → `400`/`null`/`waid` kosong. Tulis nomor hanya digit.
- **API keys**: key `<n>@c.us`/`<n>@lid` menjangkau `<n>.0@…`; `allowedIps`/`allowedSessions` maks 2000 entri (lebih → `400`; key lama jalan dengan warning).
- **Uninstall plugin menghapus conversation mappings** + storage; adapter yang menyimpan tautan chat di `ctx.mappings` harus me-link ulang setelah reinstall.
- **Takeover plugin**: start & data import mengembalikan takeover yang tak lagi berjalan; sebelum upgrade baca `activeSessions` via `GET /api/plugins/:id`, kirim `PUT /api/plugins/:id/sessions {"sessions": ["*"]}` bila plugin harus tetap di semua sesi.
- **Integrasi**: update/delete instance `409` tanpa perubahan saat plugin terinstal tapi tidak ter-load; binding gagal → `503` + rollback.
- **Data export**: keep-alive >20 detik; batas 60 menit & `503 EXPORT_TIMED_OUT` dihapus.
- **Baileys + SQLite WAL**: start sesi yang baca chat >10 detik lanjut tanpa chat tsb (list terisi seiring pesan masuk) — tidak lagi menahan seluruh gateway.

## Perbaikan

- Pesan/reaction/edit/delete/pin ke id group/channel/status huruf besar tidak lagi keluar sebagai pesan 1-ke-1; id dikirim huruf kecil.
- Lookup phone menjawab nomor yang dinamai id; `null` untuk yang tidak menyebut nomor.
- Suffix agent `.0` menomori `<n>` yang benar di number check, LID lookup, contact card, dan kirim.
- Dua clear/delete chat bertumpuk memakai cutoff yang lebih akhir.
- WhatsApp-web.js: chat terhapus tidak kembali sebagai chat kosong; timer probe onboarding dibatalkan.
- PostgreSQL: error retryable `503` (bukan 500); tanggal sebelum 1 / setelah 9999 dibaca UTC; `DateStyle` non-ISO tidak lagi men-null-kan timestamp.
- Messages/contacts: read kontak & foto profil menerima nomor polos dan hosted id.

## Optimasi

- **SQLite WAL**: statistik, search, daftar pesan, download media, status batch, daftar chat setelah restart dibaca di **worker thread** (sebelumnya bisa menahan gateway bermenit-menit di disk lambat); receipts/reactions/edits/deletes/history sync/chat purge/restore/media retention lewat worker thread; prune delivery failure/outbox/dead letter/ingress dibatasi statement payload-byte.

---

# Rilis 0.35.0 (2026-12-03)

## Fitur baru

- **MCP template messages**: 5 tools CRUD template (`TemplateFindAll`/`FindOne` read-only; `Create`/`Update`/`Delete` write) dengan field, length cap, role OPERATOR sama seperti REST. Catatan: cap MCP menghitung variation selector emoji, REST tidak.
- **Observability**: peringatan pesan inbound telat >60s (`inbound_message_late`, `inbound_messages_late`); log perubahan state koneksi (`wa_state_changed`); `watchdog_probe_slow` saat probe liveness ≥5s; Grafana dashboard contoh untuk `GET /api/metrics`.
- **SDK coverage check** (`npm run check:sdk-coverage`).

## Perubahan perilaku penting

- ⚠️ **Validasi ketat nomor telepon**: diawali 0 atau 10, >20 digit, <5 digit → `400` di semua route yang menyebut orang (peserta grup, admin channel, `mentions`, contact/addressbook, status recipients). Request campur id valid+invalid gagal keseluruhan.
- ⚠️ **ADMIN key dengan `deniedPermissions` dibatasi own limits**: mencabut/menghapus key kurang terbatas, menghapus/memperluas `allowedIps`/`expiresAt` sendiri, atau membuat key melampaui batas → `403`.
- **ID di-trim & di-lowercase** sebelum dikirim; LID lookup leading-0 → `400` langsung (Baileys tidak lagi menunggu 60s).
- **Chrome/Puppeteer source install 157→158** — tidak berlaku image Docker, tidak memengaruhi sesi Baileys.
- **Profil browser baru**: IndexedDB di LevelDB, bukan SQLite backend Chrome.

## Perbaikan

- LID konfirmasi setelah API send agar pesan tampil di chat `@lid` tanpa menunggu balasan.
- LID lookup leading-0 tidak lagi memblokir 30–60 detik.
- Contacts: LID/exists check nomor invalid `400`/`lid:null` konsisten, bukan `500`/`503`.

## Keamanan

- Privilege escalation key ADMIN terbatas diperbaiki.
- Dependensi: `engine.io` 6.6.13, `socket.io-adapter` 2.5.9, `ws` 8.23.1 (menutup GHSA-v775-f652-7rv6 & GHSA-37g9-w4hg-h9qr); `cross-spawn` 7.1.2.

---

# Rilis 0.34.x (0.34.0 2026-12-01, 0.34.1 2026-12-02)

## Fitur baru

- ⭐ **Album WhatsApp via Baileys**: `send-album` kirim 2–30 foto sebagai satu album ke kontak/grup; tersedia via MCP (`MessageSendAlbum`) dan `sendAlbum` di 5 SDK.
- **Metadata album & HD copy**: media album membawa `album.id` di `message.received`, `message.sent`, `metadata.album`; HD copy membawa `hdCopyOf`.
- **Pagination grup**: `GET .../groups` reuse list 5 detik seperti chat/contact.

## Perubahan perilaku penting

- **Identitas chat pengiriman dinormalkan**: pesan ke nomor dengan ejaan lain (mobile Brasil/Meksiko/Argentina) disimpan di bawah nomor hasil resolve WhatsApp, bukan `chatId` request. **Key yang di-scope ke ejaan lain tidak lagi melihat kirimannya sendiri**; baris lama tetap di chat id lama. Berlaku Baileys & whatsapp-web.js (termasuk `@lid`).
- **Webhooks + revoke/delete**: delivery belum terkirim ditarik saat pesan di-revoke; yang di-delete membawa placeholder `type:"revoked"`; saat outage DB, copy yang dibuang dicatat sebagai delivery failure.
- **Plugin sandboxed**: handler `message:persisted`/`message:deleted` di-queue (maks 16 paralel, urut per pesan) — hasilnya tidak lagi menghentikan hook chain; antrian >10.000 atau 64 MiB ditolak.
- **`deleteMessage`/`editMessage`/send results membawa `engineChatId`**; `replyToMessage` menerima `{ quotedChatId }` opsional.
- **Export data serial**: satu export sekaligus (`409 EXPORT_IN_PROGRESS`), berhenti setelah 60 menit; di SQLite `JOURNAL_MODE=DELETE` butuh ruang ≥ DB+10% (min 256 MiB) jika tidak `507`.
- **Import dibatasi memori**: backup >25mb & > heap/2.5 (±411 MB @1 GiB heap; 4× lebih ketat untuk karakter non-Latin-1 seperti emoji) → `413 IMPORT_TOO_LARGE`; gunakan `scripts/backup.sh`/`restore.sh` untuk DB besar.
- **Stop/restart saat restore SQLite** membatalkan restore ≤500 baris → `503 IMPORT_STOPPED`.

## Perbaikan

- Konsistensi penyimpanan pesan besar: revoke/edit/reaction/receipt/delete saat commit in-flight menulis ke baris yang benar; pesan tidak hilang/terduplikasi/gagal-commit saat DB down.
- Delete/edit/revoke via API yang menyebut chat id lain kini mengenai baris tersimpan.
- Delete untuk everyone pada pesan broadcast-list Baileys benar-benar menghapus.
- Status write ditolak DB disimpan dan ditulis saat DB pulih.
- Prune outbox yang mentok cap 100k baris jalan lagi; redrive mengambil delivery sebelum dispatch.
- Insert audit/API key/dashboard session yang gagal di SQLite tidak me-rollback write request lain.
- Audit: `session_qr_generated` satu baris per QR+reader; `api_key_auth_failed` tidak ditulis untuk cek sesi signed-out.

## Optimasi

- Export data streaming dari satu snapshot batch-per-batch (sebelumnya di memori → `Invalid string length`/heap habis).
- Restore SQLite menulis 500 baris sekaligus sehingga health check/WS/sesi tetap jalan.
- SQLite WAL memotong `-wal` ke 64 MiB.
- Chrome for Testing 158.0.8127.88 → .91 → .107 (0.34.0→0.34.1).

## Keamanan

- Redirect chain URL media diverifikasi tiap hop (lihat 0.39.x).
- Cookie sesi dashboard: peringatan saat proxy forward `https` tidak terdaftar di `TRUSTED_PROXIES`.

---

# Rilis 0.33.0 (2026-11-29)

## Fitur baru

- ⭐ **API key `deniedPermissions`**: blocklist opsional capability (mis. block send/read) berlaku di REST, stream `/events`, dan webhooks; MCP & queue dashboard menolak key dengan blocklist.
- ⭐ **Recovery journal**: data yang ditolak database dan deletions chat yang dibersihkan belum dikirim ke plugin disimpan di `./data/recovery-journal.jsonl` (`RECOVERY_JOURNAL_PATH`) — restart/crash tidak kehilangan data.
- **Audit browser session**: baris `browser_session_created`/`browser_session_ended` dengan IP + user agent.

## Perubahan perilaku penting

- Export/import API: perubahan `409`/`507`/`413`/`503` (lihat 0.34.x) relevan jika ada pipeline backup eksternal.
- Recovery journal default menulis ke `./data/` — pastikan path persisten/ter-mount di container.
- Migrasi boot membangun index `messages` tanpa `CONCURRENTLY`; pada tabel besar jalankan migrasi terpisah (docs/14). Untuk SQLite single-node umumnya aman.

## Perbaikan

- Perbaikan besar konsistensi penyimpanan pesan (lihat 0.34.x).
- Sessions: status write ditolak DB disimpan; logout saat failure DB menandai `disconnected` setelah pulih; nomor sesi lama dibersihkan setelah unlink/logout.
- Plugins: `ctx` call yang timeout dispatch tidak lagi memblokir capability call plugin setelahnya.
- WhatsApp-web.js: history mengembalikan `503`/`409` saat page mati/reload; session belum linked mendapat QR lagi; group invite & create group berfungsi lagi di page fresh.

## Keamanan

- Validasi ketat id/nomor (lihat 0.35.0) menutup permukaan error/id injection.
- Revoke browser session yang gagal kini di-log.

---

# Rilis 0.32.x (0.32.0 & 0.32.1, 2026-11-24)

## Fitur baru

- ⭐ **Browser session cookie**: `POST/GET/DELETE /api/auth/session` backed tabel `browser_sessions` di `main.sqlite`; konfigurasi `DASHBOARD_SESSION_TTL_MS`, `DASHBOARD_SESSION_COOKIE_SECURE`.
- ⭐ **`SQLITE_JOURNAL_MODE`**: default `WAL`, opsi `DELETE` untuk network filesystem; permission DB otomatis `0600` sebelum WAL aktif; `wal_checkpoint(TRUNCATE)` saat shutdown.
- **Index komposit + retention high-volume** di `messages`, `webhook_delivery_failures`, `message_batches`, `integration_delivery_failures` (migrasi `1791900000000-AddHighVolumeQueryIndexes.ts`).
- **Cache automation rule per-session** dengan invalidation pada mutasi/retirement/import.
- **`HOOK_PRE_EGRESS_FAIL_CLOSED`**: opt-in fail-closed hook `message:sending` & `webhook:before` — melepas idempotency key send dan mencatat webhook undelivered saat hook error.
- **`Idempotency-Key`** pada `POST /messages/click-button`.
- **`?includePluginSecrets=true`** di `GET /api/infra/export-data` (default redaction) + checkbox dashboard 15 locale.
- **`SESSION_PROXY_SECRET`**: opt-in HMAC-SHA256 antar-node (tidak relevan single-node).
- **Patch Baileys install-time** `scripts/patch-baileys-media-signal.js`: meneruskan `options.signal` ke `getHttpStream` — unduhan inbound timeout/capped langsung abort.

## Perubahan perilaku penting

- `WWEBJS_WEB_VERSION` default kini native WhatsApp Web (`off`); pin remote eksak wajib `WWEBJS_WEB_VERSION_SHA256` atau flag unverified.
- ⭐ **`docker-proxy` jadi opt-in** (`--profile docker-proxy`); fallback Unix socket wajib `DOCKER_ALLOW_LOCAL_SOCKET=true`. (Di upgrade aizen, container `openwa-docker-proxy` lama dihapus.)
- `GET /sessions/:id/proxy` wajib ADMIN key unscoped.
- ⚠️ **`GET /sessions/stats/overview` menghilangkan `memoryUsage`** untuk key non-admin/session-scoped; konsumen API/monitoring harus handle field absen.
- ⚠️ **Autentikasi dashboard pindah dari `sessionStorage` ke cookie `openwa_session` HttpOnly SameSite=Strict**; request tulis wajib header `X-Requested-With: OpenWA-Dashboard` + same-origin.
- `MCP_MAX_RESULT_BYTES` default 100000 (100 KB); `=0` memulihkan unlimited.
- **`stop_grace_period` (Docker) / `terminationGracePeriodSeconds` (K8s) naik ke 90 detik** (compose aizen sudah ikut).

## Perbaikan

- Baileys: rilis slot inbound limiter sebelum preparation room (persiapan lambat tidak menyetop chat lain); fence generation timer & detach socket listener saat proxy teardown; `BaileysSessionStore` LRU eviction & batched twin lookup linear.
- whatsapp-web.js: guard race lifecycle disconnect/auth-failure/stuck-auth antar generasi adapter.
- Webhooks: commit baris pesan & `webhook_outbox_events` pending atomik dalam satu transaksi; tandai outbox row sebelum BullMQ enqueue dengan rollback saat gagal.
- Storage: `deleteFile` **fail-closed** saat S3 konfigurasi tidak tersedia (dulu bisa lolos diam-diam); bucket di-await sebelum purge; race recovery sync local-fallback diselesaikan.
- Queue: `socketTimeout` 1500 ms + `autoResendUnfulfilledCommands` mati pada Redis producer.
- Automation: wajib opt-in eksplisit chat-kind positif untuk channel/broadcast/status.
- Database: beri nama `@Index` entity tanpa nama agar cocok migrasi — hilangkan schema drift.
- v0.32.1: bersihkan `dispatchId` worker sinkron sebelum post hook/webhook result; pertahankan `allowConfigHosts` untuk floated hook via `netScopeId`.

## Optimasi

- Cache positif resolusi `onWhatsApp` untuk send 1:1 outbound Baileys (LRU 5.000, TTL 15 menit).
- `EventsGateway` cache lookup chat 1:1 unmapped 5 dtk dengan invalidasi lokal instan.
- Redis `socketTimeout` 1500 ms agar peer diam gagal cepat.

## Keamanan

- SSRF: tolak redirect ber-credentials/malformed; blokir IPv6 ORCHID deprecated & Teredo non-publik; redaksi IPv6 di error.
- Filesystem/storage: `O_NOFOLLOW` + realpath symlink containment pada tulis local storage & storage-import; containment subdirektori `./data` dipaksa.
- `PUPPETEER_ARGS` allowlist eksplisit flag Chromium; sidecar bundled drop capabilities + limit memori/PID.
- MCP: output tool berisi teks WhatsApp user dibingkai nonce boundary tag per-response (mitigasi prompt injection).
- Chrome for Testing amd64 158.0.8127.36 → .88 (security fix).

---

# Dampak ke Deployment PintaSend (aizen)

| Area | Status setelah upgrade |
|---|---|
| Sesi Baileys | 3/3 `ready`, auto-start sukses; tidak ada `409 SESSION_CREDENTIALS_ON_OTHER_NODE` (single-node tanpa `NODE_URL`) |
| Endpoint PintaSend (`src/lib/gateway.ts`) | Semua terverifikasi: `GET /api/sessions` OK via `https://backend-pintasend.satupintudigital.id`; `/config` 200, `/templates` 200, `/status` 200; route `PUT /profile/name|status|picture` terpasang |
| Capability key | Admin key penuh → `templates:read` requirement & `deniedPermissions` tidak berdampak |
| SQLite | WAL default (0.32.0+); migrasi boot sukses; index high-volume terpasang |
| S3 Backblaze B2 | Bucket `myopenwa` available; `@aws-sdk/client-s3` naik tanpa breaking |
| Plugin eksternal | 5/5 termuat (after-hours, chat-flow, faq-bot, gsheets-logger, http-action); batas argument capability (50k nodes/depth 32/4 MiB, 8 fetch concurrent) tidak tercapai dalam operasi normal |
| docker-proxy | Container lama dihapus; v0.41.2 opt-in, `DOCKER_HOST` kosong → DockerService degrade gracefully (log boot mengonfirmasi) |
| Rollback | Kemungkinan: restore backup `/home/backups/openwa-pre-upgrade-clean-20261222-101514/` + image `0.31.0`. **Catatan**: rollback lintas 0.39.0 (message-secrets.json) dan 0.37.0 (deletionFloor, plugin_registry, Chrome major) butuh revert migrasi + restore `sessions/` — pakai backup pra-upgrade, bukan migrasi revert biasa |

# Risiko yang Diterima

1. **`message-secrets.json` flush debounce 15 menit** (0.40.0): SIGKILL di antaranya bisa kehilangan beberapa entri message-secret terbaru.
2. **Id chat dinormalkan** (0.33/0.34/0.36): riwayat & key scoping untuk nomor dengan ejaan alternatif/`@lid` berubah; baris lama tetap di chat id lama. Audit key yang di-scope per-nomor bila ada nomor non-EI.
3. **Normalisasi chatId bulk** (0.36): entri yang bedanya hanya kapitalisasi/suffix dianggap duplikat; status batch melaporkan chatId bentuk filed.
4. **Validasi nomor telepon diperketat** (0.35): input nomor leading-0 / digit aneh / uppercase kini `400` — bersihkan input di sisi pemanggil.
5. **`npm run migration:*` tidak ada lagi** (0.38): runbook/CI yang memakainya harus pakai `node --run migration:run:prod`.