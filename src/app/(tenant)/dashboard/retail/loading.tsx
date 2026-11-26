export default function RetailModuleLoading() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label="Carregando módulo Retail"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5 min-w-0">
          <div className="de-skeleton-block h-8 w-56 max-w-full rounded-[12px]" />
          <div className="de-skeleton-block h-4 w-80 max-w-full rounded-lg" />
        </div>
        <div className="de-skeleton-block h-10 w-36 rounded-full shrink-0" />
      </div>

      <div className="de-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="de-skeleton-block h-10 w-64 max-w-full rounded-xl" />
        <div className="flex items-center gap-2.5">
          <div className="de-skeleton-block h-10 w-28 rounded-xl" />
          <div className="de-skeleton-block h-10 w-28 rounded-xl" />
        </div>
      </div>

      <div className="de-card overflow-hidden">
        <div className="p-4 border-b border-[var(--de-border)] grid grid-cols-3 sm:grid-cols-5 gap-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="de-skeleton-block h-4 rounded-md" />
          ))}
        </div>
        <div className="divide-y divide-[var(--de-border)]">
          {Array.from({ length: 5 }).map((_, row) => (
            <div key={row} className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="de-skeleton-block w-10 h-10 rounded-xl shrink-0" />
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="de-skeleton-block h-4 w-44 max-w-full rounded-md" />
                  <div className="de-skeleton-block h-3 w-28 max-w-full rounded-md" />
                </div>
              </div>
              <div className="de-skeleton-block h-6 w-20 rounded-full shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
