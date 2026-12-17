# 0004 — PostgreSQL com Drizzle

- **Status:** aceita
- **Data:** 2026-11-25
- **Origem:** STACK (Decisão)

## Contexto

O banco guarda dinheiro e rota, e o SQL precisa ser fácil de ler em revisão.

## Decisão

PostgreSQL 17, Drizzle ORM e postgres.js.

## Consequências

As migrations são SQL revisado à mão e, depois do commit, nunca mudam ([database.md](../architecture/database.md)).
