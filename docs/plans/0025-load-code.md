# 0025 — Load code, driver link and cancellation

- **Status:** commitado

Plano curto (ciclo enxuto). Regras 5.2, 5.3 e 5.5; crédito conforme
[0019](0019-payments-foundation.md), "Desenho do 0025 e do 0031".

## Escopo

- Código de 12 caracteres sem ambíguos, sem diferenciar maiúsculas, uso único, emitido em
  `markLoadPaid` (crédito e Pix). O embarcador vê, copia e compartilha.
- Motorista cola o código: o primeiro vence, 1 carga ativa por vez, bloqueio temporário após muitos
  códigos errados; vê coleta, entrega e o prêmio. Tela inicial do motorista mostra a carga ativa.
- Embarcador cancela antes do rastreio: R$ 15 de crédito.
- Exclusão de conta com saldo > 0 exige aceite e grava a perda.

## Fica para depois

Editar endereços (5.4), trocar de motorista (5.6), expirar código em 30 dias (rotinas).

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

API (`loads/`, migrations 0014 a 0016), `shared` e app (código e cancelar, tela do motorista, aceite na exclusão).
`pnpm format`, `pnpm check`, `pnpm db:migrate` e `pnpm test:db` verdes (Postgres já estava ligado).
Desvio: cancelar é recusado se o Pix voltou (regra 2.3). Pendente: desistência do motorista (5.6) e expiração (0031).
