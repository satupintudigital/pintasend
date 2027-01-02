"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowClockwise,
  CaretLeft,
  CaretRight,
  CheckCircle,
  DownloadSimple,
  FolderOpen,
  HardDrive,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  SpinnerGap,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import {
  buildStructuredFolderPath,
  buildStructuredMediaFilename,
  downloadMediaToUserStorage,
  saveMediaToAccountStorage,
  supportsDirectoryPicker,
  type DirectoryPickerWindow,
  type StructuredMediaMeta,
} from "@/lib/inbox/mediaDownload";

export interface LightboxImageItem {
  id: string;
  url: string;
  saveToStorageUrl?: string | null;
  title?: string | null;
  caption?: string | null;
  createdAt?: string | null;
  mimetype?: string | null;
  mediaType?: string | null;
  channelType?: string | null;
  contactName?: string | null;
  contactIdentifier?: string | null;
}

interface MediaLightboxProps {
  items: LightboxImageItem[];
  activeIndex: number | null;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  directoryHandle: FileSystemDirectoryHandle | null;
  onDirectoryHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
  onMediaArchived?: (id: string, mediaUrl: string) => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

const emptySubscribe = () => () => {};

function isAutoSaveImageItem(item: LightboxImageItem): boolean {
  const mime = (item.mimetype ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.startsWith("image/")) return true;
  const mediaType = (item.mediaType ?? "").toLowerCase();
  return mediaType === "image" || mediaType === "sticker";
}

export function MediaLightbox({
  items,
  activeIndex,
  onChangeIndex,
  onClose,
  directoryHandle,
  onDirectoryHandleChange,
  onMediaArchived,
}: MediaLightboxProps) {
  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < items.length;
  const activeItem = isOpen && activeIndex !== null ? items[activeIndex] : null;
  const attemptedAutoSaveRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !activeItem || !activeItem.saveToStorageUrl) return;
    if (activeItem.url.includes("/api/media/")) return;
    if (!isAutoSaveImageItem(activeItem)) return;
    if (attemptedAutoSaveRef.current.has(activeItem.id)) return;

    attemptedAutoSaveRef.current.add(activeItem.id);
    let cancelled = false;
    void saveMediaToAccountStorage(activeItem.saveToStorageUrl, { auto: true }).then((res) => {
      if (cancelled) return;
      if (res.ok && !res.skipped && res.mediaUrl) {
        onMediaArchived?.(activeItem.id, res.mediaUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeItem, isOpen, onMediaArchived]);

  return (
    <AnimatePresence>
      {isOpen && activeItem && activeIndex !== null && (
        <MediaLightboxSession
          key={`${activeItem.id}:${activeItem.url}`}
          items={items}
          activeItem={activeItem}
          activeIndex={activeIndex}
          onChangeIndex={onChangeIndex}
          onClose={onClose}
          directoryHandle={directoryHandle}
          onDirectoryHandleChange={onDirectoryHandleChange}
          onMediaArchived={onMediaArchived}
        />
      )}
    </AnimatePresence>
  );
}

function MediaLightboxSession({
  items,
  activeItem,
  activeIndex,
  onChangeIndex,
  onClose,
  directoryHandle,
  onDirectoryHandleChange,
  onMediaArchived,
}: {
  items: LightboxImageItem[];
  activeItem: LightboxImageItem;
  activeIndex: number;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  directoryHandle: FileSystemDirectoryHandle | null;
  onDirectoryHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
  onMediaArchived?: (id: string, mediaUrl: string) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savingToAccount, setSavingToAccount] = useState(false);
  const [statusNote, setStatusNote] = useState<{ ok: boolean; text: string } | null>(null);
  const canPickFolder = useSyncExternalStore(
    emptySubscribe,
    () => supportsDirectoryPicker(),
    () => false,
  );

  const handlePrev = useCallback(() => {
    if (items.length <= 1) return;
    onChangeIndex((activeIndex - 1 + items.length) % items.length);
  }, [activeIndex, items.length, onChangeIndex]);

  const handleNext = useCallback(() => {
    if (items.length <= 1) return;
    onChangeIndex((activeIndex + 1) % items.length);
  }, [activeIndex, items.length, onChangeIndex]);

  const zoomBy = useCallback((delta: number) => {
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((z + delta).toFixed(2))));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, []);

  // Keyboard shortcuts while Blackbox is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomBy(0.35);
      } else if (e.key === "-") {
        e.preventDefault();
        zoomBy(-0.35);
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        setRotation((r) => (r + 90) % 360);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, onClose, resetView, zoomBy]);

  const toMeta = useCallback((item: LightboxImageItem): StructuredMediaMeta => {
    return {
      url: item.url,
      saveToStorageUrl: item.saveToStorageUrl,
      channelType: item.channelType,
      contactName: item.contactName,
      contactIdentifier: item.contactIdentifier,
      createdAt: item.createdAt,
      originalName: item.title || item.caption,
      mimetype: item.mimetype,
      mediaType: item.mediaType ?? "image",
    };
  }, []);

  const handleSaveToAccountStorage = useCallback(async () => {
    if (!activeItem.saveToStorageUrl || savingToAccount) return;
    setSavingToAccount(true);
    setStatusNote(null);
    const res = await saveMediaToAccountStorage(activeItem.saveToStorageUrl, { auto: false });
    setSavingToAccount(false);
    if (res.ok && !res.skipped) {
      if (res.mediaUrl) {
        onMediaArchived?.(activeItem.id, res.mediaUrl);
      }
      setStatusNote({
        ok: true,
        text: res.alreadySaved
          ? `Sudah tersimpan di Storage: ${res.displayPath ?? "Storage Akun"}`
          : `Tersimpan ke Storage: ${res.displayPath ?? "Storage Akun"}`,
      });
    } else {
      setStatusNote({
        ok: false,
        text: res.error || "Gagal menyimpan ke Storage",
      });
    }
  }, [activeItem.id, activeItem.saveToStorageUrl, onMediaArchived, savingToAccount]);

  const handleDownload = useCallback(
    async (overrideHandle?: FileSystemDirectoryHandle | null) => {
      if (!activeItem || downloading) return;
      setDownloading(true);
      setStatusNote(null);
      const result = await downloadMediaToUserStorage(toMeta(activeItem), {
        directoryHandle: overrideHandle !== undefined ? overrideHandle : directoryHandle,
      });
      setDownloading(false);
      if (result.ok) {
        const storageSuffix = result.accountStoragePath
          ? ` · Tersimpan di Storage (${result.accountStoragePath})`
          : "";
        setStatusNote({
          ok: true,
          text:
            result.mode === "filesystem"
              ? `Tersimpan rapi: ${result.displayPath}${storageSuffix}`
              : `Diunduh: ${result.filename}${storageSuffix}`,
        });
      } else {
        setStatusNote({
          ok: false,
          text: result.error || "Gagal menyimpan media",
        });
      }
    },
    [activeItem, directoryHandle, downloading, toMeta],
  );

  const handlePickFolderAndSave = useCallback(async () => {
    if (!canPickFolder) return;
    try {
      const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
      if (!picker) return;
      const handle = await picker({
        id: "pintasend-media-root",
        mode: "readwrite",
        startIn: "downloads",
      });
      onDirectoryHandleChange(handle);
      await handleDownload(handle);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatusNote({
        ok: false,
        text: "Izin folder ditolak atau tidak tersedia",
      });
    }
  }, [canPickFolder, handleDownload, onDirectoryHandleChange]);

  const structuredFilename = buildStructuredMediaFilename(toMeta(activeItem));
  const structuredPath = buildStructuredFolderPath(toMeta(activeItem)).displayPath;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Media"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[120] flex flex-col bg-zinc-950/95 text-zinc-100 backdrop-blur-md select-none"
      onClick={onClose}
    >
          {/* Top Blackbox Header Bar */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-zinc-950/80 px-4 py-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-sm font-semibold text-white">
                  {activeItem.contactName || activeItem.title || "Pratinjau Gambar"}
                </span>
                {items.length > 1 && activeIndex !== null && (
                  <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-200">
                    {activeIndex + 1} / {items.length}
                  </span>
                )}
              </div>
              <p
                className="mt-0.5 truncate font-mono text-[11px] text-zinc-400"
                title={directoryHandle ? structuredPath : structuredFilename}
              >
                {directoryHandle ? `Folder: ${structuredPath}` : `Format simpan: ${structuredFilename}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Zoom & Rotate Controls */}
              <div className="flex items-center rounded-full border border-white/15 bg-zinc-900/90 p-0.5">
                <button
                  type="button"
                  onClick={() => zoomBy(-0.35)}
                  disabled={zoom <= MIN_ZOOM}
                  title="Perkecil (-)"
                  aria-label="Perkecil"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35"
                >
                  <MagnifyingGlassMinus size={15} />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  title="Reset tampilan (0)"
                  className="min-w-[52px] px-1.5 font-mono text-xs tabular-nums text-zinc-200 transition-colors hover:text-white"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => zoomBy(0.35)}
                  disabled={zoom >= MAX_ZOOM}
                  title="Perbesar (+)"
                  aria-label="Perbesar"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35"
                >
                  <MagnifyingGlassPlus size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  title="Putar 90° (R)"
                  aria-label="Putar gambar"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition-colors hover:bg-white/10"
                >
                  <ArrowClockwise size={15} />
                </button>
              </div>

              {canPickFolder && (
                <button
                  type="button"
                  onClick={() => void handlePickFolderAndSave()}
                  disabled={downloading}
                  title="Pilih folder induk di perangkat Anda agar media tersimpan ke struktur PintaSend/Channel/Kontak/Bulan"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/30 hover:bg-zinc-800 disabled:opacity-50"
                >
                  <FolderOpen size={15} />
                  <span className="hidden sm:inline">
                    {directoryHandle ? "Ganti Folder" : "Pilih Folder"}
                  </span>
                </button>
              )}

              {activeItem.saveToStorageUrl && (
                <button
                  type="button"
                  onClick={() => void handleSaveToAccountStorage()}
                  disabled={savingToAccount || downloading}
                  title="Arsipkan media ini ke Storage PintaSend (/storage)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-400/50 hover:bg-zinc-800 hover:text-white disabled:opacity-50"
                >
                  {savingToAccount ? (
                    <SpinnerGap size={15} className="animate-spin" />
                  ) : (
                    <HardDrive size={15} />
                  )}
                  <span className="hidden sm:inline">Simpan ke Storage</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={downloading}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                {downloading ? (
                  <SpinnerGap size={15} className="animate-spin" />
                ) : (
                  <DownloadSimple size={15} weight="bold" />
                )}
                <span>{directoryHandle ? "Simpan ke Folder" : "Unduh Rapi"}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                title="Tutup (Esc)"
                aria-label="Tutup pratinjau"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-zinc-900 text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Save Feedback Toast */}
          {statusNote && (
            <div
              className="mx-auto mt-2 flex max-w-2xl items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs shadow-lg"
              style={{
                borderColor: statusNote.ok ? "rgba(16,185,129,0.4)" : "rgba(244,63,94,0.4)",
                backgroundColor: statusNote.ok ? "rgba(6,78,59,0.85)" : "rgba(136,19,55,0.85)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {statusNote.ok ? (
                <CheckCircle size={14} weight="fill" className="shrink-0 text-emerald-300" />
              ) : (
                <WarningCircle size={14} weight="fill" className="shrink-0 text-rose-300" />
              )}
              <span className="truncate font-mono text-[11px] text-white">{statusNote.text}</span>
            </div>
          )}

          {/* Main Blackbox Viewport */}
          <div
            className="relative flex flex-1 items-center justify-center overflow-hidden p-4"
            onWheel={(e) => {
              e.stopPropagation();
              zoomBy(e.deltaY < 0 ? 0.2 : -0.2);
            }}
          >
            {items.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePrev();
                }}
                aria-label="Gambar sebelumnya"
                className="absolute left-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 text-white transition-colors hover:bg-zinc-800"
              >
                <CaretLeft size={20} weight="bold" />
              </button>
            )}

            <div
              className="relative flex max-h-full max-w-full items-center justify-center"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => {
                if (zoom <= 1) return;
                setDragging(true);
                dragStartRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  panX: pan.x,
                  panY: pan.y,
                };
              }}
              onMouseMove={(e) => {
                if (!dragging || !dragStartRef.current) return;
                setPan({
                  x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
                  y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
                });
              }}
              onMouseUp={() => {
                setDragging(false);
                dragStartRef.current = null;
              }}
              onMouseLeave={() => {
                setDragging(false);
                dragStartRef.current = null;
              }}
              onDoubleClick={() => {
                if (zoom > 1) {
                  resetView();
                } else {
                  setZoom(2);
                }
              }}
              style={{
                cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in",
              }}
            >
              {!imgLoaded && !imgError && (
                <div className="flex h-48 w-64 items-center justify-center rounded-2xl border border-white/10 bg-zinc-900/70">
                  <SpinnerGap size={24} className="animate-spin text-emerald-400" />
                </div>
              )}

              {imgError ? (
                <div className="flex max-w-sm flex-col items-center gap-2 rounded-2xl border border-white/10 bg-zinc-900/90 px-6 py-8 text-center">
                  <WarningCircle size={28} className="text-rose-400" />
                  <p className="text-sm font-medium text-white">Gagal memuat gambar</p>
                  <p className="text-xs text-zinc-400">
                    Media mungkin sudah kedaluwarsa di gateway atau tidak dapat diakses.
                  </p>
                </div>
              ) : (
                <motion.img
                  key={activeItem.url}
                  src={activeItem.url}
                  alt={activeItem.caption || activeItem.title || "Pratinjau gambar"}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{
                    opacity: imgLoaded ? 1 : 0,
                    scale: zoom,
                    rotate: rotation,
                    x: pan.x,
                    y: pan.y,
                  }}
                  transition={{ duration: dragging ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                  onLoad={() => setImgLoaded(true)}
                  onError={() => setImgError(true)}
                  onClick={() => {
                    if (zoom === 1) setZoom(1.75);
                  }}
                  draggable={false}
                  className={`max-h-[74vh] max-w-[88vw] rounded-xl object-contain shadow-2xl ${
                    imgLoaded ? "block" : "hidden"
                  }`}
                />
              )}
            </div>

            {items.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleNext();
                }}
                aria-label="Gambar berikutnya"
                className="absolute right-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 text-white transition-colors hover:bg-zinc-800"
              >
                <CaretRight size={20} weight="bold" />
              </button>
            )}
          </div>

          {/* Caption & Filmstrip Footer */}
          {(activeItem.caption || items.length > 1) && (
            <div
              className="border-t border-white/10 bg-zinc-950/85 px-4 py-2.5"
              onClick={(e) => e.stopPropagation()}
            >
              {activeItem.caption && (
                <p className="mx-auto mb-2 max-w-2xl truncate text-center text-xs text-zinc-200">
                  {activeItem.caption}
                </p>
              )}
              {items.length > 1 && (
                <div className="mx-auto flex max-w-3xl items-center justify-center gap-2 overflow-x-auto py-0.5">
                  {items.map((item, idx) => {
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onChangeIndex(idx)}
                        aria-label={`Pilih gambar ${idx + 1}`}
                        className={`h-11 w-11 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                          active
                            ? "scale-105 border-emerald-400 opacity-100"
                            : "border-white/15 opacity-55 hover:opacity-90"
                        }`}
                      >
                        <img
                          src={item.url}
                          alt={item.title || `Thumbnail ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </motion.div>
  );
}
