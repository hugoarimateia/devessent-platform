# Merchant Connection Implementation (Phase 02.3)

## Visão Geral Arquitetural

A Phase 02.3 implementa a conexão assistida de conta recebedora do lojista (**Merchant Connection**) para o DevEssent Payment Hub sobre o núcleo estabelecido na Phase 02.2 (`000016`), com evolução aditiva de schema em [`20260301000018_retail_payment_merchant_connection.sql`](../../supabase/migrations/20260301000018_retail_payment_merchant_connection.sql).

### Princípios Estruturais Preservados

1. **Isolamento Total entre Domínios:**
   - Credenciais do App OAuth Retail (`MERCADO_PAGO_OAUTH_CLIENT_ID`, `MERCADO_PAGO_OAUTH_CLIENT_SECRET`, `MERCADO_PAGO_OAUTH_WEBHOOK_SECRET`, `MERCADO_PAGO_OAUTH_REDIRECT_URI`) são completamente isoladas das variáveis de Billing SaaS (`BILLING_MP_*`), verificadas em [`mercado-pago-oauth-config.ts`](../../src/modules/retail/payments/mercado-pago-oauth-config.ts).
2. **Compatibilidade Out-of-Order (`000016 -> 000018 -> 000017`):**
   - A migration `000018` é puramente aditiva e comutativa com a migration `000017` (`20260301000017_retail_payment_hub_enable_multiconnection.sql`), sem remover as constraints `retail_payment_connections_tenant_id_key` / `retail_payment_connections_store_id_key` e sem alterar a assinatura da função legada de 11 parâmetros `create_retail_payment_session_tx`.
3. **Preservação de Pagamentos Históricos:**
   - Cada pagamento histórico permanece vinculado a `connection_id` e `seller_account_id` gravados na criação da transação (`payment-historical-binding.ts`). Desconexões locais ou revogações remotas não apagam nem reatribuem transações antigas.
4. **Zero Exposição de Segredos no Cliente:**
   - Somente metadados públicos seguros (`publicId`, `authorizationState`, `sellerAccountId`, `sellerAccountLabel`, `credentialVersion`, datas e timestamps operacionais) transitam nas RPCs de leitura (`list_retail_payment_connections_v2_summary`) e nos componentes React em [`retail-merchant-connections-panel.tsx`](../../src/modules/retail/components/retail-merchant-connections-panel.tsx).

## Componentes Principais

- **Camada SQL & RLS (`000018`):**
  - Coluna pública imutável `public_id` (`^conn_[a-z0-9]{16,40}$`) protegida por constraint única e trigger `trg_retail_payment_connections_immutable_public_id`.
  - Colunas de ciclo de vida OAuth (`authorization_state`, `oauth_app_id`, `credential_version`, `refresh_lock_token`, `refresh_lock_expires_at`, `last_token_refresh_at`, `last_refresh_attempt_at`, `last_refresh_error_code`, `revoked_at`, `revocation_source`).
  - Tabela `public.retail_payment_oauth_states` com `FORCE ROW LEVEL SECURITY` e acesso restrito exclusivamente a `service_role`.
  - 7 RPCs: `list_retail_payment_connections_v2_summary` (`#variable_conflict use_column`), `claim_retail_payment_oauth_state_tx`, `finalize_retail_payment_oauth_state_tx`, `purge_expired_retail_payment_oauth_states_tx`, `acquire_retail_payment_token_refresh_lease_tx`, `complete_retail_payment_token_refresh_tx`, `mark_retail_payment_connection_revoked_tx`.
- **Camada de Serviço & Ações:**
  - [`merchant-oauth-service.ts`](../../src/modules/retail/services/merchant-oauth-service.ts)
  - [`retail-payment-service.ts`](../../src/modules/retail/services/retail-payment-service.ts)
  - [`retail-payment.actions.ts`](../../src/modules/retail/actions/retail-payment.actions.ts)
- **Rotas HTTP:**
  - `GET`/`POST` [`/api/retail/payments/mercado-pago/oauth/start`](../../src/app/api/retail/payments/mercado-pago/oauth/start/route.ts)
  - `GET` [`/api/retail/payments/mercado-pago/oauth/callback`](../../src/app/api/retail/payments/mercado-pago/oauth/callback/route.ts)
  - `POST` [`/api/webhooks/retail/payments/[provider]/[connectionPublicId]`](../../src/app/api/webhooks/retail/payments/[provider]/[connectionPublicId]/route.ts)
  - `POST` legada [`/api/webhooks/retail/payments/[provider]`](../../src/app/api/webhooks/retail/payments/[provider]/route.ts)
- **Interface Acessível (`/dashboard/retail/pagamentos`):**
  - Navegação em 3 abas (`Transações`, `Contas & integrações`, `Conciliação`) em [`retail-payments-workspace.tsx`](../../src/modules/retail/components/retail-payments-workspace.tsx) seguindo as diretrizes modernas WAI-ARIA Tabs (ativação manual, foco circulante, `aria-selected`, zero `aria-controls`, indicador não-cromático e compatibilidade Desktop/Mobile Dark/Light).
