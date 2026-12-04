---
name: feature-cycle
description: Runs the Rastreio Fácil feature cycle (plan → reviews → implement → audit → test → commit/PR) for ONE feature, with user gates between stages. Use when the user asks to start, continue or advance a feature, or invokes /feature-cycle with a description or a plan number.
---

# Ciclo de feature

O ciclo, os status e o modelo do plano estão em `docs/plans/README.md`. Leia-o primeiro.
Você (sessão principal) é o **orquestrador**: chama os agentes, mostra o resultado ao usuário e
**para em cada portão**. Os agentes não falam entre si; o plano em `docs/plans/` é a memória do ciclo.

## Descobrir onde estamos

- Argumento é um número ou slug → abra esse plano e continue a partir do `Status` dele.
- Argumento é uma descrição nova → próximo número livre em `docs/plans/`, comece na etapa 1.
- Sem argumento → liste os planos com status diferente de `commitado` e pergunte qual seguir.

## Etapas

1. **Plano** — agente `feature-planner` com a descrição, o caminho do arquivo e o contexto que o
   usuário já deu. Se ele propuser divisão, mostre-a e siga só com a primeira parte.
   **Portão A:** mostre o caminho do plano (para abrir no VS Code), o resumo e as perguntas.
   Pare. A cada pedido de ajuste, chame o `feature-planner` de novo com o pedido. Avance só quando o
   usuário disser que o rascunho está bom.
2. **Revisões** — agente `plan-reviewer`, **uma chamada por lente e em sequência** (cada uma lê o
   plano já com as anteriores): `workaround`, `scalability`, `smells`, `componentization`,
   `security-privacy`, `testability`. O usuário pode pedir só algumas lentes.
3. **Consolidar** — `feature-planner` incorpora os achados.
   **Portão B:** mostre os achados `alta`/`média` e como foram tratados. Pare até o usuário aprovar;
   aí marque `Status: aprovado` e registre em "Decisões do usuário".
4. **Implementar** — `feature-implementer` com o caminho do plano.
5. **Auditar** — `implementation-auditor` com o caminho do plano.
   **Portão C:** mostre a tabela de notas e os itens "agora". Pare. O usuário decide o que entra;
   registre em "Decisões do usuário" e, se houver itens, volte à etapa 4 com eles e depois à 5.
6. **Testar** — pergunte se o usuário testa ou se você testa. Se você testar, rode o app/API, colete a
   evidência, **encerre o que subiu** (8 GB de RAM) e escreva em "Testes manuais".
   **Portão D:** pare até o usuário liberar o commit.
7. **Commit e PR** — branch `feat/<slug>` a partir da `main` atualizada; um commit Conventional Commits
   em inglês por plano (inclua o arquivo do plano); push; `gh pr create` com resumo, link para o plano
   e o plano de testes. Rodapés de atribuição conforme as instruções da sessão. Marque
   `Status: commitado`. **Não faça merge.**

## Regras

- Nunca pule um portão, mesmo que a etapa pareça óbvia. "Pode seguir" vale só para o portão atual.
- Um plano = uma branch = um PR. Tarefa grande vira vários planos.
- Respostas ao usuário em pt-BR, curtas, sempre com o caminho do plano.
