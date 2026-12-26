"use client";

import type { ReactNode } from "react";
import { Checks, LockKey, SealCheck } from "@phosphor-icons/react";

export interface WaLivePreviewProps {
  /** Nama pengirim / device atau label template di header chat */
  title?: string;
  /** Subtitle singkat di bawah nama (mis. "Akun Bisnis · Online" atau "Grup WhatsApp") */
  subtitle?: string;
  /** Teks pesan hasil render (mendukung baris baru & *bold* sederhana) */
  messageText: string;
  /** Daftar nomor yang akan di-@mention (opsional) */
  mentions?: string[];
  /** Tampilkan footnote watermark opsional */
  showFootnote?: boolean;
  /** Waktu di bubble */
  time?: string;
  /** Caption di bawah preview */
  caption?: string;
}

function renderFormattedLine(line: string, lineIdx: number): ReactNode {
  const parts = line.split(/(\*[^*\n]+\*)/g);
  return (
    <span key={lineIdx}>
      {parts.map((part, idx) => {
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <strong key={idx} className="font-semibold text-[#111b21]">
              {part.slice(1, -1)}
            </strong>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
}

export function WaLivePreview({
  title = "PintaSend Bisnis",
  subtitle = "Akun Bisnis · Pratinjau Real-time",
  messageText,
  mentions = [],
  showFootnote = false,
  time = "10:12",
  caption,
}: WaLivePreviewProps) {
  const normalizedText = messageText.trim() || "Ketik isi template pesan untuk melihat pratinjau...";
  const lines = normalizedText.split("\n");
  const initial = (title.trim().charAt(0) || "P").toUpperCase();

  return (
    <figure className="w-full">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_18px_48px_-24px_rgba(15,23,42,0.22)]">
        {/* Header chat ala WhatsApp */}
        <div className="flex items-center gap-3 border-b border-black/5 bg-[#075e54] px-4 py-3 text-white">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-semibold text-white">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-semibold leading-tight tracking-normal text-white">
                {title}
              </p>
              <SealCheck
                size={14}
                weight="fill"
                className="shrink-0 text-[#53bdeb]"
                aria-label="Terverifikasi"
              />
            </div>
            <p className="truncate text-[11px] leading-tight text-white/85">{subtitle}</p>
          </div>
        </div>

        {/* Kanvas percakapan */}
        <div
          className="space-y-2.5 bg-[#efeae2] px-3.5 py-4"
          style={{
            backgroundImage: "radial-gradient(rgba(17, 27, 33, 0.04) 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        >
          <div className="flex justify-center pb-1">
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#fff8dc] px-2.5 py-1 text-[10.5px] font-medium text-[#54656f] shadow-[0_1px_1px_rgba(17,27,33,0.06)]">
              <LockKey size={11} weight="fill" className="shrink-0" />
              Pratinjau pesan WhatsApp
            </span>
          </div>

          <div className="flex justify-end">
            <div className="relative max-w-[92%] rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[12.5px] leading-[1.48] text-[#111b21] shadow-[0_1px_1.5px_rgba(17,27,33,0.1)]">
              <div className="space-y-0.5 break-words">
                {lines.map((line, i) => (
                  <p key={i} className={line === "" ? "h-2" : undefined}>
                    {renderFormattedLine(line, i)}
                  </p>
                ))}
                {mentions.length > 0 && (
                  <p className="pt-1 text-[11.5px] font-medium text-[#0369a1]">
                    {mentions.map((m) => `@${m}`).join(" ")}
                  </p>
                )}
                {showFootnote && (
                  <p className="pt-1 text-[10.5px] leading-snug text-[#475569]">
                    via PintaSend
                    <br />
                    <span className="text-[#0369a1]">https://pintasend.satupintudigital.co.id</span>
                  </p>
                )}
              </div>
              <div className="mt-1 flex items-center justify-end gap-1 text-[10px] leading-none text-[#54656f] bk-tabular">
                <span>{time}</span>
                <Checks
                  size={13}
                  weight="bold"
                  className="text-[#027eb5]"
                  aria-label="Dibaca"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {caption && <figcaption className="mt-2 text-xs text-fg-faint">{caption}</figcaption>}
    </figure>
  );
}
