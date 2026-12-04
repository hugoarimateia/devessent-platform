"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Unlink,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  deactivateStorePaymentConnectionAction,
  refreshStorePaymentConnectionTokenAction,
  startMercadoPagoOAuthAction,
  testStorePaymentConnectionAction,
  toggleStoreHostedCheckoutPauseAction,
} from "../actions/retail-payment.actions";
import { getPaymentProviderDisplayName } from "../payments/payment-capabilities";
import type {
  MercadoPagoOAuthPublicStatus,
  RetailPaymentAuthorizationState,
  RetailPaymentConnectionSummary,
  RetailPaymentRoutingConfigSummary,
} from "../types/retail.types";

interface RetailMerchantConnectionsPanelProps {
  tenantId: string;
  canManageConnections: boolean;
  connections: RetailPaymentConnectionSummary[];
  routing: RetailPaymentRoutingConfigSummary | null;
  oauthPublicStatus: MercadoPagoOAuthPublicStatus;
  oauthStatusParam?: string;
  oauthCodeParam?: string;
  onDismissOAuthBanner?: () => void;
}

interface OAuthFeedbackEntry {
  tone: "success" | "warning" | "error";
  title: string;
  description: string;
}

const OAUTH_FEEDBACK_ALLOWLIST: Record<string, OAuthFeedbackEntry> = {
  "succeeded:oauth_connected": {
    tone: "success",
    title: "Conta Mercado Pago conectada",
    description:
      "Sua conta recebedora Sandbox foi validada e autenticada com OAuth 2.0 + PKCE. As credenciais permanecem protegidas no servidor.",
  },
  "cancelled:oauth_cancelled": {
    tone: "warning",
    title: "Autorização cancelada",
    description:
      "O fluxo de autorização no Mercado Pago foi cancelado antes da conclusão. Nenhuma alteração foi feita na conexão atual.",
  },
  "error:sandbox_account_required": {
    tone: "error",
    title: "Conta de teste Sandbox obrigatória",
    description:
      "Por segurança, este ambiente aceita apenas contas de vendedor marcadas como usuário de teste (test_user) do Mercado Pago Brasil.",
  },
  "error:state_expired": {
    tone: "error",
    title: "Sessão de autorização expirada",
    description:
      "O tempo limite de 10 minutos para concluir a autorização expirou. Inicie a conexão novamente.",
  },
  "error:invalid_state": {
    tone: "error",
    title: "Validação de estado OAuth rejeitada",
    description:
      "O identificador de estado retornado não é válido ou já foi utilizado em uma requisição anterior.",
  },
  "error:actor_mismatch": {
    tone: "error",
    title: "Sessão de usuário divergente",
    description:
      "A conclusão do OAuth precisa ocorrer na mesma sessão autenticada que iniciou a autorização.",
  },
  "error:tenant_mismatch": {
    tone: "error",
    title: "Estabelecimento divergente",
    description:
      "O estabelecimento ativo na sessão não corresponde ao estabelecimento que iniciou o fluxo OAuth.",
  },
  "error:permission_revoked": {
    tone: "error",
    title: "Permissão insuficiente",
    description:
      "Sua função atual neste estabelecimento não possui permissão para concluir conexões financeiras.",
  },
  "error:stage1_replacement_blocked": {
    tone: "warning",
    title: "Troca de conta aguardando atualização de base",
    description:
      "Já existe outra conta recebedora ativa nesta loja enquanto a migração multi-conexão ainda não foi habilitada.",
  },
  "error:stage1_archived_blocked": {
    tone: "warning",
    title: "Histórico preservado na base atual",
    description:
      "A substituição completa de conexões arquivadas exige a liberação operacional da próxima etapa de migração.",
  },
  "error:stage1_single_connection": {
    tone: "warning",
    title: "Conexão única ativa",
    description:
      "Este ambiente opera atualmente com uma conta recebedora ativa por estabelecimento.",
  },
  "error:immutable_identity": {
    tone: "error",
    title: "Identidade da conta recebedora preservada",
    description:
      "Reconecte a mesma conta recebedora original ou aguarde a etapa multi-conexão para vincular uma conta distinta.",
  },
  "error:identity_mismatch": {
    tone: "error",
    title: "Divergência na conta retornada",
    description:
      "A identidade da conta retornada pelo Mercado Pago não pôde ser conciliada com a solicitação.",
  },
  "error:code_rejected": {
    tone: "error",
    title: "Código de autorização recusado",
    description:
      "O Mercado Pago recusou a troca do código OAuth. Tente iniciar uma nova conexão.",
  },
  "error:provider_unavailable": {
    tone: "error",
    title: "Provedor temporariamente indisponível",
    description:
      "Não foi possível confirmar a identidade da conta junto ao Mercado Pago no momento. Tente novamente em instantes.",
  },
  "error:state_claim_failed": {
    tone: "error",
    title: "Estado OAuth já consumido",
    description:
      "Esta solicitação OAuth já foi processada ou expirada. Inicie um novo fluxo.",
  },
  "error:OAUTH_SESSION_REQUIRED": {
    tone: "error",
    title: "Sessão expirada",
    description: "Faça login novamente antes de conectar uma conta Mercado Pago.",
  },
  "error:OAUTH_TENANT_REQUIRED": {
    tone: "error",
    title: "Estabelecimento não selecionado",
    description: "Selecione um estabelecimento ativo antes de iniciar a conexão OAuth.",
  },
  "error:RATE_LIMIT_EXCEEDED": {
    tone: "warning",
    title: "Muitas tentativas em sequência",
    description: "Aguarde alguns instantes antes de tentar iniciar ou concluir o OAuth novamente.",
  },
  "error:CSRF_CROSS_SITE_BLOCKED": {
    tone: "error",
    title: "Solicitação externa bloqueada",
    description: "O fluxo OAuth só pode ser iniciado diretamente pelo painel da loja.",
  },
};

function resolveOAuthFeedback(
  statusParam?: string,
  codeParam?: string
): OAuthFeedbackEntry | null {
  if (!statusParam) return null;
  const key = `${statusParam}:${codeParam ?? ""}`;
  if (OAUTH_FEEDBACK_ALLOWLIST[key]) {
    return OAUTH_FEEDBACK_ALLOWLIST[key];
  }
  if (statusParam === "succeeded") {
    return OAUTH_FEEDBACK_ALLOWLIST["succeeded:oauth_connected"];
  }
  if (statusParam === "cancelled") {
    return OAUTH_FEEDBACK_ALLOWLIST["cancelled:oauth_cancelled"];
  }
  return {
    tone: "error",
    title: "Não foi possível concluir a conexão",
    description:
      "O fluxo de autorização não foi concluído com sucesso. Verifique a configuração Sandbox e tente novamente.",
  };
}

function getAuthStateBadge(
  conn: RetailPaymentConnectionSummary
): { status: string; label: string } {
  const state: RetailPaymentAuthorizationState =
    conn.authorizationState ??
    (conn.status === "archived"
      ? "archived"
      : conn.status === "disconnected"
        ? "disconnected_local"
        : conn.status === "expired"
          ? "expired"
          : conn.status === "error"
            ? "error"
            : conn.connectionMode === "oauth"
              ? "authorized"
              : "manual");

  switch (state) {
    case "authorized":
      return { status: "active", label: "OAuth Autorizada" };
    case "manual":
      return { status: "active", label: "Manual Legado" };
    case "refresh_in_progress":
      return { status: "pending", label: "Renovando Token" };
    case "refresh_inconclusive":
      return { status: "pending", label: "Renovação Inconclusiva" };
    case "reauthorization_required":
      return { status: "suspended", label: "Reautorização Necessária" };
    case "revoked_remote":
      return { status: "revoked", label: "Revogada no Mercado Pago" };
    case "disconnected_local":
      return { status: "neutral", label: "Desconectada Localmente" };
    case "expired":
      return { status: "expired", label: "Expirada" };
    case "error":
      return { status: "suspended", label: "Falha de Conexão" };
    case "archived":
      return { status: "neutral", label: "Arquivada" };
  }
}

function formatDatePtBr(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(parsed);
}

export function RetailMerchantConnectionsPanel({
  tenantId,
  canManageConnections,
  connections,
  routing,
  oauthPublicStatus,
  oauthStatusParam,
  oauthCodeParam,
  onDismissOAuthBanner,
}: RetailMerchantConnectionsPanelProps) {
  const router = useRouter();
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = React.useState<{
    tone: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [disconnectTarget, setDisconnectTarget] =
    React.useState<RetailPaymentConnectionSummary | null>(null);

  const oauthBanner = React.useMemo(
    () => resolveOAuthFeedback(oauthStatusParam, oauthCodeParam),
    [oauthStatusParam, oauthCodeParam]
  );

  async function handleStartOAuth() {
    if (!canManageConnections || !oauthPublicStatus.enabled || !oauthPublicStatus.configured) {
      return;
    }
    setBusyKey("oauth-start");
    setActionFeedback(null);
    try {
      const res = await startMercadoPagoOAuthAction(tenantId, {
        returnPath: "/dashboard/retail/pagamentos?tab=contas",
      });
      if (!res.success || !res.data?.authorizeUrl) {
        setActionFeedback({
          tone: "error",
          message:
            res.error ||
            "Não foi possível iniciar o redirecionamento OAuth com o Mercado Pago.",
        });
        return;
      }
      window.location.assign(res.data.authorizeUrl);
    } catch {
      setActionFeedback({
        tone: "error",
        message: "Erro inesperado ao preparar conexão OAuth segura.",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTestConnection(conn: RetailPaymentConnectionSummary) {
    if (!conn.id) return;
    setBusyKey(`test:${conn.id}`);
    setActionFeedback(null);
    try {
      const res = await testStorePaymentConnectionAction(tenantId, {
        connectionId: conn.id,
      });
      if (!res.success || !res.data) {
        setActionFeedback({
          tone: "error",
          message: res.error || "Falha ao executar diagnóstico da conexão.",
        });
        return;
      }
      setActionFeedback({
        tone: res.data.ok ? "success" : "warning",
        message: `${res.data.message} (estado: ${res.data.diagnosticState ?? (res.data.ok ? "connected" : "reconnection_required")})`,
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRefreshToken(conn: RetailPaymentConnectionSummary) {
    if (!conn.id) return;
    setBusyKey(`refresh:${conn.id}`);
    setActionFeedback(null);
    try {
      const res = await refreshStorePaymentConnectionTokenAction(tenantId, {
        connectionId: conn.id,
      });
      if (!res.success || !res.data) {
        setActionFeedback({
          tone: "error",
          message: res.error || "Não foi possível renovar o token OAuth.",
        });
        router.refresh();
        return;
      }
      setActionFeedback({
        tone: "success",
        message:
          res.message ||
          `Token OAuth renovado com rotação segura (versão v${res.data.credentialVersion}).`,
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleCheckoutPause(
    conn: RetailPaymentConnectionSummary,
    nextPaused: boolean
  ) {
    if (!conn.id) return;
    setBusyKey(`pause:${conn.id}`);
    setActionFeedback(null);
    try {
      const res = await toggleStoreHostedCheckoutPauseAction(tenantId, {
        connectionId: conn.id,
        paused: nextPaused,
      });
      if (!res.success) {
        setActionFeedback({
          tone: "error",
          message: res.error || "Não foi possível atualizar o estado do Checkout Pro.",
        });
        return;
      }
      setActionFeedback({
        tone: "success",
        message: nextPaused
          ? "Checkout Pro pausado para novos pedidos desta conexão."
          : "Checkout Pro reativado para novos pedidos desta conexão.",
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmLocalDisconnect() {
    if (!disconnectTarget?.id) return;
    setBusyKey(`disconnect:${disconnectTarget.id}`);
    setActionFeedback(null);
    try {
      const res = await deactivateStorePaymentConnectionAction(tenantId, {
        connectionId: disconnectTarget.id,
        mode: "disconnect",
      });
      if (!res.success) {
        setActionFeedback({
          tone: "error",
          message: res.error || "Falha ao desconectar localmente a conta recebedora.",
        });
        return;
      }
      setActionFeedback({
        tone: "warning",
        message:
          "Conexão desconectada localmente na DevEssent. Pagamentos históricos foram preservados; se desejar, revogue também o aplicativo no painel do Mercado Pago.",
      });
      setDisconnectTarget(null);
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-5">
      {oauthBanner && (
        <div
          role="status"
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            oauthBanner.tone === "success"
              ? "border-emerald-500/30 bg-emerald-500/[0.08] text-foreground"
              : oauthBanner.tone === "warning"
                ? "border-amber-500/30 bg-amber-500/[0.08] text-foreground"
                : "border-rose-500/30 bg-rose-500/[0.08] text-foreground"
          }`}
        >
          <div className="flex items-start gap-3">
            {oauthBanner.tone === "success" ? (
              <CheckCircle2
                className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <div className="space-y-0.5">
              <p className="text-sm font-semibold">{oauthBanner.title}</p>
              <p className="text-xs text-foreground-muted leading-relaxed">
                {oauthBanner.description}
              </p>
            </div>
          </div>
          {onDismissOAuthBanner && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onDismissOAuthBanner}
              className="self-end sm:self-center shrink-0"
            >
              Fechar aviso
            </Button>
          )}
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm ${
            actionFeedback.tone === "success"
              ? "border-emerald-500/30 bg-emerald-500/[0.08] text-foreground"
              : actionFeedback.tone === "warning"
                ? "border-amber-500/30 bg-amber-500/[0.08] text-foreground"
                : "border-rose-500/30 bg-rose-500/[0.08] text-foreground"
          }`}
        >
          {actionFeedback.message}
        </div>
      )}

      {/* Card principal: Conexão Assistida Mercado Pago OAuth */}
      <section className="rounded-2xl border border-surface-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider bg-accent/12 text-accent border border-accent/25">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                OAuth 2.0 + PKCE S256
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-surface-muted border border-surface-border text-foreground-muted">
                Ambiente Sandbox · App Retail Isolado
              </span>
            </div>
            <h2 className="text-lg font-semibold text-foreground">
              Conexão direta da conta recebedora do lojista
            </h2>
            <p className="text-xs sm:text-sm text-foreground-muted leading-relaxed">
              Autorize sua conta Mercado Pago Sandbox diretamente sem copiar tokens manuais no
              painel. Cada loja recebe um endpoint de webhook escopado e tokens criptografados com
              rotação automática no servidor.
            </p>
          </div>

          {canManageConnections ? (
            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
              <Button
                type="button"
                variant="brand"
                size="md"
                onClick={handleStartOAuth}
                disabled={
                  !oauthPublicStatus.enabled ||
                  !oauthPublicStatus.configured ||
                  busyKey === "oauth-start"
                }
                isLoading={busyKey === "oauth-start"}
              >
                <Link2 className="w-4 h-4" aria-hidden="true" />
                Conectar minha conta Mercado Pago
                <ExternalLink className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
              </Button>
              {(!oauthPublicStatus.enabled || !oauthPublicStatus.configured) && (
                <p className="text-[11px] text-foreground-muted text-left sm:text-right max-w-xs">
                  {!oauthPublicStatus.enabled
                    ? "Habilite MERCADO_PAGO_OAUTH_ENABLED=true após cadastrar o App OAuth Retail."
                    : `Configuração pendente no ambiente (${oauthPublicStatus.missingKeys.join(", ") || "credenciais do aplicativo"}).`}
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-surface-border bg-surface-muted/70 px-3.5 py-2.5 text-xs text-foreground-muted max-w-xs">
              Modo somente leitura: apenas o proprietário (<strong>owner</strong>) ou Platform Admin
              podem conectar ou gerenciar contas recebedoras.
            </div>
          )}
        </div>

        {routing && (
          <div className="pt-3 border-t border-surface-border grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-surface-muted/60 border border-surface-border px-3.5 py-2.5">
              <span className="text-foreground-muted block">Pix Direto</span>
              <strong className="text-foreground">
                {routing.pixEnabled && routing.pixConnectionId ? "Ativo na loja" : "Inativo"}
              </strong>
            </div>
            <div className="rounded-xl bg-surface-muted/60 border border-surface-border px-3.5 py-2.5">
              <span className="text-foreground-muted block">Checkout Pro (Mercado Pago)</span>
              <strong className="text-foreground">
                {routing.hostedCheckoutEnabled && routing.hostedCheckoutConnectionId
                  ? "Ativo na loja"
                  : "Pausado / Não roteado"}
              </strong>
            </div>
            <div className="rounded-xl bg-surface-muted/60 border border-surface-border px-3.5 py-2.5">
              <span className="text-foreground-muted block">Parcelamento configurado</span>
              <strong className="text-foreground">
                Até {routing.maxInstallments}x (sem juros até{" "}
                {routing.installmentsWithoutInterestMax}x)
              </strong>
            </div>
          </div>
        )}
      </section>

      {/* Lista de contas conectadas e histórico preservado */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            Contas vinculadas ao estabelecimento ({connections.length})
          </h3>
          <span className="text-xs text-foreground-muted">
            Zero exposição de segredos ou chaves privadas no navegador
          </span>
        </div>

        {connections.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-surface-border bg-surface p-6 text-center space-y-1.5">
            <p className="text-sm font-semibold text-foreground">
              Nenhuma conta recebedora vinculada ainda
            </p>
            <p className="text-xs text-foreground-muted max-w-md mx-auto">
              Utilize o botão acima quando o App OAuth do Mercado Pago estiver habilitado para
              autorizar a conta Sandbox do estabelecimento.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {connections.map((conn) => {
              const authBadge = getAuthStateBadge(conn);
              const isHostedRouted = Boolean(
                routing && routing.hostedCheckoutConnectionId === conn.id
              );
              const isPaused = Boolean(routing && isHostedRouted && !routing.hostedCheckoutEnabled);
              const scopedWebhookPath = conn.publicId
                ? `/api/webhooks/retail/payments/${conn.provider}/${conn.publicId}`
                : `/api/webhooks/retail/payments/${conn.provider}`;

              return (
                <article
                  key={conn.id}
                  className="rounded-2xl border border-surface-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm sm:text-base font-semibold text-foreground">
                          {getPaymentProviderDisplayName(conn.provider)}
                        </h4>
                        <StatusBadge
                          status={conn.status === "connected" ? "active" : authBadge.status}
                          label={authBadge.label}
                        />
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono bg-surface-muted border border-surface-border text-foreground-muted">
                          {conn.connectionMode === "oauth" ? "oauth" : "manual"} · v
                          {conn.credentialVersion ?? 1}
                        </span>
                      </div>
                      <p className="text-xs text-foreground-muted">
                        Titular:{" "}
                        <strong className="text-foreground">
                          {conn.sellerAccountLabel || "Conta recebedora"}
                        </strong>{" "}
                        {conn.sellerAccountId ? (
                          <span className="font-mono">({conn.sellerAccountId})</span>
                        ) : null}
                      </p>
                    </div>

                    {canManageConnections && conn.status !== "archived" && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleTestConnection(conn)}
                          isLoading={busyKey === `test:${conn.id}`}
                          disabled={busyKey !== null}
                        >
                          <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                          Testar conexão
                        </Button>

                        {conn.connectionMode === "oauth" &&
                          conn.hasRefreshToken &&
                          conn.status === "connected" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleRefreshToken(conn)}
                              isLoading={busyKey === `refresh:${conn.id}`}
                              disabled={busyKey !== null}
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                              Renovar token
                            </Button>
                          )}

                        {isHostedRouted && conn.status === "connected" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleToggleCheckoutPause(conn, !isPaused)}
                            isLoading={busyKey === `pause:${conn.id}`}
                            disabled={busyKey !== null}
                          >
                            {isPaused ? (
                              <>
                                <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Retomar checkout
                              </>
                            ) : (
                              <>
                                <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Pausar checkout
                              </>
                            )}
                          </Button>
                        )}

                        {conn.status !== "connected" &&
                          oauthPublicStatus.enabled &&
                          oauthPublicStatus.configured && (
                            <Button
                              type="button"
                              variant="brand"
                              size="sm"
                              onClick={handleStartOAuth}
                              isLoading={busyKey === "oauth-start"}
                              disabled={busyKey !== null}
                            >
                              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Reconectar
                            </Button>
                          )}

                        {conn.status === "connected" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDisconnectTarget(conn)}
                            disabled={busyKey !== null}
                            className="border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                            Desconectar
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {conn.authorizationState === "refresh_inconclusive" && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-foreground">
                      A última renovação automática teve resultado inconclusivo (falha transitória).
                      As credenciais vigentes foram preservadas; clique em{" "}
                      <strong>Testar conexão</strong> ou tente renovar novamente.
                    </div>
                  )}

                  {conn.authorizationState === "revoked_remote" && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-foreground">
                      Autorização revogada diretamente no Mercado Pago (
                      {conn.revocationSource || "provider_webhook"}). Novos checkouts foram bloqueados
                      até nova autorização do lojista.
                    </div>
                  )}

                  {conn.authorizationState === "reauthorization_required" && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-3.5 py-2.5 text-xs text-foreground">
                      Reautorização necessária ({conn.lastErrorCode || "TOKEN_REVOKED"}). Conecte
                      novamente sua conta Mercado Pago para restabelecer o checkout.
                    </div>
                  )}

                  <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-surface-border">
                    <div>
                      <dt className="text-foreground-muted">Webhook escopado</dt>
                      <dd className="font-mono text-[11px] text-foreground break-all mt-0.5">
                        {scopedWebhookPath}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-foreground-muted">Expiração do access token</dt>
                      <dd className="text-foreground font-medium mt-0.5">
                        {conn.connectionMode === "oauth"
                          ? formatDatePtBr(conn.tokenExpiresAt)
                          : "Credencial manual"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-foreground-muted">Última verificação</dt>
                      <dd className="text-foreground font-medium mt-0.5">
                        {formatDatePtBr(conn.lastVerifiedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-foreground-muted">Última renovação OAuth</dt>
                      <dd className="text-foreground font-medium mt-0.5">
                        {formatDatePtBr(conn.lastTokenRefreshAt)}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmationDialog
        open={disconnectTarget !== null}
        onClose={() => setDisconnectTarget(null)}
        onConfirm={handleConfirmLocalDisconnect}
        title="Desconectar conta localmente na DevEssent?"
        description="Esta ação encerra a conexão apenas localmente nesta loja: os tokens armazenados serão invalidados e os novos checkouts deste canal serão interrompidos, preservando integralmente todos os pedidos e pagamentos históricos. Para revogar a autorização também no Mercado Pago, acesse Suas Integrações na conta do vendedor."
        confirmLabel="Desconectar localmente"
        cancelLabel="Manter conexão"
        variant="danger"
        isLoading={disconnectTarget !== null && busyKey === `disconnect:${disconnectTarget.id}`}
      />
    </div>
  );
}
