"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowRight, CheckCircle } from "@phosphor-icons/react";
import { zodResolver } from "@/components/form";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Field, Input } from "@/components/ui/controls";
import { notify } from "@/lib/notify";

const tenantFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter"),
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi")
    .email("Format email tidak valid")
    .max(120, "Email maksimal 120 karakter"),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter"),
  tenantName: z
    .string()
    .trim()
    .max(80, "Nama tenant maksimal 80 karakter")
    .optional(),
});

type TenantFormValues = z.infer<typeof tenantFormSchema>;

// Provisioning tenant — khusus platform_admin (POST /api/platform/tenants).
export function TenantForm() {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<TenantFormValues>({
    resolver: zodResolver(tenantFormSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      tenantName: "",
    },
  });

  async function onSubmit(values: TenantFormValues) {
    clearErrors("root");
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
          tenantName: (values.tenantName ?? "").trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal membuat tenant";
        setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      notify.success("Tenant berhasil dibuat");
      router.push("/platform/tenants");
      router.refresh();
    } catch {
      const msg = "Terjadi kesalahan jaringan. Coba lagi.";
      setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="rounded-2xl border border-line bg-surface p-6 shadow-[0_40px_100px_-60px_rgba(16,185,129,0.4)] md:p-8"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-emerald-700">
          <CheckCircle size={19} weight="bold" aria-hidden="true" />
        </span>
        <div>
          <p className="font-display text-lg font-semibold tracking-tight">Buat Tenant Baru</p>
          <p className="text-xs text-fg-muted">
            Provisioning khusus platform admin — tiap tenant mendapat owner-nya sendiri.
          </p>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        <Field label="Nama" htmlFor="name" required error={errors.name?.message}>
          <Input
            id="name"
            placeholder="mis. Andi Pratama"
            autoComplete="name"
            invalid={Boolean(errors.name)}
            {...register("name")}
          />
        </Field>

        <Field label="Email" htmlFor="email" required error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            placeholder="nama@email.com"
            autoComplete="email"
            invalid={Boolean(errors.email)}
            {...register("email")}
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          required
          hint="Minimal 8 karakter."
          error={errors.password?.message}
        >
          <Input
            id="password"
            type="password"
            placeholder="Minimal 8 karakter"
            autoComplete="new-password"
            invalid={Boolean(errors.password)}
            {...register("password")}
          />
        </Field>

        <Field
          label="Nama tenant"
          htmlFor="tenantName"
          hint="Opsional — default menggunakan nama owner."
          error={errors.tenantName?.message}
        >
          <Input
            id="tenantName"
            placeholder="mis. Toko Andi"
            maxLength={80}
            invalid={Boolean(errors.tenantName)}
            {...register("tenantName")}
          />
        </Field>
      </div>

      {errors.root?.serverError?.message ? (
        <div className="mt-4">
          <ErrorBanner message={errors.root.serverError.message} />
        </div>
      ) : null}

      <div className="mt-6">
        <Button type="submit" loading={isSubmitting} className="w-full">
          Buat Tenant
          <ArrowRight size={15} weight="bold" aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}
