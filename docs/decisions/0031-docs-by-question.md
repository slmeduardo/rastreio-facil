# 0031 — Documentação organizada por pergunta

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** proposta "Organização do repositório", decisões 1 a 3

## Contexto

Regras, listas do que vem depois e decisões estavam misturadas em sete arquivos, e não havia README.

## Opções

1. **Por pergunta.** Cada pasta responde uma pergunta, na ordem de leitura.
2. **[Diátaxis](https://diataxis.fr/) puro.** Feito para docs de usuário; roadmap e decisões ficariam de fora.
3. **Junto do código.** A visão do todo some.

## Decisão

`docs/` em `product`, `architecture`, `decisions`, `roadmap`, `quality`, `design` e `archive`. Uma lista só do que vem depois, o `ROADMAP.md`, e um formato só de plano, a spec de 8 seções.

## Consequências

`pnpm docs:check` falha com link quebrado, spec incompleta ou parte fora do roadmap.
