# 0043 — Acesso do suporte ao painel

- **Status:** aceita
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
- Parte 28 (2026-12-29, delegada pelo dono): toda ação de dinheiro do painel é um pedido em `money_requests` que só
  executa com a aprovação de outro `superadmin` ativo. Com um único superadmin ativo no momento do pedido, o próprio
  autor executa depois de 24 h; até lá qualquer superadmin cancela. Pedido sem decisão vence em 7 dias. O banco
  confere quem aprova e escreve o efeito no dinheiro; cada transição fica em `admin_actions`
  ([admin.md](../architecture/admin.md#pedidos-de-dinheiro)).
