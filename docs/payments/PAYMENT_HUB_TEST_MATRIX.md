# Matriz Obrigatória de Testes — DevEssent Payment Hub

> **Subfase:** `02.1` — Especificação dos Critérios de Validação (`§29`)  
> **Regra Absoluta:** Zero cobranças reais em cartão/Pix, zero credenciais de produção nos testes automatizados e manutenção integral de RLS e asserções de segurança.

---

## 1. Multiempresa, RLS & RBAC

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| Empresa A tenta usar `connection_id` pertencente à Empresa B em cobrança, consulta ou estorno | Integração SQL/RLS + Unitário Service | Rejeitado (`ForbiddenError` / `SELLER_ACCOUNT_MISMATCH`); descriptografia AES-256-GCM falha na AuthTag |
| Empresa A consulta `retail_payments`, `retail_payment_refunds` ou `retail_payment_routing_configs` da Empresa B | Integração Supabase Staging (client autenticado Empresa A) | Retorna `0` linhas sob `FORCE ROW LEVEL SECURITY` |
| Empresa A solicita estorno de pagamento da Empresa B | Integração + Server Action | Bloqueado (`PAYMENT_NOT_FOUND` / `FORBIDDEN`), nenhum request sai ao provedor |
| Usuário `manager` ou `staff` tenta conectar, desconectar, testar conexão OAuth/manual ou alterar roteamento | Unitário RBAC + Integração Server Action | `ForbiddenError` explícito (conexão restrita a `owner` e `platform_admin`) |
| Callback OAuth invocado por sessão autenticada diferente de `claims.actorUserId` ou tenant distinto de `claims.tenantId` | Unitário `verifySignedOAuthState` + Rota Callback | Rejeitado antes da troca do `code` no provedor; `nonce` não reutilizável (replay bloqueado) |

## 2. Fluxos de Pagamento, Retentativas & Modalidades

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| **Pix aprovado** (QR Code dinâmico + Copia e Cola + expiração real -> webhook -> confirmação) | Unitário Adapter + Integração + Playwright E2E Sandbox | Pedido atualizado atomicamente p/ `paid`; estoque confirmado preservado; QR exibido na vitrine sem redirecionar |
| **Pix pendente** (clique repetido antes da expiração) | Integração / Service | Reutiliza cobrança pendente válida sem duplicar cobrança no provedor |
| **Pix expirado** -> nova tentativa | Integração / Service | Tentativa 1 vai para `expired`; nova tentativa gera tentativa `#2` e novo QR Code válido |
| **Cartão aprovado** (à vista e parcelado `6x`) via token client-side | Unitário Adapter + E2E Sandbox | `card_token` validado; parcelas e `total_cents` conferidos no servidor; pedido -> `paid` |
| **Cartão recusado** (`rejected` / código de recusa) | Unitário + Integração | Tentativa `#1` registrada como `failed`; pedido permanece elegível para retry com nova chave de idempotência |
| **Cartão com desafio 3DS** (`requires_action` / `nextActionUrl`) | Unitário + E2E Sandbox | Status `processing`; redireciona/abre desafio e só confirma `paid` após webhook + consulta autoritativa |
| **Timeout / Falha de rede inconclusiva** | Unitário Mock Timeout + Service | **NÃO troca automaticamente de provedor**; consulta transação prévia pela mesma `idempotencyKey`/`externalReference` antes de nova tentativa |
| **Roteamento por modalidade** (Empresa com Pix MP + Cartão Pagar.me/Efí) + troca futura de provedor | Integração DB + Service | Pix usa MP, Cartão usa Pagar.me/Efí; após trocar configuração, estorno de venda antiga **continua usando `payment.connectionId` original** |

## 3. Webhooks & Conciliação

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| Assinatura HMAC inválida / `asaas-access-token` incorreto / timestamp fora da janela `±300s` | Unitário + Route Handler HTTP | HTTP `401`, log sem vazar segredo, estado do pagamento intacto |
| Evento duplicado (`external_event_id` repetido) | Integração `reconcile_retail_payment_tx` | HTTP `200`, `ignored_duplicate`, zero dupla contabilização |
| Evento atrasado / fora de ordem (`failed` ou `expired` após `paid`/`refunded`) | Integração | `ignored_out_of_order`; pagamento permanece `paid`/`refunded` |
| Aprovação tardia após cancelamento do pedido (`LATE_APPROVAL_ON_CANCELLED_ORDER`) | Integração | Grava `divergence_alert` e mantém estoque restituído intacto |
| Payload divergente em `amount_cents`, `currency`, `seller_account_id` ou `tenant_id` | Integração | `rejected_divergence`, bloqueio automático e criação de alerta |
| Identificador `external_payment_id` inexistente / conexão inexistente | Route Handler | HTTP `404` sem stack trace |
| Conciliação real vs estimada (`provider_fee_cents`, `net_amount_cents`, `fee_source`) | Unitário + UI | UI mostra valores reais quando `provider_reported` e sinaliza `Estimado`/`Indisponível` quando ausentes |

## 4. Estornos & Disputas

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| Estorno integral e estorno parcial + múltiplos estornos sucessivos até 100% | Integração + Service + `CurrencyInput` | Atualiza `refunded_amount_cents`, muda para `partially_refunded` e depois `refunded` |
| Estorno acima do saldo restante (inclusive com outro estorno `pending` em paralelo) | Integração Concorrência | Bloqueado (`INVALID_REFUND_AMOUNT`) por lock `FOR UPDATE` |
| Estorno solicitado por `staff` ou usuário de outro tenant | Unitário RBAC + Integração | Bloqueado (`ForbiddenError`) |
| Chargeback / disputa (`in_mediation` / `charged_back`) | Unitário Mapper + Integração | Pagamento vai para `disputed`/`chargeback`, alerta exibido e novo checkout no pedido bloqueado |

## 5. Interface (Desktop, Mobile, PWA, Temas Dark/Light)

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| Fluxo completo vitrine (Pix QR + Cartão + share link) em Dark/Light e viewports `360px`–`1920px` | Playwright E2E | `overflowX = 0`, contraste acessível, botões `>= 44px` no mobile |
| Central `Contas & Roteamento` + `Conciliação` + modal de estorno (`CurrencyInput` + `<ConfirmationDialog>`) | Playwright E2E | Sem regressão visual no Dashboard (`0%` diff no `1672×941`), navegação suave preservada |
| Ações condicionadas a `capabilities` (ex.: ocultar parcelamento em provedor sem suporte) | Componente / Playwright | Botões indisponíveis não são renderizados |

## 6. Segurança, Zod/Anti-DoS & PWA

| Caso de Teste | Camada | Resultado Esperado |
|---|---|---|
| Resposta PostgREST / HTML / JSON do painel e da vitrine após conectar contas | Integração Supabase + Playwright | **Zero** vazamento de `access_token`, `secret_key`, `refresh_token`, `webhook_secret` ou `code_verifier` |
| Submissão pública ou webhook com payload > limite (64 KB), profundidade > 8 ou arrays Zod > `.max()` | Unitário + `vitest` Segurança | HTTP `413` / `400` rejeitado antes de cripto/provedor |
| Inspeção de código/payloads garantindo zero PAN/CVV trafegando em rotas Next/Workers | Unitário / E2E Interceptor | Nenhum campo de número completo de cartão ou CVV enviado a endpoints DevEssent |
| Inspeção de Cache Storage / Service Worker (`public/sw.js`) após navegar checkout Pix e painel financeiro | Playwright PWA Audit | **0 URLs** de `/api/*`, `/dashboard/*` ou `/loja/*` cacheadas; offline exibe `/offline` sem reenviar cobranças |
