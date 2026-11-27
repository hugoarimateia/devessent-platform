"use client";
/* eslint-disable @next/next/no-img-element */

import * as React from "react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { MobileNavigation } from "./mobile-navigation";
import {
  NavigationProgressProvider,
  NavigationProgressBar,
  RouteTransitionStage,
} from "./navigation-transition";
import {
  PwaInstallHint,
  PwaIosInstallDialog,
  PwaUpdateToast,
} from "@/components/pwa/pwa-ui";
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
 * Shell Principal da Plataforma Interna DevEssent (Layout Aprovado).
 *
 * - Aplica `data-devessent-shell="app"` e `data-theme={resolvedTheme}` exclusivamente
 *   sobre rotas autenticadas (/dashboard/** e /admin/**).
 * - Nunca afeta /, /login, /recuperar-senha, /redefinir-senha nem vitrines /loja/[slug].
 * - Usa arquiteturalmente 1 único contêiner de scroll primário no desktop (`.de-content`),
 *   com `.de-topbar` em fluxo normal acima dele para evitar sobreposição em 1300x715+.
 * - Aplica o horizonte planetário oficial (`/images/horizon-dark-2x.webp`) de forma
 *   estática e discreta no Dark Mode, sem WebGL nem animações.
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
    <NavigationProgressProvider>
      <div
        data-devessent-shell="app"
        data-theme={resolvedTheme}
        style={
          tenantBrand ? (tenantBrand.cssVariables as React.CSSProperties) : undefined
        }
        className="de-shell relative bg-[var(--de-bg)] text-[var(--de-text)] flex"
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

        <div className="de-workspace relative">
          <NavigationProgressBar />
          {/* Atmosfera planetária estática oficial (exclusiva Dark Mode, sem órbitas/WebGL) */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 overflow-hidden z-0"
          >
            {resolvedTheme === "dark" ? (
              <>
                <img
                  src="/images/horizon-dark-2x.webp"
                  alt=""
                  decoding="async"
                  className="absolute -top-6 -right-10 w-[min(64vw,980px)] h-[360px] object-cover object-[56%_42%] opacity-65"
                  style={{
                    maskImage:
                      "radial-gradient(ellipse 88% 85% at 78% 18%, rgba(0,0,0,0.95) 20%, rgba(0,0,0,0.48) 54%, transparent 82%)",
                    WebkitMaskImage:
                      "radial-gradient(ellipse 88% 85% at 78% 18%, rgba(0,0,0,0.95) 20%, rgba(0,0,0,0.48) 54%, transparent 82%)",
                  }}
                />
                <img
                  src="/images/horizon-dark-2x.webp"
                  alt=""
                  decoding="async"
                  className="absolute bottom-0 inset-x-0 w-full h-[155px] object-cover object-[50%_20%] opacity-55"
                  style={{
                    maskImage:
                      "linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.42) 48%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.42) 48%, transparent 100%)",
                  }}
                />
              </>
            ) : (
              <div className="absolute -top-24 -right-16 w-[620px] h-[300px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(105,65,170,0.06)_0%,rgba(168,121,226,0.025)_48%,transparent_74%)]" />
            )}
          </div>

          <Topbar
            user={user}
            contextMode={contextMode}
            tenants={tenants}
            activeTenantId={activeTenantId}
            activeRole={activeRole}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />

          <div className="de-content relative z-10">
            <main id="main-content" className="de-content-inner">
              <PwaInstallHint />
              <RouteTransitionStage>{children}</RouteTransitionStage>
            </main>
          </div>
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

        <PwaUpdateToast />
        <PwaIosInstallDialog />
      </div>
    </NavigationProgressProvider>
  );
}
