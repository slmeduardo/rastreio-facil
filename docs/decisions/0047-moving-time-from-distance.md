# 0047 — Limitar o tempo em movimento pela distância

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** [spec da parte 07](../roadmap/parts/07-device-tracking.md), decisão do dono

## Contexto

Pela regra 7, um intervalo entre dois pontos a mais de 300 m conta inteiro como movimento. Se o celular se cala
no pernoite e o primeiro ponto só chega 5 km depois da saída, a noite toda conta como falta. Na viagem simulada
de 72 h da [0046](0046-tracking-cadence.md), a cobertura cai para 45 % e o motorista perde os R$ 7 sem ter feito
nada errado.

## Opções

1. **Limitar o tempo em movimento ao que a distância explica, a 20 km/h.** 5 km explicam 15 min, e não 8 h. No
   mesmo cenário, a cobertura volta a 100 %.
2. **Manter a regra.** Mais simples, mas depende de o celular nunca se calar numa parada.

## Decisão

O tempo que conta como movimento num intervalo é o menor entre a duração e a distância em linha reta dividida por
20 km/h. A tolerância de 30 min continua. Sem posição num dos lados, vale a duração.

## Consequências

- Muda quando o motorista recebe, e só para cargas decididas depois da entrega desta mudança.
- Celular desligado durante a viagem continua punido, um pouco menos: numa simulação com 5 h de estrada por dia
  sem celular, a cobertura passa de 80 % para 87 %.
- **Viagem curta fica mais permissiva.** Com o celular calado numa carga de 5 h, 30 km dão 80 % de cobertura e
  50 km dão 60 %; hoje as duas dão 10 %. O canhoto tirado a até 2 km do destino continua obrigatório.
- Reabrir se cargas curtas sem rastreio passarem a ser pagas com frequência. A parte 09 olha padrões suspeitos.
