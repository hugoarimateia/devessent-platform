"use client";

import * as React from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Settings,
  Building2,
  PlusCircle,
  Shield,
  Activity,
  ArrowUpRight,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Store,
  Package,
  Tag,
  SlidersHorizontal,
  Palette,
  ClipboardList,
  CreditCard,
  Receipt,
} from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { CompanyAvatar } from "@/components/ui/company-avatar";
import {
  shouldPrefetchRoute,
  useNavigationProgress,
} from "./navigation-transition";
import type { SessionUser } from "@/core/auth/types/auth.types";
import type { UserTenantSummary } from "@/core/tenants";

export interface SidebarProps {
  user: SessionUser;
  contextMode: "platform" | "tenant";
  tenants?: UserTenantSummary[];
  activeTenantId?: string;
  activeRole?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

function SidebarNavItemContent({
  label,
  Icon,
  isActive,
  collapsed,
}: {
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  isActive: boolean;
  collapsed: boolean;
}) {
  const { pending } = useLinkStatus();
  const isHighlighted = isActive || pending;

  return (
    <span
      data-nav-pending={pending ? "true" : undefined}
      className={`de-nav-item group relative w-full ${
        collapsed ? "justify-center px-2" : "px-3.5 gap-3.5"
      } ${
        isHighlighted
          ? "de-nav-active"
          : "text-[var(--de-text-secondary)] font-normal hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)]"
      }`}
    >
      <Icon
        strokeWidth={1.8}
        className={`w-[22px] h-[22px] shrink-0 transition-colors duration-150 ${
          isHighlighted
            ? "text-[var(--de-active-on)]"
            : "text-[var(--de-text-muted)] group-hover:text-[var(--de-text)]"
        }`}
        aria-hidden="true"
      />
      {!collapsed && <span className="truncate flex-1">{label}</span>}
    </span>
  );
}

export function Sidebar({
  user,
  contextMode,
  tenants = [],
  activeTenantId,
  activeRole = "staff",
  collapsed = false,
  onToggleCollapse,
}: SidebarProps) {
  const pathname = usePathname();
  const { pendingHref, startNavigation } = useNavigationProgress();

  const activeTenant =
    tenants.find((t) => t.tenantId === activeTenantId) || tenants[0];

  const canViewAudit =
    activeRole === "platform_admin" ||
    activeRole === "owner" ||
    activeRole === "manager";

  const canManageRetailSettings =
    activeRole === "platform_admin" ||
    activeRole === "owner" ||
    activeRole === "manager";

  const tenantMainItems = [
    { href: "/dashboard", label: "Visão geral", icon: LayoutDashboard },
    { href: "/dashboard/membros", label: "Membros", icon: Users },
    ...(canViewAudit
      ? [{ href: "/dashboard/atividades", label: "Atividades", icon: Activity }]
      : []),
  ];

  const retailNavItems = [
    { href: "/dashboard/retail", label: "Painel Retail", icon: Store },
    ...(canManageRetailSettings
      ? [
          { href: "/dashboard/retail/pedidos", label: "Pedidos", icon: ClipboardList },
          { href: "/dashboard/retail/pagamentos", label: "Pagamentos", icon: CreditCard },
        ]
      : []),
    { href: "/dashboard/retail/produtos", label: "Produtos", icon: Package },
    { href: "/dashboard/retail/categorias", label: "Categorias", icon: Tag },
    ...(canManageRetailSettings
      ? [{ href: "/dashboard/retail/configuracoes", label: "Loja & Operação", icon: SlidersHorizontal }]
      : []),
  ];

  const canViewOwnSubscription =
    activeRole === "platform_admin" || activeRole === "owner";

  const tenantWorkspaceItems = [
    ...(canViewOwnSubscription
      ? [{ href: "/dashboard/assinatura", label: "Minha Assinatura", icon: Receipt }]
      : []),
    { href: "/dashboard/configuracoes", label: "Configurações", icon: Settings },
  ];

  const platformNavItems = [
    { href: "/admin", label: "Visão Global", icon: Shield },
    { href: "/admin/empresas", label: "Empresas", icon: Building2 },
    { href: "/admin/empresas/nova", label: "Nova Empresa", icon: PlusCircle },
    { href: "/admin/comercial", label: "Comercial & Billing", icon: Receipt },
    { href: "/admin/sites", label: "Customização de Sites", icon: Palette },
    { href: "/admin/atividades", label: "Atividades", icon: Activity },
  ];

  const renderNavLink = (
    href: string,
    label: string,
    Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>,
    isActive: boolean
  ) => {
    const isOptimisticActive = pendingHref ? pendingHref === href : isActive;
    return (
      <Link
        key={href}
        href={href}
        prefetch={shouldPrefetchRoute(href)}
        onClick={() => startNavigation(href)}
        aria-current={isActive ? "page" : undefined}
        title={collapsed ? label : undefined}
        className="block rounded-[13px]"
      >
        <SidebarNavItemContent
          label={label}
          Icon={Icon}
          isActive={isOptimisticActive}
          collapsed={collapsed}
        />
      </Link>
    );
  };

  return (
    <aside
      aria-label="Navegação principal"
      data-sidebar-version="approved"
      data-collapsed={collapsed ? "true" : "false"}
      className="de-sidebar hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[var(--de-border)] bg-[var(--de-sidebar)] select-none transition-[width] duration-200"
    >
      {/* Topo da Sidebar: BrandLogo oficial + subtítulo PLATFORM + controle de recolher */}
      <div
        className={`de-sidebar-brand flex-none flex items-center ${
          collapsed ? "justify-center px-2 py-5" : "justify-between px-5 pt-6 pb-5"
        }`}
      >
        <Link
          href={contextMode === "platform" ? "/admin" : "/dashboard"}
          prefetch={false}
          className="min-w-0 inline-flex flex-col items-start gap-1"
          aria-label="DevEssent Platform"
        >
          <BrandLogo compact={collapsed} size="md" />
          {!collapsed && (
            <span className="pl-[31px] text-[10px] font-medium uppercase tracking-[0.28em] text-[var(--de-text-muted)] leading-none">
              PLATFORM
            </span>
          )}
        </Link>

        {onToggleCollapse && !collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Recolher barra lateral"
            title="Recolher navegação"
            className="p-1.5 rounded-lg text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Navegação agrupada sem caixas nas entradas inativas (06_DETALHE_SIDEBAR.png) */}
      <div className="de-sidebar-nav de-sidebar-groups px-3.5 py-2 flex flex-col gap-4">
        {contextMode === "platform" ? (
          <nav aria-label="Menu de governança global" className="space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                Governança SaaS
              </div>
            )}
            {platformNavItems.map(({ href, label, icon }) =>
              renderNavLink(
                href,
                label,
                icon,
                pathname === href || (href !== "/admin" && pathname.startsWith(href))
              )
            )}
          </nav>
        ) : (
          <>
            <nav aria-label="Menu operacional do estabelecimento" className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                  Operação
                </div>
              )}
              {tenantMainItems.map(({ href, label, icon }) => {
                if (!activeTenant && href !== "/dashboard") return null;
                return renderNavLink(href, label, icon, pathname === href);
              })}
            </nav>

            {activeTenant && (
              <nav
                aria-label="Menu comercial Retail"
                className="space-y-1 pt-3 border-t border-[var(--de-shell-divider)]"
              >
                {!collapsed && (
                  <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                    Comercial · Retail
                  </div>
                )}
                {retailNavItems.map(({ href, label, icon }) =>
                  renderNavLink(
                    href,
                    label,
                    icon,
                    pathname === href ||
                      (href !== "/dashboard/retail" && pathname.startsWith(href))
                  )
                )}
              </nav>
            )}

            {activeTenant && (
              <nav
                aria-label="Menu de configurações"
                className="space-y-1 pt-3 border-t border-[var(--de-shell-divider)]"
              >
                {!collapsed && (
                  <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                    Configurações
                  </div>
                )}
                {tenantWorkspaceItems.map(({ href, label, icon }) =>
                  renderNavLink(href, label, icon, pathname === href)
                )}
              </nav>
            )}
          </>
        )}

        {user.isPlatformAdmin && (
          <div className="pt-3 border-t border-[var(--de-shell-divider)] space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                Administração
              </div>
            )}
            {contextMode === "platform" ? (
              <Link
                href="/dashboard"
                prefetch={shouldPrefetchRoute("/dashboard")}
                onClick={() => startNavigation("/dashboard")}
                title={collapsed ? "Área de Trabalho" : undefined}
                className={`de-nav-item ${
                  collapsed ? "justify-center px-2" : "justify-between px-3.5"
                } text-[var(--de-text-secondary)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)]`}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Layers className="w-[22px] h-[22px] text-[var(--de-accent)] shrink-0" strokeWidth={1.8} />
                  {!collapsed && <span className="truncate">Área de Trabalho</span>}
                </span>
                {!collapsed && <ArrowUpRight className="w-4 h-4 opacity-70 shrink-0" />}
              </Link>
            ) : (
              <Link
                href="/admin"
                prefetch={shouldPrefetchRoute("/admin")}
                onClick={() => startNavigation("/admin")}
                title={collapsed ? "Console Global" : undefined}
                className={`de-nav-item ${
                  collapsed ? "justify-center px-2" : "justify-between px-3.5"
                } font-medium text-[var(--de-accent)] hover:bg-[var(--de-surface-raised)]`}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Shield className="w-[22px] h-[22px] shrink-0" strokeWidth={1.8} />
                  {!collapsed && <span className="truncate">Console Global</span>}
                </span>
                {!collapsed && <ArrowUpRight className="w-4 h-4 shrink-0" />}
              </Link>
            )}
          </div>
        )}
      </div>

      {/* Rodapé com empresa ativa e acesso ao módulo/vitrine */}
      <div className="de-sidebar-footer flex-none px-4 py-4 border-t border-[var(--de-shell-divider)] bg-[var(--de-sidebar)]">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            {activeTenant && contextMode !== "platform" && (
              <Link
                href="/dashboard/configuracoes"
                prefetch={shouldPrefetchRoute("/dashboard/configuracoes")}
                onClick={() => startNavigation("/dashboard/configuracoes")}
                title={`Empresa ativa: ${activeTenant.name}`}
                aria-label={`Empresa ativa: ${activeTenant.name}`}
                className="p-1 rounded-full hover:ring-2 hover:ring-[var(--de-accent)]/40 transition-all"
              >
                <CompanyAvatar name={activeTenant.name} size="xs" />
              </Link>
            )}
            {onToggleCollapse ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expandir barra lateral"
                title="Expandir navegação"
                className="w-full p-2 rounded-xl flex items-center justify-center text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>
        ) : contextMode === "platform" ? (
          <Link
            href="/admin/empresas/nova"
            prefetch={false}
            onClick={() => startNavigation("/admin/empresas/nova")}
            className="flex items-center justify-between px-4 py-3 rounded-[14px] bg-[var(--de-accent)] text-[var(--de-accent-on)] hover:opacity-95 transition-opacity text-[13px] font-semibold"
          >
            <span>Nova Empresa</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        ) : activeTenant ? (
          <Link
            href="/dashboard/configuracoes"
            prefetch={shouldPrefetchRoute("/dashboard/configuracoes")}
            onClick={() => startNavigation("/dashboard/configuracoes")}
            className="group flex items-center gap-3 px-3.5 py-3 rounded-[14px] border border-[var(--de-border)] bg-[var(--de-surface)] hover:border-[var(--de-border-strong)] hover:bg-[var(--de-surface-raised)] transition-colors"
          >
            <CompanyAvatar name={activeTenant.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-normal text-[var(--de-text-muted)] leading-none">
                Empresa ativa
              </p>
              <p className="text-[13.5px] font-medium text-[var(--de-text)] truncate mt-1">
                {activeTenant.name}
              </p>
            </div>
            <ArrowUpRight className="w-4 h-4 text-[var(--de-text-muted)] group-hover:text-[var(--de-accent)] transition-colors shrink-0" />
          </Link>
        ) : (
          <p className="px-2 py-1 text-[11px] text-[var(--de-text-muted)] leading-snug">
            Aguardando vinculação empresarial.
          </p>
        )}
      </div>
    </aside>
  );
}
