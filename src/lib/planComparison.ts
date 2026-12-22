// ─── Perbandingan fitur & limitasi paket ────────────────────────────────────
// Sumber tunggal tabel "Perbandingan fitur tiap paket" di halaman harga.
// Nilai kapasitas diambil dari kolom Plan (katalog aktif); fitur yang sama
// untuk semua paket ditandai centang. Baris yang tidak tersedia ditandai "—".
// Modul ini pure (tanpa DB) agar bisa dipakai komponen client.

import type { PublicPlan } from "./catalog";

export type ComparisonCell = boolean | string | null;

export interface ComparisonRow {
  label: string;
  hint?: string;
  /** Satu nilai per plan, urut sesuai `plans` di PlanComparison. */
  values: ComparisonCell[];
}

export interface ComparisonSection {
  title: string;
  rows: ComparisonRow[];
}

export interface PlanComparison {
  plans: { id: string; name: string; kind: string }[];
  sections: ComparisonSection[];
}

export interface ComparisonPlanInput {
  id: string;
  name: string;
  kind: string;
  maxDevices?: number | null;
  maxUsers?: number | null;
  maxMessagesPerMonth?: number | null;
  maxStorageMb?: number | null;
  maxFaq?: number | null;
  maxMonthlyActiveUsers?: number | null;
  maxContacts?: number | null;
  maxAiRepliesPerMonth?: number | null;
  maxCampaignsPerMonth?: number | null;
  maxBroadcastRecipients?: number | null;
  includesDelay?: boolean;
}

function fmtLimit(value: number | null | undefined): string {
  if (value == null) return "Unlimited";
  return value.toLocaleString("id-ID");
}

function fmtStorage(mb: number | null | undefined): string {
  if (mb == null) return "—";
  if (mb >= 1024 && mb % 1024 === 0) return `${mb / 1024} GB`;
  return `${mb.toLocaleString("id-ID")} MB`;
}

function fmtMessages(plan: ComparisonPlanInput): string {
  if (plan.kind === "prepaid") return "Sesuai pemakaian";
  return fmtLimit(plan.maxMessagesPerMonth);
}

function allPlans(
  plans: ComparisonPlanInput[],
  pick: (plan: ComparisonPlanInput) => ComparisonCell,
): ComparisonCell[] {
  return plans.map(pick);
}

export function buildPlanComparison(inputPlans: ComparisonPlanInput[]): PlanComparison {
  const plans = inputPlans.map((p) => ({ id: p.id, name: p.name, kind: p.kind }));

  const sections: ComparisonSection[] = [
    {
      title: "Sudah termasuk semua paket",
      rows: [
        {
          label: "WhatsApp Business API (multi-device)",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "Inbox omnichannel: WhatsApp + Livechat",
          hint: "Widget Livechat dan tautan Standalone Webchat",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "AI auto-reply + Knowledge Base",
          hint: "Balasan otomatis berbasis FAQ dan SOP bisnis",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "Broadcast & campaign blast",
          hint: "Kirim massal bertahap dengan audiens kontak",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "Kontak, label & segmen",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "API v1 + webhook",
          hint: "API key, katalog event, dan signature HMAC",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "Laporan, CSAT & ekspor CSV",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "SLA, jam operasional & auto-routing tim",
          values: allPlans(inputPlans, () => true),
        },
        {
          label: "Polling terpusat & rekap suara",
          values: allPlans(inputPlans, () => true),
        },
      ],
    },
    {
      title: "Kapasitas & batas pemakaian",
      rows: [
        {
          label: "Perangkat WhatsApp",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxDevices)),
        },
        {
          label: "User tim",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxUsers)),
        },
        {
          label: "Pesan keluar / bulan",
          hint: "Dihitung per penerima, bulan kalender WIB",
          values: allPlans(inputPlans, (p) => fmtMessages(p)),
        },
        {
          label: "FAQ / Knowledge Base",
          hint: "Jumlah entri FAQ aktif dan nonaktif; bisa ditambah lewat add-on Extra FAQ",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxFaq)),
        },
        {
          label: "Monthly Active Users (MAU)",
          hint: "Kontak unik yang berinteraksi per bulan",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxMonthlyActiveUsers)),
        },
        {
          label: "Kontak tersimpan",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxContacts)),
        },
        {
          label: "Balasan AI otomatis / bulan",
          hint: "Bisa ditambah lewat add-on Extra AI",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxAiRepliesPerMonth)),
        },
        {
          label: "Kampanye broadcast / bulan",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxCampaignsPerMonth)),
        },
        {
          label: "Penerima per broadcast",
          values: allPlans(inputPlans, (p) => fmtLimit(p.maxBroadcastRecipients)),
        },
        {
          label: "Penyimpanan media",
          values: allPlans(inputPlans, (p) => fmtStorage(p.maxStorageMb)),
        },
        {
          label: "Retensi riwayat",
          hint: "Bisa diperpanjang lewat permintaan retensi",
          values: allPlans(inputPlans, () => "30 hari"),
        },
        {
          label: "Rate limit API",
          values: allPlans(inputPlans, () => "60 req/menit"),
        },
      ],
    },
    {
      title: "Fitur & add-on",
      rows: [
        {
          label: "Random delay (anti-spam)",
          hint: "Jeda acak 3–10 detik antar kirim",
          values: allPlans(inputPlans, (p) => (p.includesDelay ? "Termasuk" : "Add-on")),
        },
        {
          label: "Hapus watermark",
          hint: "Menghapus footnote PintaSend dari pesan keluar",
          values: allPlans(inputPlans, () => "Add-on"),
        },
        {
          label: "AI Chat Assistant",
          hint: "Asisten chat AI yang membalas pelanggan otomatis 24/7",
          values: allPlans(inputPlans, () => "Add-on"),
        },
        {
          label: "Extra AI",
          hint: "+500 balasan AI/bulan",
          values: allPlans(inputPlans, () => "Add-on"),
        },
        {
          label: "Extra FAQ",
          hint: "+50 entri FAQ",
          values: allPlans(inputPlans, () => "Add-on"),
        },
        {
          label: "Extra storage",
          hint: "Tambah kuota media 5 GB atau 10 GB",
          values: allPlans(inputPlans, () => "Add-on"),
        },
      ],
    },
  ];

  return { plans, sections };
}

export type { PublicPlan };
