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

export type QaTargetMode = "cloud-qa" | "ci-ephemeral";

export interface ValidatedMigrationQaEnv {
  mode?: "cloud-qa";
  envFilePath: string;
  projectRef: string;
  supabaseUrl: string;
  supabaseHost: string;
  anonKey: string;
  serviceRoleKey: string;
  paymentEncryptionKey: string;
}

export interface ValidatedEphemeralCiQaEnv {
  mode: "ci-ephemeral";
  supabaseUrl: string;
  supabaseHost: string;
  anonKey: string;
  serviceRoleKey: string;
  paymentEncryptionKey: string;
  dbUrl?: string;
}

export type ActivePaymentHubQaEnv =
  | (ValidatedMigrationQaEnv & { mode: "cloud-qa" })
  | ValidatedEphemeralCiQaEnv;

const EPHEMERAL_CI_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);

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

const WEAK_QA_KEY_PATTERNS = [
  /changeme/i,
  /placeholder/i,
  /replace[-_]?me/i,
  /your[-_]?secret/i,
  /example/i,
  /dummy/i,
  /12345678/,
  /abcdef12/i,
];

function computeShannonEntropy(value: string): number {
  if (!value.length) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function assertStrongQaEncryptionKey(key: string, serviceRoleKey: string): void {
  if (key.length < 32 || key === serviceRoleKey) {
    throw new Error(
      "BLOQUEIO FAIL-CLOSED QA: PAYMENT_CREDENTIALS_ENCRYPTION_KEY exclusiva (>= 32 chars) obrigatória em .env.migration-qa.local."
    );
  }
  if (WEAK_QA_KEY_PATTERNS.some((p) => p.test(key))) {
    throw new Error(
      "BLOQUEIO FAIL-CLOSED QA: PAYMENT_CREDENTIALS_ENCRYPTION_KEY contém padrão fraco/placeholder proibido."
    );
  }
  const uniqueChars = new Set(key).size;
  const entropy = computeShannonEntropy(key);
  if (uniqueChars < 10 || entropy < 2.5) {
    throw new Error(
      "BLOQUEIO FAIL-CLOSED QA: PAYMENT_CREDENTIALS_ENCRYPTION_KEY com entropia insuficiente."
    );
  }
}

export function assertQaWriteTargetRef(
  targetRef: string,
  validatedEnv: ValidatedMigrationQaEnv
): string {
  const checked = assertDisposableMigrationQaProjectRef(targetRef);
  if (checked !== validatedEnv.projectRef) {
    throw new Error(
      `BLOQUEIO DE ESCRITA QA (Fail-Closed): Project-ref efetivo '${checked}' diverge do ambiente QA validado '${validatedEnv.projectRef}'.`
    );
  }
  return checked;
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

  const fileName = path.basename(envFilePath).toLowerCase();
  if (fileName.includes("staging") || fileName.includes("production")) {
    throw new Error(
      `BLOQUEIO CRÍTICO (Fail-Closed): Arquivo '${fileName}' não é permitido como configuração do ambiente QA isolado.`
    );
  }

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
  assertStrongQaEncryptionKey(paymentEncryptionKey, serviceRoleKey);

  // Defesa em profundidade: impedir reutilizacao de URL ou segredos do Staging oficial quando .env.staging.local existir
  const stagingEnvPath = path.resolve(projectRoot, ".env.staging.local");
  if (stagingEnvPath !== envFilePath && fs.existsSync(stagingEnvPath)) {
    const stagingVars = parseEnvFileStrict(stagingEnvPath);
    if (
      stagingVars.NEXT_PUBLIC_SUPABASE_URL &&
      stagingVars.NEXT_PUBLIC_SUPABASE_URL.trim().toLowerCase() === supabaseUrl.toLowerCase()
    ) {
      throw new Error(
        "BLOQUEIO CRÍTICO (Fail-Closed): Ambiente QA não pode reutilizar NEXT_PUBLIC_SUPABASE_URL do Staging oficial."
      );
    }
    if (
      stagingVars.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      stagingVars.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim() === anonKey
    ) {
      throw new Error(
        "BLOQUEIO CRÍTICO (Fail-Closed): Ambiente QA não pode reutilizar NEXT_PUBLIC_SUPABASE_ANON_KEY do Staging oficial."
      );
    }
    if (
      stagingVars.SUPABASE_SERVICE_ROLE_KEY &&
      stagingVars.SUPABASE_SERVICE_ROLE_KEY.trim() === serviceRoleKey
    ) {
      throw new Error(
        "BLOQUEIO CRÍTICO (Fail-Closed): Ambiente QA não pode reutilizar SUPABASE_SERVICE_ROLE_KEY do Staging oficial."
      );
    }
    if (
      stagingVars.PAYMENT_CREDENTIALS_ENCRYPTION_KEY &&
      stagingVars.PAYMENT_CREDENTIALS_ENCRYPTION_KEY.trim() === paymentEncryptionKey
    ) {
      throw new Error(
        "BLOQUEIO CRÍTICO (Fail-Closed): Ambiente QA não pode reutilizar PAYMENT_CREDENTIALS_ENCRYPTION_KEY do Staging oficial."
      );
    }
  }

  return {
    mode: "cloud-qa",
    envFilePath,
    projectRef: ref,
    supabaseUrl,
    supabaseHost: host,
    anonKey,
    serviceRoleKey,
    paymentEncryptionKey,
  };
}

function assertNoProtectedRefInUrlOrJwt(rawValue: string, label: string): void {
  const lower = rawValue.toLowerCase();
  if (lower.includes(".supabase.co") || lower.includes(".supabase.in")) {
    throw new Error(
      `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): ${label} aponta para infraestrutura Supabase Cloud remota (${rawValue}), estritamente proibida no modo ci-ephemeral.`
    );
  }
  for (const protectedRef of PROTECTED_NON_QA_PROJECT_REFS) {
    if (lower.includes(protectedRef)) {
      throw new Error(
        `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): ${label} referencia projeto protegido '${protectedRef}'.`
      );
    }
  }
}

export function assertEphemeralCiLocalSupabaseUrl(rawUrl: string): {
  url: string;
  host: string;
} {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    throw new Error(
      "BLOQUEIO CI EFÊMERO: NEXT_PUBLIC_SUPABASE_URL ausente."
    );
  }
  assertNoProtectedRefInUrlOrJwt(trimmed, "NEXT_PUBLIC_SUPABASE_URL");

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `BLOQUEIO CI EFÊMERO: NEXT_PUBLIC_SUPABASE_URL inválida ('${trimmed}').`
    );
  }

  if (parsed.protocol !== "http:") {
    throw new Error(
      `BLOQUEIO CI EFÊMERO: Protocolo '${parsed.protocol}' não autorizado (exige http://127.0.0.1:<port> ou http://localhost:<port>).`
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!EPHEMERAL_CI_LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): Host '${host}' não é endpoint local autorizado do runner (somente 127.0.0.1 ou localhost).`
    );
  }

  return {
    url: parsed.origin,
    host,
  };
}

export function assertEphemeralCiLocalDbUrl(rawDbUrl: string): string {
  const trimmed = (rawDbUrl || "").trim();
  if (!trimmed) {
    throw new Error("BLOQUEIO CI EFÊMERO: URL PostgreSQL local ausente.");
  }
  assertNoProtectedRefInUrlOrJwt(trimmed, "EPHEMERAL_QA_DB_URL");

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("BLOQUEIO CI EFÊMERO: URL PostgreSQL local malformada.");
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(
      `BLOQUEIO CI EFÊMERO: Protocolo DB '${parsed.protocol}' inválido para conexão PostgreSQL.`
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!EPHEMERAL_CI_LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): Host PostgreSQL '${host}' não é loopback local do runner (somente 127.0.0.1 ou localhost).`
    );
  }

  return trimmed;
}

export function loadAndValidateEphemeralCiQaEnv(options?: {
  env?: NodeJS.ProcessEnv;
}): ValidatedEphemeralCiQaEnv {
  const envVars = options?.env ?? process.env;
  const qaMode = (envVars.PAYMENT_HUB_QA_MODE || "").trim().toLowerCase();
  if (qaMode !== "ci-ephemeral") {
    throw new Error(
      `BLOQUEIO CI EFÊMERO: PAYMENT_HUB_QA_MODE deve ser 'ci-ephemeral' (recebido: '${qaMode || "vazio"}').`
    );
  }

  const isCiContext =
    (envVars.CI || "").trim().toLowerCase() === "true" ||
    (envVars.DEVESSENT_ALLOW_LOCAL_EPHEMERAL_QA || "").trim().toLowerCase() === "true";
  if (!isCiContext) {
    throw new Error(
      "BLOQUEIO CI EFÊMERO (Fail-Closed): Modo ci-ephemeral requer CI=true (runner de CI) ou DEVESSENT_ALLOW_LOCAL_EPHEMERAL_QA=true."
    );
  }

  if ((envVars.APP_BACKEND_MODE || "supabase").trim() !== "supabase") {
    throw new Error(
      "CONFLITO DE AMBIENTE CI EFÊMERO: APP_BACKEND_MODE deve ser 'supabase'."
    );
  }

  const appEnv = (envVars.NEXT_PUBLIC_APP_ENV || "").trim().toLowerCase();
  if (appEnv !== "test") {
    throw new Error(
      `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): NEXT_PUBLIC_APP_ENV deve ser 'test' (recebido: '${appEnv || "vazio"}').`
    );
  }

  const { url, host } = assertEphemeralCiLocalSupabaseUrl(
    envVars.NEXT_PUBLIC_SUPABASE_URL || ""
  );

  const anonKey = (envVars.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  const serviceRoleKey = (envVars.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (anonKey.length < 20 || serviceRoleKey.length < 20) {
    throw new Error(
      "BLOQUEIO CI EFÊMERO: Chaves Supabase locais (ANON/SERVICE_ROLE) inválidas ou ausentes."
    );
  }

  for (const [label, token] of [
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey],
    ["SUPABASE_SERVICE_ROLE_KEY", serviceRoleKey],
  ] as const) {
    const jwtRef = extractJwtProjectRef(token);
    if (jwtRef && PROTECTED_NON_QA_PROJECT_REFS.has(jwtRef)) {
      throw new Error(
        `BLOQUEIO CRÍTICO (CI Efêmero Fail-Closed): ${label} pertence ao projeto Cloud protegido '${jwtRef}'.`
      );
    }
  }

  const paymentEncryptionKey = (
    envVars.PAYMENT_CREDENTIALS_ENCRYPTION_KEY || ""
  ).trim();
  assertStrongQaEncryptionKey(paymentEncryptionKey, serviceRoleKey);

  const rawDbUrl = (envVars.EPHEMERAL_QA_DB_URL || envVars.DATABASE_URL || "").trim();
  const dbUrl = rawDbUrl ? assertEphemeralCiLocalDbUrl(rawDbUrl) : undefined;

  return {
    mode: "ci-ephemeral",
    supabaseUrl: url,
    supabaseHost: host,
    anonKey,
    serviceRoleKey,
    paymentEncryptionKey,
    dbUrl,
  };
}

export function resolveActivePaymentHubQaEnv(options?: {
  env?: NodeJS.ProcessEnv;
  projectRoot?: string;
}): ActivePaymentHubQaEnv | null {
  const envVars = options?.env ?? process.env;
  if ((envVars.PAYMENT_HUB_QA_MODE || "").trim().toLowerCase() === "ci-ephemeral") {
    return loadAndValidateEphemeralCiQaEnv({ env: envVars });
  }
  if ((envVars.PAYMENT_HUB_CLOUD_QA_TEST || "").trim().toLowerCase() === "true") {
    return {
      ...loadAndValidateMigrationQaEnv({ projectRoot: options?.projectRoot }),
      mode: "cloud-qa",
    };
  }
  return null;
}
