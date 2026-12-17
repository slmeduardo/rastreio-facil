# 0034 — Critérios de aceite conferidos na CI

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** proposta "Organização do repositório", decisão 6

## Contexto

As specs tinham critérios, mas nada conferia se cada um foi provado.

## Opções

1. **Três camadas:** Definição de Pronto, critérios com ID e template de PR.
2. **Só checklist.** Um critério vago passa.
3. **Gherkin executável.** Mais uma camada sobre Vitest e Jest.

## Decisão

Cada critério tem um ID (`AC-09.1`), o formato Dado/Quando/Então e uma prova: um teste que cita o ID, um comando ou uma evidência manual.

## Consequências

Uma parte só pode ser marcada como entregue se o `pnpm docs:check` achar todas as provas.
