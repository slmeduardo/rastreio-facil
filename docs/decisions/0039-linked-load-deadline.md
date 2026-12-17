# 0039 — Prazo da carga vinculada sem rastreio

- **Status:** proposta
- **Data:** 2026-11-18
- **Origem:** [business-rules.md](../product/business-rules.md) §15, item 6

## Contexto

Um motorista pode vincular e nunca começar.

## Decisão

Depois de 7 dias o motorista é desvinculado, e isso conta como a troca.

## Consequências

O código já segue esta proposta (`RULES.LINKED_MAX_DAYS`).
