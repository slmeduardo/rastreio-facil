# 0051 — Um nome no cadastro

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** revisão do fluxo completo com o dono

## Contexto

As telas aprovadas mostram o motorista e a empresa pelo nome, e a [0029](0029-driver-first-name-only.md) diz que o
embarcador vê o primeiro nome. O cadastro só guarda e-mail e senha.

## Opções

1. **Pedir dos dois.** Um campo a mais para cada.
2. **Pedir só do motorista.** O site mostraria o e-mail do embarcador.
3. **Não pedir.** O embarcador não saberia quem está com a carga.

## Decisão

O cadastro pede o primeiro nome do motorista e o nome da empresa do embarcador. O embarcador vê só o primeiro nome do
motorista da carga dele.

## Consequências

O nome é dado pessoal: entra nos termos, é apagado na exclusão da conta e nunca vai para log. Entra na parte 03.
