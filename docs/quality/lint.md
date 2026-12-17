# Lint

Quatro ferramentas, cada uma com um papel. O motivo está na
[ADR 0033](../decisions/0033-biome-plus-eslint.md).

| Problema                                                           | Quem pega               | Comando                                 |
| ------------------------------------------------------------------ | ----------------------- | --------------------------------------- |
| Formatação, ordem dos imports, erros comuns, dependências de hooks | Biome                   | `pnpm lint` (corrige com `pnpm format`) |
| Promise sem `await` ou usada como booleano                         | ESLint com tipos        | `pnpm lint`                             |
| `switch` que esquece um caso (sem `default`)                       | ESLint com tipos        | `pnpm lint`                             |
| Import que cruza uma fronteira entre pastas                        | ESLint, `boundaries`    | `pnpm lint`                             |
| Uso errado de variáveis `EXPO_PUBLIC_*`, regras do React           | ESLint, config do Expo  | `pnpm lint`                             |
| Arquivo, export ou dependência sem uso                             | knip                    | `pnpm lint:unused`                      |
| Link quebrado, spec incompleta, critério sem prova                 | `scripts/docs-check.ts` | `pnpm docs:check`                       |
| Mensagem de commit fora do padrão                                  | commitlint              | no commit                               |

## Quando a fronteira reclama

O erro diz de qual pasta para qual pasta foi o import. Na ordem:

1. Mova o código para quem deveria ser o dono dele: `components/`, `hooks/`, `api/` ou `packages/shared`.
2. Se a dependência é legítima, acrescente-a à tabela do `eslint.config.mjs` **e** a
   [overview.md](../architecture/overview.md#quem-pode-importar-quem), e explique no PR.

Uma pasta nova em `apps/*/src` também falha até entrar na tabela. Testes podem importar qualquer pasta.

## Hooks do git

O `pnpm install` instala os hooks do `lefthook.yml`. No commit rodam só o Biome nos arquivos alterados, o
`docs:check` se algum documento mudou e o `commitlint`. O ESLint, o knip e os testes ficam no `pnpm check` e
na CI, para o commit continuar rápido em 8 GB de RAM.
