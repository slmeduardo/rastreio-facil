# 0028 + 0029 — Delivery receipt and load closing

- **Status:** commitado

Plano curto (ciclo enxuto); um PR para os dois itens do MVP. Regras 6.4, 7 e 8.

## Escopo

- Motorista fotografa o canhoto a até 2 km do destino, funciona offline; a hora da foto encerra a
  carga; pontos pendentes vão antes.
- Foto atrás de uma porta de armazenamento (disco local em dev; provedor real `[A CONFIRMAR]`).
- Embarcador pode "Encerrar carga" durante o rastreio.
- Fechamento: cobertura (regra 7) e um único desfecho (regra 8), decidido uma vez.
- Embarcador e motorista veem o resultado.

## Fica para depois

Carteira e saque, expiração por prazo (96 h) e expurgo (rotinas), revisão pelo suporte.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

API: `loads/{coverage,load-closing.service,receipt-storage}.ts`, rotas `receipt` e `close`, migrations `0019`/`0020`; app: `receipt-panel.tsx`, fila com a foto, "Encerrar carga" e resultado.
`pnpm format`, `pnpm check`, `pnpm db:migrate && pnpm test:db` e `expo export --platform web` verdes; câmera não testada em aparelho. Usa `expo-camera` (já instalado).
Pendente: pontos offline não entram quando o embarcador encerra antes; ver a foto, aviso perto do destino, registro de quedas do servidor, GPS falso para o suporte, limite de envios, arquivo temporário da câmera.
