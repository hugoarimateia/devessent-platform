"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, Shield, Building2 } from "lucide-react";
import { TenantSelector } from "@/components/dashboard/tenant-selector";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { QuickNavCommand } from "./quick-nav-dialog";
import { UserMenu } from "./user-menu";
import type { SessionUser } from "@/core/auth/types/auth.types";
import type { UserTenantSummary } from "@/core/tenants";

interface TopbarProps {
  user: SessionUser;
  contextMode: "platform" | "tenant";
  tenants?: UserTenantSummary[];
  activeTenantId?: string;
  activeRole?: string;
  onOpenMobileMenu: () => void;
}

export function Topbar({
  user,
  contextMode,
  tenants = [],
  activeTenantId,
  activeRole = "staff",
  onOpenMobileMenu,
}: TopbarProps) {
  return (
    <header className="de-topbar flex-none sticky top-0 lg:static z-20 w-full h-[68px] lg:h-[74px] border-b border-[var(--de-shell-divider)] bg-[var(--de-bg)]/85 lg:bg-[var(--de-bg)]/75 backdrop-blur-md">
      <div className="max-w-[1400px] mx-auto px-3.5 sm:px-6 lg:px-[clamp(16px,2.2vw,34px)] min-h-[64px] lg:min-h-0 h-full flex items-center justify-between gap-2 sm:gap-4">
        {/* Esquerda: Menu mobile + Marca compacta + Busca pílula ⌘K + Seletor discreto de unidade */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu de navegação"
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full border border-[var(--de-border)] bg-[var(--de-surface)] text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors shrink-0 cursor-pointer"
          >
            <Menu className="w-[18px] h-[18px]" />
          </button>

          <Link
            href={contextMode === "platform" ? "/admin" : "/dashboard"}
            className="flex lg:hidden items-center shrink-0 pr-0.5"
            aria-label="Início DevEssent"
          >
            <BrandLogo compact size="sm" />
          </Link>

          <QuickNavCommand
            contextMode={contextMode}
            activeRole={activeRole}
            isPlatformAdmin={user.isPlatformAdmin}
            hasActiveTenant={tenants.length > 0 && Boolean(activeTenantId)}
          />

          {contextMode === "platform" ? (
            <div className="inline-flex items-center gap-2 px-3.5 h-10 rounded-full bg-[var(--de-surface)] border border-[var(--de-border)] text-[var(--de-text)] text-xs font-medium min-w-0">
              <Shield className="w-3.5 h-3.5 text-[var(--de-accent)] shrink-0" />
              <span className="truncate">Console Global</span>
            </div>
          ) : tenants.length > 0 && activeTenantId ? (
            <div className="min-w-0 max-w-[195px] md:max-w-[175px] lg:max-w-[195px] xl:max-w-none">
              <TenantSelector
                tenants={tenants}
                activeTenantId={activeTenantId}
                activeRole={activeRole}
              />
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 px-3.5 h-10 rounded-full bg-[var(--de-surface)] border border-[var(--de-border)] text-[var(--de-text-muted)] text-xs font-medium min-w-0">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Onboarding</span>
            </div>
          )}
        </div>

        {/* Direita: Alternador de Tema (>= sm; no mobile fica no drawer) + Pílula da Conta */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <div className="hidden sm:flex shrink-0">
            <ThemeToggle compact />
          </div>
          <UserMenu
            user={user}
            contextMode={contextMode}
            activeRole={contextMode === "platform" ? "platform_admin" : activeRole}
            hasTenants={tenants.length > 0}
          />
        </div>
      </div>
    </header>
  );
}
