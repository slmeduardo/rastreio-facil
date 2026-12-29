# 0038 — Fundo de reserva sobre a margem

- **Status:** aceita
- **Data:** 2026-11-18
- **Origem:** [business-rules.md](../product/business-rules.md) §15, item 5

## Contexto

Um Pix contestado depois do pagamento ao motorista vira prejuízo.

## Decisão

Manter um fundo pequeno, tirado da margem. Padrão em uso desde a parte 09 (2026-12-18), à espera do dono:
**R$ 0,80 por carga concluída** (10% dos R$ 8), em `RULES.RESERVE_FUND_CENTS_PER_LOAD`, num livro só de inclusão
lançado pelo banco na conclusão. Só o suporte usa o fundo (parte 12).

## Consequências

- O fundo entra no que a plataforma deve na conferência diária de caixa: se o provedor não cobre, os saques pausam.
- Teto de **R$ 2.000** (`RULES.RESERVE_FUND_CAP_CENTS`, parte 27): perto do teto o banco grava só o que falta,
  e no teto não grava nada.
- Usar o fundo só pelo painel, com dois aprovadores (parte 28).

Aceita em 2026-12-29 pelo Claude, com a delegação do dono das regras de dinheiro (parte 27).
