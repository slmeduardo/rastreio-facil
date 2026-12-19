# 09 — Dinheiro e antifraude

- **Status:** entregue
- **Branch:** `feat/money-antifraud`
- **Regras:** 4.2, 8, 11 e 15 (item 5) de [business-rules.md](../../product/business-rules.md);
  [0038](../../decisions/0038-reserve-fund.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O dinheiro guardado no provedor sempre cobre o que a plataforma deve, e quando não cobre os saques param sozinhos. A
plataforma separa um fundo de reserva a cada carga concluída, bloqueia contas fraudulentas e registra os sinais de
fraude para o suporte olhar. Deu certo quando uma conferência com falta bloqueia o saque seguinte com uma mensagem
calma, uma conta bloqueada não entra nem saca, e um canhoto com GPS falso ou rápido demais vira um alerta.

## Decisões fixas

Em 2026-12-18 o dono pediu que o trabalho seguisse sem esperar por ele ("vai embora fazendo, se precisar trocar a
gente vai fazendo"). Os valores abaixo são padrões do Claude e ficam em constantes; todos estão em "Riscos e em aberto"
para o dono decidir.

| Tema                    | Decisão                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fundo de reserva        | **R$ 0,80 por carga concluída** (10% dos R$ 8 da plataforma), num livro só de inclusão `reserve_fund_entries`, lançado pelo banco no mesmo instante da conclusão. Só o suporte usa o fundo (parte 12); nada automático o gasta                                                                                           |
| O que a plataforma deve | Créditos dos embarcadores + R$ 7 de cada carga paga, vinculada ou em rastreio + saldo dos motoristas ainda não sacado (a receber e disponível) + saques em andamento + fundo de reserva                                                                                                                                  |
| Conferência diária      | Tarefa diária compara o saldo do provedor com o que a plataforma deve e grava o resultado em `cash_reconciliations` (só inclusão). Conta também os créditos que não batem com o livro (função que já existe)                                                                                                             |
| Saldo do provedor       | Nova pergunta `balanceCents()` na porta do Pix. O provedor simulado calcula pelo banco (entradas pagas − saques enviados − taxas), então bate sempre, e os testes forçam uma falta                                                                                                                                       |
| Falta de caixa          | Novos saques recebem `503 withdrawals_paused` ("Saques pausados para conferência. Seu saldo está seguro.") até uma conferência sem falta; o suporte recebe e-mail (no MVP, o transporte de console). Cargas e créditos seguem normais                                                                                    |
| Bloqueio de conta       | `users.banned_at` e o motivo. Conta bloqueada não entra (`403 account_banned`), perde as sessões e não saca. O CPF dela entra em `banned_cpfs` (só o hash) e nenhuma outra conta saca com ele                                                                                                                            |
| Quem bloqueia           | Só um serviço interno, com o motivo gravado; o botão fica no painel da parte 12                                                                                                                                                                                                                                          |
| Bloqueio por aparelho   | Fica para a parte 07, que cria o identificador do aparelho                                                                                                                                                                                                                                                               |
| Sinais de fraude        | Tabela `fraud_flags` (só inclusão), preenchida por uma tarefa diária. Nenhum sinal mexe em dinheiro sozinho: o suporte decide na parte 12                                                                                                                                                                                |
| Quais sinais            | GPS falso (canhoto ou mais de 20% dos pontos marcados como simulados); canhoto rápido (menos de 10 min depois do início do rastreio, ou trajeto menor que 20% da distância da rota); par repetido (mesmo embarcador e motorista em 5 cargas concluídas em 30 dias); muitas trocas (motorista liberado 3 vezes em 7 dias) |

## Fora do escopo

| Item                                              | Onde entra                                          |
| ------------------------------------------------- | --------------------------------------------------- |
| Tela de alertas, botão de bloquear e usar o fundo | Parte 12                                            |
| Bloqueio por aparelho                             | Parte 07                                            |
| Saldo real do provedor                            | Parte 11                                            |
| Segurar o prêmio quando há alerta                 | Só se o dono pedir (hoje o período de 7 dias cobre) |

## Arquivos

Dono: `database` nas migrations; `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/rules.ts            alterar  RESERVE_FUND_CENTS_PER_LOAD: 80 e os limites dos sinais
packages/shared/src/errors.ts           alterar  withdrawals_paused, account_banned, cpf_banned
apps/api/drizzle/0034_money_antifraud.sql criar  reserve_fund_entries, cash_reconciliations, fraud_flags, banned_cpfs, users.banned_at; gatilhos
apps/api/src/db/schema.ts               alterar  tabelas novas
apps/api/src/payments/pix-provider.ts, fake-pix-provider.ts alterar  balanceCents()
apps/api/src/payments/cash-reconciliation.service.ts criar  conferência diária e bloqueio de saques
apps/api/src/wallet/wallet.service.ts   alterar  503 withdrawals_paused, recusa de conta ou CPF bloqueado
apps/api/src/auth/ban.service.ts        criar    bloquear conta (sessões, CPF)
apps/api/src/auth/auth.service.ts       alterar  403 account_banned no login e na sessão
apps/api/src/loads/fraud-flags.service.ts criar  sinais diários
apps/mobile/src/api/error-messages.ts   alterar  textos novos
docs/architecture/payments.md, CHANGELOG.md alterar
```

## Contratos

```ts
// POST /driver/wallet/withdrawals ganha:
// 503 { code: "withdrawals_paused" } | 403 { code: "account_banned" } | 409 { code: "cpf_banned" }
// Qualquer rota autenticada com conta bloqueada: 403 { code: "account_banned" }.
```

| Onde             | Texto                                                                        |
| ---------------- | ---------------------------------------------------------------------------- |
| Saque pausado    | "Saques pausados para conferência. Seu saldo está seguro. Tente mais tarde." |
| Acesso bloqueado | "Este acesso está bloqueado. Se acha que é um engano, fale com o suporte."   |
| CPF bloqueado    | "Este CPF não pode receber saques. Fale com o suporte."                      |

## Etapas

1. **Banco, conferência e fundo.** Fecha AC-09.1 a AC-09.3.
2. **Bloqueios e sinais.** Fecha AC-09.4 a AC-09.6.
3. **Textos no app, documentos, revisão e PR.**

## Critérios de aceite

### AC-09.1 — Fundo de reserva

- **Dado** uma carga em rastreio
- **Quando** ela é concluída (canhoto ou embarcador)
- **Então** o fundo ganha R$ 0,80 na mesma transação, uma vez só, e o banco recusa mudar ou apagar o lançamento
- **Prova:** teste `apps/api/src/payments/cash-reconciliation.int-spec.ts`

### AC-09.2 — Conferência sem falta

- **Dado** o provedor simulado e cargas, créditos e carteiras em vários estados
- **Quando** a conferência diária roda
- **Então** grava o saldo, cada parcela do que a plataforma deve e "sem falta", e os saques seguem
- **Prova:** teste `apps/api/src/payments/cash-reconciliation.int-spec.ts`

### AC-09.3 — Falta de caixa para os saques

- **Dado** um saldo do provedor menor que o devido
- **Quando** a conferência roda e um motorista pede saque
- **Então** a conferência grava a falta, o suporte recebe o aviso, o saque recebe `503 withdrawals_paused`, e a
  próxima conferência sem falta libera os saques
- **Prova:** teste `apps/api/src/payments/cash-reconciliation.int-spec.ts`

### AC-09.4 — Conta bloqueada

- **Dado** uma conta bloqueada pelo serviço
- **Quando** ela tenta entrar, usar a sessão antiga, confirmar uma nova senha ou sacar
- **Então** a sessão antiga recebe `401` (as sessões foram apagadas), login e recuperação de senha recebem
  `403 account_banned` sem criar sessão, e o saque recebe `403 account_banned`
- **Prova:** teste `apps/api/src/auth/ban.int-spec.ts`

### AC-09.5 — CPF bloqueado

- **Dado** o CPF de uma conta bloqueada
- **Quando** outra conta tenta o primeiro saque com ele
- **Então** recebe `409 cpf_banned`
- **Prova:** teste `apps/api/src/auth/ban.int-spec.ts`

### AC-09.6 — Sinais de fraude

- **Dado** um canhoto com GPS falso, um canhoto 5 min depois do início, um par com 5 cargas em 30 dias e um motorista
  liberado 3 vezes em 7 dias
- **Quando** a tarefa diária roda duas vezes
- **Então** cada caso vira um alerta, uma vez só, e nenhum dinheiro muda
- **Prova:** teste `apps/api/src/loads/fraud-flags.int-spec.ts`

### AC-09.7 — Textos no app

- **Dado** os erros novos
- **Quando** o app recebe cada um
- **Então** mostra os textos da tabela
- **Prova:** teste `apps/mobile/src/api/error-messages.test.ts`

## Riscos e em aberto

| Risco ou pergunta                                              | Padrão se ninguém responder                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Tamanho do fundo                                               | R$ 0,80 por carga concluída (10% da margem)                                     |
| Quando o fundo é usado                                         | Só pelo suporte, com registro (parte 12)                                        |
| Saldo do provedor real                                         | Depende da API do provedor escolhido (parte 11)                                 |
| Uma falta de caixa por erro de conta trava todos os saques     | Aceito: é a regra 11. O suporte confere e a próxima conferência libera          |
| GPS falso detectado só pelo aviso do próprio celular           | Aceito no MVP; o celular adulterado pode mentir. Os sinais de distância ajudam  |
| Canhoto "no destino" logo depois do início (risco da parte 14) | Vira alerta "canhoto rápido"; o prêmio segue pago, com os 7 dias de segurança   |
| Bloquear também quem pagou (embarcador)                        | Sim: a conta não entra; cargas em andamento seguem até o fim                    |
| Saque já em `processing` quando a conta é bloqueada            | Pode ainda ser enviado pelo reenvio; aceito no MVP, o suporte trata na parte 12 |
| Conta bloqueada não exporta nem exclui os próprios dados       | O suporte faz a pedido (LGPD), na parte 12                                      |
| Conferência diária que falha mantém o último resultado         | Saques não são pausados por falta de execução; vale a última linha gravada      |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                                  | Por quê                                                                             |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Nova parcela `pending_credit_cents`: crédito aplicado em carga que ainda espera o Pix                    | Revisão de segurança: sem ela o devido caía e podia esconder uma falta              |
| O saldo do provedor é lido antes e depois da foto do banco; falta só conta se as duas leituras confirmam | Revisão: um saque ou pagamento no meio da conta dava falso alarme ou escondia falta |
| A conferência que falha (provedor fora) não grava nada e mantém o último resultado                       | Uma falha do provedor não pode derrubar a API nem pausar saques sozinha             |
| O hash do CPF bloqueado usa o segredo próprio `CPF_HASH_SECRET` (obrigatório em produção)                | Girar o segredo do limitador liberaria todos os CPFs bloqueados                     |
| Redefinir a senha de conta bloqueada dá `403 account_banned`, sem trocar a senha nem abrir sessão        | Revisão: antes abria sessão, barrada só depois                                      |
| Carga concluída por canhoto sem nenhum ponto vira `short_trip` (`no_points`)                             | É o caso mais suspeito, e antes passava em branco                                   |
| Os sinais olham as cargas fechadas nos últimos 10 dias                                                   | O canhoto pode chegar até 8 dias depois do início                                   |
| As cargas já concluídas antes do fundo ganharam o lançamento de R$ 0,80 na migração                      | O fundo começa coerente com o histórico                                             |
