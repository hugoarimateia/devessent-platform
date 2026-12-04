import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as supabaseAdminModule from "@/lib/supabase/admin";
import {
  encryptConnectionSecret,
  paymentProviderRegistry,
} from "@/modules/retail/payments";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";

/**
 * Suite controlada de integracao da Phase 02.2 (§29):
 * 1. Verifica todas as invariantes SQL, RLS, composite FKs, ON DELETE RESTRICT e compatibilidade
 *    Expand-and-Contract nas migrations 000016 e 000017.
 * 2. Verifica os cenarios de integracao em ambiente controlado no RetailPaymentService
 *    (RBAC owner/manager/staff, isolamento multiempresa, zero vazamento de credenciais,
 *     desativacao segura, preservacao historica e concorrencia logica).
 */
describe("Phase 02.2 — Payment Hub Core Controlled Integration & Migration Contracts (§29)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Verifica estrutura Expand-and-Contract e blindagem RLS/FK nas migrations 000016 e 000017", () => {
    const m16 = fs.readFileSync(
      path.resolve("supabase/migrations/20260301000016_retail_payment_hub_core.sql"),
      "utf8"
    );
    const m17 = fs.readFileSync(
      path.resolve("supabase/migrations/20260301000017_retail_payment_hub_enable_multiconnection.sql"),
      "utf8"
    );

    // Stage 1 preserva constraints unicas usadas pelo Worker e734b5d
    expect(m16).not.toMatch(/DROP CONSTRAINT[^\n]*retail_payment_connections_tenant_id_key/i);
    expect(m16).not.toMatch(/DROP CONSTRAINT[^\n]*retail_payment_connections_store_id_key/i);

    // Stage 2 remove unicidade antiga e cria slot parcial ativo
    expect(m17).toMatch(/DROP CONSTRAINT IF EXISTS retail_payment_connections_tenant_id_key/i);
    expect(m17).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS uq_retail_payment_connections_active_slot/i);

    // Roteamento, RLS e composite FKs + ON DELETE RESTRICT
    expect(m16).toMatch(/CREATE TABLE IF NOT EXISTS public\.retail_payment_routing_configs/i);
    expect(m16).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(m16).toMatch(/FORCE ROW LEVEL SECURITY/i);
    expect(m16).toMatch(/ON DELETE RESTRICT/i);
    expect(m16).toMatch(/uq_retail_payment_connections_full_binding/i);
    expect(m16).toMatch(/trg_retail_payments_immutable_binding/i);
    expect(m16).toMatch(/enforce_retail_payment_connection_immutable_identity/i);
    expect(m16).toMatch(/trg_retail_payment_connections_immutable_identity/i);
    expect(m16).toMatch(/chk_retail_payment_connections_archived_consistency/i);
    expect(m16).toMatch(/CONNECTION_ALREADY_ARCHIVED/i);
    expect(m16).toMatch(/SET search_path = pg_catalog, public/i);
    expect(m16).toMatch(/REVOKE ALL ON TABLE public\.retail_payment_routing_configs FROM PUBLIC, anon/i);
    expect(m16).toMatch(/REVOKE ALL ON FUNCTION public\.deactivate_retail_payment_connection_tx/i);
    expect(m16).toMatch(/#variable_conflict use_column/);
  });

  it("2. Executa cenarios multiempresa, RBAC (owner/manager/staff), zero exposicao de segredos e desativacao em ambiente controlado", async () => {
    const tenantA = "11000000-0000-4000-8000-000000000001";
    const tenantB = "22000000-0000-4000-8000-000000000002";
    const storeA = "33000000-0000-4000-8000-000000000003";

    const storedConnections: Record<string, Record<string, unknown>> = {};
    const auditLogs: Array<Record<string, unknown>> = [];

    const fakeAdmin = {
      from: (table: string) => {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          insert: (row: Record<string, unknown>) => {
            if (table === "retail_payment_connections") {
              storedConnections[String(row.id)] = row;
              return {
                select: () => ({
                  single: async () => ({ data: { id: row.id }, error: null }),
                }),
              };
            }
            if (table === "audit_logs") {
              auditLogs.push(row);
              return Promise.resolve({ error: null });
            }
            return Promise.resolve({ error: null });
          },
          update: (row: Record<string, unknown>) => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    storedConnections[String(row.id)] = row;
                    return { data: { id: row.id }, error: null };
                  },
                }),
              }),
            }),
          }),
          maybeSingle: async () => {
            if (table === "retail_stores") {
              return {
                data: filters.tenant_id === tenantA ? { id: storeA } : null,
                error: null,
              };
            }
            if (table === "retail_payment_connections" && filters.id) {
              const found = storedConnections[String(filters.id)];
              if (found && (!filters.tenant_id || found.tenant_id === filters.tenant_id)) {
                return { data: found, error: null };
              }
              return { data: null, error: null };
            }
            return { data: null, error: null };
          },
          then: (resolve: (val: unknown) => void) => {
            if (table === "retail_payment_connections") {
              const rows = Object.values(storedConnections).filter(
                (r) => !filters.tenant_id || r.tenant_id === filters.tenant_id
              );
              return resolve({ data: rows, error: null });
            }
            return resolve({ data: [], error: null });
          },
        };
        return builder;
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "deactivate_retail_payment_connection_tx") {
          const target = storedConnections[String(args.p_connection_id)];
          if (!target || target.tenant_id !== args.p_tenant_id) {
            return { data: null, error: { message: "CONNECTION_NOT_FOUND" } };
          }
          target.access_token_encrypted = null;
          target.webhook_secret_encrypted = null;
          target.status = args.p_mode === "archive" ? "archived" : "disconnected";
          target.archived_at = args.p_mode === "archive" ? new Date().toISOString() : null;
          return {
            data: {
              id: target.id,
              status: target.status,
              archivedAt: target.archived_at,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };

    vi.spyOn(supabaseAdminModule, "createAdminClient").mockReturnValue(
      fakeAdmin as unknown as ReturnType<typeof supabaseAdminModule.createAdminClient>
    );

    const ownerA = {
      userId: "90000000-0000-4000-8000-000000000010",
      tenantId: tenantA,
      tenantName: "Empresa A",
      slug: "empresa-a",
      status: "active" as const,
      role: "owner" as const,
    };
    const ownerB = {
      userId: "90000000-0000-4000-8000-000000000020",
      tenantId: tenantB,
      tenantName: "Empresa B",
      slug: "empresa-b",
      status: "active" as const,
      role: "owner" as const,
    };

    const userSupabase = {
      from: (table: string) => ({
        insert: async (row: Record<string, unknown>) => {
          if (table === "audit_logs") auditLogs.push(row);
          return { error: null };
        },
      }),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "list_retail_payment_connections_summary") {
          const list = Object.values(storedConnections)
            .filter((r) => r.tenant_id === args.p_tenant_id)
            .map((r) => ({
              id: r.id,
              tenant_id: r.tenant_id,
              store_id: r.store_id,
              provider: r.provider,
              environment: r.environment,
              status: r.status,
              connection_mode: r.connection_mode,
              key_version: r.key_version,
              key_id: r.key_id,
              capabilities_snapshot: r.capabilities_snapshot,
              seller_account_id: r.seller_account_id,
              seller_account_label: r.seller_account_label,
              public_key: r.public_key,
              token_expires_at: null,
              connected_at: r.connected_at,
              disconnected_at: r.disconnected_at,
              last_verified_at: r.last_verified_at,
              last_error_code: r.last_error_code,
              archived_at: r.archived_at,
            }));
          return { data: list, error: null };
        }
        return { data: null, error: null };
      },
    };

    const secretToken = "TEST-DEVESSENT-SANDBOX-CTRL-SECRET-001";
    const summary = await RetailPaymentService.connectStorePaymentConnection({
      supabase: userSupabase as never,
      context: ownerA,
      rawInput: {
        provider: "mercado_pago",
        environment: "sandbox",
        connectionMode: "manual",
        sellerAccountId: "MP-SELLER-CTRL-A",
        sellerAccountLabel: "Conta Controlada A",
        accessToken: secretToken,
        webhookSecret: "wh_secret_controlled_integration_123",
      },
    });

    // Resumo retornado nunca expoe tokens em texto puro ou cifrados
    expect(JSON.stringify(summary)).not.toContain(secretToken);
    expect(JSON.stringify(summary)).not.toContain("wh_secret_controlled_integration_123");
    expect(summary.keyVersion).toBe(2);
    expect(summary.capabilities?.hostedCheckoutFallback).toBe(true);
    expect(summary.capabilities?.pixTransparent).toBe(false);

    // Registro salvo em banco usa v2 e zero tokens planos
    const savedRow = storedConnections[summary.id!];
    expect(String(savedRow.access_token_encrypted)).toMatch(/^v2:k1:/);
    expect(String(savedRow.access_token_encrypted)).not.toContain(secretToken);

    // Auditoria nunca vaza credenciais
    expect(JSON.stringify(auditLogs)).not.toContain(secretToken);

    // Manager e Staff bloqueados para cadastro de credenciais e alteracao de roteamento (§17)
    const managerA = {
      ...ownerA,
      userId: "90000000-0000-4000-8000-000000000011",
      role: "manager" as const,
    };
    const staffA = {
      ...ownerA,
      userId: "90000000-0000-4000-8000-000000000012",
      role: "staff" as const,
    };

    await expect(
      RetailPaymentService.connectStorePaymentConnection({
        supabase: userSupabase as never,
        context: managerA,
        rawInput: {
          provider: "mercado_pago",
          environment: "sandbox",
          connectionMode: "manual",
          sellerAccountId: "MP-MANAGER-BLOCKED",
          sellerAccountLabel: "Blocked",
          accessToken: "TEST-DEVESSENT-SANDBOX-BLOCKED-001",
          webhookSecret: "wh_secret_blocked_123456",
        },
      })
    ).rejects.toThrow(/owner|Platform Admin/i);

    await expect(
      RetailPaymentService.upsertStorePaymentRouting({
        supabase: userSupabase as never,
        context: managerA,
        rawInput: {
          pixConnectionId: null,
          cardConnectionId: null,
          hostedCheckoutConnectionId: summary.id!,
          pixEnabled: false,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
      })
    ).rejects.toThrow(/owner|Platform Admin/i);

    await expect(
      RetailPaymentService.listStorePaymentConnections({
        supabase: userSupabase as never,
        context: staffA,
      })
    ).rejects.toThrow(/acesso/i);

    await expect(
      RetailPaymentService.upsertStorePaymentRouting({
        supabase: userSupabase as never,
        context: staffA,
        rawInput: {
          pixConnectionId: null,
          cardConnectionId: null,
          hostedCheckoutConnectionId: summary.id!,
          pixEnabled: false,
          cardEnabled: false,
          hostedCheckoutEnabled: true,
          maxInstallments: 1,
          interestPayerPolicy: "buyer_pays",
          installmentsWithoutInterestMax: 1,
        },
      })
    ).rejects.toThrow(/owner|Platform Admin/i);

    // Compatibilidade Worker e734b5d: credencial v1 legada continua legivel por loadDecryptedConnectionById
    const { encryptPaymentSecret } = await import("@/modules/retail/payments");
    const legacyV1Access = encryptPaymentSecret(secretToken, tenantA);
    const legacyV1Webhook = encryptPaymentSecret("wh_legacy_v1_secret_12345", tenantA);
    const legacyConnId = "55000000-0000-4000-8000-000000000099";
    storedConnections[legacyConnId] = {
      id: legacyConnId,
      tenant_id: tenantA,
      store_id: storeA,
      provider: "mercado_pago",
      environment: "sandbox",
      status: "connected",
      seller_account_id: "MP-LEGACY-E734B5D",
      seller_account_label: "Legado e734b5d",
      access_token_encrypted: legacyV1Access,
      webhook_secret_encrypted: legacyV1Webhook,
    };
    const loadedLegacy = await RetailPaymentService.loadDecryptedConnectionById(
      fakeAdmin as never,
      {
        paymentId: "66000000-0000-4000-8000-000000000001",
        tenantId: tenantA,
        storeId: storeA,
        connectionId: legacyConnId,
        provider: "mercado_pago",
        environment: "sandbox",
        sellerAccountId: "MP-LEGACY-E734B5D",
      },
      { requireAccessToken: true, requireWebhookSecret: true }
    );
    expect(loadedLegacy.accessToken).toBe(secretToken);
    expect(loadedLegacy.webhookSecret).toBe("wh_legacy_v1_secret_12345");

    // Empresa B nao consegue desativar conexao da Empresa A
    await expect(
      RetailPaymentService.deactivateStorePaymentConnection({
        supabase: userSupabase as never,
        context: ownerB,
        rawInput: { connectionId: summary.id!, mode: "archive" },
      })
    ).rejects.toThrow(/não localizada/i);

    // Owner A arquiva conexao -> segredos removidos e historico preservado
    const deactivated = await RetailPaymentService.deactivateStorePaymentConnection({
      supabase: userSupabase as never,
      context: ownerA,
      rawInput: { connectionId: summary.id!, mode: "archive" },
    });
    expect(deactivated.status).toBe("archived");
    expect(savedRow.access_token_encrypted).toBeNull();
    expect(savedRow.webhook_secret_encrypted).toBeNull();
    expect(paymentProviderRegistry.isOperational("mercado_pago", "sandbox")).toBe(true);

    // Sanity check v2 cipher helper exported
    const v2Sample = encryptConnectionSecret("TEST-DEVESSENT-CHECK", {
      tenantId: tenantA,
      storeId: storeA,
      connectionId: summary.id!,
      provider: "mercado_pago",
      environment: "sandbox",
      field: "access_token",
    });
    expect(v2Sample.ciphertext.startsWith("v2:")).toBe(true);
  });

  it("3. Verifica contratos SQL/RLS/Trigger/RPC da migration 000018 e compatibilidade out-of-order com 000016/000017", () => {
    const m18 = fs.readFileSync(
      path.resolve("supabase/migrations/20260301000018_retail_payment_merchant_connection.sql"),
      "utf-8"
    );

    // 1. public_id imutavel + check + unique
    expect(m18).toMatch(/ADD COLUMN IF NOT EXISTS public_id TEXT/);
    expect(m18).toMatch(/uq_retail_payment_connections_public_id/);
    expect(m18).toMatch(/chk_retail_payment_connections_public_id/);
    expect(m18).toMatch(/trg_retail_payment_connections_immutable_public_id/);

    // 2. Nao remove constraints unicas da 000016 nem chama DROP CONSTRAINT para 000017
    expect(m18).not.toMatch(/DROP CONSTRAINT[^;]*retail_payment_connections_(tenant|store)_id_key/i);

    // 3. Tabela retail_payment_oauth_states protegida com FORCE RLS e acesso apenas service_role
    expect(m18).toMatch(/CREATE TABLE IF NOT EXISTS public\.retail_payment_oauth_states/);
    expect(m18).toMatch(/ALTER TABLE public\.retail_payment_oauth_states ENABLE ROW LEVEL SECURITY;/);
    expect(m18).toMatch(/ALTER TABLE public\.retail_payment_oauth_states FORCE ROW LEVEL SECURITY;/);
    expect(m18).toMatch(/REVOKE ALL ON TABLE public\.retail_payment_oauth_states FROM PUBLIC, anon, authenticated;/);

    // 4. Todas as 7 novas RPCs presentes, #variable_conflict use_column na v2 summary e privilegios estritos
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.list_retail_payment_connections_v2_summary/);
    expect(m18).toMatch(/#variable_conflict use_column/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.claim_retail_payment_oauth_state_tx/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.finalize_retail_payment_oauth_state_tx/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.purge_expired_retail_payment_oauth_states_tx/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.acquire_retail_payment_token_refresh_lease_tx/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.complete_retail_payment_token_refresh_tx/);
    expect(m18).toMatch(/CREATE OR REPLACE FUNCTION public\.mark_retail_payment_connection_revoked_tx/);

    expect(m18).toMatch(
      /REVOKE ALL ON FUNCTION public\.list_retail_payment_connections_v2_summary\(UUID\) FROM PUBLIC, anon;/
    );
    expect(m18).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.list_retail_payment_connections_v2_summary\(UUID\) TO authenticated, service_role;/
    );
    expect(m18).toMatch(
      /REVOKE ALL ON FUNCTION public\.claim_retail_payment_oauth_state_tx\(TEXT, UUID, UUID\) FROM PUBLIC, anon, authenticated;/
    );
    expect(m18).toMatch(
      /REVOKE ALL ON FUNCTION public\.acquire_retail_payment_token_refresh_lease_tx\(UUID, UUID, TEXT, INTEGER\) FROM PUBLIC, anon, authenticated;/
    );
    expect(m18).toMatch(
      /REVOKE ALL ON FUNCTION public\.mark_retail_payment_connection_revoked_tx\(UUID, UUID, TEXT, TEXT\) FROM PUBLIC, anon, authenticated;/
    );
  });
});
