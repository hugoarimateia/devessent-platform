# OAuth Token Lifecycle & Concurrency Protection (Phase 02.3)

## 1. Fluxo Authorization Code + PKCE (`S256`) Single-Use

1. **Início (`startMercadoPagoAuthorization`):**
   - Exige permissão `manage_store_payment_connections` (`owner` / `platform_admin`) e tenant `active`.
   - Gera par PKCE (`codeVerifier` com entropia criptográfica e `codeChallenge = base64url(sha256(verifier))`), criptografa o `codeVerifier` com AES-256-GCM usando campo AAD dedicado (`oauth_pkce_verifier`).
   - Cria `state` assinado via HMAC-SHA256 com validade de 600 segundos (`MP_OAUTH_STATE_TTL_SECONDS`) e persiste apenas hashes SHA-256 (`state_hash`, `nonce_hash`) na tabela `public.retail_payment_oauth_states` (`FORCE RLS`, `service_role` only).
   - Redireciona para `https://auth.mercadopago.com.br/authorization` com `code_challenge_method=S256` e `platform_id=mp`.
2. **Retorno (`handleMercadoPagoCallback`):**
   - Rate-limited por IP; valida bounds do query string sem armazenar ou ecoar parâmetros brutos na UI.
   - Revalida usuário autenticado, correspondência opcional do cookie de tenant ativo, permissão atual e claims HMAC do `state`.
   - Executa claim atômico single-use (`claim_retail_payment_oauth_state_tx`): garante uso único do `state` mesmo sob corrida/replay.
   - Troca o `code` + `code_verifier` em `POST https://api.mercadopago.com/oauth/token` (incluindo `test_token: true` em sandbox) e confirma identidade em `GET https://api.mercadopago.com/users/me` (`site_id === "MLB"` + tag `test_user`).
   - Criptografa `access_token` e `refresh_token` com contexto AAD canônico (`tenantId`, `storeId`, `connectionId`, `provider`, `environment`, `field`) mantendo escrita no formato `PAYMENT_VAULT_WRITE_FORMAT=v1` quando configurado, enquanto suporta leitura transparente de V1 e V2.

## 2. Renovação Preventiva com Lease Durável e Proteção Inconclusiva

- **Janela preventiva:** `MP_TOKEN_REFRESH_SAFETY_WINDOW_MS = 7 dias`. Quando o `token_expires_at` está dentro da janela (ou sob `forceRefresh`), `ensureFreshOAuthAccessToken` aciona renovação segura.
- **Lock distribuído no PostgreSQL:**
  - `acquire_retail_payment_token_refresh_lease_tx` adquire lease temporário (`refresh_lock_token`, `refresh_lock_expires_at`) e altera `authorization_state` para `'refresh_in_progress'`.
  - Requisições concorrentes recebem `action: "wait"`, aguardam brevemente e reutilizam o novo `access_token` já rotacionado (`outcome: "reused_after_peer_refresh"`) sem disparar dupla troca de `refresh_token`.
- **Commit Otimista com `credential_version`:**
  - `complete_retail_payment_token_refresh_tx` exige `p_lock_token` e `p_expected_version` exatos (`REFRESH_VERSION_CONFLICT` em caso de divergência).
- **Falhas Inconclusivas (`refresh_inconclusive`):**
  - Como o `refresh_token` do Mercado Pago é de uso único por rotação, erros transitórios em voo (timeout, HTTP 5xx, falha de rede) **não sobrescrevem nem apagam** o `access_token_encrypted`/`refresh_token_encrypted` existentes. O estado passa para `refresh_inconclusive` para diagnóstico seguro ou nova autorização, preservando trilha auditável.
- **Rejeição Permanente (`reauthorization_required`):**
  - Respostas como `invalid_grant` / HTTP 400/401 permanentes durante refresh marcam `authorization_state = 'reauthorization_required'` e bloqueiam novas cobranças até nova autorização do lojista.

## 3. Desconexão Local vs. Revogação Remota

| Cenário | Origem | Função SQL | Estado Resultante | Pagamentos Históricos |
| --- | --- | --- | --- | --- |
| Desconexão pelo lojista/admin no painel | `merchant_local` / `admin_local` | `deactivate_retail_payment_connection_tx` | `status='disconnected'`, `authorization_state='disconnected_local'` | Preservados integralmente |
| Revogação direta no Mercado Pago (`mp-connect`) | `provider_webhook` | `mark_retail_payment_connection_revoked_tx` | `status='disconnected'`, `authorization_state='revoked_remote'`, limpa tokens & roteamento | Preservados integralmente |
| Token rejeitado em operação (`401`/`403`) | `provider_rejected` | `mark_retail_payment_connection_revoked_tx` | `status='disconnected'`, `authorization_state='reauthorization_required'`, limpa tokens & roteamento | Preservados integralmente |
