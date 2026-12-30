-- Tagline paket Espresso tanpa istilah harga di landing (idempoten).

UPDATE "Plan"
SET tagline = 'Fleksibel sesuai pemakaian'
WHERE name = 'Espresso'
  AND tagline = 'Bayar sesuai pakai';
