# Desain: Pemisahan Menu Penggunaan AI (`/ai-usage`), Tab Biaya AI di `/billing`, dan Pembatasan Akses Biaya

**Tanggal:** 2026-12-18
**Status:** Draft untuk Review

## 1. Latar Belakang & Tujuan
Saat ini tab **Histori & Token AI** berada di `/bot` (`Auto-Reply Bot`), padahal log yang tercatat bersifat lintas-fitur (`auto_reply`, `chat_audit`, `template_generate`, `playground`) dan memuat data finansial (estimasi biaya `Rp`/`$`, notifikasi penyesuaian tarif) yang semestinya hanya dilihat oleh pemilik/admin billing.

Desain ini menggabungkan dua kebutuhan secara aman:
1. **Menu Teknis `/ai-usage` (`Penggunaan & Token AI`):** Dapat diakses role dengan izin `bot:manage` (mis. Supervisor, Tenant Admin, Owner) untuk memantau token in/out, latensi, status, rekap harian, dan histori percakapan AI. **Jika user tidak punya akses billing (`owner` / `tenant_admin`), data biaya (`Est. Rp`, `$`, `pricing`, `pricingNotice`) disembunyikan di API dan UI.**
2. **Menu Keuangan `/billing` (`Billing & Invoice`) — Tab ke-2 (`Penggunaan & Biaya AI`):** Khusus `owner` & `tenant_admin`, menampilkan seluruh rincian pemakaian AI lengkap dengan estimasi biaya (`Rp`/`$`), snapshot tarif, dan banner notifikasi penyesuaian tarif AI.
3. **Pembersihan `/bot` (`Auto-Reply Bot`):** Menghapus tab `Histori & Token AI` serta angka biaya dari kartu statistik `/bot` agar fokus pada Persona, Knowledge Base, Leads Marketing, dan Rule Keyword.
4. **Sanitasi Error pada `outputPreview`:** Memastikan `outputPreview` ikut disanitasi dengan `sanitizeAiErrorForTenant` saat `status === "error"` agar nama vendor/model (mis. `Gemini API error (503)`) tidak tampil ke tenant.

---

## 2. Arsitektur & Perubahan Komponen

### 2.1. Backend Role Scoping (`GET /api/bot/ai-usage` & `knowledgeStore.ts`)
- Role billing didefinisikan sebagai `isBillingRole = principal.role === "owner" || principal.role === "tenant_admin"`.
- Pada `GET /api/bot/ai-usage` ([route.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/app/api/bot/ai-usage/route.ts)):
  - Mengembalikan `canViewCost: isBillingRole`.
  - Jika `!isBillingRole`:
    - `estimatedCostUsd`, `estimatedCostIdr`, `pricing`, dan `pricingNotice` dihilangkan/di-set `null`.
    - Field `estimatedCostUsd` dan `estimatedCostIdr` pada `byFeature`, `dailyBreakdown`, dan `recentLogs` di-redact (`null` / dihilangkan) sebelum dikirim ke client.
- Pada `getAiUsageSummary` ([knowledgeStore.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/knowledgeStore.ts)):
  - `outputPreview` pada `recentLogs` disanitasi dengan `sanitizeAiErrorForTenant(row.outputPreview)` apabila `row.status === "error"`.

### 2.2. Komponen Reusable `AiUsagePanel`
- Lokasi: `src/components/ai/AiUsagePanel.tsx`
- Props: `{ canViewCost: boolean }`
- Memuat:
  - Banner `pricingNotice` (hanya dirender bila `canViewCost && usage.pricingNotice`).
  - Kartu ringkasan token & biaya (kartu/badge biaya hanya tampil bila `canViewCost`).
  - Filter komprehensif (`Harian`, `Bulanan`, `Rentang Tanggal`, `Semua Waktu`, Fitur, Status, Cari, Reset).
  - Tabel **Ringkasan per Fitur**, **Rekap Pemakaian Harian**, dan **Histori Pesan & Pemanggilan AI** dengan pagination (kolom `Est. Biaya` hanya dirender bila `canViewCost`).

### 2.3. Routing & Navigasi
1. **Sidebar ([SidebarNav.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/dashboard/SidebarNav.tsx)):**
   - Tambah item **Penggunaan AI** (`/ai-usage`, area `"bot"`, grup `"operasional"` atau di bawah `Auto-Reply Bot`) untuk role dengan `canManageBot`.
2. **Halaman `/ai-usage` (`src/app/(app)/ai-usage/page.tsx`):**
   - Guard: `hasPermission(principal, "bot:manage")`.
   - Merender `<AiUsagePanel canViewCost={principal.role === "owner" || principal.role === "tenant_admin"} />`.
3. **Halaman `/billing` (`src/app/(app)/billing/page.tsx` & `BillingInvoicesPanel.tsx`):**
   - Tambah tab switcher di bagian atas `/billing` (mendukung query `?tab=invoices` | `?tab=ai-usage`):
     - Tab 1: **Tagihan & Invoice**
     - Tab 2: **Penggunaan & Biaya AI** (`<AiUsagePanel canViewCost={true} />`)
4. **Pembersihan `/bot` ([AiKnowledgePanel.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/bot/AiKnowledgePanel.tsx)):**
   - Hapus tab `"usage"` beserta state/fetch/banner-nya dari `AiKnowledgePanel.tsx`.
   - Hapus teks `Est. Rp ...` di kartu metrik atas `/bot`, ganti dengan tautan ringkas ke `/ai-usage`.

---

## 3. Pengujian & Verifikasi
1. Unit test `GET /api/bot/ai-usage` untuk memverifikasi:
   - Role non-billing (`supervisor` dengan `bot:manage`) menerima `canViewCost: false` tanpa field biaya/pricingNotice.
   - Role billing (`owner` / `tenant_admin`) menerima `canViewCost: true` beserta biaya dan `pricingNotice`.
2. Unit test `getAiUsageSummary` memastikan `outputPreview` pada log `status = "error"` tersanitasi (tidak membocorkan `Gemini API error`).
3. ESLint, Vitest, build & deploy Cloudflare Workers, dan smoke check endpoint live.
