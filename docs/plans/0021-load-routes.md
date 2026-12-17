# 0021 — Load routes: quote, create, read and Pix expiry

- **Status:** commitado

Plano curto (ciclo enxuto). Desenho já revisado em [0019](0019-payments-foundation.md), seção
"Desenho do 0021 — criar a carga".

## Escopo

- `GET /loads/quote`, `POST /loads` (idempotente por `requestId`, crédito + Pix, `409 quote_changed`,
  `503 pix_unavailable`), `GET /loads/:id`, `GET /loads`.
- `PixChargesService`, `ShipperCreditService`, `loads/load-payments.*`, expiração do Pix.
- Migration custom: o banco passa a recusar `paid → payment_expired` (pendência do 0019).

## Pronto quando

`pnpm check` e `pnpm test:db` verdes, com os testes do desenho.

## Implementação

- Rotas em `apps/api/src/loads/`, serviços em `payments/`, contrato em `shared/src/load.ts`, migration `0011_loads_expiry_guard`.
- `pnpm format`, `pnpm check`, `pnpm db:migrate` e `pnpm test:db` (421 testes) passaram.
- Desvios: textos pt-BR dos 3 códigos no app (typecheck exige); `cancelCharge` só quando há id do provedor (cobrança encerrada durante a emissão), pois na falha de `createCharge` não há id.
