# 0017 — Sessão do site no `localStorage`

- **Status:** aceita
- **Data:** 2026-12-05
- **Origem:** [plano 0003](../archive/plans/0003-accounts.md) e [plano 0009](../archive/plans/0009-account-screens.md)

## Contexto

O app nativo não usa cookies, e a API autentica pelo header.

## Opções

1. **`localStorage`.** Um mecanismo só para as duas plataformas.
2. **Cookie `HttpOnly`.** Protege contra XSS, mas traz CSRF e um segundo caminho de autenticação.

## Decisão

`localStorage` na web e `expo-secure-store` no celular.

## Consequências

O risco de XSS foi aceito com uma condição: nenhum script de terceiros no site. O primeiro que entrar reabre esta decisão.
