# 0037 — Início automático do rastreio

- **Status:** rascunho
- **Branch:** feat/auto-start
- **Regras:** 6.1, 6.3

## Objetivo

O rastreio liga sozinho quando o motorista chega a 500 m da coleta, ou na hora, se já estiver lá.

## O que fazer

- Pedir consentimento e permissão "sempre" logo depois de colar o código.
- Armar a área com o geofencing do `expo-location`; ao entrar, iniciar o rastreio.
- "Iniciar rastreio agora" continua como saída manual.
- Sem internet na chegada: guardar o início no celular e enviar depois.

## Riscos e testes

- Só dá para testar em aparelho, com development build. O Expo Go não roda localização em segundo
  plano.
- O consentimento passa a ser dado antes do início: ajustar o texto e o registro.
- iOS pode atrasar o disparo da área.

## Decisões abertas

- Aceitar o horário de início informado pelo celular quando estiver sem internet?

## Fora de escopo

Modo econômico e sinal de vida parado (6.2).
