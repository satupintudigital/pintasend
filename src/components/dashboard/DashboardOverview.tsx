"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  ChatCircleText,
  CreditCard,
  Devices,
  PaperPlaneTilt,
  Plus,
  Robot,
  Users,
  Waveform,
} from "@phosphor-icons/react";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { StatusBadge } from "@/components/ui/Badge";
import { KpiCard } from "@/components/ui/KpiCard";
import { ActivityHeatmap } from "@/components/ui/ActivityHeatmap";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import { formatNumber, formatTimeWib } from "@/lib/format";
import { MessageTrendChart } from "./MessageTrendChart";
import { QuickSendModal } from "./QuickSendModal";
import { DeveloperQuickstart } from "./DeveloperQuickstart";
import type { DashboardOverviewData } from "@/lib/dashboard";

export function DashboardOverview({
  data,
  userName,
  formattedDate,
  greetingText,
}: {
  data: DashboardOverviewData;
  userName: string;
  formattedDate: string;
  greetingText: string;
}) {
  const [quickSendOpen, setQuickSendOpen] = useState(false);
  const { metrics, trend7Days, heatmap28Days, recentMessages, devices } = data;

  const todayDiff = metrics.todayMessages - metrics.yesterdayMessages;
  const sparkline7Days = trend7Days.map((d) => ({
    label: d.date,
    value: d.total,
    secondaryValue: d.incoming,
    secondaryLabel: "Masuk",
  }));
  const heatmapDays = (heatmap28Days ?? trend7Days).map((d) => ({
    isoDate: d.isoDate,
    label: d.date,
    count: d.total,
    incoming: d.incoming,
    outgoing: d.outgoing,
  }));

  return (
    <div className="space-y-8">
      {/* Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Command Center
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl text-fg">
            {greetingText}, {userName.split(" ")[0]}.
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{formattedDate}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <RefreshButton size="sm" />
          <button
            onClick={() => setQuickSendOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink shadow-sm transition-all hover:bg-accent-bright active:scale-[0.98]"
          >
            <PaperPlaneTilt size={16} weight="bold" /> Kirim Pesan Cepat
          </button>
          <Link
            href="/devices"
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Devices size={16} /> Kelola Device
          </Link>
        </div>
      </div>

      {/* 6 Metrics Overview Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Device WhatsApp"
          value={metrics.readyDevices}
          format={formatNumber}
          inlineNote={`/ ${formatNumber(metrics.totalDevices)} ready`}
          icon={<Devices size={16} />}
          iconClassName="border-accent/20 bg-accent/10 text-emerald-700"
          pulseTone={metrics.readyDevices > 0 ? "success" : "warning"}
          pulseActive={metrics.readyDevices > 0}
          footer={
            <span>
              {metrics.readyDevices > 0 ? "Koneksi stabil" : "Tidak ada device ready"}
            </span>
          }
        />

        <KpiCard
          label="Pesan Hari Ini"
          value={metrics.todayMessages}
          format={formatNumber}
          icon={<Waveform size={16} />}
          iconClassName="border-sky-200 bg-sky-50 text-sky-700"
          sparklineData={sparkline7Days}
          sparklineLabel="Total"
          sparklineFormat={formatNumber}
          footer={
            <span className="bk-tabular">
              {todayDiff >= 0 ? `+${formatNumber(todayDiff)}` : formatNumber(todayDiff)} vs kemarin ({formatNumber(metrics.yesterdayMessages)})
            </span>
          }
        />

        <KpiCard
          label="Pesan Bulan Ini"
          value={metrics.monthMessages}
          format={formatNumber}
          inlineNote={
            metrics.maxMessagesPerMonth != null
              ? `/ ${formatNumber(metrics.maxMessagesPerMonth)}`
              : undefined
          }
          icon={<ChatCircleText size={16} />}
          iconClassName="border-indigo-200 bg-indigo-50 text-indigo-700"
          footer={
            metrics.maxMessagesPerMonth != null ? (
              <div className="h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-500 ease-out"
                  style={{
                    width: `${Math.min(100, (metrics.monthMessages / metrics.maxMessagesPerMonth) * 100)}%`,
                  }}
                />
              </div>
            ) : (
              <span>Pemakaian bulan berjalan</span>
            )
          }
        />

        <KpiCard
          label="Paket & Saldo"
          displayValue={<span className="truncate text-xl">{metrics.planName}</span>}
          icon={<CreditCard size={16} />}
          iconClassName="border-emerald-200 bg-emerald-50 text-emerald-700"
          footer={
            <span className="bk-tabular font-mono text-emerald-700">
              {formatNumber(metrics.balance)} kredit
            </span>
          }
        />

        <KpiCard
          label="Total Kontak"
          value={metrics.totalContacts}
          format={formatNumber}
          icon={<Users size={16} />}
          iconClassName="border-amber-200 bg-amber-50 text-amber-800"
          footer={
            <Link href="/kontak" className="hover:text-fg">
              Kelola buku kontak →
            </Link>
          }
        />

        <KpiCard
          label="Otomasi & Bot"
          value={metrics.activeBotRules}
          format={formatNumber}
          inlineNote="bot rules"
          icon={<Robot size={16} />}
          iconClassName="border-purple-200 bg-purple-50 text-purple-700"
          pulseTone={metrics.runningCampaigns > 0 ? "info" : "neutral"}
          pulseActive={metrics.runningCampaigns > 0}
          footer={
            <span>
              {metrics.runningCampaigns > 0
                ? `${formatNumber(metrics.runningCampaigns)} campaign aktif`
                : "Tidak ada blast berjalan"}
            </span>
          }
        />
      </div>

      {/* Middle Section: 7-Day Trend Chart & Developer Quickstart */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <MessageTrendChart data={trend7Days} />
        </div>
        <div className="lg:col-span-1">
          <DeveloperQuickstart />
        </div>
      </div>

      {/* 28-Day Activity Heatmap */}
      <ActivityHeatmap
        data={heatmapDays}
        title="Heatmap Aktivitas Pesan (28 Hari)"
        unitLabel="pesan"
      />

      {/* Bottom Section: Device Health List & Recent Activity Feed */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Live Device Health Widget */}
        <div className="rounded-2xl border border-line bg-surface p-5 md:p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-fg">Status Perangkat</h2>
              <p className="text-xs text-fg-muted">Koneksi WhatsApp session aktif.</p>
            </div>
            <Link
              href="/devices"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright hover:underline"
            >
              Lihat semua <ArrowRight size={14} />
            </Link>
          </div>

          {devices.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-line p-8 text-center">
              <p className="text-sm font-medium text-fg">Belum ada perangkat tertaut</p>
              <p className="mt-1 text-xs text-fg-muted">
                Tambahkan perangkat untuk mulai mengirim dan menerima pesan.
              </p>
              <Link
                href="/devices"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink"
              >
                <Plus size={14} weight="bold" /> Tambah Device
              </Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-line-soft">
              {devices.map((d) => (
                <div key={d.id} className="flex items-center justify-between py-3.5">
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                        d.status === "ready"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : d.status === "qr_ready"
                          ? "border border-amber-300 bg-amber-50 text-amber-800"
                          : "bg-red-500/10 text-red-400"
                      }`}
                    >
                      <Devices size={16} />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-fg">{d.label}</p>
                      <p className="font-mono text-xs text-fg-faint">
                        {d.phone ? `+${d.phone}` : "Nomor belum tertaut"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusPulseDot
                      tone={
                        d.status === "ready"
                          ? "success"
                          : d.status === "qr_ready"
                            ? "warning"
                            : "danger"
                      }
                      size="sm"
                      active={d.status === "ready" || d.status === "qr_ready"}
                    />
                    <StatusBadge domain="device" value={d.status} />
                    <Link
                      href="/devices"
                      className="rounded-lg p-1.5 text-fg-faint hover:bg-surface-2 hover:text-fg"
                      title="Kelola"
                    >
                      <ArrowUpRight size={15} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Message Activity Feed */}
        <div className="rounded-2xl border border-line bg-surface p-5 md:p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-fg">Aktivitas Terkini</h2>
              <p className="text-xs text-fg-muted">Log pesan terbaru masuk & keluar.</p>
            </div>
            <Link
              href="/pesan"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright hover:underline"
            >
              Riwayat lengkap <ArrowRight size={14} />
            </Link>
          </div>

          {recentMessages.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-line p-8 text-center">
              <p className="text-sm font-medium text-fg">Belum ada aktivitas pesan</p>
              <p className="mt-1 text-xs text-fg-muted">
                Pesan yang dikirim atau diterima akan muncul di sini secara real-time.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {recentMessages.map((m) => {
                const rawId = m.chatId.replace(/@(c\.us|lid|g\.us)$/i, "");
                const isGroup = /@g\.us$/i.test(m.chatId);
                const isPhone = /^\d{8,15}$/.test(rawId) && !/@lid$/i.test(m.chatId);
                const fallbackContact = isPhone ? `+${rawId}` : isGroup ? `Grup ${rawId.slice(0, 12)}` : `ID ${rawId}`;
                const contact = m.contactName?.trim() || fallbackContact;
                const isOut = m.direction === "outgoing";
                const channelLabel: Record<string, string> = {
                  livechat: "Web Chat",
                  whatsapp_baileys: "WhatsApp",
                  whatsapp_cloud: "WhatsApp Cloud",
                  instagram: "Instagram",
                  facebook: "Facebook",
                  telegram: "Telegram",
                  email: "Email",
                  custom_webhook: "Webhook",
                };
                const source = m.sourceName || (m.channelType ? channelLabel[m.channelType] ?? m.channelType : "-");
                const sender = isOut
                  ? m.senderName || (m.senderType === "bot" ? "Asisten AI" : m.senderType === "agent" ? "Agen" : null)
                  : null;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border border-line-soft px-3 py-2.5 transition-colors hover:bg-surface-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <StatusBadge
                          domain="messageDirection"
                          value={m.direction}
                          className="shrink-0 px-2 py-0 text-[10px]"
                        />
                        <p className="truncate text-xs font-semibold text-fg">{contact}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[10px] text-fg-faint">
                        <StatusBadge
                          domain="messageStatus"
                          value={m.status}
                          label={m.status === "received" ? "Masuk" : undefined}
                          className="px-2 py-0 text-[10px]"
                        />
                        <span className="font-mono">{formatTimeWib(m.triggeredAt)}</span>
                      </div>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-fg-faint">
                      <span className="rounded bg-surface-2 px-1.5 py-0.5">{source}</span>
                      {sender ? <span>dari {sender}</span> : null}
                    </p>
                    <p className="mt-1.5 line-clamp-2 break-words text-xs leading-relaxed text-fg-muted">
                      {m.body || "[Media / Kosong]"}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Quick Send Modal */}
      <QuickSendModal
        devices={devices}
        isOpen={quickSendOpen}
        onClose={() => setQuickSendOpen(false)}
      />
    </div>
  );
}
