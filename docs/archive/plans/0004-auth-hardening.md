# 0004 — Contas (API): limite de tentativas e teto do hash de senha

- **Status:** commitado
- **Branch:** feat/auth-hardening (empilhada sobre `feat/accounts`; o PR aponta para ela até o 0003 entrar
  na `main`). Arquivo e branch renomeados de `auth-recovery` para `auth-hardening` quando a recuperação
  de senha foi para o 0005 (ver "Divisão").
- **Regras:** 11 (limite de tentativas de login), 3 (contas; cadastro aberto, enumeração de e-mail
  mitigada), 2.6 e 13 (privacidade: nenhuma chave de limite guarda e-mail ou IP em claro nem é
  revertível sem segredo; nada de dado pessoal em log; contrato de exclusão do 0003).

## Objetivo

Ainda não há tela (as telas são o 0007). O que muda é a API, que passa a aguentar o mundo aberto: é
este plano que destrava o item "Plano 0004 entregue" dos "Pré-requisitos do primeiro deploy"
(`docs/MVP.md`).

- **A senha do motorista e do embarcador não cai por força bruta.** Depois de 10 tentativas erradas
  num mesmo e-mail, a partir do mesmo IP, em 15 minutos, a API responde "muitas tentativas, tente de
  novo em N minutos" até a janela acabar, sem nem calcular o hash. Um ataque distribuído (muitos IPs
  contra o mesmo e-mail) esbarra num teto por e-mail de 100 tentativas por hora.
- **Ninguém bloqueia a conta de outra pessoa com 10 requisições.** O freio de força bruta é por e-mail
  **e** IP: quem erra de propósito a senha de um motorista bloqueia só o próprio IP. Para trancar a
  conta de verdade, o atacante precisa passar do teto por e-mail, o que exige muitos IPs.
- **Motoristas atrás do mesmo IP de operadora (CGNAT) não se atrapalham.** O limite por IP (50 em 15
  minutos) conta só as tentativas **erradas**: 51 motoristas entrando com a senha certa pela mesma saída
  de CGNAT na troca de turno entram todos. O cadastro aceita 30 por IP por hora (dia de divulgação).
- **Quem acerta a senha zera o contador do próprio e-mail:** o motorista que errou duas vezes e acertou
  na terceira não carrega as erradas.
- **O app sabe quanto esperar.** Toda resposta de limite traz `429 { code: "too_many_attempts" }` e o
  header `Retry-After` em segundos; o 0007 mostra "Tente de novo em 12 minutos" sem adivinhar.
- **A API não cai com uma rajada de login.** O hash de senha (Argon2id, ~19 MiB cada) passa a ter um
  teto de 2 cálculos simultâneos e uma fila de 16. Além disso, a resposta é `503 service_unavailable`
  com `Retry-After: 1` na hora, em vez de memória e threads do libuv presas e `/health` lento. Esse
  `503` **não gasta** tentativa: o motorista que repete o login numa rajada não acaba em `429`.
- **O IP do limite é o do cliente, não o do proxy**, com `TRUST_PROXY` explícito (IPs/CIDRs do proxy ou
  `loopback`/`linklocal`/`uniquelocal`); número de saltos e `true` são recusados no boot, porque no
  Fastify instalado o primeiro é ignorado e o segundo deixa o cliente escolher o próprio IP.

**Como saberemos que deu certo:** os testes do "Plano de testes" passam em `pnpm check` e
`pnpm test:db`: a 11ª tentativa num e-mail pelo mesmo IP dá `429` com `Retry-After` e não chama o hash,
**mesmo com a senha certa**; 9 erradas e a 10ª certa entram; 12 tentativas simultâneas na mesma chave
liberam exatamente 10; 51 logins certos do mesmo IP não dão `429`; o 3º hash simultâneo espera e o 19º
recebe `503` sem gastar vaga; um `X-Forwarded-For` falso não muda o IP contado; e nenhuma linha de
`auth_throttles` contém o e-mail, o IP ou o `sha256` deles.

## Fora de escopo

- **Recuperação de senha e verificação de e-mail** (regra 3), com a interface `Mailer` e a tabela
  `email_tokens`: plano **0005** (ver "Divisão"). Ele reaproveita o `ThrottleService` deste plano.
- **CORS (`CORS_ORIGINS`, `configureApp`) e `frameworkErrors`** (URL malformada → `400 bad_request`,
  testes de `413`/`text/plain`/URL/`414`): saíram deste plano na consolidação das revisões para o PR
  caber (ver "Divisão") e vão para o **0005**, que os entrega antes das telas do 0007.
- **Excluir conta:** 0006. **Telas:** 0007 (inclusive a mensagem do `429` e do `503`).
- **Limite de códigos errados** (5.2, "muitos códigos errados seguidos bloqueiam a conta do motorista"):
  plano **0009**, que acrescenta um escopo ao mesmo `ThrottleService` (migration do check de escopos).
- **CAPTCHA, aviso por e-mail de "muitas tentativas na sua conta", bloqueio por aparelho** (11):
  fora do MVP (o bloqueio por aparelho já está em "Fora do MVP").
- **Redis ou limite distribuído em memória:** o contador fica no Postgres (pré-aprovado). O semáforo
  do hash é **por processo**, de propósito: protege a memória e as threads daquele processo.
- **HTTPS/HSTS, headers de segurança (helmet), `UV_THREADPOOL_SIZE`:** do plano do deploy
  (pré-requisitos no `docs/MVP.md`).
- **Expurgo agendado de sessões vencidas:** continua nas rotinas (**0015**). As linhas vencidas de
  `auth_throttles` são apagadas aqui mesmo (ver "Banco"), porque o contrato de exclusão depende disso.

## Divisão

O 0003 estimou o 0004 em ~900 linhas e pediu que ele reavaliasse a própria divisão. O escopo original
(com recuperação de senha e verificação de e-mail) passava de **~1.900 linhas** e misturava dois
assuntos: **proteger as rotas públicas que já existem** e **criar dois fluxos novos com envio de
e-mail**. A primeira divisão tirou o e-mail. Depois, a consolidação das três revisões acrescentou ~500
linhas ao 0004 (quatro escopos, HMAC, devolução de vaga, expurgo agendado, guarda de testes, testes de
ordem e de borda), o que o levaria a ~1.670. Para ficar perto do teto de ~1.300 combinado, **CORS e
`frameworkErrors`** (bloco coeso de "superfície HTTP do app", ~280 linhas com testes) foram para o 0005.
Renumeração e descrições já atualizadas em `docs/MVP.md`, "Ordem dos planos".

| Plano    | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Estimativa |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0004** | **Este plano.** Tabela `auth_throttles` (chave HMAC por escopo, expiração curta, expurgo agendado) e `ThrottleService` no Postgres: login por IP (só falhas contam), por e-mail + IP e por e-mail (teto alto), cadastro por IP; `429 too_many_attempts` com `Retry-After`. Semáforo do hash (`503`, com devolução das vagas). `readBootEnv` (validação única do env cru) e `createFastifyAdapter()` (com `trustProxy`) usados pelo `main.ts` e pelo `test-app.ts`. `TRUST_PROXY` e `THROTTLE_KEY_SECRET` no env. Guarda de testes contra o IP padrão do `inject`. Pré-requisitos de deploy: log do Postgres sem parâmetros, verificação do IP do cliente atrás do proxy, `UV_THREADPOOL_SIZE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ~1.390     |
| 0005     | Interface `Mailer` com `ConsoleMailer` (dev, só fora de produção) e `MemoryMailer` (testes). Tabela `email_tokens` (`purpose` `password_reset` / `email_verification`, `token_hash` = `sha256` hex, `expires_at`, `used_at`; token opaco de 32 bytes, uso único por `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING`). Rotas `POST /auth/password-reset/request` (sempre `202`; escopos novos no `ThrottleService`), `POST /auth/password-reset/confirm` (troca o hash, **apaga todas as sessões**, marca o e-mail como verificado, zera `login_email` e o `login_email_ip` do IP da requisição e **devolve uma sessão nova (`AuthResponse`)**, para que um atacante que bloqueia o login da vítima não a tranque de novo depois da troca), `POST /auth/email-verification/request` (`@AnyRole`) e `…/confirm`. Link com o token no fragmento (`#token=`). **Vindo do 0004:** `configureApp()` com CORS (`CORS_ORIGINS`, forma canônica, `https` em produção, app de teste com lista vazia sem `OPTIONS *`), `frameworkErrors` no `createFastifyAdapter` (`handleFrameworkError` exportado; URL malformada → `400`, `414`, `500` sem a URL no log) e testes de integração de `413` e `text/plain`. Se passar de ~1.300 linhas, o 0005 divide de novo (CORS/`frameworkErrors` num PR próprio). | ~1.080     |

**Por que este corte:** o 0004 fecha o que a regra 11 exige antes do primeiro deploy (limite de
tentativas e teto do hash), e tudo nele é do mesmo domínio: proteger login e cadastro. O IP do limite
depende do `trustProxy` do adaptador, por isso o `createFastifyAdapter` nasce aqui (só com `trustProxy`)
e o 0005 acrescenta o `frameworkErrors` nele. CORS e `frameworkErrors` não dependem do limite nem o
limite deles. Cortar mais (por exemplo, o semáforo) deixaria a devolução de vaga no `503` sem o erro
que a dispara. Padrão: **um PR em dois commits** (Em aberto 9).

1. Commit 1, **base** (~560): `load-env.ts`, `app-setup.ts` (`readBootEnv`, `createFastifyAdapter`),
   env (`TRUST_PROXY`, `THROTTLE_KEY_SECRET`), semáforo, `TooManyAttemptsException`/`CapacityExceededError`
   no filtro, `test-app.ts` com override de env, testes unit correspondentes.
2. Commit 2, **limite de tentativas** (~830): `auth_throttles`, `throttle-key.ts`, `ThrottleService`,
   login e cadastro com limite, fixtures, guarda do `teardown`, `throttle.*spec.ts`, `auth.int-spec.ts`,
   docs.

**Contrato de exclusão de conta** (critério do 0003: toda tabela ou coluna com dado pessoal):

| Tabela           | Na exclusão                                                                                                                                                                                                                                                                                                                                                                                         | Plano       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `auth_throttles` | o 0006 chama `ThrottleService.clear("login_email", …)` e `clear("login_email_ip", …)` com o e-mail e o IP da própria requisição de exclusão (apaga na hora). As demais linhas (`login_email_ip` de outros IPs, escopos de IP) não têm FK nem valor em claro (HMAC com segredo) e são apagadas pelo expurgo agendado em até janela + 10 min (25 min para `login_email_ip`, 70 min para `signup_ip`). | 0004 / 0006 |
| `email_tokens`   | apagados                                                                                                                                                                                                                                                                                                                                                                                            | 0005        |

## Solução

### Decisões de base (e por quê)

1. **Contador no Postgres, janela fixa, um `UPSERT` atômico** (regra 11; pré-aprovado: sem Redis). Cada
   tentativa **primeiro consome** uma vaga e só depois roda o hash. Assim, 100 pedidos simultâneos não
   passam todos pela checagem antes do primeiro erro ser gravado (o "checar e depois incrementar"
   teria essa corrida). O `INSERT … ON CONFLICT DO UPDATE` é atômico por linha. A janela começa na
   primeira tentativa e vale `windowMinutes`; quando vence, a próxima tentativa abre uma janela nova.
   Todo prazo usa **só o relógio do banco** (`now()` + `make_interval`), como as sessões (STACK.md).
   Janela fixa e não deslizante: na virada, alguém pode fazer até 2× o limite seguido; aceitável com
   esses números (Em aberto 4).
2. **Chave = `HMAC-SHA256(THROTTLE_KEY_SECRET, scope + "\0" + valor normalizado)`, em hex minúsculo**
   (2.6; contrato de exclusão; achado 4 de `security-privacy`). `sha256` sem segredo não esconderia o
   IP (2^32 IPv4 se revertem em segundos) nem os e-mails tentados sem conta. O escopo dentro do HMAC
   impede ligar as linhas de `login_ip` e `signup_ip` do mesmo cliente. Girar o segredo é trocar o
   valor: os contadores recomeçam, sem migration (as linhas vivem no máximo ~70 min). Normalização: o
   e-mail já vem do `emailSchema`; o IP passa por `ipThrottleKey` (IPv4 como está; `::ffff:1.2.3.4` →
   `1.2.3.4`; IPv6 → **prefixo /64**, porque quem tem um IPv6 normalmente controla o /64 inteiro); o
   escopo `login_email_ip` usa `email + "\0" + ipThrottleKey(ip)`. Valor que não é IP (não deveria
   acontecer) vira o balde fixo `"invalid"`, compartilhado e por isso restritivo, e o serviço loga só o
   fato, sem o valor (achado 6 de `security-privacy`).
3. **Escopos e números** (regra 11 não fixa números; padrões `[A CONFIRMAR]`, Em aberto 1; critério:
   CGNAT das operadoras móveis, achado 3 de `security-privacy`), em `auth/auth.constants.ts`:

   | Escopo           | Chave             | Limite | Janela | No login certo                    |
   | ---------------- | ----------------- | ------ | ------ | --------------------------------- |
   | `login_ip`       | IP (/64 no v6)    | 50     | 15 min | devolve a vaga (só falhas contam) |
   | `login_email_ip` | e-mail + IP (/64) | 10     | 15 min | zera (apaga a linha)              |
   | `login_email`    | e-mail            | 100    | 60 min | zera (apaga a linha)              |
   | `signup_ip`      | IP (/64 no v6)    | 30     | 60 min | — (todo cadastro conta)           |

   `login_email_ip` é o freio de força bruta e atinge só o IP de quem tenta: bloquear a conta de outra
   pessoa deixa de custar 10 requisições por 15 min de um IP só (achado 2 de `security-privacy`).
   `login_email` é o teto contra ataque distribuído, alcançável só com muitos IPs. Os dois contam
   e-mails que existem e que não existem do mesmo jeito: o `429` não revela se a conta existe. O
   `login_ip` devolve a vaga no sucesso (`refund`), e não a zera: quem tem conta não limpa as falhas do
   IP a cada acerto.
4. **Ordem e devolução de vagas.**
   - **Login:** validação do corpo (pipe; corpo inválido não consome vaga) → `hit(login_ip)` →
     `hit(login_email_ip)` → `hit(login_email)` → hash (com semáforo). Um `429` em um escopo não chega
     aos seguintes: um IP já bloqueado não consome o `login_email` das vítimas que tenta. No **sucesso**:
     `refund(login_ip)`, `clear(login_email_ip)`, `clear(login_email)`. Na **senha errada** (`401`): nada
     é devolvido.
   - **Cadastro:** pipe → `hit(signup_ip)` → termos → hash. Todo cadastro conta, inclusive o que termina
     em `409 email_taken` (é ele que o limite quer conter) e em `409 terms_outdated`.
   - **`CapacityExceededError` (`503`)**, nos dois fluxos: `refund` de cada escopo já consumido naquela
     requisição e o erro é relançado (achado 2 de `workaround`). A tentativa recusada por capacidade não
     testou senha nenhuma; contá-la levaria a `429` quem só repetiu numa rajada.
   - O `429` sai antes do hash: tentativa bloqueada não gasta CPU (ainda grava um `UPDATE` na linha; ver
     achado 5 de `workaround`).
5. **Teto do hash por processo: semáforo de 2 com fila de 16** (achado do 0003, movido para cá). O
   libuv tem 4 threads e elas também servem DNS e `fs`; 2 hashes de ~19 MiB deixam 2 livres e limitam a
   memória de hash a ~38 MiB. Fila cheia → `CapacityExceededError` → `503 service_unavailable` com
   `Retry-After: 1`. Espera máxima da fila ≈ 16 × 23 ms / 2 ≈ 190 ms no M2. O semáforo fica em
   `password.ts` (envolve `derive`), então cobre cadastro, login, o hash fictício e o 0005 sem que
   ninguém precise lembrar. O `derive` chama `hashLimiter.run(...)` **pelo objeto exportado** (nada de
   referência desestruturada ou `bind`), para o espião dos testes alcançá-lo. Hash recusado sem cálculo
   (formato inválido) não ocupa vaga. O `getDummyHash()` passa a ser aquecido no boot
   (`AuthService.onModuleInit`, achado da auditoria do 0003). Subir o teto depende de
   `UV_THREADPOOL_SIZE`, que é do deploy (Em aberto 5).
6. **Erros "retentáveis" carregam o `Retry-After` até o filtro.** `TooManyAttemptsException` (429) e
   `CapacityExceededError` (503) levam os segundos; o `SafeExceptionFilter` põe o header. O `503` de
   capacidade **não é logado** (descarte de carga esperado; logar cada um inundaria o log numa rajada),
   como o `4xx`. Qualquer outro `5xx` continua logado pela lista branca do 0003.
7. **Env validado uma vez, a partir do valor cru** (achado 3 de `workaround` e 1 de `testability`). Hoje
   o `ConfigModule.forRoot` lê o `.env` de forma assíncrona e copia valores transformados de volta para o
   `process.env`; esperar por ele no `main.ts` faria um env inválido morrer por `unhandledRejection`, sem
   a mensagem do `validateEnv`. Novo desenho:
   - `src/load-env.ts`, módulo de efeito importado **logo depois** de `reflect-metadata` no `main.ts`
     (antes do `AppModule`, cuja avaliação dispara o `forRoot`): `if (existsSync(".env"))
     process.loadEnvFile(".env")` (Node 26, `.nvmrc`). Os testes não passam por ele (o `test.env` do
     Vitest define tudo).
   - `readBootEnv(raw: Record<string, string | undefined>): Env` em `app-setup.ts`: função pura que
     chama `validateEnv(raw)` e é a única porta de entrada do env no boot (`main.ts` e `test-app.ts`).
   - `AppModule`: `ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv })`.
     Ele vê o mesmo env cru e não sobrescreve chaves existentes. Some o `envVariablesLoaded` e o teste
     de "reparse idempotente".
8. **Um ponto só de configuração do Fastify, usado pela produção e pelos testes.** `trustProxy` é opção
   do **construtor** do Fastify: `createFastifyAdapter(env: Pick<Env, "TRUST_PROXY">)` em `app-setup.ts`.
   O 0005 acrescenta ali o `frameworkErrors` e cria o `configureApp` (CORS).
9. **`TRUST_PROXY`: só `false` ou lista** (achado 1 de `security-privacy`). No Fastify instalado
   (`fastify@5.12.8/lib/request.js:53-57`), `trustProxy` numérico desliga a leitura do `X-Forwarded-For`
   de propósito: `request.ip` vira sempre o IP do proxy e **todos os clientes cairiam no mesmo
   contador**. Valores aceitos: `false` (padrão; `request.ip` = socket) ou uma lista separada por vírgula
   de IPs, CIDRs e dos nomes que o `@fastify/proxy-addr` expande (`loopback`, `linklocal`,
   `uniquelocal`; o proxy de PaaS costuma ter IP privado dinâmico). Número e `true` (qualquer cliente
   escolheria o próprio IP) são recusados com mensagem que explica o porquê. O deploy confere que a
   linha `login_ip` gravada é a do IP do cliente (pré-requisito no `docs/MVP.md`).

### Banco

Uma migration gerada: `0004_auth_throttles.sql` (`pnpm db:generate --name auth_throttles`). Tabela
nova, sem cuidado de lock (STACK.md).

#### `auth_throttles` (11)

| Coluna       | Tipo                                                    |
| ------------ | ------------------------------------------------------- |
| `scope`      | text not null, enum `THROTTLE_SCOPES`                   |
| `key_hash`   | text not null; HMAC-SHA256 em hex minúsculo (decisão 2) |
| `attempts`   | integer not null                                        |
| `expires_at` | timestamptz not null; fim da janela                     |

| Nome                             | Regra                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| `auth_throttles_pk`              | chave primária `(scope, key_hash)`                                                     |
| `auth_throttles_scope_valid`     | `scope in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip')` (`inlineParams`) |
| `auth_throttles_key_hash_format` | `key_hash ~ '^[0-9a-f]{64}$'` (o e-mail ou o IP puro nunca casam)                      |
| `auth_throttles_attempts_valid`  | `attempts >= 1`                                                                        |
| `auth_throttles_expires_idx`     | índice em `expires_at` (expurgo)                                                       |

Sem FK para `users` (a chave não identifica conta) e sem `created_at` (minimização: a linha só precisa
do fim da janela). `THROTTLE_SCOPES` fica no `schema.ts` com comentário apontando para
`THROTTLE_RULES` em `auth/auth.constants.ts`; o `schema.int-spec.ts` compara as duas listas (mesma
regra do 0001 para papéis). Escopos novos (0005, 0009) trocam o check por migration.

**`hit`**, um comando só:

```sql
INSERT INTO auth_throttles (scope, key_hash, attempts, expires_at)
VALUES ($scope, $keyHash, 1, now() + make_interval(mins => $window))
ON CONFLICT (scope, key_hash) DO UPDATE SET
  attempts   = CASE WHEN auth_throttles.expires_at <= now() THEN 1
                    ELSE least(auth_throttles.attempts + 1, $limit + 1) END,
  expires_at = CASE WHEN auth_throttles.expires_at <= now()
                    THEN now() + make_interval(mins => $window)
                    ELSE auth_throttles.expires_at END
RETURNING attempts,
          greatest(1, ceil(extract(epoch FROM expires_at - now())))::int AS retry_after_seconds;
```

`least(…, limit + 1)` impede o contador de crescer sem fim durante uma rajada. `attempts > limit` →
`TooManyAttemptsException(retry_after_seconds)`. Uma tentativa bloqueada **não** estende a janela.

**`refund`**, um comando só (os dois ramos são exclusivos e veem o mesmo snapshot):

```sql
WITH gone AS (
  DELETE FROM auth_throttles
  WHERE scope = $scope AND key_hash = $keyHash AND attempts = 1
)
UPDATE auth_throttles SET attempts = attempts - 1
WHERE scope = $scope AND key_hash = $keyHash AND attempts > 1 AND expires_at > now();
```

Linha vencida não é tocada (a janela nova já não deve nada). **`clear`**: `DELETE … WHERE scope = $scope
AND key_hash = $keyHash`.

**Expurgo fora do caminho da requisição** (achado 1 de `workaround`, 9 de `testability`).
`ThrottleService.purgeExpired()` roda `DELETE FROM auth_throttles WHERE expires_at < now()`. O
serviço implementa:

- `onModuleInit`: `await this.purgeExpired()` (processo novo limpa o que ficou) e agenda
  `setInterval(() => this.runScheduledPurge(), THROTTLE_PURGE_EVERY_MS).unref()` (10 min). O
  `runScheduledPurge` guarda a promessa em andamento e pega o erro, logando com `describeError` (nunca
  derruba o processo).
- `beforeApplicationShutdown`: `clearInterval` e `await` da promessa em andamento. É o
  `beforeApplicationShutdown`, e não o `onApplicationShutdown`, porque o Nest roda todos os `before…`
  antes do `onApplicationShutdown` do `DatabaseService`, que fecha o pool.

O intervalo usa o relógio do Node porque é só agendamento, não prazo de negócio (a regra "só o relógio
do banco" vale para prazos; registrado no STACK.md). Com isso, uma linha vive no máximo janela + 10 min
enquanto houver processo, e um processo novo limpa no boot. As rotinas do 0015 podem assumir o
agendamento depois.

### Contratos em `packages/shared`

- `src/errors.ts`: `API_ERROR_CODES` ganha `too_many_attempts` (o comentário que já anuncia isso
  passa a citar "0005 e 0009 acrescentam os seus").
- Nada mais muda no `shared`: os limites são da API; o app só lê `code` e `Retry-After`.

### Endpoints

Nenhuma rota nova. Mudam as respostas de erro:

| Rota                | Erros novos                                                                           |
| ------------------- | ------------------------------------------------------------------------------------- |
| `POST /auth/signup` | `429 too_many_attempts` + `Retry-After`; `503 service_unavailable` + `Retry-After: 1` |
| `POST /auth/login`  | `429 too_many_attempts` + `Retry-After`; `503 service_unavailable` + `Retry-After: 1` |

O `AuthController` recebe o IP com `@Ip()` (no Fastify é `request.ip`, que respeita o `trustProxy`) e
o passa para `AuthService.signup(input, ip)` e `AuthService.login(input, ip)`.

### Módulos e arquivos de produção

- **`load-env.ts`** (novo): decisão 7.
- **`app-setup.ts`** (novo, raiz de `src/`): `readBootEnv(raw)` (decisão 7) e
  `createFastifyAdapter(env: Pick<Env, "TRUST_PROXY">): FastifyAdapter` = `new FastifyAdapter({
  trustProxy: env.TRUST_PROXY })` (decisão 8).
- **`main.ts`:** `import "./load-env.js"` logo após `reflect-metadata`; `const env =
  readBootEnv(process.env)`; `NestFactory.create(AppModule, createFastifyAdapter(env))`;
  `enableShutdownHooks()` (fica só aqui); `listen(env.PORT, "0.0.0.0")`.
- **`app.module.ts`:** `ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate:
  validateEnv })`.
- **`config/env.ts`:**
  - `TRUST_PROXY`: padrão `"false"` → `false`; senão lista separada por vírgula (itens com `trim`, vazios
    descartados, pelo menos um), cada item um IP (`net.isIP`), um CIDR (IP + `/` + prefixo dentro do
    tamanho da família) ou `loopback`/`linklocal`/`uniquelocal` → `string[]` (o Fastify aceita array).
    `"true"` e qualquer inteiro → recusados com mensagem que explica o porquê (decisão 9), sem ecoar
    outros valores.
  - `THROTTLE_KEY_SECRET`: obrigatório, `string` com pelo menos 32 caracteres (mensagem sugere `openssl
    rand -base64 32`), em todos os ambientes. O valor nunca aparece na mensagem de erro.
  - Comentário 0015 → 0016.
- **`common/concurrency-limiter.ts`:** `ConcurrencyLimiter(max, maxQueue)` com `run<T>(task): Promise<T>`;
  vaga passada direto para o próximo da fila (FIFO) ao terminar; vaga liberada também quando a tarefa
  lança. Fila cheia → `throw new CapacityExceededError()`.
- **`common/http-errors.ts`:** `TooManyAttemptsException extends HttpException` (429, corpo `{ code:
  "too_many_attempts" }`, `retryAfterSeconds`) e `CapacityExceededError extends Error` (sem HTTP; quem
  o transforma em `503` é o filtro, para o `password.ts` continuar sem dependência de Nest).
- **`common/safe-exception.filter.ts`:** `toResponse` também devolve `retryAfterSeconds?` (dos dois
  tipos acima) e `log: boolean` (`false` para `4xx` e para `CapacityExceededError`); `Reply` ganha
  `header(name, value)`; `bodyForStatus(429) → too_many_attempts`.
- **`auth/password.ts`:** `derive` passa por `hashLimiter.run(...)` (`export const hashLimiter = new
  ConcurrencyLimiter(HASH_MAX_CONCURRENCY, HASH_MAX_QUEUE)`), chamado pelo objeto exportado (decisão 5).
- **`auth/throttle-key.ts`** (novo, sem Nest, para o `globalSetup` dos testes poder importar):
  `ipThrottleKey(ip: string): string` (IPv6 expandido à mão no `::`, quatro primeiros grupos em hex
  minúsculo sem zeros à esquerda + `::/64`; não-IP → `INVALID_IP_KEY = "invalid"`) e
  `throttleKeyHash(secret, scope, subject: { email: string; ip: string }): string` (escolhe e normaliza
  o valor pelo `kind` do escopo e calcula o HMAC da decisão 2).
- **`auth/throttle.service.ts`:** `ThrottleService` (Nest; `DatabaseService` e `ConfigService` para o
  segredo) com `hit(scope, subject)`, `refund(scope, subject)`, `clear(scope, subject)`,
  `purgeExpired()`, `onModuleInit` e `beforeApplicationShutdown` (seção "Banco"). Loga "client IP is not
  an IP address" (sem o valor) quando o `ipThrottleKey` cai no balde `invalid`.
- **`auth/auth.constants.ts`:** `THROTTLE_RULES` (`{ login_ip: { kind: "ip", limit: 50, windowMinutes:
  15 }, login_email_ip: { kind: "email_ip", limit: 10, windowMinutes: 15 }, login_email: { kind:
  "email", limit: 100, windowMinutes: 60 }, signup_ip: { kind: "ip", limit: 30, windowMinutes: 60 } }
  as const satisfies …`), `ThrottleScope`, `THROTTLE_PURGE_EVERY_MS = 10 * 60_000`,
  `HASH_MAX_CONCURRENCY = 2`, `HASH_MAX_QUEUE = 16`.
- **`auth/auth.service.ts`:** `signup(input, ip)` e `login(input, ip)` na ordem da decisão 4; um
  `try/catch` em volta do trecho com hash devolve as vagas consumidas no `CapacityExceededError`;
  `implements OnModuleInit` com `await getDummyHash()`.
- **`auth/auth.controller.ts`:** `@Ip() ip: string` nas duas rotas públicas.
- **`auth/auth.module.ts`:** `ThrottleService` nos providers (exportado, para o 0005 e o 0006).
- **`db/schema.ts`:** `authThrottles` e `THROTTLE_SCOPES`.

Nenhuma dependência nova (`node:crypto` para o HMAC e o `randomInt`, `node:net` para o IP).

### Infra de testes

- **`test/test-app.ts`:** `createTestApp(options?: { env?: Partial<Env> })`. Calcula `const env = {
  ...readBootEnv(process.env), ...options?.env }` e usa `createFastifyAdapter(env)`: mesmo caminho do
  `main.ts`. O override vale só para o que o adaptador lê (`TRUST_PROXY`); o `ConfigService` continua com
  o `process.env` (comentário no código).
- **`vitest.integration.config.ts`:** `test.env` ganha `THROTTLE_KEY_SECRET: TEST_THROTTLE_KEY_SECRET`
  (constante fixa exportada de `src/db/test-database.ts`, que o config já importa). `TRUST_PROXY` fica
  no padrão `false`.
- **`src/db/test-database.ts`:** exporta `TEST_THROTTLE_KEY_SECRET` e um **`teardown()`** de
  `globalSetup` (achado 5 de `testability`): procura em `auth_throttles` linhas com `key_hash =
  throttleKeyHash(TEST_THROTTLE_KEY_SECRET, escopo, { ip: "127.0.0.1", … })` para `login_ip` e
  `signup_ip` e, se houver, lança "a test hit a throttled route with the default inject IP 127.0.0.1;
  use `inject` from `auth-fixtures`". (Todo `login_email_ip` passa antes por `login_ip`, então checar os
  escopos só de IP basta.) A implementação confere uma vez, com uma falha proposital, que o erro do
  `teardown` deixa o `pnpm test:db` com saída diferente de zero e registra em "Implementação"; se não
  deixar, a guarda vai para um `afterAll` do `app.routes.int-spec.ts` e do `auth.int-spec.ts`.
- **`test/auth-fixtures.ts`:**
  - `uniqueIp()`: IPv6 de documentação com um /64 aleatório (`2001:db8:<randomInt>:<randomInt>::1`,
    RFC 3849, `node:crypto`). Os arquivos de integração rodam em paralelo e gravam de verdade: sem IP
    único por teste, os limites por IP seriam compartilhados.
  - `inject(app, options)`: envolve `app.inject` e usa `remoteAddress: uniqueIp()` quando o teste não
    passa um. Os helpers `signup`/`login` do `auth.int-spec.ts` passam a usá-lo.
  - `throttleRow(db, scope, subject)`: a linha daquela chave (filtrada pelo `throttleKeyHash` do próprio
    teste; nada de `count(*)` global), com `attempts`, `expires_at::text` e `extract(epoch FROM
    expires_at - now())::int AS expires_in_seconds`, **calculados no banco** (achado 11 de
    `testability`; como o `expiresAtText` do 0003).
  - `ageThrottle(db, scope, subject, { expiresInMinutes })`: `UPDATE` de `expires_at` com o relógio do
    banco (como o `ageSession`).
  - `seedThrottle(db, scope, subject, attempts)`: grava a linha com `attempts` e a janela do escopo, para
    testar tetos altos (`login_email` = 100) sem 100 hashes.
- **Regra de sequência** (achado 4 de `testability`): todo teste HTTP com mais de 18 logins ou cadastros
  roda em sequência (`for … await`), com comentário no teste: em paralelo, o `hashLimiter` (2 + 16, por
  worker) devolveria `503`. A concorrência é provada no `ThrottleService`, que não calcula hash.

### Documentação

- **`docs/STACK.md`**, seção "Autenticação": limite de tentativas (tabela, os quatro escopos e números,
  HMAC com `THROTTLE_KEY_SECRET`, /64, `UPSERT` atômico, `refund`, expurgo agendado, "relógio do Node só
  para agendamento"), `429` + `Retry-After`, semáforo do hash (2 + 16, `503` sem log e sem gastar vaga),
  `TRUST_PROXY` (só `false` ou lista; número e `true` recusados), env validado uma vez (`load-env.ts`,
  `readBootEnv`), `createFastifyAdapter` como ponto único, regra de sequência e guarda do `127.0.0.1` nos
  testes. "Plano 0015" → "plano 0016".
- **`docs/MVP.md`** (já atualizado junto com esta consolidação): descrições do 0004 e do 0005 na "Ordem
  dos planos"; nos "Pré-requisitos do primeiro deploy", `TRUST_PROXY` com verificação no deploy real,
  `THROTTLE_KEY_SECRET`, `UV_THREADPOOL_SIZE` e "Log do Postgres sem dado pessoal".
- **`apps/api/.env.example`:** `TRUST_PROXY=false` e `THROTTLE_KEY_SECRET=` vazio com comentário
  "gere com `openssl rand -base64 32`" (a API não sobe sem ele; quem já tem `.env` precisa acrescentar).
- **Comentários com número de plano** (renumeração): `packages/shared/src/auth.ts` e
  `apps/api/src/config/env.ts` (0015 → 0016), `apps/api/src/db/schema.int-spec.ts` (duas vezes 0005 →
  0006).

## Arquivos

| Arquivo                                               | Criar / alterar | O quê                                                                                      | Linhas (est.) |
| ----------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------ | ------------- |
| `packages/shared/src/errors.ts`                       | alterar         | `too_many_attempts`                                                                        | 2             |
| `packages/shared/src/errors.test.ts`                  | alterar         | `too_many_attempts` sem `fields` é válido                                                  | 5             |
| `packages/shared/src/auth.ts`                         | alterar         | comentário 0015 → 0016                                                                     | 1             |
| `apps/api/src/load-env.ts`                            | criar           | `process.loadEnvFile` se houver `.env`                                                     | 5             |
| `apps/api/src/app-setup.ts`                           | criar           | `readBootEnv`, `createFastifyAdapter` (`trustProxy`)                                       | 30            |
| `apps/api/src/app-setup.spec.ts`                      | criar           | unit: `trustProxy` na instância Fastify crua (positivo, socket fora da lista, `false`)     | 45            |
| `apps/api/src/main.ts`                                | alterar         | `load-env`, `readBootEnv`, `createFastifyAdapter`                                          | 8             |
| `apps/api/src/app.module.ts`                          | alterar         | `ignoreEnvFile: true`                                                                      | 2             |
| `apps/api/src/config/env.ts`                          | alterar         | `TRUST_PROXY`, `THROTTLE_KEY_SECRET`; comentário 0016                                      | 40            |
| `apps/api/src/config/env.spec.ts`                     | alterar         | `TRUST_PROXY`, `THROTTLE_KEY_SECRET`, `readBootEnv` com env cru                            | 55            |
| `apps/api/src/common/concurrency-limiter.ts`          | criar           | semáforo com fila limitada                                                                 | 40            |
| `apps/api/src/common/concurrency-limiter.spec.ts`     | criar           | unit                                                                                       | 65            |
| `apps/api/src/common/http-errors.ts`                  | criar           | `TooManyAttemptsException`, `CapacityExceededError`                                        | 25            |
| `apps/api/src/common/safe-exception.filter.ts`        | alterar         | `Retry-After`, `503` de capacidade sem log, `429`                                          | 20            |
| `apps/api/src/common/safe-exception.filter.spec.ts`   | alterar         | unit dos três casos                                                                        | 35            |
| `apps/api/src/auth/auth.constants.ts`                 | alterar         | `THROTTLE_RULES` (4 escopos), purge, `HASH_MAX_*`                                          | 25            |
| `apps/api/src/auth/password.ts`                       | alterar         | `derive` pelo `hashLimiter`                                                                | 8             |
| `apps/api/src/auth/password.spec.ts`                  | alterar         | malformado não ocupa vaga; `hashLimiter` real saturado com 2 + 16                          | 30            |
| `apps/api/src/auth/throttle-key.ts`                   | criar           | `ipThrottleKey`, `throttleKeyHash` (HMAC)                                                  | 50            |
| `apps/api/src/auth/throttle-key.spec.ts`              | criar           | unit (`it.each`)                                                                           | 45            |
| `apps/api/src/auth/throttle.service.ts`               | criar           | `hit`, `refund`, `clear`, `purgeExpired`, agendamento                                      | 120           |
| `apps/api/src/auth/throttle.service.spec.ts`          | criar           | unit do agendamento do expurgo (timers falsos, sem banco)                                  | 50            |
| `apps/api/src/auth/throttle.int-spec.ts`              | criar           | `UPSERT`, concorrência, janela, `refund`, `clear`, expurgo, HMAC                           | 160           |
| `apps/api/src/auth/auth.service.ts`                   | alterar         | limites no cadastro e no login, devolução de vagas; `onModuleInit`                         | 60            |
| `apps/api/src/auth/auth.controller.ts`                | alterar         | `@Ip()`                                                                                    | 6             |
| `apps/api/src/auth/auth.module.ts`                    | alterar         | `ThrottleService`                                                                          | 2             |
| `apps/api/src/auth/auth.int-spec.ts`                  | alterar         | helpers com `inject`/IP; `429`, borda, ordem, CGNAT, `503`, `X-Forwarded-For`              | 220           |
| `apps/api/src/db/schema.ts`                           | alterar         | `authThrottles`, `THROTTLE_SCOPES`                                                         | 30            |
| `apps/api/drizzle/0004_auth_throttles.sql` + snapshot | criar (gerado)  | tabela, checks, índice                                                                     | —             |
| `apps/api/src/db/schema.int-spec.ts`                  | alterar         | checks de `auth_throttles`; escopos = `THROTTLE_RULES`; comentários 0005 → 0006            | 45            |
| `apps/api/src/db/test-database.ts`                    | alterar         | `TEST_THROTTLE_KEY_SECRET`, `teardown()` com a guarda do `127.0.0.1`                       | 25            |
| `apps/api/src/test/test-app.ts`                       | alterar         | `readBootEnv` + `createFastifyAdapter`; `createTestApp({ env })`                           | 20            |
| `apps/api/src/test/auth-fixtures.ts`                  | alterar         | `uniqueIp`, `inject`, `throttleRow`, `ageThrottle`, `seedThrottle`                         | 55            |
| `apps/api/vitest.integration.config.ts`               | alterar         | `THROTTLE_KEY_SECRET` no `test.env`                                                        | 2             |
| `apps/api/.env.example`                               | alterar         | `TRUST_PROXY`, `THROTTLE_KEY_SECRET`                                                       | 3             |
| `docs/STACK.md`                                       | alterar         | limite, semáforo, `TRUST_PROXY`, env, ponto único do Fastify, regras de teste; 0015 → 0016 | 40            |
| `docs/MVP.md`                                         | alterar         | ordem dos planos (0004/0005) e pré-requisitos (feito nesta consolidação)                   | 15            |
| **Total**                                             |                 | produção ~475, testes ~855 (~62%), docs ~60                                                | **~1.390**    |

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                         | Teste                                                                                                  | Tipo   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| `too_many_attempts` é um `ApiError` válido sem `fields`; com `fields` é recusado                                                                                                                                                                              | `errors.test.ts`                                                                                       | unit   |
| `TRUST_PROXY`: ausente/`false` → `false`; `127.0.0.1` → `["127.0.0.1"]`; `10.0.0.0/8, loopback, uniquelocal` → aceito; `true`, `1`, `0`, `-1`, `abc`, `10.0.0.0/99`, `,` → recusados                                                                          | `env.spec.ts` (`it.each`)                                                                              | unit   |
| `THROTTLE_KEY_SECRET`: ausente e com 31 caracteres → recusado, e a mensagem não contém o valor; 32 → aceito                                                                                                                                                   | `env.spec.ts`                                                                                          | unit   |
| `readBootEnv` com env cru (strings): `TRUST_PROXY` ausente vira `false`; `NODE_ENV=production` com termos `"draft"` lança a mensagem do `assertDeployable` (o caminho de falha do boot, sem Nest)                                                             | `env.spec.ts`                                                                                          | unit   |
| `trustProxy`: com `TRUST_PROXY=127.0.0.1`, rota crua que devolve `request.ip` lê o `X-Forwarded-For` quando `remoteAddress` é `127.0.0.1`; com `remoteAddress` `203.0.113.50` (fora da lista) ignora o header; com `false`, devolve sempre o `remoteAddress`  | `app-setup.spec.ts` (`instance.inject`, sem Nest)                                                      | unit   |
| Semáforo: com 2 vagas, a 3ª tarefa só começa quando uma termina (promessas controladas); ordem FIFO; com fila de 16 cheia, a 19ª lança `CapacityExceededError`; tarefa que lança libera a vaga                                                                | `concurrency-limiter.spec.ts`                                                                          | unit   |
| `hashLimiter` real: 2 + 16 tarefas controladas por `hashLimiter.run` ocupam tudo e a 19ª rejeita com `CapacityExceededError` (sem ler campos internos); `verifyPassword` com hash malformado devolve `false` sem chamar `hashLimiter.run` (espião no objeto)  | `password.spec.ts`                                                                                     | unit   |
| Filtro: `TooManyAttemptsException(720)` → `429 too_many_attempts` + `Retry-After: 720`, sem log; `CapacityExceededError` → `503 service_unavailable` + `Retry-After: 1`, **sem** log; `Error` comum → `500` com log                                           | `safe-exception.filter.spec.ts` (`Reply` e `Logger` espiões)                                           | unit   |
| `ipThrottleKey`: `203.0.113.7` igual; `::ffff:203.0.113.7` → `203.0.113.7`; `2001:db8:a:b:1:2:3:4` e `2001:0db8:000a:000b::9` → `2001:db8:a:b::/64`; `::1` → `0:0:0:0::/64`; `"abc"` e `"def"` → ambos `"invalid"`                                            | `throttle-key.spec.ts` (`it.each`)                                                                     | unit   |
| `throttleKeyHash`: 64 hex minúsculos; mesmo valor em escopos diferentes dá chaves diferentes; segredos diferentes dão chaves diferentes; difere do `sha256` do valor                                                                                          | `throttle-key.spec.ts`                                                                                 | unit   |
| Expurgo agendado: `onModuleInit` chama `purgeExpired` uma vez; avançar 10 min chama de novo; depois do `beforeApplicationShutdown`, avançar não chama mais; `purgeExpired` rejeitando é logado sem derrubar e o próximo ciclo roda (espião em `purgeExpired`) | `throttle.service.spec.ts` (`vi.useFakeTimers`, sem banco)                                             | unit   |
| `auth_throttles_key_hash_format` recusa um e-mail puro e hex maiúsculo; `auth_throttles_attempts_valid` recusa `0`; `auth_throttles_scope_valid` recusa `"login"` e aceita cada um dos quatro escopos                                                         | `schema.int-spec.ts` (`expectViolation`)                                                               | db     |
| Lista de escopos do banco = chaves de `THROTTLE_RULES`                                                                                                                                                                                                        | `schema.int-spec.ts`                                                                                   | db     |
| `hit` até o limite passa; o `limit + 1` lança `TooManyAttemptsException` com `retryAfterSeconds` entre `window*60 - 5` e `window*60`; `attempts` não passa de `limit + 1` depois de mais 5 hits; depois de `clear`, mais `limit` hits passam                  | `throttle.int-spec.ts`                                                                                 | db     |
| Concorrência: 12 `hit` simultâneos (`Promise.all`) numa chave nova de `login_email_ip` → exatamente 10 resolvem e 2 rejeitam                                                                                                                                  | `throttle.int-spec.ts`                                                                                 | db     |
| Janela vencida (`ageThrottle({ expiresInMinutes: -1 })`) → o próximo `hit` passa, `attempts = 1` e `expires_in_seconds` (do banco) entre `window*60 - 5` e `window*60`                                                                                        | `throttle.int-spec.ts`                                                                                 | db     |
| Tentativa bloqueada não estende a janela: `expires_at::text` igual antes e depois de um `hit` rejeitado                                                                                                                                                       | `throttle.int-spec.ts`                                                                                 | db     |
| `refund`: com `attempts = 3` vira 2; com `attempts = 1` apaga a linha; linha vencida fica intocada; chave sem linha não faz nada                                                                                                                              | `throttle.int-spec.ts`                                                                                 | db     |
| `clear` apaga só a linha daquela chave e daquele escopo (outro escopo com o mesmo sujeito continua)                                                                                                                                                           | `throttle.int-spec.ts`                                                                                 | db     |
| `purgeExpired` apaga a linha vencida do teste e mantém a não vencida (filtradas pelo `key_hash` do teste)                                                                                                                                                     | `throttle.int-spec.ts`                                                                                 | db     |
| Sem valor em claro nem `sha256` (2.6): depois de `hit` em cada escopo, a linha tem `key_hash = throttleKeyHash(segredo de teste, …)`, nenhuma coluna contém o e-mail nem o IP, e o `sha256` do e-mail e do IP não aparece                                     | `throttle.int-spec.ts`                                                                                 | db     |
| Regra 11, senha certa no bloqueio: 10 erradas num e-mail pelo mesmo IP → a 11ª, **com a senha certa**, dá `429 too_many_attempts`, `Retry-After` > 0, e `verifyPassword` **não** é chamado                                                                    | `auth.int-spec.ts` (espião do 0003 em `verifyPassword`)                                                | db     |
| Borda: 9 erradas e a 10ª certa → `200`; `throttleRow` de `login_email_ip` e de `login_email` vazios                                                                                                                                                           | `auth.int-spec.ts`                                                                                     | db     |
| O mesmo `429` para e-mail inexistente (não revela a conta)                                                                                                                                                                                                    | `auth.int-spec.ts`                                                                                     | db     |
| Bloqueio é por IP: depois das 10 erradas de um IP, o mesmo e-mail com a senha certa de outro IP → `200`                                                                                                                                                       | `auth.int-spec.ts`                                                                                     | db     |
| Teto distribuído: `seedThrottle("login_email", e-mail, 100)` → login com a **senha certa** de um IP novo dá `429` sem chamar `verifyPassword`                                                                                                                 | `auth.int-spec.ts`                                                                                     | db     |
| `login_ip`, **em sequência** (`for … await`): 50 tentativas erradas de um IP com e-mails inexistentes diferentes → a 51ª dá `429` mesmo com e-mail novo, e `throttleRow("login_email_ip")` e `throttleRow("login_email")` desse e-mail novo ficam **vazios**  | `auth.int-spec.ts` (o hash fictício roda 50 vezes)                                                     | db     |
| CGNAT: 51 logins **certos** em sequência do mesmo IP (mesma conta) → nenhum `429`; `throttleRow("login_ip")` vazio no fim                                                                                                                                     | `auth.int-spec.ts`                                                                                     | db     |
| Cadastro, em sequência: 30 de um IP (um deles repetido → `409`) → o 31º dá `429` e não cria linha em `users`                                                                                                                                                  | `auth.int-spec.ts`                                                                                     | db     |
| Ordem no cadastro: `seedThrottle("signup_ip", ip, 30)` → cadastro com versão de termos errada dá `429`, e não `409 terms_outdated`                                                                                                                            | `auth.int-spec.ts`                                                                                     | db     |
| Corpo inválido no login não consome vaga (`throttleRow` do IP vazio depois de um `400`)                                                                                                                                                                       | `auth.int-spec.ts`                                                                                     | db     |
| `503` com `Retry-After: 1` no login e no cadastro quando o hash está sem capacidade, e as linhas de todos os escopos tocados ficam iguais antes e depois                                                                                                      | `auth.int-spec.ts` (`vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError())`) | db     |
| `X-Forwarded-For` falso com `TRUST_PROXY=false`: dois logins errados com o mesmo `remoteAddress` e headers diferentes → `throttleRow("login_ip", remoteAddress).attempts = 2` e nenhuma linha para os IPs do header                                           | `auth.int-spec.ts`                                                                                     | db     |
| `trustProxy` de ponta a ponta: `createTestApp({ env: { TRUST_PROXY: ["127.0.0.1"] } })`, `remoteAddress` `127.0.0.1` e `X-Forwarded-For: <uniqueIp>` → a linha `login_ip` é a do IP do header (e nenhuma do `127.0.0.1`, o que também satisfaz a guarda)      | `auth.int-spec.ts`                                                                                     | db     |
| Guarda de isolamento: nenhum teste deixou linha de `login_ip`/`signup_ip` com o IP `127.0.0.1` (falha com a mensagem que aponta o `inject` de `auth-fixtures`)                                                                                                | `test-database.ts` (`teardown` do `globalSetup`)                                                       | db     |
| Fluxo pelo `curl` com `pnpm dev:api`: 11 logins errados → `429` com `Retry-After`; `SELECT * FROM auth_throttles` sem e-mail nem IP; boot sem `THROTTLE_KEY_SECRET` e com `TRUST_PROXY=1` falha com a mensagem; servidor parado no fim                        | "Testes manuais"                                                                                       | manual |

Dados só sintéticos (`test-<uuid>@example.com`, IPs de documentação `2001:db8::/32` e `203.0.113.0/24`),
porque os logs da CI são públicos. Toda verificação no banco filtra pela chave do próprio teste.

## Em aberto

Nenhum item bloqueia este plano. Os padrões abaixo foram escolhidos sob a pré-aprovação do usuário (ver
"Decisões do usuário") e podem ser revistos em qualquer portão.

1. **[A CONFIRMAR] Números do limite** (regra 11 só diz "limite de tentativas"): `login_ip` 50 falhas
   em 15 min; `login_email_ip` 10 em 15 min; `login_email` 100 por hora; `signup_ip` 30 por hora.
   Critério: CGNAT das operadoras móveis (centenas de assinantes num IPv4) e escritório ou posto com
   Wi-Fi compartilhado. Mudar é trocar uma constante.
2. **Bloqueio do login de uma vítima.** Com `login_email_ip`, quem erra de propósito bloqueia só o
   próprio IP. O custo real para trancar a conta de alguém passa a ser estourar o `login_email` (100 por
   hora), o que exige pelo menos 10 IPs distintos por hora (ou /64 IPv6 distintos, que são baratos para
   quem tem um bloco maior). Resíduo aceito no MVP; o 0005 devolve uma sessão no `password-reset/confirm`,
   então quem troca a senha entra na hora mesmo durante o ataque. O oráculo do `Retry-After` (achado 7
   de `security-privacy`) some para quem tenta de um IP só; sobra o do `login_email`, que só mostra
   tentativas distribuídas.
3. **Gestão do `THROTTLE_KEY_SECRET`:** um segredo a mais no deploy; girar é trocar o valor e aceitar
   que os contadores recomecem (sem migration).
4. **Janela fixa** (até 2× o limite na virada da janela). Alternativa: janela deslizante com duas
   linhas, mais SQL para pouco ganho com esses números.
5. **Semáforo 2 + fila de 16, por processo.** Rever no plano do deploy, medindo no servidor. Para subir,
   `UV_THREADPOOL_SIZE` precisa estar no ambiente do processo (script `start`/Dockerfile), não no código:
   o pool do libuv é criado no primeiro uso (pré-requisito no `docs/MVP.md`).
6. **`503` de capacidade não é logado.** Sem métrica, uma rajada fica invisível no log. Alternativa:
   um contador em memória logado uma vez por minuto (fica para o plano de observabilidade, se houver).
7. **`TRUST_PROXY` só `false` ou lista**, padrão `false`. No deploy, o valor certo depende do proxy e é
   verificado com um login real (pré-requisito no `docs/MVP.md`).
8. **Tentativa bloqueada ainda grava** (um `UPDATE` com lock da linha a cada `429`). Aceito com os
   números do MVP (achado 5 de `workaround`).
9. **Tamanho do PR (~1.390 linhas, ~62% testes):** acima do teto de ~1.300 mesmo depois de mandar CORS
   e `frameworkErrors` para o 0005. Padrão: um PR em dois commits (base ~560; limite ~830), lido commit a
   commit. Alternativas: (a) dois PRs empilhados com o mesmo corte; (b) mandar também o semáforo para o
   0005 (~−200 linhas aqui), ao custo de a devolução de vaga no `503` chegar só lá.
10. **`.env` local precisa do `THROTTLE_KEY_SECRET`** depois do merge (a API não sobe sem ele). A
    mensagem do boot diz como gerar.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente. Decisões da consolidação na última coluna.)

### Lente: workaround — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Evidência                                                                                                                                                                                                            | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decisão                                                                                                                                                                                                                                 |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O expurgo só roda dentro de um `hit`. Sem tráfego de login e cadastro (madrugada, ambiente parado, processo novo), uma linha vencida fica por tempo indefinido. Então "apagada em até ~10 min depois de vencer" não vale como garantia, e o contrato de exclusão do 0003 se apoia nessa frase. Além disso, o `await` do expurgo dentro do `hit` existe por causa do ciclo de vida dos testes (`app.close()`), mas quem paga a latência é um login de produção a cada 10 min.                                                                                                                                                 | "Banco" > "Expurgo" e tabela "Contrato de exclusão de conta" deste plano; o expurgo depende só do `hit`                                                                                                              | A exclusão não deve depender do expurgo. O 0006 já tem o e-mail na hora de excluir e pode chamar `throttle.clear("login_email", email)`, o que apaga a linha na hora. A linha `auth_throttles` do contrato passa a citar isso (0006). Os escopos de IP não identificam a conta e continuam com o expurgo. O expurgo também roda no `onModuleInit` do `ThrottleService` e, até as rotinas do 0016, num `setInterval(...).unref()` cancelado no `onApplicationShutdown`. Assim ele sai do caminho da requisição, e o teste chama `purgeExpired()` diretamente. | aceito → "Banco" > "Expurgo fora do caminho da requisição" (`onModuleInit` + `setInterval(...).unref()`, parado no `beforeApplicationShutdown`); contrato de exclusão (0006 chama `clear` na hora); teste em `throttle.service.spec.ts` |
| 2   | média | O `503` de capacidade só acontece depois de a vaga do limite já ter sido gasta (ordem da decisão 4: `login_ip` → `login_email` → hash). Numa rajada legítima, como a troca de turno com muitos motoristas entrando ao mesmo tempo, cada `503` com `Retry-After: 1` vira uma nova tentativa automática que gasta outra vaga. O motorista chega a `429` por 15 min sem ter errado a senha, e um Wi-Fi compartilhado esgota as 50 de `login_ip`. A tentativa recusada por capacidade não testou senha nenhuma, então contá-la não protege nada.                                                                                 | Decisões 4, 5 e 6; `password.ts` (o `derive` passa a ficar dentro do `hashLimiter.run`)                                                                                                                              | Ao pegar `CapacityExceededError` em `login`/`signup`, devolver as vagas consumidas com `ThrottleService.refund(scope, value)` (`UPDATE … SET attempts = attempts - 1 WHERE … AND attempts > 1 AND expires_at > now()`, ou `DELETE` quando `attempts = 1`) e então relançar o erro. Teste: com `hashLimiter.run` rejeitando, o `throttleRow` fica igual antes e depois do `503`. Se não fizer isso, registrar o efeito em "Em aberto" e no 0007, que não deve repetir sozinho o `503` sem limite de tentativas.                                               | aceito → decisão 4 (`refund` de cada escopo consumido no `CapacityExceededError`); SQL do `refund` em "Banco"; teste do `503` com linhas iguais antes e depois                                                                          |
| 3   | média | O `loadBootEnv` depende de dois efeitos colaterais do `ConfigModule`. (a) O `forRoot` assíncrono começa a rodar quando o decorator do `AppModule` é avaliado no import, e o `envVariablesLoaded` só resolve quando a validação **passa**. Com env inválido, o `forRoot` rejeita sem ninguém aguardando a promessa: o boot morre por `unhandledRejection` em vez da mensagem do `validateEnv`. (b) Os valores já transformados voltam como string para o `process.env`, e é daí que vem a validação dupla e o teste de "reparse idempotente". O `CORS_ORIGINS` só sobrevive à volta porque `String(array)` junta com vírgula. | `node_modules/@nestjs/config/dist/config.module.js:46-56` (o sinal só dispara depois do `await loadingEnv`) e `:169` (`assignVariablesToProcess` com os valores validados); `app.module.ts` (`forRoot` no decorator) | Validar uma vez só, a partir do env cru. No `main.ts`, quando houver `.env` e fora de `test`, chamar `process.loadEnvFile()` (Node 26, `.nvmrc`) e depois `const env = validateEnv(process.env)`. No `AppModule`, usar `ConfigModule.forRoot({ ignoreEnvFile: true, validate: validateEnv })`. O `ConfigModule` passa a ver o mesmo env cru e não sobrescreve chaves que já existem (`override` falso). Isso remove a espera em `envVariablesLoaded`, o teste de "reparse idempotente" e a dependência da ordem de import. Custo: cerca de 5 linhas a menos. | aceito → decisão 7 (`load-env.ts` + `readBootEnv`, `ConfigModule` com `ignoreEnvFile: true`); teste de reparse removido                                                                                                                 |
| 4   | baixa | O teto de 2 hashes é limitado pelo pool padrão de 4 threads do libuv, que também atende DNS e `fs`. A solução ideal é aumentar o pool, não só dividir o que já existe.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decisão 5; Em aberto 5                                                                                                                                                                                               | O adiamento para o plano do deploy é aceitável. Registrar lá que `UV_THREADPOOL_SIZE` precisa estar no ambiente do processo (script `start`/Dockerfile) e não no código, porque o pool é criado no primeiro uso.                                                                                                                                                                                                                                                                                                                                             | aceito → Em aberto 5 e pré-requisito no `docs/MVP.md` (`UV_THREADPOOL_SIZE` no ambiente do processo)                                                                                                                                    |
| 5   | baixa | A tentativa bloqueada não calcula hash, mas ainda grava a linha: o `UPSERT` faz `UPDATE` e pega o lock da linha a cada `429` (`least(…)` só limita o valor). Por isso, "sem custo" vale só para a CPU do hash.                                                                                                                                                                                                                                                                                                                                                                                                               | SQL do `UPSERT` em "Banco"                                                                                                                                                                                           | Opcional: `DO UPDATE … WHERE auth_throttles.expires_at <= now() OR auth_throttles.attempts <= $limit`, com `SELECT` de fallback quando o `RETURNING` vier vazio. Avaliar na lente `scalability`. Com os números do MVP, manter como está é aceitável.                                                                                                                                                                                                                                                                                                        | rejeitado → o custo é um `UPDATE` por `429` com os números do MVP; o fallback com `SELECT` cria um segundo caminho de SQL sem ganho mensurável agora (Em aberto 8)                                                                      |

Sem achado em: `ThrottleService` próprio em vez do `@nestjs/throttler`, porque a chave por e-mail precisa do corpo normalizado depois do pipe e porque o acerto zera o contador, coisas que o throttler não faz bem. `frameworkErrors` próprio, porque o Fastify responde `FST_ERR_BAD_URL` fora do handler de erro do Nest (`fastify.js:679-701`) e a perda do `securityHook` já está registrada no Em aberto 8. `@fastify/cors` já vem como dependência do `@nestjs/platform-fastify@12.6.0`. `uniqueIp()` nos testes.

### Lente: security-privacy — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Evidência                                                                                                                                                                                                                                                                       | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                                   |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | No Fastify instalado, `TRUST_PROXY` numérico não funciona. Com `trustProxy: 1`, o `request.ip` é sempre o endereço do socket, ou seja, o IP do proxy, e o `X-Forwarded-For` é ignorado: a contagem de saltos foi desligada de propósito ("fail closed"). Um deploy com o padrão sugerido (`1`) põe **todos os clientes no mesmo IP**: 50 logins errados em 15 min de qualquer pessoa bloqueiam o login de todo mundo, e 10 cadastros por hora passam a ser o teto do serviço inteiro. O teste unit do plano ("com `TRUST_PROXY=1` lê o `X-Forwarded-For`") falharia.                                                                 | `fastify@5.12.8/lib/request.js:53-57` (`typeof tp === 'number'` → `return function () { return false }`); `docs/Reference/Server.md:642`; conferido com `fastify.inject`: `trustProxy: 1` + `X-Forwarded-For: 203.0.113.9` → `ip: 127.0.0.1`; com `"127.0.0.1"` → `203.0.113.9` | O `TRUST_PROXY` aceita só `false` ou uma lista de IPs/CIDRs. Também aceita os nomes que o `@fastify/proxy-addr` já expande (`loopback`, `linklocal`, `uniquelocal`), porque o proxy de PaaS costuma ter IP privado dinâmico e uma lista fixa não serviria. Número e `true` são recusados, com mensagem. Troque o teste para `TRUST_PROXY=127.0.0.1` (com `remoteAddress` dentro e fora da lista) e acrescente um caso negativo: com o socket fora da lista, o `X-Forwarded-For` é ignorado. No `docs/MVP.md`, o pré-requisito passa a exigir uma verificação no deploy real: um login errado pelo proxy grava a linha `login_ip` do IP do cliente, e não a do proxy. | aceito → decisão 9, `config/env.ts`, testes de `env.spec`/`app-setup.spec` (positivo e socket fora da lista) e de ponta a ponta; verificação no deploy no `docs/MVP.md`                   |
| 2   | alta  | `login_email` sozinho deixa qualquer pessoa bloquear qualquer conta de forma contínua e barata: 10 requisições a cada 15 min, de um IP só (bem abaixo dos 50 do `login_ip`). Com rotação de /64, dá para bloquear todos os e-mails conhecidos de motoristas. O "a recuperação de senha continua funcionando" (decisão 3) não devolve o acesso: o 0005 zera o `login_email` no confirm, e o atacante bloqueia de novo em segundos, a não ser que o confirm já entregue uma sessão. O motorista que troca de celular no meio de uma entrega fica sem rastrear.                                                                         | Decisão 3 e Em aberto 2; tabela "Divisão", linha 0005 (`password-reset/confirm` "zera `login_email`" e não cria sessão)                                                                                                                                                         | Usar dois níveis. **`login_email_ip`** (chave = e-mail + IP/64): 10 por 15 min, é o freio de força bruta e atinge só o IP de quem tenta. **`login_email`**: teto alto contra ataque distribuído (por exemplo, 100 por hora), que um atacante só consegue alcançar com muitos IPs. Os dois são zerados no sucesso. O `429` continua igual para conta existente e inexistente. Registrar no 0005 que o `password-reset/confirm` devolve uma sessão (`AuthResponse`) ou zera os dois escopos e deixa a pessoa entrar na hora. Se a decisão for manter o desenho atual, registrar em Em aberto 2 o custo real do ataque (10 req/15 min por vítima).                      | aceito → decisões 3 e 4 (`login_email_ip` 10/15 min + `login_email` 100/h, ambos zerados no sucesso); Em aberto 2; nota do `password-reset/confirm` com sessão na linha 0005 de "Divisão" |
| 3   | média | Os limites por IP ignoram o CGNAT, comum nas operadoras móveis do Brasil, que são a rede do motorista: um IPv4 público é compartilhado por centenas ou milhares de assinantes. O `login_ip` conta também os **logins certos** (o `hit` vem antes do hash e o sucesso não devolve a vaga), então 50 motoristas entrando pela mesma saída de CGNAT na troca de turno bastam para bloquear o 51º, com a senha certa. O `signup_ip` de 10 por hora no mesmo IP trava o cadastro de motoristas num dia de divulgação.                                                                                                                     | Decisões 3 e 4; `auth.service.ts:66-80` (login de hoje, ao qual o plano acrescenta o `hit` antes do `verifyPassword`)                                                                                                                                                           | No sucesso, devolver a vaga que a própria tentativa consumiu em `login_ip` (`attempts - 1`, nunca abaixo de 0). Assim só as falhas contam, e continua valendo "consumir antes de calcular o hash". Subir o `signup_ip` (por exemplo, 30 por hora) ou somar a ele um teto global de cadastros. Registrar o CGNAT em Em aberto 1 como critério dos números. Teste: 60 logins **certos** do mesmo IP não dão `429`.                                                                                                                                                                                                                                                     | aceito → decisões 3 e 4 (`refund` de `login_ip` no sucesso; `signup_ip` 30/h); Em aberto 1; teste dos 51 logins certos                                                                    |
| 4   | média | `sha256` sem segredo não esconde o IP. O espaço IPv4 inteiro (2^32) se reverte em segundos, e os /64 IPv6 de operadoras conhecidas também são enumeráveis. Para quem tem um dump do banco, então, "nenhuma chave guarda o IP em claro" (2.6, contrato de exclusão) é só pseudonimização. O mesmo vale para os e-mails tentados que **não** têm conta, que não estão em `users` e mostram quem foi alvo. O custo citado em Em aberto 3 ("mais um segredo para guardar e girar") é quase zero aqui: as linhas vivem no máximo ~70 min, então girar o segredo é só trocar o valor e aceitar que os contadores recomecem, sem migration. | Decisão 2; Em aberto 3; contrato de exclusão (linha `auth_throttles`)                                                                                                                                                                                                           | Usar `HMAC-SHA256(THROTTLE_KEY_SECRET, scope + "\0" + valor)`. A separação por escopo também impede ligar as linhas de `login_ip` e `signup_ip` do mesmo cliente. O segredo é obrigatório e tem ≥ 32 bytes em produção, com um padrão fixo de teste no `test.env`, e entra em `.env.example` e no `docs/MVP.md`. O check `^[0-9a-f]{64}$` continua valendo. O teste "sem valor em claro" passa a comparar com o HMAC e a conferir que `sha256(ip)` **não** aparece.                                                                                                                                                                                                  | aceito → decisão 2 (HMAC por escopo com `THROTTLE_KEY_SECRET`); env, `.env.example`, `test.env`, `docs/MVP.md`; teste sem `sha256`                                                        |
| 5   | média | Os ajustes do log do Postgres cobrem só o caminho de **erro**. As instâncias gerenciadas costumam ligar `log_min_duration_statement` (consulta lenta) ou `log_statement`, e `log_parameter_max_length` tem padrão `-1`, que loga os parâmetros de bind inteiros. Um `SELECT … WHERE email = $1` lento no login grava o e-mail em claro no log do provedor, fora do alcance da exclusão de conta.                                                                                                                                                                                                                                     | Seção "Documentação", item "Log do Postgres sem dado pessoal" (só `log_error_verbosity`, `log_min_error_statement` e `log_parameter_max_length_on_error`)                                                                                                                       | Acrescentar ao pré-requisito `log_parameter_max_length = 0`, `log_statement = none` e conferir `log_min_duration_statement`/`auto_explain` (sem parâmetros). Conferir também `log_connections`/`log_disconnections` e a retenção dos logs do provedor.                                                                                                                                                                                                                                                                                                                                                                                                               | aceito → "Documentação" e pré-requisito "Log do Postgres sem dado pessoal" no `docs/MVP.md`                                                                                               |
| 6   | baixa | Quando o `ipThrottleKey` recebe algo que não é IP, ele devolve o valor "como está". Se isso um dia acontecer (proxy que repassa lixo, `request.ip` `undefined` com o socket já fechado), cada valor diferente vira um contador novo, o limite por IP deixa de valer e o valor vai para o hash sem normalização.                                                                                                                                                                                                                                                                                                                      | Seção "Módulos", item `auth/client-ip.ts` ("passa como está")                                                                                                                                                                                                                   | Mapear todo valor que não é IP para um balde fixo (por exemplo, `"invalid"`), compartilhado e por isso restritivo, e logar só o fato, sem o valor. Teste: `"abc"` e `"def"` dão a mesma chave.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | aceito → decisão 2 e `auth/throttle-key.ts` (balde `invalid`, log sem o valor); teste `"abc"` = `"def"`                                                                                   |
| 7   | baixa | O `Retry-After` do `429` e o momento em que o `429` começa funcionam como oráculo. Quem tenta um e-mail descobre quantas falhas outra pessoa, possivelmente o dono, teve na janela atual e quando a primeira aconteceu. O vazamento é pequeno e não revela se a conta existe.                                                                                                                                                                                                                                                                                                                                                        | Decisão 1 (a janela começa na primeira tentativa) e o `UPSERT`                                                                                                                                                                                                                  | Com o achado 2 (chave e-mail + IP), o oráculo deixa de existir para quem tenta de um IP só. Fora isso, aceitar e registrar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | aceito → resolvido pelo achado 2 para quem tenta de um IP só; resíduo em Em aberto 2                                                                                                      |

Sem achado em:

- **Canal de tempo.** O `429` sai antes do `SELECT` em `users` e igual para conta existente e inexistente. O `clear` só roda no sucesso, que já é visível pela resposta. O expurgo e a fila do semáforo variam com a carga, não com segredo.
- **CORS.** `@fastify/cors@11.4.3` compara por igualdade exata (`index.js:293-309`). `*` e `null` são recusados no env (importante, porque `*` na lista libera tudo, `index.js:280`). Origem negada fica sem `Access-Control-Allow-Origin`. `Vary: Origin` é posto e `credentials: false` vale com token no header. O `https` só em produção depende de `NODE_ENV=production`, que já é pré-requisito.
- **`frameworkErrors`.** Recebe `FST_ERR_BAD_URL`, `FST_ERR_MAX_PARAM_LENGTH` e `FST_ERR_ASYNC_CONSTRAINT` (`fastify.js:680-742`). O plano não ecoa a URL e loga só pela lista branca do `describeError`.

### Lente: testability — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidência                                                                                                                                                                                                            | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Decisão                                                                                                                                                             |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O teste de "reparse idempotente" modela uma volta que o `ConfigModule` não faz, e o caminho de falha do `loadBootEnv` não tem como ser testado. (a) O `assignVariablesToProcess` só escreve chaves que **ainda não existem** no `process.env` (`override` falso) e **pula arrays**: o `CORS_ORIGINS` transformado nunca volta, e só os padrões de chaves ausentes (`TRUST_PROXY` → `"false"`, `PORT` → `"3000"`) voltam como string. O `validateEnv(String(v))` de cada valor passa, mas por um motivo diferente do real. Isso corrige o item (b) do achado 3 da lente `workaround`. (b) Com env inválido, o `envVariablesLoaded` nunca resolve. Um teste de "boot recusa `CORS_ORIGINS=http://…` em produção" passando pelo `loadBootEnv` fica pendurado até o timeout, junto com um `unhandledRejection`. Hoje esse caminho só é provado pelo `validateEnv` isolado. | `node_modules/@nestjs/config/dist/config.module.js:322-341` (filtro `!(key in process.env)` e `else return` para o que não é string, booleano ou número); `:46-56` (o sinal só dispara depois do `await loadingEnv`) | Adotar a validação única a partir do env cru (achado 3 de `workaround`) e extrair `readBootEnv(raw: Record<string, string \| undefined>): Env` puro, que o `main.ts` chama. Testar esse `readBootEnv` com o env cru: produção com `http://` lança a mensagem, e o padrão de `TRUST_PROXY` vira `false`. Se o `loadBootEnv` ficar como está, trocar o teste de reparse por um que reproduza a regra real (só chaves ausentes, arrays ignorados) e registrar que o caminho de falha do boot é coberto só pelo teste manual. | aceito → decisão 7 (`readBootEnv` puro); teste de `readBootEnv` com env cru no `env.spec.ts`; reparse removido                                                      |
| 2   | média | A regra 11 não é provada com a **senha certa**. A linha "10 tentativas erradas → a 11ª dá `429`" não diz qual senha a 11ª usa. Falta também o caso de borda em que a 10ª tentativa, com a senha certa, ainda precisa passar e zerar o contador. Uma implementação que limita na 10ª, e não na 11ª, só é pega se o teste parar exatamente no limite.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Plano de testes, linhas "Login: 10 tentativas erradas…" e "Login certo zera `login_email`"                                                                                                                           | Separar em dois testes. (a) 10 erradas e a 11ª com a **senha certa** dão `429`, sem `verifyPassword`. (b) 9 erradas e a 10ª certa dão `200`, e o `throttleRow(login_email)` fica vazio. Fazer o mesmo no `throttle.int-spec`: o `hit` número `limit` passa e o `limit + 1` lança (já está), e um `clear` depois disso deixa passar mais `limit` hits.                                                                                                                                                                     | aceito → Plano de testes (11ª com a senha certa → `429`; 9 erradas + 10ª certa → `200`; `clear` libera mais `limit`)                                                |
| 3   | média | A ordem `login_ip` → `login_email` (decisão 4) não tem teste. Se a implementação inverter a ordem, um IP já bloqueado continua consumindo o `login_email` de cada vítima que ele tenta, e nenhum teste do plano falha. O mesmo acontece no cadastro com `signup_ip` → termos: nada prova que o `400` de termos consome vaga, nem o contrário.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decisão 4; Plano de testes, linha "50 tentativas de um IP… a 51ª dá `429`, mesmo com e-mail novo"                                                                                                                    | Na linha da 51ª, verificar também que `throttleRow("login_email", e-mailNovo)` fica **vazio** (o `429` do IP saiu antes). No cadastro, um teste que fixe a ordem escolhida: com o `signup_ip` estourado, a versão de termos errada também dá `429`, e não `400`.                                                                                                                                                                                                                                                          | aceito → Plano de testes (51ª por IP deixa `login_email_ip`/`login_email` vazios; `signup_ip` estourado com termos errados → `429`)                                 |
| 4   | média | O teste das 50 tentativas por IP depende de as chamadas serem **sequenciais**, mas o plano não diz isso. Com `Promise.all`, as 50 chamadas fazem 50 hashes fictícios simultâneos contra um `hashLimiter` de 2 + 16. As chamadas a partir da 19ª recebem `503` e o teste quebra, ou passa e falha conforme a carga da CI. O 12-simultâneos do `throttle.int-spec` não tem esse problema porque não calcula hash.                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decisão 5 (`HASH_MAX_CONCURRENCY = 2`, `HASH_MAX_QUEUE = 16`, por processo e portanto por worker do Vitest); Plano de testes, linha "50 tentativas de um IP"                                                         | Escrever no plano que todo teste HTTP com mais de 18 logins ou cadastros roda em sequência (`for … await`), com um comentário no teste explicando o motivo. A concorrência fica provada no nível do `ThrottleService`, que não passa pelo hash.                                                                                                                                                                                                                                                                           | aceito → "Infra de testes", regra de sequência; linhas de 50/51/30 tentativas marcadas "em sequência"                                                               |
| 5   | média | Nada garante o isolamento por `uniqueIp()`. Ele só funciona se **todo** `inject` em rota limitada passar pelo helper. O `app.routes.int-spec.ts` já chama `POST /auth/login` e `POST /auth/signup` pelo `app.inject` cru (IP `127.0.0.1`) e hoje só não consome vaga porque o pipe recusa o corpo vazio antes. O `POST` de CORS e os testes de `413`/`text/plain` do `app-setup.int-spec` correm o mesmo risco. Se alguém mudar a ordem ou escrever um teste novo sem o helper, aparece um `429` intermitente que depende de quais arquivos rodaram em paralelo. É o tipo de falha mais difícil de diagnosticar.                                                                                                                                                                                                                                                       | `src/app.routes.int-spec.ts:45` (`testApp.app.inject({ method, url })`); `light-my-request/lib/request.js:196` (padrão `127.0.0.1`); "Infra de testes", item `uniqueIp()`                                            | Acrescentar uma guarda determinística. No teardown do `globalSetup` (`src/db/test-database.ts`) ou num `afterAll` do `app.routes.int-spec`, verificar que **não existe** linha de `auth_throttles` com `key_hash = throttleKeyHash(escopo, "127.0.0.1")` em nenhum escopo de IP, e falhar com a mensagem "use o `inject` de `auth-fixtures`". Usar `randomInt` do `node:crypto` nos dois grupos do /64.                                                                                                                   | aceito → "Infra de testes" (`teardown` do `globalSetup` em `test-database.ts`, com fallback em `afterAll`; `randomInt`)                                             |
| 6   | média | O caminho de CORS desligado (`CORS_ORIGINS` vazio, o padrão e o caso do app nativo) não tem teste, nem unit nem de integração. O `test-app.ts` sempre usa o env do `vitest.integration.config.ts` com uma origem, e o `app.routes.int-spec` passa a **exigir** `OPTIONS *`. Com isso, um `configureApp` que chamasse `enableCors({ origin: [] })` ou `enableCors()` com a lista vazia passaria em todos os testes. O segundo caso libera qualquer origem: o padrão do `@fastify/cors` é `origin: '*'`.                                                                                                                                                                                                                                                                                                                                                                 | Decisão 8 ("lista vazia = `enableCors` não é chamado"); "Infra de testes" (um único env por processo)                                                                                                                | `createTestApp({ env?: Partial<Env> })`, com o override aplicado sobre o `loadBootEnv()` antes do `createFastifyAdapter`/`configureApp`. No `app-setup.int-spec`, um segundo app com `CORS_ORIGINS: []`: o preflight de `http://localhost:8081` fica sem `access-control-allow-origin` e não há rota `OPTIONS *`. O mesmo override serve para testar o `trustProxy` de ponta a ponta (achado 7).                                                                                                                          | aceito em parte → `createTestApp({ env })` entra aqui (teste do `trustProxy` de ponta a ponta); o app com `CORS_ORIGINS: []` vai para o 0005 com o CORS ("Divisão") |
| 7   | média | O `trustProxy` é testado só na instância Fastify crua. Nenhum teste prova que o IP que chega ao `ThrottleService` pelo `@Ip()` é o do socket, e não o do header. Com o padrão (`false`), um cliente que manda um `X-Forwarded-For` diferente a cada tentativa não pode furar o `login_ip`, e esse é o caso negativo que importa para a regra 11.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | "Endpoints" (`@Ip()` → `request.ip`, `@nestjs/core/router/route-params-factory.js:50`); Plano de testes, linha `trustProxy` (só `app-setup.spec`)                                                                    | Em `auth.int-spec`: dois logins com o mesmo `remoteAddress` e valores diferentes de `X-Forwarded-For` mostram `throttleRow("login_ip", remoteAddress).attempts = 2` e nenhuma linha para os IPs do header. Com o override do achado 6 (`TRUST_PROXY: "127.0.0.1"`, conforme o achado 1 de `security-privacy`), o caso positivo também passa pelo app inteiro.                                                                                                                                                             | aceito → Plano de testes (`X-Forwarded-For` falso com `false`; caso positivo com `TRUST_PROXY: ["127.0.0.1"]` pelo override)                                        |
| 8   | média | O ramo `500` do `frameworkErrors` não tem teste. É o único que **loga**, e por isso o único em que a URL, com possível dado pessoal, poderia ir para o log. O plano testa só o `400` da URL malformada. O `414` do parâmetro longo demais também fica sem teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | "Módulos", item `createFastifyAdapter` (4xx → `bad_request`; senão `500` com `describeError`); Plano de testes, linha `frameworkErrors`                                                                              | Exportar o handler (`handleFrameworkError(error, request, reply, logger)`) e testá-lo como unit com um erro sintético não-4xx cuja `message` contém a URL: resposta `500 internal_error` e logger chamado sem a URL. Testar também um `414` real com um parâmetro acima de `maxParamLength` (100) numa rota com `:id` na instância crua.                                                                                                                                                                                  | aceito → movido para o 0005 com o `frameworkErrors` ("Divisão": `handleFrameworkError` exportado, `500` sem URL no log, `414` real)                                 |
| 9   | média | O agendamento do expurgo dentro do `hit` (no máximo uma vez a cada 10 min por processo, pelo relógio do Node) não tem teste. O `purgeExpired()` é testado chamado diretamente. "A linha vive no máximo janela + 10 min", que sustenta o contrato de exclusão, fica sem prova. `vi.useFakeTimers` não é opção segura num `int-spec`, porque o `postgres` usa timers e o comentário do `ageSession` já registra que o relógio fake não move o `now()`.                                                                                                                                                                                                                                                                                                                                                                                                                   | "Banco" > "Expurgo"; `src/test/auth-fixtures.ts` (comentário do `ageSession`)                                                                                                                                        | Se o achado 1 de `workaround` for aceito (expurgo fora do `hit`), registrar aqui só o teste do `onModuleInit`. Se o expurgo ficar no `hit`, injetar o relógio de agendamento (`now: () => number`, padrão `Date.now`) e testar como unit, com espião em `purgeExpired`: o primeiro `hit` expurga, o segundo, 9 min depois, não, e o terceiro, 10 min depois, expurga.                                                                                                                                                     | aceito → expurgo fora do `hit` (achado 1 de `workaround`); `throttle.service.spec.ts` com timers falsos, sem banco                                                  |
| 10  | baixa | O teste `503` por `vi.spyOn(hashLimiter, "run")` só funciona se o `derive` chamar `hashLimiter.run(...)` como **método** do objeto exportado. Uma referência desestruturada ou ligada (`const run = hashLimiter.run.bind(...)`) escapa do espião, e o teste passaria a falhar por um motivo que não é óbvio. Além disso, o teste unit "`hashLimiter` usa `HASH_MAX_*`" não diz como observa esses números.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | "Módulos", item `auth/password.ts`; Plano de testes, linhas `hashLimiter` e `503`                                                                                                                                    | No plano, dizer que a chamada é feita pelo objeto exportado. No teste unit, saturar o `hashLimiter` real com 2 + 16 tarefas controladas e conferir que a 19ª rejeita, sem depender de campos internos. Ou expor `readonly max`/`maxQueue`.                                                                                                                                                                                                                                                                                | aceito → decisão 5 (chamada pelo objeto exportado) e `password.spec.ts` satura o `hashLimiter` real com 2 + 16                                                      |
| 11  | baixa | Algumas comparações de prazo podem acabar usando o relógio do Node. "`expires_at ≈ now() + janela`" e "`expires_at` igual antes e depois" são deterministas só se forem feitas no banco.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Plano de testes, linhas "Janela vencida" e "Tentativa bloqueada não estende a janela"; `auth-fixtures.ts` (`expiresAtText` do 0003)                                                                                  | No `throttleRow`, devolver também `expires_at::text` e `extract(epoch from expires_at - now())`, calculados no SQL. A igualdade compara o texto, como o `expiresAtText`, e o "≈ janela" usa o intervalo do banco, entre `window*60 - 5` e `window*60`.                                                                                                                                                                                                                                                                    | aceito → `throttleRow` com `expires_at::text` e `expires_in_seconds` do banco ("Infra de testes"); linhas de janela do Plano de testes                              |

Sem achado em: o limite de concorrência em si (com promessas controladas, a ordem FIFO e a liberação da vaga quando a tarefa lança são deterministas) e o 12-simultâneos do `ThrottleService` (o pool tem `max: 10`, `database.service.ts`, então a corrida é real).

## Decisões do usuário

- 2026-12-04 (pré-aprovação, sessão principal): o usuário pré-aprovou todos os portões (A a D) deste
  ciclo, com estas orientações: interface `Mailer` com implementação de dev/teste (log, tabela de saída
  ou memória), provedor real depois; tokens de nova senha e de verificação opacos, aleatórios, guardados
  como hash, de uso único e prazo curto; a troca de senha pelo "esqueci a senha" derruba todas as
  sessões; limite de tentativas no Postgres, sem Redis. O 0004 devia reavaliar a própria divisão e, se
  grande demais, dividir em 0004 + um número novo, renumerando `docs/MVP.md`, e planejar só a primeira
  parte; "Em aberto" lista os padrões escolhidos, sem perguntas bloqueantes.
- 2026-12-04 (feature-planner, sob a pré-aprovação): dividido em **0004** (limite de tentativas, semáforo,
  CORS, `frameworkErrors`, `trustProxy`, testes de `413`/`text/plain`/URL, log do Postgres) e **0005**
  (`Mailer`, `email_tokens`, recuperação de senha e verificação de e-mail, que seguem as orientações
  acima). `docs/MVP.md` renumerado: excluir conta 0005 → 0006, telas 0006 → 0007, Pix 0007 → 0008 e
  assim por diante até termos 0015 → 0016; referências em "Decisões para o usuário" e nos
  pré-requisitos atualizadas.
- 2026-12-04 (consolidação, sob a pré-aprovação dos portões; orientações da sessão principal): arquivo e
  branch renomeados de `auth-recovery` para `auth-hardening` (nenhuma referência antiga restante no
  repositório). Aceitos os dois achados altos (`TRUST_PROXY` só `false`/lista/nomes do `proxy-addr`, com
  teste negativo e verificação no deploy; `login_email_ip` 10/15 min + teto `login_email` 100/h, com a
  nota para o 0005 de que o `password-reset/confirm` devolve sessão), todos os médios das três lentes e
  os baixos, menos o 5 de `workaround` (gravação da tentativa bloqueada fica como está). Como o PR
  passaria de ~1.300 linhas (~1.670), CORS e `frameworkErrors` (com os achados 6-parcial e 8 de
  `testability`) foram para o 0005; `docs/MVP.md` atualizado (descrições do 0004/0005 e
  pré-requisitos). Status → `aprovado` pelo portão B pré-aprovado.
- 2026-12-04 (Portão B, sessão principal, sob a pré-aprovação): respostas às perguntas da consolidação.
  1. **Tamanho:** aceito ~1.390 linhas, um PR em dois commits (base; limite de tentativas). O semáforo fica.
  2. **Números dos limites:** aceitos como padrão, continuam `[A CONFIRMAR]`.
  3. **Risco do ataque distribuído:** aceito, com a sessão devolvida pela troca de senha no 0005.
  4. **`THROTTLE_KEY_SECRET` ausente:** obrigatório só em produção. Fora de produção, se faltar, a API
     gera um segredo aleatório por processo e avisa no log uma vez (as linhas vivem no máximo ~70 min,
     então trocar o segredo a cada boot não tem efeito prático). Assim o `.env` local de quem já tem o
     projeto continua funcionando; o `.env.example` ganha a variável comentada.

- 2026-12-04 (Portão C (aprovação antecipada), sessão principal, sob a pré-aprovação dos portões):
  aplicar da auditoria:
  1. Um `429` de um escopo posterior devolve as vagas já tomadas pelos anteriores (mesmo padrão do
     `refundOnCapacity`), com teste de integração (`429` no `login_email_ip` deixa o `login_ip`
     intocado) e uma linha no `STACK.md` (o `429` devolve os anteriores; tentativas em andamento contam
     no `login_ip`, então o `Retry-After` pode exagerar numa rajada simultânea).
  2. `TRUST_PROXY` recusa `/0` e prefixos curtos (IPv4 < /8, IPv6 < /7) com mensagem clara, com testes
     negativos (inclusive `0.0.0.0/1,128.0.0.0/1`, `0.0.0.0/0`, `::/0`).
  3. `THROTTLE_KEY_SECRET` só com espaços é recusado; `docs/MVP.md` ganha o pré-requisito de deploy
     exigindo `NODE_ENV=production`.
     Mantém a divisão em dois commits.

## Implementação

2026-12-04, feature-implementer, na branch `feat/auth-hardening`, sem commit. A divisão em dois commits
segue a seção "Divisão". O estado do commit 1 foi verificado sozinho, antes do commit 2: `pnpm check` e
`pnpm test:db` verdes.

**Commit 1, base** (~615 linhas):

- `packages/shared/src/errors.ts`, `errors.test.ts`, `auth.ts` (comentário 0016)
- `apps/api/src/load-env.ts`, `app-setup.ts`, `app-setup.spec.ts` (novos), `main.ts`, `app.module.ts`
- `apps/api/src/config/env.ts`, `env.spec.ts`
- `apps/api/src/common/concurrency-limiter.ts`, `concurrency-limiter.spec.ts`, `http-errors.ts` (novos),
  `safe-exception.filter.ts`, `safe-exception.filter.spec.ts`
- `apps/api/src/auth/auth.constants.ts` (só `HASH_MAX_*`; a versão intermediária ficou guardada fora do
  repositório para o commit), `password.ts`, `password.spec.ts`
- `apps/api/src/test/test-app.ts`, `apps/api/.env.example`

**Commit 2, limite de tentativas** (~1.300 linhas sem o snapshot gerado):

- `apps/api/src/auth/auth.constants.ts` (`THROTTLE_RULES`, `ThrottleScope`, `THROTTLE_PURGE_EVERY_MS`)
- `apps/api/src/db/schema.ts`, `apps/api/drizzle/0004_auth_throttles.sql`,
  `drizzle/meta/0004_snapshot.json`, `drizzle/meta/_journal.json` (gerados por
  `pnpm db:generate --name auth_throttles`; o SQL foi revisado: tabela, PK, três checks e o índice)
- `apps/api/src/auth/throttle-key.ts`, `throttle-key.spec.ts`, `throttle.service.ts`,
  `throttle.service.spec.ts`, `throttle.int-spec.ts` (novos)
- `apps/api/src/auth/auth.service.ts`, `auth.controller.ts`, `auth.module.ts`, `auth.int-spec.ts`
- `apps/api/src/app.routes.int-spec.ts` (guarda no `afterAll`), `src/db/schema.int-spec.ts`,
  `src/db/test-database.ts`, `src/test/auth-fixtures.ts`, `vitest.integration.config.ts`
- `docs/STACK.md`, `docs/MVP.md` (já alterado na consolidação), este plano

**Comandos e resultado:**

- `pnpm format`: ok. `pnpm check`: ok (lint, typecheck; unit: shared 47, api 131, mobile 1).
- `pnpm db:migrate` (aplicou a 0004 no banco de dev vazio) e `pnpm test:db` três vezes seguidas: 165
  testes, 5 arquivos, todos verdes, saída 0.
- Scripts da CI: `ci-migrations-append-only.sh` (com `BASE_SHA=HEAD`) ok; `ci-migrations-journal.sh`
  ok; `ci-migrations-applied.sh` ok (5 = 5); `ci-migrations-in-sync.sh` falha só pelo falso positivo
  conhecido dos arquivos ainda não commitados (`db:generate` respondeu "No schema changes").
- **Guarda do `teardown`, conferida com uma falha proposital:** um teste temporário com `app.inject`
  cru em `POST /auth/signup` deixou a linha `signup_ip` de `127.0.0.1`. O `teardown` do `globalSetup`
  lançou o erro e o imprimiu ("error during close"), mas o `pnpm test:db` **saiu com 0**. Por isso a
  guarda foi para o fallback do plano: `assertDefaultInjectIpUnused(db)` em `test-database.ts`,
  chamada no `afterAll` do `app.routes.int-spec.ts` e do `auth.int-spec.ts`, antes do `app.close()`.
  A mesma falha proposital, agora no `app.routes.int-spec.ts`, deixou os dois arquivos vermelhos e a
  saída em 1. O teste temporário foi removido.

**Desvios e decisões de implementação:**

1. **`THROTTLE_KEY_SECRET`** segue o Portão B (decisão 4), e não a seção "Módulos": é obrigatório só em
   produção (um `superRefine` no `envSchema`) e tem sempre pelo menos 32 caracteres quando presente,
   inclusive vazio (`THROTTLE_KEY_SECRET=` sem valor é recusado, com a dica do `openssl`). Fora de
   produção, sem valor, `resolveThrottleKeySecret` (em `throttle.service.ts`) gera 32 bytes aleatórios
   uma vez por processo e loga um `warn` uma vez só. Os testes do `env.spec.ts` foram ajustados:
   ausente em produção → recusado; ausente em `development`/`test` → aceito; 31 caracteres → recusado
   sem ecoar o valor. Teste unit a mais em `throttle.service.spec.ts` (segredo único por processo, um
   aviso). O `.env.example` tem a variável comentada.
2. **Guarda de isolamento no `afterAll`**, e não no `teardown` (ver acima; fallback previsto no plano).
   Limite do fallback: o `afterAll` de cada arquivo só vê as linhas gravadas até ali.
3. **`refund` numa linha vencida:** o SQL é o do plano. O ramo `DELETE … attempts = 1` não olha o prazo,
   então uma linha vencida com 1 tentativa é apagada (o efeito é o mesmo de deixá-la; o próximo `hit`
   abre janela nova). O teste "linha vencida fica intocada" usa `attempts = 3`. Como o `onModuleInit`
   de outro arquivo pode expurgar a linha vencida no meio do teste, o teste segura a linha com
   `SELECT … FOR UPDATE` numa transação e espera 1,1 s (`pg_sleep`) até ela vencer: o expurgo espera o
   lock e o `refund` não (a linha vencida não casa com o `WHERE`). Custa ~1 s no `test:db`.
4. **`CapacityExceededError` fica em `common/http-errors.ts`**, como o plano manda. A classe não depende
   do Nest, mas o módulo importa `@nestjs/common` (por causa do `TooManyAttemptsException`). Então o
   `password.ts` carrega o Nest de forma transitiva pelo `concurrency-limiter.ts`. Nada quebra (o
   `throttle-key.ts`, que o `globalSetup` importa, não passa por ali).
5. **`ipThrottleKey`** também converte o IPv4 mapeado escrito em hex (`::ffff:cb00:7107` →
   `203.0.113.7`) e descarta o zone id (`%eth0`). Teste a mais no `throttle-key.spec.ts`.
6. **Login:** o `try/catch` do `CapacityExceededError` envolve o `SELECT` do usuário e o
   `verifyPassword`, e o mesmo helper (`refundOnCapacity`) serve o cadastro. O `getDummyHash()` é
   aquecido no `AuthService.onModuleInit` (commit 2, junto com o resto do `auth.service.ts`).
7. **`TRUST_PROXY`:** `"0"`, `"-1"` e `"+1"` caem na mensagem de "hop count"; item inválido numa lista
   cai na mensagem de formato, que nunca ecoa o valor.
8. **Tamanho:** ~1.900 linhas no total (commit 1 ~615; commit 2 ~1.300 sem o snapshot), acima das ~1.390
   estimadas, sobretudo pelos testes (`auth.int-spec.ts` +269, `throttle.int-spec.ts` ~230).
9. `pnpm format` (Biome) também reformatou `docs/MVP.md` e este plano (só formatação).

**Ambiente:** o Postgres já estava ligado e continua ligado. O banco de dev recebeu a migration 0004 e
três linhas de `auth_throttles` do teste manual (chaves HMAC com o segredo aleatório daquele processo;
vencem em até 60 min e saem no próximo expurgo). O `dist/` da API foi recompilado (`nest build`).

**Portão C (2026-12-04, feature-implementer):**

- Commit 2: `auth/auth.service.ts` (o laço dos escopos do login devolve os já tomados num
  `TooManyAttemptsException`; o helper `refundAll` serve esse caso e o `refundOnCapacity`);
  `auth/auth.int-spec.ts` (teste novo "gives login_ip back when login_email_ip blocks the attempt";
  o teste do teto `login_email` passou a conferir que `login_ip` e `login_email_ip` ficam sem linha);
  `docs/STACK.md` (ordem do login, `refund`, `TRUST_PROXY`); `docs/MVP.md` (pré-requisitos de
  `TRUST_PROXY` e `NODE_ENV=production`).
- Commit 1: `config/env.ts` (`checkTrustProxyItem` devolve `ok`/`invalid`/`too_broad`; piso
  `TRUST_PROXY_MIN_PREFIX` /8 e /7, mensagem própria que não ecoa o valor; `THROTTLE_KEY_SECRET` com um
  `refine` contra só espaços) e `config/env.spec.ts` (6 casos de CIDR largo, 2 de piso aceito, 2 de
  segredo só com espaços). O `env.ts` não importa o `auth.constants.ts`, então a versão intermediária
  guardada no scratchpad continua válida para o commit 1.
- Comandos: `pnpm format` ok; `pnpm check` ok (api 141 unit); `pnpm test:db` três vezes, 166 testes,
  saída 0. Sem migration nova.
- Desvio: nenhum. O `/7` em IPv6 casa com o `uniquelocal` (`fc00::/7`) do `proxy-addr`. Depois disto
  o teste manual antigo daria `login_ip` 10 (não 11) após o 11º login bloqueado.

## Auditoria

2026-12-04, implementation-auditor, sobre a árvore não commitada da `feat/auth-hardening`. Verificado
nesta auditoria: `pnpm check` verde (api 131 unit); `pnpm test:db` duas vezes seguidas, 165 testes,
saída 0 (~5 s). No banco de dev (só leitura): 5 migrations aplicadas; `\d auth_throttles` bate com o
plano (PK, três checks, índice em `expires_at`); as três linhas do teste manual só têm hex de 64.
Sondas com o `dist/` recompilado (scripts no scratchpad, sem tocar no código): `envSchema` e
`ipThrottleKey` com entradas de borda; Fastify cru com `trustProxy` de CIDR amplo.

### Completude

Tudo o que está em "Arquivos" existe e faz o que a linha diz. Desvios, todos registrados em
"Implementação":

- **`THROTTLE_KEY_SECRET` opcional fora de produção** (segredo aleatório por processo + um `warn`):
  segue o Portão B, não a seção "Módulos". Coerente e testado (`env.spec.ts`, `throttle.service.spec.ts`).
- **Guarda do `127.0.0.1` no `afterAll`**, não no `teardown`: o fallback previsto, com a prova da
  falha proposital registrada. Limite real: o `throttle.int-spec.ts` não tem a guarda (não usa HTTP,
  então não precisa) e cada `afterAll` só vê o que foi gravado até ali.
- **Extras fora do plano, benignos:** `ipThrottleKey` trata IPv4 mapeado em hex e zone id; teste de
  "tarefa que lança de forma síncrona" no limitador; teste de "espera o expurgo em andamento no
  shutdown".
- **Tamanho:** ~1.900 linhas contra ~1.390 estimadas (e teto ~1.300). A divisão em dois commits ainda
  não existe: depende de uma versão intermediária do `auth.constants.ts` guardada **fora do
  repositório**. Se ela se perder, o commit 1 não compila sozinho do jeito descrito.
- **Docs:** `STACK.md` cobre tudo o que o plano pediu (tabela, HMAC, /64, `refund`, expurgo, semáforo,
  `TRUST_PROXY`, `readBootEnv`, regras de teste, 0016). `.env.example` ok. Falta dizer que um `429` de
  um escopo posterior **deixa consumidos os anteriores** (ver edge case 1).
- **Plano de testes:** todas as linhas têm teste correspondente, inclusive o manual pelo servidor.

### Edge cases

| #   | Caso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Tentativa bloqueada em `login_email_ip`/`login_email` gasta `login_ip`.** O `login` faz `hit(login_ip)` e só depois toma o `429` do escopo seguinte; nada devolve o `login_ip`. Um motorista bloqueado no próprio e-mail que insiste 40 vezes atrás de um CGNAT tranca o IP inteiro por 15 min, sem nenhuma senha errada a mais. Contradiz o Objetivo ("o limite por IP conta só as tentativas **erradas**").                                                                                                                   | **Quebra a regra declarada** (falha para o lado seguro: bloqueia mais, nunca menos). Evidência: banco de dev depois do teste manual (10 × `401` + 1 × `429`): `login_ip = 11`, `login_email_ip = 11`, `login_email = 10`. O `429` não testou senha, mesmo argumento do `refund` no `503`.                                                                                                                                                 |
| 2   | **Rajada simultânea de logins certos no mesmo IP (CGNAT na troca de turno).** O `hit(login_ip)` conta a tentativa em andamento antes de saber o resultado; o `refund` vem só depois do hash. Com 49 falhas na janela, 2 logins certos simultâneos: um leva `429` com `Retry-After` de até 900 s, embora 1 s depois passasse. 51 logins certos **simultâneos** (não em sequência) também dão `429` ao último.                                                                                                                      | **Falha de forma segura**, mas o `Retry-After` engana (o 0007 vai mostrar "15 minutos"). O teste de CGNAT prova só o caso sequencial. Por raciocínio sobre o SQL e a ordem em `auth.service.ts`; não reproduzido.                                                                                                                                                                                                                         |
| 3   | **`TRUST_PROXY` com CIDR amplo.** `0.0.0.0/1,128.0.0.0/1` (o mesmo vale, por construção, para prefixos IPv6 curtos; não sondado) passa no `envSchema` e no Fastify, e `request.ip` vira o `X-Forwarded-For` de **qualquer** cliente: é o `true` recusado, por outro nome. `0.0.0.0/0` e `::/0` passam no `envSchema` mas o Fastify lança `invalid range on address` no construtor (boot falha, com mensagem que não é a do env). A verificação do deploy (linha `login_ip` com o IP do cliente) **não** detecta confiança demais. | **Quebra** a garantia da decisão 9 por configuração (sonda: Fastify cru com `["0.0.0.0/1","128.0.0.0/1"]`, socket `198.51.100.9`, `X-Forwarded-For: 6.6.6.6` → `request.ip = 6.6.6.6`). `/0`: falha segura.                                                                                                                                                                                                                               |
| 4   | Concorrência no `hit` (chave nova, linha vencida, linha no limite).                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Trata.** `ON CONFLICT DO UPDATE` serializa por linha; em READ COMMITTED o segundo `UPDATE` reavalia o `CASE` sobre a linha já renovada. Provado: 12 simultâneos → exatamente 10.                                                                                                                                                                                                                                                        |
| 5   | Concorrência no `refund` (dois `refund`, ou `refund` + `hit`, na mesma linha).                                                                                                                                                                                                                                                                                                                                                                                                                                                    | **Falha de forma segura.** O ramo que não casou no snapshot não é reavaliado (ex.: `attempts` 1 → 2 por um `hit` concorrente; o `DELETE` reavalia e desiste, o `UPDATE` já tinha descartado). Perde-se um `refund` e o contador fica 1 acima, nunca abaixo. Sem teste (aceitável).                                                                                                                                                        |
| 6   | `refund` depois de a janela virar (hash lento, `hit` de outro pedido abre janela nova com 1).                                                                                                                                                                                                                                                                                                                                                                                                                                     | **Falha de forma insegura em 1 unidade:** o `refund` apaga/decrementa uma tentativa da janela nova. Irrelevante com esses números.                                                                                                                                                                                                                                                                                                        |
| 7   | Borda da janela: `hit` usa `expires_at <= now()`, expurgo usa `<`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Trata.** No instante exato o `hit` abre janela nova e o expurgo ainda não apaga; sem corrida que perca a linha. Tudo no relógio do banco: fuso e relógio do Node não entram.                                                                                                                                                                                                                                                            |
| 8   | Normalização de IP: `::a.b.c.d` (IPv4-compatível, obsoleto), `::ffff:0:a.b.c.d` (SIIT) e `64:ff9b::a.b.c.d` (NAT64).                                                                                                                                                                                                                                                                                                                                                                                                              | **Falha de forma segura.** Sonda: os dois primeiros caem em `0:0:0:0::/64` (o mesmo balde de `::1`) e o NAT64 em `64:ff9b:0:0::/64`, ou seja, todos os clientes IPv4 vindos de um tradutor dividem um balde. Só acontece se o servidor receber IPv6 traduzido; o pré-requisito do deploy (conferir a linha `login_ip`) pega.                                                                                                              |
| 9   | Valor que não é IP (`request.ip` `undefined` com socket já fechado, proxy que escreve `ip:porta`).                                                                                                                                                                                                                                                                                                                                                                                                                                | **Falha de forma segura** (balde `invalid`, restritivo). Mas o `warn` sai em **cada** cálculo de chave: 2 por tentativa e mais 2 no sucesso; com um proxy mal configurado, inunda o log (sem dado pessoal).                                                                                                                                                                                                                               |
| 10  | `TRUST_PROXY` `FALSE`, vazio, `false`, `10.0.0.0/08`, `fe80::1%eth0`, máscara `10.0.0.0/255.0.0.0`.                                                                                                                                                                                                                                                                                                                                                                                                                               | **Trata.** Sonda: `FALSE`, vazio e máscara recusados no boot; `false` → `false`; `/08` e zone id aceitos pelo env e pelo Fastify, com o comportamento esperado.                                                                                                                                                                                                                                                                           |
| 11  | `THROTTLE_KEY_SECRET` com 32 espaços; `NODE_ENV` esquecido no deploy.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 32 espaços **aceitos** (sonda). Sem `NODE_ENV=production`, o segredo vira aleatório **por processo**: com 2+ instâncias os contadores se dividem e os limites se multiplicam pelo número de instâncias (só um `warn`). Mesmo risco já existente da guarda dos termos. Falha aberta parcial, depende do deploy.                                                                                                                            |
| 12  | `503` de capacidade: devolução de vagas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | **Trata.** `refundOnCapacity` envolve o `SELECT` + `verifyPassword` (inclusive o hash fictício) e o `hashPassword` do cadastro; teste com linhas iguais antes e depois. Se o próprio `refund` falhar, sai `500` logado (aceitável).                                                                                                                                                                                                       |
| 13  | Semáforo: tarefa que lança (síncrona ou assíncrona), passagem FIFO da vaga, fila cheia.                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Trata**, com testes. `CapacityExceededError` sai antes de qualquer cálculo; `getDummyHash` rejeitado limpa o cache e tenta de novo depois.                                                                                                                                                                                                                                                                                              |
| 14  | Expurgo: falha, sobreposição, shutdown no meio.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Trata.** `runningPurge` evita sobreposição; erro vai para `describeError`; `beforeApplicationShutdown` espera a promessa antes do pool fechar. O expurgo do boot com banco fora do ar derruba o boot (coerente com o resto). Testado com timers falsos.                                                                                                                                                                                 |
| 15  | Boot com env inválido.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **Trata.** `load-env` avalia antes do `AppModule` (ordem dos imports ESM); `readBootEnv` lança a mensagem do `validateEnv`; manual registrado (saída 1, sem `unhandledRejection`).                                                                                                                                                                                                                                                        |
| 16  | Determinismo do `test:db`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **Verde e estável** (2 rodadas aqui, 3 na implementação). Riscos residuais: o expurgo do boot de **outro arquivo** pode apagar a linha envelhecida em "opens a new window" antes do `hit`; o teste passa igual, mas aí exercita o ramo `INSERT` e não o `CASE` da janela vencida (cobertura não determinística). O teste do `refund` em linha vencida custa ~1,1 s com `pg_sleep` + `FOR UPDATE`, correto (o `refund` não espera o lock). |

### Notas

| Aspecto               | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                | Agora ou depois                                                                                                                                                           |
| --------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras  | 8    | (a) devolver as vagas já tomadas (`login_ip`, e `login_email_ip` quando o bloqueio vem do `login_email`) quando um escopo posterior dá `429`, com teste (edge 1); (b) registrar em "Em aberto" que tentativas em andamento contam no `login_ip` e que o `Retry-After` pode exagerar numa rajada (edge 2).                                                                          | (a) **agora**: contradiz o Objetivo e o teste de CGNAT, é ~10 linhas. (b) depois (0007 decide a mensagem; registrar agora custa uma linha)                                |
| Modelagem/design      | 9    | `CapacityExceededError` num módulo sem Nest (hoje o `password.ts` carrega o Nest transitivamente); `invalid` logado uma vez por requisição, não por chave.                                                                                                                                                                                                                         | depois: não muda comportamento                                                                                                                                            |
| Legibilidade          | 9    | Nada de relevante; o `login` com `taken[]` + `refundOnCapacity` está claro. Se (a) entrar, manter o mesmo helper para os dois tipos de devolução.                                                                                                                                                                                                                                  | depois                                                                                                                                                                    |
| Testes                | 8    | Teste do edge 1 (`429` de `login_email_ip` não altera `login_ip`); teste negativo de CIDR amplo no `env.spec.ts`; "opens a new window" provando o ramo `CASE` (ex.: segurar a linha com `FOR UPDATE` como no teste do `refund`, ou `ageThrottle` para segundos à frente + `pg_sleep`); `ipThrottleKey` com NAT64/`::a.b.c.d` documentando o balde.                                 | os dois primeiros **agora** (acompanham as correções); os outros depois                                                                                                   |
| Escalabilidade        | 8    | Login certo faz 6 idas ao banco de limite em série (3 `hit` + `refund` + 2 `clear`): juntar em uma CTE por fase; tentativa bloqueada ainda grava (Em aberto 8); rotação de /64 IPv6 cria linhas sem teto além do expurgo.                                                                                                                                                          | depois: números do MVP e pool local; medir no plano do deploy                                                                                                             |
| Segurança/privacidade | 8    | (a) `TRUST_PROXY` recusar CIDR amplo demais (no mínimo `/0`, alinhando a mensagem com o Fastify; idealmente um piso, ex. `< /8` em IPv4 e `< /7` em IPv6, com a mesma mensagem do `true`) (edge 3); (b) recusar segredo só com espaços; (c) o deploy exigir `NODE_ENV=production` explicitamente (edge 11). Privacidade em si (HMAC, nada em claro, log sem valor): ok, com teste. | (a) **agora**: é a garantia da decisão 9 e a verificação do deploy não pega; poucas linhas. (b) depois. (c) depois, no plano do deploy (já vale para a guarda dos termos) |
| Manutenibilidade      | 8    | PR ~1.900 linhas (+37% sobre a estimativa); o commit 1 depende de um `auth.constants.ts` intermediário fora do repositório.                                                                                                                                                                                                                                                        | ao commitar: gerar o commit 1 antes de perder o arquivo intermediário, ou aceitar um commit só e registrar                                                                |
| Documentação          | 9    | `STACK.md`: dizer que um `429` deixa consumidos os escopos anteriores (ou o contrário, se (a) entrar) e que tentativas em andamento contam no `login_ip`.                                                                                                                                                                                                                          | junto com a correção (a) de Corretude                                                                                                                                     |

**Itens "agora":** (1) devolver as vagas anteriores quando um escopo posterior bloqueia, com teste e
linha no `STACK.md`; (2) `TRUST_PROXY` recusando CIDR amplo (pelo menos `/0`; piso recomendado), com
teste negativo; (3) ao commitar, resolver a divisão em dois commits antes de perder o
`auth.constants.ts` intermediário.

## Testes manuais

2026-12-04, feature-implementer. Usou `nest build` + `node dist/main.js` na porta 3999 em vez do
`pnpm dev:api`, para não deixar watchers ligados. O servidor foi parado no fim.

- `TRUST_PROXY=1`: o boot falha com "TRUST_PROXY must list the proxy addresses, not a hop count or
  true: …" (`→ at TRUST_PROXY`), saída 1, sem `unhandledRejection`.
- `NODE_ENV=production` sem `THROTTLE_KEY_SECRET`: o boot falha com "required in production (generate
  one with `openssl rand -base64 32`) → at THROTTLE_KEY_SECRET", saída 1.
- Sem `THROTTLE_KEY_SECRET` em dev: sobe, com um único `WARN [ThrottleService] THROTTLE_KEY_SECRET is
  not set: …`.
- 11 logins errados por `curl` com o mesmo e-mail inexistente: dez `401` e, no 11º,
  `429` com `Retry-After: 900`. Em `auth_throttles` ficaram três linhas (`login_ip` 11,
  `login_email_ip` 11, `login_email` 10), só com hex de 64 caracteres. Nenhuma coluna contém o
  e-mail nem `127.0.0.1`.

Portão C (2026-12-04): nada novo foi testado à mão; os itens do portão estão cobertos pelos testes
unit (`env.spec.ts`) e de integração (`auth.int-spec.ts`). O teste manual acima continua valendo como
passo 6, com a ressalva de que hoje o `login_ip` ficaria em 10 depois do 11º login (o `429` devolve a
vaga).
