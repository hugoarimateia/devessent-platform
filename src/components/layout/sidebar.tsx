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
import { resolveTenantBrand } from "@/lib/theme/tenant-brand";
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
  Icon: React.ComponentType<{ className?: string }>;
  isActive: boolean;
  collapsed: boolean;
}) {
  const { pending } = useLinkStatus();
  const isHighlighted = isActive || pending;

  return (
    <span
      data-nav-pending={pending ? "true" : undefined}
      className={`group relative flex items-center w-full ${
        collapsed ? "justify-center px-2" : "px-3.5 gap-3"
      } py-2.5 rounded-xl text-[13.5px] transition-all duration-150 ${
        isHighlighted
          ? "bg-[#EDE3FF] text-[#21152F] dark:bg-[#231A36] dark:text-[#F7F2FF] font-semibold ring-1 ring-[#713AC7]/20 dark:ring-[#B788FF]/30 shadow-[0_4px_14px_-6px_rgba(113,58,199,0.28)]"
          : "text-foreground-muted font-medium hover:text-foreground hover:bg-surface-muted/75"
      }`}
    >
      <Icon
        className={`w-[17px] h-[17px] shrink-0 transition-colors ${
          isHighlighted
            ? "text-[#713AC7] dark:text-[#D5B8FF]"
            : "text-foreground-muted group-hover:text-foreground"
        }`}
        aria-hidden="true"
      />
      {!collapsed && <span className="truncate flex-1">{label}</span>}
      {pending && !collapsed && (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full bg-accent animate-ping shrink-0"
        />
      )}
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

  const activeTenant =
    tenants.find((t) => t.tenantId === activeTenantId) || tenants[0];

  const activeBrand = React.useMemo(() => {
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
    Icon: React.ComponentType<{ className?: string }>,
    isActive: boolean
  ) => (
    <Link
      key={href}
      href={href}
      prefetch={false}
      aria-current={isActive ? "page" : undefined}
      title={collapsed ? label : undefined}
      className="block rounded-xl"
    >
      <SidebarNavItemContent
        label={label}
        Icon={Icon}
        isActive={isActive}
        collapsed={collapsed}
      />
    </Link>
  );

  return (
    <aside
      aria-label="Navegação principal"
      className={`relative hidden lg:flex lg:flex-col lg:shrink-0 border-r border-surface-border bg-surface-sidebar select-none transition-[width] duration-200 overscroll-contain overflow-hidden ${
        collapsed ? "lg:w-[72px]" : "lg:w-[252px]"
      }`}
    >
      {/* Topo da barra lateral: Logotipo oficial imutável + subtítulo PLATFORM + recolher */}
      <div
        className={`relative z-10 h-16 border-b border-surface-border/75 flex items-center ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <Link
          href={contextMode === "platform" ? "/admin" : "/dashboard"}
          prefetch={false}
          className="min-w-0 inline-flex flex-col items-start gap-0.5"
          aria-label="DevEssent Platform"
        >
          <BrandLogo compact={collapsed} size="md" />
          {!collapsed && (
            <span className="pl-[31px] text-[9.5px] font-medium uppercase tracking-[0.28em] text-foreground-muted leading-none">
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
            className="p-1.5 rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navegação agrupada por módulos reais existentes */}
      <div className="relative z-10 flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {contextMode === "platform" ? (
          <nav aria-label="Menu de governança global" className="space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/85">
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
                <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/85">
                  Operação
                </div>
              )}
              {tenantMainItems.map(({ href, label, icon }) => {
                if (!activeTenant && href !== "/dashboard") return null;
                return renderNavLink(href, label, icon, pathname === href);
              })}
            </nav>

            {activeTenant && (
              <nav aria-label="Menu comercial Retail" className="space-y-1">
                {!collapsed && (
                  <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/85">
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
              <nav aria-label="Menu de configurações" className="space-y-1">
                {!collapsed && (
                  <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/85">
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
          <div className="pt-4 border-t border-surface-border/75 space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/85">
                Administração Técnica
              </div>
            )}
            {contextMode === "platform" ? (
              <Link
                href="/dashboard"
                prefetch={false}
                title={collapsed ? "Área de Trabalho" : undefined}
                className={`flex items-center ${
                  collapsed ? "justify-center px-2" : "justify-between px-3.5"
                } py-2.5 rounded-xl text-[13px] font-medium text-foreground-muted hover:text-foreground hover:bg-surface-muted/75 transition-colors`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Layers className="w-[17px] h-[17px] text-accent shrink-0" />
                  {!collapsed && <span className="truncate">Área de Trabalho</span>}
                </span>
                {!collapsed && <ArrowUpRight className="w-3.5 h-3.5 opacity-60 shrink-0" />}
              </Link>
            ) : (
              <Link
                href="/admin"
                prefetch={false}
                title={collapsed ? "Console Global" : undefined}
                className={`flex items-center ${
                  collapsed ? "justify-center px-2" : "justify-between px-3.5"
                } py-2.5 rounded-xl text-[13px] font-semibold text-accent hover:bg-accent/10 transition-colors`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Shield className="w-[17px] h-[17px] shrink-0" />
                  {!collapsed && <span className="truncate">Console Global</span>}
                </span>
                {!collapsed && <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />}
              </Link>
            )}
          </div>
        )}
      </div>

      {/* Assinatura atmosférica discreta no rodapé da Sidebar (Refs 06 & 07) */}
      {!collapsed && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 overflow-hidden z-0"
        >
          <div className="absolute -bottom-16 -left-10 w-64 h-44 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(113,58,199,0.16)_0%,rgba(183,136,255,0.06)_52%,transparent_75%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(183,136,255,0.22)_0%,rgba(113,58,199,0.08)_55%,transparent_76%)]" />
          <svg
            viewBox="0 0 260 120"
            fill="none"
            className="absolute bottom-10 inset-x-0 w-full opacity-55 dark:opacity-75"
          >
            <path
              d="M-20 112 C48 64 150 40 270 36"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-[#8B5CF6]/65 dark:text-[#C59EFF]/75"
            />
          </svg>
        </div>
      )}

      {/* Rodapé com empresa ativa ou ação de governança (Refs 06 & 07) */}
      <div className="relative z-10 p-3 border-t border-surface-border/75 bg-surface-sidebar/80 backdrop-blur-md">
        {collapsed ? (
          onToggleCollapse ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expandir barra lateral"
              title="Expandir navegação"
              className="w-full p-2 rounded-xl flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          ) : null
        ) : contextMode === "platform" ? (
          <Link
            href="/admin/empresas/nova"
            prefetch={false}
            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-accent text-accent-foreground hover:opacity-95 transition-opacity text-xs font-semibold shadow-sm"
          >
            <span>Nova Empresa</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        ) : activeTenant && activeBrand ? (
          <Link
            href="/dashboard/configuracoes"
            prefetch={false}
            className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-surface-border bg-surface/90 hover:bg-surface-muted/80 transition-colors"
          >
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center font-mono text-[10px] font-bold text-white shrink-0 shadow-xs"
              style={{ backgroundColor: activeBrand.fillLight }}
            >
              {activeBrand.monogram}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-medium text-foreground-muted leading-none">
                Empresa ativa
              </p>
              <p className="text-xs font-semibold text-foreground truncate mt-0.5">
                {activeTenant.name}
              </p>
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-foreground-muted shrink-0" />
          </Link>
        ) : (
          <p className="px-2 py-1 text-[11px] text-foreground-muted leading-snug">
            Aguardando vinculação empresarial.
          </p>
        )}
      </div>
    </aside>
  );
}
