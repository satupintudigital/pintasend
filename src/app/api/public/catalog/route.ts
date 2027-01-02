import { getBillingCatalog, getCatalogForScope, getPublicCatalog } from "@/lib/catalog";

// Katalog publik (Plan + Addon + harga platform) untuk halaman Pricing,
// Register, dan Checkout. Tanpa auth — hanya data harga, aman dipublikasikan.
// Parameter opsional `?plan=<id>` memuat seluruh plan aktif agar /checkout?plan=...
// tetap menemukan plan non-publik; `?scope=campus` memuat katalog khusus kampus.
export async function GET(req?: Request) {
  try {
    const url = req ? new URL(req.url) : null;
    const planId = url?.searchParams.get("plan")?.trim() ?? "";
    const scope = url?.searchParams.get("scope")?.trim() ?? "";
    const catalog = planId
      ? await getBillingCatalog()
      : scope === "campus"
        ? await getCatalogForScope("campus")
        : await getPublicCatalog();
    return Response.json(
      { catalog },
      {
        headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=120" },
      },
    );
  } catch (e) {
    console.error("public/catalog GET:", e);
    return Response.json({ error: "Gagal memuat katalog harga" }, { status: 500 });
  }
}
