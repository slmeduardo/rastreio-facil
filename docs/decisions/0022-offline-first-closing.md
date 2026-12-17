# 0022 — Encerrar agora, decidir o dinheiro depois da sincronização

- **Status:** substituída por [0050](0050-pay-on-arrival.md)
- **Data:** 2026-12-07
- **Origem:** [plano 0030b](../archive/plans/0030b-offline-close.md)

## Contexto

O embarcador pode encerrar a carga com o celular do motorista sem internet. Pelas regras 6.2 e 7, ficar offline nunca é falha.

## Decisão

A carga encerra na hora, mas o desfecho só sai quando o celular envia os pontos pendentes, ou depois de 96 h.

## Consequências

Existe um estado "resultado em análise". Offline-first vira o padrão para escolhas parecidas.
