# 0027 — Driver tracking in the app and the shipper's map

- **Status:** commitado

Plano curto (ciclo enxuto). Regras 6.1 a 6.3. API pronta no [0026](0026-tracking-api.md).
Biblioteca: `expo-location` + `expo-task-manager` (gratuitas, do próprio Expo).

## Escopo

- Motorista: tela de consentimento, "Iniciar rastreio agora", localização em segundo plano, fila
  local que guarda sem internet e envia em lotes, para quando a carga deixa de estar em rastreio.
- Sair ou excluir a conta para o rastreio e apaga a fila.
- Embarcador (web): trajeto e última posição na tela da carga, atualizados sozinhos, com mensagem
  calma quando não há sinal.

## Fica para depois

Início automático por área da coleta (6.1), modo econômico e sinal de vida parado (6.2).

## Pronto quando

`pnpm check` verde. O teste em aparelho fica com o dono (precisa de development build).

## Implementação

- `features/tracking`, telas de carga, cleaners, `entry.ts`, `app.config.ts`; novos: `leaflet`, `@types/leaflet` (os pacotes do Expo já estavam).
- `pnpm format`, `pnpm check` e `expo export -p web` passaram; sem banco. Desvio: consentimento na própria tela inicial, não em rota separada.
- Pendente: teste em aparelho; reabertura antes do 1º desbloqueio, app encerrado pelo sistema, envio parado sem movimento, `400` que trave a fila.
