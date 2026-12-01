# Contrato Multiprovedor & Capacidades — DevEssent Payment Hub

> **Subfases:** `02.1` (Especificação) → **`02.2` (Implementado no Core — sem Pix/Cartão transparentes ainda)**  
> **Arquivo Real:** [`src/modules/retail/payments/payment-capabilities.ts`](../../src/modules/retail/payments/payment-capabilities.ts), [`payment-provider-registry.ts`](../../src/modules/retail/payments/payment-provider-registry.ts) e [`payment-provider.interface.ts`](../../src/modules/retail/payments/payment-provider.interface.ts)

---

## 1. Evolução da Arquitetura Multiprovedor (§9)

A arquitetura aproveita o contrato `RetailPaymentProvider`, `PaymentInvariants` e `RetailPaymentService`, introduzindo:
1. **`PaymentProviderCapabilities`:** matriz declarativa de capacidades reais de cada provedor/adapter;
2. **`PaymentProviderRegistry`:** resolução centralizada por identificador do provedor e validação de capacidade antes do despacho;
3. **Separação clara entre métodos obrigatórios e opcionais por capacidade** (ex.: se o provedor não suporta `creditCardTransparent` ou `oauthMerchantConnect`, o contrato nunca força emulação artificial).

---

## 2. Contrato de Capacidades (`PaymentProviderCapabilities`) (§10)

```ts
export interface PaymentProviderCapabilities {
  pixTransparent: boolean;            // Emite QR Code dinâmico + Copia e Cola nativo
  creditCardTransparent: boolean;     // Processa cartão tokenizado dentro da vitrine
  hostedCheckoutFallback: boolean;    // Suporta link/preferência hospedada redirecionada
  installments: boolean;              // Suporta parcelamento configurável no cartão
  maxInstallments: number;            // Ex.: 12 (MP/Efí), 21 (Pagar.me), 1 (quando N/D)
  clientSideTokenization: boolean;    // Tokenização sem PAN/CVV no backend DevEssent
  threeDSecure: boolean;              // Suporta desafio 3DS / autenticação adicional emissor
  fullRefund: boolean;                // Estorno total via API
  partialRefund: boolean;             // Estorno parcial via API
  cancelPending: boolean;             // Cancelamento explícito de cobrança ainda não paga
  paymentQuery: boolean;              // Consulta ativa autoritativa por externalPaymentId
  explicitExpiration: boolean;        // Expiração determinística configurada na criação
  webhooks: boolean;                  // Notificação assíncrona webhook
  reconciliationFeeDetails: boolean;  // API expõe taxa exata + líquido na transação
  settlementDateReporting: boolean;   // API expõe data prevista/real de liquidação
  chargebackNotifications: boolean;   // Evento/webhook explícito de disputa/chargeback
  oauthMerchantConnect: boolean;      // OAuth 2.0 (+ PKCE) por lojista
  oauthTokenRefresh: boolean;         // Renovação programática via refresh_token
  sandboxApi: boolean;                // Ambiente Sandbox oficial testável sem dinheiro real
  directCloudflareFetch: boolean;     // Funciona via fetch() nativo sem mTLS dinâmico/SDK Node
}
```

### Tabela Verdade por Provedor (Auditoria `2026-11-30`)

| Capacidade | Mercado Pago | Pagar.me v5 | Efí Cobranças *(Cartão)* | Asaas *(Somente Pix)* | Stripe Brasil |
|---|:---:|:---:|:---:|:---:|:---:|
| `pixTransparent` | Sim | Sim | Não *(API Pix separada mTLS)* | Sim | Sim *(T+2)* |
| `creditCardTransparent` | Sim | Sim | Sim | **Bloqueado (PCI)** | Sim |
| `installments` / `max` | Sim / `12` | Sim / `21` | Sim / `12` | Bloqueado | Limitado BR *(pendente)* |
| `clientSideTokenization` | Sim (`Bricks`) | Sim (`tokenizecard.js`) | Sim (`payment-token-efi`) | **Não** | Sim (`Elements`) |
| `threeDSecure` | Sim | Sim | Sim | N/A | Sim |
| `fullRefund` / `partialRefund` | Sim / Sim | Sim / Sim | Sim / Pendente homol. | Sim / Sim (Pix) | Sim / Sim |
| `cancelPending` | Sim | Sim | Sim (`cancelCharge`) | Sim (`DELETE /v3/payments`) | Sim |
| `reconciliationFeeDetails` | Sim (`/v1/payments/{id}`) | Sim (`charges`/`payables`) | Parcial *(validar Sandbox)* | Sim (`netValue`) | Sim (`BalanceTx`) |
| `settlementDateReporting` | Sim (`money_release_date`) | Sim (`payables`) | Parcial *(validar Sandbox)* | Sim (`estimatedCreditDate`) | Sim (`available_on`) |
| `chargebackNotifications` | Sim | Sim | Sim | Sim | Sim |
| `oauthMerchantConnect` / `Refresh` | Sim / Sim | Não *(chaves diretas)* | Não *(Client Credentials próprio)* | Não *(API Key própria)* | Sim (`Connect Std`) |
| `directCloudflareFetch` | **Sim** | **Sim** | **Sim (Cartão)** / **Não (Pix mTLS)** | **Sim** | **Sim** |

**Regra de UI (§10):** o painel e a vitrine consultam `capabilities` da conexão selecionada; ações não suportadas (ex.: oferecer parcelamento em provedor sem `installments`, ou botão de estorno parcial sem `partialRefund`) **não são renderizadas**.

---

## 3. Contrato Evolutivo `RetailPaymentProvider`

Mantém retrocompatibilidade com os métodos existentes de [`payment-provider.interface.ts`](../src/modules/retail/payments/payment-provider.interface.ts) e adiciona portas claras por capacidade:

- **`getCapabilities(): PaymentProviderCapabilities`**
- **`testConnection(creds): Promise<ConnectionVerificationResult>`** — valida titularidade sem executar cobrança (ex.: `GET /users/me` no MP, consulta segura equivalente nos demais).
- **`createPixCharge?(input: CreatePixChargeInput): Promise<CreatedPixCharge>`** — retorna `externalPaymentId`, `qrCodePayload` (Copia e Cola), `qrCodeBase64` ou `qrCodeImageUrl`, `expiresAt`, `providerRawStatus`.
- **`createCardCharge?(input: CreateCardChargeInput): Promise<CreatedCardCharge>`** — aceita exclusivamente `cardToken` gerado client-side + `installments` + `paymentMethodId`/`brand`, retorna status inicial (`paid`, `processing`, `requires_action` com `nextActionUrl` para 3DS, ou `failed`).
- **`createPaymentSession(input)`** — preservado para Checkout Pro Sandbox e fallback hospedado.
- **`getTransaction(...)` / `reconcilePayment(...)` / `validateWebhookNotification(...)` / `cancelPayment(...)` / `requestRefund(...)`** — preservados e enriquecidos com `feeCents`, `netAmountCents`, `feeSource`, `settlementExpectedAt`, `settledAt`, `providerRawStatus`, `providerRawStatusDetail`.

---

## 4. Segurança Monetária & Fronteira do Adapter (§15)

1. Internamente, toda a DevEssent opera exclusivamente em **centavos inteiros (`INTEGER`)** e aritmética exata de string/`BigInt` ([`brl-currency.ts`](../src/lib/currency/brl-currency.ts), `CurrencyInput`, `ProductInvariants`, `BillingInvariants`).
2. **O comprador nunca define o valor cobrado.** O servidor recupera `subtotal_cents + shipping_fee_cents - discount_cents = total_cents` diretamente de `retail_orders` bloqueado com `FOR UPDATE`.
3. Conversões para decimais em reais (ex.: Mercado Pago `Number((cents / 100).toFixed(2))` ou Asaas float) ou preservação em centavos inteiros (Pagar.me `amount: cents`, Stripe `amount: cents`, Efí `value: cents`) ocorrem **exclusivamente dentro de cada adapter**.
4. Na volta (resposta síncrona ou consulta autoritativa pós-webhook), toda resposta do provedor é reconvertida em centavos inteiros e comparada estritamente com `retail_payments.amount_cents` e `retail_payments.currency`. **Qualquer divergência bloqueia a confirmação automática e grava `divergence_alert`** — jamais altera o valor do pedido silenciosamente.

---

## 5. Falhas, Timeouts e Regra Anti-Duplicidade em Retentativas (§18)

| Classe de Falha | Exemplos | Ação Permitida | Ação Proibida |
|---|---|---|---|
| **Definitiva (Pré-envio ou Recusa Clara)** | Saldo/limite negado (`cc_rejected_*`), token de cartão inválido, erro `400/422` determinístico antes de gerar cobrança | Exibir erro ao comprador, permitir nova tentativa com **novo `idempotencyKey`** (novo `attempt_number`) | Reaproveitar token de cartão já consumido |
| **Credencial Expirada / Revogada** | HTTP `401/403` do provedor ao tentar operar | Tentar `refreshOAuthToken` uma vez (se OAuth com `refresh_token` válido); se falhar, marcar conexão como `expired`/`error` e alertar proprietário | Cair silenciosamente para outro provedor ou conta DevEssent |
| **Inconclusiva (Resultado Desconhecido)** | `AbortSignal.timeout(10s)`, falha de rede, HTTP `500/502/503/504`, erro após envio da requisição | Gravar tentativa em estado `processing`/`unknown_outcome`; consultar `reconcilePayment(externalReference / externalPaymentId)` ou aguardar webhook antes de liberar nova cobrança | **PROIBIDO trocar automaticamente para outro provedor após falha inconclusiva** ou disparar cobrança sem `X-Idempotency-Key` |
| **Rate Limit (`429`)** | Throttling temporário do provedor | Respeitar `Retry-After` sem duplicar intenção (`idempotencyKey` preservada) | Loop agressivo de retries |

**Chave de idempotência durável por tentativa:** `<env>:<tenantPrefix>:<orderId>:att<attemptNumber>:<clientNonce>` limitada a regex segura `^[A-Za-z0-9_:-]{16,128}$` e vinculada em `uq_retail_payment_attempts_idempotency`.
