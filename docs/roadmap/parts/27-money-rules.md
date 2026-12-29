# 27 — Regras de dinheiro com menos risco de processo

- **Status:** entregue
- **Branch:** `feat/money-rules`
- **Regras:** 4.4, 4.5, 8, 11, 14 e 15 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O dinheiro do motorista nunca some por regra da plataforma. O saque fica sem taxa para ele, excluir a conta paga o
saldo em vez de perdê-lo, e um prêmio só fica segurado com motivo, prazo e aviso. O fundo de reserva ganha teto, e
uma carga paga cujo Pix voltou antes do vínculo é cancelada em vez de ficar travada. Deu certo quando cada uma
dessas jornadas tem teste de banco ou de API e os termos dizem exatamente o que o código faz.

## Decisões fixas

Em 2026-12-29 o dono delegou as 12 questões de dinheiro: "pode decidir e fazer o recomendado minimizando as
chances de levar um processo". Esta parte cobre os itens 1 a 9 do plano enviado a ele; os 10 a 11 (ações de
dinheiro no painel) são a parte 28, o 12 (LGPD) é a 29 e o Pix real é a 11.

| Tema                           | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Preço                          | Continua fixo: R$ 15, R$ 7 ao motorista, R$ 8 à plataforma. Nada muda no código                                                                                                                                                                                                                                                                                                                                                                        |
| Taxa do saque                  | A plataforma paga. `RULES.WITHDRAWAL_FEE_CENTS = 0`; o `FakePayoutProvider.payoutFeeCents` devolve esse valor; o motorista recebe o valor inteiro. A coluna `withdrawals.fee_cents` fica (histórico e provedor real), sempre `0` em saque novo. O custo do provedor, quando houver, é da plataforma e entra na conferência de caixa pelo saldo do provedor                                                                                             |
| Saque mínimo                   | Continua R$ 7, com uma exceção: o **saque de encerramento** (abaixo)                                                                                                                                                                                                                                                                                                                                                                                   |
| Retenção                       | Continua 7 dias (`REWARD_HOLD_HOURS = 168`), e os termos passam a dizer isso com todas as letras                                                                                                                                                                                                                                                                                                                                                       |
| Fundo de reserva               | R$ 0,80 por carga concluída, com teto `RULES.RESERVE_FUND_CAP_CENTS = 200000` (R$ 2.000). O gatilho grava `least(80, teto − soma)` e não grava nada quando a soma já chegou ao teto. O fundo só é usado pela parte 28, com dois aprovadores. ADR 0038 vira `aceita`                                                                                                                                                                                    |
| Falta de caixa                 | Continua a pausa geral dos saques novos com aviso ao suporte. Nada muda                                                                                                                                                                                                                                                                                                                                                                                |
| Prêmio em análise              | Nova tabela `reward_holds` (só de inclusão): `id`, `load_id`, `reason` (`mocked_location` ou `pix_returned`), `created_at` (relógio do banco). Um prêmio de carga com análise só fica disponível em `greatest(available_at, max(hold.created_at) + 7 dias)`. Sem decisão, ele é liberado sozinho nessa data. Decidir antes (liberar ou reter) é a parte 28                                                                                             |
| Quem cria a análise            | (a) a tarefa diária de alertas, na mesma transação do alerta `mocked_location` (GPS falso). Só esse alerta segura; os outros (`fast_receipt`, `short_trip`, `repeated_pair`, `many_releases`, `shared_device`) só avisam, como hoje. (b) uma MED (`pix_charge_reversals.reason = 'med'`) registrada numa carga `linked`, `tracking` ou `closed` + `completed`, na mesma transação da devolução. Uma análise por carga e motivo (índice único)          |
| Aviso da análise               | E-mail ao motorista pela caixa de saída da parte 08, novo tipo `reward_held`, sempre enviado (não segue a preferência, como os de segurança): assunto "Prêmio em análise", corpo com o nome da carga entre aspas, a data em que ele é liberado se não houver decisão e "Se discordar, responda este e-mail ou escreva para <SUPPORT_EMAIL>." Nunca endereço nem coordenada                                                                             |
| Pix devolvido antes do vínculo | Uma MED ou devolução que faz `wasReturned` valer numa carga `paid` sem motorista fecha a carga como `closed` + `cancelled`, **sem crédito**, na mesma transação que registra a devolução (o código já é revogado ali hoje). O embarcador vê "Cancelada: o Pix foi devolvido pelo banco." Substitui o estado preso da parte 24 só para esse caso                                                                                                        |
| Excluir conta com saldo        | **Inverte a [0042](../../decisions/0042-deleted-account-balance.md)**, nova ADR 0058. O motorista com saldo na carteira não perde mais o dinheiro: `DELETE /account` responde `409 wallet_balance` com `{ availableCents, pendingCents, releasesAt }` e não aceita mais `acknowledgeBalanceLoss` para a carteira. A pessoa saca tudo (saque de encerramento) e depois exclui. Com saldo a receber ou em análise, `releasesAt` diz quando dá para sacar |
| Saque de encerramento          | `POST /driver/wallet/withdrawals` aceita `purpose: "account_closing"`. Nesse caso o valor pode ficar abaixo de R$ 7, mas tem que ser igual ao saldo total e ao disponível (nada a receber nem em análise); senão `409 closing_amount_mismatch`. As outras travas (24 h após trocar chave ou senha, conta ou CPF bloqueado, saques pausados) continuam valendo                                                                                          |
| Crédito do embarcador          | Fica como está nesta parte (a pessoa confirma que abre mão), mas a tela de exclusão passa a dizer: "Você tem R$ X em créditos. Para receber de volta por Pix, escreva para <SUPPORT_EMAIL> antes de excluir." A devolução pelo painel é a parte 28                                                                                                                                                                                                     |
| Entrega não comprovada         | Continua com a plataforma ([0036](../../decisions/0036-unproven-delivery-outcome.md), decisão do dono)                                                                                                                                                                                                                                                                                                                                                 |

## Fora do escopo

| Item                                                          | Onde entra |
| ------------------------------------------------------------- | ---------- |
| Liberar ou reter um prêmio em análise antes do prazo          | Parte 28   |
| Devolver Pix atrasado, duplicado ou crédito do embarcador     | Parte 28   |
| Usar o fundo de reserva, crédito manual, corrigir um desfecho | Parte 28   |
| Conta banida exportar ou excluir; EXIF do canhoto             | Parte 29   |
| Provedor de Pix real                                          | Parte 11   |

## Arquivos

```text
packages/shared/src/rules.ts                         alterar  WITHDRAWAL_FEE_CENTS, RESERVE_FUND_CAP_CENTS, REWARD_REVIEW_HOURS   backend
packages/shared/src/wallet.ts (ou onde vive o contrato)  alterar  purpose, heldUntil, erros novos                                   backend
packages/shared/src/account.ts (ou equivalente)      alterar  409 wallet_balance                                                     backend
apps/api/drizzle/0044_money_rules.sql + meta         criar    reward_holds, driver_available_cents(), gatilhos, teto do fundo      database
apps/api/src/db/schema.ts                            alterar  rewardHolds, novo tipo de notificação                                  database
apps/api/src/payments/driver-wallet.service.ts       alterar  available() usa driver_available_cents()                              backend
apps/api/src/payments/fake-payout-provider.ts        alterar  taxa 0                                                                 backend
apps/api/src/payments/fake-pix-provider.ts           alterar  saldo desconta a taxa real do saque (0 no simulado)                    backend
apps/api/src/wallet/wallet.service.ts                alterar  saque de encerramento, heldUntil no histórico                         backend
apps/api/src/auth/account-deletion.service.ts        alterar  bloqueio wallet_balance                                                backend
apps/api/src/loads/load-payments.service.ts          alterar  MED antes do vínculo cancela sem crédito                              backend
apps/api/src/loads/fraud-flags.service.ts            alterar  análise junto com mocked_location                                     backend
apps/api/src/notifications/*                         alterar  reward_held                                                            backend
apps/mobile/src/features/wallet/*                 alterar  "Em análise até", sem taxa, saque de encerramento                      mobile-ui
apps/mobile/src/features/account/delete-account*     alterar  saldo do motorista e crédito do embarcador                             mobile-ui
apps/mobile/src/features/loads/*                    alterar  "Cancelada: o Pix foi devolvido pelo banco."                           mobile-ui
apps/mobile/src/features/legal/terms-content.ts      alterar  textos abaixo                                                          mobile-ui
docs/product/business-rules.md, docs/architecture/payments.md, auth.md, notifications.md     alterar
docs/decisions/0038 (aceita), 0042 (substituída), 0058-account-closing-payout.md, 0059-reward-review.md    criar/alterar
```

## Contratos

- `RULES.WITHDRAWAL_FEE_CENTS = 0`, `RULES.RESERVE_FUND_CAP_CENTS = 200000`, `RULES.REWARD_REVIEW_HOURS = 168`.
- SQL `driver_available_cents(driver uuid) returns bigint`: soma dos débitos, mais os créditos com
  `greatest(available_at, coalesce((select max(created_at) from reward_holds h where h.load_id = e.load_id), '-infinity') + interval '168 hours') <= now()`.
  O gatilho `check_wallet_entry` (saque) e `DriverWalletService.available` usam só ela. `search_path` fixo, como
  toda função desde a 0042.
- `reward_holds`: só de inclusão (sem `UPDATE`, `DELETE` nem `TRUNCATE`), `unique (load_id, reason)`, `created_at`
  carimbado pelo banco, `reason in ('mocked_location','pix_returned')`, a carga precisa ter motorista.
- Saque: corpo ganha `purpose?: "regular" | "account_closing"` (padrão `regular`); erro novo
  `{ code: "closing_amount_mismatch" }`.
- Carteira: cada item do histórico de prêmio ganha `heldUntil: string | null` (ISO); `availableAt` passa a ser a
  data efetiva. `feeCents` da cotação vem `0`.
- Exclusão: `{ code: "wallet_balance", availableCents, pendingCents, releasesAt: string | null }` (409). O
  `balance_not_acknowledged` continua só para crédito de embarcador.
- Textos do app (pt-BR, exatos):
  - carteira, item: "Em análise até {dd/mm}" e, embaixo, "Liberado nessa data se não houver decisão.";
  - cotação do saque: "Sem taxa";
  - exclusão com saldo disponível: "Você tem R$ {x} na carteira. Saque tudo antes de excluir a conta." + botão "Sacar tudo";
  - exclusão com saldo a receber: "Você tem R$ {x} a receber. Você poderá sacar e excluir a conta a partir de {dd/mm}.";
  - exclusão do embarcador com crédito: o texto da tabela acima, antes da confirmação que já existe;
  - carga cancelada por Pix devolvido: "Cancelada: o Pix foi devolvido pelo banco."
- Termos (`terms-content.ts`), parágrafos novos ou trocados: o prêmio fica disponível 7 dias depois da conclusão;
  o saque não tem taxa para o motorista; um prêmio pode ficar em análise por até 7 dias por suspeita de GPS falso
  ou devolução do Pix pelo banco, com aviso por e-mail e liberação automática sem decisão; ao excluir a conta, o
  motorista saca o saldo antes, sem valor mínimo; o crédito do embarcador pode ser devolvido por Pix a pedido
  pelo suporte antes da exclusão.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit; as que mexem no banco também com `pnpm test:db`.

1. **Contratos** (`backend`): `rules.ts` e os schemas compartilhados. Fecha nada sozinho.
2. **Banco** (`database`): migration 0044 (tabela, função, gatilhos da MED e do alerta, teto do fundo, troca do
   gatilho do saque), schema, testes de banco. Fecha AC-27.2, AC-27.3, AC-27.4 (parte do banco).
3. **API** (`backend`): taxa 0, saque de encerramento, bloqueio da exclusão, MED antes do vínculo, aviso
   `reward_held`, histórico com `heldUntil`. Fecha AC-27.1, AC-27.4, AC-27.5, AC-27.6, AC-27.7.
4. **App** (`mobile-ui`): carteira, exclusão, carga cancelada, termos. Fecha AC-27.8.
5. **Docs**: regras, arquitetura, ADRs 0038/0042/0058/0059, ROADMAP, CHANGELOG.

## Critérios de aceite

### AC-27.1 — Saque sem taxa

- **Dado** um motorista com R$ 7 disponíveis
- **Quando** ele saca R$ 7
- **Então** a cotação traz `feeCents: 0`, o saque grava `fee_cents = 0` e o motorista recebe R$ 7
- **Prova:** teste `apps/api/src/wallet/wallet.int-spec.ts`

### AC-27.2 — Teto do fundo de reserva

- **Dado** um fundo com R$ 1.999,50
- **Quando** duas cargas são concluídas
- **Então** a primeira grava R$ 0,50 e a segunda não grava nada; a soma é R$ 2.000
- **Prova:** teste `apps/api/src/payments/money-rules.int-spec.ts`

### AC-27.3 — GPS falso segura só aquele prêmio, por 7 dias

- **Dado** um motorista com duas cargas concluídas há 8 dias, uma com alerta `mocked_location` criado há 2 dias
- **Quando** ele consulta a carteira e tenta sacar R$ 14
- **Então** só R$ 7 estão disponíveis, o item da carga com alerta traz `heldUntil` = alerta + 7 dias, o saque de
  R$ 14 é recusado (`driver_wallet_no_overdraw`) e, passado o prazo sem decisão, o mesmo saque passa
- **Prova:** teste `apps/api/src/loads/fraud-flags.int-spec.ts` e teste `apps/api/src/wallet/wallet.int-spec.ts`

### AC-27.4 — MED depois do vínculo segura o prêmio; antes do vínculo cancela sem crédito

- **Dado** uma carga `tracking` e outra `paid` sem motorista
- **Quando** chega uma MED para cada uma pelo webhook
- **Então** a primeira ganha uma análise `pix_returned` e, concluída, o prêmio só libera 7 dias depois da MED ou da
  conclusão, o que vier depois; a segunda fica `closed` + `cancelled`, sem lançamento de crédito, com o código revogado
- **Prova:** teste `apps/api/src/payments/money-rules.int-spec.ts` e teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-27.5 — Aviso da análise

- **Dado** uma análise criada
- **Quando** a caixa de saída roda
- **Então** sai um e-mail `reward_held` ao motorista, uma vez só, mesmo com os avisos desligados, sem endereço
- **Prova:** teste `apps/api/src/notifications/notifications.int-spec.ts`

### AC-27.6 — Excluir conta não perde o saldo do motorista

- **Dado** um motorista com R$ 3 disponíveis e nada a receber
- **Quando** ele pede a exclusão
- **Então** recebe `409 wallet_balance`; um saque de encerramento de R$ 3 é aceito; um de R$ 2 recebe
  `closing_amount_mismatch`; depois do saque pago a exclusão passa sem nenhum `account_deleted_forfeit`
- **Prova:** teste `apps/api/src/auth/account-deletion.int-spec.ts` e teste `apps/api/src/wallet/wallet.int-spec.ts`

### AC-27.7 — Saldo a receber adia a exclusão

- **Dado** um motorista com um prêmio de 2 dias
- **Quando** ele pede a exclusão
- **Então** recebe `409 wallet_balance` com `pendingCents: 700` e `releasesAt` igual à data efetiva do prêmio
- **Prova:** teste `apps/api/src/auth/account-deletion.int-spec.ts`

### AC-27.8 — Telas

- **Dado** os estados acima
- **Quando** o motorista abre a carteira ou a exclusão, e o embarcador abre a carga cancelada
- **Então** os textos da seção Contratos aparecem exatamente
- **Prova:** teste `apps/mobile/src/features/wallet/wallet-screen.test.tsx` e teste `apps/mobile/src/features/account/delete-account-screen.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                                                  | Padrão se ninguém responder                                                 |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| MED que chega depois do saque: o prêmio já saiu                                    | A análise é gravada mesmo assim (o suporte vê); a perda é da plataforma     |
| Motorista bloqueado com saldo não consegue sacar para excluir                      | Parte 29 (LGPD de conta banida) trata                                       |
| Contas excluídas antes desta parte já perderam o saldo (`account_deleted_forfeit`) | Ficam como estão; o lançamento antigo continua válido no banco              |
| Advogado pode pedir outro texto nos termos                                         | Os termos seguem `"draft"`; a revisão jurídica do checklist continua aberta |

## Decisões tomadas na execução

- **Schema do saque:** `amountCents` passou a aceitar qualquer valor positivo, e o mínimo de R$ 7 virou um `refine`
  que só vale para `purpose: "regular"`; sem isso o saque de encerramento abaixo do mínimo era recusado antes de
  chegar à API.
- **Análise só segura dinheiro ainda não liberado** (revisão de segurança): a análise só nasce quando a carga ainda
  não tem prêmio (vinculada ou em rastreio) ou quando o prêmio ainda está na carência. Um prêmio já liberado (talvez
  já sacado) não ganha análise, senão a análise travaria os outros prêmios da carteira sem regra escrita; o alerta ou
  a devolução continuam registrados para o suporte.
- **Ordem dos locks:** todo caminho que grava uma devolução de Pix trava a carga antes da cobrança, como o
  vínculo, o cancelamento e a expiração, para a MED e o vínculo simultâneos não darem deadlock.
- **Data mostrada:** `heldUntil` e o e-mail `reward_held` mostram a data real de liberação; antes da conclusão, o
  e-mail diz que o prêmio, se a carga for concluída, fica em análise e libera 7 dias depois, sem data.
- **Saque de encerramento sem excluir a conta** (risco aceito): ele também serve para sacar uma sobra abaixo de
  R$ 7 sem excluir a conta. Como o saque não tem taxa para o motorista e o provedor recomendado não cobra o envio, o
  custo é desprezível e não vale travar.
- **Texto do crédito do embarcador:** o app não tem o e-mail de suporte (só a API tem `SUPPORT_EMAIL`, e os termos
  ainda dizem `[A CONFIRMAR]`). A tela diz "Para receber de volta por Pix, fale com o suporte antes de excluir (o
  contato está nos Termos de uso). Se excluir sem pedir a devolução, você perde esse valor."
- **"Sacar tudo"** leva à carteira com o saque de encerramento aberto (`/wallet?closing=…`), porque `account` não
  importa `wallet`; depois do saque, o app volta para "Excluir conta".
- **Conta ou CPF bloqueado com saldo** não consegue sacar e, por isso, não exclui a conta pelo app: fica para o
  suporte, na parte 29 (LGPD de conta banida).
