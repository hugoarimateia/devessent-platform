import * as React from "react";

export type StatusBadgeVariant = "active" | "suspended" | "pending" | "expired" | "revoked" | "neutral";

interface StatusBadgeProps {
  status: StatusBadgeVariant | string;
  label?: string;
}

const STATUS_CONFIG: Record<
  string,
  {
    defaultLabel: string;
    classes: string;
    dotClass: string;
  }
> = {
  active: {
    defaultLabel: "Ativo",
    classes:
      "bg-emerald-500/15 text-[#136E4F] dark:text-[#75D7A7] border-emerald-500/25",
    dotClass: "bg-[#136E4F] dark:bg-[#75D7A7]",
  },
  suspended: {
    defaultLabel: "Suspenso",
    classes:
      "bg-rose-500/15 text-[#A9364F] dark:text-[#FF8B9B] border-rose-500/25",
    dotClass: "bg-[#A9364F] dark:bg-[#FF8B9B]",
  },
  pending: {
    defaultLabel: "Pendente",
    classes:
      "bg-amber-500/15 text-[#92630A] dark:text-[#F9CC75] border-amber-500/25",
    dotClass: "bg-[#92630A] dark:bg-[#F9CC75]",
  },
  expired: {
    defaultLabel: "Expirado",
    classes: "bg-surface-muted text-foreground-muted border-surface-border",
    dotClass: "bg-foreground-muted",
  },
  revoked: {
    defaultLabel: "Revogado",
    classes:
      "bg-rose-500/15 text-[#A9364F] dark:text-[#FF8B9B] border-rose-500/25",
    dotClass: "bg-[#A9364F] dark:bg-[#FF8B9B]",
  },
  neutral: {
    defaultLabel: "Padrão",
    classes: "bg-surface-muted text-foreground-muted border-surface-border",
    dotClass: "bg-foreground-muted",
  },
};

export function StatusBadge({ status, label }: StatusBadgeProps) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold border leading-snug ${cfg.classes}`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dotClass}`}
      />
      <span>{label || cfg.defaultLabel}</span>
    </span>
  );
}
