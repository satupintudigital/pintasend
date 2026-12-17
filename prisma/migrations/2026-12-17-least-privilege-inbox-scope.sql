-- Least privilege untuk operator (role member): default scope inbox menjadi
-- assigned_only dan seluruh member yang sebelumnya memakai 'all' dibatasi.
ALTER TABLE "User" ALTER COLUMN "inboxScope" SET DEFAULT 'assigned_only';

UPDATE "User"
SET "inboxScope" = 'assigned_only'
WHERE role = 'member' AND "inboxScope" = 'all';
