# Design

- [`prototype-luz-de-posto.html`](prototype-luz-de-posto.html): protótipo navegável de todos os
  fluxos e estados na identidade "Luz de Posto" (embarcador, motorista e conta no celular, site do
  embarcador no desktop; cada fluxo lista o caminho principal e todos os outros estados). Abra no navegador. Dados de exemplo e mapa desenhado; no app o mapa vem do MapLibre.
- O contrato visual é o [`DESIGN.md`](../../DESIGN.md) e o contexto de produto é o
  [`PRODUCT.md`](../../PRODUCT.md). Quando o protótipo e o `DESIGN.md` divergirem, vale o `DESIGN.md`.
- A direção escolhida e o porquê ficam em `apps/mobile/.impeccable/surfaces/` (brief do Impeccable).

## Onde o protótipo não vale mais

O desenho continua aprovado. O conteúdo destas telas mudou na revisão do fluxo, em 2026-12-17:

| No protótipo                                     | O que vale                                               | Decisão                                                |
| ------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------ |
| "Cobertura baixa" (embarcador, motorista e site) | A tela não existe: se a carga chegou, o motorista recebe | [0050](../decisions/0050-pay-on-arrival.md)            |
| "Resultado em análise"                           | A tela não existe: o resultado sai na hora               | [0050](../decisions/0050-pay-on-arrival.md)            |
| "Rastreio de 70% ou mais" para receber           | Basta a carga chegar                                     | [0050](../decisions/0050-pay-on-arrival.md)            |
| Previsão de chegada, nome e km da estrada        | Só km aproximados e cobertura                            | [0052](../decisions/0052-approximate-live-numbers.md)  |
| Pix atrasado "vira crédito"                      | O suporte resolve                                        | [0041](../decisions/0041-late-or-duplicate-payment.md) |
| Saque mínimo de R$ 14                            | R$ 7                                                     | [0049](../decisions/0049-withdrawal-minimum-seven.md)  |
| Prazo de 96 h de rastreio                        | 7 dias                                                   | [0048](../decisions/0048-seven-day-tracking-limit.md)  |

Faltam no protótipo: o campo de nome no cadastro ([0051](../decisions/0051-name-at-signup.md)), o nome opcional da carga
e "Interromper a viagem" ([0053](../decisions/0053-driver-interrupts-trip.md)).
