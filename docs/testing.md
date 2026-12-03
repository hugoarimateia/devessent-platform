# DevEssent Platform — Estratégia de Testes (Docker-Free)

> **Princípio de Rastreabilidade:** Nunca misturar nem apresentar uma camada de teste como substituta de outra. Consultar também [ADR 004](./decisions/004-docker-free-architecture.md) e [DEVESSENT_STAGING_SETUP.md](./DEVESSENT_STAGING_SETUP.md).

## 1. Categorias Distintas de Validação

1. **Testes Locais Unitários Offline (`pnpm exec vitest run tests/unit/`)**
   - Invariantes de domínio (Tenants, Produtos, Variantes, Pedidos, Pagamentos, Billing), Zod schemas, RBAC (`role-matrix`, `retail-permissions`), `CurrencyInput`/BRL parser, guarda Anti-DoS (`parseBoundedJson`), `PaymentProviderRegistry`, `PaymentProviderCapabilities`, roteamento, criptografia AES-256-GCM (`v1`/`v2`/AAD/entropy) e guards de ambiente.
2. **Testes Estáticos de Contrato SQL (`tests/integration/payment-hub-core-db.test.ts`)**
   - Verifica invariantes estruturais nas migrations SQL (Expand-and-Contract, `FORCE ROW LEVEL SECURITY`, `ON DELETE RESTRICT`, triggers e `search_path`). **Não substitui execução em PostgreSQL real.**
3. **Testes Locais XAMPP / MariaDB Opcionais (`pnpm test:xampp` e suites XAMPP)**
   - Exclusivos para UI e fluxos suportados pelos adaptadores MariaDB em `local-test/xampp/`. **Não testam RLS, Auth ou RPCs PostgreSQL.**
4. **Testes em PostgreSQL Real — Projeto Supabase Cloud QA Isolado (`tests/integration/payment-hub-core-cloud-qa.test.ts`)**
   - Protegido por `scripts/lib/migration-qa-env.ts` (fail-closed: bloqueia `auebnppzxcvtaaqqlbts`, projetos preservados, arquivos `*staging*`/`*production*`, reutilização de URL/chaves de `.env.staging.local`, chaves fracas e project-ref divergente via `assertQaWriteTargetRef`; exige `.env.migration-qa.local` e `PAYMENT_HUB_CLOUD_QA_TEST=true`). Executa migrations `000016` e `000017`, JWTs reais (`owner`, `manager`, `staff`, `platform_admin`, externo e `anon`), RLS/PostgREST e cenários históricos antes do Staging oficial. *(Provisionamento em plano Free aguarda liberação de 1 slot ativo na cota de 2 projetos gratuitos por usuário da conta `hugoarimateia`, ou uso de conta/org dedicada de QA.)*
5. **Testes de Integração Cloud Staging (`DEVESSENT_ENV_FILE=.env.staging.local pnpm exec vitest run ...`)**
   - Executa `billing-supabase-security.test.ts`, `retail-payments-supabase-staging.test.ts` e demais suítes com fixtures temporárias isoladas e limpeza garantida no `afterAll` contra `auebnppzxcvtaaqqlbts`.
6. **Testes de Navegador & Não-Regressão Visual (Playwright)**
   - Executados contra `pnpm start:staging -- -p 3005`: `run-dashboard-approved-qa.mjs`, `run-mobile-and-nav-qa.mjs`, `run-pwa-qa.mjs`, `run-final-visual-polish-qa.mjs` e `run-currency-hotfix-qa.mjs`.
7. **Testes Externos Sandbox**
   - Integração real em conta `test_user` MLB do Mercado Pago Sandbox (`GET /users/me`, `checkout/preferences`, assinaturas), exclusivamente não-financeira em conexões ou com valores Sandbox controlados.

