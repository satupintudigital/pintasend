export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = "h-4 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`bk-shimmer animate-pulse rounded-lg bg-surface-2 ${className}`}
    />
  );
}

export interface TableSkeletonProps {
  rows?: number;
  columns?: number;
}

export function TableSkeleton({ rows = 5, columns = 4 }: TableSkeletonProps) {
  const rowItems = Array.from({ length: rows }, (_, i) => i);
  const colItems = Array.from({ length: columns }, (_, i) => i);

  return (
    <div
      aria-busy="true"
      aria-label="Memuat tabel"
      className="w-full overflow-hidden rounded-2xl border border-line bg-surface"
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-ink-2">
              {colItems.map((col) => (
                <th key={col} className="px-4 py-3">
                  <Skeleton className="h-3.5 w-20" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rowItems.map((row) => (
              <tr key={row}>
                {colItems.map((col) => (
                  <td key={col} className="px-4 py-3.5">
                    <Skeleton
                      className={`h-4 ${col === 0 ? "w-40" : col === columns - 1 ? "w-16" : "w-28"}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
