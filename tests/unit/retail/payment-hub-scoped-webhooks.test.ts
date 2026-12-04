import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { buildMercadoPagoWebhookSignature } from "@/modules/retail/payments";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";

const mocks = vi.hoisted(() => ({
  consumeOrThrow: vi.fn().mockResolvedValue({ remaining: 100 }),
  processWebhookNotification: vi.fn(),
}));

vi.mock("@/core/security/rate-limit-service", () => ({
  RATE_LIMIT_POLICIES: {
    retailPaymentWebhook: { id: "retailPaymentWebhook", maxAttempts: 120, windowSeconds: 60 },
    retailPaymentOAuthStart: { id: "retailPaymentOAuthStart", maxAttempts: 20, windowSeconds: 300 },
    retailPaymentOAuthCallback: { id: "retailPaymentOAuthCallback", maxAttempts: 30, windowSeconds: 300 },
  },
  RateLimitService: {
    consumeOrThrow: mocks.consumeOrThrow,
  },
}));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  mocks.consumeOrThrow.mockClear();
  mocks.processWebhookNotification.mockReset();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("Phase 02.3 — Scoped Webhooks, Signature Manifest & mp-connect Deauthorization", () => {
  it("rejeita provider inválido e scope publicId inválido com HTTP 400 e no-store", async () => {
    const scopedRoute = await import(
      "@/app/api/webhooks/retail/payments/[provider]/[connectionPublicId]/route"
    );

    const badProviderReq = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/stripe/conn_abcdef1234567890abcdef",
      { method: "POST", body: "{}" }
    );
    const r1 = await scopedRoute.POST(badProviderReq, {
      params: Promise.resolve({
        provider: "stripe",
        connectionPublicId: "conn_abcdef1234567890abcdef",
      }),
    });
    expect(r1.status).toBe(400);
    expect(r1.headers.get("Cache-Control")).toContain("no-store");

    const badScopeReq = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago/invalid-scope",
      { method: "POST", body: "{}" }
    );
    const r2 = await scopedRoute.POST(badScopeReq, {
      params: Promise.resolve({
        provider: "mercado_pago",
        connectionPublicId: "invalid-scope",
      }),
    });
    expect(r2.status).toBe(400);
    expect((await r2.json()).error).toBe("INVALID_CONNECTION_SCOPE");
  });

  it("aceita rota escopada conn_... e delega scopedConnectionPublicId ao serviço", async () => {
    const spy = vi
      .spyOn(RetailPaymentService, "processWebhookNotification")
      .mockResolvedValueOnce({
        paymentId: "pay-1",
        orderId: "ord-1",
        paymentStatus: "paid",
        processingResult: "processed",
      });

    const scopedRoute = await import(
      "@/app/api/webhooks/retail/payments/[provider]/[connectionPublicId]/route"
    );
    const req = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago/conn_0123456789abcdef01234567",
      {
        method: "POST",
        headers: {
          "x-signature": "ts=1700000000,v1=abc",
          "x-request-id": "req-1",
        },
        body: JSON.stringify({ type: "payment", data: { id: "998877" } }),
      }
    );

    const res = await scopedRoute.POST(req, {
      params: Promise.resolve({
        provider: "mercado_pago",
        connectionPublicId: "conn_0123456789abcdef01234567",
      }),
    });

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        providerName: "mercado_pago",
        scopedConnectionPublicId: "conn_0123456789abcdef01234567",
      })
    );
  });

  it("interrompe streaming acima de 64KB com HTTP 413 e mapeia ConflictError para 409", async () => {
    const { handleRetailPaymentWebhookPost } = await import(
      "@/modules/retail/payments/webhook-route-handler"
    );
    const { ConflictError } = await import("@/core/errors/app-error");

    const hugeBody = "x".repeat(70 * 1024);
    const oversizedReq = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago",
      { method: "POST", body: hugeBody }
    );
    const r413 = await handleRetailPaymentWebhookPost(oversizedReq, {
      provider: "mercado_pago",
    });
    expect(r413.status).toBe(413);

    vi.spyOn(RetailPaymentService, "processWebhookNotification").mockRejectedValueOnce(
      new ConflictError("Multiplas conexoes ativas no roteamento legado.")
    );
    const conflictReq = new NextRequest(
      "https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago",
      { method: "POST", body: JSON.stringify({ type: "payment", data: { id: "123" } }) }
    );
    const r409 = await handleRetailPaymentWebhookPost(conflictReq, {
      provider: "mercado_pago",
    });
    expect(r409.status).toBe(409);
    expect((await r409.json()).error).toBe("AMBIGUOUS_WEBHOOK_CONNECTION");
  });

  it("valida manifest HMAC lowercase, rejeita divergência query vs body data.id e reconhece mp-connect", async () => {
    const { MercadoPagoSandboxProvider } = await import(
      "@/modules/retail/payments/providers/mercado-pago-sandbox.provider"
    );
    const provider = new MercadoPagoSandboxProvider();
    const webhookSecret = "secret-mp-webhook-valid-2026";
    const ts = Math.floor(Date.now() / 1000);

    const paymentSig = buildMercadoPagoWebhookSignature({
      webhookSecret,
      dataId: "AbC12345",
      xRequestId: "req-xyz-1",
      timestampSeconds: ts,
    });

    // Sucesso com normalização lowercase na assinatura (manifest usa abc12345)
    const okResult = provider.validateWebhookNotification({
      webhookSecret,
      nowTimestampSeconds: ts,
      headers: {
        "x-signature": paymentSig,
        "x-request-id": "req-xyz-1",
      },
      query: { "data.id": "AbC12345" },
      rawBody: JSON.stringify({
        type: "payment",
        action: "payment.updated",
        live_mode: false,
        data: { id: "AbC12345" },
      }),
    });
    expect(okResult.verified).toBe(true);
    expect(okResult.externalEventId).toBe("mp:req-xyz-1:payment.updated:AbC12345");
    expect(okResult.externalPaymentId).toBe("AbC12345");

    // Divergência query.data.id !== body.data.id rejeitada (previne bypass de manifest)
    expect(() =>
      provider.validateWebhookNotification({
        webhookSecret,
        nowTimestampSeconds: ts,
        headers: {
          "x-signature": paymentSig,
          "x-request-id": "req-xyz-1",
        },
        query: { "data.id": "AbC12345" },
        rawBody: JSON.stringify({
          type: "payment",
          live_mode: false,
          data: { id: "99999999" },
        }),
      })
    ).toThrow(/WEBHOOK_ID_MISMATCH|WEBHOOK_DATA_ID_MISMATCH/i);

    // Envelope oficial mp-connect application.deauthorized
    const deauthSig = buildMercadoPagoWebhookSignature({
      webhookSecret,
      dataId: "app-retail-999",
      xRequestId: "req-deauth-1",
      timestampSeconds: ts,
    });
    const deauthResult = provider.validateWebhookNotification({
      webhookSecret,
      nowTimestampSeconds: ts,
      headers: {
        "x-signature": deauthSig,
        "x-request-id": "req-deauth-1",
      },
      query: { "data.id": "app-retail-999" },
      rawBody: JSON.stringify({
        type: "mp-connect",
        action: "application.deauthorized",
        user_id: "55667788",
        live_mode: false,
        data: { id: "app-retail-999", user_id: "55667788" },
      }),
    });
    expect(deauthResult.verified).toBe(true);
    expect(deauthResult.eventKind).toBe("mp-connect");
    expect(deauthResult.action).toBe("application.deauthorized");
    expect(deauthResult.sellerUserId).toBe("55667788");
  });
});
