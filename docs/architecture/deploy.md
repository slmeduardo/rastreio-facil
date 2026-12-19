# Deploy: do zero ao ar

Roteiro para colocar a API e o site do embarcador no ar seguindo a imagem Docker e os princípios desta
parte (parte 16). A hospedagem é escolha do dono; o exemplo completo usa o Fly.io em São Paulo (`gru`),
a recomendação do kit de decisões. Nada aqui substitui o
[checklist do dono](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy): provedores
reais de Pix e endereço, termos publicados, e-mail, fotos, backups e revisão jurídica continuam itens
dele.

> **Estado atual do código:** `NODE_ENV=production` ainda recusa subir com `PIX_PROVIDER=fake`,
> `GEOCODER=fake` e `CURRENT_TERMS_VERSION="draft"` (`apps/api/src/config/env.ts`). O roteiro deixa
> tudo pronto para quando esses itens forem resolvidos (partes 11/19/23 e 32). Até lá, a prova de
> ponta a ponta é o teste local/CI `bash .github/scripts/ci-image-smoke.sh`.

## Peças do deploy

1. **Imagem da API** (`apps/api/Dockerfile`): multi-etapa, base `node:26-alpine` (a mesma major do
   `.nvmrc`), roda como usuário `node`, `NODE_ENV=production`, porta `3000` e comando
   `node dist/main.js`. É construída da raiz do repositório; o `.dockerignore` deixa de fora
   `node_modules`, `.env*` (menos `.env.example`), `.git`, `.evidence`, `apps/mobile` e o que não é da
   API.
2. **Migrador de produção** (`apps/api/src/db/migrate.ts` → `dist/db/migrate.js`): usa o migrador do
   `drizzle-orm` e `MIGRATION_DATABASE_URL` do dono das tabelas. Não usa `drizzle-kit`. A pasta
   `apps/api/drizzle` vai na imagem.
3. **Dois usuários no banco**: o dono das tabelas aplica migrations; a API usa `rastreio_app`, criado
   por `apps/api/scripts/db-roles.sql`. O papel lê e escreve nas tabelas, sequências e funções, mas
   não é dono, não tem `TRUNCATE`, `CREATE`, `ALTER` nem `DISABLE TRIGGER`, então não desliga as
   travas do banco (por exemplo, os gatilhos de `admin_actions`).
4. **Cabeçalhos de segurança**: a API responde `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` e
   `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, inclusive nos erros do
   roteador (`400`/`414`). Em produção adiciona
   `Strict-Transport-Security: max-age=31536000; includeSubDomains`; fora de produção o HTTP local
   continua funcionando.
5. **Site estático**: `pnpm --filter @rastreio/mobile build:web` (`expo export --platform web`) gera
   a pasta `dist/` em `apps/mobile` (ignorada pelo git), servida por qualquer CDN. O build falha se
   `EXPO_PUBLIC_API_URL` for inválido ou não for `https://` em produção.

## Antes de começar: segredos

Gere cada segredo uma vez, guarde no gerenciador de segredos do provedor e nunca commite nem cole em
log, issue ou conversa. `.env` é só da máquina local; a imagem nunca leva `.env`.

```bash
openssl rand -base64 32   # THROTTLE_KEY_SECRET
openssl rand -base64 32   # CPF_HASH_SECRET
openssl rand -base64 32   # senha de rastreio_app (vai no db-roles.sql e na DATABASE_URL)
# A senha do dono das migrations vem do provedor do banco (ou de outro segredo seu).
```

`CPF_HASH_SECRET` **nunca** gira sem recalcular os hashes de `banned_cpfs`; `THROTTLE_KEY_SECRET`
pode girar (os contadores de tentativas recomeçam). Guarde também as chaves de SMTP e do
armazenamento S3-compatível fora do repositório.

## Variáveis de ambiente da API

Todas são lidas e validadas no boot por `apps/api/src/config/env.ts`; a API se recusa a subir se
alguma obrigatória faltar ou estiver inválida. Mensagens de erro nunca ecoam segredos.

| Variável                 | Produção                                                                                                                | Segredo?            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `NODE_ENV`               | `production` (explícito no ambiente; sem ele a API trata como dev, não exige segredos nem recusa termos `draft`).       | não                 |
| `PORT`                   | `3000` (padrão).                                                                                                        | não                 |
| `DATABASE_URL`           | `postgres://rastreio_app:<senha>@<host>:5432/<banco>` — papel da API, nunca o dono.                                     | sim                 |
| `MIGRATION_DATABASE_URL` | Usada só pelo migrador (`node dist/db/migrate.js`): URL do dono das tabelas. Em produção fica no `release_command`.     | sim                 |
| `TRUST_PROXY`            | IPs/CIDRs do proxy real ou `loopback`/`linklocal`/`uniquelocal`; nunca número, `true` nem rede mais larga que /8 ou /7. | não                 |
| `CORS_ORIGINS`           | Origens `https://` exatas do site, separadas por vírgula (sem `*`, sem barra no fim).                                   | não                 |
| `ADMIN_ALLOWED_IPS`      | IPs/CIDRs de onde o painel `/admin` pode ser acessado; obrigatório e não vazio em produção. Fora da lista: `404`.       | não (restrinja)     |
| `THROTTLE_KEY_SECRET`    | Pelo menos 32 caracteres (`openssl rand -base64 32`). HMAC dos contadores de tentativas.                                | sim                 |
| `CPF_HASH_SECRET`        | Pelo menos 32 caracteres (`openssl rand -base64 32`). HMAC de `banned_cpfs`; não girar sem recalcular.                  | sim                 |
| `APP_URL`                | Origem `https://` do site (sem caminho nem barra no fim), usada nos links de e-mail.                                    | não                 |
| `MAIL_TRANSPORT`         | `smtp` (produção recusa `console` e `memory`).                                                                          | não                 |
| `SMTP_HOST`              | Host do SMTP (ex.: `smtp.example.com`).                                                                                 | não                 |
| `SMTP_PORT`              | `465` direto em TLS; outra porta exige STARTTLS; padrão `465`.                                                          | não                 |
| `SMTP_USER`              | Usuário do SMTP.                                                                                                        | não (usuário)       |
| `SMTP_PASSWORD`          | Senha do SMTP.                                                                                                          | sim                 |
| `MAIL_FROM`              | `Rastreio Fácil <no-reply@seudominio.com>` ou só o endereço, com domínio e SPF/DKIM/DMARC configurados.                 | não                 |
| `PIX_PROVIDER`           | Hoje só existe `fake`, recusado em produção; aguarda o provedor real da parte 11. Não use `fake` em produção.           | não                 |
| `GEOCODER`               | Hoje só existe `fake`, recusado em produção; aguarda a busca real da parte 11.                                          | não                 |
| `RECEIPT_STORAGE`        | `s3` (produção recusa `local`).                                                                                         | não                 |
| `S3_ENDPOINT`            | `https://` em produção, endpoint compatível com S3, sem userinfo, query ou fragmento.                                   | não                 |
| `S3_REGION`              | Região do provedor; padrão `auto`.                                                                                      | não                 |
| `S3_BUCKET`              | Balde privado, sem `/` nem `..`, com acesso público bloqueado.                                                          | não                 |
| `S3_ACCESS_KEY_ID`       | Chave com leitura, escrita, exclusão e `ListBucket` no balde.                                                           | não (identificador) |
| `S3_SECRET_ACCESS_KEY`   | Segredo da chave S3.                                                                                                    | sim                 |
| `SUPPORT_EMAIL`          | Caixa monitorada (obrigatória em produção), citada no aviso de exclusão de conta.                                       | não                 |
| `RECEIPT_STORAGE_DIR`    | Só para `RECEIPT_STORAGE=local` em dev/teste; não usar em produção.                                                     | não                 |
| `UV_THREADPOOL_SIZE`     | Opcional; decisão de capacidade medida no servidor (padrão 4).                                                          | não                 |

`CURRENT_TERMS_VERSION` não é variável de ambiente: é constante em `packages/shared/src/auth.ts` e
precisa deixar de ser `"draft"` (parte 32) antes do boot em produção.

## Banco de dados: dono, papel da API e migrations

O banco pode ser um PostgreSQL gerenciado (ex.: Fly Managed Postgres, na mesma região `gru`), desde
que permita dois usuários. O **dono** aplica migrations e é o único que cria tabelas; a **API** usa
`rastreio_app`.

1. **Crie o banco e o usuário dono** no provedor (ou use o usuário administrativo que ele entrega) e
   guarde a URL como `MIGRATION_DATABASE_URL`. Em um provedor que não permita criar outro usuário,
   registre a aceitação do dono: sem o papel separado as travas do banco ficam mais fracas (o risco
   está na spec da parte 16).
2. **Aplique as migrations** com a imagem, do dono:

   ```bash
   docker run --rm --network host \
     -e MIGRATION_DATABASE_URL="$OWNER_URL" \
     rastreio-api node dist/db/migrate.js
   ```

   O comando aplica todas as migrations pendentes numa transação, imprime `migrations applied` e
   sai com código `0`; em erro imprime `migrate failed: ...` (sem a URL) e sai com `1`. Rodar de novo
   é no-op. No Fly.io isso vira o `release_command` (veja abaixo). Nunca use `drizzle-kit` em
   produção e nunca edite uma migration já aplicada.
3. **Crie/atualize o papel da API** com o dono, contra o mesmo banco:

   ```bash
   psql "$OWNER_URL" -v app_password="$APP_PASSWORD" -f apps/api/scripts/db-roles.sql
   ```

   O script é idempotente: cria (ou atualiza a senha de) `rastreio_app` com `LOGIN` sem privilégios
   administrativos, dá `CONNECT` no banco atual, `USAGE` no schema `public`, `SELECT`/`INSERT`/
   `UPDATE`/`DELETE` nas tabelas, `USAGE`/`SELECT` nas sequências, `EXECUTE` nas funções e
   `ALTER DEFAULT PRIVILEGES` para tabelas, sequências e funções futuras do dono. Ele nunca concede
   `TRUNCATE` nem posse. Rodar de novo ao criar tabelas novas também reaplica as permissões.
4. **Rode a API com `DATABASE_URL` do `rastreio_app`**, nunca com `OWNER_URL`.
5. **Log do Postgres sem dado pessoal** e **backups com restauração testada** seguem os itens do
   [checklist](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy); são
   responsabilidade do provedor/dono.

### Exemplo: Fly.io em São Paulo (`gru`)

O `fly.toml` é local e **não** é commitado neste repositório. Confirme a sintaxe atual dos comandos
com `fly help` se a sua versão do `flyctl` for diferente.

1. Instale e autentique o `flyctl` (`fly auth login`).
2. Crie o PostgreSQL gerenciado na mesma região:

   ```bash
   fly mpg create --name rastreio-db --region gru
   ```

   Pegue as URLs de conexão (a do dono vira `MIGRATION_DATABASE_URL`; a do banco com
   `rastreio_app` vira `DATABASE_URL`). Aplique as migrations e crie o papel com os comandos da
   seção anterior, usando `fly mpg connect rastreio-db` (ou um proxy local) para rodar o `psql`.

3. Na raiz do repositório, gere o `fly.toml` sem fazer deploy:

   ```bash
   fly launch --no-deploy --name rastreio-api --region gru
   ```

   Diga que a imagem vem de `apps/api/Dockerfile` (ou acrescente `[build] dockerfile =
   "apps/api/Dockerfile"` ao arquivo gerado). No `fly.toml` local, deixe o deploy com o migrador
   como passo de release e sem segredos em `[env]`:

   ```toml
   [build]
     dockerfile = "apps/api/Dockerfile"

   [deploy]
     release_command = "node dist/db/migrate.js"

   [env]
     NODE_ENV = "production"
     PORT = "3000"
     APP_URL = "https://app.seudominio.com"
     CORS_ORIGINS = "https://app.seudominio.com"
     ADMIN_ALLOWED_IPS = "203.0.113.10"
     TRUST_PROXY = "loopback"
     MAIL_TRANSPORT = "smtp"
     SMTP_HOST = "smtp.seudominio.com"
     SMTP_PORT = "465"
     MAIL_FROM = "Rastreio Fácil <no-reply@seudominio.com>"
     SUPPORT_EMAIL = "suporte@seudominio.com"
     RECEIPT_STORAGE = "s3"
     S3_ENDPOINT = "https://s3.example.com"
     S3_REGION = "auto"
     S3_BUCKET = "rastreio-receipts"
     PIX_PROVIDER = "fake"
     GEOCODER = "fake"

   [http_service]
     internal_port = 3000
     force_https = true

   [checks]
     [checks.health]
       type = "http"
       port = 3000
       path = "/health"
   ```

   Ajuste `TRUST_PROXY` ao proxy real do Fly (confira no deploy real qual faixa/CIDR aparece na
   frente da aplicação; `loopback`/`linklocal`/`uniquelocal` são aceitos, número e `true` não) e o
   restante aos seus valores. `PIX_PROVIDER`/`GEOCODER` só terão valor real depois das partes
   correspondentes; até lá o boot em produção é recusado de propósito.

4. Grave os segredos no provedor (eles chegam à API e ao `release_command`):

   ```bash
   fly secrets set \
     DATABASE_URL="postgres://rastreio_app:...@.../..." \
     MIGRATION_DATABASE_URL="postgres://dono:...@.../..." \
     THROTTLE_KEY_SECRET="$(openssl rand -base64 32)" \
     CPF_HASH_SECRET="$(openssl rand -base64 32)" \
     SMTP_USER="..." \
     SMTP_PASSWORD="..." \
     S3_ACCESS_KEY_ID="..." \
     S3_SECRET_ACCESS_KEY="..."
   ```

   Não coloque `MIGRATION_DATABASE_URL` no `[env]` do `fly.toml` nem no repositório.

5. Faça o deploy: `fly deploy`. O Fly roda primeiro `node dist/db/migrate.js` com
   `MIGRATION_DATABASE_URL`; se a migration falhar, o deploy é abortado antes de trocar a versão da
   máquina. Em seguida a API sobe com `NODE_ENV=production` e `DATABASE_URL` do `rastreio_app`.

6. Crie o primeiro `superadmin` **no servidor**, com a senha entrando pela entrada padrão (nunca em
   argumento; o comando só imprime id e papel):

   ```bash
   fly ssh console -a rastreio-api
   read -rs PASS && printf '%s\n' "$PASS" | node dist/admin/admin-create.js --email admin@seudominio.com --role superadmin; unset PASS
   ```

   O console já está em `/app` com as variáveis da máquina (`DATABASE_URL` é o suficiente; o papel
   tem `INSERT` em `admins`). Para criar outro admin, repita o comando.

### Site do embarcador em CDN

O site é SPA (`web.output = "single"` no `apps/mobile/app.config.ts`), então o CDN precisa reescrever
qualquer rota desconhecida para `/index.html` (por exemplo `/history`, `/loads/:id`). Gere os
arquivos com a origem pública da API:

```bash
EXPO_PUBLIC_API_URL=https://api.seudominio.com pnpm --filter @rastreio/mobile build:web
```

Publique o conteúdo de `dist` (gerado em `apps/mobile`, ignorado pelo git) no CDN escolhido
(Cloudflare Pages, Netlify, S3 + CloudFront etc.). Configure no servidor estático/edge os
cabeçalhos abaixo — troque `https://api.seudominio.com` pela origem real da API e **não** adicione
scripts de terceiros sem reabrir a decisão de CSP/cookie `HttpOnly` (checklist):

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self' https://api.seudominio.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
```

`'unsafe-inline'` em `style-src` é necessário porque o `react-native-web` injeta `<style>`. O
`connect-src` precisa listar a origem da API, pois o site chama a API em outro domínio. Valide no
navegador (console sem violação de CSP) e conferir `Referrer-Policy` com um pedido real.

## Verificação depois do deploy

- `GET https://api.seudominio.com/health` responde `200 {"status":"ok","database":"up"}`.
- A resposta traz `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Content-Security-Policy` e, só em produção, `Strict-Transport-Security: max-age=31536000;
  includeSubDomains`. O mesmo vale para um `401`, um `404` e um `400` de URL malformada.
- As migrations foram aplicadas uma vez (contagem em `drizzle.__drizzle_migrations` igual às
  entradas do journal) e o `release_command` não falhou.
- Um login errado feito pelo proxy grava `login_ip` com o IP público de quem testou, não com o IP do
  proxy (confira `THROTTLE_KEY_SECRET`/`TRUST_PROXY`).
- `/admin` fora de `ADMIN_ALLOWED_IPS` responde `404`.
- O container roda como `node` (não root) e não tem arquivo `.env`.
- No CDN, `curl -I` mostra a CSP e o `Referrer-Policy` do site.

## Voltar atrás (rollback)

- **Aplicação:** publique de novo a imagem/release anterior (no Fly, veja `fly releases` e use
  `fly deploy --image <imagem-da-release-anterior>`, ou o rollback do provedor). O `release_command`
  roda as migrations pendentes do código antigo; como migrations são append-only, não edite nem
  apague as que já rodaram.
- **Banco:** migrations não têm rollback automático. Se uma migration precisar ser revertida no
  banco, restaure o backup do provedor e **reaplique as exclusões de conta posteriores ao ponto
  restaurado** (linhas `account deleted <uuid>` do log → apague `email_tokens` e `sessions` e chame
  `AccountDeletionService.anonymize`); para mudanças de schema, prefira uma migration corretiva
  nova.
- **Papel da API:** `apps/api/scripts/db-roles.sql` é idempotente; rodá-lo de novo restaura as
  permissões e gira a senha de `rastreio_app` (atualize `DATABASE_URL` e reinicie a API). Ele não
  remove privilégios extras concedidos manualmente.
- **Segredos:** girar `THROTTLE_KEY_SECRET` só zera os contadores; **não** gire
  `CPF_HASH_SECRET` sem recalcular os hashes de `banned_cpfs`.
- **Site:** o CDN mantém versões anteriores; republique a versão estável de `dist` e confira se o
  fallback para `/index.html` continua ativo.

## Prova local/CI

```bash
bash .github/scripts/ci-image-smoke.sh
```

O script constrói a imagem, cria um banco descartável no Postgres local/CI, aplica as migrations
duas vezes com `node dist/db/migrate.js`, cria `rastreio_app` com `db-roles.sql`, confere que o
container não é root e não tem `.env`, que `NODE_ENV=production` ainda recusa os provedores
simulados (locks de `env.ts` enquanto não há provedores reais), sobe a API com `rastreio_app` para
conferir `/health` e os cabeçalhos, e gera o site estático conferindo rotas e ausência de segredos.
Ele é o mesmo roteiro do job `image` da CI (`.github/workflows/ci.yml`).
