# 0020 — Pix provider port, simulated provider and price quote

- **Status:** commitado

Plano curto (ciclo enxuto, 2026-12-07). O desenho, já revisado, está em
[0019](0019-payments-foundation.md), seção "Desenho do 0020 — porta, simulado e conta do preço".

## Escopo

- Porta `PixProvider` (com a taxa atrás dela) e `FakePixProvider`, sem chamar serviço real.
- `PIX_PROVIDER` no env; o simulado só com `NODE_ENV` explícito `development`/`test` e banco local.
- `assertDeployable` juntando todas as travas numa mensagem.
- `LoadQuote`/`loadQuoteSchema` no `shared`; `quoteLoad` na API, em centavos inteiros.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes, com os testes listados no desenho.

## Implementação

- Arquivos: `payments/` (porta, simulado, taxa, cota, módulo), `config/env.ts` e `local-hosts.ts`, `shared/load-quote.ts`.
- Checks (2026-12-07): `pnpm format`, `pnpm check` e `pnpm test:db` (408) verdes; sem migration.
- Sem desvios. A fazer: `NODE_ENV=development` e `PIX_PROVIDER=fake` no `apps/api/.env` local.
