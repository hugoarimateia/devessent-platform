# Arquitetura de Conexão de Contas Financeiras do Lojista

> **Subfases:** `02.1` (Especificação) → `02.2` (`RBAC owner`, `000016`, `testConnection()`, roteamento) → **`02.3` (Implementada na branch `feat/payment-hub-merchant-connection`: OAuth PKCE `S256`, `retail_payment_oauth_states`, refresh lease, `public_id` / webhooks escopados & UI em abas — ver [`MERCHANT_CONNECTION_IMPLEMENTATION.md`](./MERCHANT_CONNECTION_IMPLEMENTATION.md) e [`MERCADO_PAGO_OAUTH_SETUP.md`](./MERCADO_PAGO_OAUTH_SETUP.md))**

---

## 1. Evolução de RBAC para Conexões Financeiras

Hoje, [`retail-permissions.ts`](../src/modules/retail/permissions/retail-permissions.ts#L34) restringe `manage_payment_connections` exclusivamente a `["platform_admin"]` para proteger a fase inicial de Sandbox. Na evolução do Payment Hub:

- **`owner` (Proprietário da Empresa):** passa a ser **autorizado** para conectar/reconectar/testar/desconectar contas financeiras de sua empresa e configurar o roteamento Pix/Cartão e parcelamento.
- **`platform_admin`:** mantido para suporte assistido, auditoria e provisionamento de demonstração em Staging, sem acessar nem reutilizar credenciais entre empresas.
- **`manager`:** continua operando pedidos, links de pagamento, frete, conciliação e estornos (`manage_retail_payments`), mas **não altera credenciais nem conta recebedora**.
- **`staff`:** acesso financeiro bloqueado.

---

## 2. Modalidade A — OAuth 2.0 + PKCE (`S256`) (Mercado Pago & Stripe Connect)

O proprietário autoriza o aplicativo oficial da DevEssent no portal do provedor, sem manipular manualmente tokens secretos.

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Proprietário (owner)
  participant App as DevEssent Server Action
  participant DB as PostgreSQL (retail_payment_oauth_states)
  participant Prov as Provedor (MP / Stripe)

  Owner->>App: Clica "Conectar Mercado Pago"
  App->>App: Gera PKCE (S256) + nonce + HMAC state
  App->>DB: Persiste nonce single-use + code_verifier_encrypted (TTL 10 min)
  App-->>Owner: Redireciona p/ URL de autorização (state + code_challenge + redirect_uri)
  Owner->>Prov: Autentica na própria conta e concede consentimento
  Prov-->>App: Callback HTTPS (?code=...&state=...)
  App->>App: Confirma sessão do mesmo owner + tenant ativo + verifySignedOAuthState()
  App->>DB: Consome atomicamente nonce (single-use, não expirado, mesmo actorUserId & tenantId)
  App->>Prov: POST /oauth/token (code + code_verifier + client_secret da plataforma)
  Prov-->>App: access_token, refresh_token, expires_in, user_id, public_key
  App->>Prov: GET /users/me (verificação autoritativa de conta/país/sandbox vs prod)
  App->>DB: Criptografa tokens com AES-256-GCM (AAD vinculado a tenant+store+conn) e salva status="connected"
  App-->>Owner: Exibe conta conectada mascarada + escopos + validade
```

### Controles Inegociáveis de Segurança OAuth
1. **Redirect URI estrita e exata por ambiente:** cadastrada em allowlist fixa (`NEXT_PUBLIC_APP_URL/api/payments/oauth/[provider]/callback`); nunca aceita `redirect_uri` dinâmico de query string.
2. **State HMAC + `nonce` single-use em banco:** estende [`payment-crypto.ts`](../src/modules/retail/payments/payment-crypto.ts#L136-L210) (que já assina `tenantId`, `storeId`, `actorUserId`, `codeChallenge`, `exp`) persistindo `nonce` em `retail_payment_oauth_states` para impedir replay dentro da janela de 10 minutos.
3. **Validação cruzada de sessão:** o callback exige usuário autenticado, verifica se `sessionUser.id === claims.actorUserId`, se ainda possui role `owner` (ou `platform_admin`) no `claims.tenantId` e se o ambiente da conta conectada (`test_user` vs produção) corresponde ao ambiente permitido do deploy.
4. **Identificação da conta autorizada:** obriga retorno de `seller_account_id` autoritativo via API do provedor (ex.: `user_id` / `collector_id` em `GET /users/me`). Se duas lojas distintas conectarem intencionalmente a mesma conta jurídica do mesmo dono, o sistema alerta no painel e mantém cada linha de conexão criptograficamente isolada por `tenant_id`.
5. **Expiração, Renovação e Revogação:**
   - Persistir `token_expires_at` e `refresh_token_encrypted`;
   - Quando `token_expires_at - now < 7 dias` (ou em HTTP `401` isolado), executar refresh com lock otimista/transacional gravando novos tokens cifrados;
   - Ao desconectar: tentar revogação no provedor (quando existir endpoint), limpar `*_encrypted`, marcar `status = "disconnected"` e manter o registro de metadados para integridade referencial de pagamentos históricos (`ON DELETE RESTRICT`).

---

## 3. Modalidade B — Credenciais Manuais Seguras (Pagar.me v5, Efí Cobranças, Asaas)

Para provedores que autenticam diretamente por chaves da conta do lojista sem OAuth multi-app compatível com o modelo direto:

| Provedor | Credenciais Armazenadas (Server-Side) | Campo Público Permitido no Browser |
|---|---|---|
| **Pagar.me API v5** | `secret_key` (`sk_test_*` / `sk_*`), `webhook_secret` | `public_key` / `encryption_key` (`pk_*`) + rótulo da conta |
| **Efí Bank — API Cobranças (Cartão)** | `client_id`, `client_secret`, `notification_secret` | Identificador de conta (`account_id` / payee code para `payment-token-efi`) |
| **Asaas (Pix Opcional)** | `api_key` (`$aact_*`), `webhook_auth_token` (32–255 chars) | Nenhum segredo privado; rótulo e ambiente |

### Regras de Proteção de Credenciais Manuais
1. **Write-Only UI:** após salvar, o banco **nunca** devolve o token completo à UI nem ao PostgREST (`retail_payment_connections` mantém zero policies `SELECT`). O painel exibe apenas máscara segura (ex.: `••••••••9f2a`), ambiente e timestamp de `last_verified_at`.
2. **Teste de Conexão Não Financeiro (`testConnection()`):** antes de ativar `status = "connected"`, o servidor executa consulta read-only autenticada no provedor (ex.: `GET /users/me` no MP, consulta cadastral/saldo/conta no Pagar.me/Asaas/Efí) validando credencial e ambiente (**nunca realiza cobrança de R$ 0,01 ou R$ 1,00 para testar**).
3. **Bloqueio Fail-Closed de Ambiente:** credenciais reais são rejeitadas em Staging/Sandbox (`assertSandboxOnlyMode`); credenciais de Sandbox são rejeitadas em Produção futura.

---

## 4. Granularidade & Roteamento por Modalidade (§17)

### Granularidade Recomendada: **Por Loja (`retail_stores`)**
Atualmente cada empresa (`tenant`) possui 1 loja (`retail_stores`) vinculada 1:1. Modelar conexões e roteamento por `store_id` + `tenant_id` evita complexidade prematura hoje e permite expansão natural se houver múltiplas vitrines/unidades por empresa no futuro.

### Roteamento por Modalidade (`retail_payment_routing_configs`)
Cada loja define explicitamente:
- `pix_connection_id` *(nullable FK -> `retail_payment_connections`)* — ex.: Mercado Pago (`0,99%`) ou Pagar.me (`0,99%`) ou Asaas (`R$ 1,99` opcional);
- `card_connection_id` *(nullable FK -> `retail_payment_connections`)* — ex.: Efí Cobranças (`3,49%` D+30) ou Pagar.me (`4,19%` D+2) ou Mercado Pago (`3,98%` D+30);
- *(Opcional futuro)* `pix_high_ticket_threshold_cents` + `pix_fallback_connection_id` caso o lojista opte por Asaas Pix apenas acima de `R$ 201,01`;
- `max_installments` (`1..12` ou `1..21` limitado pelo provedor de cartão selecionado), `interest_payer_policy` (`buyer_pays` vs `merchant_absorbs` conforme capacidades do provedor).

> [!IMPORTANT]
> **Imutabilidade Histórica Obrigatória (§17):**
> Toda linha criada em `retail_payments` grava permanentemente **`connection_id`**, `provider`, `environment` e `seller_account_id`. Alterar o provedor ativo em `retail_payment_routing_configs` afeta **exclusivamente novas cobranças**. Consultas, webhooks, conciliações e estornos de pagamentos existentes usam **sempre `retail_payments.connection_id`**.
