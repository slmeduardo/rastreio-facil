# Definição de Pronto

A única definição de pronto do projeto. Vale para todo PR, escrito por pessoa ou por agente.

## Os sete portões

| #   | Portão        | O que confere                                                | Quem                                                             |
| --- | ------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| 1   | Spec aprovada | 8 seções, status e critérios com ID e prova                  | `pnpm docs:check` e o dono                                       |
| 2   | Commit        | Biome nos arquivos alterados; Conventional Commits           | `lefthook` e `commitlint`                                        |
| 3   | Pull request  | Antes e depois, testes, critérios e ADR se algo foi decidido | skill `/pr` e [template](../../.github/pull_request_template.md) |
| 4   | CI            | `pnpm check` e `pnpm test:db`                                | GitHub Actions                                                   |
| 5   | Revisão       | O diff, sem achado grave aberto                              | `code-reviewer` e o dono                                         |
| 6   | Merge         | Squash com título em Conventional Commits                    | só o dono                                                        |
| 7   | Fechamento    | Spec `entregue`, ROADMAP e CHANGELOG atualizados             | `pnpm docs:check` e o dono                                       |

O `pnpm check` roda Biome, ESLint, knip, `docs:check`, typecheck e testes.

## Evidência por tipo de mudança

| Mudança                                         | Evidência                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Qualquer uma                                    | `pnpm check` verde; diff revisado pelo `code-reviewer` sem achado grave aberto                                                                                           |
| Banco ou API que usa o banco                    | `pnpm test:db` verde; migration revisada e só acrescentada                                                                                                               |
| Regra de negócio                                | Teste que cita a seção das [regras](../product/business-rules.md); valor vindo de `RULES`                                                                                |
| Tela                                            | Print do antes e do depois e vídeo do fluxo no PR; teste de componente; estados carregando, vazio, erro e sucesso; `ui-reviewer` na web em 320 px e 1280 px; WCAG 2.2 AA |
| Dinheiro, localização, sessão ou dados pessoais | `security-reviewer` sem achado grave aberto                                                                                                                              |
| Comportamento nativo (GPS, câmera, notificação) | Marcado "não verificado em aparelho" no PR até alguém testar                                                                                                             |

## Critérios de aceite

Ficam na spec da parte. Cada um tem um ID, que nunca é reaproveitado, e termina com a prova:

```md
### AC-09.1 — Saque abaixo do mínimo

- **Dado** um motorista com R$ 13,99 disponível e e-mail verificado
- **Quando** pede o saque
- **Então** a API recusa e o saldo continua R$ 13,99
- **Prova:** teste `apps/api/src/wallet/wallet.int-spec.ts`
```

| Prova                 | Quando usar                                         | O que o `docs:check` exige na entrega                 |
| --------------------- | --------------------------------------------------- | ----------------------------------------------------- |
| ``teste `caminho` ``  | Sempre que der                                      | O arquivo existe e cita o ID                          |
| ``comando `pnpm …` `` | Regras do repositório                               | O comando está escrito                                |
| `manual, <evidência>` | Só o que nenhum teste alcança, como GPS em aparelho | A evidência está descrita; o print ou vídeo vai no PR |

## O que nunca é pronto

- Teste pulado, `any` ou erro engolido.
- Texto em inglês na interface.
- Valor de regra fixo no código em vez de `RULES`.
- `eslint-disable` ou `biome-ignore` sem o motivo na mesma linha ou no comentário acima.

## Como relatar

Diga o que foi verificado e como, o que **não** foi verificado e o que depende do dono. Um check vermelho é
relatado com a saída, nunca resumido como "quase pronto".
