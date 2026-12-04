# Segurança e Arquitetura de Webhooks — DevEssent Payment Hub

> **Subfases:** `02.1` (Auditoria) → **`02.2` (`paymentProviderRegistry`, `parseBoundedJson` Anti-DoS, `ts` 10/13 dígitos e resolução estrita por `payment.connectionId` implementados)**

---

## 1. Auditoria do Endpoint Atual

Arquivo existente: [`src/app/api/webhooks/retail/payments/[provider]/route.ts`](../src/app/api/webhooks/retail/payments/%5Bprovider%5D/route.ts)
- **Pontos fortes a preservar:**
  - `RateLimitService` aplicado por `${clientIp}:${providerName}` (`120 req/60s`, bloqueio `120s`);
  - Limite estrito de payload `MAX_WEBHOOK_BODY_BYTES = 64 * 1024` (checado no header `Content-Length` e por `TextEncoder.byteLength` real);
  - `Cache-Control: private, no-store, max-age=0`;
  - Processamento sempre seguido de **consulta autoritativa ao provedor** antes de chamar `reconcile_retail_payment_tx`;
  - Unicidade em banco via `uq_retail_payment_events_provider_ext_id (provider, external_event_id)`.
- **Limitações atuais para multiprovedor:**
  1. `ALLOWED_PROVIDERS` aceita apenas `"mercado_pago"` e `"xampp_sandbox"`;
  2. Roteamento atual depende de `query["tenant_id"]`/`order_id` na URL de notificação ou busca global `WHERE external_payment_id = ?`; sem isolamento por conexão, múltiplos provedores ou múltiplas contas ficariam ambíguos;
  3. Header parser lê apenas `"x-signature"` e `"x-request-id"` (insuficiente para `asaas-access-token`, `stripe-signature` ou HMAC da Pagar.me);
  4. `MercadoPagoSandboxProvider.validateWebhookNotification` aceita só timestamp em segundos (`10` dígitos), enquanto webhooks reais do MP também podem enviar 13 dígitos em milissegundos (já tratado corretamente em `MercadoPagoBillingProvider`).

---

## 2. Roteamento Seguro por Conexão (`§19`)

Na Subfase `02.2+`, evoluir mantendo retrocompatibilidade:
- **Nova rota recomendada por conexão:**
  `POST /api/webhooks/retail/payments/[provider]/[connectionPublicId]`
- **Rota legada preservada para Sandbox 6D:**
  `POST /api/webhooks/retail/payments/[provider]`

**Regra de isolamento:**
- `connectionPublicId` (UUID da tabela `retail_payment_connections`) + hash opaco/segredo específico daquela conexão determinam **exclusivamente no banco qual é o `tenant_id` e a `store_id`**.
- **Parâmetros enviados no corpo ou query pelo webhook (`tenant_id`, `metadata.tenant_id`, etc.) nunca escolhem livremente o tenant**: se informados e divergentes da conexão alvo ou da `external_reference` (`devessent:t:<tenant>:o:<order>:n:<num>`), a confirmação é **bloqueada com `rejected_divergence`**.

---

## 3. Matriz de Autenticação & Anti-Replay por Provedor

| Provedor | Mecanismo Oficial de Autenticação | Proteção Anti-Replay / Timestamp | Consulta Autoritativa Obrigatória Pós-Webhook |
|---|---|---|---|
| **Mercado Pago** | `x-signature` (`ts=...,v1=...`) + `x-request-id`; HMAC-SHA256 sobre manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` com `webhook_secret` da conexão (normalizando `ts` 10/13 dígitos) | Janela máxima `±300s` + deduplicação `external_event_id` | `GET /v1/payments/{id}` (ou Orders API) verificando `collector_id` === `seller_account_id` |
| **Pagar.me API v5** | Assinatura HMAC do payload enviada no cabeçalho do webhook validada com `timingSafeEqual` usando segredo configurado *(confirmar formato exato v5 no Sandbox antes da `02.5`)* | Verificação de idade do evento quando presente + `external_event_id` único | `GET /core/v5/orders/{id}` ou `GET /core/v5/charges/{id}` |
| **Efí Cobranças (Cartão)** | Payload POST traz apenas `notification` (token opaco efêmero) + secret/path token por conexão | Token efêmero só tem efeito se existir cobrança correspondente ao consultá-lo na API com OAuth daquela conexão | `GET /v1/notification/:token` usando `Client_Id`/`Client_Secret` da conexão |
| **Asaas (Pix Opcional)** | Header `asaas-access-token` comparado com `timingSafeEqual` contra segredo exclusivo (32–255 chars) armazenado cifrado por conexão *(jamais usar a API Key como webhook token)* | Idempotência pelo `event.id` único enviado no corpo | `GET /v3/payments/{id}` verificando status e `value` real |
| **Stripe Brasil** | `Stripe-Signature` (`t=...,v1=...`), HMAC-SHA256 sobre `${t}.${rawBody}` | Tolerância `±300s` no timestamp `t` + deduplicação `evt_...` | `GET /v1/payment_intents/{id}` / `GET /v1/charges/{id}` |

---

## 4. Pipeline Obrigatório de 7 Verificações Antes de Confirmar Venda

Nunca confiar exclusivamente no JSON recebido no webhook:

1. **Autenticação da origem:** assinatura HMAC ou token validado com `timingSafeEqual` + janela anti-replay;
2. **Idempotência de evento:** verificar `(provider, external_event_id)` em `retail_payment_events` (`ignored_duplicate` retorna HTTP `200` imediato);
3. **Resolução autoritativa da transação no provedor:** `provider.getTransaction(...)` usando exclusivamente a credencial descriptografada de `connection_id`;
4. **Verificação da conta recebedora (`seller_account_id`):** garante que o pagamento caiu na conta do lojista correto;
5. **Verificação de pedido e empresa (`tenant_id`, `order_id`, `external_reference`):** confirma vínculo canônico sem permitir mistura entre lojas;
6. **Verificação de valor e moeda (`amount_cents === retail_orders.total_cents` e `currency === "BRL"`):** diferenças disparam `rejected_divergence` e `divergence_alert`;
7. **Verificação de ambiente e transição (`assertEnvironmentMatch` + anti-regressão de status):** eventos fora de ordem após `paid`/`refunded` são logados como `ignored_out_of_order`; aprovações após cancelamento do pedido registram `LATE_APPROVAL_ON_CANCELLED_ORDER` sem rebaixar estoque automaticamente.

> [!NOTE]
> **Atualização Phase `02.3`:** Consulte [`SCOPED_WEBHOOKS_IMPLEMENTATION.md`](./SCOPED_WEBHOOKS_IMPLEMENTATION.md) para detalhes do endpoint escopado `/api/webhooks/retail/payments/[provider]/[connectionPublicId]`, verificação `query.data.id === body.data.id`, resolução `409 AMBIGUOUS_WEBHOOK_CONNECTION` e eventos `mp-connect` (`application.deauthorized`).
