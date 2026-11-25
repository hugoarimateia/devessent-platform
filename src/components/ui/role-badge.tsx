import * as React from "react";
import { Crown, Briefcase, UserCheck, Shield } from "lucide-react";
import { ROLE_DISPLAY_MAP } from "@/lib/theme/tenant-brand";

interface RoleBadgeProps {
  role: string;
  showPrefix?: boolean;
}

const ROLE_STYLES: Record<string, string> = {
  owner:
    "bg-[#713AC7]/15 text-[#713AC7] border-[#713AC7]/30 dark:bg-[#B788FF]/15 dark:text-[#D5B8FF] dark:border-[#B788FF]/30",
  manager:
    "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25",
  staff: "bg-surface-muted text-foreground-muted border-surface-border",
  platform_admin:
    "bg-amber-500/15 text-[#92630A] dark:text-[#F9CC75] border-amber-500/25",
};

const ROLE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  owner: Crown,
  manager: Briefcase,
  staff: UserCheck,
  platform_admin: Shield,
};

export function RoleBadge({ role, showPrefix = false }: RoleBadgeProps) {
  const info = ROLE_DISPLAY_MAP[role] || { label: role, shortLabel: role };
  const classes = ROLE_STYLES[role] || ROLE_STYLES.staff;
  const Icon = ROLE_ICONS[role] || UserCheck;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold border leading-snug ${classes}`}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{showPrefix ? `Papel: ${info.label}` : info.label}</span>
    </span>
  );
}
