# Deploy: do zero ao ar

Roteiro para colocar a API e o site do embarcador no ar seguindo a imagem Docker e os princípios desta
parte (parte 16). A hospedagem é escolha do dono; o exemplo completo usa o Fly.io em São Paulo (`gru`),
a recomendação do kit de decisões. Nada aqui substitui o
[checklist do dono](../product/launch-checklist.md#6-pré-requisitos-do-primeiro-deploy): provedores
reais de Pix e endereço, termos publicados, e-mail, fotos, backups e revisão jurídica continuam itens
dele.

> **Estado atual do código:** `NODE_ENV=production` ainda recusa subir com `PIX_PROVIDER=fake`,
> `GEOCODER=fake` e `CURRENT_TERMS_VERSION="draft"` (`apps/api/src/config/env.ts`), e também sem
> `TRUST_PROXY` explícito diferente de `false` (parte 23). O roteiro deixa tudo pronto para quando
> esses itens forem resolvidos (partes 11/19/32; a trava de `TRUST_PROXY` da parte 23 já vale). Até
> lá, a prova de ponta a ponta é o teste local/CI `bash .github/scripts/ci-image-smoke.sh`.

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
openssl rand -hex 32   # THROTTLE_KEY_SECRET
openssl rand -hex 32   # CPF_HASH_SECRET
openssl rand -hex 32   # senha de rastreio_app (vai no db-roles.sql e na DATABASE_URL)
# A senha do dono das migrations vem do provedor do banco (ou de outro segredo seu).
```

Use hex (não base64): `/` e `+` em base64 quebram URLs. `CPF_HASH_SECRET` **nunca** gira sem
recalcular os hashes de `banned_cpfs` (os bans existentes deixam de casar); `THROTTLE_KEY_SECRET`
pode girar, mas redefini-lo apaga os contadores de tentativas em vigor (os bloqueios ativos de
throttle somem) e muda o HMAC do id de instalação na `dedupe_key` de `shared_device`, o que pode
repetir o alerta daquele mês para o mesmo aparelho. Defina os dois **uma vez** e só os troque de
propósito. Guarde também as chaves de SMTP e do armazenamento S3-compatível fora do repositório.

## Variáveis de ambiente da API

Todas são lidas e validadas no boot por `apps/api/src/config/env.ts`; a API se recusa a subir se
alguma obrigatória faltar ou estiver inválida. Mensagens de erro nunca ecoam segredos.

| Variável                 | Produção                                                                                                                                                                                         | Segredo?            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| `NODE_ENV`               | `production` (explícito no ambiente; sem ele a API trata como dev, não exige segredos nem recusa termos `draft`).                                                                                | não                 |
| `PORT`                   | `3000` (padrão).                                                                                                                                                                                 | não                 |
| `DATABASE_URL`           | `postgres://rastreio_app:<senha>@<host>:5432/<banco>` — papel da API, nunca o dono.                                                                                                              | sim                 |
| `MIGRATION_DATABASE_URL` | Usada só pelo migrador (`node dist/db/migrate.js`): URL do dono das tabelas. Em produção fica no `release_command`.                                                                              | sim                 |
| `TRUST_PROXY`            | Obrigatório e ≠ `false` em produção (a API não sobe sem ele): IPs/CIDRs do proxy real (no Fly, a faixa confirmada no deploy real, sem CIDR inventado); nunca número, `true` ou /8 /7 mais largo. | não                 |
| `CORS_ORIGINS`           | Origens `https://` exatas do site, separadas por vírgula (sem `*`, sem barra no fim).                                                                                                            | não                 |
| `ADMIN_ALLOWED_IPS`      | IPs/CIDRs de onde o painel `/admin` pode ser acessado; obrigatório e não vazio em produção. Fora da lista: `404`.                                                                                | não (restrinja)     |
| `THROTTLE_KEY_SECRET`    | Pelo menos 32 caracteres (`openssl rand -hex 32`). HMAC dos contadores de tentativas.                                                                                                            | sim                 |
| `CPF_HASH_SECRET`        | Pelo menos 32 caracteres (`openssl rand -hex 32`). HMAC de `banned_cpfs`; não girar sem recalcular.                                                                                              | sim                 |
| `APP_URL`                | Origem `https://` do site (sem caminho nem barra no fim), usada nos links de e-mail.                                                                                                             | não                 |
| `MAIL_TRANSPORT`         | `smtp` (produção recusa `console` e `memory`).                                                                                                                                                   | não                 |
| `SMTP_HOST`              | Host do SMTP (ex.: `smtp.example.com`).                                                                                                                                                          | não                 |
| `SMTP_PORT`              | `465` direto em TLS; outra porta exige STARTTLS; padrão `465`.                                                                                                                                   | não                 |
| `SMTP_USER`              | Usuário do SMTP.                                                                                                                                                                                 | não (usuário)       |
| `SMTP_PASSWORD`          | Senha do SMTP.                                                                                                                                                                                   | sim                 |
| `MAIL_FROM`              | `Rastreio Fácil <no-reply@seudominio.com>` ou só o endereço, com domínio e SPF/DKIM/DMARC configurados.                                                                                          | não                 |
| `PIX_PROVIDER`           | Hoje só existe `fake`, recusado em produção; aguarda o provedor real da parte 11. Não use `fake` em produção.                                                                                    | não                 |
| `GEOCODER`               | Hoje só existe `fake`, recusado em produção; aguarda a busca real da parte 11.                                                                                                                   | não                 |
| `RECEIPT_STORAGE`        | `s3` (produção recusa `local`).                                                                                                                                                                  | não                 |
| `S3_ENDPOINT`            | `https://` em produção, endpoint compatível com S3, sem userinfo, query ou fragmento.                                                                                                            | não                 |
| `S3_REGION`              | Região do provedor; padrão `auto`.                                                                                                                                                               | não                 |
| `S3_BUCKET`              | Balde privado, sem `/` nem `..`, com acesso público bloqueado.                                                                                                                                   | não                 |
| `S3_ACCESS_KEY_ID`       | Chave com leitura, escrita, exclusão e `ListBucket` no balde.                                                                                                                                    | não (identificador) |
| `S3_SECRET_ACCESS_KEY`   | Segredo da chave S3.                                                                                                                                                                             | sim                 |
| `SUPPORT_EMAIL`          | Caixa monitorada (obrigatória em produção), citada no aviso de exclusão de conta.                                                                                                                | não                 |
| `RECEIPT_STORAGE_DIR`    | Só para `RECEIPT_STORAGE=local` em dev/teste; não usar em produção.                                                                                                                              | não                 |
| `UV_THREADPOOL_SIZE`     | Opcional; decisão de capacidade medida no servidor (padrão 4).                                                                                                                                   | não                 |

`CURRENT_TERMS_VERSION` não é variável de ambiente: é constante em `packages/shared/src/auth.ts` e
precisa deixar de ser `"draft"` (parte 32) antes do boot em produção.

## Banco de dados: dono, papel da API e migrations

O banco pode ser um PostgreSQL gerenciado (ex.: Fly Managed Postgres, na mesma região `gru`), desde
que permita dois usuários. O **dono** aplica migrations e é o único que cria tabelas; a **API** usa
`rastreio_app`.

1. **Crie o banco e o usuário dono** no provedor (ou use o usuário administrativo que ele entrega) e
   guarde a URL como `MIGRATION_DATABASE_URL`. O dono precisa ser dono do banco e do schema
   `public` (ou ter privilégio equivalente) para o `db-roles.sql` conseguir revogar `TEMP`/`CREATE`
   do `PUBLIC`; se o provedor não permitir criar outro usuário, registre a aceitação do dono: sem o
   papel separado as travas do banco ficam mais fracas (o risco está na spec da parte 16).
2. **Construa a imagem** na raiz do repositório:

   ```bash
   docker build -f apps/api/Dockerfile -t rastreio-api .
   ```

3. **Aplique as migrations** com a imagem, do dono. Evite a URL (que carrega a senha do dono) em
   argumento de comando: exporte-a no ambiente e passe só o nome ao container:

   ```bash
   read -rs MIGRATION_DATABASE_URL && export MIGRATION_DATABASE_URL
   docker run --rm --network host \
     -e MIGRATION_DATABASE_URL \
     rastreio-api node dist/db/migrate.js
   unset MIGRATION_DATABASE_URL
   ```

   O comando aplica todas as migrations pendentes numa transação, imprime `migrations applied` e
   sai com código `0`; em erro imprime `migrate failed: ...` com a mensagem e o código da causa
   (sem a URL) e sai com `1`. Rodar de novo é no-op. No Fly.io isso vira o `release_command` (veja
   abaixo). Nunca use `drizzle-kit` em produção e nunca edite uma migration já aplicada.
4. **Crie/atualize o papel da API** contra o mesmo banco, **como o mesmo usuário de
   `MIGRATION_DATABASE_URL`** (o dono das tabelas), porque `ALTER DEFAULT PRIVILEGES` vale para os
   objetos que esse usuário criar. Defina `APP_PASSWORD` uma vez (hex) antes de usar; passe
   `app_password` por `\set` na entrada padrão, nunca em argumento, e deixe a senha do dono vir do
   `.pgpass` (`chmod 600`) ou de `PGPASSWORD`:

   ```bash
   APP_PASSWORD="$(openssl rand -hex 32)"   # guarde no provedor; não regenere a cada execução
   read -rs PGPASSWORD && export PGPASSWORD # ou use ~/.pgpass
   { printf "\\set app_password '%s'\n" "$APP_PASSWORD"; cat apps/api/scripts/db-roles.sql; } |
     psql "postgres://owner@host:5432/db?sslmode=require"
   unset PGPASSWORD
   ```

   O script exige `app_password` definido e não vazio, recusa um `rastreio_app` com atributos
   administrativos (`SUPERUSER`, `CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS`) ou membro de
   outro papel, revoga `TEMPORARY` no banco e `CREATE` no schema `public` do `PUBLIC` (e falha se
   a revogação não valer, em vez de só avisar), e só então concede `CONNECT` no banco atual,
   `USAGE` no schema `public`, `SELECT`/`INSERT`/`UPDATE`/`DELETE` nas tabelas, `USAGE`/`SELECT`
   nas sequências, `EXECUTE` nas funções e `ALTER DEFAULT PRIVILEGES` para tabelas, sequências e
   funções futuras do dono. Ele não concede `TRUNCATE` nem posse. Rodar de novo atualiza só a senha
   e reaplica as permissões.
5. **Rode a API com `DATABASE_URL` do `rastreio_app`**, nunca com `OWNER_URL`.
6. **Log do Postgres sem dado pessoal** e **backups com restauração testada** seguem os itens do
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
     # Obrigatório em produção: substitua pela faixa/CIDR dos proxies do Fly confirmada no
     # deploy real (veja abaixo); ausente, vazio ou "false" impede a API de subir.
     TRUST_PROXY = "<faixa/CIDR dos proxies do Fly confirmada no deploy real>"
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

   **`TRUST_PROXY` no Fly não é `loopback`, e não há um CIDR fixo no repositório.** Em produção ele
   é obrigatório e diferente de `false`: sem ele a API recusa subir com uma mensagem que cita
   `TRUST_PROXY`. Ele precisa ser a faixa/CIDR dos proxies do Fly que aparece na frente da aplicação
   no deploy real — confirme essa faixa na documentação atual do Fly (ou comparando o comportamento
   no deploy real) antes de colocar o valor; número, `true` e faixas mais largas que `/8` (IPv4) ou
   `/7` (IPv6) são recusados. Para verificar sem criar endpoint de debug (proibido) e sem ler linhas
   de throttle (o IP fica só em HMAC): a partir de **duas redes diferentes** (por exemplo Wi-Fi e
   dados móveis), gere falhas de login suficientes para esgotar o limite de IP em uma e confira que
   a outra rede continua tentando (e que a primeira recebe `429` com `Retry-After`); se
   `TRUST_PROXY` estiver errado (ou ausente), todas as redes aparecem como o mesmo IP do proxy e
   caem juntas. Marque como **confirmar no deploy real** no checklist. Ajuste o restante aos seus
   valores; `PIX_PROVIDER`/`GEOCODER` só terão valor real depois das partes correspondentes; até
   lá o boot em produção é recusado de propósito.

4. Grave os segredos no provedor (eles chegam à API e ao `release_command`) com `fly secrets import`
   lendo da entrada padrão, sem digitá-los em argumento de comando:

   ```bash
   fly secrets import -a rastreio-api <<'EOF'
   DATABASE_URL=postgres://rastreio_app:...@.../...
   MIGRATION_DATABASE_URL=postgres://dono:...@.../...
   THROTTLE_KEY_SECRET=<valor gerado uma vez com openssl rand -hex 32>
   CPF_HASH_SECRET=<valor gerado uma vez com openssl rand -hex 32>
   SMTP_USER=...
   SMTP_PASSWORD=...
   S3_ACCESS_KEY_ID=...
   S3_SECRET_ACCESS_KEY=...
   EOF
   ```

   Troque os `...` e os `<...>` pelos valores reais antes de rodar. Gere `THROTTLE_KEY_SECRET` e
   `CPF_HASH_SECRET` **uma vez, separadamente**, e guarde-os no gerenciador de segredos; **não** os
   redefina a cada deploy: redefinir `THROTTLE_KEY_SECRET` apaga os contadores de tentativas em
   vigor (os throttles ativos somem) e redefinir `CPF_HASH_SECRET` invalida os hashes de
   `banned_cpfs` (os bans existentes deixam de casar). Não coloque `MIGRATION_DATABASE_URL` no
   `[env]` do `fly.toml` nem no repositório.

5. Faça o deploy: `fly deploy`. O Fly roda primeiro `node dist/db/migrate.js` com
   `MIGRATION_DATABASE_URL`; se a migration falhar, o deploy é abortado antes de trocar a versão da
   máquina. Em seguida a API sobe com `NODE_ENV=production` e `DATABASE_URL` do `rastreio_app`.

6. Crie o primeiro `superadmin` **no servidor**, com a senha entrando pela entrada padrão (nunca em
   argumento; o comando só imprime id e papel):

   ```bash
   fly ssh console -a rastreio-api
   read -rs PASS && printf '%s\n' "$PASS" | node /app/dist/admin/admin-create.js --email admin@seudominio.com --role superadmin; unset PASS
   ```

   O console já está em `/app` com as variáveis da máquina (`DATABASE_URL` é o suficiente; o papel
   tem `INSERT` em `admins`). Para criar outro admin, repita o comando.

### Site do embarcador em CDN

> **Publique a API antes do site.** O site novo manda os quatro cabeçalhos de aparelho
> (`x-installation-id`, `x-app-platform`, `x-app-version`, `x-os-version`, parte 17); a API antiga não
> os lista em `allowedHeaders` do CORS, então o navegador recusa o preflight e o site para de falar
> com a API. Faça o deploy/migração da API primeiro; só depois publique o `dist` novo.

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
Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self' https://api.seudominio.com; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
```

A CSP cobre exatamente as origens que o site usa hoje:

- `img-src ... https://tile.openstreetmap.org`: os mapas Leaflet do site
  (`tracking-map.web.tsx`, `route-preview.web.tsx`, `place-picker.web.tsx`) pedem blocos a
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
- `connect-src ... https://api.seudominio.com`: a origem de `EXPO_PUBLIC_API_URL` (o site chama a
  API em outro domínio).
- `font-src 'self'`: a fonte Archivo Narrow (`@expo-google-fonts/archivo-narrow`) é empacotada pelo
  `expo-font` e servida junto com o `dist`.
- `https://tiles.openfreemap.org` é usado só pelo mapa nativo do motorista (MapLibre), não pelo
  site; não o coloque na CSP do site.

`'unsafe-inline'` em `style-src` é necessário porque o `react-native-web` injeta `<style>`. Valide
no navegador (console sem violação de CSP) e confira `Referrer-Policy` com um pedido real.

## Verificação depois do deploy

- `GET https://api.seudominio.com/health` responde `200 {"status":"ok","database":"up"}`.
- A resposta traz `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Content-Security-Policy` e, só em produção, `Strict-Transport-Security: max-age=31536000;
  includeSubDomains`. O mesmo vale para um `401`, um `404` e um `400` de URL malformada.
- As migrations foram aplicadas uma vez (contagem em `drizzle.__drizzle_migrations` igual às
  entradas do journal) e o `release_command` não falhou.
- **`TRUST_PROXY` (confirmar no deploy real):** em produção precisa estar definido e diferente de
  `false` (a API não sobe sem ele); use a faixa/CIDR dos proxies do Fly confirmada no deploy real,
  nunca um valor inventado. Para verificar sem criar endpoint de debug (não permitido) e sem ler
  `auth_throttles` (o IP fica só em HMAC), faça falhas de login a partir de duas redes diferentes e
  compare: esgotar o limite de IP em uma rede deve dar `429` com `Retry-After` nela e deixar a outra
  rede tentar normalmente (se `TRUST_PROXY` estiver errado, as duas caem juntas).
- `/admin` fora de `ADMIN_ALLOWED_IPS` responde `404`.
- O container roda como `node` (não root), o código em `/app` é do root (o `node` só lê) e não há
  arquivo `.env` nem `.env.*` (fora `.env.example`, se existir).
- No CDN, `curl -I` mostra a CSP e o `Referrer-Policy` do site; o console do navegador não acusa
  violação de CSP.

## Voltar atrás (rollback)

- **Aplicação:** publique de novo a imagem/release anterior (no Fly, veja `fly releases` e use
  `fly deploy --image <imagem-da-release-anterior>`, ou o rollback do provedor). O migrador da
  imagem antiga **não faz nada** (as migrations dele já estão aplicadas), e o código antigo pode
  não funcionar com um schema mais novo; só volte o código se o schema atual continuar compatível —
  caso contrário, prefira corrigir para frente com uma imagem/migration nova.
- **Banco:** migrations não têm rollback automático. Se uma migration precisar ser revertida no
  banco, restaure o backup do provedor e **reaplique as exclusões de conta posteriores ao ponto
  restaurado antes de abrir a API ao público**; para mudanças de schema, prefira uma migration
  corretiva nova. O dono precisa guardar os logs da API por um prazo **pelo menos igual ao dos
  backups** em lugar pesquisável: o comando de reaplicação lê as linhas
  `[AccountDeletionService] account deleted <uuid>` desde o ponto restaurado. Ao restaurar um
  backup, siga nesta ordem:
  1. **Pare o tráfego público antes de restaurar.** No Fly, `fly scale count 0 -a rastreio-api`
     (ou o equivalente do provedor). Nenhuma requisição nova entra enquanto o banco é restaurado e
     tratado.
  2. **Restaure o backup do provedor** no banco de produção e aguarde a restauração terminar.
  3. **Prepare o banco restaurado antes do replay.** Num cluster novo, rode
     `apps/api/scripts/db-roles.sql` de novo **como o dono das tabelas** (o papel `rastreio_app` é
     do cluster e não vem no dump; atualize `DATABASE_URL` se a senha mudar) e aplique as
     migrations com a imagem atual (`node dist/db/migrate.js` / `release_command`). Isso precisa
     acontecer **antes** de qualquer replay.
  4. **Concilie o dinheiro com o provedor do Pix.** Todo saque ou pagamento que o provedor fez
     depois do ponto restaurado precisa existir no banco, com o desfecho real, **antes do replay de
     verdade**: registre/ajuste esses saques e lançamentos no banco restaurado conforme o provedor
     informa (o backup pode não tê-los, ou tê-los ainda em andamento). Sem isso o replay pode
     dar `blocked` à toa ou imprimir um `forfeited_cents` que não é o dinheiro realmente perdido.
  5. **Exporte os logs da API desde o ponto restaurado para um arquivo na máquina do operador**
     (por exemplo `logs.txt`), pelo painel/exportação do provedor de logs ou pelo comando de logs
     dele; confira que o arquivo cobre todo o período desde o backup restaurado.
  6. **Rode o replay na máquina do operador, no commit implantado.** Exporte explicitamente na
     shell a `DATABASE_URL` de produção do `rastreio_app` (usuário, senha e banco reais; nunca use
     `.env`, a URL do dono ou um arquivo do repositório) e alcance o banco pelo túnel
     `fly proxy 5432:5432 -a <db-app>` aberto em outro terminal — com o túnel, o host da URL é o
     proxy local (`localhost:5432`), mantendo usuário, senha e banco de produção. **Não use
     `fly ssh console`** para isso: o console do Fly não repassa a entrada padrão.

     ```bash
     # terminal 1: túnel para o app do banco (troque rastreio-db pelo <db-app>)
     fly proxy 5432:5432 -a rastreio-db

     # terminal 2, na raiz do repositório no commit implantado
     read -rs DATABASE_URL && export DATABASE_URL  # postgres://rastreio_app:<senha>@localhost:5432/<banco>
     pnpm --filter @rastreio/api deletions:replay --dry-run < logs.txt
     pnpm --filter @rastreio/api deletions:replay < logs.txt
     ```

     O primeiro comando imprime `database=<host>/<banco>` (confira que é o banco restaurado; o
     comando nunca imprime usuário nem senha) e `ids=<N>`. Se `ids=0`, ele sai com código 2 e uma
     mensagem clara (não passe `--allow-empty` sem ter certeza: log vazio ou do banco errado não
     pode parecer sucesso). No ensaio, confira também que `missing` **não** é o total inteiro: se
     todos os ids faltarem, o log ou o backup não são os certos. Só então rode sem `--dry-run`. O
     comando imprime uma linha por conta (`<uuid> deleted forfeited_cents=<N>`,
     `<uuid> would_delete forfeited_cents=<N>`, `<uuid> already_deleted`, `<uuid> missing`,
     `<uuid> blocked <código>` ou `<uuid> failed <Erro> [code=<sqlstate>] [constraint=<nome>]`) e
     os totais no fim; nunca imprime e-mail, nome, CPF, usuário ou senha do banco. `blocked` (carga
     ativa ou saque em andamento no backup) não escreve nada; qualquer `blocked` ou `failed` faz o
     comando sair com código 1. Rodar de novo não estraga nada.
  7. **Escale de volta e trate os `blocked`.** Só suba a API depois que o replay tiver `failed=0`
     (no Fly, `fly scale count <número normal de máquinas> -a rastreio-api`). Se houver contas
     `blocked`, o suporte resolve cada uma **no painel, na hora**: encerra a carga ou conclui o
     saque como ele de fato terminou, e o replay é rodado de novo até `blocked=0`. Nesse intervalo
     curto, até a resolução e a nova execução, essas contas `blocked` ainda conseguem fazer login
     porque continuam ativas no backup restaurado — por isso o tratamento é imediato.
- **Papel da API:** `apps/api/scripts/db-roles.sql` é idempotente; rodá-lo de novo restaura as
  permissões e gira a senha de `rastreio_app` (atualize `DATABASE_URL` e reinicie a API). Ele não
  remove privilégios extras concedidos manualmente.
- **Segredos:** girar `THROTTLE_KEY_SECRET` só zera os contadores (os bloqueios ativos de throttle
  somem); **não** gire `CPF_HASH_SECRET` sem recalcular os hashes de `banned_cpfs`.
- **Site:** o CDN mantém versões anteriores; republique a versão estável de `dist` e confira se o
  fallback para `/index.html` continua ativo. Se voltar para uma API anterior à parte 17, volte o
  site também: o site novo manda cabeçalhos de aparelho que a API antiga recusa no CORS.

## Prova local/CI

```bash
bash .github/scripts/ci-image-smoke.sh
```

O script constrói a imagem, confere tamanho e ausência de React Native/Expo, cria um banco
descartável no Postgres local/CI, aplica as migrations duas vezes com `node dist/db/migrate.js`,
cria `rastreio_app` com `db-roles.sql` (senha por `\set` na entrada padrão), confere que o container
não é root, que o código é do root e que não há `.env`/`.env.*` (fora `.env.example`), que
`NODE_ENV=production` recusa o boot exatamente pelas três travas esperadas (termos `"draft"`, Pix
falso e geocoder falso, sem mais nada), sobe a API em modo local com `rastreio_app` para conferir
`/health` e os cabeçalhos de segurança (sem HSTS fora de produção), e gera o site estático
conferindo rotas e ausência de segredos. O papel e as recusas do banco também têm teste próprio
(`db-roles.int-spec.ts`); a matriz completa de cabeçalhos e o HSTS de produção ficam em
`app-setup.int-spec.ts`. Ele é o mesmo roteiro do job `image` da CI (`.github/workflows/ci.yml`).
