export default function AdminPlatformLoading() {
  return (
    <div
      className="de-dashboard"
      role="status"
      aria-live="polite"
      aria-label="Carregando console administrativo"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5 min-w-0">
          <div className="de-skeleton-block h-8 w-60 max-w-full rounded-[12px]" />
          <div className="de-skeleton-block h-4 w-72 max-w-full rounded-lg" />
        </div>
        <div className="de-skeleton-block h-10 w-40 rounded-full shrink-0" />
      </div>

      <div className="de-kpi-grid">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="de-card de-kpi flex flex-col justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <div className="de-skeleton-block w-10 h-10 rounded-[12px] shrink-0" />
              <div className="de-skeleton-block h-4 w-28 rounded-lg" />
            </div>
            <div className="de-skeleton-block h-9 w-20 rounded-lg" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="de-card p-6 min-h-[280px] space-y-4">
          <div className="de-skeleton-block h-5 w-44 rounded-lg" />
          <div className="de-skeleton-block h-20 w-full rounded-xl" />
          <div className="de-skeleton-block h-20 w-full rounded-xl" />
        </div>
        <div className="de-card p-6 min-h-[280px] space-y-4">
          <div className="de-skeleton-block h-5 w-48 rounded-lg" />
          <div className="de-skeleton-block h-20 w-full rounded-xl" />
          <div className="de-skeleton-block h-20 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
