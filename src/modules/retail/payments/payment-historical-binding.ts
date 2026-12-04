import { ConflictError, ForbiddenError } from "@/core/errors/app-error";

export interface HistoricalPaymentBindingTarget {
  paymentId: string;
  tenantId: string;
  storeId: string;
  connectionId: string | null | undefined;
  provider: string;
  environment: string;
  sellerAccountId: string;
}

export interface HistoricalConnectionRecord {
  id: string;
  tenantId: string;
  storeId: string;
  provider: string;
  environment: string;
  status: string;
  sellerAccountId: string | null;
  accessTokenEncrypted: string | null;
  webhookSecretEncrypted: string | null;
}

/**
 * Valida estritamente o vinculo imutavel entre um pagamento historico e a conexao
 * que o originou (§12). Nunca usa fallback para a conexao atualmente ativa da loja.
 */
export function assertHistoricalPaymentBinding(params: {
  payment: HistoricalPaymentBindingTarget;
  connection: HistoricalConnectionRecord | null | undefined;
  requireAccessToken?: boolean;
  requireWebhookSecret?: boolean;
  hasAppWebhookSecret?: boolean;
}): HistoricalConnectionRecord {
  const { payment, connection } = params;

  if (!payment.connectionId || !payment.connectionId.trim()) {
    throw new ConflictError(
      `HISTORICAL_CONNECTION_MISSING: O pagamento '${payment.paymentId}' nao possui vinculo imutavel com uma conexao financeira verificavel. Operacao bloqueada para evitar despacho ao provedor errado.`
    );
  }

  if (!connection) {
    throw new ConflictError(
      `HISTORICAL_CONNECTION_NOT_FOUND: A conexao historica '${payment.connectionId}' do pagamento '${payment.paymentId}' nao foi encontrada.`
    );
  }

  if (connection.id !== payment.connectionId) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Identificador de conexao divergente para o pagamento '${payment.paymentId}'.`
    );
  }

  if (connection.tenantId !== payment.tenantId) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Empresa da conexao diverge da empresa do pagamento '${payment.paymentId}'.`
    );
  }

  if (connection.storeId !== payment.storeId) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Loja da conexao diverge da loja do pagamento '${payment.paymentId}'.`
    );
  }

  if (connection.provider !== payment.provider) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Provedor da conexao (${connection.provider}) diverge do provedor original do pagamento (${payment.provider}).`
    );
  }

  if (connection.environment !== payment.environment) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Ambiente da conexao (${connection.environment}) diverge do pagamento (${payment.environment}).`
    );
  }

  if ((connection.sellerAccountId ?? "") !== payment.sellerAccountId) {
    throw new ForbiddenError(
      `HISTORICAL_CONNECTION_MISMATCH: Conta recebedora da conexao diverge do titular original do pagamento '${payment.paymentId}'.`
    );
  }

  if (params.requireAccessToken && !connection.accessTokenEncrypted) {
    throw new ConflictError(
      `HISTORICAL_CONNECTION_CREDENTIALS_REVOKED: As credenciais da conexao '${connection.id}' foram removidas apos desconexao/arquivamento. Reconciliacao ou estorno automatico via API indisponivel.`
    );
  }

  if (params.requireWebhookSecret && !connection.webhookSecretEncrypted && !params.hasAppWebhookSecret) {
    throw new ConflictError(
      `HISTORICAL_CONNECTION_CREDENTIALS_REVOKED: O segredo de webhook da conexao '${connection.id}' nao esta mais disponivel.`
    );
  }

  return connection;
}
