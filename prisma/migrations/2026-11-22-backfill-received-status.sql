-- Pesan masuk tidak punya ack pengiriman, sehingga baris lama tersimpan dengan
-- status NULL dan tampil "unknown" di riwayat. Sejak webhook mencatat
-- `status = 'received'` untuk inbound; samakan baris lama.
UPDATE "MessageLog"
SET status = 'received'
WHERE direction = 'incoming'
  AND (status IS NULL OR btrim(status) = '' OR lower(status) = 'unknown');
