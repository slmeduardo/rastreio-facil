# 0050 — Se a carga chegou, o motorista recebe

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** revisão do fluxo completo com o dono

## Contexto

O prêmio exigia 70 % de cobertura. Uma carga entregue, com a foto do canhoto, podia terminar sem prêmio porque o
celular falhou no caminho.

## Opções

1. **Pagar quando a carga chega.** Simples de explicar e justo com quem entregou.
2. **Manter os 70 %.** Garante o rastreio, mas pune quem entregou.

## Decisão

A carga é concluída com a foto do canhoto aceita (até 2 km do destino) ou com a confirmação do embarcador. O motorista
recebe R$ 7 com qualquer cobertura. A cobertura continua calculada e mostrada, só como informação.

## Consequências

- O resultado "cobertura baixa" deixa de existir: sobram quatro desfechos na regra 8.
- Os pontos do celular não mudam mais o dinheiro. Quando o embarcador encerra, o resultado sai na hora, sem a espera de
  até 96 h da [0022](0022-offline-first-closing.md), e o estado "resultado em análise" acaba. O canhoto fotografado sem
  internet continua valendo quando chega depois.
- A spec decide o que fazer com os pontos que chegam depois do fim da carga.
- A [0047](0047-moving-time-from-distance.md) continua, mas só corrige o número mostrado; não protege mais o prêmio.
- **Risco aceito:** o motorista pode desligar o rastreio no meio, entregar e receber, e o embarcador paga por uma viagem
  que não viu. A plataforma não perde dinheiro. Reabrir se muitas cargas terminarem com cobertura baixa.
- Muda banco, API, termos de uso e telas. Vale para cargas decididas depois da entrega da mudança.
