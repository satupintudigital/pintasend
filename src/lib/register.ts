// ─── Registrasi publik tenant owner (self-serve) ───────────────────────────
// Membuat Tenant (activatedAt NULL = pending) + User role owner, ditulis ke
// Neon (source of truth) lalu di-clone ke D1 (auth). TenantBalance di-init 0.
// Email sambutan best-effort (tidak menggagalkan registrasi).
//
// Mode demo (`{ demo: true }`): Tenant langsung aktif dengan paket "Demo 14
// Hari" (planId DEMO_PLAN_ID), trialEndsAt = sekarang + 14 hari. Limit paket
// (2 device, 1 user, 100 MAU, 50 kontak, tanpa batas chat bulanan,
// maks. 50 balasan AI/hari) berlaku
// otomatis lewat Plan.

import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { uuidv7 } from "@/lib/uuidv7";
import { createUser } from "@/lib/authStore";
import { sendWelcomeEmail } from "@/lib/email";
import { DEMO_PLAN_ID, demoEndsAt } from "@/lib/demoTrial";
import { normalizeCatalogScope, type CatalogScope } from "@/lib/catalog";

export { DEMO_PLAN_ID, DEMO_TRIAL_DAYS, demoEndsAt } from "@/lib/demoTrial";

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  tenantName: string;
  catalogScope?: CatalogScope;
}

export interface RegisterOptions {
  demo?: boolean;
  now?: Date;
  /** Pemilik menyetujui Syarat & Ketentuan (wajib untuk akun demo). */
  termsAccepted?: boolean;
  /** Versi TOS yang disetujui, disimpan sebagai bukti persetujuan. */
  termsVersion?: string;
}

export class EmailAlreadyTakenError extends Error {
  constructor(email: string) {
    super(`Email ${email} sudah terdaftar`);
    this.name = "EmailAlreadyTakenError";
  }
}

export function validateRegisterInput(input: RegisterInput): string | null {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const tenantName = input.tenantName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Format email tidak valid";
  if (name.length < 1 || name.length > 100) return "Nama harus 1..100 karakter";
  if (tenantName.length < 3 || tenantName.length > 100) return "Nama tenant harus 3..100 karakter";
  if (input.password.length < 8) return "Password minimal 8 karakter";
  return null;
}

/**
 * Daftarkan owner + tenant baru. Default: pending (activatedAt NULL).
 * Mode demo: paket Demo + langsung aktif + trialEndsAt 14 hari.
 * Neon source of truth → D1 clone. Email duplikat (Neon unique) →
 * EmailAlreadyTakenError; tenant orphan di-rollback seperti createUserWithTenant.
 */
export async function registerTenantOwner(
  input: RegisterInput,
  opts?: RegisterOptions,
): Promise<{ tenantId: string; userId: string }> {
  const email = input.email.trim().toLowerCase();
  const tenantName = input.tenantName.trim();
  const name = input.name.trim();
  const demo = opts?.demo === true;
  const now = opts?.now ?? new Date();
  const catalogScope = normalizeCatalogScope(input.catalogScope);

  const tenantId = uuidv7();
  const passwordHash = bcrypt.hashSync(input.password, 10);

  // Cek duplikat email (Neon = source of truth).
  const existing = await query<{ id: string }>('SELECT id FROM "User" WHERE email = $1', [email]);
  if (existing.length > 0) throw new EmailAlreadyTakenError(email);

  const trialEndsAt = demo ? demoEndsAt(now) : null;
  const activatedAt = demo ? now.toISOString() : null;
  const termsAcceptedAt = opts?.termsAccepted ? now.toISOString() : null;
  const termsVersion = opts?.termsAccepted ? (opts.termsVersion ?? null) : null;

  let userId = "";
  try {
    if (demo) {
      await query(
        'INSERT INTO "Tenant" (id, name, "planId", "planAssignedAt", "activatedAt", "trialEndsAt", "catalogScope", "termsAcceptedAt", "termsVersion") ' +
          "VALUES ($1, $2, $3, now(), now(), $4, $5, $6, $7)",
        [tenantId, tenantName, DEMO_PLAN_ID, trialEndsAt, catalogScope, termsAcceptedAt, termsVersion],
      );
    } else if (termsAcceptedAt) {
      await query(
        'INSERT INTO "Tenant" (id, name, "catalogScope", "termsAcceptedAt", "termsVersion") ' +
          "VALUES ($1, $2, $3, $4, $5)",
        [tenantId, tenantName, catalogScope, termsAcceptedAt, termsVersion],
      );
    } else {
      await query(
        'INSERT INTO "Tenant" (id, name, "catalogScope") VALUES ($1, $2, $3)',
        [tenantId, tenantName, catalogScope],
      );
    }
    const user = await createUser({
      tenantId,
      email,
      name,
      passwordHash,
      role: "owner",
    });
    userId = user.id;
  } catch (e) {
    if (!(e instanceof EmailAlreadyTakenError)) {
      await query('DELETE FROM "Tenant" WHERE id = $1', [tenantId]).catch(() => {});
    }
    throw e;
  }

  // Inisialisasi saldo + clone tenant ke D1 (pending → activatedAt NULL;
  // demo → activatedAt + trialEndsAt terisi).
  await query(
    'INSERT INTO "TenantBalance" ("tenantId", balance) VALUES ($1, 0) ON CONFLICT ("tenantId") DO NOTHING',
    [tenantId],
  ).catch(() => {});
  await queryD1(
    "INSERT OR REPLACE INTO Tenant (id, name, suspendedAt, activatedAt, trialEndsAt, planId, aiSpendCapIdr) VALUES (?, ?, NULL, ?, ?, ?, NULL)",
    [tenantId, tenantName, activatedAt, trialEndsAt, demo ? DEMO_PLAN_ID : null],
  ).catch((e) => console.error("register: clone tenant D1 gagal:", e));

  await sendWelcomeEmail({ email, name });

  return { tenantId, userId };
}
