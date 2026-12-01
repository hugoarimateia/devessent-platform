import { afterEach, describe, expect, it, vi } from "vitest";
import * as supabaseAdminModule from "@/lib/supabase/admin";
import {
  assertHistoricalPaymentBinding,
  buildMercadoPagoWebhookSignature,
  encryptConnectionSecret,
  parseBoundedJson,
} from "@/modules/retail/payments";
import { RetailPermissionService } from "@/modules/retail/permissions/retail-permissions";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";

describe("Phase 02.2 — Vinculo Historico Imutavel, RBAC & Anti-DoS", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const tenantA = "10000000-0000-4000-8000-000000000001";
  const storeA = "30000000-0000-4000-8000-000000000003";
  const orderId = "40000000-0000-4000-8000-000000000004";
  const paymentId = "60000000-0000-4000-8000-000000000006";
  const connOldId = "50000000-0000-4000-8000-000000000011";
  const connNewId = "50000000-0000-4000-8000-000000000022";

  it("valida estritamente assertHistoricalPaymentBinding e bloqueia vinculo ausente ou divergente", () => {
    expect(() =>
      assertHistoricalPaymentBinding({
        payment: {
          paymentId,
          tenantId: tenantA,
          storeId: storeA,
          connectionId: null,
          provider: "mercado_pago",
          environment: "sandbox",
          sellerAccountId: "SELLER-OLD",
        },
        connection: null,
      })
    ).toThrow(/HISTORICAL_CONNECTION_MISSING/i);

    expect(() =>
      assertHistoricalPaymentBinding({
        payment: {
          paymentId,
          tenantId: tenantA,
          storeId: storeA,
          connectionId: connOldId,
          provider: "mercado_pago",
          environment: "sandbox",
          sellerAccountId: "SELLER-OLD",
        },
        connection: {
          id: connNewId,
          tenantId: tenantA,
          storeId: storeA,
          provider: "mercado_pago",
          environment: "sandbox",
          status: "connected",
          sellerAccountId: "SELLER-OLD",
          accessTokenEncrypted: "v2:k1:x",
          webhookSecretEncrypted: "v2:k1:y",
        },
      })
    ).toThrow(/HISTORICAL_CONNECTION_MISMATCH/i);

    expect(() =>
      assertHistoricalPaymentBinding({
        payment: {
          paymentId,
          tenantId: tenantA,
          storeId: storeA,
          connectionId: connOldId,
          provider: "mercado_pago",
          environment: "sandbox",
          sellerAccountId: "SELLER-OLD",
        },
        connection: {
          id: connOldId,
          tenantId: tenantA,
          storeId: storeA,
          provider: "mercado_pago",
          environment: "sandbox",
          status: "disconnected",
          sellerAccountId: "SELLER-OLD",
          accessTokenEncrypted: null,
          webhookSecretEncrypted: null,
        },
        requireAccessToken: true,
      })
    ).toThrow(/HISTORICAL_CONNECTION_CREDENTIALS_REVOKED/i);
  });

  it("reconciliacao, estorno e webhook usam exclusivamente payment.connectionId mesmo apos troca da conexao ativa", async () => {
    const oldAccess = encryptConnectionSecret("TEST-DEVESSENT-SANDBOX-TOKEN-OLD", {
      tenantId: tenantA,
      storeId: storeA,
      connectionId: connOldId,
      provider: "mercado_pago",
      environment: "sandbox",
      field: "access_token",
    }).ciphertext;
    const oldWebhook = encryptConnectionSecret("wh_secret_old_conn_32chars_0001", {
      tenantId: tenantA,
      storeId: storeA,
      connectionId: connOldId,
      provider: "mercado_pago",
      environment: "sandbox",
      field: "webhook_secret",
    }).ciphertext;

    const newAccess = encryptConnectionSecret("TEST-DEVESSENT-SANDBOX-TOKEN-NEW", {
      tenantId: tenantA,
      storeId: storeA,
      connectionId: connNewId,
      provider: "mercado_pago",
      environment: "sandbox",
      field: "access_token",
    }).ciphertext;

    const connOldRow = {
      id: connOldId,
      tenant_id: tenantA,
      store_id: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "disconnected",
      seller_account_id: "SELLER-OLD",
      seller_account_label: "Conta Antiga MP",
      access_token_encrypted: oldAccess,
      webhook_secret_encrypted: oldWebhook,
    };
    const connNewRow = {
      id: connNewId,
      tenant_id: tenantA,
      store_id: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      seller_account_id: "SELLER-NEW",
      seller_account_label: "Conta Nova MP",
      access_token_encrypted: newAccess,
      webhook_secret_encrypted: oldWebhook,
    };

    const queriesByConnectionId: string[] = [];
    const extPaymentId = "mp_hist_pay_9001";
    const extRef = `devessent:t:${tenantA}:o:${orderId}:n:PED-HIST-01`;

    // Seeding deterministico da transacao sob a conta antiga (SELLER-OLD)
    const { MercadoPagoSandboxProvider } = await import("@/modules/retail/payments");
    MercadoPagoSandboxProvider.seedSimulatedTransaction({
      externalPaymentId: extPaymentId,
      externalPreferenceId: "MP-PREF-OLD",
      externalReference: extRef,
      sellerAccountId: "SELLER-OLD",
      status: "paid",
      amountCents: 12000,
      refundedAmountCents: 0,
      currency: "BRL",
      paymentMethod: "pix",
      approvedAt: new Date().toISOString(),
      failureCode: null,
      failureReason: null,
    });

    const recordedRpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const fakeAdmin = {
      from: (table: string) => {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          insert: async () => ({ error: null }),
          maybeSingle: async () => {
            if (table === "retail_payment_connections") {
              if (filters.id) {
                queriesByConnectionId.push(String(filters.id));
                return {
                  data: filters.id === connOldId ? connOldRow : connNewRow,
                  error: null,
                };
              }
              return { data: connNewRow, error: null };
            }
            if (table === "retail_payments") {
              return {
                data: {
                  id: paymentId,
                  tenant_id: tenantA,
                  store_id: storeA,
                  order_id: orderId,
                  connection_id: connOldId,
                  provider: "mercado_pago",
                  environment: "sandbox",
                  seller_account_id: "SELLER-OLD",
                  external_reference: extRef,
                  external_preference_id: "MP-PREF-OLD",
                  amount_cents: 12000,
                  currency: "BRL",
                  status: "paid",
                  payment_method: "pix",
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
        };
        return builder;
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        recordedRpcCalls.push({ fn, args });
        return { data: { outcome: "processed", payment: { status: "refunded" } }, error: null };
      },
    };

    vi.spyOn(supabaseAdminModule, "createAdminClient").mockReturnValue(
      fakeAdmin as unknown as ReturnType<typeof supabaseAdminModule.createAdminClient>
    );

    const paymentRowMock = {
      id: paymentId,
      tenant_id: tenantA,
      store_id: storeA,
      order_id: orderId,
      connection_id: connOldId,
      provider: "mercado_pago",
      environment: "sandbox",
      external_payment_id: extPaymentId,
      external_preference_id: "MP-PREF-OLD",
      external_reference: extRef,
      seller_account_id: "SELLER-OLD",
      currency: "BRL",
      amount_cents: 12000,
      refunded_amount_cents: 0,
      status: "paid",
      payment_method: "pix",
      payment_method_label: "Pix",
      checkout_url: null,
      idempotency_key: "idem-hist-1",
      payer_email_masked: "c***@example.com",
      divergence_alert: null,
      approved_at: new Date().toISOString(),
      failed_at: null,
      expired_at: null,
      cancelled_at: null,
      refunded_at: null,
      last_reconciled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      metadata: {},
    };

    const fakeUserSupabase = {
      from: (table: string) => {
        const builder = {
          select: () => builder,
          eq: () => builder,
          insert: async () => ({ error: null }),
          order: () => Promise.resolve({ data: [], error: null }),
          maybeSingle: async () => {
            if (table === "retail_payments") {
              return { data: paymentRowMock, error: null };
            }
            if (table === "retail_orders") {
              return {
                data: {
                  id: orderId,
                  tenant_id: tenantA,
                  store_id: storeA,
                  cart_id: null,
                  order_number: "PED-HIST-01",
                  status: "confirmed",
                  stock_deducted: true,
                  channel: "storefront",
                  currency: "BRL",
                  subtotal_cents: 12000,
                  total_cents: 12000,
                  customer_name: "Cliente Historico",
                  customer_phone: "11999990000",
                  customer_email: null,
                  delivery_mode: "pickup",
                  delivery_address: null,
                  notes: null,
                  cancellation_reason: null,
                  idempotency_key: null,
                  confirmed_at: new Date().toISOString(),
                  cancelled_at: null,
                  completed_at: null,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  payment_status: "paid",
                  shipping_fee_cents: 0,
                  discount_cents: 0,
                  paid_amount_cents: 12000,
                  refunded_amount_cents: 0,
                  paid_at: new Date().toISOString(),
                  payment_share_token_hash: null,
                  payment_share_expires_at: null,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
        };
        return builder;
      },
    };

    const ctxOwner = {
      userId: "90000000-0000-4000-8000-000000000001",
      tenantId: tenantA,
      tenantName: "Empresa A",
      slug: "empresa-a",
      status: "active" as const,
      role: "owner" as const,
    };

    // 1. Reconcilia pagamento historico — deve buscar connOldId, jamais connNewId
    await RetailPaymentService.reconcilePayment({
      supabase: fakeUserSupabase as never,
      context: ctxOwner,
      paymentId,
    });

    // 2. Estorna pagamento historico — deve validar SELLER-OLD via connOldId, jamais SELLER-NEW
    await RetailPaymentService.requestConfirmedRefund({
      supabase: fakeUserSupabase as never,
      context: ctxOwner,
      actorName: "Owner A",
      rawInput: {
        paymentId,
        refundAmountCents: 12000,
        reason: "Estorno pos-troca de provedor",
      },
      idempotencyKey: "idem_refund_hist_001",
    });

    // 3. Webhook autenticado do pagamento historico usa webhookSecret de connOldId
    const nowSec = Math.floor(Date.now() / 1000);
    const sig = buildMercadoPagoWebhookSignature({
      dataId: extPaymentId,
      xRequestId: "req_hist_01",
      timestampSeconds: nowSec,
      webhookSecret: "wh_secret_old_conn_32chars_0001",
    });
    await RetailPaymentService.processWebhookNotification({
      providerName: "mercado_pago",
      headers: { "x-signature": sig, "x-request-id": "req_hist_01" },
      query: { "data.id": extPaymentId, tenant_id: tenantA, order_id: orderId },
      rawBody: JSON.stringify({
        id: "evt_hist_01",
        action: "payment.updated",
        data: { id: extPaymentId },
      }),
    });

    expect(queriesByConnectionId.length).toBeGreaterThanOrEqual(3);
    expect(queriesByConnectionId.every((id) => id === connOldId)).toBe(true);
    expect(queriesByConnectionId).not.toContain(connNewId);
    expect(
      recordedRpcCalls.some((c) => c.fn === "record_retail_payment_refund_tx")
    ).toBe(true);
  });

  it("aplica matriz RBAC evoluida (owner autorizado para conexoes/roteamento da loja; manager e staff bloqueados)", async () => {
    expect(RetailPermissionService.hasPermission("owner", "view_payment_connections")).toBe(true);
    expect(RetailPermissionService.hasPermission("owner", "manage_store_payment_connections")).toBe(true);
    expect(RetailPermissionService.hasPermission("owner", "manage_payment_routing")).toBe(true);
    expect(RetailPermissionService.hasPermission("owner", "manage_payment_connections")).toBe(false);

    expect(RetailPermissionService.hasPermission("manager", "view_payment_connections")).toBe(true);
    expect(RetailPermissionService.hasPermission("manager", "manage_store_payment_connections")).toBe(false);
    expect(RetailPermissionService.hasPermission("manager", "manage_payment_routing")).toBe(false);

    expect(RetailPermissionService.hasPermission("staff", "view_payment_connections")).toBe(false);
    expect(RetailPermissionService.hasPermission("staff", "manage_store_payment_connections")).toBe(false);
    expect(RetailPermissionService.hasPermission("staff", "manage_payment_routing")).toBe(false);

    const managerCtx = {
      userId: "90000000-0000-4000-8000-000000000002",
      tenantId: tenantA,
      tenantName: "Empresa A",
      slug: "empresa-a",
      status: "active" as const,
      role: "manager" as const,
    };
    const staffCtx = { ...managerCtx, role: "staff" as const };

    await expect(
      RetailPaymentService.connectStorePaymentConnection({
        supabase: {} as never,
        context: managerCtx,
        rawInput: {
          provider: "mercado_pago",
          environment: "sandbox",
          connectionMode: "manual",
          sellerAccountId: "MP-01",
          sellerAccountLabel: "Loja A",
          accessToken: "TEST-DEVESSENT-SANDBOX-123456",
          webhookSecret: "wh_secret_1234567890",
        },
      })
    ).rejects.toThrow(/owner|Platform Admin/i);

    await expect(
      RetailPaymentService.upsertStorePaymentRouting({
        supabase: {} as never,
        context: staffCtx,
        rawInput: {
          pixConnectionId: null,
          cardConnectionId: null,
          hostedCheckoutConnectionId: null,
          pixEnabled: false,
          cardEnabled: false,
          hostedCheckoutEnabled: false,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
      })
    ).rejects.toThrow(/owner|Platform Admin/i);
  });

  it("bloqueia payloads excessivos, profundos ou com colecoes gigantes antes do Zod (TD-02)", () => {
    const hugeBody = JSON.stringify({ data: { id: "a".repeat(70_000) } });
    expect(() => parseBoundedJson(hugeBody, { maxBytes: 64 * 1024 })).toThrow(
      /PAYLOAD_TOO_LARGE/i
    );

    const deepObj = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: 1 } } } } } } } } } };
    expect(() =>
      parseBoundedJson(JSON.stringify(deepObj), { maxDepth: 8 })
    ).toThrow(/PAYLOAD_TOO_DEEP/i);

    const hugeArr = { items: Array.from({ length: 55 }, (_, i) => i) };
    expect(() =>
      parseBoundedJson(JSON.stringify(hugeArr), { maxArrayLength: 50 })
    ).toThrow(/PAYLOAD_COLLECTION_TOO_LARGE/i);

    const manyKeys: Record<string, number> = {};
    for (let i = 0; i < 110; i++) manyKeys[`k${i}`] = i;
    expect(() =>
      parseBoundedJson(JSON.stringify(manyKeys), { maxKeys: 100 })
    ).toThrow(/PAYLOAD_TOO_MANY_KEYS/i);
  });
});
