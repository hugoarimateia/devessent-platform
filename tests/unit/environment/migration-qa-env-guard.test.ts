import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, expect, it } from "vitest";
import {
  assertDisposableMigrationQaProjectRef,
  assertEphemeralCiLocalDbUrl,
  assertEphemeralCiLocalSupabaseUrl,
  assertQaWriteTargetRef,
  loadAndValidateEphemeralCiQaEnv,
  loadAndValidateMigrationQaEnv,
} from "../../../scripts/lib/migration-qa-env";
import { AUTHORIZED_STAGING_PROJECT_REF } from "../../../scripts/lib/staging-env";

describe("Phase 02.2.1 — Fail-Closed Guard do Ambiente Isolado de QA de Migrations", () => {
  it("bloqueia Staging oficial (auebnppzxcvtaaqqlbts) e projetos preservados como alvo de testes descartáveis", () => {
    expect(() =>
      assertDisposableMigrationQaProjectRef(AUTHORIZED_STAGING_PROJECT_REF)
    ).toThrow(/BLOQUEIO CRÍTICO/i);

    expect(() =>
      assertDisposableMigrationQaProjectRef("vjoodpqjzxpmrfvjbxrq")
    ).toThrow(/preservado|proibido/i);

    expect(() =>
      assertDisposableMigrationQaProjectRef("guppedddwnuvluhiaaas")
    ).toThrow(/preservado|proibido/i);

    expect(() =>
      assertDisposableMigrationQaProjectRef("hhjqlkickedbnlbuxwlo")
    ).toThrow(/preservado|proibido/i);

    expect(() =>
      assertDisposableMigrationQaProjectRef("invalid-ref")
    ).toThrow(/inválido/i);

    expect(
      assertDisposableMigrationQaProjectRef("qa1234567890abcdefgh")
    ).toBe("qa1234567890abcdefgh");
  });

  it("valida .env.migration-qa.local exigindo NEXT_PUBLIC_APP_ENV=test, ref QA exclusivo e chave dedicada", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "devessent-mqa-"));
    try {
      const qaRef = "qa1234567890abcdefgh";
      const makeJwt = (ref: string) => {
        const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
        const payload = Buffer.from(JSON.stringify({ ref, role: "anon" })).toString("base64url");
        return `${header}.${payload}.sig_${"x".repeat(20)}`;
      };

      const validEnvPath = path.join(tmpDir, ".env.migration-qa.local");
      fs.writeFileSync(
        validEnvPath,
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=test",
          `DEVESSENT_EXPECTED_MIGRATION_QA_PROJECT_REF=${qaRef}`,
          `NEXT_PUBLIC_SUPABASE_URL=https://${qaRef}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(qaRef)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(qaRef)}`,
          "PAYMENT_CREDENTIALS_ENCRYPTION_KEY=7a9c1e3b5d7f902468ace013579bdf2468ace013579bdf2468ace013579bdf11",
        ].join("\n"),
        "utf-8"
      );

      const loaded = loadAndValidateMigrationQaEnv({
        projectRoot: tmpDir,
        envFile: ".env.migration-qa.local",
      });
      expect(loaded.projectRef).toBe(qaRef);

      // Recusa Staging oficial mesmo dentro de um arquivo .env.migration-qa.local
      fs.writeFileSync(
        validEnvPath,
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=test",
          `NEXT_PUBLIC_SUPABASE_URL=https://${AUTHORIZED_STAGING_PROJECT_REF}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(AUTHORIZED_STAGING_PROJECT_REF)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(AUTHORIZED_STAGING_PROJECT_REF)}`,
          "PAYMENT_CREDENTIALS_ENCRYPTION_KEY=7a9c1e3b5d7f902468ace013579bdf2468ace013579bdf2468ace013579bdf11",
        ].join("\n"),
        "utf-8"
      );
      expect(() =>
        loadAndValidateMigrationQaEnv({
          projectRoot: tmpDir,
          envFile: ".env.migration-qa.local",
        })
      ).toThrow(/Staging oficial/i);

      // Recusa ambiente production
      fs.writeFileSync(
        validEnvPath,
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=production",
          `NEXT_PUBLIC_SUPABASE_URL=https://${qaRef}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(qaRef)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(qaRef)}`,
          "PAYMENT_CREDENTIALS_ENCRYPTION_KEY=7a9c1e3b5d7f902468ace013579bdf2468ace013579bdf2468ace013579bdf11",
        ].join("\n"),
        "utf-8"
      );
      expect(() =>
        loadAndValidateMigrationQaEnv({
          projectRoot: tmpDir,
          envFile: ".env.migration-qa.local",
        })
      ).toThrow(/NEXT_PUBLIC_APP_ENV/i);

      // Bloqueia reutilizacao da chave de criptografia do Staging oficial
      const stagingKey =
        "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
      fs.writeFileSync(
        path.join(tmpDir, ".env.staging.local"),
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=staging",
          `NEXT_PUBLIC_SUPABASE_URL=https://${AUTHORIZED_STAGING_PROJECT_REF}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(AUTHORIZED_STAGING_PROJECT_REF)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(AUTHORIZED_STAGING_PROJECT_REF)}`,
          `PAYMENT_CREDENTIALS_ENCRYPTION_KEY=${stagingKey}`,
        ].join("\n"),
        "utf-8"
      );

      fs.writeFileSync(
        validEnvPath,
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=test",
          `DEVESSENT_EXPECTED_MIGRATION_QA_PROJECT_REF=${qaRef}`,
          `NEXT_PUBLIC_SUPABASE_URL=https://${qaRef}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(qaRef)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(qaRef)}`,
          `PAYMENT_CREDENTIALS_ENCRYPTION_KEY=${stagingKey}`,
        ].join("\n"),
        "utf-8"
      );
      expect(() =>
        loadAndValidateMigrationQaEnv({
          projectRoot: tmpDir,
          envFile: ".env.migration-qa.local",
        })
      ).toThrow(/PAYMENT_CREDENTIALS_ENCRYPTION_KEY do Staging oficial/i);

      // Bloqueia chave QA fraca / placeholder
      fs.writeFileSync(
        validEnvPath,
        [
          "APP_BACKEND_MODE=supabase",
          "NEXT_PUBLIC_APP_ENV=test",
          `DEVESSENT_EXPECTED_MIGRATION_QA_PROJECT_REF=${qaRef}`,
          `NEXT_PUBLIC_SUPABASE_URL=https://${qaRef}.supabase.co`,
          `NEXT_PUBLIC_SUPABASE_ANON_KEY=${makeJwt(qaRef)}`,
          `SUPABASE_SERVICE_ROLE_KEY=${makeJwt(qaRef)}`,
          "PAYMENT_CREDENTIALS_ENCRYPTION_KEY=changeme_placeholder_key_for_qa_00000000000000",
        ].join("\n"),
        "utf-8"
      );
      expect(() =>
        loadAndValidateMigrationQaEnv({
          projectRoot: tmpDir,
          envFile: ".env.migration-qa.local",
        })
      ).toThrow(/placeholder|fraco/i);

      // Bloqueia arquivo com nome de staging e valida assertQaWriteTargetRef
      expect(() =>
        loadAndValidateMigrationQaEnv({
          projectRoot: tmpDir,
          envFile: ".env.staging.local",
        })
      ).toThrow(/não é permitido como configuração do ambiente QA/i);

      expect(assertQaWriteTargetRef(qaRef, loaded)).toBe(qaRef);
      expect(() =>
        assertQaWriteTargetRef(AUTHORIZED_STAGING_PROJECT_REF, loaded)
      ).toThrow(/BLOQUEIO CRÍTICO/i);
      expect(() =>
        assertQaWriteTargetRef("zz1234567890abcdefgh", loaded)
      ).toThrow(/diverge do ambiente QA validado/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("valida o modo ci-ephemeral aceitando exclusivamente endpoints locais do runner e bloqueando Cloud/Staging", () => {
    const makeJwt = (ref: string) => {
      const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
      const payload = Buffer.from(JSON.stringify({ ref, role: "anon" })).toString("base64url");
      return `${header}.${payload}.sig_${"y".repeat(20)}`;
    };

    const validEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      CI: "true",
      PAYMENT_HUB_QA_MODE: "ci-ephemeral",
      APP_BACKEND_MODE: "supabase",
      NEXT_PUBLIC_APP_ENV: "test",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: makeJwt("local"),
      SUPABASE_SERVICE_ROLE_KEY: makeJwt("local"),
      PAYMENT_CREDENTIALS_ENCRYPTION_KEY:
        "7a9c1e3b5d7f902468ace013579bdf2468ace013579bdf2468ace013579bdf11",
      EPHEMERAL_QA_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    };

    const validated = loadAndValidateEphemeralCiQaEnv({ env: validEnv });
    expect(validated.mode).toBe("ci-ephemeral");
    expect(validated.supabaseUrl).toBe("http://127.0.0.1:54321");
    expect(validated.supabaseHost).toBe("127.0.0.1");

    expect(() =>
      assertEphemeralCiLocalSupabaseUrl(`https://${AUTHORIZED_STAGING_PROJECT_REF}.supabase.co`)
    ).toThrow(/BLOQUEIO CRÍTICO/i);
    expect(() =>
      assertEphemeralCiLocalSupabaseUrl("https://guppedddwnuvluhiaaas.supabase.co")
    ).toThrow(/BLOQUEIO CRÍTICO/i);
    expect(() =>
      assertEphemeralCiLocalSupabaseUrl("http://10.0.0.15:54321")
    ).toThrow(/endpoint local autorizado/i);
    expect(() =>
      assertEphemeralCiLocalDbUrl(`postgresql://postgres:pass@db.${AUTHORIZED_STAGING_PROJECT_REF}.supabase.co:5432/postgres`)
    ).toThrow(/BLOQUEIO CRÍTICO/i);

    expect(() =>
      loadAndValidateEphemeralCiQaEnv({
        env: { ...validEnv, NEXT_PUBLIC_APP_ENV: "staging" },
      })
    ).toThrow(/NEXT_PUBLIC_APP_ENV/i);

    expect(() =>
      loadAndValidateEphemeralCiQaEnv({
        env: { ...validEnv, SUPABASE_SERVICE_ROLE_KEY: makeJwt(AUTHORIZED_STAGING_PROJECT_REF) },
      })
    ).toThrow(/projeto Cloud protegido/i);

    expect(() =>
      loadAndValidateEphemeralCiQaEnv({
        env: { ...validEnv, CI: undefined, DEVESSENT_ALLOW_LOCAL_EPHEMERAL_QA: undefined },
      })
    ).toThrow(/requer CI=true/i);
  });
});
