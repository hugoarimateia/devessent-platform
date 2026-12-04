import { createHash, randomBytes, randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database.types";
import type { TenantContext } from "@/core/tenants/services/tenant-service";
import type { RoleOrAdmin } from "@/core/permissions/policies/role-matrix";
import { AuditService } from "@/core/audit/services/audit-service";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "@/core/errors/app-error";
import { createAdminClient } from "@/lib/supabase/admin";
import { isXamppTestMode } from "@/lib/environment/backend-mode";
import { RetailPermissionService } from "../permissions/retail-permissions";
import {
  computeStatsFromPayments,
  PaymentInvariants,
} from "../domain/payment-invariants";
import {
  connectPaymentAccountSchema,
  connectStorePaymentConnectionSchema,
  deactivatePaymentConnectionSchema,
  initiatePaymentSessionSchema,
  requestPaymentRefundSchema,
  setOrderShippingFeeSchema,
  testPaymentConnectionSchema,
  upsertPaymentRoutingSchema,
  type ConnectPaymentAccountInput,
  type ConnectStorePaymentConnectionInput,
  type DeactivatePaymentConnectionInput,
  type InitiatePaymentSessionInput,
  type RequestPaymentRefundInput,
  type SetOrderShippingFeeInput,
  type TestPaymentConnectionInput,
  type UpsertPaymentRoutingInput,
} from "../schemas/payment.schema";
import {
  assertCapabilityEnabled,
  assertHistoricalPaymentBinding,
  assertJsonStructureBounds,
  buildMercadoPagoWebhookSignature,
  decryptConnectionSecret,
  encryptConnectionSecretForStorage,
  encryptPaymentSecret,
  isSimulatedMercadoPagoToken,
  MercadoPagoSandboxProvider,
  paymentProviderRegistry,
  resolveMercadoPagoAppWebhookSecret,
  resolveRouteForPaymentMethod,
  validateRoutingConfigInput,
  type ConnectionDiagnosticState,
  type ConnectionVerificationResult,
  type InterestPayerPolicy,
  type PaymentRoutingCandidateConnection,
  type PaymentSecretField,
  type RetailPaymentProvider,
  type RetailPaymentRoutingConfig,
} from "../payments";
import type {
  PublicOrderPaymentShareView,
  PublicOrderTrackingView,
  RetailOrder,
  RetailPayment,
  RetailPaymentAttempt,
  RetailPaymentAuthorizationState,
  RetailPaymentConnectionMode,
  RetailPaymentConnectionStatus,
  RetailPaymentConnectionSummary,
  RetailPaymentEnvironment,
  RetailPaymentEvent,
  RetailPaymentMethod,
  RetailPaymentProviderName,
  RetailPaymentRevocationSource,
  RetailPaymentRoutingConfigSummary,
  RetailPaymentStats,
  RetailPaymentStatus,
  RetailPaymentWithDetails,
  RetailPaymentsFilter,
  RetailPaymentsListResult,
} from "../types/retail.types";
import { RetailOrderService } from "./retail-order-service";
import { MerchantOAuthService } from "./merchant-oauth-service";

async function loadXamppRetailPaymentAdapter() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("VIOLAÇÃO DE AMBIENTE: Adaptador XAMPP proibido em produção.");
  }
  const { XamppRetailPaymentAdapter } = await import(
    "@/infrastructure/xampp-test/retail-payment-adapter"
  );
  return XamppRetailPaymentAdapter;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AppSupabaseClient = SupabaseClient<Database, any, any>;

type PaymentRow = Database["public"]["Tables"]["retail_payments"]["Row"];
type AttemptRow = Database["public"]["Tables"]["retail_payment_attempts"]["Row"];
type EventRow = Database["public"]["Tables"]["retail_payment_events"]["Row"];

function isPaymentHubMultiConnectionEnabled(): boolean {
  return process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED?.trim().toLowerCase() === "true";
}

function getProviderImplementation(
  provider: string,
  environment: string = "sandbox"
): RetailPaymentProvider {
  return paymentProviderRegistry.resolveForConnection({ provider, environment });
}

async function loadPrimaryHostedConnectionForPublicView(
  admin: AppSupabaseClient,
  tenantId: string,
  storeId: string
): Promise<{
  provider: string;
  environment: string;
  status: string;
  seller_account_id: string | null;
  seller_account_label: string | null;
} | null> {
  let preferredConnectionId: string | null = null;
  const { data: routingRow, error: routingErr } = await admin
    .from("retail_payment_routing_configs")
    .select("hosted_checkout_connection_id, hosted_checkout_enabled")
    .eq("tenant_id", tenantId)
    .eq("store_id", storeId)
    .maybeSingle();

  if (!routingErr && routingRow && routingRow.hosted_checkout_enabled) {
    preferredConnectionId = routingRow.hosted_checkout_connection_id;
  }

  const { data: rows, error: rowsErr } = await admin
    .from("retail_payment_connections")
    .select(
      "id, provider, environment, status, seller_account_id, seller_account_label, connected_at"
    )
    .eq("tenant_id", tenantId)
    .eq("store_id", storeId)
    .neq("status", "archived")
    .limit(10);

  if (rowsErr || !rows || rows.length === 0) {
    return null;
  }

  const candidates = rows;

  if (preferredConnectionId) {
    const preferred = candidates.find(
      (r) => r.id === preferredConnectionId && r.status === "connected"
    );
    if (preferred) return preferred;
  }

  const active = candidates.find((r) => r.status === "connected");
  return active ?? candidates[0] ?? null;
}

function isMissingRelationOrFunctionError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || "";
  const msg = err.message || "";
  return (
    code === "42P01" ||
    code === "42883" ||
    code === "42703" ||
    code === "PGRST202" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    /does not exist|Could not find the (table|function)|schema cache/i.test(msg)
  );
}

function mapConnectionSummaryWithCapabilities(input: {
  id: string | null;
  publicId?: string | null;
  tenantId: string;
  storeId: string;
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  status: RetailPaymentConnectionStatus;
  authorizationState?: RetailPaymentAuthorizationState;
  connectionMode?: RetailPaymentConnectionMode;
  keyVersion?: number;
  keyId?: string;
  credentialVersion?: number;
  oauthAppId?: string | null;
  scopes?: string[];
  sellerAccountId: string | null;
  sellerAccountLabel: string | null;
  publicKey: string | null;
  tokenExpiresAt: string | null;
  lastTokenRefreshAt?: string | null;
  lastRefreshAttemptAt?: string | null;
  lastRefreshErrorCode?: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
  revokedAt?: string | null;
  revocationSource?: RetailPaymentRevocationSource | null;
  lastVerifiedAt: string | null;
  lastErrorCode?: string | null;
  archivedAt?: string | null;
  hasRefreshToken?: boolean;
  hasWebhookSecret?: boolean;
  capabilitiesSnapshot?: Json;
}): RetailPaymentConnectionSummary {
  const snapshotObj =
    input.capabilitiesSnapshot &&
      typeof input.capabilitiesSnapshot === "object" &&
      !Array.isArray(input.capabilitiesSnapshot)
      ? (input.capabilitiesSnapshot as Record<string, unknown>)
      : null;

  return {
    id: input.id,
    publicId: input.publicId ?? null,
    tenantId: input.tenantId,
    storeId: input.storeId,
    provider: input.provider,
    environment: input.environment,
    status: input.status,
    authorizationState:
      input.authorizationState ??
      (input.status === "archived"
        ? "archived"
        : input.status === "disconnected"
          ? "disconnected_local"
          : input.connectionMode === "oauth"
            ? "authorized"
            : "manual"),
    connectionMode: input.connectionMode ?? "manual",
    keyVersion: input.keyVersion ?? 1,
    keyId: input.keyId ?? "k1",
    credentialVersion: input.credentialVersion ?? 1,
    oauthAppId: input.oauthAppId ?? null,
    scopes: input.scopes ?? [],
    capabilities: paymentProviderRegistry.getEffectiveCapabilitiesForConnection({
      provider: input.provider,
      environment: input.environment,
      status: input.status,
      archivedAt: input.archivedAt ?? null,
      capabilitiesSnapshot: snapshotObj as RetailPaymentConnectionSummary["capabilities"] | null,
    }),
    sellerAccountId: input.sellerAccountId,
    sellerAccountLabel: input.sellerAccountLabel,
    publicKey: input.publicKey,
    tokenExpiresAt: input.tokenExpiresAt,
    lastTokenRefreshAt: input.lastTokenRefreshAt ?? null,
    lastRefreshAttemptAt: input.lastRefreshAttemptAt ?? null,
    lastRefreshErrorCode: input.lastRefreshErrorCode ?? null,
    connectedAt: input.connectedAt,
    disconnectedAt: input.disconnectedAt,
    revokedAt: input.revokedAt ?? null,
    revocationSource: input.revocationSource ?? null,
    lastVerifiedAt: input.lastVerifiedAt,
    lastErrorCode: input.lastErrorCode ?? null,
    archivedAt: input.archivedAt ?? null,
    hasRefreshToken: input.hasRefreshToken ?? false,
    hasWebhookSecret: input.hasWebhookSecret ?? false,
  };
}

function hashOpaqueToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

function generateOpaqueShareToken(): string {
  return randomBytes(32).toString("base64url");
}

function mapPaymentRow(
  row: PaymentRow,
  extra?: { orderNumber?: string; customerName?: string }
): RetailPayment {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    storeId: row.store_id,
    orderId: row.order_id,
    orderNumber: extra?.orderNumber,
    customerNameMinimized: extra?.customerName
      ? PaymentInvariants.minimizeCustomerName(extra.customerName)
      : undefined,
    connectionId: row.connection_id,
    provider: row.provider as RetailPaymentProviderName,
    environment: row.environment as RetailPaymentEnvironment,
    externalPaymentId: row.external_payment_id,
    externalPreferenceId: row.external_preference_id,
    externalReference: row.external_reference,
    sellerAccountId: row.seller_account_id,
    currency: row.currency,
    amountCents: row.amount_cents,
    refundedAmountCents: row.refunded_amount_cents,
    status: row.status as RetailPaymentStatus,
    paymentMethod: (row.payment_method as RetailPaymentMethod | null) ?? null,
    paymentMethodLabel: row.payment_method_label,
    checkoutUrl: row.checkout_url,
    idempotencyKey: row.idempotency_key,
    payerEmailMasked: row.payer_email_masked,
    divergenceAlert: row.divergence_alert,
    approvedAt: row.approved_at,
    failedAt: row.failed_at,
    expiredAt: row.expired_at,
    cancelledAt: row.cancelled_at,
    refundedAt: row.refunded_at,
    lastReconciledAt: row.last_reconciled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttemptRow(row: AttemptRow): RetailPaymentAttempt {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    storeId: row.store_id,
    orderId: row.order_id,
    paymentId: row.payment_id,
    attemptNumber: row.attempt_number,
    provider: row.provider as RetailPaymentProviderName,
    externalAttemptId: row.external_attempt_id,
    externalPaymentId: row.external_payment_id,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status as RetailPaymentAttempt["status"],
    paymentMethod: row.payment_method,
    checkoutUrl: row.checkout_url,
    idempotencyKey: row.idempotency_key,
    failureCode: row.failure_code,
    failureReason: row.failure_reason,
    expiresAt: row.expires_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEventRow(row: EventRow): RetailPaymentEvent {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    storeId: row.store_id,
    orderId: row.order_id,
    paymentId: row.payment_id,
    provider: row.provider as RetailPaymentProviderName,
    externalEventId: row.external_event_id,
    eventType: row.event_type,
    signatureVerified: row.signature_verified,
    processingStatus: row.processing_status as RetailPaymentEvent["processingStatus"],
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    amountCents: row.amount_cents,
    currency: row.currency,
    payloadSummary:
      row.payload_summary &&
        typeof row.payload_summary === "object" &&
        !Array.isArray(row.payload_summary)
        ? (row.payload_summary as Record<string, unknown>)
        : {},
    errorMessage: row.error_message,
    processedAt: row.processed_at,
    createdAt: row.created_at,
  };
}

function translatePaymentRpcError(message: string): never {
  if (message.includes("FORBIDDEN")) {
    throw new ForbiddenError("Você não possui permissão para realizar esta operação financeira.");
  }
  if (message.includes("ORDER_NOT_FOUND")) {
    throw new NotFoundError("Pedido comercial não localizado.");
  }
  if (message.includes("PAYMENT_NOT_FOUND")) {
    throw new NotFoundError("Registro de pagamento não localizado.");
  }
  if (message.includes("GATEWAY_NOT_CONNECTED")) {
    throw new ValidationError(
      "A loja não possui conta de recebimento sandbox ativa configurada pela DevEssent."
    );
  }
  if (message.includes("SELLER_ACCOUNT_MISMATCH")) {
    throw new ForbiddenError("A conta recebedora informada diverge da conta vinculada à loja.");
  }
  if (message.includes("ORDER_NOT_CONFIRMED")) {
    throw new ConflictError(
      "O pedido precisa estar confirmado pela loja antes de iniciar o pagamento online."
    );
  }
  if (message.includes("ORDER_ALREADY_PAID")) {
    throw new ConflictError("Este pedido já possui pagamento confirmado.");
  }
  if (message.includes("UNDETERMINED_SHIPPING")) {
    throw new ValidationError(
      "O valor do frete para entrega ainda não foi definido pela loja. Defina o frete antes de liberar o pagamento."
    );
  }
  if (message.includes("INVALID_ORDER_TOTAL") || message.includes("INVALID_TOTAL")) {
    throw new ValidationError("O total financeiro do pedido é inválido ou inconsistente.");
  }
  if (message.includes("PAYMENT_LOCKED")) {
    throw new ConflictError(
      "Não é possível alterar o frete de um pedido com pagamento em processamento ou já pago."
    );
  }
  if (message.includes("INVALID_TRANSITION")) {
    throw new ConflictError("Transição inválida para o estado atual do pedido.");
  }
  if (message.includes("INVALID_REFUND_STATE")) {
    throw new ConflictError("Apenas pagamentos confirmados podem receber estorno.");
  }
  if (message.includes("INVALID_REFUND_AMOUNT")) {
    throw new ValidationError("O valor solicitado para estorno excede o saldo pago disponível.");
  }
  if (message.includes("ROUTING_")) {
    throw new ValidationError(`Configuração de roteamento inválida: ${message}`);
  }
  if (message.includes("CONNECTION_NOT_FOUND")) {
    throw new NotFoundError("Conexão financeira não localizada para este estabelecimento.");
  }
  if (message.includes("CONNECTION_ALREADY_ARCHIVED")) {
    throw new ConflictError(
      "Conexão arquivada é registro histórico imutável e não pode retornar ao estado desconectado."
    );
  }
  if (message.includes("IMMUTABLE_CONNECTION_IDENTITY")) {
    throw new ConflictError(
      "Não é permitido alterar a conta recebedora de uma conexão com pagamentos históricos. Arquive a conexão anterior e conecte a nova conta separadamente."
    );
  }
  if (message.includes("IMMUTABLE_PAYMENT_BINDING")) {
    throw new ConflictError(
      "Vínculo financeiro histórico de pagamento não pode ser alterado."
    );
  }
  if (message.includes("PROVIDER_MISMATCH")) {
    throw new ForbiddenError(
      "Provedor informado diverge da conexão financeira selecionada."
    );
  }
  throw new ValidationError(`Falha na transação financeira: ${message}`);
}

interface InternalDecryptedConnection {
  id: string;
  publicId?: string | null;
  tenantId: string;
  storeId: string;
  provider: RetailPaymentProviderName;
  environment: RetailPaymentEnvironment;
  status: RetailPaymentConnectionStatus;
  connectionMode: RetailPaymentConnectionMode;
  authorizationState?: RetailPaymentAuthorizationState;
  tokenExpiresAt?: string | null;
  sellerAccountId: string;
  sellerAccountLabel: string;
  accessToken: string;
  webhookSecret: string;
}

export class RetailPaymentService {
  /**
   * 1. Resumo seguro da conexão de pagamento do tenant (sem expor tokens/secrets)
   */
  public static async getConnectionSummary(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
  }): Promise<RetailPaymentConnectionSummary> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui acesso ao módulo financeiro.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.getConnectionSummary(params.context);
    }

    const { data, error } = await params.supabase.rpc(
      "get_retail_payment_connection_summary",
      {
        p_tenant_id: params.context.tenantId,
      }
    );

    if (error) {
      translatePaymentRpcError(error.message);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return mapConnectionSummaryWithCapabilities({
        id: null,
        tenantId: params.context.tenantId,
        storeId: "",
        provider: "mercado_pago",
        environment: "sandbox",
        status: "disconnected",
        sellerAccountId: null,
        sellerAccountLabel: null,
        publicKey: null,
        tokenExpiresAt: null,
        connectedAt: null,
        disconnectedAt: null,
        lastVerifiedAt: null,
      });
    }

    return mapConnectionSummaryWithCapabilities({
      id: row.id,
      tenantId: row.tenant_id,
      storeId: row.store_id ?? "",
      provider: row.provider as RetailPaymentProviderName,
      environment: row.environment as RetailPaymentEnvironment,
      status: row.status as RetailPaymentConnectionStatus,
      sellerAccountId: row.seller_account_id,
      sellerAccountLabel: row.seller_account_label,
      publicKey: row.public_key,
      tokenExpiresAt: row.token_expires_at,
      connectedAt: row.connected_at,
      disconnectedAt: row.disconnected_at,
      lastVerifiedAt: row.last_verified_at,
    });
  }

  /**
   * 2. Conectar conta de pagamento sandbox do lojista (Exclusivo Platform Admin / DevEssent)
   */
  public static async connectSellerAccount(params: {
    supabase: AppSupabaseClient;
    actorUserId: string;
    actorRole: RoleOrAdmin;
    rawInput: ConnectPaymentAccountInput;
  }): Promise<RetailPaymentConnectionSummary> {
    if (!RetailPermissionService.hasPermission(params.actorRole, "manage_payment_connections")) {
      throw new ForbiddenError(
        "Apenas a equipe técnica da DevEssent (Platform Admin) pode configurar credenciais de gateway."
      );
    }

    const parsed = connectPaymentAccountSchema.parse(params.rawInput);
    paymentProviderRegistry.resolve(parsed.provider, parsed.environment);
    PaymentInvariants.assertSandboxOnlyMode(parsed.environment, parsed.accessToken);
    PaymentInvariants.assertSandboxOnlyMode(parsed.environment, parsed.webhookSecret);

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const summary = await XamppRetailPaymentAdapter.connectSellerAccount({
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        input: parsed,
      });

      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: parsed.tenantId,
        actorUserId: params.actorUserId,
        action: "retail.payment_account_connected",
        resourceType: "retail_payment_connection",
        resourceId: parsed.tenantId,
        metadata: {
          provider: parsed.provider,
          environment: "sandbox",
          sellerAccountId: parsed.sellerAccountId,
          sellerAccountLabel: parsed.sellerAccountLabel,
        },
      });

      return summary;
    }

    const encryptedAccessToken = encryptPaymentSecret(parsed.accessToken, parsed.tenantId);
    const encryptedWebhookSecret = encryptPaymentSecret(
      parsed.webhookSecret,
      parsed.tenantId
    );
    const encryptedRefreshToken = parsed.refreshToken
      ? encryptPaymentSecret(parsed.refreshToken, parsed.tenantId)
      : null;

    const admin = createAdminClient();
    const { data: storeRow, error: storeErr } = await admin
      .from("retail_stores")
      .select("id")
      .eq("tenant_id", parsed.tenantId)
      .maybeSingle();

    if (storeErr || !storeRow) {
      throw new NotFoundError(
        "Loja Retail não encontrada para este estabelecimento. Inicialize o módulo Retail antes de conectar pagamentos."
      );
    }

    const nowIso = new Date().toISOString();
    const { data: existingRows, error: existingErr } = await admin
      .from("retail_payment_connections")
      .select("id, provider, environment, status, seller_account_id")
      .eq("tenant_id", parsed.tenantId)
      .eq("store_id", storeRow.id);

    if (existingErr) {
      throw new ValidationError(
        `Falha ao consultar conexões existentes do estabelecimento: ${existingErr.message}`
      );
    }

    const allExisting = existingRows ?? [];
    const nonArchived = allExisting.filter((c) => c.status !== "archived");
    const matchingSlot = nonArchived.find(
      (c) => c.provider === parsed.provider && c.environment === "sandbox"
    );

    if (
      !isPaymentHubMultiConnectionEnabled() &&
      allExisting.some(
        (c) =>
          c.status === "archived" ||
          c.provider !== parsed.provider ||
          c.environment !== "sandbox"
      )
    ) {
      throw new ConflictError(
        "STAGE1_SINGLE_CONNECTION_ONLY: Múltiplas conexões ou substituição sobre conexão arquivada exigem a etapa multi-conexão (Stage 2 / migration 000017) ativa."
      );
    }

    let archivePriorConnectionId: string | null = null;
    if (
      matchingSlot &&
      matchingSlot.seller_account_id &&
      matchingSlot.seller_account_id !== parsed.sellerAccountId
    ) {
      const { count: historicalCount, error: histErr } = await admin
        .from("retail_payments")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", parsed.tenantId)
        .eq("connection_id", matchingSlot.id);

      if (histErr) {
        throw new ValidationError(
          `Falha ao verificar histórico financeiro da conexão anterior: ${histErr.message}`
        );
      }

      if ((historicalCount ?? 0) > 0) {
        if (!isPaymentHubMultiConnectionEnabled()) {
          throw new ConflictError(
            "STAGE1_CONNECTION_REPLACEMENT_BLOCKED: A substituição de conta recebedora com pagamentos históricos exige a etapa multi-conexão (Stage 2) ativa para preservar a identidade financeira original."
          );
        }
        archivePriorConnectionId = matchingSlot.id;
      }
    }

    if (archivePriorConnectionId) {
      const { error: archiveErr } = await admin.rpc(
        "deactivate_retail_payment_connection_tx",
        {
          p_tenant_id: parsed.tenantId,
          p_connection_id: archivePriorConnectionId,
          p_mode: "archive",
          p_actor_user_id: params.actorUserId,
        }
      );
      if (archiveErr) {
        translatePaymentRpcError(archiveErr.message);
      }
    }

    const willInsertNewRow = !matchingSlot || Boolean(archivePriorConnectionId);
    const writePayload = {
      tenant_id: parsed.tenantId,
      store_id: storeRow.id,
      provider: parsed.provider,
      environment: "sandbox",
      status: "connected",
      seller_account_id: parsed.sellerAccountId,
      seller_account_label: parsed.sellerAccountLabel,
      public_key: parsed.publicKey ?? null,
      access_token_encrypted: encryptedAccessToken,
      refresh_token_encrypted: encryptedRefreshToken,
      webhook_secret_encrypted: encryptedWebhookSecret,
      connected_by_user_id: params.actorUserId,
      connected_at: nowIso,
      disconnected_at: null,
      last_verified_at: nowIso,
    };

    const { data: savedRow, error: saveErr } = willInsertNewRow
      ? await admin
        .from("retail_payment_connections")
        .insert(writePayload)
        .select("id")
        .single()
      : await admin
        .from("retail_payment_connections")
        .update(writePayload)
        .eq("id", matchingSlot!.id)
        .eq("tenant_id", parsed.tenantId)
        .select("id")
        .single();

    if (saveErr) {
      if (saveErr.code === "23505") {
        throw new ConflictError(
          "CONCURRENT_CONNECTION_SLOT_CONFLICT: Já existe uma conexão ativa para este estabelecimento/provedor."
        );
      }
      if (saveErr.message?.includes("IMMUTABLE_CONNECTION_IDENTITY")) {
        translatePaymentRpcError(saveErr.message);
      }
      throw new ValidationError(`Falha ao salvar conexão de pagamento: ${saveErr.message}`);
    }

    const upsertedRow = savedRow;

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: parsed.tenantId,
      actorUserId: params.actorUserId,
      action: "retail.payment_account_connected",
      resourceType: "retail_payment_connection",
      resourceId: parsed.tenantId,
      metadata: {
        provider: parsed.provider,
        environment: "sandbox",
        sellerAccountId: parsed.sellerAccountId,
        sellerAccountLabel: parsed.sellerAccountLabel,
      },
    });

    return {
      id: upsertedRow?.id ?? null,
      tenantId: parsed.tenantId,
      storeId: storeRow.id,
      provider: parsed.provider,
      environment: "sandbox",
      status: "connected",
      sellerAccountId: parsed.sellerAccountId,
      sellerAccountLabel: parsed.sellerAccountLabel,
      publicKey: parsed.publicKey ?? null,
      tokenExpiresAt: null,
      connectedAt: nowIso,
      disconnectedAt: null,
      lastVerifiedAt: nowIso,
    };
  }

  /**
   * 3. Desconectar conta de pagamento sandbox do lojista (Exclusivo Platform Admin)
   */
  public static async disconnectSellerAccount(params: {
    supabase: AppSupabaseClient;
    actorUserId: string;
    actorRole: RoleOrAdmin;
    tenantId: string;
  }): Promise<void> {
    if (!RetailPermissionService.hasPermission(params.actorRole, "manage_payment_connections")) {
      throw new ForbiddenError(
        "Apenas a equipe técnica da DevEssent (Platform Admin) pode desconectar credenciais de gateway."
      );
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      await XamppRetailPaymentAdapter.disconnectSellerAccount({
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        tenantId: params.tenantId,
      });
      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.tenantId,
        actorUserId: params.actorUserId,
        action: "retail.payment_account_disconnected",
        resourceType: "retail_payment_connection",
        resourceId: params.tenantId,
        metadata: { environment: "sandbox" },
      });
      return;
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from("retail_payment_connections")
      .update({
        status: "disconnected",
        access_token_encrypted: null,
        refresh_token_encrypted: null,
        webhook_secret_encrypted: null,
        disconnected_at: new Date().toISOString(),
      })
      .eq("tenant_id", params.tenantId)
      .neq("status", "archived");

    if (error) {
      throw new ValidationError(`Falha ao desconectar conta de pagamento: ${error.message}`);
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      action: "retail.payment_account_disconnected",
      resourceType: "retail_payment_connection",
      resourceId: params.tenantId,
      metadata: { environment: "sandbox" },
    });
  }

  /**
   * 3b. Listar todas as conexões financeiras da loja com capacidades efetivas (Zero Segredos, §10 e §17)
   */
  public static async listStorePaymentConnections(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
  }): Promise<RetailPaymentConnectionSummary[]> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_payment_connections")) {
      throw new ForbiddenError("Seu papel não possui acesso às conexões financeiras.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const single = await RetailPaymentService.getConnectionSummary(params);
      return single.id ? [single] : [];
    }

    const v2Res = await params.supabase.rpc(
      "list_retail_payment_connections_v2_summary",
      {
        p_tenant_id: params.context.tenantId,
      }
    );

    if (!v2Res.error && Array.isArray(v2Res.data)) {
      return v2Res.data.map((row) =>
        mapConnectionSummaryWithCapabilities({
          id: row.id,
          publicId: row.public_id,
          tenantId: row.tenant_id,
          storeId: row.store_id,
          provider: row.provider as RetailPaymentProviderName,
          environment: row.environment as RetailPaymentEnvironment,
          status: row.status as RetailPaymentConnectionStatus,
          authorizationState:
            row.authorization_state as RetailPaymentAuthorizationState,
          connectionMode: (row.connection_mode as RetailPaymentConnectionMode) || "manual",
          keyVersion: Number(row.key_version || 1),
          keyId: row.key_id || "k1",
          credentialVersion: Number(row.credential_version || 1),
          oauthAppId: row.oauth_app_id,
          scopes: row.scopes ?? [],
          sellerAccountId: row.seller_account_id,
          sellerAccountLabel: row.seller_account_label,
          publicKey: row.public_key,
          tokenExpiresAt: row.token_expires_at,
          lastTokenRefreshAt: row.last_token_refresh_at,
          lastRefreshAttemptAt: row.last_refresh_attempt_at,
          lastRefreshErrorCode: row.last_refresh_error_code,
          connectedAt: row.connected_at,
          disconnectedAt: row.disconnected_at,
          revokedAt: row.revoked_at,
          revocationSource:
            (row.revocation_source as RetailPaymentRevocationSource | null) ?? null,
          lastVerifiedAt: row.last_verified_at,
          lastErrorCode: row.last_error_code,
          archivedAt: row.archived_at,
          hasRefreshToken: Boolean(row.has_refresh_token),
          hasWebhookSecret: Boolean(row.has_webhook_secret),
          capabilitiesSnapshot: row.capabilities_snapshot,
        })
      );
    }

    if (v2Res.error && !isMissingRelationOrFunctionError(v2Res.error)) {
      translatePaymentRpcError(v2Res.error.message);
    }

    const { data, error } = await params.supabase.rpc(
      "list_retail_payment_connections_summary",
      {
        p_tenant_id: params.context.tenantId,
      }
    );

    if (error) {
      if (isMissingRelationOrFunctionError(error)) {
        const single = await RetailPaymentService.getConnectionSummary(params);
        return single.id ? [single] : [];
      }
      translatePaymentRpcError(error.message);
    }

    const rows = Array.isArray(data) ? data : [];
    return rows.map((row) =>
      mapConnectionSummaryWithCapabilities({
        id: row.id,
        tenantId: row.tenant_id,
        storeId: row.store_id,
        provider: row.provider as RetailPaymentProviderName,
        environment: row.environment as RetailPaymentEnvironment,
        status: row.status as RetailPaymentConnectionStatus,
        connectionMode: (row.connection_mode as RetailPaymentConnectionMode) || "manual",
        keyVersion: Number(row.key_version || 1),
        keyId: row.key_id || "k1",
        sellerAccountId: row.seller_account_id,
        sellerAccountLabel: row.seller_account_label,
        publicKey: row.public_key,
        tokenExpiresAt: row.token_expires_at,
        connectedAt: row.connected_at,
        disconnectedAt: row.disconnected_at,
        lastVerifiedAt: row.last_verified_at,
        lastErrorCode: row.last_error_code,
        archivedAt: row.archived_at,
        capabilitiesSnapshot: row.capabilities_snapshot,
      })
    );
  }

  /**
   * 3c. Conectar conta financeira da loja pelo Owner ou Platform Admin usando envelope v2 + AAD completo (§10, §16, §17)
   */
  public static async connectStorePaymentConnection(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    rawInput: ConnectStorePaymentConnectionInput;
  }): Promise<RetailPaymentConnectionSummary> {
    if (
      !RetailPermissionService.hasPermission(
        params.context.role,
        "manage_store_payment_connections"
      )
    ) {
      throw new ForbiddenError(
        "Apenas o proprietário da empresa (owner) ou Platform Admin podem conectar contas financeiras."
      );
    }

    assertJsonStructureBounds(params.rawInput, {
      maxDepth: 4,
      maxKeys: 20,
      maxArrayLength: 10,
      maxStringLength: 1024,
    });
    const parsed = connectStorePaymentConnectionSchema.parse(params.rawInput);
    const providerImpl = paymentProviderRegistry.resolve(
      parsed.provider,
      parsed.environment
    );
    PaymentInvariants.assertSandboxOnlyMode(parsed.environment, parsed.accessToken);
    PaymentInvariants.assertSandboxOnlyMode(parsed.environment, parsed.webhookSecret);

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      return RetailPaymentService.connectSellerAccount({
        supabase: params.supabase,
        actorUserId: params.context.userId,
        actorRole: "platform_admin",
        rawInput: {
          tenantId: params.context.tenantId,
          provider: parsed.provider,
          environment: parsed.environment,
          sellerAccountId: parsed.sellerAccountId,
          sellerAccountLabel: parsed.sellerAccountLabel,
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          webhookSecret: parsed.webhookSecret,
          publicKey: parsed.publicKey,
        },
      });
    }

    const admin = createAdminClient();
    const { data: storeRow, error: storeErr } = await admin
      .from("retail_stores")
      .select("id")
      .eq("tenant_id", params.context.tenantId)
      .eq("is_active", true)
      .maybeSingle();

    if (storeErr || !storeRow) {
      throw new NotFoundError(
        "Loja Retail ativa não localizada para vincular conta financeira."
      );
    }

    const { data: existingCandidates } = await admin
      .from("retail_payment_connections")
      .select("id, provider, environment, status, seller_account_id, archived_at")
      .eq("tenant_id", params.context.tenantId)
      .eq("store_id", storeRow.id);

    const allCandidates = existingCandidates ?? [];
    const nonArchivedCandidates = allCandidates.filter(
      (c) => !c.archived_at && c.status !== "archived"
    );
    const matchingSlot = nonArchivedCandidates.find(
      (c) =>
        c.provider === parsed.provider &&
        c.environment === parsed.environment
    );

    if (
      !isPaymentHubMultiConnectionEnabled() &&
      allCandidates.some((c) => Boolean(c.archived_at) || c.status === "archived")
    ) {
      throw new ConflictError(
        "STAGE1_ARCHIVED_CONNECTION_REQUIRES_STAGE2: A loja possui uma conexão arquivada preservando histórico financeiro. Ative a Stage 2 (migration 000017) para vincular uma nova conta mantendo o histórico."
      );
    }

    if (
      !isPaymentHubMultiConnectionEnabled() &&
      nonArchivedCandidates.some(
        (c) =>
          c.provider !== parsed.provider ||
          c.environment !== parsed.environment
      )
    ) {
      throw new ConflictError(
        "STAGE1_SINGLE_CONNECTION_ONLY: Múltiplas conexões simultâneas estão desabilitadas neste estágio de banco/worker até a ativação da Stage 2."
      );
    }

    let archivePriorConnectionId: string | null = null;
    if (
      matchingSlot &&
      matchingSlot.seller_account_id &&
      matchingSlot.seller_account_id !== parsed.sellerAccountId
    ) {
      const { count: historicalCount, error: histErr } = await admin
        .from("retail_payments")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", params.context.tenantId)
        .eq("connection_id", matchingSlot.id);

      if (histErr) {
        throw new ValidationError(
          `Falha ao verificar histórico financeiro da conexão anterior: ${histErr.message}`
        );
      }

      if ((historicalCount ?? 0) > 0) {
        if (!isPaymentHubMultiConnectionEnabled()) {
          throw new ConflictError(
            "STAGE1_CONNECTION_REPLACEMENT_BLOCKED: A substituição de conta recebedora com pagamentos históricos exige a etapa multi-conexão (Stage 2) ativa para preservar a identidade financeira original."
          );
        }
        archivePriorConnectionId = matchingSlot.id;
      }
    }

    const willInsertNewRow = !matchingSlot || Boolean(archivePriorConnectionId);
    const connectionId = willInsertNewRow ? randomUUID() : matchingSlot!.id;

    const buildCtx = (field: PaymentSecretField) => ({
      tenantId: params.context.tenantId,
      storeId: storeRow.id,
      connectionId,
      provider: parsed.provider,
      environment: parsed.environment,
      field,
    });

    const encAccess = encryptConnectionSecretForStorage(
      parsed.accessToken,
      buildCtx("access_token")
    );
    const encWebhook = encryptConnectionSecretForStorage(
      parsed.webhookSecret,
      buildCtx("webhook_secret")
    );
    const encRefresh = parsed.refreshToken
      ? encryptConnectionSecretForStorage(parsed.refreshToken, buildCtx("refresh_token"))
      : null;

    if (archivePriorConnectionId) {
      const { error: archiveErr } = await admin.rpc(
        "deactivate_retail_payment_connection_tx",
        {
          p_tenant_id: params.context.tenantId,
          p_connection_id: archivePriorConnectionId,
          p_mode: "archive",
          p_actor_user_id: params.context.userId,
        }
      );
      if (archiveErr) {
        translatePaymentRpcError(archiveErr.message);
      }
    }

    const capabilities = providerImpl.getCapabilities();
    const nowIso = new Date().toISOString();

    const payload = {
      id: connectionId,
      tenant_id: params.context.tenantId,
      store_id: storeRow.id,
      provider: parsed.provider,
      environment: parsed.environment,
      status: "connected",
      connection_mode: parsed.connectionMode,
      key_version: encAccess.keyVersion,
      key_id: encAccess.keyId,
      capabilities_snapshot: capabilities as unknown as Json,
      seller_account_id: parsed.sellerAccountId,
      seller_account_label: parsed.sellerAccountLabel,
      public_key: parsed.publicKey ?? null,
      access_token_encrypted: encAccess.ciphertext,
      refresh_token_encrypted: encRefresh ? encRefresh.ciphertext : null,
      webhook_secret_encrypted: encWebhook.ciphertext,
      connected_by_user_id: params.context.userId,
      connected_at: nowIso,
      disconnected_at: null,
      archived_at: null,
      last_error_code: null,
      last_verified_at: nowIso,
    };

    const writeRes = !willInsertNewRow
      ? await admin
        .from("retail_payment_connections")
        .update(payload)
        .eq("id", connectionId)
        .eq("tenant_id", params.context.tenantId)
        .select("id")
        .single()
      : await admin
        .from("retail_payment_connections")
        .insert(payload)
        .select("id")
        .single();

    if (writeRes.error) {
      if (writeRes.error.code === "23505") {
        throw new ConflictError(
          "CONCURRENT_CONNECTION_SLOT_CONFLICT: Já existe uma conexão ativa concorrente para este provedor/loja."
        );
      }
      if (writeRes.error.message?.includes("IMMUTABLE_CONNECTION_IDENTITY")) {
        translatePaymentRpcError(writeRes.error.message);
      }
      throw new ValidationError(
        `Falha ao registrar conexão financeira: ${writeRes.error.message}`
      );
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_hub_connection_saved",
      resourceType: "retail_payment_connection",
      resourceId: connectionId,
      metadata: {
        provider: parsed.provider,
        environment: parsed.environment,
        connectionMode: parsed.connectionMode,
        keyVersion: encAccess.keyVersion,
        keyId: encAccess.keyId,
        sellerAccountId: parsed.sellerAccountId,
      },
    });

    return mapConnectionSummaryWithCapabilities({
      id: connectionId,
      tenantId: params.context.tenantId,
      storeId: storeRow.id,
      provider: parsed.provider,
      environment: parsed.environment,
      status: "connected",
      connectionMode: parsed.connectionMode,
      keyVersion: encAccess.keyVersion,
      keyId: encAccess.keyId,
      sellerAccountId: parsed.sellerAccountId,
      sellerAccountLabel: parsed.sellerAccountLabel,
      publicKey: parsed.publicKey ?? null,
      tokenExpiresAt: null,
      connectedAt: nowIso,
      disconnectedAt: null,
      lastVerifiedAt: nowIso,
      lastErrorCode: null,
      archivedAt: null,
      capabilitiesSnapshot: capabilities as unknown as Json,
    });
  }

  /**
   * 3d. Testar conectividade e titularidade de uma conexão sem executar cobranças (§9 e §17)
   */
  public static async testStorePaymentConnection(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    rawInput: TestPaymentConnectionInput;
  }): Promise<ConnectionVerificationResult> {
    if (
      !RetailPermissionService.hasPermission(
        params.context.role,
        "manage_store_payment_connections"
      )
    ) {
      throw new ForbiddenError(
        "Apenas o proprietário (owner) ou Platform Admin podem testar conexões financeiras."
      );
    }

    const parsed = testPaymentConnectionSchema.parse(params.rawInput);
    const admin = createAdminClient();
    const checkedAt = new Date().toISOString();

    type TestConnRow = {
      id: string;
      tenant_id: string;
      store_id: string;
      provider: string;
      environment: string;
      status: string;
      connection_mode?: string;
      authorization_state?: string;
      scopes?: string[];
      seller_account_id: string | null;
      access_token_encrypted: string | null;
      token_expires_at: string | null;
      capabilities_snapshot?: Json;
      archived_at: string | null;
    };

    let connRow: TestConnRow | null = null;
    const primaryRes = await admin
      .from("retail_payment_connections")
      .select(
        "id, tenant_id, store_id, provider, environment, status, connection_mode, authorization_state, scopes, seller_account_id, access_token_encrypted, token_expires_at, capabilities_snapshot, archived_at"
      )
      .eq("id", parsed.connectionId)
      .eq("tenant_id", params.context.tenantId)
      .maybeSingle();

    if (primaryRes.error && isMissingRelationOrFunctionError(primaryRes.error)) {
      const legacyRes = await admin
        .from("retail_payment_connections")
        .select(
          "id, tenant_id, store_id, provider, environment, status, seller_account_id, access_token_encrypted, token_expires_at, archived_at"
        )
        .eq("id", parsed.connectionId)
        .eq("tenant_id", params.context.tenantId)
        .maybeSingle();
      if (legacyRes.error || !legacyRes.data) {
        throw new NotFoundError("Conexão financeira não localizada para este estabelecimento.");
      }
      connRow = legacyRes.data as TestConnRow;
    } else if (primaryRes.error || !primaryRes.data) {
      throw new NotFoundError("Conexão financeira não localizada para este estabelecimento.");
    } else {
      connRow = primaryRes.data as TestConnRow;
    }

    const effectiveCaps = paymentProviderRegistry.getEffectiveCapabilitiesForConnection({
      provider: connRow.provider,
      environment: connRow.environment,
      status: connRow.status as RetailPaymentConnectionStatus,
      archivedAt: connRow.archived_at,
    });

    if (connRow.archived_at || connRow.status === "archived" || connRow.status === "disconnected") {
      const isRevoked = connRow.authorization_state === "revoked_remote";
      return {
        ok: false,
        provider: connRow.provider as RetailPaymentProviderName,
        environment: connRow.environment as RetailPaymentEnvironment,
        verifiedSellerAccountId: connRow.seller_account_id,
        accountMode: "official_sandbox",
        checkedAt,
        errorCode: isRevoked ? "OAUTH_REVOKED" : "CONNECTION_DISCONNECTED",
        message: isRevoked
          ? "Autorização revogada no provedor. Conecte novamente sua conta Mercado Pago."
          : "Esta conexão foi desconectada ou arquivada e não aceita novas cobranças.",
        diagnosticState: isRevoked ? "revoked" : "disconnected",
        tokenExpiresAt: connRow.token_expires_at,
        effectiveCapabilities: effectiveCaps,
        grantedScopes: connRow.scopes ?? [],
        needsReauthorization: true,
      };
    }

    if (
      connRow.authorization_state === "refresh_inconclusive" ||
      connRow.authorization_state === "reauthorization_required"
    ) {
      return {
        ok: false,
        provider: connRow.provider as RetailPaymentProviderName,
        environment: connRow.environment as RetailPaymentEnvironment,
        verifiedSellerAccountId: connRow.seller_account_id,
        accountMode: "official_sandbox",
        checkedAt,
        errorCode: connRow.authorization_state.toUpperCase(),
        message:
          "A renovação automática anterior não pôde ser confirmada ou foi revogada. Reconecte a conta para emitir novas credenciais.",
        diagnosticState: "reconnection_required",
        tokenExpiresAt: connRow.token_expires_at,
        effectiveCapabilities: effectiveCaps,
        grantedScopes: connRow.scopes ?? [],
        needsReauthorization: true,
      };
    }

    if (!connRow.access_token_encrypted || !connRow.seller_account_id) {
      return {
        ok: false,
        provider: connRow.provider as RetailPaymentProviderName,
        environment: connRow.environment as RetailPaymentEnvironment,
        verifiedSellerAccountId: connRow.seller_account_id,
        accountMode: "official_sandbox",
        checkedAt,
        errorCode: "INCOMPLETE_CONFIGURATION",
        message: "Configuração da conexão está incompleta e sem token de acesso ativo.",
        diagnosticState: "incomplete_configuration",
        tokenExpiresAt: connRow.token_expires_at,
        effectiveCapabilities: effectiveCaps,
        grantedScopes: connRow.scopes ?? [],
        needsReauthorization: true,
      };
    }

    let tokenToVerify = decryptConnectionSecret(connRow.access_token_encrypted, {
      tenantId: connRow.tenant_id,
      storeId: connRow.store_id,
      connectionId: connRow.id,
      provider: connRow.provider,
      environment: connRow.environment,
      field: "access_token",
    }).plainText;

    let refreshAttempted = false;
    let refreshOutcomeLabel: string | null = null;
    let latestTokenExpiresAt = connRow.token_expires_at;

    if (connRow.connection_mode === "oauth") {
      try {
        const freshness = await MerchantOAuthService.ensureFreshOAuthAccessToken({
          admin,
          connectionId: connRow.id,
          tenantId: connRow.tenant_id,
          actorUserId: params.context.userId,
        });
        tokenToVerify = freshness.accessToken;
        refreshAttempted = freshness.refreshed;
        refreshOutcomeLabel = freshness.outcome;
        latestTokenExpiresAt = freshness.tokenExpiresAt;
      } catch (refreshErr) {
        const errCode = refreshErr instanceof ConflictError ? "REAUTHORIZATION_REQUIRED" : "REFRESH_TEMP_UNAVAILABLE";
        const diag: ConnectionDiagnosticState =
          refreshErr instanceof ServiceUnavailableError
            ? "temporary_unavailable"
            : "reconnection_required";
        return {
          ok: false,
          provider: connRow.provider as RetailPaymentProviderName,
          environment: connRow.environment as RetailPaymentEnvironment,
          verifiedSellerAccountId: connRow.seller_account_id,
          accountMode: "official_sandbox",
          checkedAt,
          errorCode: errCode,
          message:
            refreshErr instanceof Error
              ? refreshErr.message
              : "Falha ao validar renovação do token OAuth.",
          diagnosticState: diag,
          tokenExpiresAt: connRow.token_expires_at,
          tokenRefreshAttempted: true,
          tokenRefreshOutcome: errCode,
          effectiveCapabilities: effectiveCaps,
          grantedScopes: connRow.scopes ?? [],
          needsReauthorization: diag !== "temporary_unavailable",
        };
      }
    }

    const providerImpl = getProviderImplementation(connRow.provider, connRow.environment);
    let verification = await providerImpl.testConnection({
      tenantId: connRow.tenant_id,
      storeId: connRow.store_id,
      connectionId: connRow.id,
      sellerAccountId: connRow.seller_account_id,
      sellerAccessToken: tokenToVerify,
      environment: connRow.environment as RetailPaymentEnvironment,
    });

    // Reativa uma vez se OAuth retornou 401/403 e ainda não tentou refresh neste ciclo
    if (
      !verification.ok &&
      connRow.connection_mode === "oauth" &&
      !refreshAttempted &&
      (verification.errorCode === "HTTP_401" || verification.errorCode === "HTTP_403")
    ) {
      refreshAttempted = true;
      try {
        const retried = await MerchantOAuthService.ensureFreshOAuthAccessToken({
          admin,
          connectionId: connRow.id,
          tenantId: connRow.tenant_id,
          forceRefresh: true,
          actorUserId: params.context.userId,
        });
        latestTokenExpiresAt = retried.tokenExpiresAt;
        refreshOutcomeLabel = retried.outcome;
        verification = await providerImpl.testConnection({
          tenantId: connRow.tenant_id,
          storeId: connRow.store_id,
          connectionId: connRow.id,
          sellerAccountId: connRow.seller_account_id,
          sellerAccessToken: retried.accessToken,
          environment: connRow.environment as RetailPaymentEnvironment,
        });
      } catch (retryErr) {
        refreshOutcomeLabel = "failed";
        verification = {
          ...verification,
          diagnosticState:
            retryErr instanceof ServiceUnavailableError
              ? "temporary_unavailable"
              : "revoked",
          needsReauthorization: !(retryErr instanceof ServiceUnavailableError),
        };
      }
    }

    const nextDiagnostic: ConnectionDiagnosticState =
      verification.diagnosticState ??
      (verification.ok
        ? "connected"
        : verification.errorCode === "HTTP_401"
          ? "credential_expired"
          : verification.errorCode === "HTTP_403"
            ? "revoked"
            : verification.errorCode === "PROVIDER_TIMEOUT_OR_NETWORK"
              ? "temporary_unavailable"
              : "reconnection_required");

    const baseUpdate = {
      last_verified_at: verification.checkedAt,
      last_error_code: verification.errorCode,
      status: verification.ok
        ? "connected"
        : verification.errorCode === "HTTP_401" || verification.errorCode === "HTTP_403"
          ? "expired"
          : connRow.status,
    };

    const updRes = connRow.connection_mode
      ? await admin
          .from("retail_payment_connections")
          .update({
            ...baseUpdate,
            authorization_state: verification.ok
              ? connRow.connection_mode === "oauth"
                ? "authorized"
                : "manual"
              : nextDiagnostic === "revoked"
                ? "reauthorization_required"
                : nextDiagnostic === "credential_expired"
                  ? "expired"
                  : connRow.authorization_state,
          })
          .eq("id", connRow.id)
          .eq("tenant_id", params.context.tenantId)
      : await admin
          .from("retail_payment_connections")
          .update(baseUpdate)
          .eq("id", connRow.id)
          .eq("tenant_id", params.context.tenantId);

    if (updRes.error && isMissingRelationOrFunctionError(updRes.error)) {
      await admin
        .from("retail_payment_connections")
        .update(baseUpdate)
        .eq("id", connRow.id)
        .eq("tenant_id", params.context.tenantId);
    }

    const enrichedResult: ConnectionVerificationResult = {
      ...verification,
      diagnosticState: nextDiagnostic,
      tokenExpiresAt: latestTokenExpiresAt,
      tokenRefreshAttempted: refreshAttempted,
      tokenRefreshOutcome: refreshOutcomeLabel,
      effectiveCapabilities: paymentProviderRegistry.getEffectiveCapabilitiesForConnection({
        provider: connRow.provider,
        environment: connRow.environment,
        status: verification.ok ? "connected" : (baseUpdate.status as RetailPaymentConnectionStatus),
        archivedAt: connRow.archived_at,
      }),
      grantedScopes: connRow.scopes ?? [],
      needsReauthorization:
        verification.needsReauthorization ??
        (!verification.ok && nextDiagnostic !== "temporary_unavailable"),
    };

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_hub_connection_tested",
      resourceType: "retail_payment_connection",
      resourceId: connRow.id,
      metadata: {
        provider: connRow.provider,
        environment: connRow.environment,
        ok: enrichedResult.ok,
        diagnosticState: enrichedResult.diagnosticState,
        accountMode: enrichedResult.accountMode,
        errorCode: enrichedResult.errorCode,
      },
    });

    return enrichedResult;
  }

  /**
   * 3e. Desativar ou arquivar conexão financeira preservando integridade histórica (§13 e §17)
   */
  public static async deactivateStorePaymentConnection(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    rawInput: DeactivatePaymentConnectionInput;
  }): Promise<{ id: string; status: RetailPaymentConnectionStatus; archivedAt: string | null }> {
    if (
      !RetailPermissionService.hasPermission(
        params.context.role,
        "manage_store_payment_connections"
      )
    ) {
      throw new ForbiddenError(
        "Apenas o proprietário (owner) ou Platform Admin podem desativar conexões financeiras."
      );
    }

    const parsed = deactivatePaymentConnectionSchema.parse(params.rawInput);
    const admin = createAdminClient();

    const { data: rpcData, error: rpcErr } = await admin.rpc(
      "deactivate_retail_payment_connection_tx",
      {
        p_tenant_id: params.context.tenantId,
        p_connection_id: parsed.connectionId,
        p_mode: parsed.mode,
        p_actor_user_id: params.context.userId,
      }
    );

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    const resObj = (rpcData ?? {}) as {
      id?: string;
      status?: RetailPaymentConnectionStatus;
      archivedAt?: string | null;
    };

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action:
        parsed.mode === "archive"
          ? "retail.payment_hub_connection_archived"
          : "retail.payment_hub_connection_disconnected",
      resourceType: "retail_payment_connection",
      resourceId: parsed.connectionId,
      metadata: {
        mode: parsed.mode,
        status: resObj.status ?? (parsed.mode === "archive" ? "archived" : "disconnected"),
      },
    });

    return {
      id: resObj.id ?? parsed.connectionId,
      status: resObj.status ?? (parsed.mode === "archive" ? "archived" : "disconnected"),
      archivedAt: resObj.archivedAt ?? null,
    };
  }

  /**
   * 3f. Obter configuração de roteamento financeiro por modalidade da loja (§11)
   */
  public static async getStorePaymentRouting(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
  }): Promise<RetailPaymentRoutingConfigSummary | null> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_payment_connections")) {
      throw new ForbiddenError("Seu papel não possui acesso ao roteamento financeiro.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      return null;
    }

    const { data, error } = await params.supabase.rpc(
      "get_retail_payment_routing_config",
      {
        p_tenant_id: params.context.tenantId,
      }
    );

    if (error) {
      if (isMissingRelationOrFunctionError(error)) {
        return null;
      }
      translatePaymentRpcError(error.message);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;

    return {
      id: row.id,
      tenantId: row.tenant_id,
      storeId: row.store_id,
      environment: row.environment as RetailPaymentEnvironment,
      pixConnectionId: row.pix_connection_id,
      cardConnectionId: row.card_connection_id,
      hostedCheckoutConnectionId: row.hosted_checkout_connection_id,
      pixEnabled: Boolean(row.pix_enabled),
      cardEnabled: Boolean(row.card_enabled),
      hostedCheckoutEnabled: Boolean(row.hosted_checkout_enabled),
      maxInstallments: Number(row.max_installments || 1),
      interestPayerPolicy:
        (row.interest_payer_policy as InterestPayerPolicy) || "buyer_pays",
      installmentsWithoutInterestMax: Number(
        row.installments_without_interest_max || 1
      ),
      updatedAt: row.updated_at,
    };
  }

  /**
   * 3g. Salvar roteamento por modalidade (Pix / Cartão / Checkout Hospedado) validado por Tenant/Loja/Ambiente/Capacidade (§11 e §17)
   */
  public static async upsertStorePaymentRouting(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    rawInput: UpsertPaymentRoutingInput;
  }): Promise<RetailPaymentRoutingConfigSummary> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_payment_routing")) {
      throw new ForbiddenError(
        "Apenas o proprietário (owner) ou Platform Admin podem alterar o roteamento financeiro."
      );
    }

    assertJsonStructureBounds(params.rawInput, {
      maxDepth: 4,
      maxKeys: 20,
      maxArrayLength: 10,
      maxStringLength: 128,
    });
    const parsed = upsertPaymentRoutingSchema.parse(params.rawInput);
    const connections = await RetailPaymentService.listStorePaymentConnections({
      supabase: params.supabase,
      context: params.context,
    });

    const storeId =
      connections.find((c) => Boolean(c.storeId))?.storeId ||
      (
        await createAdminClient()
          .from("retail_stores")
          .select("id")
          .eq("tenant_id", params.context.tenantId)
          .maybeSingle()
      ).data?.id ||
      "";

    if (!storeId) {
      throw new NotFoundError("Loja Retail não localizada para configurar roteamento.");
    }

    const candidates: PaymentRoutingCandidateConnection[] = connections
      .filter((c): c is RetailPaymentConnectionSummary & { id: string } => Boolean(c.id))
      .map((c) => ({
        id: c.id,
        tenantId: c.tenantId,
        storeId: c.storeId,
        provider: c.provider,
        environment: c.environment,
        status: c.status,
        sellerAccountId: c.sellerAccountId,
        archivedAt: c.archivedAt ?? null,
        capabilitiesSnapshot: c.capabilities,
      }));

    validateRoutingConfigInput({
      tenantId: params.context.tenantId,
      storeId,
      environment: "sandbox",
      routing: parsed,
      connections: candidates,
      registry: paymentProviderRegistry,
    });

    const { data, error } = await params.supabase.rpc(
      "upsert_retail_payment_routing_config",
      {
        p_tenant_id: params.context.tenantId,
        p_pix_connection_id: parsed.pixConnectionId,
        p_card_connection_id: parsed.cardConnectionId,
        p_hosted_checkout_connection_id: parsed.hostedCheckoutConnectionId,
        p_pix_enabled: parsed.pixEnabled,
        p_card_enabled: parsed.cardEnabled,
        p_hosted_checkout_enabled: parsed.hostedCheckoutEnabled,
        p_max_installments: parsed.maxInstallments,
        p_interest_payer_policy: parsed.interestPayerPolicy,
        p_installments_without_interest_max: parsed.installmentsWithoutInterestMax,
        p_actor_user_id: params.context.userId,
      }
    );

    if (error) {
      translatePaymentRpcError(error.message);
    }

    const row = Array.isArray(data) ? data[0] : data;
    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_hub_routing_updated",
      resourceType: "retail_payment_routing",
      resourceId: row?.id ?? storeId,
      metadata: {
        pixEnabled: parsed.pixEnabled,
        cardEnabled: parsed.cardEnabled,
        hostedCheckoutEnabled: parsed.hostedCheckoutEnabled,
        pixConnectionId: parsed.pixConnectionId,
        cardConnectionId: parsed.cardConnectionId,
        hostedCheckoutConnectionId: parsed.hostedCheckoutConnectionId,
        maxInstallments: parsed.maxInstallments,
      },
    });

    return {
      id: row?.id ?? null,
      tenantId: params.context.tenantId,
      storeId,
      environment: "sandbox",
      pixConnectionId: row?.pix_connection_id ?? parsed.pixConnectionId,
      cardConnectionId: row?.card_connection_id ?? parsed.cardConnectionId,
      hostedCheckoutConnectionId:
        row?.hosted_checkout_connection_id ?? parsed.hostedCheckoutConnectionId,
      pixEnabled: row?.pix_enabled ?? parsed.pixEnabled,
      cardEnabled: row?.card_enabled ?? parsed.cardEnabled,
      hostedCheckoutEnabled:
        row?.hosted_checkout_enabled ?? parsed.hostedCheckoutEnabled,
      maxInstallments: row?.max_installments ?? parsed.maxInstallments,
      interestPayerPolicy:
        ((row?.interest_payer_policy as InterestPayerPolicy) ??
          parsed.interestPayerPolicy),
      installmentsWithoutInterestMax:
        row?.installments_without_interest_max ??
        parsed.installmentsWithoutInterestMax,
      updatedAt: row?.updated_at ?? new Date().toISOString(),
    };
  }

  /**
   * 4. Definir frete determinístico de um pedido (obrigatório para delivery antes de pagar)
   */
  public static async setOrderShippingFee(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    actorName: string;
    rawInput: SetOrderShippingFeeInput;
  }): Promise<RetailOrder> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError(
        "Seu papel não possui permissão para definir valores financeiros de pedidos."
      );
    }

    const parsed = setOrderShippingFeeSchema.parse(params.rawInput);

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const updated = await XamppRetailPaymentAdapter.setOrderShippingFee({
        context: params.context,
        orderId: parsed.orderId,
        shippingFeeCents: parsed.shippingFeeCents,
      });

      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.context.tenantId,
        actorUserId: params.context.userId,
        action: "retail.order_shipping_updated",
        resourceType: "retail_order",
        resourceId: parsed.orderId,
        metadata: {
          orderNumber: updated.orderNumber,
          shippingFeeCents: parsed.shippingFeeCents,
          totalCents: updated.totalCents,
        },
      });

      return updated;
    }

    const { error } = await params.supabase.rpc("set_retail_order_shipping_fee", {
      p_tenant_id: params.context.tenantId,
      p_order_id: parsed.orderId,
      p_shipping_fee_cents: parsed.shippingFeeCents,
      p_actor_user_id: params.context.userId,
      p_actor_name: params.actorName,
    });

    if (error) {
      translatePaymentRpcError(error.message);
    }

    const orderWithItems = await RetailOrderService.getOrderById(
      params.supabase,
      params.context,
      parsed.orderId
    );

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.order_shipping_updated",
      resourceType: "retail_order",
      resourceId: parsed.orderId,
      metadata: {
        orderNumber: orderWithItems.orderNumber,
        shippingFeeCents: parsed.shippingFeeCents,
        totalCents: orderWithItems.totalCents,
      },
    });

    return orderWithItems;
  }

  /**
   * 5. Gerar link público opaco de pagamento para o comprador (/loja/[slug]/pagamento/[shareToken])
   */
  public static async generateOrderPaymentShareLink(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    orderId: string;
  }): Promise<{ shareToken: string; sharePath: string; expiresAt: string }> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui permissão para emitir links de pagamento.");
    }

    const [order, connSummary] = await Promise.all([
      RetailOrderService.getOrderById(params.supabase, params.context, params.orderId),
      RetailPaymentService.getConnectionSummary({
        supabase: params.supabase,
        context: params.context,
      }),
    ]);

    const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(order, connSummary);
    if (!eligibility.eligible) {
      throw new ValidationError(
        eligibility.reason ?? "Este pedido não está elegível para pagamento online."
      );
    }

    const shareToken = generateOpaqueShareToken();
    const tokenHash = hashOpaqueToken(shareToken);
    const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      await XamppRetailPaymentAdapter.saveOrderPaymentShareToken({
        context: params.context,
        orderId: order.id,
        tokenHash,
        expiresAt,
      });

      const sharePath = `/loja/${params.context.slug}/pagamento/${shareToken}`;
      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.context.tenantId,
        actorUserId: params.context.userId,
        action: "retail.payment_share_link_generated",
        resourceType: "retail_order",
        resourceId: order.id,
        metadata: {
          orderNumber: order.orderNumber,
          expiresAt,
        },
      });

      return { shareToken, sharePath, expiresAt };
    }

    const admin = createAdminClient();
    const { data: storeRow } = await admin
      .from("retail_stores")
      .select("slug")
      .eq("id", order.storeId)
      .maybeSingle();

    const storeSlug = storeRow?.slug ?? params.context.slug;

    const { error: updateErr } = await admin
      .from("retail_orders")
      .update({
        payment_share_token_hash: tokenHash,
        payment_share_expires_at: expiresAt,
      })
      .eq("id", order.id)
      .eq("tenant_id", params.context.tenantId);

    if (updateErr) {
      throw new ValidationError(`Falha ao emitir link de pagamento: ${updateErr.message}`);
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_share_link_generated",
      resourceType: "retail_order",
      resourceId: order.id,
      metadata: {
        orderNumber: order.orderNumber,
        expiresAt,
      },
    });

    return {
      shareToken,
      sharePath: `/loja/${storeSlug}/pagamento/${shareToken}`,
      expiresAt,
    };
  }

  /**
   * 6. Consultar visão pública de link opaco de pagamento (escopo mínimo, zero PII sensível)
   */
  public static async getPublicPaymentShareView(params: {
    storeSlug: string;
    shareToken: string;
  }): Promise<PublicOrderPaymentShareView | null> {
    const cleanToken = params.shareToken.trim();
    if (cleanToken.length < 16) {
      return null;
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.getPublicPaymentShareView({
        storeSlug: params.storeSlug,
        shareToken: cleanToken,
      });
    }

    const tokenHash = hashOpaqueToken(cleanToken);
    const admin = createAdminClient();

    const { data: storeRow } = await admin
      .from("retail_stores")
      .select("id, tenant_id, slug, store_name, is_active")
      .eq("slug", params.storeSlug)
      .eq("is_active", true)
      .maybeSingle();

    if (!storeRow) {
      return null;
    }

    const { data: orderRow } = await admin
      .from("retail_orders")
      .select(
        "id, order_number, status, payment_status, delivery_mode, currency, subtotal_cents, shipping_fee_cents, discount_cents, total_cents, paid_amount_cents, refunded_amount_cents, customer_name, payment_share_expires_at"
      )
      .eq("store_id", storeRow.id)
      .eq("tenant_id", storeRow.tenant_id)
      .eq("payment_share_token_hash", tokenHash)
      .maybeSingle();

    if (!orderRow || !orderRow.payment_share_expires_at) {
      return null;
    }

    if (new Date(orderRow.payment_share_expires_at).getTime() <= Date.now()) {
      return null;
    }

    const [{ data: itemRows }, connRow, { data: paymentRow }] = await Promise.all([
      admin
        .from("retail_order_items")
        .select(
          "product_name_snapshot, variant_name_snapshot, quantity, unit_price_cents, line_total_cents"
        )
        .eq("order_id", orderRow.id)
        .eq("tenant_id", storeRow.tenant_id),
      loadPrimaryHostedConnectionForPublicView(admin, storeRow.tenant_id, storeRow.id),
      admin
        .from("retail_payments")
        .select("id, status, checkout_url")
        .eq("order_id", orderRow.id)
        .eq("tenant_id", storeRow.tenant_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(
      {
        status: orderRow.status as RetailOrder["status"],
        paymentStatus: orderRow.payment_status as RetailPaymentStatus,
        deliveryMode: orderRow.delivery_mode as RetailOrder["deliveryMode"],
        subtotalCents: orderRow.subtotal_cents,
        shippingFeeCents: orderRow.shipping_fee_cents,
        discountCents: orderRow.discount_cents,
        totalCents: orderRow.total_cents,
        currency: orderRow.currency,
      },
      connRow
        ? {
          status: connRow.status as RetailPaymentConnectionStatus,
          environment: connRow.environment as RetailPaymentEnvironment,
          sellerAccountId: connRow.seller_account_id,
        }
        : null
    );

    return {
      orderId: orderRow.id,
      orderNumber: orderRow.order_number,
      operationalStatus: orderRow.status as RetailOrder["status"],
      paymentStatus: orderRow.payment_status as RetailPaymentStatus,
      currency: orderRow.currency,
      subtotalCents: orderRow.subtotal_cents,
      shippingFeeCents: orderRow.shipping_fee_cents,
      discountCents: orderRow.discount_cents,
      totalCents: orderRow.total_cents,
      paidAmountCents: orderRow.paid_amount_cents,
      refundedAmountCents: orderRow.refunded_amount_cents,
      customerFirstName: PaymentInvariants.minimizeCustomerName(orderRow.customer_name),
      deliveryMode: orderRow.delivery_mode as RetailOrder["deliveryMode"],
      storeName: storeRow.store_name,
      storeSlug: storeRow.slug ?? params.storeSlug,
      receiverAccountLabel: connRow?.seller_account_label ?? storeRow.store_name,
      provider:
        connRow?.status === "connected"
          ? (connRow.provider as RetailPaymentProviderName)
          : null,
      canInitiatePayment: eligibility.eligible,
      blockedReason: eligibility.reason,
      activeCheckoutUrl:
        paymentRow && paymentRow.status === "pending" ? paymentRow.checkout_url : null,
      activePaymentId: paymentRow ? paymentRow.id : null,
      shareExpiresAt: orderRow.payment_share_expires_at,
      items: (itemRows ?? []).map((item) => ({
        productName: item.product_name_snapshot,
        variantName: item.variant_name_snapshot,
        quantity: item.quantity,
        unitPriceCents: item.unit_price_cents,
        lineTotalCents: item.line_total_cents,
      })),
    };
  }

  /**
   * 7. Enriquecer página pública de acompanhamento do pedido com informações de elegibilidade financeira
   */
  public static async enrichPublicOrderTrackingWithPayment(
    tracking: PublicOrderTrackingView
  ): Promise<PublicOrderTrackingView> {
    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      const storeRows = await xamppQuery<
        Array<RowDataPacket & { id: string; tenant_id: string; store_name: string }>
      >(
        `SELECT id, tenant_id, store_name FROM retail_stores WHERE slug = ? LIMIT 1`,
        [tracking.storeSlug]
      );
      const store = storeRows[0];
      if (!store) return tracking;

      const connRows = await xamppQuery<
        Array<
          RowDataPacket & {
            status: RetailPaymentConnectionStatus;
            environment: RetailPaymentEnvironment;
            seller_account_id: string | null;
            seller_account_label: string | null;
          }
        >
      >(
        `SELECT status, environment, seller_account_id, seller_account_label FROM retail_payment_connections WHERE tenant_id = ? LIMIT 1`,
        [store.tenant_id]
      );
      const conn = connRows[0];

      const payRows = await xamppQuery<
        Array<RowDataPacket & { status: string; checkout_url: string | null }>
      >(
        `SELECT p.status, p.checkout_url
           FROM retail_payments p
           INNER JOIN retail_orders o ON o.id = p.order_id
          WHERE o.store_id = ? AND o.order_number = ?
          ORDER BY p.created_at DESC LIMIT 1`,
        [store.id, tracking.orderNumber]
      );
      const pay = payRows[0];

      const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(
        {
          status: tracking.status,
          paymentStatus: tracking.paymentStatus,
          deliveryMode: tracking.deliveryMode,
          subtotalCents: tracking.subtotalCents,
          shippingFeeCents: tracking.shippingFeeCents,
          discountCents: tracking.discountCents,
          totalCents: tracking.totalCents,
          currency: tracking.currency,
        },
        conn
          ? {
            status: conn.status,
            environment: conn.environment,
            sellerAccountId: conn.seller_account_id,
          }
          : null
      );

      return {
        ...tracking,
        canStartOnlinePayment: eligibility.eligible,
        paymentBlockedReason: eligibility.reason,
        receiverAccountLabel: conn?.seller_account_label ?? store.store_name,
        activeCheckoutUrl: pay && pay.status === "pending" ? pay.checkout_url : null,
      };
    }

    const admin = createAdminClient();
    const { data: storeRow } = await admin
      .from("retail_stores")
      .select("id, tenant_id, store_name")
      .eq("slug", tracking.storeSlug)
      .maybeSingle();

    if (!storeRow) {
      return tracking;
    }

    const [connRow, { data: orderRow }] = await Promise.all([
      loadPrimaryHostedConnectionForPublicView(admin, storeRow.tenant_id, storeRow.id),
      admin
        .from("retail_orders")
        .select("id")
        .eq("store_id", storeRow.id)
        .eq("order_number", tracking.orderNumber)
        .maybeSingle(),
    ]);

    let activeCheckoutUrl: string | null = null;
    if (orderRow) {
      const { data: paymentRow } = await admin
        .from("retail_payments")
        .select("status, checkout_url")
        .eq("order_id", orderRow.id)
        .eq("tenant_id", storeRow.tenant_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (paymentRow && paymentRow.status === "pending" && paymentRow.checkout_url) {
        activeCheckoutUrl = paymentRow.checkout_url;
      }
    }

    const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(
      {
        status: tracking.status,
        paymentStatus: tracking.paymentStatus,
        deliveryMode: tracking.deliveryMode,
        subtotalCents: tracking.subtotalCents,
        shippingFeeCents: tracking.shippingFeeCents,
        discountCents: tracking.discountCents,
        totalCents: tracking.totalCents,
        currency: tracking.currency,
      },
      connRow
        ? {
          status: connRow.status as RetailPaymentConnectionStatus,
          environment: connRow.environment as RetailPaymentEnvironment,
          sellerAccountId: connRow.seller_account_id,
        }
        : null
    );

    return {
      ...tracking,
      canStartOnlinePayment: eligibility.eligible,
      paymentBlockedReason: eligibility.reason,
      receiverAccountLabel: connRow?.seller_account_label ?? storeRow.store_name,
      activeCheckoutUrl,
    };
  }

  /**
   * 8. Iniciar sessão de pagamento via link público opaco (/loja/[slug]/pagamento/[shareToken])
   */
  public static async initiatePaymentSessionByShareToken(params: {
    storeSlug: string;
    shareToken: string;
    idempotencyKey: string;
    appBaseUrl: string;
  }): Promise<{ paymentId: string; checkoutUrl: string; expiresAt: string }> {
    const cleanToken = params.shareToken.trim();
    if (cleanToken.length < 16) {
      throw new NotFoundError("Link de pagamento inválido ou expirado.");
    }
    const tokenHash = hashOpaqueToken(cleanToken);
    const returnUrl = `${params.appBaseUrl.replace(/\/$/, "")}/loja/${params.storeSlug}/pagamento/${cleanToken}`;

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      const rows = await xamppQuery<Array<RowDataPacket & { id: string; tenant_id: string }>>(
        `SELECT o.id, o.tenant_id
           FROM retail_orders o
           INNER JOIN retail_stores s ON s.id = o.store_id
          WHERE s.slug = ? AND o.payment_share_token_hash = ?
          LIMIT 1`,
        [params.storeSlug, tokenHash]
      );
      const found = rows[0];
      if (!found) {
        throw new NotFoundError("Link de pagamento inválido ou expirado.");
      }

      return RetailPaymentService.createCheckoutSessionInternal({
        tenantId: found.tenant_id,
        orderId: found.id,
        idempotencyKey: params.idempotencyKey,
        returnUrl,
        appBaseUrl: params.appBaseUrl,
        actorUserId: null,
      });
    }

    const admin = createAdminClient();
    const { data: storeRow } = await admin
      .from("retail_stores")
      .select("id, tenant_id")
      .eq("slug", params.storeSlug)
      .eq("is_active", true)
      .maybeSingle();

    if (!storeRow) {
      throw new NotFoundError("Loja não localizada.");
    }

    const { data: orderRow } = await admin
      .from("retail_orders")
      .select("id, payment_share_expires_at")
      .eq("store_id", storeRow.id)
      .eq("tenant_id", storeRow.tenant_id)
      .eq("payment_share_token_hash", tokenHash)
      .maybeSingle();

    if (
      !orderRow ||
      !orderRow.payment_share_expires_at ||
      new Date(orderRow.payment_share_expires_at).getTime() <= Date.now()
    ) {
      throw new NotFoundError("Link de pagamento inválido ou expirado.");
    }

    return RetailPaymentService.createCheckoutSessionInternal({
      tenantId: storeRow.tenant_id,
      orderId: orderRow.id,
      idempotencyKey: params.idempotencyKey,
      returnUrl,
      appBaseUrl: params.appBaseUrl,
      actorUserId: null,
    });
  }

  /**
   * 9. Iniciar sessão de pagamento via comprovante público (/loja/[slug]/pedido/[orderNumber])
   */
  public static async initiatePaymentSessionByReceiptToken(params: {
    storeSlug: string;
    orderNumber: string;
    publicToken: string;
    idempotencyKey: string;
    appBaseUrl: string;
  }): Promise<{ paymentId: string; checkoutUrl: string; expiresAt: string }> {
    const cleanToken = params.publicToken.trim();
    if (cleanToken.length < 16) {
      throw new UnauthorizedError("Token de comprovante inválido.");
    }
    const tokenHash = hashOpaqueToken(cleanToken);
    const returnUrl = `${params.appBaseUrl.replace(/\/$/, "")}/loja/${params.storeSlug}/pedido/${encodeURIComponent(params.orderNumber)}`;

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      const rows = await xamppQuery<Array<RowDataPacket & { id: string; tenant_id: string }>>(
        `SELECT o.id, o.tenant_id
           FROM retail_orders o
           INNER JOIN retail_stores s ON s.id = o.store_id
          WHERE s.slug = ? AND o.order_number = ? AND o.public_token_hash = ?
          LIMIT 1`,
        [params.storeSlug, params.orderNumber.toUpperCase(), tokenHash]
      );
      const found = rows[0];
      if (!found) {
        throw new NotFoundError("Pedido não localizado ou token inválido.");
      }

      return RetailPaymentService.createCheckoutSessionInternal({
        tenantId: found.tenant_id,
        orderId: found.id,
        idempotencyKey: params.idempotencyKey,
        returnUrl,
        appBaseUrl: params.appBaseUrl,
        actorUserId: null,
      });
    }

    const admin = createAdminClient();
    const { data: storeRow } = await admin
      .from("retail_stores")
      .select("id, tenant_id")
      .eq("slug", params.storeSlug)
      .eq("is_active", true)
      .maybeSingle();

    if (!storeRow) {
      throw new NotFoundError("Loja não localizada.");
    }

    const { data: orderRow } = await admin
      .from("retail_orders")
      .select("id")
      .eq("store_id", storeRow.id)
      .eq("tenant_id", storeRow.tenant_id)
      .eq("order_number", params.orderNumber.trim().toUpperCase())
      .eq("public_token_hash", tokenHash)
      .maybeSingle();

    if (!orderRow) {
      throw new NotFoundError("Pedido não localizado ou token inválido.");
    }

    return RetailPaymentService.createCheckoutSessionInternal({
      tenantId: storeRow.tenant_id,
      orderId: orderRow.id,
      idempotencyKey: params.idempotencyKey,
      returnUrl,
      appBaseUrl: params.appBaseUrl,
      actorUserId: null,
    });
  }

  /**
   * 10. Iniciar sessão de pagamento pelo lojista no painel administrativo
   */
  public static async initiatePaymentSessionAsMerchant(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    rawInput: InitiatePaymentSessionInput;
    appBaseUrl: string;
  }): Promise<{ paymentId: string; checkoutUrl: string; expiresAt: string }> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui permissão para iniciar sessões de pagamento.");
    }

    const parsed = initiatePaymentSessionSchema.parse(params.rawInput);
    const returnUrl = `${params.appBaseUrl.replace(/\/$/, "")}/dashboard/retail/pedidos/${parsed.orderId}`;

    return RetailPaymentService.createCheckoutSessionInternal({
      tenantId: params.context.tenantId,
      orderId: parsed.orderId,
      idempotencyKey: parsed.idempotencyKey,
      returnUrl,
      appBaseUrl: params.appBaseUrl,
      actorUserId: params.context.userId,
    });
  }

  /**
   * Método interno unificado para criar sessão de checkout vinculada à conta do lojista
   */
  private static async createCheckoutSessionInternal(params: {
    tenantId: string;
    orderId: string;
    idempotencyKey: string;
    returnUrl: string;
    appBaseUrl: string;
    actorUserId: string | null;
  }): Promise<{ paymentId: string; checkoutUrl: string; expiresAt: string }> {
    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      const orderRows = await xamppQuery<
        Array<
          RowDataPacket & {
            id: string;
            store_id: string;
            order_number: string;
            status: RetailOrder["status"];
            payment_status: RetailPaymentStatus;
            delivery_mode: RetailOrder["deliveryMode"];
            currency: string;
            subtotal_cents: number;
            shipping_fee_cents: number | null;
            discount_cents: number;
            total_cents: number;
            customer_name: string;
            customer_email: string | null;
            store_slug: string;
            store_name: string;
          }
        >
      >(
        `SELECT o.*, s.slug AS store_slug, s.store_name
           FROM retail_orders o
           INNER JOIN retail_stores s ON s.id = o.store_id
          WHERE o.id = ? AND o.tenant_id = ? LIMIT 1`,
        [params.orderId, params.tenantId]
      );
      const orderRow = orderRows[0];
      if (!orderRow) {
        throw new NotFoundError("Pedido comercial não localizado.");
      }

      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const secrets = await XamppRetailPaymentAdapter.getDecryptedConnectionSecrets(
        params.tenantId
      );

      const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(
        {
          status: orderRow.status,
          paymentStatus: orderRow.payment_status,
          deliveryMode: orderRow.delivery_mode,
          subtotalCents: Number(orderRow.subtotal_cents),
          shippingFeeCents:
            orderRow.shipping_fee_cents !== null ? Number(orderRow.shipping_fee_cents) : null,
          discountCents: Number(orderRow.discount_cents || 0),
          totalCents: Number(orderRow.total_cents),
          currency: orderRow.currency,
        },
        secrets.connection
      );

      if (!eligibility.eligible) {
        throw new ValidationError(
          eligibility.reason ?? "Pedido não elegível para pagamento."
        );
      }

      const externalReference = PaymentInvariants.buildCanonicalExternalReference({
        tenantId: params.tenantId,
        orderId: orderRow.id,
        orderNumber: orderRow.order_number,
      });

      const expiresAtIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const session = await getProviderImplementation("xampp_sandbox", "sandbox").createPaymentSession({
        tenantId: params.tenantId,
        storeId: orderRow.store_id,
        storeSlug: orderRow.store_slug,
        storeName: orderRow.store_name,
        orderId: orderRow.id,
        orderNumber: orderRow.order_number,
        externalReference,
        sellerAccountId: secrets.connection.sellerAccountId ?? "MP-SELLER-SANDBOX",
        sellerAccessToken: secrets.accessToken,
        currency: orderRow.currency,
        amountCents: Number(orderRow.total_cents),
        shippingFeeCents: Number(orderRow.shipping_fee_cents || 0),
        items: [
          {
            id: orderRow.id,
            title: `Pedido ${orderRow.order_number}`,
            quantity: 1,
            unitPriceCents: Number(orderRow.subtotal_cents),
            currency: orderRow.currency,
          },
        ],
        payerName: PaymentInvariants.minimizeCustomerName(orderRow.customer_name),
        payerEmail: orderRow.customer_email,
        returnUrl: params.returnUrl,
        webhookUrl: `${params.appBaseUrl.replace(/\/$/, "")}/api/webhooks/retail/payments/xampp_sandbox?tenant_id=${params.tenantId}&order_id=${orderRow.id}`,
        expiresAt: expiresAtIso,
        idempotencyKey: params.idempotencyKey,
      });

      const txRes = await XamppRetailPaymentAdapter.createPaymentSessionTx({
        tenantId: params.tenantId,
        orderId: orderRow.id,
        provider: "xampp_sandbox",
        sellerAccountId: secrets.connection.sellerAccountId ?? "MP-SELLER-SANDBOX",
        externalPreferenceId: session.externalPreferenceId,
        externalReference: session.externalReference,
        checkoutUrl: session.checkoutUrl,
        idempotencyKey: params.idempotencyKey,
        expiresAt: session.expiresAt,
        payerEmailMasked: PaymentInvariants.maskEmail(orderRow.customer_email),
        metadata: session.rawMetadata,
      });

      return {
        paymentId: txRes.payment.id,
        checkoutUrl: txRes.payment.checkoutUrl ?? session.checkoutUrl,
        expiresAt: session.expiresAt,
      };
    }

    const admin = createAdminClient();
    const { data: orderRow, error: orderErr } = await admin
      .from("retail_orders")
      .select(
        "id, store_id, order_number, status, payment_status, delivery_mode, currency, subtotal_cents, shipping_fee_cents, discount_cents, total_cents, customer_name, customer_email"
      )
      .eq("id", params.orderId)
      .eq("tenant_id", params.tenantId)
      .maybeSingle();

    if (orderErr || !orderRow) {
      throw new NotFoundError("Pedido comercial não localizado.");
    }

    const decryptedConn = await RetailPaymentService.loadDecryptedConnectionForNewCharge(
      admin,
      {
        tenantId: params.tenantId,
        storeId: orderRow.store_id,
        method: "hosted_checkout",
      }
    );

    const eligibility = PaymentInvariants.evaluateOrderPaymentEligibility(
      {
        status: orderRow.status as RetailOrder["status"],
        paymentStatus: orderRow.payment_status as RetailPaymentStatus,
        deliveryMode: orderRow.delivery_mode as RetailOrder["deliveryMode"],
        subtotalCents: orderRow.subtotal_cents,
        shippingFeeCents: orderRow.shipping_fee_cents,
        discountCents: orderRow.discount_cents,
        totalCents: orderRow.total_cents,
        currency: orderRow.currency,
      },
      {
        status: decryptedConn.status,
        environment: decryptedConn.environment,
        sellerAccountId: decryptedConn.sellerAccountId,
      }
    );

    if (!eligibility.eligible) {
      throw new ValidationError(
        eligibility.reason ?? "Pedido não elegível para pagamento."
      );
    }

    const [{ data: storeRow }, { data: itemRows }] = await Promise.all([
      admin
        .from("retail_stores")
        .select("slug, store_name")
        .eq("id", orderRow.store_id)
        .maybeSingle(),
      admin
        .from("retail_order_items")
        .select("id, product_name_snapshot, variant_name_snapshot, quantity, unit_price_cents")
        .eq("order_id", orderRow.id)
        .eq("tenant_id", params.tenantId),
    ]);

    const storeSlug = storeRow?.slug ?? "loja";
    const storeName = storeRow?.store_name ?? "Loja Retail";
    const externalReference = PaymentInvariants.buildCanonicalExternalReference({
      tenantId: params.tenantId,
      orderId: orderRow.id,
      orderNumber: orderRow.order_number,
    });

    const expiresAtIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const provider = getProviderImplementation(
      decryptedConn.provider,
      decryptedConn.environment
    );

    const items =
      (itemRows ?? []).length > 0
        ? (itemRows ?? []).map((item) => ({
          id: item.id,
          title: item.variant_name_snapshot
            ? `${item.product_name_snapshot} (${item.variant_name_snapshot})`
            : item.product_name_snapshot,
          quantity: item.quantity,
          unitPriceCents: item.unit_price_cents,
          currency: orderRow.currency,
        }))
        : [
          {
            id: orderRow.id,
            title: `Pedido ${orderRow.order_number}`,
            quantity: 1,
            unitPriceCents: orderRow.subtotal_cents,
            currency: orderRow.currency,
          },
        ];

    const webhookUrl = decryptedConn.publicId
      ? `${params.appBaseUrl.replace(/\/$/, "")}/api/webhooks/retail/payments/${decryptedConn.provider}/${decryptedConn.publicId}`
      : `${params.appBaseUrl.replace(/\/$/, "")}/api/webhooks/retail/payments/${decryptedConn.provider}?tenant_id=${params.tenantId}&order_id=${orderRow.id}&connection_id=${decryptedConn.id}`;

    const session = await provider.createPaymentSession({
      tenantId: params.tenantId,
      storeId: orderRow.store_id,
      storeSlug,
      storeName,
      orderId: orderRow.id,
      orderNumber: orderRow.order_number,
      externalReference,
      sellerAccountId: decryptedConn.sellerAccountId,
      sellerAccessToken: decryptedConn.accessToken,
      currency: orderRow.currency,
      amountCents: orderRow.total_cents,
      shippingFeeCents: orderRow.shipping_fee_cents ?? 0,
      items,
      payerName: PaymentInvariants.minimizeCustomerName(orderRow.customer_name),
      payerEmail: orderRow.customer_email,
      returnUrl: params.returnUrl,
      webhookUrl,
      expiresAt: expiresAtIso,
      idempotencyKey: params.idempotencyKey,
    });

    const { data: rpcData, error: rpcErr } = await admin.rpc(
      "create_retail_payment_session_tx",
      {
        p_tenant_id: params.tenantId,
        p_order_id: orderRow.id,
        p_provider: decryptedConn.provider,
        p_seller_account_id: decryptedConn.sellerAccountId,
        p_external_preference_id: session.externalPreferenceId,
        p_external_reference: session.externalReference,
        p_checkout_url: session.checkoutUrl,
        p_idempotency_key: params.idempotencyKey,
        p_expires_at: session.expiresAt,
        p_payer_email_masked: PaymentInvariants.maskEmail(orderRow.customer_email) ?? undefined,
        p_metadata: session.rawMetadata as Json,
      }
    );

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    const resObj = (rpcData ?? {}) as {
      deduplicated?: boolean;
      payment?: { id?: string; checkout_url?: string };
    };
    const paymentId = resObj.payment?.id;
    const checkoutUrl = resObj.payment?.checkout_url ?? session.checkoutUrl;

    if (!paymentId) {
      throw new ValidationError("Falha ao registrar sessão de pagamento.");
    }

    await AuditService.recordEvent({
      supabase: admin,
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      action: "retail.payment_session_created",
      resourceType: "retail_payment",
      resourceId: paymentId,
      metadata: {
        orderId: orderRow.id,
        orderNumber: orderRow.order_number,
        amountCents: orderRow.total_cents,
        provider: decryptedConn.provider,
        environment: "sandbox",
      },
    });

    return {
      paymentId,
      checkoutUrl,
      expiresAt: session.expiresAt,
    };
  }

  /**
   * 11. Processar webhook autenticado do provedor (legado + rota escopada por connectionPublicId + mp-connect)
   */
  public static async processWebhookNotification(params: {
    providerName: RetailPaymentProviderName;
    scopedConnectionPublicId?: string;
    headers: Record<string, string | undefined>;
    query: Record<string, string | undefined>;
    rawBody: string;
  }): Promise<{
    paymentId: string;
    orderId: string;
    paymentStatus: RetailPaymentStatus;
    processingResult: string;
  }> {
    let parsedBody: Record<string, unknown> = {};
    try {
      parsedBody = params.rawBody
        ? (JSON.parse(params.rawBody) as Record<string, unknown>)
        : {};
    } catch {
      throw new ValidationError("Payload JSON de webhook malformado.");
    }

    if (parsedBody.live_mode === true) {
      throw new ForbiddenError(
        "FAIL-CLOSED: Notificações de produção (live_mode=true) são proibidas em ambiente Sandbox."
      );
    }

    const eventTypeRaw =
      typeof parsedBody.type === "string" ? parsedBody.type.trim().toLowerCase() : "payment";
    const dataObj = parsedBody.data as { id?: string | number } | undefined;
    const queryDataId = params.query["data.id"]?.trim() || "";
    const bodyDataId = dataObj?.id !== undefined ? String(dataObj.id).trim() : "";

    if (queryDataId && bodyDataId && queryDataId !== bodyDataId) {
      throw new ValidationError(
        "WEBHOOK_ID_MISMATCH: Identificador data.id da query diverge do corpo da notificação."
      );
    }

    const externalPaymentId = queryDataId || params.query["id"]?.trim() || bodyDataId;

    if (!externalPaymentId) {
      throw new ValidationError("Identificador externo ausente na notificação.");
    }

    const hintTenantId =
      params.query["tenant_id"] ||
      (typeof parsedBody.tenant_id === "string" ? parsedBody.tenant_id : undefined);
    const hintOrderId =
      params.query["order_id"] ||
      (typeof parsedBody.order_id === "string" ? parsedBody.order_id : undefined);
    const hintConnectionId =
      params.query["connection_id"] ||
      (typeof parsedBody.connection_id === "string" ? parsedBody.connection_id : undefined);

    const provider = getProviderImplementation(params.providerName, "sandbox");

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      interface TargetPaymentLookup extends RowDataPacket {
        id: string;
        tenant_id: string;
        order_id: string;
        external_reference: string;
      }
      let targetPayment: TargetPaymentLookup | null = null;

      if (hintTenantId && hintOrderId) {
        const rows = await xamppQuery<TargetPaymentLookup[]>(
          `SELECT id, tenant_id, order_id, external_reference
             FROM retail_payments
            WHERE tenant_id = ? AND order_id = ?
            ORDER BY created_at DESC LIMIT 1`,
          [hintTenantId, hintOrderId]
        );
        targetPayment = rows[0] ?? null;
      }

      if (!targetPayment) {
        const rows = await xamppQuery<TargetPaymentLookup[]>(
          `SELECT id, tenant_id, order_id, external_reference
             FROM retail_payments
            WHERE external_payment_id = ?
            ORDER BY created_at DESC LIMIT 1`,
          [externalPaymentId]
        );
        targetPayment = rows[0] ?? null;
      }

      if (!targetPayment) {
        throw new NotFoundError("Transação correspondente ao webhook não localizada.");
      }

      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const secrets = await XamppRetailPaymentAdapter.getDecryptedConnectionSecrets(
        targetPayment.tenant_id
      );

      let validatedEvent;
      try {
        validatedEvent = provider.validateWebhookNotification({
          headers: params.headers,
          query: params.query,
          rawBody: params.rawBody,
          webhookSecret: secrets.webhookSecret,
        });
      } catch (err) {
        throw new UnauthorizedError(
          err instanceof Error ? err.message : "Assinatura de webhook inválida."
        );
      }

      const authoritativeTx = await provider.getTransaction({
        externalPaymentId: validatedEvent.externalPaymentId,
        sellerAccessToken: secrets.accessToken,
        expectedSellerAccountId: secrets.connection.sellerAccountId ?? "",
      });

      const txRes = await XamppRetailPaymentAdapter.reconcilePaymentTx({
        tenantId: targetPayment.tenant_id,
        paymentId: targetPayment.id,
        provider: params.providerName,
        externalEventId: validatedEvent.externalEventId,
        eventType: validatedEvent.eventType,
        signatureVerified: true,
        externalPaymentId: authoritativeTx.externalPaymentId,
        externalReference: authoritativeTx.externalReference,
        sellerAccountId: authoritativeTx.sellerAccountId,
        authoritativeStatus: authoritativeTx.status,
        authoritativeAmountCents: authoritativeTx.amountCents,
        authoritativeCurrency: authoritativeTx.currency,
        paymentMethod: authoritativeTx.paymentMethod,
        paymentMethodLabel: authoritativeTx.paymentMethodLabel,
        failureCode: authoritativeTx.failureCode,
        failureReason: authoritativeTx.failureReason,
        payloadSummary: authoritativeTx.rawSummary,
      });

      return {
        paymentId: txRes.payment.id,
        orderId: txRes.payment.orderId,
        paymentStatus: txRes.payment.status,
        processingResult: txRes.outcome,
      };
    }

    const admin = createAdminClient();

    if (eventTypeRaw === "mp-connect") {
      return RetailPaymentService.handleMpConnectWebhookEvent({
        admin,
        provider,
        providerName: params.providerName,
        scopedConnectionPublicId: params.scopedConnectionPublicId,
        headers: params.headers,
        query: params.query,
        rawBody: params.rawBody,
      });
    }

    if (params.scopedConnectionPublicId) {
      return RetailPaymentService.processScopedConnectionPaymentWebhook({
        admin,
        providerName: params.providerName,
        scopedConnectionPublicId: params.scopedConnectionPublicId,
        externalPaymentId,
        hintTenantId,
        hintOrderId,
        hintConnectionId,
        headers: params.headers,
        query: params.query,
        rawBody: params.rawBody,
      });
    }

    const targetPayment = await RetailPaymentService.locateTargetPaymentForWebhook(admin, {
      providerName: params.providerName,
      externalPaymentId,
      hintTenantId,
      hintOrderId,
      hintConnectionId,
    });

    if (targetPayment.provider !== params.providerName) {
      throw new ForbiddenError(
        "HISTORICAL_CONNECTION_MISMATCH: O provedor da rota de webhook diverge do provedor original registrado na transação."
      );
    }

    let decryptedConn: InternalDecryptedConnection;
    try {
      decryptedConn = await RetailPaymentService.loadDecryptedConnectionById(
        admin,
        {
          paymentId: targetPayment.id,
          tenantId: targetPayment.tenant_id,
          storeId: targetPayment.store_id,
          connectionId: targetPayment.connection_id,
          provider: targetPayment.provider,
          environment: targetPayment.environment,
          sellerAccountId: targetPayment.seller_account_id,
        },
        { requireAccessToken: true, requireWebhookSecret: true }
      );
    } catch (err) {
      await AuditService.recordEvent({
        supabase: admin,
        tenantId: targetPayment.tenant_id,
        actorUserId: null,
        action: "retail.payment_historical_binding_blocked",
        resourceType: "retail_payment",
        resourceId: targetPayment.id,
        metadata: {
          operation: "webhook",
          provider: params.providerName,
          connectionId: targetPayment.connection_id,
        },
      });
      throw err;
    }

    const boundProvider = getProviderImplementation(
      decryptedConn.provider,
      decryptedConn.environment
    );

    let validatedEvent;
    try {
      validatedEvent = boundProvider.validateWebhookNotification({
        headers: params.headers,
        query: params.query,
        rawBody: params.rawBody,
        webhookSecret: decryptedConn.webhookSecret,
      });
    } catch (err) {
      throw new UnauthorizedError(
        err instanceof Error ? err.message : "Assinatura de webhook inválida."
      );
    }

    if (
      validatedEvent.sellerUserId &&
      validatedEvent.sellerUserId !== decryptedConn.sellerAccountId
    ) {
      throw new ForbiddenError(
        "WEBHOOK_SCOPE_MISMATCH: Identificador de vendedor da notificação diverge da conta vinculada à transação."
      );
    }

    return RetailPaymentService.completeValidatedPaymentWebhook({
      admin,
      boundProvider,
      decryptedConn,
      targetPayment,
      validatedEvent,
      routeScope: "legacy_provider",
    });
  }

  private static async handleMpConnectWebhookEvent(params: {
    admin: AppSupabaseClient;
    provider: RetailPaymentProvider;
    providerName: RetailPaymentProviderName;
    scopedConnectionPublicId?: string;
    headers: Record<string, string | undefined>;
    query: Record<string, string | undefined>;
    rawBody: string;
  }): Promise<{
    paymentId: string;
    orderId: string;
    paymentStatus: RetailPaymentStatus;
    processingResult: string;
  }> {
    if (params.providerName !== "mercado_pago") {
      throw new ValidationError("UNSUPPORTED_PROVIDER: Eventos mp-connect são exclusivos de mercado_pago.");
    }

    const appWebhookSecret = resolveMercadoPagoAppWebhookSecret();
    if (!appWebhookSecret) {
      throw new UnauthorizedError(
        "MERCADO_PAGO_OAUTH_WEBHOOK_SECRET não configurado para autenticar eventos mp-connect."
      );
    }

    let validatedEvent;
    try {
      validatedEvent = params.provider.validateWebhookNotification({
        headers: params.headers,
        query: params.query,
        rawBody: params.rawBody,
        webhookSecret: appWebhookSecret,
      });
    } catch (err) {
      throw new UnauthorizedError(
        err instanceof Error ? err.message : "Assinatura HMAC de evento mp-connect inválida."
      );
    }

    const targetSellerId = validatedEvent.sellerUserId || validatedEvent.externalPaymentId;

    let matchingConnections: Array<{
      id: string;
      tenant_id: string;
      store_id: string;
      seller_account_id: string | null;
      status: string;
      archived_at: string | null;
    }> = [];

    if (params.scopedConnectionPublicId) {
      const { data: scopedRow } = await params.admin
        .from("retail_payment_connections")
        .select("id, tenant_id, store_id, seller_account_id, status, archived_at")
        .eq("public_id", params.scopedConnectionPublicId)
        .eq("provider", "mercado_pago")
        .eq("connection_mode", "oauth")
        .maybeSingle();

      if (!scopedRow) {
        throw new NotFoundError("Conexão OAuth escopada não localizada para evento mp-connect.");
      }
      if (
        scopedRow.seller_account_id &&
        targetSellerId &&
        scopedRow.seller_account_id !== targetSellerId
      ) {
        throw new ForbiddenError(
          "WEBHOOK_SCOPE_MISMATCH: Conta vendedora do evento mp-connect diverge da conexão escopada."
        );
      }
      matchingConnections = [scopedRow];
    } else {
      const { data: rows } = await params.admin
        .from("retail_payment_connections")
        .select("id, tenant_id, store_id, seller_account_id, status, archived_at")
        .eq("provider", "mercado_pago")
        .eq("environment", "sandbox")
        .eq("connection_mode", "oauth")
        .eq("seller_account_id", targetSellerId)
        .is("archived_at", null);

      matchingConnections = rows ?? [];
      if (matchingConnections.length > 1) {
        throw new ConflictError(
          "AMBIGUOUS_WEBHOOK_CONNECTION: Múltiplas conexões OAuth ativas possuem o mesmo seller_account_id; utilize o identificador público escopado da conexão."
        );
      }
    }

    const targetConn = matchingConnections[0];
    if (!targetConn) {
      throw new NotFoundError("Nenhuma conexão OAuth correspondente localizada para mp-connect.");
    }

    const { data: existingDup } = await params.admin
      .from("retail_payment_events")
      .select("id")
      .eq("provider", "mercado_pago")
      .eq("external_event_id", validatedEvent.externalEventId)
      .maybeSingle();

    if (existingDup) {
      return {
        paymentId: targetConn.id,
        orderId: targetConn.store_id,
        paymentStatus: "cancelled",
        processingResult: "ignored_duplicate",
      };
    }

    const isDeauth = validatedEvent.action === "application.deauthorized";

    if (isDeauth) {
      const { error: revErr } = await params.admin.rpc(
        "mark_retail_payment_connection_revoked_tx",
        {
          p_tenant_id: targetConn.tenant_id,
          p_connection_id: targetConn.id,
          p_source: "provider_webhook",
          p_error_code: "OAUTH_DEAUTHORIZED",
        }
      );
      if (revErr) {
        translatePaymentRpcError(revErr.message);
      }
    }

    await params.admin.from("retail_payment_events").insert({
      tenant_id: targetConn.tenant_id,
      store_id: targetConn.store_id,
      connection_id: targetConn.id,
      webhook_route_scope: params.scopedConnectionPublicId
        ? "scoped_connection"
        : "app_oauth_event",
      provider: "mercado_pago",
      external_event_id: validatedEvent.externalEventId,
      event_type: validatedEvent.eventType,
      signature_verified: true,
      processing_status: "processed",
      payload_summary: {
        action: validatedEvent.action,
        sellerAccountId: targetSellerId,
        connectionId: targetConn.id,
      },
    });

    await AuditService.recordEvent({
      supabase: params.admin,
      tenantId: targetConn.tenant_id,
      actorUserId: null,
      action: isDeauth
        ? "retail.payment_oauth_deauthorized_webhook"
        : "retail.payment_oauth_authorized_webhook",
      resourceType: "retail_payment_connection",
      resourceId: targetConn.id,
      metadata: {
        provider: "mercado_pago",
        action: validatedEvent.action,
        sellerAccountId: targetSellerId,
      },
    });

    return {
      paymentId: targetConn.id,
      orderId: targetConn.store_id,
      paymentStatus: isDeauth ? "cancelled" : "not_started",
      processingResult: isDeauth
        ? "connection_deauthorized"
        : "connection_authorized_noted",
    };
  }

  private static async processScopedConnectionPaymentWebhook(params: {
    admin: AppSupabaseClient;
    providerName: RetailPaymentProviderName;
    scopedConnectionPublicId: string;
    externalPaymentId: string;
    hintTenantId?: string;
    hintOrderId?: string;
    hintConnectionId?: string;
    headers: Record<string, string | undefined>;
    query: Record<string, string | undefined>;
    rawBody: string;
  }): Promise<{
    paymentId: string;
    orderId: string;
    paymentStatus: RetailPaymentStatus;
    processingResult: string;
  }> {
    const { data: connRow, error: connErr } = await params.admin
      .from("retail_payment_connections")
      .select(
        "id, public_id, tenant_id, store_id, provider, environment, status, connection_mode, authorization_state, seller_account_id, seller_account_label, access_token_encrypted, webhook_secret_encrypted, token_expires_at"
      )
      .eq("public_id", params.scopedConnectionPublicId)
      .eq("provider", params.providerName)
      .maybeSingle();

    if (connErr) {
      if (isMissingRelationOrFunctionError(connErr)) {
        throw new NotFoundError(
          "Rota escopada de webhook indisponível antes da aplicação da migration 000018."
        );
      }
      throw new ValidationError(connErr.message);
    }

    if (!connRow || !connRow.seller_account_id) {
      throw new NotFoundError("Conexão financeira escopada não localizada para este provedor.");
    }

    if (params.hintTenantId && params.hintTenantId !== connRow.tenant_id) {
      throw new ForbiddenError(
        "WEBHOOK_SCOPE_MISMATCH: tenant_id informado diverge da conexão escopada."
      );
    }
    if (params.hintConnectionId && params.hintConnectionId !== connRow.id) {
      throw new ForbiddenError(
        "WEBHOOK_SCOPE_MISMATCH: connection_id informado diverge da conexão escopada."
      );
    }

    const appWebhookSecret =
      connRow.connection_mode === "oauth" ? resolveMercadoPagoAppWebhookSecret() : null;
    const webhookSecret = connRow.webhook_secret_encrypted
      ? decryptConnectionSecret(connRow.webhook_secret_encrypted, {
          tenantId: connRow.tenant_id,
          storeId: connRow.store_id,
          connectionId: connRow.id,
          provider: connRow.provider,
          environment: connRow.environment,
          field: "webhook_secret",
        }).plainText
      : appWebhookSecret;

    if (!webhookSecret) {
      throw new ConflictError(
        `HISTORICAL_CONNECTION_CREDENTIALS_REVOKED: Segredo de verificação de webhook ausente para a conexão '${connRow.id}'.`
      );
    }

    const boundProvider = getProviderImplementation(connRow.provider, connRow.environment);

    let validatedEvent;
    try {
      validatedEvent = boundProvider.validateWebhookNotification({
        headers: params.headers,
        query: params.query,
        rawBody: params.rawBody,
        webhookSecret,
      });
    } catch (err) {
      throw new UnauthorizedError(
        err instanceof Error ? err.message : "Assinatura de webhook escopado inválida."
      );
    }

    if (
      validatedEvent.sellerUserId &&
      validatedEvent.sellerUserId !== connRow.seller_account_id
    ) {
      throw new ForbiddenError(
        "WEBHOOK_SCOPE_MISMATCH: Identificador de vendedor na notificação diverge da conexão escopada."
      );
    }

    const columns =
      "id, tenant_id, store_id, order_id, connection_id, provider, environment, seller_account_id, external_reference";

    const { data: existingByExt } = await params.admin
      .from("retail_payments")
      .select(columns)
      .eq("provider", params.providerName)
      .eq("external_payment_id", validatedEvent.externalPaymentId)
      .maybeSingle();

    if (existingByExt) {
      if (
        existingByExt.tenant_id !== connRow.tenant_id ||
        existingByExt.connection_id !== connRow.id
      ) {
        await AuditService.recordEvent({
          supabase: params.admin,
          tenantId: connRow.tenant_id,
          actorUserId: null,
          action: "retail.payment_webhook_scope_rejected",
          resourceType: "retail_payment",
          resourceId: existingByExt.id,
          metadata: {
            expectedConnectionId: existingByExt.connection_id,
            scopedConnectionPublicId: params.scopedConnectionPublicId,
          },
        });
        throw new ForbiddenError(
          "WEBHOOK_CONNECTION_MISMATCH: A transação informada pertence a outra conexão financeira."
        );
      }

      const decryptedConn = await RetailPaymentService.loadDecryptedConnectionById(
        params.admin,
        {
          paymentId: existingByExt.id,
          tenantId: existingByExt.tenant_id,
          storeId: existingByExt.store_id,
          connectionId: existingByExt.connection_id,
          provider: existingByExt.provider,
          environment: existingByExt.environment,
          sellerAccountId: existingByExt.seller_account_id,
        },
        { requireAccessToken: true, requireWebhookSecret: true }
      );

      return RetailPaymentService.completeValidatedPaymentWebhook({
        admin: params.admin,
        boundProvider,
        decryptedConn,
        targetPayment: existingByExt,
        validatedEvent,
        routeScope: "scoped_connection",
      });
    }

    // Caso inicial antes de external_payment_id ser gravado em retail_payments:
    // consulta primeiro pela credencial exclusiva da conexão escopada ou hintOrderId escopado.
    let targetPayment: {
      id: string;
      tenant_id: string;
      store_id: string;
      order_id: string;
      connection_id: string | null;
      provider: string;
      environment: string;
      seller_account_id: string;
      external_reference: string;
    } | null = null;

    if (params.hintOrderId) {
      const { data: hinted } = await params.admin
        .from("retail_payments")
        .select(columns)
        .eq("tenant_id", connRow.tenant_id)
        .eq("connection_id", connRow.id)
        .eq("order_id", params.hintOrderId)
        .eq("provider", params.providerName)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (hinted) {
        targetPayment = hinted;
      }
    }

    if (!connRow.access_token_encrypted) {
      throw new ConflictError(
        `HISTORICAL_CONNECTION_CREDENTIALS_REVOKED: As credenciais da conexão '${connRow.id}' não estão disponíveis.`
      );
    }

    let accessToken = decryptConnectionSecret(connRow.access_token_encrypted, {
      tenantId: connRow.tenant_id,
      storeId: connRow.store_id,
      connectionId: connRow.id,
      provider: connRow.provider,
      environment: connRow.environment,
      field: "access_token",
    }).plainText;

    if (connRow.connection_mode === "oauth") {
      const fresh = await MerchantOAuthService.ensureFreshOAuthAccessToken({
        admin: params.admin,
        connectionId: connRow.id,
        tenantId: connRow.tenant_id,
      });
      accessToken = fresh.accessToken;
    }

    const decryptedConn: InternalDecryptedConnection = {
      id: connRow.id,
      publicId: connRow.public_id,
      tenantId: connRow.tenant_id,
      storeId: connRow.store_id,
      provider: connRow.provider as RetailPaymentProviderName,
      environment: connRow.environment as RetailPaymentEnvironment,
      status: connRow.status as RetailPaymentConnectionStatus,
      connectionMode: (connRow.connection_mode as RetailPaymentConnectionMode) || "manual",
      authorizationState: connRow.authorization_state as RetailPaymentAuthorizationState,
      tokenExpiresAt: connRow.token_expires_at,
      sellerAccountId: connRow.seller_account_id,
      sellerAccountLabel: connRow.seller_account_label ?? connRow.seller_account_id,
      accessToken,
      webhookSecret,
    };

    if (!targetPayment) {
      const preFetchedTx = await boundProvider.getTransaction({
        externalPaymentId: validatedEvent.externalPaymentId,
        sellerAccessToken: decryptedConn.accessToken,
        expectedSellerAccountId: decryptedConn.sellerAccountId,
      });

      const parsedRef = PaymentInvariants.parseCanonicalExternalReference(
        preFetchedTx.externalReference
      );
      if (
        !parsedRef ||
        parsedRef.tenantId !== connRow.tenant_id ||
        preFetchedTx.sellerAccountId !== connRow.seller_account_id
      ) {
        throw new ForbiddenError(
          "WEBHOOK_SCOPE_MISMATCH: Transação autoritativa não pertence à empresa/conta da conexão escopada."
        );
      }

      const { data: byOrderRef } = await params.admin
        .from("retail_payments")
        .select(columns)
        .eq("tenant_id", connRow.tenant_id)
        .eq("order_id", parsedRef.orderId)
        .eq("provider", params.providerName)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!byOrderRef) {
        throw new NotFoundError("Transação correspondente ao webhook escopado não localizada.");
      }
      if (byOrderRef.connection_id !== connRow.id) {
        throw new ForbiddenError(
          "WEBHOOK_CONNECTION_MISMATCH: O pagamento do pedido pertence a outra conexão histórica."
        );
      }
      targetPayment = byOrderRef;

      return RetailPaymentService.completeValidatedPaymentWebhook({
        admin: params.admin,
        boundProvider,
        decryptedConn,
        targetPayment,
        validatedEvent,
        preFetchedAuthoritativeTx: preFetchedTx,
        routeScope: "scoped_connection",
      });
    }

    return RetailPaymentService.completeValidatedPaymentWebhook({
      admin: params.admin,
      boundProvider,
      decryptedConn,
      targetPayment,
      validatedEvent,
      routeScope: "scoped_connection",
    });
  }

  private static async completeValidatedPaymentWebhook(params: {
    admin: AppSupabaseClient;
    boundProvider: RetailPaymentProvider;
    decryptedConn: InternalDecryptedConnection;
    targetPayment: {
      id: string;
      tenant_id: string;
      store_id: string;
      order_id: string;
      connection_id: string | null;
      provider: string;
      environment: string;
      seller_account_id: string;
      external_reference: string;
    };
    validatedEvent: {
      externalEventId: string;
      eventType: string;
      externalPaymentId: string;
    };
    preFetchedAuthoritativeTx?: Awaited<ReturnType<RetailPaymentProvider["getTransaction"]>>;
    routeScope: "legacy_provider" | "scoped_connection";
  }): Promise<{
    paymentId: string;
    orderId: string;
    paymentStatus: RetailPaymentStatus;
    processingResult: string;
  }> {
    const {
      admin,
      boundProvider,
      decryptedConn,
      targetPayment,
      validatedEvent,
    } = params;

    // Em runtimes stateless (ex.: Cloudflare Workers), o armazenamento em memória do provedor
    // sandbox sintético não persiste entre isolados. Quando o token é exclusivamente sintético
    // de homologação e a assinatura HMAC-SHA256 já foi validada acima, hidratar os dados
    // autoritativos a partir do registro persistido no PostgreSQL sem auto-aprovar pagamentos.
    if (
      decryptedConn.environment === "sandbox" &&
      isSimulatedMercadoPagoToken(decryptedConn.accessToken) &&
      !MercadoPagoSandboxProvider.getSimulatedTransaction(validatedEvent.externalPaymentId)
    ) {
      const { data: persistedPayment } = await admin
        .from("retail_payments")
        .select(
          "amount_cents, currency, seller_account_id, external_preference_id, external_reference, status, payment_method"
        )
        .eq("id", targetPayment.id)
        .eq("tenant_id", targetPayment.tenant_id)
        .maybeSingle();

      if (persistedPayment) {
        const persistedStatus = persistedPayment.status as RetailPaymentStatus;
        const safeStatelessStatus: RetailPaymentStatus =
          persistedStatus === "paid" ||
            persistedStatus === "refunded" ||
            persistedStatus === "partially_refunded"
            ? persistedStatus
            : "processing";

        MercadoPagoSandboxProvider.seedSimulatedTransaction({
          externalPaymentId: validatedEvent.externalPaymentId,
          externalPreferenceId: persistedPayment.external_preference_id ?? "MP-PREF-SBX-STATELESS",
          externalReference: persistedPayment.external_reference,
          sellerAccountId: persistedPayment.seller_account_id,
          status: safeStatelessStatus,
          amountCents: Number(persistedPayment.amount_cents),
          refundedAmountCents: 0,
          currency: persistedPayment.currency,
          paymentMethod:
            (persistedPayment.payment_method as RetailPayment["paymentMethod"]) || "hosted_checkout",
          approvedAt: safeStatelessStatus === "paid" ? new Date().toISOString() : null,
          failureCode: null,
          failureReason: null,
        });
      }
    }

    const authoritativeTx =
      params.preFetchedAuthoritativeTx ??
      (await boundProvider.getTransaction({
        externalPaymentId: validatedEvent.externalPaymentId,
        sellerAccessToken: decryptedConn.accessToken,
        expectedSellerAccountId: decryptedConn.sellerAccountId,
      }));

    const { data: rpcData, error: rpcErr } = await admin.rpc(
      "reconcile_retail_payment_tx",
      {
        p_tenant_id: targetPayment.tenant_id,
        p_payment_id: targetPayment.id,
        p_provider: decryptedConn.provider,
        p_external_event_id: validatedEvent.externalEventId,
        p_event_type: validatedEvent.eventType,
        p_signature_verified: true,
        p_external_payment_id: authoritativeTx.externalPaymentId,
        p_external_reference: authoritativeTx.externalReference,
        p_seller_account_id: authoritativeTx.sellerAccountId,
        p_authoritative_status: authoritativeTx.status,
        p_authoritative_amount_cents: authoritativeTx.amountCents,
        p_authoritative_currency: authoritativeTx.currency,
        p_payment_method: authoritativeTx.paymentMethod,
        p_payment_method_label: authoritativeTx.paymentMethodLabel,
        p_failure_code: authoritativeTx.failureCode ?? undefined,
        p_failure_reason: authoritativeTx.failureReason ?? undefined,
        p_payload_summary: authoritativeTx.rawSummary as Json,
      }
    );

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    const resObj = (rpcData ?? {}) as {
      outcome?: string;
      divergenceAlert?: string | null;
      payment?: { id?: string; order_id?: string; status?: RetailPaymentStatus };
    };

    const resultStatus = (resObj.payment?.status ?? authoritativeTx.status) as RetailPaymentStatus;
    const outcome = resObj.outcome ?? "processed";

    if (outcome !== "ignored_duplicate") {
      try {
        await admin
          .from("retail_payment_events")
          .update({
            connection_id: decryptedConn.id,
            webhook_route_scope: params.routeScope,
          })
          .eq("provider", decryptedConn.provider)
          .eq("external_event_id", validatedEvent.externalEventId)
          .eq("tenant_id", targetPayment.tenant_id);
      } catch {
        // compatível caso schema ainda esteja pré-000018
      }
    }

    if (outcome === "processed" || outcome === "rejected_divergence") {
      const auditAction =
        outcome === "rejected_divergence"
          ? "retail.payment_divergence_blocked"
          : resultStatus === "paid"
            ? "retail.payment_approved"
            : resultStatus === "failed" || resultStatus === "expired"
              ? "retail.payment_failed"
              : null;

      if (auditAction) {
        await AuditService.recordEvent({
          supabase: admin,
          tenantId: targetPayment.tenant_id,
          actorUserId: null,
          action: auditAction,
          resourceType: "retail_payment",
          resourceId: targetPayment.id,
          metadata: {
            orderId: targetPayment.order_id,
            connectionId: decryptedConn.id,
            webhookRouteScope: params.routeScope,
            externalPaymentId: authoritativeTx.externalPaymentId,
            paymentStatus: resultStatus,
            amountCents: authoritativeTx.amountCents,
            divergenceAlert: resObj.divergenceAlert ?? null,
          },
        });
      }
    }

    return {
      paymentId: targetPayment.id,
      orderId: targetPayment.order_id,
      paymentStatus: resultStatus,
      processingResult: outcome,
    };
  }

  /**
   * 12. Simulador determinístico Sandbox (dispara fluxo completo: provedor -> webhook assinado HMAC -> consulta autoritativa -> RPC)
   */
  public static async simulateSandboxProviderOutcome(params: {
    tenantId: string;
    orderId: string;
    outcome: "approved" | "pending" | "rejected" | "expired" | "cancelled";
    paymentMethod?: RetailPaymentMethod;
    overrideAmountCents?: number;
    overrideCurrency?: string;
    overrideSellerAccountId?: string;
    overrideExternalReference?: string;
    customExternalEventId?: string;
    customExternalPaymentId?: string;
  }): Promise<{
    paymentId: string;
    orderId: string;
    paymentStatus: RetailPaymentStatus;
    processingResult: string;
    externalPaymentId: string;
  }> {
    PaymentInvariants.assertSandboxOnlyMode("sandbox");

    const externalPaymentId =
      params.customExternalPaymentId ??
      `mp_pay_sbx_${Date.now()}_${randomBytes(3).toString("hex")}`;
    const externalEventId =
      params.customExternalEventId ??
      `evt_sbx_${Date.now()}_${randomBytes(4).toString("hex")}`;

    const mappedStatus: RetailPaymentStatus =
      params.outcome === "approved"
        ? "paid"
        : params.outcome === "pending"
          ? "processing"
          : params.outcome === "rejected"
            ? "failed"
            : params.outcome;

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const { xamppQuery } = await import("@/infrastructure/xampp-test/db");
      const payRows = await xamppQuery<
        Array<
          RowDataPacket & {
            id: string;
            external_preference_id: string | null;
            external_reference: string;
            amount_cents: number;
            currency: string;
            seller_account_id: string;
          }
        >
      >(
        `SELECT id, external_preference_id, external_reference, amount_cents, currency, seller_account_id
           FROM retail_payments
          WHERE tenant_id = ? AND order_id = ?
          ORDER BY created_at DESC LIMIT 1`,
        [params.tenantId, params.orderId]
      );
      const pay = payRows[0];
      if (!pay) {
        throw new NotFoundError("Sessão de pagamento não encontrada para simulação.");
      }

      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const secrets = await XamppRetailPaymentAdapter.getDecryptedConnectionSecrets(
        params.tenantId
      );

      const amountCents = params.overrideAmountCents ?? Number(pay.amount_cents);
      MercadoPagoSandboxProvider.seedSimulatedTransaction({
        externalPaymentId,
        externalPreferenceId: pay.external_preference_id ?? "XAMPP-PREF",
        externalReference: params.overrideExternalReference ?? pay.external_reference,
        sellerAccountId: params.overrideSellerAccountId ?? pay.seller_account_id,
        status: mappedStatus,
        amountCents,
        refundedAmountCents: 0,
        currency: params.overrideCurrency ?? pay.currency,
        paymentMethod: params.paymentMethod ?? "pix",
        approvedAt: mappedStatus === "paid" ? new Date().toISOString() : null,
        failureCode: mappedStatus === "failed" ? "cc_rejected_high_risk" : null,
        failureReason:
          mappedStatus === "failed" ? "Pagamento recusado pelo emissor no Sandbox" : null,
      });

      const xRequestId = `req_${randomBytes(6).toString("hex")}`;
      const ts = Math.floor(Date.now() / 1000);
      const xSignature = buildMercadoPagoWebhookSignature({
        dataId: externalPaymentId,
        xRequestId,
        timestampSeconds: ts,
        webhookSecret: secrets.webhookSecret,
      });

      const res = await RetailPaymentService.processWebhookNotification({
        providerName: "xampp_sandbox",
        headers: {
          "x-signature": xSignature,
          "x-request-id": xRequestId,
        },
        query: {
          "data.id": externalPaymentId,
          type: "payment",
          tenant_id: params.tenantId,
          order_id: params.orderId,
        },
        rawBody: JSON.stringify({
          id: externalEventId,
          type: "payment",
          action: "payment.updated",
          live_mode: false,
          data: { id: externalPaymentId },
        }),
      });

      return { ...res, externalPaymentId };
    }

    const admin = createAdminClient();
    const { data: payRow } = await admin
      .from("retail_payments")
      .select(
        "id, tenant_id, store_id, connection_id, provider, environment, external_preference_id, external_reference, amount_cents, currency, seller_account_id"
      )
      .eq("tenant_id", params.tenantId)
      .eq("order_id", params.orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!payRow) {
      throw new NotFoundError("Sessão de pagamento não encontrada para este pedido.");
    }

    const decryptedConn = await RetailPaymentService.loadDecryptedConnectionById(
      admin,
      {
        paymentId: payRow.id,
        tenantId: payRow.tenant_id,
        storeId: payRow.store_id,
        connectionId: payRow.connection_id,
        provider: payRow.provider,
        environment: payRow.environment,
        sellerAccountId: payRow.seller_account_id,
      },
      { requireAccessToken: true, requireWebhookSecret: true }
    );

    const amountCents = params.overrideAmountCents ?? payRow.amount_cents;
    MercadoPagoSandboxProvider.seedSimulatedTransaction({
      externalPaymentId,
      externalPreferenceId: payRow.external_preference_id ?? "MP-PREF-SBX",
      externalReference: params.overrideExternalReference ?? payRow.external_reference,
      sellerAccountId: params.overrideSellerAccountId ?? payRow.seller_account_id,
      status: mappedStatus,
      amountCents,
      refundedAmountCents: 0,
      currency: params.overrideCurrency ?? payRow.currency,
      paymentMethod: params.paymentMethod ?? "pix",
      approvedAt: mappedStatus === "paid" ? new Date().toISOString() : null,
      failureCode: mappedStatus === "failed" ? "cc_rejected_high_risk" : null,
      failureReason:
        mappedStatus === "failed" ? "Pagamento recusado pelo emissor no Sandbox" : null,
    });

    const xRequestId = `req_${randomBytes(6).toString("hex")}`;
    const ts = Math.floor(Date.now() / 1000);
    const xSignature = buildMercadoPagoWebhookSignature({
      dataId: externalPaymentId,
      xRequestId,
      timestampSeconds: ts,
      webhookSecret: decryptedConn.webhookSecret,
    });

    const res = await RetailPaymentService.processWebhookNotification({
      providerName: decryptedConn.provider,
      headers: {
        "x-signature": xSignature,
        "x-request-id": xRequestId,
      },
      query: {
        "data.id": externalPaymentId,
        type: "payment",
        tenant_id: params.tenantId,
        order_id: params.orderId,
      },
      rawBody: JSON.stringify({
        id: externalEventId,
        type: "payment",
        action: "payment.updated",
        live_mode: false,
        data: { id: externalPaymentId },
      }),
    });

    return { ...res, externalPaymentId };
  }

  /**
   * 13. Reconciliar pagamento manualmente no painel (consulta autoritativa ao gateway)
   */
  public static async reconcilePayment(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    paymentId: string;
    externalPaymentId?: string;
  }): Promise<RetailPaymentWithDetails> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui permissão para reconciliar pagamentos.");
    }

    const current = await RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: params.paymentId,
    });

    const extPayId = params.externalPaymentId?.trim() || current.externalPaymentId;

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const secrets = await XamppRetailPaymentAdapter.getDecryptedConnectionSecrets(
        params.context.tenantId
      );
      const tx = await getProviderImplementation("xampp_sandbox", "sandbox").reconcilePayment({
        externalPaymentId: extPayId,
        externalReference: current.externalReference,
        sellerAccessToken: secrets.accessToken,
        expectedSellerAccountId: current.sellerAccountId,
      });

      if (tx) {
        await XamppRetailPaymentAdapter.reconcilePaymentTx({
          tenantId: params.context.tenantId,
          paymentId: current.id,
          provider: "xampp_sandbox",
          externalEventId: `manual_reconcile_${Date.now()}`,
          eventType: "payment.manual_reconcile",
          signatureVerified: true,
          externalPaymentId: tx.externalPaymentId,
          externalReference: tx.externalReference,
          sellerAccountId: tx.sellerAccountId,
          authoritativeStatus: tx.status,
          authoritativeAmountCents: tx.amountCents,
          authoritativeCurrency: tx.currency,
          paymentMethod: tx.paymentMethod,
          paymentMethodLabel: tx.paymentMethodLabel,
          failureCode: tx.failureCode,
          failureReason: tx.failureReason,
          payloadSummary: tx.rawSummary,
        });
      }

      return RetailPaymentService.getPaymentWithDetails({
        supabase: params.supabase,
        context: params.context,
        paymentId: params.paymentId,
      });
    }

    const admin = createAdminClient();
    let decryptedConn: InternalDecryptedConnection;
    try {
      decryptedConn = await RetailPaymentService.loadDecryptedConnectionById(
        admin,
        {
          paymentId: current.id,
          tenantId: current.tenantId,
          storeId: current.storeId,
          connectionId: current.connectionId,
          provider: current.provider,
          environment: current.environment,
          sellerAccountId: current.sellerAccountId,
        },
        { requireAccessToken: true }
      );
    } catch (err) {
      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.context.tenantId,
        actorUserId: params.context.userId,
        action: "retail.payment_historical_binding_blocked",
        resourceType: "retail_payment",
        resourceId: current.id,
        metadata: {
          operation: "reconcile",
          connectionId: current.connectionId,
        },
      });
      throw err;
    }
    const provider = getProviderImplementation(
      decryptedConn.provider,
      decryptedConn.environment
    );

    const authoritativeTx = await provider.reconcilePayment({
      externalPaymentId: extPayId,
      externalReference: current.externalReference,
      sellerAccessToken: decryptedConn.accessToken,
      expectedSellerAccountId: decryptedConn.sellerAccountId,
    });

    if (!authoritativeTx) {
      return current;
    }

    const { error: rpcErr } = await admin.rpc("reconcile_retail_payment_tx", {
      p_tenant_id: params.context.tenantId,
      p_payment_id: current.id,
      p_provider: decryptedConn.provider,
      p_external_event_id: `manual_reconcile_${Date.now()}_${randomBytes(3).toString("hex")}`,
      p_event_type: "payment.manual_reconcile",
      p_signature_verified: true,
      p_external_payment_id: authoritativeTx.externalPaymentId,
      p_external_reference: authoritativeTx.externalReference,
      p_seller_account_id: authoritativeTx.sellerAccountId,
      p_authoritative_status: authoritativeTx.status,
      p_authoritative_amount_cents: authoritativeTx.amountCents,
      p_authoritative_currency: authoritativeTx.currency,
      p_payment_method: authoritativeTx.paymentMethod,
      p_payment_method_label: authoritativeTx.paymentMethodLabel,
      p_failure_code: authoritativeTx.failureCode ?? undefined,
      p_failure_reason: authoritativeTx.failureReason ?? undefined,
      p_payload_summary: authoritativeTx.rawSummary as Json,
    });

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    return RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: params.paymentId,
    });
  }

  /**
   * 14. Cancelar ou expirar sessão pendente (verificando antes no provedor se houve pagamento tardio)
   */
  public static async expireOrCancelPendingPayment(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    paymentId: string;
    mode: "expired" | "cancelled";
  }): Promise<RetailPaymentWithDetails> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui permissão para cancelar sessões de pagamento.");
    }

    const current = await RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: params.paymentId,
    });

    if (current.status !== "pending") {
      throw new ConflictError(
        "Apenas sessões de pagamento aguardando pagamento podem ser canceladas ou expiradas."
      );
    }

    if (current.externalPaymentId) {
      const reconciled = await RetailPaymentService.reconcilePayment({
        supabase: params.supabase,
        context: params.context,
        paymentId: current.id,
        externalPaymentId: current.externalPaymentId,
      });
      if (reconciled.status === "paid" || reconciled.status === "processing") {
        return reconciled;
      }
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      await XamppRetailPaymentAdapter.reconcilePaymentTx({
        tenantId: params.context.tenantId,
        paymentId: current.id,
        provider: current.provider,
        externalEventId: `merchant_${params.mode}_${Date.now()}`,
        eventType: `payment.merchant_${params.mode}`,
        signatureVerified: true,
        externalPaymentId: current.externalPaymentId ?? `sess_${current.id.slice(0, 8)}`,
        externalReference: current.externalReference,
        sellerAccountId: current.sellerAccountId,
        authoritativeStatus: params.mode,
        authoritativeAmountCents: current.amountCents,
        authoritativeCurrency: current.currency,
        paymentMethod: current.paymentMethod,
        paymentMethodLabel: current.paymentMethodLabel,
        failureCode: params.mode,
        failureReason: `Sessão marcada como ${params.mode} pelo estabelecimento`,
        payloadSummary: { action: params.mode, actorUserId: params.context.userId },
      });

      return RetailPaymentService.getPaymentWithDetails({
        supabase: params.supabase,
        context: params.context,
        paymentId: current.id,
      });
    }

    const admin = createAdminClient();
    if (current.externalPaymentId && params.mode === "cancelled") {
      const boundConn = await RetailPaymentService.loadDecryptedConnectionById(
        admin,
        {
          paymentId: current.id,
          tenantId: current.tenantId,
          storeId: current.storeId,
          connectionId: current.connectionId,
          provider: current.provider,
          environment: current.environment,
          sellerAccountId: current.sellerAccountId,
        },
        { requireAccessToken: true }
      );
      const cancelProvider = getProviderImplementation(
        boundConn.provider,
        boundConn.environment
      );
      const cancelCaps = paymentProviderRegistry.getEffectiveCapabilitiesForConnection({
        provider: boundConn.provider,
        environment: boundConn.environment,
        status: boundConn.status,
      });
      if (cancelCaps.cancelPending) {
        await cancelProvider.cancelPayment({
          externalPaymentId: current.externalPaymentId,
          sellerAccessToken: boundConn.accessToken,
        });
      }
    }

    const { error: rpcErr } = await admin.rpc("reconcile_retail_payment_tx", {
      p_tenant_id: params.context.tenantId,
      p_payment_id: current.id,
      p_provider: current.provider,
      p_external_event_id: `merchant_${params.mode}_${Date.now()}_${randomBytes(3).toString("hex")}`,
      p_event_type: `payment.merchant_${params.mode}`,
      p_signature_verified: true,
      p_external_payment_id: current.externalPaymentId ?? `sess_${current.id.slice(0, 8)}`,
      p_external_reference: current.externalReference,
      p_seller_account_id: current.sellerAccountId,
      p_authoritative_status: params.mode,
      p_authoritative_amount_cents: current.amountCents,
      p_authoritative_currency: current.currency,
      p_payment_method: current.paymentMethod ?? "hosted_checkout",
      p_payment_method_label: current.paymentMethodLabel ?? "Checkout Pro",
      p_failure_code: params.mode,
      p_failure_reason: `Sessão marcada como ${params.mode} pelo estabelecimento`,
      p_payload_summary: {
        action: params.mode,
        actorUserId: params.context.userId,
      } as Json,
    });

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_cancelled",
      resourceType: "retail_payment",
      resourceId: current.id,
      metadata: {
        orderId: current.orderId,
        orderNumber: current.order.orderNumber,
        mode: params.mode,
      },
    });

    return RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: current.id,
    });
  }

  /**
   * 15. Solicitar e registrar estorno confirmado pelo provedor (com proteção contra reposição duplicada de estoque)
   */
  public static async requestConfirmedRefund(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    actorName: string;
    rawInput: RequestPaymentRefundInput;
    idempotencyKey?: string;
  }): Promise<RetailPaymentWithDetails> {
    if (!RetailPermissionService.hasPermission(params.context.role, "manage_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui permissão para estornar pagamentos.");
    }

    const parsed = requestPaymentRefundSchema.parse(params.rawInput);
    const current = await RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: parsed.paymentId,
    });

    if (current.status !== "paid" && current.status !== "partially_refunded") {
      throw new ConflictError("Apenas pagamentos confirmados podem receber estorno.");
    }

    const remainingRefundable = current.amountCents - current.refundedAmountCents;
    const refundAmountCents = parsed.refundAmountCents ?? remainingRefundable;

    if (refundAmountCents <= 0 || refundAmountCents > remainingRefundable) {
      throw new ValidationError(
        `O valor solicitado (${refundAmountCents}) excede o saldo disponível para estorno (${remainingRefundable}).`
      );
    }

    const externalPaymentId =
      current.externalPaymentId ?? `mp_pay_sbx_${current.id.slice(0, 8)}`;
    const idempotencyKey =
      params.idempotencyKey ?? `refund_${current.id}_${refundAmountCents}_${Date.now()}`;

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      const secrets = await XamppRetailPaymentAdapter.getDecryptedConnectionSecrets(
        params.context.tenantId
      );

      const providerRefund = await getProviderImplementation("xampp_sandbox", "sandbox").requestRefund({
        externalPaymentId,
        sellerAccountId: current.sellerAccountId,
        sellerAccessToken: secrets.accessToken,
        refundAmountCents,
        totalPaymentAmountCents: current.amountCents,
        idempotencyKey,
        reason: parsed.reason,
      });

      if (providerRefund.status !== "approved") {
        throw new ConflictError("O provedor de pagamento não confirmou o estorno.");
      }

      await XamppRetailPaymentAdapter.recordPaymentRefundTx({
        tenantId: params.context.tenantId,
        paymentId: current.id,
        provider: "xampp_sandbox",
        externalRefundId: providerRefund.externalRefundId,
        refundAmountCents: providerRefund.refundedAmountCents,
        reason: parsed.reason,
        actorUserId: params.context.userId,
        payloadSummary: providerRefund.rawSummary,
      });

      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.context.tenantId,
        actorUserId: params.context.userId,
        action: "retail.payment_refunded",
        resourceType: "retail_payment",
        resourceId: current.id,
        metadata: {
          orderId: current.orderId,
          orderNumber: current.order.orderNumber,
          refundAmountCents: providerRefund.refundedAmountCents,
          externalRefundId: providerRefund.externalRefundId,
          reason: parsed.reason,
        },
      });

      return RetailPaymentService.getPaymentWithDetails({
        supabase: params.supabase,
        context: params.context,
        paymentId: current.id,
      });
    }

    const admin = createAdminClient();
    let decryptedConn: InternalDecryptedConnection;
    try {
      decryptedConn = await RetailPaymentService.loadDecryptedConnectionById(
        admin,
        {
          paymentId: current.id,
          tenantId: current.tenantId,
          storeId: current.storeId,
          connectionId: current.connectionId,
          provider: current.provider,
          environment: current.environment,
          sellerAccountId: current.sellerAccountId,
        },
        { requireAccessToken: true }
      );
    } catch (err) {
      await AuditService.recordEvent({
        supabase: params.supabase,
        tenantId: params.context.tenantId,
        actorUserId: params.context.userId,
        action: "retail.payment_historical_binding_blocked",
        resourceType: "retail_payment",
        resourceId: current.id,
        metadata: {
          operation: "refund",
          connectionId: current.connectionId,
        },
      });
      throw err;
    }

    const provider = getProviderImplementation(
      decryptedConn.provider,
      decryptedConn.environment
    );
    const isPartialRefund =
      refundAmountCents < current.amountCents || current.refundedAmountCents > 0;
    const effectiveCaps = paymentProviderRegistry.getEffectiveCapabilitiesForConnection({
      provider: decryptedConn.provider,
      environment: decryptedConn.environment,
      status: decryptedConn.status,
    });
    if (decryptedConn.status === "connected") {
      assertCapabilityEnabled(
        effectiveCaps,
        isPartialRefund ? "partialRefund" : "fullRefund",
        decryptedConn.provider
      );
    }

    const providerRefund = await provider.requestRefund({
      externalPaymentId,
      sellerAccountId: decryptedConn.sellerAccountId,
      sellerAccessToken: decryptedConn.accessToken,
      refundAmountCents,
      totalPaymentAmountCents: current.amountCents,
      idempotencyKey,
      reason: parsed.reason,
    });

    if (providerRefund.status !== "approved") {
      throw new ConflictError("O gateway não confirmou a aprovação do estorno.");
    }

    const { error: rpcErr } = await admin.rpc("record_retail_payment_refund_tx", {
      p_tenant_id: params.context.tenantId,
      p_payment_id: current.id,
      p_provider: decryptedConn.provider,
      p_external_refund_id: providerRefund.externalRefundId,
      p_refund_amount_cents: providerRefund.refundedAmountCents,
      p_reason: parsed.reason,
      p_actor_user_id: params.context.userId,
      p_payload_summary: providerRefund.rawSummary as Json,
    });

    if (rpcErr) {
      translatePaymentRpcError(rpcErr.message);
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_refunded",
      resourceType: "retail_payment",
      resourceId: current.id,
      metadata: {
        orderId: current.orderId,
        orderNumber: current.order.orderNumber,
        refundAmountCents: providerRefund.refundedAmountCents,
        externalRefundId: providerRefund.externalRefundId,
        reason: parsed.reason,
      },
    });

    return RetailPaymentService.getPaymentWithDetails({
      supabase: params.supabase,
      context: params.context,
      paymentId: current.id,
    });
  }

  /**
   * 16. Listar pagamentos do tenant com filtros e paginação
   */
  public static async listPayments(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    filters?: RetailPaymentsFilter & {
      paymentMethod?: RetailPaymentMethod | "all";
      periodDays?: number;
    };
  }): Promise<RetailPaymentsListResult> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui acesso ao módulo financeiro.");
    }

    const filters = params.filters ?? {};

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.listPayments(params.context, filters);
    }

    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(50, Math.max(5, filters.pageSize ?? 20));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = params.supabase
      .from("retail_payments")
      .select("*, retail_orders!inner(order_number, customer_name)", {
        count: "exact",
      })
      .eq("tenant_id", params.context.tenantId)
      .order("created_at", { ascending: false });

    if (filters.status && filters.status !== "all") {
      query = query.eq("status", filters.status);
    }

    if (filters.paymentMethod && filters.paymentMethod !== "all") {
      query = query.eq("payment_method", filters.paymentMethod);
    }

    if (filters.periodDays && filters.periodDays > 0) {
      const sinceIso = new Date(
        Date.now() - filters.periodDays * 24 * 3600 * 1000
      ).toISOString();
      query = query.gte("created_at", sinceIso);
    }

    if (filters.search && filters.search.trim().length > 0) {
      const term = filters.search.trim();
      query = query.or(
        `external_payment_id.ilike.%${term}%,external_reference.ilike.%${term}%`
      );
    }

    const { data, count, error } = await query.range(from, to);
    if (error) {
      throw new ValidationError(
        `Falha ao listar transações financeiras: ${error.message}`
      );
    }

    const rows = (data ?? []) as Array<
      PaymentRow & {
        retail_orders: {
          order_number: string;
          customer_name: string;
        } | null;
      }
    >;

    const payments = rows.map((row) =>
      mapPaymentRow(row, {
        orderNumber: row.retail_orders?.order_number,
        customerName: row.retail_orders?.customer_name,
      })
    );

    const totalCount = count ?? payments.length;
    return {
      payments,
      totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    };
  }

  /**
   * 17. Obter detalhe completo de um pagamento (com pedido, tentativas e trilha de webhooks/eventos)
   */
  public static async getPaymentWithDetails(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    paymentId: string;
  }): Promise<RetailPaymentWithDetails> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui acesso ao módulo financeiro.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.getPaymentWithDetails(
        params.context,
        params.paymentId
      );
    }

    const { data: paymentRow, error: payErr } = await params.supabase
      .from("retail_payments")
      .select("*")
      .eq("tenant_id", params.context.tenantId)
      .eq("id", params.paymentId)
      .maybeSingle();

    if (payErr || !paymentRow) {
      throw new NotFoundError("Transação financeira não localizada.");
    }

    const [order, { data: attemptRows }, { data: eventRows }] = await Promise.all([
      RetailOrderService.getOrderById(
        params.supabase,
        params.context,
        paymentRow.order_id
      ),
      params.supabase
        .from("retail_payment_attempts")
        .select("*")
        .eq("tenant_id", params.context.tenantId)
        .eq("payment_id", params.paymentId)
        .order("attempt_number", { ascending: false }),
      params.supabase
        .from("retail_payment_events")
        .select("*")
        .eq("tenant_id", params.context.tenantId)
        .eq("payment_id", params.paymentId)
        .order("created_at", { ascending: false }),
    ]);

    return {
      ...mapPaymentRow(paymentRow, {
        orderNumber: order.orderNumber,
        customerName: order.customerName,
      }),
      order,
      attempts: (attemptRows ?? []).map(mapAttemptRow),
      events: (eventRows ?? []).map(mapEventRow),
    };
  }

  /**
   * 18. Obter pagamento vinculado a um pedido específico (se existir)
   */
  public static async getPaymentByOrderId(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    orderId: string;
  }): Promise<RetailPayment | null> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_retail_payments")) {
      return null;
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.getPaymentByOrderId(
        params.context,
        params.orderId
      );
    }

    const { data: payRow } = await params.supabase
      .from("retail_payments")
      .select("*")
      .eq("tenant_id", params.context.tenantId)
      .eq("order_id", params.orderId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!payRow) {
      return null;
    }

    return mapPaymentRow(payRow);
  }

  /**
   * 19. Obter métricas financeiras reais do tenant (apenas pagamentos confirmados menos estornos)
   */
  public static async getPaymentStats(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
  }): Promise<RetailPaymentStats> {
    if (!RetailPermissionService.hasPermission(params.context.role, "view_retail_payments")) {
      throw new ForbiddenError("Seu papel não possui acesso às métricas financeiras.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      const XamppRetailPaymentAdapter = await loadXamppRetailPaymentAdapter();
      return XamppRetailPaymentAdapter.getPaymentStats(params.context);
    }

    const { data: rows, error } = await params.supabase
      .from("retail_payments")
      .select(
        "status, amount_cents, refunded_amount_cents, divergence_alert, approved_at, created_at"
      )
      .eq("tenant_id", params.context.tenantId)
      .order("created_at", { ascending: true })
      .limit(500);

    if (error) {
      throw new ValidationError(
        `Falha ao calcular métricas financeiras: ${error.message}`
      );
    }

    return computeStatsFromPayments(
      (rows ?? []).map((r) => ({
        status: r.status as RetailPaymentStatus,
        amountCents: r.amount_cents,
        refundedAmountCents: r.refunded_amount_cents,
        divergenceAlert: r.divergence_alert,
        approvedAt: r.approved_at,
        createdAt: r.created_at,
      }))
    );
  }

  /**
   * Resolve estritamente a conexão imutável gravada em `payment.connectionId` (§12).
   * NUNCA utiliza fallback para a conexão ativa atual do tenant.
   */
  public static async loadDecryptedConnectionById(
    admin: AppSupabaseClient,
    binding: {
      paymentId: string;
      tenantId: string;
      storeId: string;
      connectionId: string | null | undefined;
      provider: string;
      environment: string;
      sellerAccountId: string;
    },
    requirements?: {
      requireAccessToken?: boolean;
      requireWebhookSecret?: boolean;
    }
  ): Promise<InternalDecryptedConnection> {
    if (!binding.connectionId || !binding.connectionId.trim()) {
      throw new ConflictError(
        `HISTORICAL_CONNECTION_MISSING: O pagamento '${binding.paymentId}' não possui vínculo histórico verificável de conexão.`
      );
    }

    type ConnSelectRow = {
      id: string;
      public_id?: string | null;
      tenant_id: string;
      store_id: string;
      provider: string;
      environment: string;
      status: string;
      connection_mode?: string;
      authorization_state?: string;
      token_expires_at?: string | null;
      seller_account_id: string | null;
      seller_account_label: string | null;
      access_token_encrypted: string | null;
      webhook_secret_encrypted: string | null;
    };

    let connRow: ConnSelectRow | null = null;
    const primaryRes = await admin
      .from("retail_payment_connections")
      .select(
        "id, public_id, tenant_id, store_id, provider, environment, status, connection_mode, authorization_state, token_expires_at, seller_account_id, seller_account_label, access_token_encrypted, webhook_secret_encrypted"
      )
      .eq("id", binding.connectionId)
      .eq("tenant_id", binding.tenantId)
      .maybeSingle();

    if (primaryRes.error && isMissingRelationOrFunctionError(primaryRes.error)) {
      const legacyRes = await admin
        .from("retail_payment_connections")
        .select(
          "id, tenant_id, store_id, provider, environment, status, seller_account_id, seller_account_label, access_token_encrypted, webhook_secret_encrypted"
        )
        .eq("id", binding.connectionId)
        .eq("tenant_id", binding.tenantId)
        .maybeSingle();
      if (legacyRes.error && isMissingRelationOrFunctionError(legacyRes.error)) {
        throw new ValidationError(legacyRes.error.message);
      }
      connRow = (legacyRes.data as ConnSelectRow | null) ?? null;
    } else {
      connRow = (primaryRes.data as ConnSelectRow | null) ?? null;
    }

    const isOAuth = connRow?.connection_mode === "oauth";
    const appWebhookSecret = isOAuth ? resolveMercadoPagoAppWebhookSecret() : null;

    assertHistoricalPaymentBinding({
      payment: binding,
      connection: connRow
        ? {
            id: connRow.id,
            tenantId: connRow.tenant_id,
            storeId: connRow.store_id,
            provider: connRow.provider,
            environment: connRow.environment,
            status: connRow.status,
            sellerAccountId: connRow.seller_account_id,
            accessTokenEncrypted: connRow.access_token_encrypted,
            webhookSecretEncrypted: connRow.webhook_secret_encrypted,
          }
        : null,
      requireAccessToken: requirements?.requireAccessToken ?? true,
      requireWebhookSecret: requirements?.requireWebhookSecret ?? false,
      hasAppWebhookSecret: Boolean(appWebhookSecret),
    });

    const verifiedRow = connRow!;
    const makeCtx = (field: PaymentSecretField) => ({
      tenantId: verifiedRow.tenant_id,
      storeId: verifiedRow.store_id,
      connectionId: verifiedRow.id,
      provider: verifiedRow.provider,
      environment: verifiedRow.environment,
      field,
    });

    let accessToken = verifiedRow.access_token_encrypted
      ? decryptConnectionSecret(verifiedRow.access_token_encrypted, makeCtx("access_token"))
          .plainText
      : "";

    if (verifiedRow.connection_mode === "oauth" && (requirements?.requireAccessToken ?? true)) {
      const fresh = await MerchantOAuthService.ensureFreshOAuthAccessToken({
        admin,
        connectionId: verifiedRow.id,
        tenantId: verifiedRow.tenant_id,
      });
      accessToken = fresh.accessToken;
    }

    const webhookSecret = verifiedRow.webhook_secret_encrypted
      ? decryptConnectionSecret(
          verifiedRow.webhook_secret_encrypted,
          makeCtx("webhook_secret")
        ).plainText
      : appWebhookSecret ?? "";

    if (accessToken) {
      PaymentInvariants.assertSandboxOnlyMode(verifiedRow.environment, accessToken);
    }

    return {
      id: verifiedRow.id,
      publicId: verifiedRow.public_id ?? null,
      tenantId: verifiedRow.tenant_id,
      storeId: verifiedRow.store_id,
      provider: verifiedRow.provider as RetailPaymentProviderName,
      environment: verifiedRow.environment as RetailPaymentEnvironment,
      status: verifiedRow.status as RetailPaymentConnectionStatus,
      connectionMode: (verifiedRow.connection_mode as RetailPaymentConnectionMode) || "manual",
      authorizationState: verifiedRow.authorization_state as RetailPaymentAuthorizationState | undefined,
      tokenExpiresAt: verifiedRow.token_expires_at ?? null,
      sellerAccountId: verifiedRow.seller_account_id ?? binding.sellerAccountId,
      sellerAccountLabel:
        verifiedRow.seller_account_label ??
        verifiedRow.seller_account_id ??
        binding.sellerAccountId,
      accessToken,
      webhookSecret,
    };
  }

  /**
   * Resolve conexão ativa EXCLUSIVAMENTE para NOVAS cobranças usando roteamento quando disponível (§11).
   * Compatível com a Stage 1 antes da aplicação da migration 000016 em Staging.
   */
  private static async loadDecryptedConnectionForNewCharge(
    admin: AppSupabaseClient,
    params: {
      tenantId: string;
      storeId: string;
      method: "pix" | "credit_card" | "hosted_checkout";
    }
  ): Promise<InternalDecryptedConnection> {
    type ChargeConnRow = {
      id: string;
      public_id?: string | null;
      tenant_id: string;
      store_id: string;
      provider: string;
      environment: string;
      status: string;
      connection_mode?: string;
      authorization_state?: string;
      token_expires_at?: string | null;
      seller_account_id: string | null;
      seller_account_label: string | null;
      access_token_encrypted: string | null;
      webhook_secret_encrypted: string | null;
    };

    let activeRows: ChargeConnRow[] = [];
    const primaryRes = await admin
      .from("retail_payment_connections")
      .select(
        "id, public_id, tenant_id, store_id, provider, environment, status, connection_mode, authorization_state, token_expires_at, seller_account_id, seller_account_label, access_token_encrypted, webhook_secret_encrypted"
      )
      .eq("tenant_id", params.tenantId)
      .eq("store_id", params.storeId)
      .eq("status", "connected")
      .eq("environment", "sandbox");

    if (primaryRes.error && isMissingRelationOrFunctionError(primaryRes.error)) {
      const legacyRes = await admin
        .from("retail_payment_connections")
        .select(
          "id, tenant_id, store_id, provider, environment, status, seller_account_id, seller_account_label, access_token_encrypted, webhook_secret_encrypted"
        )
        .eq("tenant_id", params.tenantId)
        .eq("store_id", params.storeId)
        .eq("status", "connected")
        .eq("environment", "sandbox");

      if (legacyRes.error) {
        throw new ValidationError(
          `Falha ao consultar conexões financeiras ativas: ${legacyRes.error.message}`
        );
      }
      activeRows = (legacyRes.data ?? []) as ChargeConnRow[];
    } else if (primaryRes.error) {
      throw new ValidationError(
        `Falha ao consultar conexões financeiras ativas: ${primaryRes.error.message}`
      );
    } else {
      activeRows = (primaryRes.data ?? []) as ChargeConnRow[];
    }

    if (activeRows.length === 0) {
      throw new ValidationError(
        "A loja não possui conta de recebimento sandbox ativa configurada."
      );
    }

    let selectedRow = activeRows[0];

    const { data: routingRow, error: routingErr } = await admin
      .from("retail_payment_routing_configs")
      .select(
        "id, tenant_id, store_id, environment, pix_connection_id, card_connection_id, hosted_checkout_connection_id, pix_enabled, card_enabled, hosted_checkout_enabled, max_installments, interest_payer_policy, installments_without_interest_max"
      )
      .eq("tenant_id", params.tenantId)
      .eq("store_id", params.storeId)
      .maybeSingle();

    if (routingErr && !isMissingRelationOrFunctionError(routingErr)) {
      throw new ValidationError(
        `Falha ao consultar configuração de roteamento: ${routingErr.message}`
      );
    }

    if (routingRow) {
      const routingConfig: RetailPaymentRoutingConfig = {
        id: routingRow.id,
        tenantId: routingRow.tenant_id,
        storeId: routingRow.store_id,
        environment: routingRow.environment as RetailPaymentEnvironment,
        pixConnectionId: routingRow.pix_connection_id,
        cardConnectionId: routingRow.card_connection_id,
        hostedCheckoutConnectionId: routingRow.hosted_checkout_connection_id,
        pixEnabled: Boolean(routingRow.pix_enabled),
        cardEnabled: Boolean(routingRow.card_enabled),
        hostedCheckoutEnabled: Boolean(routingRow.hosted_checkout_enabled),
        maxInstallments: Number(routingRow.max_installments || 1),
        interestPayerPolicy:
          (routingRow.interest_payer_policy as InterestPayerPolicy) || "buyer_pays",
        installmentsWithoutInterestMax: Number(
          routingRow.installments_without_interest_max || 1
        ),
      };

      const route = resolveRouteForPaymentMethod({
        method: params.method,
        tenantId: params.tenantId,
        storeId: params.storeId,
        environment: "sandbox",
        routing: routingConfig,
        connections: activeRows.map((c) => ({
          id: c.id,
          tenantId: c.tenant_id,
          storeId: c.store_id,
          provider: c.provider,
          environment: c.environment,
          status: c.status as RetailPaymentConnectionStatus,
          sellerAccountId: c.seller_account_id,
          archivedAt: null,
        })),
        registry: paymentProviderRegistry,
      });

      const matched = activeRows.find((r) => r.id === route.connection.id);
      if (!matched) {
        throw new ValidationError("Conexão selecionada pelo roteamento não localizada.");
      }
      selectedRow = matched;
    }

    const isOAuth = selectedRow.connection_mode === "oauth";
    const appWebhookSecret = isOAuth ? resolveMercadoPagoAppWebhookSecret() : null;

    if (
      !selectedRow.seller_account_id ||
      !selectedRow.access_token_encrypted ||
      (!selectedRow.webhook_secret_encrypted && !appWebhookSecret)
    ) {
      throw new ValidationError(
        "A conexão financeira ativa está incompleta ou sem credenciais."
      );
    }

    const makeCtx = (field: PaymentSecretField) => ({
      tenantId: selectedRow.tenant_id,
      storeId: selectedRow.store_id,
      connectionId: selectedRow.id,
      provider: selectedRow.provider,
      environment: selectedRow.environment,
      field,
    });

    let accessToken = decryptConnectionSecret(
      selectedRow.access_token_encrypted,
      makeCtx("access_token")
    ).plainText;

    if (isOAuth) {
      const fresh = await MerchantOAuthService.ensureFreshOAuthAccessToken({
        admin,
        connectionId: selectedRow.id,
        tenantId: selectedRow.tenant_id,
      });
      accessToken = fresh.accessToken;
    }

    const webhookSecret = selectedRow.webhook_secret_encrypted
      ? decryptConnectionSecret(
          selectedRow.webhook_secret_encrypted,
          makeCtx("webhook_secret")
        ).plainText
      : appWebhookSecret!;

    PaymentInvariants.assertSandboxOnlyMode(selectedRow.environment, accessToken);

    return {
      id: selectedRow.id,
      publicId: selectedRow.public_id ?? null,
      tenantId: selectedRow.tenant_id,
      storeId: selectedRow.store_id,
      provider: selectedRow.provider as RetailPaymentProviderName,
      environment: selectedRow.environment as RetailPaymentEnvironment,
      status: selectedRow.status as RetailPaymentConnectionStatus,
      connectionMode: (selectedRow.connection_mode as RetailPaymentConnectionMode) || "manual",
      authorizationState: selectedRow.authorization_state as RetailPaymentAuthorizationState | undefined,
      tokenExpiresAt: selectedRow.token_expires_at ?? null,
      sellerAccountId: selectedRow.seller_account_id,
      sellerAccountLabel: selectedRow.seller_account_label ?? selectedRow.seller_account_id,
      accessToken,
      webhookSecret,
    };
  }

  /**
   * Auxiliar interno (service_role) para localizar o pagamento alvo de um webhook
   */
  private static async locateTargetPaymentForWebhook(
    admin: AppSupabaseClient,
    params: {
      providerName: RetailPaymentProviderName;
      externalPaymentId: string;
      hintTenantId?: string;
      hintOrderId?: string;
      hintConnectionId?: string;
    }
  ): Promise<{
    id: string;
    tenant_id: string;
    store_id: string;
    order_id: string;
    connection_id: string | null;
    provider: string;
    environment: string;
    seller_account_id: string;
    external_reference: string;
  }> {
    const columns =
      "id, tenant_id, store_id, order_id, connection_id, provider, environment, seller_account_id, external_reference";

    const { data: byExtId } = await admin
      .from("retail_payments")
      .select(columns)
      .eq("provider", params.providerName)
      .eq("external_payment_id", params.externalPaymentId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (byExtId) {
      return byExtId;
    }

    if (params.hintTenantId && params.hintOrderId) {
      let hintedQuery = admin
        .from("retail_payments")
        .select(columns)
        .eq("tenant_id", params.hintTenantId)
        .eq("order_id", params.hintOrderId)
        .eq("provider", params.providerName);

      if (params.hintConnectionId) {
        hintedQuery = hintedQuery.eq("connection_id", params.hintConnectionId);
      }

      const { data: hinted } = await hintedQuery
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (hinted) {
        return hinted;
      }
    }

    throw new NotFoundError("Transação correspondente ao webhook não localizada.");
  }
}
