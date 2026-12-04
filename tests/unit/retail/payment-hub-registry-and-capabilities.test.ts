import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALL_FALSE_CAPABILITIES,
  assertCapabilityEnabled,
  computeEffectiveConnectionCapabilities,
  isMethodSupportedByCapabilities,
  MERCADO_PAGO_CAPABILITY_PROFILE,
  MercadoPagoSandboxProvider,
  PaymentProviderRegistry,
  ProviderCapabilityNotImplementedError,
} from "@/modules/retail/payments";

describe("Phase 02.2 — PaymentProviderRegistry & PaymentProviderCapabilities", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolve provedor implementado em Sandbox e preserva MercadoPagoSandboxProvider", () => {
    const registry = new PaymentProviderRegistry();
    const mp = registry.resolve("mercado_pago", "sandbox");
    expect(mp).toBeInstanceOf(MercadoPagoSandboxProvider);
    expect(mp.providerName).toBe("mercado_pago");
    expect(mp.environment).toBe("sandbox");

    const xampp = registry.resolve("xampp_sandbox", "sandbox");
    expect(xampp.providerName).toBe("xampp_sandbox");
    expect(registry.isOperational("mercado_pago", "sandbox")).toBe(true);
    expect(registry.isOperational("mercado_pago", "production")).toBe(false);
  });

  it("rejeita provedor desconhecido e provedores futuros nao implementados", () => {
    const registry = new PaymentProviderRegistry();

    expect(() => registry.resolve("gateway_inexistente", "sandbox")).toThrow(
      /UNKNOWN_PROVIDER/i
    );

    for (const futureProvider of ["pagarme", "efi_card", "asaas_pix", "stripe"]) {
      expect(registry.isOperational(futureProvider, "sandbox")).toBe(false);
      expect(() => registry.resolve(futureProvider, "sandbox")).toThrow(
        /PROVIDER_NOT_IMPLEMENTED/i
      );
      const meta = registry.getMetadata(futureProvider);
      expect(meta?.operational).toBe(false);
      expect(meta?.capabilityProfile.implemented).toEqual(ALL_FALSE_CAPABILITIES);
    }
  });

  it("separa estritamente Sandbox vs Producao (Fail-Closed)", () => {
    const registry = new PaymentProviderRegistry();
    expect(registry.listOperationalProviders("production")).toHaveLength(0);
    expect(() => registry.resolve("mercado_pago", "production")).toThrow(/FAIL-CLOSED/i);
    expect(() =>
      registry.resolveForConnection({ provider: "mercado_pago", environment: "production" })
    ).toThrow(/FAIL-CLOSED/i);
  });

  it("diferencia capacidades teoricas do provedor de capacidades efetivamente implementadas", () => {
    expect(MERCADO_PAGO_CAPABILITY_PROFILE.theoretical.pixTransparent).toBe(true);
    expect(MERCADO_PAGO_CAPABILITY_PROFILE.theoretical.creditCardTransparent).toBe(true);
    expect(MERCADO_PAGO_CAPABILITY_PROFILE.theoretical.oauthMerchantConnect).toBe(true);
    expect(MERCADO_PAGO_CAPABILITY_PROFILE.theoretical.maxInstallments).toBe(12);

    // Phase 02.3 habilita oauthMerchantConnect e oauthTokenRefresh no provedor Mercado Pago
    const impl = MERCADO_PAGO_CAPABILITY_PROFILE.implemented;
    expect(impl.hostedCheckoutFallback).toBe(true);
    expect(impl.fullRefund).toBe(true);
    expect(impl.partialRefund).toBe(true);
    expect(impl.cancelPending).toBe(true);
    expect(impl.pixTransparent).toBe(false);
    expect(impl.creditCardTransparent).toBe(false);
    expect(impl.oauthMerchantConnect).toBe(true);
    expect(impl.oauthTokenRefresh).toBe(true);
    expect(impl.installments).toBe(false);
    expect(impl.maxInstallments).toBe(1);
  });

  it("computa capacidades efetivas da conexao bloqueando funcionalidades futuras ou desconectadas", () => {
    const impl = MERCADO_PAGO_CAPABILITY_PROFILE.implemented;

    // Tentativa de snapshot forcar pixTransparent=true nunca habilita recurso nao implementado
    const effective = computeEffectiveConnectionCapabilities(impl, {
      status: "connected",
      archivedAt: null,
      capabilitiesSnapshot: {
        pixTransparent: true,
        creditCardTransparent: true,
        installments: true,
        maxInstallments: 12,
        partialRefund: false, // Pode restringir recurso implementado
      },
    });

    expect(effective.pixTransparent).toBe(false);
    expect(effective.creditCardTransparent).toBe(false);
    expect(effective.installments).toBe(false);
    expect(effective.maxInstallments).toBe(1);
    expect(effective.hostedCheckoutFallback).toBe(true);
    expect(effective.partialRefund).toBe(false);

    // Conexao desconectada ou arquivada tem todas as capacidades zeradas
    const disconnectedCaps = computeEffectiveConnectionCapabilities(impl, {
      status: "disconnected",
    });
    expect(disconnectedCaps).toEqual(ALL_FALSE_CAPABILITIES);

    const archivedCaps = computeEffectiveConnectionCapabilities(impl, {
      status: "connected",
      archivedAt: new Date().toISOString(),
    });
    expect(archivedCaps).toEqual(ALL_FALSE_CAPABILITIES);

    expect(isMethodSupportedByCapabilities("hosted_checkout", effective)).toBe(true);
    expect(isMethodSupportedByCapabilities("pix", effective)).toBe(false);
    expect(() => assertCapabilityEnabled(effective, "pixTransparent", "mercado_pago")).toThrow(
      /CAPABILITY_UNAVAILABLE/i
    );

    const notImplErr = new ProviderCapabilityNotImplementedError("mercado_pago", "pixTransparent");
    expect(notImplErr.code).toBe("CAPABILITY_NOT_IMPLEMENTED");
  });

  it("executa testConnection() nao financeiro (zero cobrancas) em Sandbox simulado e oficial via /users/me", async () => {
    const registry = new PaymentProviderRegistry();
    const mp = registry.resolve("mercado_pago", "sandbox");

    const simRes = await mp.testConnection({
      tenantId: "10000000-0000-4000-8000-000000000001",
      storeId: "30000000-0000-4000-8000-000000000003",
      connectionId: "50000000-0000-4000-8000-000000000005",
      sellerAccountId: "MP-SELLER-01",
      sellerAccessToken: "TEST-DEVESSENT-SANDBOX-TOKEN-01",
      environment: "sandbox",
    });
    expect(simRes.ok).toBe(true);
    expect(simRes.accountMode).toBe("simulated_sandbox");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 987654321,
          site_id: "MLB",
          tags: ["test_user", "normal"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const officialRes = await mp.testConnection({
      tenantId: "10000000-0000-4000-8000-000000000001",
      storeId: "30000000-0000-4000-8000-000000000003",
      connectionId: "50000000-0000-4000-8000-000000000005",
      sellerAccountId: "987654321",
      sellerAccessToken: "TEST-OFFICIAL-SANDBOX-ACCESS-TOKEN-XYZ",
      environment: "sandbox",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.mercadopago.com/users/me");
    expect(officialRes.ok).toBe(true);
    expect(officialRes.accountMode).toBe("official_sandbox");
    expect(officialRes.verifiedSellerAccountId).toBe("987654321");
  });
});
