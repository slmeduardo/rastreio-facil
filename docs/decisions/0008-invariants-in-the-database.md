# 0008 — Regras de negócio também travadas no banco

- **Status:** aceita
- **Data:** 2026-11-30
- **Origem:** [plano 0001](../archive/plans/0001-database-schema.md)

## Contexto

Um erro na API não pode criar um estado impossível, como dois motoristas numa carga ou um desfecho que muda.

## Decisão

Checks, índices únicos parciais e triggers guardam as invariantes; `schema.int-spec.ts` prova cada uma.

## Consequências

As transições válidas e o acesso por papel continuam na API. As travas não valem para o dono das tabelas, por isso separar o papel do banco é pré-requisito do deploy.
