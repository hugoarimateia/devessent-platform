import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";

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
 * Componente reutilizável de Indicador KPI — Redesign Definitivo V4.
 * - Preserva 100% dos dados reais do servidor (nunca inventa métricas).
 * - Card destacado usa `.de-kpi-highlighted` (borda lilás nítida + brilho sutil,
 *   alto contraste em Dark e Light Mode conforme direções 06 e 07).
 */
export function KpiCard({
  title,
  value,
  unit,
  icon,
  description,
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
    neutral: "bg-surface-muted text-foreground-muted border-surface-border",
    success:
      "bg-emerald-500/15 text-[#136E4F] dark:text-[#75D7A7] border-emerald-500/25",
    warning:
      "bg-amber-500/15 text-[#92630A] dark:text-[#F9CC75] border-amber-500/25",
    danger:
      "bg-rose-500/15 text-[#A9364F] dark:text-[#FF8B9B] border-rose-500/25",
    accent:
      "bg-[#713AC7]/15 text-[#713AC7] border-[#713AC7]/30 dark:bg-[#B788FF]/15 dark:text-[#D5B8FF] dark:border-[#B788FF]/30",
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label={`Carregando indicador ${title}`}
        className="rounded-2xl border border-surface-border bg-surface p-5 space-y-3 animate-pulse"
      >
        <div className="flex items-center justify-between">
          <div className="h-3.5 w-24 rounded bg-surface-muted" />
          <div className="h-8 w-8 rounded-xl bg-surface-muted" />
        </div>
        <div className="h-8 w-20 rounded bg-surface-muted" />
        <div className="h-3 w-36 rounded bg-surface-muted" />
      </div>
    );
  }

  const cardSurfaceClasses = highlighted
    ? "de-kpi-highlighted relative rounded-2xl border text-foreground transition-colors"
    : "relative rounded-2xl border border-surface-border bg-surface text-foreground hover:border-accent/45 transition-colors shadow-[var(--shadow-card)]";

  return (
    <article className={`${cardSurfaceClasses} p-5 flex flex-col justify-between gap-3.5`}>
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
              highlighted
                ? "bg-[#713AC7]/15 border-[#713AC7]/30 dark:bg-[#B788FF]/15 dark:border-[#B788FF]/30 text-accent"
                : "bg-surface-muted border-surface-border text-accent"
            }`}
            aria-hidden="true"
          >
            {icon}
          </span>
          <h3 className="text-[13px] font-semibold tracking-tight leading-snug text-foreground-muted truncate">
            {title}
          </h3>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {tooltip && (
            <InfoTooltip
              label={`Mais informações sobre ${title}`}
              content={tooltip}
              className="text-foreground-muted"
            />
          )}
          {href && (
            <Link
              href={href}
              prefetch={false}
              aria-label={`Abrir ${title}`}
              className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      <div className="relative z-10 space-y-2">
        <div className="flex items-baseline flex-wrap gap-2">
          <span className="font-display text-[1.75rem] sm:text-[1.95rem] font-bold tracking-[-0.03em] tabular-nums leading-none text-foreground">
            {hasValue ? value : emptyLabel}
          </span>
          {hasValue && unit && (
            <span className="text-xs font-medium text-foreground-muted">
              {unit}
            </span>
          )}
          {badge && (
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${
                badgeToneClasses[badge.tone || "neutral"]
              }`}
            >
              {badge.label}
            </span>
          )}
        </div>

        {description && (
          <p className="text-[11.5px] leading-snug text-foreground-muted truncate">
            {description}
          </p>
        )}
      </div>
    </article>
  );
}
