# Changelog

O que mudou, uma entrada por parte entregue, da mais nova para a mais antiga. Formato baseado no
[Keep a Changelog](https://keepachangelog.com/pt-BR/). Ainda não há versão publicada.

## Parte 04 — Telas do embarcador (2026-12-18)

O embarcador acompanha cada carga por um totem que muda com o estado, e acha qualquer carga pela busca.

### Adicionado

- Nome opcional da carga (por exemplo, NF 4821), que o motorista também vê.
- Lista com busca e filtros; no computador, a lista fica ao lado da carga escolhida.
- Nova carga com "Marcar no mapa" no site, distância em linha reta e o Pix com QR e contagem (`qrcode`).
- Detalhe com totem por estado, barra de etapas, linha do tempo, código em chips com WhatsApp e copiar, mapa ao
  vivo no rastreio e cancelar, liberar ou encerrar com diálogo de confirmação.
- Números ao vivo na API e na lista: quanto falta em linha reta, cobertura, sem sinal e parado.
- Página de Créditos com saldo e movimentos (`GET /credits`).

### Mudado

- O código da carga aparece em chips; o texto enviado pelo WhatsApp mantém os hífens.
- No site largo, o título da página começa onde começa o conteúdo.

## Parte 02 — Navegação e casca (2026-12-18)

O app e o site ganham lugares fixos: abas, menu e um voltar previsível.

### Adicionado

- Cabeçalho grafite com faixa âmbar em todas as telas, com os ícones do protótipo (`react-native-svg`).
- Abas próprias ([0054](docs/decisions/0054-own-tab-bar.md)): motorista com Início, Carteira e Conta; embarcador
  com Início, Cargas e Conta no celular.
- No site a partir de 640 px, menu do embarcador no topo: Cargas, Histórico, Nova carga e Conta.
- Tela de Histórico; Cargas ativas sem as encerradas e as de Pix vencido.

### Mudado

- "Sair" virou "Sair da conta" e foi para a aba Conta; a tela inicial perdeu os links soltos.
- "Excluir conta" aberta por link volta à Conta; o endereço do outro papel leva ao início.

## Parte 00 — Fundação do trabalho (2026-12-17)

Repositório reorganizado para contar uma história só. Nada muda para quem usa o produto.

### Adicionado

- `README.md`, `CLAUDE.md` e um índice da documentação por pergunta.
- 44 registros de decisão, 9 deles esperando o dono.
- ESLint com regras de tipos e fronteiras entre pastas, knip e hooks de commit.
- `pnpm docs:check`: links, specs, decisões e critérios de aceite, também na CI.
- Template de PR, agentes e a skill `/parte`.

### Mudado

- `STACK.md` virou oito documentos em `docs/architecture/`; `MVP.md`, `BACKLOG.md` e o roadmap viraram um
  `ROADMAP.md` só.
- Os 37 planos antigos foram para `docs/archive/`.

### Removido

- As skills `feature-cycle` e `ui-ux-cycle` e os quatro agentes antigos.

## MVP em desenvolvimento (2026-12-04 a 2026-12-16)

Feito antes das partes, nos [planos 0001 a 0035](docs/archive/README.md). Pix, endereço, e-mail e fotos são
simulados.

### Adicionado

- **Contas:** cadastro com aceite dos termos, login, sessões revogáveis, nova senha e confirmação por e-mail,
  limite de tentativas, sincronização entre abas e exclusão de conta.
- **Carga e Pix:** busca de endereço, preço com taxa, cobrança Pix com 30 min de validade, webhook assinado e
  crédito do embarcador.
- **Código e vínculo:** código de 12 caracteres, uma carga ativa por motorista e cancelamento com crédito.
- **Rastreio:** consentimento, GPS em segundo plano, fila offline e mapa do embarcador.
- **Encerramento:** foto do canhoto, cobertura, desfecho único e espera pela sincronização do celular.
- **Carteira:** prêmio, chave Pix e saque simulado.
- **Rotinas:** expiração do Pix e do código, entrega não comprovada e expurgo de pontos e registros.
- **Troca de motorista:** o embarcador libera ou o motorista desiste, uma vez por carga.
- Rascunho dos termos e da política de privacidade.

### Mudado

- Saque mínimo de R$ 14 e carência de 7 dias (antes, R$ 7 e 24 h).
- Telas do embarcador mais claras e acessíveis, com o canhoto visível.

## Base do monorepo (2026-11-25)

### Adicionado

- App Expo, API NestJS, regras compartilhadas e ferramentas do monorepo.
