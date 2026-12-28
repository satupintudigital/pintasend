import { auth } from "@/lib/auth";
import {
  forbidden,
  isPlatformAdmin,
  parsePrincipal,
  unauthorized,
  type SessionLike,
} from "@/lib/abac";
import { listTenantsForExport } from "@/lib/platform";

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return "";
  let str = String(val);
  // Neutralize CSV formula injection (Excel / Google Sheets).
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: Request) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const status = (url.searchParams.get("status") ?? "all").trim();
  const planId = (url.searchParams.get("planId") ?? "").trim() || undefined;

  if (q.length > 100) {
    return Response.json({ error: "q maks. 100 karakter" }, { status: 400 });
  }

  try {
    const tenants = await listTenantsForExport({ q, status, planId });

    const headers = [
      "ID Tenant",
      "Nama Tenant",
      "Status",
      "Plan",
      "Delay Enabled",
      "Devices",
      "Users",
      "Messages",
      "NalaNiaga Store ID",
      "Dibuat Pada",
      "Disuspend Pada",
      "Diarsipkan Pada",
    ];

    const rows = tenants.map((t) => {
      const tenantStatus = t.archivedAt
        ? "archived"
        : t.suspendedAt
          ? "suspended"
          : "active";
      return [
        t.id,
        t.name,
        tenantStatus,
        t.planName ?? "",
        t.delayEnabled ? "yes" : "no",
        t.devices,
        t.users,
        t.messages,
        t.nalaniagaStoreId ?? "",
        t.createdAt,
        t.suspendedAt ?? "",
        t.archivedAt ?? "",
      ];
    });

    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.map(escapeCsvField).join(",")),
    ].join("\r\n");

    const today = new Date().toISOString().slice(0, 10);
    const filename = `pintasend-tenants-${today}.csv`;

    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    console.error("platform/tenants export:", e);
    return Response.json({ error: "Gagal mengekspor tenant CSV" }, { status: 500 });
  }
}
