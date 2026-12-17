# 0036 — Destino dos R$ 15 sem canhoto nem confirmação

- **Status:** proposta
- **Data:** 2026-11-18
- **Origem:** [business-rules.md](../product/business-rules.md) §15, item 1

## Contexto

Uma carga pode chegar ao prazo sem canhoto e sem o embarcador encerrar.

## Decisão

Motorista recebe R$ 0 e a plataforma fica com R$ 15.

## Consequências

O código já segue esta proposta (`unproven_delivery`, 96 h). Falta a confirmação do dono, porque aumenta o risco 5 da seção 14.
