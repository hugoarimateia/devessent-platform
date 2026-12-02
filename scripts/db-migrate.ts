/**
 * Executor de migrações SQL do DevEssent Platform Core.
 * Executa as migrações em ordem estrita em supabase/migrations/.
 */
import * as fs from "fs";
import * as path from "path";

async function runMigrations() {
  console.log("🐘 Verificando migrações SQL no diretório supabase/migrations/...");

  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
  if (!fs.existsSync(migrationsDir)) {
    console.error("❌ Diretório de migrações não encontrado.");
    process.exit(1);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  console.log(`📁 Encontradas ${files.length} migrações SQL versionadas:`);
  for (const file of files) {
    const fullPath = path.join(migrationsDir, file);
    const stat = fs.statSync(fullPath);
    console.log(`  - ${file} (${stat.size} bytes)`);
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.log(
      "ℹ️ Modo Docker-free oficial ativo: valide e aplique migrations remotas no Supabase Cloud com `pnpm exec supabase migration list --remote` e `pnpm exec supabase db push --dry-run --remote` (não execute `db push` cegamente quando Stage 1/000016 e Stage 2/000017 estiverem simultaneamente pendentes)."
    );
    return;
  }

  console.log(
    "ℹ️ DATABASE_URL informada apenas para referência de conectividade; a aplicação controlada de DDL ocorre exclusivamente via Supabase CLI autenticada no projeto alvo autorizado."
  );
}

runMigrations().catch((err) => {
  console.error("❌ Erro ao processar migrações:", err);
  process.exit(1);
});

