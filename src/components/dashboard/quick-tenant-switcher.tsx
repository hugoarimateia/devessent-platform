"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { CompanyAvatar } from "@/components/ui/company-avatar";
import { switchTenantAction } from "@/app/actions/tenant.actions";
import { resolveTenantBrand, ROLE_DISPLAY_MAP } from "@/lib/theme/tenant-brand";
import type { UserTenantSummary } from "@/core/tenants";

interface QuickTenantSwitcherProps {
  tenants: UserTenantSummary[];
  activeTenantId: string;
}

export function QuickTenantSwitcher({
  tenants,
  activeTenantId,
}: QuickTenantSwitcherProps) {
  const [isPending, startTransition] = React.useTransition();
  const [switchingTo, setSwitchingTo] = React.useState<string | null>(null);

  const handleSwitch = (tenantId: string) => {
    if (tenantId === activeTenantId || isPending) return;
    setSwitchingTo(tenantId);
    startTransition(async () => {
      await switchTenantAction(tenantId);
    });
  };

  return (
    <section
      aria-label="Unidades vinculadas"
      className="de-card overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-[var(--de-border)] flex items-center justify-between gap-2">
        <div>
          <h3 className="de-font-title text-[16px] font-semibold text-[var(--de-text)]">
            Unidades Vinculadas
          </h3>
          <p className="text-[12.5px] text-[var(--de-text-muted)] mt-0.5">
            {tenants.length > 1
              ? "Alterne o contexto operacional da sessão"
              : "Estabelecimento associado ao seu perfil"}
          </p>
        </div>
        <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[var(--de-surface-raised)] border border-[var(--de-border)] text-[var(--de-text)] tabular-nums">
          {tenants.length}
        </span>
      </div>

      <div className="divide-y divide-[var(--de-border)]">
        {tenants.map((t) => {
          const isCurrent = t.tenantId === activeTenantId;
          const tBrand = resolveTenantBrand({
            slug: t.slug,
            name: t.name,
            displayName: t.displayName,
            segmentLabel: t.segmentLabel,
            primaryColor: t.primaryColor,
            monogram: t.monogram,
            brandDescription: t.brandDescription,
          });
          const roleLabel = ROLE_DISPLAY_MAP[t.role]?.shortLabel || t.role;
          const isSwitchingThis = switchingTo === t.tenantId && isPending;

          return (
            <div
              key={t.tenantId}
              className={`px-6 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                isCurrent
                  ? "bg-[var(--de-surface-raised)]/80 border-l-[3px] border-l-[var(--de-accent)] pl-[21px]"
                  : "hover:bg-[var(--de-surface-raised)]/45"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <CompanyAvatar name={t.name} size="sm" />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-[var(--de-text)] truncate">
                    {t.name}
                  </p>
                  <p className="text-[12px] text-[var(--de-text-muted)] truncate">
                    {roleLabel} · {tBrand.segmentTag}
                  </p>
                </div>
              </div>

              {isCurrent ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--de-positive-bg)] text-[var(--de-positive)] text-[11.5px] font-medium shrink-0">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Ativo
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSwitch(t.tenantId)}
                  disabled={isPending}
                  className="px-3 py-1.5 rounded-[10px] border border-[var(--de-border)] bg-[var(--de-surface)] hover:bg-[var(--de-surface-raised)] text-xs font-medium text-[var(--de-text)] transition-colors shrink-0 cursor-pointer"
                >
                  {isSwitchingThis ? "Trocando..." : "Acessar"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
