# 0054 — Barra de abas própria, igual ao protótipo

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** spec da [parte 02](../roadmap/parts/02-navigation.md), com o dono

## Contexto

O roadmap pedia abas nativas para o motorista. O protótipo aprovado mostra uma barra grafite com marcador âmbar. A
partir do iOS 26, o sistema pinta o fundo da barra nativa e ignora a nossa cor.

## Opções

1. **Própria, igual ao protótipo.** Mesma cara no iPhone, no Android e no site estreito, com um componente só. O
   que a barra nativa já traz, como tocar na aba atual para voltar ao topo, é feito à mão.
2. **Nativa do sistema.** Comportamento pronto, mas sem o grafite no iOS 26 ou mais novo e sem o marcador âmbar. O
   site no celular precisaria de outra barra.

## Decisão

Barra própria, montada sobre as abas sem visual do `expo-router/ui`, que já vem no `expo-router`.

## Consequências

Acessibilidade, área segura e toque na aba atual ficam por nossa conta e têm teste. Reabrir se uma versão futura do
iOS ou do Android tornar a barra própria estranha ao lado do sistema.
