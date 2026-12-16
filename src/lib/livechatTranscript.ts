import { sendEmail } from "@/lib/email";

export interface TranscriptMessageRow {
  direction: string;
  body: string;
  senderType?: string | null;
  senderName?: string | null;
  createdAt: string;
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export function buildLivechatTranscriptHtml(input: {
  title: string;
  visitorName?: string | null;
  messages: TranscriptMessageRow[];
}): string {
  const safeTitle = escHtml(input.title || "Livechat");
  const safeVisitor = escHtml(input.visitorName || "Pelanggan");

  const rowsHtml =
    input.messages.length === 0
      ? '<p style="color:#64748b;font-size:13px">Tidak ada pesan dalam sesi ini.</p>'
      : input.messages
          .map((m) => {
            const isVisitor = m.senderType === "contact" || m.direction === "incoming";
            const sender = isVisitor
              ? safeVisitor
              : m.senderType === "bot"
                ? "Auto-Reply Bot"
                : escHtml(m.senderName || "Agent");
            const time = new Date(m.createdAt).toLocaleString("id-ID");
            const bodyHtml = escHtml(m.body || "").replace(/\n/g, "<br>");
            return [
              '<div style="margin-bottom:12px;padding:10px 14px;border-radius:10px;background:' +
                (isVisitor ? "#ecfdf5" : "#f8fafc") +
                ';border:1px solid #e2e8f0">',
              `  <div style="font-size:11px;color:#475569;margin-bottom:4px"><strong>${sender}</strong> · ${escHtml(time)}</div>`,
              `  <div style="font-size:13.5px;color:#0f172a;line-height:1.5">${bodyHtml}</div>`,
              "</div>",
            ].join("\n");
          })
          .join("\n");

  return [
    "<div style=\"font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;line-height:1.5\">",
    `  <h2 style="margin:0 0 6px;font-size:20px">Transkrip Percakapan — ${safeTitle}</h2>`,
    `  <p style="margin:0 0 20px;font-size:13px;color:#475569">Halo ${safeVisitor}, berikut salinan percakapan livechat Anda:</p>`,
    rowsHtml,
    '  <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0">',
    '  <p style="font-size:11px;color:#94a3b8">Dikirim otomatis oleh sistem Livechat.</p>',
    "</div>",
  ].join("\n");
}

export async function sendLivechatTranscriptEmail(input: {
  to: string;
  title: string;
  visitorName?: string | null;
  messages: TranscriptMessageRow[];
}): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY) {
    return { ok: false, error: "Layanan email belum dikonfigurasi" };
  }
  const from =
    process.env.EMAIL_FROM || "PintaSend <noreply@pintasend.satupintudigital.co.id>";
  const html = buildLivechatTranscriptHtml(input);
  try {
    await sendEmail({
      from,
      to: input.to,
      subject: `Transkrip Livechat — ${input.title || "Layanan Pelanggan"}`,
      html,
    });
    return { ok: true };
  } catch (err) {
    console.error("sendLivechatTranscriptEmail:", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal mengirim email transkrip",
    };
  }
}
