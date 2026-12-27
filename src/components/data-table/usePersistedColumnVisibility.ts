"use client";

import { useCallback, useEffect, useState } from "react";
import type { ColumnVisibilityState, Updater } from "@tanstack/react-table";
import {
  columnVisibilityStorageKey,
  parseVisibilityState,
  serializeVisibilityState,
} from "./tableState";

export function usePersistedColumnVisibility(tableId: string) {
  const storageKey = columnVisibilityStorageKey(tableId);
  const [columnVisibility, setColumnVisibilityState] = useState<ColumnVisibilityState>({});

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        // Hydrate client-only localStorage after mount to avoid SSR mismatch
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setColumnVisibilityState(parseVisibilityState(saved));
      }
    } catch {
      // Ignore storage access errors (private browsing, sandboxed iframe)
    }
  }, [storageKey]);

  const setColumnVisibility = useCallback(
    (updater: Updater<ColumnVisibilityState>) => {
      setColumnVisibilityState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        try {
          window.localStorage.setItem(storageKey, serializeVisibilityState(next));
        } catch {
          // Ignore quota or storage errors
        }
        return next;
      });
    },
    [storageKey],
  );

  const resetColumnVisibility = useCallback(() => {
    setColumnVisibilityState({});
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  }, [storageKey]);

  return {
    columnVisibility,
    setColumnVisibility,
    resetColumnVisibility,
  };
}
