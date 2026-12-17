# 0048 — Rastreio de até 7 dias

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** [spec da parte 07](../roadmap/parts/07-device-tracking.md), decisão do dono

## Contexto

O rastreio acabava 96 h depois do início. Ponto, canhoto ou encerramento posteriores não valiam. Uma viagem longa
pelo Brasil, com paradas e espera para descarregar, passa disso, e o motorista perderia o prêmio.

## Opções

1. **7 dias.** Cabe uma viagem longa com folga.
2. **96 h.** Resolve antes as cargas abandonadas, mas corta viagens reais.
3. **10 dias.** Cobre casos raros e deixa o motorista preso por mais tempo a uma carga abandonada.

## Decisão

O prazo máximo de rastreio é de 7 dias. A espera pela sincronização continua em 96 h, tanto depois do prazo
quanto depois de o embarcador encerrar ([0022](0022-offline-first-closing.md)).

## Consequências

- Sem canhoto nem encerramento, a carga só é decidida 11 dias depois do início; antes eram 8. Nesse tempo o
  motorista não pode pegar outra carga.
- O limite também está em três travas do banco (`drizzle/0026`), que precisam de uma migration nova.
- O destino dos R$ 15 nesses casos continua em aberto na [0036](0036-unproven-delivery-outcome.md).
