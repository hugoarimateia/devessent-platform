# DevEssent Platform

> **Infraestrutura SaaS Multiempresa da DevEssent** · **Arquitetura Oficial Docker-Free** ([ADR 004](./docs/decisions/004-docker-free-architecture.md))  
> **Baseline Técnica Consolidada V1.0:** Candidata `v1.0.0-rc.1` · Branch `origin/chore/v1-technical-consolidation` (`e734b5d` anterior + docs consolidados)  
> **Ambiente Online de Staging (Ativo):** `https://devessent-platform-staging.devessent.workers.dev` · Commit publicado `5c35de2` · Worker Version ID `16b62704-9b41-4172-975e-816c0340a062` · Migration `000016` aplicada (`000017`/`000018` pendentes)  
> **Branch em Desenvolvimento (`Phase 02.3`):** `feat/payment-hub-merchant-connection` — OAuth PKCE `S256` Lojista & Webhooks Escopados (ver [Tutorial OAuth Mercado Pago](./docs/payments/MERCADO_PAGO_OAUTH_SETUP.md))

---

## 1. O que é a DevEssent Platform

A **DevEssent Platform** é a plataforma SaaS multiempresa proprietária da software house **DevEssent** para gestão de empresas clientes, governança técnica de vitrines e operações comerciais integradas:

- **Núcleo SaaS (`src/core/`):** Autenticação Supabase SSR, multiempresa com isolamento em camadas (App + PostgreSQL RLS), RBAC (`platform_admin`, `owner`, `manager`, `staff`), convites, configurações, rate limits e auditoria operacional sanitizada.
- **DevEssent Retail (`src/modules/retail/`):** Catálogo comercial, produtos com atributos/variantes, imagens, categorias, controle de estoque, vitrines públicas (templates `editorial` e `experimental`), sacola persistente, pedidos transacionais, frete e recebimentos em modo Sandbox.
- **DevEssent Billing SaaS (`src/modules/billing/`):** Planos, assinaturas recorrentes com Mercado Pago Sandbox, portal `Minha Assinatura`, contratos de implantação 50/50 e console administrativo comercial.
- **Experiência & PWA:** Design System unificado Dark & Light (Sora/Inter), Mobile Experience responsiva, Smooth Navigation com App Shell persistente, Manifesto/Ícones/Service Worker (`2026-11-26-v1`) estritamente online-first e input monetário pt-BR exato em centavos inteiros (`CurrencyInput`).

---

## 2. Regras Obrigatórias para Qualquer Desenvolvimento Futuro

> [!CAUTION]
> **Preservação Obrigatória da Baseline:**
> 1. **Não** redesenhar a identidade visual aprovada (Astro minimalista sem órbitas 3D, horizonte planetário, tipografia Sora & Inter — jamais retornar à Gilroy, Dashboard `1672×941`, Sidebar/Topbar e modos Dark/Light).
> 2. **Não** modificar `src/app/layout.tsx`, `public/images/*`, `public/icons/*`, `public/sw.js` nem quebrar o isolamento offline-first/online-first do PWA sem justificativa aprovada.
> 3. **Não** substituir `CurrencyInput` (`src/components/ui/currency-input.tsx`) nem `brl-currency.ts` por inputs `type="number"` com `.toFixed(2)` / `.replace(/\./g, "")`.
> 4. **Não** enfraquecer RLS, RBAC, validações fail-closed de Sandbox ou vazar segredos em logs, código ou Git.
> 5. Trabalhar sempre em branches isoladas (`feat/...`, `fix/...`) partindo da baseline consolidada, sem `git push --force`, sem deploy automático não autorizado e sem antecipar fases futuras do roadmap fora do escopo solicitado.

---

## 3. Stack Verificada (`package.json`)

- **Framework:** Next.js `15.2.1` (App Router, Server Components, Server Actions) + React `19.0.0`
- **Linguagem:** TypeScript `5.8.2` (`strict`)
- **Edge / Workers:** OpenNext / `vinext` `1.4.6` + `wrangler` `4.165.0` (Cloudflare Workers)
- **Banco / Auth / Storage:** PostgreSQL `17` (Supabase Cloud `auebnppzxcvtaaqqlbts` — `@supabase/supabase-js` `2.49.1`, `@supabase/ssr` `0.5.2`)
- **Secundário Offline:** MariaDB / XAMPP (`mysql2` `3.24.6`, isolado exclusivamente de Workers)
- **Estilização & Ícones:** Tailwind CSS `3.4.17` + `lucide-react` `0.477.0`
- **Validação & Testes:** Zod `3.24.2`, Vitest `3.0.8`, Playwright `1.65.0`

---

## 4. Comandos Essenciais (PowerShell / Terminal)

```powershell
# Desenvolvimento contra Supabase Cloud Staging
pnpm dev:staging

# Desenvolvimento offline secundário (XAMPP/MariaDB)
pnpm dev:xampp

# Verificações técnicas obrigatórias
pnpm check:project
pnpm typecheck
pnpm exec eslint src/
pnpm exec vitest run tests/unit/

# Build Next.js Staging & Bundle Cloudflare Workers Staging
pnpm build:staging
$env:NEXT_PUBLIC_APP_URL="https://devessent-platform-staging.devessent.workers.dev"
pnpm cf:build:staging
```

Para o procedimento completo passo a passo de **deploy manual em Staging** e **rollback de emergência**, consulte [docs/operations/DEPLOYMENT_AND_ROLLBACK.md](./docs/operations/DEPLOYMENT_AND_ROLLBACK.md).

---

## 5. Central de Documentação

### Consolidação V1.0, Inventário & Roadmap
- **[CHANGELOG.md](./CHANGELOG.md)** — Histórico verificado de entregas, versionamento semântico (`v1.0.0-rc.1`) e correlação Git / Cloudflare / SW.
- **[TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md)** — Débitos técnicos classificados (inclui regularização do **TD-01** na Phase 01.1 e auditoria complementar de dependências).
- **[Inventário Funcional Completo](./docs/roadmap/FUNCTIONAL_INVENTORY.md)** — Mapa completo por módulo, rota, tabela, papel e estado objetivo.
- **[Roadmap Oficial & Diagnóstico Payment Hub](./docs/roadmap/PRODUCT_ROADMAP.md)** — Fases 0 a 8 e auditoria preparatória da próxima fase.
- **[Arquitetura do Payment Hub (Fase 02.1)](./docs/payments/PAYMENT_HUB_OVERVIEW.md)** — Especificação completa multiprovedor, comparação de taxas, checkout transparente e plano `02.2`–`02.7`.

### Arquitetura & Segurança (ADRs e Especificações)
- **[Arquitetura Geral](./docs/architecture.md)** e decisões **[ADR 001](./docs/decisions/001-modular-monolith.md)**, **[ADR 002](./docs/decisions/002-data-isolation-sandbox.md)**, **[ADR 003](./docs/decisions/003-multi-tenant-security-rls.md)**, **[ADR 004 — Arquitetura Docker-Free](./docs/decisions/004-docker-free-architecture.md)**
- **[Modelagem de Banco](./docs/database.md)**, **[Segurança & RBAC](./docs/security.md)** e **[Design System](./docs/design-system.md)**
- **[Guia de Integração de Verticais](./docs/vertical-integration-guide.md)** e **[src/modules/README.md](./src/modules/README.md)**
- **[Billing SaaS](./docs/DEVESSENT_SAAS_BILLING.md)** e **[Mercado Pago Sandbox](./docs/DEVESSENT_PHASE_6E2C_MERCADO_PAGO_SANDBOX.md)**

### Operações, Staging, Deploy & Homologação
- **[Deploy Manual, Ambientes, Backup & Rollback](./docs/operations/DEPLOYMENT_AND_ROLLBACK.md)**
- **[Checklist de Homologação Física (PWA / Mobile)](./docs/operations/PWA_PHYSICAL_HOMOLOGATION_CHECKLIST.md)**
- **[Setup de Staging (Supabase Cloud)](./docs/DEVESSENT_STAGING_SETUP.md)**, **[Fluxo GitHub/CI](./docs/DEVESSENT_GITHUB_WORKFLOW.md)**, **[Testes](./docs/testing.md)** e **[Desenvolvimento](./docs/development.md)**

---

## 6. Estado da Baseline & Próxima Etapa do Roadmap

- **Conta QA Staging (`TD-01` resolvido):** os testes automatizados em Staging utilizam a conta dedicada `qa.admin@devessent-demo.com` (escopo exclusivo em Staging `auebnppzxcvtaaqqlbts`, sem acesso à conta pessoal do proprietário e sem exposição de senha no repositório — credencial armazenada localmente no vault gitignored `local-test/staging/.credentials.staging.local.json`).
- **Suíte & Rollout Controlado em Staging (`Phase 02.2.2` — branch `feat/payment-hub-core`):** arquitetura **Docker-Free Workstation + Ephemeral Supabase CI QA** ([ADR 004](./docs/decisions/004-docker-free-architecture.md)) validada no Run `47147799248`; **Gate 1–4 concluídos** no Staging oficial `auebnppzxcvtaaqqlbts` com backup cifrado prévio (`20261203-1950-5c35de2`), aplicação exclusiva da migration `20260301000016_retail_payment_hub_core.sql` (**`000017` deliberadamente não aplicada**), publicação do Worker `16b62704-9b41-4172-975e-816c0340a062` (commit `5c35de2`) em modo transicional seguro (`PAYMENT_VAULT_WRITE_FORMAT=v1`, `PAYMENT_HUB_MULTICONNECTION_ENABLED=false`) e aprovação de `check:project`, `typecheck`, `eslint src/`, `170` testes unitários (`31` arquivos), `2/2` contrato SQL, `6/6` integração real Staging, `build:staging`, `cf:build:staging` + `cf:verify:staging`, Gate 4 completo (RLS/RBAC JWT, `400`/`413`, criptografia) e `5/5` suítes QA Playwright contra a URL oficial.
- **Próximo Ciclo:** **Subfase 02.3 — Merchant Connection (OAuth + UI multi-conexão)** iniciando sobre Stage 1 (`000016` com `MULTICONNECTION=false`), aplicando a `000017` apenas quando o Gate 5 for autorizado após suporte completo de webhooks escopados sem ambiguidades; além da homologação física pendente do PWA (`TD-06`) ([ver especificação](./docs/payments/PAYMENT_HUB_CORE_IMPLEMENTATION.md)).
