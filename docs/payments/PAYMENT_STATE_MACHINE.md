# Máquina de Estados Financeiros — DevEssent Payment Hub

> **Subfase:** `02.1` — Modelo Normalizado, Transições e Mapeamento por Provedor (`§20`)  
> **Nota:** Nenhuma migration ou alteração de `CHECK`/`enum` foi executada na `02.1`. Estados adicionais (`created`, `authorized`, `chargeback`) ficam especificados para evolução controlada na `02.2+`.

---

## 1. Estados Existentes vs Modelo Normalizado Proposto

| Status Atual (`000014`) | Evolução Proposta (`02.2+`) | Natureza | Descrição Operacional |
|---|---|---|---|
| `not_started` | `not_started` | Inicial (Pedido) | Nenhuma cobrança online emitida para o pedido |
| *(implícito na criação)* | `created` | Inicial (Cobrança) | Registro local preparado antes/no ato de envio ao provedor |
| `pending` | `pending` | Aberto | Aguardando comprador pagar Pix (QR Code) ou concluir 3DS/checkout |
| `processing` | `processing` | Em Trânsito | Submetido ao arranjo / análise antifraude / compensação |
| *(mapeado p/ `processing`)* | `authorized` | Intermediário | Valor pré-autorizado no cartão aguardando captura explícita (quando aplicável) |
| `paid` | `paid` | Confirmado (Não terminal) | Pago e confirmado autoritativamente; permite estorno ou disputa posterior |
| `failed` | `failed` | Terminal da Tentativa *(Pedido reelegível)* | Recusado pelo emissor/antifraude/validação |
| `expired` | `expired` | Terminal da Tentativa *(Pedido reelegível)* | Expirou prazo do QR Code Pix ou sessão sem pagamento |
| `cancelled` | `cancelled` | Terminal | Cancelado antes da captura/pagamento (ou por alteração de frete antes de pagar) |
| `partially_refunded` | `partially_refunded` | Pós-Pagamento (Não terminal) | Parte do saldo devolvida com confirmação do provedor |
| `refunded` | `refunded` | Terminal | Totalidade do valor pago devolvida e confirmada pelo provedor |
| `disputed` | `disputed` | Em Mediação | Contestação aberta pelo pagador; saldo sob bloqueio temporário |
| *(agrupado em `disputed`)* | `chargeback` | Terminal / Pós-Disputa | Chargeback perdido/confirmado pelo emissor/adquirente |

**Regra de Auditoria (§20):** além do status normalizado, toda transição gravará **`provider_raw_status`** e **`provider_raw_status_detail`** (ex.: MP `"accredited"` / `"cc_rejected_insufficient_amount"`; Asaas `"RECEIVED"` / `"OVERDUE"`), preservando rastreabilidade total sem perda semântica.

---

## 2. Diagrama de Transições Válidas

```mermaid
stateDiagram-v2
  [*] --> created
  created --> pending: Cobrança/QR criado
  created --> processing: Análise antifraude / 3DS
  created --> authorized: Pré-autorização
  created --> paid: Aprovação síncrona
  created --> failed: Recusa síncrona

  pending --> processing: Pagamento submetido / 3DS
  pending --> paid: Pix liquidado / Cartão aprovado
  pending --> expired: TTL expirado
  pending --> cancelled: Cancelado antes do pagamento
  pending --> failed: Falha / recusa

  processing --> authorized: Pré-autorizado
  processing --> paid: Aprovado autoritativamente
  processing --> failed: Recusado após análise
  processing --> cancelled: Cancelado / estornado antes de capturar

  authorized --> paid: Capturado
  authorized --> cancelled: Autorização cancelada / liberada
  authorized --> expired: Prazo de captura expirado

  paid --> partially_refunded: Estorno parcial confirmado
  paid --> refunded: Estorno integral confirmado
  paid --> disputed: Mediação / MED / contestação aberta

  partially_refunded --> partially_refunded: Novo estorno parcial dentro do saldo
  partially_refunded --> refunded: Saldo residual 100% estornado
  partially_refunded --> disputed: Contestação no saldo restante

  disputed --> paid: Disputa ganha pelo lojista
  disputed --> refunded: Acordo / devolução voluntária
  disputed --> chargeback: Contestação perdida definitiva
```

---

## 3. Mapeamento Normalizado por Provedor

| Status Normalizado | Mercado Pago | Pagar.me API v5 | Efí Cobranças (Cartão) | Asaas (Pix) | Stripe Brasil |
|---|---|---|---|---|---|
| `pending` | `pending`, `in_process` (Pix aguardando) | `pending`, `waiting_payment` | `new`, `waiting` | `PENDING` | `requires_payment_method`, `requires_confirmation`, `requires_action` |
| `processing` | `in_process` (análise cartão) | `processing` | `identified` | `BANK_PROCESSING` *(quando aplicável)* | `processing` |
| `authorized` | `authorized` | `authorized_pending_capture` | `approved` *(se pré-autorização 2 etapas)* | `AUTHORIZED` *(N/A Pix)* | `requires_capture` |
| `paid` | `approved` | `paid` | `paid`, `settled` | `RECEIVED`, `CONFIRMED` | `succeeded` |
| `failed` | `rejected` | `failed`, `not_authorized` | `unpaid` | `FAILED` *(se existir)* | `canceled` / `payment_failed` |
| `expired` | `expired` | `expired` | `expired` | `OVERDUE` (após vencimento) | Expirado |
| `cancelled` | `cancelled` | `canceled`, `voided` | `canceled` | `DELETED` | `canceled` |
| `partially_refunded` | `approved` com `refunded < amount` | `partial_refunded` | `partially_refunded` *(ou parcial via API)* | `PARTIALLY_REFUNDED` | `refunded` parcial |
| `refunded` | `refunded` | `refunded` | `refunded` | `REFUNDED` | `refunded` integral |
| `disputed` | `in_mediation` | `chargedback` / disputa aberta | `contested` | `CHARGEBACK_REQUESTED`, `IN_DISPUTE` | `charge.dispute.created` (`warning_needs_response` / `needs_response`) |
| `chargeback` | `charged_back` | `chargedback` (perdido definitivo) | `contested` definitivo | `CHARGEBACK_DISPUTE` (perdido) | `lost` |

*Justificativa de agrupamento `disputed` -> `chargeback`:* Na `000014` atual, `in_mediation` e `charged_back` compartilhavam `disputed`. Separar `chargeback` na evolução `02.2+` evita tratar uma mediação ainda reversível como perda definitiva na conciliação financeira.

---

## 4. Eventos Fora de Ordem & Confirmações Tardias (§20)

1. **Regressão proibida:** uma vez em `paid`, `partially_refunded`, `refunded` ou `chargeback`, webhooks atrasados informando `pending`, `processing`, `failed`, `expired` ou `cancelled` são **sempre descartados como `ignored_out_of_order`** e auditados.
2. **Aprovação após expiração ou cancelamento local:**
   - Se o pedido ainda está `confirmed` (não cancelado), porém a tentativa local tinha expirado (`expired`), a consulta autoritativa confirmando `paid` **promove legitimamente o pagamento para `paid`** (dinheiro entrou de fato na conta do lojista) e fecha o pedido financeiro;
   - Se o **pedido comercial já foi `cancelled`** e seu estoque foi restituído, **NUNCA rebaixa estoque automaticamente**: marca `LATE_APPROVAL_ON_CANCELLED_ORDER`, preserva estoque, grava alerta crítico na UI e instrui estorno ao comprador (regra já validada na Fase 6D em [`reconcile_retail_payment_tx`](../supabase/migrations/20260301000014_retail_payments_and_financial_governance.sql#L1119-L1121)).
