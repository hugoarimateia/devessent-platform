import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/types/database.types";
import { encryptPaymentSecret } from "../../src/modules/retail/payments";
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
  if (!out) {
    throw new Error(`Consulta SQL retornou vazio: ${sql.slice(0, 80)}`);
  }
  return JSON.parse(out) as T;
}

async function main() {
  const qaEnv = loadAndValidateEphemeralCiQaEnv();
  if (!qaEnv.dbUrl) {
    throw new Error("EPHEMERAL_QA_DB_URL obrigatória para stage0-audit-and-seed.");
  }

  const evidenceDir = process.env.CI_EVIDENCE_DIR || "/tmp/ci-qa-evidence";
  const fixturesPath = process.env.CI_FIXTURES_PATH || "/tmp/devessent-ci-fixtures.json";
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(path.dirname(fixturesPath), { recursive: true });

  const pgEnv = buildPgEnv(qaEnv.dbUrl);

  const dbAudit = queryPsqlJson<{
    postgresVersion: string;
    serverVersionNum: number;
    extensions: string[];
    migrations: string[];
    publicTables: string[];
    rlsCoverage: Array<{ table: string; rls: boolean; forceRls: boolean }>;
    storageBuckets: string[];
    storagePolicies: string[];
    publicConstraintsCount: number;
    publicIndexesCount: number;
    publicFunctionsCount: number;
  }>(
    pgEnv,
    `
    SELECT json_build_object(
      'postgresVersion', current_setting('server_version'),
      'serverVersionNum', current_setting('server_version_num')::int,
      'extensions', COALESCE((
        SELECT json_agg(e.extname ORDER BY e.extname)
        FROM pg_extension e
        WHERE e.extname NOT IN ('plpgsql')
      ), '[]'::json),
      'migrations', COALESCE((
        SELECT json_agg(m.version ORDER BY m.version)
        FROM supabase_migrations.schema_migrations m
      ), '[]'::json),
      'publicTables', COALESCE((
        SELECT json_agg(c.relname ORDER BY c.relname)
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
      ), '[]'::json),
      'rlsCoverage', COALESCE((
        SELECT json_agg(
          json_build_object('table', c.relname, 'rls', c.relrowsecurity, 'forceRls', c.relforcerowsecurity)
          ORDER BY c.relname
        )
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relname IN (
            'tenants', 'profiles', 'tenant_memberships', 'retail_stores', 'retail_products',
            'retail_orders', 'retail_payment_connections', 'retail_payments',
            'retail_payment_attempts', 'retail_payment_events', 'billing_plans',
            'billing_subscriptions', 'billing_invoices', 'implementation_contracts'
          )
      ), '[]'::json),
      'storageBuckets', COALESCE((
        SELECT json_agg(b.id ORDER BY b.id) FROM storage.buckets b
      ), '[]'::json),
      'storagePolicies', COALESCE((
        SELECT json_agg(p.policyname ORDER BY p.policyname)
        FROM pg_policies p
        WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
      ), '[]'::json),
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

  if (dbAudit.serverVersionNum < 170000) {
    throw new Error(
      `Versão PostgreSQL inesperada no runner: ${dbAudit.postgresVersion} (esperado 17.x).`
    );
  }
  if (!dbAudit.extensions.includes("pgcrypto")) {
    throw new Error("Extensão pgcrypto não encontrada no PostgreSQL efêmero.");
  }
  const expectedMigrations = Array.from({ length: 15 }, (_, i) =>
    `202603010000${String(i + 1).padStart(2, "0")}`
  );
  if (JSON.stringify(dbAudit.migrations) !== JSON.stringify(expectedMigrations)) {
    throw new Error(
      `Stage 0 inválido! Esperado 000001..000015 apenas, obtido: ${dbAudit.migrations.join(", ")}`
    );
  }
  if (
    !dbAudit.storageBuckets.includes("retail-media") ||
    !dbAudit.storageBuckets.includes("billing-receipts")
  ) {
    throw new Error(
      `Buckets Storage obrigatórios ausentes: ${dbAudit.storageBuckets.join(", ")}`
    );
  }
  for (const cov of dbAudit.rlsCoverage) {
    if (!cov.rls || !cov.forceRls) {
      throw new Error(
        `Tabela ${cov.table} sem RLS/FORCE RLS ativo no Stage 0 (rls=${cov.rls}, force=${cov.forceRls}).`
      );
    }
  }

  // Semeia fixtures sintéticas pré-000016 via Supabase Auth Admin + service_role
  process.env.NEXT_PUBLIC_SUPABASE_URL = qaEnv.supabaseUrl;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = qaEnv.anonKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = qaEnv.serviceRoleKey;
  process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = qaEnv.paymentEncryptionKey;

  const admin = createClient<Database>(qaEnv.supabaseUrl, qaEnv.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const synthPwd = "CiEphemeralQa#2026!";
  const createUser = async (email: string, fullName: string) => {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: synthPwd,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error || !data.user) {
      throw new Error(`Falha ao criar usuário sintético ${email}: ${error?.message}`);
    }
    return { id: data.user.id, email };
  };

  const [padmin, ownerA, managerA, staffA, ownerB, externalUser] = await Promise.all([
    createUser("padmin@ci-qa.local", "Platform Admin CI"),
    createUser("owner.a@ci-qa.local", "Owner A CI"),
    createUser("manager.a@ci-qa.local", "Manager A CI"),
    createUser("staff.a@ci-qa.local", "Staff A CI"),
    createUser("owner.b@ci-qa.local", "Owner B CI"),
    createUser("external@ci-qa.local", "External User CI"),
  ]);

  const { error: padminErr } = await admin
    .from("platform_admins")
    .insert({ user_id: padmin.id });
  if (padminErr) throw new Error(`platform_admins insert: ${padminErr.message}`);

  const [{ data: tA, error: eTA }, { data: tB, error: eTB }] = await Promise.all([
    admin
      .from("tenants")
      .insert({ name: "Empresa QA Sintetica A", slug: "qa-ci-empresa-a", status: "active" })
      .select()
      .single(),
    admin
      .from("tenants")
      .insert({ name: "Empresa QA Sintetica B", slug: "qa-ci-empresa-b", status: "active" })
      .select()
      .single(),
  ]);
  if (eTA || !tA || eTB || !tB) {
    throw new Error(`Falha ao criar empresas QA: ${eTA?.message || eTB?.message}`);
  }

  const { error: memErr } = await admin.from("tenant_memberships").insert([
    { tenant_id: tA.id, user_id: ownerA.id, role: "owner" },
    { tenant_id: tA.id, user_id: managerA.id, role: "manager" },
    { tenant_id: tA.id, user_id: staffA.id, role: "staff" },
    { tenant_id: tB.id, user_id: ownerB.id, role: "owner" },
  ]);
  if (memErr) throw new Error(`tenant_memberships insert: ${memErr.message}`);

  const [{ data: sA, error: eSA }, { data: sB, error: eSB }] = await Promise.all([
    admin
      .from("retail_stores")
      .insert({
        tenant_id: tA.id,
        store_name: "Loja CI QA A",
        slug: "qa-ci-empresa-a",
        currency: "BRL",
        is_active: true,
        inventory_mode: "track_quantity",
      })
      .select()
      .single(),
    admin
      .from("retail_stores")
      .insert({
        tenant_id: tB.id,
        store_name: "Loja CI QA B",
        slug: "qa-ci-empresa-b",
        currency: "BRL",
        is_active: true,
        inventory_mode: "track_quantity",
      })
      .select()
      .single(),
  ]);
  if (eSA || !sA || eSB || !sB) {
    throw new Error(`Falha ao criar lojas QA: ${eSA?.message || eSB?.message}`);
  }

  const { data: prodA, error: eProd } = await admin
    .from("retail_products")
    .insert({
      tenant_id: tA.id,
      name: "Produto Sintetico Pre-000016",
      slug: "produto-sintetico-ci-a",
      status: "published",
      published_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (eProd || !prodA) throw new Error(`retail_products insert: ${eProd?.message}`);

  const { data: varA, error: eVar } = await admin
    .from("retail_variants")
    .insert({
      tenant_id: tA.id,
      product_id: prodA.id,
      sku: "SKU-CI-PRE16-001",
      name: "Padrao",
      price_cents: 18500,
      stock_quantity: 50,
      is_available: true,
    })
    .select()
    .single();
  if (eVar || !varA) throw new Error(`retail_variants insert: ${eVar?.message}`);

  // Conexões V1 sintéticas (pré-000016)
  const [{ data: cA, error: eCA }, { data: cB, error: eCB }] = await Promise.all([
    admin
      .from("retail_payment_connections")
      .insert({
        tenant_id: tA.id,
        store_id: sA.id,
        provider: "mercado_pago",
        environment: "sandbox",
        status: "connected",
        seller_account_id: "MP-CI-PRE16-SELLER-A",
        seller_account_label: "Conta Sintetica A (V1)",
        access_token_encrypted: encryptPaymentSecret("TEST-DEVESSENT-SANDBOX-CI-TOKEN-A", tA.id),
        webhook_secret_encrypted: encryptPaymentSecret("wh_secret_ci_pre16_a_0123456789", tA.id),
        connected_by_user_id: padmin.id,
        connected_at: new Date().toISOString(),
        last_verified_at: new Date().toISOString(),
      })
      .select("id")
      .single(),
    admin
      .from("retail_payment_connections")
      .insert({
        tenant_id: tB.id,
        store_id: sB.id,
        provider: "mercado_pago",
        environment: "sandbox",
        status: "connected",
        seller_account_id: "MP-CI-PRE16-SELLER-B",
        seller_account_label: "Conta Sintetica B (V1)",
        access_token_encrypted: encryptPaymentSecret("TEST-DEVESSENT-SANDBOX-CI-TOKEN-B", tB.id),
        webhook_secret_encrypted: encryptPaymentSecret("wh_secret_ci_pre16_b_0123456789", tB.id),
        connected_by_user_id: padmin.id,
        connected_at: new Date().toISOString(),
        last_verified_at: new Date().toISOString(),
      })
      .select("id")
      .single(),
  ]);
  if (eCA || !cA || eCB || !cB) {
    throw new Error(`Falha ao criar conexões QA: ${eCA?.message || eCB?.message}`);
  }

  // 3 pedidos pré-000016: 1 pago histórico, 1 aberto para teste de sessão e734b5d, 1 aberto para cancelamento e734b5d
  const createOrder = async (orderNumber: string, paymentStatus: string, tokenSuffix: string) => {
    const { data: ord, error: oErr } = await admin
      .from("retail_orders")
      .insert({
        tenant_id: tA.id,
        store_id: sA.id,
        order_number: orderNumber,
        public_token_hash: tokenSuffix.repeat(64).slice(0, 64),
        status: "confirmed",
        payment_status: paymentStatus,
        channel: "storefront",
        currency: "BRL",
        subtotal_cents: 18500,
        shipping_fee_cents: 0,
        discount_cents: 0,
        paid_amount_cents: paymentStatus === "paid" ? 18500 : 0,
        total_cents: 18500,
        customer_name: "Cliente Sintetico CI",
        customer_phone: "11999990000",
        delivery_mode: "pickup",
        paid_at: paymentStatus === "paid" ? new Date().toISOString() : null,
      })
      .select()
      .single();
    if (oErr || !ord) throw new Error(`retail_orders insert (${orderNumber}): ${oErr?.message}`);

    const { error: iErr } = await admin.from("retail_order_items").insert({
      order_id: ord.id,
      tenant_id: tA.id,
      product_id: prodA.id,
      variant_id: varA.id,
      product_name_snapshot: "Produto Sintetico Pre-000016",
      variant_name_snapshot: "Padrao",
      sku_snapshot: "SKU-CI-PRE16-001",
      unit_price_cents: 18500,
      quantity: 1,
      line_total_cents: 18500,
    });
    if (iErr) throw new Error(`retail_order_items insert: ${iErr.message}`);
    return ord;
  };

  const paidOrder = await createOrder("PED-PRE16-PAID", "paid", "a");
  const openOrder = await createOrder("PED-PRE16-OPEN", "not_started", "b");
  const cancelOrder = await createOrder("PED-PRE16-CANCEL", "not_started", "c");

  // Pagamento histórico pré-000016 + tentativa + evento
  const { data: histPay, error: hpErr } = await admin
    .from("retail_payments")
    .insert({
      tenant_id: tA.id,
      store_id: sA.id,
      order_id: paidOrder.id,
      connection_id: cA.id,
      provider: "mercado_pago",
      environment: "sandbox",
      external_payment_id: "mp_ci_pre16_hist_001",
      external_preference_id: "PREF-CI-PRE16-001",
      external_reference: `devessent:t:${tA.id}:o:${paidOrder.id}:n:PED-PRE16-PAID`,
      seller_account_id: "MP-CI-PRE16-SELLER-A",
      currency: "BRL",
      amount_cents: 18500,
      status: "paid",
      payment_method: "pix",
      payment_method_label: "Pix",
      idempotency_key: "idem_ci_pre16_hist_001",
      approved_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (hpErr || !histPay) throw new Error(`retail_payments insert: ${hpErr?.message}`);

  const { error: attErr } = await admin.from("retail_payment_attempts").insert({
    tenant_id: tA.id,
    store_id: sA.id,
    order_id: paidOrder.id,
    payment_id: histPay.id,
    attempt_number: 1,
    provider: "mercado_pago",
    external_attempt_id: "PREF-CI-PRE16-001",
    external_payment_id: "mp_ci_pre16_hist_001",
    amount_cents: 18500,
    currency: "BRL",
    status: "paid",
    payment_method: "pix",
    idempotency_key: "idem_ci_pre16_hist_001:attempt:1",
    completed_at: new Date().toISOString(),
  });
  if (attErr) throw new Error(`retail_payment_attempts insert: ${attErr.message}`);

  const { error: evtErr } = await admin.from("retail_payment_events").insert({
    tenant_id: tA.id,
    store_id: sA.id,
    order_id: paidOrder.id,
    payment_id: histPay.id,
    provider: "mercado_pago",
    external_event_id: "evt_ci_pre16_hist_001",
    event_type: "payment.approved",
    signature_verified: true,
    processing_status: "processed",
    previous_status: "pending",
    new_status: "paid",
    amount_cents: 18500,
    currency: "BRL",
  });
  if (evtErr) throw new Error(`retail_payment_events insert: ${evtErr.message}`);

  // Billing SaaS sintético para validação de regressão em e734b5d
  const { data: planRow, error: planErr } = await admin
    .from("billing_plans")
    .insert({
      code: "ci-qa-starter",
      name: "Plano CI QA Starter",
      description: "Plano sintetico para validacao e734b5d",
      version: 1,
      amount_cents: 29900,
      currency: "BRL",
      billing_cycle: "monthly",
      included_services: ["Loja Retail", "Dashboard"],
      is_active: true,
      is_demo: true,
      created_by: padmin.id,
      updated_by: padmin.id,
    })
    .select()
    .single();
  if (planErr || !planRow) throw new Error(`billing_plans insert: ${planErr?.message}`);

  const { error: subErr } = await admin.from("billing_subscriptions").insert({
    tenant_id: tA.id,
    plan_id: planRow.id,
    plan_name_snapshot: planRow.name,
    plan_version_snapshot: planRow.version,
    contracted_amount_cents: planRow.amount_cents,
    currency: "BRL",
    billing_cycle: planRow.billing_cycle,
    status: "active",
    environment: "sandbox",
    provider: "sandbox_simulator",
    external_reference: `sub_ci_qa_${tA.id}`,
    payment_method_type: "credit_card",
    payment_method_label: "Visa **** 4242",
    payment_method_brand: "visa",
    payment_method_last4: "4242",
    scheduled_start_date: new Date().toISOString().slice(0, 10),
    activated_at: new Date().toISOString(),
    created_by: padmin.id,
  });
  if (subErr) throw new Error(`billing_subscriptions insert: ${subErr.message}`);

  const sanitizedStage0Report = {
    executedAt: new Date().toISOString(),
    postgresVersion: dbAudit.postgresVersion,
    serverVersionNum: dbAudit.serverVersionNum,
    extensions: dbAudit.extensions,
    migrationsAppliedCount: dbAudit.migrations.length,
    migrationsApplied: dbAudit.migrations,
    publicTablesCount: dbAudit.publicTables.length,
    rlsCoverage: dbAudit.rlsCoverage,
    storageBuckets: dbAudit.storageBuckets,
    storagePoliciesCount: dbAudit.storagePolicies.length,
    publicConstraintsCount: dbAudit.publicConstraintsCount,
    publicIndexesCount: dbAudit.publicIndexesCount,
    publicFunctionsCount: dbAudit.publicFunctionsCount,
    syntheticFixturesSeeded: {
      tenantsCount: 2,
      storesCount: 2,
      authUsersCount: 6,
      v1ConnectionsCount: 2,
      pre16PaidOrderAmountCents: 18500,
      billingPlanAndSubscriptionSeeded: true,
    },
  };

  fs.writeFileSync(
    path.join(evidenceDir, "stage0-report.json"),
    JSON.stringify(sanitizedStage0Report, null, 2),
    "utf-8"
  );

  // Runtime fixtures (com senha sintética apenas fora da pasta de artefatos)
  fs.writeFileSync(
    fixturesPath,
    JSON.stringify(
      {
        password: synthPwd,
        users: { padmin, ownerA, managerA, staffA, ownerB, externalUser },
        tenantAId: tA.id,
        tenantBId: tB.id,
        storeAId: sA.id,
        storeASlug: sA.slug,
        storeBId: sB.id,
        storeBSlug: sB.slug,
        connAId: cA.id,
        connBId: cB.id,
        paidOrderId: paidOrder.id,
        histPaymentId: histPay.id,
        openOrderId: openOrder.id,
        cancelOrderId: cancelOrder.id,
      },
      null,
      2
    ),
    "utf-8"
  );

  console.log("✅ Stage 0 audit & synthetic pre-000016 fixtures concluídos com sucesso.");
}

main().catch((err) => {
  console.error("❌ Stage 0 falhou:", err instanceof Error ? err.message : err);
  process.exit(1);
});
