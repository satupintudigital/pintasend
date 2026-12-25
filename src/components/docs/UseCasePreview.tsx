import type { ReactNode } from "react";
import { Checks, FilePdf, LockKey, SealCheck } from "@phosphor-icons/react/ssr";

interface WaChatPreviewProps {
  /** Nama pengirim / bisnis atau grup yang tampil di header chat */
  title: string;
  /** Subtitle singkat di bawah nama (mis. "Akun Bisnis · Online" atau "8 anggota") */
  subtitle: string;
  /** Inisial atau ikon kecil di avatar header */
  avatar: ReactNode;
  /** Aksen warna background avatar */
  avatarClassName?: string;
  /** Label konteks kecil di bagian bawah frame (caption non-teknis) */
  caption?: string;
  /** Label sistem pengirim (opsional, untuk skenario grup/admin) */
  verified?: boolean;
  /** Isi percakapan */
  children: ReactNode;
}

export function WaChatPreview({
  title,
  subtitle,
  avatar,
  avatarClassName = "bg-accent text-white",
  caption,
  verified = true,
  children,
}: WaChatPreviewProps) {
  return (
    <figure className="mx-auto w-full max-w-[360px] lg:mx-0">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_18px_48px_-24px_rgba(15,23,42,0.22)]">
        {/* Header chat ala WhatsApp */}
        <div className="flex items-center gap-3 border-b border-black/5 bg-[#075e54] px-4 py-3 text-white">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarClassName}`}
          >
            {avatar}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-semibold leading-tight tracking-normal text-white">
                {title}
              </p>
              {verified && (
                <SealCheck
                  size={14}
                  weight="fill"
                  className="shrink-0 text-[#53bdeb]"
                  aria-label="Terverifikasi"
                />
              )}
            </div>
            <p className="truncate text-[11px] leading-tight text-white/80">{subtitle}</p>
          </div>
        </div>

        {/* Kanvas percakapan */}
        <div
          className="space-y-2.5 bg-[#efeae2] px-3.5 py-4"
          style={{
            backgroundImage:
              "radial-gradient(rgba(17, 27, 33, 0.04) 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        >
          <div className="flex justify-center pb-1">
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#fff8dc] px-2.5 py-1 text-[10.5px] font-medium text-[#54656f] shadow-[0_1px_1px_rgba(17,27,33,0.06)]">
              <LockKey size={11} weight="fill" className="shrink-0" />
              Pratinjau pesan pelanggan
            </span>
          </div>
          {children}
        </div>
      </div>

      {caption && (
        <figcaption className="mt-2.5 text-center text-xs text-fg-faint lg:text-left">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

interface WaBubbleProps {
  /** "out" = dikirim bisnis lewat PintaSend, "in" = balasan pelanggan/tim */
  direction?: "out" | "in";
  /** Nama pengirim kecil di atas teks (berguna pada grup) */
  senderName?: string;
  time: string;
  /** Tampilkan centang dua biru (dibaca) untuk pesan keluar */
  read?: boolean;
  /** Tampilkan badge reaksi kecil di sudut bubble */
  reaction?: ReactNode;
  children: ReactNode;
}

export function WaBubble({
  direction = "in",
  senderName,
  time,
  read = true,
  reaction,
  children,
}: WaBubbleProps) {
  const isOut = direction === "out";
  return (
    <div className={`flex ${isOut ? "justify-end" : "justify-start"}`}>
      <div
        className={`relative max-w-[90%] rounded-xl px-3 py-2 text-[12.5px] leading-[1.45] text-[#111b21] shadow-[0_1px_1.5px_rgba(17,27,33,0.1)] ${
          isOut ? "rounded-tr-sm bg-[#d9fdd3]" : "rounded-tl-sm bg-white"
        }`}
      >
        {senderName && (
          <p className="mb-0.5 text-[11px] font-semibold text-[#0369a1]">{senderName}</p>
        )}
        <div className="space-y-1.5 break-words">{children}</div>
        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] leading-none text-[#54656f] bk-tabular">
          <span>{time}</span>
          {isOut && (
            <Checks
              size={13}
              weight="bold"
              className={read ? "text-[#027eb5]" : "text-[#667781]"}
              aria-label={read ? "Dibaca" : "Terkirim"}
            />
          )}
        </div>
        {reaction && (
          <span className="absolute -bottom-2.5 left-2 inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-1.5 py-0.5 text-[11px] shadow-[0_1px_3px_rgba(17,27,33,0.12)]">
            {reaction}
          </span>
        )}
      </div>
    </div>
  );
}

interface WaPdfCardProps {
  filename: string;
  meta: string;
}

export function WaPdfCard({ filename, meta }: WaPdfCardProps) {
  return (
    <div className="mb-1.5 flex items-center gap-2.5 rounded-lg bg-black/[0.04] px-2.5 py-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#dc2626]/10 text-[#b91c1c]">
        <FilePdf size={18} weight="fill" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold text-[#111b21]">{filename}</p>
        <p className="text-[10.5px] text-[#54656f] bk-tabular">{meta}</p>
      </div>
    </div>
  );
}

export function WaLink({ children }: { children: ReactNode }) {
  return <span className="break-all font-medium text-[#0369a1] underline decoration-[#0369a1]/45 underline-offset-2">{children}</span>;
}

export function WaFootnote() {
  return (
    <p className="pt-1 text-[10.5px] leading-snug text-[#475569]">
      via PintaSend
      <br />
      <span className="text-[#0369a1]">https://pintasend.id</span>
    </p>
  );
}

export function WaCrmBadgeStrip({
  name,
  tags,
  label,
}: {
  name: string;
  tags: string[];
  label: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3.5 shadow-[0_10px_28px_-18px_rgba(15,23,42,0.18)]">
      <div className="flex items-center justify-between gap-2 border-b border-line-soft pb-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-fg">{name}</p>
          <p className="text-xs text-fg-faint">Profil prospek di Inbox PintaSend</p>
        </div>
        <span className="shrink-0 rounded-full bg-accent/15 px-2.5 py-1 text-[11px] font-semibold text-accent-bright">
          {label}
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span
            key={tag}
            className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted"
          >
            #{tag}
          </span>
        ))}
      </div>
    </div>
  );
}
