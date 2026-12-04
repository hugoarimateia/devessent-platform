import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/types/database.types";
import {
  encryptConnectionSecretForStorage,
  hashOAuthTokenSha256,
} from "@/modules/retail/payments";
import { resolveActivePaymentHubQaEnv } from "../../scripts/lib/migration-qa-env";

type AppClient = SupabaseClient<Database>;

const qaEnv = resolveActivePaymentHubQaEnv();
const QA_ENABLED = qaEnv !== null;
const STAGE_TARGET =
  (process.env.PAYMENT_HUB_QA_STAGE || process.env.PAYMENT_HUB_CLOUD_QA_STAGE) === "2"
    ? 2
    : 1;

describe.skipIf(!QA_ENABLED)(
  `Phase 02.3 — Real PostgreSQL Merchant Connection, OAuth & Scoped Webhooks QA (Stage ${STAGE_TARGET})`,
  () => {
    let adminClient: AppClient;
    let anonClient: AppClient;

    let tenantAId: string;
    let tenantBId: string;
    let storeAId: string;
    let ownerA: { id: string; client: AppClient };
    let managerA: { id: string; client: AppClient };
    let staffA: { id: string; client: AppClient };
    let ownerB: { id: string; client: AppClient };

    const cleanupTenantIds: string[] = [];
    const cleanupUserIds: string[] = [];

    function makeUserClient(): AppClient {
      return createClient<Database>(qaEnv!.supabaseUrl, qaEnv!.anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
    }

    async function createTestUser(prefix: string, fullName: string) {
      const email = `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@qa-023.devessent.test`;
      const password = `Qa023#${Date.now()}!Xy9`;
      const { data, error } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (error || !data.user) {
        throw new Error(`Falha ao criar usuário QA ${prefix}: ${error?.message}`);
      }
      cleanupUserIds.push(data.user.id);

      const client = makeUserClient();
      const { error: signErr } = await client.auth.signInWithPassword({ email, password });
      if (signErr) {
        throw new Error(`Falha ao autenticar usuário QA ${prefix}: ${signErr.message}`);
      }
      return { id: data.user.id, client };
    }

    beforeAll(async () => {
      if (!qaEnv) throw new Error("Ambiente QA PostgreSQL ausente.");
      process.env.NEXT_PUBLIC_SUPABASE_URL = qaEnv.supabaseUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = qaEnv.anonKey;
      process.env.SUPABASE_SERVICE_ROLE_KEY = qaEnv.serviceRoleKey;
      process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = qaEnv.paymentEncryptionKey;

      adminClient = createClient<Database>(qaEnv.supabaseUrl, qaEnv.serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      anonClient = makeUserClient();

      ownerA = await createTestUser("owner-a", "Owner Loja A");
      managerA = await createTestUser("manager-a", "Manager Loja A");
      staffA = await createTestUser("staff-a", "Staff Loja A");
      ownerB = await createTestUser("owner-b", "Owner Loja B");

      const slugSuffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      const { data: tA } = await adminClient
        .from("tenants")
        .insert({
          name: "QA 02.3 Store A",
          slug: `qa023-a-${slugSuffix}`,
          status: "active",
        })
        .select("id")
        .single();
      const { data: tB } = await adminClient
        .from("tenants")
        .insert({
          name: "QA 02.3 Store B",
          slug: `qa023-b-${slugSuffix}`,
          status: "active",
        })
        .select("id")
        .single();

      if (!tA || !tB) throw new Error("Falha ao criar tenants QA.");
      tenantAId = tA.id;
      tenantBId = tB.id;
      cleanupTenantIds.push(tenantAId, tenantBId);

      await adminClient.from("tenant_memberships").insert([
        { tenant_id: tenantAId, user_id: ownerA.id, role: "owner" },
        { tenant_id: tenantAId, user_id: managerA.id, role: "manager" },
        { tenant_id: tenantAId, user_id: staffA.id, role: "staff" },
        { tenant_id: tenantBId, user_id: ownerB.id, role: "owner" },
      ]);

      const { data: stA, error: stErr } = await adminClient
        .from("retail_stores")
        .insert({
          tenant_id: tenantAId,
          store_name: "Loja A 02.3",
          slug: `loja-a-${slugSuffix}`,
          currency: "BRL",
          is_active: true,
          inventory_mode: "track_quantity",
        })
        .select("id")
        .single();
      if (stErr || !stA) throw new Error(`Falha ao criar retail_store A: ${stErr?.message}`);
      storeAId = stA.id;
    });

    afterAll(async () => {
      if (!adminClient) return;
      for (const tId of cleanupTenantIds) {
        await adminClient.from("retail_payment_oauth_states").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_routing_configs").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_events").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_attempts").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payments").delete().eq("tenant_id", tId);
        await adminClient.from("retail_orders").delete().eq("tenant_id", tId);
        await adminClient.from("retail_payment_connections").delete().eq("tenant_id", tId);
        await adminClient.from("retail_stores").delete().eq("tenant_id", tId);
        await adminClient.from("tenant_memberships").delete().eq("tenant_id", tId);
        await adminClient.from("tenants").delete().eq("id", tId);
      }
      for (const uId of cleanupUserIds) {
        await adminClient.auth.admin.deleteUser(uId);
      }
    });

    it("1. Bloqueia acesso direto anon/authenticated à tabela retail_payment_oauth_states e RPCs service-only", async () => {
      const { error: anonErr } = await anonClient
        .from("retail_payment_oauth_states")
        .select("id")
        .limit(1);
      expect(anonErr).not.toBeNull();

      const { error: ownerDirectErr } = await ownerA.client
        .from("retail_payment_oauth_states")
        .select("id")
        .limit(1);
      expect(ownerDirectErr).not.toBeNull();

      const { error: rpcOwnerClaimErr } = await ownerA.client.rpc(
        "claim_retail_payment_oauth_state_tx",
        {
          p_state_hash: "a".repeat(64),
          p_actor_user_id: ownerA.id,
          p_expected_tenant_id: tenantAId,
        }
      );
      expect(rpcOwnerClaimErr).not.toBeNull();
      expect(rpcOwnerClaimErr?.code).not.toBe("PGRST202");

      const { error: rpcOwnerRevokeErr } = await ownerA.client.rpc(
        "mark_retail_payment_connection_revoked_tx",
        {
          p_tenant_id: tenantAId,
          p_connection_id: randomUUID(),
          p_source: "provider_webhook",
          p_error_code: "TEST",
        }
      );
      expect(rpcOwnerRevokeErr).not.toBeNull();
    });

    it("2. Garante single-use claim de OAuth state, imutabilidade de public_id, v2 summary RBAC e preservação histórica", async () => {
      // Estado OAuth single-use
      const rawState = `qa-state-${randomUUID()}`;
      const stateHash = hashOAuthTokenSha256(rawState);
      const nonceHash = hashOAuthTokenSha256(randomUUID());

      const { data: stateRow, error: stateInsErr } = await adminClient
        .from("retail_payment_oauth_states")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          actor_user_id: ownerA.id,
          provider: "mercado_pago",
          environment: "sandbox",
          state_hash: stateHash,
          nonce_hash: nonceHash,
          code_challenge: "a".repeat(43),
          code_verifier_encrypted: "v2:dummy",
          redirect_uri:
            "https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback",
          status: "pending",
          expires_at: new Date(Date.now() + 600_000).toISOString(),
        })
        .select("id")
        .single();
      expect(stateInsErr).toBeNull();
      expect(stateRow?.id).toBeTruthy();

      const { data: firstClaim, error: claimErr1 } = await adminClient.rpc(
        "claim_retail_payment_oauth_state_tx",
        {
          p_state_hash: stateHash,
          p_actor_user_id: ownerA.id,
          p_expected_tenant_id: tenantAId,
        }
      );
      expect(claimErr1).toBeNull();
      expect((firstClaim as { claimed?: boolean })?.claimed).toBe(true);

      // Segunda tentativa (replay) deve ser rejeitada atomicamente
      const { data: secondClaim, error: claimErr2 } = await adminClient.rpc(
        "claim_retail_payment_oauth_state_tx",
        {
          p_state_hash: stateHash,
          p_actor_user_id: ownerA.id,
          p_expected_tenant_id: tenantAId,
        }
      );
      expect(claimErr2).toBeNull();
      expect((secondClaim as { claimed?: boolean })?.claimed).toBe(false);
      expect((secondClaim as { reason?: string })?.reason).toBe(
        "OAUTH_STATE_ALREADY_CONSUMED"
      );

      // Criar conexão OAuth via service_role e testar public_id imutável
      const connId = randomUUID();
      const accessEnc = encryptConnectionSecretForStorage("TEST-QA-ACCESS-1", {
        tenantId: tenantAId,
        storeId: storeAId,
        connectionId: connId,
        provider: "mercado_pago",
        environment: "sandbox",
        field: "access_token",
      }).ciphertext;
      const refreshEnc = encryptConnectionSecretForStorage("TG-QA-REFRESH-1", {
        tenantId: tenantAId,
        storeId: storeAId,
        connectionId: connId,
        provider: "mercado_pago",
        environment: "sandbox",
        field: "refresh_token",
      }).ciphertext;

      const { data: connRow, error: connErr } = await adminClient
        .from("retail_payment_connections")
        .insert({
          id: connId,
          tenant_id: tenantAId,
          store_id: storeAId,
          provider: "mercado_pago",
          environment: "sandbox",
          connection_mode: "oauth",
          status: "connected",
          authorization_state: "authorized",
          seller_account_id: "556677889",
          seller_account_label: "TETE556677889",
          access_token_encrypted: accessEnc,
          refresh_token_encrypted: refreshEnc,
          token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
          credential_version: 1,
        })
        .select("id, public_id")
        .single();
      expect(connErr).toBeNull();
      expect(connRow?.public_id).toMatch(/^conn_[a-z0-9]{16,40}$/);

      // Trigger de imutabilidade bloqueia troca de public_id
      const { error: mutPubIdErr } = await adminClient
        .from("retail_payment_connections")
        .update({ public_id: "conn_000000000000000000000000" })
        .eq("id", connId);
      expect(mutPubIdErr?.message).toMatch(/IMMUTABLE_CONNECTION_PUBLIC_ID/);

      // list_retail_payment_connections_v2_summary: owner & manager leem; staff & ownerB bloqueados
      const { data: ownerList, error: ownerListErr } = await ownerA.client.rpc(
        "list_retail_payment_connections_v2_summary",
        { p_tenant_id: tenantAId }
      );
      expect(ownerListErr).toBeNull();
      expect(Array.isArray(ownerList)).toBe(true);
      expect(ownerList?.length).toBeGreaterThanOrEqual(1);
      expect(ownerList?.[0]?.public_id).toBe(connRow?.public_id);
      expect(ownerList?.[0]?.has_refresh_token).toBe(true);

      const { data: managerList, error: managerListErr } = await managerA.client.rpc(
        "list_retail_payment_connections_v2_summary",
        { p_tenant_id: tenantAId }
      );
      expect(managerListErr).toBeNull();
      expect(managerList?.[0]?.public_id).toBe(connRow?.public_id);

      const { error: staffErr } = await staffA.client.rpc(
        "list_retail_payment_connections_v2_summary",
        { p_tenant_id: tenantAId }
      );
      expect(staffErr).not.toBeNull();

      const { error: crossTenantErr } = await ownerB.client.rpc(
        "list_retail_payment_connections_v2_summary",
        { p_tenant_id: tenantAId }
      );
      expect(crossTenantErr).not.toBeNull();

      // Pedido & pagamento histórico vinculados ao connId
      const { data: orderRow, error: orderErr } = await adminClient
        .from("retail_orders")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          order_number: `QA023-${Date.now()}`,
          public_token_hash: "a".repeat(64),
          customer_name: "Comprador QA",
          customer_phone: "11999990000",
          delivery_mode: "pickup",
          channel: "storefront",
          currency: "BRL",
          subtotal_cents: 10000,
          shipping_fee_cents: 0,
          discount_cents: 0,
          total_cents: 10000,
          status: "confirmed",
          payment_status: "paid",
        })
        .select("id")
        .single();
      expect(orderErr).toBeNull();

      const { data: paymentRow, error: payErr } = await adminClient
        .from("retail_payments")
        .insert({
          tenant_id: tenantAId,
          store_id: storeAId,
          order_id: orderRow!.id,
          connection_id: connId,
          provider: "mercado_pago",
          environment: "sandbox",
          external_reference: orderRow!.id,
          seller_account_id: "556677889",
          currency: "BRL",
          amount_cents: 10000,
          status: "paid",
          idempotency_key: `idem-${connId}`,
        })
        .select("id, connection_id")
        .single();
      expect(payErr).toBeNull();
      expect(paymentRow?.connection_id).toBe(connId);

      // Refresh lease concurrency + version check + inconclusive preservation
      const lease1 = await adminClient.rpc("acquire_retail_payment_token_refresh_lease_tx", {
        p_tenant_id: tenantAId,
        p_connection_id: connId,
        p_lease_token: "lock-worker-1",
        p_lease_seconds: 30,
      });
      expect(lease1.error).toBeNull();
      expect((lease1.data as { acquired?: boolean })?.acquired).toBe(true);

      const lease2 = await adminClient.rpc("acquire_retail_payment_token_refresh_lease_tx", {
        p_tenant_id: tenantAId,
        p_connection_id: connId,
        p_lease_token: "lock-worker-2",
        p_lease_seconds: 30,
      });
      expect(lease2.error).toBeNull();
      expect((lease2.data as { acquired?: boolean; reason?: string })?.acquired).toBe(false);
      expect((lease2.data as { reason?: string })?.reason).toBe("REFRESH_IN_PROGRESS");

      // Divergência de versão esperada deve ser rejeitada
      const mismatchRes = await adminClient.rpc("complete_retail_payment_token_refresh_tx", {
        p_tenant_id: tenantAId,
        p_connection_id: connId,
        p_lease_token: "lock-worker-1",
        p_expected_credential_version: 999,
        p_outcome: "inconclusive",
        p_error_code: "OAUTH_HTTP_503",
      });
      expect(mismatchRes.error).not.toBeNull();

      // Inconclusive preserva credenciais sem apagar
      const inconclusiveRes = await adminClient.rpc("complete_retail_payment_token_refresh_tx", {
        p_tenant_id: tenantAId,
        p_connection_id: connId,
        p_lease_token: "lock-worker-1",
        p_expected_credential_version: 1,
        p_outcome: "inconclusive",
        p_error_code: "OAUTH_HTTP_503",
      });
      expect(inconclusiveRes.error).toBeNull();

      const { data: connAfterInconclusive } = await adminClient
        .from("retail_payment_connections")
        .select("authorization_state, access_token_encrypted, refresh_token_encrypted")
        .eq("id", connId)
        .single();
      expect(connAfterInconclusive?.authorization_state).toBe("refresh_inconclusive");
      expect(connAfterInconclusive?.access_token_encrypted).toBe(accessEnc);
      expect(connAfterInconclusive?.refresh_token_encrypted).toBe(refreshEnc);

      // Revogação remota via mp-connect limpa tokens e preserva pagamento histórico
      const revokeRes = await adminClient.rpc("mark_retail_payment_connection_revoked_tx", {
        p_tenant_id: tenantAId,
        p_connection_id: connId,
        p_source: "provider_webhook",
        p_error_code: "OAUTH_DEAUTHORIZED",
      });
      expect(revokeRes.error).toBeNull();

      const { data: connAfterRevoke } = await adminClient
        .from("retail_payment_connections")
        .select("status, authorization_state, revocation_source, access_token_encrypted, refresh_token_encrypted")
        .eq("id", connId)
        .single();
      expect(connAfterRevoke?.status).toBe("disconnected");
      expect(connAfterRevoke?.authorization_state).toBe("revoked_remote");
      expect(connAfterRevoke?.revocation_source).toBe("provider_webhook");
      expect(connAfterRevoke?.access_token_encrypted).toBeNull();
      expect(connAfterRevoke?.refresh_token_encrypted).toBeNull();

      const { data: preservedPay } = await adminClient
        .from("retail_payments")
        .select("id, status, amount_cents, seller_account_id")
        .eq("id", paymentRow!.id)
        .single();
      expect(preservedPay?.status).toBe("paid");
      expect(preservedPay?.amount_cents).toBe(10000);
      expect(preservedPay?.seller_account_id).toBe("556677889");

      // Deduplicação única de webhook escopado vs legado
      const dupExtId = `evt-qa-${Date.now()}`;
      const { error: ev1Err } = await adminClient.from("retail_payment_events").insert({
        tenant_id: tenantAId,
        store_id: storeAId,
        payment_id: paymentRow!.id,
        connection_id: connId,
        provider: "mercado_pago",
        external_event_id: dupExtId,
        event_type: "payment",
        webhook_route_scope: "scoped_connection",
        signature_verified: true,
        processing_status: "processed",
      });
      expect(ev1Err).toBeNull();

      const { error: ev2Err } = await adminClient.from("retail_payment_events").insert({
        tenant_id: tenantAId,
        store_id: storeAId,
        payment_id: paymentRow!.id,
        connection_id: connId,
        provider: "mercado_pago",
        external_event_id: dupExtId,
        event_type: "payment",
        webhook_route_scope: "legacy_provider",
        signature_verified: true,
        processing_status: "ignored_duplicate",
      });
      expect(ev2Err?.code).toBe("23505");
    });
  }
);
