# Compatibilidade com Cloudflare Workers & Análise mTLS da Efí Bank

> **Subfase:** `02.1` — Auditoria Técnica de Runtime Edge (`§24`)  
> **Configuração Atual Verificada:** [`wrangler.jsonc`](../wrangler.jsonc) (`compatibility_date: "2026-08-04"`, `compatibility_flags: ["nodejs_compat"]`, `main: "vinext/server/fetch-handler"`, `vinext: 1.4.6`).

---

## 1. Restrições Reais do Ambiente Cloudflare Workers na DevEssent

1. **Tamanho do Worker (`dist/`):** já em `2.73 MiB` uncompressed (`4.3%` do limite de `64 MiB` no build `cf:build:staging`). **Proibido adicionar SDKs pesados de provedores (`mercadopago`, `stripe`, `sdk-node-apis-efi`, etc.)** — todas as integrações devem usar `fetch()` Web padrão + `node:crypto` (já suportado via `nodejs_compat`) + `AbortSignal.timeout(10_000)`.
2. **Isolates Stateless & Memória:** variáveis em `globalThis` não persistem entre requisições em isolates distintos (como já documentado para `simulatedMpStore` em `retail-payment-service.ts:1599`). Todo estado OAuth (`nonce`), idempotência e cache crítico deve residir no PostgreSQL (ou cache com TTL curto seguro).
3. **Timeouts & Subrequests:** manter chamadas externas síncronas com `AbortSignal.timeout(10_000)` para evitar estouro de wall-clock e responder webhooks rapidamente (`< 3s`) após verificação e RPC transacional.
4. **Criptografia:** `payment-crypto.ts` usa `node:crypto` (`createCipheriv`, `createDecipheriv`, `createHmac`, `createHash`, `randomBytes`, `timingSafeEqual`), plenamente operacional sob `nodejs_compat` e auditado em `cf:build:staging`.

---

## 2. Matriz de Compatibilidade por Provedor no Cloudflare Workers Atual

| Provedor / API | Protocolo | Exige mTLS por Lojista? | SDK Node Necessário? | Compatível com `devessent-platform-staging` Atual? |
|---|---|---:|---:|---|
| **Mercado Pago** (OAuth, Payments, Orders, Refunds, Webhooks) | HTTPS REST + Bearer | Não | Não (`fetch`) | **SIM (100%)** |
| **Pagar.me API v5** (Orders, Charges, Refunds, Webhooks) | HTTPS REST + Basic Auth | Não | Não (`fetch`) | **SIM (100%)** |
| **Efí Bank — API Cobranças (Cartão)** | HTTPS REST + OAuth Client Credentials | **Não** | Não (`fetch`) | **SIM (100%)** |
| **Asaas** (Pix QR Code, Webhooks, Consultas) | HTTPS REST + `access_token` | Não | Não (`fetch`) | **SIM (100%)** |
| **Stripe Brasil** (Connect Standard, PaymentIntents, Webhooks) | HTTPS REST + Bearer / Form | Não | Não (`fetch`) | **SIM (100%)** |
| **Efí Bank — API Pix** (`/oauth/token`, `/v2/cob`, `/v2/pix/.../devolucao`) | **HTTPS + mTLS obrigatório (`.p12` / `.pem` único por conta)** | **SIM** | Exigiria leitura PKCS#12/mTLS por cliente | **NÃO NO WORKER MONOLÍTICO ATUAL** |

---

## 3. Investigação Específica: Efí Bank API Pix e mTLS por Lojista (`§24`)

Conforme verificado na documentação oficial do Cloudflare Workers (`developers.cloudflare.com/workers/runtime-apis/bindings/mtls/`):
- No Cloudflare Workers, conexões HTTP de saída com **mTLS (Mutual TLS)** utilizam bindings **`mtls_certificates`** configurados estaticamente no `wrangler.jsonc` (`{ "binding": "MY_CERT", "certificate_id": "<ID>" }`).
- **Limitação técnica comprovada:** um Worker único **não consegue carregar dinamicamente um certificado `.p12`/`.pem` armazenado no banco de dados para usá-lo no handshake TLS de `fetch()` por requisição/tenant**, e tampouco existe parser de `.p12` com socket TLS arbitrário livre no runtime padrão de Workers multi-tenant dinâmico sem bindings declarados.

### Alternativas Arquiteturais Avaliadas (Decisão Documentada — Sem Alteração Agora)

| Alternativa | Como Funciona | Prós | Limitações / Custos | Recomendação na 02.1 |
|---|---|---|---|---|
| **1. Cloudflare Workers for Platforms (Dynamic Dispatch)** | Cada lojista com Efí Pix ganha um *User Worker* implantado dinamicamente via API Cloudflare contendo seu próprio binding `mtls_certificates` | 100% dentro da Cloudflare, sem VM externa | Exige plano **Workers for Platforms** (custo pago adicional), pipeline de upload de cert Cloudflare por loja e automação de deploy dinâmica | **Não adotar agora** *(exigiria serviço pago e complexidade desproporcional)* |
| **2. Microserviço / Proxy Egress mTLS Externo Isolado** | Pequeno serviço Node/Go em container (Cloud Run/Fly/VPS privado) assinado por JWT interno recebe cert `.pem` descriptografado efêmero para falar com `pix.api.efipay.com.br` | Suporta qualquer quantidade de `.p12` por tenant | Introduz servidor externo, nova superfície de ataque (chaves privadas trafegando/operando fora do CF), custo mensal de infra e SLA adicional | **Proibido sem autorização explícita (§24)** |
| **3. Escopo Inteligente sem Infra Nova *(Recomendado)*** | Integrar **Efí Cobranças (Cartão — 3,49% D+30, sem mTLS)** diretamente no Worker quando desejado, mantendo **Pix transparente 100% nativo** em **Mercado Pago (`0,99%`)**, **Pagar.me (`0,99%`)** e opcionalmente **Asaas (`R$ 1,99`)** | **Zero custo novo, zero servidor externo, 100% CF Workers, Pix ainda mais barato (`0,99%` < `1,19%` da Efí!)** | Lojista que quiser *obrigatoriamente* receber Pix pela conta Efí precisará aguardar eventual aprovação futura da Alternativa 1 ou 2 | **ADOTADA PARA FASE 2** |

*Destaque comercial relevante:* Além de eliminar o bloqueio técnico de mTLS, **Mercado Pago (`0,99%`) e Pagar.me (`0,99%`) já são `0,20 p.p.` mais baratos no Pix do que a própria API Pix da Efí (`1,19%`)** — logo, o lojista economiza ainda mais usando Efí apenas para Cartão (ou MP/Pagar.me unificados).
