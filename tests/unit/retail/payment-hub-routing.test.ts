import { describe, expect, it } from "vitest";
import {
  ALL_FALSE_CAPABILITIES,
  MercadoPagoSandboxProvider,
  PaymentProviderRegistry,
  resolveRouteForPaymentMethod,
  validateRoutingConfigInput,
  type PaymentProviderCapabilities,
  type PaymentRoutingCandidateConnection,
  type RetailPaymentProvider,
  type RetailPaymentRoutingConfig,
} from "@/modules/retail/payments";

function makeTestProviderAdapter(
  providerName: "mercado_pago" | "xampp_sandbox",
  overrides: Partial<PaymentProviderCapabilities>
): RetailPaymentProvider {
  const base = new MercadoPagoSandboxProvider();
  const caps: PaymentProviderCapabilities = {
    ...ALL_FALSE_CAPABILITIES,
    ...overrides,
  };
  return {
    providerName,
    environment: "sandbox",
    getCapabilities: () => caps,
    getCapabilityProfile: () => ({ theoretical: caps, implemented: caps }),
    testConnection: (i) => base.testConnection(i),
    createPaymentSession: (i) => base.createPaymentSession(i),
    getTransaction: (p) => base.getTransaction(p),
    validateWebhookNotification: (i) => base.validateWebhookNotification(i),
    cancelPayment: (p) => base.cancelPayment(p),
    requestRefund: (i) => base.requestRefund(i),
    reconcilePayment: (p) => base.reconcilePayment(p),
  };
}

describe("Phase 02.2 — Roteamento por Modalidade & Validacao de Conexoes", () => {
  const tenantA = "10000000-0000-4000-8000-000000000001";
  const tenantB = "20000000-0000-4000-8000-000000000002";
  const storeA = "30000000-0000-4000-8000-000000000003";
  const storeOther = "30000000-0000-4000-8000-000000000099";

  const connMpDualId = "50000000-0000-4000-8000-000000000001";
  const connSecondCardId = "50000000-0000-4000-8000-000000000002";
  const connDisconnectedId = "50000000-0000-4000-8000-000000000003";
  const connOtherTenantId = "50000000-0000-4000-8000-000000000004";
  const connOtherStoreId = "50000000-0000-4000-8000-000000000005";

  const dualRegistry = new PaymentProviderRegistry().cloneForTesting();
  // Simula adapter com Pix + Hosted na conexao MP e Cartao 12x no segundo adapter de teste
  dualRegistry.registerTestAdapter(
    makeTestProviderAdapter("mercado_pago", {
      pixTransparent: true,
      hostedCheckoutFallback: true,
      creditCardTransparent: false,
      installments: false,
      maxInstallments: 1,
    })
  );
  dualRegistry.registerTestAdapter(
    makeTestProviderAdapter("xampp_sandbox", {
      pixTransparent: false,
      hostedCheckoutFallback: true,
      creditCardTransparent: true,
      installments: true,
      maxInstallments: 12,
    })
  );

  const connections: PaymentRoutingCandidateConnection[] = [
    {
      id: connMpDualId,
      tenantId: tenantA,
      storeId: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      sellerAccountId: "SELLER-MP-A",
      archivedAt: null,
    },
    {
      id: connSecondCardId,
      tenantId: tenantA,
      storeId: storeA,
      provider: "xampp_sandbox",
      environment: "sandbox",
      status: "connected",
      sellerAccountId: "SELLER-CARD-A",
      archivedAt: null,
    },
    {
      id: connDisconnectedId,
      tenantId: tenantA,
      storeId: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "disconnected",
      sellerAccountId: "SELLER-OFF",
      archivedAt: null,
    },
    {
      id: connOtherTenantId,
      tenantId: tenantB,
      storeId: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      sellerAccountId: "SELLER-B",
      archivedAt: null,
    },
    {
      id: connOtherStoreId,
      tenantId: tenantA,
      storeId: storeOther,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      sellerAccountId: "SELLER-OTHER-STORE",
      archivedAt: null,
    },
  ];

  it("permite Pix e Cartao usando a mesma conexao quando ela suporta ambas as modalidades", () => {
    const unifiedRegistry = new PaymentProviderRegistry().cloneForTesting();
    unifiedRegistry.registerTestAdapter(
      makeTestProviderAdapter("mercado_pago", {
        pixTransparent: true,
        creditCardTransparent: true,
        hostedCheckoutFallback: true,
        installments: true,
        maxInstallments: 12,
      })
    );

    const routing: RetailPaymentRoutingConfig = {
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      pixConnectionId: connMpDualId,
      cardConnectionId: connMpDualId,
      hostedCheckoutConnectionId: connMpDualId,
      pixEnabled: true,
      cardEnabled: true,
      hostedCheckoutEnabled: true,
      maxInstallments: 6,
      interestPayerPolicy: "buyer_pays",
      installmentsWithoutInterestMax: 3,
    };

    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing,
        connections,
        registry: unifiedRegistry,
      })
    ).not.toThrow();

    const pixRoute = resolveRouteForPaymentMethod({
      method: "pix",
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      routing,
      connections,
      registry: unifiedRegistry,
    });
    const cardRoute = resolveRouteForPaymentMethod({
      method: "credit_card",
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      routing,
      connections,
      registry: unifiedRegistry,
    });

    expect(pixRoute.connection.id).toBe(connMpDualId);
    expect(cardRoute.connection.id).toBe(connMpDualId);
    expect(pixRoute.failoverAllowed).toBe(false);
    expect(cardRoute.failoverAllowed).toBe(false);
  });

  it("permite Pix e Cartao por conexoes diferentes na mesma loja sem failover automatico", () => {
    const routing: RetailPaymentRoutingConfig = {
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      pixConnectionId: connMpDualId,
      cardConnectionId: connSecondCardId,
      hostedCheckoutConnectionId: connMpDualId,
      pixEnabled: true,
      cardEnabled: true,
      hostedCheckoutEnabled: true,
      maxInstallments: 12,
      interestPayerPolicy: "merchant_absorbs",
      installmentsWithoutInterestMax: 6,
    };

    validateRoutingConfigInput({
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      routing,
      connections,
      registry: dualRegistry,
    });

    const pixRoute = resolveRouteForPaymentMethod({
      method: "pix",
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      routing,
      connections,
      registry: dualRegistry,
    });
    const cardRoute = resolveRouteForPaymentMethod({
      method: "credit_card",
      tenantId: tenantA,
      storeId: storeA,
      environment: "sandbox",
      routing,
      connections,
      registry: dualRegistry,
    });

    expect(pixRoute.connection.provider).toBe("mercado_pago");
    expect(cardRoute.connection.provider).toBe("xampp_sandbox");
    expect(pixRoute.failoverAllowed).toBe(false);
    expect(cardRoute.failoverAllowed).toBe(false);

    // Desabilitar Pix falha explicitamente — nunca redireciona silenciosamente para connSecondCardId
    expect(() =>
      resolveRouteForPaymentMethod({
        method: "pix",
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing: { ...routing, pixEnabled: false },
        connections,
        registry: dualRegistry,
      })
    ).toThrow(/ROUTING_METHOD_DISABLED/i);
  });

  it("rejeita conexao desativada, incompativel, ambiente incorreto ou de outra empresa/loja", () => {
    // 1. Conexao desativada
    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing: {
          pixConnectionId: connDisconnectedId,
          cardConnectionId: null,
          hostedCheckoutConnectionId: connDisconnectedId,
          pixEnabled: true,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
        connections,
        registry: dualRegistry,
      })
    ).toThrow(/ROUTING_CONNECTION_INACTIVE/i);

    // 2. Conexao incompativel (Mercado Pago padrao real sem pixTransparent habilitado ainda)
    const prodRegistry = new PaymentProviderRegistry();
    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing: {
          pixConnectionId: connMpDualId,
          cardConnectionId: null,
          hostedCheckoutConnectionId: connMpDualId,
          pixEnabled: true,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
        connections,
        registry: prodRegistry,
      })
    ).toThrow(/ROUTING_METHOD_UNSUPPORTED/i);

    // 3. Ambiente incorreto
    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "production" as unknown as "sandbox",
        routing: {
          pixConnectionId: connMpDualId,
          cardConnectionId: null,
          hostedCheckoutConnectionId: connMpDualId,
          pixEnabled: true,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
        connections,
        registry: dualRegistry,
      })
    ).toThrow(/ROUTING_ENVIRONMENT_MISMATCH/i);

    // 4. Conexao de outra empresa (tenantB)
    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing: {
          pixConnectionId: connOtherTenantId,
          cardConnectionId: null,
          hostedCheckoutConnectionId: connOtherTenantId,
          pixEnabled: true,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
        connections,
        registry: dualRegistry,
      })
    ).toThrow(/ROUTING_CROSS_TENANT_FORBIDDEN/i);

    // 5. Conexao de outra loja da mesma empresa
    expect(() =>
      validateRoutingConfigInput({
        tenantId: tenantA,
        storeId: storeA,
        environment: "sandbox",
        routing: {
          pixConnectionId: connOtherStoreId,
          cardConnectionId: null,
          hostedCheckoutConnectionId: connOtherStoreId,
          pixEnabled: true,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
        connections,
        registry: dualRegistry,
      })
    ).toThrow(/ROUTING_CROSS_STORE_FORBIDDEN/i);
  });
});
