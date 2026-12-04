"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { RetailMerchantConnectionsPanel } from "./retail-merchant-connections-panel";
import { RetailPaymentsReconciliationPanel } from "./retail-payments-reconciliation-panel";
import { RetailPaymentsTable } from "./retail-payments-table";
import type {
  MercadoPagoOAuthPublicStatus,
  RetailPayment,
  RetailPaymentConnectionSummary,
  RetailPaymentRoutingConfigSummary,
  RetailPaymentStats,
} from "../types/retail.types";

export type RetailPaymentsWorkspaceTab = "transacoes" | "contas" | "conciliacao";

const TAB_DEFINITIONS: Array<{
  key: RetailPaymentsWorkspaceTab;
  label: string;
}> = [
  { key: "transacoes", label: "Transações" },
  { key: "contas", label: "Contas & integrações" },
  { key: "conciliacao", label: "Conciliação" },
];

function normalizeTabParam(
  rawTab?: string,
  oauthStatusParam?: string
): RetailPaymentsWorkspaceTab {
  if (rawTab === "transacoes" || rawTab === "contas" || rawTab === "conciliacao") {
    return rawTab;
  }
  if (oauthStatusParam) {
    return "contas";
  }
  return "transacoes";
}

interface RetailPaymentsWorkspaceProps {
  tenantId: string;
  canManageConnections: boolean;
  initialTab?: string;
  oauthStatusParam?: string;
  oauthCodeParam?: string;
  items: RetailPayment[];
  totalCount: number;
  page: number;
  totalPages: number;
  stats: RetailPaymentStats;
  connection: RetailPaymentConnectionSummary;
  connections: RetailPaymentConnectionSummary[];
  routing: RetailPaymentRoutingConfigSummary | null;
  oauthPublicStatus: MercadoPagoOAuthPublicStatus;
  initialStatusFilter: string;
  initialMethodFilter: string;
  initialPeriodDays: string;
  initialSearch: string;
}

export function RetailPaymentsWorkspace({
  tenantId,
  canManageConnections,
  initialTab,
  oauthStatusParam,
  oauthCodeParam,
  items,
  totalCount,
  page,
  totalPages,
  stats,
  connection,
  connections,
  routing,
  oauthPublicStatus,
  initialStatusFilter,
  initialMethodFilter,
  initialPeriodDays,
  initialSearch,
}: RetailPaymentsWorkspaceProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const resolvedInitialTab = normalizeTabParam(initialTab, oauthStatusParam);
  const [activeTab, setActiveTab] =
    React.useState<RetailPaymentsWorkspaceTab>(resolvedInitialTab);

  React.useEffect(() => {
    const paramTab = searchParams.get("tab") ?? undefined;
    const paramOAuth = searchParams.get("oauth_status") ?? undefined;
    if (paramTab || paramOAuth) {
      setActiveTab(normalizeTabParam(paramTab, paramOAuth));
    }
  }, [searchParams]);

  function activateTab(nextTab: RetailPaymentsWorkspaceTab) {
    setActiveTab(nextTab);
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (nextTab === "transacoes") {
      params.delete("tab");
    } else {
      params.set("tab", nextTab);
    }
    const qs = params.toString();
    const nextUrl = qs ? `${pathname}?${qs}` : pathname;
    window.history.replaceState(null, "", nextUrl);
  }

  function dismissOAuthBanner() {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.delete("oauth_status");
    params.delete("oauth_code");
    if (activeTab === "contas") {
      params.set("tab", "contas");
    }
    const qs = params.toString();
    const nextUrl = qs ? `${pathname}?${qs}` : pathname;
    window.history.replaceState(null, "", nextUrl);
  }

  function handleTabListKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const focusedIndex = tabRefs.current.findIndex(
      (btn) => btn === document.activeElement
    );
    if (focusedIndex < 0) return;

    const total = TAB_DEFINITIONS.length;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      tabRefs.current[(focusedIndex + 1) % total]?.focus();
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      tabRefs.current[(focusedIndex - 1 + total) % total]?.focus();
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      tabRefs.current[0]?.focus();
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      tabRefs.current[total - 1]?.focus();
    }
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Seções de pagamentos"
        onKeyDown={handleTabListKeyDown}
        className="flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-surface-border pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TAB_DEFINITIONS.map((tab, index) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.key}`}
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => activateTab(tab.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  activateTab(tab.key);
                }
              }}
              className={`relative shrink-0 whitespace-nowrap min-h-[42px] px-4 py-2.5 text-sm rounded-t-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-inset cursor-pointer inline-flex items-center gap-2 ${
                isActive
                  ? "font-semibold text-foreground after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-accent"
                  : "font-medium text-foreground-muted hover:text-foreground hover:bg-surface-muted/50"
              }`}
            >
              <span>{tab.label}</span>
              {tab.key === "contas" && connections.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold bg-surface-muted border border-surface-border text-foreground-muted">
                  {connections.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="panel-transacoes"
        aria-labelledby="tab-transacoes"
        tabIndex={0}
        hidden={activeTab !== "transacoes"}
        className="focus-visible:outline-none"
      >
        <RetailPaymentsTable
          items={items}
          totalCount={totalCount}
          page={page}
          totalPages={totalPages}
          stats={stats}
          connection={connection}
          initialStatusFilter={initialStatusFilter}
          initialMethodFilter={initialMethodFilter}
          initialPeriodDays={initialPeriodDays}
          initialSearch={initialSearch}
          onOpenConnectionsTab={() => activateTab("contas")}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-contas"
        aria-labelledby="tab-contas"
        tabIndex={0}
        hidden={activeTab !== "contas"}
        className="focus-visible:outline-none"
      >
        <RetailMerchantConnectionsPanel
          tenantId={tenantId}
          canManageConnections={canManageConnections}
          connections={connections}
          routing={routing}
          oauthPublicStatus={oauthPublicStatus}
          oauthStatusParam={oauthStatusParam}
          oauthCodeParam={oauthCodeParam}
          onDismissOAuthBanner={dismissOAuthBanner}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-conciliacao"
        aria-labelledby="tab-conciliacao"
        tabIndex={0}
        hidden={activeTab !== "conciliacao"}
        className="focus-visible:outline-none"
      >
        <RetailPaymentsReconciliationPanel
          stats={stats}
          connections={connections}
          onOpenTransactionsTab={() => activateTab("transacoes")}
        />
      </div>
    </div>
  );
}
