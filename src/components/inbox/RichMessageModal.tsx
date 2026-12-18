"use client";

import { useEffect, useState } from "react";
import { ChartBar, MapPin, SpinnerGap, UserPlus, X } from "@phosphor-icons/react";
import { motion } from "motion/react";

type RichTab = "poll" | "location" | "contact";

interface PollTemplateOption {
  id: string;
  title: string;
  question: string;
  options: string[];
}

interface RichMessageModalProps {
  open: boolean;
  conversationId: string;
  onClose: () => void;
  onSent: () => void;
}

export function RichMessageModal({
  open,
  conversationId,
  onClose,
  onSent,
}: RichMessageModalProps) {
  const [tab, setTab] = useState<RichTab>("poll");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // Poll state
  const [pollTemplates, setPollTemplates] = useState<PollTemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [pollName, setPollName] = useState("");
  const [pollOptionsText, setPollOptionsText] = useState("Info Harga\nCoba Demo\nHubungi Operator");

  useEffect(() => {
    if (!open) return;
    fetch("/api/polls?active=1")
      .then((r) => r.json())
      .then((json: { ok?: boolean; data?: PollTemplateOption[] }) => {
        if (json?.ok && Array.isArray(json.data)) {
          setPollTemplates(json.data);
        }
      })
      .catch(() => {});
  }, [open]);

  // Location state
  const [lat, setLat] = useState("-6.175392");
  const [lng, setLng] = useState("106.827153");
  const [locDesc, setLocDesc] = useState("");
  const [locAddr, setLocAddr] = useState("");

  // Contact state
  const [contactName, setContactName] = useState("");
  const [contactNumber, setContactNumber] = useState("");

  if (!open) return null;

  async function submitRich(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      let payload: Record<string, unknown>;
      if (tab === "poll") {
        if (selectedTemplateId) {
          payload = { kind: "poll", pollTemplateId: selectedTemplateId };
        } else {
          const options = pollOptionsText
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
          payload = { kind: "poll", name: pollName.trim(), options };
        }
      } else if (tab === "location") {
        payload = {
          kind: "location",
          latitude: Number(lat),
          longitude: Number(lng),
          description: locDesc.trim(),
          address: locAddr.trim(),
        };
      } else {
        payload = {
          kind: "contact",
          contactName: contactName.trim(),
          contactNumber: contactNumber.trim(),
        };
      }
      const res = await fetch(`/api/inbox/conversations/${conversationId}/messages/rich`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim pesan");
      onSent();
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal mengirim pesan");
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
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-fg">
            Kirim Pesan Interaktif WhatsApp
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-ink-2 p-1">
          <button
            type="button"
            onClick={() => setTab("poll")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === "poll" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
            }`}
          >
            <ChartBar size={13} /> Poll
          </button>
          <button
            type="button"
            onClick={() => setTab("location")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === "location" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
            }`}
          >
            <MapPin size={13} /> Lokasi
          </button>
          <button
            type="button"
            onClick={() => setTab("contact")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
              tab === "contact" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted hover:text-fg"
            }`}
          >
            <UserPlus size={13} /> Kontak
          </button>
        </div>

        {err && (
          <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {err}
          </p>
        )}

        <form onSubmit={(e) => void submitRich(e)} className="space-y-3">
          {tab === "poll" && (
            <>
              {pollTemplates.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    Pilih dari Template Polling (Terpusat)
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTemplateId(val);
                      const found = pollTemplates.find((t) => t.id === val);
                      if (found) {
                        setPollName(found.question);
                        setPollOptionsText(found.options.join("\n"));
                      }
                    }}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                  >
                    <option value="">-- Tulis Poll Manual --</option>
                    {pollTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.options.length} opsi)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Pertanyaan Poll
                </label>
                <input
                  type="text"
                  required={!selectedTemplateId}
                  disabled={Boolean(selectedTemplateId)}
                  value={pollName}
                  onChange={(e) => setPollName(e.target.value)}
                  placeholder="Pilih layanan yang Anda butuhkan:"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-70"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Opsi Pilihan (1 baris per opsi, 2–12 opsi)
                </label>
                <textarea
                  rows={4}
                  required={!selectedTemplateId}
                  disabled={Boolean(selectedTemplateId)}
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-70"
                />
              </div>
            </>
          )}

          {tab === "location" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
              <input
                type="text"
                value={locDesc}
                onChange={(e) => setLocDesc(e.target.value)}
                placeholder="Nama tempat (opsional)"
                className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
              />
              <input
                type="text"
                value={locAddr}
                onChange={(e) => setLocAddr(e.target.value)}
                placeholder="Alamat lengkap (opsional)"
                className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
              />
            </>
          )}

          {tab === "contact" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">Nama Kontak</label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="CS PintaSend"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Nomor WhatsApp (format 628...)
                </label>
                <input
                  type="text"
                  required
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder="6281234567890"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                />
              </div>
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
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
            >
              {busy && <SpinnerGap size={13} className="animate-spin" />}
              Kirim Sekarang
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
