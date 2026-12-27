# Master Design Spec: Reusable UI Kit, Unified DataTable & Complete CRUD Standardization

**Tanggal:** 2026-12-27  
**Status:** Menunggu review user sebelum `writing-plans`  
**Ruang lingkup:** Shared UI Kit + Unified DataTable + Form/CRUD System + Perbaikan Bug Kritis + Endpoint API CRUD kurang untuk seluruh **41 halaman** (25 User Dashboard + 16 Platform Admin) di `E:\Project\Satu Pintu Digital\wavio`.

---

## 1. Latar Belakang & Temuan Audit

Audit menyeluruh codebase menemukan tiga kelompok masalah besar yang saling terkait:

1. **Duplikasi UI & absennya library standar**
   - `package.json` belum memiliki library tabel, form, dialog, atau toast (hanya `@phosphor-icons/react`, `zod ^4.4.3`, `fflate ^0.8.4`, `motion`, Tailwind v4).
   - `src/components/ui/` hanya berisi `Form.tsx` (1 pemakai) dan `RefreshButton.tsx` (20 pemakai). Primitif terbaik justru terkurung di `src/components/platform/llm/ui.tsx`.
   - Pola terduplikasi: **22** modal manual (hanya 7 memakai `role="dialog"`), **25** `window.confirm`/`alert` + `window.prompt` (termasuk reset password plain-text), **31** `<table>` manual, **8** pagination bar, **16** search bar, **38** empty state, **14** local flash/notice state, **21** formatter rupiah/tanggal/bytes lokal, dan **10+** status badge map tidak konsisten.
2. **Standar DataTable tidak seragam**
   - **0** tabel punya sortable column header atau column visibility toggle; hanya **1** (`KnowledgeImportModal`) punya sticky `<thead>`; hanya **2** (`AiUsagePanel`, `BillingInvoicesPanel`) punya pemilih ukuran halaman; hanya **1** (`ContactsPanel`) punya mobile card stack + bulk actions + skeleton lengkap.
   - Kebocoran raw enum/slug muncul di banyak tempat (`ready`, `qr_ready`, `incoming`, `paid`, `draft`, `cancelled`, `whatsapp_baileys`, `manual_admin`, `a.source`, `a.mimeType`, `rawStatus`).
3. **Celah CRUD & bug kritis**
   - **3 hapus instan tanpa konfirmasi:** Teams (`InboxSettingsPanel`), Knowledge Base (`AiKnowledgePanel`), Canned Responses (`QuickReplyModal`).
   - **Silent error swallowing:** `devices/page.tsx`, `PollsPanel.tsx`, `AiKnowledgePanel.tsx`, `DemoPersonaSwitcherCard.tsx`, `AiUsagePanel.tsx` (Spend Cap reset), `QuickReplyModal.tsx`.
   - **Bug UI & kontras:** kontras amber pudar di 7 file dashboard (+ uncommitted fix pada `ImpersonationBanner.tsx`), token Tailwind tak terdefinisi (`bg-surface-raised`, `bg-surface-3`), `DeviceInspectorTable` tidak merender props pagination, `MembersTable` terpotong di mobile dan `refresh()` tidak terpasang, `/platform/page.tsx` menghitung tenant dengan `limit: 100`, 3 halaman platform memakai `useSearchParams()` tanpa `<Suspense>`, `SubscriptionDashboard` mengarahkan semua pending order ke `/checkout?kind=renewal`, `DemoPersonaSwitcherCard` memanggil route tenant-scoped dari `/platform/tenants/[id]`, `SettingsForm` placeholder `400` vs default `600`, dan spasi hilang di sekitar `<b>` pada `/platform/orders`.
   - **Backend CRUD kurang:** banyak entitas belum memiliki `PATCH`/`DELETE` atau server list/export terfilter.

---

## 2. Keputusan Desain yang Disetujui

| Aspek | Keputusan |
| :--- | :--- |
| **Ruang lingkup** | Satu master spec & plan mencakup UI Kit reusable, seluruh 41 halaman, fix bug kritis, dan endpoint API CRUD yang kurang — dieksekusi dalam **4 gelombang hijau**. |
| **Arsitektur** | **Pendekatan A — Layered Reusable Core:** `src/components/ui/`, `src/components/data-table/`, `src/components/form/`, `src/lib/{format,statusMeta,tableExport,api/validate}.ts`. |
| **Dependensi baru** | Full ecosystem: `@tanstack/react-table`, `@radix-ui/react-dialog`, `sonner`, `react-hook-form`, `@hookform/resolvers` (+ `zod ^4.4.3` & `fflate ^0.8.4` yang sudah terpasang). |
| **Standar DataTable** | **Maksimal seragam di SEMUA tabel** (termasuk tabel kecil <10 baris): search, filter slot, sortable header, pagination + pilih `10/20/50/100`, column visibility toggle (persist `localStorage`), row selection + bulk action bar (minimal Ekspor Terpilih CSV/XLSX), sticky `<thead>`, export CSV + XLSX, responsive mobile card/scroll, skeleton loading, `EmptyState`, `ErrorBanner` + retry, `RefreshButton`. |
| **Kebijakan Delete** | **Aman per entitas:** soft-delete/archive/void untuk entitas berelasi transaksi/historis (`Tenant`, `Plan`, `Addon`, `Invoice`, `Order`, `Campaign` non-draft, `PlatformBroadcast` non-draft); hard-delete untuk draft & item mandiri (`KnowledgeEntry`, `CannedResponse`, `MarketingLead`, `ApiKey`, `Team`, `PollTemplate`, draft `Campaign`/`PlatformBroadcast`, `Device`, `Label`, `Webhook`). Semua aksi destruktif wajib `ConfirmDialog` (dengan ketik nama konfirmasi untuk aksi risiko tinggi seperti arsip/nonaktifkan Tenant). |
| **Tema & DB** | Light-mode only (`src/app/globals.css` tokens). Tetap **NeonDB = main DB** dan **D1/KV = daily driver** (menjaga budget 100 CU-h/bulan). Tanpa SheetJS (XLSX pure-TS lewat `fflate`). |

---

## 3. Dependensi & Verifikasi Kompatibilitas

Paket baru yang dipasang pada Gelombang 1:
- `@tanstack/react-table` — headless sorting, filtering, pagination, column visibility, row selection.
- `@radix-ui/react-dialog` — accessible modal & drawer (focus trap, Escape close, scroll lock, `aria-modal`).
- `sonner` — global toast system yang ringan.
- `react-hook-form` & `@hookform/resolvers` — state form, dirty tracking, integrasi schema validation.

**Catatan kompatibilitas Zod v4:** Proyek menggunakan `zod ^4.4.3`. Saat instalasi di Gelombang 1, wajib memilih versi `@hookform/resolvers` yang mendukung Zod v4 (`>= 5.x`) dan membuktikannya dengan unit test kecil `zodResolver` sebelum membangun form wrapper. Jika ditemukan incompat pada satu fitur spesifik Zod v4, gunakan wrapper resolver internal di `src/components/form/zodResolver.ts` tanpa menurunkan versi `zod`.

---

## 4. Arsitektur Layer Reusable

### 4.1 `src/components/ui/` — Design Primitives

Semua token warna mengikuti `src/app/globals.css` (light-mode: `--color-surface`, `--color-surface-2`, `--color-line`, `--color-fg`, `--color-fg-muted`, `--color-fg-faint`, `--color-accent`, `--color-accent-bright`, `--color-accent-ink`). Kelas duplikat dari `src/components/platform/llm/ui.tsx` dikonsolidasikan ke sini (`llm/ui.tsx` di-re-export sementara selama masa transisi lalu dihapus).

| Komponen / File | Tanggung jawab & Kontrak |
| :--- | :--- |
| `Button.tsx` | Varian `primary`, `secondary`, `outline`, `ghost`, `danger`; ukuran `sm`, `md`, `icon`; prop `loading` (menampilkan spinner + `disabled` + `aria-busy`). |
| `Input.tsx`, `Textarea.tsx`, `Select.tsx`, `Checkbox.tsx`, `Switch.tsx` | Gaya seragam, state `invalid`/`disabled`, fokus emerald, accessible label wiring (`aria-invalid`, `aria-describedby`). `Switch` memindahkan implementasi `role="switch"` dari `llm/ui.tsx`. |
| `Badge.tsx` & `StatusBadge.tsx` | `StatusBadge({ domain, value, label?, className? })` membaca `src/lib/statusMeta.ts` agar semua label Bahasa Indonesia & kontras warna seragam. |
| `Dialog.tsx` & `Drawer.tsx` | Wrapper `@radix-ui/react-dialog` dengan ukuran `sm \| md \| lg \| xl \| full`, header/body/footer standar, close button, dukungan `preventCloseWhenDirty`. |
| `ConfirmDialog.tsx` | Props: `open`, `onOpenChange`, `title`, `description`, `confirmLabel`, `cancelLabel`, `tone: "danger" \| "warning" \| "default"`, `loading`, `requireConfirmText?` (user wajib mengetik nama entitas sebelum tombol konfirmasi aktif), `onConfirm: () => Promise<void> \| void`. Menutup hanya jika `onConfirm` sukses; error ditampilkan inline + toast. |
| `EmptyState.tsx` | Varian `empty` ("belum ada data") & `filtered` ("tidak ada hasil yang cocok" + tombol `Reset filter`), ikon, judul, deskripsi, slot CTA. |
| `ErrorBanner.tsx` | `role="alert"`, kontras tinggi light-mode (`bg-rose-50 border-rose-200 text-rose-900`), pesan error, tombol `Coba lagi` opsional. |
| `Skeleton.tsx` & `TableSkeleton.tsx` | Shimmer skeleton berbasis `.bk-shimmer` dengan jumlah baris/kolom dinamis. |
| `Tooltip.tsx` | Tooltip hover/focus ringan yang tidak terpotong oleh container `overflow-x-auto` (mengangkat pola dari `AiUsagePanel`). |
| `Toaster.tsx` + `src/lib/notify.ts` | `<Toaster position="top-right" richColors closeButton />` dipasang sekali di `src/app/layout.tsx`. `notify.{success,error,info,warning,promise}` membungkus `sonner` dengan default durasi konsisten. |
| `RefreshButton.tsx` | Existing primitive dipertahankan (API kompatibel penuh). |
| `Form.tsx` | Ditingkatkan atau digantikan alias tipis ke primitif baru agar `PasswordForm.tsx` tetap berjalan mulus. |

### 4.2 `src/components/data-table/` — Unified DataTable

Satu komponen `<DataTable<TData> />` berbasis `@tanstack/react-table` dipakai di **seluruh tabel User Dashboard & Platform Admin**.

**Props inti:**
- `tableId: string` (kunci persistensi `localStorage` untuk visibilitas kolom: `ps:table:${tableId}:cols`).
- `mode: "client" | "server"`.
- `data: TData[]`, `columns: ColumnDef<TData>[]`, `getRowId: (row: TData) => string`.
- `loading?: boolean`, `error?: string | null`, `onRetry?: () => void`.
- `onRefresh?: () => Promise<void> | void`, `lastUpdated?: Date | string | null`.
- **Search & Filter:** `searchValue`, `onSearchChange`, `searchPlaceholder`, `filterControls?: ReactNode`, `hasActiveFilters?: boolean`, `onResetFilters?: () => void`.
- **Sorting:** client otomatis atau server via `sorting` + `onSortingChange`.
- **Pagination:** selalu aktif dengan `pageSizeOptions = [10, 20, 50, 100]` (`defaultPageSize = 20` untuk tabel besar, `10` untuk tabel kecil); server mode menerima `page`, `pageSize`, `totalCount`, `onPageChange`, `onPageSizeChange`.
- **Column Visibility:** **selalu aktif** di toolbar (`Kolom`), membaca/menulis `localStorage`, menyembunyikan kolom yang memiliki `enableHiding: false` (mis. checkbox pilih & kolom aksi).
- **Row Selection & Bulk Actions:** **selalu aktif** di setiap tabel. Minimal aksi bawaan adalah `Ekspor terpilih (CSV)` & `Ekspor terpilih (XLSX)`. Slot `bulkActions?: (ctx: { selectedRows: TData[]; clearSelection: () => void }) => ReactNode` untuk aksi massal spesifik entitas (mis. Aktifkan/Opt-out/Hapus kontak, Void/Mark-paid invoice, Export/Suspend tenant).
- **Export CSV & XLSX:** **selalu aktif** di toolbar (`Export CSV` / `Export XLSX`) dengan menu dua opsi: *Halaman / data terlihat* dan (jika `onExportAll` disediakan untuk server mode) *Semua hasil filter*. Menggunakan `src/lib/tableExport.ts` — mengikuti urutan & visibilitas kolom aktif serta formatter nilai `exportValue` opsional per kolom (`meta.exportHeader`, `meta.exportValue`).
- **Layout & Responsive:**
  - Desktop: `<thead>` **sticky** (`sticky top-0 z-10 bg-surface-2`), baris hover halus, `bk-tabular` untuk kolom numerik, scrollbar horizontal rapi bila kolom lebar.
  - Mobile (`< md`): `renderMobileCard?: (row: TData, meta: { selected: boolean; toggle: () => void }) => ReactNode` bila disediakan; bila tidak, fallback tabel compact dengan kolom pertama sticky kiri.
- **Empty & Error:** memisahkan state `loading` (`TableSkeleton`), `error` (`ErrorBanner` + `Coba lagi`), dan `data.length === 0` (`EmptyState` mode `empty` vs `filtered`).

**Sub-komponen internal (`src/components/data-table/`):**
- `DataTable.tsx`
- `DataTableToolbar.tsx` (Search debounce 300ms + Filter slot + Column Visibility + Export menu + RefreshButton)
- `DataTablePagination.tsx` (Info `Menampilkan X–Y dari Z`, page size `10/20/50/100`, prev/next, ellipsis page buttons)
- `DataTableBulkBar.tsx` (floating/sticky bar saat `selectedCount > 0`)
- `DataTableColumnHeader.tsx` (sortable header + indikator `asc`/`desc`)
- `usePersistedColumnVisibility.ts`

### 4.3 `src/components/form/` — Form System & Dirty Guard

- `useUnsavedChangesGuard(isDirty: boolean)`: memasang listener `beforeunload` ketika `isDirty === true`, serta helper `confirmDiscardIfDirty()` memakai `ConfirmDialog` (tanpa `window.confirm`).
- `FormField`: label + required asterisk + hint + error message (`role="alert"`) terhubung ke `react-hook-form` `Controller`/`register`.
- `FormInput`, `FormTextarea`, `FormSelect`, `FormSwitch`, `FormActions` (Cancel + Submit otomatis `loading` saat `isSubmitting` / disabled bila perlu).
- `FormDialog` & `FormDrawer`: membungkus `Dialog`/`Drawer` + `<FormProvider>` + intercept close saat `isDirty` (menampilkan `ConfirmDialog` "Buang perubahan yang belum disimpan?").
- **Standar submit/error:** semua form wajib menangani `!res.ok`, menampilkan error per-field bila server mengembalikan `fieldErrors`, menampilkan `notify.success(...)` saat berhasil, dan `notify.error(...)` saat gagal. **Dilarang** `.catch(() => {})` atau mengabaikan `!res.ok`.

### 4.4 `src/lib/` — Shared Helpers

| File | Isi & Kontrak |
| :--- | :--- |
| `src/lib/format.ts` | `formatRupiah(n)`, `formatUsd(n)`, `formatNumber(n)`, `formatDate(d)`, `formatDateTime(d)`, `formatTimeWib(d)`, `formatBytes(bytes)`, `formatPhoneId(phoneOrJid)` (single source of truth; menggantikan 21 helper lokal). |
| `src/lib/statusMeta.ts` | Dictionary tunggal untuk domain: `device`, `messageDirection`, `messageStatus`, `campaign`, `campaignRecipient`, `broadcast`, `broadcastJob`, `invoice`, `order`, `payMethod`, `conversation`, `agentRole`, `agentAvailability`, `waitingQueue`, `aiFeature`, `aiStatus`, `channelType`, `storageSource`, `retentionStatus`, `tenantStatus`, `planKind`, `auditAction`, `webhookDelivery`, `leadStatus`. Setiap entry punya `{ label: string; tone: "neutral" \| "success" \| "warning" \| "danger" \| "info" \| "accent" }`. |
| `src/lib/tableExport.ts` | `buildCsvString(columns, rows)` (UTF-8 BOM, RFC4180 escape, formula-injection guard untuk prefix `= + - @`), `buildXlsxBytes(columns, rows, sheetName)` (pure-TS OOXML ZIP via `fflate`, zero SheetJS), `downloadBlob(bytes, filename, mime)`. |
| `src/lib/api/validate.ts` | `parseJsonBody<T>(req, schema)` & `parseSearchParams<T>(url, schema)` berbasis `zod` v4 + `apiError(status, message, fieldErrors?)` & `apiOk(data, status?)`. |

---

## 5. Daftar Perbaikan Bug Kritis & Kebersihan Global

1. **Kontras banner amber light-mode:**
   - Finalisasi & commit fix `src/components/dashboard/ImpersonationBanner.tsx` (`bg-amber-50 border-amber-300 text-amber-950`, button `bg-amber-700 text-white`, hapus `alert()` → `notify.error`).
   - Perbaiki seluruh 7 file dashboard lain yang masih memakai `text-amber-300/400` di atas `bg-amber-500/10`: `BillingInvoicesPanel.tsx`, `CampaignPanel.tsx`, `DashboardOverview.tsx`, `MessageHistoryPanel.tsx`, `PenggunaList.tsx`, `QuickSendModal.tsx`, `SendTemplateModal.tsx`.
   - Rapikan warna amber di `LlmModelMappingPanel.tsx` dan docs `Callout` (`text-amber-300` → `text-amber-900`).
2. **Token Tailwind tak terdefinisi:**
   - `OrdersTable.tsx:121`: ganti `bg-surface-raised` → `bg-surface`.
   - `DeviceInspectorTable.tsx:113,186`: ganti `bg-surface-3` → `bg-surface-2`.
3. **Boundary `<Suspense>` untuk `useSearchParams()`:**
   - Tambahkan `<Suspense fallback={<TableSkeleton />}>` pada `src/app/platform/audit/page.tsx`, `src/app/platform/invoices/page.tsx`, dan `src/app/platform/tenants/page.tsx`.
4. **Bug data & navigasi:**
   - `src/app/platform/page.tsx`: gunakan agregat/count `total` dari query count (bukan `listTenants({ limit: 100 })`).
   - `src/components/dashboard/SubscriptionDashboard.tsx`: pending order wajib mengarah ke `/checkout?orderId=${order.id}` (bukan selalu `?kind=renewal`).
   - `src/components/platform/DeviceInspectorTable.tsx`: aktifkan pagination server (`total`, `currentPage`, `limit`) lewat `<DataTable mode="server" />`.
   - `src/components/dashboard/MembersTable.tsx`: hapus `overflow-hidden` yang memotong tabel di mobile, pasang `RefreshButton` ke `refresh()`, dan ganti `window.prompt()` reset password menjadi `FormDialog` dengan input password masked + konfirmasi.
   - `src/components/platform/TenantDetailPanel.tsx`: `DemoPersonaSwitcherCard` wajib memakai route platform tenant-scoped untuk config & test NalaNiaga (bukan `/api/bot/integrations/nalaniaga`). Auto-load kartu retensi saat mount.
   - `src/components/platform/SettingsForm.tsx`: selaraskan placeholder `credit_price_per_message` dengan default `600`; tampilkan feedback via `notify.success/error`.
   - `src/app/platform/orders/page.tsx`: perbaiki spasi di sekitar `<b>Resync Tripay</b>` dan `<b>Tandai lunas</b>`.
   - `src/app/platform/layout.tsx`: tambahkan link `/platform/profile` di grup navigasi sidebar dan ganti `<a href>` → `<Link>` (termasuk di `PlatformPage.tsx`).
   - `src/components/dashboard/BotRulePanel.tsx`: perbaiki typo kelas `inline-px` & seragamkan label `matchType` Bahasa Indonesia.
   - `src/app/(app)/profile/page.tsx`: bersihkan unused `Camera`/`Trash` atau implementasikan tombol upload/hapus avatar bila API gateway mendukung (kembalikan pesan terstruktur jika 501).
   - Evaluasi dan hapus atau arsipkan file mati `src/components/dashboard/PenggunaList.tsx` setelah memastikan tidak ada importer.
5. **Eliminasi dialog native & hapus instan:**
   - **0** panggilan `window.confirm()`, `confirm()`, `window.alert()`, `alert()`, `window.prompt()` tersisa di seluruh `src/`.
   - **3** alur hapus instan (`InboxSettingsPanel` Teams, `AiKnowledgePanel` KB, `QuickReplyModal` Canned Responses) wajib melewati `ConfirmDialog`.
6. **Eliminasi silent error swallowing:**
   - `devices/page.tsx` (`deviceAction`, `deleteDevice`), `PollsPanel.tsx` (`toggleAutoResolve`, `handleDelete`), `AiKnowledgePanel.tsx` (`removeKnowledge`, Leads status `PATCH`), `DemoPersonaSwitcherCard.tsx` (`PUT nalaniaga`), `AiUsagePanel.tsx` (Spend Cap reset), `QuickReplyModal.tsx` (`DELETE`), `channels/livechat/page.tsx` (persona fetch).

---

## 6. Spesifikasi Endpoint CRUD Backend yang Dilengkapi

Semua endpoint baru/diperbarui memakai `zod` v4 + `src/lib/api/validate.ts`, auth/role guard yang sama dengan route sibling-nya, invalidasi cache KV relevan, dan audit log untuk aksi Platform Admin.

### 6.1 User Dashboard APIs

| Entitas | Method & Route | Perilaku & Kebijakan Keamanan |
| :--- | :--- | :--- |
| **Knowledge Base** | `PATCH /api/bot/knowledge/[id]` | Edit `title`, `content`, `category`, `isActive`; cek duplikat judul case-insensitive; invalidasi KV KB. |
| **Knowledge Base** | `DELETE /api/bot/knowledge/[id]` | Hard-delete item mandiri scoped ke `tenantId`; invalidasi KV KB. (Pertahankan `?id=` di route lama hanya jika dipakai test lama, arahkan UI ke `/[id]`). |
| **Device** | `PATCH /api/devices/[id]` | Rename `label` device scoped ke `tenantId`. |
| **Canned Response** | `PATCH /api/inbox/canned-responses/[id]` | Edit `shortcut`, `title`, `body`, `category` eksplisit tanpa bergantung pada upsert shortcut. |
| **Campaign** | `PATCH /api/campaigns/[id]` | Edit `name`, `messageBody`, `mediaType`, `mediaUrl`, `filename`, `audienceTag`, `minDelaySec`, `maxDelaySec`, `scheduledAt` — **hanya bila `status === 'draft'`** (409 jika sudah berjalan/selesai). |
| **Campaign** | `DELETE /api/campaigns/[id]` | Hard-delete bila `status === 'draft'`; jika `scheduled`/`running`/`paused` ubah ke `cancelled` (soft-cancel, menolak hard-delete untuk menjaga histori recipient). |
| **Marketing Lead** | `POST /api/inbox/leads` | Tambah lead manual (`name`, `phone`, `email?`, `company?`, `need?`, `notes?`, `status?`). |
| **Marketing Lead** | `PATCH /api/inbox/leads/[id]` | Edit penuh semua field + `status` (tetap kompatibel dengan `PATCH /api/inbox/leads` jika dibutuhkan). |
| **Marketing Lead** | `DELETE /api/inbox/leads/[id]` | Hard-delete lead mandiri scoped ke `tenantId`. |
| **API Key** | `PATCH /api/admin/api-keys/[id]` | Rename `label` API key. |
| **WA Channel** | `PATCH /api/devices/[id]/channels/[channelId]`, `DELETE /api/devices/[id]/channels/[channelId]` | Teruskan ke gateway bila didukung; kembalikan `501` dengan kode/pesan terstruktur bila Baileys belum mendukung. |
| **Webhook Delivery** | `GET /api/admin/webhooks/logs` & `POST /api/admin/webhooks/logs/[id]/retry` | Memakai model **`WebhookDelivery` yang sudah ada** di `prisma/schema.prisma:412` (zero migrasi DB). Server pagination + filter `status`/`event`/`webhookId` + search. |
| **Team Member** | `PATCH /api/admin/users/[id]` | Pastikan edit `name`, `email`, dan `role` didukung penuh (dengan proteksi agar tidak menurunkan/menghapus admin terakhir). |
| **Contact** | `GET /api/campaigns/contacts/[id]` (detail opsional) + `POST /api/campaigns/contacts/bulk` | Mendukung detail drawer + aksi massal (aktifkan/opt-out/hapus/tambah tag) secara atomik. |

### 6.2 Platform Admin APIs

| Entitas | Method & Route | Perilaku & Kebijakan Keamanan |
| :--- | :--- | :--- |
| **Tenant** | `PATCH /api/platform/tenants/[id]` | Edit `name` (dan `nalaniagaStoreId` opsional jika diperlukan admin). Catat audit log. |
| **Tenant** | `DELETE /api/platform/tenants/[id]` | **Soft-delete / archive** (bukan hard-delete): set `archivedAt = now()` + `suspendedAt = now()` bila belum suspended, memerlukan `{ confirmName }` di body yang cocok persis dengan `tenant.name`. Lindungi agar tidak mengarsip platform tenant/akun sendiri. Tambah kolom opsional `archivedAt DateTime?` pada `Tenant` (satu-satunya migrasi DB minimal; backward compatible). |
| **Tenant Export** | `GET /api/platform/tenants/export` | Export CSV/XLSX mengikuti filter `q`, `status`, `planId` aktif. |
| **Tenant User** | `PATCH /api/platform/tenants/[id]/users/[userId]` | Edit `name`, `role` (dengan anti-lockout admin terakhir). |
| **Tenant User** | `DELETE /api/platform/tenants/[id]/users/[userId]` | Nonaktifkan/hapus user tenant (anti-lockout admin terakhir + tidak boleh menghapus akun sendiri). Verifikasi konsistensi D1 `pintasend-auth` + Neon saat implementasi. |
| **Plan** | `DELETE /api/platform/plans/[id]` | **Soft-archive** (`isActive = false`, zero migrasi DB). Jika masih dipakai tenant aktif, tetap izinkan archive agar tidak dijual ke tenant baru dan kembalikan info jumlah tenant terdampak (hard-delete ditolak dengan 409). |
| **Addon** | `DELETE /api/platform/addons/[key]` | **Soft-archive** (`isActive = false`, zero migrasi DB). |
| **Broadcast** | `PATCH /api/platform/broadcasts/[id]` | Edit `name`, `messageBody`, `targetMode`, `tenantIds`, `scheduledAt` — **hanya saat `status === 'draft'`**. |
| **Broadcast** | `DELETE /api/platform/broadcasts/[id]` | Hard-delete saat `status === 'draft'`; `cancelled` bila sudah `running`/terjadwal (zero migrasi DB). |
| **Order** | `GET /api/platform/orders` | Server list dengan `q`, `status`, `kind`, `sortBy`, `sortDir`, `page`, `pageSize`. |
| **Order** | `POST /api/platform/orders/[id]/cancel` | Cancel order `pending` → `cancelled` (menolak jika sudah `paid`). |
| **Order Export** | `GET /api/platform/orders/export` | Perbarui agar menghormati filter `q`, `status`, `kind` aktif. |
| **Invoice** | `POST /api/platform/invoices` | Buat manual satu invoice (`tenantId`, `planId`/`planName`, `priceMonthly`, `periodStart`, `periodEnd`). |
| **Invoice** | `DELETE /api/platform/invoices/[id]` | **Void-only** (`status = 'void'`, menolak jika `status === 'paid'`, zero migrasi DB). |
| **NalaNiaga Platform** | `GET/PUT /api/platform/tenants/[id]/integrations/nalaniaga` + `POST .../test` | Route tenant-scoped untuk platform admin agar `DemoPersonaSwitcherCard` di `/platform/tenants/[id]` tidak memanggil route milik user biasa. |

### 6.3 API yang Sudah Ada & Wajib Di-wire di UI
- `PATCH /api/polls/[id]` → modal Edit Poll penuh (`title`, `question`, `options`, `autoSendOnResolve`, delay).
- `GET /api/platform/broadcasts/[id]` → drawer detail Broadcast & tabel job (`PlatformBroadcastJob`).
- `POST /api/platform/invoices/generate` dengan `{ year, month }` pilihan user (bukan hardcode bulan berjalan).
- `GET /api/admin/users` (tombol refresh di `MembersTable.tsx`).
- `GET /api/platform/devices` (server search/filter/sort/pagination di `DeviceInspectorTable.tsx`).

### 6.4 Dampak Skema Database (Minimal)
- Hanya **1 perubahan skema minimal**: tambah kolom nullable `archivedAt DateTime?` (+ index `[archivedAt]`) pada `model Tenant` di `prisma/schema.prisma` dan migrasi SQL idempotent di `prisma/migrations/`.
- Semua kebijakan soft-delete/archive/void lainnya memakai kolom existing (`Plan.isActive`, `Addon.isActive`, `Invoice.status`, `Order.status`, `Campaign.status`, `PlatformBroadcast.status`, `WebhookDelivery`).
- **Tetap menjaga NeonDB = main DB dan D1/KV = daily driver:** setiap operasi `Contact`, `Conversation`, `MessageLog`, `User`/auth yang memiliki mirror D1 wajib mengikuti jalur store existing (`conversationStore`, `contacts`, `knowledgeStore`, `auth`) agar sinkronisasi D1 → Neon tidak regresi.

---

## 7. Cakupan Migrasi 41 Halaman (4 Gelombang)

### Gelombang 1 — Fondasi Reusable + Fix Bug Global
- Instal paket (`@tanstack/react-table`, `@radix-ui/react-dialog`, `sonner`, `react-hook-form`, `@hookform/resolvers`) + verifikasi Zod v4.
- Bangun `src/components/ui/*`, `src/components/data-table/*`, `src/components/form/*`, `src/lib/{format,statusMeta,tableExport,api/validate}.ts`.
- Pasang `<Toaster />` di `src/app/layout.tsx`.
- Perbaiki semua bug global: `ImpersonationBanner` + 7 file kontras amber, `bg-surface-raised`/`bg-surface-3`, `<Suspense>` di 3 halaman platform, `/platform` count total, `SubscriptionDashboard` pending order link, `SettingsForm`, `orders/page.tsx` spacing, sidebar `/platform/profile`.
- Unit tests untuk `format`, `statusMeta`, `tableExport` (CSV + XLSX), `validate`, `zodResolver`, `ConfirmDialog`, dan `DataTable` (client + server mode).

### Gelombang 2 — User Dashboard Inti + API CRUD User Dashboard
- Tambah & uji seluruh API CRUD User Dashboard (Bagian 6.1).
- Migrasi ke `<DataTable />` + `<FormDialog />`/`<ConfirmDialog />` + `notify`:
  - `/ai-usage` (`AiUsagePanel.tsx` — ringkasan fitur, rekap harian, recent logs server-mode + detail drawer preview prompt/response + Spend Cap form).
  - `/pesan` (`MessageHistoryPanel.tsx` — server-mode + inspector modal pakai `Dialog` + label direction/status dari `statusMeta`).
  - `/kontak` (`ContactsPanel.tsx` — migrasi ke `<DataTable mode="server" />`, pertahankan desain modern, avatar, copy `+62`, tag chips + dropdown overflow >10 tags, contact detail drawer, CSV template + import + XLSX export, bulk actions).
  - `/bot` (`AiKnowledgePanel.tsx` KB + Leads, `BotRulePanel.tsx`, `PersonaPanel.tsx` termasuk `fallbackButtons`/`media`, `DemoPersonaSwitcherCard.tsx`) & `/bot/setup`.
  - `/inbox/settings` (`InboxSettingsPanel.tsx` + rename team + `ConfirmDialog` hapus team) & `QuickReplyModal.tsx` (edit modal eksplisit + `ConfirmDialog` hapus).
  - `/members` (`MembersTable.tsx` — edit name/email/role, `FormDialog` masked password reset, fix mobile clipping, `RefreshButton`, `ConfirmDialog`).
  - `/devices` (`devices/page.tsx` — rename label via `PATCH`, `ConfirmDialog` hapus/logout, error handling) & `/labels` + `/labels/[labelId]` (contact picker saat tambah chat ke label + `ConfirmDialog`).

### Gelombang 3 — Sisa User Dashboard
- Migrasi penuh ke standar seragam:
  - `/home` (`DashboardOverview.tsx` — `StatusBadge` tanpa raw enum).
  - `/campaign` (`CampaignPanel.tsx` — create/edit draft/cancel/delete draft + `DataTable` penerima + status meta).
  - `/polls` (`PollsPanel.tsx` — full edit `FormDialog`, `ConfirmDialog`, `DataTable` hasil & voter).
  - `/analytics` (`AnalyticsPanel.tsx` Overview & Live Monitor tanpa raw enum + `ChatAuditPanel.tsx`).
  - `/storage` (`StoragePanel.tsx` — `DataTable` dengan bulk delete, `StatusBadge` source/mimeType, `ConfirmDialog`).
  - `/api-keys` (`ApiKeysPanel.tsx` — rename label, `ConfirmDialog`).
  - `/webhook` (`WebhookPanel.tsx` — toast sukses simpan + `DataTable` riwayat `WebhookDelivery` & retry manual).
  - `/billing` (`BillingInvoicesPanel.tsx` — `DataTable` server-mode + `StatusBadge` tanpa `rawStatus`) & `/langganan` (`SubscriptionDashboard.tsx`).
  - `/integrasi` (`IntegrationsList.tsx` + `NotificationWizard.tsx` `ConfirmDialog` hapus/rotate).
  - `/channels` (`channels/page.tsx` + `livechat/page.tsx`), `/profile` (`profile/page.tsx`).

### Gelombang 4 — Seluruh Platform Admin (16 Halaman + API CRUD)
- Tambah & uji seluruh API CRUD Platform Admin (Bagian 6.2).
- Migrasi seluruh halaman `/platform/*`:
  - `/platform` (overview count akurat), `/platform/metrics`, `/platform/workers`, `/platform/settings`, `/platform/profile`.
  - `/platform/tenants` (`TenantTable.tsx` — server search/filter status+plan/sort/pagination/export CSV+XLSX), `/platform/tenants/new` (`TenantForm.tsx`), `/platform/tenants/[id]` (`TenantDetailPanel.tsx` — edit nama, soft-archive dengan type-to-confirm nama tenant, CRUD user tenant via `FormDialog`, auto-load retensi, modal adjust-credit/extend-period menggantikan `window.prompt`, platform-scoped NalaNiaga).
  - `/platform/devices` (`DeviceInspectorTable.tsx` — server pagination aktif, `ConfirmDialog`, toast sukses).
  - `/platform/broadcasts` (`BroadcastTable.tsx` — edit/delete draft, cancel running, drawer detail jobs, `ConfirmDialog`, auto-poll 5s saat running).
  - `/platform/plans` (`PlansTable.tsx` — `DataTable`, edit `tagline` & `kind`, soft-archive `ConfirmDialog`).
  - `/platform/addons` (`AddonsTable.tsx` — `DataTable`, regex hint key, soft-archive `ConfirmDialog`).
  - `/platform/llm-models` (semua 5 tab memakai `DataTable` + `ConfirmDialog` + `notify` — hapus `llm/ui.tsx` setelah migrasi selesai).
  - `/platform/orders` (`OrdersTable.tsx` — server search/filter/sort/pagination, cancel pending order, filtered CSV/XLSX export, `ConfirmDialog`).
  - `/platform/invoices` (`InvoicesTable.tsx` — manual create modal, generate pilih bulan/tahun, `ConfirmDialog` void/mark-paid).
  - `/platform/audit` (`AuditTable.tsx` — server `DataTable`, tenant dropdown & action preset dropdown, expandable JSON meta, export CSV/XLSX).

---

## 8. Standar Error Handling, Aksesibilitas & Performa

- **Error handling:** Tidak ada silent error. Semua mutasi menampilkan toast error Bahasa Indonesia dengan alasan dari server; aksi gagal tidak meninggalkan state optimistic rusak (rollback bila optimistic).
- **Aksesibilitas:** Semua modal/drawer memakai `@radix-ui/react-dialog` (`role="dialog"`, focus trap, Escape). Tombol icon-only wajib `aria-label`. `ErrorBanner` memakai `role="alert"`. Kontras teks memenuhi WCAG AA pada tema terang.
- **Performa Cloudflare Workers:**
  - `DataTable` dan `@tanstack/react-table` hanya dirender di Client Component leaf.
  - Export XLSX dibangun client-side untuk data halaman/terpilih via `fflate` (tidak membebani memori Worker).
  - Server-side query memakai index existing dan selalu ber-pagination (tanpa fetch unbounded).
  - Verifikasi ukuran bundle & `opennextjs-cloudflare build` di akhir tiap gelombang.

---

## 9. Strategi Verifikasi & Pengujian

Setiap gelombang wajib lulus sebelum lanjut ke gelombang berikutnya:
1. **Unit & Route Tests (`vitest`):**
   - Gelombang 1: `format.test.ts`, `statusMeta.test.ts`, `tableExport.test.ts` (CSV escaping + XLSX valid ZIP/sheet via `fflate`), `validate.test.ts`, `DataTable.test.tsx`, `ConfirmDialog.test.tsx`, `zodResolver` Zod v4 test.
   - Gelombang 2–4: route tests untuk setiap API CRUD baru (`PATCH`/`DELETE`/soft-archive/anti-lockout/409 conflict/403 tenant isolation).
2. **Static Checks:** `npx tsc --noEmit` (0 errors) dan `eslint` pada seluruh file yang disentuh (0 errors).
3. **Pattern Hygiene Check:** audit pencarian memastikan **0** tersisa `window.confirm`, `window.prompt`, `window.alert`, dan tidak ada lagi raw `text-amber-300/400` di atas `bg-amber-500/10` atau token `bg-surface-raised`/`bg-surface-3`.
4. **Build & Deploy (OpenNext):** hapus `.open-next/cloudflare/next-env.mjs` sebelum `npm run build` lalu `npx opennextjs-cloudflare deploy` pada milestone deploy, diikuti HTTP smoke check pada route inti.

---

## 10. Di Luar Cakupan (Explicit Non-Goals)

- Tidak mengimplementasikan dark mode (aplikasi light-mode only).
- Tidak mengubah rumus tarif `AiPricingRule` / `LlmModelMapping` atau data `Plan` / `Addon` live di database.
- Tidak mengubah tabel `TenantWhatsAppTemplate` milik integrasi NalaNiaga.
- Tidak mengganti arsitektur DB (NeonDB tetap main DB, D1/KV tetap daily driver).
- Tidak menulis ulang UX khusus `/inbox` 3-pane atau alur langkah wizard `/bot/setup` & `/integrasi/wizard` di luar penggantian kontrol form, dialog, toast, dan validasi.
