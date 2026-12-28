export const OCR_BUSINESS_PRESETS = [
  "kampus_ukt",
  "toko_transfer",
  "klinik_resep",
  "dokumen_umum",
  "custom",
] as const;
export type OcrBusinessPreset = (typeof OCR_BUSINESS_PRESETS)[number];

export const OCR_REPLY_MODES = ["hybrid", "template", "silent_internal"] as const;
export type OcrReplyMode = (typeof OCR_REPLY_MODES)[number];

export const OCR_FIELD_TYPES = ["string", "number", "date", "boolean", "enum"] as const;
export type OcrFieldType = (typeof OCR_FIELD_TYPES)[number];

export interface OcrFieldDef {
  key: string;
  label: string;
  type: OcrFieldType;
  required: boolean;
  description: string;
  options?: string[];
}

export interface OcrEscalationRules {
  escalateOnMissingRequired: boolean;
  escalateOnLowConfidence: boolean;
  minConfidence: number;
  escalateOnNoteKeywords: string[];
  numericCheck?: {
    field: string;
    expectedMin?: number | null;
    expectedMax?: number | null;
  } | null;
}

export interface OcrReplyTemplates {
  valid: string;
  needsReview: string;
  duplicate: string;
  nonDocument: string;
  failed: string;
}

export interface OcrPresetDefinition {
  key: Exclude<OcrBusinessPreset, "custom">;
  name: string;
  description: string;
  purpose: string;
  systemPrompt: string;
  fields: OcrFieldDef[];
  referenceFieldKey: string | null;
  escalationRules: OcrEscalationRules;
  replyTemplates: OcrReplyTemplates;
}

export const OCR_PRESET_MAP: Record<Exclude<OcrBusinessPreset, "custom">, OcrPresetDefinition> = {
  kampus_ukt: {
    key: "kampus_ukt",
    name: "Kampus (Bukti Bayar UKT / PMB)",
    description: "Verifikasi otomatis bukti transfer pembayaran UKT, pendaftaran PMB, atau biaya akademik.",
    purpose: "Memverifikasi bukti transfer pembayaran mahasiswa (bank, nominal, tanggal, no. referensi, NIM/nama, status lunas vs cicilan).",
    systemPrompt:
      "Anda adalah asisten verifikasi bukti pembayaran kampus. Periksa apakah gambar adalah bukti transfer atau kuitansi pembayaran resmi. Ekstrak seluruh field secara teliti tanpa mengarang angka. Jika ada catatan cicilan, nominal tidak terbaca, resi terpotong, atau status masih pending, tuliskan pada anomalies dan note.",
    fields: [
      { key: "status_pembayaran", label: "Status Pembayaran", type: "enum", required: true, description: "Status transaksi pada bukti bayar.", options: ["berhasil", "pending", "gagal", "tidak_jelas"] },
      { key: "nama_bank", label: "Bank / Kanal", type: "string", required: true, description: "Nama bank atau e-wallet pengirim." },
      { key: "nominal", label: "Nominal (Rp)", type: "number", required: true, description: "Jumlah uang dibayarkan dalam angka tanpa titik/koma." },
      { key: "tanggal_bayar", label: "Tanggal Bayar", type: "date", required: true, description: "Tanggal transaksi format YYYY-MM-DD." },
      { key: "no_referensi", label: "No. Referensi / TRX", type: "string", required: true, description: "Nomor referensi unik transaksi untuk deteksi duplikat." },
      { key: "nama_pengirim", label: "Nama Pengirim / Mahasiswa", type: "string", required: false, description: "Nama pengirim atau mahasiswa jika tertera." },
      { key: "nim", label: "NIM / No. Daftar", type: "string", required: false, description: "Nomor induk mahasiswa atau kode pendaftaran jika ada." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["cicilan", "kurang", "pending", "batal", "refund", "gagal", "edit", "sample"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, bukti pembayaran Anda sudah kami terima dan lolos pengecekan awal (Ref: {{reference}}). Tim keuangan akan segera memprosesnya.",
      needsReview: "Terima kasih, bukti pembayaran Anda sudah kami terima namun memerlukan pengecekan tambahan oleh tim kami ({{note}}). Mohon tunggu konfirmasi operator.",
      duplicate: "Mohon maaf, bukti pembayaran ini terdeteksi serupa dengan dokumen yang pernah dikirim sebelumnya (Ref: {{reference}}). Silakan hubungi operator bila ini transaksi berbeda.",
      nonDocument: "Gambar yang Anda kirim belum terdeteksi sebagai bukti pembayaran resmi. Mohon kirimkan foto/tangkapan layar bukti transfer yang jelas.",
      failed: "Maaf, sistem sedang mengalami kendala membaca gambar Anda. Silakan ketik *Hubungi Operator* agar tim kami membantu secara manual.",
    },
  },
  toko_transfer: {
    key: "toko_transfer",
    name: "Toko Online (Bukti Transfer & Invoice)",
    description: "Validasi bukti transfer pesanan pelanggan atau resi pembayaran COD/VA.",
    purpose: "Mengekstrak data bukti transfer pembelian (status, bank, nominal, tanggal, no. referensi, nama pengirim).",
    systemPrompt:
      "Anda adalah asisten verifikasi bukti transfer toko online. Pastikan gambar merupakan bukti transfer atau struk pembayaran. Ekstrak angka nominal secara akurat tanpa menebak. Laporkan ke anomalies jika nominal buram, terpotong, atau status belum berhasil.",
    fields: [
      { key: "status_pembayaran", label: "Status Transaksi", type: "enum", required: true, description: "Status transaksi.", options: ["berhasil", "pending", "gagal", "tidak_jelas"] },
      { key: "nama_bank", label: "Bank / E-Wallet", type: "string", required: true, description: "Nama bank atau aplikasi pembayaran." },
      { key: "nominal", label: "Nominal (Rp)", type: "number", required: true, description: "Jumlah transfer dalam angka bulat." },
      { key: "tanggal_transfer", label: "Tanggal Transfer", type: "date", required: true, description: "Tanggal transaksi YYYY-MM-DD." },
      { key: "no_referensi", label: "No. Referensi", type: "string", required: false, description: "Nomor referensi/RRN transaksi." },
      { key: "nama_pengirim", label: "Nama Pengirim", type: "string", required: false, description: "Nama pemilik rekening pengirim." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["pending", "kurang", "dp", "dp dulu", "gagal", "batal", "cod"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih Kak, bukti transfer sudah kami terima dan terbaca jelas (Ref: {{reference}}). Pesanan segera kami verifikasi ya.",
      needsReview: "Terima kasih Kak, bukti transfer sudah kami terima dan akan dicek manual oleh admin kami ({{note}}).",
      duplicate: "Kak, bukti transfer ini terdeteksi sudah pernah dikirim sebelumnya (Ref: {{reference}}). Mohon pastikan tidak mengirim resi ganda ya.",
      nonDocument: "Maaf Kak, gambar tersebut belum terbaca sebagai bukti transfer. Mohon kirim foto/screenshot bukti bayar yang jelas.",
      failed: "Maaf Kak, sistem gagal membaca gambar saat ini. Silakan ketik *Hubungi Operator* untuk pengecekan manual.",
    },
  },
  klinik_resep: {
    key: "klinik_resep",
    name: "Klinik / Asuransi (Kwitansi & Resep)",
    description: "Ekstraksi informasi kwitansi berobat, klaim asuransi, atau resep dokter.",
    purpose: "Membaca kwitansi klinik/rumah sakit atau dokumen resep (nomor dokumen, tanggal, fasilitas kesehatan, nama pasien, total biaya/catatan).",
    systemPrompt:
      "Anda adalah asisten ekstraksi dokumen layanan kesehatan/asuransi. Ekstrak metadata dokumen secara akurat tanpa memberikan diagnosis atau saran medis. Tandai ke anomalies bila tulisan tangan tidak terbaca, dokumen terpotong, atau tanggal kedaluwarsa.",
    fields: [
      { key: "jenis_dokumen", label: "Jenis Dokumen", type: "enum", required: true, description: "Kategori dokumen.", options: ["kwitansi", "resep", "surat_rujukan", "kartu_asuransi", "lainnya"] },
      { key: "no_dokumen", label: "No. Kwitansi / Dokumen", type: "string", required: false, description: "Nomor unik kwitansi atau resep." },
      { key: "tanggal", label: "Tanggal Dokumen", type: "date", required: true, description: "Tanggal dokumen YYYY-MM-DD." },
      { key: "nama_faskes", label: "Nama Klinik / RS", type: "string", required: false, description: "Nama fasilitas kesehatan." },
      { key: "nama_pasien", label: "Nama Pasien", type: "string", required: false, description: "Nama pasien jika tertera." },
      { key: "total_biaya", label: "Total Biaya (Rp)", type: "number", required: false, description: "Nominal total biaya jika ada." },
    ],
    referenceFieldKey: "no_dokumen",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["buram", "tidak terbaca", "terpotong", "coretan", "revisi"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, dokumen kesehatan Anda sudah kami terima dan dicatat (No: {{reference}}). Tim kami akan segera menindaklanjuti.",
      needsReview: "Terima kasih, dokumen Anda sudah diterima namun perlu verifikasi manual oleh petugas kami ({{note}}).",
      duplicate: "Dokumen ini terdeteksi serupa dengan yang sudah pernah dikirim sebelumnya (No: {{reference}}). Tim kami akan memeriksa lebih lanjut.",
      nonDocument: "Gambar belum terdeteksi sebagai kwitansi/resep/dokumen kesehatan. Mohon kirim foto dokumen yang jelas dan terang.",
      failed: "Maaf, sistem belum dapat membaca dokumen saat ini. Silakan ketik *Hubungi Operator* untuk bantuan petugas.",
    },
  },
  dokumen_umum: {
    key: "dokumen_umum",
    name: "Dokumen Umum",
    description: "Template fleksibel untuk membaca berbagai jenis struk, formulir, atau foto dokumen.",
    purpose: "Mengekstrak informasi inti dokumen yang dikirim pelanggan (judul/jenis, nomor referensi, tanggal, ringkasan isi).",
    systemPrompt:
      "Anda adalah asisten OCR dokumen umum. Periksa apakah gambar adalah dokumen yang jelas dan terbaca. Ekstrak field yang diminta secara objektif berdasarkan isi gambar saja, jangan mengarang informasi yang tidak tertulis.",
    fields: [
      { key: "jenis_dokumen", label: "Jenis Dokumen", type: "string", required: true, description: "Jenis dokumen yang terbaca." },
      { key: "no_referensi", label: "Nomor Dokumen / Ref", type: "string", required: false, description: "Nomor unik bila tertera." },
      { key: "tanggal", label: "Tanggal", type: "date", required: false, description: "Tanggal dokumen YYYY-MM-DD jika ada." },
      { key: "ringkasan", label: "Ringkasan Isi", type: "string", required: true, description: "Ringkasan singkat poin penting dokumen." },
    ],
    referenceFieldKey: "no_referensi",
    escalationRules: {
      escalateOnMissingRequired: true,
      escalateOnLowConfidence: true,
      minConfidence: 0.8,
      escalateOnNoteKeywords: ["buram", "terpotong", "tidak jelas", "pending", "gagal"],
      numericCheck: null,
    },
    replyTemplates: {
      valid: "Terima kasih, dokumen Anda sudah kami terima dan terbaca (Ref: {{reference}}). Tim kami akan segera memprosesnya.",
      needsReview: "Terima kasih, dokumen Anda sudah kami terima dan diteruskan ke operator untuk pengecekan manual ({{note}}).",
      duplicate: "Dokumen ini terdeteksi serupa dengan dokumen yang pernah dikirim sebelumnya (Ref: {{reference}}).",
      nonDocument: "Gambar yang dikirim belum terbaca sebagai dokumen yang jelas. Mohon kirim ulang foto dokumen dengan pencahayaan yang cukup.",
      failed: "Maaf, sistem sedang mengalami kendala membaca gambar Anda. Silakan ketik *Hubungi Operator* untuk bantuan manual.",
    },
  },
};

export function listOcrPresets(): OcrPresetDefinition[] {
  return [
    OCR_PRESET_MAP.kampus_ukt,
    OCR_PRESET_MAP.toko_transfer,
    OCR_PRESET_MAP.klinik_resep,
    OCR_PRESET_MAP.dokumen_umum,
  ];
}

export function getOcrPreset(key: OcrBusinessPreset): OcrPresetDefinition {
  if (key === "custom") return OCR_PRESET_MAP.dokumen_umum;
  return OCR_PRESET_MAP[key] ?? OCR_PRESET_MAP.dokumen_umum;
}
