# 0023 — Saque mínimo de R$ 14 e carência de 7 dias

- **Status:** substituída por [0049](0049-withdrawal-minimum-seven.md)
- **Data:** 2026-12-10
- **Origem:** [business-rules.md](../product/business-rules.md) §4.5 e §15, itens 3 e 4

## Contexto

O código usava R$ 7 e 24 h. A taxa do Pix e o risco de contestação pediam valores maiores.

## Decisão

Mínimo de R$ 14 e liberação 7 dias depois do encerramento.

## Consequências

O motorista precisa de duas cargas concluídas para sacar. Os valores ficam em `RULES`.
