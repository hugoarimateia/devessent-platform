"use client";

import * as React from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  X,
  LayoutDashboard,
  Users,
  Settings,
  Building2,
  PlusCircle,
  Shield,
  Activity,
  Layers,
  LogOut,
  Store,
  Package,
  Tag,
  SlidersHorizontal,
  Palette,
  ClipboardList,
  CreditCard,
  Receipt,
  Download,
} from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { UserAvatar } from "@/components/ui/user-avatar";
import { CompanyAvatar } from "@/components/ui/company-avatar";
import { logoutAction } from "@/app/actions/auth.actions";
import { usePwa } from "@/components/pwa/pwa-provider";
import {
  shouldPrefetchRoute,
  useNavigationProgress,
} from "./navigation-transition";
import type { SessionUser } from "@/core/auth/types/auth.types";
import type { UserTenantSummary } from "@/core/tenants";

interface MobileNavigationProps {
  open: boolean;
  onClose: () => void;
  user: SessionUser;
  contextMode: "platform" | "tenant";
  tenants?: UserTenantSummary[];
  activeTenantId?: string;
  activeRole?: string;
}

function MobileNavItemContent({
  label,
  Icon,
  isActive,
}: {
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  isActive: boolean;
}) {
  const { pending } = useLinkStatus();
  const isHighlighted = isActive || pending;

  return (
    <span
      data-nav-pending={pending ? "true" : undefined}
      className={`de-nav-item relative flex items-center gap-3.5 min-h-[44px] px-3.5 py-2.5 rounded-[13px] text-[14.5px] ${
        isHighlighted
          ? "de-nav-active"
          : "text-[var(--de-text-secondary)] font-normal hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)]"
      }`}
    >
      <Icon
        strokeWidth={1.8}
        className={`w-[21px] h-[21px] shrink-0 ${
          isHighlighted ? "text-[var(--de-active-on)]" : "text-[var(--de-text-muted)]"
        }`}
      />
      <span>{label}</span>
    </span>
  );
}

export function MobileNavigation({
  open,
  onClose,
  user,
  contextMode,
  tenants = [],
  activeTenantId,
  activeRole = "staff",
}: MobileNavigationProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const { pendingHref, startNavigation } = useNavigationProgress();
  const {
    isStandalone,
    canInstallNative,
    isIosInstallable,
    isInstalling,
    triggerInstall,
    openIosGuide,
  } = usePwa();
  const showInstallOption = !isStandalone && (canInstallNative || isIosInstallable);
  const [isLoggingOut, startTransition] = React.useTransition();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, []);

  React.useEffect(() => {
    if (open) {
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const handleLogout = () => {
    onClose();
    startTransition(async () => {
      await logoutAction();
    });
  };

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

  const operationItems = [
    { href: "/dashboard", label: "Visão geral", icon: LayoutDashboard },
    { href: "/dashboard/membros", label: "Membros", icon: Users },
    ...(canViewAudit
      ? [{ href: "/dashboard/atividades", label: "Atividades", icon: Activity }]
      : []),
  ];

  const retailItems = [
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

  const settingsItems = [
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

  const renderMobileLink = (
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
        onClick={() => {
          startNavigation(href);
          onClose();
        }}
        aria-current={isActive ? "page" : undefined}
        className="block rounded-[13px]"
      >
        <MobileNavItemContent label={label} Icon={Icon} isActive={isOptimisticActive} />
      </Link>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Menu de navegação móvel"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onClose}
      onClick={handleBackdropClick}
      className="de-mobile-drawer overscroll-contain m-0 mr-auto h-[100dvh] max-h-[100dvh] w-[min(86vw,316px)] rounded-none rounded-r-2xl p-0 bg-[var(--de-sidebar)] text-[var(--de-text)] border-r border-[var(--de-border)] shadow-[var(--shadow-elevated)]"
    >
      {open && (
        <div className="flex flex-col h-full">
          <div className="min-h-[64px] pt-[env(safe-area-inset-top)] px-4 py-2 flex items-center justify-between border-b border-[var(--de-shell-divider)]">
            <div className="flex flex-col items-start gap-0.5">
              <BrandLogo size="md" />
              <span className="pl-[31px] text-[9.5px] font-medium uppercase tracking-[0.26em] text-[var(--de-text-muted)] leading-none">
                PLATFORM
              </span>
            </div>

            <button
              type="button"
              autoFocus
              onClick={onClose}
              aria-label="Fechar menu de navegação"
              className="inline-flex items-center justify-center w-11 h-11 rounded-xl text-[var(--de-text-muted)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)] transition-colors cursor-pointer"
            >
              <X className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
            {contextMode === "platform" ? (
              <nav aria-label="Navegação administrativa móvel" className="space-y-1">
                <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                  Governança SaaS
                </p>
                {platformNavItems.map(({ href, label, icon }) =>
                  renderMobileLink(href, label, icon, pathname === href)
                )}
              </nav>
            ) : (
              <>
                <nav aria-label="Navegação operacional móvel" className="space-y-1">
                  <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)] truncate">
                    {activeTenant ? `${activeTenant.name} · Operação` : "Operação"}
                  </p>
                  {operationItems.map(({ href, label, icon }) => {
                    if (!activeTenant && href !== "/dashboard") return null;
                    return renderMobileLink(href, label, icon, pathname === href);
                  })}
                </nav>

                {activeTenant && (
                  <nav
                    aria-label="Navegação Retail móvel"
                    className="space-y-1 pt-3 border-t border-[var(--de-shell-divider)]"
                  >
                    <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                      Comercial · Retail
                    </p>
                    {retailItems.map(({ href, label, icon }) =>
                      renderMobileLink(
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
                    aria-label="Configurações móveis"
                    className="space-y-1 pt-3 border-t border-[var(--de-shell-divider)]"
                  >
                    <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                      Configurações
                    </p>
                    {settingsItems.map(({ href, label, icon }) =>
                      renderMobileLink(href, label, icon, pathname === href)
                    )}
                  </nav>
                )}
              </>
            )}

            {user.isPlatformAdmin && (
              <div className="pt-3 border-t border-[var(--de-shell-divider)] space-y-1">
                <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--de-text-muted)]">
                  Alternar Contexto
                </p>
                {contextMode === "platform" ? (
                  <Link
                    href="/dashboard"
                    prefetch={shouldPrefetchRoute("/dashboard")}
                    onClick={() => {
                      startNavigation("/dashboard");
                      onClose();
                    }}
                    className="flex items-center gap-3.5 min-h-[44px] px-3.5 py-2.5 rounded-[13px] text-[14px] font-medium text-[var(--de-text-secondary)] hover:text-[var(--de-text)] hover:bg-[var(--de-surface-raised)]"
                  >
                    <Layers className="w-[21px] h-[21px] text-[var(--de-accent)]" strokeWidth={1.8} />
                    Área de Trabalho
                  </Link>
                ) : (
                  <Link
                    href="/admin"
                    prefetch={shouldPrefetchRoute("/admin")}
                    onClick={() => {
                      startNavigation("/admin");
                      onClose();
                    }}
                    className="flex items-center gap-3.5 min-h-[44px] px-3.5 py-2.5 rounded-[13px] text-[14px] font-medium text-[var(--de-accent)] hover:bg-[var(--de-surface-raised)]"
                  >
                    <Shield className="w-[21px] h-[21px]" strokeWidth={1.8} />
                    Console Global
                  </Link>
                )}
              </div>
            )}
          </div>

          <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[var(--de-shell-divider)] space-y-3 bg-[var(--de-surface)]">
            {activeTenant && contextMode !== "platform" && (
              <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-[13px] border border-[var(--de-border)] bg-[var(--de-surface-raised)]/75">
                <CompanyAvatar name={activeTenant.name} size="xs" />
                <div className="min-w-0 flex-1">
                  <p className="text-[10.5px] text-[var(--de-text-muted)] leading-none">
                    Empresa ativa
                  </p>
                  <p className="text-xs font-semibold text-[var(--de-text)] truncate mt-1">
                    {activeTenant.name}
                  </p>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--de-text-muted)]">Aparência</span>
              <ThemeToggle compact />
            </div>
            <div className="flex items-center gap-2.5">
              <UserAvatar name={user.fullName} size="xs" />
              <span className="text-[11px] font-mono text-[var(--de-text-muted)] truncate">
                {user.email}
              </span>
            </div>
            {showInstallOption && (
              <button
                type="button"
                aria-disabled={isInstalling ? "true" : undefined}
                onClick={() => {
                  onClose();
                  if (canInstallNative) {
                    void triggerInstall();
                  } else if (isIosInstallable) {
                    openIosGuide();
                  }
                }}
                className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-[12px] border border-[var(--de-border-strong)] bg-[var(--de-surface-raised)] text-xs font-semibold text-[var(--de-text)] hover:border-[var(--de-accent)] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--de-accent)]" aria-hidden="true" />
                <span>Instalar aplicativo</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-[12px] border border-[var(--de-border)] bg-[var(--de-surface-raised)] text-xs font-semibold text-[var(--de-negative)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isLoggingOut ? "Encerrando..." : "Encerrar Sessão"}</span>
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
