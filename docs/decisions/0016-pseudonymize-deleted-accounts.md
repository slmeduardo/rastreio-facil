# 0016 — Excluir conta é pseudonimizar

- **Status:** aceita
- **Data:** 2026-12-05
- **Origem:** [plano 0008](../archive/plans/0008-account-deletion.md)

## Contexto

As lojas exigem exclusão de conta, mas os registros financeiros precisam continuar (regras 3 e 13).

## Decisão

E-mail e senha são apagados na hora; a linha do usuário fica como pseudônimo, e as cargas e o dinheiro apontam para ela.

## Consequências

Toda coluna nova com dado pessoal entra no `ACCOUNT_DELETION_INVENTORY`, ou o teste falha. Os prazos dependem da consulta jurídica.
