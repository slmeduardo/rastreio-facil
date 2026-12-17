# 0026 — Tracking API: start, location points and the shipper's view

- **Status:** commitado

Plano curto (ciclo enxuto); parte de API dos itens de rastreio do MVP (a do app vem depois).
Regras 6.1 a 6.3 e 13.

## Escopo

- Motorista inicia o rastreio da sua carga vinculada, registrando o consentimento (versão e hora).
- Envio de pontos em lotes, idempotente, aceitando pontos antigos (fila offline).
- Embarcador lê o trajeto e o "último sinal" só da própria carga e só durante o rastreio.
- Limites: tamanho do lote, faixa válida de coordenadas e de horário, nada de coordenada em log.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

- Rotas e serviço em `apps/api/src/loads` (`tracking*`, `driver-tracking.controller.ts`), `shared/src/tracking.ts`, migrations 0017 e 0018; detalhes em `docs/STACK.md`.
- `pnpm format`, `pnpm check`, `pnpm test:db` e `pnpm db:migrate` (dev) passaram.
- Pendente: pontos após o encerramento (0028/0029), início offline, expurgo de 90 dias (0031), paginação do trajeto, teto por carga, texto do consentimento.
