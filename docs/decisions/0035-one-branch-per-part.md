# 0035 — Fechar a pilha de PRs e usar uma branch por parte

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** proposta "Organização do repositório", decisão 7

## Contexto

São 37 PRs empilhados, e a `main` não tem o código atual.

## Opções

1. **Fechar a pilha, depois uma branch curta por parte.**
2. **Continuar empilhando.** A `main` segue sem o código.

## Decisão

O dono faz o merge da pilha. Depois, cada parte é uma branch a partir da `main`, com squash merge e título em Conventional Commits.

## Consequências

Até o merge, as partes continuam empilhadas. Proteger a `main` é configuração do GitHub e só o dono faz. Nenhum agente faz merge.
