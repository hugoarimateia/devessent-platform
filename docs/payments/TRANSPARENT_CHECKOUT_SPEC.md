# Especificação de Checkout Transparente & Interface Futura do Payment Hub

> **Subfase:** `02.1` — Experiência da Vitrine & Central Financeira (`§14`, `§23`)  
> **Restrição:** Especificação documental apenas; preservação integral da identidade visual aprovada (Sora/Inter, Dark/Light, Mobile Experience, Smooth Navigation, Final Visual Polish, `CurrencyInput`).

---

## 1. Arquitetura do Checkout Transparente Definitivo (§14)

O comprador conclui o pagamento dentro das rotas públicas existentes (`/loja/[slug]/pedido/[orderNumber]` e `/loja/[slug]/pagamento/[shareToken]`) após confirmação comercial do pedido (e definição de frete quando `delivery_mode = 'delivery'`), preservando todas as regras da Fase 6D em [`PaymentInvariants`](../src/modules/retail/domain/payment-invariants.ts).

### A. Fluxo Definitivo — Pix Transparente

```mermaid
sequenceDiagram
  autonumber
  actor Buyer as Comprador (Vitrine)
  participant UI as Storefront Checkout UI
  participant Action as Server Action (Rate Limit)
  participant Service as RetailPaymentService
  participant Prov as Adapter Pix (MP / Pagar.me / Asaas)
  participant DB as PostgreSQL (Supabase)

  Buyer->>UI: Escolhe "Pix" e confirma pagamento
  UI->>Action: createTransparentPixPaymentAction(token, idempotencyKey)
  Action->>Service: Verifica elegibilidade + resolve pix_connection_id do roteamento
  Service->>DB: Trava pedido (FOR UPDATE) e recupera total_cents exato
  Service->>Prov: createPixCharge(amountCents, externalReference, expiresAt, idempotencyKey)
  Prov-->>Service: externalPaymentId, qrCodePayload, qrCodeBase64, expiresAt
  Service->>DB: Grava retail_payments + attempt + evento (status="pending")
  Service-->>UI: Retorna apenas QR Code, Copia e Cola, valor e expiração real
  UI-->>Buyer: Renderiza QR Code + botão "Copiar código Pix" + contagem regressiva real
  Prov->>Service: Webhook assinado (/api/webhooks/retail/payments/[provider]/[connId])
  Service->>Prov: Consulta autoritativa GET /payment/{id}
  Service->>DB: reconcile_retail_payment_tx() atômico -> status="paid"
  UI->>Action: Polling controlado (ou refresh manual) confirma status="paid"
```

1. Caso o comprador clique novamente em "Pagar com Pix" com pedido ainda elegível e sessão `pending` não expirada no mesmo valor e provedor, o servidor **reaproveita a cobrança Pix ativa** em vez de gerar múltiplos QR Codes concorrentes.
2. O prazo exibido na tela usa exatamente `pix_expires_at` retornado/acordado com o provedor.

### B. Fluxo Definitivo — Cartão de Crédito Tokenizado

```mermaid
sequenceDiagram
  autonumber
  actor Buyer as Comprador (Vitrine)
  participant SDK as SDK Client-Side do Provedor (Bricks / tokenizecard.js / payment-token-efi)
  participant UI as Storefront Checkout UI
  participant Action as Server Action (Rate Limit)
  participant Prov as Adapter Cartão (MP / Pagar.me / Efí Cobranças)
  participant DB as PostgreSQL

  Buyer->>UI: Escolhe "Cartão de Crédito" e vê parcelas permitidas (derivadas no servidor)
  UI->>SDK: Inicializa com public_key / account_id do lojista (ZERO segredo privado)
  Buyer->>SDK: Digita PAN, validade, CVV e escolhe parcelas (ex.: 3x)
  SDK->>Prov: Tokeniza cartão diretamente do navegador -> provedor
  Prov-->>SDK: card_token de uso único + brand + last4
  UI->>Action: submitTransparentCardPaymentAction(token, cardToken, installments, payerDoc, idempotencyKey)
  Action->>DB: Valida elegibilidade do pedido e trava total_cents + regra de parcelamento no servidor
  Action->>Prov: createCardCharge(cardToken, amountCents, installments, externalReference, idempotencyKey)
  alt Aprovado ou Em Processamento
    Prov-->>Action: status="paid"|"processing", taxas/liquidação (se disponíveis)
    Action->>DB: Persiste estado via reconcile_retail_payment_tx()
    Action-->>UI: Confirmação ou aviso de processamento + reconciliação via webhook
  else Desafio 3DS / Emissor Exigido
    Prov-->>Action: status="processing", nextActionUrl (3DS Challenge)
    Action-->>UI: Direciona para janela/iframe 3DS seguro do emissor + retorno monitorado
  else Recusado
    Prov-->>Action: status="failed" (failureCode sanitizado)
    Action->>DB: Registra tentativa recusada; pedido continua elegível para nova tentativa
    Action-->>UI: Mensagem clara sem expor códigos sensíveis internos
  end
```

---

## 2. Segurança de Cartão e Responsabilidade PCI DSS (§14)

- **Regra Absoluta:** nenhum servidor Next.js, Cloudflare Worker, log, banco PostgreSQL ou Analytics da DevEssent **pode receber, processar, transitar ou armazenar** número completo do cartão (PAN), CVV/CVC ou senha bancária.
- **Níveis PCI DSS aplicáveis conforme mecanismo client-side:**
  - **SAQ-A (Menor Escopo):** quando todos os inputs de cartão vivem em `iframe` hospedado pelo provedor (ex.: **Mercado Pago Payment Brick / Card Brick**, **Stripe Elements**).
  - **SAQ-A-EP:** quando o formulário HTML reside no domínio da loja e o JavaScript do provedor (`tokenizecard.js` da Pagar.me ou `payment-token-efi` da Efí) coleta/tokeniza diretamente dos inputs para o domínio do provedor. Exige CSP estrita (`script-src` apenas para scripts oficiais permitidos, `form-action` controlada, zero inline scripts maliciosos, SRI quando aplicável e proteção contra DOM tampering — *motivo adicional pelo qual Asaas Cartão sem JS client-side foi eliminado*).
- **Parcelamento & Antifraude:** parcelas exibidas ao comprador são calculadas exclusivamente no backend em centavos inteiros; o frontend envia apenas o número de parcelas escolhido e o backend revalida contra `max_installments` configurado pelo lojista.

---

## 3. Proposta de Interface Futura do Payment Hub (§23)

Aproveita integralmente as rotas existentes sem criar módulos redundantes, respeitando o Design System oficial (Sora/Inter, tokens `bg-surface`, `border-surface-border`, `text-accent`, Dark & Light, responsividade `320px–2560px`, `<ConfirmationDialog>` acessível e `CurrencyInput`).

### A. Evolução em `/dashboard/retail/pagamentos`
Reorganizar o cabeçalho da tela existente (`src/app/(tenant)/dashboard/retail/pagamentos/page.tsx`) com abas limpas e acessíveis (`role="tablist"`):

1. **Aba `Transações` *(existente preservada)*:** KPIs reais, barra `<search>`, filtros por status/método/provedor e tabela de pagamentos (`RetailPaymentsTable` + detalhe `/dashboard/retail/pagamentos/[id]`).
2. **Aba `Conciliação` *(nova na `02.6`)*:** total bruto, taxas informadas pelo provedor (`provider_reported`) vs estimadas (com badge explícito `Estimado` quando aplicável), líquido esperado, estornos, valores a liberar vs liberados e divergências.
3. **Aba `Contas & Roteamento` *(nova para `owner` na `02.3`)*:**

```text
+----------------------------------------------------------------------------------+
| Pagamentos & Recebimentos · Ateliê Demonstrativo                                 |
| [ Transações ]   [ Conciliação ]   [ Contas & Roteamento ]                       |
+----------------------------------------------------------------------------------+
| ALERTA DE REGRA: Os valores vão direto para a conta da sua empresa. A DevEssent  |
| não retém nem intermedia o saldo das suas vendas.                                |
+----------------------------------------------------------------------------------+
| 1. CONTAS CONECTADAS                                                             |
|  +----------------------------------+  +--------------------------------------+  |
|  | Mercado Pago     [Conectado · OAuth] | Pagar.me API v5    [Não conectado]  |  |
|  | Conta: ••••4821 · Ambiente: Sandbox | Parcelamento até 21x · Pix 0,99%     |  |
|  | Pix: Sim · Cartão (Bricks): Sim     | [ Conectar com chaves de API ]       |  |
|  | Válido até: 29/05/2027              |                                      |  |
|  | [Testar conexão] [Reconectar] [Sair]| (Ver também: Efí Cartão / Asaas Pix) |  |
|  +----------------------------------+  +--------------------------------------+  |
+----------------------------------------------------------------------------------+
| 2. ROTEAMENTO POR MODALIDADE DE PAGAMENTO                                        |
|  Pix na vitrine:      [ Mercado Pago (0,99% D+0) v ]  [x] Ativo no checkout      |
|  Cartão na vitrine:   [ Mercado Pago (D+30*)     v ]  [x] Ativo no checkout      |
|  Máximo de parcelas:  [ Até 6x v ]   Juros: [ Comprador assume (recomendado) v ] |
|  *Dica de economia: prazos de liberação (D+0/D+14/D+30) são definidos no painel |
|   da sua conta Mercado Pago e reduzem a tarifa à vista de 4,98% para 3,98%.      |
|                                                         [ Salvar configuração ]  |
+----------------------------------------------------------------------------------+
| 3. HISTÓRICO DE ALTERAÇÕES DE CONEXÃO E ROTEAMENTO (AuditLog filtrado)           |
+----------------------------------------------------------------------------------+
```

### B. Referência em `/dashboard/retail/configuracoes`
Exibir um cartão resumido de **Meios de Pagamento da Loja** com o provedor ativo por modalidade e botão direto para `/dashboard/retail/pagamentos?tab=roteamento` (evitando duplicar formulários sensíveis em duas telas).
