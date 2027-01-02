// ─── Attribute-Based Access Control (role gate terpusat) ─────────────────────
// Single source of truth untuk otorisasi role di seluruh route PintaSend.
// Tujuan: menghilangkan duplikasi blok `role !== "platform_admin"` yang tersebar
// di 20+ route & menjaga konsistensi kebijakan akses saat role bertambah.
//
// Hierarki (semakin tinggi semakin luas hak tenant-scoped):
//   member (0) < tenant_admin (1) < owner (2) < platform_admin (3)
//
// Role disimpan sebagai STRING di DB (bukan enum PostgreSQL) — validasi &
// interpretasi dilakukan di lapisan ini (lihat ADR). Role yang tidak dikenal
// dinormalisasi ke "member" (deny-by-default), bukan error.
//
// Semua fungsi di file ini murni (tanpa import DB) — aman di-unit-test & aman
// dipakai dari server/edge.

export type Role = "member" | "supervisor" | "tenant_admin" | "owner" | "platform_admin";

export const ROLE_ORDER: Record<Role, number> = {
  member: 0,
  supervisor: 1,
  tenant_admin: 2,
  owner: 3,
  platform_admin: 4,
};

/** Principal hasil parse session NextAuth — dipakai semua helper di bawah. */
export interface Principal {
  id: string;
  email: string | null;
  name: string | null;
  role: Role;
  tenantId: string;
  impersonatedTenantId?: string | null;
  originalAdminRole?: Role | null;
}

const KNOWN_ROLES = new Set<Role>(["member", "supervisor", "tenant_admin", "owner", "platform_admin"]);

/** Normalisasi role string (nilai tak dikenal/kosong → "member"). */
export function normalizeRole(role: string | undefined | null): Role {
  return role && KNOWN_ROLES.has(role as Role) ? (role as Role) : "member";
}

/** Bandingkan posisi role pada hierarki (member < tenant_admin < owner < platform_admin). */
export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLE_ORDER[role] >= ROLE_ORDER[min];
}

/** Apakah principal adalah operator platform (lintas-tenant). */
export function isPlatformAdmin(p: Principal): boolean {
  return p.role === "platform_admin";
}

/** Apakah principal sedang berada dalam mode impersonasi tenant oleh superadmin. */
export function isImpersonating(p: Principal): boolean {
  return Boolean(p.impersonatedTenantId);
}

/** Apakah status unread inbox harus dipertahankan (mode impersonasi atau platform_admin). */
export function shouldPreserveInboxUnread(p: Principal): boolean {
  return isImpersonating(p) || isPlatformAdmin(p);
}

/** Apakah principal punya hak owner-level pada tenant (owner | platform_admin). */
export function isTenantOwnerOrAbove(p: Principal): boolean {
  return isPlatformAdmin(p) || p.role === "owner";
}

/**
 * Akses ke tenant tertentu:
 * - platform_admin → tenant mana pun (termasuk null = aksi platform-wide).
 * - selain itu → hanya tenant sendiri.
 */
export function canAccessTenant(p: Principal, tenantId: string | null | undefined): boolean {
  if (isPlatformAdmin(p)) return true;
  return !!tenantId && tenantId === p.tenantId;
}

/**
 * Hak kelola member tenant (invite, ganti role, reset password, hapus):
 * - owner | tenant_admin dari tenant tsb, atau platform_admin (lintas-tenant).
 */
export function canManageTenantMembers(p: Principal, tenantId: string | null | undefined): boolean {
  if (isPlatformAdmin(p)) return true;
  if (!tenantId || tenantId !== p.tenantId) return false;
  return p.role === "owner" || p.role === "tenant_admin";
}

export interface SessionLike {
  user?: {
    id?: string;
    email?: string | null;
    name?: string | null;
    role?: string | null;
    tenantId?: string | null;
    impersonatedTenantId?: string | null;
    originalAdminRole?: string | null;
  } | null;
}

/** Parse session NextAuth → Principal (null bila tidak ada user). */
export function parsePrincipal(session: SessionLike | null): Principal | null {
  const u = session?.user;
  if (!u?.id) return null;
  return {
    id: u.id,
    email: u.email ?? null,
    name: u.name ?? null,
    role: normalizeRole(u.role),
    tenantId: u.tenantId ?? "",
    impersonatedTenantId: u.impersonatedTenantId ?? null,
    originalAdminRole: u.originalAdminRole ? normalizeRole(u.originalAdminRole) : null,
  };
}

/** Response baku 401 (konsisten dengan pesan yang dipakai route existing). */
export function unauthorized(): Response {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

/** Response baku 403 (konsisten dengan pesan yang dipakai route existing). */
export function forbidden(message = "Forbidden"): Response {
  return Response.json({ error: message }, { status: 403 });
}

export type InboxScope = "all" | "team" | "assigned_only" | "mine_only";

// Semua nilai InboxScope yang valid (dipakai validasi API & cache).
export const INBOX_SCOPES: InboxScope[] = ["all", "team", "assigned_only", "mine_only"];

/**
 * Hak kelola pengaturan inbox omnichannel (channel, tim, agent scope, auto-reply):
 * - owner | tenant_admin dari tenant tsb, atau platform_admin (lintas-tenant).
 */
export function canManageInboxSettings(p: Principal, tenantId: string | null | undefined): boolean {
  return canManageTenantMembers(p, tenantId);
}

/**
 * Hak melihat percakapan di multi-agent inbox berdasarkan tenant, role, dan InboxScope:
 * - platform_admin → semua percakapan.
 * - lintas-tenant → selalu false.
 * - owner | tenant_admin | scope "all" → semua percakapan milik tenant.
 * - scope "mine_only" → hanya percakapan yang assigned ke principal.
 * - percakapan unassigned atau assigned ke principal → true (assigned_only).
 * - scope "team" → true bila percakapan terhubung ke salah satu teamIds milik principal.
 */
export function canViewConversation(
  p: Principal,
  scope: InboxScope,
  conv: { tenantId: string; assignedAgentId: string | null; teamId: string | null },
  memberTeamIds: string[],
): boolean {
  if (isPlatformAdmin(p)) return true;
  if (conv.tenantId !== p.tenantId) return false;
  if (p.role === "owner" || p.role === "tenant_admin" || p.role === "supervisor" || scope === "all") return true;
  // "mine_only": operator hanya melihat percakapan yang ditugaskan kepadanya.
  if (scope === "mine_only") return conv.assignedAgentId === p.id;
  if (conv.assignedAgentId === null || conv.assignedAgentId === p.id) return true;
  if (scope === "team" && conv.teamId && memberTeamIds.includes(conv.teamId)) return true;
  return false;
}

export type Permission =
  | "inbox:read"
  | "inbox:reply"
  | "inbox:assign"
  | "inbox:manage"
  | "template:create_personal"
  | "template:publish_shared"
  | "template:view_all"
  | "template:manage_any"
  | "bot:manage"
  | "livechat:manage"
  | "members:manage"
  | "labels:manage"
  | "messages:manage"
  | "leads:manage"
  | "devices:manage"
  | "campaigns:manage"
  | "email:send";

// Least privilege: member (operator) hanya mendapat izin kerja inbox harian.
// Izin pengelolaan (bot, devices, campaigns, pesan massal, email, label) hanya
// untuk supervisor ke atas; pengaturan admin tenant untuk tenant_admin/owner.
const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  member: new Set<Permission>([
    "inbox:read",
    "inbox:reply",
    "inbox:assign",
    "template:create_personal",
  ]),
  supervisor: new Set<Permission>([
    "inbox:read",
    "inbox:reply",
    "inbox:assign",
    "inbox:manage",
    "template:create_personal",
    "template:publish_shared",
    "template:view_all",
    "template:manage_any",
    "bot:manage",
    "labels:manage",
    "messages:manage",
    "leads:manage",
  ]),
  tenant_admin: new Set<Permission>([
    "inbox:read",
    "inbox:reply",
    "inbox:assign",
    "inbox:manage",
    "template:create_personal",
    "template:publish_shared",
    "template:view_all",
    "template:manage_any",
    "bot:manage",
    "livechat:manage",
    "members:manage",
    "labels:manage",
    "messages:manage",
    "leads:manage",
    "devices:manage",
    "campaigns:manage",
    "email:send",
  ]),
  owner: new Set<Permission>([
    "inbox:read",
    "inbox:reply",
    "inbox:assign",
    "inbox:manage",
    "template:create_personal",
    "template:publish_shared",
    "template:view_all",
    "template:manage_any",
    "bot:manage",
    "livechat:manage",
    "members:manage",
    "labels:manage",
    "messages:manage",
    "leads:manage",
    "devices:manage",
    "campaigns:manage",
    "email:send",
  ]),
  platform_admin: new Set<Permission>([
    "inbox:read",
    "inbox:reply",
    "inbox:assign",
    "inbox:manage",
    "template:create_personal",
    "template:publish_shared",
    "template:view_all",
    "template:manage_any",
    "bot:manage",
    "livechat:manage",
    "members:manage",
    "labels:manage",
    "messages:manage",
    "leads:manage",
    "devices:manage",
    "campaigns:manage",
    "email:send",
  ]),
};

/** Cek izin granular pada role principal. */
export function hasPermission(p: Principal, perm: Permission): boolean {
  return ROLE_PERMISSIONS[p.role]?.has(perm) ?? false;
}

/** Apakah principal adalah supervisor atau lebih tinggi. */
export function isSupervisorOrAbove(p: Principal): boolean {
  return roleAtLeast(p.role, "supervisor");
}

/**
 * Hak melihat template pesan cepat (CannedResponse):
 * - Lintas-tenant → false (kecuali platform_admin).
 * - supervisor | tenant_admin | owner | platform_admin (`template:view_all`) → semua template tenant.
 * - member → hanya template `shared` atau template `personal` miliknya (`createdBy === p.id`).
 */
export function canViewCannedResponse(
  p: Principal,
  tpl: { tenantId: string; scope?: string | null; createdBy?: string | null },
): boolean {
  if (isPlatformAdmin(p)) return true;
  if (!canAccessTenant(p, tpl.tenantId)) return false;
  if (hasPermission(p, "template:view_all")) return true;
  return tpl.scope === "shared" || tpl.createdBy === p.id;
}

/**
 * Hak menghapus / mengubah template pesan cepat milik tenant:
 * - Lintas-tenant → false (kecuali platform_admin).
 * - `template:manage_any` (supervisor+) → boleh hapus template mana pun di tenant.
 * - member → HANYA boleh hapus template `personal` miliknya sendiri (`createdBy === p.id`).
 */
export function canDeleteCannedResponse(
  p: Principal,
  tpl: { tenantId: string; scope?: string | null; createdBy?: string | null },
): boolean {
  if (isPlatformAdmin(p)) return true;
  if (!canAccessTenant(p, tpl.tenantId)) return false;
  if (hasPermission(p, "template:manage_any")) return true;
  return tpl.scope === "personal" && tpl.createdBy === p.id;
}
