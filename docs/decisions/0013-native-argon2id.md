# 0013 — Senhas com Argon2id do próprio Node

- **Status:** aceita
- **Data:** 2026-12-04
- **Origem:** [plano 0003](../archive/plans/0003-accounts.md)

## Contexto

A preferência é usar o que o Node já tem em vez de somar dependências.

## Opções

1. **Argon2id nativo.** Parâmetros da OWASP.
2. **scrypt nativo.** Era a proposta inicial; trocado na revisão.

## Decisão

`crypto.argon2` com os parâmetros guardados no hash.

## Consequências

Dá para subir o custo sem invalidar senhas antigas. Os hashes simultâneos têm teto, e fila cheia responde `503`.
