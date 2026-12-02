/**
 * Gerador de tipos TypeScript diretamente do PostgreSQL remoto no Supabase Cloud (sem Docker local).
 * Uso: pnpm db:types [--remote | --remote=<project-ref>]
 */
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const targetPath = path.resolve(process.cwd(), "src/types/database.types.ts");
const argRemote = process.argv.slice(2).find((arg) => arg.startsWith("--remote"));
const envRef = process.env.DEVESSENT_SUPABASE_TYPES_REF?.trim();
const remoteFlag = argRemote || (envRef ? `--remote=${envRef}` : "--remote");

console.log(`🔄 Gerando tipos TypeScript a partir do Supabase Cloud (${remoteFlag})...`);

const result = spawnSync(
  "pnpm",
  ["exec", "supabase", "gen", "types", "typescript", remoteFlag],
  {
    encoding: "utf-8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  }
);

if (result.status !== 0 || !result.stdout?.trim()) {
  console.error("❌ Erro ao gerar tipos do banco de dados remoto:", result.stderr || result.error);
  process.exit(result.status ?? 1);
}

let output = result.stdout;

const helperTypes = `
// ==============================================================================
// DevEssent Platform - Tipos de Conveniência Auxiliares
// ==============================================================================
export type Tenant = Database["public"]["Tables"]["tenants"]["Row"];
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type TenantMembership = Database["public"]["Tables"]["tenant_memberships"]["Row"];
export type TenantSettings = Database["public"]["Tables"]["tenant_settings"]["Row"];
export type PlatformAdmin = Database["public"]["Tables"]["platform_admins"]["Row"];
export type AuditLog = Database["public"]["Tables"]["audit_logs"]["Row"];
export type TenantInvitation = Database["public"]["Tables"]["tenant_invitations"]["Row"];

export type TenantStatus = Database["public"]["Enums"]["tenant_status"];
export type MembershipRole = Database["public"]["Enums"]["membership_role"];
`;

output += helperTypes;
fs.writeFileSync(targetPath, output, "utf-8");
const stat = fs.statSync(targetPath);
console.log(`✅ Tipos atualizados com sucesso em src/types/database.types.ts (${stat.size} bytes).`);
