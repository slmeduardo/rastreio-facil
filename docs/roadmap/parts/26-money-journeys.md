# 26 — Jornadas completas e a conta dos R$ 15

- **Status:** em execução
- **Branch:** `test/money-journeys`
- **Regras:** 4, 5, 6.4 e 8 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Provar, pela API de ponta a ponta, que cada carga termina em exatamente um resultado da tabela da seção 8 e que o
dinheiro de cada resultado vai para quem a tabela diz, sem criar nem sumir com dinheiro. Hoje cada módulo tem seus
testes, mas nenhum teste atravessa a jornada inteira (Pix, código, vínculo, rastreio, fechamento, carteira, crédito).
Deu certo quando as jornadas abaixo passam no `pnpm test:db`, e qualquer divergência achada é corrigida nesta parte.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. Esta parte só acrescenta testes; se um teste mostrar que o
código diverge da regra, a correção entra aqui, anotada em "Decisões tomadas na execução".

| Tema              | Decisão                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Onde              | Um arquivo novo `apps/api/src/journeys/money-journeys.int-spec.ts`, com o app de teste de sempre (`createTestApp`) e só chamadas HTTP para tudo que um usuário faria: cadastro, criar carga, pagar (webhook do provedor falso), código, vínculo, iniciar rastreio, pontos, canhoto, encerrar, cancelar, liberar, interromper, carteira, crédito, saque            |
| Tempo             | Prazos (30 dias do código, 96 h + 96 h do rastreio, 7 dias do prêmio) avançam mudando as datas no banco de teste e rodando a rotina do serviço, como os testes de rotinas já fazem; nada de esperar                                                                                                                                                               |
| Conta do dinheiro | Ao fim de cada jornada, um ajudante `moneyOf(loadId)` lê do banco o que a carga gerou: lançamentos da carteira do motorista, crédito do embarcador, parte da plataforma. O teste confere com a linha da tabela e confere que motorista e embarcador nunca recebem juntos e que motorista + embarcador + plataforma = R$ 15 (o crédito usado entra como pagamento) |
| Uma decisão só    | Cada jornada tenta, depois do resultado, uma segunda ação que mudaria o resultado (encerrar de novo, cancelar, enviar canhoto, rodar a rotina de novo) e confere que nada muda                                                                                                                                                                                    |

## Fora do escopo

| Item                                               | Onde entra      |
| -------------------------------------------------- | --------------- |
| Testes no navegador (Playwright não está na stack) | Decisão do dono |
| MED depois do vínculo (reter o prêmio)             | Decisão do dono |

## Arquivos

```text
apps/api/src/journeys/money-journeys.int-spec.ts   novo     as jornadas
apps/api/src/test/*                                 alterar  ajudantes, se faltarem
docs/architecture/payments.md                       alterar  onde estão as jornadas
```

## Contratos

Nenhum contrato novo. Os testes usam as rotas e os tipos que já existem.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Ajudantes (`moneyOf`, avançar prazos) e as jornadas concluídas. Fecha AC-26.1 e AC-26.2.
2. Cancelamento, código expirado, troca e liberação de motorista. Fecha AC-26.3, AC-26.4 e AC-26.5.
3. Entrega não comprovada, interrupção e Pix vencido ou atrasado. Fecha AC-26.6, AC-26.7 e AC-26.8.

## Critérios de aceite

### AC-26.1 — Concluída pelo canhoto

- **Dado** uma carga paga por Pix, vinculada, rastreada, com o canhoto enviado perto do destino
- **Quando** a carga fecha e passam 7 dias
- **Então** o motorista tem R$ 7 disponíveis e consegue sacar, a plataforma fica com R$ 8, o embarcador com R$ 0, e
  encerrar ou cancelar depois não muda nada
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.2 — Concluída pelo embarcador, paga com crédito

- **Dado** uma carga paga em parte com crédito de uma carga cancelada antes
- **Quando** o embarcador encerra a carga em rastreio
- **Então** o motorista recebe R$ 7, a plataforma R$ 8, e o crédito usado não volta
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.3 — Embarcador cancela

- **Dado** uma carga paga, com e sem motorista vinculado
- **Quando** o embarcador cancela antes do rastreio
- **Então** o embarcador ganha R$ 15 de crédito, motorista e plataforma R$ 0, e o motorista vinculado fica sem carga
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.4 — Código expirou sem uso

- **Dado** uma carga paga cujo código nunca foi usado
- **Quando** passam 30 dias e a rotina roda (duas vezes)
- **Então** o embarcador ganha R$ 15 de crédito uma vez só
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.5 — Motorista liberado e outro conclui

- **Dado** um motorista vinculado que o embarcador libera
- **Quando** um segundo motorista usa o código novo e conclui a carga
- **Então** só o segundo recebe R$ 7; o primeiro recebe R$ 0
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.6 — Entrega não comprovada

- **Dado** uma carga em rastreio sem canhoto nem confirmação
- **Quando** passam as 96 h e a janela de envio, e a rotina roda
- **Então** a plataforma fica com R$ 15, motorista e embarcador R$ 0, e um canhoto enviado depois é recusado
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.7 — Motorista interrompe

- **Dado** uma carga em rastreio
- **Quando** o motorista interrompe a viagem
- **Então** o resultado é entrega não comprovada com R$ 15 para a plataforma, e o motorista fica livre para outra carga
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

### AC-26.8 — Pix vencido e Pix atrasado

- **Dado** uma carga cujo Pix venceu sem pagamento, e outra cujo pagamento chega depois do prazo
- **Quando** a rotina de vencimento roda e o webhook chega
- **Então** nenhuma das duas gera crédito, prêmio ou parte da plataforma; o pagamento atrasado fica registrado como
  `late`, para devolução
- **Prova:** teste `apps/api/src/journeys/money-journeys.int-spec.ts`

## Riscos e em aberto

| Risco ou pergunta                                 | Padrão se ninguém responder                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Um teste mostrar divergência entre código e regra | Corrigir nesta parte se for erro do código; se a regra estiver ambígua, anotar para o dono e testar o comportamento atual |
| Teste lento                                       | Uma carga por jornada, sem pontos além do necessário                                                                      |

## Decisões tomadas na execução

- **Sem rotina de liberação do prêmio:** o gatilho de `driver_wallet_entries` grava `available_at` = +168 h
  (migração 0027) e a carteira considera disponível o que tem `available_at <= now()`; não há tarefa periódica
  para isso. O teste avança `available_at` no banco de teste (e `pix_key_changed_at`, do bloqueio de 24 h após
  trocar a chave), como `wallet.int-spec.ts`.
- **Crédito parcial (AC-26.2):** pela regra 4.3 o crédito nasce só em blocos de R$ 15 e a carga custa R$ 15,
  então a API só oferece crédito cobrindo a carga inteira; não há caminho HTTP que gere saldo menor que R$ 15.
  A jornada cobre o pagamento com o crédito integral da carga cancelada anterior (`creditAppliedCents = 1500`,
  sem Pix) e a pergunta fica para o dono: se crédito parcial puder existir, será preciso um caminho HTTP que o
  produza antes de testá-lo.
- **Conta do dinheiro:** `moneyOf` lê os lançamentos da carteira do motorista e só considera crédito gerado pela
  carga os de `cancelled`/`code_expired` (`applied_to_load` é pagamento, não resultado). A parte da plataforma
  vem do desfecho da carga (`platformShareCents` em `completed`, `priceCents` em `unproven_delivery`, zero nos
  outros), já que não há livro da plataforma.
- **Canhoto depois do resultado (AC-26.6):** depois de encerrada como entrega não comprovada,
  `POST /driver/loads/:id/receipt` responde `200` com o resultado atual sem guardar a foto (comportamento
  descrito em `loads.md`); o teste prova a recusa conferindo que nenhum canhoto foi gravado e que o resultado e
  o dinheiro não mudaram. Não é divergência de código.
- **Sem resultado na seção 8 (AC-26.8):** Pix vencido sem pagamento e pagamento atrasado não aplicado deixam a
  carga em `payment_expired` (sem `outcome`), então `moneyOf` devolve motorista, embarcador e plataforma zero; a
  soma R$ 15 só é conferida nas cargas encerradas com resultado da seção 8. O pagamento atrasado fica em
  `pix_payments` com `disposition = late`, sem virar crédito.
- **AC-26.3 com dois embarcadores:** a carga com motorista vinculado usa outro embarcador porque o crédito de
  R$ 15 ganho na primeira cancelaria o Pix da segunda.
