import { ValidationError } from "@/core/errors/app-error";
import type {
  RetailPaymentEnvironment,
  RetailPaymentMethod,
  RetailPaymentProviderName,
  RetailPaymentStatus,
} from "../types/retail.types";
import type {
  PaymentProviderCapabilities,
  ProviderCapabilityProfile,
} from "./payment-capabilities";

export class ProviderCapabilityNotImplementedError extends ValidationError {
  public readonly code = "CAPABILITY_NOT_IMPLEMENTED";

  constructor(providerName: string, capability: string) {
    super(
      `CAPABILITY_NOT_IMPLEMENTED: O provedor '${providerName}' nao possui implementacao operacional para '${capability}' nesta fase.`
    );
    this.name = "ProviderCapabilityNotImplementedError";
  }
}

export interface PaymentSessionLineItem {
  id: string;
  title: string;
  quantity: number;
  unitPriceCents: number;
  currency: string;
}

export interface CreatePaymentSessionInput {
  tenantId: string;
  storeId: string;
  storeSlug: string;
  storeName: string;
  orderId: string;
  orderNumber: string;
  externalReference: string;
  sellerAccountId: string;
  sellerAccessToken: string;
  currency: string;
  amountCents: number;
  shippingFeeCents: number;
  items: PaymentSessionLineItem[];
  payerName: string;
  payerEmail?: string | null;
  returnUrl: string;
  webhookUrl?: string | null;
  expiresAt: string;
  idempotencyKey: string;
}

export interface CreatedPaymentSession {
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  externalPreferenceId: string;
  externalReference: string;
  checkoutUrl: string;
  expiresAt: string;
  rawMetadata: Record<string, unknown>;
}

export interface TestConnectionInput {
  tenantId: string;
  storeId: string;
  connectionId: string;
  sellerAccountId: string;
  sellerAccessToken: string;
  environment: RetailPaymentEnvironment;
}

export type ConnectionDiagnosticState =
  | "connected"
  | "credential_expired"
  | "reconnection_required"
  | "revoked"
  | "disconnected"
  | "temporary_unavailable"
  | "incomplete_configuration";

export interface ConnectionVerificationResult {
  ok: boolean;
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  verifiedSellerAccountId: string | null;
  accountMode: "simulated_sandbox" | "official_sandbox" | "production";
  checkedAt: string;
  errorCode: string | null;
  message: string;
  diagnosticState?: ConnectionDiagnosticState;
  tokenExpiresAt?: string | null;
  tokenRefreshAttempted?: boolean;
  tokenRefreshOutcome?: string | null;
  effectiveCapabilities?: PaymentProviderCapabilities;
  grantedScopes?: string[];
  needsReauthorization?: boolean;
}

export interface CreatePixChargeInput {
  tenantId: string;
  storeId: string;
  connectionId: string;
  orderId: string;
  orderNumber: string;
  externalReference: string;
  sellerAccountId: string;
  sellerAccessToken: string;
  currency: string;
  amountCents: number;
  payerName: string;
  payerEmail?: string | null;
  webhookUrl?: string | null;
  expiresAt: string;
  idempotencyKey: string;
}

export interface CreatedPixCharge {
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  externalPaymentId: string;
  externalReference: string;
  qrCodePayload: string;
  qrCodeBase64?: string | null;
  qrCodeImageUrl?: string | null;
  expiresAt: string;
  status: RetailPaymentStatus;
  rawMetadata: Record<string, unknown>;
}

export interface CreateCardChargeInput {
  tenantId: string;
  storeId: string;
  connectionId: string;
  orderId: string;
  orderNumber: string;
  externalReference: string;
  sellerAccountId: string;
  sellerAccessToken: string;
  currency: string;
  amountCents: number;
  installments: number;
  cardToken: string;
  paymentMethodId?: string | null;
  payerName: string;
  payerEmail?: string | null;
  webhookUrl?: string | null;
  idempotencyKey: string;
}

export interface CreatedCardCharge {
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  externalPaymentId: string;
  externalReference: string;
  status: RetailPaymentStatus;
  requiresAction?: boolean;
  nextActionUrl?: string | null;
  cardBrand?: string | null;
  cardLast4?: string | null;
  installments: number;
  rawMetadata: Record<string, unknown>;
}

export interface AuthoritativeTransactionRecord {
  provider: RetailPaymentProviderName;
  externalPaymentId: string;
  externalPreferenceId: string | null;
  externalReference: string;
  sellerAccountId: string;
  status: RetailPaymentStatus;
  amountCents: number;
  refundedAmountCents: number;
  currency: string;
  paymentMethod: RetailPaymentMethod;
  paymentMethodLabel: string;
  approvedAt: string | null;
  failureCode: string | null;
  failureReason: string | null;
  rawSummary: Record<string, unknown>;
}

export interface ValidateWebhookNotificationInput {
  headers: Record<string, string | null | undefined>;
  query: Record<string, string | null | undefined>;
  rawBody: string;
  webhookSecret: string;
  nowTimestampSeconds?: number;
  maxSkewSeconds?: number;
}

export interface ValidatedWebhookNotification {
  verified: boolean;
  externalEventId: string;
  eventType: string;
  externalPaymentId: string;
  action: string;
  timestampSeconds: number;
  eventKind?: "payment" | "mp-connect";
  sellerUserId?: string;
}

export interface RequestRefundInput {
  externalPaymentId: string;
  sellerAccountId: string;
  sellerAccessToken: string;
  refundAmountCents: number;
  totalPaymentAmountCents: number;
  idempotencyKey: string;
  reason: string;
}

export interface ConfirmedRefundRecord {
  externalRefundId: string;
  externalPaymentId: string;
  refundedAmountCents: number;
  status: "approved" | "pending" | "rejected";
  confirmedAt: string;
  rawSummary: Record<string, unknown>;
}

/**
 * Contrato independente de fornecedor para gateways de pagamento do DevEssent Retail (§3, §9).
 */
export interface RetailPaymentProvider {
  readonly providerName: RetailPaymentProviderName;
  readonly environment: RetailPaymentEnvironment;

  /**
   * 0a. Capacidades efetivamente implementadas pelo adapter atual.
   */
  getCapabilities(): PaymentProviderCapabilities;

  /**
   * 0b. Perfil completo diferenciando capacidades teoricas vs implementadas.
   */
  getCapabilityProfile(): ProviderCapabilityProfile;

  /**
   * 0c. Teste nao-financeiro de conectividade/titularidade (sem cobrancas de teste).
   */
  testConnection(input: TestConnectionInput): Promise<ConnectionVerificationResult>;

  /**
   * 1. Criar sessao hospedada de pagamento (ex.: Checkout Pro preference).
   */
  createPaymentSession(input: CreatePaymentSessionInput): Promise<CreatedPaymentSession>;

  /**
   * 1b. Contrato futuro de cobranca Pix transparente (opcional, sujeito a capacidade).
   */
  createPixCharge?(input: CreatePixChargeInput): Promise<CreatedPixCharge>;

  /**
   * 1c. Contrato futuro de cobranca Cartao tokenizado (opcional, sujeito a capacidade).
   */
  createCardCharge?(input: CreateCardChargeInput): Promise<CreatedCardCharge>;

  /**
   * 2. Consultar status e obter informacoes autoritativas da transacao diretamente no provedor.
   */
  getTransaction(params: {
    externalPaymentId: string;
    sellerAccessToken: string;
    expectedSellerAccountId: string;
  }): Promise<AuthoritativeTransactionRecord>;

  /**
   * 3. Validar notificacao de webhook assinada (HMAC-SHA256 + janela anti-replay).
   */
  validateWebhookNotification(
    input: ValidateWebhookNotificationInput
  ): ValidatedWebhookNotification;

  /**
   * 4. Cancelar cobranca pendente no provedor quando suportado.
   */
  cancelPayment(params: {
    externalPaymentId: string;
    sellerAccessToken: string;
  }): Promise<{ cancelled: boolean; status: RetailPaymentStatus }>;

  /**
   * 5. Solicitar/consultar reembolso confirmado no provedor (com X-Idempotency-Key).
   */
  requestRefund(input: RequestRefundInput): Promise<ConfirmedRefundRecord>;

  /**
   * 6. Reconciliar pagamento buscando por referencia externa ou ID da transacao no provedor.
   */
  reconcilePayment(params: {
    externalPaymentId?: string | null;
    externalReference: string;
    sellerAccessToken: string;
    expectedSellerAccountId: string;
  }): Promise<AuthoritativeTransactionRecord | null>;
}
