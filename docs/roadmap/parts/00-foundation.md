# 00 — Fundação do trabalho

- **Status:** entregue
- **Branch:** `chore/foundation`
- **Regras:** nenhuma; esta parte não muda o produto

## Objetivo

Quem abre o repositório pela primeira vez, pessoa ou agente, entende o produto, acha a pasta certa, sabe o que
é pronto e executa uma parte, só lendo o que está nele. Deu certo quando existe uma lista do que vem, um lugar
para decisões e uma checagem que falha quando isso se perde.

## Decisões fixas

| Tema                | Decisão                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| Documentação        | Por pergunta, com um roadmap e um formato de spec ([0031](../../decisions/0031-docs-by-question.md)) |
| História            | ADRs e CHANGELOG ([0032](../../decisions/0032-decision-records-and-changelog.md))                    |
| Lint                | Biome, e ESLint só onde precisa ([0033](../../decisions/0033-biome-plus-eslint.md))                  |
| Critérios de aceite | Três camadas, conferidas na CI ([0034](../../decisions/0034-acceptance-criteria-in-ci.md))           |
| Branches            | Fechar a pilha, depois uma branch por parte ([0035](../../decisions/0035-one-branch-per-part.md))    |
| Orquestração        | A sessão principal commita e fala com o dono; nove agentes de escopo estreito                        |

## Fora do escopo

| Item                                              | Onde entra              |
| ------------------------------------------------- | ----------------------- |
| Tokens, componentes e a regra que barra cor solta | Parte 01                |
| Mudar comportamento do app ou da API              | Partes 01 em diante     |
| Merge da pilha e proteção da `main`               | Tarefa do dono          |
| Editar os planos antigos                          | Nunca; ficam congelados |

## Arquivos

```
README.md, CLAUDE.md, CHANGELOG.md        criar
PRODUCT.md, DESIGN.md                     versionar (já existiam, sem commit)
docs/                                     reorganizar por pergunta
eslint.config.mjs, knip.json              criar
lefthook.yml, commitlint.config.mjs       criar
scripts/docs-check.ts                     criar, com testes
.github/pull_request_template.md          criar
.claude/agents/, .claude/skills/parte/    criar; saem feature-cycle e ui-ux-cycle
```

## Contratos

- As seções da spec, os status e o formato do critério estão no [modelo](template.md).
- Os tipos de prova e o que a CI exige de cada um estão na
  [Definição de Pronto](../../quality/definition-of-done.md#critérios-de-aceite).
- As fronteiras entre pastas estão em
  [overview.md](../../architecture/overview.md#quem-pode-importar-quem) e no `eslint.config.mjs`.

## Etapas

1. Ferramentas de lint e hooks; corrigir o que elas acharem (AC-00.1, AC-00.2).
2. Reorganizar a documentação sem perder conteúdo (AC-00.3).
3. `docs:check` com testes (AC-00.4 a AC-00.7).
4. Agentes e a skill `/parte` (AC-00.8).

## Critérios de aceite

### AC-00.1 — Fronteira entre pastas

- **Dado** um arquivo de `features/wallet` ou de `payments/`
- **Quando** ele importa `features/load` ou `loads/`
- **Então** o lint falha e diz qual fronteira foi cruzada
- **Prova:** teste `scripts/eslint-boundaries.test.ts`

### AC-00.2 — Promise esquecida

- **Dado** uma função que chama uma promise sem `await`
- **Quando** o lint roda
- **Então** ele falha
- **Prova:** teste `scripts/eslint-boundaries.test.ts`

### AC-00.3 — Nada se perdeu na divisão

- **Dado** o `STACK.md` antigo
- **Quando** cada linha das seções técnicas é procurada nos documentos novos
- **Então** todas são encontradas, fora títulos e introduções
- **Prova:** manual, comparação linha a linha com um script descartável, descrita no PR

### AC-00.4 — Link quebrado

- **Dado** um documento que aponta para um arquivo ou título que não existe
- **Quando** o `docs:check` roda
- **Então** ele falha com o arquivo e o link
- **Prova:** teste `scripts/docs-check.test.ts`

### AC-00.5 — Spec incompleta

- **Dado** uma spec sem uma das seções, com status desconhecido ou fora do roadmap
- **Quando** o `docs:check` roda
- **Então** ele falha
- **Prova:** teste `scripts/docs-check.test.ts`

### AC-00.6 — Critério sem prova

- **Dado** uma spec `entregue` com um critério cujo teste não existe ou não cita o ID
- **Quando** o `docs:check` roda
- **Então** ele falha e diz qual critério
- **Prova:** teste `scripts/docs-check.test.ts`

### AC-00.7 — Decisão fora do índice

- **Dado** uma ADR sem seção obrigatória, com número repetido ou ausente do índice
- **Quando** o `docs:check` roda
- **Então** ele falha
- **Prova:** teste `scripts/docs-check.test.ts`

### AC-00.8 — Tudo verde junto

- **Dado** o repositório desta branch
- **Quando** o `pnpm check` roda
- **Então** lint, knip, documentos, tipos e testes passam
- **Prova:** comando `pnpm check`

## Riscos e em aberto

| Risco ou pergunta                           | Padrão se ninguém responder                                          |
| ------------------------------------------- | -------------------------------------------------------------------- |
| O `CLAUDE.md` cresce e passa a ser ignorado | No máximo 150 linhas, conferido pelo `docs:check`                    |
| `architecture/` fica velha                  | O template de PR pergunta; toda parte que cria pasta atualiza o mapa |
| O lint com tipos fica lento                 | Hoje leva cerca de 10 s; se passar de 30 s, rodar por pacote         |

## Decisões tomadas na execução

- O `architecture/` ganhou um oitavo arquivo, `loads.md`: cargas e rastreio estavam dentro de "Pagamentos".
- O ESLint ficou na versão 9, porque os plugins da config do Expo não aceitam a 10.
- O `import/no-unresolved` da config do Expo está desligado: o `tsc` já confere os imports, com os aliases.
- Quatro trechos que o React Compiler reprovaria são deliberados e ganharam exceção com o motivo.
