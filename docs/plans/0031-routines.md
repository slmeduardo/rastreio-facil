# 0031 — Expiry and purge routines

- **Status:** commitado

Plano curto (ciclo enxuto). Regras 5.2, 6.3, 6.4, 8 e 13; crédito conforme
[0019](0019-payments-foundation.md), "Desenho do 0025 e do 0031".

## Escopo

- Código sem uso em 30 dias: expira e vira crédito de R$ 15 (desfecho antes do lançamento).
- Rastreio sem canhoto nem confirmação em 96 h: entrega não comprovada.
- Pontos brutos apagados após 90 dias, ficando um resumo da rota.
- Retenção das cobranças e dos livros pelas travas do banco, sem desligá-las.
- Rotinas idempotentes, em lotes, seguras com mais de uma instância.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

- API: código vencido vira `code_expired` + crédito, sem prova em 96 h vira `unproven_delivery` após mais 96 h de janela (migration 0026), pontos viram `route_summaries` (migration 0025) e cobranças/livros de crédito saem pela retenção, com as travas ligadas.
- `format`, `lint`, `check`, `db:migrate` e `test:db` verdes (1ª rodada do `test:db`: data errada no teste novo e uma falha na expiração do Pix, por arquivos de teste em paralelo, agora em série); desvio: Pix devolvido expira só o código (suporte).
- Pendente: janela de 96 h `[A CONFIRMAR]`; o app ainda oferece foto e encerramento depois do limite; resumo da rota `[A CONFIRMAR]`; retenção de carteira/saques, cargas, canhotos e contas não existe.
