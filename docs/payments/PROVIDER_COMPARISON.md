# Avaliação e Comparação de Provedores — DevEssent Payment Hub

> **Data da Consulta às Fontes Oficiais:** `2026-11-30`  
> **Escopo:** Comparação técnica, regulatória, de segurança PCI e operacional para recebimento **direto pelo lojista** no **checkout online** (proibido usar taxas de maquininha física POS).  
> **Política de Veracidade:** Custos ou condições não publicados abertamente pelos provedores são marcados como **pendente de confirmação / sob proposta comercial**.

---

## 1. Avaliação Detalhada dos 5 Candidatos (§11)

### 1. Mercado Pago *(Provedor Primário Existente)*
- **Disponibilidade no Brasil / Cadastro MEI & PJ / KYC:** Opera integralmente no Brasil em BRL; aceita CPF, **MEI** e **PJ** (LTDA/SLU/EI) com KYC padrão regulatório do arranjo.
- **Recebimento Direto pelo Lojista:** **Sim** — via **OAuth 2.0 + PKCE** do vendedor conectado diretamente ao App da DevEssent (cada loja gera seu próprio `access_token` + `public_key` + `user_id`, recebendo 100% direto em sua conta sem passar pela conta da DevEssent).
- **Pix Transparente (QR Code dinâmico & Copia e Cola):** **Sim** via `POST /v1/payments` (`payment_method_id: "pix"`) ou **Orders API**, retornando `qr_code` e `qr_code_base64` com `date_of_expiration`.
- **Cartão de Crédito, Parcelamento & Tokenização Client-Side:** **Sim** — até 12x (conforme emissor/painel), com **Checkout Bricks** (`Payment Brick` / `Card Payment Brick`) + SDK JS v2 (`public_key` do lojista) tokenizando cartão direto no navegador sem PAN/CVV no servidor DevEssent.
- **Sandbox, Webhooks, Estornos, Conciliação & Chargebacks:** Sandbox oficial robusto (contas de teste `test_user` + cartões de teste); webhooks com assinatura HMAC-SHA256 (`x-signature`/`x-request-id`) + `GET /v1/payments/{id}`; estorno total/parcial (`POST /v1/payments/{id}/refunds`); conciliação rica em `/v1/payments/{id}` (`fee_details`, `net_received_amount`, `money_release_date`) + Reports API; webhooks e estados de `in_mediation`/`charged_back`.
- **Cloudflare Workers & Dependências:** **100% compatível** (`fetch` HTTPS JSON + `node:crypto` HMAC, sem dependência obrigatória de SDK Node).
- **Complexidade & Restrições:** Média (requer gerenciar fluxo OAuth + refresh token e reconciliar diferenças entre Payments API e Orders API).

### 2. Pagar.me (Grupo Stone) *(API v5)*
- **Disponibilidade no Brasil / Cadastro MEI & PJ / KYC:** Operação brasileira consolidada em BRL; aceita **MEI** e **PJ** no Plano Essencial ("Pronto para Usar") após cadastro/análise cadastral digital.
- **Recebimento Direto pelo Lojista:** **Sim, via credenciais próprias da conta do lojista** (`Secret Key` + `Public/Encryption Key` cadastradas no cofre da loja). *(Nota: o modelo Connect/Marketplace nativo via `recipients` é voltado a Split de Plataforma no Plano Flex; como a DevEssent não intermedia valores, cada loja conecta diretamente sua própria conta Pagar.me sem bitributação.)*
- **OAuth para terceiros:** Não é o fluxo padrão do Plano Essencial (usa par de chaves por conta + Basic Auth `sk_...` no backend).
- **Pix Transparente:** **Sim** (`POST /core/v5/orders` com pagamento `pix`, QR Code dinâmico, Copia e Cola e `expires_in` / `expires_at` explícitos).
- **Cartão de Crédito, Parcelamento & Tokenização Client-Side:** **Sim** — à vista e parcelado até **21x** (conforme bandeira/plano), com antifraude Stone incluso e **tokenização client-side oficial `tokenizecard.js`** (usa chave pública do lojista no navegador, retornando token único sem PAN/CVV no backend DevEssent). Suporte a 3DS.
- **Sandbox, Webhooks, Estornos, Conciliação & Chargebacks:** Sandbox com chaves `sk_test_`/`pk_test_`; Webhooks v5 (`order.paid`, `charge.paid`, `charge.payment_failed`, `charge.refunded`, `charge.chargeback`) autenticáveis via assinatura HMAC; estornos totais/parciais por API; conciliação com dados de cobrança/recebíveis (`charges`/`payables`); tratamento explícito de chargebacks.
- **Cloudflare Workers & Dependências:** **100% compatível** (API REST HTTPS JSON com Basic Auth, zero mTLS, zero SDK Node obrigatório).
- **Restrições / Pontos Pendentes de Confirmação:** Antecipação curta padrão (D+1/D+2) do Plano Essencial encarece o parcelado lojista (`~13,63%` em 6x referência pública); condições exatas do Plano Flex (D+15/D+30) e cabeçalho exato da assinatura de webhook na v5 (SHA-1/SHA-256) devem ser confirmados no painel de homologação Sandbox antes da `02.5`.

### 3. Efí Bank *(Antiga Gerencianet)*
- **Disponibilidade no Brasil / Cadastro MEI & PJ / KYC:** Banco/IP brasileira em BRL; ampla adoção por **MEI** e **PJ** sem mensalidade.
- **Recebimento Direto pelo Lojista:** **Sim** — cada lojista abre sua própria conta digital Efí e gera sua aplicação (`Client_Id` + `Client_Secret`). OAuth2 Client Credentials por lojista (`POST /oauth/token`).
- **Divisão Crítica de Arquitetura (API Cobranças vs API Pix):**
  - **API Cobranças (Cartão de Crédito):** **Não exige certificado mTLS**. Tokenização client-side PCI-safe via pacote **`payment-token-efi`** (browser gera `payment_token` com identificador da conta do lojista). Taxas publicadas muito competitivas: **`3,49%` à vista (D+30)**, **`3,99%` 2–6x**, **`4,39%` 7–12x** (recebimento parcela a parcela, ou antecipação opcional `+1,29%`/parcela), até 12x, com antifraude integrado. Webhooks enviam apenas **token de notificação** e o backend consulta `GET /v1/notification/:token` (alta segurança por consulta autoritativa). **100% compatível com Cloudflare Workers.**
  - **API Pix (QR Code dinâmico & Copia e Cola):** Taxa de **`1,19%`** via API (observação: os 30 Pix gratuitos/mês do plano são pelo app e *não* se aplicam à API/webhook segundo os termos públicos da Efí). **BLOQUEIO CRÍTICO DE INFRAESTRUTURA NO CLOUDFLARE:** exige **mTLS obrigatório (`.p12` / `.pem`) exclusivo por conta Efí em toda chamada**. Em Cloudflare Workers monolítico, bindings `mtls_certificates` são estáticos em tempo de deploy (detalhado em [CLOUDFLARE_COMPATIBILITY.md](./CLOUDFLARE_COMPATIBILITY.md)).
- **Sandbox & Conciliação:** Sandbox separado (`cobrancas-h.api.efipay.com.br` e homol Pix); estorno total/parcial; conciliação limitada ao histórico da cobrança/notificação (nem sempre expõe taxa líquida discriminada no mesmo retorno da criação — requer validação em Sandbox).

### 4. Asaas *(Instituição de Pagamento)*
- **Disponibilidade no Brasil / Cadastro MEI & PJ / KYC:** IP brasileira regulada pelo Bacen; conta digital gratuita sem mensalidade para PF, **MEI** e **PJ** com análise KYC.
- **Recebimento Direto pelo Lojista:** **Sim** — via chave de API por conta (`header access_token`: `$aact_prod_...` / `$aact_hmlg_...`). *(Nota: subcontas white-label existem para plataformas intermediadoras, o que não se aplica ao modelo direto da DevEssent.)*
- **Pix Transparente:** **Sim** — cobrança `PIX` + `GET /v3/payments/{id}/pixQrCode` retorna payload Copia e Cola e imagem QR Code. Tarifa padrão **fixa de `R$ 1,99` por Pix recebido** (promocional `R$ 0,99` nos primeiros 3 meses). Péssimo para tickets baixos (`R$ 20–100`), mas **imbatível acima do break-even de `R$ 201,01`**.
- **BLOQUEIO ELIMINATÓRIO PARA CARTÃO TRANSPARENTE:** Embora possua taxas nominais baixas (`2,99% + R$ 0,49` à vista D+32; `3,49% + R$ 0,49` 2–6x), a documentação oficial (`docs.asaas.com`) confirma que **`POST /v3/creditCard/tokenizeCreditCard` exige `access_token` privada e NÃO deve ser chamado diretamente pelo navegador**. Isso obrigaria os servidores DevEssent a receber PAN e CVV brutos do comprador, violando a **Condição Eliminatória #3 (§30)** e colocando a DevEssent em escopo completo **PCI DSS SAQ-D**. Além disso, a liberação da tokenização em produção exige aprovação prévia do suporte Asaas.
- **Uso viável residual:** Apenas **Pix transparente** (especialmente roteado para pedidos acima de `R$ 201,01`) ou Checkout Hospedado redirecionado (não transparente). Webhooks usam header estático `asaas-access-token` (requer segredo forte dedicado 32–255 chars).

### 5. Stripe Brasil
- **Disponibilidade no Brasil / Cadastro MEI & PJ / KYC:** Opera no Brasil em BRL para **PJ** (incluindo MEI/CNPJ compatível com KYC Stripe Brasil); payout exclusivo para conta bancária brasileira de mesma titularidade CPF/CNPJ.
- **Recebimento Direto pelo Lojista:** **Sim** — via **Stripe Connect Standard** (OAuth completo; o lojista mantém conta e Dashboard próprios; zero retenção pela DevEssent quando não se usa `application_fee_amount`) ou chaves diretas.
- **Pix & Cartão Transparente:** **Sim** via **Stripe Elements** (`Payment Element`) + `PaymentIntents`, conformidade **PCI SAQ-A / SAQ-A-EP** de referência mundial, Webhooks `Stripe-Signature` HMAC-SHA256 e **BalanceTransaction API** com taxa, líquido e data exata de repasse.
- **Restrições Comerciais no Brasil:** Cartão nacional **`3,99% + R$ 0,39`** (`+ 2%` cartão internacional); **Pix `1,19%` em D+2 (`T+2`, não instantâneo)**, mínimo `R$ 0,50`, limite padrão `US$ 3.000`, desabilitado para certos MCCs e **sem Pix recorrente**; **parcelamento local brasileiro (2x–12x) não possui a mesma cobertura nativa/padronizada** de provedores locais (Elo/Hipercard e regras de parcelamento dependem de suporte regional limitado em relação a Pagar.me/Mercado Pago/Efí).
- **Cloudflare Workers:** **100% compatível** (`fetch` direto à API REST `api.stripe.com`, sem obrigar SDK Node).

---

## 2. Verificação das Condições Eliminatórias (§30)

| Provedor / Modalidade | 1. Recebimento direto pelo lojista | 2. Sem credencial privada no frontend | 3. Sem PAN/CVV nos servidores DevEssent | 4. Confirmação autoritativa segura | 5. Compatível com CF Workers atual | Resultado Eliminatório |
|---|---|---|---|---|---|---|
| **Mercado Pago (Full)** | Sim (OAuth PKCE) | Sim (`public_key` + Bricks) | Sim (Bricks) | Sim (`GET /v1/payments/{id}` + HMAC) | Sim (`fetch`) | **APROVADO (Primário)** |
| **Pagar.me API v5 (Full)** | Sim (conta própria) | Sim (`pk_` + `tokenizecard.js`) | Sim (`tokenizecard.js`) | Sim (`GET /core/v5/charges/{id}` + HMAC) | Sim (`fetch`) | **APROVADO (Recomendado 2º)** |
| **Efí Bank — API Cobranças (Cartão)** | Sim (conta própria) | Sim (`payment-token-efi` + account ID) | Sim (`payment-token-efi`) | Sim (`GET /v1/notification/:token` + API) | Sim (`fetch`, **sem mTLS**) | **APROVADO (Somente Cartão)** |
| **Efí Bank — API Pix** | Sim | Sim | N/A | Sim | **NÃO** (mTLS `.p12`/`.pem` dinâmico por tenant inviável em Worker único) | **BLOQUEADO P/ PIX NO WORKER ATUAL** |
| **Asaas — Cartão Transparente** | Sim | Sim se backend | **FALHA** (API exige `access_token` no servidor → PAN/CVV trafegam no backend DevEssent) | Sim | Sim | **ELIMINADO (Cartão Transparente)** |
| **Asaas — Pix Transparente** | Sim | Sim | N/A (Pix não usa cartão) | Sim (`GET /v3/payments/{id}` + token header) | Sim (`fetch`) | **APROVADO (Somente Pix)** |
| **Stripe Brasil** | Sim (Connect Standard) | Sim (Publishable Key + Elements) | Sim (Stripe Elements) | Sim (`PaymentIntents` + `Stripe-Signature`) | Sim (`fetch`) | **APROVADO (Com restrições BR)** |

---

## 3. Matriz Comparativa Ponderada (§30)

Pesos oficiais: **Taxas e condições comerciais (25%)**, **Segurança e tokenização (20%)**, **Recebimento direto pelo lojista (15%)**, **Compatibilidade Cloudflare (15%)**, **Qualidade das APIs (10%)**, **Webhooks e conciliação (10%)**, **Facilidade de onboarding (5%)**. Escala de `0` a `10` por critério.

| Candidato | Taxas (25%) | Segurança/Tokenização (20%) | Receb. Direto (15%) | CF Workers (15%) | APIs (10%) | Webhooks/Concil. (10%) | Onboarding (5%) | Nota Final Ponderada | Classificação |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **Mercado Pago** *(Primário existente)* | 7,5 | 9,5 | 10,0 | 10,0 | 8,5 | 9,5 | 9,0 | **9,03** | **Manter e evoluir (OAuth + Transparente)** |
| **Pagar.me API v5** | 8,0 | 9,5 | 9,0 | 10,0 | 9,5 | 9,0 | 8,0 | **8,90** | **2º Provedor Full-Stack Recomendado** |
| **Stripe Brasil** | 6,5 | 10,0 | 9,5 | 10,0 | 10,0 | 10,0 | 8,0 | **8,95\*** | Técnico excelente, porém *penalizado no Brasil por parcelamento local limitado e Pix D+2* |
| **Efí Bank** *(Split: Cartão / Pix)* | 9,5 | 9,0 (Cartão) | 9,0 | 10,0 (Cartão) / **2,0 (Pix mTLS)** | 7,5 | 7,5 | 7,5 | **8,78 (Cartão)** / **7,58 (Global)** | **Especialista de Cartão pós-02.5 (3,49% D+30)** |
| **Asaas** *(Somente Pix)* | 5,0 (misto) / 9,5 (>R$201) | **0,0 (Cartão Transp.)** / 8,0 (Pix) | 9,0 | 10,0 | 8,5 | 7,5 | 8,5 | **Eliminado (Cartão)** / **8,43 (Pix)** | **Especialista opcional Pix > R$ 201** |

*\*Nota sobre Stripe Brasil vs Pagar.me no mercado brasileiro PME:* Embora a nota bruta técnica da Stripe (`8,95`) seja altíssima globalmente, no e-commerce brasileiro PME **parcelamento em cartão em até 12x** (frequentemente 30%–60% das vendas) e **Pix com liquidação D+0 e taxa < 1%** são determinantes. Por isso, o **Pagar.me API v5 (`8,90`)** é o **segundo provedor full-stack recomendado** para implementação imediata na Subfase `02.5`, seguido da opção de **Efí Cobranças (`8,78`)** como especialista de **cartão com menor taxa publicada** (sem mTLS) na composição modal.

---

## 4. Fontes Oficiais Consultadas (`2026-11-30`)

| Provedor | Fontes Oficiais Utilizadas | Observação |
|---|---|---|
| **Mercado Pago** | [Portal Developers](https://www.mercadopago.com.br/developers) (Checkout Transparente, Orders API vs Payments API, Bricks, OAuth PKCE, `GET /v1/payments/{id}`, Releases Report) e [Painel de Custos / Taxas Online](https://www.mercadopago.com.br) | `GET /v1/payments/{id}` documenta `fee_details`, `net_received_amount` e `money_release_date` |
| **Pagar.me** | [Pagar.me Docs API v5](https://docs.pagar.me) (`Orders`, `Charges`, `tokenizecard.js`, Webhooks, Assinaturas) e [Pagar.me Ofertas](https://pagar.me) (Plano Essencial vs Flex) | Plano Flex D+15/D+30 não tem tabela pública (sob proposta) |
| **Efí Bank** | [Dev EfíPay](https://dev.efipay.com.br) (API Pix mTLS `.p12`/`.pem`, API Cobranças sem mTLS, `payment-token-efi`, `GET /v1/notification/:token`) e [Tarifas Efí](https://sejaefi.com.br) | Regra dos 30 Pix gratuitos não se aplica à API/webhook |
| **Asaas** | [Docs Asaas](https://docs.asaas.com) (`tokenizeCreditCard`, `pixQrCode`, `asaas-access-token`, Webhooks, PCI DSS) e [Preços Asaas](https://asaas.com) | Taxa promocional de 3 meses separada da taxa padrão |
| **Stripe Brasil** | [Stripe Brasil Preços](https://stripe.com/br/pricing) e [Stripe Docs](https://docs.stripe.com) (Connect Standard, Elements, Pix Brasil, Installments) | Parcelamento nativo local limitado em comparação a gateways nacionais |
| **Cloudflare** | [Cloudflare Workers Docs — mTLS Certificates & Workers for Platforms](https://developers.cloudflare.com) | Confirma que bindings `mtls_certificates` são estáticos em `wrangler.jsonc` |
