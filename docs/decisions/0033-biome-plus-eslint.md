# 0033 — Biome, e ESLint só onde o Biome não alcança

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** proposta "Organização do repositório", decisão 5

## Contexto

Promise sem `await` e imports entre features passavam sem aviso.

## Opções

1. **Biome com ESLint complementar.**
2. **Só ESLint e Prettier.** Reformataria centenas de arquivos.
3. **Só Biome, mais rígido.** Sem regras com tipos maduras nem regras do Expo.

## Decisão

O Biome formata e faz o lint rápido. O ESLint roda só regras com tipos, as fronteiras entre pastas e as regras do Expo. O knip acha código morto. Substitui a [0007](0007-biome-only-lint.md).

## Consequências

ESLint fica na versão 9 enquanto os plugins usados pela config do Expo não aceitarem a 10. As fronteiras moram no `eslint.config.mjs` e são explicadas em [overview.md](../architecture/overview.md#quem-pode-importar-quem).
