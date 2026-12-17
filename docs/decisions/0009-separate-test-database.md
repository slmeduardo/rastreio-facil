# 0009 — Banco separado para os testes de integração

- **Status:** aceita
- **Data:** 2026-11-30
- **Origem:** [plano 0001](../archive/plans/0001-database-schema.md)

## Contexto

Os testes de integração apagam e recriam dados.

## Opções

1. **Banco `rastreio_test`, recriado a cada `pnpm test:db`.**
2. **O banco de dev, com rollback por teste.** Um erro no teste tocaria os dados de dev.

## Decisão

Banco separado, `rastreio_test`.

## Consequências

O banco de dev `rastreio` nunca é tocado pelos testes; algo destrutivo nele exige autorização própria.
