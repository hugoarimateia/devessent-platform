# Análise Comercial de Taxas & Simulações Financeiras (`2026-11-30`)

> **Subfase:** `02.1` — Custos de Checkout Online, Simulações e Redução de Taxas (`§12`, `§13`)  
> **Regra de Transparência:** Apenas tarifas públicas de **checkout online** verificadas em `2026-11-30` são usadas. Itens sujeitos a proposta comercial estão sinalizados como *não disponível publicamente*. Jamais utiliza tarifas de maquininha física POS.

---

## 1. Classificação das Taxas Online por Categoria (§12)

| Provedor | Taxas Padrão Publicadas | Taxas Promocionais | Custos de Conta / Saque / Transferência / Disputa | Taxas Negociáveis / Sob Proposta Comercial |
|---|---|---|---|---|
| **Mercado Pago** *(Checkout Online)* | **Pix:** `0,99%` (D+0)<br>**Cartão à vista:** `4,98%` (D+0) · `4,48%` (D+14) · `3,98%` (D+30)<br>**Boleto:** `R$ 3,49` | Campanhas pontuais no painel do vendedor (não fixas em código) | Abertura/manutenção gratuita | Tabela parcelada absorvida pelo lojista varia por faixa/perfil no painel; redução por alto volume sob negociação comercial |
| **Pagar.me** *(Plano Essencial)* | **Pix:** `0,99%` (D+0)<br>**Cartão à vista:** `4,19%` (liquidação ~D+1/D+2)<br>**Parcelado ref. pública:** `~13,63%` (6x) / `~20,95%` (12x) — inclui antecipação curta<br>**Boleto:** `R$ 1,99` | Não aplica taxa de adesão/mensalidade | Mensalidade `R$ 0,00` no Plano Essencial; antifraude Stone incluso | **Plano Flex (D+15 / D+30 sem antecipação compulsória)** e taxas específicas de saque/chargeback: *não disponível publicamente (sob proposta comercial)* |
| **Efí Bank** *(Conta Digital + API)* | **Pix via API:** `1,19%` *(gratuidades de app não valem p/ API)*<br>**Cartão à vista:** `3,49%` (D+30)<br>**Cartão 2–6x:** `3,99%` (receb. parcela a parcela)<br>**Cartão 7–12x:** `4,39%`<br>**Antecipação cartão opcional:** `+1,29%` por parcela | Campanha inicial varia por período | Conta digital e API/Checkout/Split sem mensalidade | Desconto por alto volume sob contato comercial |
| **Asaas** *(Online)* | **Pix padrão:** `R$ 1,99` fixo/transação<br>**Cartão à vista (D+32):** `2,99% + R$ 0,49` *(bloqueado p/ Cartão Transparente PCI)*<br>**Cartão 2–6x:** `3,49% + R$ 0,49`<br>**Cartão 7–12x:** `3,99% + R$ 0,49`<br>**Antecipação cartão:** `~1,25%/mês` (à vista) / `~1,70%/mês` (parcelado) | **Primeiros 3 meses (novas contas):** Pix `R$ 0,99` fixo; Cartão 1x `1,99% + R$ 0,49`; 2–6x `2,49% + R$ 0,49`; 7–12x `2,99% + R$ 0,49` | Abertura/manutenção gratuita; PJ inclui **30 Pix/TED de saída gratuitos/mês** (MEI/PF Pix ilimitados); excedentes/saques conforme painel logado | Negociação de volume para Pix e cartão acima das faixas padrão: *sob proposta comercial* |
| **Stripe Brasil** | **Pix:** `1,19%` (`T+2`, min `R$ 0,50`, máx ~`US$ 3.000`)<br>**Cartão nacional:** `3,99% + R$ 0,39`<br>**Cartão internacional:** `+2%`<br>**Boleto:** `R$ 3,45` | Não há promoção padrão recorrente publicada | Conta gratuita; repasses em BRL para conta bancária mesma titularidade | **Parcelamento local brasileiro** e descontos de volume: *não disponível publicamente (sob consulta)* |

---

## 2. Break-Even Crítico do Pix Fixo vs Percentual

Comparando **Asaas Pix (`R$ 1,99` padrão / `R$ 0,99` promo 3m)** contra **Mercado Pago / Pagar.me Pix (`0,99%`)**:
- **Ponto de equilíbrio padrão (`R$ 1,99` vs `0,99%`):** `R$ 1,99 / 0,0099 = R$ 201,01` (**a partir de `R$ 201,02`, o Asaas é mais barato no Pix**; em tickets `R$ 20` a `R$ 200`, `0,99%` vence com larga folga).
- **Ponto de equilíbrio promocional 3 meses (`R$ 0,99` vs `0,99%`):** **`R$ 100,00`**.

---

## 3. Simulações Mensais Exatas (§12 — Aritmética em Centavos Reais)

> Cenário **Híbrido Payment Hub** abaixo combina: **Pix** no menor custo (`0,99%` via Mercado Pago/Pagar.me até `R$ 201,01` e `R$ 1,99` via Asaas acima de `R$ 201,01`) + **Cartão à vista** no menor custo transparente sem mTLS (`3,49%` via Efí Cobranças D+30).

### A. Mix 100% Pix

| Ticket | Vendas/mês | Faturamento Bruto | MP / Pagar.me (`0,99%`) | Efí API / Stripe (`1,19%`) | Asaas Padrão (`R$ 1,99`) | Híbrido Ideal (Pix Roteado) | Economia Híbrido vs MP |
|---:|---:|---:|---:|---:|---:|---:|---:|
| R$ 20,00 | 50 | R$ 1.000,00 | R$ 10,00 (`1,00%`) | R$ 12,00 (`1,20%`) | R$ 99,50 (`9,95%`) | **R$ 10,00 (`1,00%`)** | R$ 0,00 |
| R$ 20,00 | 100 | R$ 2.000,00 | R$ 20,00 (`1,00%`) | R$ 24,00 (`1,20%`) | R$ 199,00 (`9,95%`) | **R$ 20,00 (`1,00%`)** | R$ 0,00 |
| R$ 20,00 | 500 | R$ 10.000,00 | R$ 100,00 (`1,00%`) | R$ 120,00 (`1,20%`) | R$ 995,00 (`9,95%`) | **R$ 100,00 (`1,00%`)** | R$ 0,00 |
| R$ 20,00 | 1.000 | R$ 20.000,00 | R$ 200,00 (`1,00%`) | R$ 240,00 (`1,20%`) | R$ 1.990,00 (`9,95%`) | **R$ 200,00 (`1,00%`)** | R$ 0,00 |
| R$ 50,00 | 50 | R$ 2.500,00 | R$ 25,00 (`1,00%`) | R$ 30,00 (`1,20%`) | R$ 99,50 (`3,98%`) | **R$ 25,00 (`1,00%`)** | R$ 0,00 |
| R$ 50,00 | 100 | R$ 5.000,00 | R$ 50,00 (`1,00%`) | R$ 60,00 (`1,20%`) | R$ 199,00 (`3,98%`) | **R$ 50,00 (`1,00%`)** | R$ 0,00 |
| R$ 50,00 | 500 | R$ 25.000,00 | R$ 250,00 (`1,00%`) | R$ 300,00 (`1,20%`) | R$ 995,00 (`3,98%`) | **R$ 250,00 (`1,00%`)** | R$ 0,00 |
| R$ 50,00 | 1.000 | R$ 50.000,00 | R$ 500,00 (`1,00%`) | R$ 600,00 (`1,20%`) | R$ 1.990,00 (`3,98%`) | **R$ 500,00 (`1,00%`)** | R$ 0,00 |
| R$ 100,00 | 50 | R$ 5.000,00 | R$ 49,50 (`0,99%`) | R$ 59,50 (`1,19%`) | R$ 99,50 (`1,99%`) | **R$ 49,50 (`0,99%`)** | R$ 0,00 |
| R$ 100,00 | 100 | R$ 10.000,00 | R$ 99,00 (`0,99%`) | R$ 119,00 (`1,19%`) | R$ 199,00 (`1,99%`) | **R$ 99,00 (`0,99%`)** | R$ 0,00 |
| R$ 100,00 | 500 | R$ 50.000,00 | R$ 495,00 (`0,99%`) | R$ 595,00 (`1,19%`) | R$ 995,00 (`1,99%`) | **R$ 495,00 (`0,99%`)** | R$ 0,00 |
| R$ 100,00 | 1.000 | R$ 100.000,00 | R$ 990,00 (`0,99%`) | R$ 1.190,00 (`1,19%`) | R$ 1.990,00 (`1,99%`) | **R$ 990,00 (`0,99%`)** | R$ 0,00 |
| R$ 200,00 | 50 | R$ 10.000,00 | R$ 99,00 (`0,99%`) | R$ 119,00 (`1,19%`) | R$ 99,50 (`1,00%`) | **R$ 99,00 (`0,99%`)** | R$ 0,00 |
| R$ 200,00 | 100 | R$ 20.000,00 | R$ 198,00 (`0,99%`) | R$ 238,00 (`1,19%`) | R$ 199,00 (`1,00%`) | **R$ 198,00 (`0,99%`)** | R$ 0,00 |
| R$ 200,00 | 500 | R$ 100.000,00 | R$ 990,00 (`0,99%`) | R$ 1.190,00 (`1,19%`) | R$ 995,00 (`1,00%`) | **R$ 990,00 (`0,99%`)** | R$ 0,00 |
| R$ 200,00 | 1.000 | R$ 200.000,00 | R$ 1.980,00 (`0,99%`) | R$ 2.380,00 (`1,19%`) | R$ 1.990,00 (`1,00%`) | **R$ 1.980,00 (`0,99%`)** | R$ 0,00 |
| R$ 500,00 | 50 | R$ 25.000,00 | R$ 247,50 (`0,99%`) | R$ 297,50 (`1,19%`) | **R$ 99,50 (`0,40%`)** | **R$ 99,50 (`0,40%`)** | **+R$ 148,00** |
| R$ 500,00 | 100 | R$ 50.000,00 | R$ 495,00 (`0,99%`) | R$ 595,00 (`1,19%`) | **R$ 199,00 (`0,40%`)** | **R$ 199,00 (`0,40%`)** | **+R$ 296,00** |
| R$ 500,00 | 500 | R$ 250.000,00 | R$ 2.475,00 (`0,99%`) | R$ 2.975,00 (`1,19%`) | **R$ 995,00 (`0,40%`)** | **R$ 995,00 (`0,40%`)** | **+R$ 1.480,00** |
| R$ 500,00 | 1.000 | R$ 500.000,00 | R$ 4.950,00 (`0,99%`) | R$ 5.950,00 (`1,19%`) | **R$ 1.990,00 (`0,40%`)** | **R$ 1.990,00 (`0,40%`)** | **+R$ 2.960,00** |

### B. Mix 100% Cartão à Vista *(excluindo Asaas do Híbrido por bloqueio PCI SAQ-D)*

| Ticket | Vendas/mês | Bruto | MP D+0 (`4,98%`) | MP D+30 (`3,98%`) | Pagar.me D+2 (`4,19%`) | Efí D+30 (`3,49%`) | Stripe (`3,99%+0,39`) | Economia Efí vs MP D+0 | Economia Efí vs MP D+30 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| R$ 20,00 | 50 | R$ 1.000,00 | R$ 50,00 (`5,00%`) | R$ 40,00 (`4,00%`) | R$ 42,00 (`4,20%`) | **R$ 35,00 (`3,50%`)** | R$ 59,50 (`5,95%`) | **+R$ 15,00** | **+R$ 5,00** |
| R$ 20,00 | 100 | R$ 2.000,00 | R$ 100,00 (`5,00%`) | R$ 80,00 (`4,00%`) | R$ 84,00 (`4,20%`) | **R$ 70,00 (`3,50%`)** | R$ 119,00 (`5,95%`) | **+R$ 30,00** | **+R$ 10,00** |
| R$ 20,00 | 500 | R$ 10.000,00 | R$ 500,00 (`5,00%`) | R$ 400,00 (`4,00%`) | R$ 420,00 (`4,20%`) | **R$ 350,00 (`3,50%`)** | R$ 595,00 (`5,95%`) | **+R$ 150,00** | **+R$ 50,00** |
| R$ 20,00 | 1.000 | R$ 20.000,00 | R$ 1.000,00 (`5,00%`) | R$ 800,00 (`4,00%`) | R$ 840,00 (`4,20%`) | **R$ 700,00 (`3,50%`)** | R$ 1.190,00 (`5,95%`) | **+R$ 300,00** | **+R$ 100,00** |
| R$ 50,00 | 50 | R$ 2.500,00 | R$ 124,50 (`4,98%`) | R$ 99,50 (`3,98%`) | R$ 105,00 (`4,20%`) | **R$ 87,50 (`3,50%`)** | R$ 119,50 (`4,78%`) | **+R$ 37,00** | **+R$ 12,00** |
| R$ 50,00 | 100 | R$ 5.000,00 | R$ 249,00 (`4,98%`) | R$ 199,00 (`3,98%`) | R$ 210,00 (`4,20%`) | **R$ 175,00 (`3,50%`)** | R$ 239,00 (`4,78%`) | **+R$ 74,00** | **+R$ 24,00** |
| R$ 50,00 | 500 | R$ 25.000,00 | R$ 1.245,00 (`4,98%`) | R$ 995,00 (`3,98%`) | R$ 1.050,00 (`4,20%`) | **R$ 875,00 (`3,50%`)** | R$ 1.195,00 (`4,78%`) | **+R$ 370,00** | **+R$ 120,00** |
| R$ 50,00 | 1.000 | R$ 50.000,00 | R$ 2.490,00 (`4,98%`) | R$ 1.990,00 (`3,98%`) | R$ 2.100,00 (`4,20%`) | **R$ 1.750,00 (`3,50%`)** | R$ 2.390,00 (`4,78%`) | **+R$ 740,00** | **+R$ 240,00** |
| R$ 100,00 | 50 | R$ 5.000,00 | R$ 249,00 (`4,98%`) | R$ 199,00 (`3,98%`) | R$ 209,50 (`4,19%`) | **R$ 174,50 (`3,49%`)** | R$ 219,00 (`4,38%`) | **+R$ 74,50** | **+R$ 24,50** |
| R$ 100,00 | 100 | R$ 10.000,00 | R$ 498,00 (`4,98%`) | R$ 398,00 (`3,98%`) | R$ 419,00 (`4,19%`) | **R$ 349,00 (`3,49%`)** | R$ 438,00 (`4,38%`) | **+R$ 149,00** | **+R$ 49,00** |
| R$ 100,00 | 500 | R$ 50.000,00 | R$ 2.490,00 (`4,98%`) | R$ 1.990,00 (`3,98%`) | R$ 2.095,00 (`4,19%`) | **R$ 1.745,00 (`3,49%`)** | R$ 2.190,00 (`4,38%`) | **+R$ 745,00** | **+R$ 245,00** |
| R$ 100,00 | 1.000 | R$ 100.000,00 | R$ 4.980,00 (`4,98%`) | R$ 3.980,00 (`3,98%`) | R$ 4.190,00 (`4,19%`) | **R$ 3.490,00 (`3,49%`)** | R$ 4.380,00 (`4,38%`) | **+R$ 1.490,00** | **+R$ 490,00** |
| R$ 200,00 | 50 | R$ 10.000,00 | R$ 498,00 (`4,98%`) | R$ 398,00 (`3,98%`) | R$ 419,00 (`4,19%`) | **R$ 349,00 (`3,49%`)** | R$ 418,50 (`4,18%`) | **+R$ 149,00** | **+R$ 49,00** |
| R$ 200,00 | 100 | R$ 20.000,00 | R$ 996,00 (`4,98%`) | R$ 796,00 (`3,98%`) | R$ 838,00 (`4,19%`) | **R$ 698,00 (`3,49%`)** | R$ 837,00 (`4,18%`) | **+R$ 298,00** | **+R$ 98,00** |
| R$ 200,00 | 500 | R$ 100.000,00 | R$ 4.980,00 (`4,98%`) | R$ 3.980,00 (`3,98%`) | R$ 4.190,00 (`4,19%`) | **R$ 3.490,00 (`3,49%`)** | R$ 4.185,00 (`4,18%`) | **+R$ 1.490,00** | **+R$ 490,00** |
| R$ 200,00 | 1.000 | R$ 200.000,00 | R$ 9.960,00 (`4,98%`) | R$ 7.960,00 (`3,98%`) | R$ 8.380,00 (`4,19%`) | **R$ 6.980,00 (`3,49%`)** | R$ 8.370,00 (`4,18%`) | **+R$ 2.980,00** | **+R$ 980,00** |
| R$ 500,00 | 50 | R$ 25.000,00 | R$ 1.245,00 (`4,98%`) | R$ 995,00 (`3,98%`) | R$ 1.047,50 (`4,19%`) | **R$ 872,50 (`3,49%`)** | R$ 1.017,00 (`4,07%`) | **+R$ 372,50** | **+R$ 122,50** |
| R$ 500,00 | 100 | R$ 50.000,00 | R$ 2.490,00 (`4,98%`) | R$ 1.990,00 (`3,98%`) | R$ 2.095,00 (`4,19%`) | **R$ 1.745,00 (`3,49%`)** | R$ 2.034,00 (`4,07%`) | **+R$ 745,00** | **+R$ 245,00** |
| R$ 500,00 | 500 | R$ 250.000,00 | R$ 12.450,00 (`4,98%`) | R$ 9.950,00 (`3,98%`) | R$ 10.475,00 (`4,19%`) | **R$ 8.725,00 (`3,49%`)** | R$ 10.170,00 (`4,07%`) | **+R$ 3.725,00** | **+R$ 1.225,00** |
| R$ 500,00 | 1.000 | R$ 500.000,00 | R$ 24.900,00 (`4,98%`) | R$ 19.900,00 (`3,98%`) | R$ 20.950,00 (`4,19%`) | **R$ 17.450,00 (`3,49%`)** | R$ 20.340,00 (`4,07%`) | **+R$ 7.450,00** | **+R$ 2.450,00** |

### C. Mix 50% Pix / 50% Cartão à Vista *(Líquido = Bruto − Taxas)*

| Ticket | Vendas/mês | Bruto | MP D+0 | MP D+30 | Pagar.me Essencial | Efí Completo | Stripe BR | Híbrido Hub *(Pix + Efí Cartão)* | Líquido Híbrido | Economia Híbrido vs MP D+0 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| R$ 20,00 | 50 | R$ 1.000,00 | R$ 30,00 (`3,00%`) | R$ 25,00 (`2,50%`) | R$ 26,00 (`2,60%`) | R$ 23,50 (`2,35%`) | R$ 35,75 (`3,57%`) | **R$ 22,50 (`2,25%`)** | R$ 977,50 | **+R$ 7,50** |
| R$ 20,00 | 100 | R$ 2.000,00 | R$ 60,00 (`3,00%`) | R$ 50,00 (`2,50%`) | R$ 52,00 (`2,60%`) | R$ 47,00 (`2,35%`) | R$ 71,50 (`3,57%`) | **R$ 45,00 (`2,25%`)** | R$ 1.955,00 | **+R$ 15,00** |
| R$ 20,00 | 500 | R$ 10.000,00 | R$ 300,00 (`3,00%`) | R$ 250,00 (`2,50%`) | R$ 260,00 (`2,60%`) | R$ 235,00 (`2,35%`) | R$ 357,50 (`3,57%`) | **R$ 225,00 (`2,25%`)** | R$ 9.775,00 | **+R$ 75,00** |
| R$ 20,00 | 1.000 | R$ 20.000,00 | R$ 600,00 (`3,00%`) | R$ 500,00 (`2,50%`) | R$ 520,00 (`2,60%`) | R$ 470,00 (`2,35%`) | R$ 715,00 (`3,57%`) | **R$ 450,00 (`2,25%`)** | R$ 19.550,00 | **+R$ 150,00** |
| R$ 50,00 | 50 | R$ 2.500,00 | R$ 74,75 (`2,99%`) | R$ 62,25 (`2,49%`) | R$ 65,00 (`2,60%`) | R$ 58,75 (`2,35%`) | R$ 74,75 (`2,99%`) | **R$ 56,25 (`2,25%`)** | R$ 2.443,75 | **+R$ 18,50** |
| R$ 50,00 | 100 | R$ 5.000,00 | R$ 149,50 (`2,99%`) | R$ 124,50 (`2,49%`) | R$ 130,00 (`2,60%`) | R$ 117,50 (`2,35%`) | R$ 149,50 (`2,99%`) | **R$ 112,50 (`2,25%`)** | R$ 4.887,50 | **+R$ 37,00** |
| R$ 50,00 | 500 | R$ 25.000,00 | R$ 747,50 (`2,99%`) | R$ 622,50 (`2,49%`) | R$ 650,00 (`2,60%`) | R$ 587,50 (`2,35%`) | R$ 747,50 (`2,99%`) | **R$ 562,50 (`2,25%`)** | R$ 24.437,50 | **+R$ 185,00** |
| R$ 50,00 | 1.000 | R$ 50.000,00 | R$ 1.495,00 (`2,99%`) | R$ 1.245,00 (`2,49%`) | R$ 1.300,00 (`2,60%`) | R$ 1.175,00 (`2,35%`) | R$ 1.495,00 (`2,99%`) | **R$ 1.125,00 (`2,25%`)** | R$ 48.875,00 | **+R$ 370,00** |
| R$ 100,00 | 50 | R$ 5.000,00 | R$ 149,25 (`2,99%`) | R$ 124,25 (`2,48%`) | R$ 129,50 (`2,59%`) | R$ 117,00 (`2,34%`) | R$ 139,25 (`2,79%`) | **R$ 112,00 (`2,24%`)** | R$ 4.888,00 | **+R$ 37,25** |
| R$ 100,00 | 100 | R$ 10.000,00 | R$ 298,50 (`2,99%`) | R$ 248,50 (`2,48%`) | R$ 259,00 (`2,59%`) | R$ 234,00 (`2,34%`) | R$ 278,50 (`2,79%`) | **R$ 224,00 (`2,24%`)** | R$ 9.776,00 | **+R$ 74,50** |
| R$ 100,00 | 500 | R$ 50.000,00 | R$ 1.492,50 (`2,99%`) | R$ 1.242,50 (`2,48%`) | R$ 1.295,00 (`2,59%`) | R$ 1.170,00 (`2,34%`) | R$ 1.392,50 (`2,79%`) | **R$ 1.120,00 (`2,24%`)** | R$ 48.880,00 | **+R$ 372,50** |
| R$ 100,00 | 1.000 | R$ 100.000,00 | R$ 2.985,00 (`2,99%`) | R$ 2.485,00 (`2,48%`) | R$ 2.590,00 (`2,59%`) | R$ 2.340,00 (`2,34%`) | R$ 2.785,00 (`2,79%`) | **R$ 2.240,00 (`2,24%`)** | R$ 97.760,00 | **+R$ 745,00** |
| R$ 200,00 | 50 | R$ 10.000,00 | R$ 298,50 (`2,99%`) | R$ 248,50 (`2,48%`) | R$ 259,00 (`2,59%`) | R$ 234,00 (`2,34%`) | R$ 268,75 (`2,69%`) | **R$ 224,00 (`2,24%`)** | R$ 9.776,00 | **+R$ 74,50** |
| R$ 200,00 | 100 | R$ 20.000,00 | R$ 597,00 (`2,99%`) | R$ 497,00 (`2,48%`) | R$ 518,00 (`2,59%`) | R$ 468,00 (`2,34%`) | R$ 537,50 (`2,69%`) | **R$ 448,00 (`2,24%`)** | R$ 19.552,00 | **+R$ 149,00** |
| R$ 200,00 | 500 | R$ 100.000,00 | R$ 2.985,00 (`2,99%`) | R$ 2.485,00 (`2,48%`) | R$ 2.590,00 (`2,59%`) | R$ 2.340,00 (`2,34%`) | R$ 2.687,50 (`2,69%`) | **R$ 2.240,00 (`2,24%`)** | R$ 97.760,00 | **+R$ 745,00** |
| R$ 200,00 | 1.000 | R$ 200.000,00 | R$ 5.970,00 (`2,99%`) | R$ 4.970,00 (`2,48%`) | R$ 5.180,00 (`2,59%`) | R$ 4.680,00 (`2,34%`) | R$ 5.375,00 (`2,69%`) | **R$ 4.480,00 (`2,24%`)** | R$ 195.520,00 | **+R$ 1.490,00** |
| R$ 500,00 | 50 | R$ 25.000,00 | R$ 746,25 (`2,99%`) | R$ 621,25 (`2,48%`) | R$ 647,50 (`2,59%`) | R$ 585,00 (`2,34%`) | R$ 657,25 (`2,63%`) | **R$ 486,00 (`1,94%`)** | R$ 24.514,00 | **+R$ 260,25** |
| R$ 500,00 | 100 | R$ 50.000,00 | R$ 1.492,50 (`2,99%`) | R$ 1.242,50 (`2,48%`) | R$ 1.295,00 (`2,59%`) | R$ 1.170,00 (`2,34%`) | R$ 1.314,50 (`2,63%`) | **R$ 972,00 (`1,94%`)** | R$ 49.028,00 | **+R$ 520,50** |
| R$ 500,00 | 500 | R$ 250.000,00 | R$ 7.462,50 (`2,99%`) | R$ 6.212,50 (`2,48%`) | R$ 6.475,00 (`2,59%`) | R$ 5.850,00 (`2,34%`) | R$ 6.572,50 (`2,63%`) | **R$ 4.860,00 (`1,94%`)** | R$ 245.140,00 | **+R$ 2.602,50** |
| R$ 500,00 | 1.000 | R$ 500.000,00 | R$ 14.925,00 (`2,99%`) | R$ 12.425,00 (`2,48%`) | R$ 12.950,00 (`2,59%`) | R$ 11.700,00 (`2,34%`) | R$ 13.145,00 (`2,63%`) | **R$ 9.720,00 (`1,94%`)** | R$ 490.280,00 | **+R$ 5.205,00** |

### D. Mix com Parcelado 6x (`40% Pix / 30% Cartão 1x / 30% Cartão 6x`)

| Ticket | Vendas/mês | Bruto | MP D+0 *(juros comprador)* | MP D+30 *(juros comprador)* | Pagar.me Essencial *(6x D+2 ref. lojista 13,63%)* | Efí Completo *(6x 3,99% parcela/parcela)* | Híbrido *(Pix MP 0,99% + Efí Cartão s/ antec.)* |
|---:|---:|---:|---:|---:|---:|---:|---:|
| R$ 100,00 | 100 | R$ 10.000,00 | R$ 338,40 (`3,38%`) | R$ 278,40 (`2,78%`) | R$ 574,20 (`5,74%`) | R$ 272,00 (`2,72%`) | **R$ 264,00 (`2,64%`)** |
| R$ 100,00 | 500 | R$ 50.000,00 | R$ 1.692,00 (`3,38%`) | R$ 1.392,00 (`2,78%`) | R$ 2.871,00 (`5,74%`) | R$ 1.360,00 (`2,72%`) | **R$ 1.320,00 (`2,64%`)** |
| R$ 200,00 | 100 | R$ 20.000,00 | R$ 676,80 (`3,38%`) | R$ 556,80 (`2,78%`) | R$ 1.148,40 (`5,74%`) | R$ 544,00 (`2,72%`) | **R$ 528,00 (`2,64%`)** |
| R$ 200,00 | 500 | R$ 100.000,00 | R$ 3.384,00 (`3,38%`) | R$ 2.784,00 (`2,78%`) | R$ 5.742,00 (`5,74%`) | R$ 2.720,00 (`2,72%`) | **R$ 2.640,00 (`2,64%`)** |
| R$ 500,00 | 500 | R$ 250.000,00 | R$ 8.460,00 (`3,38%`) | R$ 6.960,00 (`2,78%`) | R$ 14.355,00 (`5,74%`) | R$ 6.800,00 (`2,72%`) | **R$ 6.600,00 (`2,64%`)** |

*Observação importante sobre fluxo de caixa no parcelado:* MP D+30 antecipa o valor integral em 30 dias enquanto o comprador paga juros ao emissor/MP; Pagar.me Essencial adianta o saldo em D+1/D+2 embutindo o custo da antecipação (`~13,63%` em 6x); Efí `3,99%` paga parcela a parcela mês a mês (ou `+1,29%/parcela` para antecipar).

---

## 4. Como Reduzir as Taxas do Mercado Pago na Prática (§13)

| Alavanca no Mercado Pago | Economia / Efeito | Quem Controla | Pode ser alterada pela DevEssent / API? | Regra na DevEssent UI |
|---|---|---|---|---|
| **Prazo de recebimento no cartão:** migrar de *Na hora (D+0 · 4,98%)* para *14 dias (4,48%)* ou *30 dias (3,98%)* | Reduz até **`1,00 p.p.`** imediatamente (ex.: `R$ 1.000/mês` em 1.000 vendas de R$ 200) | **Lojista no painel Mercado Pago** (`Seu negócio > Custos`) | **NÃO** — API não altera o contrato de liberação da conta | Exibir **guia orientativo** no painel; jamais prometer redução automática pela API |
| **Juros de parcelamento:** manter repassado ao comprador vs absorver ("sem juros") | Lojista mantém taxa à vista (`3,98%–4,98%`) ao repassar juros ao comprador | **Painel do Lojista + parâmetros compatíveis na API** (`installments` respeitando regra da conta) | Parcial (API escolhe número máximo de parcelas ofertado; tabela de juros absorvidos depende da conta MP) | Sincronizar `max_installments` com regra comercial do lojista |
| **Priorizar Pix (`0,99%`) no checkout** | Reduz em ~`3,0` a `4,0 p.p.` vs cartão quando comprador prefere Pix | **DevEssent UX + Lojista** | **SIM** (destacar Pix primeiro / permitir toggle por modalidade) | Destaque visual limpo de Pix transparente com QR imediato |
| **Modalidade Checkout Pro vs Transparente** | **Paridade de tabela base** (não há desconto automático apenas por trocar Pro por Bricks/Orders) | Mercado Pago | N/A (ganho real é em **conversão** sem sair da loja) | Não vender Checkout Transparente como redutor de tarifa |
| **Negociação por volume** | Tarifas customizadas abaixo da tabela padrão | **Contrato comercial MP** | **NÃO** | Orientar lojistas com alto faturamento mensal |
