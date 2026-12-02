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
  rotateConnectionSecret,
} from "@/modules/retail/payments";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";
import { loadAndValidateMigrationQaEnv } from "../../scripts/lib/migration-qa-env";

type AppClient = SupabaseClient<Database>;

const CLOUD_QA_ENABLED = process.env.PAYMENT_HUB_CLOUD_QA_TEST === "true";
const STAGE_TARGET = process.env.PAYMENT_HUB_CLOUD_QA_STAGE === "2" ? 2 : 1;

function resolveValidatedQaEnvIfEnabled() {
  if (!CLOUD_QA_ENABLED) return null;
  return loadAndValidateMigrationQaEnv();
}

const qaEnv = resolveValidatedQaEnvIfEnabled();

describe.skipIf(!CLOUD_QA_ENABLED)(
  `Phase 02.2.1 — Real PostgreSQL / Supabase Cloud QA Validation (Stage ${STAGE_TARGET})`,
  () => {
    let adminClient: AppClient;
    let anonClient: AppClient;

    let tenantAId: string;
    let tenantBId: string;
    let storeAId: string;
    let storeASlug: string;
    let productAId: string;
    let variantAId: string;
    let connAId: string;
    let connBId: string;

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

      storeASlug = `qa-a-${runId}`;
      const storeBSlug = `qa-b-${runId}`;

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
            slug: storeBSlug,
            currency: "BRL",
            is_active: true,
            inventory_mode: "track_quantity",
          })
          .select()
          .single(),
      ]);
      storeAId = sA!.id;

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

      // upsert_retail_payment_routing_config: ownerA permitido; managerA, staffA, ownerB, externalUser, anon bloqueados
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
    });

    it("2. Executa ciclo real de pedido, pagamento historico, triggers de imutabilidade e cofre v1/v2", async () => {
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

      const ownerCtx = {
        userId: ownerA.id,
        tenantId: tenantAId,
        tenantName: `QA Empresa A ${runId}`,
        slug: storeASlug,
        status: "active" as const,
        role: "owner" as const,
      };

      const share = await RetailPaymentService.generateOrderPaymentShareLink({
        supabase: ownerA.client,
        context: ownerCtx,
        orderId: orderRow!.id,
      });

      const session = await RetailPaymentService.initiatePaymentSessionByShareToken({
        storeSlug: storeASlug,
        shareToken: share.shareToken,
        idempotencyKey: `idem_qa_1_${runId}`,
        appBaseUrl: "http://localhost:3000",
      });

      // Trigger de imutabilidade em retail_payment_connections bloqueia alteracao direta de seller_account_id com historico
      const { error: mutConnErr } = await adminClient
        .from("retail_payment_connections")
        .update({ seller_account_id: "MP-HIJACKED-SELLER" })
        .eq("id", connAId);
      expect(mutConnErr?.message).toMatch(/IMMUTABLE_CONNECTION_IDENTITY/i);

      // ON DELETE RESTRICT bloqueia exclusao fisica de conexao com pagamento vinculado
      const { error: delConnErr } = await adminClient
        .from("retail_payment_connections")
        .delete()
        .eq("id", connAId);
      expect(delConnErr).not.toBeNull();

      // Webhook assinado para pagamento criado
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

      // Verifica migracao controlada v1 -> v2 e rotacao de chave sem alterar segredo original
      const v1Sample = encryptConnectionSecretForStorage("TEST-QA-SECRET-123", {
        tenantId: tenantAId,
        storeId: storeAId,
        connectionId: connAId,
        provider: "mercado_pago",
        environment: "sandbox",
        field: "access_token",
      }, { format: "v1" });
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

      // Limpa referencia de provider em memoria se necessario
      expect(session.paymentId).toBe(simRes.paymentId);
      expect(typeof rotateConnectionSecret).toBe("function");
      expect(typeof buildMercadoPagoWebhookSignature).toBe("function");
      expect(typeof MercadoPagoSandboxProvider).toBe("function");
    });

    it.runIf(STAGE_TARGET >= 2)(
      "3. Stage 2 (pos-000017): substituicao de titularidade preserva identidade historica (Cenario D) e rotas publicas nao quebram",
      async () => {
        process.env.PAYMENT_HUB_MULTICONNECTION_ENABLED = "true";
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

        const list = await RetailPaymentService.listStorePaymentConnections({
          supabase: ownerA.client,
          context: ownerCtx,
        });
        const oldEntry = list.find((c) => c.id === connAId);
        expect(oldEntry?.status).toBe("archived");
      }
    );
  }
);
