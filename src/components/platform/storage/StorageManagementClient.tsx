"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowsLeftRight, HardDrives } from "@phosphor-icons/react";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import {
  StorageMigrationsTab,
  type MigrationJobItem,
} from "./StorageMigrationsTab";
import {
  StorageProvidersTab,
  type StorageProviderItem,
} from "./StorageProvidersTab";

type StorageTab = "providers" | "migrations";

export function StorageManagementClient() {
  const [tab, setTab] = useState<StorageTab>("providers");
  const [providers, setProviders] = useState<StorageProviderItem[]>([]);
  const [jobs, setJobs] = useState<MigrationJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [provRes, migRes] = await Promise.all([
        fetch("/api/platform/storage/providers", { cache: "no-store" }),
        fetch("/api/platform/storage/migrations?limit=50", { cache: "no-store" }),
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
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data storage platform.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [provRes, migRes] = await Promise.all([
          fetch("/api/platform/storage/providers", { cache: "no-store" }),
          fetch("/api/platform/storage/migrations?limit=50", { cache: "no-store" }),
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

  return (
    <div className="space-y-6">
      {error ? <ErrorBanner message={error} onRetry={() => void loadAll()} /> : null}

      <div
        role="tablist"
        aria-label="Manajemen storage"
        className="inline-flex rounded-full border border-line bg-surface-2 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "providers"}
          onClick={() => setTab("providers")}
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
          type="button"
          role="tab"
          aria-selected={tab === "migrations"}
          onClick={() => setTab("migrations")}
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
          onRefresh={loadAll}
        />
      ) : (
        <StorageMigrationsTab
          providers={providers}
          jobs={jobs}
          loading={loading}
          onRefresh={loadAll}
        />
      )}
    </div>
  );
}
