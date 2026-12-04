import fs from "node:fs";
import path from "node:path";

const FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "JWT", regex: /eyJhbGciOi/ },
  { label: "Supabase Token", regex: /sbp_/ },
  { label: "Supabase Secret Key", regex: /sb_secret_/ },
  { label: "PGPASSWORD literal", regex: /PGPASSWORD\s*[:=]\s*[^\s"']+/i },
  { label: "Private Key PEM", regex: /-----BEGIN .*PRIVATE KEY/ },
  { label: "Postgres URI with password", regex: /postgres(ql)?:\/\/[^:\s]+:[^@\s]+@/i },
  { label: "Plaintext token leak", regex: /TEST-DEVESSENT-/ },
];

function main() {
  const evidenceDir = process.env.CI_EVIDENCE_DIR || "/tmp/ci-qa-evidence";
  fs.mkdirSync(evidenceDir, { recursive: true });

  const files = fs
    .readdirSync(evidenceDir)
    .filter((f) => f.endsWith(".json") || f.endsWith(".md") || f.endsWith(".txt"));

  const activeSecretKey = (process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY || "").trim();

  for (const f of files) {
    const full = path.join(evidenceDir, f);
    const content = fs.readFileSync(full, "utf-8");

    if (activeSecretKey && content.includes(activeSecretKey)) {
      throw new Error(`VAZAMENTO DETECTADO em artefato ${f}: contém PAYMENT_CREDENTIALS_ENCRYPTION_KEY!`);
    }
    for (const pat of FORBIDDEN_PATTERNS) {
      if (pat.regex.test(content)) {
        throw new Error(`VAZAMENTO DETECTADO em artefato ${f}: padrão ${pat.label}`);
      }
    }
  }

  const readJson = (name: string) => {
    const p = path.join(evidenceDir, name);
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf-8")) : null;
  };

  const stage0 = readJson("stage0-report.json");
  const stage1Diff = readJson("stage1-schema-diff.json");
  const legacy = readJson("legacy-e734b5d-report.json");
  const appStage1 = readJson("app-stage1-report.json");
  const appStage2 = readJson("app-stage2-report.json");
  const drill = readJson("backup-restore-drill.json");

  const summaryLines = [
    "# DevEssent Platform — Ephemeral CI QA & Migration Validation",
    "",
    `- **Commit:** \`${process.env.GITHUB_SHA || "local"}\``,
    `- **Branch:** \`${process.env.GITHUB_REF_NAME || "feat/payment-hub-core"}\``,
    `- **PostgreSQL:** \`${stage0?.postgresVersion ?? "n/a"}\``,
    `- **Stage 0 (000001–000015):** ${stage0 ? `${stage0.migrationsAppliedCount} migrations, ${stage0.publicTablesCount} tabelas, buckets=[${(stage0.storageBuckets || []).join(", ")}]` : "NÃO EXECUTADO"}`,
    `- **Stage 1 Diff (000016 + 000018 sem 000017):** ${stage1Diff ? `+${stage1Diff.delta?.tablesAdded} tabela(000016), +${stage1Diff.delta?.constraintsAdded} constraints, +${stage1Diff.delta?.functionsAdded} RPCs/funções, legacyRpc=${stage1Diff.stage1Audit?.legacyRpcArgCount} params, backfill=${stage1Diff.stage1Audit?.routingBackfillCount}` : "NÃO EXECUTADO"}`,
    `- **Compatibilidade Legada (e734b5d pós-000016+000018):** ${legacy ? (legacy.status === "failed" ? `FALHOU em \`${legacy.failedPhase}\`: ${legacy.errorMessage}` : `HTTP=${JSON.stringify(legacy.authenticatedRoutes)}, Payment=${legacy.legacyServicesPost000016?.reconciledPaymentStatus}, Billing=${legacy.legacyServicesPost000016?.billingTenantSubscriptionStatus}`) : "NÃO EXECUTADO"}`,
    `- **App Nova Stage 1 (v1 / multiconnection=false / 000016+000018):** ${appStage1 ? `RLS/RBAC=${Boolean(appStage1.rlsAndRbacChecks?.serviceRbacEnforced)}, Stage1=${Boolean(appStage1.stage1Checks?.vaultV1V2AadTamperVerified)}` : "NÃO EXECUTADO"}`,
    `- **App Nova Stage 2 (pós-000017 --include-all):** ${appStage2 ? `Multiconexão=${Boolean(appStage2.stage2Checks?.multiConnectionSimultaneousSlotsAllowed)}, Race23505=${Boolean(appStage2.stage2Checks?.concurrentActiveSlotCollisionEnforced23505)}, ImmutableArchive=${Boolean(appStage2.stage2Checks?.archivedConnectionCannotRegress)}` : "NÃO EXECUTADO"}`,
    `- **Backup & Restore Drill (pg_dump/pg_restore):** ${drill ? `Paridade=${drill.exactParityVerified}, OAuthStates=${drill.restoredMetrics?.oauthStatesCount ?? 0}, ConnectionsPublicId=${drill.restoredMetrics?.connectionsWithPublicIdCount ?? 0}, CredencialDecifrada=${drill.encryptedCredentialRestoredAndDecrypted}` : "NÃO EXECUTADO"}`,
    "",
  ];

  const md = summaryLines.join("\n");
  fs.writeFileSync(path.join(evidenceDir, "summary.md"), md, "utf-8");

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n", "utf-8");
  }

  const emitNotice = (title: string, payload: unknown) => {
    if (payload === null || payload === undefined) return;
    const raw = JSON.stringify(payload).replace(/[\r\n]+/g, " ");
    if (raw.length > 0) {
      console.log(`::notice title=${title}::${raw}`);
    }
  };

  if (stage0) {
    emitNotice("Stage0", {
      postgresVersion: stage0.postgresVersion,
      migrationsAppliedCount: stage0.migrationsAppliedCount,
      publicTablesCount: stage0.publicTablesCount,
      storageBuckets: stage0.storageBuckets,
      rlsCoverageCount: Array.isArray(stage0.rlsCoverage) ? stage0.rlsCoverage.length : 0,
      allForceRls: Array.isArray(stage0.rlsCoverage)
        ? stage0.rlsCoverage.every((r: { rls?: boolean; forceRls?: boolean }) => r.rls && r.forceRls)
        : false,
    });
  }

  if (stage1Diff) {
    emitNotice("Stage1Diff", {
      delta: stage1Diff.delta,
      legacyRpcArgCount: stage1Diff.stage1Audit?.legacyRpcArgCount,
      routingBackfillCount: stage1Diff.stage1Audit?.routingBackfillCount,
      historicalPaymentPreserved: Boolean(
        stage1Diff.stage1Audit?.historicalPayment &&
          stage1Diff.stage1Audit.historicalPayment.amount_cents === 18500
      ),
    });
  }

  if (legacy) {
    emitNotice("LegacyE734b5d", {
      status: legacy.status,
      failedPhase: legacy.failedPhase ?? null,
      errorMessage: legacy.errorMessage ?? null,
      authenticatedRoutes: legacy.authenticatedRoutes,
      reconciledPaymentStatus: legacy.legacyServicesPost000016?.reconciledPaymentStatus ?? null,
      cancelledPaymentStatus: legacy.legacyServicesPost000016?.cancelledPaymentStatus ?? null,
      billingPlansCount: legacy.legacyServicesPost000016?.billingPlansCount ?? null,
      billingTenantSubscriptionStatus:
        legacy.legacyServicesPost000016?.billingTenantSubscriptionStatus ?? null,
      v1EncryptDecryptRoundtrip: legacy.legacyServicesPost000016?.v1EncryptDecryptRoundtrip ?? null,
    });
  }

  if (appStage1) {
    emitNotice("AppStage1", {
      rlsAndRbacChecks: appStage1.rlsAndRbacChecks,
      stage1Checks: appStage1.stage1Checks,
    });
  }

  if (appStage2) {
    emitNotice("AppStage2", {
      stage2Checks: appStage2.stage2Checks,
    });
  }

  if (drill) {
    emitNotice("BackupRestoreDrill", {
      tools: drill.tools,
      sourceMetrics: drill.sourceMetrics,
      restoredMetrics: drill.restoredMetrics,
      exactParityVerified: drill.exactParityVerified,
      encryptedCredentialRestoredAndDecrypted: drill.encryptedCredentialRestoredAndDecrypted,
      restoredCipherFormatVersion: drill.restoredCipherFormatVersion,
    });
  }

  console.log("✅ Resumo CI gerado e 0 padrões sensíveis encontrados nos artefatos.");
}

main();
