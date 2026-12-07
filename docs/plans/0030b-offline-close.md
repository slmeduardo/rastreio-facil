# 0030b — Offline-first closing: decide the outcome after the phone syncs

- **Status:** commitado

Plano curto. Decisão do usuário (2026-12-07): **offline first**. Corrige o bloqueio do PR #28;
regras 6.2, 6.4, 7 e 8.

## Escopo

- "Encerrar carga" encerra na hora (sem novo rastreio depois do horário do encerramento), mas deixa o
  desfecho pendente.
- O celular envia os pontos gravados até o encerramento e confirma que não há mais; só então a
  cobertura é calculada e o desfecho gravado. Sem sinal por 96 h do encerramento, decide com o que há.
- Pontos posteriores ao encerramento são descartados. Motorista e embarcador veem "resultado em
  análise". Prêmio, exclusão de conta e nova carga do motorista respeitam o estado pendente.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

- API: `loads.shipper_closed_at`/`points_synced_at` (migrations 0023 e 0024, com guardas no banco), `POST /driver/loads/:id/sync-complete`, job de 96 h a cada 5 min; app para o GPS, guarda o encerramento no SQLite, envia a fila e confirma.
- `pnpm format`, `lint`, `check`, `db:migrate` e `test:db` rodados; desvio: canhoto fotografado antes do encerramento ainda vale como fim (6.4) e decide na hora, pois segue os pontos.
- Pendente: confirmação só repete com o app aberto; fila perdida (logout, outro aparelho) espera 96 h; relógio errado do celular; textos da exclusão de conta; prazo de 96 h de rastreio sem comprovação (6.4).
