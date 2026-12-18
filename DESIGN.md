---

name: Rastreio Fácil
description: Rastreio de carga pelo celular do motorista, pago por carga.
---

<!-- SEED: established with the user before implementation; re-run /impeccable document once there's code to capture the actual tokens and components. -->

# Design System: Rastreio Fácil

## Overview

**Creative North Star: "Luz de Posto"**

O posto de estrada à noite: a cobertura iluminada, a faixa colorida da testeira e o totem de preços com
números grandes, legíveis de longe. O Rastreio Fácil usa esse mundo em quatro coisas só: paleta,
tipografia, densidade e um gesto próprio, o **totem**. Layout, navegação e controles seguem o padrão
da plataforma (iOS, Android e web). O padrão de interação já decidido continua: mapa em tela cheia com
painel inferior no celular, e lista de cargas ativas primeiro no desktop.

O chrome (cabeçalho, totem) é grafite, com uma faixa âmbar logo abaixo do cabeçalho. A área de
trabalho é clara e fria, com cartões brancos. O âmbar marca o que é vivo e importante: os números do
totem, o caminhão no mapa, a ação principal no cabeçalho. Tudo é cor chapada, sem gradiente, textura
ou brilho.

Rejeitado pelo usuário: neumorfismo, sombra dura deslocada (neobrutalismo), parecer app de corrida
ou delivery, parecer sistema antigo de transportadora e qualquer enfeite informal (letreiro pintado à
mão, frase de para-choque).

**Key Characteristics:**

- Grafite e âmbar no chrome, fundo claro no trabalho.
- O totem: os números ao vivo da carga empilhados, grandes, em âmbar sobre grafite.
- Números em fonte estreita e tabular; texto na fonte do sistema.
- Calma: sem sinal é estado normal, em cinza, nunca alarme.
- Só tema claro no MVP; o totem já é escuro.

## Colors

Chrome grafite comprometido, uma cor de sinal (âmbar) e neutros frios. Valores iniciais do protótipo
escolhido; confirmar no build.

### Primary

- **Grafite de Cobertura** (#1F2326): barra superior e cabeçalho, totem, barra de abas, botões de
  mapa, rota percorrida, texto principal.
- **Âmbar de Totem** (#F2A516): números do totem, caminhão no mapa, faixa sob a barra superior,
  marcador da aba ativa e o botão principal de cada tela (preenchido, texto grafite).

### Neutral

- **Pátio** (#F3F3F0): fundo das áreas de trabalho e da lista.
- **Branco** (#FFFFFF): cartões, painéis sobre o mapa.
- **Asfalto Claro** (#E0E2DD): bordas de cartão e divisórias.
- **Cinza de Placa** (#5E6461): texto secundário, códigos, estado "sem sinal".
- **Grafite Claro** (#353A3D): divisórias dentro do totem.
- **Névoa** (#A9AEAB): texto secundário sobre grafite.

### State

- **Entregue** (#2E7D4F): só no selo e no ícone de entrega concluída.
- **Erro** (#B3261E): só em erro de formulário e na confirmação de ação destrutiva.

### Named Rules

**A Regra do Âmbar.** Âmbar aparece só sobre grafite, ou como preenchimento com texto grafite. Nunca
texto âmbar em fundo claro (contraste insuficiente).

**A Regra da Calma.** "Sem sinal" e "Parado" usam Cinza de Placa, nunca vermelho ou amarelo de alerta.

## Typography

**Texto:** fonte do sistema (SF Pro no iOS, Roboto no Android, `system-ui` na web), da plataforma,
sem marca própria.

**Números:** Archivo Narrow (600 e 700), via `@expo-google-fonts/archivo-narrow`, só para os números
do totem e o número principal de cada carga na lista. Algarismos sempre tabulares.

### Hierarchy

- **Totem** (Archivo Narrow 700, 38 px no desktop, 32 pt no celular): km aproximados que
  faltam e cobertura. Sem previsão de chegada na primeira versão.
- **Número da lista** (Archivo Narrow 700, 30 px): o número principal de cada carga, à direita.
- **Título** (sistema 800, 24 px): "Cargas ativas" e títulos de tela.
- **Rota** (sistema 700, 17 px; 20 px no painel): "Campinas → Ribeirão Preto".
- **Corpo** (sistema 400, 14 a 15 px): motorista, estado, metadados.
- **Código** (sistema 700, 12 a 13 px, espaçamento 1,2 px, maiúsculas): o código de 12 caracteres,
  sempre no topo do cartão.

## Layout

- **Desktop (web):** cabeçalho de 56 px com faixa âmbar de 5 px; lista de cargas de 420 px à
  esquerda; mapa ocupando o resto; totem no canto superior direito do mapa; painel da carga no rodapé
  do mapa.
- **Celular (app e site):** barra superior grafite com faixa âmbar de 5 px em todas as telas (título
  é a rota e, abaixo, o código); mapa entre a barra e o painel; painel inferior em Pátio que começa
  pelo totem; conteúdo em cartões brancos com borda; barra de abas grafite com marcador âmbar; uma
  etapa por tela no app do motorista.
- **Espaçamento:** base de 4 px; padding de cartão 14 a 16 px; 10 a 12 px entre cartões; 20 a 28 px
  nas margens.
- **Alvos de toque:** 44 pt no iOS e 48 dp no Android.

## Elevation & Depth

Plano por padrão: cartões da lista têm borda (Asfalto Claro), sem sombra. Só o que flutua sobre o mapa
ganha uma sombra ambiente suave e difusa.

**Shadow Vocabulary:**

- `0 8px 24px rgba(0,0,0,0.14)`: painel branco sobre o mapa.
- `0 10px 30px rgba(31,35,38,0.25)`: totem sobre o mapa.

**A Regra da Sombra Macia.** Nenhuma sombra com deslocamento duro ou sem desfoque, nem relevo de
neumorfismo.

## Shapes

- Cartões e painéis com cantos de 12 a 16 px; botões com 10 px; selos com 5 px.
- Cartão selecionado: borda grafite de 2 px, sem sombra extra.
- Ícones de mapa: círculo para origem e caminhão, quadrado para destino.

## Do's and Don'ts

### Do:

- **Do** mostrar o horário de todo número ao vivo ("posição de 15:02").
- **Do** manter o código da carga sempre no topo do cartão, no mesmo lugar em todas as telas.
- **Do** isolar "Cancelar carga", "Encerrar carga" e "Trocar motorista" com espaço próprio e só
  contorno.
- **Do** marcar etapas concluídas com sinal próprio (✓), sem fazê-las sumir.
- **Do** usar controles nativos da plataforma (botões, listas, abas, campos).
- **Do** usar um só botão âmbar por tela, para a ação principal; as outras ações ficam em branco com
  borda.

### Don't:

- **Don't** usar neumorfismo nem sombra dura deslocada.
- **Don't** usar gradiente, textura, brilho ou tela escura com neon.
- **Don't** pôr texto âmbar sobre fundo claro.
- **Don't** usar vermelho ou amarelo de alerta para "sem sinal".
- **Don't** copiar o visual de app de corrida (painel branco liso, botão preto, campo cinza em pílula,
  botões redondos brancos sobre o mapa) nem de ERP cinza e cheio.
- **Don't** usar letreiro pintado à mão, frase de para-choque ou outro enfeite informal.
