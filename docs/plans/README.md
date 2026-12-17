# Planos de feature

Cada feature (ou parte de uma feature grande) tem um plano aqui, escrito **antes** do código e
atualizado em cada etapa do ciclo. Rode o ciclo com `/feature-cycle <descrição ou nº do plano>`.

## O ciclo

| #   | Etapa                                       | Quem                     | Status ao final | Portão                                                  |
| --- | ------------------------------------------- | ------------------------ | --------------- | ------------------------------------------------------- |
| 0   | Dividir tarefa grande em partes             | `feature-planner`        | `rascunho`      | —                                                       |
| 1   | Escrever o plano                            | `feature-planner`        | `rascunho`      | **A:** você lê e pede ajustes (resultado e usabilidade) |
| 2   | Revisar o plano, uma lente por vez          | `plan-reviewer`          | `em revisão`    | —                                                       |
| 3   | Consolidar as revisões no plano             | `feature-planner`        | `em revisão`    | **B:** você aprova → `aprovado`                         |
| 4   | Implementar                                 | `feature-implementer`    | `implementado`  | —                                                       |
| 5   | Auditar: completude, edge cases, notas 1–10 | `implementation-auditor` | `auditado`      | **C:** você escolhe o que fazer agora                   |
| 6   | Aplicar os itens escolhidos (volta à 4–5)   | `feature-implementer`    | `auditado`      | —                                                       |
| 7   | Testar (você ou o Claude)                   | você / Claude            | `testado`       | **D:** você libera o commit                             |
| 8   | Branch `feat/<slug>`, commit, push e PR     | Claude                   | `commitado`     | merge é seu                                             |

Nos portões o Claude **para e espera você**. Nada é commitado sem passar pelo portão D.

## Nome do arquivo

`NNNN-<slug>.md`, numeração sequencial (`0001-database-schema.md`). Uma parte de feature grande
ganha seu próprio número.

## Modelo

```md
# NNNN — <Título>

- **Status:** rascunho | em revisão | aprovado | implementado | auditado | testado | commitado
- **Branch:** feat/<slug>
- **Regras:** seções do REGRAS_DE_NEGOCIO.md envolvidas

## Objetivo

O que muda para o motorista / embarcador / suporte, e como saberemos que deu certo.

## Fora de escopo

O que fica para depois (e em qual plano, se já existir).

## Divisão

(Só para tarefa grande.) Partes, em ordem, cada uma um plano e um PR.

## Solução

Decisões técnicas concretas: tabelas, colunas, endpoints, módulos, telas. Cada decisão cita a regra.

## Arquivos

| Arquivo | Criar / alterar | O quê |

## Plano de testes

| Regra / comportamento | Teste | Tipo (unit / db / componente / manual) |

## Em aberto

Itens `[A CONFIRMAR]` e perguntas para você, com o padrão proposto.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

## Decisões do usuário

- AAAA-MM-DD: ...

## Implementação

(Preenchido pelo feature-implementer.)

## Auditoria

(Preenchido pelo implementation-auditor: Completude, Edge cases, Notas.)

## Testes manuais

(O que foi testado à mão e o resultado.)
```
