# Inventário Funcional Completo — DevEssent Platform

> **Base auditada:** Branch `feat/payment-hub-core` (Phase `02.2`, derivada de `chore/v1-technical-consolidation` / `cf5a41b`)  
> **Critério de classificação:** Estados objetivos baseados estritamente em código-fonte, rotas, migrations (`000001`–`000017`, com `000016`/`000017` aguardando autorização remota) e testes executados (`143` anteriores + novos testes do Payment Hub Core) — sem estimativas percentuais arbitrárias.

---

## Legenda de Estados
- **IMPLEMENTADO E VALIDADO**: Funcionalidade presente em produção de código/Staging e coberta por testes unitários/integração/E2E aprovados.
- **IMPLEMENTADO, VALIDAÇÃO PENDENTE**: Código implementado, porém aguardando desbloqueio específico (ex.: homologação física em aparelho real ou regularização de conta de teste Staging).
- **SANDBOX**: Camada operacional implementada e isolada para operar exclusivamente com provedores em modo Sandbox/simulador (fail-closed contra cobranças reais).
- **PLANEJADO**: Previsto no roadmap oficial (`docs/roadmap/PRODUCT_ROADMAP.md`), ainda sem implementação no código.

---

## 1. Núcleo SaaS (`src/core/` & `src/app/(auth)/`, `(tenant)/`)

| Funcionalidade | Finalidade | Rotas | Módulo / Componentes Principais | Entidades de Banco (Migrations) | Papéis Autorizados | Testes Existentes | Estado Objetivo | Limitações / Pendências |
|---|---|---|---|---|---|---|---|---|
| **Autenticação & Sessão SSR** | Login, callback OAuth/SSR, logout, recuperação e redefinição de senha, fallback resiliente offline/erro | `/login`, `/auth/callback`, `/auth/logout`, `/recuperar-senha`, `/redefinir-senha` | `src/core/auth/`, `src/lib/supabase/`, `src/middleware.ts`, `LoginExperienceCard` | `auth.users`, `public.profiles` (`000001`, `000002`, `000005`) | Público (login/recuperação); Autenticado | `auth-schema.test.ts`, `auth-bridge.test.ts`, `login-resilience.test.ts`, `auth-real-flow.test.ts` | **IMPLEMENTADO E VALIDADO** | — |
| **Perfis & Troca de Empresa** | Resolução multiempresa de contexto por usuário autenticado, seletor na Topbar/Sidebar e isolamento estrito | `/dashboard`, `/forbidden` | `TenantService`, `TenantSelector`, `AccessDeniedState`, `SuspendedTenantState` | `public.tenants`, `public.tenant_memberships`, `public.profiles` (`000001`–`000004`, `000009`) | `owner`, `manager`, `staff`, `platform_admin` | `tenant-multitenancy.test.ts`, `real-db-isolation.test.ts`, `multi-tenant-isolation.test.ts` | **IMPLEMENTADO E VALIDADO** | — |
| **Gestão de Membros & Convites** | Emissão, aceitação por token, reenvio, revogação de convites e alteração/remoção de papéis | `/dashboard/membros`, `/convite/[token]` | `MembersManager`, `AcceptInvitationCard`, `TenantPermissionService` | `public.tenant_memberships`, `public.tenant_invitations` (`000004`) | `owner` (gestão total), `manager` (equipe/staff), `staff` (leitura) | `role-matrix.test.ts`, `role-matrix-fase5b.test.ts`, `fase5b-operational-consolidation.test.ts` | **IMPLEMENTADO E VALIDADO** | — |
| **Configurações & Identidade Básica da Empresa** | Nome comercial, segmento, sigla e cor institucional aplicada em chips/cartões | `/dashboard/configuracoes` | `SettingsForm`, `src/core/settings/`, `tenant-brand` | `public.tenants`, `public.tenant_settings` (`000006`) | `owner`, `manager` (edição conforme política); `staff` (bloqueado para edição) | `settings-schema.test.ts`, `settings-schema-fase5b.test.ts`, `tenant-brand.test.ts` | **IMPLEMENTADO E VALIDADO** | Customização avançada de tokens/referências prevista na Fase 3 (Identity Engine). |
| **Auditoria & Rate Limiting** | Registro sanitizado de eventos operacionais e proteção anti-força-bruta/anti-abuso por hash SHA-256 | `/dashboard/atividades`, `/admin/atividades` | `AuditService`, `RateLimitService`, `AuditLogViewer` | `public.audit_logs`, `public.rate_limits` (`000005`, `000007`) | `owner` (unidade), `manager` (ações operacionais), `platform_admin` (global); `staff` (negado) | `audit-and-error.test.ts`, `fase5b-operational-consolidation.test.ts` | **IMPLEMENTADO E VALIDADO** | — |

---

## 2. Módulo Retail & Vitrine Pública (`src/modules/retail/`)

| Funcionalidade | Finalidade | Rotas | Módulo / Componentes Principais | Entidades de Banco | Papéis Autorizados | Testes Existentes | Estado Objetivo | Limitações / Pendências |
|---|---|---|---|---|---|---|---|---|
| **Painel & Catálogo Comercial** | Visão resumida da loja, listagem, filtros em `<search>` e ativação do módulo Retail | `/dashboard/retail`, `/dashboard/retail/produtos` | `RetailDashboard`, `RetailProductTable`, `RetailModuleInactive` | `retail_stores`, `retail_products`, `retail_variants` (`000008`) | `owner`, `manager`, `staff` (leitura), `platform_admin` | `retail-catalog-isolation.test.ts`, `commercial-maturity-polish.test.ts` | **IMPLEMENTADO E VALIDADO** | Detalhe estético menor de corte em título longo a 360px (`TD-07`). |
| **Produtos, Variantes & Preços BRL** | Cadastro/edição de produtos, upload de imagens (`retail-media`), atributos combinatórios e preços/comparativos em centavos exatos | `/dashboard/retail/produtos/novo`, `/dashboard/retail/produtos/[id]` | `RetailProductForm`, `CurrencyInput`, `brl-currency.ts`, `ProductInvariants`, `VariantInvariants` | `retail_products`, `retail_product_options`, `retail_variants`, `retail_product_images`, `retail_product_categories` (`000008`) | `owner`, `manager`, `platform_admin` (escrita); `staff` (bloqueado escrita) | `product-invariants.test.ts`, `variant-invariants.test.ts`, `brl-currency.test.ts`, QA E2E `run-currency-hotfix-qa.mjs` | **IMPLEMENTADO E VALIDADO** | — |
| **Categorias do Catálogo** | Criação, edição, ordenação, slug e exclusão confirmada via `<dialog>` acessível | `/dashboard/retail/categorias` | `RetailCategoryManager` | `retail_categories`, `retail_product_categories` (`000008`) | `owner`, `manager`, `platform_admin` | `retail-schemas.test.ts`, QA visual & A11y | **IMPLEMENTADO E VALIDADO** | — |
| **Pedidos, Estoque & Frete** | Fluxo completo de pedido (solicitado → confirmado com baixa transacional → preparo → pronto → concluído/cancelado) e definição determinística de frete | `/dashboard/retail/pedidos`, `/dashboard/retail/pedidos/[id]` | `RetailOrdersTable`, `RetailOrderDetail`, `CurrencyInput`, `OrderInvariants` | `retail_orders`, `retail_order_items`, `retail_order_history` (`000011`–`000013`) | `owner`, `manager`, `staff` (operacional conforme RBAC), `platform_admin` | `order-invariants.test.ts`, `retail-orders-supabase-security.test.ts`, `retail-orders-xampp.test.ts` | **IMPLEMENTADO E VALIDADO** | — |
| **Vitrines Públicas, Sacola & Solicitação** | Lojas públicas nos templates Editorial e Experimental, catálogo, página de produto, sacola persistente e envio de pedido sem cobrança automática obrigatória | `/loja/[slug]`, `/loja/[slug]/produtos`, `/loja/[slug]/categoria/[categorySlug]`, `/loja/[slug]/produto/[productSlug]`, `/loja/[slug]/finalizar`, `/loja/[slug]/pedido/[orderNumber]` | `src/modules/retail/storefront/`, `StorefrontCartProvider`, `StorefrontCheckoutClient` | `retail_stores`, `retail_products`, `retail_carts`, `retail_cart_items`, `retail_orders` (`000010`–`000013`) | Visitante anônimo público | `retail-storefront.test.ts`, `storefront-schema.test.ts`, `fase6c-checkout-security.test.ts` | **IMPLEMENTADO E VALIDADO** | Personalização estrutural restrita a `platform_admin` em `/admin/sites`. |
| **Retail Payments & Payment Hub Core** | Link opaco (`/loja/[slug]/pagamento/[shareToken]`), Checkout Pro Sandbox, `PaymentProviderRegistry`, `PaymentProviderCapabilities` (22 flags), roteamento por modalidade (`retail_payment_routing_configs`), keyring/envelope `v2` com AAD de 6 campos, vínculo imutável `payment.connectionId`, RBAC `owner` e estornos | `/dashboard/retail/pagamentos`, `/dashboard/retail/pagamentos/[id]`, `/loja/[slug]/pagamento/[shareToken]`, `/api/webhooks/retail/payments/[provider]` | `RetailPaymentsTable`, `RetailPaymentDetail`, `retail-payment-service.ts`, `payment-provider-registry.ts`, `payment-capabilities.ts`, `payment-routing.ts`, `payment-historical-binding.ts`, `payment-crypto.ts` | `retail_payment_connections`, `retail_payment_routing_configs`, `retail_payments`, `retail_payment_attempts`, `retail_payment_events` (`000014`, `000016`/`000017` pendentes Staging) | `owner` + `platform_admin` gerenciam conexões/roteamento; `manager` opera cobranças/estornos; `staff` bloqueado | `payment-invariants-and-crypto.test.ts`, `payment-hub-*.test.ts`, `retail-payments-supabase-staging.test.ts` (4/4 Staging), `payment-hub-core-db.test.ts` | **SANDBOX** *(Core `02.2` implementado)* | Opera apenas em Sandbox com Mercado Pago Checkout Pro; OAuth PKCE (`02.3`), Pix/Cartão transparentes (`02.4`) e Pagar.me (`02.5`) seguem pendentes. |

---

## 3. Billing SaaS (`src/modules/billing/`)

| Funcionalidade | Finalidade | Rotas | Módulo / Componentes Principais | Entidades de Banco | Papéis Autorizados | Testes Existentes | Estado Objetivo | Limitações / Pendências |
|---|---|---|---|---|---|---|---|---|
| **Planos & Assinaturas Recorrentes SaaS** | Gestão de planos comerciais da DevEssent, contratação recorrente para empresas e portal do assinante (`Minha Assinatura`) | `/admin/comercial`, `/dashboard/assinatura`, `/api/webhooks/billing/[provider]` | `AdminBillingConsole`, `TenantSubscriptionPanel`, `BillingPlanService`, `BillingSubscriptionService`, `MercadoPagoBillingProvider` | `billing_plans`, `billing_subscriptions`, `billing_invoices`, `billing_invoice_attempts`, `billing_webhook_events` (`000015`) | Escrita exclusiva `platform_admin`; `owner` consulta assinatura e autoriza Sandbox | `billing-domain-and-security.test.ts`, `mercado-pago-official-sandbox.test.ts`, `billing-supabase-security.test.ts` (**2/2 Staging**) | **SANDBOX** | **TD-01 resolvido na Phase 01.1** com conta QA dedicada (`qa.admin@devessent-demo.com`). |
| **Contratos de Implantação 50/50** | Registro auditado de contrato de implantação (50% entrada + 50% saldo na entrega), confirmação de marcos e recebimentos manuais | `/admin/comercial` | `AdminBillingConsole`, `ImplementationContractService`, `BillingInvariants` | `implementation_contracts`, `implementation_installments`, `implementation_contract_history` (`000015`) | `platform_admin` | `billing-domain-and-security.test.ts`, `billing-supabase-security.test.ts` (**2/2 Staging**) | **IMPLEMENTADO E VALIDADO** | Controle financeiro manual (sem checkout automático). |

---

## 4. Interface, Responsividade, Navegação & PWA

| Funcionalidade | Finalidade | Rotas | Módulo / Componentes Principais | Entidades de Banco | Papéis Autorizados | Testes Existentes | Estado Objetivo | Limitações / Pendências |
|---|---|---|---|---|---|---|---|---|
| **Dashboard, App Shell & Temas Dark/Light** | Shell persistente com Sidebar/Topbar, QuickNav (`Ctrl+K`), tema Claro/Escuro/Sistema, KPIs reais e gráficos SVG interativos | `/dashboard/*`, `/admin/*` | `src/components/layout/`, `src/components/theme/`, `src/styles/platform-theme.css`, `/dashboard/page.tsx` | Leitura consolidada das entidades do tenant | Autenticado | `run-dashboard-approved-qa.mjs` (**PASS**, `/admin/comercial` validado), `commercial-maturity-polish.test.ts` | **IMPLEMENTADO E VALIDADO** | — |
| **Mobile Experience & Smooth Navigation** | Layout responsivo sem overflow (`320px` a `2560px`), drawer móvel, scroll vertical corrigido e transições suaves sem flashes | Todas as rotas internas e de autenticação | `src/components/layout/`, `src/components/ui/data-table.tsx` | N/A | Todos | `run-mobile-and-nav-qa.mjs` (`0px` overflow, `0%` diff desktop) | **IMPLEMENTADO E VALIDADO** | Homologação final em aparelhos físicos pendente (**TD-06**). |
| **PWA Instalável Online-First** | Manifesto, 13 ícones oficiais, Service Worker `2026-11-26-v1` estritamente online-first para rotas privadas, página `/offline` e prompt de atualização controlada | `/manifest.webmanifest`, `/offline`, `public/sw.js` | `src/app/manifest.webmanifest/route.ts`, `src/components/pwa/`, `public/sw.js`, `src/app/layout.tsx` | N/A | App interno (vitrines isoladas sem PWA) | `pwa-security-and-manifest.test.ts`, `run-pwa-qa.mjs` | **IMPLEMENTADO, VALIDAÇÃO PENDENTE** | Validado por emulação Playwright; validação física Android/iOS pendente (**TD-06**). |

---

## 5. Administração Global (`src/app/(platform)/admin/`)

| Funcionalidade | Finalidade | Rotas | Módulo / Componentes Principais | Entidades de Banco | Papéis Autorizados | Testes Existentes | Estado Objetivo | Limitações / Pendências |
|---|---|---|---|---|---|---|---|---|
| **Painel Central, Gestão de Empresas & Proprietários** | Visão executiva global, listagem/suspensão/reativação e criação atômica de empresa + proprietário inicial | `/admin`, `/admin/empresas`, `/admin/empresas/nova` | `TenantsManager`, `NewTenantForm`, RPC `create_tenant_with_owner` | `tenants`, `tenant_memberships`, `platform_admins` (`000001`–`000003`) | Exclusivo `platform_admin` | `api-security-audit.test.ts`, `commercial-maturity-polish.test.ts`, `run-final-visual-polish-qa.mjs` (`adminLogin.ok = true`) | **IMPLEMENTADO E VALIDADO** | — |
| **Console Técnico de Vitrines & Gateway Lojista** | Seleção de template (`editorial`/`experimental`), paleta/hero da vitrine pública e vínculo criptografado da conta Sandbox do lojista | `/admin/sites` | `SiteCustomizationManager` | `retail_stores`, `retail_payment_connections` (`000010`, `000014`) | Exclusivo `platform_admin` | `storefront-customization-permissions.test.ts`, `commercial-maturity-polish.test.ts` | **IMPLEMENTADO E VALIDADO** | Evolução dedicada prevista na Fase 4 (DevEssent Studio). |

---

## 6. Módulos Futuros / Subfases Planejadas
- **DevEssent Payment Hub (Fase 2):**
  - `02.1` — Arquitetura & Avaliação de Provedores: **CONCLUÍDA**
  - `02.2` — Payment Hub Core & Financial Foundation: **IMPLEMENTADO EM BRANCH LOCAL (`feat/payment-hub-core`)** *(migrations `000016`/`000017` aguardando autorização Staging)*
  - `02.3`–`02.7` — OAuth Lojistas, Checkout Transparente Pix/Cartão, Pagar.me v5, Conciliação Avançada/Estornos Assíncronos/`TD-02` e Homologação Final: **PLANEJADO**
- **DevEssent Identity Engine (Fase 3):** **PLANEJADO**
- **DevEssent Studio (Fase 4):** **PLANEJADO**
- **Commercial & Production Readiness / Piloto / Lançamento (Fases 5–8):** **PLANEJADO**
