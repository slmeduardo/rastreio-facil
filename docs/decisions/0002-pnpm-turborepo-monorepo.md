# 0002 — Monorepo com pnpm, catálogo de versões e Turborepo

- **Status:** aceita
- **Data:** 2026-11-25
- **Origem:** STACK (Decisão)

## Contexto

App, API e regras compartilhadas mudam juntos e precisam das mesmas versões.

## Decisão

Workspaces do pnpm, com um catálogo de versões, e o Turborepo para a ordem de build e o cache.

## Consequências

Uma versão por dependência. O `packages/shared` é compilado antes da API; o Metro lê o código-fonte dele direto.
