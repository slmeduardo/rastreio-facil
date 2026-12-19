# 16 — Pronto para o deploy, em qualquer hospedagem

- **Status:** em execução
- **Branch:** `feat/deploy-ready`
- **Regras:** 11, 12 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O primeiro deploy vira seguir um roteiro, não escrever código. Deu certo quando a API sobe a partir de uma imagem
Docker em modo produção, aplica as migrations com um comando próprio, roda com um usuário de banco que não consegue
desligar as travas, responde com os cabeçalhos de segurança, e o site do embarcador sai como arquivos estáticos.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto". A hospedagem continua do dono; o roteiro traz o exemplo do Fly.io em São Paulo, que é a
recomendação do kit de decisões.

| Tema                    | Decisão                                                                                                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Imagem da API           | `apps/api/Dockerfile` em etapas, base `node:26-alpine` (a do `.nvmrc`), `pnpm deploy --prod` só com a API e o `shared` já compilado, usuário `node` (não root), `NODE_ENV=production`, porta 3000, `CMD node dist/main.js` |
| Contexto da imagem      | Construída da raiz do repositório; `.dockerignore` tira `node_modules`, `.env*` (menos `.env.example`), `.evidence`, `.git`, `apps/mobile` e o que não é da API                                                            |
| Migrations em produção  | `node dist/db/migrate.js` com o migrador do `drizzle-orm` (sem `drizzle-kit`, que é só de desenvolvimento), lendo `MIGRATION_DATABASE_URL`. A pasta `drizzle/` vai na imagem. No Fly.io é o `release_command`              |
| Dois usuários no banco  | O dono das tabelas aplica migrations. A API usa `rastreio_app`, criado por `apps/api/scripts/db-roles.sql`: lê e escreve, mas não é dono, então não altera tabela, não desliga gatilho e não tem `TRUNCATE`                |
| Permissões futuras      | `ALTER DEFAULT PRIVILEGES` do dono: tabela, sequência e função novas já nascem liberadas para `rastreio_app`                                                                                                               |
| Cabeçalhos de segurança | Em toda resposta, também nos erros do roteador: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`          |
| HSTS                    | `Strict-Transport-Security: max-age=31536000; includeSubDomains` só com `NODE_ENV=production` (em casa o HTTP continua)                                                                                                    |
| Site do embarcador      | `pnpm --filter @rastreio/mobile build:web` gera `apps/mobile/dist` estático (`expo export --platform web`), servido por qualquer CDN; o roteiro lista a CSP do site                                                        |
| Prova no CI             | Job novo `image`: constrói a imagem, sobe com um Postgres, aplica as migrations com o comando de produção, cria `rastreio_app`, sobe a API com ele e confere `/health` e os cabeçalhos                                     |
| Roteiro                 | `docs/architecture/deploy.md`: do zero ao ar, passo a passo, com as variáveis de produção, os segredos, o Fly.io como exemplo e a volta atrás                                                                              |

## Fora do escopo

| Item                                       | Onde entra                      |
| ------------------------------------------ | ------------------------------- |
| Fazer o deploy de verdade                  | Parte 13, com as contas         |
| Arquivo de configuração de uma hospedagem  | Exemplo no roteiro, sem arquivo |
| Funções `SECURITY DEFINER` para o dinheiro | Depois, se a revisão pedir      |
| Backups e restauração testada              | Parte 13 (depende do provedor)  |
| Build do app nas lojas (EAS)               | Parte 13                        |

## Arquivos

Dono: `backend` na API; `database` no script de papéis; `test-engineer` nos testes; `ci` no workflow.

```text
apps/api/Dockerfile                         criar
.dockerignore                               criar
apps/api/src/db/migrate.ts                  criar    migrador de produção
apps/api/scripts/db-roles.sql               criar    rastreio_app e permissões
apps/api/src/db/db-roles.int-spec.ts        criar    o papel lê e escreve, mas não desliga travas
apps/api/src/app-setup.ts                   alterar  cabeçalhos de segurança, também em handleFrameworkError
apps/api/src/app-setup.int-spec.ts          alterar  cabeçalhos e HSTS só em produção
apps/mobile/package.json                    alterar  build:web
.github/workflows/ci.yml                    alterar  job image
.github/scripts/ci-image-smoke.sh           criar    roteiro do job image
docs/architecture/deploy.md                 criar
docs/architecture/overview.md, ci.md, database.md alterar
docs/product/launch-checklist.md            alterar  marca o que esta parte resolve
```

## Contratos

```text
docker build -f apps/api/Dockerfile -t rastreio-api .
docker run --rm -e MIGRATION_DATABASE_URL=… rastreio-api node dist/db/migrate.js
psql "$OWNER_URL" -v app_password="…" -f apps/api/scripts/db-roles.sql
docker run -e NODE_ENV=production -e DATABASE_URL=postgres://rastreio_app:…@…/… … rastreio-api
```

## Etapas

1. **Imagem, migrador e papéis.** Fecha AC-16.1 e AC-16.2.
2. **Cabeçalhos e site estático.** Fecha AC-16.3 e AC-16.4.
3. **Job do CI, roteiro, revisão e PR.**

## Critérios de aceite

### AC-16.1 — A imagem sobe em modo produção

- **Dado** a imagem construída da raiz e um Postgres vazio
- **Quando** o migrador de produção roda e a API sobe com `NODE_ENV=production` e variáveis de produção sintéticas
- **Então** todas as migrations entram uma vez, `/health` responde `200`, o processo não roda como root e a imagem
  não tem `.env`
- **Prova:** comando `bash .github/scripts/ci-image-smoke.sh`

### AC-16.2 — O usuário da API não desliga as travas

- **Dado** o banco migrado e `rastreio_app` criado pelo script
- **Quando** a API, com esse usuário, lê e escreve, e tenta desligar um gatilho, apagar `admin_actions` com
  `TRUNCATE` ou trocar `session_replication_role`
- **Então** ler e escrever funcionam, e as três tentativas são recusadas pelo banco
- **Prova:** teste `apps/api/src/db/db-roles.int-spec.ts`

### AC-16.3 — Cabeçalhos de segurança em toda resposta

- **Dado** a API
- **Quando** responde um `200`, um `401`, um `404` e um erro do roteador (`400` de URL malformada)
- **Então** todos têm os cabeçalhos da tabela, e o HSTS aparece só com `NODE_ENV=production`
- **Prova:** teste `apps/api/src/app-setup.int-spec.ts`

### AC-16.4 — O site sai como arquivos estáticos

- **Dado** o app
- **Quando** roda `pnpm --filter @rastreio/mobile build:web` com `EXPO_PUBLIC_API_URL` https
- **Então** `apps/mobile/dist` tem `index.html` e as rotas do embarcador, sem nenhum segredo
- **Prova:** comando `bash .github/scripts/ci-image-smoke.sh`

## Riscos e em aberto

| Risco ou pergunta                                     | Padrão se ninguém responder                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Hospedagem                                            | Fly.io em São Paulo no exemplo do roteiro                                                      |
| Provedor gerenciado que não deixa criar outro usuário | Roteiro explica; sem ele, a trava do registro do painel fica fraca e precisa de aceite do dono |
| Imagem maior que o necessário                         | Aceito no começo; medir no CI                                                                  |
| CSP do site depende do CDN                            | Roteiro traz a CSP; o dono cola no CDN                                                         |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                                                                                                       | Por quê                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A imagem instala o pnpm com `npm install --global pnpm@<packageManager>`                                                                                                      | A imagem `node:26-alpine` não traz mais o Corepack; o Dockerfile lê a versão do `packageManager` do `package.json`                                                                                                                                                                                                         |
| O `pnpm install` da imagem usa `--ignore-scripts --filter @rastreio/api...`                                                                                                   | O script `prepare` do root roda `lefthook install`, que falha sem `git` no contexto; o filtro evita instalar o workspace do app no build da API                                                                                                                                                                            |
| `pnpm deploy --prod` rodou sem `--legacy` no pnpm 12.18.0                                                                                                                     | A versão atual não exige a flag para este workspace; o `/out` leva só a API com dependências de produção e a `shared` já compilada, sem `.env`                                                                                                                                                                             |
| O migrador aceita `postgres://` e `postgresql://` e devolve a URL normalizada (`url.href`)                                                                                    | Segue o mesmo cuidado do banco de testes contra diferenças de parsing do postgres.js; a checagem de URL pura fica testável em `migrate.spec.ts`, com guarda de execução direta para importar o módulo nos testes                                                                                                           |
| `db-roles.sql` fixa o papel `rastreio_app` e recebe só `app_password` via `-v`                                                                                                | O teste de integração usa o mesmo script, com senha aleatória, limpa o papel em `afterAll` (`DROP OWNED BY` + `DROP ROLE`) e tira só o meta-comando `\set` do psql; o arquivo continua válido para `psql -v app_password=…`                                                                                                |
| O teste de papéis também cria tabela, sequência e função de sondagem como dono                                                                                                | Prova que `ALTER DEFAULT PRIVILEGES` libera objetos futuros e que `TRUNCATE` continua negado; os objetos são apagados no `finally`                                                                                                                                                                                         |
| Os cabeçalhos de segurança usam `onSend` (respostas normais) e `handleFrameworkError` recebe `nodeEnv` por closure                                                            | `onSend` cobre 200/401/404/erros do filtro; os erros do roteador não passam por hook e precisam da mesma função de montagem; `createFastifyAdapter` passa a exigir `NODE_ENV` e o spec unitário foi atualizado                                                                                                             |
| O smoke da imagem afirma a recusa do boot em produção com os provedores simulados e sobe a API em modo desenvolvimento                                                        | `env.ts` ainda recusa `PIX_PROVIDER=fake`, `GEOCODER=fake` e `CURRENT_TERMS_VERSION="draft"` em produção; o script confere as mensagens exatas dos locks de produção e depois valida `/health`, cabeçalhos e o papel do banco com um boot local (`--network host`), deixando o HSTS de produção para o teste de integração |
| O smoke usa `postgres:17-alpine` com `psql` via `docker run --network host`                                                                                                   | `psql` não é garantido no runner; o script cria e derruba o banco descartável `rastreio_image_smoke`, remove o container da API e a imagem no `trap`                                                                                                                                                                       |
| O site é conferido pelo `index.html`, pelas strings das rotas no bundle e por grep de padrões de segredo                                                                      | `expo export` com `output: "single"` gera um `index.html` e chunks JS com as rotas do embarcador; os padrões procurados são `postgres://`, nomes de segredos e chaves privadas, e a senha aleatória do `rastreio_app`                                                                                                      |
| No checklist, os itens de HTTPS/HSTS, papel do banco e CSP do site foram separados entre o que a parte resolve (API, papel e build estático) e o que continua do dono/no host | Marca com honestidade só o que este PR entrega; `REVOKE` das tabelas de dinheiro e funções `SECURITY DEFINER` ficam como item aberto separado                                                                                                                                                                              |
