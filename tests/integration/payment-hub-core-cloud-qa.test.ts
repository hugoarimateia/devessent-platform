import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/types/database.types";
import {
  buildMercadoPagoWebhookSignature,
  decryptConnectionSecret,
  encryptConnectionSecretForStorage,
  encryptPaymentSecret,
  MercadoPagoSandboxProvider,
  migrateLegacySecretToV2,
  paymentProviderRegistry,
  rotateConnectionSecret,
} from "@/modules/retail/payments";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";
import { resolveActivePaymentHubQaEnv } from "../../scripts/lib/migration-qa-env";

type AppClient = SupabaseClient<Database>;

const qaEnv = resolveActivePaymentHubQaEnv();
const QA_ENABLED = qaEnv !== null;
const STAGE_TARGET =
  (process.env.PAYMENT_HUB_QA_STAGE || process.env.PAYMENT_HUB_CLOUD_QA_STAGE) === "2"
    ? 2
    : 1;

describe.skipIf(!QA_ENABLED)(
  `Phase 02.2.1 — Real PostgreSQL / Supabase QA Validation (${qaEnv?.mode ?? "disabled"} · Stage ${STAGE_TARGET})`,
  () => {
    let adminClient: AppClient;
    let anonClient: AppClient;

    let tenantAId: string;
    let tenantBId: string;
    let storeAId: string;
    let storeASlug: string;
    let storeBId: string;
    let storeBSlug: string;
    let productAId: string;
    let variantAId: string;
    let connAId: string;
    let connBId: string;

    const evidenceReport: Record<string, unknown> = {
      mode: qaEnv?.mode ?? "disabled",
      stageTarget: STAGE_TARGET,
      rlsAndRbacChecks: {},
      stage1Checks: {},
      stage2Checks: {},
    };

    let platformAdmin: { id: string; client: AppClient };
    let ownerA: { id: string; client: AppClient };
    let managerA: { id: string; client: AppClient };
    let staffA: { id: string; client: AppClient };
    let ownerB: { id: string; client: AppClient };
    let externalUser: { id: string; client: AppClient };

    const cleanupTenantIds: string[] = [];
    const cleanupUserIds: string[] = [];
    const runId = `cloudqa-${Date.now()}`;
    const testPwd = "CloudQaPaymentHub@2026!#";

    function makeUserClient(): AppClient {
      return createClient<Database>(qaEnv!.supabaseUrl, qaEnv!.anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
    }

    async function provisionUser(email: string, fullName: string) {
      const { data: created, error } = await adminClient.auth.admin.createUser({
        email,
        password: testPwd,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (error || !created.user) {
        throw new Error(`Falha ao provisionar usuario QA ${email}: ${error?.message}`);
      }
      cleanupUserIds.push(created.user.id);

      const client = makeUserClient();
      const { error: signErr } = await client.auth.signInWithPassword({
        email,
        password: testPwd,
      });
      if (signErr) {
        throw new Error(`Falha ao autenticar usuario QA ${email}: ${signErr.message}`);
      }
      return { id: created.user.id, client };
    }

    beforeAll(async () => {
      if (!qaEnv) throw new Error("Ambiente Cloud QA não validado.");
      process.env.NEXT_PUBLIC_SUPABASE_URL = qaEnv.supabaseUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = qaEnv.anonKey;
      process.env.SUPABASE_SERVICE_ROLE_KEY = qaEnv.serviceRoleKey;
      process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = qaEnv.paymentEncryptionKey;

      adminClient = createClient<Database>(
        qaEnv.supabaseUrl,
        qaEnv.serviceRoleKey,
        { auth: { autoRefreshToken: false, persistSession: false } }
      );
      anonClient = makeUserClient();

      const storeASlugVal = `qa-a-${runId}`;
      storeASlug = storeASlugVal;
      storeBSlug = `qa-b-${runId}`;
      const storeBSlugVal = storeBSlug;

      const [{ data: tA }, { data: tB }] = await Promise.all([
        adminClient
          .from("tenants")
          .insert({ name: `QA Empresa A ${runId}`, slug: storeASlug, status: "active" })
          .select()
          .single(),
        adminClient
          .from("tenants")
          .insert({ name: `QA Empresa B ${runId}`, slug: storeBSlug, status: "active" })
          .select()
          .single(),
      ]);

      tenantAId = tA!.id;
      tenantBId = tB!.id;
      cleanupTenantIds.push(tenantAId, tenantBId);

      [platformAdmin, ownerA, managerA, staffA, ownerB, externalUser] =
        await Promise.all([
          provisionUser(`padmin.${runId}@qa.local`, "Platform Admin QA"),
          provisionUser(`owner.a.${runId}@qa.local`, "Owner A QA"),
          provisionUser(`manager.a.${runId}@qa.local`, "Manager A QA"),
          provisionUser(`staff.a.${runId}@qa.local`, "Staff A QA"),
          provisionUser(`owner.b.${runId}@qa.local`, "Owner B QA"),
          provisionUser(`external.${runId}@qa.local`, "External User QA"),
        ]);

      await adminClient.from("platform_admins").insert({ user_id: platformAdmin.id });
      await adminClient.from("tenant_memberships").insert([
        { tenant_id: tenantAId, user_id: ownerA.id, role: "owner" },
        { tenant_id: tenantAId, user_id: managerA.id, role: "manager" },
        { tenant_id: tenantAId, user_id: staffA.id, role: "staff" },
        { tenant_id: tenantBId, user_id: ownerB.id, role: "owner" },
      ]);

      const [{ data: sA }, { data: sB }] = await Promise.all([
        adminClient
          .from("retail_stores")
          .insert({
            tenant_id: tenantAId,
            store_name: "Loja QA A",
            slug: storeASlug,
            currency: "BRL",
            is_active: true,
            inventory_mode: "track_quantity",
          })
          .select()
          .single(),
        adminClient
          .from("retail_stores")
          .insert({
            tenant_id: tenantBId,
            store_name: "Loja QA B",
            slug: storeBSlugVal,
            currency: "BRL",
            is_active: true,
            inventory_mode: "track_quantity",
          })
          .select()
          .single(),
      ]);
      storeAId = sA!.id;
      storeBId = sB!.id;

      const { data: prodA } = await adminClient
        .from("retail_products")
        .insert({
          tenant_id: tenantAId,
          name: "Produto QA Payment Hub",
          slug: `prod-qa-${runId}`,
          status: "published",
          published_at: new Date().toISOString(),
        })
        .select()
        .single();
      productAId = prodA!.id;

      const { data: varA } = await adminClient
        .from("retail_variants")
        .insert({
          tenant_id: tenantAId,
          product_id: productAId,
          sku: `SKU-QA-${runId}`,
          name: "Padrao",
          price_cents: 12000,
          stock_quantity: 20,
          is_available: true,
        })
        .select()
        .single();
      variantAId = varA!.id;

      // Conexao inicial v1 para Loja A e Loja B
      const v1AccessA = encryptPaymentSecret("TEST-DEVESSENT-SANDBOX-QA-TOKEN-A", tenantAId);
      const v1WebhookA = encryptPaymentSecret("wh_secret_qa_tenant_a_0123456789", tenantAId);
      const v1AccessB = encryptPaymentSecret("TEST-DEVESSENT-SANDBOX-QA-TOKEN-B", tenantBId);
      const v1WebhookB = encryptPaymentSecret("wh_secret_qa_tenant_b_0123456789", tenantBId);

      const [{ data: cA }, { data: cB }] = await Promise.all([
        adminClient
          .from("retail_payment_connections")
          .insert({
            tenant_id: tenantAId,
            store_id: storeAId,
            provider: "mercado_pago",
            environment: "sandbox",
            status: "connected",
            seller_account_id: `MP-QA-A-${runId}`,
            seller_account_label: "Conta QA Original A",
            access_token_encrypted: v1AccessA,
            webhook_secret_encrypted: v1WebhookA,
          })
          .select("id")
          .single(),
        adminClient
          .from("retail_payment_connections")
          .insert({
            tenant_id: tenantBId,
            store_id: sB!.id,
            provider: "mercado_pago",
            environment: "sandbox",
            status: "connected",
            seller_account_id: `MP-QA-B-${runId}`,
            seller_account_label: "Conta QA Empresa B",
            access_token_encrypted: v1AccessB,
            webhook_secret_encrypted: v1WebhookB,
          })
          .select("id")
          .single(),
      ]);
      connAId = cA!.id;
      connBId = cB!.id;
    }, 60_000);

    afterAll(async () => {
      for (const tId of cleanupTenantIds) {
        await adminClient.from("retail_payment_routing_configs").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_events").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_attempts").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payments").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_connections").delete().eq("tenant_id", tId);
        await adminClient.from("retail_orders").delete().eq("tenant_id", tId);
        await adminClient.from("tenants").delete().eq("id", tId);
      }
      if (platformAdmin?.id) {
        await adminClient.from("platform_admins").delete().eq("user_id", platformAdmin.id);
      }
      for (const uId of cleanupUserIds) {
        await adminClient.auth.admin.deleteUser(uId);
      }

      const outPath = process.env.QA_REPORT_OUTPUT_PATH?.trim();
      if (outPath) {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(evidenceReport, null, 2), "utf-8");
      }
    }, 60_000);

    it("1. Valida RLS, FORCE RLS, PostgREST, grants de RPC SECURITY DEFINER e RBAC com JWTs reais", async () => {
      // Nenhum papel nao-service pode ler retail_payment_connections diretamente via PostgREST
      for (const client of [
        anonClient,
        externalUser.client,
        staffA.client,
        managerA.client,
        ownerA.client,
        platformAdmin.client,
      ]) {
        const { data, error } = await client
          .from("retail_payment_connections")
          .select("id, access_token_encrypted");
        expect(Boolean(error) || (data ?? []).length === 0).toBe(true);
      }

      // RPCs transacionais restritas a service_role falham fechado para authenticated e anon
      const { error: authDeactErr } = await ownerA.client.rpc(
        "deactivate_retail_payment_connection_tx",
        {
          p_tenant_id: tenantAId,
          p_connection_id: connAId,
          p_mode: "disconnect",
        }
      );
      expect(authDeactErr).not.toBeNull();

      const { error: anonDeactErr } = await anonClient.rpc(
        "deactivate_retail_payment_connection_tx",
        {
          p_tenant_id: tenantAId,
          p_connection_id: connAId,
          p_mode: "disconnect",
        }
      );
      expect(anonDeactErr).not.toBeNull();

      // list_retail_payment_connections_summary e get_retail_payment_routing_config: ownerA/managerA/padmin OK; staffA/ownerB/external/anon bloqueados
      const { data: listOwner, error: listOwnerErr } = await ownerA.client.rpc(
        "list_retail_payment_connections_summary",
        { p_tenant_id: tenantAId }
      );
      expect(listOwnerErr).toBeNull();
      expect(listOwner?.length).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(listOwner)).not.toContain("TEST-DEVESSENT-SANDBOX");

      const { error: listMgrErr } = await managerA.client.rpc(
        "list_retail_payment_connections_summary",
        { p_tenant_id: tenantAId }
      );
      expect(listMgrErr).toBeNull();

      const { error: listPadminErr } = await platformAdmin.client.rpc(
        "list_retail_payment_connections_summary",
        { p_tenant_id: tenantAId }
      );
      expect(listPadminErr).toBeNull();

      for (const blockedClient of [staffA.client, ownerB.client, externalUser.client, anonClient]) {
        const { error: lErr } = await blockedClient.rpc(
          "list_retail_payment_connections_summary",
          { p_tenant_id: tenantAId }
        );
        expect(lErr?.message).toMatch(/FORBIDDEN|permission/i);
      }

      // get_retail_payment_routing_config: ownerA/managerA/padmin OK; staffA/ownerB/external/anon bloqueados
      const { error: getRouteOwnerErr } = await ownerA.client.rpc(
        "get_retail_payment_routing_config",
        { p_tenant_id: tenantAId }
      );
      expect(getRouteOwnerErr).toBeNull();

      const { error: getRouteMgrErr } = await managerA.client.rpc(
        "get_retail_payment_routing_config",
        { p_tenant_id: tenantAId }
      );
      expect(getRouteMgrErr).toBeNull();

      const { error: getRouteAdminErr } = await platformAdmin.client.rpc(
        "get_retail_payment_routing_config",
        { p_tenant_id: tenantAId }
      );
      expect(getRouteAdminErr).toBeNull();

      for (const blockedClient of [staffA.client, ownerB.client, externalUser.client, anonClient]) {
        const { error: rErr } = await blockedClient.rpc(
          "get_retail_payment_routing_config",
          { p_tenant_id: tenantAId }
        );
        expect(rErr?.message).toMatch(/FORBIDDEN|permission/i);
      }

      // upsert_retail_payment_routing_config: ownerA e platformAdmin permitidos; managerA, staffA, ownerB, externalUser, anon bloqueados
      const { error: mgrErr } = await managerA.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(mgrErr?.message).toMatch(/FORBIDDEN|permission/i);

      const { error: staffErr } = await staffA.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(staffErr?.message).toMatch(/FORBIDDEN|permission/i);

      const { error: crossErr } = await ownerB.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(crossErr?.message).toMatch(/FORBIDDEN|permission/i);

      const { error: extErr } = await externalUser.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(extErr?.message).toMatch(/FORBIDDEN|permission/i);

      const { error: anonRoutingErr } = await anonClient.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(anonRoutingErr?.message).toMatch(/FORBIDDEN|permission/i);

      // ownerA tentando apontar conexao pertencente a Empresa B deve ser bloqueado pelo RPC e FKs compostas
      const { error: crossConnErr } = await ownerA.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connBId,
          p_hosted_checkout_enabled: true,
        }
      );
      expect(crossConnErr?.message).toMatch(/ROUTING_INVALID_HOSTED_CONNECTION/i);

      // ownerA salva roteamento valido da Empresa A
      const { data: okRouting, error: okErr } = await ownerA.client.rpc(
        "upsert_retail_payment_routing_config",
        {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
          p_max_installments: 1,
          p_interest_payer_policy: "buyer_pays",
          p_installments_without_interest_max: 1,
        }
      );
      expect(okErr).toBeNull();
      const routingRow = Array.isArray(okRouting) ? okRouting[0] : okRouting;
      expect(routingRow?.hosted_checkout_connection_id).toBe(connAId);

      // Leitura direta RLS em retail_payment_routing_configs e retail_payments isola Empresa B e usuario externo
      const { data: rlsRoutingB } = await ownerB.client
        .from("retail_payment_routing_configs")
        .select("id")
        .eq("tenant_id", tenantAId);
      expect(rlsRoutingB ?? []).toHaveLength(0);

      const { data: rlsExt } = await externalUser.client
        .from("retail_payment_routing_configs")
        .select("id");
      expect(rlsExt ?? []).toHaveLength(0);

      const { data: rlsDirectInsert, error: rlsInsertErr } = await ownerA.client
        .from("retail_payment_routing_configs")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          environment: "sandbox",
          hosted_checkout_connection_id: connAId,
          hosted_checkout_enabled: true,
        });
      expect(rlsDirectInsert).toBeNull();
      expect(rlsInsertErr).not.toBeNull();

      // Servico RBAC: manager nao cadastra conexao; staff nao altera roteamento
      await expect(
        RetailPaymentService.connectStorePaymentConnection({
          supabase: managerA.client,
          context: {
            userId: managerA.id,
            tenantId: tenantAId,
            tenantName: `QA Empresa A ${runId}`,
            slug: storeASlug,
            status: "active",
            role: "manager",
          },
          rawInput: {
            provider: "mercado_pago",
            environment: "sandbox",
            connectionMode: "manual",
            sellerAccountId: "MP-MGR-DENIED",
            sellerAccountLabel: "Negado",
            accessToken: "TEST-DEVESSENT-SANDBOX-MGR-DENIED",
            webhookSecret: "wh_secret_mgr_denied_0123456789",
          },
        })
      ).rejects.toThrow(/owner|Platform Admin/i);

      await expect(
        RetailPaymentService.upsertStorePaymentRouting({
          supabase: staffA.client,
          context: {
            userId: staffA.id,
            tenantId: tenantAId,
            tenantName: `QA Empresa A ${runId}`,
            slug: storeASlug,
            status: "active",
            role: "staff",
          },
          rawInput: {
            pixConnectionId: null,
            cardConnectionId: null,
            hostedCheckoutConnectionId: connAId,
            pixEnabled: false,
            cardEnabled: false,
            hostedCheckoutEnabled: true,
            maxInstallments: 1,
            interestPayerPolicy: "buyer_pays",
            installmentsWithoutInterestMax: 1,
          },
        })
      ).rejects.toThrow(/owner|Platform Admin/i);

      evidenceReport.rlsAndRbacChecks = {
        directTableBlockedForNonServiceRoles: true,
        rpcDeactivateBlockedForAuthenticatedAndAnon: true,
        listConnectionsSummaryRbacPassed: true,
        routingConfigRbacAndCrossTenantBlocked: true,
        serviceRbacEnforced: true,
      };
    });

    it("2. Executa Stage 1 (pos-000016): app nova v1, registry, roteamento, sessao concorrente, cancelamento, imutabilidade, cofre v1/v2 e bloqueios Stage 1", async () => {
      process.env.PAYMENT_VAULT_WRITE_FORMAT = "v1";
      process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "false";

      // Provider registry & capabilities
      expect(paymentProviderRegistry.isOperational("mercado_pago", "sandbox")).toBe(true);
      expect(() => paymentProviderRegistry.resolve("pagarme", "sandbox")).toThrow(
        /PROVIDER_NOT_IMPLEMENTED|nao esta operacional|não está operacional/i
      );

      const ownerCtx = {
        userId: ownerA.id,
        tenantId: tenantAId,
        tenantName: `QA Empresa A ${runId}`,
        slug: storeASlug,
        status: "active" as const,
        role: "owner" as const,
      };

      const conns = await RetailPaymentService.listStorePaymentConnections({
        supabase: ownerA.client,
        context: ownerCtx,
      });
      const activeConnA = conns.find((c) => c.id === connAId);
      expect(activeConnA?.capabilities?.hostedCheckoutFallback).toBe(true);
      expect(activeConnA?.capabilities?.pixTransparent).toBe(false);

      const { data: orderRow } = await adminClient
        .from("retail_orders")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          order_number: `PED-QA-${runId.slice(-5)}`,
          public_token_hash: "f".repeat(64),
          status: "confirmed",
          payment_status: "not_started",
          channel: "storefront",
          currency: "BRL",
          subtotal_cents: 12000,
          shipping_fee_cents: 0,
          discount_cents: 0,
          total_cents: 12000,
          customer_name: "Comprador QA Real",
          customer_phone: "11988887777",
          delivery_mode: "pickup",
        })
        .select()
        .single();

      await adminClient.from("retail_order_items").insert({
        order_id: orderRow!.id,
        tenant_id: tenantAId,
        product_id: productAId,
        variant_id: variantAId,
        product_name_snapshot: "Produto QA Payment Hub",
        variant_name_snapshot: "Padrao",
        sku_snapshot: `SKU-QA-${runId}`,
        unit_price_cents: 12000,
        quantity: 1,
        line_total_cents: 12000,
      });

      const share = await RetailPaymentService.generateOrderPaymentShareLink({
        supabase: ownerA.client,
        context: ownerCtx,
        orderId: orderRow!.id,
      });

      // Concorrencia real de idempotencia na criacao de sessao
      const sharedIdem = `idem_qa_1_${runId}`;
      const [sess1, sess2] = await Promise.all([
        RetailPaymentService.initiatePaymentSessionByShareToken({
          storeSlug: storeASlug,
          shareToken: share.shareToken,
          idempotencyKey: sharedIdem,
          appBaseUrl: "http://localhost:3000",
        }),
        RetailPaymentService.initiatePaymentSessionByShareToken({
          storeSlug: storeASlug,
          shareToken: share.shareToken,
          idempotencyKey: sharedIdem,
          appBaseUrl: "http://localhost:3000",
        }),
      ]);
      expect(sess1.paymentId).toBe(sess2.paymentId);
      const session = sess1;

      // Trigger de imutabilidade em retail_payment_connections bloqueia alteracao direta de seller_account_id com historico
      const { error: mutConnErr } = await adminClient
        .from("retail_payment_connections")
        .update({ seller_account_id: "MP-HIJACKED-SELLER" })
        .eq("id", connAId);
      expect(mutConnErr?.message).toMatch(/IMMUTABLE_CONNECTION_IDENTITY/i);

      // Trigger de imutabilidade em retail_payments bloqueia alteracao de connection_id e seller_account_id
      const { error: mutPayErr } = await adminClient
        .from("retail_payments")
        .update({ seller_account_id: "MP-HIJACKED-SELLER" })
        .eq("id", session.paymentId);
      expect(mutPayErr?.message).toMatch(/IMMUTABLE_PAYMENT_BINDING/i);

      // ON DELETE RESTRICT bloqueia exclusao fisica de conexao com pagamento vinculado
      const { error: delConnErr } = await adminClient
        .from("retail_payment_connections")
        .delete()
        .eq("id", connAId);
      expect(delConnErr).not.toBeNull();

      // Webhook assinado + reconciliacao para pagamento aprovado
      const simExtPayId = `mp_cloud_qa_${runId}`;
      const simRes = await RetailPaymentService.simulateSandboxProviderOutcome({
        tenantId: tenantAId,
        orderId: orderRow!.id,
        outcome: "approved",
        paymentMethod: "pix",
        customExternalPaymentId: simExtPayId,
        customExternalEventId: `evt_qa_${runId}`,
      });
      expect(simRes.paymentStatus).toBe("paid");

      const recRes = await RetailPaymentService.reconcilePayment({
        supabase: ownerA.client,
        context: ownerCtx,
        paymentId: session.paymentId,
      });
      expect(recRes.status).toBe("paid");

      // Isolamento RLS em retail_payments apos pagamento criado
      const { data: rlsPayB } = await ownerB.client
        .from("retail_payments")
        .select("id")
        .eq("tenant_id", tenantAId);
      expect(rlsPayB ?? []).toHaveLength(0);

      const { data: rlsPayExt } = await externalUser.client
        .from("retail_payments")
        .select("id")
        .eq("tenant_id", tenantAId);
      expect(rlsPayExt ?? []).toHaveLength(0);

      const { data: rlsPayAnon } = await anonClient
        .from("retail_payments")
        .select("id")
        .eq("tenant_id", tenantAId);
      expect(rlsPayAnon ?? []).toHaveLength(0);

      // Ciclo adicional de cancelamento de pagamento pendente
      const { data: orderCancelRow } = await adminClient
        .from("retail_orders")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          order_number: `PED-QAC-${runId.slice(-4)}`,
          public_token_hash: "e".repeat(64),
          status: "confirmed",
          payment_status: "not_started",
          channel: "storefront",
          currency: "BRL",
          subtotal_cents: 12000,
          shipping_fee_cents: 0,
          discount_cents: 0,
          total_cents: 12000,
          customer_name: "Comprador Cancelamento",
          customer_phone: "11977776666",
          delivery_mode: "pickup",
        })
        .select()
        .single();

      await adminClient.from("retail_order_items").insert({
        order_id: orderCancelRow!.id,
        tenant_id: tenantAId,
        product_id: productAId,
        variant_id: variantAId,
        product_name_snapshot: "Produto QA Payment Hub",
        variant_name_snapshot: "Padrao",
        sku_snapshot: `SKU-QA-${runId}`,
        unit_price_cents: 12000,
        quantity: 1,
        line_total_cents: 12000,
      });

      const shareCancel = await RetailPaymentService.generateOrderPaymentShareLink({
        supabase: ownerA.client,
        context: ownerCtx,
        orderId: orderCancelRow!.id,
      });
      const sessCancel = await RetailPaymentService.initiatePaymentSessionByShareToken({
        storeSlug: storeASlug,
        shareToken: shareCancel.shareToken,
        idempotencyKey: `idem_qa_cancel_${runId}`,
        appBaseUrl: "http://localhost:3000",
      });
      const cancelledRes = await RetailPaymentService.expireOrCancelPendingPayment({
        supabase: ownerA.client,
        context: ownerCtx,
        paymentId: sessCancel.paymentId,
        mode: "cancelled",
      });
      expect(cancelledRes.status).toBe("cancelled");

      // Bloqueio Stage 1: troca de titularidade com historico e multiconexao ficam bloqueadas
      await expect(
        RetailPaymentService.connectStorePaymentConnection({
          supabase: ownerA.client,
          context: ownerCtx,
          rawInput: {
            provider: "mercado_pago",
            environment: "sandbox",
            connectionMode: "manual",
            sellerAccountId: `MP-BLOCKED-${runId}`,
            sellerAccountLabel: "Bloqueado Stage 1",
            accessToken: "TEST-DEVESSENT-SANDBOX-BLOCKED-S1",
            webhookSecret: "wh_secret_blocked_s1_0123456789",
          },
        })
      ).rejects.toThrow(/STAGE1_CONNECTION_REPLACEMENT_BLOCKED/i);

      await expect(
        RetailPaymentService.connectStorePaymentConnection({
          supabase: ownerA.client,
          context: ownerCtx,
          rawInput: {
            provider: "xampp_sandbox",
            environment: "sandbox",
            connectionMode: "manual",
            sellerAccountId: `XAMPP-BLOCKED-${runId}`,
            sellerAccountLabel: "Bloqueado Multiconexao S1",
            accessToken: "TEST-DEVESSENT-SANDBOX-BLOCKED-MULTI",
            webhookSecret: "wh_secret_blocked_multi_0123456789",
          },
        })
      ).rejects.toThrow(/STAGE1_SINGLE_CONNECTION_ONLY/i);

      // Concorrencia simultanea em upsert_retail_payment_routing_config por sessoes independentes
      const concRouting = await Promise.all([
        ownerA.client.rpc("upsert_retail_payment_routing_config", {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
          p_max_installments: 3,
          p_interest_payer_policy: "buyer_pays",
          p_installments_without_interest_max: 1,
        }),
        platformAdmin.client.rpc("upsert_retail_payment_routing_config", {
          p_tenant_id: tenantAId,
          p_hosted_checkout_connection_id: connAId,
          p_hosted_checkout_enabled: true,
          p_max_installments: 6,
          p_interest_payer_policy: "buyer_pays",
          p_installments_without_interest_max: 1,
        }),
      ]);
      expect(concRouting.every((r) => r.error === null)).toBe(true);

      // Desativacao segura em Tenant B sem excluir linha
      const deactB = await RetailPaymentService.deactivateStorePaymentConnection({
        supabase: ownerB.client,
        context: {
          userId: ownerB.id,
          tenantId: tenantBId,
          tenantName: `QA Empresa B ${runId}`,
          slug: storeBSlug,
          status: "active",
          role: "owner",
        },
        rawInput: { connectionId: connBId, mode: "disconnect" },
      });
      expect(deactB.status).toBe("disconnected");

      // Verifica escrita transicional v1, migracao v1 -> v2, AAD incorreto e ciphertext adulterado
      const v1Sample = encryptConnectionSecretForStorage(
        "TEST-QA-SECRET-123",
        {
          tenantId: tenantAId,
          storeId: storeAId,
          connectionId: connAId,
          provider: "mercado_pago",
          environment: "sandbox",
          field: "access_token",
        },
        { format: "v1" }
      );
      expect(v1Sample.ciphertext.startsWith("v1:")).toBe(true);

      const mig = migrateLegacySecretToV2({
        cipherPayload: v1Sample.ciphertext,
        context: {
          tenantId: tenantAId,
          storeId: storeAId,
          connectionId: connAId,
          provider: "mercado_pago",
          environment: "sandbox",
          field: "access_token",
        },
      });
      expect(mig.targetVersion).toBe(2);
      expect(
        decryptConnectionSecret(mig.migratedCiphertext, {
          tenantId: tenantAId,
          storeId: storeAId,
          connectionId: connAId,
          provider: "mercado_pago",
          environment: "sandbox",
          field: "access_token",
        }).plainText
      ).toBe("TEST-QA-SECRET-123");

      expect(() =>
        decryptConnectionSecret(mig.migratedCiphertext, {
          tenantId: tenantBId,
          storeId: storeAId,
          connectionId: connAId,
          provider: "mercado_pago",
          environment: "sandbox",
          field: "access_token",
        })
      ).toThrow(/Falha na verificação criptográfica/i);

      const parts = mig.migratedCiphertext.split(":");
      const tampered = `v2:${parts[1]}:${parts[2]}:${parts[3]}:${(parts[4][0] === "A" ? "B" : "A") + parts[4].slice(1)}`;
      expect(() =>
        decryptConnectionSecret(tampered, {
          tenantId: tenantAId,
          storeId: storeAId,
          connectionId: connAId,
          provider: "mercado_pago",
          environment: "sandbox",
          field: "access_token",
        })
      ).toThrow(/Falha na verificação criptográfica/i);

      expect(session.paymentId).toBe(simRes.paymentId);
      expect(typeof rotateConnectionSecret).toBe("function");
      expect(typeof buildMercadoPagoWebhookSignature).toBe("function");
      expect(typeof MercadoPagoSandboxProvider).toBe("function");

      evidenceReport.stage1Checks = {
        providerRegistryPassed: true,
        concurrentIdempotentSessionDeduplicated: true,
        immutableTriggersAndOnDeleteRestrictEnforced: true,
        reconciliationAndCancellationPassed: true,
        stage1MulticonnectionBlocked: true,
        concurrentRoutingUpsertConsistent: true,
        tenantBDisconnectPreservedRow: true,
        vaultV1V2AadTamperVerified: true,
      };
    });

    it.runIf(STAGE_TARGET >= 2)(
      "3. Stage 2 (pos-000017): multiconexao, substituicao de titularidade, arquivamento imutavel, concorrencia 23505, ambiente e rotas publicas",
      async () => {
        const prevMulti = process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED;
        process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "true";
        process.env.PAYMENT_VAULT_WRITE_FORMAT = "v1";

        try {
          const ownerCtx = {
            userId: ownerA.id,
            tenantId: tenantAId,
            tenantName: `QA Empresa A ${runId}`,
            slug: storeASlug,
            status: "active" as const,
            role: "owner" as const,
          };

          const replaced = await RetailPaymentService.connectStorePaymentConnection({
            supabase: ownerA.client,
            context: ownerCtx,
            rawInput: {
              provider: "mercado_pago",
              environment: "sandbox",
              connectionMode: "manual",
              sellerAccountId: `MP-QA-NEW-${runId}`,
              sellerAccountLabel: "Nova Conta Loja A",
              accessToken: "TEST-DEVESSENT-SANDBOX-NEW-A-002",
              webhookSecret: "wh_secret_new_conn_a_0123456789",
            },
          });
          expect(replaced.id).not.toBe(connAId);
          expect(replaced.status).toBe("connected");

          const list = await RetailPaymentService.listStorePaymentConnections({
            supabase: ownerA.client,
            context: ownerCtx,
          });
          const oldEntry = list.find((c) => c.id === connAId);
          expect(oldEntry?.status).toBe("archived");
          expect(oldEntry?.archivedAt).not.toBeNull();

          // Conexao arquivada nao pode retornar para disconnected nem violar chk_retail_payment_connections_archived_consistency
          const { error: revArchiveErr } = await adminClient.rpc(
            "deactivate_retail_payment_connection_tx",
            {
              p_tenant_id: tenantAId,
              p_connection_id: connAId,
              p_mode: "disconnect",
            }
          );
          expect(revArchiveErr?.message).toMatch(/CONNECTION_ALREADY_ARCHIVED/i);

          const { error: chkConsErr } = await adminClient
            .from("retail_payment_connections")
            .update({ status: "connected" })
            .eq("id", connAId);
          expect(chkConsErr).not.toBeNull();

          // Pagamentos historicos permanecem vinculados a connAId e ON DELETE RESTRICT segue ativo
          const { data: histPayments } = await adminClient
            .from("retail_payments")
            .select("id, connection_id, seller_account_id, amount_cents")
            .eq("tenant_id", tenantAId);
          expect(histPayments?.some((p) => p.connection_id === connAId)).toBe(true);

          const { error: delArchivedErr } = await adminClient
            .from("retail_payment_connections")
            .delete()
            .eq("id", connAId);
          expect(delArchivedErr).not.toBeNull();

          // Atualiza roteamento para a nova conexao e valida rota publica sem quebra
          await RetailPaymentService.upsertStorePaymentRouting({
            supabase: ownerA.client,
            context: ownerCtx,
            rawInput: {
              pixConnectionId: null,
              cardConnectionId: null,
              hostedCheckoutConnectionId: replaced.id!,
              pixEnabled: false,
              cardEnabled: false,
              hostedCheckoutEnabled: true,
              maxInstallments: 1,
              interestPayerPolicy: "buyer_pays",
              installmentsWithoutInterestMax: 1,
            },
          });

          const { data: orderAfterReplace } = await adminClient
            .from("retail_orders")
            .insert({
              tenant_id: tenantAId,
              store_id: storeAId,
              order_number: `PED-QAR-${runId.slice(-4)}`,
              public_token_hash: "d".repeat(64),
              status: "confirmed",
              payment_status: "not_started",
              channel: "storefront",
              currency: "BRL",
              subtotal_cents: 12000,
              shipping_fee_cents: 0,
              discount_cents: 0,
              total_cents: 12000,
              customer_name: "Comprador Nova Conta",
              customer_phone: "11966665555",
              delivery_mode: "pickup",
            })
            .select()
            .single();

          const shareNew = await RetailPaymentService.generateOrderPaymentShareLink({
            supabase: ownerA.client,
            context: ownerCtx,
            orderId: orderAfterReplace!.id,
          });
          const publicShare = await RetailPaymentService.getPublicPaymentShareView({
            storeSlug: storeASlug,
            shareToken: shareNew.shareToken,
          });
          expect(publicShare).not.toBeNull();
          expect(publicShare?.canInitiatePayment).toBe(true);
          expect(publicShare?.receiverAccountLabel).toBe("Nova Conta Loja A");

          // Multi-conexao simultanea: segunda conexao em slot distinto (xampp_sandbox) na mesma loja coexiste com mercado_pago
          const { data: secondSlotConn, error: secondSlotErr } = await adminClient
            .from("retail_payment_connections")
            .insert({
              tenant_id: tenantAId,
              store_id: storeAId,
              provider: "xampp_sandbox",
              environment: "sandbox",
              status: "connected",
              seller_account_id: `XAMPP-SLOT-${runId}`,
              seller_account_label: "Slot Secundario Teste",
            })
            .select("id")
            .single();
          expect(secondSlotErr).toBeNull();
          expect(secondSlotConn?.id).toBeTruthy();

          // Concorrencia real e colisao de unicidade no indice parcial uq_retail_payment_connections_active_slot
          const raceResults = await Promise.all([
            adminClient.from("retail_payment_connections").insert({
              tenant_id: tenantBId,
              store_id: storeBId,
              provider: "xampp_sandbox",
              environment: "sandbox",
              status: "connected",
              seller_account_id: `RACE-1-${runId}`,
              seller_account_label: "Race 1",
            }),
            adminClient.from("retail_payment_connections").insert({
              tenant_id: tenantBId,
              store_id: storeBId,
              provider: "xampp_sandbox",
              environment: "sandbox",
              status: "connected",
              seller_account_id: `RACE-2-${runId}`,
              seller_account_label: "Race 2",
            }),
          ]);
          const raceSuccessCount = raceResults.filter((r) => r.error === null).length;
          const raceConflictCount = raceResults.filter(
            (r) => r.error?.code === "23505"
          ).length;
          expect(raceSuccessCount).toBe(1);
          expect(raceConflictCount).toBe(1);

          // Separacao estrita de ambiente no banco (production rejeitado)
          const { error: prodEnvErr } = await adminClient
            .from("retail_payment_connections")
            .insert({
              tenant_id: tenantBId,
              store_id: storeBId,
              provider: "mercado_pago",
              environment: "production",
              status: "connected",
              seller_account_id: "PROD-FORBIDDEN",
            });
          expect(prodEnvErr).not.toBeNull();

          // connectSellerAccount pos-000017 (sem onConflict tenant_id) + disconnectSellerAccount preservando archived
          const adminUpdated = await RetailPaymentService.connectSellerAccount({
            supabase: platformAdmin.client,
            actorUserId: platformAdmin.id,
            actorRole: "platform_admin",
            rawInput: {
              tenantId: tenantAId,
              provider: "mercado_pago",
              environment: "sandbox",
              sellerAccountId: `MP-QA-REPLACED-3-${runId}`,
              sellerAccountLabel: "Conta Loja A Ciclo 3",
              accessToken: "TEST-DEVESSENT-SANDBOX-CYCLE-3",
              webhookSecret: "wh_secret_cycle3_0123456789",
            },
          });
          expect(adminUpdated.sellerAccountId).toBe(`MP-QA-REPLACED-3-${runId}`);

          await RetailPaymentService.disconnectSellerAccount({
            supabase: platformAdmin.client,
            actorUserId: platformAdmin.id,
            actorRole: "platform_admin",
            tenantId: tenantAId,
          });
          const { data: oldAfterDisconnect } = await adminClient
            .from("retail_payment_connections")
            .select("status, archived_at")
            .eq("id", connAId)
            .single();
          expect(oldAfterDisconnect?.status).toBe("archived");
          expect(oldAfterDisconnect?.archived_at).not.toBeNull();

          evidenceReport.stage2Checks = {
            ownerReplacementArchivedPrevious: true,
            archivedConnectionCannotRegress: true,
            historicalPaymentsPreservedAndRestricted: true,
            publicShareRouteCompatiblePostReplacement: true,
            multiConnectionSimultaneousSlotsAllowed: true,
            concurrentActiveSlotCollisionEnforced23505: true,
            productionEnvironmentRejectedByDbConstraint: true,
            connectAndDisconnectSellerAccountPost000017Passed: true,
          };
        } finally {
          if (prevMulti === undefined) {
            delete process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED;
          } else {
            process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = prevMulti;
          }
        }
      }
    );
  }
);
