# Requisitos de Segurança Financeira, Zod/TD-02, PWA e Ambientes

> **Subfases:** `02.1` (Auditoria) → **`02.2` (Hardening Core Implementado em `payment-crypto.ts` e `payment-payload-guard.ts`)**

---

## 1. Auditoria e Hardening da Criptografia por Empresa (`§16`)

Arquivo existente: [`src/modules/retail/payments/payment-crypto.ts`](../src/modules/retail/payments/payment-crypto.ts)

### Diagnóstico Atual
- **O que já é forte:**
  - Bloqueio client-side `assertServerOnly()` (`typeof window !== "undefined"`).
  - AES-256-GCM autenticado com IV aleatório único de 12 bytes (`randomBytes(12)`) por criptografia.
  - Derivação de subchave por empresa via HMAC-SHA256 (`devessent:payment_vault:v1:${tenantId}`) + AAD (`tenant:${tenantId}`). Testes em `payment-invariants-and-crypto.test.ts` já comprovam falha imediata ao tentar descriptografar segredo de outro `tenantId`.
- **Pontos de endurecimento obrigatórios na `02.2`/`02.3`:**
  1. **Remover fallback perigoso para `SUPABASE_SERVICE_ROLE_KEY` (`payment-crypto.ts:23`):** hoje, se `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` faltar em staging/prod, o código cai para `SUPABASE_SERVICE_ROLE_KEY`, acoplando dois domínios de segredo. Em `02.2+`, **exigir estritamente `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`** (ou keyring dedicado), falhando fechado caso ausente.
  2. **Suporte a Keyring e Rotação Sem Downtime (`key_version`):** trocar prefixo fixo `v1:...` por suporte multi-versão (`v1`, `v2`, ... via `PAYMENT_CREDENTIALS_ENCRYPTION_KEYS_JSON` ou `PAYMENT_CREDENTIALS_KEY_V2`), permitindo descriptografar registros antigos com `v1` e re-criptografar progressivamente com `v2` em caso de rotação programada.
  3. **Expandir AAD (Additional Authenticated Data) no formato `v2`:** vincular não apenas ao `tenantId`, mas também a `storeId`, `connectionId`, `provider` e `field` (`v2:tenant:<t>:store:<s>:conn:<c>:provider:<p>:field:<f>`), impedindo troca de `access_token` por `webhook_secret` ou entre duas conexões da mesma empresa.
  4. **Segredo exclusivo de OAuth `state`:** não derivar chave de `state` OAuth do mesmo material se desejar isolamento ainda maior, e persistir `nonce` single-use em banco (`retail_payment_oauth_states`).
  5. **Higiene absoluta contra vazamento:** `AuditService.recordEvent` nunca recebe tokens, headers `Authorization`, `x-signature` completos ou chaves privadas; erros de provedor são sanitizados via `toPublicErrorMessage`.

---

## 2. Débitos Técnicos, Zod (`TD-02`) e Proteção Anti-DoS (§25)

A Phase 01.1 registrou 13 advisories em dependências (2 Critical `tinypool`, 3 High `zod`/`postcss`, 8 Moderate). Para o Payment Hub:
- **`zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5` — High, Runtime):** vulnerabilidade de exaustão de memória quando Zod valida coleções grandes malformadas (`z.array`/`z.set`/`z.map`) acumulando erros. Sem patch na série `3.x` (fix em `zod >= 4.6.6`).
- **`postcss` / `tinypool` / `vitest` / `fflate` / `glob` / `minimatch`:** build-time/dev-only; fora do runtime Cloudflare Workers.

### Regras Obrigatórias para Novos Endpoints Financeiros (Fases `02.2`–`02.6`)
1. **Limite de corpo HTTP antes de `JSON.parse()` e Zod:**
   - Webhooks: máximo `64 KB` (`65.536` bytes), checando `Content-Length` **e** byte-length real como já feito em `/api/webhooks/retail/payments/[provider]`.
   - Payloads públicos de checkout / OAuth callback / ações administrativas: máximo `16 KB`–`32 KB`.
2. **Proibição de coleções Zod ilimitadas:** todo `z.array()`, `z.record()` ou `z.set()` em schemas financeiros deverá declarar **`.max()` estrito** e strings com `.max(...)` explícito (ex.: `cardToken.max(256)`, `reason.max(240)`, `items.max(50)`).
3. **Limites de profundidade / rejeição antecipada:** rejeitar JSON profundamente aninhado (`depth > 8`) ou payloads com número excessivo de chaves antes de executar validações caras, HMAC ou queries de banco.
4. **Rate limiting em camadas:** aplicar `RateLimitService` em criação de checkout, polling de status Pix, callbacks OAuth e webhooks.
5. **Postura sobre `.max()` vs correção definitiva de `TD-02`:**
   - **`.max()` sozinho NÃO é considerado garantia suficiente contra DoS.** A camada de tamanho máximo HTTP (`request.text()` limitado antes do parser) + `RateLimitService` + `.max()` mitigam o vetor durante `02.2`–`02.5`;
   - Contudo, **antes de abrir o Payment Hub em produção (ou na Subfase `02.6` — Security, conforme decisão do proprietário)**, recomenda-se executar uma etapa isolada resolvendo o `TD-02` (`zod` v3 → `>=4.6.6` com regressão completa) antes da exposição pública final de novos endpoints financeiros.

---

## 3. Segurança do PWA & Service Worker (`§26`)

Preservar integralmente [`public/sw.js`](../public/sw.js) (`SW_VERSION = "2026-11-26-v1"`):
- Manter `/api/`, `/dashboard`, `/admin`, `/loja/` e `/auth/` em **`FORBIDDEN_PREFIXES`** e `isCacheablePublicResponse` bloqueando HTML, cookies e respostas `private`/`no-store`.
- **Proibições absolutas:**
  - **Zero cache** no Service Worker, Cache Storage, `localStorage` ou `IndexedDB` de respostas de pagamento, QR Codes Pix, tokens `card_token`, links `shareToken`, conciliação ou credenciais;
  - **Zero pagamentos offline** e **zero Background Sync** para reenviar cobranças ou estornos automaticamente em queda de internet;
  - Se houver queda de rede após clicar em "Pagar", a UI deve orientar verificar o estado do pedido/Pix (usando a chave de idempotência existente para consulta segura), jamais reenviar cobrança cega.

---

## 4. Matriz de Separação de Ambientes (§27)

| Camada | Local / XAMPP | Sandbox (Dev/CI) | Staging (`auebnppzxcvtaaqqlbts`) | Produção Futura *(Bloqueada até Fase 6–8)* |
|---|---|---|---|---|
| **Credenciais Provedor** | Simuladas / sintéticas (`TEST-DEVESSENT-SANDBOX-*`) | Chaves Sandbox (`TEST-*`, `sk_test_*`, `hmlg`) | Exclusivamente Sandbox / `test_user` | Apenas chaves de Produção após autorização |
| **Guarda Fail-Closed** | `NODE_ENV !== "production"` | `environment = 'sandbox'` + regex bloqueando live | `check:project` + `environment = 'sandbox'` em DB + Worker | Worker & Supabase dedicados separados de Staging |
| **Webhooks URLs** | Local apenas | Local tunnel (se homol.) ou mock | `devessent-platform-staging.devessent.workers.dev` | Domínio oficial de Produção exclusivo |
| **Chave `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`** | Dev local (.env.local) | Isolada de Staging/Prod | Cloudflare Secret exclusiva Staging | Cloudflare Secret exclusiva Produção |
| **Cobranças Reais** | **Proibido** | **Proibido** | **Proibido** | Somente após homologação completa e aprovação |
