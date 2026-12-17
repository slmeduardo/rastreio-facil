# 0036 — Destino dos R$ 15 sem canhoto nem confirmação

- **Status:** aceita
- **Data:** 2026-11-18
- **Origem:** [business-rules.md](../product/business-rules.md) §15, item 1

## Contexto

Uma carga pode chegar ao prazo sem canhoto e sem o embarcador encerrar.

## Decisão

Motorista recebe R$ 0 e a plataforma fica com R$ 15.

## Consequências

O código já segue esta proposta (`unproven_delivery`, 96 h). Aumenta o risco 5 da seção 14.

Confirmada pelo dono em 2026-12-17, na revisão do fluxo. O mesmo destino vale para a viagem interrompida pelo motorista ([0053](0053-driver-interrupts-trip.md)).
