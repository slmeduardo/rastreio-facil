# Decisões: por que é assim?

Uma ADR (registro de decisão) por escolha que seria cara de desfazer ou que alguém perguntaria "por quê?".

- **Criar:** copie [template.md](template.md) para o próximo número e acrescente a linha aqui.
- **Mudar de ideia:** não edite a decisão antiga. Crie uma nova e troque o status da antiga para
  `substituída por [NNNN](…)`.
- **Status:** `proposta` (espera o dono), `aceita`, `rejeitada` ou `substituída por`.

## Esperando você

O código já roda com o padrão proposto em parte delas; cada ADR diz o que falta.

| Nº                                     | Decisão                                           | Data       |
| -------------------------------------- | ------------------------------------------------- | ---------- |
| [0043](0043-support-admin-approval.md) | Acesso do suporte ao painel                       | 2026-11-18 |
| [0044](0044-real-providers.md)         | Provedores reais de Pix, endereço, e-mail e fotos | 2026-12-04 |

## Aceitas

| Nº                                               | Decisão                                                     | Data       |
| ------------------------------------------------ | ----------------------------------------------------------- | ---------- |
| [0001](0001-expo-for-driver-app.md)              | React Native com Expo no app do motorista                   | 2026-11-25 |
| [0002](0002-pnpm-turborepo-monorepo.md)          | Monorepo com pnpm, catálogo de versões e Turborepo          | 2026-11-25 |
| [0003](0003-nestjs-fastify-api.md)               | API em NestJS com Fastify                                   | 2026-11-25 |
| [0004](0004-postgres-drizzle.md)                 | PostgreSQL com Drizzle                                      | 2026-11-25 |
| [0005](0005-zod-contracts-in-shared.md)          | Contratos em Zod no `packages/shared`                       | 2026-11-25 |
| [0006](0006-eas-cloud-builds.md)                 | Builds do app na nuvem (EAS)                                | 2026-11-25 |
| [0008](0008-invariants-in-the-database.md)       | Regras de negócio também travadas no banco                  | 2026-11-30 |
| [0009](0009-separate-test-database.md)           | Banco separado para os testes de integração                 | 2026-11-30 |
| [0010](0010-text-columns-instead-of-enums.md)    | Listas de valores em `text` com check                       | 2026-12-01 |
| [0011](0011-shipper-on-expo-web.md)              | Embarcador no site gerado pelo Expo                         | 2026-12-04 |
| [0012](0012-opaque-sessions.md)                  | Sessão com token opaco, sem JWT                             | 2026-12-04 |
| [0013](0013-native-argon2id.md)                  | Senhas com Argon2id do próprio Node                         | 2026-12-04 |
| [0014](0014-rate-limit-in-postgres.md)           | Limite de tentativas no Postgres, sem Redis                 | 2026-12-04 |
| [0015](0015-email-token-in-url-fragment.md)      | Token dos links de e-mail no fragmento da URL               | 2026-12-04 |
| [0016](0016-pseudonymize-deleted-accounts.md)    | Excluir conta é pseudonimizar                               | 2026-12-05 |
| [0017](0017-session-in-local-storage-on-web.md)  | Sessão do site no `localStorage`                            | 2026-12-05 |
| [0018](0018-append-only-money-ledgers.md)        | Dinheiro em livros só de inclusão                           | 2026-12-07 |
| [0019](0019-simulated-providers-behind-ports.md) | Provedores externos atrás de portas, simulados até o deploy | 2026-12-07 |
| [0020](0020-expo-location-tracking.md)           | Rastreio com `expo-location`                                | 2026-12-07 |
| [0024](0024-work-in-parts.md)                    | Trabalho em partes grandes, com spec                        | 2026-12-16 |
| [0025](0025-design-skills-by-hand.md)            | Skills de design copiadas à mão                             | 2026-12-17 |
| [0026](0026-full-screen-map-with-sheet.md)       | Mapa em tela cheia com painel inferior                      | 2026-12-17 |
| [0027](0027-maplibre.md)                         | MapLibre no app e no site                                   | 2026-12-17 |
| [0028](0028-single-product.md)                   | Um produto só, o rastreio de R$ 15                          | 2026-12-17 |
| [0029](0029-driver-first-name-only.md)           | O embarcador vê só o primeiro nome do motorista             | 2026-12-17 |
| [0030](0030-luz-de-posto-identity.md)            | Identidade visual "Luz de Posto"                            | 2026-12-17 |
| [0031](0031-docs-by-question.md)                 | Documentação organizada por pergunta                        | 2026-12-17 |
| [0032](0032-decision-records-and-changelog.md)   | ADRs e CHANGELOG guardam a história                         | 2026-12-17 |
| [0033](0033-biome-plus-eslint.md)                | Biome, e ESLint só onde o Biome não alcança                 | 2026-12-17 |
| [0034](0034-acceptance-criteria-in-ci.md)        | Critérios de aceite conferidos na CI                        | 2026-12-17 |
| [0035](0035-one-branch-per-part.md)              | Fechar a pilha de PRs e usar uma branch por parte           | 2026-12-17 |
| [0036](0036-unproven-delivery-outcome.md)        | Destino dos R$ 15 sem canhoto nem confirmação               | 2026-11-18 |
| [0037](0037-shipper-closes-without-receipt.md)   | Embarcador encerra a carga sem canhoto                      | 2026-11-18 |
| [0038](0038-reserve-fund.md)                     | Fundo de reserva sobre a margem, com teto de R$ 2.000       | 2026-11-18 |
| [0039](0039-linked-load-deadline.md)             | Prazo da carga vinculada sem rastreio                       | 2026-11-18 |
| [0040](0040-one-cpf-per-account.md)              | CPF único no primeiro saque                                 | 2026-11-18 |
| [0045](0045-opus-plans-opencode-writes.md)       | Opus planeja e revisa, OpenCode escreve o código            | 2026-12-17 |
| [0046](0046-tracking-cadence.md)                 | Um ponto a cada 5 min em movimento e 10 min parado          | 2026-12-17 |
| [0047](0047-moving-time-from-distance.md)        | Limitar o tempo em movimento pela distância                 | 2026-12-17 |
| [0048](0048-seven-day-tracking-limit.md)         | Rastreio de até 7 dias                                      | 2026-12-17 |
| [0049](0049-withdrawal-minimum-seven.md)         | Saque mínimo de R$ 7 e carência de 7 dias                   | 2026-12-17 |
| [0050](0050-pay-on-arrival.md)                   | Se a carga chegou, o motorista recebe                       | 2026-12-17 |
| [0051](0051-name-at-signup.md)                   | Um nome no cadastro                                         | 2026-12-17 |
| [0052](0052-approximate-live-numbers.md)         | Km aproximados e cobertura, sem previsão de chegada         | 2026-12-17 |
| [0053](0053-driver-interrupts-trip.md)           | O motorista pode interromper a viagem                       | 2026-12-17 |
| [0054](0054-own-tab-bar.md)                      | Barra de abas própria, igual ao protótipo                   | 2026-12-17 |
| [0055](0055-password-minimum-ten.md)             | Senha de pelo menos 10 caracteres                           | 2026-12-18 |
| [0056](0056-editable-name.md)                    | O nome da conta pode ser trocado                            | 2026-12-18 |
| [0057](0057-maplibre-native-openfreemap.md)      | MapLibre no app com blocos do OpenFreeMap                   | 2026-12-18 |
| [0058](0058-account-closing-payout.md)           | Excluir a conta paga o saldo do motorista                   | 2026-12-29 |
| [0059](0059-reward-review.md)                    | Prêmio em análise com prazo e liberação automática          | 2026-12-29 |

## Rejeitadas

| Nº                                        | Decisão                         | Data       |
| ----------------------------------------- | ------------------------------- | ---------- |
| [0041](0041-late-or-duplicate-payment.md) | Pagamento atrasado ou duplicado | 2026-11-18 |

## Substituídas

| Nº                                          | Decisão                                                    | Data       |
| ------------------------------------------- | ---------------------------------------------------------- | ---------- |
| [0007](0007-biome-only-lint.md)             | Lint e formatação só com Biome                             | 2026-11-25 |
| [0021](0021-leaflet-openstreetmap.md)       | Mapa do embarcador com Leaflet e OpenStreetMap             | 2026-12-07 |
| [0022](0022-offline-first-closing.md)       | Encerrar agora, decidir o dinheiro depois da sincronização | 2026-12-07 |
| [0023](0023-withdrawal-minimum-and-hold.md) | Saque mínimo de R$ 14 e carência de 7 dias                 | 2026-12-10 |
| [0042](0042-deleted-account-balance.md)     | Exclusão de conta com saldo                                | 2026-11-18 |
