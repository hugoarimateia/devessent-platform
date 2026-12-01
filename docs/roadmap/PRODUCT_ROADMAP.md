# Roadmap Oficial do Produto & Diagnóstico Preparatório (Payment Hub)

> **Baseline atual:** Final da Phase 01.1 — `origin/chore/v1-technical-consolidation` (candidata `v1.0.0-rc.1` aguardando confirmação final pós-homologação física PWA)  
> **Regra de escopo:** As fases 2 a 8 listadas abaixo representam trabalho futuro **ainda não implementado**.

---

## 1. Roadmap Oficial (Fases 0 a 8)

### Fase 0 — Finalização Visual & Maturidade Comercial de UI *(Concluída)*
- Identidade visual definitiva (Astro/Horizonte, Sora & Inter, Dark & Light) — `e001f5c` → `3b32263`.
- Mobile Experience (scroll vertical e responsividade) & Smooth Navigation (App Shell persistente) — `b26ba8d`.
- PWA instalável, Manifesto, Ícones oficiais e Service Worker `2026-11-26-v1` online-first — `aa4c071`.
- Final Visual Polish & Commercial UI Maturity — `797450c`.
- Hotfix Crítico de Inputs Monetários (`CurrencyInput` + parser inteiro `BigInt`) — `e734b5d`.

### Fase 1 — Technical Consolidation & Stable Baseline V1.0 *(Finalizada na Phase 01.1; Tag RC1 Aguarda Confirmação)*
- Auditoria de Git, branches, segredos, dependências e Cloudflare Workers Staging (`origin/chore/v1-technical-consolidation`).
- Consolidação documental central (`README.md`, `CHANGELOG.md`, `TECHNICAL_DEBT.md`, `docs/roadmap/*`, `docs/operations/*`).
- Regularização da conta QA dedicada (`qa.admin@devessent-demo.com`), aprovação integral das suítes (`143` unitários, `6/6` integração real Staging, `5` suítes QA Playwright), backup remoto no GitHub (`origin/chore/v1-technical-consolidation`) e preparação da tag candidata `v1.0.0-rc.1` (criação/publicação condicionada à homologação física PWA `TD-06` e confirmação final do proprietário).
- Critério de entrada verificado para a Fase 2: **nenhuma vulnerabilidade crítica/alta explorável em runtime bloqueia o início do Payment Hub**; todos os novos schemas Zod da Fase 2 deverão declarar limites `.max()` explícitos em coleções (`TD-02`).

### Fase 2 — DevEssent Payment Hub *(Em Andamento — Subfase `02.2` Concluída em Branch Local)*
- **`02.1` *(Concluída)*:** Auditoria técnica e financeira (`docs/payments/`), comparação de provedores e plano sequencial `02.2`–`02.7`.
- **`02.2` *(Implementada em `feat/payment-hub-core`; migrations `000016`/`000017` aguardando autorização remota)*:** `PaymentProviderRegistry`, `PaymentProviderCapabilities` (22 flags), evolução `RetailPaymentProvider` (`testConnection()`), hardening criptográfico (`v2` + keyring + AAD 6 campos + remoção de fallback `SERVICE_ROLE_KEY`), correção de vínculo histórico `payment.connectionId`, modelo multi-conexão + `retail_payment_routing_configs` e RBAC `owner`.
- **`02.3`–`02.7` *(Planejadas)*:** Onboarding OAuth 2.0 + PKCE e UI de conexões (`02.3`), Pix e Cartão transparentes (`02.4`), segundo provedor Pagar.me API v5 (`02.5`), conciliação de taxas/`retail_payment_refunds`/migração `zod` v4 (`TD-02`) (`02.6`) e homologação completa (`02.7`).

### Fase 3 — DevEssent Identity Engine *(Planejada)*
- Suporte estruturado a identidade padrão DevEssent, identidade híbrida e identidade personalizada por empresa.
- Extração assistida de cores, referências visuais e geração de paletas Dark e Light acessíveis.
- Tokens por empresa com pré-visualização, versionamento e restauração instantânea ao padrão.

### Fase 4 — DevEssent Studio *(Planejada)*
- Central técnica avançada de vitrines em `/admin/sites` (acesso exclusivo do administrador global).
- Exportação de kits de desenvolvimento, documentação de integração e suporte a personalização externa.
- Preview controlado, versionamento por vitrine, publicação individualizada e rollback por vitrine.

### Fase 5 — Commercial Readiness *(Planejada)*
- Provisionamento operacional padronizado de clientes, gestão comercial avançada e fluxos completos de contratação.
- Consolidação comercial de implantação 50/50, mensalidades, planos, rotinas de suporte e onboarding/homologação de clientes.

### Fase 6 — Production Readiness *(Planejada)*
- Auditoria completa de segurança para produção, adequação LGPD, migração de dependências críticas/altas (`zod` v4, `next`/`vinext`).
- Provisionamento de projeto Supabase de Produção dedicado (Plano pago com backups automatizados e PITR), monitoramento, testes de carga/performance e separação estrita de ambientes Staging vs Produção.

### Fase 7 — Projeto Piloto *(Planejada)*
- Implantação acompanhada da primeira empresa real em ambiente controlado.
- Validação comercial ponta a ponta, coleta de feedback e correções dirigidas.

### Fase 8 — Lançamento Comercial *(Planejada)*
- Publicação oficial do ambiente de Produção, operação comercial contínua, aquisição de clientes, SLA de suporte e evolução sustentada.

---

## 2. Auditoria Preparatória para o DevEssent Payment Hub (Fase 2)

Esta auditoria descreve **exclusivamente** o que existe hoje no código-fonte e o que precisará ser construído na especificação dedicada da Fase 2.

### A. Separação Financeira Estrita (Preservar Sem Misturar)

| Domínio | Destinatário Financeiro | Módulo Atual | Entidades Principais (`000014` / `000015`) |
|---|---|---|---|
| **Receita DevEssent (Billing SaaS)** | Conta da própria software house **DevEssent** | `src/modules/billing/` | `billing_plans`, `billing_subscriptions`, `billing_invoices`, `implementation_contracts`, `implementation_installments` |
| **Receita do Lojista (Retail Payments)** | Conta recebedora isolada de **cada empresa cliente** | `src/modules/retail/payments/` | `retail_payment_connections`, `retail_payments`, `retail_payment_attempts`, `retail_payment_webhook_events` |

### B. O que Já Existe e Pode Ser Reaproveitado

1. **Contratos de Provedor Desacoplados:**
   - Retail Payments: interface `RetailPaymentProvider` (`src/modules/retail/payments/payment-provider.interface.ts`) com métodos para criação de sessão (`createPaymentSession`), consulta autoritativa (`fetchPaymentStatus`), validação de assinatura de webhook (`validateWebhookNotification`) e estorno confirmado (`requestRefund`). Implementações existentes: `mercado-pago-sandbox.provider.ts` e `xampp-sandbox.provider.ts`.
   - Billing SaaS: interface `BillingProvider` (`src/modules/billing/providers/billing-provider.interface.ts`) e adaptador `MercadoPagoBillingProvider` (`src/modules/billing/providers/mercado-pago-billing.provider.ts`) com verificação fail-closed `/users/me`, `preapproval` e ordenação temporal de webhooks.
2. **Cofre Criptográfico de Credenciais por Empresa:**
   - `src/modules/retail/payments/payment-crypto.ts` (AES-256-GCM com `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`) protegendo credenciais do lojista, que jamais são retornadas via PostgREST ou ao navegador do lojista.
3. **Infraestrutura Transacional e Segurança de Webhook:**
   - Idempotência via `retail_payment_webhook_events` / `billing_webhook_events`, alertas de divergência (`divergenceAlert`, `LATE_APPROVAL_ON_CANCELLED_ORDER`), links opacos de pagamento (`/loja/[slug]/pagamento/[shareToken]`) e rota dedicada por provedor (`/api/webhooks/retail/payments/[provider]` e `/api/webhooks/billing/[provider]`).
4. **Precisão Monetária Padronizada:**
   - Todo o sistema já opera com valores inteiros em centavos no PostgreSQL + parser exato `BigInt` (`src/lib/currency/brl-currency.ts`).

### C. O que Precisará Ser Desenvolvido na Fase 2 (Não Implementado)

1. **Factory / Registry Multi-Provedor Unificado:** evolução do despacho hoje restrito a `mercado_pago` (Sandbox) / `xampp` para roteamento dinâmico por provedor ativo da loja (ex.: Asaas, Efí Bank, Stripe).
2. **Pix Transparente & Cartão Transparente:** criação de endpoints e UI de checkout nativo na vitrine para QR Code / Copia e Cola Pix e tokenização segura de cartão no cliente (PCI-safe), além do Checkout Pro redirecionado atual.
3. **Onboarding / OAuth de Lojistas:** fluxo assistido ou OAuth 2.0 (conforme provedor escolhido) para conectar contas de recebimento com validação automática, em complemento ao cadastro manual atual em `/admin/sites`.
4. **Política de Tarifas & Split/Repasse (se aplicável ao modelo comercial):** modelagem explícita antes da ativação de produção comercial.
5. **Testes & Chaves Isoladas por Provedor:** suíte contratual por adaptador garantindo o mesmo nível fail-closed e idempotência de webhooks já conquistado na Fase 6D/6E.2C.
