# 0019 — Provedores externos atrás de portas, simulados até o deploy

- **Status:** aceita
- **Data:** 2026-12-07
- **Origem:** [plano 0020](../archive/plans/0020-pix-provider.md) e [plano 0023](../archive/plans/0023-new-load-screens.md)

## Contexto

Pix, busca de endereço, e-mail e armazenamento de fotos dependem de escolhas e contas do dono.

## Decisão

Cada um fica atrás de uma interface (`PixProvider`, `PayoutProvider`, `Geocoder`, `Mailer`, `ReceiptStorage`) com uma versão simulada, escolhida por variável de ambiente sem valor padrão.

## Consequências

O fluxo inteiro roda sem dinheiro real. A produção recusa as versões simuladas. A escolha dos provedores reais está na [0044](0044-real-providers.md).
