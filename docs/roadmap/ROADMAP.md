# Roadmap: o que vem

A única lista de trabalho do projeto. Cada linha é uma parte; quando começa, ganha uma spec em
[parts/](parts/template.md). Algo novo para fazer entra aqui, não em outro arquivo.

## Agora

| Parte                                                 | Entrega                                                                                                                                                                                                                                                                                                                                                                                            | Spec                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 01 Design system                                      | A identidade do [DESIGN.md](../../DESIGN.md) em código: tokens, componentes base com todos os estados, galeria `/design-system` só em dev e a regra que barra cor e espaço fora dos tokens                                                                                                                                                                                                         | em andamento na branch `feat/design-system`, sem spec |
| [04 Telas do embarcador](parts/04-shipper-screens.md) | Lista com filtros; nova carga com nome opcional, busca e mapa; km aproximados e cobertura ao vivo ([0052](../decisions/0052-approximate-live-numbers.md)); Pix com QR e copia-e-cola; detalhe com linha do tempo, mapa, código para o WhatsApp, canhoto, cancelar e encerrar. Conferir no navegador o canhoto e a troca de motorista. O `ListRow` aberto ainda não diz na web que está selecionado | em execução na branch `feat/shipper-ui`               |

## Próximo

A interface vem antes das features, para tudo nascer no padrão visual.

| Parte                       | Entrega                                                                                                                                                                                                                                                                                                                                        | Regras             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 03 Telas de conta           | Login, cadastro, esqueci a senha, nova senha, confirmar e-mail, minha conta e excluir conta no padrão novo. Nome no cadastro ([0051](../decisions/0051-name-at-signup.md))                                                                                                                                                                     | 3                  |
| 14 Fim da carga e pagamento | API e banco, antes das telas que dependem disto: pagar quando a carga chega, sem cobertura mínima e sem espera ([0050](../decisions/0050-pay-on-arrival.md)); motorista interrompe a viagem ([0053](../decisions/0053-driver-interrupts-trip.md)); saque mínimo de R$ 7 ([0049](../decisions/0049-withdrawal-minimum-seven.md)); termos de uso | 4.5, 5.7, 7, 8, 13 |
| 05 Telas do motorista       | Colar o código; carga ativa; consentimento em passos; estado do rastreio; interromper a viagem; canhoto com câmera; carteira e saque, sem o Chrome preencher e-mail e senha na chave Pix                                                                                                                                                       | 4.5, 5.3, 6        |
| 06 Ciclo da carga completo  | Corrigir endereços até 2 vezes ([rascunho 0036](../archive/plans/0036-address-edits.md)) e avisar o motorista do que mudou. A troca de motorista já existe                                                                                                                                                                                     | 5.4, 5.6           |
| 07 Rastreio em aparelho     | **Guardada: só executar quando o dono pedir.** Viagem de até 7 dias com o app minimizado, com ou sem internet: 1 ponto a cada 5 min (10 parado), envio quando houver rede, aviso "O rastreio parou", guia de bateria, início automático a 500 m e "Entregou? Envie o canhoto". [Spec aprovada](parts/07-device-tracking.md)                    | 6.1 a 6.4, 7       |

## Depois

| Parte                    | Entrega                                                                                                                                                                      | Regras      | Espera você                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------- |
| 08 Notificações          | Push e e-mail: motorista vinculado, rastreio iniciado, endereço alterado, carga encerrada, prêmio liberado                                                                   | 5, 6        | —                                                   |
| 09 Dinheiro e antifraude | Conferência diária de caixa que bloqueia saques; fundo de reserva; banimento por conta, aparelho e CPF; GPS falso; padrões suspeitos, com as cargas pagas de cobertura baixa | 4.2, 8, 11  | [0038](../decisions/0038-reserve-fund.md)           |
| 10 Privacidade           | Exportar meus dados; prazo para apagar o canhoto                                                                                                                             | 13          | o prazo                                             |
| 11 Integrações reais     | Pix, busca de endereço, e-mail e armazenamento do canhoto, atrás das portas que já existem                                                                                   | 4, 5.1, 6.4 | [0044](../decisions/0044-real-providers.md)         |
| 12 Suporte               | Painel SUPERADMIN com registro imutável de ações, e chat                                                                                                                     | 12          | [0043](../decisions/0043-support-admin-approval.md) |
| 13 Deploy e lojas        | [Pré-requisitos do deploy](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy), hospedagem, domínio, EAS e publicação                                        | 13          | contas, domínio e revisão legal                     |

## Feito

| O quê                                                                                                         | Quando                  | Onde ler                                                                |
| ------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------- |
| [02 Navegação e casca](parts/02-navigation.md)                                                                | 2026-12-18              | [CHANGELOG](../../CHANGELOG.md)                                         |
| [00 Fundação do trabalho](parts/00-foundation.md)                                                             | 2026-12-17              | [CHANGELOG](../../CHANGELOG.md)                                         |
| MVP em desenvolvimento: contas, carga e Pix, código, rastreio, canhoto, carteira, rotinas, troca de motorista | 2026-12-04 a 2026-12-16 | [CHANGELOG](../../CHANGELOG.md), [planos antigos](../archive/README.md) |

## Perguntas abertas

- **Dependências da parte 01 sem aprovação:** `react-native-reanimated`, `react-native-worklets`,
  `react-native-gesture-handler`, `expo-haptics`, um pacote de ícones e a biblioteca do MapLibre.
- **Tema escuro na web:** fora do MVP pela [0030](../decisions/0030-luz-de-posto-identity.md).
