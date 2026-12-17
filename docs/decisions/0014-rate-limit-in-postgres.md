# 0014 — Limite de tentativas no Postgres, sem Redis

- **Status:** aceita
- **Data:** 2026-12-04
- **Origem:** [plano 0004](../archive/plans/0004-auth-hardening.md)

## Contexto

A regra 11 pede limite de tentativas, e um Redis seria mais um serviço para operar.

## Decisão

A tabela `auth_throttles` conta por escopo e chave, num `UPSERT` atômico. A chave é um HMAC: o banco não guarda e-mail nem IP.

## Consequências

`THROTTLE_KEY_SECRET` é obrigatório em produção. Os números continuam `[A CONFIRMAR]`.
