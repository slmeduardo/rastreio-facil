# 0018 — Dinheiro em livros só de inclusão

- **Status:** aceita
- **Data:** 2026-12-07
- **Origem:** [plano 0019](../archive/plans/0019-payments-foundation.md) e [plano 0030](../archive/plans/0030-wallet.md)

## Contexto

A soma dos destinos de cada carga tem de ser exatamente R$ 15, e qualquer saldo precisa ser explicável.

## Decisão

Crédito e carteira são lançamentos que nunca mudam; o saldo é escrito só por gatilho; o banco recusa saldo negativo e lançamento duplicado.

## Consequências

Corrigir é lançar de novo, nunca editar. Há uma conferência que compara saldo e soma ([payments.md](../architecture/payments.md#conferência-de-caixa)).
