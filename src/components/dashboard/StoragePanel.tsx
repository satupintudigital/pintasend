"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowClockwise,
  DownloadSimple,
  HardDrive,
  MagnifyingGlassPlus,
  SpinnerGap,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { MediaLightbox, type LightboxImageItem } from "@/components/inbox/MediaLightbox";
import { downloadMediaToUserStorage } from "@/lib/inbox/mediaDownload";

interface StorageQuota {
  planMb: number;
  addonMb: number;
  limitMb: number;
  usedBytes: number;
  usedMb: number;
  remainingBytes: number;
  percent: number;
}

interface MediaAssetItem {
  id: string;
  r2Key: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  conversationId: string | null;
  source: string;
  createdAt: string;
}

type SortMode = "largest" | "newest" | "oldest";

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 ** 3)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 ** 2)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function fmtMb(mb: number): string {
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(mb)} MB`;
}

export function StoragePanel() {
  const [quota, setQuota] = useState<StorageQuota | null>(null);
  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [autoCleanup, setAutoCleanup] = useState(false);
  const [sort, setSort] = useState<SortMode>("newest");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const load = useCallback(async (sortMode: SortMode, silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/storage?sort=${sortMode}`);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { quota: StorageQuota; assets: MediaAssetItem[]; autoCleanup: boolean };
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal memuat storage");
      setQuota(json.data.quota);
      setAssets(json.data.assets);
      setAutoCleanup(json.data.autoCleanup);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat storage");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(sort), 0);
    return () => clearTimeout(t);
  }, [load, sort]);

  async function deleteAsset(asset: MediaAssetItem) {
    if (!window.confirm(`Hapus file "${asset.filename}" (${fmtBytes(asset.sizeBytes)})?`)) return;
    setBusyId(asset.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/storage/${encodeURIComponent(asset.id)}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Gagal menghapus file");
      setNotice(`File "${asset.filename}" dihapus.`);
      await load(sort, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus file");
    } finally {
      setBusyId(null);
    }
  }

  async function runCleanup() {
    if (
      !window.confirm(
        "Hapus semua media yang lebih lama dari 90 hari? File di R2 dan pencatatannya akan dihapus permanen.",
      )
    ) {
      return;
    }
    setCleaning(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cleanup", olderThanDays: 90 }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { deletedCount: number; freedBytes: number };
      };
      if (!res.ok) throw new Error(json.error ?? "Gagal membersihkan media");
      const d = json.data ?? { deletedCount: 0, freedBytes: 0 };
      setNotice(
        d.deletedCount > 0
          ? `Bersih: ${d.deletedCount} file dihapus (${fmtBytes(d.freedBytes)} dibebaskan).`
          : "Tidak ada media lebih dari 90 hari.",
      );
      await load(sort, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membersihkan media");
    } finally {
      setCleaning(false);
    }
  }

  async function toggleAutoCleanup(next: boolean) {
    setSavingSetting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/storage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoCleanup: next }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Gagal menyimpan pengaturan");
      setAutoCleanup(next);
      setNotice(next ? "Auto-cleanup media > 90 hari diaktifkan." : "Auto-cleanup dimatikan.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan pengaturan");
    } finally {
      setSavingSetting(false);
    }
  }

  const pct = quota?.percent ?? 0;
  const barColor =
    pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : "bg-accent";

  return (
    <div className="space-y-6">
      {error && (
        <p className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <WarningCircle size={14} /> {error}
        </p>
      )}
      {notice && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {notice}
        </p>
      )}

      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/20 bg-accent/5 text-accent-bright">
              <HardDrive size={20} />
            </span>
            <div>
              <p className="text-sm font-semibold text-fg">Pemakaian Storage Media (R2)</p>
              <p className="text-xs text-fg-muted">
                {quota
                  ? `${fmtMb(quota.usedMb)} / ${fmtMb(quota.limitMb)} (${quota.percent.toFixed(1)}%)`
                  : loading
                    ? "Memuat..."
                    : "—"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load(sort)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-accent disabled:opacity-50"
            >
              {loading ? <SpinnerGap size={13} className="animate-spin" /> : <ArrowClockwise size={13} />}
              Muat ulang
            </button>
            <button
              type="button"
              onClick={() => void runCleanup()}
              disabled={cleaning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-accent disabled:opacity-50"
            >
              {cleaning ? <SpinnerGap size={13} className="animate-spin" /> : <Trash size={13} />}
              Bersihkan media &gt; 90 hari
            </button>
          </div>
        </div>

        {quota && (
          <>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 2 : 0))}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
              <span>
                Paket: {fmtMb(quota.planMb)}
                {quota.addonMb > 0 ? ` + Add-on: ${fmtMb(quota.addonMb)}` : ""} · Total kuota {fmtMb(quota.limitMb)}
              </span>
              <span>Sisa {fmtBytes(quota.remainingBytes)}</span>
            </div>
            {pct >= 90 && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                Kuota hampir penuh. Hapus file lama atau tambah add-on Extra Storage 5 GB / 10 GB di menu Langganan.
              </p>
            )}
          </>
        )}

        <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
          <input
            type="checkbox"
            checked={autoCleanup}
            disabled={savingSetting}
            onChange={(e) => void toggleAutoCleanup(e.target.checked)}
            className="h-4 w-4 rounded border-line accent-accent"
          />
          Auto-Cleanup Media &gt; 90 hari (otomatis dijalankan maksimal 1x per hari saat halaman dibuka)
        </label>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-fg">File Media Tenant</p>
            <p className="mt-0.5 text-xs text-fg-muted">
              {assets.length} file tercatat · daftar maksimal 500 terbaru
            </p>
          </div>
          <select
            aria-label="Urutkan file"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            className="rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-medium text-fg focus:border-accent focus:outline-none"
          >
            <option value="newest">Terbaru</option>
            <option value="oldest">Terlama</option>
            <option value="largest">Terbesar</option>
          </select>
        </div>

        {loading && assets.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
            <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat file...
          </div>
        ) : assets.length === 0 ? (
          <p className="px-5 py-12 text-center text-xs text-fg-muted">
            Belum ada file media yang tercatat untuk tenant ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                <tr>
                  <th className="px-4 py-2.5">Nama File</th>
                  <th className="px-4 py-2.5">Tipe</th>
                  <th className="px-4 py-2.5 text-right">Ukuran</th>
                  <th className="px-4 py-2.5">Sumber</th>
                  <th className="px-4 py-2.5">Dibuat</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {assets.map((a) => (
                  <tr key={a.id} className="hover:bg-surface-2/50">
                    <td className="max-w-[260px] px-4 py-2.5" title={a.r2Key}>
                      <div className="truncate font-medium text-fg">{a.filename}</div>
                      <div className="truncate font-mono text-[10px] text-fg-faint">
                        {a.r2Key.includes("/") ? a.r2Key.split("/").slice(1, -1).join("/") || "inbox" : "inbox"}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-fg-muted">{a.mimeType}</td>
                    <td className="bk-tabular px-4 py-2.5 text-right font-mono text-fg-muted">
                      {fmtBytes(a.sizeBytes)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-fg-faint">{a.source}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-fg-muted">
                      {a.createdAt ? new Date(a.createdAt).toLocaleString("id-ID") : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {a.mimeType.startsWith("image/") && (
                          <button
                            type="button"
                            onClick={() => {
                              const imgList = assets.filter((x) => x.mimeType.startsWith("image/"));
                              const idx = imgList.findIndex((x) => x.id === a.id);
                              if (idx >= 0) setLightboxIndex(idx);
                            }}
                            title="Pratinjau Blackbox"
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
                          >
                            <MagnifyingGlassPlus size={12} />
                            Lihat
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              setDownloadingId(a.id);
                              const res = await downloadMediaToUserStorage(
                                {
                                  url: `/api/media/${a.r2Key}`,
                                  originalName: a.filename,
                                  mimetype: a.mimeType,
                                  createdAt: a.createdAt,
                                  channelType: a.r2Key.includes("/Livechat/")
                                    ? "livechat_web"
                                    : a.r2Key.includes("/WhatsApp/")
                                      ? "whatsapp_baileys"
                                      : "inbox",
                                },
                                { directoryHandle: dirHandle },
                              );
                              setDownloadingId(null);
                              if (res.ok) {
                                setNotice(`Diunduh: ${res.displayPath}`);
                              } else {
                                setError(res.error || "Gagal mengunduh file");
                              }
                            })();
                          }}
                          disabled={downloadingId === a.id}
                          title="Unduh file"
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
                        >
                          {downloadingId === a.id ? (
                            <SpinnerGap size={11} className="animate-spin" />
                          ) : (
                            <DownloadSimple size={11} />
                          )}
                          Unduh
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteAsset(a)}
                          disabled={busyId === a.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
                        >
                          {busyId === a.id ? (
                            <SpinnerGap size={11} className="animate-spin" />
                          ) : (
                            <Trash size={11} />
                          )}
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <MediaLightbox
        items={assets
          .filter((x) => x.mimeType.startsWith("image/"))
          .map(
            (x): LightboxImageItem => ({
              id: x.id,
              url: `/api/media/${x.r2Key}`,
              title: x.filename,
              caption: x.filename,
              createdAt: x.createdAt,
              mimetype: x.mimeType,
              mediaType: "image",
              channelType: x.r2Key.includes("/Livechat/")
                ? "livechat_web"
                : x.r2Key.includes("/WhatsApp/")
                  ? "whatsapp_baileys"
                  : "inbox",
            }),
          )}
        activeIndex={lightboxIndex}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => setLightboxIndex(null)}
        directoryHandle={dirHandle}
        onDirectoryHandleChange={setDirHandle}
      />
    </div>
  );
}
