# 0045 — Opus planeja e revisa, OpenCode escreve o código

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** pedido do dono, conversa de configuração do OpenCode

## Contexto

Planejar, revisar e escrever rodavam todos no Claude. O dono quer dois modelos com papéis fixos, sem escolher o
modelo a cada tarefa.

## Opções

1. **Claude orquestra e delega o código ao OpenCode pelo T3 Code.** Uma conversa só; o T3 mostra a tarefa filha.
2. **Uma conversa para cada modelo.** O dono teria de levar o plano de uma para a outra.
3. **O Claude chama o `opencode run` no terminal.** Funciona sem o T3, mas o trabalho não aparece nele.

## Decisão

O Opus 5.5 em esforço high planeja, decide, revisa e commita. O OpenCode, na assinatura Go, escreve o código e os
testes, com os agentes de `.opencode/agents/`. O modelo é o do campo `model` de `opencode.jsonc`.

As travas do OpenCode são `policies`, não `permissions`: o T3 roda os agentes com acesso total, que passa por
cima das `permissions`.

## Consequências

Trocar o modelo é mudar uma linha. O código do projeto passa a ser enviado ao OpenCode e a quem hospeda o modelo.
Se o OpenCode cair ou o limite acabar, o trabalho para até o dono decidir. As travas de terminal olham o texto do
comando, então não substituem a revisão do diff. Reabrir se a revisão devolver código demais.
