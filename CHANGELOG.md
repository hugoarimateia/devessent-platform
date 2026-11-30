# Changelog — DevEssent Platform

Este projeto adota **Versionamento Semântico (`MAJOR.MINOR.PATCH`)**:
- **`MAJOR`**: alterações incompatíveis relevantes de arquitetura, esquema ou contratos públicos/financeiros.
- **`MINOR`**: novas funcionalidades compatíveis com a versão atual.
- **`PATCH`**: correções pontuais de defeitos, refinamentos de UI/UX, documentação e segurança.

## Rastreabilidade Entre Identificadores

| Identificador | Significado | Exemplo / Referência |
|---|---|---|
| **Versão da aplicação** | Versão semântica declarada em `package.json` / Changelog / Release | `0.1.0` → candidata `v1.0.0-rc.1` (pronta; tag aguarda confirmação final pós-homologação física) |
| **Commit Git (Aplicação)** | Hash SHA-1 imutável da árvore de código-fonte | `e734b5d40d84cab9e178824b3e822cf3aed06255` (`e734b5d`) |
| **Branch Consolidada Remota** | Backup remoto consolidado no GitHub | `origin/chore/v1-technical-consolidation` (Phase 01 `11e862d` + Phase 01.1) |
| **Tag Git** | Marca anotada apontando para o commit exato de uma release aprovada | `v1.0.0-rc.1` (planejada; aguardando confirmação final após checklist físico PWA) |
| **Deployment Cloudflare** | Evento de promoção de tráfego no Worker `devessent-platform-staging` | Deployment criado em `2026-11-27T16:55:05.565Z` (100% tráfego) |
| **Version ID Cloudflare** | Identificador único do pacote imutável publicado no Workers | `0b118f44-ce50-40d2-b8b2-28d1219b0dcb` |
| **Versão do Service Worker** | Constante `SW_VERSION` em `public/sw.js` controlando a allowlist pública offline | `2026-11-26-v1` (cache `devessent-pwa-public-2026-11-26-v1`) |

> [!NOTE]
> A plataforma ainda **não** foi declarada como `v1.0.0` definitiva de produção. O ciclo atual prepara a Release Candidate `v1.0.0-rc.1` em **Staging**.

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
