import * as fs from "fs";
import * as path from "path";

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

const targetEnvFile = process.env.DEVESSENT_ENV_FILE || ".env.local";
loadEnvFile(path.resolve(process.cwd(), targetEnvFile));

// Exclusivo da suíte de testes Vitest: garante chave dedicada isolada caso o .env local não defina
// (nunca usado fora do Vitest nem como fallback do código de produção em payment-crypto.ts).
if (
  process.env.VITEST === "true" &&
  !process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY &&
  !process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON
) {
  process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY =
    "vitest_isolated_payment_vault_key_material_0123456789abcdef";
}
