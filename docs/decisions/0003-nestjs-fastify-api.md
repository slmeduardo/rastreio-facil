# 0003 — API em NestJS com Fastify

- **Status:** aceita
- **Data:** 2026-11-25
- **Origem:** STACK (Decisão)

## Contexto

A API tem regras de dinheiro, sessões e rotinas, e o dono já usa NestJS.

## Decisão

NestJS 12 (ESM nativo) sobre Fastify.

## Consequências

Sem remendos de CommonJS. Os erros do roteador do Fastify não passam pelo filtro do Nest e são tratados à parte ([api.md](../architecture/api.md#formato-de-erro)).
