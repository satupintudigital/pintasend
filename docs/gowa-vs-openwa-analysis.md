# Analisis & Perbandingan: GOWA vs OpenWA untuk Backend WhatsApp PintaSend

**Tanggal riset:** 24 Desember 2026  
**Lingkup:** GOWA (`aldinokemal/go-whatsapp-web-multidevice`, lini v10) vs OpenWA (`rmyndharis/OpenWA`, v0.41.2 yang berjalan di server `aizen`) vs kebutuhan integrasi PintaSend saat ini.

---

## 1. Ringkasan Eksekutif

**Rekomendasi utama: pertahankan OpenWA untuk jangka pendek–menengah; jangan migrasi penuh ke GOWA sekarang.**

Alasannya:
1. **Kontrak integrasi PintaSend sudah 1:1 dengan OpenWA.** `src/lib/gateway.ts` memakai **68 method `gateway.*`** (plus 1 false-positive regex dari komentar `gateway.ts (`), seluruhnya terhadap REST OpenWA (`/api/sessions/:sessionId/...`, `X-API-Key`). Di GOWA, 49 method punya padanan semantik (tetap perlu tulis ulang lapisan HTTP: path, Basic Auth, `X-Device-Id`, envelope `{code,message,results}`), 7 perlu adapter kontrak, dan **12 method adalah gap nyata** (template server-side, katalog/produk, album, list/hapus status, batch/bulk, config sesi, clear chat, snapshot presence).
2. **Webhook ingest PintaSend (`src/app/api/webhooks/gateway/route.ts`) terikat ke envelope, signature, dan taksonomi event OpenWA** (`x-openwa-signature`, `{event, sessionId, data}`, event `message.received`, `poll.vote`, `session.status`, `session.restriction`, field `data.media`, `data.type`, `data.body`, `data.pollVote`, dll.). GOWA memakai envelope `{event, device_id, device_jid, timestamp, payload}`, signature `X-Hub-Signature-256`/`X-Webhook-Signature-256`, dan nama event berbeda (`message`, `message.ack`, `device.*`, `label.*`, `call.*`; vote poll menyatu di event `message`). Ini berarti **rewrite penuh route webhook + parser payload**, bukan ganti header.
3. **GOWA unggul di runtime & fitur baru** (Go single binary/whatsmeow, memori efisien, voice/video call beta, CSV Blast, scheduled send berulang, interactive message eksperimental, WebSocket, Prometheus, device proxy, MCP OAuth scoped, Chatwoot per-device, S3 privat). **OpenWA unggul di kesesuaian dengan produk PintaSend** (template+watermark, katalog/produk, album, status story list/send/delete, batch, config sesi, API key scoping `allowedSessions`/`allowedChats`, plugin system, dashboard React).

**Kapan GOWA dipertimbangkan serius:** jika bottleneck utama adalah memori/kepadatan sesi di VPS (banyak device), atau produk memang akan memakai voice/video call, CSV blast, penjadwalan berulang, interactive messages, dan observability Prometheus — dan tim siap menulis adapter + mem-drop/merender-ulang 12 fitur gap di sisi PintaSend. Jalankan **PoC berdampingan (side-by-side)** dulu, jangan rip-and-replace.

---

## 2. Sumber & Metode Verifikasi

| Objek | Sumber yang diverifikasi |
|---|---|
| GOWA | `docs/openapi.yaml` branch `main` (**130 path**), `docs.gowaoss.dev` (Webhooks, Authentication, Multi-Device, Configuration), `docs/migrasi-v10.md`, README (5,3k ★, MIT). Contoh versi di skema `/app/info`: **v10.8.0**. |
| OpenWA | `README` upstream + `docs/openwa-changelog-analysis.md` (v0.31.0 → **v0.41.2**, 2026-12-20). Deployment `aizen` (`38.46.205.19`), `/home/apps/openwa`, Docker Compose, SQLite, engine **Baileys**, media S3 Backblaze B2 `myopenwa`, 5 plugin eksternal (after-hours, chat-flow, faq-bot, gsheets-logger, http-action). |
| PintaSend | `src/lib/gateway.ts`, `src/app/api/webhooks/gateway/route.ts`, `docs/gateway-deploy.md`, `docs/templates.ts` (7 template NalaNiaga), commit terakhir `2315189` (2026-12-22). |

**Catatan inkonsistensi dokumentasi deployment:** `AGENTS.md` menyebut VPS Ionos `165.22.100.x`, `docs/gateway-deploy.md` menyebut `94.237.68.57`, changelog menyebut `aizen` `38.46.205.19`. Perlu satu sumber kebenaran (CMDB) sebelum keputusan operasional apa pun.

---

## 3. Profil Singkat

| Aspek | OpenWA (v0.41.2) | GOWA (v10.x) |
|---|---|---|
| Bahasa & stack | TypeScript, **NestJS 11**, Node 22, TypeORM | **Go**, binary tunggal, library **whatsmeow** |
| Engine WhatsApp | **Baileys** (deployment saat ini; opsi `whatsapp-web.js`/Chromium) | whatsmeow (implementasi protokol multi-device langsung) |
| Lisensi | MIT | MIT |
| Database | SQLite / PostgreSQL; Redis opsional (queue, rate limit, WS fan-out) | SQLite default / PostgreSQL satu `DB_URI` (bisa dipisah `DB_KEYS_URI`, `CHAT_STORAGE_URI`, `MCP_OAUTH_DB_URI`) |
| Media storage | Local / S3 (sekarang Backblaze B2) | Local / **S3-compatible privat** (v10.4+); default auto-download media ke `statics/media/` |
| Dashboard/UI | Dashboard React bundled (port 2785) | UI `gowa-ui` (diunduh dari release repo terpisah, bisa di-disable/cache) |
| Ekstensi | **Plugin system** Worker Threads (sandbox kapabilitas, bukan isolasi OS); 5 plugin terpasang | Tanpa plugin publik; integrasi bawaan: **MCP server + OAuth scopes**, **Chatwoot** per-device, WebSocket `/ws` |
| Kematangan | Cepat berubah (10 minor dalam ~1 bulan, v0.31→0.41.2) | Matang & populer (5,3k star), rilis v10 punya breaking changes terdokumentasi |

---

## 4. Arsitektur, Runtime & Efisiensi

| Dimensi | OpenWA | GOWA |
|---|---|---|
| Footprint memori | README OpenWA: `whatsapp-web.js` ~300–500 MB/sesi ringan (>3 GiB akun sibuk); **Baileys ~30–80 MB/sesi** + overhead proses Node/NestJS | Diklaim "built in Golang for efficient memory use"; **tidak ada angka resmi** di README — wajib benchmark sendiri. Satu proses Go menampung banyak device slot |
| Skala multi-akun | Multi-session dalam satu instance; SQLite/PostgreSQL; Redis opsional untuk fan-out | Multi-device slot dalam satu proses; `X-Device-Id` per request; PostgreSQL untuk skala |
| Efisiensi CPU | Node event loop; plugin berjalan di Worker Threads terpisah | Goroutine native; ringan untuk koneksi persisten banyak device |
| Ketahanan reconnect | Config per-session (`maxReconnectAttempts`, `reconnectBaseDelay`) | `POST /devices/{id}/reconnect`; event `device.disconnected`/`connected`; send pacing v10 (anti-ban) |
| Media | Gateway fetch URL server-side (SSRF guard) atau upload; disimpan ke S3/lokal | Multipart file atau `*_url`; auto-download dengan path relatif `statics/media/...`; S3 privat + `APP_STATICS_REQUIRE_AUTH` |
| Observability | Log + metrics platform PintaSend di sisi pemanggil; changelog menyebut hardening | **`/metrics` (Prometheus)**, `/app/metrics` (health server), `/app/info` (feature flags & limit), `/health`; `X-Webhook-Request-Id`/`Attempt` |

**Kesimpulan efisiensi:** GOWA secara desain lebih ringan (Go single binary, tanpa Chromium), tetapi angka pastinya perlu diukur pada beban nyata PintaSend. Perlu diingat: switching ke GOWA **tidak menghilangkan risiko ban** — whatsmeow sama-sama implementasi protokol companion-device tidak resmi (kategori sama dengan Baileys; OpenWA README bahkan menilai Baileys lebih mudah di-fingerprint daripada whatsapp-web.js).

---

## 5. API, Autentikasi & Multi-Device

| Aspek | OpenWA | GOWA |
|---|---|---|
| Base path | `/api/sessions/:sessionId/...` | `/devices/:device_id/...`, `/send/...`, `/message/...`, `/chat/...`, `/user/...`, `/group/...`, `/newsletter/...`, `/labels`, `/call/...` |
| Pemilihan sesi | Di path (`sessionId`) | Header **`X-Device-Id`** |
| Autentikasi | **API key** (`X-API-Key`), ada role & scoping: admin (penuh) / operator / viewer; operator & viewer bisa dibatasi `allowedSessions` dan `allowedChats`; capability granular (mis. `templates:read` wajib untuk send-template pada restricted key sejak v0.41.0) | **Hanya HTTP Basic Auth** (`APP_BASIC_AUTH=user:pass,...`, boleh banyak pasangan). **Tidak ada API key/JWT untuk REST**; scoping hanya di MCP OAuth. `APP_HOST=0.0.0.0` menolak start tanpa kredensial lengkap; mode tanpa auth hanya untuk loopback atau `APP_ALLOW_UNAUTHENTICATED=true` di belakang reverse proxy |
| Implikasi untuk PintaSend | Saat ini memakai **admin key penuh** (`GATEWAY_ADMIN_KEY`). Bisa ditingkatkan ke operator key scoped per-session | Cukup 1 kredensial Basic Auth di Cloudflare Tunnel, tetapi **satu kredensial mengakses semua device** — tidak bisa membatasi per tenant/device di layer REST |
| Envelope respons | Objek/array langsung | **Selalu `{code, message, results}`** |
| Idempotensi | Tidak terlihat di gateway.ts | Header **`Idempotency-Key`** di endpoint kirim |
| Pairing | QR + pairing code (`/pairing-code`) | QR (`GET /devices/:id/login` → `qr_link`, `qr_duration`), pairing code (`POST /login/code`), **passkey** (`/passkey`, `/passkey/response`, `/passkey/confirm`) |
| Fitur device | session status, restriction, config per-session | slot state `disconnected/connecting/connected/logged_in`, `phone_number`, `sender_ref`, **device proxy** (GET/PUT/POST check), per-device webhook |

---

## 6. Webhook & Event — Perbandingan Kritis

| Aspek | OpenWA (dipakai PintaSend) | GOWA |
|---|---|---|
| Registrasi | Per-session, multi-webhook: `POST/GET/PATCH/DELETE /api/sessions/:id/webhooks` (punya `webhookId`, `url`, `events[]`, `secret`, `retryCount`) | **Tidak ada endpoint registrasi webhook terpisah**. Set saat `POST /devices` (`webhook_url`, `webhook_secret`, `webhook_events`, `webhook_headers`, `webhook_insecure_skip_verify`) atau `PATCH /devices/:id/webhook`; global via env `WHATSAPP_WEBHOOK` (multi URL dipisah koma). **Satu target per device** |
| Secret | Deterministik per session: `SHA-256(GATEWAY_WEBHOOK_SECRET + ":" + sessionId)` | Di-set per device saat create/PATCH (bisa diisi secret turunan yang sama), atau global `WHATSAPP_WEBHOOK_SECRET`; secret `secret`/`your-private-key`/dll. ditolak → diganti acak |
| Signature | `x-openwa-signature: sha256=<HMAC(raw body, secret)>` | **`X-Hub-Signature-256: sha256=<HMAC(raw body, secret)>`** dan **`X-Webhook-Signature-256`** + `X-Webhook-Timestamp` (HMAC `<timestamp>.<raw body>`, ada toleransi replay) |
| Envelope | `{event, sessionId, timestamp, data}` | `{event, device_id, device_jid, timestamp, payload}` |
| Retry | 3× (konfigurasi `retryCount`) | Default **5 attempt**, timeout 10 dtk, backoff eksponensial 1–60 dtk, lalu drop + log; tiap target paralel |
| Filter event | Array `events[]` per webhook, taksonomi OpenWA | Allowlist `webhook_events` (case-insensitive). **Kosong = semua event** → berisik & berisiko bila lupa dikonfigurasi. Ada `WHATSAPP_WEBHOOK_IGNORE_JIDS` |
| Outbound (pesan terkirim via API) | Event `message.sent` | `message` dengan `is_from_me: true` + `source: "api"` **hanya jika `WHATSAPP_WEBHOOK_INCLUDE_OUTGOING=true`** (v10) |
| Media di payload | `data.media.{mimetype, filename, data, sizeBytes}` | Auto-download default: path relatif `statics/media/...` (atau `{path, caption}`); bila off: `{url, caption}`; album: beberapa event `message` + `album_id` |
| Event tersedia | `message.received/sent/ack/failed/edited/reaction/revoked/status/note/read`, `session.status`, `session.restriction`, `poll.vote` | `message`, `message.reaction`, `message.revoked`, `message.edited`, `message.ack` (`receipt_type`), `message.deleted`, `chat_presence`, `presence`, `group.participants/info/joined`, `label.edit/association`, `newsletter.*`, `call.offer/accept/reject/terminate`, `device.paired/connected/disconnected/logged_out/temporary_ban/reachout_timelock` |

### Peta event PintaSend → GOWA

| Event OpenWA (dipakai route.ts) | Padanan GOWA | Catatan |
|---|---|---|
| `message.received` | `message` (`is_from_me:false`) | Field payload berbeda (`chat_id`, `from`, `body`, `poll`, `album_id`, `replied_to_id`…) |
| `message.sent` | `message` (`is_from_me:true`, `source:"api"`) | Butuh `WHATSAPP_WEBHOOK_INCLUDE_OUTGOING=true` |
| `message.ack` | `message.ack` | Bentuk berubah: `ids[]` + `receipt_type` (`delivered`, `read`, …) |
| `message.failed` | **Tidak ada event eksplisit** | Kegagalan kirim terlihat di response/delivery; perlu sumber lain |
| `message.edited` / `message.reaction` / `message.revoked` | Nama sama | Payload beda |
| `poll.vote` | **Menyatu di `message`** (objek `poll`, hash opsi SHA-256) | Parser poll harus ditulis ulang |
| `session.status` | `device.paired/connected/disconnected/logged_out` | Terpisah per kejadian |
| `session.restriction` | `device.temporary_ban`, `device.reachout_timelock` | Parsial, semantik beda |
| `message.status`, `message.note`, `message.read` | Tidak ada padanan langsung | — |

**Kesimpulan webhook:** model secret deterministik PintaSend masih bisa dipertahankan (di-push ke `webhook_secret` per device), tetapi **verifikasi header, envelope, event mapping, dan ekstraksi field payload semuanya berubah** — route webhook (≈900+ baris, termasuk test) harus ditulis ulang.

---

## 7. Kompatibilitas Fitur PintaSend di GOWA (68 Method `gateway.*`)

| Status | Jumlah | Kategori & Method |
|---|---:|---|
| **Didukung** (padanan semantik ada; tetap rewrite HTTP client: path, Basic Auth, `X-Device-Id`, envelope `results`) | **49** | Sesi/device (7): `getSession`, `createSession`, `startSession`, `getQr`, `logoutSession`, `deleteSession`, `requestPairingCode` · Kirim (7): `sendText`, `sendMedia`, `sendPoll`, `sendContact`, `sendLocation`, `replyMessage` (`reply_message_id`), `sendTyping` (`/send/chat-presence`) · Operasi pesan (7): `react`, `editMessage`, `deleteMessage`, `forwardMessage`, `pinMessage`, `unpinMessage`, `starMessage` · Chat (7): `listChats`, `listMessages`, `archiveChat`, `deleteChat`, `markChatRead`, `muteChat`, `pinChat` · Label (5): `createLabel`, `updateLabel`, `deleteLabel`, `addChatToLabel`, `removeChatFromLabel` · Kontak (3): `checkContact`, `blockContact`, `unblockContact` · Grup (1): `listGroups` · Profil (5): `getProfile`, `patchProfile`, `getProfilePicture`, `setProfilePicture`, `deleteProfilePicture` (via `/user/info`, `/pushname`, `/about`, `/avatar`) · Presence (2): `setOwnPresence`, `subscribePresence` · Status kirim (3): `sendStatusText/Image/Video` via `phone=status@broadcast` (ada `background_color`, `text_color`, `font`, `allow_reshare`; perlu uji) · Channel (2): `listChannels`, `createChannel` (via `/user/my/newsletters`, `/newsletter/create`) |
| **Perlu adapter kontrak** | **7** | `getMedia` (GOWA `GET /message/:id/download?phone=` mengembalikan JSON `file_url`/`file_path`, atau ambil dari `statics/media/…`) · Webhook (4): `registerWebhook`, `listWebhooks`, `updateWebhook`, `deleteWebhook` (bukan resource ber-ID; jadi `GET/PATCH /devices/:id/webhook`) · Bulk/batch (2): `sendBulk`, `getBatchStatus` → GOWA `/send/blasts` (CSV multipart, template `{{name}}`/`{{phone}}`, preview, recipients, pause/resume/cancel, `interval_seconds` 2–60; `getBatchStatus` → `GET /send/blasts/{id}`) |
| **Gap nyata** | **12** | Template server-side (3): `listTemplates`, `createTemplate`, `sendTemplate` · Katalog/produk (2): `listCatalogProducts`, `sendProduct` · Album (1): `sendAlbum` · Status (2): `listStatuses`, `deleteStatus` · Chat (1): `deleteChatMessages` (clear riwayat) · Presence (1): `getPresence` (snapshot per chat) · Config sesi (2): `getConfig`, `patchConfig` (`autoRejectCalls`, `maxReconnectAttempts`, `reconnectBaseDelay`) |

**Detail gap yang berdampak produk:**
- **Template + watermark**: OpenWA menyimpan template server-side (`/templates`) dan PintaSend melakukan seeding 7 template NalaNiaga (`seedTemplatesForSession`), lalu `send-template` dengan `vars.watermark`. GOWA tidak punya penyimpanan template; "template" di Blast GOWA hanyalah interpolasi `{{name}}`/`{{phone}}` — berbeda konsep. Solusi: pindahkan render template + watermark ke PintaSend dan kirim sebagai pesan biasa/interactive.
- **Katalog/produk**: tidak ada endpoint catalog/product di OpenAPI GOWA.
- **Album outbound**: tidak ada endpoint album; harus kirim beberapa media terpisah (inbound album justru terbaca: beberapa event `message` dengan `album_id`).
- **Status story**: kirim ke `status@broadcast` memungkinkan; daftar dan hapus status tidak ada endpoint.
- **Config sesi**: tidak ada; padanannya env global GOWA (mis. `WHATSAPP_AUTO_REJECT_CALL`, proxy per-device).
- **`deleteMessage` vs revoke**: GOWA memisahkan `/message/:id/delete` (hapus untuk saya) dan `/message/:id/revoke` (hapus untuk semua) — pastikan semantik `deleteMessage` PintaSend.

**Catatan tambahan:** GOWA punya fitur yang tidak ada di OpenWA — voice/video call (beta), scheduled send berulang (`recurrence`), `/send/interactive` (native-flow buttons, list, carousel; eksperimental), `Idempotency-Key`, device proxy, passkey pairing, Prometheus, history sync request, disappearing messages, newsletter management lengkap, blocklist, Chatwoot per-device, MCP dengan OAuth scopes, WebSocket `/ws?device_id=`, `/app/info` feature flags (banyak fitur perlu dicek flag-nya dulu: `labels`, `status_styling`, `poll_vote`, `blast_sends`, `scheduled_sends`, `voice_calls`, `webhook_headers`, dll.).

---

## 8. Operasional & Keamanan

| Dimensi | OpenWA | GOWA |
|---|---|---|
| Model ancaman API | API key per-integrasi, scoping session/chat, role admin/operator/viewer — **tapi PintaSend memakai admin key penuh** | Basic Auth tunggal untuk semua device; tak ada scoping REST; statics bisa publik bila `APP_STATICS_REQUIRE_AUTH=false` (default) |
| Webhook authenticity | HMAC per session deterministik (secret dirotasi = semua device harus re-register) | HMAC per device + timestamp toleransi (lebih kaya); retry lebih gigih (5×) |
| Plugin | 5 plugin berjalan (Worker Threads, capability bridge; **bukan isolasi OS**) | Tidak ada plugin; permukaan serang lebih kecil |
| Upgrade path | Ritme cepat, banyak perubahan perilaku (v0.31→0.41.2); prosedur upgrade di changelog terdokumentasi + backup | `docs/migrasi-v10.md`: **17 operasi list berubah**; v10.6.1 & v10.7.0 menolak skema PostgreSQL hasil upgrade — hati-hati jika pakai PostgreSQL; SQLite default aman; backup `storages/` + `statics/` + DB |
| Observability | Terbatas di sisi gateway; PintaSend punya metrics internal + request log | `/metrics` Prometheus, `/app/metrics`, `/app/info`, `/health`, `X-Webhook-Request-Id/Attempt` |
| Dependensi runtime | Docker Compose, Node 22, SQLite + S3; tanpa Chromium (Baileys) | Binary Go tunggal, Docker; tanpa ffmpeg kecuali PTT voice note & call media |
| Ketergantungan vendor | Proyek aktif, changelog rinci, plugin komunitas (n8n dll.) | Proyek populer (5,3k ★), docs.gowaoss.dev terstruktur, sponsor aktif |

---

## 9. Risiko Utama

1. **Risiko WhatsApp (kedua backend sama):** keduanya gateway tidak resmi (bukan WhatsApp Cloud API). Risiko ban/logout/restriction tetap ada; GOWA menyediakan event `device.temporary_ban`/`device.reachout_timelock` dan fitur send pacing v10 sebagai mitigasi, OpenWA punya `session.restriction`. Untuk nomor tenant kritikal, Cloud API resmi tetap opsi jangka panjang.
2. **Risiko migrasi ke GOWA:** 12 fitur gap + rewrite 68 method client + rewrite webhook route & parser + rewrite test. Ditambah perubahan kontrak API internal yang mungkin bocor ke route/service (`src/lib/*.ts`) dan UI.
3. **Risiko tetap di OpenWA:** admin key penuh saat ini; perubahan cepat versi minor (breaking changes); publikasi statics; beban memori Baileys per sesi saat device banyak.
4. **Risiko operasional:** dokumentasi alamat VPS tidak konsisten di tiga file (`165.22.100.x` vs `94.237.68.57` vs `38.46.205.19`).
5. **Risiko GOWA spesifik:** Basic Auth tunggal tanpa scoping device; allowlist webhook kosong = semua event; feature flag harus dibaca dari `/app/info` agar tidak menampilkan kontrol yang tidak tersedia (mis. `labels` baru ada v10.7.0); breaking changes v10.

---

## 10. Estimasi Effort jika Memilih GOWA

| Pekerjaan | Perkiraan |
|---|---|
| Tulis ulang layer HTTP `src/lib/gateway.ts` (auth Basic, path baru, `X-Device-Id`, unwrap `{code,message,results}`, mapping 49 method) | **Besar** — file 938 baris + seluruh pemanggil yang bergantung pada bentuk respons (`getMedia`, `replyMessage`, `sendBulk`, label, channel, profile, presence) |
| Adapter 7 method (media download, webhook config, blasts) | Sedang |
| Drop/rewrite 12 fitur gap (terutama template+watermark, catalog/product, status list/delete, batch) | Sedang–Besar, butuh keputusan produk |
| Tulis ulang `src/app/api/webhooks/gateway/route.ts` + test (signature, envelope, event map, payload parser, device lookup via `device_id`/`device_jid`) | **Besar** |
| Sinkronisasi device: `Device.sessionId` → `device_id` GOWA, `webhookId` dihapus/diabaikan, pairing flow QR/pairing code | Sedang |
| PoC side-by-side + uji end-to-end (inbound, outbound, media, reaction, edit, revoke, labels, presence, restriction) | Wajib sebelum keputusan |

---

## 11. Rekomendasi & Tahapan

**Keputusan: KEEP OpenWA** untuk produksi saat ini.

**Quick wins tanpa migrasi (OpenWA):**
1. Ganti pemakaian `GATEWAY_ADMIN_KEY` di PintaSend ke **operator API key scoped** ke session yang relevan, dan pastikan capability `templates:read` aktif bila memakai restricted key untuk `send-template`.
2. Pertahankan secret webhook `GATEWAY_WEBHOOK_SECRET` stabil dan backup rutin (SQLite + S3 bucket sudah dilakukan; changelog menyebut backup script).
3. Tambahkan rate limit/pacing keluar per device di PintaSend untuk mitigasi risiko ban (pelajaran dari send pacing GOWA).
4. Konsolidasikan dokumentasi deployment ke satu sumber alamat/versi server yang benar.

**Bila tetap ingin mengeksplorasi GOWA (jalur aman):**
1. **Tahap 0 — Audit produk:** hitung pemakaian nyata 12 fitur gap (template, catalog, album, status story, batch, config, clear chat, presence snapshot) di UI/route. Bila banyak yang dipakai pelanggan → gap terlalu mahal.
2. **Tahap 1 — PoC side-by-side (staging, 1 device):** jalankan GOWA binary/Docker dengan `DB_URI` SQLite, `APP_STATICS_REQUIRE_AUTH=true`, allowlist `webhook_events` eksplisit (jangan kosong), `Idempotency-Key`. Buat adapter `gateway.ts` varian GOWA yang mempertahankan kontrak internal `gateway.*` agar route/service tidak berubah, plus route webhook baru dengan verifikasi `X-Hub-Signature-256`/`X-Webhook-Signature-256`.
3. **Tahap 2 — Feature flag per device/tenant:** canary 1 device tenant internal; bandingkan memori (Prometheus), keberhasilan kirim, dan penanganan restriction.
4. **Tahap 3 — Migrasi bertahap** hanya jika PoC membuktikan efisiensi/biaya lebih baik dan fitur gap sudah diputuskan (drop atau render di PintaSend).

**Skenario GOWA menang:** jika skala PintaSend menuntut puluhan–ratusan device per VPS dengan biaya RAM minimal, dan roadmap produk mengarah ke voice/video call, blast, penjadwalan, interactive, serta monitoring Prometheus — GOWA lebih tepat secara arsitektur, dengan konsekuensi rewrite adapter + kehilangan/refactor 12 fitur gap.
