# 0049 — Saque mínimo de R$ 7 e carência de 7 dias

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** revisão do fluxo completo com o dono

## Contexto

Com o mínimo de R$ 14 da [0023](0023-withdrawal-minimum-and-hold.md), quem conclui uma carga só não consegue sacar.
Convencer o motorista a ser rastreado por R$ 7 é uma das duas apostas do negócio.

## Opções

1. **R$ 7.** A primeira carga já pode ser sacada.
2. **R$ 14.** A taxa do Pix pesa menos, mas o motorista espera a segunda carga.

## Decisão

O mínimo é R$ 7. A liberação continua 7 dias depois da conclusão, para cobrir contestação de Pix.

## Consequências

A taxa do saque, paga pelo motorista, pesa mais em cada saque, e a tela mostra quanto ele recebe antes de confirmar.
Muda `RULES.MIN_WITHDRAWAL_CENTS`. Reabrir quando a taxa real do provedor for conhecida
([0044](0044-real-providers.md)).
