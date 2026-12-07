# 0032 — Terms and privacy drafts, store build setup

- **Status:** commitado

Plano curto (ciclo enxuto). Regra 13. O que depende das contas do dono fica listado, não feito.

## Escopo

- Texto **rascunho** de termos de uso e privacidade nas telas, fiel ao que o código faz, marcado como
  não revisado por advogado (a versão continua `draft`, que a produção recusa).
- `eas.json` com perfis de development, preview e production; textos de permissão conferidos.
- `docs/PUBLICACAO.md`: passos que só o dono faz (contas, `eas init`, lojas, revisão jurídica).

## Pronto quando

`pnpm check` verde.

## Implementação

- Rascunho em `features/legal/terms-content.ts` e tela; dois testes atualizados; `docs/PUBLICACAO.md` criado.
- `eas.json` já existia com os três perfis, sem segredo nem id (não mudou); `app.config.ts` perdeu a permissão de microfone.
- `pnpm format`, `pnpm lint` e `pnpm check` verdes. Banco não tocado; nenhum comando `eas`. Sem desvios.
