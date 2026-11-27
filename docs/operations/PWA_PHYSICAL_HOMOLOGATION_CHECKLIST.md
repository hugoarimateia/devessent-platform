# Checklist de Homologação Física — PWA, Mobile, Smooth Navigation & Inputs Monetários

> **Status Atual:** **PENDENTE DE EXECUÇÃO EM APARELHOS FÍSICOS PELO PROPRIETÁRIO**  
> Os testes automatizados existentes foram executados em emulação Playwright (Chromium Touch + WebKit mobile). A validação presencial em aparelhos reais (Android Chrome + iPhone Safari) é obrigatória antes de avançar para Projeto Piloto/Produção.

**URL de Homologação Staging:** `https://devessent-platform-staging.devessent.workers.dev`  
**Versão publicada:** `0b118f44-ce50-40d2-b8b2-28d1219b0dcb` (commit `e734b5d`)

---

## 1. Experiência Geral & Instalação PWA
- [ ] Acessar `/login` no Chrome (Android) e Safari (iOS) e verificar se o **favicon oficial** aparece corretamente na aba.
- [ ] Instalar o PWA (Android: "Instalar aplicativo" / banner DevEssent; iOS: Compartilhar → "Adicionar à Tela de Início").
- [ ] Confirmar nome exibido na tela inicial (`DevEssent`) e ícone sem cortes ou bordas estranhas.
- [ ] Abrir o app instalado e confirmar modo **standalone** (sem barra de endereço do navegador).
- [ ] Realizar login com conta demonstrativa autorizada e alternar entre **Modo Claro** e **Modo Escuro**.
- [ ] Fechar completamente o aplicativo standalone, reabrir e confirmar preservação da sessão autenticada.
- [ ] Realizar logout e confirmar retorno limpo para `/login`.

## 2. Mobile Experience (Android & iOS Físicos)
- [ ] Na página `/` e `/login`, rolar verticalmente até o fim com o teclado aberto e fechado sem travamentos de scroll.
- [ ] No `/dashboard`, rolar até os cartões inferiores ("Ações rápidas") e voltar ao topo sem bloqueios de overscroll.
- [ ] Abrir e fechar o menu lateral (Drawer) por toque; navegar para Produtos, Pedidos e Pagamentos pelo menu.
- [ ] Inspecionar KPIs, gráficos (toque nas barras) e tabelas responsivas em cartões empilhados sem nenhum scroll horizontal acidental.

## 3. Smooth Navigation
- [ ] Alternar rapidamente entre `Visão geral` → `Produtos` → `Pedidos` → `Pagamentos` → `Membros` → `Configurações`.
- [ ] Confirmar persistência visual da Sidebar e Topbar sem recarregamento brusco ("piscada" branca ou perda de estado visual).

## 4. Retail & Hotfix de Inputs Monetários (Testar com Registro Descartável)
- [ ] Abrir `/dashboard/retail/produtos/novo`.
- [ ] Tocar no campo **Preço Venda (R$)** e confirmar abertura do **teclado decimal** sem auto-zoom da tela no iOS.
- [ ] Limpar todo o campo e digitar caractere por caractere: `6` → `69` → `69,9` → `69,90`, depois `1500` → `1500,50`, validando ausência de acúmulo de zeros ou multiplicação indevida (`6009,00`).
- [ ] Testar `Backspace` ao fim do número, edição no meio do número e seleção total seguida de substituição.
- [ ] Informar também um **Preço Comparativo** válido (ex.: `89,90`) e validar que deixá-lo vazio permanece opcional (`null`).
- [ ] Adicionar atributo `Tamanho: P, M, G` e editar preços diferentes em cada variante de forma independente.
- [ ] Salvar o produto descartável, recarregar a página de edição e confirmar que os valores digitados permanecem exatos.
- [ ] Abrir o produto no catálogo (`/dashboard/retail/produtos`) e na vitrine (`/loja/<slug>/produto/<slug>`).
- [ ] Adicionar à sacola e abrir `/loja/<slug>/finalizar` confirmando o preço exato no resumo (sem executar cobrança real); ao final, excluir apenas o produto de teste criado.

## 5. Resiliência de Rede & Service Worker (PWA)
- [ ] Com o PWA instalado aberto, ativar **Modo Avião** e tentar navegar para rota sem rede -> confirmar exibição limpa da página `/offline`.
- [ ] Desativar **Modo Avião** e acionar atualização/recarregamento -> confirmar recuperação sem loop infinito.
- [ ] Confirmar em modo anônimo / dev tools (quando aplicável) que vitrines públicas `/loja/*` não instalam o PWA administrativo e que rotas privadas não ficam acessíveis sem sessão válida quando offline.
