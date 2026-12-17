---
name: parte
description: Executa uma parte do roadmap do Rastreio Fácil, da spec ao PR. Use quando o usuário digitar /parte NN, pedir para executar ou especificar a parte NN, ou perguntar pela próxima parte.
---

# Executar uma parte

Você, a sessão principal, é o orquestrador: só você commita, mexe em contrato, lockfile e configuração, e fala
com o dono. O que conta como pronto está em `docs/quality/definition-of-done.md`.

## 1. Situar

Com `NN`, abra `docs/roadmap/parts/NN-*.md`. Sem argumento, mostre a próxima parte de
`docs/roadmap/ROADMAP.md`.

## 2. Especificar

Se a spec não existe ou está em `rascunho`: mapeie com o `explorer` e escreva a partir de
`docs/roadmap/parts/template.md`, com cada dúvida em "Riscos e em aberto" e um padrão proposto.

**Portão 1:** mostre o caminho, os critérios de aceite e as perguntas, e pare. Com a aprovação, o status vira
`aprovada` e as respostas vão para "Decisões fixas". Escolha que vale além da parte vira ADR.

## 3. Preparar

Status `em execução`. Branch a partir da `main`, ou da parte anterior enquanto a pilha de PRs não for
mergeada. Primeiro os contratos em `packages/shared` e as dependências aprovadas. Commit.

## 4. Executar cada etapa

1. `test-engineer` escreve os testes dos critérios da etapa.
2. O agente dono implementa: `mobile-ui`, `backend` ou `database`. Agentes em paralelo só com arquivos
   disjuntos e sem dependência entre si. Diga a cada um a spec, os arquivos permitidos e o critério.
3. `pnpm check`, e `pnpm test:db` se o banco ou a API mudou. Um de cada vez (8 GB de RAM).
4. `code-reviewer` no diff. `security-reviewer` se a etapa toca dinheiro, localização, sessão ou dado pessoal.
5. Corrija os achados e commite a etapa.

Falha sem causa clara: `debugger` antes de corrigir.

## 5. Verificar

`ui-reviewer` nas telas alteradas, com as skills da fase de verificação de `.claude/skills/SOURCES.md`.
Encerre o que você subiu. O que só dá para ver em aparelho vai para "Not verified" no PR.

## 6. Entregar

Spec `entregue`, linha em Feito no ROADMAP, entrada no `CHANGELOG.md`, documentos de `docs/architecture/`
atualizados e `pnpm check` verde. Push e PR com o template.

**Portão 2:** relatório curto com o link do PR, o que foi verificado, o que não foi e o que depende do dono.
Nunca faça merge.

## Quando parar no meio

Só por bloqueio real: dependência não aprovada, contrato que a spec não previu, regra de negócio ambígua, ação
destrutiva, credencial ou aparelho que só o dono tem, ou um check que não fica verde depois do `debugger`. Fora
disso, siga e registre em "Decisões tomadas na execução".
