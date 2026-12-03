import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import {
  decryptPaymentSecret,
  encryptPaymentSecret,
} from "@/modules/retail/payments/payment-crypto";
import { RetailPaymentService } from "@/modules/retail/services/retail-payment-service";
import { BillingPlanService } from "@/modules/billing/services/billing-plan-service";
import { BillingSubscriptionService } from "@/modules/billing/services/billing-subscription-service";

interface FixturesData {
  password: string;
  users: {
    padmin: { id: string; email: string };
    ownerA: { id: string; email: string };
  };
  tenantAId: string;
  storeAId: string;
  storeASlug: string;
  connAId: string;
  paidOrderId: string;
  histPaymentId: string;
  openOrderId: string;
  cancelOrderId: string;
}

function assertLoopbackHttpUrl(rawUrl: string, label: string): URL {
  const u = new URL(rawUrl);
  if (u.protocol !== "http:") {
    throw new Error(`${label} deve usar http:// local, recebido ${rawUrl}`);
  }
  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
    throw new Error(`BLOQUEIO FAIL-CLOSED: ${label} aponta para host não local: ${u.hostname}`);
  }
  return u;
}

async function signInAndCollectSsrCookies(
  supabaseUrl: string,
  anonKey: string,
  email: string,
  password: string
): Promise<string> {
  const jar = new Map<string, string>();
  const ssr = createServerClient<Database>(supabaseUrl, anonKey, {
    cookies: {
      getAll() {
        return Array.from(jar.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(
        cookiesToSet: Array<{
          name: string;
          value: string;
          options?: { maxAge?: number };
        }>
      ) {
        for (const c of cookiesToSet) {
          if (c.value === "" || c.options?.maxAge === 0) {
            jar.delete(c.name);
          } else {
            jar.set(c.name, c.value);
          }
        }
      },
    },
  });

  const { error } = await ssr.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`Falha no login SSR de ${email}: ${error.message}`);
  }
  // Garante flush completo do handler async de onAuthStateChange no @supabase/ssr
  await ssr.auth.getUser();
  if (jar.size === 0) {
    throw new Error(`Cookies SSR não emitidos após login de ${email}`);
  }

  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function sanitizeErrorForCiArtifact(msg: string): string {
  return msg
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[REDACTED_JWT]")
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "[REDACTED_SB_SECRET]")
    .replace(/sbp_[A-Za-z0-9_-]+/g, "[REDACTED_SBP_TOKEN]")
    .replace(/TEST-DEVESSENT-[A-Za-z0-9_-]+/g, "[REDACTED_TEST_TOKEN]")
    .slice(0, 600);
}

async function main() {
  let phase = "init";
  const routeChecks: Record<string, number> = {};
  const evidenceDir = process.env.CI_EVIDENCE_DIR || "/tmp/ci-qa-evidence";
  fs.mkdirSync(evidenceDir, { recursive: true });

  try {
    const expectedCwd = process.env.LEGACY_E734B5D_EXPECTED_CWD?.trim();
    if (expectedCwd) {
      assert.equal(
        fs.realpathSync(process.cwd()),
        fs.realpathSync(expectedCwd),
        "verify-legacy-e734b5d precisa rodar com CWD no worktree e734b5d"
      );
    }

    phase = "env-validation";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const appBaseUrl = process.env.LEGACY_APP_BASE_URL || "http://127.0.0.1:3010";
    const encryptionKey = process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY || "";

    assertLoopbackHttpUrl(supabaseUrl, "NEXT_PUBLIC_SUPABASE_URL");
    assertLoopbackHttpUrl(appBaseUrl, "LEGACY_APP_BASE_URL");
    assert(anonKey.length >= 20, "ANON_KEY ausente");
    assert(serviceKey.length >= 20, "SERVICE_ROLE_KEY ausente");
    assert(encryptionKey.length >= 32, "PAYMENT_CREDENTIALS_ENCRYPTION_KEY ausente");

    const fixturesPath = process.env.CI_FIXTURES_PATH || "/tmp/devessent-ci-fixtures.json";
    const fixtures = JSON.parse(fs.readFileSync(fixturesPath, "utf-8")) as FixturesData;

    phase = "crypto-proof";
    let rejectedV2Message = "";
    try {
      decryptPaymentSecret("v2:k1:abc:def:ghi", fixtures.tenantAId);
      throw new Error("Código carregado aceitou v2:k1: — esperado e734b5d que só aceita v1:");
    } catch (err) {
      rejectedV2Message = err instanceof Error ? err.message : String(err);
    }
    assert.match(rejectedV2Message, /Formato inválido de credencial criptografada/i);

    const v1EncryptedByLegacy = encryptPaymentSecret("TEST-E734B5D-ROUNDTRIP", fixtures.tenantAId);
    assert.equal(
      decryptPaymentSecret(v1EncryptedByLegacy, fixtures.tenantAId),
      "TEST-E734B5D-ROUNDTRIP"
    );

    phase = "http-health-and-login";
    const healthRes = await fetch(`${appBaseUrl}/api/health`);
    assert.equal(healthRes.status, 200, "GET /api/health em e734b5d deve retornar 200");
    const healthBody = (await healthRes.json()) as {
      status: string;
      backendMode: string;
      databaseHost: string;
    };
    assert.equal(healthBody.status, "healthy");
    assert.equal(healthBody.backendMode, "supabase");
    assert.equal(healthBody.databaseHost, "127.0.0.1");

    const loginRes = await fetch(`${appBaseUrl}/login`);
    assert.equal(loginRes.status, 200, "GET /login em e734b5d deve retornar 200");

    phase = "http-ssr-auth-cookies";
    const ownerCookie = await signInAndCollectSsrCookies(
      supabaseUrl,
      anonKey,
      fixtures.users.ownerA.email,
      fixtures.password
    );
    const padminCookie = await signInAndCollectSsrCookies(
      supabaseUrl,
      anonKey,
      fixtures.users.padmin.email,
      fixtures.password
    );

    phase = "http-protected-routes";
    for (const route of [
      "/dashboard",
      "/dashboard/retail",
      "/dashboard/retail/pagamentos",
      "/dashboard/assinatura",
    ]) {
      const r = await fetch(`${appBaseUrl}${route}`, {
        headers: { Cookie: ownerCookie },
        redirect: "manual",
      });
      routeChecks[route] = r.status;
      const loc = r.headers.get("location");
      assert.equal(
        r.status,
        200,
        `Rota autenticada ${route} em e734b5d deveria responder 200 (recebido ${r.status}${loc ? ` -> ${loc}` : ""})`
      );
    }

    const adminComercialRes = await fetch(`${appBaseUrl}/admin/comercial`, {
      headers: { Cookie: padminCookie },
      redirect: "manual",
    });
    routeChecks["/admin/comercial"] = adminComercialRes.status;
    const adminLoc = adminComercialRes.headers.get("location");
    assert.equal(
      adminComercialRes.status,
      200,
      `/admin/comercial em e734b5d deveria responder 200 (recebido ${adminComercialRes.status}${adminLoc ? ` -> ${adminLoc}` : ""})`
    );

    phase = "services-auth-setup";
    const ownerClient = createClient<Database>(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: ownerAuthErr } = await ownerClient.auth.signInWithPassword({
      email: fixtures.users.ownerA.email,
      password: fixtures.password,
    });
    assert.ifError(ownerAuthErr);

    const adminClient = createClient<Database>(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const ownerCtx = {
      userId: fixtures.users.ownerA.id,
      tenantId: fixtures.tenantAId,
      tenantName: "Empresa QA Sintetica A",
      slug: fixtures.storeASlug,
      status: "active" as const,
      role: "owner" as const,
    };

    phase = "service-connection-summary";
    const connSummary = await RetailPaymentService.getConnectionSummary({
      supabase: ownerClient,
      context: ownerCtx,
    });
    assert.equal(connSummary.status, "connected");
    assert.equal(connSummary.sellerAccountId, "MP-CI-PRE16-SELLER-A");

    phase = "service-historical-payments";
    const paymentsList = await RetailPaymentService.listPayments({
      supabase: ownerClient,
      context: ownerCtx,
      filters: {},
    });
    assert(
      paymentsList.payments.some((p) => p.id === fixtures.histPaymentId && p.status === "paid"),
      "e734b5d deve enxergar o pagamento histórico pré-000016 após migration 000016"
    );
    const histDetail = await RetailPaymentService.getPaymentWithDetails({
      supabase: ownerClient,
      context: ownerCtx,
      paymentId: fixtures.histPaymentId,
    });
    assert.equal(histDetail.amountCents, 18500);

    phase = "service-session-and-reconcile";
    const openShare = await RetailPaymentService.generateOrderPaymentShareLink({
      supabase: ownerClient,
      context: ownerCtx,
      orderId: fixtures.openOrderId,
    });
    const openSession = await RetailPaymentService.initiatePaymentSessionByShareToken({
      storeSlug: fixtures.storeASlug,
      shareToken: openShare.shareToken,
      idempotencyKey: "idem_legacy_e734b5d_open_1",
      appBaseUrl,
    });
    assert(openSession.paymentId, "Sessão criada via e734b5d após 000016");

    const simPaid = await RetailPaymentService.simulateSandboxProviderOutcome({
      tenantId: fixtures.tenantAId,
      orderId: fixtures.openOrderId,
      outcome: "approved",
      paymentMethod: "pix",
      customExternalPaymentId: "mp_legacy_e734b5d_001",
      customExternalEventId: "evt_legacy_e734b5d_001",
    });
    assert.equal(simPaid.paymentStatus, "paid");

    const reconciled = await RetailPaymentService.reconcilePayment({
      supabase: ownerClient,
      context: ownerCtx,
      paymentId: openSession.paymentId,
    });
    assert.equal(reconciled.status, "paid");

    phase = "service-cancel-payment";
    const cancelShare = await RetailPaymentService.generateOrderPaymentShareLink({
      supabase: ownerClient,
      context: ownerCtx,
      orderId: fixtures.cancelOrderId,
    });
    const cancelSession = await RetailPaymentService.initiatePaymentSessionByShareToken({
      storeSlug: fixtures.storeASlug,
      shareToken: cancelShare.shareToken,
      idempotencyKey: "idem_legacy_e734b5d_cancel_1",
      appBaseUrl,
    });
    const cancelRes = await RetailPaymentService.expireOrCancelPendingPayment({
      supabase: ownerClient,
      context: ownerCtx,
      paymentId: cancelSession.paymentId,
      mode: "cancelled",
    });
    assert.equal(cancelRes.status, "cancelled");

    phase = "service-billing-regression";
    const plans = await BillingPlanService.listPlans({
      supabase: adminClient,
      actorRole: "platform_admin",
      includeInactive: true,
    });
    assert(plans.some((p) => p.code === "ci-qa-starter"));

    const globalOverview = await BillingSubscriptionService.getGlobalBillingOverview({
      supabase: adminClient,
      actorRole: "platform_admin",
    });
    assert(globalOverview.subscriptions.length >= 1);

    const tenantBilling = await BillingSubscriptionService.getTenantOwnerBillingView({
      supabase: ownerClient,
      actorRole: "owner",
      tenantId: fixtures.tenantAId,
      tenantName: "Empresa QA Sintetica A",
    });
    assert.equal(tenantBilling.subscription?.status, "active");

    const report = {
      executedAt: new Date().toISOString(),
      status: "passed",
      testedCommit: "e734b5d40d84cab9e178824b3e822cf3aed06255",
      httpHealth: healthBody,
      authenticatedRoutes: routeChecks,
      legacyServicesPost000016: {
        connectionSummaryStatus: connSummary.status,
        historicalPaymentVisible: true,
        sessionCreatedPaymentId: openSession.paymentId,
        reconciledPaymentStatus: reconciled.status,
        cancelledPaymentStatus: cancelRes.status,
        billingPlansCount: plans.length,
        billingTenantSubscriptionStatus: tenantBilling.subscription?.status,
        v1EncryptDecryptRoundtrip: true,
        v2RejectedMessage: rejectedV2Message,
      },
    };

    fs.writeFileSync(
      path.join(evidenceDir, "legacy-e734b5d-report.json"),
      JSON.stringify(report, null, 2),
      "utf-8"
    );

    console.log("✅ Compatibilidade HTTP + Serviços + Crypto de e734b5d pós-000016 aprovada.");
  } catch (err) {
    const safeMsg = sanitizeErrorForCiArtifact(err instanceof Error ? err.message : String(err));
    const singleLineMsg = safeMsg.replace(/\s+/g, " ").trim();
    console.log(`::error::Legacy e734b5d failed in phase=${phase}: ${singleLineMsg}`);
    fs.writeFileSync(
      path.join(evidenceDir, "legacy-e734b5d-report.json"),
      JSON.stringify(
        {
          executedAt: new Date().toISOString(),
          status: "failed",
          failedPhase: phase,
          authenticatedRoutes: routeChecks,
          errorMessage: safeMsg,
        },
        null,
        2
      ),
      "utf-8"
    );
    throw err;
  }
}

main().catch((err) => {
  console.error("❌ Verificação legada e734b5d falhou:", err instanceof Error ? err.message : err);
  process.exit(1);
});
