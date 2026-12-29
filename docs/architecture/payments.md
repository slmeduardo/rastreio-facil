# Pagamentos, crédito e carteira

Como o dinheiro entra (Pix), vira crédito do embarcador, vira prêmio do motorista e sai (saque).
Regras: seções 4, 8 e 11 de [business-rules.md](../product/business-rules.md). Hoje todo provedor é
simulado ([ADR 0019](../decisions/0019-simulated-providers-behind-ports.md)). O desenho original está em
[0019](../archive/plans/0019-payments-foundation.md).

**Jornadas:** as jornadas de ponta a ponta de cada resultado da seção 8 (Pix, código, vínculo, rastreio,
fechamento, carteira, crédito e saque) vivem em `apps/api/src/journeys/money-journeys.int-spec.ts` e rodam no
`pnpm test:db`.

## Direção dos módulos

**Direção dos módulos:** `loads → payments`, nunca o contrário. `payments/` é dono de `pix_charges`
(`PixChargesService`), do livro de crédito (`ShipperCreditService`) e da porta `PixProvider`, e não
importa `loads/` nem `auth/`; `loads/` é dono do estado da carga e muda os três na mesma transação
(`loads/load-payments.*`). Só as fixtures de teste (`test/load-fixtures.ts`) escrevem fora dos serviços.

## Porta `PixProvider`

**Porta `PixProvider`** (0020): a taxa fica atrás dela e `quoteLoad` calcula em centavos inteiros.
`PIX_PROVIDER` é obrigatório; `fake` (único hoje, nenhum dinheiro circula) exige `NODE_ENV`
`development`/`test` escrito no ambiente e banco local, e produção o recusa. `refundPayment(endToEndId,
amountCents, refundId)` (parte 28) devolve um pagamento e é idempotente pelo `refundId`; `PixProviderRejectedError`
é recusa definitiva e `PixProviderUnavailableError` pode ter devolvido de fato.

## Tabelas

**Tabelas:** `pix_charges` (uma cobrança por carga: `base_cents` + `fee_cents` = `total_cents`, sem
dado do pagador), `shipper_credit_entries` (livro do crédito, só de inclusão) e
`shipper_credit_balances` (saldo, escrito só pelo gatilho do lançamento; é a linha que dois usos
simultâneos disputam). Em `loads`: `credit_applied_cents` e `create_request_id` (idempotência).

**Créditos para o embarcador** (parte 04): `GET /credits` (só embarcador, `no-store`) devolve o saldo e os 50
movimentos mais recentes, cada um com a carga (nome e endereços). A rota fica em `loads/credits.controller.ts`,
porque `payments/` não importa `auth/`; a consulta fica em `payments/shipper-credit.service.ts`. Só lê: nada de
dinheiro muda.

## O que o banco recusa

**O banco recusa** (`drizzle/0010_payments_guards.sql`):

- cobrança que não é "preço − crédito usado" de uma carga aguardando pagamento, que muda os termos,
  que sai de `paid`/`expired`/`failed` ou que vira `paid` com a carga já encerrada;
- no `COMMIT`, carga com parte em Pix sem cobrança, crédito usado sem lançamento, ou carga paga sem
  cobrança paga nem crédito integral (`loads_payment_consistent`, trava diferida);
- crédito acima do saldo; lançamento com dono ou valor diferente do que a carga diz (a perda na
  exclusão é o saldo inteiro); a mesma carga gerando crédito duas vezes;
- carga, cobrança ou lançamento novo de conta excluída.

## O que o banco não garante

**O banco não garante** (os serviços garantem, com teste): as transições entre os estados abertos da
cobrança, a devolução do crédito na expiração e a emissão do código quando a carga é paga.

## Limite das travas

**Limite:** a API conecta como dono das tabelas, e nenhuma trava vale para o dono. Separar o papel é
pré-requisito do deploy ([checklist](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy)).

## Expiração do Pix

**Expiração:** a cada 60 s, 5 min de carência após o prazo `[A CONFIRMAR]`; devolve o crédito usado.
O banco só deixa expirar carga ainda não paga (`drizzle/0011_loads_expiry_guard.sql`). Cada cobrança
expira numa transação própria; o `UPDATE` só pega cobrança ainda aberta, então duas instâncias não
expiram nem pagam duas vezes. Cobrança que nunca chegou ao provedor (`creating`) expira direto. Cada
cobrança `pending` vencida é consultada antes (`getCharge`), fora de transação, no máximo 50 por
rodada, das mais antigas. Pago com `paidAt` até o prazo mais a carência: o pagamento é aplicado como
o webhook faria e a carga vira `paid` com código. Pago depois (ou sem `paidAt`): a cobrança expira e o
pagamento fica como `late`, com aviso ao suporte, na mesma transação. Falha do provedor deixa a
cobrança `pending` para a próxima rodada (log `Pix expiry waits for the provider`); passadas 24 h do
prazo, ela expira e o suporte recebe `Pix for support: txid=<txid> expired_without_provider_answer`.
Uma cobrança que dá erro é logada (`Pix expiry failed: txid=…`) e a rodada segue. A primeira rodada
não segura a subida da API. Devoluções achadas na consulta também são registradas, como no webhook.

## Webhook

**Webhook** (0022): `POST /webhooks/pix`, sem sessão, autenticado pela assinatura
`X-Pix-Signature: t=<unix>,v1=<hex>` (HMAC-SHA256 de `<t>.<corpo cru>`, tolerância de 5 min). Só essa
rota guarda o corpo cru, com limite de 64 KB. É só um aviso: estado e valor vêm de `getCharge`.
Idempotente por `pix_webhook_events` (apagados após 30 dias `[A CONFIRMAR]`). Um pagamento com
`paidAt` depois do prazo mais a carência numa cobrança ainda `pending` expira a cobrança e fica como
`late`. Quando a devolução registrada tira o Pix da própria carga (`wasReturned`: qualquer MED, ou
estornos acima dos pagamentos a mais, `duplicate`, `late` ou de valor errado), revoga na mesma
transação o código ativo; devolver só uma duplicata não mexe no código. Se a carga está `paid` sem motorista,
ela fecha na mesma transação como `closed` + `cancelled`, **sem crédito** (parte 27; log
`Pix returned before link, cancelled: load=<id>`). Com motorista, a MED abre uma análise do prêmio (abaixo). O
aviso ao suporte continua.

## Registros do dinheiro

**Registros do dinheiro** (só de inclusão, sem dado do pagador): `pix_payments` (todo Pix recebido;
`disposition` diferente de `applied`, isto é, atrasado, duplicado ou valor diferente, é caso de suporte
e nunca vira crédito) e `pix_charge_reversals` (MED e devoluções; `paid` continua final). O painel de
suporte lê esses registros no detalhe da carga (`GET /admin/loads/:id`, campo `pix`) sem alterar nada,
com a mesma regra de `wasReturned` e o total recebido a mais sem devolução: pagamentos não aplicados menos
devoluções, descontando todas quando não há pagamento `applied` e só as que não são MED quando há;
`medAmbiguous` avisa o suporte quando há MED, pagamento não aplicado e pagamento aplicado (a MED pode ter
voltado o pagamento aplicado, não o extra).

## Simulação de pagamento

**Simulação:** `POST /dev/pix/loads/:id/pay` (dono da carga), só existe com `PIX_PROVIDER=fake`. O
segredo do simulado é aleatório por processo; `PIX_WEBHOOK_SECRET` (e a rotação) fica para o plano do
provedor real.

## Carteira e saque

**Carteira e saque** (0030): `GET /driver/wallet`, `POST /driver/wallet/pix-key` (pede a senha de
novo; `wallet_password_email`, 5 em 60 min) e `POST /driver/wallet/withdrawals` (idempotente por
`requestId`). `driver_wallet_entries` é um livro só de inclusão, escrito por gatilhos
(`drizzle/0022`): carga `completed` credita o prêmio (liberado 7 dias depois do encerramento no
servidor), o saque debita e a falha devolve; o banco recusa saque acima do disponível e muda o
desfecho do saque uma única vez. Porta `PayoutProvider`: a simulada segue `PIX_PROVIDER=fake`;
resultado desconhecido fica `processing` e é reenviado com o mesmo id. CPF e chave só saem
mascarados e nunca vão para log. Mínimo R$ 7 ([0049](../decisions/0049-withdrawal-minimum-seven.md)), sem taxa para o motorista
(`RULES.WITHDRAWAL_FEE_CENTS = 0`, parte 27: o custo do provedor é da plataforma) e bloqueio de 24 h após trocar
senha ou chave `[A CONFIRMAR]`.

**Saque de encerramento** (parte 27, [0058](../decisions/0058-account-closing-payout.md)): `purpose: "account_closing"`
aceita valor abaixo do mínimo, mas só igual ao saldo total e ao disponível (nada a receber nem em análise); senão
`409 closing_amount_mismatch`. É o caminho para excluir a conta com saldo, que responde `409 wallet_balance`.

## Prêmio em análise

**Prêmio em análise** (parte 27, [0059](../decisions/0059-reward-review.md)): `reward_holds` (só de inclusão, uma
por carga e motivo, `created_at` do banco) nasce por gatilho na mesma transação de um alerta `mocked_location`
(carga concluída) ou de uma MED em carga `linked`, `tracking` ou concluída, só enquanto a carga não tem prêmio ou
o prêmio ainda está na carência (um prêmio já liberado não é segurado). O prêmio da carga fica disponível em
`greatest(available_at, última análise + 168 h)`: `wallet_entry_available_at()` dá a data efetiva e
`driver_available_cents()` o disponível; a trava do saque, a carteira, o último resultado do motorista, o painel e o
aviso `reward_available` usam só essas funções. Cada análise enfileira o e-mail `reward_held`. Sem decisão, o prêmio
libera sozinho. Uma decisão do suporte (parte 28, `reward_hold_decisions`) só cabe enquanto a análise corre e o
prêmio está na carência; com ela, a data efetiva vira a menor entre a carência e a hora da decisão (liberar solta na
hora; reter grava `reward_forfeit` igual ao prêmio, e os dois contam juntos) e a carga não recebe análise nova. A carteira mostra `heldUntil` enquanto a análise vale.

**Contas bloqueadas e CPF bloqueado** (parte 09; ver [auth.md](auth.md#bloqueio-de-conta-e-cpf)):
`POST /driver/wallet/pix-key` e `POST /driver/wallet/withdrawals` respondem `403 account_banned` para a conta
bloqueada e `409 cpf_banned` quando o CPF está em `banned_cpfs` (também na criação do perfil de recebimento).
O banimento só grava o CPF em `banned_cpfs` se a conta já teve saque pago; um saque em andamento no banimento que
vira `paid` depois grava o CPF na hora (`settle`). Um motorista sem saque pago ou em andamento tem o perfil
apagado (CPF e chave) pelo `POST /admin/users/:id/release-cpf` do superadmin, liberando o CPF para outra conta.
O saque continua recusando `503 withdrawals_paused` enquanto a última conferência não estiver ok.

## Fundo de reserva

**Fundo de reserva** (regra 15, item 5; [0038](../decisions/0038-reserve-fund.md)): `reserve_fund_entries`
(só de inclusão) ganha R$ 0,80 por carga concluída, por gatilho em `loads` na mesma transação do
canhoto ou do encerramento pelo embarcador; o banco recusa mudança, exclusão, `TRUNCATE` e lançamento
para carga que não está concluída. Teto de R$ 2.000 (`RULES.RESERVE_FUND_CAP_CENTS`, parte 27): sob um lock
consultivo, o gatilho grava `least(80, teto − soma)` e nada quando a soma já chegou ao teto. Só o suporte usa o
fundo, com dois aprovadores (parte 28, [admin.md](admin.md#pedidos-de-dinheiro)): o pagamento grava um lançamento
negativo `payout` e nunca deixa a soma negativa; a correção de entrega grava a reserva da carga dentro do teto.

## Conferência de caixa

**Conferência de caixa** (regra 11; `payments/cash-reconciliation.service.ts`): tarefa diária que lê
tudo numa transação `REPEATABLE READ` e grava uma linha em `cash_reconciliations` (só de inclusão,
com checks para `ok = (shortfall_cents = 0 e credit_mismatches = 0)`). O que a plataforma deve é a
soma de: créditos dos embarcadores (`shipper_credit_balances`); `driver_reward_cents` das cargas em
`paid`, `linked` ou `tracking`; créditos já usados em cargas ainda em `awaiting_payment`
(`loads.credit_applied_cents`, coluna `pending_credit_cents`); saldo das carteiras
(`driver_wallet_entries`, a receber e disponível); saques em `processing` (`withdrawals.amount_cents`);
e o fundo de reserva. `shortfall_cents` é `max(0, devido − saldo do provedor)`. O saldo vem de
`PixProvider.balanceCents()`, lido antes e depois da transação do instantâneo: se os dois valores
diferem, a conferência inteira é refeita (até 3 tentativas); se ainda assim não estabilizar, grava os
valores mais recentes e só marca falta quando os dois valores confirmam (`devido` maior que ambos),
senão grava falta zero. O provedor simulado soma `price_cents − credit_applied_cents` das cargas já
pagas (`paid`, `linked`, `tracking` ou `closed`) e subtrai `amount_cents` dos saques `paid` (o valor
sacado inclui a taxa que o provedor retém). A margem da plataforma fica no provedor, então um saldo
saudável normalmente é maior que o devido. `credit_mismatches` conta os saldos diferentes do livro
(`findCreditBalanceMismatches` em `payments/credit-reconciliation.ts`). Se o provedor falhar no boot
ou numa execução agendada, a conferência registra o erro e não grava linha: o último resultado (e o
estado da pausa de saques) fica valendo.

**Saques pausados:** enquanto a última linha de `cash_reconciliations` tiver `ok = false`, um saque
novo recebe `503 withdrawals_paused` ("Saques pausados para conferência. Seu saldo está seguro.
Tente mais tarde."); sem nenhuma linha ainda, os saques seguem liberados. Quando a conferência não
está ok, o suporte recebe um e-mail (no MVP, o transporte de console) com o assunto
"Conferência de caixa: falta de R$ X". Cargas e créditos seguem normais.

## Retenção

**Retenção** (5 anos `[A CONFIRMAR]`, `financial_retention()`; mudar o prazo é migration nova):
cobrança só sai em estado final e vencido o prazo; o livro de um embarcador só sai inteiro, com saldo
zero, e depois o saldo. `TRUNCATE` é recusado nas três tabelas (e em `loads` com `CASCADE`).
