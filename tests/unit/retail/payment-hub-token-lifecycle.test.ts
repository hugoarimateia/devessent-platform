import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptConnectionSecretForStorage } from "@/modules/retail/payments";

const VALID_HEX_KEY =
  "a4f9c2e81b70d356e94a1c820f6b7d39c58e2a14d7f09362b84c5e17a3d9f062";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const STORE_ID = "22222222-2222-4222-8222-222222222222";
const CONN_ID = "33333333-3333-4333-8333-333333333333";

const ORIGINAL_ENV = { ...process.env };

vi.mock("@/core/audit/services/audit-service", () => ({
  AuditService: {
    recordEvent: vi.fn().mockResolvedValue(undefined),
  },
}));

function buildConnContext(field: "access_token" | "refresh_token") {
  return {
    tenantId: TENANT_ID,
    storeId: STORE_ID,
    connectionId: CONN_ID,
    provider: "mercado_pago" as const,
    environment: "sandbox" as const,
    field,
  };
}

function makeEncryptedPair(access = "TEST-access-v1", refresh = "TG-refresh-v1") {
  return {
    accessEnc: encryptConnectionSecretForStorage(access, buildConnContext("access_token"))
      .ciphertext,
    refreshEnc: encryptConnectionSecretForStorage(refresh, buildConnContext("refresh_token"))
      .ciphertext,
  };
}

function createMockAdmin(connRow: Record<string, unknown>, rpcImpl?: ReturnType<typeof vi.fn>) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: vi.fn().mockResolvedValue({ data: connRow, error: null }),
  };
  return {
    from: vi.fn(() => chain),
    rpc: rpcImpl ?? vi.fn(),
  };
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = VALID_HEX_KEY;
  process.env.PAYMENT_VAULT_WRITE_FORMAT = "v1";
  process.env.MERCADO_PAGO_OAUTH_ENABLED = "true";
  process.env.MERCADO_PAGO_OAUTH_CLIENT_ID = "1234567890123456";
  process.env.MERCADO_PAGO_OAUTH_CLIENT_SECRET = "retail-secret-1234567890";
  process.env.MERCADO_PAGO_OAUTH_REDIRECT_URI =
    "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback";
  process.env.MERCADO_PAGO_OAUTH_SANDBOX_MODE = "true";
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("Phase 02.3 — Token Refresh Lease, Rotação & Refresh Inconclusive", () => {
  it("reutiliza token válido sem acionar refresh quando fora da janela de expiração", async () => {
    const { MerchantOAuthService } = await import(
      "@/modules/retail/services/merchant-oauth-service"
    );
    const { accessEnc, refreshEnc } = makeEncryptedPair("TEST-still-valid-token", "TG-refresh-v1");
    const farFuture = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    const admin = createMockAdmin({
      id: CONN_ID,
      tenant_id: TENANT_ID,
      store_id: STORE_ID,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      authorization_state: "authorized",
      connection_mode: "oauth",
      seller_account_id: "55667788",
      access_token_encrypted: accessEnc,
      refresh_token_encrypted: refreshEnc,
      token_expires_at: farFuture,
      credential_version: 1,
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await MerchantOAuthService.ensureFreshOAuthAccessToken({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      admin: admin as any,
      connectionId: CONN_ID,
      tenantId: TENANT_ID,
    });

    expect(res.outcome).toBe("fresh");
    expect(res.accessToken).toBe("TEST-still-valid-token");
    expect(res.credentialVersion).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("adquire lease, rotaciona refresh_token e persiste nova versão da credencial", async () => {
    const { MerchantOAuthService } = await import(
      "@/modules/retail/services/merchant-oauth-service"
    );
    const { accessEnc, refreshEnc } = makeEncryptedPair("TEST-expiring-token", "TG-refresh-v1");
    const expiringSoon = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const rpcSpy = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          acquired: true,
          credentialVersion: 1,
          storeId: STORE_ID,
          provider: "mercado_pago",
          environment: "sandbox",
          accessTokenEncrypted: accessEnc,
          refreshTokenEncrypted: refreshEnc,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: CONN_ID,
          status: "connected",
          authorizationState: "authorized",
          credentialVersion: 2,
          tokenExpiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
        },
        error: null,
      });

    const admin = createMockAdmin(
      {
        id: CONN_ID,
        tenant_id: TENANT_ID,
        store_id: STORE_ID,
        provider: "mercado_pago",
        environment: "sandbox",
        status: "connected",
        authorization_state: "authorized",
        connection_mode: "oauth",
        seller_account_id: "55667788",
        access_token_encrypted: accessEnc,
        refresh_token_encrypted: refreshEnc,
        token_expires_at: expiringSoon,
        credential_version: 1,
      },
      rpcSpy
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "TEST-rotated-access-v2",
          refresh_token: "TG-rotated-refresh-v2",
          expires_in: 15552000,
          token_type: "bearer",
          scope: "read write offline_access",
          user_id: 55667788,
        }),
        { status: 200 }
      )
    );

    const res = await MerchantOAuthService.ensureFreshOAuthAccessToken({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      admin: admin as any,
      connectionId: CONN_ID,
      tenantId: TENANT_ID,
    });

    expect(res.outcome).toBe("refreshed");
    expect(res.accessToken).toBe("TEST-rotated-access-v2");
    expect(res.credentialVersion).toBe(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const secondRpcArgs = rpcSpy.mock.calls[1];
    expect(secondRpcArgs[0]).toBe("complete_retail_payment_token_refresh_tx");
    expect(secondRpcArgs[1].p_outcome).toBe("succeeded");
    expect(secondRpcArgs[1].p_expected_credential_version).toBe(1);
    expect(secondRpcArgs[1].p_access_token_encrypted).toBeTruthy();
    expect(secondRpcArgs[1].p_refresh_token_encrypted).toBeTruthy();
  });

  it("marca refresh_inconclusive em falha transitória preservando tokens vigentes sem descartar rotação", async () => {
    const { MerchantOAuthService } = await import(
      "@/modules/retail/services/merchant-oauth-service"
    );
    const { accessEnc, refreshEnc } = makeEncryptedPair("TEST-still-usable", "TG-refresh-v1");
    const expiringSoon = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const rpcSpy = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          acquired: true,
          credentialVersion: 3,
          storeId: STORE_ID,
          provider: "mercado_pago",
          environment: "sandbox",
          accessTokenEncrypted: accessEnc,
          refreshTokenEncrypted: refreshEnc,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: CONN_ID,
          status: "connected",
          authorizationState: "refresh_inconclusive",
          credentialVersion: 3,
        },
        error: null,
      });

    const admin = createMockAdmin(
      {
        id: CONN_ID,
        tenant_id: TENANT_ID,
        store_id: STORE_ID,
        provider: "mercado_pago",
        environment: "sandbox",
        status: "connected",
        authorization_state: "authorized",
        connection_mode: "oauth",
        seller_account_id: "55667788",
        access_token_encrypted: accessEnc,
        refresh_token_encrypted: refreshEnc,
        token_expires_at: expiringSoon,
        credential_version: 3,
      },
      rpcSpy
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "upstream timeout" }), { status: 503 })
    );

    await expect(
      MerchantOAuthService.ensureFreshOAuthAccessToken({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        admin: admin as any,
        connectionId: CONN_ID,
        tenantId: TENANT_ID,
      })
    ).rejects.toThrow(/rotação.*incerto|REFRESH_INCONCLUSIVE|503/i);

    const commitCall = rpcSpy.mock.calls[1];
    expect(commitCall[0]).toBe("complete_retail_payment_token_refresh_tx");
    expect(commitCall[1].p_outcome).toBe("inconclusive");
    expect(commitCall[1].p_access_token_encrypted).toBeUndefined();
    expect(commitCall[1].p_refresh_token_encrypted).toBeUndefined();
  });

  it("marca reauthorization_required e bloqueia operação em invalid_grant permanente", async () => {
    const { MerchantOAuthService } = await import(
      "@/modules/retail/services/merchant-oauth-service"
    );
    const { accessEnc, refreshEnc } = makeEncryptedPair("TEST-expired", "TG-revoked-refresh");
    const alreadyExpired = new Date(Date.now() - 60 * 1000).toISOString();

    const rpcSpy = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          acquired: true,
          credentialVersion: 2,
          storeId: STORE_ID,
          provider: "mercado_pago",
          environment: "sandbox",
          accessTokenEncrypted: accessEnc,
          refreshTokenEncrypted: refreshEnc,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: CONN_ID,
          status: "expired",
          authorizationState: "reauthorization_required",
          credentialVersion: 2,
        },
        error: null,
      });

    const admin = createMockAdmin(
      {
        id: CONN_ID,
        tenant_id: TENANT_ID,
        store_id: STORE_ID,
        provider: "mercado_pago",
        environment: "sandbox",
        status: "connected",
        authorization_state: "authorized",
        connection_mode: "oauth",
        seller_account_id: "55667788",
        access_token_encrypted: accessEnc,
        refresh_token_encrypted: refreshEnc,
        token_expires_at: alreadyExpired,
        credential_version: 2,
      },
      rpcSpy
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: "invalid_grant", message: "Error validating grant" }),
        { status: 400 }
      )
    );

    await expect(
      MerchantOAuthService.ensureFreshOAuthAccessToken({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        admin: admin as any,
        connectionId: CONN_ID,
        tenantId: TENANT_ID,
      })
    ).rejects.toThrow(/expir|revogad|REAUTHORIZATION_REQUIRED/i);

    const commitCall = rpcSpy.mock.calls[1];
    expect(commitCall[1].p_outcome).toBe("revoked");
  });

  it("diagnostica testConnection() sem criar pagamento e sinaliza credential_expired em 401", async () => {
    const { MercadoPagoSandboxProvider } = await import(
      "@/modules/retail/payments/providers/mercado-pago-sandbox.provider"
    );
    const provider = new MercadoPagoSandboxProvider();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "unauthorized" }), { status: 401 })
    );

    const res = await provider.testConnection({
      tenantId: TENANT_ID,
      storeId: STORE_ID,
      connectionId: CONN_ID,
      sellerAccountId: "55667788",
      sellerAccessToken: "TEST-revoked-token",
      environment: "sandbox",
    });

    expect(res.ok).toBe(false);
    expect(res.diagnosticState).toBe("credential_expired");
    expect(res.needsReauthorization).toBe(true);
  });
});
