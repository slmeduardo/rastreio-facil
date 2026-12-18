# Changelog

O que mudou, uma entrada por parte entregue, da mais nova para a mais antiga. Formato baseado no
[Keep a Changelog](https://keepachangelog.com/pt-BR/). Ainda não há versão publicada.

## Parte 03 — Telas de conta (2026-12-18)

Entrar, criar conta, senha, e-mail, Minha conta e excluir conta no visual novo, e a conta ganha um nome.

### Adicionado

- Nome na conta: primeiro nome do motorista ou nome da empresa, pedido no cadastro e trocado em Minha conta
  ([0056](docs/decisions/0056-editable-name.md)). Aparece no Início e some quando a conta é excluída.
- Aviso "Muitas tentativas" no login, com o tempo de espera contando.
- Excluir conta mostra o saldo ou crédito que se perde e, com carga em andamento, leva às cargas.

### Mudado

- Senha nova com pelo menos 10 caracteres ([0055](docs/decisions/0055-password-minimum-ten.md)).
- "Esqueci a senha" confirma com o e-mail mascarado; confirmar e-mail não mostra mais de qual conta é o link.
- Termos de uso dizem que o nome é guardado e apagado na exclusão.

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
