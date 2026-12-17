# 0020 — Rastreio com `expo-location`

- **Status:** aceita
- **Data:** 2026-12-07
- **Origem:** [plano 0027](../archive/plans/0027-tracking-app.md)

## Contexto

O rastreio em segundo plano é a parte mais frágil do produto.

## Opções

1. **`expo-location` com `expo-task-manager`.** Grátis.
2. **`react-native-background-geolocation`.** Mais robusta, paga no Android.

## Decisão

Começar com `expo-location`.

## Consequências

Reabrir se o teste em aparelho mostrar falhas com a economia de bateria dos fabricantes (parte 07).
