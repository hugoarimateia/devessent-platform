"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  LayoutDashboard,
  Users,
  Activity,
  Store,
  ClipboardList,
  CreditCard,
  Package,
  Tag,
  SlidersHorizontal,
  Receipt,
  Settings,
  Shield,
  Building2,
  PlusCircle,
  Palette,
  ArrowRight,
  X,
} from "lucide-react";

interface QuickNavItem {
  href: string;
  label: string;
  section: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface QuickNavCommandProps {
  contextMode: "platform" | "tenant";
  activeRole?: string;
  isPlatformAdmin?: boolean;
  hasActiveTenant?: boolean;
}

/**
 * Busca Rápida Funcional (`⌘K` / `Ctrl+K`) para Navegação Interna DevEssent.
 * - Lista exclusivamente rotas reais autorizadas ao papel/contexto ativo do usuário.
 * - Usa `<dialog closedby="any">` nativo com fallback light-dismiss Safari.
 */
export function QuickNavCommand({
  contextMode,
  activeRole = "staff",
  isPlatformAdmin = false,
  hasActiveTenant = true,
}: QuickNavCommandProps) {
  const router = useRouter();
  const dialogRef = React.useRef<HTMLDialogElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const pressedOutsideRef = React.useRef(false);
  const [query, setQuery] = React.useState("");
  const titleId = React.useId();

  const canManage =
    activeRole === "platform_admin" ||
    activeRole === "owner" ||
    activeRole === "manager";
  const canViewBilling =
    activeRole === "platform_admin" || activeRole === "owner";

  const items = React.useMemo<QuickNavItem[]>(() => {
    const list: QuickNavItem[] = [];

    if (contextMode === "platform") {
      list.push(
        { href: "/admin", label: "Visão Global", section: "Governança SaaS", keywords: "admin home painel global", icon: Shield },
        { href: "/admin/empresas", label: "Empresas", section: "Governança SaaS", keywords: "tenants clientes estabelecimentos", icon: Building2 },
        { href: "/admin/empresas/nova", label: "Cadastrar Nova Empresa", section: "Governança SaaS", keywords: "novo tenant criar", icon: PlusCircle },
        { href: "/admin/comercial", label: "Comercial & Billing", section: "Governança SaaS", keywords: "assinaturas planos contratos 50/50 faturamento", icon: Receipt },
        { href: "/admin/sites", label: "Customização de Sites", section: "Governança SaaS", keywords: "vitrine loja tema branding", icon: Palette },
        { href: "/admin/atividades", label: "Atividades Globais", section: "Governança SaaS", keywords: "auditoria logs eventos", icon: Activity },
        { href: "/dashboard", label: "Ir para Área de Trabalho", section: "Contexto", keywords: "dashboard tenant", icon: LayoutDashboard }
      );
      return list;
    }

    list.push({
      href: "/dashboard",
      label: "Visão Geral",
      section: "Operação",
      keywords: "inicio home dashboard kpis graficos",
      icon: LayoutDashboard,
    });

    if (hasActiveTenant) {
      list.push({
        href: "/dashboard/membros",
        label: "Membros & Equipe",
        section: "Operação",
        keywords: "usuarios equipe convites papeis",
        icon: Users,
      });
      if (canManage) {
        list.push({
          href: "/dashboard/atividades",
          label: "Atividades & Auditoria",
          section: "Operação",
          keywords: "logs historico eventos",
          icon: Activity,
        });
      }

      list.push({
        href: "/dashboard/retail",
        label: "Painel Retail",
        section: "Comercial · Retail",
        keywords: "loja catalogo comercial",
        icon: Store,
      });
      if (canManage) {
        list.push(
          {
            href: "/dashboard/retail/pedidos",
            label: "Pedidos",
            section: "Comercial · Retail",
            keywords: "vendas solicitacoes entregas pedidos",
            icon: ClipboardList,
          },
          {
            href: "/dashboard/retail/pagamentos",
            label: "Pagamentos",
            section: "Comercial · Retail",
            keywords: "recebimentos pix cartao checkout",
            icon: CreditCard,
          }
        );
      }
      list.push(
        {
          href: "/dashboard/retail/produtos",
          label: "Produtos",
          section: "Comercial · Retail",
          keywords: "itens estoque precos catalogo",
          icon: Package,
        },
        {
          href: "/dashboard/retail/categorias",
          label: "Categorias",
          section: "Comercial · Retail",
          keywords: "grupos departamentos",
          icon: Tag,
        }
      );
      if (canManage) {
        list.push({
          href: "/dashboard/retail/configuracoes",
          label: "Loja & Operação",
          section: "Comercial · Retail",
          keywords: "vitrine configuracoes loja",
          icon: SlidersHorizontal,
        });
      }

      if (canViewBilling) {
        list.push({
          href: "/dashboard/assinatura",
          label: "Minha Assinatura",
          section: "Configurações",
          keywords: "billing mensalidade plano contrato",
          icon: Receipt,
        });
      }
      list.push({
        href: "/dashboard/configuracoes",
        label: "Configurações da Unidade",
        section: "Configurações",
        keywords: "identidade marca dados empresa",
        icon: Settings,
      });
    }

    if (isPlatformAdmin) {
      list.push({
        href: "/admin",
        label: "Console Global (Admin)",
        section: "Administração Técnica",
        keywords: "admin governanca saas comercial",
        icon: Shield,
      });
    }

    return list;
  }, [contextMode, hasActiveTenant, canManage, canViewBilling, isPlatformAdmin]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  const openDialog = React.useCallback(() => {
    const d = dialogRef.current;
    if (d && !d.open) {
      setQuery("");
      d.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, []);

  const closeDialog = React.useCallback(() => {
    const d = dialogRef.current;
    if (d && d.open) {
      d.returnValue = "";
      d.close();
    }
  }, []);

  // Atalho real ⌘K / Ctrl+K
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialogRef.current?.open) {
          closeDialog();
        } else {
          openDialog();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openDialog, closeDialog]);

  const navigateTo = (href: string) => {
    closeDialog();
    router.push(href);
  };

  const isPointerOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const d = dialogRef.current;
    if (!d) return false;
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        aria-label="Abrir busca rápida na plataforma (Ctrl+K)"
        className="hidden md:inline-flex items-center justify-between gap-3 md:w-44 lg:w-52 xl:w-[340px] min-w-0 shrink h-11 px-4 rounded-full border border-[var(--de-border)] bg-[var(--de-surface)] hover:border-[var(--de-border-strong)] hover:bg-[var(--de-surface-raised)]/65 text-[13.5px] text-[var(--de-text-muted)] transition-colors cursor-pointer"
      >
        <span className="inline-flex items-center gap-2.5 truncate">
          <Search className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
          <span className="truncate">Buscar na DevEssent...</span>
        </span>
        <kbd className="font-mono text-[10.5px] px-2 py-0.5 rounded-md bg-[var(--de-surface-raised)] border border-[var(--de-border)] text-[var(--de-text-muted)] shrink-0">
          ⌘ K
        </kbd>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...({ closedby: "any" } as Record<string, string>)}
        onPointerDown={(e) => {
          if (!("closedBy" in HTMLDialogElement.prototype)) {
            pressedOutsideRef.current = isPointerOutside(e);
          }
        }}
        onPointerUp={(e) => {
          if (
            !("closedBy" in HTMLDialogElement.prototype) &&
            pressedOutsideRef.current &&
            isPointerOutside(e)
          ) {
            closeDialog();
          }
          pressedOutsideRef.current = false;
        }}
        className="m-auto w-[min(92vw,520px)] rounded-2xl border border-surface-border bg-surface text-foreground p-0 shadow-elevated overflow-hidden"
      >
        <h2 id={titleId} className="sr-only">
          Navegação rápida DevEssent Platform
        </h2>
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-surface-border">
          <Search className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered[0]) {
                e.preventDefault();
                navigateTo(filtered[0].href);
              }
            }}
            placeholder="Ir para módulo, pedidos, produtos, billing..."
            aria-label="Filtrar módulos da plataforma"
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-foreground-muted/70 focus:outline-none"
          />
          <button
            type="button"
            onClick={closeDialog}
            aria-label="Fechar busca rápida"
            className="p-1 rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-foreground-muted">
              Nenhum módulo correspondente à busca.
            </p>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => navigateTo(item.href)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-surface-muted transition-colors cursor-pointer group"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-surface-muted border border-surface-border flex items-center justify-center text-accent shrink-0">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-foreground truncate">
                        {item.label}
                      </span>
                      <span className="block text-[10.5px] text-foreground-muted truncate">
                        {item.section}
                      </span>
                    </span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-foreground-muted opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </dialog>
    </>
  );
}
