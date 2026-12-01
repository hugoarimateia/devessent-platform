# DevEssent Payment Hub — Visão Geral Arquitetural

> **Status:** Fundacao Core Implementada (`Phase 02.2`) · Arquitetura de Referencia (`Phase 02.1`)  
> **Baseline:** `feat/payment-hub-core` (ramificada de `cf5a41b` / `65f38b78e0e990d3c379620e6773dc29adecac06`)  
> **Documento Complementar Implementado:** [PAYMENT_HUB_CORE_IMPLEMENTATION.md](./PAYMENT_HUB_CORE_IMPLEMENTATION.md)

---

## 1. Propósito Comercial e Princípio Inegociável

O **DevEssent Payment Hub** transforma o módulo atual **Retail Payments** (`src/modules/retail/payments/`) em uma camada financeira multiprovedor para as vitrines comerciais da DevEssent Platform, permitindo que cada estabelecimento cliente:

1. Conecte sua **própria conta financeira** (OAuth 2.0 + PKCE ou credenciais seguras por API);
2. Receba **diretamente** os valores das vendas sem intermediação ou custódia financeira pela DevEssent;
3. Opere **Pix transparente** (QR Code dinâmico e Copia e Cola com expiração real dentro da vitrine) e **cartão de crédito tokenizado** com parcelamento;
4. Escolha **provedores distintos por modalidade** quando tecnicamente suportado (ex.: Pix no Mercado Pago ou Pagar.me a `0,99%` + Cartão em Efí Cobranças a `3,49%` D+30, ou stack unificado Pagar.me / Mercado Pago);
5. Acompanhe conciliação, taxas informadas vs estimadas, liquidações, estornos totais/parciais e disputas/chargebacks com isolamento multiempresa estrito.

> [!CAUTION]
> **Separação Financeira Obrigatória (Domínio A vs Domínio B):**
> - **Domínio A — Billing SaaS (`src/modules/billing/`, migration `000015`):** receita própria da software house DevEssent (planos, assinaturas recorrentes, contratos de implantação 50/50, `/admin/comercial`, `/dashboard/assinatura`, `/api/webhooks/billing/[provider]`). Permanece **completamente separado**.
> - **Domínio B — Retail Payments / Payment Hub (`src/modules/retail/`, migration `000014`):** recebimentos comerciais pertencentes exclusivamente às empresas clientes (`/dashboard/retail/pagamentos`, `/loja/[slug]/pagamento/[shareToken]`, `/api/webhooks/retail/payments/[provider]`).
> - Credenciais de ambos os domínios **jamais** podem ser compartilhadas, reutilizadas ou roteadas entre si.

---

## 2. Posicionamento na Arquitetura Existente

A evolução aproveita integralmente a fundação já validada na Fase 6D (`20260301000014_retail_payments_and_financial_governance.sql`), `payment-crypto.ts`, `PaymentInvariants`, `RetailPaymentService`, `CurrencyInput` / `brl-currency.ts` e o padrão de verificação autoritativa e idempotência de `BillingProvider` — **sem criar uma segunda arquitetura financeira concorrente**.

```mermaid
flowchart TB
  subgraph Storefront["Vitrine Pública (/loja/[slug])"]
    Checkout["Checkout Transparente (Pix QR / Copia e Cola + Cartão Tokenizado)"]
  end

  subgraph TenantAdmin["Painel da Loja (/dashboard/retail/pagamentos)"]
    HubUI["Central do Payment Hub (Contas, Roteamento por Modalidade, Conciliação e Estornos)"]
  end

  subgraph DomainB["Domínio B — Retail Payment Hub (Server-Side Only)"]
    Service["RetailPaymentService (Orquestração + Idempotência + Auditoria)"]
    Routing["Tenant Routing & Capabilities Gate"]
    Registry["PaymentProviderRegistry"]
    Vault["PaymentVault AES-256-GCM (Keyring + AAD por Tenant/Loja/Conexão)"]
  end

  subgraph Adapters["Adapters Específicos (HTTP fetch + AbortSignal.timeout)"]
    MP["MercadoPagoAdapter (OAuth PKCE · Orders/Payments API · Bricks)"]
    PG["PagarmeV5Adapter (API Key · Orders/Charges · tokenizecard.js)"]
    EFI["EfiCardAdapter [Futuro Opcional] (Cobranças Cartão Sem mTLS · payment-token-efi)"]
    ASAAS["AsaasPixAdapter [Futuro Opcional] (Pix High-Ticket > R$ 201)"]
  end

  subgraph DomainA["Domínio A — Billing SaaS (Intocado / Isolado)"]
    Billing["MercadoPagoBillingProvider + billing_* + /api/webhooks/billing/[provider]"]
  end

  Checkout --> Service
  HubUI --> Service
  Service --> Routing --> Registry
  Service --> Vault
  Registry --> MP
  Registry --> PG
  Registry --> EFI
  Registry --> ASAAS
```

---

## 3. Síntese das Decisões da Subfase 02.1

- **Provedor Primário Existente:** **Mercado Pago** (evoluir de Checkout Pro Sandbox para OAuth PKCE do lojista + Pix transparente + Checkout Bricks / Orders API + redução de prazo D+0 → D+30 no painel do lojista).
- **Segundo Provedor Full-Stack Recomendado (`§30`):** **Pagar.me API v5** (Plano Essencial: Pix `0,99%` D+0, Cartão à vista `4,19%` D+1/D+2, até 21x, tokenização client-side PCI-safe via `tokenizecard.js`, antifraude Stone incluso, aceite MEI/PJ, 100% compatível com Cloudflare Workers via `fetch()`).
- **Especialistas Modais (Opcional Pós-02.5):**
  - **Efí Bank — API Cobranças (Cartão apenas):** `3,49%` à vista (D+30), `3,99%` 2–6x sem antecipação, tokenização `payment-token-efi`, **sem mTLS** (compatível com Workers). *API Pix da Efí exige mTLS `.p12`/`.pem` por lojista e é incompatível com Worker monolítico sem Workers for Platforms / proxy mTLS externo.*
  - **Asaas:** **eliminado para cartão transparente** na DevEssent pois `POST /v3/creditCard/tokenizeCreditCard` exige `access_token` privada server-side, trazendo PAN/CVV para os servidores da DevEssent (escopo PCI SAQ-D). Útil apenas como **especialista opcional de Pix para tickets `> R$ 201,01`** (`R$ 1,99` fixo) ou checkout hospedado redirecionado.
- **Não há cobranças reais, OAuth completo ou novos provedores operacionais nesta subfase (`02.2`).** A Phase `02.2` entregou o **Payment Hub Core** (`PaymentProviderRegistry`, `PaymentProviderCapabilities`, hardening criptográfico `v2` + Keyring, correção do vínculo imutável `payment.connectionId`, roteamento `retail_payment_routing_configs`, evolução RBAC `owner` e migrations Expand-and-Contract `000016`/`000017` pendentes de autorização remota). As subfases `02.3` a `02.7` seguem sequencialmente.

---

## 4. Índice da Documentação (`docs/payments/`)

| Documento | Escopo Principal |
|---|---|
| [CURRENT_IMPLEMENTATION_AUDIT.md](./CURRENT_IMPLEMENTATION_AUDIT.md) | Auditoria completa do Retail Payments, Billing SaaS, contratos `RetailPaymentProvider`/`BillingProvider` e Mercado Pago atual |
| [PROVIDER_COMPARISON.md](./PROVIDER_COMPARISON.md) | Avaliação técnica/comercial dos 5 provedores, fontes oficiais (`2026-11-30`), matriz ponderada e recomendação do 2º provedor |
| [COMMERCIAL_FEE_ANALYSIS.md](./COMMERCIAL_FEE_ANALYSIS.md) | Taxas padrão vs promocionais vs negociáveis, simulações exatas (R$ 20–500 × 50–1.000 vendas) e alavancas do Mercado Pago |
| [PAYMENT_PROVIDER_CONTRACT.md](./PAYMENT_PROVIDER_CONTRACT.md) | Contratos comuns, `PaymentProviderCapabilities` (18 flags), `PaymentProviderRegistry`, falhas inconclusivas e segurança monetária |
| [MERCHANT_CONNECTION_ARCHITECTURE.md](./MERCHANT_CONNECTION_ARCHITECTURE.md) | OAuth 2.0 + PKCE vs credenciais manuais, RBAC (`owner`), roteamento Pix/Cartão e vínculo imutável por transação |
| [TRANSPARENT_CHECKOUT_SPEC.md](./TRANSPARENT_CHECKOUT_SPEC.md) | Fluxos definitivos Pix e Cartão tokenizado (PCI-safe), 3DS e especificação visual da futura UI no Payment Hub |
| [WEBHOOK_SECURITY.md](./WEBHOOK_SECURITY.md) | Autenticação HMAC/token por provedor, anti-replay, idempotência, verificação ativa de 7 pontos e roteamento |
| [PAYMENT_STATE_MACHINE.md](./PAYMENT_STATE_MACHINE.md) | Status normalizados (`created`..`chargeback`), transições válidas, eventos fora de ordem e pagamentos tardios |
| [FINANCIAL_RECONCILIATION.md](./FINANCIAL_RECONCILIATION.md) | Bruto, taxas (`provider_reported` vs `estimated`), líquido, prazos, estornos parciais/totais e chargebacks |
| [PAYMENT_SECURITY_REQUIREMENTS.md](./PAYMENT_SECURITY_REQUIREMENTS.md) | Hardening AES-256-GCM (`payment-crypto.ts`), impactos de Zod/TD-02, segurança PWA online-first e matriz de ambientes |
| [CLOUDFLARE_COMPATIBILITY.md](./CLOUDFLARE_COMPATIBILITY.md) | Compatibilidade Workers (`wrangler.jsonc` / `vinext`), Web Crypto, timeout e análise detalhada mTLS da Efí Bank |
| [PAYMENT_HUB_IMPLEMENTATION_PLAN.md](./PAYMENT_HUB_IMPLEMENTATION_PLAN.md) | Proposta de evolução do banco (PostgreSQL/RLS) e plano detalhado das subfases `02.2` a `02.7` |
| [PAYMENT_HUB_TEST_MATRIX.md](./PAYMENT_HUB_TEST_MATRIX.md) | Matriz obrigatória de testes automatizados (Multiempresa, Pagamentos, Webhooks, Estornos, UI e Segurança) |
