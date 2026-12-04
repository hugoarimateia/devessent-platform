# DevEssent Payment Hub Core — Especificação Implementada (Phase 02.2)

> **Branch:** `feat/payment-hub-core` (ramificada de `cf5a41b` / `feat/payment-hub-architecture-assessment`)  
> **Escopo:** Fundação arquitetural, criptográfica, transacional, RBAC, multi-conexão e roteamento por modalidade do domínio **Retail Payments** (`src/modules/retail/`).  
> **Isolamento:** Domínio **Billing SaaS** (`src/modules/billing/`) intocado e completamente separado. Nenhum provedor futuro (`pagarme`, `efi_card`, `asaas_pix`, `stripe`) está operacional ainda; OAuth e checkout transparente definitivo permanecem planejados para as subfases `02.3` e `02.4`.

---

## 1. Visão Arquitetural Implementada

```mermaid
flowchart TB
  Actions["Retail Payment Actions / API Webhooks\n(RateLimitService + Anti-DoS parseBoundedJson)"]
  Perms["RetailPermissionService\n(owner + platform_admin p/ conexões e roteamento;\nmanager/staff bloqueados de credenciais)"]
  Service["RetailPaymentService\n(Orquestração + Idempotência + Vínculo Histórico)"]
  Routing["PaymentRouting (payment-routing.ts)\nFonte Única: retail_payment_routing_configs\n(Pix · Cartão · Checkout Hospedado · Sem Failover)"]
  History["HistoricalBindingGuard\n(payment-historical-binding.ts)\nExige payment.connectionId imutável"]
  Registry["PaymentProviderRegistry\n(MercadoPagoSandboxProvider · XamppSandboxProvider\n+ Metadados não operacionais bloqueados)"]
  Caps["PaymentProviderCapabilities\n(22 flags · Teórico vs Implementado vs Efetivo)"]
  Vault["PaymentVault AES-256-GCM (payment-crypto.ts)\nKeyring Versionado · Envelope v2 · AAD 6 campos\n(Zero fallback SUPABASE_SERVICE_ROLE_KEY)"]
  DB["PostgreSQL RLS + FORCE ROW LEVEL SECURITY\nretail_payment_connections · retail_payment_routing_configs\nretail_payments (ON DELETE RESTRICT) · Triggers Imutabilidade"]

  Actions --> Perms --> Service
  Service --> Routing --> Registry
  Service --> History --> Registry
  Registry --> Caps
  Service --> Vault
  Service --> DB
```

---

## 2. Componentes Entregues em Código

| Componente | Arquivo | Responsabilidade Real |
|---|---|---|
| **Capacidades Tipadas** | [`src/modules/retail/payments/payment-capabilities.ts`](../../src/modules/retail/payments/payment-capabilities.ts) | 22 flags de `PaymentProviderCapabilities`; diferencia `theoretical` vs `implemented` vs `computeEffectiveConnectionCapabilities()` (impede snapshot/config de habilitar capacidade ainda não implementada; zera capacidades em conexões desconectadas/arquivadas); utilitários client-safe `getPaymentProviderDisplayName` e `getImplementedCapabilitiesByProvider`. |
| **Provider Registry** | [`src/modules/retail/payments/payment-provider-registry.ts`](../../src/modules/retail/payments/payment-provider-registry.ts) | `PaymentProviderRegistry`: resolve `mercado_pago` (Sandbox) e `xampp_sandbox` (Sandbox fora de produção); bloqueia `production` (fail-closed); cataloga `pagarme`, `efi_card`, `asaas_pix` e `stripe` como `operational: false` lançando `PROVIDER_NOT_IMPLEMENTED`; `registerTestAdapter()` estrito para runtime de teste. |
| **Contrato Evolutivo** | [`src/modules/retail/payments/payment-provider.interface.ts`](../../src/modules/retail/payments/payment-provider.interface.ts) | Adiciona `getCapabilities()`, `getCapabilityProfile()`, `testConnection()`, e contratos opcionais `createPixCharge?` / `createCardCharge?` preservando todos os métodos de `RetailPaymentProvider`. |
| **Adapters Sandbox** | [`mercado-pago-sandbox.provider.ts`](../../src/modules/retail/payments/providers/mercado-pago-sandbox.provider.ts)<br>[`xampp-sandbox.provider.ts`](../../src/modules/retail/payments/providers/xampp-sandbox.provider.ts) | `AbortSignal.timeout(10_000)` em todos os `fetch()`; `testConnection()` não-financeiro via `/users/me` (`site_id === "MLB"` + `test_user` + titularidade) ou modo determinístico sem cobranças; normalização `ts` 10/13 dígitos em webhooks. |
| **Credential Vault v2** | [`src/modules/retail/payments/payment-crypto.ts`](../../src/modules/retail/payments/payment-crypto.ts) | Remove integralmente o fallback de `SUPABASE_SERVICE_ROLE_KEY`; exige `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` ou `PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON` (>= 32 chars) e bloqueia reutilização da Service Role Key; envelope `v2:<keyId>:<iv>:<tag>:<ct>` com AAD canônico `v2\|tenant=...\|store=...\|connection=...\|provider=...\|env=...\|field=...`; utilitários `migrateLegacySecretToV2` e `rotateConnectionSecret`. |
| **Roteamento por Modalidade** | [`src/modules/retail/payments/payment-routing.ts`](../../src/modules/retail/payments/payment-routing.ts) | Fonte única de verdade sobre `retail_payment_routing_configs`; valida empresa, loja, estado ativo, ambiente, capacidade suportada e parcelas; `resolveRouteForPaymentMethod` opera sem failover automático (`failoverAllowed: false`). |
| **Vínculo Histórico Imutável** | [`src/modules/retail/payments/payment-historical-binding.ts`](../../src/modules/retail/payments/payment-historical-binding.ts) | `assertHistoricalPaymentBinding` obriga `payment.connectionId` presente e idêntico em `(id, tenantId, storeId, provider, environment, sellerAccountId)` e verifica credenciais requeridas antes de conciliar, estornar, cancelar ou processar webhooks. |
| **Guarda Anti-DoS (TD-02)** | [`src/modules/retail/payments/payment-payload-guard.ts`](../../src/modules/retail/payments/payment-payload-guard.ts) | `assertRawPayloadByteLimit`, `assertJsonStructureBounds` e `parseBoundedJson` aplicados antes de `JSON.parse()` e Zod (profundidade <= 8, chaves <= 100, arrays <= 50, strings <= 4096) em webhooks (`/api/webhooks/retail/payments/[provider]`) e ações novas. |
| **RBAC, Schemas & Serviço** | [`retail-permissions.ts`](../../src/modules/retail/permissions/retail-permissions.ts)<br>[`payment.schema.ts`](../schemas/payment.schema.ts)<br>[`retail-payment-service.ts`](../services/retail-payment-service.ts)<br>[`retail-payment.actions.ts`](../actions/retail-payment.actions.ts) | Novas permissões `view_payment_connections` (`platform_admin`, `owner`, `manager`), `manage_store_payment_connections` (`platform_admin`, `owner`) e `manage_payment_routing` (`platform_admin`, `owner`); `loadDecryptedConnectionById` corrige conciliação/estorno/cancelamento/webhook para sempre usar `payment.connectionId`. |

---

## 3. Estratégia Criptográfica, Migração Legada e Rotação de Chaves

1. **Keyring Obrigatório (`resolvePaymentKeyring`):**
   - Aceita `PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON` (`{"k1":"...","k2":"..."}`) + `PAYMENT_CREDENTIALS_ACTIVE_KEY_ID`, ou `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` (mapeada como `"k1"`).
   - Recusa inicialização caso falte chave válida (`< 32` caracteres) ou caso qualquer chave coincida com `SUPABASE_SERVICE_ROLE_KEY`.
2. **Envelope `v2` & AAD Canônico:**
   - Formato: `v2:<keyId>:<iv_base64url>:<authTag_base64url>:<ciphertext_base64url>`.
   - Derivação de subchave por empresa/versão via `HMAC-SHA256(keyMaterial, "devessent:payment_vault:v2:" + keyId + ":" + tenantId)`.
   - AAD canônico: `v2|tenant=<uuid>|store=<uuid>|connection=<uuid>|provider=<id>|env=<env>|field=<access_token|refresh_token|webhook_secret>`.
   - Garantia: `connectionId` é gerado via `randomUUID()` (ou reaproveitado de slot existente) **antes** da cifragem para que a chave autenticada no banco coincida com a PK persistida. Copiar ciphertext entre campos, conexões, provedores ou empresas falha na AuthTag AES-256-GCM.
3. **Migração Legada Controlada (`v1` -> `v2`):**
   - Leituras de registros antigos `v1:` continuam suportadas em runtime exclusivamente utilizando `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` (Stage 1 Staging verificado: 2/2 registros atuais em Staging já decifram com `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`, 0 dependem da Service Role Key).
   - `migrateLegacySecretToV2()` re-criptografa `v1 -> v2` com validação de round-trip sem retornar o segredo em texto puro, aceitando chave legada apenas se explicitamente fornecida em procedimento administrativo controlado.
4. **Rotação de Chaves (`rotateConnectionSecret`):**
   - Permite adicionar nova chave `k2` em `PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON`, promover `PAYMENT_CREDENTIALS_ACTIVE_KEY_ID=k2`, continuar lendo registros `k1` sem indisponibilidade (`requiresMigration=true`) e migrar registros para `k2` progressivamente antes de remover `k1`.

---

## 4. Evolução de Banco de Dados — Expand-and-Contract (`000016` e `000017`)

| Etapa | Migration | Objetivo e Compatibilidade com Worker `e734b5d` | Estado Staging Oficial (`2026-12-03`) |
|---|---|---|---|
| **Stage 1 (Expand)** | [`20260301000016_retail_payment_hub_core.sql`](../../../supabase/migrations/20260301000016_retail_payment_hub_core.sql) | Adiciona colunas aditivas em `retail_payment_connections`, cria `retail_payment_routing_configs` com `FORCE ROW LEVEL SECURITY` e FKs compostas, altera `retail_payments` para `ON DELETE RESTRICT` + trigger de imutabilidade, cria novas RPCs e **preserva** `retail_payment_connections_tenant_id_key` / `store_id_key` e a assinatura de 11 parâmetros de `create_retail_payment_session_tx`. | **APLICADA EM STAGING (Gate 2, `--workdir` isolado); compatibilidade do Worker anterior `0b118f44` (`e734b5d`) comprovada pós-DDL.** |
| **Deploy Worker 02.2.2** | `pnpm cf:deploy:staging` | Publica aplicação da Phase 02.2 (`5c35de2`) que suporta multi-conexão via flag, mantendo `PAYMENT_VAULT_WRITE_FORMAT=v1` e `PAYMENT_HUB_MULTICONNECTION_ENABLED=false` nesta etapa. | **PUBLICADA EM STAGING (Gate 3 — Version ID `16b62704-9b41-4172-975e-816c0340a062`, Deployment `3492a81c`, homologada no Gate 4).** |
| **Stage 2 (Contract)** | [`20260301000017_retail_payment_hub_enable_multiconnection.sql`](../../../supabase/migrations/20260301000017_retail_payment_hub_enable_multiconnection.sql) | Remove `retail_payment_connections_tenant_id_key` e `retail_payment_connections_store_id_key` e cria índice único parcial `uq_retail_payment_connections_active_slot (store_id, provider, environment) WHERE archived_at IS NULL`, liberando múltiplas conexões simultâneas por loja. | **VALIDADA EM CI (`Run 47147799248`); DELIBERADAMENTE NÃO APLICADA EM STAGING (`remote: ""`) aguardando Gate 5 (`02.3+`).** |

---

## 5. Procedimento de Recuperação / Rollback

1. **Durante Stage 1 (antes da 000017):** o Worker `e734b5d` permanece 100% compatível com a `000016` (rollback do Worker no Cloudflare é imediato sem perder compatibilidade de schema, desde que mantido `PAYMENT_VAULT_WRITE_FORMAT=v1`).
2. **Pós-Stage 2 (após 000017):** uma vez que existam múltiplas conexões ou conexões arquivadas históricas por loja, **nunca** exclua pagamentos ou conexões antigas para tentar recriar `UNIQUE(tenant_id)`/`UNIQUE(store_id)`. A contenção pós-`000017` opera em modo *forward-only* no banco (mantendo `000017` + `PAYMENT_HUB_MULTICONNECTION_ENABLED=false`) ou mediante restauração lógica em projeto limpo a partir do backup `pg_dump` pré-Gate 2.
3. **Desativação de Conexão vs Exclusão:** `deactivate_retail_payment_connection_tx` limpa ponteiros ativos de roteamento e remove os campos `*_encrypted`, marcando `status = 'disconnected' | 'archived'`. Conexões arquivadas são protegidas por `chk_retail_payment_connections_archived_consistency` e bloqueio `CONNECTION_ALREADY_ARCHIVED` (não podem regredir para `disconnected`). Nenhum registro de pagamento histórico é apagado (`ON DELETE RESTRICT`). Se credenciais forem revogadas, novas cobranças são bloqueadas e operações que dependem da API do provedor falham de forma explícita com `HISTORICAL_CONNECTION_CREDENTIALS_REVOKED` para revisão administrativa.
4. **Limitações Honestas & Estado Real após Phase `02.2.2` (`2026-12-03`):**
   - **Em produção de código no Staging (`Stage 1` ativo):** `20260301000016_retail_payment_hub_core.sql` está aplicada no Supabase Staging (`auebnppzxcvtaaqqlbts`), Worker `16b62704-9b41-4172-975e-816c0340a062` (`5c35de2`) está ativo com `PAYMENT_VAULT_WRITE_FORMAT="v1"` e `PAYMENT_HUB_MULTICONNECTION_ENABLED="false"`, preservando compatibilidade e rollback para `0b118f44-ce50-40d2-b8b2-28d1219b0dcb` (`e734b5d`).
   - **Deliberadamente adiado / ainda não habilitado em Staging:** `20260301000017_retail_payment_hub_enable_multiconnection.sql` e `20260301000018_retail_payment_merchant_connection.sql` não foram aplicadas (`remote: ""`); escrita `v2` e múltiplas conexões simultâneas permanecem desligadas em runtime; na branch **`02.3`** (`feat/payment-hub-merchant-connection`) foram entregues OAuth 2.0 + PKCE `S256`, lease de renovação de token, webhooks escopados (`conn_...`) + `mp-connect` e a UI de 3 abas em `/dashboard/retail/pagamentos` (ver [`MERCHANT_CONNECTION_IMPLEMENTATION.md`](./MERCHANT_CONNECTION_IMPLEMENTATION.md), [`OAUTH_TOKEN_LIFECYCLE.md`](./OAUTH_TOKEN_LIFECYCLE.md), [`SCOPED_WEBHOOKS_IMPLEMENTATION.md`](./SCOPED_WEBHOOKS_IMPLEMENTATION.md) e [`MERCADO_PAGO_OAUTH_SETUP.md`](./MERCADO_PAGO_OAUTH_SETUP.md)); Pix transparente e Cartão tokenizado ficam com capacidades declaradas `false` até a **Phase 02.4**.
   - **Docker-Free & CI Efêmero ([ADR 004](../decisions/004-docker-free-architecture.md)):** após verificar `2/2` projetos gratuitos cross-org no Supabase Cloud (`auebnppzxcvtaaqqlbts` + `guppedddwnuvluhiaaas`), a validação DDL das migrations `000016` e `000017` em PostgreSQL 17, compatibilidade com `e734b5d`, RLS/JWTs, concorrência `23505` e drill de backup/restauração passou no CI efêmero ([Run `47147799248`](../../../.github/workflows/payment-hub-migration-qa.yml)) sem Docker no Windows; e no Gate 1 da `02.2.2`, os binários portáteis `D:\DevEssent-Tools\postgresql-17\bin` executaram backup lógico MVCC + Storage + cifragem AES-256-GCM/DPAPI fora do Git (`20261203-1950-5c35de2`).
   - Hardening adicional entregue na **Phase 02.2.1** e ativo em Staging na **Phase 02.2.2**:
     - Validação de entropia de Shannon e rejeição de placeholders fracos em `validateKeyMaterial`;
     - Escrita transicional compatível com rollback (`PAYMENT_VAULT_WRITE_FORMAT=v1` em runtime/`wrangler.jsonc`, habilitando troca posterior controlada para `v2` após janela segura de `e734b5d`);
     - Gate `PAYMENT_HUB_MULTICONNECTION_ENABLED=false` na Stage 1 + preservação de identidade comercial via trigger `enforce_retail_payment_connection_immutable_identity`, invariante `chk_retail_payment_connections_archived_consistency`, bloqueio `CONNECTION_ALREADY_ARCHIVED`, remoção de `onConflict: "tenant_id"` em `connectSellerAccount` e proteção `.neq("status", "archived")` em `disconnectSellerAccount` e scripts de seed/status;
     - Leitura HTTP em streaming (`readBoundedRequestBody`) interrompendo payloads `> 64 KB` sem depender apenas de `Content-Length`, e validação estrita `/^(\d{10}|\d{13})$/` para `ts` de webhooks Mercado Pago.
