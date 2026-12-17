# 0010 — Listas de valores em `text` com check

- **Status:** aceita
- **Data:** 2026-12-01
- **Origem:** [plano 0001](../archive/plans/0001-database-schema.md)

## Contexto

As colunas de estado começariam como enums do Postgres.

## Opções

1. **`text({ enum })` com check nomeado.**
2. **Enum do Postgres.**

## Decisão

`text` com check nomeado.

## Consequências

Um valor digitado errado num índice parcial ou trigger desativa a regra sem erro: cada valor usado numa regra tem teste.
