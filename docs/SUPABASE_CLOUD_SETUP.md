# DevEssent Platform — Guia de Preparação para Supabase Cloud

Este documento define o procedimento oficial para provisionar e operar a **DevEssent Platform** no **Supabase Cloud**, preservando integralmente o schema PostgreSQL, RLS, RBAC, Auth, Storage, Auditoria, Rate Limiting e módulo DevEssent Retail.

> **Regra Inegociável ([ADR 004](./decisions/004-docker-free-architecture.md)):** O **Supabase Cloud** (PostgreSQL 17, Auth, RLS, PostgREST e Storage) é a única infraestrutura oficial e definitiva da plataforma em arquitetura **100% Docker-free**. O modo XAMPP/MariaDB (`pnpm dev:xampp`) é opcional para testes locais cotidianos sem nuvem e **nunca** deve ser habilitado em Staging ou Produção.

---

## 1. Separação de Ambientes Cloud

| Ambiente | Finalidade | Dados Permitidos | `AUTHORIZED_SANDBOX_PROJECT_ID` |
|---|---|---|---|
| **Ephemeral Supabase CI QA (`.github/workflows/payment-hub-migration-qa.yml`)** | Runner Linux gratuito GitHub Actions com PostgreSQL `17` efêmero (`supabase start`), executando `000001`–`000017`, `e734b5d`, RLS com JWTs e backup/restore `pg_dump` 17 sem consumir cota Cloud | Exclusivamente chaves e fixtures sintéticas efêmeras; guard `ci-ephemeral` bloqueia qualquer `.supabase.co` ou projeto protegido | Modo explícito `PAYMENT_HUB_QA_MODE=ci-ephemeral` (`http://127.0.0.1:<port>`) |
| **Supabase Cloud QA Dedicado *(opcional futuro)*** | Caso exista cota gratuita legítima futura (`devessent-platform-migration-qa` via `.env.migration-qa.local`, guardado por `scripts/lib/migration-qa-env.ts`) | Exclusivamente fixtures sintéticas descartáveis; proibido copiar credenciais/usuários do Staging | Isolado por `.env.migration-qa.local` (`NEXT_PUBLIC_APP_ENV=test`) |
| **Supabase Cloud Staging (`auebnppzxcvtaaqqlbts`)** | Validação de migrations homologadas, Auth (SMTP real), Storage, RLS e QA antes de release | Dados de QA / homologação controlada | Opcional (somente se autorizado explicitamente) |
| **Supabase Cloud Production** | Operação comercial real com empresas e usuários reais | Exclusivamente dados reais de clientes | **NUNCA definir / Proibido executar seeds Sandbox** |

> **Nota sobre cota gratuita Supabase & Ephemeral CI QA:** o limite de **2 projetos ativos gratuitos** é contabilizado por conta de usuário administrador somando todas as organizações (`hugoarimateia`: `auebnppzxcvtaaqqlbts` + `guppedddwnuvluhiaaas` = `2/2`). Por isso, adotamos **Ephemeral Supabase CI QA via GitHub Actions** conforme [ADR 004](./decisions/004-docker-free-architecture.md) (custo R$ 0,00, sem pausar projetos e sem Docker no Windows).

---

## 2. Variáveis de Ambiente Obrigatórias (Cloud)

Configure as variáveis abaixo no provedor de hospedagem (ou `.env.local` temporário apenas para CLI autorizado, nunca versionado):

```dotenv
APP_BACKEND_MODE=supabase
NODE_ENV=production
NEXT_PUBLIC_APP_ENV=production
NEXT_PUBLIC_APP_URL=https://app.suaempresa.com.br

NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable-or-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key-server-only>
```

**Regras de Segurança:**
- `SUPABASE_SERVICE_ROLE_KEY` é estritamente `server-only` (nunca prefixar com `NEXT_PUBLIC_`, nunca expor no navegador ou em logs).
- `APP_BACKEND_MODE` deve permanecer `supabase` (em `NODE_ENV=production`, qualquer tentativa de usar `xampp-test` falha fechado imediatamente).

---

## 3. Inventário e Ordem das Migrations Oficiais

Todas as migrations em `supabase/migrations/` foram auditadas quanto à ordem cronológica, idempotência e dependências (`000001` até `000015` aplicadas atualmente no Staging `auebnppzxcvtaaqqlbts`; `000016` e `000017` em padrão Expand-and-Contract aguardando projeto Cloud QA e autorização por gates):

1. `20260301000001` a `20260301000013` — Core multitenant, RLS, hardening, auditoria, rate limits, catálogo Retail, vitrines, carrinho e pedidos transacionais.
2. `20260301000014_retail_payments_and_financial_governance.sql` — Pagamentos Retail Sandbox, conexões, tentativas, eventos e proteção de estoque.
3. `20260301000015_saas_billing_and_contracts.sql` — Planos, assinaturas SaaS e contratos 50/50.
4. `20260301000016_retail_payment_hub_core.sql` *(Stage 1 Expand — pendente)* — Capacidades, roteamento, FKs compostas `ON DELETE RESTRICT`, triggers de imutabilidade histórica e compatibilidade total com `e734b5d`.
5. `20260301000017_retail_payment_hub_enable_multiconnection.sql` *(Stage 2 Contract — pendente)* — Remoção da restrição única por loja e habilitação de múltiplas conexões ativas por slot `(store_id, provider, environment)`.

---

## 4. Procedimento Seguro de Implantação no Cloud (CLI v3.1.0 Sem Docker)

**Nunca** execute `supabase db reset --remote` nem execute `supabase db push --remote` cegamente quando Stage 1 (`000016`) e Stage 2 (`000017`) estiverem simultaneamente pendentes. Siga a sequência:

1. **Conferir projeto vinculado e estado atual das migrations (Somente Leitura):**
   ```powershell
   pnpm exec supabase migration list --remote
   ```
2. **Pré-visualizar alterações sem aplicar (Dry-Run):**
   ```powershell
   pnpm exec supabase db push --dry-run --remote
   # Para aplicar Stage 1 (000016) isoladamente de Stage 2 (000017), usar --workdir temporário contendo 000001..000016
   ```
3. **Aplicar migrations autorizadas após revisão e backup:**
   ```powershell
   pnpm exec supabase db push --remote --workdir <workdir-estagio-autorizado>
   ```
4. **Verificar no Painel Supabase Cloud:**
   - **Authentication -> URL Configuration:** adicionar `https://<seu-dominio>/auth/callback` nas *Redirect URLs*.
   - **Storage -> Buckets:** confirmar que o bucket `retail-media` foi criado e que as políticas `retail_media_tenant_*` estão ativas.
   - **Database -> Extensions:** confirmar `pgcrypto` habilitada.
5. **Validar saúde da aplicação:**
   - Executar `pnpm env:check` com as variáveis do ambiente alvo e verificar `/api/health`.

