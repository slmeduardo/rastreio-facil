# Documentação

Cada pasta responde uma pergunta. Para entender o projeto, leia nesta ordem.

| Pergunta                                               | Onde                            | Comece por                                                                                                                                                         |
| ------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Por quê?** Para quem é e que problema resolve        | [PRODUCT.md](../PRODUCT.md)     | o arquivo todo                                                                                                                                                     |
| **O quê?** Regras, escopo e publicação                 | `product/`                      | [business-rules.md](product/business-rules.md), [mvp.md](product/mvp.md), [launch-checklist.md](product/launch-checklist.md), [store-kit.md](product/store-kit.md) |
| **Como?** O código e quem importa quem                 | `architecture/`                 | [overview.md](architecture/overview.md)                                                                                                                            |
| **Por que assim?** As decisões e as que esperam o dono | `decisions/`                    | [README.md](decisions/README.md)                                                                                                                                   |
| **O que vem?** A única lista de trabalho               | `roadmap/`                      | [ROADMAP.md](roadmap/ROADMAP.md)                                                                                                                                   |
| **O que mudou?** Uma entrada por parte                 | [CHANGELOG.md](../CHANGELOG.md) | a mais recente                                                                                                                                                     |

Para trabalhar: [Definição de Pronto](quality/definition-of-done.md), [lint](quality/lint.md),
[testes](quality/testing.md) e o contrato visual em [DESIGN.md](../DESIGN.md), com o
[protótipo](design/README.md).

Arquitetura por assunto: [API](architecture/api.md), [contas](architecture/auth.md),
[cargas e rastreio](architecture/loads.md), [pagamentos](architecture/payments.md),
[app](architecture/mobile.md), [banco](architecture/database.md) e [CI](architecture/ci.md).

Os planos antigos estão no [arquivo](archive/README.md). Não precisa deles para entender o projeto.

## Onde escrever o quê

| Você quer registrar…      | Vai em                                                                      |
| ------------------------- | --------------------------------------------------------------------------- |
| Uma regra de negócio      | `product/business-rules.md` e `RULES`                                       |
| Uma escolha e o motivo    | Uma ADR nova em `decisions/`                                                |
| Algo para fazer           | Uma linha no `roadmap/ROADMAP.md`                                           |
| Como uma parte será feita | `roadmap/parts/NN-slug.md`, a partir do [modelo](roadmap/parts/template.md) |
| Como algo funciona hoje   | O documento do assunto em `architecture/`                                   |
| O que foi entregue        | `CHANGELOG.md`                                                              |

O `pnpm docs:check` confere links, specs, decisões e critérios de aceite.
