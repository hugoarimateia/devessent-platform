import { afterEach, describe, expect, it } from "vitest";
import {
  buildCanonicalSecretAad,
  decryptConnectionSecret,
  decryptPaymentSecret,
  encryptConnectionSecret,
  encryptConnectionSecretForStorage,
  encryptPaymentSecret,
  migrateLegacySecretToV2,
  resolvePaymentKeyring,
  resolvePaymentVaultWriteFormat,
  rotateConnectionSecret,
  type PaymentSecretContext,
} from "@/modules/retail/payments";

describe("Phase 02.2 — Hardening do Credential Vault (Keyring v2, AAD Completo & Migração Legada)", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const baseCtx: PaymentSecretContext = {
    tenantId: "10000000-0000-4000-8000-000000000001",
    storeId: "30000000-0000-4000-8000-000000000003",
    connectionId: "50000000-0000-4000-8000-000000000005",
    provider: "mercado_pago",
    environment: "sandbox",
    field: "access_token",
  };

  it("criptografa e descriptografa no envelope v2 com AAD canonico completo", () => {
    const rawSecret = "TEST-DEVESSENT-V2-TOKEN-ABC-9988";
    const enc = encryptConnectionSecret(rawSecret, baseCtx);

    expect(enc.keyVersion).toBe(2);
    expect(enc.keyId).toBe("k1");
    expect(enc.ciphertext.startsWith("v2:k1:")).toBe(true);
    expect(enc.ciphertext).not.toContain(rawSecret);
    expect(buildCanonicalSecretAad(baseCtx)).toBe(
      `v2|tenant=${baseCtx.tenantId}|store=${baseCtx.storeId}|connection=${baseCtx.connectionId}|provider=mercado_pago|env=sandbox|field=access_token`
    );

    const dec = decryptConnectionSecret(enc.ciphertext, baseCtx);
    expect(dec.plainText).toBe(rawSecret);
    expect(dec.formatVersion).toBe(2);
    expect(dec.keyId).toBe("k1");
    expect(dec.requiresMigration).toBe(false);
  });

  it("falha fechado quando PAYMENT_CREDENTIALS_ENCRYPTION_KEY esta ausente, mesmo com SUPABASE_SERVICE_ROLE_KEY presente", () => {
    delete process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY;
    delete process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON;
    delete process.env.PAYMENT_CREDENTIALS_ACTIVE_KEY_ID;
    process.env.SUPABASE_SERVICE_ROLE_KEY =
      "sb_service_role_key_must_never_be_used_as_payment_master_key_123456";

    expect(() => resolvePaymentKeyring()).toThrow(/Fail-Closed/i);
    expect(() => encryptConnectionSecret("secret-abc-123456", baseCtx)).toThrow(
      /Fail-Closed/i
    );
    expect(() =>
      encryptPaymentSecret("secret-abc-123456", baseCtx.tenantId)
    ).toThrow(/Fail-Closed/i);
  });

  it("rejeita chave curta (<32 chars) e bloqueia reutilizacao da SUPABASE_SERVICE_ROLE_KEY", () => {
    delete process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON;
    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = "chave-curta-invalida";
    expect(() => resolvePaymentKeyring()).toThrow(/Fail-Closed/i);

    const sharedSecret =
      "same_secret_material_32plus_chars_forbidden_cross_domain";
    process.env.SUPABASE_SERVICE_ROLE_KEY = sharedSecret;
    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = sharedSecret;
    expect(() => resolvePaymentKeyring()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/i);
  });

  it("rejeita chaves repetitivas, placeholders ou com baixa entropia e aceita chave hex forte de 64 chars", () => {
    delete process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON;

    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = "a".repeat(64);
    expect(() => resolvePaymentKeyring()).toThrow(/entropia|Fail-Closed/i);

    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = "0123".repeat(16);
    expect(() => resolvePaymentKeyring()).toThrow(/entropia|Fail-Closed/i);

    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY =
      "changeme_devessent_placeholder_key_material_0123456789abcdef";
    expect(() => resolvePaymentKeyring()).toThrow(/placeholder|fraco/i);

    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    expect(() => resolvePaymentKeyring()).not.toThrow();
  });

  it("respeita modo transicional PAYMENT_VAULT_WRITE_FORMAT (v1 compativel com rollback vs v2)", () => {
    process.env.PAYMENT_VAULT_WRITE_FORMAT = "v1";
    expect(resolvePaymentVaultWriteFormat()).toBe("v1");
    const v1Stored = encryptConnectionSecretForStorage("TEST-ROLLBACK-V1-001", baseCtx);
    expect(v1Stored.keyVersion).toBe(1);
    expect(v1Stored.ciphertext.startsWith("v1:")).toBe(true);
    expect(decryptPaymentSecret(v1Stored.ciphertext, baseCtx.tenantId)).toBe(
      "TEST-ROLLBACK-V1-001"
    );

    process.env.PAYMENT_VAULT_WRITE_FORMAT = "v2";
    expect(resolvePaymentVaultWriteFormat()).toBe("v2");
    const v2Stored = encryptConnectionSecretForStorage("TEST-FORWARD-V2-001", baseCtx);
    expect(v2Stored.keyVersion).toBe(2);
    expect(v2Stored.ciphertext.startsWith("v2:k1:")).toBe(true);
    expect(decryptConnectionSecret(v2Stored.ciphertext, baseCtx).plainText).toBe(
      "TEST-FORWARD-V2-001"
    );

    process.env.PAYMENT_VAULT_WRITE_FORMAT = "v99";
    expect(() => resolvePaymentVaultWriteFormat()).toThrow(
      /INVALID_PAYMENT_VAULT_WRITE_FORMAT/i
    );
  });

  it("rejeita versao desconhecida, keyId desconhecido, ciphertext adulterado e tag adulterada", () => {
    const enc = encryptConnectionSecret("TEST-DEVESSENT-TAMPER-CHECK", baseCtx);
    const parts = enc.ciphertext.split(":");

    // Versao desconhecida
    expect(() =>
      decryptConnectionSecret(`v3:${parts.slice(1).join(":")}`, baseCtx)
    ).toThrow(/desconhecido|invalido|inválido/i);

    // keyId desconhecido
    expect(() =>
      decryptConnectionSecret(
        `v2:k99:${parts[2]}:${parts[3]}:${parts[4]}`,
        baseCtx
      )
    ).toThrow(/nao esta autorizada|não está autorizada/i);

    // Ciphertext adulterado
    const flippedCt =
      (parts[4][0] === "A" ? "B" : "A") + parts[4].slice(1);
    expect(() =>
      decryptConnectionSecret(
        `v2:${parts[1]}:${parts[2]}:${parts[3]}:${flippedCt}`,
        baseCtx
      )
    ).toThrow(/Falha na verificação criptográfica/i);

    // Tag adulterada
    const flippedTag =
      (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1);
    expect(() =>
      decryptConnectionSecret(
        `v2:${parts[1]}:${parts[2]}:${flippedTag}:${parts[4]}`,
        baseCtx
      )
    ).toThrow(/Falha na verificação criptográfica/i);

    // IV / nonce adulterado
    const flippedIv =
      (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
    expect(() =>
      decryptConnectionSecret(
        `v2:${parts[1]}:${flippedIv}:${parts[3]}:${parts[4]}`,
        baseCtx
      )
    ).toThrow(/Falha na verificação criptográfica/i);
  });

  it("impede reutilizacao de ciphertext se QUALQUER componente do AAD divergir (tenant, store, connection, provider, env, field)", () => {
    const enc = encryptConnectionSecret("TEST-DEVESSENT-AAD-ISOLATION", baseCtx);

    const mutations: Array<[string, Partial<PaymentSecretContext>]> = [
      ["tenantId diferente", { tenantId: "20000000-0000-4000-8000-000000000002" }],
      ["storeId diferente", { storeId: "30000000-0000-4000-8000-000000000099" }],
      ["connectionId diferente no mesmo tenant", { connectionId: "50000000-0000-4000-8000-000000000099" }],
      ["provider diferente", { provider: "xampp_sandbox" }],
      ["environment diferente", { environment: "production" }],
      ["field diferente (access_token -> webhook_secret)", { field: "webhook_secret" }],
    ];

    for (const [, override] of mutations) {
      expect(() =>
        decryptConnectionSecret(enc.ciphertext, { ...baseCtx, ...override })
      ).toThrow(/Falha na verificação criptográfica/i);
    }
  });

  it("executa migracao controlada v1 -> v2 preservando sigilo e suporte a chave legada explicita", () => {
    const secretVal = "TEST-DEVESSENT-LEGACY-V1-SECRET-777";
    const legacyV1 = encryptPaymentSecret(secretVal, baseCtx.tenantId);
    expect(legacyV1.startsWith("v1:")).toBe(true);

    // Leitura em runtime do v1 ainda funciona com sinalizacao requiresMigration=true
    const runtimeLegacyRead = decryptConnectionSecret(legacyV1, baseCtx);
    expect(runtimeLegacyRead.plainText).toBe(secretVal);
    expect(runtimeLegacyRead.formatVersion).toBe(1);
    expect(runtimeLegacyRead.requiresMigration).toBe(true);

    // Migracao controlada para v2 com AAD completo
    const migration = migrateLegacySecretToV2({
      cipherPayload: legacyV1,
      context: baseCtx,
    });
    expect(migration.sourceVersion).toBe(1);
    expect(migration.targetVersion).toBe(2);
    expect(migration.migratedCiphertext.startsWith("v2:k1:")).toBe(true);
    expect(JSON.stringify(migration)).not.toContain(secretVal);

    const afterMigration = decryptConnectionSecret(
      migration.migratedCiphertext,
      baseCtx
    );
    expect(afterMigration.plainText).toBe(secretVal);
    expect(afterMigration.formatVersion).toBe(2);
    expect(afterMigration.requiresMigration).toBe(false);

    // Tambem garante que decryptPaymentSecret continua funcionando com v1 usando PAYMENT_CREDENTIALS_ENCRYPTION_KEY
    expect(decryptPaymentSecret(legacyV1, baseCtx.tenantId)).toBe(secretVal);

    // Migracao controlada usando explicitLegacyMasterSecret distinto da chave atual
    const oldMasterSecret =
      "legacy_pre_rotation_secret_material_distinct_from_active_k1_999";
    const prevActiveKey = process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY;
    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = oldMasterSecret;
    const preRotationV1 = encryptPaymentSecret(
      "TEST-DISTINCT-LEGACY-MASTER-KEY-001",
      baseCtx.tenantId
    );
    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY = prevActiveKey;

    // Decifragem direta sem explicitLegacyMasterSecret deve falhar fechado
    expect(() => decryptConnectionSecret(preRotationV1, baseCtx)).toThrow(
      /Falha na verificação criptográfica/i
    );

    const explicitMigration = migrateLegacySecretToV2({
      cipherPayload: preRotationV1,
      context: baseCtx,
      explicitLegacyMasterSecret: oldMasterSecret,
    });
    expect(explicitMigration.usedExplicitLegacyKey).toBe(true);
    expect(explicitMigration.targetVersion).toBe(2);
    expect(explicitMigration.migratedCiphertext.startsWith("v2:k1:")).toBe(true);

    const recoveredNew = decryptConnectionSecret(
      explicitMigration.migratedCiphertext,
      baseCtx
    );
    expect(recoveredNew.plainText).toBe("TEST-DISTINCT-LEGACY-MASTER-KEY-001");
    expect(recoveredNew.formatVersion).toBe(2);
  });

  it("suporta keyring versionado e rotacao k1 -> k2 sem downtime", () => {
    const k1Secret = "vault_k1_master_material_at_least_32_characters_001";
    const k2Secret = "vault_k2_master_material_at_least_32_characters_002";

    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON = JSON.stringify({
      k1: k1Secret,
      k2: k2Secret,
    });
    process.env.PAYMENT_CREDENTIALS_ACTIVE_KEY_ID = "k1";

    const v2WithK1 = encryptConnectionSecret("TEST-ROTATE-TOKEN-1234", baseCtx);
    expect(v2WithK1.ciphertext.startsWith("v2:k1:")).toBe(true);

    // Promove k2 para chave ativa mantendo k1 no keyring
    process.env.PAYMENT_CREDENTIALS_ACTIVE_KEY_ID = "k2";

    // Registro k1 continua legivel e sinaliza requiresMigration=true
    const readOld = decryptConnectionSecret(v2WithK1.ciphertext, baseCtx);
    expect(readOld.plainText).toBe("TEST-ROTATE-TOKEN-1234");
    expect(readOld.keyId).toBe("k1");
    expect(readOld.requiresMigration).toBe(true);

    // Rotacao re-criptografa para k2 com novo IV e auth tag
    const rotated = rotateConnectionSecret({
      cipherPayload: v2WithK1.ciphertext,
      context: baseCtx,
    });
    expect(rotated.previousKeyId).toBe("k1");
    expect(rotated.targetKeyId).toBe("k2");
    expect(rotated.rotatedCiphertext.startsWith("v2:k2:")).toBe(true);

    const readNew = decryptConnectionSecret(rotated.rotatedCiphertext, baseCtx);
    expect(readNew.plainText).toBe("TEST-ROTATE-TOKEN-1234");
    expect(readNew.keyId).toBe("k2");
    expect(readNew.requiresMigration).toBe(false);
  });
});
