# 0055 — Senha de pelo menos 10 caracteres

- **Status:** aceita
- **Data:** 2026-12-18
- **Origem:** spec da [parte 03](../roadmap/parts/03-account-screens.md), com o dono

## Contexto

O protótipo aprovado diz "Pelo menos 10 caracteres". O código pedia 8.

## Opções

1. **10, como no protótipo.** Senha mais difícil de adivinhar, e a tela fica igual à aprovada.
2. **8, como era.** Mais fácil de digitar no celular.

## Decisão

Criar conta e trocar a senha exigem pelo menos 10 caracteres, sem regra de composição. O login não aplica o mínimo.

## Consequências

Quem já tem conta continua entrando com a senha que tem. Muda `PASSWORD_MIN_LENGTH` e os textos das telas.
