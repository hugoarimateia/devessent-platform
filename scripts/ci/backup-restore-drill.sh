#!/usr/bin/env bash
set -Eeuo pipefail

# Drill real de backup logico (pg_dump) e restauracao independente (pg_restore + psql)
# Exclusivo do runner efemero de CI (fail-closed contra qualquer host nao-loopback).

DRILL_PHASE="init"
on_drill_error() {
  local exit_code=$?
  local line_no=$1
  echo "::error title=BackupRestoreDrillFailed::phase=${DRILL_PHASE} line=${line_no} exit=${exit_code}"
}
trap 'on_drill_error $LINENO' ERR

DB_URL="${EPHEMERAL_QA_DB_URL:-}"
if [ -z "$DB_URL" ]; then
  echo "::error::EPHEMERAL_QA_DB_URL nao definido."
  exit 1
fi

# Valida host estritamente loopback via Node URL parser (fail-closed)
DRILL_PHASE="validate-loopback"
eval "$(node -e '
const u = new URL(process.env.EPHEMERAL_QA_DB_URL);
const host = u.hostname.toLowerCase();
if (!["127.0.0.1", "localhost"].includes(host)) {
  console.error("BLOQUEIO CRITICO: backup-restore-drill so aceita PostgreSQL local do runner:", host);
  process.exit(1);
}
const q = (s) => JSON.stringify(String(s));
console.log("export PGHOST=" + q(u.hostname));
console.log("export PGPORT=" + q(u.port || "54322"));
console.log("export PGUSER=" + q(decodeURIComponent(u.username || "postgres")));
console.log("export PGPASSWORD=" + q(decodeURIComponent(u.password || "postgres")));
console.log("export SRC_DB=" + q((u.pathname || "/postgres").replace(/^\//, "") || "postgres"));
')"
export PGSSLMODE=disable

EVIDENCE_DIR="${CI_EVIDENCE_DIR:-/tmp/ci-qa-evidence}"
DUMP_DIR="/tmp/devessent-drill-dumps"
RESTORE_DB="devessent_restore_drill"
mkdir -p "$EVIDENCE_DIR" "$DUMP_DIR"

cleanup() {
  PGDATABASE=postgres psql -X -v ON_ERROR_STOP=0 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${RESTORE_DB}' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
  PGDATABASE=postgres psql -X -v ON_ERROR_STOP=0 -c "DROP DATABASE IF EXISTS ${RESTORE_DB};" >/dev/null 2>&1 || true
  rm -rf "$DUMP_DIR"
}
trap cleanup EXIT

PG_DUMP_VER="$(pg_dump --version)"
PG_RESTORE_VER="$(pg_restore --version)"
PSQL_VER="$(psql --version)"
echo "Ferramentas nativas: $PG_DUMP_VER | $PG_RESTORE_VER | $PSQL_VER"

METRICS_SQL="
SELECT json_build_object(
  'authUsersCount', (SELECT count(*)::int FROM auth.users),
  'tenantsCount', (SELECT count(*)::int FROM public.tenants),
  'profilesCount', (SELECT count(*)::int FROM public.profiles),
  'retailOrdersCount', (SELECT count(*)::int FROM public.retail_orders),
  'retailPaymentsCount', (SELECT count(*)::int FROM public.retail_payments),
  'retailPaymentsSumCents', COALESCE((SELECT sum(amount_cents)::bigint FROM public.retail_payments), 0),
  'connectionsCount', (SELECT count(*)::int FROM public.retail_payment_connections),
  'connectionsWithPublicIdCount', (SELECT count(*)::int FROM public.retail_payment_connections WHERE public_id ~ '^conn_[a-z0-9]{16,40}$'),
  'oauthStatesCount', (SELECT count(*)::int FROM public.retail_payment_oauth_states),
  'routingCount', (SELECT count(*)::int FROM public.retail_payment_routing_configs),
  'publicTriggersCount', (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal),
  'publicConstraintsCount', (SELECT count(*)::int FROM pg_constraint con JOIN pg_namespace n ON n.oid=con.connamespace WHERE n.nspname='public'),
  'forceRlsPublicCount', (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity),
  'publicPoliciesCount', (SELECT count(*)::int FROM pg_policies WHERE schemaname='public'),
  'publicFunctionsCount', (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
);
"

DRILL_PHASE="capture-source-metrics"
SRC_METRICS="$(PGDATABASE="$SRC_DB" psql -X -A -t -v ON_ERROR_STOP=1 -c "$METRICS_SQL")"
echo "Origem ($SRC_DB) metricas capturadas."

# 1. Dumps logicos (schemas dependentes auth/storage/extensions + dados em ordem topologica + public completo)
DRILL_PHASE="pg-dump"
PGDATABASE="$SRC_DB" pg_dump --format=custom --schema-only --schema=auth --schema=storage --schema=extensions -f "$DUMP_DIR/support-schemas.dump"
PGDATABASE="$SRC_DB" pg_dump --format=custom --data-only --schema=auth --table="auth.users" -f "$DUMP_DIR/auth-users.dump"
PGDATABASE="$SRC_DB" pg_dump --format=custom --data-only --schema=auth --table="auth.identities" -f "$DUMP_DIR/auth-identities.dump"
PGDATABASE="$SRC_DB" pg_dump --format=custom --data-only --schema=storage --table="storage.buckets" -f "$DUMP_DIR/storage-buckets.dump"
PGDATABASE="$SRC_DB" pg_dump --format=custom --schema=public -f "$DUMP_DIR/public-full.dump"

# 2. Cria banco destino independente limpo
DRILL_PHASE="create-restore-db"
PGDATABASE=postgres psql -X -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${RESTORE_DB};"
PGDATABASE=postgres psql -X -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${RESTORE_DB};"

# 3. Prepara schemas auxiliares e extensoes (pgcrypto) antes da restauracao
DRILL_PHASE="prepare-extensions-and-support-schemas"
PGDATABASE="$RESTORE_DB" psql -X -v ON_ERROR_STOP=1 -c "
  CREATE SCHEMA IF NOT EXISTS extensions;
  CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
"
# Restaura suporte (auth/storage/extensions DDL); alguns objetos internos gerenciados podem existir previamente
PGDATABASE="$RESTORE_DB" pg_restore --dbname="$RESTORE_DB" --no-owner --no-privileges "$DUMP_DIR/support-schemas.dump" 2>"$DUMP_DIR/support-restore.stderr" || true

# Garante que schemas/tabelas essenciais auth e public funcionem mesmo se algum objeto interno de storage exigir privilegio de extensao Supabase
AUTH_USERS_OK="$(PGDATABASE="$RESTORE_DB" psql -X -A -t -c "SELECT to_regclass('auth.users') IS NOT NULL;")"
if [ "$AUTH_USERS_OK" != "t" ]; then
  SUP_ERR="$(tail -n 5 "$DUMP_DIR/support-restore.stderr" | tr '\r\n' ' ' | sed -E 's/[[:space:]]+/ /g' || true)"
  echo "::error title=SupportAuthSchemaFailed::Falha ao restaurar auth.users em ${RESTORE_DB}: ${SUP_ERR}"
  cat "$DUMP_DIR/support-restore.stderr" || true
  exit 1
fi

# Restaura auth.users antes de auth.identities sem --disable-triggers (postgres Supabase nao e superuser para SYSTEM triggers)
DRILL_PHASE="restore-auth-data"
for AUTH_PART in auth-users.dump auth-identities.dump; do
  if ! PGDATABASE="$RESTORE_DB" pg_restore --dbname="$RESTORE_DB" --data-only --no-owner --no-privileges "$DUMP_DIR/$AUTH_PART" 2>"$DUMP_DIR/auth-restore.stderr"; then
    AUTH_ERR="$(tail -n 8 "$DUMP_DIR/auth-restore.stderr" | tr '\r\n' ' ' | sed -E 's/eyJ[A-Za-z0-9._-]+/[REDACTED]/g; s/postgres(ql)?:\/\/[^[:space:]]+/[REDACTED_URI]/g; s/[[:space:]]+/ /g' || true)"
    echo "::error title=AuthDataRestoreFailed::[${AUTH_PART}] ${AUTH_ERR:-Falha em pg_restore auth}"
    cat "$DUMP_DIR/auth-restore.stderr" || true
    exit 1
  fi
done
PGDATABASE="$RESTORE_DB" pg_restore --dbname="$RESTORE_DB" --data-only --no-owner --no-privileges "$DUMP_DIR/storage-buckets.dump" 2>/dev/null || true

# 4. Restaura schema + dados + triggers + RLS + constraints + RPCs do schema public
DRILL_PHASE="restore-public-schema"
PGDATABASE="$RESTORE_DB" psql -X -v ON_ERROR_STOP=1 -c "DROP SCHEMA IF EXISTS public;"
if ! PGDATABASE="$RESTORE_DB" pg_restore --dbname="$RESTORE_DB" --no-owner --no-privileges -v "$DUMP_DIR/public-full.dump" 2>"$DUMP_DIR/public-restore.log"; then
  tail -n 50 "$DUMP_DIR/public-restore.log" || true
  RESTORE_ERR_HEAD="$( (grep -i 'error' "$DUMP_DIR/public-restore.log" || tail -n 5 "$DUMP_DIR/public-restore.log") | head -n 4 | tr '\r\n' ' ' | sed -E 's/eyJ[A-Za-z0-9._-]+/[REDACTED]/g; s/postgres(ql)?:\/\/[^[:space:]]+/[REDACTED_URI]/g; s/[[:space:]]+/ /g')"
  echo "::error title=PublicRestoreFailed::${RESTORE_ERR_HEAD:-Falha em pg_restore do schema public}"
  exit 1
fi

DRILL_PHASE="capture-restored-metrics"
DST_METRICS="$(PGDATABASE="$RESTORE_DB" psql -X -A -t -v ON_ERROR_STOP=1 -c "$METRICS_SQL")"

# 5. Valida igualdade exata de metricas + integridade criptografica do registro restaurado
DRILL_PHASE="query-restored-cipher"
RESTORED_CIPHER_JSON="$(PGDATABASE="$RESTORE_DB" psql -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT json_build_object(
    'id', id,
    'tenantId', tenant_id,
    'storeId', store_id,
    'provider', provider,
    'environment', environment,
    'cipher', access_token_encrypted
  )
  FROM public.retail_payment_connections
  WHERE access_token_encrypted IS NOT NULL
  ORDER BY created_at ASC
  LIMIT 1;
")"

DRILL_PHASE="verify-parity-and-decrypt"
SRC_METRICS="$SRC_METRICS" DST_METRICS="$DST_METRICS" RESTORED_CIPHER_JSON="$RESTORED_CIPHER_JSON" \
PG_DUMP_VER="$PG_DUMP_VER" PG_RESTORE_VER="$PG_RESTORE_VER" PSQL_VER="$PSQL_VER" \
pnpm exec tsx -e '
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decryptConnectionSecret } from "./src/modules/retail/payments";

try {
  const src = JSON.parse(process.env.SRC_METRICS!);
  const dst = JSON.parse(process.env.DST_METRICS!);
  for (const key of Object.keys(src)) {
    assert.equal(dst[key], src[key], `Divergencia apos restauracao em ${key}: src=${src[key]} dst=${dst[key]}`);
  }
  const rec = JSON.parse(process.env.RESTORED_CIPHER_JSON!);
  const dec = decryptConnectionSecret(rec.cipher, {
    tenantId: rec.tenantId,
    storeId: rec.storeId,
    connectionId: rec.id,
    provider: rec.provider,
    environment: rec.environment,
    field: "access_token",
  });
  assert(dec.plainText.startsWith("TEST-DEVESSENT-"), "Segredo sintetico restaurado decifrado com sucesso");

  const evidenceDir = process.env.CI_EVIDENCE_DIR || "/tmp/ci-qa-evidence";
  fs.writeFileSync(
    path.join(evidenceDir, "backup-restore-drill.json"),
    JSON.stringify({
      executedAt: new Date().toISOString(),
      tools: {
        pgDump: process.env.PG_DUMP_VER,
        pgRestore: process.env.PG_RESTORE_VER,
        psql: process.env.PSQL_VER,
      },
      sourceMetrics: src,
      restoredMetrics: dst,
      exactParityVerified: true,
      encryptedCredentialRestoredAndDecrypted: true,
      restoredCipherFormatVersion: dec.formatVersion,
    }, null, 2),
    "utf-8"
  );
  console.log("Backup & Restore drill 100% validado com paridade exata e integridade criptografica.");
} catch (err) {
  const msg = (err instanceof Error ? err.message : String(err))
    .replace(/TEST-DEVESSENT-[A-Za-z0-9_-]+/g, "[REDACTED_TOKEN]")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 500);
  console.log(`::error title=RestoreDrillVerificationFailed::${msg}`);
  throw err;
}
'
