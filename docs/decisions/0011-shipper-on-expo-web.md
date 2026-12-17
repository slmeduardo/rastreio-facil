# 0011 — Embarcador no site gerado pelo Expo

- **Status:** aceita
- **Data:** 2026-12-04
- **Origem:** MVP ("Fora do MVP" e "Decisões para o usuário", 4); roadmap de 2026-12-17

## Contexto

O embarcador trabalha no navegador. A ideia inicial era um site em Next.js.

## Opções

1. **O mesmo app Expo, na web.** Um código só, menos RAM e menos deploy.
2. **Next.js.** Mais um app para manter.

## Decisão

As telas do embarcador ficam no Expo web, no celular e no desktop, só com as telas que existem na web.

## Consequências

Código específico de plataforma fica em arquivos `.web.tsx`. A autorização é sempre da API, nunca da tela.
