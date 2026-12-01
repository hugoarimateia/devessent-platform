"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { RetailPaymentWithDetails } from "../types/retail.types";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_PRESENTATION } from "../domain/payment-invariants";
import {
  getImplementedCapabilitiesByProvider,
  getPaymentProviderDisplayName,
} from "../payments/payment-capabilities";
import { ProductInvariants } from "../domain/product-invariants";
import { RetailPaymentStatusBadge } from "./retail-payment-status-badge";
import { RetailOrderStatusBadge } from "./retail-order-status-badge";
import {
  cancelPendingRetailPaymentAction,
  reconcileRetailPaymentAction,
  requestRetailPaymentRefundAction,
} from "../actions/retail-payment.actions";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { AlertBanner } from "@/components/ui/alert-banner";

interface RetailPaymentDetailProps {
  tenantId: string;
  payment: RetailPaymentWithDetails;
  canManagePayments: boolean;
}

export function RetailPaymentDetail({
  tenantId,
  payment: initialPayment,
  canManagePayments,
}: RetailPaymentDetailProps) {
  const router = useRouter();
  const [payment, setPayment] = React.useState(initialPayment);
  const [isPending, startTransition] = React.useTransition();
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const isApprovedOrRefunded =
    payment.status === "paid" ||
    payment.status === "partially_refunded" ||
    payment.status === "refunded";
  const approvedCents = isApprovedOrRefunded ? payment.amountCents : 0;
  const remainingRefundableCents = Math.max(
    0,
    approvedCents - payment.refundedAmountCents
  );

  const [refundAmountCents, setRefundAmountCents] = React.useState<number | null>(
    remainingRefundableCents
  );
  const [refundAmountError, setRefundAmountError] = React.useState<string | null>(null);
  const [refundReason, setRefundReason] = React.useState("");
  const [showRefundBox, setShowRefundBox] = React.useState(false);

  React.useEffect(() => {
    setPayment(initialPayment);
    const app =
      initialPayment.status === "paid" ||
      initialPayment.status === "partially_refunded" ||
      initialPayment.status === "refunded"
        ? initialPayment.amountCents
        : 0;
    const rem = Math.max(0, app - initialPayment.refundedAmountCents);
    setRefundAmountCents(rem);
    setRefundAmountError(null);
  }, [initialPayment]);

  function handleReconcile() {
    setFeedback(null);
    startTransition(async () => {
      const res = await reconcileRetailPaymentAction(tenantId, payment.id);
      if (!res.success || !res.data) {
        setFeedback({
          type: "error",
          text: res.error || "Não foi possível reconciliar a transação.",
        });
        return;
      }
      setPayment(res.data);
      setFeedback({
        type: "success",
        text: res.message || "Reconciliação concluída com sucesso.",
      });
      router.refresh();
    });
  }

  function handleCancelPending() {
    setFeedback(null);
    startTransition(async () => {
      const res = await cancelPendingRetailPaymentAction(
        tenantId,
        payment.id,
        "cancelled"
      );
      if (!res.success || !res.data) {
        setFeedback({
          type: "error",
          text: res.error || "Não foi possível cancelar a sessão pendente.",
        });
        return;
      }
      setPayment(res.data);
      setFeedback({
        type: "success",
        text: res.message || "Sessão pendente cancelada.",
      });
      router.refresh();
    });
  }

  function handleRefundSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (refundAmountError || refundAmountCents === null || refundAmountCents <= 0) {
      setFeedback({
        type: "error",
        text: refundAmountError || "Informe um valor válido em reais para o estorno.",
      });
      return;
    }

    if (refundAmountCents > remainingRefundableCents) {
      setFeedback({
        type: "error",
        text: "O valor solicitado excede o saldo disponível para estorno.",
      });
      return;
    }

    const amountCents = refundAmountCents;

    if (refundReason.trim().length < 3) {
      setFeedback({
        type: "error",
        text: "Informe o motivo comercial do estorno (mínimo de 3 caracteres).",
      });
      return;
    }

    startTransition(async () => {
      const idempotencyKey = `refund_${payment.id}_${amountCents}_${Date.now()}`;
      const res = await requestRetailPaymentRefundAction(
        tenantId,
        payment.id,
        amountCents,
        refundReason.trim(),
        idempotencyKey
      );
      if (!res.success || !res.data) {
        setFeedback({
          type: "error",
          text: res.error || "Falha ao processar estorno junto ao provedor.",
        });
        return;
      }
      setPayment(res.data);
      setShowRefundBox(false);
      setRefundReason("");
      setFeedback({
        type: "success",
        text: res.message || "Estorno confirmado e registrado com sucesso.",
      });
      router.refresh();
    });
  }

  const methodLabel = payment.paymentMethod
    ? PAYMENT_METHOD_LABELS[payment.paymentMethod]
    : payment.paymentMethodLabel || "Checkout Pro (Hospedado)";
  const statusMeta = PAYMENT_STATUS_PRESENTATION[payment.status];
  const orderNumber = payment.order.orderNumber;
  const providerDisplayName = getPaymentProviderDisplayName(payment.provider);
  const providerCapabilities = getImplementedCapabilitiesByProvider(payment.provider);
  const canCancelPendingByCapability = providerCapabilities.cancelPending;
  const canRefundByCapability =
    providerCapabilities.fullRefund || providerCapabilities.partialRefund;

  return (
    <div className="space-y-6">
      {/* Cabeçalho e Navegação */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            href="/dashboard/retail/pagamentos"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground-muted hover:text-foreground mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar para Recebimentos & Pagamentos
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold font-display text-foreground tracking-tight">
              Transação do Pedido {orderNumber}
            </h1>
            <RetailPaymentStatusBadge status={payment.status} showFullLabel />
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase tracking-wider bg-accent/12 text-accent border border-accent/25">
              Sandbox
            </span>
          </div>
          <p className="text-xs text-foreground-muted mt-1">
            {statusMeta?.description} · Referência:{" "}
            <span className="font-mono">{payment.externalReference}</span>
          </p>
        </div>

        {canManagePayments && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={handleReconcile}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPending ? "animate-spin" : ""}`} aria-hidden="true" />
              Verificar status
            </Button>

            {payment.status === "pending" && canCancelPendingByCapability && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={handleCancelPending}
                className="border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300"
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Cancelar cobrança pendente
              </Button>
            )}

            {(payment.status === "paid" || payment.status === "partially_refunded") &&
              remainingRefundableCents > 0 &&
              canRefundByCapability && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setShowRefundBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Solicitar estorno
                </button>
              )}
          </div>
        )}
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.type === "success" ? "success" : "error"}
          title={feedback.type === "success" ? "Operação concluída" : "Não foi possível concluir"}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.text}
        </AlertBanner>
      )}

      {/* Alerta de Divergência */}
      {payment.divergenceAlert && (
        <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-rose-800 dark:text-rose-200">
              Confirmação automática bloqueada por divergência
            </h2>
            <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">
              Motivo detectado na conciliação:{" "}
              <strong className="font-mono">{payment.divergenceAlert}</strong>
            </p>
            <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-1">
              Por segurança, o pedido não foi marcado como pago automaticamente. Verifique os detalhes técnicos de conciliação abaixo.
            </p>
          </div>
        </div>
      )}

      {/* Formulário de Estorno Confirmado */}
      {showRefundBox && canManagePayments && (
        <form
          onSubmit={handleRefundSubmit}
          className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.06] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Solicitar Estorno (Sandbox)
              </h3>
              <p className="text-xs text-foreground-muted">
                O status só será atualizado após confirmação do estorno pelo provedor. Saldo disponível:{" "}
                <strong>
                  {ProductInvariants.formatCentsToCurrency(
                    remainingRefundableCents,
                    payment.currency
                  )}
                </strong>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="refund-amount-input">Valor a estornar (R$)</Label>
              <CurrencyInput
                id="refund-amount-input"
                valueCents={refundAmountCents}
                allowEmpty={false}
                allowZero={false}
                aria-invalid={Boolean(refundAmountError)}
                onValueChange={(res) => {
                  setRefundAmountError(res.error);
                  if (res.error === null) {
                    setRefundAmountCents(res.cents);
                  }
                }}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl border border-surface-border bg-background font-mono text-base sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
              />
              {refundAmountError && (
                <p role="alert" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {refundAmountError}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <Label htmlFor="refund-reason-input">Motivo do estorno</Label>
              <Input
                id="refund-reason-input"
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Ex.: Desistência do comprador antes do envio"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowRefundBox(false)}
            >
              Cancelar
            </Button>
            <button
              type="submit"
              disabled={isPending}
              className="min-h-[36px] px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {isPending ? "Processando estorno..." : "Confirmar estorno"}
            </button>
          </div>
        </form>
      )}

      {/* Resumo Financeiro e Conta Recebedora */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-surface-border bg-surface p-5 space-y-4 shadow-[var(--shadow-card)]">
          <h2 className="text-sm font-semibold text-foreground">
            Resumo Financeiro da Transação
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-surface-muted/60 border border-surface-border">
              <span className="text-[11px] text-foreground-muted block">
                Valor do Pedido
              </span>
              <span className="text-base font-bold font-display text-foreground tabular-nums">
                {ProductInvariants.formatCentsToCurrency(payment.amountCents, payment.currency)}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-surface-muted/60 border border-surface-border">
              <span className="text-[11px] text-foreground-muted block">
                Valor Aprovado
              </span>
              <span className="text-base font-bold font-display text-emerald-600 dark:text-emerald-400 tabular-nums">
                {ProductInvariants.formatCentsToCurrency(approvedCents, payment.currency)}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-surface-muted/60 border border-surface-border">
              <span className="text-[11px] text-foreground-muted block">
                Valor Estornado
              </span>
              <span className="text-base font-bold font-display text-amber-600 dark:text-amber-400 tabular-nums">
                {ProductInvariants.formatCentsToCurrency(
                  payment.refundedAmountCents,
                  payment.currency
                )}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-surface-muted/60 border border-surface-border">
              <span className="text-[11px] text-foreground-muted block">
                Saldo Líquido
              </span>
              <span className="text-base font-bold font-display text-foreground tabular-nums">
                {ProductInvariants.formatCentsToCurrency(
                  Math.max(0, approvedCents - payment.refundedAmountCents),
                  payment.currency
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-surface-border text-xs">
            <div>
              <span className="text-foreground-muted">Pedido Comercial: </span>
              <Link
                href={`/dashboard/retail/pedidos/${payment.orderId}`}
                className="font-mono font-bold text-accent hover:underline inline-flex items-center gap-1"
              >
                {orderNumber}
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </Link>{" "}
              <span className="ml-1.5">
                <RetailOrderStatusBadge status={payment.order.status} />
              </span>
            </div>

            <div>
              <span className="text-foreground-muted">Comprador: </span>
              <strong className="text-foreground">
                {payment.customerNameMinimized || "Cliente"}
              </strong>
              {payment.payerEmailMasked && (
                <span className="ml-1.5 font-mono text-foreground-muted">
                  ({payment.payerEmailMasked})
                </span>
              )}
            </div>

            <div>
              <span className="text-foreground-muted">Meio de Pagamento: </span>
              <strong className="text-foreground">{methodLabel}</strong>
            </div>

            <div>
              <span className="text-foreground-muted">Código da Transação: </span>
              <span className="font-mono text-foreground">
                {payment.externalPaymentId || "Aguardando confirmação"}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-surface-border bg-surface p-5 space-y-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              Destino do Recebimento
            </h2>
          </div>
          <p className="text-xs text-foreground-muted">
            Transação processada diretamente para a conta vinculada ao estabelecimento.
          </p>
          <div className="space-y-2 text-xs pt-2 border-t border-surface-border">
            <div className="flex justify-between">
              <span className="text-foreground-muted">Provedor:</span>
              <span className="font-semibold text-foreground">
                {providerDisplayName}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">Ambiente:</span>
              <span className="font-mono font-semibold text-accent uppercase">
                {payment.environment}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">Conta recebedora:</span>
              <span className="font-mono font-semibold text-foreground">
                {payment.sellerAccountId}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">Moeda:</span>
              <span className="font-mono font-semibold text-foreground">
                {payment.currency}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Detalhes técnicos e conciliação (recolhível para suporte/auditoria, aberto se houver divergência) */}
      <details
        open={Boolean(payment.divergenceAlert)}
        className="rounded-2xl border border-surface-border bg-surface shadow-[var(--shadow-card)] overflow-hidden"
      >
        <summary className="px-5 py-4 cursor-pointer select-none flex items-center justify-between gap-2 text-sm font-semibold text-foreground hover:bg-surface-muted/40 transition-colors">
          <span>
            Detalhes técnicos e conciliação ({payment.attempts.length} tentativa(s) · {payment.events.length} evento(s))
          </span>
          <span className="text-xs font-normal text-foreground-muted">Suporte e auditoria</span>
        </summary>

        <div className="p-5 pt-2 space-y-5 border-t border-surface-border">
          {/* Histórico de Tentativas de Checkout */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
              Tentativas de pagamento ({payment.attempts.length})
            </h3>

            {payment.attempts.length === 0 ? (
              <p className="text-xs text-foreground-muted">
                Nenhuma tentativa registrada.
              </p>
            ) : (
              <div className="space-y-2">
                {payment.attempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-3 rounded-xl border border-surface-border bg-surface-muted/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">
                          Tentativa #{att.attemptNumber}
                        </span>
                        <RetailPaymentStatusBadge status={att.status} />
                        <span className="font-mono text-[11px] text-foreground-muted">
                          Pref: {att.externalAttemptId || "—"}
                        </span>
                      </div>
                      <div className="text-[11px] text-foreground-muted">
                        Chave de idempotência:{" "}
                        <span className="font-mono">{att.idempotencyKey}</span>
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-foreground-muted">
                      <div className="font-semibold text-foreground tabular-nums">
                        {ProductInvariants.formatCentsToCurrency(att.amountCents, att.currency)}
                      </div>
                      <div>
                        {new Date(att.createdAt).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Trilha de Eventos e Notificações Autenticadas */}
          <div className="space-y-3 pt-4 border-t border-surface-border">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
              Eventos recebidos do provedor ({payment.events.length})
            </h3>

            {payment.events.length === 0 ? (
              <p className="text-xs text-foreground-muted">
                Nenhum evento de conciliação recebido do provedor até o momento.
              </p>
            ) : (
              <div className="space-y-2.5">
                {payment.events.map((evt) => (
                  <div
                    key={evt.id}
                    className="p-3.5 rounded-xl border border-surface-border bg-surface-muted/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          {evt.eventType}
                        </span>
                        {evt.signatureVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Assinatura verificada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25">
                            Assinatura não verificada
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-surface-muted border border-surface-border text-foreground-muted">
                          {evt.processingStatus}
                        </span>
                      </div>
                      <div className="text-[11px] text-foreground-muted font-mono">
                        Evento: {evt.externalEventId}
                      </div>
                      {evt.errorMessage && (
                        <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                          Detalhe: {evt.errorMessage}
                        </div>
                      )}
                    </div>

                    <div className="text-right text-[11px] text-foreground-muted shrink-0">
                      <div className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {new Date(evt.createdAt).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
