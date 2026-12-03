# DevEssent Platform — Estratégia de Testes (Docker-Free)

> **Princípio de Rastreabilidade:** Nunca misturar nem apresentar uma camada de teste como substituta de outra. Consultar também [ADR 004](./decisions/004-docker-free-architecture.md) e [DEVESSENT_STAGING_SETUP.md](./DEVESSENT_STAGING_SETUP.md).

## 1. Categorias Distintas de Validação

1. **Testes Locais Unitários Offline (`pnpm exec vitest run tests/unit/`)**
   - Invariantes de domínio (Tenants, Produtos, Variantes, Pedidos, Pagamentos, Billing), Zod schemas, RBAC (`role-matrix`, `retail-permissions`), `CurrencyInput`/BRL parser, guarda Anti-DoS (`parseBoundedJson`), `PaymentProviderRegistry`, `PaymentProviderCapabilities`, roteamento, criptografia AES-256-GCM (`v1`/`v2`/AAD/entropy) e guards de ambiente.
2. **Testes Estáticos de Contrato SQL (`tests/integration/payment-hub-core-db.test.ts`)**
   - Verifica invariantes estruturais nas migrations SQL (Expand-and-Contract, `FORCE ROW LEVEL SECURITY`, `ON DELETE RESTRICT`, triggers e `search_path`). **Não substitui execução em PostgreSQL real.**
3. **Testes Locais XAMPP / MariaDB Opcionais (`pnpm test:xampp` e suites XAMPP)**
   - Exclusivos para UI e fluxos suportados pelos adaptadores MariaDB em `local-test/xampp/`. **Não testam RLS, Auth ou RPCs PostgreSQL.**
4. **Testes em PostgreSQL Real — Ephemeral Supabase CI QA (`.github/workflows/payment-hub-migration-qa.yml` + `tests/integration/payment-hub-core-cloud-qa.test.ts`)**
   - Executado em runner Linux gratuito do GitHub Actions (`ubuntu-latest`) subindo stack Supabase descartável com PostgreSQL `17` (`supabase start` com `major_version = 17` + GoTrue + PostgREST + Storage) sem instalar Docker no Windows do proprietário e sem consumir cota de projetos no Supabase Cloud.
   - Protegido por `scripts/lib/migration-qa-env.ts` em modo explícito `ci-ephemeral` (aceita exclusivamente loopback `127.0.0.1`/`localhost`; bloqueia qualquer `.supabase.co` ou project ref protegido), preservando intacto o guard `cloud-qa` (`.env.migration-qa.local`) para eventuais projetos Cloud QA futuros.
   - Valida em sequência real: Stage 0 (`000001`–`000015`) -> Stage 1 (`000016`) -> compatibilidade HTTP + Serviços do worktree `e734b5d` -> suíte `payment-hub-core-cloud-qa.test.ts` Stage 1 (`PAYMENT_VAULT_WRITE_FORMAT=v1`, `PAYMENT_HUB_MULTICONNECTION_ENABLED=false`) -> Stage 2 (`000017`) -> suíte Stage 2 + concorrência `23505` -> drill real de backup/restauração (`pg_dump`/`pg_restore`/`psql`).
   - *(Limitação honesta: stack efêmera local do Supabase valida PostgreSQL 17, Auth, PostgREST e RLS reais, mas não substitui configurações específicas do serviço gerenciado do Supabase Cloud como Supavisor Pooler, Storage S3 ou billing/auth e-mails em Staging.)*
5. **Testes de Integração Cloud Staging (`DEVESSENT_ENV_FILE=.env.staging.local pnpm exec vitest run ...`)**
   - Executa `billing-supabase-security.test.ts`, `retail-payments-supabase-staging.test.ts` e demais suítes com fixtures temporárias isoladas e limpeza garantida no `afterAll` contra `auebnppzxcvtaaqqlbts`.
6. **Testes de Navegador & Não-Regressão Visual (Playwright)**
   - Executados contra `pnpm start:staging -- -p 3005`: `run-dashboard-approved-qa.mjs`, `run-mobile-and-nav-qa.mjs`, `run-pwa-qa.mjs`, `run-final-visual-polish-qa.mjs` e `run-currency-hotfix-qa.mjs`.
7. **Testes Externos Sandbox**
   - Integração real em conta `test_user` MLB do Mercado Pago Sandbox (`GET /users/me`, `checkout/preferences`, assinaturas), exclusivamente não-financeira em conexões ou com valores Sandbox controlados.

