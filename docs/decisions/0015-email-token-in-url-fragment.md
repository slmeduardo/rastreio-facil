# 0015 — Token dos links de e-mail no fragmento da URL

- **Status:** aceita
- **Data:** 2026-12-04
- **Origem:** [plano 0005](../archive/plans/0005-auth-recovery.md) e [plano 0014](../archive/plans/0014-email-links.md)

## Contexto

O link de nova senha vale como uma credencial e não pode aparecer em log de servidor nem em `Referer`.

## Decisão

O token vai em `#token=`, é lido antes do roteador, guardado só em memória e retirado da barra.

## Consequências

Recarregar a página perde o token, mas o link continua valendo. As telas de link não podem ter scripts de terceiros.
