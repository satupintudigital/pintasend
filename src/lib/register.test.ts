import { describe, it, expect, vi, beforeEach } from "vitest";
import { registerTenantOwner, validateRegisterInput, EmailAlreadyTakenError } from "./register";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { createUser } from "@/lib/authStore";
import { sendWelcomeEmail } from "@/lib/email";

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
  queryOne: vi.fn(async () => undefined),
}));
vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn(async () => []),
  changesD1: vi.fn(async () => 1),
  queryD1One: vi.fn(async () => undefined),
}));
vi.mock("@/lib/authStore", () => ({
  createUser: vi.fn(async () => ({ id: "user-1" })),
}));
vi.mock("@/lib/tenantStore", () => ({
  syncTenantD1: vi.fn(async () => true),
}));
vi.mock("@/lib/email", () => ({
  sendWelcomeEmail: vi.fn(async () => {}),
}));

const q = query as unknown as ReturnType<typeof vi.fn>;
const d1q = queryD1 as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  q.mockReset();
  q.mockImplementation(async () => []);
  d1q.mockReset();
  d1q.mockImplementation(async () => []);
});

describe("validateRegisterInput", () => {
  it("validasi email/password/nama/tenant", () => {
    expect(validateRegisterInput({ name: "A", email: "a@b.id", password: "password123", tenantName: "PT X" })).toBeNull();
    expect(validateRegisterInput({ name: "A", email: "bad", password: "password123", tenantName: "PT X" })).toContain("email");
    expect(validateRegisterInput({ name: "A", email: "a@b.id", password: "short", tenantName: "PT X" })).toContain("Password");
    expect(validateRegisterInput({ name: "A", email: "a@b.id", password: "password123", tenantName: "X" })).toContain("tenant");
  });
});

describe("registerTenantOwner", () => {
  it("email duplikat → EmailAlreadyTakenError (tenant tidak dibuat)", async () => {
    q.mockImplementationOnce(async () => [{ id: "u1" }]); // SELECT duplikat
    await expect(
      registerTenantOwner({ name: "A", email: "a@b.id", password: "password123", tenantName: "PT X" }),
    ).rejects.toBeInstanceOf(EmailAlreadyTakenError);
    expect(q.mock.calls[0][0]).toContain('SELECT id FROM "User" WHERE email');
  });

  it("registrasi sukses: tenant + user (Neon+D1) + TenantBalance + email", async () => {
    q.mockImplementation(async () => []); // SELECT duplikat → kosong → proceed
    const res = await registerTenantOwner({ name: "Alice", email: "alice@b.id", password: "password123", tenantName: "PT Alice" });
    expect(res.tenantId).toBeTruthy();
    expect(res.userId).toBe("user-1");

    // INSERT Tenant (setelah SELECT cek duplikat)
    const tenantSql = q.mock.calls[1][0] as string;
    expect(tenantSql).toContain('INSERT INTO "Tenant"');
    // createUser dipanggil role owner
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ role: "owner", email: "alice@b.id" }));
    // TenantBalance init 0 (query terakhir)
    const balanceSql = q.mock.calls[q.mock.calls.length - 1][0] as string;
    expect(balanceSql).toContain('INSERT INTO "TenantBalance"');
    // Clone tenant ke D1 (activatedAt null — hardcoded NULL dalam SQL)
    const d1Sql = d1q.mock.calls[0][0] as string;
    expect(d1Sql).toContain("INSERT OR REPLACE INTO Tenant");
    expect(d1Sql).toContain("activatedAt");
    expect(d1q.mock.calls[0][1]).toEqual([res.tenantId, "PT Alice", null, null, null]);
    // Email sambutan best-effort
    expect(sendWelcomeEmail).toHaveBeenCalledWith({ email: "alice@b.id", name: "Alice" });
  });

  it("registrasi demo: paket Demo + langsung aktif + trialEndsAt 14 hari", async () => {
    q.mockImplementation(async () => []);
    const now = new Date("2026-12-21T00:00:00.000Z");
    const res = await registerTenantOwner(
      { name: "Demo", email: "demo@b.id", password: "password123", tenantName: "PT Demo" },
      { demo: true, now },
    );
    expect(res.tenantId).toBeTruthy();
    const tenantSql = q.mock.calls[1][0] as string;
    const tenantParams = q.mock.calls[1][1] as unknown[];
    expect(tenantSql).toContain('INSERT INTO "Tenant"');
    expect(tenantSql).toContain('"planId"');
    expect(tenantSql).toContain('"trialEndsAt"');
    expect(tenantParams[2]).toBe("00000000-0000-7000-8000-000000000104");
    expect(tenantParams[3]).toBe("2027-01-04T00:00:00.000Z");
    expect(tenantParams[4]).toBe("umkm");
    const d1Params = d1q.mock.calls[0][1] as unknown[];
    expect(d1Params[0]).toBe(res.tenantId);
    expect(d1Params[2]).toBe(now.toISOString());
    expect(d1Params[3]).toBe("2027-01-04T00:00:00.000Z");
  });

  it("registrasi demo menyimpan bukti persetujuan TOS (waktu + versi)", async () => {
    q.mockImplementation(async () => []);
    const now = new Date("2027-01-02T00:00:00.000Z");
    await registerTenantOwner(
      { name: "Demo", email: "demo2@b.id", password: "password123", tenantName: "PT Demo" },
      { demo: true, now, termsAccepted: true, termsVersion: "2027-01-02" },
    );
    const tenantSql = q.mock.calls[1][0] as string;
    const tenantParams = q.mock.calls[1][1] as unknown[];
    expect(tenantSql).toContain('"termsAcceptedAt"');
    expect(tenantSql).toContain('"termsVersion"');
    expect(tenantParams[5]).toBe(now.toISOString());
    expect(tenantParams[6]).toBe("2027-01-02");
  });

  it("registrasi kampus menyimpan catalogScope = 'campus'", async () => {
    q.mockImplementation(async () => []);
    await registerTenantOwner(
      {
        name: "PMB",
        email: "pmb@univ.ac.id",
        password: "password123",
        tenantName: "Universitas Contoh",
        catalogScope: "campus",
      },
      { demo: true },
    );
    const tenantSql = q.mock.calls[1][0] as string;
    const tenantParams = q.mock.calls[1][1] as unknown[];
    expect(tenantSql).toContain('"catalogScope"');
    expect(tenantParams[4]).toBe("campus");
  });
});