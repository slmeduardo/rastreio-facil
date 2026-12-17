# Arquivo: como chegamos até aqui

Os planos por feature usados até 2026-12-16, antes do [trabalho em partes](../decisions/0024-work-in-parts.md).
**Congelados:** não são editados, e os caminhos citados neles são os da época. Para o estado atual, leia
[architecture/](../architecture/overview.md); para o que vem, o [ROADMAP](../roadmap/ROADMAP.md).

| Nome antigo, citado nos planos                | Hoje                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `REGRAS_DE_NEGOCIO.md`                        | [product/business-rules.md](../product/business-rules.md)                                           |
| `docs/STACK.md`                               | [architecture/](../architecture/overview.md) e [decisions/](../decisions/README.md)                 |
| `docs/MVP.md`                                 | [product/mvp.md](../product/mvp.md) e [product/launch-checklist.md](../product/launch-checklist.md) |
| `docs/PUBLICACAO.md`                          | [product/launch-checklist.md](../product/launch-checklist.md)                                       |
| `docs/BACKLOG.md`, `docs/specs/00-roadmap.md` | [roadmap/ROADMAP.md](../roadmap/ROADMAP.md)                                                         |
| `docs/plans/`                                 | `docs/archive/plans/`                                                                               |

## Os planos

`commitado` quer dizer que virou PR; 0033 a 0035 também viraram (#34 a #36). Os rascunhos 0036 e 0037 foram absorvidos pelas partes 06 e 07. Não
existem 0024 nem 0029: saíram junto com o 0023 e o 0028.

| Plano                                       | O que fez                                                                                            | Status       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------ |
| [0001](plans/0001-database-schema.md)       | Schema inicial do banco                                                                              | commitado    |
| [0002](plans/0002-ci.md)                    | CI (checks, migrations e `test:db` no GitHub Actions)                                                | commitado    |
| [0003](plans/0003-accounts.md)              | Contas (API): cadastro com aceite dos termos, login e sessões                                        | commitado    |
| [0004](plans/0004-auth-hardening.md)        | Contas (API): limite de tentativas e teto do hash de senha                                           | commitado    |
| [0005](plans/0005-auth-recovery.md)         | Contas (API): recuperação de senha por e-mail                                                        | commitado    |
| [0006](plans/0006-email-verification.md)    | Contas (API): verificação de e-mail                                                                  | commitado    |
| [0007](plans/0007-cors-framework-errors.md) | API: CORS (`CORS_ORIGINS`), só corpos JSON e erros do roteador do Fastify                            | commitado    |
| [0008](plans/0008-account-deletion.md)      | Contas (API): excluir conta (pseudonimizar a conta, manter registros)                                | commitado    |
| [0009](plans/0009-account-screens.md)       | Contas (app): base das telas (URL da API, cliente tipado, sessão no aparelho)                        | commitado    |
| [0010](plans/0010-login-signup-screens.md)  | Contas (app): mensagens de erro, rotas protegidas, login e sair                                      | commitado    |
| [0011](plans/0011-signup-screen.md)         | Contas (app): cadastro e navegação zerada na troca de conta                                          | commitado    |
| [0012](plans/0012-web-tab-sync.md)          | Contas (app): base da sincronização entre abas (escopo da conta, porta `TabSync`, testes no jsdom)   | commitado    |
| [0013](plans/0013-tab-sync.md)              | Contas (app): sincronização da sessão entre abas no web                                              | commitado    |
| [0014](plans/0014-email-links.md)           | Contas (app): links do e-mail, parte 1 (captura do token e sessão na troca de senha)                 | commitado    |
| [0015](plans/0015-reset-password.md)        | Contas (app): nova senha (tela do link de reset e módulo das telas de link)                          | commitado    |
| [0016](plans/0016-forgot-password.md)       | Contas (app): esqueci a senha (pedido do link, espera depois do envio, links no login e no cadastro) | commitado    |
| [0017](plans/0017-account-settings.md)      | Contas (app): confirmar e-mail e minha conta (pedido de verificação)                                 | commitado    |
| [0018](plans/0018-delete-account.md)        | Contas (app): excluir conta                                                                          | commitado    |
| [0019](plans/0019-payments-foundation.md)   | Pagamentos (API): base do dinheiro no banco                                                          | commitado    |
| [0020](plans/0020-pix-provider.md)          | Pix provider port, simulated provider and price quote                                                | commitado    |
| [0021](plans/0021-load-routes.md)           | Load routes: quote, create, read and Pix expiry                                                      | commitado    |
| [0022](plans/0022-pix-webhook.md)           | Pix webhook and simulated payment                                                                    | commitado    |
| [0023](plans/0023-new-load-screens.md)      | Address search and the shipper's load screens                                                        | commitado    |
| [0025](plans/0025-load-code.md)             | Load code, driver link and cancellation                                                              | commitado    |
| [0026](plans/0026-tracking-api.md)          | Tracking API: start, location points and the shipper's view                                          | commitado    |
| [0027](plans/0027-tracking-app.md)          | Driver tracking in the app and the shipper's map                                                     | commitado    |
| [0028](plans/0028-load-close.md)            | Delivery receipt and load closing                                                                    | commitado    |
| [0030](plans/0030-wallet.md)                | Driver wallet and withdrawal                                                                         | commitado    |
| [0030b](plans/0030b-offline-close.md)       | Offline-first closing: decide the outcome after the phone syncs                                      | commitado    |
| [0031](plans/0031-routines.md)              | Expiry and purge routines                                                                            | commitado    |
| [0032](plans/0032-terms-and-stores.md)      | Terms and privacy drafts, store build setup                                                          | commitado    |
| [0033](plans/0033-ui-ux.md)                 | Melhoria de UI/UX                                                                                    | sem status   |
| [0034](plans/0034-receipt-view.md)          | Embarcador vê o canhoto                                                                              | implementado |
| [0035](plans/0035-driver-swap.md)           | Trocar de motorista                                                                                  | implementado |
| [0036](plans/0036-address-edits.md)         | Corrigir endereços                                                                                   | rascunho     |
| [0037](plans/0037-auto-start.md)            | Início automático do rastreio                                                                        | rascunho     |

O ciclo que eles seguiam está em [plans/README.md](plans/README.md). Os números mudaram várias vezes
enquanto os planos eram divididos; o caminho está em [plan-renumbering.md](plan-renumbering.md).
