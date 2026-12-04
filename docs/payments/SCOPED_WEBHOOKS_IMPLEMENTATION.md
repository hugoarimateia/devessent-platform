# Scoped Webhooks & mp-connect Deauthorization (Phase 02.3)

## 1. Rotas de Webhook Suportadas

1. **Rota Escopada por Conexão (Preferencial):**
   - `POST /api/webhooks/retail/payments/[provider]/[connectionPublicId]`
   - Validação de parâmetro `connectionPublicId`: regex estrita `^conn_[a-z0-9]{16,40}$` (rejeita com HTTP `400 INVALID_CONNECTION_SCOPE` caso inválido).
   - Novos checkouts emitidos via `createCheckoutSessionInternal` passam a incluir o endpoint escopado utilizando o `public_id` imutável da conexão quando disponível.
2. **Rota Legada Compatível:**
   - `POST /api/webhooks/retail/payments/[provider]`
   - Mantém compatibilidade com sessões já emitidas pré-000018 (via query/referência externa) e atua também como receptor para eventos globais de aplicativo `mp-connect`.
   - Quando múltiplas conexões ativas tornam a resolução ambígua sem escopo, retorna HTTP `409 AMBIGUOUS_WEBHOOK_CONNECTION` (`ConflictError`).

## 2. Hardening Compartilhado (`webhook-route-handler.ts`)

Ambas as rotas compartilham [`webhook-route-handler.ts`](../../src/modules/retail/payments/webhook-route-handler.ts):

- **Streaming Byte Limit:** `readBoundedRequestBody(request, 65536)` aborta leitura incrementalmente ao ultrapassar 64 KB (`413 PAYLOAD_TOO_LARGE`).
- **Structural Bounds (`GHSA-mrhx-c7xc-m3w5` mitigation):** `parseBoundedJson` valida profundidade (`maxDepth: 8`), quantidade máxima de chaves (`maxKeys: 100`) e tamanho de arrays (`maxArrayLength: 50`) antes de qualquer manipulação adicional.
- **Headers de Segurança:** `Cache-Control: private, no-store, max-age=0` em todas as respostas (sucesso e erro).
- **Rate Limiting:** `RATE_LIMIT_POLICIES.retailPaymentWebhook` isolado por provedor, escopo/legado e IP.

## 3. Validação Criptográfica e Eventos `mp-connect`

- O provider [`MercadoPagoSandboxProvider`](../../src/modules/retail/payments/providers/mercado-pago-sandbox.provider.ts) valida:
  - Presença dos cabeçalhos `x-signature` e `x-request-id`.
  - Bloqueio fail-closed para `live_mode === true` em Sandbox (`ForbiddenError`).
  - Prevenção de divergência `query["data.id"] !== body.data.id` (`WEBHOOK_DATA_ID_MISMATCH`).
  - Assinatura HMAC-SHA256 sobre o manifest oficial `id:<lowercase data.id>;request-id:<x-request-id>;ts:<ts>;` com janela de timestamp configurável.
- **Eventos `mp-connect` (`application.deauthorized` / `application.authorized`):**
  - Verificados usando exclusivamente `MERCADO_PAGO_OAUTH_WEBHOOK_SECRET` (via `resolveMercadoPagoAppWebhookSecret()`, jamais usando segredo de Billing).
  - Em `application.deauthorized`, localiza as conexões OAuth afetadas pelo `user_id` (`sellerUserId`) e invoca `mark_retail_payment_connection_revoked_tx` com `p_source = 'provider_webhook'`, revogando tokens e roteamento sem afetar histórico de pedidos/pagamentos.
- **Deduplicação Compartilhada:**
  - Todas as entregas (via rota escopada ou legada) compartilham a chave única `(provider, external_event_id)` em `public.retail_payment_events`, registrando agora também `connection_id` e `webhook_route_scope` (`scoped_connection`, `legacy_provider`, `app_oauth_event`, `internal`).
