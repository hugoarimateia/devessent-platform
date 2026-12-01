import { ConflictError, ForbiddenError, ValidationError } from "@/core/errors/app-error";
import type {
  RetailPaymentConnectionStatus,
  RetailPaymentEnvironment,
  RetailPaymentProviderName,
} from "../types/retail.types";
import {
  isMethodSupportedByCapabilities,
  type PaymentProviderCapabilities,
} from "./payment-capabilities";
import type { PaymentProviderRegistry } from "./payment-provider-registry";

export type RoutablePaymentMethod = "pix" | "credit_card" | "hosted_checkout";
export type InterestPayerPolicy = "buyer_pays" | "merchant_absorbs";

export interface PaymentRoutingCandidateConnection {
  id: string;
  tenantId: string;
  storeId: string;
  provider: RetailPaymentProviderName | string;
  environment: RetailPaymentEnvironment | string;
  status: RetailPaymentConnectionStatus;
  sellerAccountId: string | null;
  archivedAt: string | null;
  capabilitiesSnapshot?: Partial<PaymentProviderCapabilities> | null;
}

export interface RetailPaymentRoutingConfig {
  id?: string | null;
  tenantId: string;
  storeId: string;
  environment: RetailPaymentEnvironment;
  pixConnectionId: string | null;
  cardConnectionId: string | null;
  hostedCheckoutConnectionId: string | null;
  pixEnabled: boolean;
  cardEnabled: boolean;
  hostedCheckoutEnabled: boolean;
  maxInstallments: number;
  interestPayerPolicy: InterestPayerPolicy;
  installmentsWithoutInterestMax: number;
}

export interface ResolvedPaymentRoute {
  method: RoutablePaymentMethod;
  connection: PaymentRoutingCandidateConnection;
  capabilities: PaymentProviderCapabilities;
  failoverAllowed: false;
}

function assertValidAssignedConnection(params: {
  slotLabel: string;
  connectionId: string;
  method: RoutablePaymentMethod;
  tenantId: string;
  storeId: string;
  environment: RetailPaymentEnvironment;
  connectionsById: Map<string, PaymentRoutingCandidateConnection>;
  registry: PaymentProviderRegistry;
}): {
  connection: PaymentRoutingCandidateConnection;
  capabilities: PaymentProviderCapabilities;
} {
  const conn = params.connectionsById.get(params.connectionId);
  if (!conn) {
    throw new ValidationError(
      `ROUTING_CONNECTION_NOT_FOUND: A conexao informada para '${params.slotLabel}' nao pertence a esta loja ou nao existe.`
    );
  }

  if (conn.tenantId !== params.tenantId) {
    throw new ForbiddenError(
      `ROUTING_CROSS_TENANT_FORBIDDEN: A conexao de '${params.slotLabel}' pertence a outra empresa.`
    );
  }

  if (conn.storeId !== params.storeId) {
    throw new ForbiddenError(
      `ROUTING_CROSS_STORE_FORBIDDEN: A conexao de '${params.slotLabel}' pertence a outra loja.`
    );
  }

  if (conn.archivedAt || conn.status !== "connected") {
    throw new ConflictError(
      `ROUTING_CONNECTION_INACTIVE: A conexao selecionada para '${params.slotLabel}' nao esta ativa (status=${conn.status}).`
    );
  }

  if (!conn.sellerAccountId || !conn.sellerAccountId.trim()) {
    throw new ValidationError(
      `ROUTING_CONNECTION_INCOMPLETE: A conexao de '${params.slotLabel}' nao possui seller_account_id configurado.`
    );
  }

  if (conn.environment !== params.environment) {
    throw new ForbiddenError(
      `ROUTING_ENVIRONMENT_MISMATCH: Ambiente da conexao (${conn.environment}) diverge do ambiente exigido (${params.environment}).`
    );
  }

  // Garante que o provedor e operacional no Registry
  params.registry.resolve(conn.provider, conn.environment as RetailPaymentEnvironment);
  const capabilities = params.registry.getEffectiveCapabilitiesForConnection({
    provider: conn.provider,
    environment: conn.environment,
    status: conn.status,
    archivedAt: conn.archivedAt,
    capabilitiesSnapshot: conn.capabilitiesSnapshot,
  });

  if (!isMethodSupportedByCapabilities(params.method, capabilities)) {
    throw new ValidationError(
      `ROUTING_METHOD_UNSUPPORTED: A conexao '${conn.provider}' nao suporta a modalidade '${params.method}' neste estagio de implementacao.`
    );
  }

  return { connection: conn, capabilities };
}

/**
 * Valida integralmente uma configuracao de roteamento por modalidade (§11).
 * Fonte unica de verdade: apenas conexoes ativas da mesma empresa/loja/ambiente e com capacidade real.
 */
export function validateRoutingConfigInput(params: {
  tenantId: string;
  storeId: string;
  environment: RetailPaymentEnvironment;
  routing: Omit<RetailPaymentRoutingConfig, "id" | "tenantId" | "storeId" | "environment">;
  connections: PaymentRoutingCandidateConnection[];
  registry: PaymentProviderRegistry;
}): void {
  const { routing } = params;
  const connectionsById = new Map(params.connections.map((c) => [c.id, c]));

  if (routing.pixEnabled && !routing.pixConnectionId) {
    throw new ValidationError(
      "ROUTING_MISSING_CONNECTION: Selecione uma conexao ativa para habilitar Pix."
    );
  }
  if (routing.cardEnabled && !routing.cardConnectionId) {
    throw new ValidationError(
      "ROUTING_MISSING_CONNECTION: Selecione uma conexao ativa para habilitar Cartao."
    );
  }
  if (routing.hostedCheckoutEnabled && !routing.hostedCheckoutConnectionId) {
    throw new ValidationError(
      "ROUTING_MISSING_CONNECTION: Selecione uma conexao ativa para habilitar Checkout Hospedado."
    );
  }

  if (routing.pixConnectionId) {
    assertValidAssignedConnection({
      slotLabel: "pix",
      connectionId: routing.pixConnectionId,
      method: "pix",
      tenantId: params.tenantId,
      storeId: params.storeId,
      environment: params.environment,
      connectionsById,
      registry: params.registry,
    });
  }

  let cardMaxInstallments = 1;
  if (routing.cardConnectionId) {
    const cardRes = assertValidAssignedConnection({
      slotLabel: "credit_card",
      connectionId: routing.cardConnectionId,
      method: "credit_card",
      tenantId: params.tenantId,
      storeId: params.storeId,
      environment: params.environment,
      connectionsById,
      registry: params.registry,
    });
    cardMaxInstallments = cardRes.capabilities.installments
      ? cardRes.capabilities.maxInstallments
      : 1;
  }

  if (routing.hostedCheckoutConnectionId) {
    assertValidAssignedConnection({
      slotLabel: "hosted_checkout",
      connectionId: routing.hostedCheckoutConnectionId,
      method: "hosted_checkout",
      tenantId: params.tenantId,
      storeId: params.storeId,
      environment: params.environment,
      connectionsById,
      registry: params.registry,
    });
  }

  if (
    !Number.isInteger(routing.maxInstallments) ||
    routing.maxInstallments < 1 ||
    routing.maxInstallments > 21
  ) {
    throw new ValidationError("Quantidade maxima de parcelas invalida (1..21).");
  }

  if (routing.cardConnectionId && routing.maxInstallments > cardMaxInstallments) {
    throw new ValidationError(
      `ROUTING_INSTALLMENTS_EXCEED_CAPABILITY: O provedor selecionado suporta no maximo ${cardMaxInstallments} parcela(s).`
    );
  }

  if (
    !Number.isInteger(routing.installmentsWithoutInterestMax) ||
    routing.installmentsWithoutInterestMax < 1 ||
    routing.installmentsWithoutInterestMax > routing.maxInstallments
  ) {
    throw new ValidationError(
      "Parcelas sem juros nao podem exceder o parcelamento maximo configurado."
    );
  }
}

/**
 * Resolve de forma deterministica a conexao ativa para a modalidade solicitada.
 * NUNCA realiza failover automatico entre provedores (§11 e §23).
 */
export function resolveRouteForPaymentMethod(params: {
  method: RoutablePaymentMethod;
  tenantId: string;
  storeId: string;
  environment: RetailPaymentEnvironment;
  routing: RetailPaymentRoutingConfig | null;
  connections: PaymentRoutingCandidateConnection[];
  registry: PaymentProviderRegistry;
}): ResolvedPaymentRoute {
  const { method, routing } = params;
  if (!routing) {
    throw new ConflictError(
      "ROUTING_NOT_CONFIGURED: Nenhuma configuracao de roteamento financeiro definida para esta loja."
    );
  }

  if (routing.tenantId !== params.tenantId || routing.storeId !== params.storeId) {
    throw new ForbiddenError(
      "ROUTING_TENANT_MISMATCH: Configuracao de roteamento pertence a outro estabelecimento."
    );
  }

  const slotEnabled =
    method === "pix"
      ? routing.pixEnabled
      : method === "credit_card"
      ? routing.cardEnabled
      : routing.hostedCheckoutEnabled;

  const targetConnectionId =
    method === "pix"
      ? routing.pixConnectionId
      : method === "credit_card"
      ? routing.cardConnectionId
      : routing.hostedCheckoutConnectionId;

  if (!slotEnabled || !targetConnectionId) {
    throw new ValidationError(
      `ROUTING_METHOD_DISABLED: A modalidade '${method}' nao esta habilitada ou vinculada no roteamento da loja.`
    );
  }

  const connectionsById = new Map(params.connections.map((c) => [c.id, c]));
  const { connection, capabilities } = assertValidAssignedConnection({
    slotLabel: method,
    connectionId: targetConnectionId,
    method,
    tenantId: params.tenantId,
    storeId: params.storeId,
    environment: params.environment,
    connectionsById,
    registry: params.registry,
  });

  return {
    method,
    connection,
    capabilities,
    failoverAllowed: false,
  };
}
