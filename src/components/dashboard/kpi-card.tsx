import * as React from "react";
import Link from "next/link";

export interface KpiCardProps {
  title: string;
  value: string | number | null | undefined;
  unit?: string;
  icon: React.ReactNode;
  description?: string;
  badge?: {
    label: string;
    tone?: "neutral" | "success" | "warning" | "danger" | "accent";
  };
  highlighted?: boolean;
  loading?: boolean;
  emptyLabel?: string;
  tooltip?: string;
  href?: string;
  hasPermission?: boolean;
}

/**
 * Indicador KPI fiel à referência `08_DETALHE_KPIS.png`.
 * - Título completo em Inter 500 sem truncamento (`...`) nem ícones roubando largura.
 * - Ícone grande (~24px) em poço lilás 44×44px, número tabular em Sora 600 e pílula semântica ao lado.
 */
export function KpiCard({
  title,
  value,
  unit,
  icon,
  badge,
  highlighted = false,
  loading = false,
  emptyLabel = "Sem dados",
  tooltip,
  href,
  hasPermission = true,
}: KpiCardProps) {
  if (!hasPermission) {
    return null;
  }

  const hasValue = value !== null && value !== undefined && value !== "";

  const badgeToneClasses: Record<
    NonNullable<NonNullable<KpiCardProps["badge"]>["tone"]>,
    string
  > = {
    neutral:
      "bg-[var(--de-surface-raised)] text-[var(--de-text-muted)] border border-[var(--de-border)]",
    success:
      "bg-[var(--de-positive-bg)] text-[var(--de-positive)] border border-transparent",
    warning:
      "bg-[var(--de-warning-bg)] text-[var(--de-warning)] border border-transparent",
    danger:
      "bg-[var(--de-negative-bg)] text-[var(--de-negative)] border border-transparent",
    accent:
      "bg-[var(--de-info-bg)] text-[var(--de-info)] border border-transparent",
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label={`Carregando indicador ${title}`}
        className="de-card de-kpi flex flex-col justify-between animate-pulse"
      >
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-[13px] bg-[var(--de-surface-raised)] shrink-0" />
          <div className="h-4 w-28 rounded bg-[var(--de-surface-raised)]" />
        </div>
        <div className="flex items-center justify-between gap-2 mt-4">
          <div className="h-8 w-20 rounded bg-[var(--de-surface-raised)]" />
          <div className="h-6 w-16 rounded-full bg-[var(--de-surface-raised)]" />
        </div>
      </div>
    );
  }

  const surfaceClass = highlighted
    ? "de-card de-kpi de-kpi-highlighted"
    : "de-card de-kpi hover:border-[var(--de-border-strong)]";

  return (
    <article
      data-kpi-card="true"
      title={tooltip}
      className={`${surfaceClass} relative flex flex-col justify-between transition-colors`}
    >
      {href && (
        <Link
          href={href}
          prefetch={false}
          aria-label={`Abrir ${title}`}
          className="absolute inset-0 z-[1] rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--de-focus)]"
        />
      )}

      <div className="relative z-10 flex items-center gap-3.5 min-w-0 pointer-events-none">
        <span
          className="w-11 h-11 rounded-[13px] flex items-center justify-center shrink-0 border border-[var(--de-accent)]/25 bg-[var(--de-accent-soft)]/15 text-[var(--de-accent)] dark:bg-[#B78BFF]/15 dark:text-[#D5B8FF]"
          aria-hidden="true"
        >
          {icon}
        </span>
        <h3 className="font-sans text-[14.5px] font-medium leading-[1.3] text-[var(--de-text-secondary)]">
          {title}
        </h3>
      </div>

      <div className="relative z-10 mt-5 flex items-baseline justify-between gap-2.5 flex-wrap pointer-events-none">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="de-kpi-value text-[var(--de-text)]">
            {hasValue ? value : emptyLabel}
          </span>
          {hasValue && unit && (
            <span className="text-[13px] font-normal text-[var(--de-text-muted)]">
              {unit}
            </span>
          )}
        </div>

        {badge && (
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11.5px] font-medium leading-none whitespace-nowrap tabular-nums ${
              badgeToneClasses[badge.tone || "neutral"]
            }`}
          >
            {badge.label}
          </span>
        )}
      </div>
    </article>
  );
}
