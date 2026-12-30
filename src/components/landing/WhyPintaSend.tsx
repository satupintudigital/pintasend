import {
  CheckCircle,
  Cpu,
  Key,
  Minus,
  Scan,
  ShieldCheck,
  Stack,
  WebhooksLogo,
} from "@phosphor-icons/react/ssr";
import { Reveal } from "@/components/Reveal";
import { Spotlight } from "@/components/Spotlight";
import { AmbientParallax } from "@/components/AmbientParallax";

const advantages = [
  {
    icon: Key,
    badge: "BYOK · 6 Provider",
    title: "API Key LLM Milik Sendiri",
    desc: "Hubungkan Google, OpenAI, Anthropic, DeepSeek, Groq, atau endpoint kustom dengan enkripsi AES-256-GCM. Tidak terkunci kredit AI vendor.",
  },
  {
    icon: ShieldCheck,
    badge: "3-Layer Shield",
    title: "Anti-Spam, Anti-Injeksi & Spend Cap",
    desc: "Trust Level 1–5 (auto-lock AI 72 jam), Prompt-Injection Guard, dan Monthly AI Spend Cap menjaga reputasi sekaligus anggaran bulanan.",
  },
  {
    icon: Scan,
    badge: "4 Preset Lokal",
    title: "OCR Bukti Transfer & Anti-Duplikat",
    desc: "Verifikasi foto bukti bayar kampus (UKT/PMB), toko online, kwitansi klinik, dan dokumen umum lengkap dengan deteksi resi serupa.",
  },
  {
    icon: Stack,
    badge: "s.d. 20 Persona",
    title: "Multi-Persona & 8 Template Industri",
    desc: "Pisahkan gaya bahasa dan FAQ tiap unit (PMB, BAAK, Keuangan, Klinik, Retail, Properti, Resto, Jasa) dalam satu dashboard terpusat.",
  },
  {
    icon: Cpu,
    badge: "Zero Dead-End",
    title: "Waiting List AI & Send Gate",
    desc: "Pelanggan tetap bisa bertanya ke AI saat antre operator; Operator Send Gate mencegah dua agen membalas percakapan yang sama.",
  },
  {
    icon: WebhooksLogo,
    badge: "Konteks 24 Jam",
    title: "Inbound Webhook & Pesan Masuk Gratis",
    desc: "AI memahami konteks notifikasi terakhir hingga 24 jam (otomatis nonaktif untuk OTP/reset sandi). Kuota hanya menghitung pesan keluar berhasil.",
  },
];

const compareRows = [
  {
    label: "Shared Inbox multi-agen, RBAC & SLA",
    gateway: false,
    pintasend: true,
    cloudApi: true,
  },
  {
    label: "AI Knowledge Base + Multi-Persona",
    gateway: false,
    pintasend: true,
    cloudApi: true,
  },
  {
    label: "BYOK (API key LLM sendiri, terenkripsi)",
    gateway: false,
    pintasend: true,
    cloudApi: false,
  },
  {
    label: "OCR bukti bayar + deteksi duplikat bawaan",
    gateway: false,
    pintasend: true,
    cloudApi: false,
  },
  {
    label: "Trust Level 72 jam + Prompt-Injection Guard",
    gateway: false,
    pintasend: true,
    cloudApi: false,
  },
  {
    label: "Biaya per pesan Meta (+62) saat operasional",
    gateway: "Rp 0 (QR)",
    pintasend: "Rp 0*",
    cloudApi: "±Rp 357–586/pesan",
  },
];

function StatusCell({ value, highlight = false }: { value: boolean | string; highlight?: boolean }) {
  if (value === true) {
    return (
      <CheckCircle
        size={18}
        weight="fill"
        className={`mx-auto ${highlight ? "text-accent-bright" : "text-fg-muted"}`}
        aria-label="Tersedia"
      />
    );
  }
  if (value === false) {
    return <Minus size={16} className="mx-auto text-fg-faint/60" aria-label="Tidak tersedia" />;
  }
  return (
    <span className={`bk-tabular text-xs font-semibold ${highlight ? "text-accent-bright" : "text-fg-muted"}`}>
      {value}
    </span>
  );
}

export function WhyPintaSend() {
  return (
    <section id="keunggulan" className="relative overflow-hidden border-t border-line-soft">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <AmbientParallax className="h-full">
          <div
            data-parallax="0.22"
            className="absolute left-[-8%] top-[10%] h-[380px] w-[380px] rounded-full bg-accent/5 blur-[130px] will-change-transform"
          />
        </AmbientParallax>
      </div>

      <div className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <Reveal>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Mengapa PintaSend
          </p>
          <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <h2 className="max-w-[24ch] text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
              Platform AI Customer Service yang aman, lengkap, dan bebas biaya tak terduga.
            </h2>
            <p className="max-w-[40ch] text-sm leading-relaxed text-fg-muted md:text-right">
              Menjembatani celah antara gateway WA sederhana yang minim fitur tim dan platform API resmi dengan biaya multi-meter yang cepat membengkak.
            </p>
          </div>
        </Reveal>

        <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {advantages.map((item, idx) => {
            const Icon = item.icon;
            return (
              <Reveal key={item.title} delay={(idx % 3) * 70}>
                <Spotlight className="bk-lift flex h-full flex-col rounded-2xl border border-line bg-surface p-6 hover:border-accent/30">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-bright">
                      <Icon size={20} />
                    </span>
                    <span className="rounded-full border border-line bg-ink-2 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-fg-muted">
                      {item.badge}
                    </span>
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-fg">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">{item.desc}</p>
                </Spotlight>
              </Reveal>
            );
          })}
        </div>

        <Reveal delay={80}>
          <div className="mt-10 overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-ink-2/60">
                    <th className="px-5 py-4 text-xs font-medium uppercase tracking-wider text-fg-faint">
                      Kapabilitas Utama
                    </th>
                    <th className="px-4 py-4 text-center text-xs font-medium uppercase tracking-wider text-fg-faint">
                      WA Gateway Biasa
                    </th>
                    <th className="border-x border-accent/25 bg-accent/10 px-4 py-4 text-center text-xs font-semibold uppercase tracking-wider text-accent-bright">
                      PintaSend
                    </th>
                    <th className="px-4 py-4 text-center text-xs font-medium uppercase tracking-wider text-fg-faint">
                      Platform Cloud API Resmi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {compareRows.map((row) => (
                    <tr key={row.label}>
                      <td className="px-5 py-3.5 text-sm font-medium text-fg">{row.label}</td>
                      <td className="px-4 py-3.5 text-center">
                        <StatusCell value={row.gateway} />
                      </td>
                      <td className="border-x border-accent/20 bg-accent/[0.04] px-4 py-3.5 text-center">
                        <StatusCell value={row.pintasend} highlight />
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <StatusCell value={row.cloudApi} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line-soft px-5 py-3 text-xs text-fg-faint">
              *Pada jalur perangkat tertaut PintaSend saat ini tidak ada biaya per pesan Meta (pesan masuk gratis). Jalur Cloud API resmi opsional dapat dibahas terpisah sesuai kebutuhan institusi.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
