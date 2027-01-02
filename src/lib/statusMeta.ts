export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

export interface StatusMeta {
  label: string;
  tone: BadgeTone;
}

export type StatusDomain =
  | "device"
  | "messageDirection"
  | "messageStatus"
  | "campaign"
  | "campaignRecipient"
  | "broadcast"
  | "broadcastJob"
  | "invoice"
  | "order"
  | "payMethod"
  | "conversation"
  | "agentRole"
  | "agentAvailability"
  | "waitingQueue"
  | "aiFeature"
  | "aiStatus"
  | "channelType"
  | "storageSource"
  | "retentionStatus"
  | "tenantStatus"
  | "planKind"
  | "auditAction"
  | "webhookDelivery"
  | "leadStatus";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  danger: "border-rose-200 bg-rose-50 text-rose-800",
  info: "border-sky-200 bg-sky-50 text-sky-800",
  accent: "border-emerald-300 bg-emerald-100 text-emerald-900",
};

const DICTIONARY: Record<StatusDomain, Record<string, StatusMeta>> = {
  device: {
    ready: { label: "Terhubung", tone: "success" },
    connected: { label: "Terhubung", tone: "success" },
    qr_ready: { label: "Menunggu QR", tone: "warning" },
    starting: { label: "Memulai", tone: "info" },
    initializing: { label: "Inisialisasi", tone: "info" },
    disconnected: { label: "Terputus", tone: "danger" },
    logged_out: { label: "Keluar", tone: "neutral" },
    banned: { label: "Diblokir", tone: "danger" },
    restricted: { label: "Dibatasi", tone: "warning" },
    stopped: { label: "Berhenti", tone: "neutral" },
    error: { label: "Gagal", tone: "danger" },
  },
  messageDirection: {
    incoming: { label: "Masuk", tone: "info" },
    outgoing: { label: "Keluar", tone: "accent" },
  },
  messageStatus: {
    queued: { label: "Antre", tone: "neutral" },
    pending: { label: "Menunggu", tone: "warning" },
    sent: { label: "Terkirim", tone: "info" },
    delivered: { label: "Diterima", tone: "success" },
    read: { label: "Dibaca", tone: "accent" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  campaign: {
    draft: { label: "Draf", tone: "neutral" },
    scheduled: { label: "Terjadwal", tone: "info" },
    running: { label: "Berjalan", tone: "accent" },
    paused: { label: "Dijeda", tone: "warning" },
    completed: { label: "Selesai", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  campaignRecipient: {
    pending: { label: "Menunggu", tone: "warning" },
    sending: { label: "Mengirim", tone: "info" },
    sent: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  broadcast: {
    draft: { label: "Draf", tone: "neutral" },
    running: { label: "Berjalan", tone: "accent" },
    completed: { label: "Selesai", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  broadcastJob: {
    pending: { label: "Menunggu", tone: "warning" },
    sending: { label: "Mengirim", tone: "info" },
    sent: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  invoice: {
    issued: { label: "Terbit", tone: "warning" },
    paid: { label: "Lunas", tone: "success" },
    void: { label: "Dibatalkan", tone: "neutral" },
    overdue: { label: "Jatuh tempo", tone: "danger" },
  },
  order: {
    pending: { label: "Menunggu bayar", tone: "warning" },
    paid: { label: "Lunas", tone: "success" },
    expired: { label: "Kedaluwarsa", tone: "neutral" },
    cancelled: { label: "Dibatalkan", tone: "danger" },
    failed: { label: "Gagal", tone: "danger" },
  },
  payMethod: {
    manual_admin: { label: "Manual Admin", tone: "info" },
    qris: { label: "QRIS", tone: "accent" },
    briva: { label: "BRI VA", tone: "info" },
    bcava: { label: "BCA VA", tone: "info" },
    mandiriva: { label: "Mandiri VA", tone: "info" },
    alfamart: { label: "Alfamart", tone: "warning" },
    dana: { label: "DANA", tone: "info" },
    ovo: { label: "OVO", tone: "info" },
    shopeepay: { label: "ShopeePay", tone: "warning" },
  },
  conversation: {
    open: { label: "Terbuka", tone: "info" },
    pending: { label: "Menunggu", tone: "warning" },
    resolved: { label: "Selesai", tone: "success" },
    closed: { label: "Ditutup", tone: "neutral" },
    snoozed: { label: "Ditunda", tone: "neutral" },
  },
  agentRole: {
    platform_admin: { label: "Platform Admin", tone: "accent" },
    owner: { label: "Owner", tone: "accent" },
    admin: { label: "Admin", tone: "info" },
    member: { label: "Anggota", tone: "neutral" },
    agent: { label: "Agen", tone: "neutral" },
  },
  agentAvailability: {
    online: { label: "Online", tone: "success" },
    away: { label: "Istirahat", tone: "warning" },
    offline: { label: "Offline", tone: "neutral" },
    busy: { label: "Sibuk", tone: "danger" },
  },
  waitingQueue: {
    waiting: { label: "Menunggu", tone: "warning" },
    assigned: { label: "Ditugaskan", tone: "info" },
    resolved: { label: "Selesai", tone: "success" },
    expired: { label: "Kedaluwarsa", tone: "neutral" },
    cancelled: { label: "Dibatalkan", tone: "neutral" },
  },
  aiFeature: {
    auto_reply: { label: "Auto-Reply", tone: "accent" },
    playground: { label: "Playground", tone: "info" },
    template_gen: { label: "Generator Template", tone: "info" },
    broadcast_gen: { label: "Generator Broadcast", tone: "info" },
    prompt_gen: { label: "Generator Prompt", tone: "info" },
    chat_audit: { label: "Audit Chat", tone: "warning" },
    chat_summary: { label: "Ringkasan Percakapan", tone: "info" },
    ai_insights: { label: "AI Insights", tone: "info" },
    ai_insights_sandbox: { label: "AI Insights (Sandbox)", tone: "neutral" },
    template_generate: { label: "Generator Template", tone: "info" },
    campaign_generate: { label: "Generator Broadcast", tone: "info" },
    system_prompt_generate: { label: "Generator Prompt", tone: "info" },
    faq_instant: { label: "FAQ Instan", tone: "success" },
    canned_gen: { label: "Generator Quick Reply", tone: "info" },
  },
  aiStatus: {
    ok: { label: "Sukses", tone: "success" },
    success: { label: "Sukses", tone: "success" },
    error: { label: "Gagal", tone: "danger" },
    timeout: { label: "Timeout", tone: "warning" },
    rate_limited: { label: "Dibatasi", tone: "warning" },
    skipped: { label: "Dilewati", tone: "neutral" },
  },
  channelType: {
    whatsapp: { label: "WhatsApp", tone: "success" },
    whatsapp_baileys: { label: "WhatsApp", tone: "success" },
    whatsapp_openwa: { label: "WhatsApp", tone: "success" },
    whatsapp_gowa: { label: "WhatsApp", tone: "success" },
    livechat: { label: "Livechat", tone: "info" },
    telegram: { label: "Telegram", tone: "info" },
  },
  storageSource: {
    inbox: { label: "Inbox", tone: "info" },
    send: { label: "Kirim Pesan", tone: "accent" },
    campaign: { label: "Campaign", tone: "warning" },
    livechat: { label: "Livechat", tone: "info" },
    upload: { label: "Unggahan", tone: "neutral" },
  },
  retentionStatus: {
    pending: { label: "Menunggu", tone: "warning" },
    approved: { label: "Disetujui", tone: "success" },
    rejected: { label: "Ditolak", tone: "danger" },
  },
  tenantStatus: {
    active: { label: "Aktif", tone: "success" },
    pending: { label: "Pending", tone: "warning" },
    suspended: { label: "Ditangguhkan", tone: "danger" },
    archived: { label: "Diarsipkan", tone: "neutral" },
  },
  planKind: {
    subscription: { label: "Langganan", tone: "info" },
    prepaid: { label: "Prabayar", tone: "accent" },
    trial: { label: "Demo 14 Hari", tone: "warning" },
  },
  auditAction: {
    "tenant.create": { label: "Buat tenant", tone: "success" },
    "tenant.suspend": { label: "Tangguhkan tenant", tone: "danger" },
    "tenant.unsuspend": { label: "Aktifkan tenant", tone: "success" },
    "tenant.archive": { label: "Arsipkan tenant", tone: "neutral" },
    "tenant.plan": { label: "Ubah paket", tone: "info" },
    "tenant.impersonate": { label: "Impersonasi", tone: "warning" },
    "order.mark_paid": { label: "Tandai order lunas", tone: "success" },
    "order.cancel": { label: "Batalkan order", tone: "danger" },
    "invoice.paid": { label: "Invoice lunas", tone: "success" },
    "invoice.void": { label: "Void invoice", tone: "neutral" },
  },
  webhookDelivery: {
    pending: { label: "Menunggu", tone: "warning" },
    delivered: { label: "Terkirim", tone: "success" },
    failed: { label: "Gagal", tone: "danger" },
  },
  leadStatus: {
    new: { label: "Baru", tone: "info" },
    contacted: { label: "Dihubungi", tone: "warning" },
    qualified: { label: "Potensial", tone: "accent" },
    converted: { label: "Konversi", tone: "success" },
    lost: { label: "Batal", tone: "neutral" },
  },
};

function humanizeSlug(raw: string): string {
  const cleaned = raw.replace(/[_.]+/g, " ").trim();
  if (!cleaned) return "-";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function getStatusMeta(domain: StatusDomain, value: string | null | undefined): StatusMeta {
  if (!value) return { label: "-", tone: "neutral" };
  const map = DICTIONARY[domain];
  const direct = map[value] ?? map[value.toLowerCase()];
  if (direct) return direct;
  return { label: humanizeSlug(value), tone: "neutral" };
}

export function getStatusToneClasses(tone: BadgeTone): string {
  return TONE_CLASSES[tone];
}
