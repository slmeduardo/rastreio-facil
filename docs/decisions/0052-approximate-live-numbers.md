# 0052 — Km aproximados e cobertura, sem previsão de chegada

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** revisão do fluxo completo com o dono

## Contexto

O totem das telas aprovadas mostra km restantes, previsão de chegada, cobertura e o nome da estrada. O app não calcula
nenhum deles.

## Opções

1. **Km em linha reta e cobertura.** Saem dos pontos que já temos.
2. **Tudo.** Previsão e estrada pedem um serviço de rotas, que pode ser pago.
3. **Só o mapa.** Tira o destaque principal das telas.

## Decisão

A primeira versão mostra os km aproximados que faltam e a cobertura até ali. Previsão e nome da estrada ficam de fora.

## Consequências

O número em linha reta é menor que o da estrada, então a tela diz "aproximado". O espaço da previsão no totem some ou
ganha outro dado na spec da parte 04. Reabrir quando houver um serviço de rotas.
