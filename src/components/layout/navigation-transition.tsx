"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const HIGH_FREQUENCY_PREFETCH_ROUTES = new Set<string>([
  "/dashboard",
  "/dashboard/membros",
  "/dashboard/retail",
  "/dashboard/retail/pedidos",
  "/dashboard/retail/pagamentos",
  "/dashboard/retail/produtos",
  "/dashboard/retail/categorias",
  "/dashboard/configuracoes",
  "/admin",
  "/admin/empresas",
  "/admin/comercial",
]);

/**
 * Habilita prefetch nativo apenas nas rotas principais autorizadas de uso frequente,
 * mantendo rotas secundárias/detalhe sob demanda sem desperdício ou exposição multi-tenant.
 */
export function shouldPrefetchRoute(href: string): boolean {
  const cleanHref = href.split("?")[0]?.split("#")[0] || href;
  return HIGH_FREQUENCY_PREFETCH_ROUTES.has(cleanHref);
}

interface NavPendingState {
  from: string;
  to: string;
  token: number;
}

interface NavigationProgressContextValue {
  pendingHref: string | null;
  isNavigating: boolean;
  startNavigation: (href: string) => void;
}

const NavigationProgressContext = React.createContext<NavigationProgressContextValue>({
  pendingHref: null,
  isNavigating: false,
  startNavigation: () => {},
});

export function useNavigationProgress() {
  return React.useContext(NavigationProgressContext);
}

function normalizePath(href: string): string {
  const clean = href.split("?")[0]?.split("#")[0] || "/";
  if (clean.length > 1 && clean.endsWith("/")) {
    return clean.slice(0, -1);
  }
  return clean || "/";
}

/**
 * Provedor leve de transição de rotas para o AppShell persistente.
 * Deriva `isNavigating` comparando `navState.from === pathname`, zerando o estado
 * pendente no próprio frame de render em que a nova rota é exibida (sem re-render extra)
 * e gerenciando rolagem limpa em navegação para frente vs. histórico Voltar/Avançar.
 */
export function NavigationProgressProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/";
  const normalizedPathname = normalizePath(pathname);

  const [navState, setNavState] = React.useState<NavPendingState | null>(null);
  const safetyTimerRef = React.useRef<number | null>(null);
  const tokenCounterRef = React.useRef(0);
  const prevPathRef = React.useRef(normalizedPathname);
  const isPopNavigationRef = React.useRef(false);

  const isNavigating =
    navState !== null &&
    navState.from === normalizedPathname &&
    navState.to !== normalizedPathname;
  const pendingHref = isNavigating ? navState.to : null;

  React.useEffect(() => {
    const handlePopState = () => {
      isPopNavigationRef.current = true;
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (prevPathRef.current === normalizedPathname) {
      return;
    }
    prevPathRef.current = normalizedPathname;

    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    if (isPopNavigationRef.current) {
      isPopNavigationRef.current = false;
      return;
    }

    if (window.innerWidth >= 1024) {
      const contentScroller = document.querySelector<HTMLElement>(".de-content");
      if (contentScroller) {
        contentScroller.scrollTop = 0;
      }
    } else {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  }, [normalizedPathname]);

  const startNavigation = React.useCallback(
    (href: string) => {
      const targetPath = normalizePath(href);
      if (targetPath === normalizedPathname) {
        return;
      }

      isPopNavigationRef.current = false;
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
      }

      const nextToken = ++tokenCounterRef.current;
      setNavState({ from: normalizedPathname, to: targetPath, token: nextToken });

      safetyTimerRef.current = window.setTimeout(() => {
        setNavState((curr) => (curr && curr.token === nextToken ? null : curr));
        safetyTimerRef.current = null;
      }, 8000);
    },
    [normalizedPathname]
  );

  const value = React.useMemo<NavigationProgressContextValue>(
    () => ({ pendingHref, isNavigating, startNavigation }),
    [pendingHref, isNavigating, startNavigation]
  );

  return (
    <NavigationProgressContext.Provider value={value}>
      {children}
    </NavigationProgressContext.Provider>
  );
}

/**
 * Barra discreta de 2px no topo do workspace visível apenas durante navegações pendentes.
 */
export function NavigationProgressBar() {
  const { isNavigating } = useNavigationProgress();

  return (
    <div
      aria-hidden="true"
      data-nav-progress={isNavigating ? "active" : "idle"}
      className="de-nav-progress-track"
    >
      <div className="de-nav-progress-bar" />
    </div>
  );
}

/**
 * Envolve exclusivamente o miolo da página (`{children}`), animando apenas a entrada
 * quando `pathname` muda — sem remontar Sidebar, Topbar, Tema ou queries de filtro.
 */
export function RouteTransitionStage({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/";

  return (
    <div key={pathname} className="de-page-enter min-w-0">
      {children}
    </div>
  );
}
