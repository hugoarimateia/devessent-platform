# Tutorial Oficial — Configuração do Aplicativo Mercado Pago OAuth (DevEssent Retail)

> [!IMPORTANT]
> **Separação Obrigatória de Aplicativos:** O aplicativo Mercado Pago descrito neste guia é **exclusivo do módulo Retail (recebimentos dos lojistas)**. **Nunca** reutilize o `BILLING_MP_APPLICATION_ID`, `BILLING_MP_ACCESS_TOKEN` ou `BILLING_MP_WEBHOOK_SECRET` (destinados às assinaturas SaaS da DevEssent) na configuração do Retail.

## 1. Criar Aplicativo Dedicado no Portal Mercado Pago Developers

1. Acesse [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app) com a conta controladora da integração DevEssent Retail.
2. Clique em **Criar aplicação** e informe um nome identificador específico (ex.: `DevEssent Retail Hub (Staging)`).
3. Em **Qual tipo de pagamento você vai integrar?**, selecione **Pagamentos online**.
4. Em **Qual produto você está integrando?**, selecione **Checkout Pro** (compatível com as capacidades implementadas nesta etapa e preparatório para evoluções futuras).
5. Caso solicitado o modelo de integração OAuth / Marketplace, habilite **OAuth 2.0 (conectar contas de vendedores)** com uso de **PKCE (`S256`)** habilitado na aplicação.

## 2. Configurar URLs de Redirecionamento (Redirect URI)

Na aba **Configurações gerais / URLs de redirecionamento** do aplicativo criado:

- **Staging:**
  ```text
  https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback
  ```
- **Desenvolvimento local (opcional, apenas quando autorizado localmente):**
  ```text
  http://localhost:3005/api/retail/payments/mercado-pago/oauth/callback
  ```

> [!CAUTION]
> O servidor aplica validação estrita (`parseRedirectUri`): URLs fora de HTTPS (exceto `http://localhost` / `http://127.0.0.1` em ambiente não produtivo) ou com path diferente de `/api/retail/payments/mercado-pago/oauth/callback` são recusadas em fail-closed.

## 3. Configurar Webhooks (Assinatura HMAC + Eventos de Aplicação)

Na aba **Webhooks** do aplicativo Retail no portal do Mercado Pago:

1. **Modo de Teste / Sandbox:** aponte para a URL de Staging ou endpoint escopado conforme o fluxo:
   - Pagamentos escopados gerados pela plataforma por loja enviam automaticamente `notification_url` com formato:
     `https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago/conn_<connectionPublicId>`
   - Para eventos globais de aplicativo (**`mp-connect`**: `application.authorized` / `application.deauthorized`), configure na aba Webhooks do aplicativo a URL base:
     `https://devessent-platform-staging.devessent.workers.dev/api/webhooks/retail/payments/mercado_pago`
2. Selecione os tópicos:
   - `payment` (Pagamentos)
   - Eventos de integração / `mp-connect` (`application.authorized`, `application.deauthorized`)
3. Copie a **Chave secreta (Webhook Secret)** gerada no painel do aplicativo Retail e guarde exclusivamente no cofre de variáveis como `MERCADO_PAGO_OAUTH_WEBHOOK_SECRET`.

## 4. Criar Usuários de Teste Sandbox (`test_user`)

Em ambientes não produtivos (`MERCADO_PAGO_OAUTH_SANDBOX_MODE=true`), a plataforma bloqueia automaticamente contas reais (`SANDBOX_REAL_ACCOUNT_BLOCKED`):

1. No painel do Mercado Pago Developers, acesse **Contas de teste**.
2. Crie uma conta de teste de **Vendedor** (Brasil / `MLB`).
3. Crie uma segunda conta de teste de **Comprador** (Brasil / `MLB`) caso vá testar fluxos completos no Checkout Pro Sandbox.
4. Ao clicar em **Conectar minha conta Mercado Pago** no painel `/dashboard/retail/pagamentos?tab=contas`, faça login no Mercado Pago utilizando **exclusivamente a conta de teste de Vendedor**.

## 5. Variáveis de Ambiente Server-Only Necessárias

Após obter as credenciais do aplicativo Retail (`CLIENT_ID`, `CLIENT_SECRET` e `WEBHOOK_SECRET`), configure apenas nos arquivos privados locais/staging ou via `pnpm cf:secrets:staging` no momento autorizado pelo proprietário:

```env
MERCADO_PAGO_OAUTH_ENABLED=true
MERCADO_PAGO_OAUTH_CLIENT_ID=<APP_ID_DO_APP_RETAIL>
MERCADO_PAGO_OAUTH_CLIENT_SECRET=<CLIENT_SECRET_DO_APP_RETAIL>
MERCADO_PAGO_OAUTH_WEBHOOK_SECRET=<CHAVE_SECRETA_WEBHOOK_DO_APP_RETAIL>
MERCADO_PAGO_OAUTH_REDIRECT_URI=https://devessent-platform-staging.devessent.workers.dev/api/retail/payments/mercado-pago/oauth/callback
MERCADO_PAGO_OAUTH_SANDBOX_MODE=true
```

## 6. Checklist Pré-Ativação no Staging

- [ ] Migrations `000018` (e, quando autorizado no Gate 5, `000017`) aplicadas no Supabase Staging.
- [ ] `MERCADO_PAGO_OAUTH_ENABLED=true` e `MERCADO_PAGO_OAUTH_SANDBOX_MODE=true` configurados no Worker Staging sem expor valores em `wrangler.jsonc`.
- [ ] Nenhuma chave `BILLING_MP_*` compartilhada com `MERCADO_PAGO_OAUTH_*`.
- [ ] Teste completo com vendedor `test_user` verificando `/users/me` (`site_id = MLB`, tag `test_user`).
