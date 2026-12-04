import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  buildMercadoPagoAuthorizeUrl,
  createSignedOAuthState,
  decodeAndVerifyOAuthStateSignature,
  fetchAndVerifyMercadoPagoSellerIdentity,
  generatePkceChallenge,
  getMercadoPagoOAuthPublicStatus,
  hashOAuthTokenSha256,
  resolveMercadoPagoOAuthConfig,
  resolveMercadoPagoAppWebhookSecret,
  sanitizeInternalReturnPath,
  verifyPkceChallenge,
  verifySignedOAuthState,
} from "@/modules/retail/payments";

const VALID_HEX_KEY =
  "a4f9c2e81b70d356e94a1c820f6b7d39c58e2a14d7f09362b84c5e17a3d9f062";

const ORIGINAL_ENV = { ...process.env };

function setValidOAuthEnv() {
  process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = VALID_HEX_KEY;
  process.env.MERCADO_PAGO_OAUTH_ENABLED = "true";
  process.env.MERCADO_PAGO_OAUTH_CLIENT_ID = "1234567890123456";
  process.env.MERCADO_PAGO_OAUTH_CLIENT_SECRET = "retail-secret-xyz-987654";
  process.env.MERCADO_PAGO_OAUTH_WEBHOOK_SECRET = "retail-webhook-secret-987654";
  process.env.MERCADO_PAGO_OAUTH_REDIRECT_URI =
    "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback";
  process.env.MERCADO_PAGO_OAUTH_SANDBOX_MODE = "true";
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  setValidOAuthEnv();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("Phase 02.3 — OAuth 2.0 + PKCE S256 & Fail-Closed Config", () => {
  it("gera par PKCE S256 válido e rejeita verifier divergente", () => {
    const pkce = generatePkceChallenge();
    expect(pkce.codeChallengeMethod).toBe("S256");
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeChallenge).not.toContain("=");
    expect(verifyPkceChallenge(pkce.codeVerifier, pkce.codeChallenge)).toBe(true);
    expect(verifyPkceChallenge(`${pkce.codeVerifier}-tampered`, pkce.codeChallenge)).toBe(false);
  });

  it("assina, decodifica e verifica estado OAuth single-use com proteção contra adulteração e expiração", () => {
    const pkce = generatePkceChallenge();
    const tenantId = "11111111-1111-4111-8111-111111111111";
    const storeId = "22222222-2222-4222-8222-222222222222";
    const actorUserId = "33333333-3333-4333-8333-333333333333";

    const rawState = createSignedOAuthState({
      tenantId,
      storeId,
      actorUserId,
      provider: "mercado_pago",
      codeChallenge: pkce.codeChallenge,
      ttlSeconds: 300,
    });

    expect(hashOAuthTokenSha256(rawState)).toMatch(/^[0-9a-f]{64}$/);

    const claims = decodeAndVerifyOAuthStateSignature(rawState);
    expect(claims.tenantId).toBe(tenantId);
    expect(claims.storeId).toBe(storeId);
    expect(claims.actorUserId).toBe(actorUserId);

    const verified = verifySignedOAuthState({
      rawState,
      expectedTenantId: tenantId,
      expectedActorUserId: actorUserId,
      codeVerifier: pkce.codeVerifier,
    });
    expect(verified.nonce).toBe(claims.nonce);

    // Adulteração de assinatura falha
    const [payloadPart, sigPart] = rawState.split(".");
    const tamperedSig = `${sigPart.slice(0, -1)}${sigPart.endsWith("A") ? "B" : "A"}`;
    expect(() =>
      decodeAndVerifyOAuthStateSignature(`${payloadPart}.${tamperedSig}`)
    ).toThrow(/Assinatura.*inválida/i);

    // Divergência de tenant ou usuário falha
    expect(() =>
      verifySignedOAuthState({
        rawState,
        expectedTenantId: "99999999-9999-4999-8999-999999999999",
        expectedActorUserId: actorUserId,
        codeVerifier: pkce.codeVerifier,
      })
    ).toThrow(/estabelecimento/i);

    // Estado expirado falha
    const expiredState = createSignedOAuthState({
      tenantId,
      storeId,
      actorUserId,
      provider: "mercado_pago",
      codeChallenge: pkce.codeChallenge,
      ttlSeconds: -10,
    });
    expect(() => decodeAndVerifyOAuthStateSignature(expiredState)).toThrow(/expirada/i);
  });

  it("constrói URL oficial de autorização Mercado Pago Brasil com PKCE S256", () => {
    const pkce = generatePkceChallenge();
    const url = new URL(
      buildMercadoPagoAuthorizeUrl({
        clientId: "1234567890123456",
        redirectUri:
          "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback",
        state: "state-token-abc",
        codeChallenge: pkce.codeChallenge,
      })
    );

    expect(url.origin).toBe("https://auth.mercadopago.com.br");
    expect(url.pathname).toBe("/authorization");
    expect(url.searchParams.get("client_id")).toBe("1234567890123456");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("platform_id")).toBe("mp");
    expect(url.searchParams.get("state")).toBe("state-token-abc");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.codeChallenge);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("mantém fail-closed e isolamento total de BILLING_MP_*", () => {
    delete process.env.MERCADO_PAGO_OAUTH_CLIENT_ID;
    delete process.env.MERCADO_PAGO_OAUTH_CLIENT_SECRET;
    delete process.env.MERCADO_PAGO_OAUTH_WEBHOOK_SECRET;
    process.env.BILLING_MP_APPLICATION_ID = "billing-app-999";
    process.env.BILLING_MP_WEBHOOK_SECRET = "billing-webhook-secret-999999";
    process.env.BILLING_MP_ACCESS_TOKEN = "APP_USR-99999999-0000-secret";

    const status = getMercadoPagoOAuthPublicStatus();
    expect(status.configured).toBe(false);
    expect(status.hasWebhookSecret).toBe(false);
    expect(resolveMercadoPagoAppWebhookSecret()).toBeNull();
    expect(() => resolveMercadoPagoOAuthConfig()).toThrow();

    // Reabilita só app retail e garante que redirect não-HTTPS falha
    setValidOAuthEnv();
    process.env.MERCADO_PAGO_OAUTH_REDIRECT_URI =
      "http://evil.example.com/api/retail/payments/mercado-pago/oauth/callback";
    expect(() => resolveMercadoPagoOAuthConfig()).toThrow(/HTTPS|OAUTH_NOT_CONFIGURED/i);

    // Fail-closed se sandbox_mode !== true
    setValidOAuthEnv();
    process.env.MERCADO_PAGO_OAUTH_SANDBOX_MODE = "false";
    expect(() => resolveMercadoPagoOAuthConfig()).toThrow(/FAIL-CLOSED/i);
  });

  it("sanitiza returnPath contra open redirect e CRLF injection", () => {
    expect(sanitizeInternalReturnPath("/dashboard/retail/pagamentos?tab=contas")).toBe(
      "/dashboard/retail/pagamentos?tab=contas"
    );
    expect(sanitizeInternalReturnPath("//evil.com/phish")).toBe(
      "/dashboard/retail/pagamentos?tab=contas"
    );
    expect(sanitizeInternalReturnPath("https://evil.com")).toBe(
      "/dashboard/retail/pagamentos?tab=contas"
    );
    expect(sanitizeInternalReturnPath("/dashboard/retail/pagamentos\r\nLocation: x")).toBe(
      "/dashboard/retail/pagamentos?tab=contas"
    );
    expect(sanitizeInternalReturnPath("/admin/billing")).toBe(
      "/dashboard/retail/pagamentos?tab=contas"
    );
  });

  it("exige conta MLB + tag test_user no Sandbox e rejeita conta real em /users/me", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 55667788,
          nickname: "TETE999111",
          site_id: "MLB",
          tags: ["normal", "test_user"],
        }),
        { status: 200 }
      )
    );

    const seller = await fetchAndVerifyMercadoPagoSellerIdentity({
      accessToken: "TEST-fake-access-token",
      expectedUserId: "55667788",
      environment: "sandbox",
    });
    expect(seller.sellerAccountId).toBe("55667788");
    expect(seller.isTestUser).toBe(true);
    expect(seller.siteId).toBe("MLB");

    // Conta real (sem test_user) bloqueada
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 55667788,
          nickname: "LOJA_REAL",
          site_id: "MLB",
          tags: ["normal"],
        }),
        { status: 200 }
      )
    );

    await expect(
      fetchAndVerifyMercadoPagoSellerIdentity({
        accessToken: "TEST-fake-access-token",
        environment: "sandbox",
      })
    ).rejects.toThrow(/SANDBOX_REAL_ACCOUNT_BLOCKED/);
  });

  it("protege rotas HTTP oauth/start e oauth/callback contra CSRF cross-site e vazamento em headers", async () => {
    const startRoute = await import(
      "@/app/api/retail/payments/mercado-pago/oauth/start/route"
    );

    const crossSiteGet = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/start",
      {
        method: "GET",
        headers: { "sec-fetch-site": "cross-site" },
      }
    );
    const getRes = await startRoute.GET(crossSiteGet);
    expect(getRes.status).toBe(403);
    expect(getRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(getRes.headers.get("Cache-Control")).toContain("no-store");

    const crossOriginPost = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/start",
      {
        method: "POST",
        headers: { origin: "https://attacker.example.com" },
      }
    );
    const postRes = await startRoute.POST(crossOriginPost);
    expect(postRes.status).toBe(403);
    expect(postRes.headers.get("Referrer-Policy")).toBe("no-referrer");
  });
});
