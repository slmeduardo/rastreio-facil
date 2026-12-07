# 0022 — Pix webhook and simulated payment

- **Status:** commitado

Plano curto (ciclo enxuto). Desenho já revisado em [0019](0019-payments-foundation.md), seção
"Desenho do 0022 — webhook".

## Escopo

- `POST /webhooks/pix` assinado, idempotente, confirmando pelo provedor; carga vira `paid`.
- Simulação do pagamento só com `PIX_PROVIDER=fake`.
- Atrasado, duplicado e estorno registrados para o suporte, sem dado do pagador.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes, com os testes do desenho.

## Implementação

- Webhook, verificação de assinatura, simulação e migrations `0012`/`0013` em `apps/api` (`loads/`, `payments/`); STACK.md atualizado.
- `pnpm format`, `pnpm check`, `pnpm db:migrate` e `pnpm test:db` (Postgres já estava ligado).
- Desvios: `pix_payments` guarda todo Pix recebido (suporte = `disposition` ≠ `applied`); atrasado/duplicado na simulação vêm do estado da carga, sem parâmetro; sem corpo no webhook → `400`; `PIX_WEBHOOK_SECRET` fica para o provedor real.
