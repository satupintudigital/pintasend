export type NotificationPresetKey =
  | "iot_down"
  | "server_alert"
  | "reset_password"
  | "invoice_pdf"
  | "otp_login"
  | "billing_reminder"
  | "crm_lead"
  | "custom";

export type NotificationCategory = "alert" | "transactional" | "security" | "crm";
export type NotificationTargetMode = "number" | "group" | "dynamic";

export interface TemplateVariable {
  key: string;
  sample: string;
  required: boolean;
}

export interface NotificationPreset {
  key: NotificationPresetKey;
  title: string;
  description: string;
  defaultName: string;
  defaultSlug: string;
  category: NotificationCategory;
  defaultTargetMode: NotificationTargetMode;
  isSensitive: boolean;
  bodyTemplate: string;
  variables: TemplateVariable[];
  aiContextTemplate: string | null;
}

export const SENSITIVE_PRESET_KEYS = new Set<NotificationPresetKey>([
  "otp_login",
  "reset_password",
]);

export const NOTIFICATION_PRESETS: NotificationPreset[] = [
  {
    key: "iot_down",
    title: "IoT / Device Down",
    description: "Alert otomatis saat sensor, CCTV, atau gateway IoT terputus/offline.",
    defaultName: "Alert Perangkat IoT Down",
    defaultSlug: "iot-device-down",
    category: "alert",
    defaultTargetMode: "group",
    isSensitive: false,
    bodyTemplate:
      "🚨 *PERINGATAN PERANGKAT*\nDevice: *{{device_name}}*\nStatus: *{{status}}*\nLokasi: {{location}}\nWaktu: {{time}}\n\nMohon segera dilakukan pengecekan di lapangan.",
    variables: [
      { key: "device_name", sample: "Sensor-Suhu-Gudang-A", required: true },
      { key: "status", sample: "DOWN", required: true },
      { key: "location", sample: "Gudang Utara · Rak 2", required: false },
      { key: "time", sample: "10:12 WIB", required: false },
    ],
    aiContextTemplate:
      "Alert IoT dikirim untuk {{device_name}} status {{status}} di {{location}} ({{time}}).",
  },
  {
    key: "server_alert",
    title: "Alert Server & Grup IT",
    description: "Notifikasi downtime, latensi tinggi, atau webhook Uptime Kuma / Grafana.",
    defaultName: "Alert Insiden Server",
    defaultSlug: "server-incident-alert",
    category: "alert",
    defaultTargetMode: "group",
    isSensitive: false,
    bodyTemplate:
      "⚠️ *Peringatan Sistem*\nLayanan: *{{service}}*\nKondisi: {{condition}}\nDetail: {{detail}}\nWaktu: {{time}}",
    variables: [
      { key: "service", sample: "API Pembayaran", required: true },
      { key: "condition", sample: "Respons > 5 detik", required: true },
      { key: "detail", sample: "Node Jakarta-01 CPU 94%", required: false },
      { key: "time", sample: "22:17 WIB", required: false },
    ],
    aiContextTemplate: "Alert server {{service}}: {{condition}} ({{detail}}) sejak {{time}}.",
  },
  {
    key: "reset_password",
    title: "Reset Password",
    description: "Tautan reset password sekali pakai saat gagal login atau lupa sandi.",
    defaultName: "Peringatan Reset Password",
    defaultSlug: "reset-password-alert",
    category: "security",
    defaultTargetMode: "dynamic",
    isSensitive: true,
    bodyTemplate:
      "*Peringatan Keamanan*\nHalo *{{name}}*, kami mendeteksi aktivitas pada akunmu ({{device}}).\nAtur ulang kata sandi lewat tautan resmi (berlaku {{expires}}):\n{{reset_url}}\n\nJika bukan aktivitas kamu, segera hubungi tim bantuan.",
    variables: [
      { key: "name", sample: "Budi", required: true },
      { key: "device", sample: "Chrome · Android (Surabaya)", required: false },
      { key: "expires", sample: "15 menit", required: false },
      { key: "reset_url", sample: "https://app.bisnismu.id/reset/8f2a9c", required: true },
    ],
    aiContextTemplate: null,
  },
  {
    key: "invoice_pdf",
    title: "Order & Invoice PDF",
    description: "Konfirmasi pembayaran sukses lengkap dengan link/nomor invoice.",
    defaultName: "Konfirmasi Pembayaran & Invoice",
    defaultSlug: "order-invoice-paid",
    category: "transactional",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Terima kasih, *{{name}}*! Pembayaran sebesar *{{amount}}* untuk pesanan *{{invoice_no}}* telah kami terima.\nStatus: *{{status}}*\nDokumen invoice: {{invoice_url}}",
    variables: [
      { key: "name", sample: "Rina", required: true },
      { key: "amount", sample: "Rp 450.000", required: true },
      { key: "invoice_no", sample: "#INV-2026-0091", required: true },
      { key: "status", sample: "Sedang dikemas", required: false },
      { key: "invoice_url", sample: "https://bisnismu.id/inv/0091", required: false },
    ],
    aiContextTemplate:
      "Invoice {{invoice_no}} senilai {{amount}} atas nama {{name}} status {{status}}.",
  },
  {
    key: "otp_login",
    title: "OTP Login",
    description: "Kode verifikasi masuk berdurasi singkat (AI follow-up otomatis nonaktif).",
    defaultName: "Kode OTP Login",
    defaultSlug: "otp-login",
    category: "security",
    defaultTargetMode: "dynamic",
    isSensitive: true,
    bodyTemplate:
      "Kode verifikasi masuk kamu adalah *{{otp_code}}*.\nBerlaku selama *{{expires}}*.\nJangan bagikan kode ini kepada siapa pun termasuk staf kami.",
    variables: [
      { key: "otp_code", sample: "482 915", required: true },
      { key: "expires", sample: "5 menit", required: false },
    ],
    aiContextTemplate: null,
  },
  {
    key: "billing_reminder",
    title: "Pengingat Tagihan",
    description: "Pengingat jatuh tempo personal H-3 / H-0 dengan nominal & link bayar.",
    defaultName: "Pengingat Jatuh Tempo Tagihan",
    defaultSlug: "billing-reminder",
    category: "transactional",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Halo *{{name}}*, sekadar mengingatkan tagihan *{{invoice_no}}* sebesar *{{amount}}* akan jatuh tempo pada *{{due_date}}*.\nBayar praktis di: {{payment_url}}\nMohon abaikan jika sudah membayar.",
    variables: [
      { key: "name", sample: "Dimas", required: true },
      { key: "invoice_no", sample: "#INV-1024", required: true },
      { key: "amount", sample: "Rp 250.000", required: true },
      { key: "due_date", sample: "28 Desember 2026", required: true },
      { key: "payment_url", sample: "https://bayar.bisnismu.id/1024", required: false },
    ],
    aiContextTemplate:
      "Pengingat tagihan {{invoice_no}} sebesar {{amount}} jatuh tempo {{due_date}} untuk {{name}}.",
  },
  {
    key: "crm_lead",
    title: "Follow-Up Lead CRM",
    description: "Sapaan otomatis untuk prospek baru dari form website atau iklan.",
    defaultName: "Sapaan Prospek Baru",
    defaultSlug: "crm-lead-welcome",
    category: "crm",
    defaultTargetMode: "dynamic",
    isSensitive: false,
    bodyTemplate:
      "Halo *{{name}}*! Terima kasih sudah mendaftar minat *{{topic}}* dari {{source}}.\nApakah kami boleh bantu jadwalkan sesi demo singkat minggu ini?",
    variables: [
      { key: "name", sample: "Rina Wijaya", required: true },
      { key: "topic", sample: "Paket Tahunan Enterprise", required: false },
      { key: "source", sample: "Form Website", required: false },
    ],
    aiContextTemplate:
      "Prospek baru {{name}} dari {{source}} tertarik pada {{topic}}.",
  },
  {
    key: "custom",
    title: "Custom Template",
    description: "Rakit pesan notifikasi bebas sesuai kebutuhan sistem atau middleware kamu.",
    defaultName: "Notifikasi Custom",
    defaultSlug: "notifikasi-custom",
    category: "alert",
    defaultTargetMode: "number",
    isSensitive: false,
    bodyTemplate: "Halo, ada notifikasi baru: *{{title}}*\n{{message}}",
    variables: [
      { key: "title", sample: "Status Update", required: true },
      { key: "message", sample: "Pekerjaan berhasil diselesaikan.", required: false },
    ],
    aiContextTemplate: "Notifikasi {{title}}: {{message}}",
  },
];

export function getNotificationPreset(key: string): NotificationPreset {
  return (
    NOTIFICATION_PRESETS.find((p) => p.key === key) ??
    NOTIFICATION_PRESETS[NOTIFICATION_PRESETS.length - 1]
  );
}
