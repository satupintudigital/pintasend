-- Button & Multimedia Auto-Reply Fallback saat AI Reply dinonaktifkan
ALTER TABLE "AiBotConfig"
  ADD COLUMN IF NOT EXISTS "fallbackMenuEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "fallbackMenuGreeting" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "fallbackMenuMediaUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "fallbackMenuMediaType" TEXT,
  ADD COLUMN IF NOT EXISTS "fallbackButtonsJson" TEXT NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "fallbackWhatsappMode" TEXT NOT NULL DEFAULT 'text_menu';
