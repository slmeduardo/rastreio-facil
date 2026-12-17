# 0044 — Provedores reais de Pix, endereço, e-mail e fotos

- **Status:** proposta
- **Data:** 2026-12-04
- **Origem:** MVP ("Decisões para o usuário"); [launch-checklist.md](../product/launch-checklist.md)

## Contexto

O código roda com provedores simulados ([0019](0019-simulated-providers-behind-ports.md)), e a produção os recusa.

## Decisão

Ainda sem escolha. Critérios: no Pix, taxas de entrada e saque, webhook e conferência do titular; no endereço, custo, qualidade no Brasil e permissão de guardar coordenadas; no e-mail, domínio e retenção; nas fotos, armazenamento privado e prazo para apagar.

## Consequências

Trava a parte 11 e o deploy.
