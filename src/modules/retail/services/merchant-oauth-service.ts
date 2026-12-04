import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database.types";
import type { SessionUser } from "@/core/auth/types/auth.types";
import { AuditService } from "@/core/audit/services/audit-service";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from "@/core/errors/app-error";
import { TenantService, type TenantContext } from "@/core/tenants/services/tenant-service";
import { isXamppTestMode } from "@/lib/environment/backend-mode";
import { createAdminClient } from "@/lib/supabase/admin";
import { RetailPermissionService } from "../permissions/retail-permissions";
import { PaymentInvariants } from "../domain/payment-invariants";
import {
  assertJsonStructureBounds,
  buildMercadoPagoAuthorizeUrl,
  createSignedOAuthState,
  decodeAndVerifyOAuthStateSignature,
  decryptConnectionSecret,
  encryptConnectionSecretForStorage,
  exchangeMercadoPagoAuthorizationCode,
  fetchAndVerifyMercadoPagoSellerIdentity,
  generatePkceChallenge,
  hashOAuthTokenSha256,
  MP_TOKEN_REFRESH_SAFETY_WINDOW_MS,
  paymentProviderRegistry,
  refreshMercadoPagoOAuthToken,
  resolveMercadoPagoOAuthConfig,
  sanitizeInternalReturnPath,
  verifyPkceChallenge,
  type PaymentSecretField,
} from "../payments";
import type {
  RetailPaymentAuthorizationState,
  RetailPaymentConnectionSummary,
} from "../types/retail.types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AppSupabaseClient = SupabaseClient<Database, any, any>;

function isMultiConnectionEnabled(): boolean {
  return process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED?.trim().toLowerCase() === "true";
}

export interface StartOAuthResult {
  authorizeUrl: string;
  expiresAt: string;
}

export interface OAuthCallbackOutcome {
  outcome: "succeeded" | "cancelled" | "error";
  code: string;
  returnPath: string;
  connectionId?: string | null;
}

function mapOAuthErrorToPublicCode(err: unknown): {
  resultStatus: "failed" | "blocked_stage1" | "blocked_sandbox" | "mismatch";
  publicCode: string;
} {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (msg.includes("STAGE1_CONNECTION_REPLACEMENT_BLOCKED")) {
    return { resultStatus: "blocked_stage1", publicCode: "stage1_replacement_blocked" };
  }
  if (msg.includes("STAGE1_ARCHIVED_CONNECTION_REQUIRES_STAGE2")) {
    return { resultStatus: "blocked_stage1", publicCode: "stage1_archived_blocked" };
  }
  if (msg.includes("STAGE1_SINGLE_CONNECTION_ONLY")) {
    return { resultStatus: "blocked_stage1", publicCode: "stage1_single_connection" };
  }
  if (
    msg.includes("SANDBOX_REAL_ACCOUNT_BLOCKED") ||
    msg.includes("SANDBOX_LIVE_TOKEN_BLOCKED") ||
    msg.includes("FAIL-CLOSED")
  ) {
    return { resultStatus: "blocked_sandbox", publicCode: "sandbox_account_required" };
  }
  if (msg.includes("SELLER_ACCOUNT_MISMATCH") || msg.includes("TENANT_MISMATCH") || msg.includes("ACTOR_MISMATCH")) {
    return { resultStatus: "mismatch", publicCode: "identity_mismatch" };
  }
  if (msg.includes("OAUTH_CODE_EXCHANGE_REJECTED")) {
    return { resultStatus: "failed", publicCode: "code_rejected" };
  }
  if (msg.includes("OAUTH_TOKEN_EXCHANGE_TIMEOUT") || msg.includes("UNAVAILABLE")) {
    return { resultStatus: "failed", publicCode: "provider_unavailable" };
  }
  if (msg.includes("IMMUTABLE_CONNECTION_IDENTITY")) {
    return { resultStatus: "blocked_stage1", publicCode: "immutable_identity" };
  }
  return { resultStatus: "failed", publicCode: "oauth_failed" };
}

export class MerchantOAuthService {
  /**
   * 1. Inicia autorização OAuth 2.0 + PKCE S256 para o proprietário da loja (§7, §8).
   */
  public static async startMercadoPagoAuthorization(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    returnPath?: string | null;
  }): Promise<StartOAuthResult> {
    if (
      !RetailPermissionService.hasPermission(
        params.context.role,
        "manage_store_payment_connections"
      )
    ) {
      throw new ForbiddenError(
        "Apenas o proprietário da empresa (owner) ou Platform Admin podem conectar uma conta Mercado Pago."
      );
    }

    if (params.context.status !== "active") {
      throw new ForbiddenError("Estabelecimento inativo ou suspenso não pode iniciar conexões OAuth.");
    }

    if (process.env.NODE_ENV !== "production" && isXamppTestMode()) {
      throw new ValidationError(
        "OAUTH_XAMPP_UNSUPPORTED: A conexão OAuth com o Mercado Pago requer modo Supabase e conectividade externa."
      );
    }

    const config = resolveMercadoPagoOAuthConfig();
    const safeReturnPath = sanitizeInternalReturnPath(params.returnPath);
    const admin = createAdminClient();

    const { data: storeRow, error: storeErr } = await admin
      .from("retail_stores")
      .select("id")
      .eq("tenant_id", params.context.tenantId)
      .eq("is_active", true)
      .maybeSingle();

    if (storeErr || !storeRow) {
      throw new NotFoundError("Loja Retail ativa não localizada para iniciar autorização OAuth.");
    }

    // Limpeza oportunista de estados expirados sem bloquear fluxo
    await Promise.resolve(
      admin.rpc("purge_expired_retail_payment_oauth_states_tx", {
        p_retention_hours: 24,
      })
    ).catch(() => undefined);

    const pkce = generatePkceChallenge();
    const rawState = createSignedOAuthState({
      tenantId: params.context.tenantId,
      storeId: storeRow.id,
      actorUserId: params.context.userId,
      provider: "mercado_pago",
      codeChallenge: pkce.codeChallenge,
    });
    const claims = decodeAndVerifyOAuthStateSignature(rawState);
    const stateHash = hashOAuthTokenSha256(rawState);
    const nonceHash = hashOAuthTokenSha256(claims.nonce);

    const encryptedVerifier = encryptConnectionSecretForStorage(pkce.codeVerifier, {
      tenantId: params.context.tenantId,
      storeId: storeRow.id,
      connectionId: claims.nonce,
      provider: "mercado_pago",
      environment: "sandbox",
      field: "oauth_pkce_verifier",
    });

    const expiresAtIso = new Date(claims.exp * 1000).toISOString();

    const { error: insertErr } = await admin.from("retail_payment_oauth_states").insert({
      tenant_id: params.context.tenantId,
      store_id: storeRow.id,
      actor_user_id: params.context.userId,
      provider: "mercado_pago",
      environment: "sandbox",
      state_hash: stateHash,
      nonce_hash: nonceHash,
      code_challenge: pkce.codeChallenge,
      code_verifier_encrypted: encryptedVerifier.ciphertext,
      redirect_uri: config.redirectUri,
      return_path: safeReturnPath,
      status: "pending",
      expires_at: expiresAtIso,
    });

    if (insertErr) {
      throw new ValidationError(
        `Falha ao preparar sessão temporária OAuth: ${insertErr.message}`
      );
    }

    const authorizeUrl = buildMercadoPagoAuthorizeUrl({
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      state: rawState,
      codeChallenge: pkce.codeChallenge,
    });

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: "retail.payment_oauth_started",
      resourceType: "retail_payment_oauth_state",
      resourceId: stateHash.slice(0, 32),
      metadata: {
        provider: "mercado_pago",
        environment: "sandbox",
        expiresAt: expiresAtIso,
      },
    });

    return {
      authorizeUrl,
      expiresAt: expiresAtIso,
    };
  }

  /**
   * 2. Processa retorno oficial do Mercado Pago validando state single-use, sessão, RBAC e PKCE S256 (§7, §8, §10).
   */
  public static async handleMercadoPagoCallback(params: {
    supabase: AppSupabaseClient;
    sessionUser: SessionUser;
    activeTenantCookieId?: string | null;
    query: Record<string, string | undefined>;
  }): Promise<OAuthCallbackOutcome> {
    const defaultReturn = sanitizeInternalReturnPath(null);

    try {
      assertJsonStructureBounds(params.query, {
        maxDepth: 2,
        maxKeys: 16,
        maxArrayLength: 5,
        maxStringLength: 2048,
      });
    } catch {
      return {
        outcome: "error",
        code: "invalid_callback_params",
        returnPath: defaultReturn,
      };
    }

    const rawState = params.query.state?.trim() || "";
    const code = params.query.code?.trim() || "";
    const providerError = params.query.error?.trim() || "";

    if (!rawState || rawState.length > 1500) {
      return {
        outcome: "error",
        code: providerError ? "oauth_cancelled" : "invalid_state",
        returnPath: defaultReturn,
      };
    }

    const admin = createAdminClient();
    const stateHash = hashOAuthTokenSha256(rawState);

    if (providerError) {
      try {
        const claims = decodeAndVerifyOAuthStateSignature(rawState);
        if (claims.actorUserId === params.sessionUser.id) {
          const { data: stRow } = await admin
            .from("retail_payment_oauth_states")
            .select("id, return_path")
            .eq("state_hash", stateHash)
            .maybeSingle();

          if (stRow) {
            await admin.rpc("finalize_retail_payment_oauth_state_tx", {
              p_state_id: stRow.id,
              p_result_status: "cancelled",
              p_error_code: providerError.slice(0, 48),
              p_connection_id: null,
              p_mark_cancelled: true,
            });
            await AuditService.recordEvent({
              supabase: admin,
              tenantId: claims.tenantId,
              actorUserId: params.sessionUser.id,
              action: "retail.payment_oauth_cancelled",
              resourceType: "retail_payment_oauth_state",
              resourceId: stRow.id,
              metadata: { provider: "mercado_pago", providerError: providerError.slice(0, 48) },
            });
            return {
              outcome: "cancelled",
              code: "oauth_cancelled",
              returnPath: sanitizeInternalReturnPath(stRow.return_path),
            };
          }
        }
      } catch {
        // segue retorno seguro padrão
      }

      return {
        outcome: "cancelled",
        code: "oauth_cancelled",
        returnPath: defaultReturn,
      };
    }

    if (!code || code.length > 512) {
      return {
        outcome: "error",
        code: "missing_code",
        returnPath: defaultReturn,
      };
    }

    let claims;
    try {
      claims = decodeAndVerifyOAuthStateSignature(rawState);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("expirada")) {
        // Limpa estado expirado no banco caso ainda esteja pendente
        const { data: expRow } = await admin
          .from("retail_payment_oauth_states")
          .select("id, actor_user_id, return_path")
          .eq("state_hash", stateHash)
          .maybeSingle();
        if (expRow && expRow.actor_user_id === params.sessionUser.id) {
          await admin.rpc("claim_retail_payment_oauth_state_tx", {
            p_state_hash: stateHash,
            p_actor_user_id: params.sessionUser.id,
            p_expected_tenant_id: null,
          });
          return {
            outcome: "error",
            code: "state_expired",
            returnPath: sanitizeInternalReturnPath(expRow.return_path),
          };
        }
        return { outcome: "error", code: "state_expired", returnPath: defaultReturn };
      }
      return { outcome: "error", code: "invalid_state", returnPath: defaultReturn };
    }

    if (claims.actorUserId !== params.sessionUser.id) {
      return {
        outcome: "error",
        code: "actor_mismatch",
        returnPath: defaultReturn,
      };
    }

    const cookieTenant = params.activeTenantCookieId?.trim();
    if (
      cookieTenant &&
      /^[0-9a-f-]{36}$/i.test(cookieTenant) &&
      cookieTenant.toLowerCase() !== claims.tenantId.toLowerCase()
    ) {
      return {
        outcome: "error",
        code: "tenant_mismatch",
        returnPath: defaultReturn,
      };
    }

    // Revalida permissão atual no banco (detecta rebaixamento de owner durante o fluxo OAuth)
    let context: TenantContext;
    try {
      context = await TenantService.resolveTenantContext(
        params.supabase,
        params.sessionUser.id,
        claims.tenantId
      );
      RetailPermissionService.assertPermission(
        context.role,
        "manage_store_payment_connections"
      );
    } catch {
      return {
        outcome: "error",
        code: "permission_revoked",
        returnPath: defaultReturn,
      };
    }

    // Consumo atômico single-use no PostgreSQL (protegido contra replay e corrida paralela)
    const { data: claimData, error: claimErr } = await admin.rpc(
      "claim_retail_payment_oauth_state_tx",
      {
        p_state_hash: stateHash,
        p_actor_user_id: params.sessionUser.id,
        p_expected_tenant_id: context.tenantId,
      }
    );

    if (claimErr || !claimData) {
      return {
        outcome: "error",
        code: "state_claim_failed",
        returnPath: defaultReturn,
      };
    }

    const claim = claimData as {
      claimed?: boolean;
      reason?: string;
      id?: string;
      tenantId?: string;
      storeId?: string;
      actorUserId?: string;
      provider?: string;
      environment?: string;
      codeChallenge?: string;
      codeVerifierEncrypted?: string | null;
      redirectUri?: string;
      returnPath?: string;
    };

    const safeReturnPath = sanitizeInternalReturnPath(claim.returnPath);

    if (!claim.claimed || !claim.id) {
      const reasonMap: Record<string, string> = {
        OAUTH_STATE_NOT_FOUND: "invalid_state",
        OAUTH_STATE_CANCELLED: "oauth_cancelled",
        OAUTH_STATE_ALREADY_CONSUMED: "state_reused",
        OAUTH_STATE_EXPIRED: "state_expired",
        OAUTH_STATE_ACTOR_MISMATCH: "actor_mismatch",
        OAUTH_STATE_TENANT_MISMATCH: "tenant_mismatch",
      };
      return {
        outcome: "error",
        code: reasonMap[claim.reason || ""] || "invalid_state",
        returnPath: safeReturnPath,
      };
    }

    try {
      const config = resolveMercadoPagoOAuthConfig();

      if (!claim.codeVerifierEncrypted || claim.storeId !== claims.storeId) {
        throw new ForbiddenError("OAUTH_PKCE_STATE_INCOMPLETE: Estado PKCE incompleto ou divergente.");
      }

      const decryptedVerifier = decryptConnectionSecret(claim.codeVerifierEncrypted, {
        tenantId: context.tenantId,
        storeId: claim.storeId,
        connectionId: claims.nonce,
        provider: "mercado_pago",
        environment: "sandbox",
        field: "oauth_pkce_verifier",
      });

      if (!verifyPkceChallenge(decryptedVerifier.plainText, claims.codeChallenge)) {
        throw new ForbiddenError("OAUTH_PKCE_MISMATCH: Falha na validação criptográfica PKCE.");
      }

      const tokens = await exchangeMercadoPagoAuthorizationCode({
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        code,
        redirectUri: claim.redirectUri || config.redirectUri,
        codeVerifier: decryptedVerifier.plainText,
        environment: "sandbox",
      });

      const verifiedSeller = await fetchAndVerifyMercadoPagoSellerIdentity({
        accessToken: tokens.accessToken,
        expectedUserId: tokens.sellerUserId,
        environment: "sandbox",
      });

      const persisted = await MerchantOAuthService.persistAuthorizedMercadoPagoConnection({
        supabase: params.supabase,
        admin,
        context,
        storeId: claim.storeId,
        oauthAppId: config.clientId,
        sellerAccountId: verifiedSeller.sellerAccountId,
        sellerAccountLabel: verifiedSeller.sellerAccountLabel,
        publicKey: tokens.publicKey,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAtIso: tokens.tokenExpiresAtIso,
        scopes: tokens.scopes,
      });

      await admin.rpc("finalize_retail_payment_oauth_state_tx", {
        p_state_id: claim.id,
        p_result_status: "succeeded",
        p_error_code: null,
        p_connection_id: persisted.id,
        p_mark_cancelled: false,
      });

      return {
        outcome: "succeeded",
        code: persisted.reconnected ? "reconnected" : "connected",
        returnPath: safeReturnPath,
        connectionId: persisted.id,
      };
    } catch (err) {
      const mapped = mapOAuthErrorToPublicCode(err);
      await admin.rpc("finalize_retail_payment_oauth_state_tx", {
        p_state_id: claim.id,
        p_result_status: mapped.resultStatus,
        p_error_code: mapped.publicCode,
        p_connection_id: null,
        p_mark_cancelled: false,
      });

      await AuditService.recordEvent({
        supabase: admin,
        tenantId: context.tenantId,
        actorUserId: params.sessionUser.id,
        action: "retail.payment_oauth_failed",
        resourceType: "retail_payment_oauth_state",
        resourceId: claim.id,
        metadata: {
          provider: "mercado_pago",
          environment: "sandbox",
          errorCode: mapped.publicCode,
        },
      });

      return {
        outcome: "error",
        code: mapped.publicCode,
        returnPath: safeReturnPath,
      };
    }
  }

  /**
   * 3. Persiste credenciais OAuth respeitando Stage 1 (000016+000018), identidade histórica e vault v1/v2.
   */
  public static async persistAuthorizedMercadoPagoConnection(params: {
    supabase: AppSupabaseClient;
    admin: AppSupabaseClient;
    context: TenantContext;
    storeId: string;
    oauthAppId: string;
    sellerAccountId: string;
    sellerAccountLabel: string;
    publicKey: string | null;
    accessToken: string;
    refreshToken: string | null;
    tokenExpiresAtIso: string;
    scopes: string[];
  }): Promise<{ id: string; publicId: string; reconnected: boolean }> {
    PaymentInvariants.assertSandboxOnlyMode("sandbox", params.accessToken);
    if (params.refreshToken) {
      PaymentInvariants.assertSandboxOnlyMode("sandbox", params.refreshToken);
    }

    const { data: existingCandidates, error: candErr } = await params.admin
      .from("retail_payment_connections")
      .select(
        "id, public_id, provider, environment, status, seller_account_id, archived_at, credential_version"
      )
      .eq("tenant_id", params.context.tenantId)
      .eq("store_id", params.storeId);

    if (candErr) {
      throw new ValidationError(
        `Falha ao verificar conexões existentes da loja: ${candErr.message}`
      );
    }

    const allCandidates = existingCandidates ?? [];
    const nonArchived = allCandidates.filter(
      (c) => !c.archived_at && c.status !== "archived"
    );
    const matchingSlot = nonArchived.find(
      (c) => c.provider === "mercado_pago" && c.environment === "sandbox"
    );

    if (
      !isMultiConnectionEnabled() &&
      allCandidates.some((c) => Boolean(c.archived_at) || c.status === "archived")
    ) {
      throw new ConflictError(
        "STAGE1_ARCHIVED_CONNECTION_REQUIRES_STAGE2: Esta loja possui histórico financeiro arquivado; ative a Stage 2 (migration 000017) para conectar uma nova conta sem perder a trilha histórica."
      );
    }

    if (
      !isMultiConnectionEnabled() &&
      nonArchived.some(
        (c) => c.provider !== "mercado_pago" || c.environment !== "sandbox"
      )
    ) {
      throw new ConflictError(
        "STAGE1_SINGLE_CONNECTION_ONLY: Múltiplas conexões simultâneas estão desabilitadas em Stage 1."
      );
    }

    let archivePriorId: string | null = null;
    if (
      matchingSlot &&
      matchingSlot.seller_account_id &&
      matchingSlot.seller_account_id !== params.sellerAccountId
    ) {
      const { count: historicalCount, error: histErr } = await params.admin
        .from("retail_payments")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", params.context.tenantId)
        .eq("connection_id", matchingSlot.id);

      if (histErr) {
        throw new ValidationError(
          `Falha ao verificar histórico de pagamentos da conexão: ${histErr.message}`
        );
      }

      if ((historicalCount ?? 0) > 0) {
        if (!isMultiConnectionEnabled()) {
          throw new ConflictError(
            "STAGE1_CONNECTION_REPLACEMENT_BLOCKED: A conta autorizada pertence a outro titular Mercado Pago e a loja possui pagamentos históricos vinculados à conta anterior. Em Stage 1, reconecte a mesma conta original ou aguarde a ativação da Stage 2 (migration 000017)."
          );
        }
        archivePriorId = matchingSlot.id;
      }
    }

    const willInsert = !matchingSlot || Boolean(archivePriorId);
    const connectionId = willInsert ? randomUUID() : matchingSlot!.id;
    const nextVersion = willInsert ? 1 : Number(matchingSlot?.credential_version || 1) + 1;

    const buildCtx = (field: PaymentSecretField) => ({
      tenantId: params.context.tenantId,
      storeId: params.storeId,
      connectionId,
      provider: "mercado_pago",
      environment: "sandbox",
      field,
    });

    const encAccess = encryptConnectionSecretForStorage(
      params.accessToken,
      buildCtx("access_token")
    );
    const encRefresh = params.refreshToken
      ? encryptConnectionSecretForStorage(params.refreshToken, buildCtx("refresh_token"))
      : null;

    if (archivePriorId) {
      const { error: archErr } = await params.admin.rpc(
        "deactivate_retail_payment_connection_tx",
        {
          p_tenant_id: params.context.tenantId,
          p_connection_id: archivePriorId,
          p_mode: "archive",
          p_actor_user_id: params.context.userId,
        }
      );
      if (archErr) {
        throw new ValidationError(`Falha ao arquivar conexão anterior: ${archErr.message}`);
      }
    }

    const mpProvider = paymentProviderRegistry.resolve("mercado_pago", "sandbox");
    const capabilities = mpProvider.getCapabilities();
    const nowIso = new Date().toISOString();

    const basePayload = {
      id: connectionId,
      tenant_id: params.context.tenantId,
      store_id: params.storeId,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      authorization_state: "authorized",
      connection_mode: "oauth",
      key_version: encAccess.keyVersion,
      key_id: encAccess.keyId,
      credential_version: nextVersion,
      oauth_app_id: params.oauthAppId,
      scopes: params.scopes,
      capabilities_snapshot: capabilities as unknown as Json,
      seller_account_id: params.sellerAccountId,
      seller_account_label: params.sellerAccountLabel,
      public_key: params.publicKey,
      access_token_encrypted: encAccess.ciphertext,
      refresh_token_encrypted: encRefresh ? encRefresh.ciphertext : null,
      webhook_secret_encrypted: null,
      token_expires_at: params.tokenExpiresAtIso,
      refresh_lock_token: null,
      refresh_lock_expires_at: null,
      last_refresh_error_code: null,
      connected_by_user_id: params.context.userId,
      connected_at: nowIso,
      disconnected_at: null,
      revoked_at: null,
      revocation_source: null,
      archived_at: null,
      last_error_code: null,
      last_verified_at: nowIso,
    };

    const writeRes = !willInsert
      ? await params.admin
          .from("retail_payment_connections")
          .update(basePayload)
          .eq("id", connectionId)
          .eq("tenant_id", params.context.tenantId)
          .select("id, public_id")
          .single()
      : await params.admin
          .from("retail_payment_connections")
          .insert(basePayload)
          .select("id, public_id")
          .single();

    if (writeRes.error) {
      if (writeRes.error.code === "23505") {
        throw new ConflictError(
          "CONCURRENT_CONNECTION_SLOT_CONFLICT: Já existe uma conexão OAuth ativa concorrente para esta loja."
        );
      }
      if (writeRes.error.message?.includes("IMMUTABLE_CONNECTION_IDENTITY")) {
        throw new ConflictError(
          "STAGE1_CONNECTION_REPLACEMENT_BLOCKED: Não é permitido alterar a titularidade de uma conexão com pagamentos históricos."
        );
      }
      throw new ValidationError(
        `Falha ao salvar conexão OAuth do Mercado Pago: ${writeRes.error.message}`
      );
    }

    // Garante roteamento Checkout Hospedado ativo caso ainda não haja rota configurada
    const { data: currentRouting } = await params.admin
      .from("retail_payment_routing_configs")
      .select("hosted_checkout_connection_id, hosted_checkout_enabled")
      .eq("tenant_id", params.context.tenantId)
      .eq("store_id", params.storeId)
      .maybeSingle();

    if (
      !currentRouting ||
      !currentRouting.hosted_checkout_connection_id ||
      archivePriorId === currentRouting.hosted_checkout_connection_id
    ) {
      await params.admin.rpc("upsert_retail_payment_routing_config", {
        p_tenant_id: params.context.tenantId,
        p_pix_connection_id: null,
        p_card_connection_id: null,
        p_hosted_checkout_connection_id: connectionId,
        p_pix_enabled: false,
        p_card_enabled: false,
        p_hosted_checkout_enabled: true,
        p_max_installments: 1,
        p_interest_payer_policy: "buyer_pays",
        p_installments_without_interest_max: 1,
        p_actor_user_id: params.context.userId,
      });
    }

    const reconnected = !willInsert;

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: reconnected
        ? "retail.payment_oauth_reconnected"
        : "retail.payment_oauth_connected",
      resourceType: "retail_payment_connection",
      resourceId: connectionId,
      metadata: {
        provider: "mercado_pago",
        environment: "sandbox",
        sellerAccountId: params.sellerAccountId,
        credentialVersion: nextVersion,
        keyVersion: encAccess.keyVersion,
        scopes: params.scopes,
        publicId: writeRes.data.public_id,
      },
    });

    return {
      id: writeRes.data.id,
      publicId: writeRes.data.public_id,
      reconnected,
    };
  }

  /**
   * 4. Garante access_token OAuth válido com margem de 7 dias, lease durável no banco,
   *    controle otimista credential_version e proteção contra falhas inconclusivas (§12).
   */
  public static async ensureFreshOAuthAccessToken(params: {
    admin: AppSupabaseClient;
    connectionId: string;
    tenantId: string;
    forceRefresh?: boolean;
    waitRetries?: number;
    actorUserId?: string | null;
  }): Promise<{
    accessToken: string;
    refreshed: boolean;
    outcome: "fresh" | "refreshed" | "reused_after_peer_refresh";
    tokenExpiresAt: string | null;
    credentialVersion: number;
  }> {
    const { data: conn, error } = await params.admin
      .from("retail_payment_connections")
      .select(
        "id, tenant_id, store_id, provider, environment, status, authorization_state, connection_mode, seller_account_id, access_token_encrypted, refresh_token_encrypted, token_expires_at, credential_version"
      )
      .eq("id", params.connectionId)
      .eq("tenant_id", params.tenantId)
      .maybeSingle();

    if (error || !conn) {
      throw new NotFoundError("Conexão financeira não localizada para renovação de token.");
    }

    const decryptCurrentAccess = (): string => {
      if (!conn.access_token_encrypted) {
        throw new ConflictError(
          "HISTORICAL_CONNECTION_CREDENTIALS_REVOKED: Credencial de acesso indisponível; reconecte a conta."
        );
      }
      return decryptConnectionSecret(conn.access_token_encrypted, {
        tenantId: conn.tenant_id,
        storeId: conn.store_id,
        connectionId: conn.id,
        provider: conn.provider,
        environment: conn.environment,
        field: "access_token",
      }).plainText;
    };

    if (conn.connection_mode !== "oauth") {
      return {
        accessToken: decryptCurrentAccess(),
        refreshed: false,
        outcome: "fresh",
        tokenExpiresAt: conn.token_expires_at,
        credentialVersion: Number(conn.credential_version || 1),
      };
    }

    const authState = conn.authorization_state as RetailPaymentAuthorizationState;
    if (authState === "refresh_inconclusive") {
      throw new ConflictError(
        "REFRESH_INCONCLUSIVE_RECONNECT_REQUIRED: Uma tentativa anterior de renovação terminou de forma inconclusiva. Para evitar perda de sincronização do refresh token, reconecte sua conta Mercado Pago."
      );
    }

    if (
      authState === "revoked_remote" ||
      authState === "reauthorization_required" ||
      authState === "disconnected_local" ||
      authState === "archived" ||
      conn.status === "archived"
    ) {
      throw new ConflictError(
        "REAUTHORIZATION_REQUIRED: A conexão OAuth exige nova autorização do proprietário no Mercado Pago."
      );
    }

    const expiresMs = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
    const isWithinSafetyWindow =
      !expiresMs || expiresMs - Date.now() <= MP_TOKEN_REFRESH_SAFETY_WINDOW_MS;

    if (!params.forceRefresh && !isWithinSafetyWindow && conn.access_token_encrypted) {
      return {
        accessToken: decryptCurrentAccess(),
        refreshed: false,
        outcome: "fresh",
        tokenExpiresAt: conn.token_expires_at,
        credentialVersion: Number(conn.credential_version || 1),
      };
    }

    const leaseToken = randomUUID();
    const { data: leaseRaw, error: leaseErr } = await params.admin.rpc(
      "acquire_retail_payment_token_refresh_lease_tx",
      {
        p_connection_id: conn.id,
        p_tenant_id: conn.tenant_id,
        p_lease_token: leaseToken,
        p_lease_seconds: 45,
      }
    );

    if (leaseErr) {
      throw new ValidationError(
        `Falha ao coordenar renovação de credencial OAuth: ${leaseErr.message}`
      );
    }

    const lease = (leaseRaw ?? {}) as {
      acquired?: boolean;
      reason?: string;
      credentialVersion?: number;
      storeId?: string;
      provider?: string;
      environment?: string;
      refreshTokenEncrypted?: string | null;
    };

    if (!lease.acquired) {
      if (lease.reason === "REFRESH_IN_PROGRESS") {
        const retries = Math.max(0, Math.min(4, params.waitRetries ?? 2));
        const priorVer = Number(lease.credentialVersion || conn.credential_version || 1);
        for (let attempt = 0; attempt < retries; attempt++) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          const { data: reread } = await params.admin
            .from("retail_payment_connections")
            .select(
              "id, tenant_id, store_id, provider, environment, authorization_state, access_token_encrypted, token_expires_at, credential_version"
            )
            .eq("id", conn.id)
            .eq("tenant_id", conn.tenant_id)
            .maybeSingle();

          if (
            reread &&
            Number(reread.credential_version || 1) > priorVer &&
            reread.access_token_encrypted &&
            reread.authorization_state === "authorized"
          ) {
            const dec = decryptConnectionSecret(reread.access_token_encrypted, {
              tenantId: reread.tenant_id,
              storeId: reread.store_id,
              connectionId: reread.id,
              provider: reread.provider,
              environment: reread.environment,
              field: "access_token",
            });
            return {
              accessToken: dec.plainText,
              refreshed: false,
              outcome: "reused_after_peer_refresh",
              tokenExpiresAt: reread.token_expires_at,
              credentialVersion: Number(reread.credential_version),
            };
          }
        }
        throw new ServiceUnavailableError(
          "TOKEN_REFRESH_IN_PROGRESS: Outra requisição já está renovando a credencial OAuth desta loja. Tente novamente em instantes."
        );
      }

      if (lease.reason === "REFRESH_INCONCLUSIVE_RECONNECT_REQUIRED") {
        throw new ConflictError(
          "REFRESH_INCONCLUSIVE_RECONNECT_REQUIRED: Reconecte a conta Mercado Pago para restaurar tokens após falha inconclusiva."
        );
      }

      if (lease.reason === "REAUTHORIZATION_REQUIRED" || lease.reason === "MISSING_REFRESH_TOKEN") {
        throw new ConflictError(
          "REAUTHORIZATION_REQUIRED: Refresh token ausente ou revogado. É necessária nova autorização."
        );
      }

      throw new ConflictError(
        `TOKEN_REFRESH_BLOCKED: Renovação indisponível (${lease.reason || "inactive"}).`
      );
    }

    const expectedVersion = Number(lease.credentialVersion || conn.credential_version || 1);

    let oauthConfig;
    try {
      oauthConfig = resolveMercadoPagoOAuthConfig();
    } catch (cfgErr) {
      await params.admin.rpc("complete_retail_payment_token_refresh_tx", {
        p_connection_id: conn.id,
        p_tenant_id: conn.tenant_id,
        p_lease_token: leaseToken,
        p_expected_credential_version: expectedVersion,
        p_outcome: "transient_pre_send",
        p_error_code: "OAUTH_CONFIG_UNAVAILABLE",
      });
      throw cfgErr;
    }

    const decryptedRefresh = decryptConnectionSecret(lease.refreshTokenEncrypted!, {
      tenantId: conn.tenant_id,
      storeId: conn.store_id,
      connectionId: conn.id,
      provider: conn.provider,
      environment: conn.environment,
      field: "refresh_token",
    });

    const refreshRes = await refreshMercadoPagoOAuthToken({
      clientId: oauthConfig.clientId,
      clientSecret: oauthConfig.clientSecret,
      refreshToken: decryptedRefresh.plainText,
      environment: "sandbox",
    });

    if (refreshRes.outcome === "succeeded") {
      const makeCtx = (field: PaymentSecretField) => ({
        tenantId: conn.tenant_id,
        storeId: conn.store_id,
        connectionId: conn.id,
        provider: conn.provider,
        environment: conn.environment,
        field,
      });

      const encAccess = encryptConnectionSecretForStorage(
        refreshRes.tokens.accessToken,
        makeCtx("access_token")
      );
      const encRotatedRefresh = refreshRes.tokens.refreshToken
        ? encryptConnectionSecretForStorage(
            refreshRes.tokens.refreshToken,
            makeCtx("refresh_token")
          )
        : null;

      const { error: compErr } = await params.admin.rpc(
        "complete_retail_payment_token_refresh_tx",
        {
          p_connection_id: conn.id,
          p_tenant_id: conn.tenant_id,
          p_lease_token: leaseToken,
          p_expected_credential_version: expectedVersion,
          p_outcome: "succeeded",
          p_access_token_encrypted: encAccess.ciphertext,
          p_refresh_token_encrypted: encRotatedRefresh?.ciphertext ?? null,
          p_token_expires_at: refreshRes.tokens.tokenExpiresAtIso,
          p_key_version: encAccess.keyVersion,
          p_key_id: encAccess.keyId,
          p_scopes: refreshRes.tokens.scopes,
          p_error_code: null,
        }
      );

      if (compErr) {
        throw new ConflictError(
          `Falha ao persistir tokens renovados com segurança: ${compErr.message}`
        );
      }

      await AuditService.recordEvent({
        supabase: params.admin,
        tenantId: conn.tenant_id,
        actorUserId: params.actorUserId ?? null,
        action: "retail.payment_oauth_token_refreshed",
        resourceType: "retail_payment_connection",
        resourceId: conn.id,
        metadata: {
          provider: conn.provider,
          credentialVersion: expectedVersion + 1,
          tokenExpiresAt: refreshRes.tokens.tokenExpiresAtIso,
        },
      });

      return {
        accessToken: refreshRes.tokens.accessToken,
        refreshed: true,
        outcome: "refreshed",
        tokenExpiresAt: refreshRes.tokens.tokenExpiresAtIso,
        credentialVersion: expectedVersion + 1,
      };
    }

    await params.admin.rpc("complete_retail_payment_token_refresh_tx", {
      p_connection_id: conn.id,
      p_tenant_id: conn.tenant_id,
      p_lease_token: leaseToken,
      p_expected_credential_version: expectedVersion,
      p_outcome: refreshRes.outcome,
      p_error_code: refreshRes.errorCode,
    });

    await AuditService.recordEvent({
      supabase: params.admin,
      tenantId: conn.tenant_id,
      actorUserId: params.actorUserId ?? null,
      action:
        refreshRes.outcome === "inconclusive"
          ? "retail.payment_oauth_refresh_inconclusive"
          : "retail.payment_oauth_refresh_failed",
      resourceType: "retail_payment_connection",
      resourceId: conn.id,
      metadata: {
        provider: conn.provider,
        outcome: refreshRes.outcome,
        errorCode: refreshRes.errorCode,
      },
    });

    if (refreshRes.outcome === "transient_pre_send") {
      throw new ServiceUnavailableError(refreshRes.message);
    }

    throw new ConflictError(refreshRes.message);
  }

  /**
   * 5. Renovação manual acionada pelo Owner / Platform Admin na UI de Contas Financeiras (§12).
   */
  public static async manualRefreshStoreConnection(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    connectionId: string;
  }): Promise<{
    connectionId: string;
    tokenExpiresAt: string | null;
    credentialVersion: number;
  }> {
    RetailPermissionService.assertPermission(
      params.context.role,
      "manage_store_payment_connections"
    );

    const admin = createAdminClient();
    const res = await MerchantOAuthService.ensureFreshOAuthAccessToken({
      admin,
      connectionId: params.connectionId,
      tenantId: params.context.tenantId,
      forceRefresh: true,
      waitRetries: 2,
      actorUserId: params.context.userId,
    });

    return {
      connectionId: params.connectionId,
      tokenExpiresAt: res.tokenExpiresAt,
      credentialVersion: res.credentialVersion,
    };
  }

  /**
   * 6. Pausar/Reativar novas cobranças sem desconectar ou apagar credenciais (§13).
   */
  public static async toggleHostedCheckoutPause(params: {
    supabase: AppSupabaseClient;
    context: TenantContext;
    connectionId: string;
    paused: boolean;
  }): Promise<RetailPaymentConnectionSummary | null> {
    RetailPermissionService.assertPermission(params.context.role, "manage_payment_routing");

    const admin = createAdminClient();
    const { data: connRow } = await admin
      .from("retail_payment_connections")
      .select("id, status, archived_at")
      .eq("id", params.connectionId)
      .eq("tenant_id", params.context.tenantId)
      .maybeSingle();

    if (!connRow || connRow.archived_at || connRow.status !== "connected") {
      throw new ConflictError(
        "Apenas conexões ativas podem ter novas cobranças pausadas ou reativadas."
      );
    }

    const { error: rpcErr } = await params.supabase.rpc(
      "upsert_retail_payment_routing_config",
      {
        p_tenant_id: params.context.tenantId,
        p_pix_connection_id: null,
        p_card_connection_id: null,
        p_hosted_checkout_connection_id: params.paused ? null : params.connectionId,
        p_pix_enabled: false,
        p_card_enabled: false,
        p_hosted_checkout_enabled: !params.paused,
        p_max_installments: 1,
        p_interest_payer_policy: "buyer_pays",
        p_installments_without_interest_max: 1,
        p_actor_user_id: params.context.userId,
      }
    );

    if (rpcErr) {
      throw new ValidationError(
        `Não foi possível atualizar o estado operacional das cobranças: ${rpcErr.message}`
      );
    }

    await AuditService.recordEvent({
      supabase: params.supabase,
      tenantId: params.context.tenantId,
      actorUserId: params.context.userId,
      action: params.paused
        ? "retail.payment_checkout_paused"
        : "retail.payment_checkout_resumed",
      resourceType: "retail_payment_connection",
      resourceId: params.connectionId,
      metadata: { paused: params.paused },
    });

    return null;
  }
}
