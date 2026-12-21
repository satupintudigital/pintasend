"use client";

import { useState } from "react";
import { FileText, SpinnerGap, X } from "@phosphor-icons/react";
import { motion } from "motion/react";

interface SendTranscriptModalProps {
  conversationId: string;
  defaultNumber?: string | null;
  onClose: () => void;
  onSent: () => void;
}

function digitsOnly(value: string): string {
  return value.replace(/@.*/, "").replace(/\D/g, "");
}

export function SendTranscriptModal({
  conversationId,
  defaultNumber,
  onClose,
  onSent,
}: SendTranscriptModalProps) {
  const [number, setNumber] = useState(() => digitsOnly(defaultNumber ?? ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/messages/transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: number.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim transkrip");
      onSent();
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengirim transkrip");
    } finally {
      setBusy(false);
    }
  }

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
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-fg">Kirim Transkrip ke WhatsApp</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-xs leading-relaxed text-fg-muted">
            Salinan percakapan dikirim sebagai pesan WhatsApp ke nomor tujuan. Catatan internal tidak ikut
            terkirim.
          </p>
          <div>
            <label htmlFor="transcript-number" className="mb-1 block text-xs font-semibold text-fg-muted">
              Nomor WhatsApp tujuan
            </label>
            <input
              id="transcript-number"
              type="tel"
              required
              placeholder="6281234567890"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              disabled={busy}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg outline-none focus:border-accent"
            />
          </div>
          {err && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {err}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-xs font-semibold text-fg-muted hover:bg-surface-2 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy || !number.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {busy ? <SpinnerGap size={14} className="animate-spin" /> : <FileText size={14} />}
              {busy ? "Mengirim..." : "Kirim Transkrip"}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
