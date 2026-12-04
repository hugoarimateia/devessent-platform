"use client";

import * as React from "react";
import { Activity, ShieldCheck, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductInvariants } from "../domain/product-invariants";
import type {
  RetailPaymentConnectionSummary,
  RetailPaymentStats,
} from "../types/retail.types";

interface RetailPaymentsReconciliationPanelProps {
  stats: RetailPaymentStats;
  connections: RetailPaymentConnectionSummary[];
  onOpenTransactionsTab: () => void;
}

export function RetailPaymentsReconciliationPanel({
  stats,
  connections,
  onOpenTransactionsTab,
}: RetailPaymentsReconciliationPanelProps) {
  const activeScopedCount = connections.filter(
    (c) => c.status === "connected" && Boolean(c.publicId)
  ).length;
  const legacyCount = connections.filter(
    (c) => c.status === "connected" && !c.publicId
  ).length;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-surface-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold text-foreground">
              Saúde da Conciliação & Webhooks Escopados
            </h2>
            <p className="text-xs sm:text-sm text-foreground-muted">
              Acompanhamento consolidado do vínculo histórico de pagamentos e das notificações
              assíncronas recebidas por conexão.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onOpenTransactionsTab}>
            Ver lista de transações
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-surface-border bg-surface-muted/50 p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-foreground-muted">
              <span>Roteamento Webhook Ativo</span>
              <Webhook className="w-4 h-4 text-accent" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-foreground">
              {activeScopedCount} escopada(s) · {legacyCount} legada(s)
            </p>
            <p className="text-[11px] text-foreground-muted">
              Deduplicação única preservada entre rota escopada e legada.
            </p>
          </div>

          <div className="rounded-xl border border-surface-border bg-surface-muted/50 p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-foreground-muted">
              <span>Transações Aguardando Confirmação</span>
              <Activity className="w-4 h-4 text-amber-500" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-foreground">
              {stats.pendingPaymentsCount} pendente(s)
            </p>
            <p className="text-[11px] text-foreground-muted">
              Total pendente: {ProductInvariants.formatCentsToCurrency(stats.pendingCents, "BRL")}
            </p>
          </div>

          <div className="rounded-xl border border-surface-border bg-surface-muted/50 p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-foreground-muted">
              <span>Vínculo Financeiro Histórico</span>
              <ShieldCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-foreground">
              {stats.paidOrdersCount} liquidada(s)
            </p>
            <p className="text-[11px] text-foreground-muted">
              Líquido confirmado: {ProductInvariants.formatCentsToCurrency(stats.netReceivedCents, "BRL")}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
