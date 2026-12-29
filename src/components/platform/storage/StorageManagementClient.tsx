"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowsLeftRight, HardDrives } from "@phosphor-icons/react";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import { formatBytes, formatNumber } from "@/lib/format";
import {
  StorageMigrationsTab,
  type MigrationJobItem,
} from "./StorageMigrationsTab";
import {
  StorageProvidersTab,
  type StorageProviderItem,
} from "./StorageProvidersTab";

type StorageTab = "providers" | "migrations";

const TABS: ReadonlyArray<{ id: StorageTab; label: string }> = [
  { id: "providers", label: "Provider S3" },
  { id: "migrations", label: "Migrasi Batch" },
];

export function StorageManagementClient() {
  const [tab, setTab] = useState<StorageTab>("providers");
  const [providers, setProviders] = useState<StorageProviderItem[]>([]);
  const [jobs, setJobs] = useState<MigrationJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [provRes, migRes] = await Promise.all([
        fetch("/api/platform/storage/providers", { cache: "no-store" }),
        fetch("/api/platform/storage/migrations?limit=100", { cache: "no-store" }),
      ]);

      const provData = (await provRes.json().catch(() => ({}))) as {
        error?: string;
        providers?: StorageProviderItem[];
      };
      const migData = (await migRes.json().catch(() => ({}))) as {
        error?: string;
        jobs?: MigrationJobItem[];
      };

      if (!provRes.ok) {
        throw new Error(provData.error ?? "Gagal memuat daftar provider storage.");
      }
      if (!migRes.ok) {
        throw new Error(migData.error ?? "Gagal memuat daftar job migrasi.");
      }

      setProviders(provData.providers ?? []);
      setJobs(migData.jobs ?? []);
      setLastUpdated(new Date());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data storage platform.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (TABS.some((t) => t.id === hash)) setTab(hash as StorageTab);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [provRes, migRes] = await Promise.all([
          fetch("/api/platform/storage/providers", { cache: "no-store" }),
          fetch("/api/platform/storage/migrations?limit=100", { cache: "no-store" }),
        ]);

        const provData = (await provRes.json().catch(() => ({}))) as {
          error?: string;
          providers?: StorageProviderItem[];
        };
        const migData = (await migRes.json().catch(() => ({}))) as {
          error?: string;
          jobs?: MigrationJobItem[];
        };

        if (!provRes.ok) {
          throw new Error(provData.error ?? "Gagal memuat daftar provider storage.");
        }
        if (!migRes.ok) {
          throw new Error(migData.error ?? "Gagal memuat daftar job migrasi.");
        }

        if (active) {
          setProviders(provData.providers ?? []);
          setJobs(migData.jobs ?? []);
          setError(null);
          setLastUpdated(new Date());
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Gagal memuat data storage platform.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  function selectTab(next: StorageTab) {
    setTab(next);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${next}`);
    }
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === "Home") nextIdx = 0;
    else nextIdx = buttons.length - 1;
    const target = buttons[nextIdx];
    target?.focus();
    const id = target?.dataset.tab as StorageTab | undefined;
    if (id) selectTab(id);
  }

  const summary = useMemo(() => {
    const defaultProvider = providers.find((p) => p.isDefault) ?? null;
    const activeCount = providers.filter((p) => p.isActive).length;
    const totalAssets = providers.reduce((acc, p) => acc + (p.assetCount ?? 0), 0);
    const totalBytes = providers.reduce((acc, p) => acc + (p.totalBytes ?? 0), 0);
    const activeMigrations = jobs.filter(
      (j) => j.status === "pending" || j.status === "running" || j.status === "paused",
    ).length;
    return { defaultProvider, activeCount, totalAssets, totalBytes, activeMigrations };
  }, [providers, jobs]);

  return (
    <div className="space-y-6">
      {error ? <ErrorBanner message={error} onRetry={() => void loadAll()} /> : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/30">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-fg-muted">
            <StatusPulseDot
              tone={summary.defaultProvider ? "success" : "neutral"}
              size="sm"
              active={Boolean(summary.defaultProvider)}
            />
            Default Aktif
          </p>
          <p className="mt-1.5 truncate text-sm font-semibold text-fg">
            {summary.defaultProvider?.name ?? "-"}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
            {summary.defaultProvider?.kind === "s3_compatible"
              ? "S3-Compatible"
              : summary.defaultProvider
                ? "R2 Binding"
                : "-"}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/30">
          <p className="font-mono text-[11px] uppercase tracking-wider text-fg-muted">
            Provider Aktif
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-fg">
            <AnimatedCounter value={summary.activeCount} format={formatNumber} />
            <span className="ml-1.5 text-sm font-normal text-fg-muted">
              / {formatNumber(providers.length)}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/30">
          <p className="font-mono text-[11px] uppercase tracking-wider text-fg-muted">
            Total Aset Media
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-fg">
            <AnimatedCounter value={summary.totalAssets} format={formatNumber} />
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-fg-muted tabular-nums">
            {formatBytes(summary.totalBytes)}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent/30">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-fg-muted">
            {summary.activeMigrations > 0 && <StatusPulseDot tone="info" size="sm" />}
            Job Migrasi Aktif
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums text-fg">
            <AnimatedCounter value={summary.activeMigrations} format={formatNumber} />
            <span className="ml-1.5 text-sm font-normal text-fg-muted">
              / {formatNumber(jobs.length)} job
            </span>
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Manajemen storage"
        onKeyDown={handleTabKeyDown}
        className="inline-flex rounded-full border border-line bg-surface-2 p-1"
      >
        <button
          id="tab-providers"
          data-tab="providers"
          type="button"
          role="tab"
          aria-selected={tab === "providers"}
          onClick={() => selectTab("providers")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
            tab === "providers"
              ? "bg-surface text-fg shadow-sm"
              : "text-fg-muted hover:text-fg"
          }`}
        >
          <HardDrives size={16} weight={tab === "providers" ? "duotone" : "regular"} />
          Provider S3
        </button>
        <button
          id="tab-migrations"
          data-tab="migrations"
          type="button"
          role="tab"
          aria-selected={tab === "migrations"}
          onClick={() => selectTab("migrations")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
            tab === "migrations"
              ? "bg-surface text-fg shadow-sm"
              : "text-fg-muted hover:text-fg"
          }`}
        >
          <ArrowsLeftRight
            size={16}
            weight={tab === "migrations" ? "duotone" : "regular"}
          />
          Migrasi Batch
        </button>
      </div>

      {tab === "providers" ? (
        <StorageProvidersTab
          providers={providers}
          loading={loading}
          lastUpdated={lastUpdated}
          onRefresh={loadAll}
        />
      ) : (
        <StorageMigrationsTab
          providers={providers}
          jobs={jobs}
          loading={loading}
          lastUpdated={lastUpdated}
          onRefresh={loadAll}
        />
      )}
    </div>
  );
}
