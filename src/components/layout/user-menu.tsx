"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, Download, LogOut, Shield, Layers } from "lucide-react";
import { logoutAction } from "@/app/actions/auth.actions";
import { ROLE_DISPLAY_MAP } from "@/lib/theme/tenant-brand";
import { UserAvatar } from "@/components/ui/user-avatar";
import { usePwa } from "@/components/pwa/pwa-provider";
import type { SessionUser } from "@/core/auth/types/auth.types";

interface UserMenuProps {
  user: SessionUser;
  activeRole?: string;
  hasTenants?: boolean;
  contextMode?: "platform" | "tenant";
}

export function UserMenu({
  user,
  activeRole,
  hasTenants = false,
  contextMode = "tenant",
}: UserMenuProps) {
  const [open, setOpen] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const {
    isStandalone,
    canInstallNative,
    isIosInstallable,
    isInstalling,
    triggerInstall,
    openIosGuide,
  } = usePwa();
  const showInstallOption = !isStandalone && (canInstallNative || isIosInstallable);

  const cleanName =
    user.fullName.replace(/\s*\([^)]*\)\s*/g, "").trim() || user.fullName;

  const roleSubtitle = user.isPlatformAdmin
    ? "Admin Global"
    : hasTenants && activeRole
    ? ROLE_DISPLAY_MAP[activeRole]?.shortLabel || activeRole
    : "Conta Autenticada";

  React.useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    startTransition(async () => {
      await logoutAction();
    });
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={isPending}
        aria-label="Menu da conta"
        aria-expanded={open}
        aria-haspopup="menu"
        title={`${cleanName} (${user.email})`}
        className="flex items-center gap-2.5 h-11 pl-1.5 pr-3.5 rounded-full border border-[var(--de-border)] bg-[var(--de-surface)] hover:border-[var(--de-border-strong)] hover:bg-[var(--de-surface-raised)]/65 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--de-focus)] cursor-pointer"
      >
        <UserAvatar name={cleanName} size="sm" />

        <div className="hidden lg:block text-left max-w-[144px]">
          <p className="text-[13px] font-medium text-[var(--de-text)] leading-none truncate">
            {cleanName}
          </p>
          <p className="text-[11px] text-[var(--de-text-muted)] leading-tight mt-0.5 truncate">
            {roleSubtitle}
          </p>
        </div>

        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--de-text-muted)] transition-transform shrink-0 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Ações da conta"
          className="absolute right-0 mt-2 w-68 rounded-2xl border border-surface-border bg-surface shadow-elevated p-2 z-50"
        >
          <div className="flex items-center gap-3 px-3 py-2.5 border-b border-surface-border mb-1.5">
            <UserAvatar name={cleanName} size="md" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground truncate">{cleanName}</p>
              <p className="text-[11px] font-mono text-foreground-muted truncate mt-0.5">
                {user.email}
              </p>
              <p className="text-[10px] uppercase tracking-[0.1em] text-accent font-semibold mt-1">
                {roleSubtitle}
              </p>
            </div>
          </div>

          {user.isPlatformAdmin && (
            <Link
              href={contextMode === "platform" ? "/dashboard" : "/admin"}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-foreground hover:bg-surface-muted transition-colors"
            >
              {contextMode === "platform" ? (
                <>
                  <Layers className="w-3.5 h-3.5 text-accent" />
                  <span>Ir para Área de Trabalho</span>
                </>
              ) : (
                <>
                  <Shield className="w-3.5 h-3.5 text-accent" />
                  <span>Abrir Console Global</span>
                </>
              )}
            </Link>
          )}

          {showInstallOption && (
            <button
              type="button"
              role="menuitem"
              aria-disabled={isInstalling ? "true" : undefined}
              onClick={() => {
                setOpen(false);
                if (canInstallNative) {
                  void triggerInstall();
                } else if (isIosInstallable) {
                  openIosGuide();
                }
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-foreground hover:bg-surface-muted transition-colors text-left cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
              <span>Instalar aplicativo</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            disabled={isPending}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 dark:text-[#FF8B9B] hover:bg-red-500/10 transition-colors text-left cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{isPending ? "Encerrando..." : "Encerrar Sessão"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
