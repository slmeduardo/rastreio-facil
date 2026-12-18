# 0053 — O motorista pode interromper a viagem

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** revisão do fluxo completo com o dono

## Contexto

Depois que o rastreio começa, ninguém consegue dizer que a carga não vai chegar. Com o caminhão quebrado, o motorista
fica preso à carga até o prazo.

## Opções

1. **O motorista interrompe.** Ele é quem perde o prêmio, então não ganha nada abusando.
2. **Os dois interrompem.** O embarcador poderia encerrar uma entrega real e tirar o prêmio do motorista.
3. **Esperar o prazo.** O motorista fica até 11 dias sem pegar outra carga.

## Decisão

O motorista pode interromper a viagem, com confirmação. A carga termina na hora como entrega não comprovada: R$ 0 para ele
e R$ 15 para a plataforma ([0036](0036-unproven-delivery-outcome.md)).

## Consequências

O banco passa a aceitar a entrega não comprovada antes do prazo quando vem do motorista. O embarcador vê que a viagem foi
interrompida e cria outra carga, paga de novo. Reabrir se isso gerar reclamação.
