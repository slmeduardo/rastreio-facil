# 0023 + 0024 — Address search and the shipper's load screens

- **Status:** commitado

Plano curto (ciclo enxuto); um PR para os dois itens do MVP. Busca de endereço: desenho em
[0019](0019-payments-foundation.md), "Desenho do 0023".

## Escopo

- API: porta `Geocoder` com `GEOCODER=fake` (só em dev local, como o Pix) e `GET /places/search?q=`.
- App (embarcador): lista de cargas na tela inicial; nova carga (coleta e entrega por busca); resumo
  do preço antes de pagar; tela da carga com o Pix (copia e cola, prazo, situação atualizada
  sozinha); botão "Simular pagamento" só em desenvolvimento.
- Reaproveita `useSubmit`, `ContentPage`, `FormAlert`, `accountScope`.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes; criar, pagar (simulado) e ver a carga paga funciona no web.

## Implementação

API `places/` com `GEOCODER`, `loadSchema` no shared, telas em `apps/mobile/src/features/load/`; sem migration.
`pnpm format`, `pnpm check` e `pnpm test:db` verdes; fluxo criar, pagar e ver paga conferido por curl, bundle web compila (sem clique no navegador).
Pendente: QR code, provedor real e limite de busca, `requestId` perdido ao sair da tela, Pix vencido na carência de 5 min ainda aparece.
