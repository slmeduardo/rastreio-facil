# 28 — Ações de dinheiro no painel, com dois aprovadores

- **Status:** entregue
- **Branch:** `feat/money-admin-actions` (sobre `feat/money-rules`, PR da parte 27)
- **Regras:** 4.2, 4.3, 8, 11, 12 e 15 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O suporte resolve pelo painel os casos de dinheiro que hoje exigiriam mexer direto no provedor ou no banco:
decidir um prêmio em análise, devolver um Pix atrasado ou repetido, devolver crédito ao embarcador, usar o fundo de
reserva e corrigir uma entrega que o motorista provou por outro meio. Nenhuma ação sai com uma pessoa só. Deu certo
quando cada ação só executa depois da aprovação de um segundo superadmin (ou da espera de 24 h quando só existe
um), fica registrada sem poder ser apagada e cada jornada tem teste de banco ou de API.

## Decisões fixas

Delegadas pelo dono em 2026-12-29 (itens 10 e 11 do plano enviado a ele; ADR
[0043](../../decisions/0043-support-admin-approval.md) vira `aceita`).

| Tema                     | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quem pede e quem aprova  | Só `superadmin` pede, aprova, recusa ou cancela. Quem pediu não aprova o próprio pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Um superadmin só         | Quando, no momento do pedido, existe um único `superadmin` ativo, o pedido ganha `not_before = created_at + 24 h` e o próprio autor executa depois disso; até lá qualquer superadmin pode cancelar. Com dois ou mais ativos, `not_before` é nulo e só um segundo superadmin aprova                                                                                                                                                                                                                                                                                                                   |
| Estados do pedido        | `pending` → `executed` (aprovado e executado na mesma transação), `rejected` (outro superadmin recusa, com motivo), `cancelled` (o autor ou outro superadmin cancela, com motivo) ou `failed` (o provedor recusou a devolução; nada mudou no dinheiro). Todo pedido vence em 7 dias sem decisão e vira `expired` pela rotina diária                                                                                                                                                                                                                                                                  |
| Motivo                   | Obrigatório (1 a 500 caracteres) para pedir, recusar e cancelar; aprovar aceita motivo opcional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Registro                 | Cada transição grava em `admin_actions` (`money_request_create`, `money_request_approve`, `money_request_reject`, `money_request_cancel`, `money_request_execute`) com `target_type = 'money_request'` e o id. `money_requests` é a fonte do estado; só a transição de status, uma vez, muda a linha (gatilho)                                                                                                                                                                                                                                                                                       |
| Nunca cria dinheiro      | Cada ação move dinheiro que a plataforma já tem (regra 12): de volta a quem pagou, do fundo de reserva para uma pessoa, ou dos R$ 15 da própria carga. A conferência de caixa continua valendo                                                                                                                                                                                                                                                                                                                                                                                                       |
| Ação 1: decidir análise  | `reward_hold_decision` sobre uma carga com análise aberta (parte 27): `release` libera o prêmio na hora; `forfeit` retém o prêmio para a plataforma (lançamento `reward_forfeit` negativo na carteira, igual ao prêmio). Só enquanto a análise vale e o prêmio ainda não foi liberado. O motorista recebe e-mail `reward_released` ou `reward_forfeited`, com o motivo resumido escrito pelo suporte (campo próprio `driverMessage`, até 300 caracteres, obrigatório no `forfeit`)                                                                                                                   |
| Ação 2: devolver Pix     | `pix_refund` de um pagamento não aplicado (`late`, `duplicate`, `amount_mismatch`) por inteiro, pela porta nova `PixProvider.refundPayment(endToEndId, amountCents, refundId)`. Grava `pix_charge_reversals` (`reason = 'refund'`, `origin = 'support'`, nova coluna `payment_end_to_end_id`). Um pagamento só pode ser devolvido uma vez                                                                                                                                                                                                                                                            |
| Ação 3: devolver crédito | `credit_refund` do crédito que uma carga cancelada ou com código vencido gerou: valor = menor entre o crédito daquela carga e o saldo atual do embarcador; devolve pelo `refundPayment` sobre o pagamento aplicado dessa carga e grava no livro do crédito o lançamento novo `refunded` (negativo, ligado à carga, um por carga). Carga paga só com crédito não tem Pix para devolver: o painel não oferece                                                                                                                                                                                          |
| Ação 4: usar o fundo     | `reserve_payout` para um motorista (crédito na carteira, kind novo `reserve_credit`, disponível na hora) ou um embarcador (crédito, kind novo `reserve_credit`), de R$ 0,01 a R$ 100 por pedido e nunca acima do saldo do fundo. O fundo ganha lançamentos negativos (`kind = 'payout'`); a soma nunca fica negativa                                                                                                                                                                                                                                                                                 |
| Ação 5: corrigir entrega | `outcome_correction` de uma carga `closed` + `unproven_delivery` para concluída, quando o motorista provou a entrega por outro meio, até 90 dias depois do fim. A carga não muda (é imutável): grava `load_outcome_corrections` e, na mesma transação, o prêmio (kind novo `reward_correction`, +R$ 7, com a carência de 7 dias) e a reserva (R$ 0,80 dentro do teto). Uma correção por carga. A linha do tempo da carga e o app do motorista mostram "Entrega confirmada pelo suporte"                                                                                                              |
| O que não entra          | Desfazer uma conclusão (concluída → não comprovada), estornar saque já pago, mexer em carga aberta: fora                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Painel                   | Nova página "Pedidos de dinheiro" (`/admin/money-requests`): lista os pendentes primeiro e os 100 mais novos, com tipo, valor, alvo, autor, motivo, idade e botões "Aprovar", "Recusar", "Cancelar" ou "Executar" (quando `not_before` passou e só há um superadmin). Botões de pedido nos lugares do caso: no detalhe da carga ("Decidir análise", "Devolver este Pix" em cada pagamento não aplicado, "Devolver crédito por Pix", "Corrigir: entrega comprovada"); no detalhe da conta ("Pagar do fundo de reserva"). Cada botão abre o diálogo de motivo que já existe, com o valor quando couber |

## Fora do escopo

| Item                                                | Onde entra                   |
| --------------------------------------------------- | ---------------------------- |
| Conta banida exportar ou excluir; EXIF do canhoto   | Parte 29                     |
| Devolução real no provedor                          | Parte 11 (a porta já existe) |
| Desfazer conclusão, estornar saque pago             | Não previsto                 |
| Aprovação por e-mail ou aviso ao segundo superadmin | Depois, se o suporte pedir   |

## Arquivos

```text
packages/shared/src/admin.ts                          alterar  contratos dos pedidos de dinheiro             backend
packages/shared/src/errors.ts                         alterar  erros novos                                     backend
apps/api/src/db/schema.ts + drizzle/0045_*            criar    money_requests, reward_hold_decisions, load_outcome_corrections, colunas e kinds novos, funções e gatilhos   database
apps/api/src/payments/pix-provider.ts, fake-pix-provider.ts  alterar  refundPayment                            backend
apps/api/src/admin/money-requests.service.ts          criar    pedir, aprovar, recusar, cancelar, executar, vencer   backend
apps/api/src/admin/money-requests.controller.ts       criar    rotas                                           backend
apps/api/src/admin/*.int-spec.ts                      criar    testes                                          test-engineer/backend
apps/api/src/notifications/*                          alterar  reward_released, reward_forfeited              backend
apps/api/src/loads/*, wallet/*                        alterar  correção na linha do tempo e no último resultado   backend
apps/mobile/src/features/admin/*                      alterar  página e botões                                mobile-ui
apps/mobile/src/features/wallet/*, load/*             alterar  textos novos (crédito do fundo, correção, prêmio retido)   mobile-ui
docs/architecture/admin.md, payments.md, notifications.md; docs/decisions/0043 (aceita); ROADMAP; CHANGELOG
```

## Contratos

- Rotas (todas `superadmin`, `x-admin-session`, fora de `ADMIN_ALLOWED_IPS` → `404`):
  - `POST /admin/money-requests` `{ kind, reason, ...payload }` → `201 MoneyRequest`. Payload por `kind`:
    `reward_hold_decision { loadId, decision: "release" | "forfeit", driverMessage? }`;
    `pix_refund { paymentEndToEndId }`; `credit_refund { loadId }`;
    `reserve_payout { userId, amountCents }`; `outcome_correction { loadId }`.
  - `GET /admin/money-requests` → `{ requests: MoneyRequest[], superadminCount: number }`.
  - `POST /admin/money-requests/:id/approve` `{ reason? }`, `/reject` `{ reason }`, `/cancel` `{ reason }`,
    `/execute` `{}` (só o autor, só com `not_before` vencido).
- `MoneyRequest`: `{ id, kind, status, amountCents, target: { loadId?, userId?, paymentEndToEndId? }, reason,
  driverMessage: string | null, requestedBy: { id, emailMasked }, decidedBy: { id, emailMasked } | null,
  createdAt, notBefore: string | null, decidedAt: string | null, failureCode: string | null }`.
- Erros (409): `money_request_not_pending`, `money_request_self_approval`, `money_request_too_early`,
  `money_request_invalid_target` (análise já decidida ou vencida, pagamento já devolvido ou aplicado, sem crédito,
  carga que não é não comprovada ou passou de 90 dias, fundo insuficiente, valor fora de R$ 0,01–R$ 100),
  `money_request_duplicate` (já existe pedido `pending` para o mesmo alvo e tipo). Provedor recusou a devolução: o
  pedido fica `failed` com `failureCode = "provider_refused"`. Provedor fora do ar ou sem resposta: nada é gravado,
  o pedido continua `pending` e pode ser executado de novo com o mesmo `refundId` e o mesmo valor. Nos dois casos a
  resposta é `502 { code: "provider_unavailable" }`.
- O alvo é conferido duas vezes: ao pedir e de novo dentro da transação da execução, com as linhas travadas na
  ordem carga → cobrança → carteira.
- Textos do painel (pt-BR): título da página "Pedidos de dinheiro"; tipos "Decidir análise do prêmio", "Devolver
  Pix", "Devolver crédito por Pix", "Pagar do fundo de reserva", "Corrigir: entrega comprovada"; estados
  "Aguardando aprovação", "Executado", "Recusado", "Cancelado", "Falhou no provedor", "Venceu"; aviso com um só
  superadmin: "Só há um superadmin: o pedido pode ser executado por quem pediu depois de {data hora}."
- E-mails ao motorista: `reward_released` (assunto "Prêmio liberado", sempre enviado) e `reward_forfeited` (assunto
  "Prêmio retido", sempre enviado, com o `driverMessage` e "Se discordar, responda este e-mail.").
- App do motorista: carteira mostra "Crédito do fundo de reserva" e "Prêmio retido pelo suporte"; o último
  resultado de uma carga corrigida mostra "Entrega confirmada pelo suporte".

## Etapas

Cada etapa termina com `pnpm check` verde e um commit; as que mexem no banco também com `pnpm test:db`.

1. **Contratos** (`backend`): `admin.ts`, `errors.ts`, kinds novos de carteira em `wallet.ts`.
2. **Banco** (`database`): migration 0045 e testes de banco. Fecha AC-28.2 a AC-28.6 (parte do banco).
3. **API** (`backend`): porta de devolução, serviço e rotas, rotina de vencimento, e-mails. Fecha AC-28.1 a AC-28.7.
4. **Painel e app** (`mobile-ui`). Fecha AC-28.8.
5. **Docs**.

## Critérios de aceite

### AC-28.1 — Dois aprovadores, ou 24 h com um só

- **Dado** dois superadmins ativos
- **Quando** o primeiro pede uma ação
- **Então** ele não consegue aprovar (`money_request_self_approval`), o segundo aprova e a ação executa na mesma
  transação; com um só superadmin, o pedido ganha `notBefore` de 24 h, `execute` antes disso dá
  `money_request_too_early` e depois executa; pedido de 7 dias sem decisão vira `expired`
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.2 — Decidir análise

- **Dado** uma carga com análise aberta e prêmio na carência
- **Quando** um pedido `release` ou `forfeit` é executado
- **Então** `release` deixa o prêmio disponível na hora; `forfeit` grava `reward_forfeit` de −R$ 7, o disponível não
  fica negativo e o motorista recebe o e-mail; análise vencida ou já decidida dá `money_request_invalid_target`
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.3 — Devolver Pix

- **Dado** um pagamento `duplicate`
- **Quando** o pedido é executado
- **Então** o provedor recebe a devolução com um `refundId` estável, grava-se a devolução `support` ligada ao
  pagamento, `unreturnedExtraCents` zera e um segundo pedido para o mesmo pagamento é recusado; provedor recusa →
  pedido `failed`, nada gravado; provedor fora → pedido continua `pending`, nada gravado, e a nova tentativa usa o
  mesmo `refundId` e valor
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.4 — Devolver crédito

- **Dado** um embarcador com R$ 15 de crédito de uma carga cancelada
- **Quando** o pedido é executado
- **Então** o saldo vai a zero com o lançamento `refunded`, a devolução sai sobre o pagamento aplicado da carga e
  um segundo pedido para a mesma carga é recusado
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.5 — Usar o fundo

- **Dado** um fundo de R$ 50
- **Quando** um pedido de R$ 30 para um motorista é executado e outro de R$ 30 é pedido
- **Então** o motorista ganha R$ 30 disponíveis, o fundo fica com R$ 20 e o segundo pedido é recusado ao executar
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.6 — Corrigir entrega não comprovada

- **Dado** uma carga não comprovada há 10 dias
- **Quando** a correção é executada
- **Então** o motorista ganha R$ 7 com carência de 7 dias, a reserva ganha até R$ 0,80, a carga continua
  `unproven_delivery` e o último resultado do motorista diz "Entrega confirmada pelo suporte"; uma segunda correção é
  recusada
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.7 — Registro

- **Dado** qualquer transição
- **Quando** ela acontece
- **Então** há uma linha em `admin_actions` com motivo, sem valor de chave Pix nem dado pessoal
- **Prova:** teste `apps/api/src/admin/money-requests.int-spec.ts`

### AC-28.8 — Painel

- **Dado** os estados acima
- **Quando** o superadmin abre a página e os botões
- **Então** os textos da seção Contratos aparecem e o papel `support` não vê os botões
- **Prova:** teste `apps/mobile/src/features/admin/admin-screens.web.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                                                                             | Padrão se ninguém responder                                                      |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A Efí limita a devolução a 90 dias do pagamento                                                               | O pedido falha no provedor e fica `failed`; o painel mostra "Falhou no provedor" |
| Um superadmin só pode pedir e executar depois de 24 h                                                         | Aceito para o começo; com dois superadmins a regra fica estrita                  |
| Correção de entrega depois que o embarcador já recebeu crédito? Não acontece: não comprovada não gera crédito | —                                                                                |

## Decisões tomadas na execução

Só o que a spec não previa.

- O banco escreve o efeito de cada ação (gatilho na passagem do pedido para `executed`), como já faz com prêmio e
  saque; o serviço só grava a devolução do Pix, porque precisa do id que o provedor devolve. Um gatilho adiado
  recusa o commit de uma devolução executada sem a linha em `pix_charge_reversals`.
- O valor da devolução de crédito é fixado ao pedir: o menor entre o crédito da carga, o saldo do embarcador e o
  que o Pix aplicado da carga pagou menos o que já voltou (crédito antigo usado na carga não sai em dinheiro, regra
  4.3). Na execução o valor não muda; se o saldo caiu abaixo dele, o pedido é recusado. Assim uma nova tentativa
  manda ao provedor o mesmo valor com o mesmo `refundId`.
- Só a recusa do provedor marca o pedido `failed`. Falta de resposta pode ter devolvido de fato: a transação é
  desfeita, o pedido continua `pending` e a nova tentativa é idempotente pelo `refundId` (revisão de segurança).
- A correção de entrega é recusada quando o Pix da carga voltou (MED ou devolução acima do excedente), porque
  pagaria R$ 7,80 sem os R$ 15 da carga. A devolução de Pix é recusada quando há MED numa cobrança com pagamento
  aplicado e não aplicado (não dá para saber qual voltou).
- Pagamento do fundo e correção recusam conta excluída ou bloqueada. Decidir a análise exige que ela ainda esteja
  correndo (até 7 dias depois da última análise).
- Decidir a análise exige carga concluída com prêmio na carência: sem prêmio não há o que liberar ou reter.
  Depois de uma decisão, a carga não recebe análise nova (o suporte já olhou o caso).
- Na decisão, a data efetiva do prêmio passa a ser a menor entre a carência normal e a hora da decisão: `release`
  libera na hora e, no `forfeit`, o prêmio e o `reward_forfeit` contam juntos, então o disponível não fica negativo.

- O painel precisava saber quem é o admin da sessão para esconder "Aprovar" do autor: entrou `GET /admin/me`
  (`{ id, email, role }`), porque comparar e-mails mascarados confundiria dois superadmins.
- Depois de pedir, o botão da ação dá lugar à confirmação "Pedido enviado", na mesma seção, para não gerar pedido
  repetido.
