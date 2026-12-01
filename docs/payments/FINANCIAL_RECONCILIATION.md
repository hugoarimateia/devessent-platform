# Especificação de Conciliação Financeira, Estornos e Chargebacks

> **Subfase:** `02.1` — Transparência Financeira & Operações Pós-Venda (`§21`, `§22`)

---

## 1. Conciliação Financeira Real vs Estimada (§21)

### Dados que cada transação deve registrar em `retail_payments` (`02.2+` / `02.6`)

| Campo | Significado | Regra de Fonte (`fee_source`) |
|---|---|---|
| `amount_cents` | **Valor bruto** cobrado do comprador em centavos inteiros | Sempre autoritativo do pedido (`retail_orders.total_cents`) |
| `provider_fee_cents` | Taxa total retida pelo provedor nesta venda (intermediação + eventual parcela absorvida) | Preenchido apenas se retornado pelo provedor ou marcado conforme `fee_source` |
| `net_amount_cents` | **Valor líquido** destinado à conta do lojista | `amount_cents - provider_fee_cents - refunded_amount_cents` quando disponível |
| `fee_source` | `provider_reported` \| `calculated` \| `estimated` \| `unavailable` | **Nunca exibir número `estimated` como se fosse definitivo do provedor** |
| `installments` / `installment_amount_cents` | Parcelas contratadas e valor por parcela | `1` para Pix / à vista |
| `settlement_expected_at` / `settled_at` | Data prevista pelo provedor vs data efetiva de liberação | Exibir `A confirmar pelo provedor` se a API não informar |
| `refunded_amount_cents` | Total já estornado com confirmação do provedor | Soma dos estornos confirmados em `retail_payment_refunds` |
| `divergence_alert` | Alerta de inconsistência (valor/conta/moeda/aprovação tardia) | Bloqueia aprovação automática até revisão |

### Disponibilidade Real de Taxas e Liquidação por Provedor

| Provedor | Endpoint / Campo Real de Taxa & Líquido | Data de Recebimento | Limitação Honesta |
|---|---|---|---|
| **Mercado Pago** (`/v1/payments/{id}`) | `fee_details[]` (`mercadopago_fee`, `financing_fee`, `fee_payer`) + `transaction_details.net_received_amount` | `money_release_date` + status `"pending"`/`"released"` | **Orders API** possui resposta mais enxuta em taxas por item; requer fallback via Payments API ou **Releases Report** para conciliação contábil completa |
| **Pagar.me API v5** | Objeto `charges[]` + `payables` / `split` / `gateway_response` *(validar campos exatos no Sandbox na `02.5`)* | `payables[].payment_date` | Taxa líquida/data exata podem consolidar segundos após captura (buscar no webhook `charge.paid` / `payables`) |
| **Efí Cobranças (Cartão)** | Histórico / detalhe de cobrança via `GET /v1/charge/:id` *(confirmar discriminação de taxa por parcela na resposta API em Sandbox)* | Parcela a parcela ou D+30 conforme plano | Se API não expor taxa líquida na criação, registrar `fee_source = "unavailable"` ou `"estimated"` com aviso explícito na UI |
| **Asaas (Pix)** | `value`, `netValue` no objeto de cobrança (`/v3/payments/{id}`) | `estimatedCreditDate` / `confirmedDate` | Pix padrão tem tarifa fixa simples (`R$ 1,99`), tornando `netValue` direto |
| **Stripe Brasil** | `BalanceTransaction` vinculada à `Charge` (`fee`, `net`, `fee_details`) | `BalanceTransaction.available_on` | Requer 1 chamada adicional ou `expand: ["latest_charge.balance_transaction"]` |

**Visão no Painel (`/dashboard/retail/pagamentos` — Aba `Conciliação`):**
- Totais separados com clareza: **Bruto Confirmado**, **Taxas Informadas**, **Líquido Informado**, **A Receber (`settled_at IS NULL`)**, **Recebido (`settled_at IS NOT NULL`)**, **Estornos Confirmados**, **Em Disputa / Chargeback** e **Divergências Abertas**.

---

## 2. Estornos Totais, Parciais e Sucessivos (§22)

### Auditoria do Fluxo Atual (`000014` & `retail-payment-service.ts`)
- **O que já funciona bem:**
  - `CurrencyInput` preservado em [`retail-payment-detail.tsx:314`](../src/modules/retail/components/retail-payment-detail.tsx#L314) impedindo erros decimais;
  - Bloqueio em `record_retail_payment_refund_tx` garantindo `refunded_amount_cents + new <= amount_cents`;
  - Trava em `cancel_retail_order` impedindo repor estoque de pedido pago sem reembolso integral confirmado.
- **Falhas identificadas que serão corrigidas nas fases seguintes:**
  1. **Conexão incorreta no estorno:** `requestConfirmedRefund` hoje busca a conexão ativa atual do tenant (`loadDecryptedActiveConnection(admin, tenantId)`) em vez da conexão gravada em **`payment.connectionId`**. No hub multiprovedor, estorno deve ir **obrigatoriamente** para a mesma `connection_id` + `provider` da cobrança original.
  2. **Chave de idempotência instável na UI:** [`retail-payment-detail.tsx:157`](../src/modules/retail/components/retail-payment-detail.tsx#L157) gera `refund_${payment.id}_${amountCents}_${Date.now()}` a cada submit. Duplo clique ou retry de rede com `Date.now()` diferente gera chave nova. **Solução:** gerar UUID por intenção aberta no modal de confirmação e manter a mesma `idempotencyKey` em caso de timeout/retry daquela intenção.
  3. **Estornos assíncronos (`pending`):** [`mercado-pago-sandbox.provider.ts:569`](../src/modules/retail/payments/providers/mercado-pago-sandbox.provider.ts#L569) lança erro se `data.status !== "approved"`, mas alguns provedores/bandeiras retornam estorno `pending` para confirmação posterior via webhook. **Solução (`02.6`):** criar tabela **`retail_payment_refunds`** permitindo status `pending` (já reservando saldo estornável com cálculo `amount_cents - sum(approved + pending)` para impedir estornos concorrentes acima de 100%) e finalizar por webhook/reconciliação!
  4. **Diálogo acessível (`<ConfirmationDialog>`):** exigir confirmação explícita antes de disparar estorno financeiro irreversível.

---

## 3. Chargebacks e Disputas

- Quando o provedor notificar contestação (MP `in_mediation` / `charged_back`, Pagar.me `charge.chargedback`, Stripe `charge.dispute.created`, Asaas `CHARGEBACK_*`):
  1. Atualizar pagamento para `disputed` (ou `chargeback` quando definitivo perdido);
  2. Gravar `retail_payment_events` + `AuditLog` sem apagar histórico;
  3. Impedir novo checkout duplicado para o mesmo pedido e exibir alerta operacional visível ao `owner`/`manager` com orientações de defesa direto no portal oficial do provedor;
  4. Caso a disputa seja **ganha** pelo lojista (webhook informando resolução favorável), retornar estado para `paid` (ou `partially_refunded` conforme saldo) mantendo o histórico completo da disputa.
