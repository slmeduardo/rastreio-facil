# 0012 — Sessão com token opaco, sem JWT

- **Status:** aceita
- **Data:** 2026-12-04
- **Origem:** [plano 0003](../archive/plans/0003-accounts.md)

## Contexto

Sair, trocar a senha ou excluir a conta precisa encerrar a sessão na hora.

## Opções

1. **Token opaco, com o hash no banco.** Revogar é apagar a linha.
2. **JWT.** Vale até expirar, mesmo revogado.

## Decisão

32 bytes aleatórios no header `Authorization`; o banco guarda só o `sha256`.

## Consequências

Cada pedido autenticado lê o banco. Sem cookie, não há CSRF ([auth.md](../architecture/auth.md#sessão-token-opaco-sem-jwt)).
