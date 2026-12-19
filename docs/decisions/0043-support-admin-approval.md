# 0043 — Acesso do suporte ao painel

- **Status:** proposta
- **Data:** 2026-11-18
- **Origem:** [business-rules.md](../product/business-rules.md) §15, item 10

## Contexto

O painel SUPERADMIN pode alterar quase tudo, inclusive dinheiro.

## Decisão

Segundo administrador para ações financeiras, papel de suporte restrito e acesso limitado por IP.

## Consequências

- Parte 12 (2026-12-18): papéis `superadmin` e `support` (o `support` não bloqueia), painel só de IPs em
  `ADMIN_ALLOWED_IPS`, registro imutável. Ainda não há ações de dinheiro no painel, então o segundo aprovador espera
  a primeira delas.
