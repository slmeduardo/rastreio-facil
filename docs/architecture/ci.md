# CI

GitHub Actions (`.github/workflows/ci.yml`), em cada push na `main` e em cada PR, com três jobs em
paralelo:

- **`check`**: `pnpm check` (tipos, Biome, ESLint, knip, `docs:check` e testes unitários), **sem banco** no job. Prova que os
  testes unitários não dependem do Postgres.
- **`db`** (Postgres 17, igual ao `docker-compose.yml`): migrations commitadas são append-only;
  `schema.ts` e migrations em sincronia; journal em ordem (`idx` sequencial e `when` estritamente
  crescente, mais `drizzle-kit check`); `pnpm db:migrate` duas vezes e contagem de
  `drizzle.__drizzle_migrations` igual às entradas do journal; `pnpm test:db`. O `DATABASE_URL` existe
  **só** nos dois passos `db:migrate`; o `test:db` roda sem `.env` e sem `DATABASE_URL`.
- **`image`** (Postgres 17, igual ao `docker-compose.yml`, timeout de 15 min): constrói a imagem da
  API da raiz, confere tamanho e ausência de React Native/Expo, cria um banco descartável
  `rastreio_image_smoke`, roda o migrador de produção (`node dist/db/migrate.js`) duas vezes, aplica
  `apps/api/scripts/db-roles.sql` (senha por `\set` na entrada padrão) e confere o papel
  `rastreio_app`; verifica que o container roda como `node`, que o código em `/app` é do root (não
  gravável pelo `node`) e que não há `.env`/`.env.*` (fora `.env.example`); confere que
  `NODE_ENV=production` recusa o boot exatamente pelas três travas esperadas (termos `"draft"`, Pix
  real e busca de endereço real — nada além disso), e sobe a API em modo local com `rastreio_app`
  para conferir `/health` e os cabeçalhos de segurança sem HSTS (a matriz completa de cabeçalhos e
  o HSTS de produção ficam em `app-setup.int-spec.ts`; o papel e as recusas do banco em
  `db-roles.int-spec.ts`); por fim gera o site estático (`pnpm --filter @rastreio/mobile build:web`)
  e confere `index.html`, rotas do embarcador e ausência de segredos. O roteiro fica em
  `.github/scripts/ci-image-smoke.sh` e roda igual na máquina.
- **Migrations commitadas são append-only:** a CI reprova o PR que modifica, apaga ou renomeia um `.sql`
  ou snapshot já existente na base. O migrator não compara o hash, então uma edição nunca chegaria aos
  bancos existentes. O `_journal.json` também é append-only: as entradas da base precisam continuar
  iguais (`idx`, `tag`, `when`, `breakpoints`) e só se acrescentam novas no fim. Num conflito de merge
  no journal, nunca altere o `when` de uma entrada já mergeada; regenere a sua migration sobre a base.

As checagens ficam em `.github/scripts/` e rodam iguais na máquina. Rode-as **depois de commitar**: o
`ci-migrations-in-sync.sh` reprova qualquer arquivo não commitado em `apps/api/drizzle`, inclusive uma
migration nova legítima, e o append-only compara commits. Para reproduzir (com `pnpm db:up`):

```bash
pnpm check
bash .github/scripts/ci-migrations-in-sync.sh
bash .github/scripts/ci-migrations-journal.sh
BASE_SHA=$(git merge-base HEAD origin/main) bash .github/scripts/ci-migrations-append-only.sh
pnpm db:migrate
DB_CONTAINER=$(docker compose ps -q db) bash .github/scripts/ci-migrations-applied.sh
pnpm test:db
bash .github/scripts/ci-image-smoke.sh
```

Trocar a base de um PR (por exemplo, de uma branch empilhada para a `main`) **não** dispara a CI: os
checks verdes continuam sendo os da base antiga. Depois da troca, rode a CI de novo fechando e reabrindo
o PR ou fazendo um push. "Re-run all jobs" não basta: o re-run reusa o commit e a base do evento
original.

Segurança:

- Actions presas por SHA de commit (versão no comentário), atualizadas pelo Dependabot
  (`.github/dependabot.yml`) com 7 dias de espera. Um PR do Dependabot só é mergeado com a CI verde e
  depois de ler o changelog da action.
- Checkout com `persist-credentials: false` e `permissions: contents: read`; nenhum `${{ }}` dentro de
  `run:` (valores do contexto entram por `env:`). Nunca trocar para `pull_request_target`.
- `rastreio/rastreio` é credencial só local e de CI: nunca vira `secret` nem senha de outro ambiente.
- **Os logs da CI são públicos:** fixtures e testes usam só dados sintéticos (CPF gerado, telefone e
  coordenadas fictícios), nunca dados reais.
