# Ambientes, Deploy Manual, Backup e Rollback — DevEssent Platform

> **Documento operacional oficial** baseado nos scripts reais de `package.json`, `scripts/cf-staging.ts` e `scripts/dev-staging.ts`.  
> **Política de sigilo:** Este arquivo contém **apenas nomes de variáveis** — nunca tokens, senhas ou chaves.

---

## 1. Mapa Completo de Ambientes (§15)

| Ambiente | Finalidade | URL Pública | Banco / Projeto Supabase | Worker Cloudflare | Build / Comando | Variáveis Necessárias (Nomes Apenas) | Restrições / Regras |
|---|---|---|---|---|---|---|---|
| **Desenvolvimento Local (XAMPP)** | Desenvolvimento offline isolado sem depender de nuvem | `http://localhost:3000` | MariaDB local (`127.0.0.1:3306`) via adaptador XAMPP | N/A | `pnpm dev:xampp` (lê `.env.local`) | `APP_BACKEND_MODE`, `XAMPP_*` | Nunca misturar com Cloudflare (`cf-staging.ts` bloqueia `mysql2`). |
| **Desenvolvimento / Validação Staging Local** | Desenvolvimento diário e homologação funcional E2E contra nuvem Staging | `http://localhost:3000` (ou `-p 3005`) | `dev-essent.stagging` (`auebnppzxcvtaaqqlbts`, `sa-east-1`, PG 17 Free) | N/A | `pnpm dev:staging` / `pnpm build:staging` / `pnpm start:staging` | `APP_BACKEND_MODE`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_APP_URL`, `DEVESSENT_EXPECTED_STAGING_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`, `AUTH_BRIDGE_SECRET`, `BILLING_WEBHOOK_SANDBOX_SECRET` | `dev-staging.ts` aborta se o projeto divergir de `auebnppzxcvtaaqqlbts`. |
| **Testes Automatizados** | Suítes unitárias offline e integração real PostgreSQL/RLS Staging | Local / `localhost:3005` | Mock/unitário offline; Staging `auebnppzxcvtaaqqlbts` p/ integração | N/A | `pnpm exec vitest run tests/unit/`, `tests/integration/*.test.ts` | Variáveis de Staging + cofre gitignored `local-test/staging/.credentials.staging.local.json` | Nunca apontar para produção nem desativar RLS/asserções. |
| **Cloudflare Workers Staging** | Ambiente online oficial de homologação contínua e PWA instalável | `https://devessent-platform-staging.devessent.workers.dev` | `auebnppzxcvtaaqqlbts.supabase.co` | `devessent-platform-staging` (Conta CF `bf89f7f990af2c019abf8e7604db760d`) | `pnpm cf:build:staging` + `pnpm cf:deploy:staging` | Públicas via `--var`: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_APP_ENV`, `APP_BACKEND_MODE`. Segredos via Cloudflare Secrets: `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_BRIDGE_SECRET`, `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`, `BILLING_WEBHOOK_SANDBOX_SECRET` | Fail-closed: bloqueia conta Cloudflare EJC (`0d0228f378b5e4f3f63c67b4210bf3ea`), `app.devessent.com.br`, `localhost` e `mysql2`. |
| **Sandbox Financeiro (Preview MP)** | Homologação isolada das APIs Mercado Pago Assinaturas Sandbox | `https://mp-sandbox-devessent-platform-staging.devessent.workers.dev` | `auebnppzxcvtaaqqlbts.supabase.co` | Alias não ativo no `devessent-platform-staging` | `pnpm cf:mp-sandbox-preview:staging` | Mesmas de Staging + `BILLING_PROVIDER_MODE`, `BILLING_MP_ENVIRONMENT`, `BILLING_MP_ACCESS_TOKEN`, `BILLING_MP_COLLECTOR_ID`, `BILLING_MP_WEBHOOK_AUTH_MODE`, `BILLING_MP_WEBHOOK_SECRET`, `BILLING_MP_APPLICATION_ID` | Exige `tag: ["test_user"]` e `site_id: "MLB"` validados em `GET /users/me` antes do upload. |
| **Produção Futura** | Operação comercial oficial *(Ainda não criada)* | Definida na Fase 8 | Projeto Supabase dedicado futuro (Plano pago + backups/PITR) | Worker dedicado futuro | A definir na Fase 6/8 | Segredos exclusivos de Produção | **Estritamente separado de Staging.** |

---

## 2. Estado Atual do Deployment Cloudflare Workers Staging (§17)

Consultado via `wrangler deployments list` e `wrangler versions list` (conta `bf89f7f990af2c019abf8e7604db760d`):
- **Worker:** `devessent-platform-staging`
- **URL ativa:** `https://devessent-platform-staging.devessent.workers.dev`
- **Versão Ativa (100% do tráfego):** Version ID `0b118f44-ce50-40d2-b8b2-28d1219b0dcb` (publicada em `2026-11-27T16:55:05.565Z` a partir do commit `e734b5d` — contém Favicon oficial, Manifesto PWA, Service Worker `2026-11-26-v1`, Final Visual Polish e Hotfix Monetário).
- **Versões Anteriores para Rollback:**
  - Imediata anterior: `60f004a3-c4e0-4c01-987c-4b0568793db8` (`2026-11-27T02:31:32.566Z`)
  - Baseline visual anterior: `a3e1de1d-40f2-4382-a59c-0c4d74f58089` (`2026-11-26T00:06:16.859Z`, associada à `3b32263`)
- **Limitação de rastreabilidade:** Deployments antigos exibem `Message: -` porque o script atual chama `wrangler deploy` sem `--message` contendo o commit SHA (registrado em `TECHNICAL_DEBT.md` como **TD-05**).

---

## 3. Procedimento Oficial de Deploy Manual em Staging (PowerShell) (§16)

Este procedimento **interrompe imediatamente** caso qualquer validação ou build falhe (`if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`). Os scripts em `package.json` verificam:
- `check:project`: conformidade arquitetural e isolamento de sandbox.
- `typecheck`: `tsc --noEmit`.
- `cf:build:staging` (`scripts/cf-staging.ts build`): gera `dist/server/` e `dist/client/` (inclui `public/sw.js`, `/manifest.webmanifest` e todos os assets oficiais em `public/images/brand/*` e `public/icons/*`), gera `dist/server/wrangler.json` com compatibilidade Workers, remove `.dev.vars` local e verifica tamanho `< 64 MiB` + zero `mysql2`.
- `cf:deploy:staging`: valida conta `bf89f7f990af2c019abf8e7604db760d` e Worker `devessent-platform-staging` e publica preservando secrets do Cloudflare.

### Passo a passo completo (12 etapas)

```powershell
# 1. Conferir branch ativa
git branch --show-current

# 2. Conferir commit atual e working tree limpa (sem segredos ou alterações acidentais)
git log -1 --oneline
git status --short

# 3. Conferir conta Cloudflare autenticada (deve constar Account ID bf89f7f990af2c019abf8e7604db760d)
pnpm exec wrangler whoami
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. Registrar deployment ativo anterior para referência de rollback
$env:CLOUDFLARE_ACCOUNT_ID="bf89f7f990af2c019abf8e7604db760d"
pnpm exec wrangler deployments list --name devessent-platform-staging | Select-Object -Last 15

# 5. Executar bateria obrigatória (aborta em qualquer falha)
pnpm check:project; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm exec eslint src/; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm exec vitest run tests/unit/; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 6. Gerar bundle Cloudflare Staging apontando explicitamente para a URL oficial
$env:NEXT_PUBLIC_APP_URL="https://devessent-platform-staging.devessent.workers.dev"
pnpm cf:build:staging; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 7. [OPCIONAL — SOMENTE se segredos em .env.staging.local mudaram]
# pnpm cf:secrets:staging

# 8. Publicar exclusivamente em Staging
pnpm cf:deploy:staging; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 9. Conferir nova versão registrada no Cloudflare
pnpm exec wrangler deployments list --name devessent-platform-staging | Select-Object -Last 10

# 10. Smoke test pós-deploy
$base = "https://devessent-platform-staging.devessent.workers.dev"
Invoke-WebRequest -Uri "$base/api/health" -UseBasicParsing
Invoke-WebRequest -Uri "$base/login" -UseBasicParsing | Select-Object StatusCode

# 11. Validação PWA pós-deploy
Invoke-WebRequest -Uri "$base/manifest.webmanifest" -UseBasicParsing | Select-Object StatusCode, Headers
Invoke-WebRequest -Uri "$base/sw.js" -UseBasicParsing | Select-Object StatusCode

# 12. Recuperação imediata se houver anomalia após publicação:
# Consultar o Version ID anterior obtido no Passo 4 e executar:
# pnpm exec wrangler rollback --name devessent-platform-staging --version-id <VERSION_ID_ANTERIOR>
```

---

## 4. Estratégia de Backup do Supabase (Docker-Free & Preparo de Produção) (§18)

O projeto Staging `auebnppzxcvtaaqqlbts` roda atualmente em **Plano Free** (`docs/DEVESSENT_STAGING_SETUP.md`). Em verificação direta via CLI (`pnpm exec supabase backups list --project-ref auebnppzxcvtaaqqlbts`), confirmou-se: `walg_enabled: true`, `pitr_enabled: false`, `backups: []`. Portanto, no plano Free **não há snapshots físicos baixáveis ou PITR sob demanda**.

| Camada | Estratégia Atual (Docker-Free) | Retenção / Recuperação | Observações / Proibições |
|---|---|---|---|
| **Código-fonte** | Git local + repositório GitHub (`hugoarimateia/devessent-platform`) + tags anotadas | Histórico completo de commits e tags | Auditoria de segredos obrigatória antes de qualquer push. |
| **Estrutura SQL (Schema, RLS, RPCs, Índices)** | Versionada em `supabase/migrations/20260301000001` até `000017` | Recriável integralmente em qualquer projeto PostgreSQL 17 limpo no Supabase Cloud (`devessent-platform-migration-qa`) | Nunca editar migrations já aplicadas; sempre gerar nova migration em mudanças futuras. |
| **Dados do Banco (Staging)** | **Obrigatório antes de qualquer DDL em Staging:** dump lógico recuperável via `pg_dump` 17.x nativo no Windows (sem Docker, pois `supabase db dump` da CLI v3 exige Docker) salvo fora do Git em armazenamento protegido. *(Atenção: `pnpm staging:seed` apenas recria massa demonstrativa e **não** substitui backup dos registros existentes.)* | Staging sem garantia de backups físicos/PITR no plano Free (`pitr_enabled: false`, `backups: []`) | **Proibido** commitar `.dump` ou `.sql.bak` no Git ou armazenar em diretórios públicos. Para Produção (Fase 6), contratar plano Pro com backups diários e PITR. |
| **Objetos de Storage (`retail-media`)** | Bucket `retail-media` no Supabase Staging | Replicação/exportação programada a definir antes da Fase 7 (Piloto) | Exportação de mídia de clientes reais exige armazenamento restrito e políticas de retenção LGPD. |
| **Configurações Externas (Cloudflare, MP)** | Documentadas por nomes de bindings em `scripts/cf-staging.ts` e `docs/` | Reconfiguráveis via `pnpm cf:deploy:staging` | Redirect URLs do Supabase Auth e URLs de webhook MP devem ser documentadas em inventário privado da equipe. |
| **Inventário de Segredos** | Cofre local ignorado pelo Git (`.env.staging.local`, `local-test/staging/.credentials.staging.local.json`) + Cloudflare Secrets | Cópia de segurança offline cifrada fora do repositório sob guarda do proprietário | Nunca registrar valores de tokens, `SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` ou senhas em Markdown/Git. |

### Procedimento Oficial de Ferramentas Nativas PostgreSQL 17 no Windows (Sem Docker)
O servidor PostgreSQL do Supabase Cloud Staging executa **PostgreSQL `17.11.0.019`**. Os binários cliente portáteis oficiais da EnterpriseDB (**PostgreSQL `17.12` Windows x64**) ficam instalados de forma não invasiva em **`D:\DevEssent-Tools\postgresql-17\bin\`** (zero serviço local instalado, zero pgAdmin, zero alteração do PATH global do Windows):
- `& "D:\DevEssent-Tools\postgresql-17\bin\pg_dump.exe" --version`
- `& "D:\DevEssent-Tools\postgresql-17\bin\pg_restore.exe" --version`
- `& "D:\DevEssent-Tools\postgresql-17\bin\psql.exe" --version`

### Procedimento Seguro de Backup Lógico Oficial do Staging (Pré-Gate 2)
> [!IMPORTANT]
> **Um dump apenas do schema `public` NÃO é um backup completo.** `public.profiles.id` referencia `auth.users(id)`, políticas de mídia dependem de `storage.buckets`/`storage.objects` (cujos binários não são exportados por `pg_dump`), e as credenciais financeiras em `retail_payment_connections` exigem `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` do cofre offline para descriptografia.

1. **Conectividade & TLS:** utilizar a string de conexão **Session Pooler (IPv4)** quando a estação estiver em rede IPv4 ou **Direct Connection**, sempre com **`?sslmode=require`**.
2. **Autenticação sem expor senhas:** **nunca** passar senhas visíveis em argumentos CLI nem gravar `.pgpass` ou dumps dentro do repositório. Definir `$env:PGPASSFILE` temporário em memória/pasta privada com ACL restrito ou `$env:PGPASSWORD` apenas na sessão PowerShell privada fora de logs, limpando-o em seguida (`Remove-Item Env:PGPASSWORD`).
3. **Exportação lógica coordenada (fora do Git, ex.: `%USERPROFILE%\DevEssent-Backups\` com ACL restrito):**
   ```powershell
   $pgBin = "D:\DevEssent-Tools\postgresql-17\bin"
   $backupDir = Join-Path $env:USERPROFILE "DevEssent-Backups\staging-pre0016-$(Get-Date -Format yyyyMMdd-HHmm)"
   New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

   # 1. Schema + dados do domínio public (inclui migrations/estruturas/dados comerciais)
   & "$pgBin\pg_dump.exe" --host=$env:PGHOST --port=$env:PGPORT --username=$env:PGUSER --dbname=postgres --format=custom --no-owner --no-privileges --schema=public --file "$backupDir\public-full.dump"
   # 2. Auth dependente (preserva UUIDs referenciados por public.profiles e tenant_memberships)
   & "$pgBin\pg_dump.exe" --host=$env:PGHOST --port=$env:PGPORT --username=$env:PGUSER --dbname=postgres --format=custom --data-only --no-owner --no-privileges --schema=auth --table="auth.users" --table="auth.identities" --file "$backupDir\auth-users-identities.dump"
   # 3. Metadados Storage & histórico de migrations
   & "$pgBin\pg_dump.exe" --host=$env:PGHOST --port=$env:PGPORT --username=$env:PGUSER --dbname=postgres --format=custom --data-only --no-owner --no-privileges --schema=storage --table="storage.buckets" --table="storage.objects" --file "$backupDir\storage-meta.dump"
   & "$pgBin\pg_dump.exe" --host=$env:PGHOST --port=$env:PGPORT --username=$env:PGUSER --dbname=postgres --format=custom --schema=supabase_migrations --file "$backupDir\supabase-migrations.dump"
   ```
4. **Matriz de Recuperabilidade — O que É vs O que NÃO É coberto pelo `pg_dump`:**
   - **Recuperável via `pg_dump`:** schema completo `public`, tabelas, índices, FKs compostas, triggers, RLS/`FORCE RLS`, políticas, RPCs `SECURITY DEFINER`, dados comerciais, registros financeiros cifrados (dependendo da chave em cofre offline), `auth.users`/`auth.identities` (UUIDs/hashes de login quando exportados junto) e metadados `storage.buckets`/`storage.objects`.
   - **Exige cópia separada / configuração manual externa (NÃO coberto pelo `pg_dump`):** binários reais dos buckets `retail-media` e `billing-receipts` no Supabase Storage API; roles/configs gerenciadas do painel Supabase Cloud (Auth Redirect URLs, SMTP, CORS); segredos Cloudflare Workers (`PAYMENT_CREDENTIALS_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_BRIDGE_SECRET`); e URLs de webhook externas no Mercado Pago.
   - **Proibição:** nunca restaurar sobre o Staging oficial diretamente sem plano aprovado e nunca enviar dumps ao GitHub.

### Ordem Oficial de Rollout em Gates (Payment Hub Phase 02.2 / 02.2.1)
1. **Gate 0 (Pré-requisito de Homologação Real — Ephemeral CI QA):** workflow [`.github/workflows/payment-hub-migration-qa.yml`](../../.github/workflows/payment-hub-migration-qa.yml) executando com sucesso Stage 0 (`000001`–`000015`) -> Stage 1 (`000016`) -> `e734b5d` HTTP+Serviços -> App Nova `v1`/`MULTICONNECTION=false` -> Stage 2 (`000017`) -> Drill real de backup/restauração `pg_dump`/`pg_restore`. *(Alternativa futura: projeto Cloud QA dedicado caso haja slot gratuito disponível.)*
2. **Gate 1 (Preparação Staging):** confirmar Git, executar backup lógico recuperável (`pg_dump` 17.x fora do Git), confirmar `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` no Worker e registrar Version ID anterior (`0b118f44-ce50-40d2-b8b2-28d1219b0dcb`).
3. **Gate 2 (Stage 1 Expand `000016` somente):** aplicar **apenas** `20260301000016_retail_payment_hub_core.sql` via `--workdir` isolado (nunca `supabase db push` cego com `000017` junto!) e comprovar saúde do Worker publicado `e734b5d`.
4. **Gate 3 (Worker Phase 02.2 Staging):** publicar Worker com `PAYMENT_VAULT_WRITE_FORMAT="v1"` e `PAYMENT_HUB_MULTICONNECTION_ENABLED="false"` (`wrangler.jsonc`), preservando rollback seguro para `e734b5d`.
5. **Gate 4 (Homologação Intermediária):** validar Auth, Retail, Billing SaaS, conexões existentes, histórico, PWA e criptografia antes de habilitar escritas irreversíveis (`v2`).
6. **Gate 5 (Stage 2 Contract `000017` sob demanda):** aplicar `000017` somente após confirmação explícita de webhook escopado sem ambiguidades e nova autorização do proprietário. *(Nota de recuperação pós-`000017`: após existirem múltiplas conexões ou conexões arquivadas por estabelecimento, não se deve excluir pagamentos ou conexões históricas para recriar `UNIQUE(tenant_id)`/`UNIQUE(store_id)`; eventual contenção usa `PAYMENT_HUB_MULTICONNECTION_ENABLED=false` em modo forward-only ou restauração em projeto limpo a partir do backup pré-Gate 2.)*

---

## 5. Runbook de Recuperação e Rollback por Cenário (§19)

> [!IMPORTANT]
> **Rollback de código no Cloudflare Workers NÃO reverte alterações de banco de dados (schema ou dados).** Nunca execute rollback de versão de Worker sem validar compatibilidade com o schema atual do Supabase.

### Cenário A — Deploy com Defeito em Staging
1. Identificar a versão anterior estável (`pnpm exec wrangler deployments list --name devessent-platform-staging`, ex.: `60f004a3-c4e0-4c01-987c-4b0568793db8`).
2. Executar rollback controlado no Worker:
   `pnpm exec wrangler rollback --name devessent-platform-staging --version-id <VERSION_ID_ANTERIOR>`
3. Validar `/api/health`, `/login` (autenticação SSR), módulos principais (`/dashboard`, `/dashboard/retail/produtos`, `/loja/...`) e compatibilidade com `/sw.js`.

### Cenário B — Perda do Código Local
1. Clonar repositório privado: `git clone https://github.com/hugoarimateia/devessent-platform.git`.
2. Posicionar na branch/tag estável (`git checkout chore/v1-technical-consolidation` ou `v1.0.0-rc.1`).
3. Instalar dependências com lockfile exato: `pnpm install --frozen-lockfile`.
4. Restaurar `.env.staging.local` e `.credentials.staging.local.json` a partir do cofre seguro offline do proprietário.
5. Rodar `pnpm check:project`, `pnpm typecheck`, `pnpm exec vitest run tests/unit/` e `pnpm cf:build:staging`.

### Cenário C — Falha no Banco de Dados
1. Congelar mutações administrativas e preservar logs/erros do Supabase Dashboard antes de qualquer ação corretiva.
2. Identificar se houve erro de aplicação, bloqueio de RLS ou inconsistência de dados.
3. Planejar recuperação em **ambiente isolado/temporário primeiro** — **nunca** restaurar dumps diretamente sobre ambiente existente sem autorização explícita e validação de integridade.

### Cenário D — Service Worker Defeituoso
1. Identificar versão ativa em `public/sw.js` (`SW_VERSION`).
2. Avaliar se o problema vem de cache de asset específico. Como o SW é estritamente online-first e nunca armazena rotas privadas (`/dashboard`, `/admin`, `/loja/*`, `/login`), sessões não ficam presas em cache de HTML.
3. Para corrigir em clientes instalados sem causar loops de recarregamento: publicar novo build incrementando `SW_VERSION` em `public/sw.js` e mantendo ativação controlada pelo usuário (`DEVESSENT_SW_SKIP_WAITING`), ou (em emergência severa) substituir o worker publicado por um worker neutro de limpeza de cache público apenas para `CACHE_PREFIX = "devessent-pwa-public-"`, preservando cookies de autenticação Supabase.

### Cenário E — Credencial Comprometida
1. Identificar exatamente o segredo exposto (ex.: `SUPABASE_SERVICE_ROLE_KEY`, `BILLING_MP_ACCESS_TOKEN`, `BILLING_WEBHOOK_SANDBOX_SECRET`, `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`, `AUTH_BRIDGE_SECRET`).
2. Mapear todos os consumidores (`.env.staging.local`, Cloudflare Secrets, webhooks externos, criptografia em repouso). *Atenção:* rotacionar `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` exige re-criptografar credenciais salvas em `retail_payment_connections`.
3. Atualizar consumidores com a nova chave (`pnpm cf:secrets:staging` após atualizar `.env.staging.local`), validar saúde e fluxos, e só então revogar a credencial antiga no painel de origem.

---

## 6. Fluxo Padrão de Desenvolvimento para Próximas Fases (§25)

1. Partir sempre da baseline consolidada (`chore/v1-technical-consolidation` / tag `v1.0.0-rc.1` ou `main` após merge aprovado).
2. Criar branch isolada (`feat/<escopo>` ou `fix/<escopo>`).
3. Definir escopo fechado e preservar ativos/UI/segurança consolidados.
4. Implementar alterações + testes unitários/integração correspondentes.
5. Executar `check:project`, `typecheck`, `eslint src/`, `vitest` e `build:staging` / `cf:build:staging`.
6. Revisar `git diff` completo confirmando zero segredos ou alterações fora do escopo.
7. Validar visual e funcionalmente no servidor local.
8. Consolidar commit seguindo Conventional Commits (`feat(payments): ...`, `fix(retail): ...`, `docs(...): ...`, `test(...): ...`, `chore(release): ...`). *(Não reescrever histórico anterior.)*
9. Solicitar aprovação explícita do proprietário.
10. Publicar em Staging somente quando autorizado.
11. Executar smoke test e validação PWA pós-deploy.
12. Realizar push para o GitHub privado após validação.
13. Registrar release/tag correspondente.
