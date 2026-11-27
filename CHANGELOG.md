# Changelog — DevEssent Platform

Este projeto adota **Versionamento Semântico (`MAJOR.MINOR.PATCH`)**:
- **`MAJOR`**: alterações incompatíveis relevantes de arquitetura, esquema ou contratos públicos/financeiros.
- **`MINOR`**: novas funcionalidades compatíveis com a versão atual.
- **`PATCH`**: correções pontuais de defeitos, refinamentos de UI/UX, documentação e segurança.

## Rastreabilidade Entre Identificadores

| Identificador | Significado | Exemplo / Referência |
|---|---|---|
| **Versão da aplicação** | Versão semântica declarada em `package.json` / Changelog / Release | `0.1.0` → candidata `v1.0.0-rc.1` (pendente de aprovação final) |
| **Commit Git** | Hash SHA-1 imutável da árvore de código-fonte | `e734b5d40d84cab9e178824b3e822cf3aed06255` (`e734b5d`) |
| **Tag Git** | Marca anotada apontando para o commit exato de uma release aprovada | `v1.0.0-rc.1` (planejada; ainda não criada) |
| **Deployment Cloudflare** | Evento de promoção de tráfego no Worker `devessent-platform-staging` | Deployment criado em `2026-11-27T16:55:05.565Z` (100% tráfego) |
| **Version ID Cloudflare** | Identificador único do pacote imutável publicado no Workers | `0b118f44-ce50-40d2-b8b2-28d1219b0dcb` |
| **Versão do Service Worker** | Constante `SW_VERSION` em `public/sw.js` controlando a allowlist pública offline | `2026-11-26-v1` (cache `devessent-pwa-public-2026-11-26-v1`) |

> [!NOTE]
> A plataforma ainda **não** foi declarada como `v1.0.0` definitiva de produção. O ciclo atual prepara a Release Candidate `v1.0.0-rc.1` em **Staging**.

---

## [1.0.0-rc.1 — Em Consolidação Técnica] · Branch `chore/v1-technical-consolidation`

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
  - Planos comerciais, assinaturas recorrentes com adaptador oficial Mercado Pago Assinaturas em Sandbox (`BILLING_PROVIDER_MODE=official_sandbox_api`, validação `/users/me` `test_user` + `MLB`), webhooks HMAC-SHA256, contratos manuais 50/50 e policy de não suspensão automática. *(Suíte `tests/integration/billing-supabase-security.test.ts` pendente de regularização por substituição do usuário admin de testes no Supabase Auth Staging).*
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
