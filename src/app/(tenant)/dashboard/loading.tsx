export default function DashboardLoading() {
  return (
    <div
      className="de-dashboard"
      role="status"
      aria-live="polite"
      aria-label="Carregando painel operacional"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5 min-w-0">
          <div className="de-skeleton-block h-9 w-52 max-w-full rounded-[12px]" />
          <div className="de-skeleton-block h-4 w-72 max-w-full rounded-lg" />
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="de-skeleton-block h-10 w-36 rounded-full hidden sm:block" />
          <div className="de-skeleton-block h-10 w-32 rounded-full" />
        </div>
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
            <div className="flex items-end justify-between gap-2 pt-2">
              <div className="de-skeleton-block h-9 w-16 rounded-lg" />
              <div className="de-skeleton-block h-6 w-24 rounded-full" />
            </div>
          </div>
        ))}
      </div>

      <div className="de-chart-grid">
        <div className="de-card p-6 min-h-[344px] flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="de-skeleton-block h-5 w-48 rounded-lg" />
            <div className="de-skeleton-block h-3.5 w-64 max-w-full rounded-lg" />
          </div>
          <div className="flex items-end gap-5 h-[190px] pt-6">
            <div className="de-skeleton-block flex-1 h-[82%] rounded-t-[10px]" />
            <div className="de-skeleton-block flex-1 h-[48%] rounded-t-[10px]" />
            <div className="de-skeleton-block flex-1 h-[64%] rounded-t-[10px]" />
          </div>
        </div>

        <div className="de-card p-6 min-h-[344px] flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="de-skeleton-block h-5 w-40 rounded-lg" />
            <div className="de-skeleton-block h-3.5 w-56 max-w-full rounded-lg" />
          </div>
          <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-6">
            <div className="de-skeleton-block w-[160px] h-[160px] rounded-full shrink-0" />
            <div className="w-full space-y-3">
              <div className="de-skeleton-block h-7 w-full rounded-[10px]" />
              <div className="de-skeleton-block h-7 w-full rounded-[10px]" />
              <div className="de-skeleton-block h-7 w-full rounded-[10px]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
