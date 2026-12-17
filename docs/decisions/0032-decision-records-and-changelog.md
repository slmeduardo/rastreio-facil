# 0032 — ADRs e CHANGELOG guardam a história

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** proposta "Organização do repositório", decisão 4

## Contexto

Não havia onde responder "por que fizemos assim?" nem "o que mudou?".

## Opções

1. **ADRs e CHANGELOG.**
2. **Só ADRs.** O que entrou em cada parte ficaria só nos PRs.
3. **Diário por parte.** As decisões ficariam presas dentro de cada parte.

## Decisão

Uma ADR por decisão, num modelo enxuto do [MADR](https://adr.github.io/madr), e uma entrada no `CHANGELOG.md` por parte entregue.

## Consequências

Uma decisão nunca é apagada: ganha o status "substituída por" e aponta para a nova.
