# Roadmap: o que vem

A única lista de trabalho do projeto. Cada linha é uma parte; quando começa, ganha uma spec em
[parts/](parts/template.md). Algo novo para fazer entra aqui, não em outro arquivo.

## Agora

| Parte                          | Entrega                                                                                                                                                                                 | Regras        |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 28 Ações de dinheiro no painel | Decidir prêmio em análise, devolver Pix e crédito, usar o fundo e corrigir entrega comprovada, sempre com dois aprovadores e registro imutável. [Spec](parts/28-admin-money-actions.md) | 8, 11, 12, 15 |

## Próximo

A interface vem antes das features, para tudo nascer no padrão visual.

| Parte                   | Entrega                                                                                                                                                                                                                                                                                                                     | Regras       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 07 Rastreio em aparelho | **Guardada: só executar quando o dono pedir.** Viagem de até 7 dias com o app minimizado, com ou sem internet: 1 ponto a cada 5 min (10 parado), envio quando houver rede, aviso "O rastreio parou", guia de bateria, início automático a 500 m e "Entregou? Envie o canhoto". [Spec aprovada](parts/07-device-tracking.md) | 6.1 a 6.4, 7 |
| 29 LGPD                 | Conta banida exporta ou exclui pelos canais da LGPD; foto do canhoto sem EXIF                                                                                                                                                                                                                                               | 12, 13       |

## Depois

| Parte                | Entrega                                                                                                                                                                                                                                            | Regras      | Espera você                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------- |
| 11 Integrações reais | Pix e busca de endereço, atrás das portas que já existem (e-mail e fotos na parte 15). Devolução da Efí: o webhook da devolução feita pelo suporte não pode gravar outra linha (parte 28), e a chamada de rede não deve segurar as travas da carga | 4, 5.1, 6.4 | [0044](../decisions/0044-real-providers.md) |
| 13 Deploy e lojas    | [Pré-requisitos do deploy](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy), hospedagem, domínio, EAS e publicação                                                                                                              | 13          | contas, domínio e revisão legal             |

## Feito

| O quê                                                                                                         | Quando                  | Onde ler                                                                |
| ------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------- |
| [27 Regras de dinheiro com menos risco de processo](parts/27-money-rules.md)                                  | 2026-12-29              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [26 Jornadas completas e a conta dos R$ 15](parts/26-money-journeys.md)                                       | 2026-12-20              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [25 Pix da carga no painel](parts/25-admin-pix.md)                                                            | 2026-12-20              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [24 Regras de negócio que o código não seguia](parts/24-audit-rules-fixes.md)                                 | 2026-12-20              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [23 Viagem sem internet e canhoto que não se perde](parts/23-offline-trip.md)                                 | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [22 Correções da auditoria de acesso](parts/22-audit-access-fixes.md)                                         | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [21 Celular com relógio errado](parts/21-phone-clock.md)                                                      | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [20 Correções da auditoria de dinheiro](parts/20-audit-money-fixes.md)                                        | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [19 Página pública para excluir a conta](parts/19-web-account-deletion.md)                                    | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [18 Restaurar backup sem trazer contas excluídas](parts/18-restore-deletions.md)                              | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [17 Aparelho e versão do app](parts/17-device-info.md)                                                        | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [16 Pronto para o deploy](parts/16-deploy-ready.md)                                                           | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [15 E-mail e fotos reais](parts/15-real-mail-storage.md)                                                      | 2026-12-19              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [08 Notificações](parts/08-notifications.md)                                                                  | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [12 Painel de suporte](parts/12-support-admin.md)                                                             | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [09 Dinheiro e antifraude](parts/09-money-antifraud.md)                                                       | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [10 Privacidade](parts/10-privacy.md)                                                                         | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [06 Corrigir endereços](parts/06-address-edits.md)                                                            | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [14 Fim da carga e pagamento](parts/14-load-closing.md)                                                       | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [04 Telas do embarcador](parts/04-shipper-screens.md)                                                         | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [03 Telas de conta](parts/03-account-screens.md)                                                              | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [05 Telas do motorista](parts/05-driver-screens.md)                                                           | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [02 Navegação e casca](parts/02-navigation.md)                                                                | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| 01 Design system Luz de Posto, sem spec (PR #39)                                                              | 2026-12-17              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [00 Fundação do trabalho](parts/00-foundation.md)                                                             | 2026-12-17              | [CHANGELOG](../../CHANGELOG.md)                                         |
| MVP em desenvolvimento: contas, carga e Pix, código, rastreio, canhoto, carteira, rotinas, troca de motorista | 2026-12-04 a 2026-12-16 | [CHANGELOG](../../CHANGELOG.md), [planos antigos](../archive/README.md) |

## Perguntas abertas

- **Dependências da parte 01 sem aprovação:** `react-native-reanimated`, `react-native-worklets`,
  `react-native-gesture-handler`, `expo-haptics`, um pacote de ícones e a biblioteca do MapLibre.
- **Dependências da parte 15 sem aprovação:** `nodemailer`, `aws4fetch` e, só nos testes, `smtp-server`.
- **Tema escuro na web:** fora do MVP pela [0030](../decisions/0030-luz-de-posto-identity.md).
