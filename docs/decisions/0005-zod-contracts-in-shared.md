# 0005 — Contratos em Zod no `packages/shared`

- **Status:** aceita
- **Data:** 2026-11-25
- **Origem:** STACK (Decisão)

## Contexto

API e app não podem discordar sobre o formato de um pedido nem sobre o valor de uma regra.

## Decisão

Schemas Zod, tipos e constantes de negócio (`RULES`) moram em `packages/shared` e são importados pelos dois lados.

## Consequências

Mudar um contrato quebra o typecheck do app e da API no mesmo commit. O ambiente da API também é validado com Zod: ela não sobe com valor inválido.
