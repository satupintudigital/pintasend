// Perbaikan data P0: Plan subscription punya priceDisplay "Rp X/bulan" tetapi
// priceMonthly NULL → checkout menolak first_subscription/renewal (400).
// Idempoten & konservatif: hanya mengisi bila priceMonthly masih NULL dan
// priceDisplay PERSIS sama dengan yang diharapkan. Tidak menyentuh plan lain.
import "dotenv/config";
import { Client } from "@neondatabase/serverless";

const fixes = [
  { name: "Latte", display: "Rp 150.000/bulan", price: 150_000 },
  { name: "Mocha", display: "Rp 300.000/bulan", price: 300_000 },
];

const c = new Client(process.env.DATABASE_URL);
await c.connect();

for (const f of fixes) {
  const before = await c.query(
    `SELECT id, name, "priceDisplay", "priceMonthly" FROM "Plan" WHERE name = $1`,
    [f.name],
  );
  const updated = await c.query(
    `UPDATE "Plan" SET "priceMonthly" = $1
      WHERE name = $2 AND "priceDisplay" = $3 AND "priceMonthly" IS NULL
      RETURNING id, name, "priceMonthly"`,
    [f.price, f.name, f.display],
  );
  console.log(f.name, "before:", JSON.stringify(before.rows[0] ?? null));
  console.log(f.name, "updated:", updated.rows.length, JSON.stringify(updated.rows[0] ?? null));
}

const after = await c.query(
  `SELECT name, kind, "priceDisplay", "priceMonthly" FROM "Plan" ORDER BY "sortOrder"`,
);
console.log("AFTER", JSON.stringify(after.rows, null, 0));

await c.end();
