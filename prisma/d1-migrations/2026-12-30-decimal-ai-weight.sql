-- D1/SQLite already uses dynamic typing and stores REAL values (e.g. 0.5, 1.5, 2.5)
-- seamlessly inside AiUsageLog.weight without rebuilding the table.
-- Keep schema mirror (prisma/d1-chat-schema.sql) aligned to REAL DEFAULT 1.
-- Apply Neon migration 2026-12-30-decimal-ai-weight-and-promo.sql for PostgreSQL.
SELECT 1;
