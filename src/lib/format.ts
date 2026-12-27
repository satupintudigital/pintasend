const TZ_WIB = "Asia/Jakarta";

export function formatRupiah(amount: number | null | undefined, fallback = "-"): string {
  if (amount == null || !Number.isFinite(amount)) return fallback;
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

export function formatUsd(amount: number | null | undefined, digits = 4): string {
  if (amount == null || !Number.isFinite(amount)) return "-";
  return `$${amount.toFixed(digits)}`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString("id-ID");
}

function toValidDate(input: Date | string | number | null | undefined): Date | null {
  if (input == null || input === "") return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleDateString("id-ID", {
    timeZone: TZ_WIB,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleString("id-ID", {
    timeZone: TZ_WIB,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimeWib(input: Date | string | number | null | undefined): string {
  const d = toValidDate(input);
  if (!d) return "-";
  return d.toLocaleTimeString("id-ID", {
    timeZone: TZ_WIB,
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  const formatted = idx === 0 ? String(Math.round(val)) : val.toFixed(1).replace(".", ",");
  return `${formatted} ${units[idx]}`;
}

export function formatPhoneId(input: string | null | undefined): string {
  if (!input) return "-";
  const trimmed = input.trim();
  if (!trimmed) return "-";
  if (trimmed.endsWith("@lid")) return "Nomor privat";
  const digits = trimmed.replace(/@.*/, "").replace(/\D/g, "");
  if (!digits) return "-";
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  if (normalized.startsWith("62") && normalized.length >= 10) {
    const rest = normalized.slice(2);
    const part1 = rest.slice(0, 3);
    const part2 = rest.slice(3, 7);
    const part3 = rest.slice(7);
    return `+62 ${part1}${part2 ? `-${part2}` : ""}${part3 ? `-${part3}` : ""}`;
  }
  return `+${normalized}`;
}
