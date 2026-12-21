# Kirim Transkrip Chat via WhatsApp — Plan

1. `src/lib/whatsappTranscript.ts` + `whatsappTranscript.test.ts`: builder teks, pemecahan
   bagian, dan pengiriman via gateway.
2. `src/lib/transcriptMessages.ts`: loader pesan transkrip (D1-first, fallback Neon).
3. Route `POST /api/inbox/conversations/[id]/messages/transcript`.
4. `src/components/inbox/SendTranscriptModal.tsx` + tombol Transkrip di `ChatThread.tsx`.
5. Livechat: `StandaloneWebchatClient.tsx`, `public/widget/v1.js`, dan route
   `src/app/api/public/livechat/end/route.ts`.
6. Update spec induk `2026-12-17-barantum-gap-closure-spec.md`.
7. Verifikasi: unit test, `tsc --noEmit`, ESLint file berubah.
