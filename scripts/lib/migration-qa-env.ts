import * as fs from "fs";
import * as path from "path";
import {
  AUTHORIZED_STAGING_PROJECT_REF,
  extractSupabaseCloudRef,
  parseEnvFileStrict,
} from "./staging-env";

/**
 * Projetos preservados ou oficiais ESTRITAMENTE PROIBIDOS para testes descartáveis de QA de migrations.
 * O Staging oficial (auebnppzxcvtaaqqlbts) NUNCA pode ser alvo de testes descartáveis/destrutivos.
 */
const PROTECTED_NON_QA_PROJECT_REFS = new Set([
  AUTHORIZED_STAGING_PROJECT_REF, // Staging oficial DevEssent (PROIBIDO para suite descartável)
  "vjoodpqjzxpmrfvjbxrq", // antigo staging preservado
  "guppedddwnuvluhiaaas", // EJCMONTESIAO
  "hhjqlkickedbnlbuxwlo", // BrokeOS
]);

export interface ValidatedMigrationQaEnv {
  envFilePath: string;
  projectRef: string;
  supabaseUrl: string;
  supabaseHost: string;
  anonKey: string;
  serviceRoleKey: string;
  paymentEncryptionKey: string;
}

function extractJwtProjectRef(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf-8")
    ) as { ref?: unknown };
    return typeof payload.ref === "string" && payload.ref.length > 0
      ? payload.ref.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

export function assertDisposableMigrationQaProjectRef(rawRef: string): string {
  const normalized = (rawRef || "").trim().toLowerCase();
  if (!/^[a-z0-9]{20}$/.test(normalized)) {
    throw new Error(
      `BLOQUEIO DE SEGURANÇA QA: Project-ref '${rawRef}' inválido para ambiente descartável de migrations.`
    );
  }

  if (normalized === AUTHORIZED_STAGING_PROJECT_REF) {
    throw new Error(
      `BLOQUEIO CRÍTICO (Fail-Closed): A suíte descartável de QA de migrations PROÍBE uso do Staging oficial (${AUTHORIZED_STAGING_PROJECT_REF}). Utilize exclusivamente um projeto QA dedicado.`
    );
  }

  if (PROTECTED_NON_QA_PROJECT_REFS.has(normalized)) {
    throw new Error(
      `BLOQUEIO CRÍTICO (Fail-Closed): Project-ref '${normalized}' é preservado/proibido para testes de migrations.`
    );
  }

  return normalized;
}

export function loadAndValidateMigrationQaEnv(options?: {
  envFile?: string;
  projectRoot?: string;
}): ValidatedMigrationQaEnv {
  const projectRoot = options?.projectRoot || process.cwd();
  const envFilePath = path.resolve(
    projectRoot,
    options?.envFile || ".env.migration-qa.local"
  );

  const vars = parseEnvFileStrict(envFilePath);

  if ((vars.APP_BACKEND_MODE || "supabase").trim() !== "supabase") {
    throw new Error(
      "CONFLITO DE AMBIENTE QA: APP_BACKEND_MODE em .env.migration-qa.local deve ser 'supabase'."
    );
  }

  const appEnv = (vars.NEXT_PUBLIC_APP_ENV || "").trim().toLowerCase();
  if (appEnv === "production" || appEnv === "staging") {
    throw new Error(
      `BLOQUEIO CRÍTICO (Fail-Closed): NEXT_PUBLIC_APP_ENV='${appEnv}' não é permitido em .env.migration-qa.local (use 'test').`
    );
  }

  const supabaseUrl = vars.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const { ref, host } = extractSupabaseCloudRef(supabaseUrl);
  assertDisposableMigrationQaProjectRef(ref);

  const declaredRef = vars.DEVESSENT_EXPECTED_MIGRATION_QA_PROJECT_REF?.trim().toLowerCase();
  if (declaredRef && declaredRef !== ref) {
    throw new Error(
      `BLOQUEIO DE DESTINO QA: DEVESSENT_EXPECTED_MIGRATION_QA_PROJECT_REF='${declaredRef}' diverge da URL '${ref}'.`
    );
  }

  const anonKey = vars.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  const serviceRoleKey = vars.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (anonKey.length < 20 || serviceRoleKey.length < 20) {
    throw new Error(
      "Chaves Supabase QA (NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY) inválidas ou ausentes."
    );
  }

  const anonRef = extractJwtProjectRef(anonKey);
  if (anonRef && anonRef !== ref) {
    throw new Error(
      `BLOQUEIO DE CHAVE QA: ANON_KEY pertence ao projeto '${anonRef}', diferente de '${ref}'.`
    );
  }

  const srvRef = extractJwtProjectRef(serviceRoleKey);
  if (srvRef && srvRef !== ref) {
    throw new Error(
      `BLOQUEIO DE CHAVE QA: SERVICE_ROLE_KEY pertence ao projeto '${srvRef}', diferente de '${ref}'.`
    );
  }

  const paymentEncryptionKey = vars.PAYMENT_CREDENTIALS_ENCRYPTION_KEY?.trim() || "";
  if (paymentEncryptionKey.length < 32 || paymentEncryptionKey === serviceRoleKey) {
    throw new Error(
      "BLOQUEIO FAIL-CLOSED QA: PAYMENT_CREDENTIALS_ENCRYPTION_KEY exclusiva (>= 32 chars) obrigatória em .env.migration-qa.local."
    );
  }

  return {
    envFilePath,
    projectRef: ref,
    supabaseUrl,
    supabaseHost: host,
    anonKey,
    serviceRoleKey,
    paymentEncryptionKey,
  };
}
