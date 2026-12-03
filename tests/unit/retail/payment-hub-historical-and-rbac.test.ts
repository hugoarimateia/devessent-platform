import { afterEach, describe, expect, it, vi } from "vitest";
import * as supabaseAdminModule from "@/lib/supabase/admin";
import {
  assertHistoricalPaymentBinding,
  buildMercadoPagoWebhookSignature,
  encryptConnectionSecret,
  MercadoPagoSandboxProvider,
  parseBoundedJson,
  PayloadTooLargeError,
  readBoundedRequestBody,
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

  it("interrompe streaming HTTP sem Content-Length ao ultrapassar limite de bytes e aceita apenas ts de 10 ou 13 digitos", async () => {
    let pullCount = 0;
    let pulledThirdChunk = false;
    let cancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pullCount += 1;
          if (pullCount === 1) {
            controller.enqueue(new Uint8Array(40 * 1024));
            return;
          }
          if (pullCount === 2) {
            controller.enqueue(new Uint8Array(30 * 1024));
            return;
          }
          pulledThirdChunk = true;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 }
    );

    const req = new Request("https://example.test/webhook", {
      method: "POST",
      body: oversizedStream,
      // @ts-expect-error duplex required for streaming body in Node undici Request
      duplex: "half",
    });

    await expect(readBoundedRequestBody(req, 64 * 1024)).rejects.toThrow(
      PayloadTooLargeError
    );
    expect(cancelled).toBe(true);
    expect(pullCount).toBe(2);
    expect(pulledThirdChunk).toBe(false);

    const mp = new MercadoPagoSandboxProvider();
    const webhookSecret = "wh_secret_ts_validation_0123456789";
    const dataId = "mp_ts_check_1";
    const xRequestId = "req_ts_1";
    const nowSec = Math.floor(Date.now() / 1000);
    const nowMs = nowSec * 1000 + 321;

    // 10 digitos (segundos) e 13 digitos (milissegundos) aceitos preservando ts exato no manifest
    const sig10 = buildMercadoPagoWebhookSignature({
      dataId,
      xRequestId,
      timestampSeconds: nowSec,
      webhookSecret,
    });
    expect(
      mp.validateWebhookNotification({
        headers: { "x-signature": sig10, "x-request-id": xRequestId },
        query: { "data.id": dataId },
        rawBody: JSON.stringify({ data: { id: dataId } }),
        webhookSecret,
        nowTimestampSeconds: nowSec,
      }).verified
    ).toBe(true);

    const sig13 = buildMercadoPagoWebhookSignature({
      dataId,
      xRequestId,
      timestampSeconds: nowMs,
      webhookSecret,
    });
    expect(
      mp.validateWebhookNotification({
        headers: { "x-signature": sig13, "x-request-id": xRequestId },
        query: { "data.id": dataId },
        rawBody: JSON.stringify({ data: { id: dataId } }),
        webhookSecret,
        nowTimestampSeconds: nowSec,
      }).verified
    ).toBe(true);

    // 9, 11, 12 e 14 digitos explicitamente rejeitados
    for (const badTs of ["123456789", "12345678901", "123456789012", "12345678901234"]) {
      expect(() =>
        mp.validateWebhookNotification({
          headers: {
            "x-signature": `ts=${badTs},v1=${"a".repeat(64)}`,
            "x-request-id": xRequestId,
          },
          query: { "data.id": dataId },
          rawBody: JSON.stringify({ data: { id: dataId } }),
          webhookSecret,
          nowTimestampSeconds: nowSec,
        })
      ).toThrow(/x-signature inválido/i);
    }
  });

  it("substituicao de conta e ciclo de vida: connectSellerAccount sem onConflict, protecao de arquivadas em Stage 1/2 e disconnectSellerAccount seguro", async () => {
    const prevMulti = process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED;
    try {
      let existingConnRows: Array<Record<string, unknown>> = [
        {
          id: connOldId,
          tenant_id: tenantA,
          store_id: storeA,
          provider: "mercado_pago",
          environment: "sandbox",
          status: "connected",
          seller_account_id: "SELLER-OLD",
          archived_at: null,
        },
      ];
      let historicalPaymentCount = 2;
      const archivedCalls: Array<Record<string, unknown>> = [];
      const insertedRows: Array<Record<string, unknown>> = [];
      const neqFilters: Array<[string, unknown]> = [];
      let simulateUniqueConflict = false;

      const fakeAdmin = {
        from: (table: string) => {
          const filters: Record<string, unknown> = {};
          const builder = {
            select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) filters.__headCount = true;
              return builder;
            },
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return builder;
            },
            neq: (col: string, val: unknown) => {
              neqFilters.push([col, val]);
              return builder;
            },
            maybeSingle: async () => {
              if (table === "retail_stores") {
                return { data: { id: storeA }, error: null };
              }
              return { data: null, error: null };
            },
            insert: (row: Record<string, unknown>) => {
              if (table === "retail_payment_connections") {
                if (simulateUniqueConflict) {
                  return {
                    select: () => ({
                      single: async () => ({
                        data: null,
                        error: { code: "23505", message: "duplicate key value violates unique constraint" },
                      }),
                    }),
                  };
                }
                const saved = { id: row.id ?? connNewId, ...row };
                insertedRows.push(saved);
                existingConnRows.push(saved);
                return {
                  select: () => ({
                    single: async () => ({ data: { id: saved.id }, error: null }),
                  }),
                };
              }
              return Promise.resolve({ error: null });
            },
            update: (_row: Record<string, unknown>) => {
              const updBuilder = {
                eq: () => updBuilder,
                neq: (col: string, val: unknown) => {
                  neqFilters.push([col, val]);
                  return Promise.resolve({ error: null });
                },
                select: () => ({
                  single: async () => ({ data: { id: connOldId }, error: null }),
                }),
              };
              return updBuilder;
            },
            then: (resolve: (val: unknown) => void) => {
              if (table === "retail_payments" && filters.__headCount) {
                return resolve({ count: historicalPaymentCount, error: null });
              }
              if (table === "retail_payment_connections") {
                return resolve({ data: existingConnRows, error: null });
              }
              return resolve({ data: [], error: null });
            },
          };
          return builder;
        },
        rpc: async (fn: string, args: Record<string, unknown>) => {
          if (fn === "deactivate_retail_payment_connection_tx") {
            archivedCalls.push(args);
            existingConnRows = existingConnRows.map((c) =>
              c.id === args.p_connection_id
                ? { ...c, status: "archived", archived_at: new Date().toISOString() }
                : c
            );
            return { data: { id: args.p_connection_id, status: "archived" }, error: null };
          }
          return { data: null, error: null };
        },
      };

      vi.spyOn(supabaseAdminModule, "createAdminClient").mockReturnValue(
        fakeAdmin as unknown as ReturnType<typeof supabaseAdminModule.createAdminClient>
      );

      const fakeUserSupabase = {
        from: () => ({ insert: async () => ({ error: null }) }),
      };

      // 1. Stage 1 bloqueia troca de titularidade via connectSellerAccount quando ha historico
      process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "false";
      await expect(
        RetailPaymentService.connectSellerAccount({
          supabase: fakeUserSupabase as never,
          actorUserId: "90000000-0000-4000-8000-000000000099",
          actorRole: "platform_admin",
          rawInput: {
            tenantId: tenantA,
            provider: "mercado_pago",
            environment: "sandbox",
            sellerAccountId: "SELLER-NEW",
            sellerAccountLabel: "Nova Conta MP",
            accessToken: "TEST-DEVESSENT-SANDBOX-TOKEN-NEW-001",
            webhookSecret: "wh_secret_new_seller_0123456789",
          },
        })
      ).rejects.toThrow(/STAGE1_CONNECTION_REPLACEMENT_BLOCKED/i);

      // 2. Stage 2 arquiva conexao anterior e insere nova linha sem usar onConflict("tenant_id")
      process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "true";
      const replaced = await RetailPaymentService.connectSellerAccount({
        supabase: fakeUserSupabase as never,
        actorUserId: "90000000-0000-4000-8000-000000000099",
        actorRole: "platform_admin",
        rawInput: {
          tenantId: tenantA,
          provider: "mercado_pago",
          environment: "sandbox",
          sellerAccountId: "SELLER-NEW",
          sellerAccountLabel: "Nova Conta MP",
          accessToken: "TEST-DEVESSENT-SANDBOX-TOKEN-NEW-001",
          webhookSecret: "wh_secret_new_seller_0123456789",
        },
      });
      expect(archivedCalls.length).toBe(1);
      expect(archivedCalls[0].p_connection_id).toBe(connOldId);
      expect(archivedCalls[0].p_mode).toBe("archive");
      expect(insertedRows.length).toBe(1);
      expect(replaced.sellerAccountId).toBe("SELLER-NEW");

      // 3. Stage 1 bloqueia nova conexao via connectStorePaymentConnection se ja existe conexao arquivada
      process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "false";
      existingConnRows = [
        {
          id: connOldId,
          tenant_id: tenantA,
          store_id: storeA,
          provider: "mercado_pago",
          environment: "sandbox",
          status: "archived",
          seller_account_id: "SELLER-OLD",
          archived_at: new Date().toISOString(),
        },
      ];
      await expect(
        RetailPaymentService.connectStorePaymentConnection({
          supabase: fakeUserSupabase as never,
          context: {
            userId: "90000000-0000-4000-8000-000000000001",
            tenantId: tenantA,
            tenantName: "Empresa A",
            slug: "empresa-a",
            status: "active",
            role: "owner",
          },
          rawInput: {
            provider: "mercado_pago",
            environment: "sandbox",
            connectionMode: "manual",
            sellerAccountId: "SELLER-NEW-2",
            sellerAccountLabel: "Conta 2",
            accessToken: "TEST-DEVESSENT-SANDBOX-TOKEN-NEW-002",
            webhookSecret: "wh_secret_new_seller_0123456789",
          },
        })
      ).rejects.toThrow(/STAGE1_ARCHIVED_CONNECTION_REQUIRES_STAGE2/i);

      // 4. Conflito concorrente (PostgreSQL 23505) retorna ConflictError explicito
      process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "true";
      simulateUniqueConflict = true;
      historicalPaymentCount = 0;
      await expect(
        RetailPaymentService.connectStorePaymentConnection({
          supabase: fakeUserSupabase as never,
          context: {
            userId: "90000000-0000-4000-8000-000000000001",
            tenantId: tenantA,
            tenantName: "Empresa A",
            slug: "empresa-a",
            status: "active",
            role: "owner",
          },
          rawInput: {
            provider: "mercado_pago",
            environment: "sandbox",
            connectionMode: "manual",
            sellerAccountId: "SELLER-RACE",
            sellerAccountLabel: "Conta Race",
            accessToken: "TEST-DEVESSENT-SANDBOX-TOKEN-RACE-001",
            webhookSecret: "wh_secret_race_0123456789",
          },
        })
      ).rejects.toThrow(/CONCURRENT_CONNECTION_SLOT_CONFLICT/i);

      // 5. disconnectSellerAccount preserva conexoes arquivadas usando .neq("status", "archived")
      await RetailPaymentService.disconnectSellerAccount({
        supabase: fakeUserSupabase as never,
        actorUserId: "90000000-0000-4000-8000-000000000099",
        actorRole: "platform_admin",
        tenantId: tenantA,
      });
      expect(neqFilters).toContainEqual(["status", "archived"]);
    } finally {
      if (prevMulti === undefined) {
        delete process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED;
      } else {
        process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = prevMulti;
      }
    }
  });
});
