# 0036 — Corrigir endereços

- **Status:** rascunho
- **Branch:** feat/address-edits
- **Regras:** 5.4

## Objetivo

O embarcador corrige coleta ou entrega até 2 vezes, antes do rastreio, e o motorista vê o que
mudou.

## O que fazer

- Banco: tabela só de inclusão com o histórico (de, para, quando).
- API: `PATCH /loads/:id/addresses`, só em "paga" ou "vinculada"; soma `addressEdits` (o banco já
  limita a 2); `409` depois do rastreio.
- Telas: "Corrigir endereços" reaproveita a busca da nova carga; o app do motorista mostra
  "de → para".

## Riscos e testes

- Corrida com o início do rastreio; o preço não muda.
- Endereço antigo é dado pessoal: entra no inventário da exclusão de conta.

## Fora de escopo

Aviso por notificação.
