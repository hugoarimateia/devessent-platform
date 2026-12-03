import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadAndValidateEphemeralCiQaEnv } from "../lib/migration-qa-env";

function buildPgEnv(dbUrl: string): NodeJS.ProcessEnv {
  const parsed = new URL(dbUrl);
  return {
    ...process.env,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || "54322",
    PGUSER: decodeURIComponent(parsed.username || "postgres"),
    PGPASSWORD: decodeURIComponent(parsed.password || "postgres"),
    PGDATABASE: (parsed.pathname || "/postgres").replace(/^\//, "") || "postgres",
    PGSSLMODE: "disable",
  };
}

function queryPsqlJson<T>(pgEnv: NodeJS.ProcessEnv, sql: string): T {
  const out = execFileSync(
    "psql",
    ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { env: pgEnv, encoding: "utf-8" }
  ).trim();
  return JSON.parse(out) as T;
}

function main() {
  const qaEnv = loadAndValidateEphemeralCiQaEnv();
  if (!qaEnv.dbUrl) {
    throw new Error("EPHEMERAL_QA_DB_URL obrigatória para stage1-audit-diff.");
  }

  const evidenceDir = process.env.CI_EVIDENCE_DIR || "/tmp/ci-qa-evidence";
  const stage0File = path.join(evidenceDir, "stage0-report.json");
  const stage0 = JSON.parse(fs.readFileSync(stage0File, "utf-8")) as {
    publicTablesCount: number;
    publicConstraintsCount: number;
    publicIndexesCount: number;
    publicFunctionsCount: number;
  };

  const pgEnv = buildPgEnv(qaEnv.dbUrl);

  const stage1Audit = queryPsqlJson<{
    migrations: string[];
    connectionColumns: string[];
    connectionConstraints: string[];
    paymentsConstraints: string[];
    paymentsTriggers: string[];
    connectionsTriggers: string[];
    routingTableRls: { rls: boolean; forceRls: boolean } | null;
    routingPolicies: string[];
    routingBackfillCount: number;
    routingHostedEnabledCount: number;
    legacyRpcArgCount: number;
    newRpcs: string[];
    historicalPayment: {
      order_number: string;
      status: string;
      amount_cents: number;
      connection_id: string | null;
      seller_account_id: string;
    } | null;
    publicTablesCount: number;
    publicConstraintsCount: number;
    publicIndexesCount: number;
    publicFunctionsCount: number;
  }>(
    pgEnv,
    `
    SELECT json_build_object(
      'migrations', COALESCE((
        SELECT json_agg(m.version ORDER BY m.version)
        FROM supabase_migrations.schema_migrations m
      ), '[]'::json),
      'connectionColumns', COALESCE((
        SELECT json_agg(a.attname ORDER BY a.attnum)
        FROM pg_attribute a
        WHERE a.attrelid = 'public.retail_payment_connections'::regclass
          AND a.attnum > 0 AND NOT a.attisdropped
      ), '[]'::json),
      'connectionConstraints', COALESCE((
        SELECT json_agg(c.conname ORDER BY c.conname)
        FROM pg_constraint c
        WHERE c.conrelid = 'public.retail_payment_connections'::regclass
      ), '[]'::json),
      'paymentsConstraints', COALESCE((
        SELECT json_agg(c.conname ORDER BY c.conname)
        FROM pg_constraint c
        WHERE c.conrelid = 'public.retail_payments'::regclass
      ), '[]'::json),
      'paymentsTriggers', COALESCE((
        SELECT json_agg(t.tgname ORDER BY t.tgname)
        FROM pg_trigger t
        WHERE t.tgrelid = 'public.retail_payments'::regclass AND NOT t.tgisinternal
      ), '[]'::json),
      'connectionsTriggers', COALESCE((
        SELECT json_agg(t.tgname ORDER BY t.tgname)
        FROM pg_trigger t
        WHERE t.tgrelid = 'public.retail_payment_connections'::regclass AND NOT t.tgisinternal
      ), '[]'::json),
      'routingTableRls', (
        SELECT json_build_object('rls', c.relrowsecurity, 'forceRls', c.relforcerowsecurity)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'retail_payment_routing_configs'
      ),
      'routingPolicies', COALESCE((
        SELECT json_agg(p.policyname ORDER BY p.policyname)
        FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'retail_payment_routing_configs'
      ), '[]'::json),
      'routingBackfillCount', (
        SELECT count(*)::int FROM public.retail_payment_routing_configs
      ),
      'routingHostedEnabledCount', (
        SELECT count(*)::int FROM public.retail_payment_routing_configs
        WHERE hosted_checkout_enabled = true AND hosted_checkout_connection_id IS NOT NULL
      ),
      'legacyRpcArgCount', (
        SELECT p.pronargs::int
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'create_retail_payment_session_tx'
        LIMIT 1
      ),
      'newRpcs', COALESCE((
        SELECT json_agg(p.proname ORDER BY p.proname)
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
            'get_retail_payment_connection_summary',
            'list_retail_payment_connections_summary',
            'get_retail_payment_routing_config',
            'upsert_retail_payment_routing_config',
            'deactivate_retail_payment_connection_tx',
            'create_retail_payment_session_tx'
          )
      ), '[]'::json),
      'historicalPayment', (
        SELECT json_build_object(
          'order_number', o.order_number,
          'status', p.status,
          'amount_cents', p.amount_cents,
          'connection_id', p.connection_id,
          'seller_account_id', p.seller_account_id
        )
        FROM public.retail_payments p
        JOIN public.retail_orders o ON o.id = p.order_id
        WHERE o.order_number = 'PED-PRE16-PAID'
        LIMIT 1
      ),
      'publicTablesCount', (
        SELECT count(*)::int FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
      ),
      'publicConstraintsCount', (
        SELECT count(*)::int FROM pg_constraint con
        JOIN pg_namespace n ON n.oid = con.connamespace
        WHERE n.nspname = 'public'
      ),
      'publicIndexesCount', (
        SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public'
      ),
      'publicFunctionsCount', (
        SELECT count(*)::int FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
      )
    );
    `
  );

  const expectedStage1Migrations = Array.from({ length: 16 }, (_, i) =>
    `202603010000${String(i + 1).padStart(2, "0")}`
  );
  if (JSON.stringify(stage1Audit.migrations) !== JSON.stringify(expectedStage1Migrations)) {
    throw new Error(
      `Stage 1 inválido! Esperado 000001..000016 apenas, obtido: ${stage1Audit.migrations.join(", ")}`
    );
  }
  if (
    !stage1Audit.connectionConstraints.includes("retail_payment_connections_tenant_id_key") ||
    !stage1Audit.connectionConstraints.includes("retail_payment_connections_store_id_key")
  ) {
    throw new Error(
      "Expand Stage 1 violado: constraints legadas tenant_id_key/store_id_key ausentes antes da 000017!"
    );
  }
  if (
    !stage1Audit.connectionConstraints.includes("chk_retail_payment_connections_archived_consistency") ||
    !stage1Audit.paymentsConstraints.includes("fk_retail_payments_connection_binding") ||
    !stage1Audit.paymentsTriggers.includes("trg_retail_payments_immutable_binding") ||
    !stage1Audit.connectionsTriggers.includes("trg_retail_payment_connections_immutable_identity")
  ) {
    throw new Error("Constraints/triggers obrigatórias da 000016 ausentes.");
  }
  if (!stage1Audit.routingTableRls?.rls || !stage1Audit.routingTableRls?.forceRls) {
    throw new Error("retail_payment_routing_configs sem RLS/FORCE RLS.");
  }
  if (stage1Audit.routingBackfillCount < 2 || stage1Audit.routingHostedEnabledCount < 2) {
    throw new Error(
      `Backfill de roteamento insuficiente: ${stage1Audit.routingBackfillCount}/${stage1Audit.routingHostedEnabledCount}`
    );
  }
  if (stage1Audit.legacyRpcArgCount !== 11) {
    throw new Error(
      `Assinatura legada de create_retail_payment_session_tx alterada: ${stage1Audit.legacyRpcArgCount} params`
    );
  }
  if (
    !stage1Audit.historicalPayment ||
    stage1Audit.historicalPayment.amount_cents !== 18500 ||
    stage1Audit.historicalPayment.status !== "paid" ||
    !stage1Audit.historicalPayment.connection_id
  ) {
    throw new Error("Pagamento histórico PED-PRE16-PAID não foi preservado na 000016.");
  }

  const diffReport = {
    executedAt: new Date().toISOString(),
    stage0Counts: {
      publicTablesCount: stage0.publicTablesCount,
      publicConstraintsCount: stage0.publicConstraintsCount,
      publicIndexesCount: stage0.publicIndexesCount,
      publicFunctionsCount: stage0.publicFunctionsCount,
    },
    stage1Counts: {
      publicTablesCount: stage1Audit.publicTablesCount,
      publicConstraintsCount: stage1Audit.publicConstraintsCount,
      publicIndexesCount: stage1Audit.publicIndexesCount,
      publicFunctionsCount: stage1Audit.publicFunctionsCount,
    },
    delta: {
      tablesAdded: stage1Audit.publicTablesCount - stage0.publicTablesCount,
      constraintsAdded: stage1Audit.publicConstraintsCount - stage0.publicConstraintsCount,
      indexesAdded: stage1Audit.publicIndexesCount - stage0.publicIndexesCount,
      functionsAdded: stage1Audit.publicFunctionsCount - stage0.publicFunctionsCount,
    },
    stage1Audit,
  };

  fs.writeFileSync(
    path.join(evidenceDir, "stage1-schema-diff.json"),
    JSON.stringify(diffReport, null, 2),
    "utf-8"
  );

  console.log("✅ Stage 1 audit & schema diff (pré vs pós-000016) aprovado.");
}

main();
