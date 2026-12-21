"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CaretRight,
  Image as ImageIcon,
  SpinnerGap,
  Trash,
  VideoCamera,
  X,
} from "@phosphor-icons/react";
import { motion } from "motion/react";

export interface StatusDeviceOption {
  id: string;
  label: string;
}

export interface StatusComposerModalProps {
  open: boolean;
  onClose: () => void;
  deviceId?: string;
  deviceLabel?: string;
  devices?: StatusDeviceOption[];
}

type StatusTab = "text" | "image" | "video" | "history";

interface StatusUpload {
  url: string;
  filename: string;
  mimetype: string;
  size: number;
}

interface StatusHistoryItem {
  id: string;
  type: string;
  preview: string;
  timeLabel: string;
}

const BG_COLORS = ["#1f2937", "#0e7490", "#166534", "#9d174d", "#7c2d12", "#4c1d95"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function toHistoryItem(raw: unknown): StatusHistoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : typeof r.statusId === "string" ? r.statusId : "";
  if (!id) return null;
  const type = typeof r.type === "string" ? r.type : "text";
  const text =
    typeof r.text === "string" && r.text.trim()
      ? r.text.trim()
      : typeof r.caption === "string" && r.caption.trim()
        ? r.caption.trim()
        : typeof r.body === "string"
          ? r.body.trim()
          : `(${type})`;
  const tsRaw = r.timestamp ?? r.createdAt ?? r.time;
  let timeLabel = "";
  if (typeof tsRaw === "number") {
    const ms = tsRaw < 1e12 ? tsRaw * 1000 : tsRaw;
    timeLabel = new Date(ms).toLocaleString("id-ID");
  } else if (typeof tsRaw === "string" && tsRaw) {
    const d = new Date(tsRaw);
    if (!Number.isNaN(d.getTime())) timeLabel = d.toLocaleString("id-ID");
  }
  return { id, type, preview: text.slice(0, 120), timeLabel };
}

export function StatusComposerModal({
  open,
  onClose,
  deviceId,
  deviceLabel,
  devices = [],
}: StatusComposerModalProps) {
  const [tab, setTab] = useState<StatusTab>("text");
  const [selectedDeviceId, setSelectedDeviceId] = useState(deviceId ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");

  // Konten
  const [text, setText] = useState("");
  const [bgColor, setBgColor] = useState(BG_COLORS[0]);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [media, setMedia] = useState<StatusUpload | null>(null);

  // Riwayat
  const [history, setHistory] = useState<StatusHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeDeviceId = deviceId ?? selectedDeviceId;
  const locked = Boolean(deviceId);

  const loadHistory = useCallback(async (devId: string) => {
    if (!devId) return;
    setLoadingHistory(true);
    setErr("");
    try {
      const res = await fetch(`/api/devices/${devId}/status-story`);
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: unknown; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal memuat riwayat status");
      const list = Array.isArray(json.data) ? json.data : [];
      setHistory(list.map(toHistoryItem).filter((x): x is StatusHistoryItem => x !== null));
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal memuat riwayat status");
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (!open || tab !== "history" || !activeDeviceId) return;
    const t = setTimeout(() => {
      void loadHistory(activeDeviceId);
    }, 0);
    return () => clearTimeout(t);
  }, [open, tab, activeDeviceId, loadHistory]);

  if (!open) return null;

  function switchTab(next: StatusTab) {
    setTab(next);
    setErr("");
    setNotice("");
    setConfirmId(null);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>, expected: "image" | "video") {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErr("");
    setNotice("");
    if (file.size > MAX_FILE_BYTES) {
      setErr("Ukuran file maksimal 10 MB");
      return;
    }
    if (!file.type.startsWith(`${expected}/`)) {
      setErr(expected === "image" ? "File harus berupa gambar" : "File harus berupa video");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: StatusUpload & { type?: string };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah file");
      if (json.data.type && json.data.type !== expected) {
        throw new Error(expected === "image" ? "File harus berupa gambar" : "File harus berupa video");
      }
      setMedia(json.data);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengunggah file");
    } finally {
      setUploading(false);
    }
  }

  async function submitStatus(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uploading) return;
    if (!activeDeviceId) {
      setErr("Pilih device terlebih dahulu.");
      return;
    }
    let payload: Record<string, unknown>;
    if (tab === "text") {
      if (!text.trim()) {
        setErr("Teks status wajib diisi");
        return;
      }
      payload = { type: "text", text: text.trim(), backgroundColor: bgColor };
    } else {
      if (!media) {
        setErr(tab === "image" ? "Unggah gambar terlebih dahulu" : "Unggah video terlebih dahulu");
        return;
      }
      payload = {
        type: tab,
        url: media.url,
        ...(caption.trim() ? { caption: caption.trim() } : {}),
      };
    }
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      const res = await fetch(`/api/devices/${activeDeviceId}/status-story`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim status");
      setNotice("Status terkirim.");
      setText("");
      setCaption("");
      setMedia(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengirim status");
    } finally {
      setBusy(false);
    }
  }

  async function deleteStatus(statusId: string) {
    if (!activeDeviceId || deletingId) return;
    setDeletingId(statusId);
    setErr("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/devices/${activeDeviceId}/status-story/${encodeURIComponent(statusId)}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menghapus status");
      setHistory((prev) => prev.filter((h) => h.id !== statusId));
      setConfirmId(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal menghapus status");
    } finally {
      setDeletingId(null);
    }
  }

  const tabBtn = (value: StatusTab, label: string) => (
    <button
      type="button"
      onClick={() => switchTab(value)}
      className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
        tab === value ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
      }`}
    >
      {label}
    </button>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-fg">Status WhatsApp</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mb-4">
          {locked ? (
            <p className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted">
              Device: <span className="font-semibold text-fg">{deviceLabel ?? activeDeviceId}</span>
            </p>
          ) : (
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
            >
              <option value="">-- Pilih device --</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          )}
          {!locked && devices.length === 0 && (
            <p className="mt-2 text-xs text-amber-500">Belum ada device siap.</p>
          )}
        </div>

        <div className="mb-4 grid grid-cols-4 gap-1.5 rounded-xl border border-line bg-ink-2 p-1">
          {tabBtn("text", "Teks")}
          {tabBtn("image", "Gambar")}
          {tabBtn("video", "Video")}
          {tabBtn("history", "Riwayat")}
        </div>

        {err && (
          <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {err}
          </p>
        )}
        {notice && !err && (
          <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {notice}
          </p>
        )}

        {tab === "history" ? (
          <div className="space-y-2">
            {loadingHistory ? (
              <p className="flex items-center gap-2 py-4 text-xs text-fg-muted">
                <SpinnerGap size={14} className="animate-spin" /> Memuat riwayat…
              </p>
            ) : history.length === 0 ? (
              <p className="py-4 text-center text-xs text-fg-faint">Belum ada status.</p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {history.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 rounded-xl border border-line bg-ink-2 p-2.5"
                  >
                    <span className="mt-0.5 text-fg-muted">
                      {item.type === "image" ? (
                        <ImageIcon size={15} />
                      ) : item.type === "video" ? (
                        <VideoCamera size={15} />
                      ) : (
                        <CaretRight size={15} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-fg">{item.preview}</p>
                      <p className="font-mono text-[10px] text-fg-faint">
                        {item.type}
                        {item.timeLabel ? ` · ${item.timeLabel}` : ""}
                      </p>
                    </div>
                    {confirmId === item.id ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void deleteStatus(item.id)}
                          className="rounded-lg bg-rose-500 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-50"
                        >
                          {deletingId === item.id ? "…" : "Yakin hapus?"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmId(null)}
                          className="rounded-lg border border-line px-2 py-1 text-[10px] text-fg-muted"
                        >
                          Batal
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        title="Hapus status"
                        aria-label="Hapus status"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface hover:text-rose-500"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void submitStatus(e)} className="space-y-3">
            {tab === "text" && (
              <>
                <textarea
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Tulis status…"
                  className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <div>
                  <p className="mb-1.5 text-xs font-medium text-fg-muted">Warna latar</p>
                  <div className="flex flex-wrap gap-2">
                    {BG_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setBgColor(c)}
                        aria-label={`Warna ${c}`}
                        className={`h-7 w-7 rounded-full border-2 ${
                          bgColor === c ? "border-accent" : "border-transparent"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === "image" && (
              <>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleUpload(e, "image")}
                  disabled={uploading}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg"
                />
                {media && (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2">
                    <img
                      src={media.url}
                      alt={media.filename}
                      className="h-10 w-10 rounded-lg object-cover"
                    />
                    <p className="min-w-0 flex-1 truncate text-xs text-fg">{media.filename}</p>
                    <button
                      type="button"
                      onClick={() => setMedia(null)}
                      aria-label="Hapus gambar"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Caption (opsional)"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </>
            )}

            {tab === "video" && (
              <>
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => void handleUpload(e, "video")}
                  disabled={uploading}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg"
                />
                {media && (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface text-fg-muted">
                      <VideoCamera size={18} />
                    </span>
                    <p className="min-w-0 flex-1 truncate text-xs text-fg">{media.filename}</p>
                    <button
                      type="button"
                      onClick={() => setMedia(null)}
                      aria-label="Hapus video"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Caption (opsional)"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-line px-4 py-2 text-xs font-semibold text-fg-muted hover:text-fg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy || uploading || !activeDeviceId}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                {(busy || uploading) && <SpinnerGap size={13} className="animate-spin" />}
                Kirim Status
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </motion.div>
  );
}
