# 0035 — Trocar de motorista

- **Status:** implementado
- **Branch:** feat/driver-swap
- **Regras:** 5.2, 5.6, 8

## Objetivo

Antes do rastreio, o embarcador libera o motorista ou o motorista desiste. A carga volta a "paga"
com código novo. Só uma troca por carga.

## O que fazer

- API: `POST /loads/:id/release-driver` (embarcador) e `POST /driver/loads/:id/withdraw`
  (motorista). Em uma transação, com a carga travada: revoga o código, cria outro, zera `driverId`
  e soma `driverSwaps`. O banco já limita a 1 e já tem as guardas (0015 e 0016).
- Telas: "Liberar motorista" na carga e "Desistir da carga" no app, ambos com confirmação e
  "Voltar".
- Rotina: carga vinculada há 7 dias sem rastreio desvincula e conta como a troca (`[A CONFIRMAR]`).

## Riscos e testes

- Corrida entre desistir e iniciar o rastreio; repetir o pedido não faz segunda troca.
- Nenhum dinheiro se move; conferir que o prêmio vai só ao motorista que concluir.

## Decisões

- O código novo vale 30 dias a partir da troca.
- Se o segundo motorista desistir, a carga volta a "paga" sem código: o embarcador cancela, ou ela
  vira crédito quando vencer a validade do último código.

## Fora de escopo

Aviso por notificação.
