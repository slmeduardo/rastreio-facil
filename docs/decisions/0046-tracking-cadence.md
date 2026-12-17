# 0046 — Um ponto a cada 5 min em movimento e 10 min parado

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** [spec da parte 07](../roadmap/parts/07-device-tracking.md), decisão do dono

## Contexto

A viagem dura dias e não precisa de posição precisa. O app pedia 1 ponto a cada 60 s e 50 m, mas o iPhone ignora
o tempo: a 80 km/h grava um ponto a cada 2 s. Espaçar os pontos sem cuidado tira o prêmio do motorista, porque
duas posições a mais de 300 m, com mais de 30 min entre elas, contam como movimento sem sinal (regra 7).

Viagem simulada de 72 h, com paradas de 1 h e pernoites de 13 h, medida com o `coverage.ts` (mínimo: 70 %):

| Como gravar, com o iPhone calado enquanto parado               | Pontos | Cobertura |
| -------------------------------------------------------------- | ------ | --------- |
| Tudo o que chega, a cada 50 m (antes)                          | 27.001 | 100 %     |
| 1 ponto a cada 5 min e nada mais                               | 402    | 45 %      |
| 1 ponto a cada 5 min, guardando a última posição, a cada 100 m | ~410   | 100 %     |
| O mesmo, a cada 300 m ou mais                                  | ~385   | 63 %      |

## Opções

1. **O app recebe posições com mais frequência e escolhe quais gravar, guardando sempre a última.**
2. **Pedir ao sistema uma posição a cada 5 km.** Menos bateria, mas toda parada longa vira falta de cobertura.
3. **Agrupar entregas (`deferredUpdates`).** A posição da parada fica presa na memória até o caminhão andar.

## Decisão

Gravar 1 ponto a cada 5 min em movimento e 1 a cada 10 min parado. O filtro fica no app, o iPhone entrega a cada
100 m e a última posição recebida é sempre guardada.

## Consequências

A fila e o plano de dados do motorista encolhem mais de 60 vezes. O embarcador vê a posição com até 5 min de
atraso, mais o tempo sem internet. Reabrir se o gasto de bateria no aparelho for alto.
