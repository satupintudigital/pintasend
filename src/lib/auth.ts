import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";
import { cookies } from "next/headers";

declare module "next-auth" {
  interface User {
    role?: string;
    tenantId?: string;
    impersonatedTenantId?: string | null;
    originalAdminRole?: string | null;
  }
  interface Session {
    user: {
      id: string;
      role: string;
      tenantId: string;
      trialExpired?: boolean;
      impersonatedTenantId?: string | null;
      originalAdminRole?: string | null;
    } & DefaultSession["user"];
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const user = await queryD1One<{
          id: string;
          tenantId: string;
          email: string;
          name: string;
          passwordHash: string;
          role: string;
          suspendedAt: string | null;
        }>(
          "SELECT u.id, u.tenantId, u.email, u.name, u.passwordHash, u.role, t.suspendedAt " +
            "FROM User u LEFT JOIN Tenant t ON u.tenantId = t.id WHERE u.email = ?",
          [email],
        );
        if (!user) return null;
        if (user.suspendedAt) return null;

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          tenantId: user.tenantId,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role ?? "owner";
        token.tenantId = user.tenantId;
      }
      // Re-validasi status tenant tiap refresh JWT agar suspensi dicabut segera,
      // tidak menunggu JWT kadaluarsa (default 30 hari).
      if (token.tenantId) {
        try {
          let suspendedAt: string | null | undefined;
          let trialEndsAt: string | null | undefined;
          let found = false;
          try {
            const d1Tenant = await queryD1One<{ suspendedAt: string | null; trialEndsAt?: string | null }>(
              "SELECT suspendedAt, trialEndsAt FROM Tenant WHERE id = ?",
              [token.tenantId],
            );
            if (d1Tenant) {
              suspendedAt = d1Tenant.suspendedAt;
              trialEndsAt = d1Tenant.trialEndsAt ?? null;
              found = true;
            }
          } catch {
            found = false;
          }
          if (!found) {
            const tenant = await queryOne<{ suspendedAt: string | null; trialEndsAt?: string | null }>(
              'SELECT "suspendedAt", "trialEndsAt" FROM "Tenant" WHERE id = $1',
              [token.tenantId],
            );
            suspendedAt = tenant?.suspendedAt;
            trialEndsAt = tenant?.trialEndsAt ?? null;
          }
          token.trialExpired = Boolean(
            trialEndsAt && new Date(trialEndsAt).getTime() <= Date.now(),
          );
          if (suspendedAt) {
            token.suspended = true;
            token.tenantId = null;
            token.role = null;
            token.trialExpired = false;
          }
        } catch {
          // Jika DB tidak bisa di-query pada refresh, jangan tutup akses sepenuhnya;
          // token tetap berlaku hingga refresh berikutnya.
        }
      }
      // Check cookies for impersonation if request context allows
      try {
        const cookieStore = await cookies();
        const impCookie = cookieStore.get("impersonatedTenantId")?.value;
        const origRole = (token.originalAdminRole as string) || (token.role === "platform_admin" ? "platform_admin" : null);

        if (origRole === "platform_admin" || token.role === "platform_admin") {
          if (impCookie) {
            if (!token.originalTenantId) {
              token.originalTenantId = token.tenantId;
            }
            token.impersonatedTenantId = impCookie;
            token.originalAdminRole = "platform_admin";
            token.tenantId = impCookie;
            token.role = "owner"; // impersonated tenant owner view
          } else {
            // Restore original platform_admin role and tenantId when cookie is deleted or expired
            token.impersonatedTenantId = null;
            if (token.originalAdminRole === "platform_admin") {
              token.role = "platform_admin";
            }
            if (token.originalTenantId) {
              token.tenantId = token.originalTenantId;
            }
            token.originalAdminRole = null;
            token.originalTenantId = null;
          }
        }
      } catch {
        // cookies not available in certain contexts
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = (token.impersonatedTenantId ? "owner" : token.role) as string;
        session.user.tenantId = (token.impersonatedTenantId || token.tenantId) as string;
        session.user.trialExpired = Boolean(token.trialExpired);
        session.user.impersonatedTenantId = token.impersonatedTenantId as string | null;
        session.user.originalAdminRole = token.originalAdminRole as string | null;
      }
      return session;
    },
  },
});
