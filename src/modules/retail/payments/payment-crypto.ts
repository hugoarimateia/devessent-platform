import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";
import { ForbiddenError, ValidationError } from "@/core/errors/app-error";

export type PaymentSecretField =
  | "access_token"
  | "refresh_token"
  | "webhook_secret"
  | "oauth_pkce_verifier";

export function hashOAuthTokenSha256(raw: string): string {
  assertServerOnly();
  return createHash("sha256").update(raw, "utf-8").digest("hex");
}

export interface PaymentSecretContext {
  tenantId: string;
  storeId: string;
  connectionId: string;
  provider: string;
  environment: string;
  field: PaymentSecretField;
}

export interface PaymentKeyring {
  activeKeyId: string;
  keys: ReadonlyMap<string, string>;
}

export interface EncryptedConnectionSecretResult {
  ciphertext: string;
  keyVersion: 2;
  keyId: string;
}

export interface DecryptedConnectionSecretResult {
  plainText: string;
  formatVersion: 1 | 2;
  keyId: string;
  requiresMigration: boolean;
}

export type PaymentVaultWriteFormat = "v1" | "v2";

export interface StoredConnectionSecretResult {
  ciphertext: string;
  keyVersion: 1 | 2;
  keyId: string;
}

const MIN_ENCRYPTION_KEY_LENGTH = 32;
const MIN_DISTINCT_KEY_CHARS = 10;
const MIN_KEY_SHANNON_ENTROPY_PER_CHAR = 2.8;
const MIN_KEY_TOTAL_ENTROPY_BITS = 110;
const KEY_ID_REGEX = /^[a-z0-9_-]{2,32}$/;
const CONTEXT_VALUE_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;
const WEAK_KEY_PLACEHOLDER_PATTERNS = [
  "changeme",
  "placeholder",
  "default-secret",
  "your-secret",
  "devessent-default",
  "example-key",
  "password",
  "12345678",
] as const;

function computeShannonEntropyPerChar(material: string): number {
  const counts = new Map<string, number>();
  for (const ch of material) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / material.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "VIOLAÇÃO DE SEGURANÇA: Operações criptográficas de credenciais financeiras são exclusivas do servidor."
    );
  }
}

function validateKeyMaterial(keyId: string, material: string): string {
  const trimmedKeyId = keyId.trim();
  const trimmedMaterial = material.trim();

  if (!KEY_ID_REGEX.test(trimmedKeyId)) {
    throw new Error(
      `VIOLAÇÃO DE CONFIGURAÇÃO DE SEGURANÇA: Identificador de chave inválido ('${trimmedKeyId}').`
    );
  }

  if (!trimmedMaterial || trimmedMaterial.length < MIN_ENCRYPTION_KEY_LENGTH) {
    throw new Error(
      `VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): Chave criptográfica '${trimmedKeyId}' ausente ou menor que ${MIN_ENCRYPTION_KEY_LENGTH} caracteres.`
    );
  }

  const lower = trimmedMaterial.toLowerCase();
  for (const weakPattern of WEAK_KEY_PLACEHOLDER_PATTERNS) {
    if (lower.includes(weakPattern)) {
      throw new Error(
        `VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): Chave criptográfica '${trimmedKeyId}' contém padrão fraco ou placeholder não permitido.`
      );
    }
  }

  const distinctChars = new Set(trimmedMaterial).size;
  const entropyPerChar = computeShannonEntropyPerChar(trimmedMaterial);
  const totalEntropyBits = entropyPerChar * trimmedMaterial.length;
  if (
    distinctChars < MIN_DISTINCT_KEY_CHARS ||
    entropyPerChar < MIN_KEY_SHANNON_ENTROPY_PER_CHAR ||
    totalEntropyBits < MIN_KEY_TOTAL_ENTROPY_BITS
  ) {
    throw new Error(
      `VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): Material criptográfico da chave '${trimmedKeyId}' possui baixa entropia e não atende aos requisitos mínimos de segurança.`
    );
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceRoleKey && trimmedMaterial === serviceRoleKey) {
    throw new Error(
      "VIOLAÇÃO CRÍTICA DE SEGURANÇA: SUPABASE_SERVICE_ROLE_KEY não pode ser reutilizada como chave do cofre financeiro."
    );
  }

  return trimmedMaterial;
}

/**
 * Resolve o keyring dedicado do cofre financeiro em modo estritamente Fail-Closed (§14 e §16).
 * Não faz fallback para SUPABASE_SERVICE_ROLE_KEY, XAMPP_SESSION_SECRET ou chaves hardcoded.
 */
export function resolvePaymentKeyring(): PaymentKeyring {
  assertServerOnly();

  const keys = new Map<string, string>();
  const rawJsonKeyring = process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON?.trim();
  const primarySingleKey = process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY?.trim();

  if (rawJsonKeyring) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJsonKeyring);
    } catch {
      throw new Error(
        "VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON malformado."
      );
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(
        "VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON deve ser um mapa chave->segredo."
      );
    }

    const entries = Object.entries(parsed as Record<string, unknown>);
    if (entries.length === 0 || entries.length > 10) {
      throw new Error(
        "VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): Quantidade inválida de chaves no keyring financeiro."
      );
    }

    for (const [keyId, val] of entries) {
      if (typeof val !== "string") {
        throw new Error(
          `VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): Valor não textual na chave '${keyId}'.`
        );
      }
      keys.set(keyId.trim(), validateKeyMaterial(keyId, val));
    }
  }

  if (primarySingleKey) {
    const validatedPrimary = validateKeyMaterial("k1", primarySingleKey);
    if (!keys.has("k1")) {
      keys.set("k1", validatedPrimary);
    }
  }

  if (keys.size === 0) {
    throw new Error(
      "VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): PAYMENT_CREDENTIALS_ENCRYPTION_KEY (ou PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON) é obrigatória para operar o cofre financeiro."
    );
  }

  const requestedActiveKeyId = process.env.PAYMENT_CREDENTIALS_ACTIVE_KEY_ID?.trim();
  let activeKeyId: string;

  if (requestedActiveKeyId) {
    if (!keys.has(requestedActiveKeyId)) {
      throw new Error(
        `VIOLAÇÃO CRÍTICA DE SEGURANÇA (Fail-Closed): PAYMENT_CREDENTIALS_ACTIVE_KEY_ID '${requestedActiveKeyId}' não encontrado no keyring.`
      );
    }
    activeKeyId = requestedActiveKeyId;
  } else if (keys.has("k1")) {
    activeKeyId = "k1";
  } else {
    activeKeyId = keys.keys().next().value as string;
  }

  return { activeKeyId, keys };
}

function sanitizeContextSegment(label: string, rawValue: string): string {
  const trimmed = (rawValue || "").trim().toLowerCase();
  if (!trimmed || !CONTEXT_VALUE_REGEX.test(trimmed)) {
    throw new ValidationError(
      `Segmento de contexto criptográfico '${label}' ausente ou contém caracteres inválidos.`
    );
  }
  return trimmed;
}

/**
 * Serialização canônica e inequívoca do contexto AAD para envelope v2 (§16).
 */
export function buildCanonicalSecretAad(context: PaymentSecretContext): string {
  const tenant = sanitizeContextSegment("tenantId", context.tenantId);
  const store = sanitizeContextSegment("storeId", context.storeId);
  const connection = sanitizeContextSegment("connectionId", context.connectionId);
  const provider = sanitizeContextSegment("provider", context.provider);
  const env = sanitizeContextSegment("environment", context.environment);
  const field = sanitizeContextSegment("field", context.field);

  return `v2|tenant=${tenant}|store=${store}|connection=${connection}|provider=${provider}|env=${env}|field=${field}`;
}

function deriveV1EncryptionKey(masterSecret: string, scopeId: string): Buffer {
  return createHmac("sha256", masterSecret)
    .update(`devessent:payment_vault:v1:${scopeId.toLowerCase()}`)
    .digest();
}

function deriveV2EncryptionKey(
  masterSecret: string,
  keyId: string,
  tenantId: string
): Buffer {
  return createHmac("sha256", masterSecret)
    .update(`devessent:payment_vault:v2:${keyId}:${tenantId.toLowerCase()}`)
    .digest();
}

function getRequiredV1MasterSecret(keyring: PaymentKeyring): string {
  const secret =
    keyring.keys.get("k1") ??
    keyring.keys.get(keyring.activeKeyId);
  if (!secret) {
    throw new ForbiddenError(
      "Chave mestra indisponível para operação do envelope v1."
    );
  }
  return secret;
}

/**
 * Criptografa um segredo de conexão financeira no formato versionado `v2` (§16):
 * `v2:<keyId>:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>`
 * vinculado por AAD completo (tenant, store, connection, provider, environment, field).
 */
export function encryptConnectionSecret(
  plainText: string,
  context: PaymentSecretContext,
  options?: { keyId?: string }
): EncryptedConnectionSecretResult {
  assertServerOnly();
  const trimmed = plainText?.trim();
  if (!trimmed) {
    throw new ValidationError("Segredo financeiro vazio não pode ser criptografado.");
  }

  const keyring = resolvePaymentKeyring();
  const targetKeyId = options?.keyId?.trim() || keyring.activeKeyId;
  const masterSecret = keyring.keys.get(targetKeyId);
  if (!masterSecret) {
    throw new ForbiddenError(
      `Versão de chave criptográfica desconhecida no keyring: '${targetKeyId}'.`
    );
  }

  const canonicalAad = buildCanonicalSecretAad(context);
  const key = deriveV2EncryptionKey(masterSecret, targetKeyId, context.tenantId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(canonicalAad, "utf-8"));

  const encrypted = Buffer.concat([cipher.update(trimmed, "utf-8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: `v2:${targetKeyId}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`,
    keyVersion: 2,
    keyId: targetKeyId,
  };
}

/**
 * Resolve o formato de escrita transicional do cofre criptografico (§10):
 * - Em runtime nao-teste, assume 'v1' por padrao ate que o Worker antigo e734b5d
 *   nao seja mais candidato a rollback (ou 'v2' quando explicitamente configurado).
 * - Em suites Vitest/test, assume 'v2' por padrao salvo override explicito.
 * Falha fechado para qualquer valor desconhecido.
 */
export function resolvePaymentVaultWriteFormat(): PaymentVaultWriteFormat {
  const configured = process.env.PAYMENT_VAULT_WRITE_FORMAT?.trim().toLowerCase();
  if (!configured) {
    const isTestRuntime =
      process.env.VITEST === "true" || process.env.NODE_ENV === "test";
    return isTestRuntime ? "v2" : "v1";
  }

  if (configured === "v1" || configured === "v2") {
    return configured;
  }

  throw new Error(
    `INVALID_PAYMENT_VAULT_WRITE_FORMAT: Valor '${configured}' invalido. Utilize 'v1' ou 'v2'.`
  );
}

/**
 * Criptografa segredo para persistencia respeitando o formato transicional configurado (§10).
 * Ambas as variantes utilizam estritamente PAYMENT_CREDENTIALS_ENCRYPTION_KEY (sem fallback).
 */
export function encryptConnectionSecretForStorage(
  plainText: string,
  context: PaymentSecretContext,
  options?: { keyId?: string; format?: PaymentVaultWriteFormat }
): StoredConnectionSecretResult {
  assertServerOnly();
  const format = options?.format ?? resolvePaymentVaultWriteFormat();
  if (format === "v1") {
    const ciphertext = encryptPaymentSecret(plainText, context.tenantId);
    return {
      ciphertext,
      keyVersion: 1,
      keyId: "k1",
    };
  }

  return encryptConnectionSecret(plainText, context, { keyId: options?.keyId });
}

/**
 * Descriptografa segredo financeiro aceitando envelope `v2` (AAD completo + keyring)
 * ou `v1` legado (somente via chave dedicada do keyring, nunca Service Role fallback).
 */
export function decryptConnectionSecret(
  cipherPayload: string,
  context: PaymentSecretContext
): DecryptedConnectionSecretResult {
  assertServerOnly();
  const raw = (cipherPayload || "").trim();
  const parts = raw.split(":");

  if (parts[0] === "v2") {
    if (parts.length !== 5 || !parts[1] || !parts[2] || !parts[3] || !parts[4]) {
      throw new ForbiddenError("Formato inválido de credencial criptografada v2.");
    }

    const keyring = resolvePaymentKeyring();
    const keyId = parts[1];
    const masterSecret = keyring.keys.get(keyId);
    if (!masterSecret) {
      throw new ForbiddenError(
        `Versão de chave '${keyId}' não está autorizada ou configurada no keyring.`
      );
    }

    try {
      const iv = Buffer.from(parts[2], "base64url");
      const authTag = Buffer.from(parts[3], "base64url");
      const ciphertext = Buffer.from(parts[4], "base64url");

      if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
        throw new Error("INVALID_ENVELOPE_LENGTH");
      }

      const key = deriveV2EncryptionKey(masterSecret, keyId, context.tenantId);
      const canonicalAad = buildCanonicalSecretAad(context);
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(Buffer.from(canonicalAad, "utf-8"));
      decipher.setAuthTag(authTag);

      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString("utf-8");

      return {
        plainText: decrypted,
        formatVersion: 2,
        keyId,
        requiresMigration: keyId !== keyring.activeKeyId,
      };
    } catch {
      throw new ForbiddenError(
        "Falha na verificação criptográfica da credencial financeira (v2/AAD)."
      );
    }
  }

  if (parts[0] === "v1") {
    const keyring = resolvePaymentKeyring();
    const masterSecret = getRequiredV1MasterSecret(keyring);
    const plainText = decryptV1WithExplicitSecret(raw, context.tenantId, masterSecret);
    return {
      plainText,
      formatVersion: 1,
      keyId: "v1-legacy",
      requiresMigration: true,
    };
  }

  throw new ForbiddenError("Versão ou formato de credencial criptografada desconhecido.");
}

function decryptV1WithExplicitSecret(
  cipherPayload: string,
  tenantId: string,
  masterSecret: string
): string {
  const parts = (cipherPayload || "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1" || !parts[1] || !parts[2] || !parts[3]) {
    throw new ForbiddenError("Formato inválido de credencial criptografada v1.");
  }

  try {
    const key = deriveV1EncryptionKey(masterSecret, tenantId);
    const iv = Buffer.from(parts[1], "base64url");
    const authTag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");

    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      throw new Error("INVALID_V1_LENGTH");
    }

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`tenant:${tenantId.toLowerCase()}`, "utf-8"));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf-8");
  } catch {
    throw new ForbiddenError(
      "Falha na verificação criptográfica da credencial financeira do estabelecimento."
    );
  }
}

export interface MigrateLegacySecretResult {
  migratedCiphertext: string;
  sourceVersion: 1;
  targetVersion: 2;
  targetKeyId: string;
  usedExplicitLegacyKey: boolean;
}

/**
 * Procedimento controlado de migração de credencial legada `v1` para `v2` (§15).
 * Nunca retorna o segredo em texto puro e nunca lê SUPABASE_SERVICE_ROLE_KEY automaticamente.
 */
export function migrateLegacySecretToV2(params: {
  cipherPayload: string;
  context: PaymentSecretContext;
  explicitLegacyMasterSecret?: string;
  targetKeyId?: string;
}): MigrateLegacySecretResult {
  assertServerOnly();
  const raw = (params.cipherPayload || "").trim();
  if (!raw.startsWith("v1:")) {
    throw new ValidationError(
      "A migração controlada aceita exclusivamente payloads em formato legado 'v1:'."
    );
  }

  const keyring = resolvePaymentKeyring();
  const explicitSecret = params.explicitLegacyMasterSecret?.trim();
  const decryptionMaster = explicitSecret || getRequiredV1MasterSecret(keyring);

  if (explicitSecret && explicitSecret.length < MIN_ENCRYPTION_KEY_LENGTH) {
    throw new ValidationError("Chave legada explícita inválida para migração controlada.");
  }

  const recoveredPlainText = decryptV1WithExplicitSecret(
    raw,
    params.context.tenantId,
    decryptionMaster
  );

  const reencrypted = encryptConnectionSecret(recoveredPlainText, params.context, {
    keyId: params.targetKeyId,
  });

  // Verificação de round-trip antes de devolver o novo envelope cifrado
  const verification = decryptConnectionSecret(reencrypted.ciphertext, params.context);
  if (verification.plainText !== recoveredPlainText) {
    throw new Error(
      "FALHA CRÍTICA DE MIGRAÇÃO: Verificação pós-recriptografia divergiu do original."
    );
  }

  return {
    migratedCiphertext: reencrypted.ciphertext,
    sourceVersion: 1,
    targetVersion: 2,
    targetKeyId: reencrypted.keyId,
    usedExplicitLegacyKey: Boolean(explicitSecret),
  };
}

export interface RotateConnectionSecretResult {
  rotatedCiphertext: string;
  previousKeyId: string;
  targetKeyId: string;
  keyVersion: 2;
}

/**
 * Rotaciona o segredo cifrado de uma versão de chave do keyring para outra versão autorizada (§16).
 */
export function rotateConnectionSecret(params: {
  cipherPayload: string;
  context: PaymentSecretContext;
  targetKeyId?: string;
}): RotateConnectionSecretResult {
  assertServerOnly();
  const keyring = resolvePaymentKeyring();
  const targetKeyId = params.targetKeyId?.trim() || keyring.activeKeyId;
  if (!keyring.keys.has(targetKeyId)) {
    throw new ForbiddenError(
      `Chave de destino '${targetKeyId}' não configurada no keyring.`
    );
  }

  const current = decryptConnectionSecret(params.cipherPayload, params.context);
  const next = encryptConnectionSecret(current.plainText, params.context, {
    keyId: targetKeyId,
  });

  const verified = decryptConnectionSecret(next.ciphertext, params.context);
  if (verified.plainText !== current.plainText) {
    throw new Error("FALHA CRÍTICA DE ROTAÇÃO: Verificação de round-trip falhou.");
  }

  return {
    rotatedCiphertext: next.ciphertext,
    previousKeyId: current.keyId,
    targetKeyId: next.keyId,
    keyVersion: 2,
  };
}

/**
 * Compatibilidade controlada para fluxo legado v1 (somente durante Stage 1 Expand-and-Contract).
 * Opera estritamente com PAYMENT_CREDENTIALS_ENCRYPTION_KEY (sem fallback de Service Role).
 */
export function encryptPaymentSecret(plainText: string, tenantId: string): string {
  assertServerOnly();
  const trimmed = plainText?.trim();
  if (!trimmed) {
    throw new ValidationError("Segredo financeiro vazio não pode ser criptografado.");
  }

  const keyring = resolvePaymentKeyring();
  const masterSecret = getRequiredV1MasterSecret(keyring);
  const key = deriveV1EncryptionKey(masterSecret, tenantId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`tenant:${tenantId.toLowerCase()}`, "utf-8"));

  const encrypted = Buffer.concat([cipher.update(trimmed, "utf-8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Descriptografa um segredo legado `v1:` verificando integridade e vínculo com o tenantId.
 * Requer estritamente `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` (sem fallback de Service Role).
 */
export function decryptPaymentSecret(cipherPayload: string, tenantId: string): string {
  assertServerOnly();
  const keyring = resolvePaymentKeyring();
  const masterSecret = getRequiredV1MasterSecret(keyring);
  return decryptV1WithExplicitSecret(cipherPayload, tenantId, masterSecret);
}

export interface PkceChallengePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
}

/**
 * Gera par PKCE RFC 7636 (S256) para fluxos OAuth por vendedor (§4).
 */
export function generatePkceChallenge(): PkceChallengePair {
  assertServerOnly();
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
  };
}

export function verifyPkceChallenge(codeVerifier: string, expectedChallenge: string): boolean {
  if (!codeVerifier || !expectedChallenge) return false;
  const computed = createHash("sha256").update(codeVerifier).digest("base64url");
  const a = Buffer.from(computed, "utf-8");
  const b = Buffer.from(expectedChallenge, "utf-8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface OAuthStateClaims {
  tenantId: string;
  storeId: string;
  actorUserId: string;
  provider: "mercado_pago";
  codeChallenge: string;
  nonce: string;
  exp: number;
}

/**
 * Cria token `state` OAuth assinado com HMAC-SHA256 usando o keyring dedicado do cofre.
 */
export function createSignedOAuthState(params: {
  tenantId: string;
  storeId: string;
  actorUserId: string;
  provider: "mercado_pago";
  codeChallenge: string;
  ttlSeconds?: number;
}): string {
  assertServerOnly();
  const keyring = resolvePaymentKeyring();
  const masterSecret = getRequiredV1MasterSecret(keyring);

  const claims: OAuthStateClaims = {
    tenantId: params.tenantId,
    storeId: params.storeId,
    actorUserId: params.actorUserId,
    provider: params.provider,
    codeChallenge: params.codeChallenge,
    nonce: randomBytes(16).toString("hex"),
    exp: Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 600),
  };

  const encoded = Buffer.from(JSON.stringify(claims), "utf-8").toString("base64url");
  const key = deriveV1EncryptionKey(masterSecret, "oauth-global-state");
  const sig = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function decodeAndVerifyOAuthStateSignature(rawState: string): OAuthStateClaims {
  assertServerOnly();
  const parts = (rawState || "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ForbiddenError("Parâmetro OAuth 'state' inválido ou ausente.");
  }

  const keyring = resolvePaymentKeyring();
  const masterSecret = getRequiredV1MasterSecret(keyring);
  const key = deriveV1EncryptionKey(masterSecret, "oauth-global-state");
  const expectedSig = createHmac("sha256", key).update(parts[0]).digest("base64url");
  const a = Buffer.from(parts[1], "utf-8");
  const b = Buffer.from(expectedSig, "utf-8");

  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new ForbiddenError("Assinatura do parâmetro OAuth 'state' inválida.");
  }

  let claims: OAuthStateClaims;
  try {
    claims = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8")) as OAuthStateClaims;
  } catch {
    throw new ForbiddenError("Estrutura do parâmetro OAuth 'state' corrompida.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp < nowSec) {
    throw new ForbiddenError("Sessão de autorização OAuth expirada.");
  }

  return claims;
}

export function verifySignedOAuthState(params: {
  rawState: string;
  expectedTenantId: string;
  expectedActorUserId: string;
  codeVerifier: string;
}): OAuthStateClaims {
  const claims = decodeAndVerifyOAuthStateSignature(params.rawState);

  if (claims.tenantId !== params.expectedTenantId) {
    throw new ForbiddenError(
      "VIOLAÇÃO MULTIEMPRESA: Tentativa de vincular conta OAuth a um estabelecimento diferente do solicitante."
    );
  }

  if (claims.actorUserId !== params.expectedActorUserId) {
    throw new ForbiddenError(
      "Identidade do usuário autorizador diverge da sessão que iniciou o fluxo OAuth."
    );
  }

  if (!verifyPkceChallenge(params.codeVerifier, claims.codeChallenge)) {
    throw new ForbiddenError("Validação PKCE (code_verifier) falhou para esta sessão OAuth.");
  }

  return claims;
}
