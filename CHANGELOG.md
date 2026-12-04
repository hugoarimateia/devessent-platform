# Changelog — DevEssent Platform

Este projeto adota **Versionamento Semântico (`MAJOR.MINOR.PATCH`)**:
- **`MAJOR`**: alterações incompatíveis relevantes de arquitetura, esquema ou contratos públicos/financeiros.
- **`MINOR`**: novas funcionalidades compatíveis com a versão atual.
- **`PATCH`**: correções pontuais de defeitos, refinamentos de UI/UX, documentação e segurança.

## Rastreabilidade Entre Identificadores

| Identificador | Significado | Exemplo / Referência |
|---|---|---|
| **Versão da aplicação** | Versão semântica declarada em `package.json` / Changelog / Release | `0.1.0` → candidata `v1.0.0-rc.1` (pronta; tag aguarda confirmação final pós-homologação física) |
| **Commit Git (Aplicação Ativa em Staging)** | Hash SHA-1 imutável do código publicado em Staging | `5c35de2947acdf3838ea53abbde14efa2d42ab2b` (`5c35de2`; código app da `02.2.2`, derivada de `e734b5d`) |
| **Branch Consolidada Remota V1.0** | Backup remoto consolidado no GitHub (V1.0 baseline) | `origin/chore/v1-technical-consolidation` (Phase 01 `11e862d` + Phase 01.1) |
| **Tag Git** | Marca anotada apontando para o commit exato de uma release aprovada | `v1.0.0-rc.1` (planejada; aguardando confirmação final após checklist físico PWA) |
| **Deployment Cloudflare Ativo** | Evento de promoção de tráfego no Worker `devessent-platform-staging` | `3492a81c-c60a-4de0-bb37-3990ea5ffec6` criado em `2026-12-04T00:51:02.265Z` (100% tráfego) |
| **Version ID Cloudflare Ativo** | Identificador único do pacote imutável publicado no Workers | `16b62704-9b41-4172-975e-816c0340a062` (anterior rollback compatível: `0b118f44-ce50-40d2-b8b2-28d1219b0dcb`) |
| **Versão do Service Worker** | Constante `SW_VERSION` em `public/sw.js` controlando a allowlist pública offline | `2026-11-26-v1` (cache `devessent-pwa-public-2026-11-26-v1`) |

> [!NOTE]
> A plataforma ainda **não** foi declarada como `v1.0.0` definitiva de produção. O ciclo atual prepara a Release Candidate `v1.0.0-rc.1` em **Staging**.

---

## [0.2.3 — Phase 02.3: Merchant Connection, OAuth PKCE & Scoped Webhooks] · Branch `feat/payment-hub-merchant-connection` *(2026-12-04)*

> **Status de Ambiente:** Implementada nesta branch; **Staging (`devessent-platform-staging` / `auebnppzxcvtaaqqlbts`) permanece inalterado** na versão `16b62704-9b41-4172-975e-816c0340a062` (`5c35de2`) com migrations `000001`–`000016` (`000017` e `000018` ainda não aplicadas em Staging) e flags conservadoras (`PAYMENT_VAULT_WRITE_FORMAT="v1"`, `PAYMENT_HUB_MULTICONNECTION_ENABLED="false"`, `MERCADO_PAGO_OAUTH_ENABLED="false"`).

### Implementado na Phase 02.3
- **Migration Aditiva [`20260301000018_retail_payment_merchant_connection.sql`](supabase/migrations/20260301000018_retail_payment_merchant_connection.sql):** coluna pública imutável `public_id` (`conn_...`) com trigger de imutabilidade, colunas de ciclo OAuth (`authorization_state`, `oauth_app_id`, `credential_version`, `refresh_lock_token`, `refresh_lock_expires_at`, `last_token_refresh_at`, `last_refresh_attempt_at`, `last_refresh_error_code`, `revoked_at`, `revocation_source`), tabela `retail_payment_oauth_states` (`FORCE ROW LEVEL SECURITY` exclusivo para `service_role`), auditoria de escopo em `retail_payment_events` (`connection_id`, `webhook_route_scope`), atualização de `deactivate_retail_payment_connection_tx` e 7 novas RPCs (incluindo `list_retail_payment_connections_v2_summary` com `#variable_conflict use_column`), mantendo compatibilidade total com `000016` e comutatividade out-of-order com `000017`.
- **OAuth 2.0 + PKCE `S256` + Lifecycle & Refresh Lease:** módulos [`mercado-pago-oauth-config.ts`](src/modules/retail/payments/mercado-pago-oauth-config.ts), [`mercado-pago-oauth-client.ts`](src/modules/retail/payments/mercado-pago-oauth-client.ts) e [`merchant-oauth-service.ts`](src/modules/retail/services/merchant-oauth-service.ts) com isolamento estrito de `BILLING_MP_*`, estados single-use no banco, validação obrigatória `GET /users/me` (`site_id === "MLB"` + tag `test_user` em Sandbox), lease durável + controle otimista `credential_version`, proteção `refresh_inconclusive` preservando credenciais anteriores em falha transitória e distinção entre desconexão local e revogação remota (`mp-connect` `application.deauthorized`).
- **Rotas HTTP & Webhooks Escopados:** endpoints `/api/retail/payments/mercado-pago/oauth/start`, `/api/retail/payments/mercado-pago/oauth/callback` e `/api/webhooks/retail/payments/[provider]/[connectionPublicId]` compartilhando streaming `readBoundedRequestBody` (`64 KB`), limites estruturais anti-DoS (`parseBoundedJson` — mitigação `TD-02` / `GHSA-mrhx-c7xc-m3w5`), deduplicação única entre rota legada e escopada e bloqueio `409 ConflictError` em ambiguidade legada.
- **Interface `/dashboard/retail/pagamentos`:** Workspace em 3 abas acessíveis WAI-ARIA (`Transações`, `Contas & integrações`, `Conciliação`) em [`retail-payments-workspace.tsx`](src/modules/retail/components/retail-payments-workspace.tsx) com CTA `Conectar minha conta Mercado Pago`, banner allowlist de retorno OAuth, RBAC estrito (`owner`/`platform_admin` mutam; `manager` somente leitura; `staff` bloqueado) e zero segredos expostos.
- **Documentação Operacional Mercado Pago:** adicionados guias em `docs/payments/` (`MERCHANT_CONNECTION_IMPLEMENTATION.md`, tutorial passo a passo `MERCADO_PAGO_OAUTH_SETUP.md`, `OAUTH_TOKEN_LIFECYCLE.md` e `SCOPED_WEBHOOKS_IMPLEMENTATION.md`).

### Errata de Rastreabilidade (Run `47147799248`)
- Na seção `0.2.2.2` abaixo, a referência curta `(86839b1)` grafada junto ao Run GitHub Actions `47147799248` constitui erro tipográfico documental: consulta direta à API oficial do GitHub e ao arquivo sanitizado `D:\DevEssent-Backups\ci-evidence\run-47147799248\sanitized-evidence-47147799248.json` confirma que o Run `47147799248` (`run_number: 8`, `conclusion: success`) executou sobre o **`head_sha: 5c35de2947acdf3838ea53abbde14efa2d42ab2b`** (`5c35de2`). Nenhum commit histórico ou arquivo arquivado em `D:\DevEssent-Backups\` foi alterado retroativamente.

---

## [0.2.2.2 — Phase 02.2.2: Controlled Staging Rollout] · Branch `feat/payment-hub-core` *(2026-12-03)*

### Aplicado e Publicado em Staging (Gates 1–4)
- **Evidência CI Arquivada:** Run GitHub Actions `47147799248` (`86839b1`) sanitizado em `D:\DevEssent-Backups\ci-evidence\run-47147799248\sanitized-evidence-47147799248.json` (SHA-256 `4BBA2F8B...C27550A`).
- **Gate 1 — Preflight & Backup Cifrado Fora do Git:** snapshot consistente `REPEATABLE READ` (`mvcc_repeatable_read_snapshot_00000004-0000414D-1`) via ferramentas portáteis PostgreSQL `17.12` contra Staging (`auebnppzxcvtaaqqlbts`, PG `17.11`), `7` dumps custom verificados com `pg_restore --list`, `11` objetos binários de `retail-media`, empacotado e cifrado em AES-256-GCM (`D:\DevEssent-Backups\staging\20261203-1950-5c35de2\staging-pre000016-5c35de2.tar.enc`, chave protegida por Windows DPAPI `CurrentUser` com round-trip SHA-256 verificado).
- **Gate 2 — Migration Stage 1 Exclusiva (`000016`):** aplicada **exclusivamente** `20260301000016_retail_payment_hub_core.sql` (com fix `#variable_conflict use_column`) via `--workdir` isolado em `auebnppzxcvtaaqqlbts`. Auditoria pós-DDL confirmou delta idêntico ao CI (`36` tabelas todas com `FORCE RLS`, `278` constraints, `132` índices, `21` triggers, `33` funções, `74` políticas, backfill de `2` linhas em `retail_payment_routing_configs`, assinatura de 11 args e constraints legadas preservadas, `0` órfãos/nulos, `2/2` conexões V1 e `2/2` pagamentos `105700` centavos intactos). **`20260301000017_retail_payment_hub_enable_multiconnection.sql` permanece deliberadamente NÃO aplicada (`remote: ""`).**
- **Compatibilidade Pós-`000016` do Worker Anterior (`0b118f44` / `e734b5d`):** login real `owner_atelie` e `platform_admin` HTTP `200`, `0` erros console/5xx e `6/6` testes reais Staging aprovados após aplicar `000016`.
- **Gate 3 & Deploy Oficial Staging (`5c35de2` -> `16b62704-9b41-4172-975e-816c0340a062`):** validado compatibilidade funcional de `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` no Cloudflare sem rotacionar ou sobrescrever segredos, gerado bundle `cf:build:staging` (`2.79 MiB` Worker / `0.80 MiB` gzip-9, `0` segredos) e publicado Worker `devessent-platform-staging` (Deployment ID `3492a81c-c60a-4de0-bb37-3990ea5ffec6`, `100%` tráfego) mantendo flags transicionais `PAYMENT_VAULT_WRITE_FORMAT="v1"` e `PAYMENT_HUB_MULTICONNECTION_ENABLED="false"`.
- **Gate 4 — Homologação Pós-Deploy em `https://devessent-platform-staging.devessent.workers.dev`:** `/api/health`, `/login`, `/manifest.webmanifest`, `/sw.js`, `/offline` (`200`), `X-Robots-Tag: noindex, nofollow`, `pagarme` -> `400 UNSUPPORTED_PROVIDER`, payload >64 KB -> `413`, RLS/RBAC via JWTs reais no Staging (`retail_payment_connections` bloqueado diretamente, `upsert_retail_payment_routing_config` sem erro `42702`, isolamento cross-tenant, RBAC service, invariantes Stage 1 `STAGE1_SINGLE_CONNECTION_ONLY` e `STAGE1_CONNECTION_REPLACEMENT_BLOCKED`, imutabilidade/triggers/FK `ON DELETE RESTRICT`), `6/6` integração real Staging e `5/5` suítes QA Playwright (`Dashboard`, `PWA` com `0` vazamentos privados, `Final Visual Polish`, `CurrencyInput` e `Mobile & Smooth Navigation` aprovada integralmente na reexecução limpa após um timeout transitório na 1ª tentativa em swipe móvel) aprovadas com limpeza completa dos registros descartáveis.

---

## [0.2.2 — Phase 02.2 / 02.2.1: Payment Hub Core Validation & Docker-Free Architecture] · Branch `feat/payment-hub-core` *(2026-12-01)*

### Endurecimento & Arquitetura Docker-Free (Phase 02.2.1)
- **Decisão Permanente Docker-Free + Ephemeral CI QA ([ADR 004](docs/decisions/004-docker-free-architecture.md)):** formalizado o modelo **Docker-Free Workstation + Ephemeral Supabase CI QA**: estação Windows 100% sem Docker (com ferramentas portáteis cliente PostgreSQL `17.12` em `D:\DevEssent-Tools\postgresql-17\bin` sem serviço local) + workflow isolado [`.github/workflows/payment-hub-migration-qa.yml`](.github/workflows/payment-hub-migration-qa.yml) executando stack Supabase PostgreSQL `17` descartável em runner gratuito `ubuntu-latest` (`Stage 0` `000001`–`000015` -> `Stage 1` `000016` -> `e734b5d` HTTP+Serviços -> App Nova `v1`/`MULTICONNECTION=false` -> `Stage 2` `000017` -> drill `pg_dump`/`pg_restore`).
- **Guard Fail-Closed Reforçado & Suíte Adaptada ([`scripts/lib/migration-qa-env.ts`](scripts/lib/migration-qa-env.ts)):** preservado o guard `cloud-qa` (bloqueia `auebnppzxcvtaaqqlbts`, projetos preservados, reutilização de credenciais `.env.staging.local` e chaves fracas) e adicionado o modo explícito `ci-ephemeral` (exige `PAYMENT_HUB_QA_MODE=ci-ephemeral` + `NEXT_PUBLIC_APP_ENV=test` + endpoint estritamente loopback `127.0.0.1`/`localhost`, rejeitando qualquer `.supabase.co`). Suíte [`tests/integration/payment-hub-core-cloud-qa.test.ts`](tests/integration/payment-hub-core-cloud-qa.test.ts) reutilizada e ampliada para Stage 1, Stage 2, RLS/RBAC via JWTs reais e concorrência `23505`.
- **Hardening Adicional do Core (`7572050` + consolidação `02.2.1`):** validação de entropia/placeholders em `payment-crypto.ts`, escrita transicional `PAYMENT_VAULT_WRITE_FORMAT=v1` em `wrangler.jsonc` para rollback seguro com `e734b5d` (8/8 casos comprovados em worktree real `e734b5d`), leitura HTTP streaming limitada (`readBoundedRequestBody` -> HTTP `413`), regex exata `/^(\d{10}|\d{13})$/` em webhooks MP, trigger de imutabilidade de identidade de conexão + invariante `chk_retail_payment_connections_archived_consistency` + bloqueio `CONNECTION_ALREADY_ARCHIVED` na `000016`, remoção de `onConflict: "tenant_id"` em `connectSellerAccount`, bloqueio `STAGE1_ARCHIVED_CONNECTION_REQUIRES_STAGE2` + tratamento `23505` em `connectStorePaymentConnection`, e proteção `.neq("status", "archived")` em `disconnectSellerAccount`, `staging-seed.ts`, `staging-seed-status.ts` e rotas públicas.
- **Estratégia de Backup Nativo Windows (Sem Docker):** documentado procedimento exato para ferramentas cliente PostgreSQL 17 (`PostgreSQL.PostgreSQL.17` / `pg_dump` 17.x) compatíveis com PostgreSQL `17.11.0.019` do Supabase Cloud Staging em [`docs/operations/DEPLOYMENT_AND_ROLLBACK.md`](docs/operations/DEPLOYMENT_AND_ROLLBACK.md).

### Implementado no Payment Hub Core (Domínio B — Retail Payments)
- **Registro e Capacidades Multiprovedor:**
  - `PaymentProviderRegistry` (`src/modules/retail/payments/payment-provider-registry.ts`): resolve provedores operacionais (`mercado_pago` Sandbox e `xampp_sandbox` não-prod), separa estritamente `sandbox` vs `production` (fail-closed) e bloqueia provedores futuros ainda não integrados (`pagarme`, `efi_card`, `asaas_pix`, `stripe` apenas como metadados de catálogo).
  - `PaymentProviderCapabilities` (`src/modules/retail/payments/payment-capabilities.ts`): 22 flags tipadas separando capacidade teórica, implementada e efetiva da conexão.
  - Evolução de `RetailPaymentProvider` (`getCapabilities()`, `getCapabilityProfile()`, `testConnection()` não-financeiro via `/users/me` MLB/`test_user` sem cobranças, `AbortSignal.timeout(10_000)` e normalização de `ts` 10/13 dígitos em webhooks).
- **Vínculo Histórico Imutável, Múltiplas Conexões & Roteamento (`§10`–`§13`):**
  - Correção em `RetailPaymentService` (`loadDecryptedConnectionById` + `assertHistoricalPaymentBinding`): reconciliações, webhooks, cancelamentos e estornos agora resolvem estritamente `payment.connectionId` original sem fallback inseguro para a conexão ativa da loja.
  - Núcleo de roteamento por modalidade (`payment-routing.ts` + tabela `retail_payment_routing_configs` como fonte única de verdade), validando empresa, loja, estado ativo, ambiente, capacidade suportada e parcelas, sem failover automático.
  - Desativação/arquivamento seguro via `deactivate_retail_payment_connection_tx` preservando histórico financeiro (`ON DELETE RESTRICT`).
- **Hardening Criptográfico, RBAC & Anti-DoS (`§14`–`§18`, `§24`):**
  - Eliminado o fallback `SUPABASE_SERVICE_ROLE_KEY` em `payment-crypto.ts`; `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` (ou `PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON`) exigida em modo fail-closed.
  - Envelope versionado `v2:<keyId>:<iv>:<tag>:<ct>` com AAD canônico de 6 eixos (`tenant`, `store`, `connection`, `provider`, `environment`, `field`), suporte a keyring multi-versão, rotação (`rotateConnectionSecret`) e migração controlada legada (`migrateLegacySecretToV2`).
  - RBAC evoluído em `retail-permissions.ts` liberando `owner` (além de `platform_admin`) para conexões/roteamento da própria loja e mantendo `manager` e `staff` bloqueados de credenciais/roteamento.
  - Guarda Anti-DoS `parseBoundedJson` / `assertJsonStructureBounds` + `RateLimitService` aplicados antes do Zod em webhooks e novas Server Actions (mitigação em profundidade de `TD-02`).
- **Migrations Expand-and-Contract:**
  - Stage 1 (`20260301000016_retail_payment_hub_core.sql`): aditiva, 100% compatível com o Worker anterior `e734b5d` (`0b118f44`) — **aplicada no Staging oficial em 2026-12-03 (Phase 02.2.2)**.
  - Stage 2 (`20260301000017_retail_payment_hub_enable_multiconnection.sql`): habilita múltiplas conexões simultâneas — **validada no CI efêmero, deliberadamente NÃO aplicada no Staging oficial (`remote: ""`)**.
- **Verificação:** `check:project`, `typecheck`, `eslint src/` (`0` erros/warnings), `169` testes unitários (`31` arquivos), `2/2` integração de contrato SQL `payment-hub-core-db.test.ts`, `6/6` integração real Staging (`billing-supabase-security.test.ts` + `retail-payments-supabase-staging.test.ts`), `build:staging`, `cf:build:staging` + `cf:verify:staging` (`2.79 MiB` Worker / `0.80 MiB` gzip-9) e `5/5` suítes QA Playwright aprovados sem alterações no Domínio Billing SaaS.

---

## [1.0.0-rc.1 — Finalização Phase 01.1] · Branch `chore/v1-technical-consolidation`

### Finalização Técnica e Segurança (Phase 01.1 — 2026-11-30)
- **Regularização do TD-01 (QA Admin Staging):** Provisionada conta administrativa dedicada exclusivamente a testes automatizados (`qa.admin@devessent-demo.com`, UUID `982be7e8-0a19-4e8c-8b41-881a966ecaed`) no projeto Supabase Staging `auebnppzxcvtaaqqlbts`, vinculada em `profiles` + `platform_admins` (`0` vínculos de tenant), com senha forte gravada apenas no vault local gitignored (`local-test/staging/.credentials.staging.local.json`, ACL restrito). Conta pessoal do proprietário (`hugoarimateia@outlook.com`, `0e638015-ecc4-40ba-b8a5-d97a8a0e6fe2`) preservada integralmente sem alterações.
- **Suíte Integral Aprovada Sem Alteração de Código (`e734b5d`):**
  - `check:project`, `typecheck` e `eslint src/` (`0` erros/warnings) aprovados.
  - `tests/unit/`: **26 arquivos / 143 testes aprovados**.
  - Integração real Supabase Cloud Staging: **6/6 testes aprovados** (`billing-supabase-security.test.ts` **2/2** desbloqueado + `retail-payments-supabase-staging.test.ts` **4/4**).
  - Builds `build:staging` e `cf:build:staging` (`2.73 MiB` Worker, `0.79 MiB` gzip-9, `0` segredos injetados) aprovados.
  - Suítes E2E Playwright (`Dashboard`, `Mobile & Smooth Navigation`, `PWA`, `Final Visual Polish` com `adminLogin: true` e `112` checks sem overflow, e `CurrencyInput`) aprovadas integralmente.
- **Auditoria Complementar de Dependências (`13` advisories):**
  - Confirmado `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5` sem fix `3.x`, mitigado pelas validações atuais sem arrays/records anônimos; regra obrigatória de `.max()` para Fase 2 e migração v4 na Fase 6), `postcss@8.5.32` direto vs cópias transitivas build-time em `next`/`vinext`, e `tinypool`/`vitest`/`glob`/`minimatch`/`fflate` dev/build-only fora do runtime Cloudflare Workers. Nenhum bloqueio crítico/alto explorável em runtime para RC1 ou Fase 2.
- **Backup Remoto & RC1:** Verificada visibilidade `PUBLIC` no GitHub (`hugoarimateia/devessent-platform`, autorizada temporariamente pelo proprietário via Adendo com revisão para `PRIVATE` antes do lançamento comercial), auditoria de segredos aprovada (`0` arquivos sensíveis rastreados) e branch `chore/v1-technical-consolidation` enviada ao remoto `origin`. Tag `v1.0.0-rc.1` preparada, aguardando confirmação final após homologação física PWA (`TD-06`).

### Implementado e Validado até `e734b5d` (2026-11-27)
- **Consolidação Técnica (Phase 01):** Auditoria completa de histórico de branches, auditoria de segredos e dependências (`pnpm audit`), mapeamento de ambientes/Cloudflare, documentação arquitetural/operacional consolidada, inventário funcional completo, diagnóstico do bloqueio de `billing-supabase-security.test.ts` e roadmap oficial até a Fase 8.
- **Hotfix Crítico de Inputs Monetários (`e734b5d`, 2026-11-27):**
  - Substituição do padrão `<input type="number" value={(cents/100).toFixed(2)}>` com `.replace(/\./g, "")` (que gerava multiplicações indevidas como `6,00 -> 6009,00`) por parser inteiro `BigInt` exato em `src/lib/currency/brl-currency.ts` e componente `src/components/ui/currency-input.tsx` (`type="text"`, `inputMode="decimal"`, formatação apenas no `onBlur`).
  - Atualização de variantes em `RetailProductForm`, frete em `RetailOrderDetail`, estorno em `RetailPaymentDetail`, `ProductInvariants.parseToCents` e `BillingInvariants.parseReaisToCents`.
  - Adicionados 8 testes unitários em `tests/unit/currency/brl-currency.test.ts` e validação E2E completa (banco Staging, catálogo, vitrine, sacola e checkout).
- **Final Visual Polish & Commercial UI Maturity (`797450c`, 2026-11-27):**
  - Padronização visual de 30 componentes/páginas com tokens semânticos reais (`border-surface-border`, `bg-surface`, `text-accent`), correção de contraste no Dark Mode (`bg-accent text-accent-foreground`, razão 7.27:1), substituição de `window.confirm()` por `<ConfirmationDialog>` acessível com `<dialog closedby="any">`, adição de `<search>` e `<th scope="col">`, e remoção de jargão técnico interno nas telas comerciais.
- **PWA & Native-Like Experience (`aa4c071`, 2026-11-26):**
  - Manifesto dinâmico (`/manifest.webmanifest`), conjunto completo de ícones (`public/icons/*`), página `/offline`, `PwaProvider` com fluxo seguro de atualização (`DEVESSENT_SW_SKIP_WAITING`), `public/sw.js` `2026-11-26-v1` estritamente online-first (zero cache de dados autenticados/privados/vitrines) e `tests/unit/pwa/pwa-security-and-manifest.test.ts`.
  - *(Pendência operacional: validação em aparelhos físicos Android/iOS pelo proprietário conforme checklist.)*
- **Mobile Experience & Smooth Navigation (`b26ba8d`, 2026-11-26):**
  - Correção da rolagem vertical em mobile/touch, proporções responsivas em 17 viewports, App Shell persistente com feedback imediato de navegação sem flashes.
- **Identidade Visual Definitiva (`e001f5c` → `b87eaf5` → `d064ce4` → `3b32263`, 2026-11-24 a 2026-11-25):**
  - Hero oficial minimalista com astronauta flutuante e horizonte planetário (órbitas 3D da V4/V4.3 removidas em `b87eaf5`), login editorial State A/B, tipografia Sora e Inter (Gilroy substituída), Dashboard em 4 níveis de elevação (Dark & Light) e divisórias suavizadas.

### Sandbox Financeiro (Homologação Externa / Isolado)
- **Billing SaaS, Assinaturas e Contratos 50/50 (`2334f51` → `d1811d6`, 2026-11-21 a 2026-11-24):**
  - Planos comerciais, assinaturas recorrentes com adaptador oficial Mercado Pago Assinaturas em Sandbox (`BILLING_PROVIDER_MODE=official_sandbox_api`, validação `/users/me` `test_user` + `MLB`), webhooks HMAC-SHA256, contratos manuais 50/50 e policy de não suspensão automática. *(Suíte `tests/integration/billing-supabase-security.test.ts` regularizada e **2/2 aprovada** na Phase 01.1).*
- **Retail Payments (`20260301000014_retail_payments_and_financial_governance.sql`):**
  - Sessões de pagamento por link opaco compartilhável, credenciais por loja criptografadas (`AES-256-GCM`), webhooks HMAC-SHA256 idempotentes, conciliação e estornos em **modo Sandbox** (4/4 testes reais Staging aprovados).

### Fundação SaaS & Infraestrutura Anterior (`ea1e3c4` → `6ba6c41`, 2026-11-19 a 2026-11-21)
- **Cloudflare Workers Staging (`7f101b0`, `6ba6c41`):** Build OpenNext/`vinext`, guardas fail-closed contra conta Cloudflare não autorizada e adaptação de cookies HTTPS `Secure`.
- **Núcleo SaaS, Segurança & Retail (`20260301000001`–`000013`):** Multiempresa com `FORCE ROW LEVEL SECURITY`, RBAC (`platform_admin`, `owner`, `manager`, `staff`), auditoria sanitizada, rate limits, catálogo/variantes/categorias/estoque, vitrines Editorial & Experimental, carrinho e pedidos transacionais.

### Planejado (Não Implementado)
- **Fase 2:** DevEssent Payment Hub (múltiplos provedores além do Mercado Pago, Pix transparente, cartão em checkout transparente).
- **Fase 3:** DevEssent Identity Engine (identidades híbridas/personalizadas por empresa, extração de paletas, versionamento).
- **Fase 4:** DevEssent Studio (central técnica avançada de vitrines).
- **Fases 5–8:** Commercial Readiness, Production Readiness (LGPD/backups/carga), Projeto Piloto e Lançamento Comercial.
