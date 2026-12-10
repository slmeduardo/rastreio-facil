# Stack — Rastreio Fácil

## Decisão

| Camada                           | Escolha                                                     | Por quê                                                                                                   |
| -------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| App do motorista (iOS + Android) | **React Native + Expo SDK 58 + TypeScript + Expo Router**   | Você já domina React/TS; um código para as duas lojas; Expo cobre GPS, câmera e SQLite sem código nativo. |
| Build / publicação               | **EAS Build + EAS Submit** (nuvem)                          | Esta máquina não tem Xcode nem Android SDK e só 8 GB de RAM. O build roda na nuvem.                       |
| Rastreio                         | `expo-location` + `expo-task-manager` (0027)                | Ver "Pendências". Fica atrás de uma interface `TrackingService` para poder trocar a implementação.        |
| Fila offline                     | `expo-sqlite`                                               | Grava pontos e canhoto sem internet e envia depois (seções 6.2 e 6.4).                                    |
| Canhoto                          | `expo-camera`                                               | Foto com horário e posição.                                                                               |
| API                              | **NestJS 12 (ESM) + Fastify**                               | Você já usa NestJS; o 12 é ESM nativo, sem remendos de CommonJS.                                          |
| Banco                            | **PostgreSQL 17 + Drizzle ORM + postgres.js**               | SQL explícito e leve; fácil de ler em revisão.                                                            |
| Validação                        | **Zod 4** em `packages/shared` e no env da API              | Mesmo contrato na API e no app; a API não sobe com env inválido.                                          |
| Testes                           | **Vitest 4** (shared, API) + **jest-expo** (componentes RN) | Vitest para lógica; jest-expo é o caminho suportado para componentes React Native.                        |
| Orquestração do monorepo         | **pnpm workspaces + catálogo de versões + Turborepo**       | Uma versão por dependência; o Turbo garante a ordem de build (`shared` antes da API) e faz cache.         |
| Lint / formatação                | **Biome**                                                   | Uma ferramenta só, rápida e leve em RAM.                                                                  |
| Pagamentos                       | Porta `PixProvider` (0020); simulado em dev e testes        | Provedor real `[A CONFIRMAR]`, em plano próprio antes do deploy. Ver "Pagamentos".                        |
| Site do embarcador               | Next.js (fase posterior)                                    | Você já conhece.                                                                                          |

## Como o `shared` é consumido

`packages/shared` é ESM e tem dois pontos de entrada (campo `exports`):

- **Metro (app nativo e web)** usa as condições `react-native`/`browser` e lê `src/*.ts` direto — sem
  build. O Metro do web só usa `browser`: sem ela, o `pnpm web` leria um `dist/` possivelmente velho.
- **Node (API)** usa `dist/` compilado. O Turbo roda o build antes (`dependsOn: ["^build"]`) e,
  em `pnpm dev:api`, mantém um `tsc --watch` do shared em paralelo com o Nest.

## Comandos

```bash
pnpm install
pnpm web          # app na web (http://localhost:8081) — jeito mais leve de ver a tela
pnpm dev:mobile   # app no celular via development build (requer `eas build --profile development`)
pnpm db:up        # Postgres no Docker (porta publicada só em 127.0.0.1)
pnpm db:generate  # gera a migration a partir do schema.ts (--name <descricao>)
pnpm db:migrate   # aplica as migrations pendentes
pnpm dev:api      # API em watch (http://localhost:3000/health)
pnpm check        # lint + typecheck + testes unitários
pnpm test:db      # testes de integração: só precisa de db:up; recria o banco descartável rastreio_test
```

Copie `apps/api/.env.example` para `apps/api/.env` antes de rodar a API. O `pnpm web` só fala com a
API se o `CORS_ORIGINS` do `.env` listar `http://localhost:8081` (como no `.env.example`); vazio
desliga o CORS.

O `pnpm test:db` usa `postgres://rastreio:rastreio@localhost:5432/rastreio_test` e não lê o `.env`.
`TEST_DATABASE_URL` é opcional e só pode mudar a porta ou a credencial: com outro host que não seja
local (`localhost`, `127.0.0.1` ou `[::1]`) ou outro banco que não `rastreio_test`, os testes se
recusam a rodar.

## Banco e migrations

- O schema fica em `apps/api/src/db/schema.ts`. Nomes em camelCase no TS e snake_case no Postgres.
- Invariantes de negócio ficam **no próprio banco** (checks, índices únicos parciais e triggers de
  `UPDATE` em `loads`, papel imutável em `users`, aceite imutável em `terms_acceptances`, conta
  excluída anonimizada e congelada e nada novo apontando para ela, e o dinheiro: ver "Pagamentos"),
  cobertos por `schema.int-spec.ts`. Exemplos: a divisão soma o preço e não muda depois da criação,
  uma carga
  fechada tem um desfecho que não muda, uma carga ativa por motorista, contadores limitados a 2
  edições e 1 troca que nunca diminuem, e pontos repetidos não duplicam a rota. O banco **não**
  garante as transições válidas, o incremento dos contadores e o acesso por papel: isso é da API.
  Fora das tabelas de dinheiro (que travam também `DELETE` e `TRUNCATE`), as travas não valem para
  `DELETE`; nenhuma vale para o dono das tabelas.
- Triggers e outras travas ficam em migrations custom: `pnpm db:generate --custom --name <descricao>`.
- Listas de valores usam `text({ enum })` + um check nomeado com `.inlineParams()`. Teste cada valor
  usado numa regra (check, índice parcial ou `WHEN`): um valor digitado errado desativa a regra sem erro.
- Fluxo para mudar o banco: edite `schema.ts` → `pnpm db:generate --name <descricao>` → revise o SQL em
  `apps/api/drizzle/` → `pnpm test:db` → `pnpm db:migrate` no dev → commit do schema **junto** com a
  migration.
- **Antes do commit**, o SQL gerado pode ser editado (é necessário no caso do `NOT VALID`), desde que o
  resultado final continue igual ao `schema.ts`. Teste no Postgres, porque o `db:generate` compara só
  o snapshot. **Depois do commit, nunca edite nem regenere uma migration**: crie outra. Se uma versão
  não commitada já tiver sido aplicada no dev, pare e peça orientação, sem reset automático.
- **Tabelas grandes:** o migrator aplica todas as migrations pendentes numa só transação. Use
  `SET LOCAL lock_timeout`. Para checks, use `NOT VALID` e, em **outra execução** do `db:migrate`,
  `VALIDATE`. Para índices, crie-os antes com `CONCURRENTLY`, fora do migrator; depois confira a
  definição e `indisvalid` e use `IF NOT EXISTS`, com o mesmo nome, na migration ainda não commitada.
  Sinal de que isso é necessário: mais de ~1 s numa cópia com volume real, ou o `lock_timeout` estoura.

## Autenticação

- **Sessão = token opaco, sem JWT.** 32 bytes aleatórios em base64url (43 caracteres), enviados em
  `Authorization: Bearer <token>`. O banco guarda só `sha256(token)` em hex (`sessions.token_hash`,
  com check de formato): quem lê o banco não usa as sessões. Revogar é apagar a linha (logout, troca de
  senha, exclusão). Header e não cookie: o app nativo não tem cookie e sem cookie não há CSRF.
- **Senha com Argon2id do próprio Node** (`crypto.argon2`, sem dependência), parâmetros da OWASP
  (`m = 19456 KiB, t = 2, p = 1`, sal de 16 bytes, tag de 32), senha em `normalize("NFKC")`. Guardada no
  formato PHC (`$argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>`): os parâmetros ficam no hash, então dá
  para subir o custo sem invalidar senhas antigas. A verificação recusa, sem calcular, outro algoritmo,
  outra versão ou parâmetros acima de `m = 65536, t = 10, p = 4`. Login com e-mail inexistente compara
  contra um hash fictício, para o tempo não revelar o e-mail.
- **Prazos:** a sessão vale 30 dias desde o último uso (renovada no máximo uma vez por dia) e nunca
  mais que 180 dias desde o login. Todo prazo usa **só o relógio do banco** (`now()` com
  `make_interval` das constantes de `auth/auth.constants.ts`), nunca o do Node. Testes movem o tempo
  pelo banco (`ageSession`), nunca com `vi.useFakeTimers`.
- **Toda rota declara quem pode chamá-la**, com exatamente uma marca: `@Public()`, `@AnyRole()` ou
  `@Roles("shipper" | "driver")`. A guarda global (`SessionGuard`) responde `500` para rota sem marca
  ou com duas, `401 unauthorized` sem sessão válida e `403 forbidden` com o papel errado. O
  `app.routes.int-spec.ts` chama toda rota registrada sem token: tornar uma rota pública exige editar a
  lista `PUBLIC_ROUTES` dele. Dono da carga (2.6) é regra de cada serviço.
- **Toda resposta de erro é um `ApiError`** (`packages/shared/src/errors.ts`): `{ code }`, e só dois
  códigos com campo extra: `{ code: "invalid_body", fields }` só com o caminho dos campos, nunca o
  valor, e `{ code: "active_load", loadStatus }` (`409` da exclusão de conta, plano 0008). O `SafeExceptionFilter`
  global normaliza também os erros que o Fastify cria (JSON malformado, corpo grande, rota inexistente,
  tipo de corpo não aceito). Os erros do **roteador** do Fastify não chegam ao filtro: URL malformada
  (`400`) e parâmetro longo demais (`414`) são respondidos pelo `handleFrameworkError` (`app-setup.ts`)
  com `{ code: "bad_request" }`, sem ecoar a URL; outro erro do roteador vira `500 internal_error`,
  logado só pelo `describeError`. Essas respostas não passam por nenhum hook: saem sem CORS (o
  navegador vê erro de rede) e sem headers de segurança.
- **A API só aceita corpo `application/json`** (`bodyParser: false` no Nest e sem o parser `text/plain`
  do Fastify, `app-setup.ts`): qualquer outro tipo, ou corpo sem `Content-Type`, recebe `415 bad_request` antes do guard e do
  handler. Assim um formulário de outro site não cria conta nem dispara e-mail (regra 11).
- **E-mail só em ASCII imprimível** (`emailSchema`), minúsculo e sem espaços. Restrição consciente:
  garante que `toLowerCase()` do JS e `lower()` do Postgres concordem. Se um dia for preciso aceitar
  e-mails internacionalizados, comparar só no banco (`citext` ou índice único em `lower(email)`) e
  tirar a normalização duplicada.
- **Termos:** `CURRENT_TERMS_VERSION = "draft"` até o texto ser publicado (plano 0032); a API não sobe
  com `NODE_ENV=production` e essa versão.
- **Tokens de e-mail** (`email_tokens`; `auth/email-token.service.ts`): mesmo token das sessões (32
  bytes em base64url, `auth/session-token.ts`), guardado só como `sha256` hex (check de formato). Um
  propósito por linha (`password_reset`, `email_verification`), prazo em `EMAIL_TOKEN_TTL_MINUTES`
  pelo relógio do banco (60 min e 48 h, `[A CONFIRMAR]`). **Até 3 válidos por usuário e propósito**
  (`EMAIL_TOKEN_MAX_VALID`): pedir de novo não derruba o link que a pessoa já tem. O `issue` trava a
  linha do usuário (`FOR NO KEY UPDATE`), apaga os vencidos e os que passariam do teto, e insere. O uso
  é um `DELETE … RETURNING` (numa corrida, só um pedido recebe a linha) que em seguida apaga **todos**
  os tokens do usuário e propósito; não há `used_at`, então "link já usado" e "link inválido" dão a
  mesma resposta (`400 invalid_token`). Testes movem o prazo pelo banco (`ageEmailToken`). O
  **expurgo** dos vencidos (`purgeExpired`, índice `email_tokens_expires_idx`) roda no boot e a cada
  hora (`EMAIL_TOKEN_PURGE_EVERY_MS`), no mesmo `PeriodicTask` do `auth_throttles` (regra 13: nenhuma
  linha morta guardada). **Exclusão de conta (plano 0008):** apaga os `email_tokens` do usuário
  **antes** de `sessions`; as confirmações por link (`UPDATE users` da nova senha e da verificação)
  filtram `deleted_at IS NULL` (sem linha → `400 invalid_token`), e o `issue` também (conta excluída
  → devolve `null`, sem token e sem e-mail; o pedido continua `202`). **Contrato de troca de e-mail** (não existe no
  MVP): o token de verificação não guarda o endereço, então quem implementar a troca apaga os
  `email_tokens` de `email_verification` do usuário e zera `email_verified_at` **na mesma transação**
  que muda o e-mail; senão um link mandado ao endereço antigo verificaria o novo.
- **Link com o token no fragmento:** `<APP_URL><caminho>#token=<token>` (`mail/app-link.ts`). O
  formato tem uma casa só, no `shared` (`links.ts`, texto puro, sem `URL`, porque também roda no
  React Native): `linkFragment(token)` escreve o fragmento e `readLinkFragment(hash)` o lê (o
  primeiro `token=`; vazio ou ausente → `null`; `%` inválido → o texto cru). Os caminhos
  (`RESET_PASSWORD_PATH`, `VERIFY_EMAIL_PATH`) também: `buildAppLink(appUrl, path: LinkTokenPath,
  token)` só aceita um caminho de `LINK_TOKEN_PATHS`, então nenhum link com token cai num caminho
  que o app não limpa (0014). O fragmento não vai ao servidor que serve a página, nem ao log dele,
  nem ao `Referer`. `APP_URL` é uma origem canônica (`new URL(v).origin === v`), com `https://`
  obrigatório em produção; fora dela o padrão é `http://localhost:8081` (`pnpm web`). **Contrato
  das telas com token** (`/reset-password` do 0015 e `/verify-email` do 0017; os itens 1 e 3 já
  valem desde o 0014, em `src/links/`):
  1. ler o `location.hash` uma vez, guardar o token em memória e logo em seguida
     `history.replaceState(null, "", "<caminho>")`, para a URL com o token sair da barra e do
     histórico da aba ("voltar"). O histórico **global** do navegador (e a sincronização dele) pode
     já ter gravado a URL da navegação com o fragmento antes de qualquer JS, e o `replaceState` não a
     apaga: ali a defesa é o token de uso único e com prazo curto;
  2. nenhum script de terceiros na rota (analytics, SDK de erro, chat); um SDK de erro global precisa
     de um `beforeSend` que tire o fragmento de toda URL capturada;
  3. `Referrer-Policy: no-referrer` (meta tag e header do servidor estático);
  4. o `POST` de confirmação só acontece num clique da pessoa (enviar a senha nova, "confirmar
     e-mail"), **nunca** ao carregar a página: um scanner de links que executa JS não gasta o token;
  5. depois do `200`/`204`, guardar a sessão devolvida (quando houver) e sair da rota. Exceção:
     `/verify-email` mostra a confirmação na própria página (não há sessão devolvida, e sair mandaria
     quem está sem sessão ao login sem dizer que deu certo); o token já foi esquecido;
  6. `/verify-email`: antes do botão "confirmar e-mail", mostrar "Só confirme se foi você quem criou
     uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página." (a tela não tem o
     papel nem a data do cadastro: a confirmação é pública e o token só é lido no `POST`).
- **Recuperação de senha** (`auth/password-reset.service.ts`): `POST /auth/password-reset/request`
  responde sempre `202` sem corpo, exista a conta ou não (só quem tem conta recebe o e-mail), e o envio
  não é aguardado. `POST /auth/password-reset/confirm` faz, nesta ordem: `findValid` (token inválido →
  `hit("reset_confirm_ip")` e `400 invalid_token`, ou `429`, sem calcular hash); hash fora da
  transação (`503` mantém o token e não conta); transação que
  **começa pelo `UPDATE users`** (senha nova, `email_verified_at = coalesce(…, now())`,
  `password_changed_at = now()`), que trava a linha; `consume` (sem linha → rollback, `hit` e `400`); `DELETE`
  de **todas** as sessões, **depois** do `UPDATE`; sessão nova. Depois do commit, `clear` de
  `login_email` e `login_email_ip` como melhor esforço (falha só é logada). A resposta é um
  `AuthResponse`: quem troca a senha entra na hora, mesmo com o login trancado. `sendResetLink` (sem
  limites HTTP) fica para o painel de suporte (regra 12); quem chama pelo painel grava a auditoria.
- **Verificação de e-mail** (`auth/email-verification.service.ts`, plano 0006): login, cargas e
  rastreio são livres sem ela; só o saque a exige (regras 3 e 4.5, plano 0030). `POST
  /auth/email-verification/request` é `@Roles("driver")` (só motorista saca), sem corpo, e responde
  `202` sem corpo: conta já verificada não conta tentativa nem recebe e-mail; senão
  `verify_request_email` (chave = e-mail da sessão) → `issue` → e-mail com papel, data do cadastro
  (fuso `America/Sao_Paulo`) e "se não foi você, **não confirme**". `POST
  /auth/email-verification/confirm` é `@Public()` (o link abre em qualquer navegador; o token é a
  credencial) e responde `204`: `findValid` (inválido → `hit("verify_confirm_ip")` e `400
  invalid_token`, ou `429`); transação com `UPDATE users SET email_verified_at = coalesce(…, now())`
  (trava a linha; confirmar de novo é idempotente) e `consume` (sem linha → rollback, `hit` e `400`).
  Não mexe em sessões nem em tokens de `password_reset`. A confirmação não devolve sessão: o app relê
  `/auth/me`. `sendVerificationLink(userId)` (sem limites HTTP) fica para o painel de suporte; quem
  chama pelo painel grava a auditoria (regra 12).
- **Login só cria a sessão se a senha verificada ainda é a atual:** depois do `verifyPassword`, numa
  transação curta, `SELECT … WHERE id = $u AND password_hash = $hashLido FOR SHARE` e só então a
  sessão; sem linha → `401 invalid_credentials` (conta como falha). O `FOR SHARE` conflita com o
  `UPDATE` da troca de senha: um login que verificou a senha antiga durante a troca não fica com sessão
  viva. O `refund` e os `clear` do login vêm depois dessa transação.
- **E-mail (`mail/`):** `Mailer` é uma classe abstrata (token de injeção do Nest), escolhida por
  `MAIL_TRANSPORT`, **sem valor padrão** (sem ele a API não sobe): `console` (`ConsoleMailer`, loga a
  mensagem com o destinatário mascarado e avisa no boot) só em máquina local; `memory`
  (`MemoryMailer`, grava de forma síncrona) nos testes. Produção recusa os dois no
  `assertDeployable`, até o plano do provedor real. Todo envio passa por `sendInBackground`
  (`mail/send-in-background.ts`): não é aguardado, e uma rejeição ou um `throw` síncrono vira um
  `logger.error` com o contexto (`"password reset mail failed"`, `"email verification mail failed"`,
  `"account deletion mail failed"`) e só o `describeError`, nunca um `500`.
- **Limite de tentativas (regra 11)** no Postgres (`auth_throttles`, sem Redis), em
  `auth/throttle.service.ts`. Janela fixa por (escopo, chave), aberta na primeira tentativa. Cada
  tentativa **consome a vaga antes do hash**, num `UPSERT` atômico só (`INSERT … ON CONFLICT DO
  UPDATE`): pedidos simultâneos não passam todos. Passou do limite → `429 too_many_attempts` com
  `Retry-After` em segundos, sem calcular hash; a tentativa bloqueada não estende a janela. Escopos e
  números (`THROTTLE_RULES` em `auth/auth.constants.ts`, `[A CONFIRMAR]`):

  | Escopo                 | Chave             | Limite | Janela | No login certo                          |
  | ---------------------- | ----------------- | ------ | ------ | --------------------------------------- |
  | `login_ip`             | IP (/64 no IPv6)  | 50     | 15 min | devolve a vaga (só falhas contam)       |
  | `login_email_ip`       | e-mail + IP (/64) | 10     | 15 min | zera                                    |
  | `login_email`          | e-mail            | 100    | 60 min | zera                                    |
  | `signup_ip`            | IP (/64 no IPv6)  | 30     | 60 min | — (todo cadastro conta)                 |
  | `reset_request_ip`     | IP (/64 no IPv6)  | 30     | 60 min | — (todo pedido de nova senha conta)     |
  | `reset_request_email`  | e-mail            | 3      | 60 min | — (conta exista a conta ou não)         |
  | `verify_request_email` | e-mail            | 3      | 60 min | — (todo pedido de conta não verificada) |
  | `reset_confirm_ip`     | IP (/64 no IPv6)  | 30     | 60 min | — (só token inválido conta)             |
  | `verify_confirm_ip`    | IP (/64 no IPv6)  | 30     | 60 min | — (só token inválido conta)             |
  | `delete_account_email` | e-mail da sessão  | 5      | 60 min | — (toda tentativa conta; `409` zera)    |

  Ordem no login: corpo válido (pipe) → `login_ip` → `login_email_ip` → `login_email` → hash; um `429`
  não consome os escopos seguintes e devolve os anteriores (insistir num e-mail bloqueado não tranca
  o IP). Tentativas em andamento contam no `login_ip` até o resultado: numa rajada simultânea perto do
  limite, um login certo pode levar `429` e o `Retry-After` exagerar a espera. No cadastro: `signup_ip` → termos → hash. No pedido de
  nova senha: `reset_request_ip` → `reset_request_email` (chave com o e-mail já normalizado pelo pipe).
  A ordem com devolução fica em `ThrottleService.hitAll(escopos, sujeito)`. Os escopos de pedido são
  independentes: a mesma caixa recebe até 3 e-mails de nova senha **e** 3 de verificação por hora.
  **Nas confirmações por link só token inválido conta:** o `findValid` vem primeiro e só um `null` (ou
  a perda da corrida no `consume`) chama `hit`; um token válido nunca leva `429`, então quem divide o
  IP (CGNAT) com alguém insistindo ainda troca a senha e confirma o e-mail. O token tem 256 bits: o
  limite não reduz carga (cada token inválido ainda faz o `SELECT` e o `UPSERT` do `hit`); só sinaliza
  o abuso com `429` e `Retry-After`. Um escopo por rota, para reabrir um link de verificação
  usado não gastar a vaga da nova senha. Token fora do formato é `400 invalid_body` no pipe e não conta. A chave é
  `HMAC-SHA256(THROTTLE_KEY_SECRET, escopo + "\0" + valor)` em hex (`auth/throttle-key.ts`): o banco
  não guarda e-mail nem IP, e sem o segredo nada se reverte (um `sha256` puro do IPv4 se reverte em
  segundos). IPv6 conta pelo /64; `::ffff:a.b.c.d` vira o IPv4; o que não é IP cai num balde fixo
  `invalid` (logado sem o valor). Girar o segredo é trocar o valor: os contadores recomeçam. Sem
  `THROTTLE_KEY_SECRET` fora de produção, a API usa um segredo aleatório por processo e avisa uma vez
  no log; em produção ele é obrigatório. `refund` devolve uma vaga (sucesso no `login_ip`, `503` e escopos anteriores a um `429`);
  `clear` apaga a linha. O **expurgo** das linhas vencidas roda no boot (`onModuleInit`) e a cada 10
  min, com `PeriodicTask` (`common/periodic-task.ts`: `setInterval(...).unref()`, pula um ciclo se o
  anterior ainda roda, loga falha só com `describeError`, parado e aguardado no
  `beforeApplicationShutdown`): o relógio do Node só **agenda**; todo prazo continua no relógio do
  banco.
- **Exclusão de conta** (`auth/account-deletion.service.ts`, plano 0008; regras 3 e 13). `POST
  /auth/account/delete` (`@AnyRole()`; `POST` e não `DELETE`, porque a senha vai num corpo JSON)
  com `{ password }` (regras do login). Respostas: `204` sem corpo; `401 unauthorized` (sem sessão,
  ou conta já excluída por outro pedido); `403 invalid_credentials` (senha errada ou trocada durante
  o pedido; `403` e não `401`, para o app não deslogar quem errou a senha); `409 active_load` com
  `loadStatus`; `429` com `Retry-After`; `503` sem gastar tentativa. Ordem: `delete_account_email`
  → hash lido fora da transação → `verifyPassword` → transação que **começa por `users`** (`SELECT …
  FOR UPDATE` com `deleted_at IS NULL` e o mesmo hash; o e-mail usado depois é o lido aqui) →
  `findBlocker` → `DELETE email_tokens` → `DELETE sessions` (todas) → `anonymize`. Depois do commit,
  melhor esforço: log `account deleted <uuid>` (só o id), `clear` dos escopos com e-mail e aviso por
  e-mail (só a **data**, sem link, com `SUPPORT_EMAIL`). `anonymize` e `findBlocker` são públicos
  (painel do suporte, planos de dinheiro, restauração de backup).
  - **No banco:** a linha de `users` fica, **pseudonimizada** (não anonimizada: cargas e aceites
    continuam ligados ao `id`): `email = 'deleted-<id>@invalid'` (TLD reservado; libera o e-mail
    para um cadastro novo), `password_hash = '!'` (nunca confere), datas de verificação e de troca de
    senha nulas e `deleted_at`. O check `users_deleted_anonymized` exige isso; o trigger
    `users_deleted_final` recusa qualquer `UPDATE` em linha excluída (`DELETE` continua permitido,
    rotina do 0031); a função `assert_user_active('<coluna>')` (`BEFORE INSERT` em `sessions` e
    `email_tokens`) recusa vínculo novo com conta excluída. Ela lê a linha com `FOR SHARE`: conflita
    com o `FOR UPDATE` da exclusão, espera o commit e relê a versão nova (uma leitura simples veria a
    versão antiga, e a FK, que não conflita com o `UPDATE`, deixaria a sessão nascer).
  - **Fluxos existentes ignoram conta excluída:** login (cai no hash fictício), `SessionService.find`,
    pedido de nova senha, `sendResetLink`, `sendVerificationLink` e o `issue` (sem `throw`), e os
    `UPDATE` das confirmações por link.
  - **Carga ativa bloqueia** (`ACTIVE_LOAD_STATUSES_BY_ROLE`): embarcador com carga
    `awaiting_payment`, `paid`, `linked` ou `tracking`; motorista com `linked` ou `tracking`. `closed`
    e `payment_expired` não bloqueiam, e a carga fica como está. A tela do 0018 mostra, por papel e
    `loadStatus`, a ação no próprio app e o prazo máximo (tabela da decisão 7 do plano 0008).
  - **Contrato da tela (0018):** rota `/delete-account` no `(app)`, aberta pelo link "Excluir conta"
    (vermelho, o último da Minha conta). Antes do campo de senha, dizer o que é apagado (e-mail,
    senha, acesso em todos os aparelhos), o que fica (cargas e registros financeiros, ligados a um
    identificador interno e não ao e-mail, pelo prazo da lei), que não dá para desfazer, que o
    e-mail fica livre e que chega um e-mail de aviso (`DELETION_NOTICE_LINES`). `403` → "Senha
    incorreta."; `409` → `activeLoadMessage(role, loadStatus)`
    (`features/account/active-load-message.ts`: por papel e status, a ação que destrava e o prazo);
    `429` → "tente de novo em N minutos"; `401` → o texto neutro (o store decide a sessão); rede ou
    resposta inesperada (timeout de 15 s, `502` de proxy) → "Não foi possível confirmar a
    exclusão…" e `requestRefresh()` (a exclusão pode ter acontecido: o `401` do `/auth/me` encerra
    a sessão). `204` → `endDeletedAccount(scope)` do store, sem chamar `/auth/logout`: lê a sessão
    guardada **antes** de limpar; se a conta atual é a excluída e a sessão guardada é de outro
    `user.id` (outra aba entrou em B e esta ainda não releu), não limpa nada e a releitura adota B;
    senão limpa o escopo `account` (`clearAccountData()`: sessão, dono dos dados e, a partir do
    0026/0028, a fila de pontos e as fotos do canhoto, com a coleta parada antes; nova tentativa do
    cleaner `session`, como no logout) **antes** do `signedOut` com o aviso `account_deleted` ("Sua
    conta foi excluída.", tom `info`). Um `session_expired` do mesmo token (um `401` concorrente
    chegou antes) é promovido a `account_deleted` e o escopo `account` é limpo; depois de um
    `logout` ou com outra conta, nada. As outras abas na mesma conta saem pela chave vazia
    (releitura, passo 3), sem aviso.
  - **Contrato de dinheiro (0019 a 0022, 0025, 0030):** Pix atrasado ou duplicado de conta excluída é
    **devolvido** pelo Pix e registrado como lançamento próprio, nunca vira crédito; a cobrança vence
    com os 30 min da carga. Crédito do embarcador > 0 não bloqueia, mas exige
    `acknowledgeBalanceLoss: true` no corpo (senão `409 balance_not_acknowledged`) e vira perda
    registrada. Saque em andamento bloqueia (`409 withdrawal_pending`); saldo da carteira > 0 exige o
    mesmo `acknowledgeBalanceLoss`. CPF e banimento precisam sobreviver à exclusão (regra 11): quem
    criar a coluna declara o que guarda (por exemplo, HMAC do CPF) e a linha no inventário.
  - **Contrato de escrita em nome de um usuário:** toda tabela nova com FK para `users` que cria
    vínculo ativo ganha um trigger `assert_user_active('<coluna>')` na migration do plano que a escreve
    pela primeira vez (`loads.shipper_id` e `shipper_credit_entries.shipper_id`, feitos no
    0019; `loads.driver_id` e `load_codes.used_by` no 0025;
    saque e carteira no 0030). O serviço responde certo antes: a transação começa por `SELECT id FROM
    users WHERE id = $u AND deleted_at IS NULL FOR SHARE` (sem linha → `401`); o trigger é a rede de
    segurança.
  - **Inventário** (o que acontece com cada dado pessoal; base legal pela LGPD, art. 7 e 16; prazos
    `[A CONFIRMAR]` na consulta jurídica e contábil):

    | Dado                                                                              | Na exclusão                                                                                                                                                                                                                                                                                                                                                                                                                            | Base legal                                      | Prazo                                                                                                                   | Dono                      |
    | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- |
    | `users.email`                                                                     | `deleted-<id>@invalid`                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | apagado na hora                                                                                                         | 0008                      |
    | `users.password_hash`                                                             | `'!'` (nunca confere)                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                               | apagado na hora                                                                                                         | 0008                      |
    | `users.email_verified_at`, `password_changed_at`                                  | `NULL`                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | apagado na hora                                                                                                         | 0008                      |
    | `users.id`, `role`, `created_at`, `updated_at`, `deleted_at`                      | mantidos (pseudônimo)                                                                                                                                                                                                                                                                                                                                                                                                                  | art. 16 I e art. 7 VI                           | até não haver FK apontando (0031)                                                                                       | 0008 / 0031               |
    | `sessions`, `email_tokens`                                                        | apagados (`email_tokens` antes)                                                                                                                                                                                                                                                                                                                                                                                                        | —                                               | apagados na hora                                                                                                        | 0008                      |
    | `terms_acceptances`                                                               | mantidos                                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 VI (prova do aceite)                     | 5 anos depois da exclusão `[A CONFIRMAR]`                                                                               | 0003 / 0031               |
    | `auth_throttles` com e-mail na chave (7 escopos)                                  | `clear` depois do commit                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 IX                                       | apagado na hora (exceção: pedido de verificação em voo, até a janela)                                                   | 0008                      |
    | `auth_throttles` por IP e `login_email_ip` de outros IPs                          | sem e-mail em claro (HMAC)                                                                                                                                                                                                                                                                                                                                                                                                             | art. 7 IX                                       | janela + 10 min (expurgo)                                                                                               | 0004                      |
    | `loads` (endereços, consentimento), `load_codes`                                  | mantidos apontando para o pseudônimo                                                                                                                                                                                                                                                                                                                                                                                                   | art. 16 I (serviço pago, nota fiscal)           | 5 anos depois do fim da carga `[A CONFIRMAR]`; depois, endereços apagados e coordenadas com 2 casas, ou a carga apagada | 0021 / 0031               |
    | `tracking_points`                                                                 | mantidos                                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 VI (contestação da cobertura)            | 90 dias (6.3)                                                                                                           | 0027 / 0031               |
    | `delivery_receipts` e a foto do canhoto                                           | mantidos apontando para o pseudônimo                                                                                                                                                                                                                                                                                                                                                                                                   | art. 7 VI (prova da entrega)                    | `[A CONFIRMAR]`; expurgo ainda não existe                                                                               | 0031                      |
    | `pix_charges` (valores, prazos, ids do provedor)                                  | mantidos (registro financeiro, sem dado pessoal)                                                                                                                                                                                                                                                                                                                                                                                       | art. 16 I (nota fiscal, contestação)            | 5 anos depois do pagamento ou do vencimento `[A CONFIRMAR]` (`financial_retention()`, travas)                           | 0019 / 0031               |
    | `pix_payments`, `pix_charge_reversals` (ids da transação, valores)                | mantidos (registro financeiro, sem dado do pagador)                                                                                                                                                                                                                                                                                                                                                                                    | art. 16 I                                       | 5 anos `[A CONFIRMAR]` (travas)                                                                                         | 0022 / 0031               |
    | `shipper_credit_entries`, `shipper_credit_balances`                               | mantidos apontando para o pseudônimo; saldo > 0 exige o aceite do 0025 e vira o lançamento `account_deleted_forfeit`                                                                                                                                                                                                                                                                                                                   | art. 16 I                                       | 5 anos depois do último lançamento, livro inteiro e saldo zero `[A CONFIRMAR]`                                          | 0019 / 0025 / 0031        |
    | `driver_payout_profiles` (CPF, chave Pix), `withdrawals`, `driver_wallet_entries` | saque em andamento bloqueia; saldo > 0 exige o aceite e vira `account_deleted_forfeit`; CPF e chave apagados, mas depois de um saque pago o CPF fica (sem a chave); saques e livro mantidos                                                                                                                                                                                                                                            | art. 7 II (registro financeiro) `[A CONFIRMAR]` | 5 anos `[A CONFIRMAR]`; expurgo ainda não existe                                                                        | 0030                      |
    | Provedor de e-mail                                                                | nada a apagar hoje; o plano do provedor decide apagar o contato e avisar (art. 18 §6)                                                                                                                                                                                                                                                                                                                                                  | art. 7 V                                        | retenção do provedor                                                                                                    | plano do provedor         |
    | PSP (provedor do Pix), envio                                                      | **nada da conta é enviado**: a cobrança leva só `txid`, valor, prazo e a descrição fixa "Rastreio Fácil - carga"                                                                                                                                                                                                                                                                                                                       | art. 16 I (do lado do PSP)                      | retenção do PSP                                                                                                         | 0019 / plano do provedor  |
    | PSP, envio do saque (simulado hoje)                                               | chave Pix e CPF do motorista, para pagar e conferir o titular                                                                                                                                                                                                                                                                                                                                                                          | art. 7 V                                        | com o provedor `[A CONFIRMAR]`                                                                                          | 0030                      |
    | PSP → API (webhook e consulta), recebimento                                       | nome/CPF do pagador **recebidos e descartados na porta** (o tipo normalizado não tem campo de pagador, 0022), nunca gravados nem logados                                                                                                                                                                                                                                                                                               | —                                               | não gravado                                                                                                             | 0022                      |
    | Aparelho (sessão, dono dos dados, filas offline)                                  | no `204`, escopo `account` (sessão, dono, filas), antes do `signedOut`; quando o aparelho não recebe o `204` (resposta perdida, sessão já encerrada por `logout`, outro aparelho da conta), sai por `401` com escopo `credential` e o dono (e, a partir do 0026/0028, a fila e as fotos) fica até o próximo `signIn` de outro `user.id`; o 0026 e o 0028 decidem o destino da fila e das fotos de uma conta excluída em outro aparelho | —                                               | apagado na hora                                                                                                         | 0009 / 0018 / 0026 / 0028 |
    | Logs da API                                                                       | nada de e-mail nem senha; fica `account deleted <uuid>`                                                                                                                                                                                                                                                                                                                                                                                | art. 7 II e VI                                  | retenção dos logs ≥ retenção dos backups                                                                                | 0008 / deploy             |
    | Backups                                                                           | ficam até o prazo do backup; restaurar reaplica a exclusão                                                                                                                                                                                                                                                                                                                                                                             | art. 7 IX                                       | prazo do backup (deploy)                                                                                                | deploy                    |

    **Regra:** todo plano que cria coluna com dado pessoal, FK para `users` ou envio de dado para
    terceiro acrescenta sua linha a esta tabela **e** ao `ACCOUNT_DELETION_INVENTORY`
    (`auth/account-deletion.inventory.ts`). O `schema.int-spec.ts` compara o mapa com o banco
    (colunas de `users`, FKs para `users` e triggers `assert_user_active` das FKs com `guard: true`):
    item novo falha até ser declarado. **No aparelho**, todo plano que guarda dado da conta acrescenta
    um cleaner a `LOCAL_DATA_CLEANERS` (`apps/mobile/src/features/auth/local-data.ts`), com escopo (e
    `stop` se coleta em segundo plano), e a linha no teste de guarda (`local-data-coverage.test.ts`);
    ver "App". **Restauração de backup:** o roteiro lê as linhas `account
    deleted <uuid>` do log posteriores ao ponto restaurado e, para cada uma, apaga `email_tokens` e
    `sessions` e chama `anonymize`, **antes** de abrir a API ao público.
- **Teto do hash por processo:** `hashLimiter` (`auth/password.ts`), semáforo de 2 hashes simultâneos
  com fila de 16 (o libuv tem 4 threads, que também servem DNS e `fs`). Fila cheia →
  `CapacityExceededError` → `503 service_unavailable` com `Retry-After: 1`, **sem log** (descarte de
  carga esperado) e **sem gastar tentativa** (o login, o cadastro e a exclusão de conta devolvem as
  vagas que consumiram, com `refundOnCapacity` de `auth/refund-on-capacity.ts`).
  Subir o teto depende de `UV_THREADPOOL_SIZE` no ambiente do processo (deploy).
- **IP do cliente:** `@Ip()` = `request.ip` do Fastify, que segue o `TRUST_PROXY`: `false` (padrão; o
  IP do socket) ou lista de IPs, CIDRs e `loopback`/`linklocal`/`uniquelocal`. Número, `true` e CIDR
  mais largo que /8 (IPv4) ou /7 (IPv6), como `0.0.0.0/0`, são recusados no boot: no Fastify instalado o número ignora o `X-Forwarded-For` (todos os clientes
  cairiam no IP do proxy) e o `true` deixa o cliente escolher o próprio IP.
- **`SUPPORT_EMAIL`** (`config/env.ts`): caixa de suporte monitorada citada no aviso de exclusão,
  com as regras do e-mail do cadastro. Opcional fora de produção (o aviso cita "o endereço de suporte
  publicado nos termos de uso"); o `assertDeployable` recusa produção sem ele.
- **Env validado uma vez, a partir do valor cru:** `src/load-env.ts` (importado logo depois do
  `reflect-metadata` no `main.ts`) carrega o `.env` com `process.loadEnvFile`, sem sobrescrever o que
  já existe; `readBootEnv(process.env)` (`app-setup.ts`) valida; o `ConfigModule` usa
  `ignoreEnvFile: true` e vê o mesmo env cru. **`createFastifyAdapter(env)`** (`app-setup.ts`) é o
  único ponto de configuração do Fastify (`trustProxy`), usado pelo `main.ts` e pelo `createTestApp`
  (que aceita `{ env }` para sobrescrever o que o adaptador lê).
- **Testes com limite de tentativas:** toda chamada a rota limitada usa `inject` de
  `test/auth-fixtures.ts`, que dá a cada requisição um IP único (`uniqueIp()`, /64 aleatório em
  `2001:db8::/32`): os arquivos de integração rodam em paralelo e dividem os contadores. O `afterAll`
  do `app.routes.int-spec.ts`, do `auth.int-spec.ts`, do `password-reset.int-spec.ts` e do
  `email-verification.int-spec.ts` falha se existir linha de `login_ip`/`signup_ip`/`reset_request_ip`/
  `reset_confirm_ip`/`verify_confirm_ip` do IP padrão do `inject` (`127.0.0.1`). Todo teste HTTP com mais de 18 logins ou cadastros roda **em
  sequência** (`for … await`): em paralelo, o `hashLimiter` (2 + 16 por worker) responderia `503`. A
  concorrência do limite é provada no `ThrottleService`, que não calcula hash. Prazos de
  `auth_throttles` são lidos e movidos pelo banco (`throttleRow`, `ageThrottle`, `seedThrottle`).

Regras de log (seção 2.6 e 13: nada de dado pessoal em log):

- **Erros:** só `name`, `code` (SQLSTATE ou código do Fastify), `constraint_name` e os frames da `stack`
  (linhas que começam com `"    at "`, 4 espaços, o formato do V8, depois de pular as linhas do
  cabeçalho `Nome: mensagem`, pois uma linha da mensagem pode imitar um frame), mais os mesmos campos
  de um nível de `cause`. **Nunca** `message`, `detail`, `query`, `parameters`, `cause` inteiro nem o
  objeto do erro: `console.log(error)` e `logger.error(error)` são proibidos. A mensagem do
  `DrizzleQueryError` traz o SQL com os parâmetros (e-mail, hash) e o `detail` do `PostgresError` traz
  o valor repetido. Erros `4xx` e o `503` de capacidade do hash não são logados. A forma do erro do driver é lida só em
  `common/db-errors.ts`.
- **Única exceção consciente: `MAIL_TRANSPORT=console`.** O `ConsoleMailer` escreve no log o texto do
  e-mail, e **o dado sensível dele é o token**: o link de redefinição (60 min) e o de verificação
  (48 h) equivalem a uma credencial. Por isso só em máquina local, escolhido explicitamente (o boot
  avisa); o destinatário vai mascarado (`t***@example.com`; com até 2 letras antes do `@`,
  `***@example.com`). Produção recusa esse transporte.
- **Requisições:** quem ligar log de requisição (`pino`/`logger: true`) usa
  `redact: ['req.headers.authorization', 'req.body']` e nunca loga corpo de `/auth/*`.

## Pagamentos

Desenho completo e decisões em `docs/plans/0019-payments-foundation.md`. Hoje existem o banco (0019), a porta (0020)
e as rotas de carga (0021).

- **Rotas** (só embarcador): `GET /loads/quote`, `POST /loads`, `GET /loads` (100 mais recentes) e
  `GET /loads/:id`. `POST /loads` é idempotente por `requestId`; no máximo 3 cargas aguardando pagamento
  `[A CONFIRMAR]`; provedor fora do ar desfaz a carga (`503 pix_unavailable`), que some das listas.
- **Expiração:** a cada 60 s, 5 min de carência após o prazo `[A CONFIRMAR]`; devolve o crédito usado.
  O banco só deixa expirar carga ainda não paga (`drizzle/0011_loads_expiry_guard.sql`).

- **Tabelas:** `pix_charges` (uma cobrança por carga: `base_cents` + `fee_cents` = `total_cents`, sem
  dado do pagador), `shipper_credit_entries` (livro do crédito, só de inclusão) e
  `shipper_credit_balances` (saldo, escrito só pelo gatilho do lançamento; é a linha que dois usos
  simultâneos disputam). Em `loads`: `credit_applied_cents` e `create_request_id` (idempotência).
- **O banco recusa** (`drizzle/0010_payments_guards.sql`):
  - cobrança que não é "preço − crédito usado" de uma carga aguardando pagamento, que muda os termos,
    que sai de `paid`/`expired`/`failed` ou que vira `paid` com a carga já encerrada;
  - no `COMMIT`, carga com parte em Pix sem cobrança, crédito usado sem lançamento, ou carga paga sem
    cobrança paga nem crédito integral (`loads_payment_consistent`, trava diferida);
  - crédito acima do saldo; lançamento com dono ou valor diferente do que a carga diz (a perda na
    exclusão é o saldo inteiro); a mesma carga gerando crédito duas vezes;
  - carga, cobrança ou lançamento novo de conta excluída.
- **Retenção** (5 anos `[A CONFIRMAR]`, `financial_retention()`; mudar o prazo é migration nova):
  cobrança só sai em estado final e vencido o prazo; o livro de um embarcador só sai inteiro, com saldo
  zero, e depois o saldo. `TRUNCATE` é recusado nas três tabelas (e em `loads` com `CASCADE`).
- **Conferência de caixa** (regra 11): `findCreditBalanceMismatches`
  (`payments/credit-reconciliation.ts`) devolve os saldos diferentes da soma do livro.
- **Limite:** a API conecta como dono das tabelas, e nenhuma trava vale para o dono. Separar o papel é
  pré-requisito do deploy (`docs/MVP.md`).
- **O banco não garante** (os serviços garantem, com teste): as transições entre os estados abertos da
  cobrança, a devolução do crédito na expiração e a emissão do código quando a carga é paga.
- **Direção dos módulos:** `loads → payments`, nunca o contrário. `payments/` é dono de `pix_charges`
  (`PixChargesService`), do livro de crédito (`ShipperCreditService`) e da porta `PixProvider`, e não
  importa `loads/` nem `auth/`; `loads/` é dono do estado da carga e muda os três na mesma transação
  (`loads/load-payments.*`). Só as fixtures de teste (`test/load-fixtures.ts`) escrevem fora dos serviços.
- **Porta `PixProvider`** (0020): a taxa fica atrás dela e `quoteLoad` calcula em centavos inteiros.
  `PIX_PROVIDER` é obrigatório; `fake` (único hoje, nenhum dinheiro circula) exige `NODE_ENV`
  `development`/`test` escrito no ambiente e banco local, e produção o recusa.
- **Webhook** (0022): `POST /webhooks/pix`, sem sessão, autenticado pela assinatura
  `X-Pix-Signature: t=<unix>,v1=<hex>` (HMAC-SHA256 de `<t>.<corpo cru>`, tolerância de 5 min). Só essa
  rota guarda o corpo cru, com limite de 64 KB. É só um aviso: estado e valor vêm de `getCharge`.
  Idempotente por `pix_webhook_events` (apagados após 30 dias `[A CONFIRMAR]`).
- **Registros do dinheiro** (só de inclusão, sem dado do pagador): `pix_payments` (todo Pix recebido;
  `disposition` diferente de `applied`, isto é, atrasado, duplicado ou valor diferente, é caso de suporte
  e nunca vira crédito) e `pix_charge_reversals` (MED e devoluções; `paid` continua final).
- **Simulação:** `POST /dev/pix/loads/:id/pay` (dono da carga), só existe com `PIX_PROVIDER=fake`. O
  segredo do simulado é aleatório por processo; `PIX_WEBHOOK_SECRET` (e a rotação) fica para o plano do
  provedor real.
- **Carteira e saque** (0030): `GET /driver/wallet`, `POST /driver/wallet/pix-key` (pede a senha de
  novo; `wallet_password_email`, 5 em 60 min) e `POST /driver/wallet/withdrawals` (idempotente por
  `requestId`). `driver_wallet_entries` é um livro só de inclusão, escrito por gatilhos
  (`drizzle/0022`): carga `completed` credita o prêmio (liberado 7 dias depois do encerramento no
  servidor), o saque debita e a falha devolve; o banco recusa saque acima do disponível e muda o
  desfecho do saque uma única vez. Porta `PayoutProvider`: a simulada segue `PIX_PROVIDER=fake`;
  resultado desconhecido fica `processing` e é reenviado com o mesmo id. CPF e chave só saem
  mascarados e nunca vão para log. Mínimo R$ 14, taxa simulada R$ 1 e bloqueio de 24 h
  após trocar senha ou chave `[A CONFIRMAR]`.
- **Busca de endereço** (0023): `GET /places/search?q=` (só embarcador, até 5 resultados), atrás da porta
  `Geocoder`. `GEOCODER` é obrigatório; `fake` (catálogo fixo) segue as mesmas travas do Pix simulado.
  Provedor real e limite de uso `[A CONFIRMAR]`.
- **Telas do embarcador** (0024, só no site): lista na tela inicial, `/loads/new` e `/loads/[id]`
  (`features/load/`). O `requestId` se repete só quando o resultado é desconhecido; a tela da carga relê
  a cada 5 s enquanto aguarda o pagamento; "Simular pagamento" só com `__DEV__`.

- **Código, vínculo e cancelamento** (0025): `markLoadPaid` emite o código (CSPRNG, 30 dias; nunca vai
  para log). `GET`/`POST /driver/load` (só motorista, sem id na rota); código errado conta em
  `link_code_email` (10 em 60 min, por conta `[A CONFIRMAR]`). O primeiro vence pelas travas de linha, e
  `loads_one_active_per_driver` garante 1 carga ativa. `POST /loads/:id/cancel` devolve o preço como
  crédito (Pix devolvido por MED ou estorno: `409`, vai ao suporte). Excluir conta com crédito exige
  `acknowledgeBalanceLoss` (`409 balance_not_acknowledged`). Travas em `drizzle/0015` e `0016`.
- **Rastreio na API** (0026): `POST /driver/loads/:id/tracking` (consentimento: versão e hora em
  `loads`, imutáveis) e `POST /driver/loads/:id/points` (lotes de até 500, 128 KiB, 120 envios em
  10 min `[A CONFIRMAR]`; repetição não duplica; pontos de antes do início ou do futuro, com 5 min de
  folga, são descartados). `GET /loads/:id/tracking`: só o embarcador dono e só em `tracking` (`404`
  fora disso), até os 5000 pontos mais novos. **Coordenada nunca vai para log nem para erro.**
- **Rastreio no app** (0027, `features/tracking`): nada de localização antes do consentimento e do
  "Iniciar rastreio agora" no próprio aparelho. Fila em SQLite (`tracking.db`), lotes de 500, um
  envio por minuto em segundo plano; `404 not_found` para e apaga. Sem sessão (`401`) a coleta para e
  a fila fica para a mesma conta; sair, excluir ou trocar de conta para e apaga. Conta excluída em
  outro aparelho: a fila nunca é enviada e sai na próxima entrada de outra conta `[A CONFIRMAR]`.
  Cadência (60 s, 50 m) e aviso de silêncio (10 min) `[A CONFIRMAR]`.
- **Mapa do embarcador** (só web): `leaflet` com blocos de `tile.openstreetmap.org`. O navegador
  pede os blocos a um terceiro, que vê o IP, a origem do app e a região olhada; a política de uso
  desses blocos não garante serviço em produção. Provedor e aviso de privacidade `[A CONFIRMAR]`.
- **Canhoto e encerramento** (0028/0029): `POST /driver/loads/:id/receipt` (só o motorista da carga;
  JPEG de até 5 MiB em base64; até 2 km do destino) e `POST /loads/:id/close` (embarcador dono, só em
  `tracking`). A cobertura é a função pura `loads/coverage.ts`; o desfecho é decidido sob a trava da
  linha e o banco o torna final (`drizzle/0020`). Pontos posteriores ao fim são apagados. A foto fica
  atrás da porta `ReceiptStorage`, sem URL nem rota de leitura; `RECEIPT_STORAGE=local` (obrigatório,
  pasta `RECEIPT_STORAGE_DIR`) é recusado em produção. Provedor real `[A CONFIRMAR]`. No app, a foto
  espera em `tracking.db` e sai depois dos pontos.
- **Encerramento offline-first** (0030b): o encerramento pelo embarcador grava
  `loads.shipper_closed_at` e a carga segue `tracking` ("resultado em análise": sem mapa, sem prêmio,
  motorista ocupado). O desfecho sai no `POST /driver/loads/:id/sync-complete` (ou no canhoto) ou
  96 h depois, por um job; o banco recusa decidir antes (`drizzle/0024`). O app descobre o
  encerramento quando volta a ter rede, para o GPS, envia a fila e confirma.
- **Rotinas** (0031, `PeriodicTask`, em lotes, com trava de linha para mais de uma instância): código
  sem uso vira `code_expired` + crédito (60 s; Pix devolvido: só o código expira e vai ao suporte);
  sem canhoto nem confirmação em 96 h de rastreio vira `unproven_delivery` só depois de mais 96 h de
  janela de envio `[A CONFIRMAR]` (5 min; nunca sobre um encerramento pendente): canhoto fotografado
  dentro das 96 h ainda vale; foto, ponto e confirmação posteriores não (`drizzle/0026`); 90 dias após o fim, os pontos viram `route_summaries` (1 h; até 50 posições
  com 2 casas `[A CONFIRMAR]`); cobranças e livros de crédito saem depois de `financial_retention()`
  (24 h), com as travas ligadas.

## App

Base das telas de conta (plano 0009); login, sair e rotas protegidas (0010); cadastro, termos e
navegação zerada na troca de conta (0011); base da sincronização entre abas (escopo da conta, porta
`TabSync`, projeto jest web: 0012); sincronização da sessão entre abas no web (0013); captura do
token dos links do e-mail e sessão na troca de senha (0014); nova senha e módulo das telas de link
(0015); esqueci a senha (0016); confirmar e-mail e minha conta (0017); excluir conta (0018).

- **URL da API:** `EXPO_PUBLIC_API_URL` (`apps/mobile/.env.example`; copiar para `.env.local`), lida
  estaticamente em `src/config/api-url.ts`. Só uma origem (sem caminho nem `/` no fim), `https://`
  obrigatório fora de dev (regra 12). O mesmo `parseApiBaseUrl` roda no `app.config.ts`: `expo
  export` e os builds EAS (`NODE_ENV=production`) falham com uma URL `http://`, menos o perfil
  `development` (`APP_VARIANT=development`: dev client, o JS vem do Metro local com o `.env.local`).
  Não é segredo (vai no bundle). **EAS:** cada perfil do `eas.json` lê o ambiente de mesmo nome
  (`"environment"`); o valor fica no EAS, não no repositório. Antes do primeiro
  `eas build --profile development` (projeto já ligado com `eas init`), rodar uma vez em
  `apps/mobile`:
  `npx eas-cli@latest env:create --environment development --name EXPO_PUBLIC_API_URL --value http://localhost:3000 --visibility plaintext`
  (só passa a validação da config; o app usa a URL do `.env.local` servida pelo Metro). `preview` e
  `production` recebem a URL `https://` da API quando ela existir (deploy).
- **Cliente** (`src/api/client.ts`): `fetch` do `expo/fetch` tipado pelos schemas do `shared`, sem
  axios nem React Query. Devolve `{ ok, data }` ou `{ ok: false, error }` (`api` com o `ApiError` e
  `retryAfterSeconds`, `network`, `unexpected`), nunca lança. `Content-Type` só com corpo;
  `redirect: "error"`; timeout de 15 s; **nenhuma repetição automática** (regra 11: `429`/`503`
  devolvem o `Retry-After` e a tela desliga o botão até lá); **nenhum log**. Um `401 unauthorized`
  chama `onSessionExpired(tokenEnviado)`, e só encerra a sessão se o token ainda é o atual;
  `sessionExpiry: "return"` (logout) só devolve o erro. `signal?` (o do escopo da conta,
  abaixo): já abortado, o pedido não sai; abortado durante, o pedido é cancelado (o mesmo
  `AbortController` do timeout); nos dois casos devolve `network`, sem `ClientError` novo. Rotas em
  `src/api/auth-api.ts`.
- **Sessão no aparelho** (`src/features/auth/session-storage.ts` e `.web.ts`): `{ token, user }` em
  `rastreio.session`, validado na gravação e na leitura (`OPAQUE_TOKEN_PATTERN` do `shared`).
  Nativo: `expo-secure-store` com `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (legível com a tela
  bloqueada, nunca restaurado em outro aparelho), config plugin com `faceIDPermission: false` e
  `configureAndroidBackup: true`; leitura que falha apaga o item e abre sem sessão. Web:
  `localStorage` (risco de XSS aceito no 0003; nenhum script de terceiros nem HTML do servidor; CSP
  nos pré-requisitos do deploy). Marcador de instalação `rastreio.installed` no
  `expo-sqlite/kv-store` (nativo): ausente → apaga o Keychain antes de ler, porque o do iOS sobrevive
  à desinstalação. **Porta `TabSync`** (`tab-sync.ts`: `null` no nativo, um processo só;
  `tab-sync.web.ts`): `subscribe(listener)` avisa "outra aba pode ter mudado a sessão; leia de novo"
  no evento `storage` da chave `rastreio.session` (ou `key: null`, armazenamento inteiro apagado) e
  no `pageshow` com `persisted` (volta do bfcache, que perdeu os eventos de enquanto estava
  guardada). O listener não recebe valor: quem ouve sempre relê. O `window` é lido na assinatura
  (importar sem página não quebra). Separada do `SessionStorage` (que só lê, grava e apaga), como o
  marcador de instalação. Com ela, `createCoalescedRunner(run, canRun)`
  (`coalesced-runner.ts`): rajadas viram no máximo uma releitura em andamento e uma na fila, nenhum
  pedido se perde, `canRun` falso (ou que lança) adia até `resume()`. **Ligadas ao store** (0013):
  o `sessionStore` do app recebe o `tabSync` da plataforma (abaixo).
- **`session-store`** (`src/features/auth/session-store.ts`): dono do token e do cliente, fora do
  React (as tarefas em segundo plano do 0026 usam o mesmo). `hydrate()` antes da primeira tela (a
  splash fica até lá); com sessão guardada abre entrado na hora e relê `/auth/me` em segundo plano:
  sem rede, `5xx` ou corpo inesperado continua entrado (offline); `401` sai (salvo a sessão mais
  nova de outra aba, abaixo). `signIn` de outro `user.id` apaga os dados da conta anterior antes de
  gravar; se gravar falhar, não entra.
  **`signIn` sobre outra sessão revoga a anterior** (0014; regra 3, "sair é sair"): guarda o token
  anterior antes de largá-lo e, depois do resultado (mesmo de falha: a conta anterior já saiu
  deste navegador), manda `POST /auth/logout` com ele quando não é nulo e é diferente do novo.
  Melhor esforço, como no `logout()`; o `401` dele é ignorado (o token já não é o atual).
  `logout()` apaga o aparelho **antes** de mandar o `POST /auth/logout` (com o token capturado, em
  segundo plano) e devolve `failed: ["session"]` se não conseguiu apagar a sessão; o estado fica
  `signedOut` com `notice: "logout_incomplete"`, que o login mostra (a tela inicial já desmontou).
  O estado pode ir de `signedIn` (A) direto a `signedIn` (B): o `AccountStack` zera componentes e
  navegação da área logada (ver "Rotas"), e todo cache em memória por conta é zerado quando o
  `user.id` muda, não só no `signedOut`. **Toda troca de token** passa por `replaceToken` (o único
  lugar que atribui o token): avança a `generation` (respostas de `/auth/me` mais velhas são
  descartadas) e aborta o escopo da conta, criando outro; `enter(token, user)` e `leave(notice)`
  juntam a troca com o estado. **Escopo da conta** (`accountScope()`: `AccountScope = RequestScope &
  { userId }`, ou `null` sem sessão; o `RequestScope = { token, signal }` é do `api/client.ts`, que
  não importa de `features/`; regras 2.6, 4 e 5.1): toda ação de tela que continua depois de um `await` e manda
  pedido autenticado captura o escopo no começo (`null` → não faz nada), manda cada pedido com
  `auth: { token: scope.token }` e `signal: scope.signal`, e confere `scope.signal.aborted` antes de
  cada etapa que não é pedido (navegar, gravar estado local). Depois de uma troca de conta a etapa
  seguinte não sai; se já saiu, vai com o token de A, e um `401` dela não encerra B. O `userId` diz a
  uma ação abortada se a conta ainda é a mesma (um token novo da mesma conta não remonta a tela).
  Primeiros consumidores: 0017 (pedido de verificação), 0018 (exclusão) e 0024 (Pix). **Exceção:
  ação irreversível** (a exclusão, 0018): o pedido vai com `scope.token` mas **sem** `signal`, para
  uma troca de token não descartar um `204` que já chegou; o timeout de 15 s do cliente continua
  valendo, e o store confere a conta depois (`endDeletedAccount`). **Sincronização entre abas** (web, 0013; no nativo `tabSync` é
  `null`): `signIn`, `logout`, `endSession`, `endDeletedAccount` (0018), `handleExpiredToken` e o
  `hydrate` inteiro são
  **transições** (`transitionsInFlight`); o `refreshUser` não é. O `hydrate()` assina o `tabSync`
  uma vez (um `subscribe` que lança só deixa a aba sem sincronização), e cada aviso pede ao executor uma
  releitura (`applyStoredSession`), que só roda sem transição em andamento. A releitura espera a
  limpeza pendente, lê sem engolir erro (leitura que rejeita: nada muda, o próximo aviso tenta de
  novo) e se descarta se a `generation` mudou ou uma transição começou no meio (pede outra para
  depois). Depois: chave vazia com `signedIn` → `signedOut` **sem aviso e sem limpeza** (a outra aba
  saiu, por "Sair" ou `401`; com `signedOut` o aviso atual fica); token diferente → adota com
  `enter` **sem perguntar** e chama `refreshUser` em **toda** adoção (o valor relido pode ser
  antigo, como na volta do bfcache; sem rede continua entrado); mesmo token e `user` diferente →
  só o `user` (sem trocar o token: o escopo não aborta); mesmo `user` → nada (comparado pelo
  `serializeSession`, sem lista de campos). **`endedToken`**: o token que esta aba encerrou, por
  "Sair" ou por `401` (só quando não nulo; nunca limpo), nunca é adotado de novo, nem se a limpeza
  do aparelho falhar. **`401` de um token velho** (0014): o `onSessionExpired` (só quando o token
  enviado é o atual) chama a transição `handleExpiredToken(sentToken)`, que lê a chave
  (`readSessionQuietly`). Se o token guardado não é nulo e é diferente do enviado e do
  `endedToken`, outra aba gravou uma sessão mais nova (a troca de senha derruba todas as sessões da
  conta e grava a nova): guarda **`deadToken`** (o token que a API recusou, ainda o atual até a
  releitura), não limpa nem sai e pede a releitura, que adota a sessão guardada (a mesma conta com
  o token novo, ou outra conta) sem nenhum `signedOut` no meio. Leitura que falha, chave vazia ou o
  mesmo token → o fim da sessão com `session_expired`, como antes. O `deadToken` nunca é adotado de
  novo, como o `endedToken`. `endSession` continua incondicional: quem o chama encerra. O
  `refreshUser` relê a sessão antes de gravar: se a leitura falha não grava, e se o token guardado
  mudou pede a releitura em vez de sobrescrever outra aba; se o `user` da resposta é igual ao do
  estado e ao guardado (`sameUser`), sai sem `setState` nem escrita (0017: nenhum `useAuth`
  re-renderiza a cada foco). **`requestRefresh()`** (0017) passa o `refreshUser` por um
  `createCoalescedRunner` próprio, sempre liberado: uma rajada (foco e primeiro plano juntos) vira no
  máximo um `GET /auth/me` em andamento e um na fila, e nenhum pedido se perde; o `refreshUser`
  direto continua para o `hydrate` e a adoção. Duas abas entrando
  ao mesmo tempo: vence a última escrita. `dispose()` desfaz a assinatura e as releituras na fila; só
  os testes chamam. O `AuthProvider`
  (`auth-context.tsx`) expõe o estado por `useSyncExternalStore` (o `useAuth` também traz
  `accountScope`, `requestRefresh` e `endDeletedAccount`, este só para a tela de exclusão) e **relê a conta a cada volta ao primeiro plano** (0017):
  `AppState` `"change"` → `store.requestRefresh()` só em `"active"` (no web, o `react-native-web`
  liga isso ao `visibilitychange`), para o app inteiro (o saque do 0030 herda). Fica no
  `AuthProvider` e não no store: as tarefas de segundo plano usam o store sem árvore. O papel guardado escolhe a
  tela, nunca uma permissão: autorização é sempre da API.
  **Contrato do `401` de uma ação autenticada** (0015; o 0017 aplica): um `401` **não** quer dizer
  que a aba saiu. O `handleExpiredToken` pode estar adotando a sessão mais nova de outra aba, e o
  escopo só aborta depois de duas leituras do armazenamento, ou seja, depois que a tela já recebeu
  o `401` (o cliente não repete). Por isso: (1) **todo `401`** de uma ação autenticada mostra "Não
  foi possível concluir. Tente de novo." e nunca "Sua sessão terminou"; a tela não lê
  `scope.signal` para escolher o texto, e o fim da sessão tem dono: o guarda, com o aviso
  `session_expired` no login. (2) **Uma ação autenticada que envia dados digitados só existe dentro
  de `(app)`**, onde o `AccountStack` remonta a tela quando o `user.id` muda; uma tela fora de
  `(app)` (`/reset-password`, `/verify-email`, `/terms`) com ação autenticada guarda o `user.id` da
  montagem e descarta o formulário quando ele muda (formulário com `key={user.id}`), para que o
  toque seguinte nunca envie para a conta adotada o que foi digitado para a anterior (regra 13).
  (3) O teste dessa tela usa o store real (`renderWithAuth` com `{ tabs: true }`), não um escopo
  falso, para pegar a ordem dos `await`. O texto do (1) é o `messageForSignedInAction(error,
  overrides?)` (`api/error-messages.ts`; a exclusão, 0018, usa o `sessionExpiry` padrão e troca só o
  `invalid_credentials` por "Senha incorreta."): o `messageForError` com o `unauthorized` sempre trocado
  por `SIGNED_IN_ACTION_FAILED`, aplicado por último, e o tipo dos `overrides` não deixa uma tela
  trocá-lo. Toda ação autenticada de tela usa essa função. **Escopo abortado da mesma conta**
  (outra aba entrou de novo, ou a adoção depois de um `401`): o pedido volta `network`, e a tela
  confere `accountScope()?.userId === scope.userId` para mostrar o mesmo texto neutro (outra conta:
  sai calada, o `AccountStack` remonta).
- **Limpeza local** (`src/features/auth/local-data.ts`): `clearLocalUserData({ scope })` roda todos
  os `stop` e depois todos os `clear` da lista estática `LOCAL_DATA_CLEANERS`, nunca lança e devolve
  os nomes que falharam (o aviso no console leva só o nome). Escopo `credential` (só a sessão): fim
  da sessão por `401`; os dados da conta ficam com o dono (`rastreio.account-owner`, só o `user.id`)
  e são retomados quando a mesma conta entra de novo (regra 10). Escopo `account` (tudo): sair,
  excluir a conta, entrar com outro `user.id`. **Regra:** todo plano que guarda dado da conta no
  aparelho acrescenta um cleaner com escopo (e `stop` se coleta em segundo plano) e a linha no teste
  de guarda `local-data-coverage.test.ts`, que falha para qualquer arquivo de `src/` que use
  `expo-secure-store`, `expo-sqlite`, `expo-file-system`, `expo-task-manager` ou
  `@react-native-async-storage/async-storage` (por `import`, `require()` ou `import()`),
  `localStorage`, `sessionStorage`, `indexedDB` ou `document.cookie` sem estar ligado a um cleaner
  ou à lista de exceções. A regex tem um teste com exemplos positivos e negativos. A adoção da
  sessão de outra aba (0013) não roda **nenhum** cleaner: o mesmo teste exige que todo cleaner de
  `LOCAL_DATA_CLEANERS`, de qualquer escopo, esteja em `ADOPTION_REVIEWED_CLEANERS` com o motivo
  (um cleaner novo obriga a rever a adoção).
- **Rotas** (`src/app/`, arquivos finos que apontam para `src/features/*`): `_layout.tsx` só desenha
  o `AppRoot` (`src/navigation/app-root.tsx`: `AuthProvider` > `SplashGate` > `StatusBar` +
  `RootNavigator`). O `RootNavigator` usa `Stack.Protected` por estado: `(app)` com
  `guard={signedIn}` e `redirectTo="/login"`, `(auth)` com `guard={!signedIn}` e `redirectTo="/"`
  (sem o `redirectTo`, o guarda manda para o próprio grupo, que não tem rota). Entrar ou sair só
  muda o `session-store`; quem navega é o guarda (nenhum `router.replace` nas telas). O
  `(app)/_layout.tsx` é o `AccountStack` (`src/navigation/account-stack.tsx`): o guarda decide o
  grupo; quando o `user.id` muda sem passar pelo login (`signIn` sobre outra sessão; no 0013, a
  adoção de outra aba), o `AccountStack` despacha `CommonActions.reset` no navegador raiz
  (`useNavigation("/")`, com o estado raiz completo: o roteador ignora `RESET` parcial) para
  `(app)` em `index` e desenha `null` até lá; depois, `<Stack key={user.id} />`. Resultado: caminho
  `/`, nada para "voltar", nenhum componente nem rota de A desenhado para B. O `(app)/_layout.tsx`
  também exporta `unstable_settings = { anchor: APP_HOME }` (0017, de `route-names.ts`, a mesma
  fonte do reset): `/account` aberto direto ou pelo "Pedir um novo link" fica com a inicial embaixo. A mesma conta (`signIn`
  de novo, `refreshUser`, o mesmo token relido de outra aba) mantém rota e estado. A adoção de
  outra aba passa pelo mesmo reset. O contrato vale para a pilha do app, não para o histórico do
  navegador: "voltar"/"avançar" restaura o snapshot de navegação guardado de A (rota, `params`,
  pilha), mas com os componentes montados do zero para B; nenhum estado de componente de A pode
  aparecer com B (critério do item E do 0012, conferido no roteiro manual 2 do 0013, em "Testes
  manuais" do plano). Contrato para as rotas de recurso por id (0021 em diante; nenhuma existe hoje): a API responde
  `404` à conta errada e a tela trata. Nomes de rota usados em ações ficam
  em `src/navigation/route-names.ts` (o `typedRoutes` não os confere). O `typedRoutes` confere os
  `href` só localmente, com o `.expo/types/router.d.ts` (ignorado pelo git) regenerado depois de
  uma rota nova; na CI o `Href` é largo, e a guarda são os testes de `pathname` das telas.
  `(auth)/_layout.tsx` usa `unstable_settings.anchor = "login"` (o `initialRouteName` está obsoleto
  na SDK 58): `/signup` e `/forgot-password` (0016) abertos direto ficam com o login embaixo; uma
  navegação de fora do grupo só põe o login embaixo com `withAnchor`. Fora dos dois grupos, abertas com ou sem sessão: `/terms`
  (regra 13; provisória até o 0032) e `/reset-password` (0015) e `/verify-email` (0017), com o token
  do fragmento capturado antes do roteador (abaixo). Essas rotas desenham `ExitToStart`
  (`src/navigation/exit-to-start.tsx`): sem nada embaixo na pilha raiz (aberta direto, ou a sessão
  terminou com ela aberta), "Ir para o início" faz `replace("/")` e o guarda escolhe o grupo.
  `/reset-password` é `RESET_PASSWORD_ROUTE` e `/verify-email` é `VERIFY_EMAIL_ROUTE` em
  `route-names.ts` (os caminhos do `shared` sem a `/`; testes conferem), as duas com `headerShown`;
  `/reset-password` e sai depois do `200` por
  `router.dismissTo("/")`, que troca a rota mesmo quando `/` não está na pilha. Títulos com
  `Stack.Title` (no web, o título da aba). A tela inicial escolhe o conteúdo pelo papel e por
  `process.env.EXPO_OS` (regra 1) e nunca esconde rota: autorização é da API (`403`). **Toda tela
  inicial por papel mantém a linha "Você entrou como {e-mail}" (inteiro)**: depois de uma troca de
  senha por link, é a pista contra um link repassado por outra pessoa, até o contrato do `peek`
  (mostrar a conta do link antes de usá-lo) ser cumprido (0014, Desenho B; plano 0030).
- **Captura do token dos links** (0014; contrato "Link com o token no fragmento", itens 1 a 3): o
  `main` do `apps/mobile/package.json` é `./src/entry.ts`, que importa
  `./links/link-token-capture` **antes** de `expo-router/entry` (imports de efeito rodam na ordem;
  o `organizeImports` do Biome não os reordena). `src/links/` fica fora de `features/` porque é
  código de boot: os **arquivos de boot** (`link-token.ts`, `link-token-capture.ts` e `.web.ts`)
  só importam `@rastreio/shared` e `./link-token`, nada de `features/`, React ou armazenamento
  (`src/entry.test.ts` confere a ordem, o `main` e essa regra). O resto da pasta (telas do 0015 e
  do 0017) pode usar React, mas nenhum arquivo de boot o importa. O `entry.test.ts` acha os
  arquivos de boot pela listagem de `src/links/` (qualquer extensão `.[cm]?[jt]sx?`, menos os
  testes) menos `LINK_SCREEN_FILES`: um arquivo novo na pasta é de boot até entrar nessa lista. `createLinkTokenStore()` devolve
  `{ capture(env), get(path), forget(path), subscribe }`, com o token **só em memória** (recarregar
  perde o token; o link continua valendo); `linkTokens` é a instância do app, e as telas chamam
  `forget` só depois do resultado final. `capture` só age num caminho de `LINK_TOKEN_PATHS` (sem
  `/` final) com fragmento: lê o `hash` uma vez com `readLinkFragment`, chama
  `history.replaceState(null, "", pathname)` (qualquer fragmento sai da barra e da entrada da aba,
  com token ou não, mas não do histórico global; o roteador dá um `id` à entrada sem `id`) e guarda o token (malformado também; `null` não guarda), avisando
  só quando o valor muda. `startLinkTokenCapture(window, store)` captura na hora e em todo
  **`popstate`**, com `hashchange` de reserva, e devolve o `unsubscribe`. O `popstate` é o que
  importa: numa navegação só de fragmento (link colado numa aba já em `/reset-password`) o navegador
  o dispara antes do `hashchange`, e o roteador também o ouve e devolveria o `#token` à barra; como
  o ouvinte da captura é registrado antes, ele roda primeiro e o roteador lê a URL já sem o hash.
  Nenhum log. A captura compara o `pathname` exato (sem a `/` final): `/Reset-Password`, um
  caminho com `%` ou o app servido sob um subcaminho não são capturados, e o token fica na barra.
  É seguro hoje porque a API só gera os caminhos exatos sobre `APP_URL`, que é uma origem; se o
  site um dia tiver `baseUrl`, a captura precisa dele. O `replaceState(null, "", pathname)`
  descarta também a query (ex.: `?utm=…` de um provedor de e-mail), de propósito. Plataforma por
  arquivo: `link-token-capture.web.ts` chama a captura;
  `link-token-capture.ts` (nativo) é vazio até o 0032 (o link `https://` abre no navegador do
  celular). **Documento web:** `web.output: "single"` explícito no `app.config.ts` (só ele usa o
  `public/index.html`), e o `public/index.html` (do `expo customize`) tem `<meta name="referrer"
  content="no-referrer" />` no `<head>`; `src/web-document.test.ts` confere os dois. O header
  `Referrer-Policy` e a CSP do servidor estático continuam no deploy.
- **Telas de link** (0015, genérico no 0017; arquivos de tela em `src/links/`, que nenhum arquivo de
  boot importa; o `entry.test.ts` os lista em `LINK_SCREEN_FILES` e falha se `src/links/` ganhar
  uma subpasta):
  `useLinkToken(path, store?)` lê o token do caminho por `useSyncExternalStore` e o classifica com
  o `opaqueTokenSchema` (`none`, `malformed` com o texto cru, que só serve para notar outro valor e
  nunca é desenhado, logado nem enviado, ou `ready`). `replaced` fica `true` quando chega outro
  valor não nulo nesta montagem e assim fica até desmontar; o primeiro token depois de nenhum e o
  mesmo token reaberto depois de um `forget` não contam (calculado no render, idempotente no
  `StrictMode`). `forgetIfCurrent(store, path, token)` esquece só se o caminho ainda guarda aquele
  token: a resposta de um token antigo nunca derruba um link novo. **Um nome por estado do link**
  (`link-view.ts`): `noLink`, `incomplete`, `invalid` e `ready` valem para a visão, o problema e as
  telas; o `LinkToken` cru (`none`/`malformed`/`ready`) só o `linkView` lê. `linkView({ link,
  replaced, outcome, isFinal })` é puro e genérico nos resultados finais `F` de cada tela: 1. um
  resultado final vence qualquer link (devolvido como está); 2. um `LinkOutcome` (`invalid`,
  `incomplete` ou `tooManyAttempts`, cada um com o token que o produziu) vale enquanto o token foi
  esquecido ou ainda é o mesmo (outro token ou um link cortado o deixa velho); 3. sem link →
  `noLink`; 4. cortado → `incomplete`; 5. `ready` com `replaced`. `linkOutcomeFor(error, token)`
  mapeia a falha da confirmação: `invalid_token` → `invalid`; `too_many_attempts` → `tooManyAttempts`
  com o `LINK_TOO_MANY_ATTEMPTS` e a espera; `invalid_body` com `token` → `incomplete`; o resto
  (`503`, rede, inesperado, `invalid_body` sem `token`) → `null`, e a tela decide (o token fica).
  `forgetsToken`: `invalid` e `tooManyAttempts` esquecem o token, `incomplete` não.
  `useLinkOutcome(path, isFinal)` guarda o resultado acima do `key` do formulário e devolve
  `report(next, token)`: um final nunca é trocado; um resultado de link de um token que já não é o
  do caminho não troca um resultado guardado (o `429` de um link novo fica sobre o `invalid` de um
  antigo); o resultado é gravado e o token esquecido (`forgetIfCurrent`) no mesmo tique, e o React
  desenha os dois juntos, então a tela nunca mostra "sem link" no meio. `LinkProblem` (`problem`
  do tipo `LinkProblemView`, cujo `message` do `invalid`, o texto do `429` com a espera, troca o
  texto; `path`, que escolhe o texto nativo do "sem link"; `platform` como prop; `next`) desenha o
  texto e o `ExitToStart`, sem pedido e sem tocar no store. `next: LinkNext` é uma escolha só:
  `{ kind: "request", href }` desenha "Pedir um novo link" (`<Link replace withAnchor>`: a tela do
  link sai da pilha e o `anchor` do grupo de destino fica embaixo, provado com uma rota de grupo de
  teste), `{ kind: "hint", text }` desenha o texto depois do problema, e `null` nada. A Nova senha
  passa `request` para `/forgot-password` só sem sessão (o guarda do `(auth)` mandaria quem está
  entrado para `/`), senão `null`. Os textos ficam em `link-messages.ts`, dono dos literais:
  `LINK_TEXTS` por caminho do `LINK_TOKEN_PATHS` (`noLinkNative` e `replaced`; um caminho novo no
  `shared` quebra o `tsc` até ganhar os textos) e `noLinkMessage(platform, path)` (o do web, igual
  em todos os caminhos, pede para abrir o link de novo, porque recarregar perde o token; os outros
  pedem o navegador do celular). **Direção `links → api`:** o texto do `invalid_token` é do
  `api/error-messages.ts` (`INVALID_TOKEN_MESSAGE`, usado pelo `messageForError`), e o
  `link-messages.ts` o reexporta como `LINK_INVALID_MESSAGE`; o `api/` não importa de `links/`.
  Páginas sem formulário (estados de link, inicial, termos) usam o `ContentPage({ title, children })`
  (`src/components/content-page.tsx`: `Stack.Title` e `ScrollView` com `FORM_MAX_WIDTH`, como o
  `FormScreen`). **Nova senha** (`features/auth/reset-password-screen.tsx`): `ResetFinal`
  (`signedIn` ou `storeFailed`) com `isResetFinal`, e `resetPasswordView` = `linkView` mais o
  `signedInAs` no `ready`; o formulário monta com `key={token}`, então um link novo esvazia senha,
  erros e envio e mostra o aviso do link trocado (`LINK_TEXTS[RESET_PASSWORD_PATH].replaced`), e os
  três problemas de link são um caso só (`LinkProblem`). **Senha trocada encerra o fluxo:**
  `signedIn` ou `storeFailed` valem com qualquer link (a senha já mudou na API), e um `200` de um
  link antigo depois de um link novo leva a `/` com o e-mail inteiro e deixa o link novo guardado
  sem gastá-lo. **`429` do `confirm` = link inválido:** a API só conta tokens inválidos, então a
  tela esquece o token e mostra o `LinkProblem` com a espera, sem formulário e sem reenvio. `503` e
  falta de rede mantêm o token e a senha; um `invalid_body` com `password` fica na tela (texto do
  campo). Entrado, o formulário mostra a conta atual mascarada (`maskEmail`: `a…@example.com`) e
  avisa que salvar entra na conta do link. **Confirmar e-mail** (0017;
  `features/account/verify-email-screen.tsx`, rota `/verify-email`): `Verified = { kind: "verified" }`
  como final, `useLinkOutcome` e `linkView` sem visão própria. O formulário (`key={token}`) mostra o
  aviso do link trocado, "Toque no botão para confirmar o e-mail da sua conta.", o aviso do item 6 e
  o botão `VERIFY_EMAIL_ACTION_LABEL` ("Confirmar e-mail", do `shared`, o mesmo nome do aviso de
  envio). `confirmEmailVerification` é `auth: false`: **nunca** sai com `Authorization`, nem entrado.
  `204` → `verified` ("O e-mail deste link foi confirmado. Você já pode voltar ao app.", neutro
  quanto à conta, e `<Link href="/" dismissTo>` "Ir para o início") e `requestRefresh()` (sem sessão,
  nada). `invalid_token`/`429` esquecem o token; `invalid_body` com `token` o guarda; `503` e rede
  mantêm o botão. `next`: motorista entrado e não confirmado → `request` para `/account`; sem
  sessão → `hint` "Para pedir outro link, entre no app e abra Minha conta."; senão `null`.
- **Minha conta** (0017; `features/account/account-screen.tsx`, rota `/account` no `(app)`, aberta
  pelo link "Minha conta" da inicial, acima de "Você entrou como"): e-mail inteiro, tipo de conta
  (`ROLE_LABEL`), a confirmação do e-mail, o link "Termos de uso e privacidade" (regra 13) e, por
  último, o link "Excluir conta" em `colors.danger` (0018, os dois papéis).
  `emailVerificationOf(user)` (`features/account/email-verification.ts`, puro): embarcador →
  `notApplicable` (nada), motorista → `verified` ("E-mail confirmado.") ou `pending`
  (`EmailVerificationSection`, montada só nesse caso: some com o estado do envio quando a conta é
  confirmada). A seção pede o link com `requestEmailVerification(api, scope)` (escopo da conta,
  `sessionExpiry` padrão), mostra um `FormAlert` (interrupção, senão o erro pelo
  `messageForSignedInAction`, senão o aviso do `202` com `resendAgainText`) e desliga o botão por
  60 s com o `useResendCooldown` (sem `sentTo`: o e-mail é o da conta). Depois do `202`,
  `requestRefresh()`: uma conta já confirmada recebe `202` sem e-mail, e a releitura corrige a tela.
  **Releitura no foco** (`useFocusEffect` → `requestRefresh()`); a volta ao primeiro plano é do
  `AuthProvider`. Nenhum dado novo no aparelho (nenhum cleaner novo).
- **Excluir conta** (0018; `features/account/delete-account-screen.tsx`, rota `/delete-account` no
  `(app)`): os textos do contrato da tela ("Exclusão de conta", acima) antes do campo "Senha"
  (`current-password`) e do `SubmitButton` `destructive` "Excluir conta"/"Excluindo…"; sem diálogo
  a mais. Validação local com o `accountDeletionRequestSchema` e as mensagens da senha do login
  (vazio → "Digite a senha.", nada enviado). O envio captura o `accountScope()`, manda
  `deleteAccount(api, scope.token, body)` e, **dentro** da ação do `useSubmit`, chama
  `endDeletedAccount` no `204` ou `requestRefresh()` em rede/inesperado. O texto geral é
  `deletionErrorMessage(error, role)` (puro); `invalid_body` vai para o campo. Quem navega é o
  guarda. A senha só existe no estado da tela e no corpo do `POST`.
- **Formulários** (`src/components/`): `FormScreen` (`ScrollView` com inset automático do teclado e
  largura máxima `FORM_MAX_WIDTH`); no web, `form-screen.web.tsx` envolve o conteúdo num `<form>` do
  DOM e envia com `requestSubmit()`, para Chrome, Safari e Firefox oferecerem salvar a senha. O
  contexto de envio (`useFormSubmit`) fica só em `form-submit-context.ts`, que as duas versões
  importam. `PasswordField` (`password-field.tsx`): `secureToggle` e "go" envia o formulário.
  `TextField` com rótulo visível e anunciado, `description` (ajuda embaixo, trocada pelo erro), erro
  embaixo (o `accessibilityHint` é o erro ou a ajuda) e
  `secureToggle` ("Mostrar senha"), que fixa `autoCorrect={false}`, `autoCapitalize="none"` e
  `spellCheck={false}`. `SubmitButton` (`busy`/`disabled` no `accessibilityState`, altura mínima
  48; `destructive` troca o fundo `colors.tint` por `colors.danger`, 0018) e `FormAlert` (`accessibilityRole="alert"`; no iOS também
  `AccessibilityInfo.announceForAccessibility`, porque o VoiceOver não tem live region; `tone`
  `error`, o padrão, em `colors.danger`, ou `info`, em `colors.label`, para avisos como o do
  "Esqueci a senha", com o mesmo papel e anúncio). Com a
  senha visível, o Android usa `keyboardType="visible-password"`. Sem `requestSubmit` (Safari < 16),
  o formulário web chama o envio direto. `CheckboxField` é um `Pressable` com
  `accessibilityRole="checkbox"` (no web, `role="checkbox"` com `aria-checked`, Tab e Enter), sem
  `@expo/ui`; o erro sai com `role="alert"`. O `react-native-web` só aceita espaço em
  `role="button"`: a caixa e os cartões de papel recebem `onKeyDown` só no web
  (`components/space-key.ts`, espaço com `preventDefault`). Dicas de preenchimento: e-mail sempre
  `autoComplete="username"`/`textContentType="username"`; senha do login `current-password`, do
  cadastro e da nova senha `new-password`/`newPassword` com `passwordRules` (8 a 128), com o texto
  do erro em `features/auth/password-messages.ts` (`newPasswordMessage`, dos dois formulários); o
  aviso "salvar senha" ligado ao domínio no iOS/Android é do 0032.
- **Cadastro** (`src/features/auth/signup-screen.tsx`): tipo de conta em cartões de rádio
  (`role-choice.tsx`, nenhum marcado, ordem fixa), e-mail, senha e aceite dos termos com a versão
  (`features/legal/terms-version.ts`) e o link "Ler os termos". Valida com o `signupRequestSchema`;
  o primeiro erro na ordem da tela recebe o foco (e-mail/senha) ou é anunciado (papel/termos; no web,
  foco no primeiro cartão ou na caixa). `409 email_taken` mostra "Ir para o login"
  (`<Link dismissTo>`) e "Esqueci a senha" (0016); editar o e-mail tira o alerta e os dois links.
- **Esqueci a senha** (0016; `features/auth/forgot-password-screen.tsx`, rota `/forgot-password` no
  `(auth)`): aberta pelo link "Esqueci a senha" do login (abaixo da senha) e do `email_taken` do
  cadastro, sem `params` (o e-mail digitado lá não vai junto). Pede o link com
  `requestPasswordReset` (`POST /auth/password-reset/request`, sempre `202`); o aviso é o mesmo
  com ou sem conta. Um `FormAlert` só: o erro do envio vence o aviso do último `202` (`tone`
  `info`). Depois do `202`, "Enviar de novo" fica desligado 60 s enquanto o campo for o mesmo
  e-mail normalizado (`emailSchema`); outro e-mail religa na hora, e editar não religa um
  `429`/`503`.
- **Envio** (`src/hooks/use-submit.ts`): `useSubmit()` faz um envio por vez (ref, não só estado) e
  nunca repete sozinho; `429` desliga o botão pelo `Retry-After` (60 s sem o header) e limpa a
  mensagem ao religar; `503` desliga por `max(Retry-After, 1)` s e a mensagem fica. Antes, a tela
  valida com o schema do `shared` (`fieldErrorsFrom` com o mapa de textos do formulário, em
  `src/api/field-errors.ts`; não gasta tentativa). O texto do erro vem de `messageForError`
  (`src/api/error-messages.ts`, `switch` exaustivo nos códigos; `{wait}` = `formatRetryAfter`, com o
  `Retry-After` limitado a 24 h). Formulários que respondem `AuthResponse` (login, cadastro, nova
  senha do 0015) usam `useAuthSubmit()` (`src/features/auth/use-auth-submit.ts`): `submitAndSignIn`
  grava a sessão dentro do envio (o botão fica ocupado até gravar) e devolve `skipped`, `signedIn`,
  `storeFailed` (texto `STORE_FAILED`, limpo no próximo envio) ou `failed`. `withoutField` limpa só o
  erro do campo editado. **Espera depois de um sucesso** (`src/hooks/use-resend-cooldown.ts`, 0016):
  `useResendCooldown()` desliga por `RESEND_COOLDOWN_SECONDS` (60 s) depois de um `202`, separado
  do `useSubmit` (que só desliga por erro); `isCoolingDown()` é uma ref para o envio, e a tela
  decide a qual e-mail a espera vale (só desliga quando o campo é o mesmo e-mail normalizado). A
  espera vive na montagem da tela; o limite de verdade é o da API. O 0017 reusa o hook.
  `resendAgainText(coolingDown)`, ao lado, é o fim dos avisos de envio ("Você pode pedir de novo em
  1 minuto." ou, quando a espera acaba, "Não chegou? Você pode pedir de novo.", que faz o segundo
  envio ser anunciado de novo).
- **Tokens** (`src/theme.ts`): `colors` com o `Color` do `expo-router` (`Color.ios.*`,
  `Color.android.dynamic.*`, hex no web), `spacing`, `radius`, `type` e `FORM_MAX_WIDTH`.
- **Testes:** jest-expo para todo o app, inclusive a lógica pura (um runner por pacote); Vitest
  continua no `shared` e na API. `jest.setup.ts` define `EXPO_PUBLIC_API_URL`. Dois projetos jest
  em `apps/mobile/package.json`, rodados **um de cada vez** (`pnpm test` roda `native` e depois
  `web`; `pnpm test:web` só o `web`; 8 GB de RAM): `native` (preset `jest-expo`, iOS) com tudo menos
  `*.web.test.ts(x)`, e `web` (preset `jest-expo/web`, jsdom com `StorageEvent`,
  `PageTransitionEvent`, `window` e armazenamento do navegador de verdade) só com
  `src/**/*.web.test.ts(x)` e `src/**/*.test.web.ts(x)` (os dois nomes; o `native` não casa com o
  segundo). Nos testes `web` o relógio é real (`jest.useRealTimers()` no `beforeEach`: o jsdom
  dispara o `storage` num timer do próprio Node, fora do relógio falso) e a espera é por
  **condição** (`waitFor` ou um `waitForState(store, predicado)` com limite de 1 s); uma espera fixa
  curta só antes de afirmar uma **ausência**, e depois de uma presença esperada. Exceção: o
  `link-token.web.test.ts` usa timers falsos, porque o jsdom dispara o `popstate` e o `hashchange`
  de uma navegação de fragmento num `setTimeout(0)` da janela (`jest.advanceTimersByTime(0)`), e
  ouve o `popstate` pelo `browserHistoryAdapter` do roteador (caminho interno, de propósito). A **outra aba** é
  um `iframe` sem `src`: outra janela da mesma origem, com o mesmo armazenamento e o `storage` das
  escritas da principal (e vice-versa); criado por caso e removido no `afterEach`. No `web` a
  Testing Library de React Native **não desenha nada** (ela não desenha sobre o `react-native-web`
  no jsdom: "Text strings must be rendered within a `<Text>`"); o `waitFor` dela entra só como
  espera. No `native`, os arquivos `.web.ts(x)` são importados pelo caminho explícito: o
  `form-screen.web.tsx` tem `form-screen-web.test.tsx` (sem DOM, o caso do Safari sem
  `requestSubmit`); o `<form>` de verdade só tem teste manual. Fakes de sessão em memória
  (`memorySession` com falhas, escrita segurada, `holdNextRead()` que segura só a próxima leitura e
  responde com o valor de quando ela começou, e contadores de leituras; `memoryOwner`) num arquivo
  só: `src/test/memory-session.ts`. Com `{ tabs: true }` ganha a **outra aba** em memória:
  `tabSync`, `listenerCount()` e `otherTab.write/clear/notify` (muda a memória sem passar pelo
  `storage` desta aba e avisa, como o navegador; mesmo valor não avisa; `{ notify: false }` adia
  até `notify()`, que também faz o papel do `pageshow`). Telas pelas rotas de verdade:
  `src/test/render-with-auth.tsx` (`createTestStore` em memória com `fetch` roteirizado, e
  `{ tabs: true }` para ouvir a outra aba; o `afterEach` faz `dispose` de todos os stores criados;
  `renderWithAuth` com `<AppRoot store>` como `_layout` no `renderRouter`; `routes` acrescenta rotas
  de teste, como componente ou como módulo `{ default, unstable_settings }`, para um grupo com
  `anchor`). O `renderRouter` liga
  timers falsos: os testes esperam com `flush()`/`advance(ms)`, chamam o store de fora da tela com
  `fromOutside()`, e o `afterEach` volta aos timers reais. Telas de link: `src/test/link-capture.ts`
  (`captureLink(path, token)` sobre o `linkTokens` do app, dentro de `act`; importar o arquivo
  registra o `afterEach` que esquece os tokens, porque o `linkTokens` sobrevive entre os testes).
  Primeiro plano: `src/test/app-state.ts` (`captureAppState()`, chamado antes de renderizar: limpa
  o mock do `AppState.addEventListener` do preset, já que o projeto não tem `clearMocks`, e devolve
  `emit(state)` e o `remove` de cada assinatura). Releituras são medidas **pela diferença**: o
  `hydrate` já manda um `GET /auth/me`, então o teste guarda `n` antes do gatilho, espera `n + 1` e
  responde o último pedido (um `script` feito antes do gatilho não prova nada). Uma regra de direção
  no `entry.test.ts`: nenhum arquivo de `src/api/` importa de `src/links/` (0017).

## CI

GitHub Actions (`.github/workflows/ci.yml`), em cada push na `main` e em cada PR, com dois jobs em
paralelo:

- **`check`**: `pnpm check` (Biome, typecheck e testes unitários), **sem banco** no job. Prova que os
  testes unitários não dependem do Postgres.
- **`db`** (Postgres 17, igual ao `docker-compose.yml`): migrations commitadas são append-only;
  `schema.ts` e migrations em sincronia; journal em ordem (`idx` sequencial e `when` estritamente
  crescente, mais `drizzle-kit check`); `pnpm db:migrate` duas vezes e contagem de
  `drizzle.__drizzle_migrations` igual às entradas do journal; `pnpm test:db`. O `DATABASE_URL` existe
  **só** nos dois passos `db:migrate`; o `test:db` roda sem `.env` e sem `DATABASE_URL`.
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

## Por que não as alternativas

- **Flutter / Kotlin / Swift:** exigem aprender outra linguagem; a revisão de código ficaria mais difícil para você.
- **Capacitor / PWA:** rastreio em segundo plano e geofence são frágeis.
- **React Native "puro" (sem Expo):** exigiria Xcode/Android Studio locais.

## Pendências

- **Biblioteca de localização em segundo plano:** o 0027 usa `expo-location` (grátis); se o teste em
  aparelho mostrar falhas (o "battery killer" dos fabricantes), reavaliar
  `react-native-background-geolocation` (paga no Android).

## Pontos de atenção

- **Expo Go** não roda GPS em segundo plano; para isso use o _development build_ (via EAS).
- **Lojas:** Apple e Google revisam o uso de localização em segundo plano; precisa de texto de consentimento e política de privacidade (seção 13).
- Contas de desenvolvedor: Apple (US$ 99/ano) e Google Play (US$ 25, uma vez).
- Preços em `RULES` são **padrão para cargas novas**; cada carga deve gravar seu preço ao ser criada.

## Estrutura

```
apps/mobile/src
  app/            só rotas (arquivos finos que apontam para features); grupos (auth) e (app)
  entry.ts        entrada do app (main): captura o token dos links antes do expo-router
  links/          token dos links do e-mail (boot: só importam o shared) e módulo das telas de link
  navigation/     raiz do app (AppRoot), guardas por estado e a pilha por conta
  components/     componentes reutilizáveis de formulário e de página (FormScreen, ContentPage…)
  hooks/          hooks reutilizáveis (useSubmit, useResendCooldown)
  features/       uma pasta por domínio (auth, home, legal, load, tracking, receipt…)
  api/            cliente tipado, rotas e mensagens de erro
  test/           só para testes (render-with-auth)
apps/api/src
  auth/           contas, sessões, recuperação de senha, tokens de e-mail, limite de tentativas,
                  guarda global e marcas de acesso
  common/         filtro de erros, pipe do Zod, leitura de erros do banco e semáforo
  config/         validação do env
  loads/          rotas de carga, pagamento, encerramento e as rotinas de prazo da carga
  places/         busca de endereço (porta Geocoder)
  payments/       dinheiro: porta PixProvider, cobranças Pix, crédito e sua conferência
  mail/           interface Mailer e transportes de dev/teste (console, memória); link do app
  db/             conexão (DatabaseService), schema e seus testes de integração
  health/         um módulo Nest por domínio
  test/           só testes: app de teste (createTestApp) e fixtures (fora do build)
apps/api/drizzle  migrations SQL: revise antes do commit; nunca edite depois
packages/shared   regras de negócio, formatação e validações compartilhadas
docs/             decisões e documentação
```
