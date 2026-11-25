"use client";

import * as React from "react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { MobileNavigation } from "./mobile-navigation";
import { useTheme } from "@/components/theme/theme-provider";
import { resolveTenantBrand } from "@/lib/theme/tenant-brand";
import type { SessionUser } from "@/core/auth/types/auth.types";
import type { UserTenantSummary } from "@/core/tenants";

interface AppShellProps {
  user: SessionUser;
  contextMode?: "platform" | "tenant";
  tenants?: UserTenantSummary[];
  activeTenantId?: string;
  activeRole?: string;
  children: React.ReactNode;
}

/**
 * Shell Principal da Plataforma Interna DevEssent (Redesign Definitivo V4).
 *
 * - Aplica `data-devessent-shell="app"` e `data-theme={resolvedTheme}` exclusivamente
 *   sobre rotas autenticadas (/dashboard/** e /admin/**).
 * - Nunca afeta /login, /recuperar-senha, /redefinir-senha nem vitrines /loja/[slug].
 * - Integra assinatura atmosférica discreta (horizonte orbital sutil no canto superior
 *   direito) inspirada nas direções 06 (Dark) e 07 (Light) sem poluir dados nem tabelas.
 */
export function AppShell({
  user,
  contextMode = "tenant",
  tenants = [],
  activeTenantId,
  activeRole = "staff",
  children,
}: AppShellProps) {
  const { resolvedTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);

  const activeTenant =
    contextMode === "tenant"
      ? tenants.find((t) => t.tenantId === activeTenantId) || tenants[0]
      : undefined;

  const tenantBrand = React.useMemo(() => {
    if (!activeTenant) return null;
    return resolveTenantBrand({
      slug: activeTenant.slug,
      name: activeTenant.name,
      displayName: activeTenant.displayName,
      segmentLabel: activeTenant.segmentLabel,
      primaryColor: activeTenant.primaryColor,
      monogram: activeTenant.monogram,
      brandDescription: activeTenant.brandDescription,
    });
  }, [activeTenant]);

  return (
    <div
      data-devessent-shell="app"
      data-theme={resolvedTheme}
      style={
        tenantBrand ? (tenantBrand.cssVariables as React.CSSProperties) : undefined
      }
      className="relative min-h-screen bg-background text-foreground flex overflow-x-clip"
    >
      <Sidebar
        user={user}
        contextMode={contextMode}
        tenants={tenants}
        activeTenantId={activeTenantId}
        activeRole={activeRole}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <div className="relative flex-1 flex flex-col min-w-0">
        {/* Atmosfera sutil de horizonte orbital no topo direito (Refs 06 & 07) */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-0 inset-x-0 h-[280px] overflow-hidden z-0"
        >
          <div className="absolute -top-28 -right-20 w-[620px] h-[300px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(113,58,199,0.13)_0%,rgba(183,136,255,0.05)_48%,transparent_72%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(183,136,255,0.18)_0%,rgba(113,58,199,0.08)_46%,transparent_72%)]" />
          <svg
            viewBox="0 0 640 240"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="absolute top-0 right-0 w-[min(640px,100%)] h-full opacity-55 dark:opacity-75"
          >
            <defs>
              <linearGradient id="de-top-rim" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
                <stop offset="52%" stopColor="currentColor" stopOpacity="0.42" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.06" />
              </linearGradient>
            </defs>
            <path
              d="M120 228 C255 112 435 58 640 44"
              stroke="url(#de-top-rim)"
              strokeWidth="1.6"
              className="text-[#8B5CF6] dark:text-[#C49BFF]"
            />
            <path
              d="M190 236 C330 132 490 88 640 76"
              stroke="url(#de-top-rim)"
              strokeWidth="1"
              strokeOpacity="0.55"
              className="text-[#713AC7] dark:text-[#B788FF]"
            />
            <circle
              cx="265"
              cy="126"
              r="2.4"
              className="fill-[#713AC7]/75 dark:fill-[#D5B8FF]"
            />
          </svg>
        </div>

        <Topbar
          user={user}
          contextMode={contextMode}
          tenants={tenants}
          activeTenantId={activeTenantId}
          activeRole={activeRole}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="relative z-10 flex-1 w-full max-w-[1440px] mx-auto px-4 py-6 sm:px-6 sm:py-7 lg:px-8 space-y-6">
          {children}
        </main>
      </div>

      <MobileNavigation
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        user={user}
        contextMode={contextMode}
        tenants={tenants}
        activeTenantId={activeTenantId}
        activeRole={activeRole}
      />
    </div>
  );
}
