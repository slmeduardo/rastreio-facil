# 0007 — API: CORS (`CORS_ORIGINS`), só corpos JSON e erros do roteador do Fastify

- **Status:** commitado
- **Branch:** feat/cors-framework-errors (empilhada sobre `feat/email-verification`; o PR aponta para ela
  até o 0006 entrar na `main`).
- **Regras:** 11 (o app web precisa ler o `Retry-After` do `429`; o limite por IP não pode ser diluído
  por formulários de outros sites), 12 ("criptografados em trânsito": só `https://` em produção), 13
  (privacidade: nenhuma URL, e-mail ou token no log). Contrato de erro do 0003 (decisão 5: "toda resposta
  de erro é um `ApiError` com `code` estável").

## Objetivo

Ainda não há tela (as telas são o **0009**). O que muda é a API, que fica pronta para o app rodando no
navegador (Expo web, `pnpm web`, e depois o site):

- **O app web consegue falar com a API.** Hoje o navegador bloqueia toda chamada de
  `http://localhost:8081` para `http://localhost:3000`. Com `CORS_ORIGINS=http://localhost:8081` no
  `.env`, cadastro, login e "esqueci a senha" funcionam no navegador. O app nativo (iOS/Android) não usa
  CORS e não muda nada.
- **O motorista vê "tente de novo em 12 minutos" também no navegador.** O `Retry-After` do `429` e do
  `503` de capacidade passa a ser legível pelo JavaScript de outra origem
  (`Access-Control-Expose-Headers`), e as respostas de erro (`401`, `429`) levam os headers de CORS,
  para o app mostrar a mensagem certa em vez de "erro de rede".
- **Nenhum site estranho lê respostas da API nem dispara cadastros e e-mails pelo navegador de
  alguém.** Só as origens listadas, escritas exatamente como o navegador as manda; `*` (sozinho ou dentro
  do host) e `null` são recusados; em produção só `https://`. Lista vazia (o padrão) = CORS desligado,
  nunca "libera tudo". E a API só aceita corpo `application/json`: um `<form method=post>` de outro site
  (`x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, os tipos que o navegador manda sem
  preflight) recebe `415` sem criar conta nem enviar e-mail. Sem isso, o CORS só barraria a leitura da
  resposta, e um site malicioso poderia usar os navegadores dos visitantes para criar contas ou disparar
  "esqueci a senha" de muitos IPs, diluindo o limite por IP (regra 11).
- **Toda resposta de erro segue o contrato, mesmo a que nasce no roteador do Fastify.** URL malformada
  (`GET /%E0%A4%A`) vira `400 {"code":"bad_request"}` (antes saía o erro cru do Fastify, com a URL), sem
  repetir a URL; parâmetro longo demais vira `414 {"code":"bad_request"}`; qualquer outro erro do
  roteador vira `500 internal_error`, e o log leva só nome, código e stack, nunca a URL (que pode ter
  e-mail na query). Esses erros não chegam ao `SafeExceptionFilter`: quem responde é o
  `handleFrameworkError` (`app-setup.ts`), sem CORS e sem hooks (o navegador vê erro de rede, e o app
  nunca gera essas URLs). (reescrito pela decisão "depois do bloqueio da implementação", 2026-12-05)

Como saberemos: os testes de integração do `app-setup.int-spec.ts` (preflight aceito e recusado, `429`
com `Retry-After` legível, app com lista vazia sem `OPTIONS *`, corpo de formulário recusado sem efeito
colateral, `413`, URL malformada) e os unit do `handleFrameworkError` em `app-setup.spec.ts` (`400`,
`414`, `500` sem URL no log) passam; `pnpm web` + `pnpm dev:api` fazem login no navegador.

## Fora de escopo

- Telas e a mensagem de cada código: **0009**.
- Headers de segurança (`app.useSecurityHeaders()`/HSTS): plano do deploy ("Pré-requisitos do primeiro
  deploy", HTTPS com HSTS). O `frameworkErrors` do Nest foi substituído pelo `handleFrameworkError`,
  cujas respostas não passam por hook: o deploy escreve os headers de segurança também nele (item
  registrado em `docs/MVP.md`). (reescrito pela decisão "depois do bloqueio da implementação", 2026-12-05)
- Teste de `414` de ponta a ponta no app: não há rota com parâmetro (`:id`) ainda; o primeiro plano que
  criar uma (cargas) acrescenta o caso no `app-setup.int-spec.ts`. Aqui o `414` é provado no unit do
  `handleFrameworkError` (`app-setup.spec.ts`).
- CORS no `503` do desligamento (`return503OnClosing`): responde antes do `corsHook` do adaptador, então
  o navegador mostra "erro de rede" durante o deploy, o que é aceitável.
- Cookies/`credentials`: a sessão é token no header `Authorization` (STACK.md, Autenticação).

## Divisão

Não precisa: um domínio ("superfície HTTP do app"), ~410 linhas com testes (~65% testes), um commit
(dentro do alvo de ~500 das decisões). Origem: linha 0007 de `docs/MVP.md`; detalhes vindos do 0004
(achados 6 e 8 de testes, revisão de CORS/`frameworkErrors`) e da divisão do 0005.

## Solução

### 1. `CORS_ORIGINS` no `envSchema` (`config/env.ts`)

- String opcional, padrão `""`; separada por vírgula, cada item com `trim`, itens vazios descartados.
  Resultado: `string[]` (vazio = CORS desligado).
- Cada item precisa ser **origem canônica**: `URL.parse(item)?.origin === item` (sem caminho, query,
  fragmento nem barra final; host em minúsculas; sem porta padrão, então `https://a.com:443` e
  `https://App.com` são recusados). O `@fastify/cors@11.4.3` compara por igualdade exata
  (`isRequestOriginAllowed`), e o navegador manda o `Origin` nessa forma: um item fora dela falharia em
  silêncio.
- `*` em **qualquer posição** do item (`*`, `https://*.a.com`) e `null` recusados com mensagem própria:
  `*` sozinho vira `Access-Control-Allow-Origin: *` (`index.js:145` e `:280`); `https://*.a.com` passa no
  teste de origem canônica, mas nunca casa (a comparação é exata), e quem configura acharia que é
  curinga. `null` é a origem de `file://` e iframes com sandbox.
- Esquema só `http:` ou `https:`; com `NODE_ENV=production`, todos `https:` (no `superRefine`, como o
  `APP_URL`). Regra 12 ("criptografados em trânsito").
- Mensagens sem ecoar o valor, apontando o item pela posição (`CORS_ORIGINS item 2 must be …`), no padrão
  do `TRUST_PROXY` e do `APP_URL`. As constantes `APP_URL_CANONICAL` e `APP_URL_SCHEME` viram
  `ORIGIN_CANONICAL` e `ORIGIN_SCHEME`, usadas pelos dois.
- Função pura `checkOrigin(item): "ok" | "wildcard" | "null" | "not_canonical" | "bad_scheme"` no mesmo
  arquivo, para o `transform` (o `APP_URL` fica como está, para não mexer em validação já testada).
  `"wildcard"` quando `item.includes("*")`, checado antes do `URL.parse`.

### 2. `configureApp(app, env)` e `APP_OPTIONS` em `app-setup.ts`

```ts
export const APP_OPTIONS = { bodyParser: false } as const satisfies NestApplicationOptions;
export function configureApp(app: NestFastifyApplication, env: Pick<Env, "CORS_ORIGINS">): void;
```

- `configureApp` é o único lugar que configura a aplicação Nest; chamado pelo `main.ts` (antes do
  `listen`) e pelo `createTestApp` (antes do hook `onRoute` e do `init`). `APP_OPTIONS` é passado por
  ambos (`NestFactory.create(AppModule, adapter, APP_OPTIONS)` e
  `moduleRef.createNestApplication(adapter, APP_OPTIONS)`). Assim o teste exercita o código de produção
  (achado 5 do 0003).
- Lista vazia → `enableCors` **não é chamado** (o padrão do `@fastify/cors` é `origin: '*'`).
- Lista não vazia → `app.enableCors({ origin: env.CORS_ORIGINS, methods: ["GET", "HEAD", "POST",
  "PATCH", "DELETE"], allowedHeaders: ["Authorization", "Content-Type"], exposedHeaders:
  ["Retry-After"], maxAge: 600, credentials: false, strictPreflight: false })`.
  - `exposedHeaders: ["Retry-After"]`: sem isso o JS de outra origem não lê o header (não é
    "safelisted"), e o 0009 não consegue mostrar o tempo de espera (regra 11).
  - `allowedHeaders` explícito em vez de refletir o que o navegador pedir.
  - `methods` com `PATCH`/`DELETE` já previstos (excluir conta, edição de carga), para o próximo plano
    não esquecer o CORS.
  - `maxAge: 600`: o navegador guarda o preflight por 10 min (menos uma ida e volta por chamada).
  - `strictPreflight: false`: com `true`, um `OPTIONS` sem `Origin` responde `400 text/plain "Invalid
    Preflight Request"`, fora do contrato `ApiError`. Com `false`, responde `204` vazio. Em aberto 2.
- O hook `onRequest` do CORS roda antes do guard e do filtro (adaptador do Nest 12.6, `corsHook`), então
  `401`, `429` e o `503` de capacidade (`CapacityExceededError`) levam `Access-Control-Allow-Origin`
  quando a origem é permitida. O `503` do desligamento (`return503OnClosing`) responde antes do
  `corsHook` (`fastify-adapter.js:325-350`) e não leva CORS: o app mostra erro de rede, aceitável.

### 3. Só corpos `application/json` (regra 11)

O CORS não impede o envio de pedidos "simples": um formulário de outro site faz `POST` com
`application/x-www-form-urlencoded`, `multipart/form-data` ou `text/plain` sem preflight. Hoje o Nest
registra o parser urlencoded (`fastify-adapter.js:904`), e como todos os campos de signup, login e
forgot-password são strings (`packages/shared/src/auth.ts:43-68`), o pedido passa no Zod e chega ao
handler.

- `APP_OPTIONS.bodyParser = false`: o Nest não registra nem o urlencoded nem o JSON dele
  (`nest-application.js:131-132`). O parser `application/json` nativo do Fastify continua (com o
  `bodyLimit` do `createFastifyAdapter` e `onProtoPoisoning`/`onConstructorPoisoning: "error"`, padrões
  do Fastify).
- `createFastifyAdapter` remove o parser `text/plain` nativo do Fastify
  (`instance.removeContentTypeParser("text/plain")`), o outro tipo "simples" que o Fastify aceita por
  padrão. `multipart/form-data` não tem parser registrado.
- Resultado: qualquer `Content-Type` que não seja JSON → Fastify `FST_ERR_CTP_INVALID_MEDIA_TYPE` (415)
  → o Nest converte em `HttpException(…, 415, { cause })` (`mapException`, `:1181-1188`) → o filtro
  responde `415 {"code":"bad_request"}` (`default` do `bodyForStatus`), antes do guard de throttle e do
  handler: nenhum usuário criado, nenhuma linha em `auth_throttles`, nenhum e-mail. Todo `POST` com corpo
  que o navegador mande de outra origem passa a exigir preflight, que o CORS recusa para origem não
  listada.
- JSON malformado, corpo vazio com `content-type: application/json` e `413` continuam como no 0003
  (`400 invalid_body` / `413 payload_too_large`); os testes existentes do 0003/0004 guardam isso, e o
  `413` ganha caso no novo arquivo.
- `415` com `code: "bad_request"`, sem código novo em `API_ERROR_CODES` (o app nunca manda outro tipo).
  Em aberto 7.

### 4. Erros do roteador: `handleFrameworkError` no `frameworkErrors`

Reescrito pela decisão "depois do bloqueio da implementação", 2026-12-05. O desenho anterior (manter o `frameworkErrors` do Nest e mapear
`FST_ERR_BAD_URL` no `SafeExceptionFilter` com `isBadUrlError`) foi abandonado: o Fastify responde aos
erros do roteador com o contexto criado antes de o Nest instalar o handler dele, então o filtro nunca
roda e a URL voltava no corpo (causa em "Implementação").

O Fastify responde URL malformada (`FST_ERR_BAD_URL`, 400), parâmetro longo demais
(`FST_ERR_MAX_PARAM_LENGTH`, 414) e erro de constraint assíncrona (`FST_ERR_ASYNC_CONSTRAINT`, 5xx) no
roteador, antes de qualquer hook (`fastify.js:679-742`).

- `handleFrameworkError(error, request, reply)`, exportado de `app-setup.ts` e ligado no
  `frameworkErrors` do `createFastifyAdapter`: `statusCode` 4xx mantém o status com
  `{ code: "bad_request" }`; qualquer outro vira `500 {"code":"internal_error"}`, com log só pelo
  `describeError` (nunca a mensagem, que traz a URL). Regra 13 e contrato do 0003. Escreve em
  `reply.raw` (ver "Desvios" em "Implementação").
- As respostas não passam por nenhum hook: sem CORS e sem headers de segurança. Perda do `securityHook`
  do Nest registrada para o deploy (`docs/MVP.md`).
- O `SafeExceptionFilter` não muda (só o comentário). `414 bad_request`: Em aberto 3.

### 5. Testes e ambiente

- `vitest.integration.config.ts`: `CORS_ORIGINS: "http://localhost:8081"` no `test.env`, para o app de
  teste padrão subir com CORS ligado (o caminho de produção do Expo web).
- `createTestApp({ env })`: o override passa a valer também para o `configureApp` (comentário
  atualizado: adaptador **e** `configureApp`; o `ConfigService` continua lendo o `process.env`); usa
  `APP_OPTIONS`.
- `app.routes.int-spec.ts`: o passeio por rotas ignora exatamente `"OPTIONS *"` (rota do
  `@fastify/cors`, sem guard do Nest) e exige que ela exista no app padrão; qualquer outra rota
  `OPTIONS` continua falhando no `isMethod`.
- Todo `inject` em rota limitada passa pelo `inject` de `auth-fixtures` (`uniqueIp()`); a guarda
  `assertDefaultInjectIpUnused` vale também no novo arquivo.

### 6. Documentação

- `.env.example`: `CORS_ORIGINS=http://localhost:8081` com comentário (origens exatas, separadas por
  vírgula; vazio desliga; só `https://` em produção; nunca `*`).
- `docs/STACK.md`: uma linha em "Comandos"/API dizendo que o `pnpm web` precisa do `CORS_ORIGINS` do
  `.env.example`, e uma em "API" dizendo que a API só aceita corpo `application/json` (`415` para o
  resto).
- `docs/MVP.md`: nada agora; o item "Plano 0007 entregue" é marcado quando o PR estiver na `main`.

## Arquivos

| Arquivo                                        | Criar / alterar | O quê                                                                                                                     |
| ---------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/config/env.ts`                   | alterar         | `CORS_ORIGINS` (`checkOrigin`, `*` em qualquer posição, `https` em produção), `ORIGIN_*`                                  |
| `apps/api/src/config/env.spec.ts`              | alterar         | casos de `CORS_ORIGINS`                                                                                                   |
| `apps/api/src/app-setup.ts`                    | alterar         | `configureApp`, `APP_OPTIONS`; `removeContentTypeParser("text/plain")` e `handleFrameworkError` no `createFastifyAdapter` |
| `apps/api/src/app-setup.spec.ts`               | alterar         | unit do `handleFrameworkError` (`400`, `414`, `500` sem URL no log) (reescrito pela decisão pós-bloqueio)                 |
| `apps/api/src/common/safe-exception.filter.ts` | alterar         | só o comentário: os erros do roteador não passam pelo filtro (reescrito pela decisão pós-bloqueio)                        |
| `apps/api/src/app-setup.int-spec.ts`           | criar           | CORS (lista, lista vazia, `429`, origem não listada), só JSON, `413`, URL malformada                                      |
| `apps/api/src/main.ts`                         | alterar         | `APP_OPTIONS` no `NestFactory.create`; `configureApp(app, env)` antes do `listen`                                         |
| `apps/api/src/test/test-app.ts`                | alterar         | `APP_OPTIONS`; chama `configureApp(app, env)`; comentário do override                                                     |
| `apps/api/src/app.routes.int-spec.ts`          | alterar         | ignora e exige `OPTIONS *`                                                                                                |
| `apps/api/vitest.integration.config.ts`        | alterar         | `CORS_ORIGINS` no `test.env`                                                                                              |
| `apps/api/.env.example`                        | alterar         | `CORS_ORIGINS`                                                                                                            |
| `docs/STACK.md`                                | alterar         | nota do `CORS_ORIGINS` para o `pnpm web`; só `application/json`                                                           |

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                                               | Teste                     | Tipo   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------ |
| Ausente/vazio/só vírgulas e espaços → `[]`; `" http://localhost:8081 , https://a.test "` → dois itens limpos                                                                                                                                                                        | `env.spec.ts`             | unit   |
| Recusa barra final, caminho, query, maiúsculas no host, porta padrão (`:443`), `*`, `https://*.a.com`, `null`, `ftp://`, texto que não é URL; a mensagem cita a posição e não o valor                                                                                               | `env.spec.ts`             | unit   |
| Produção recusa um item `http://` entre outros `https://`; aceita todos `https://`; fora de produção aceita `http://localhost:8081` (regra 12)                                                                                                                                      | `env.spec.ts`             | unit   |
| `readBootEnv` com env cru: `CORS_ORIGINS` string vira array                                                                                                                                                                                                                         | `env.spec.ts`             | unit   |
| `handleFrameworkError`: erro com `statusCode` 400 (`FST_ERR_BAD_URL`) e 414 (`FST_ERR_MAX_PARAM_LENGTH`) → mesmo status com `bad_request`, sem log nem URL no corpo; sem 4xx (`FST_ERR_ASYNC_CONSTRAINT`) → `500 internal_error`, log sem URL (reescrito pela decisão pós-bloqueio) | `app-setup.spec.ts`       | unit   |
| Preflight de `http://localhost:8081` (`OPTIONS /auth/login`, `POST`, `content-type`) → `204`, `allow-origin` igual à origem, `vary` com `Origin`, `allow-headers`, `max-age: 600`, sem `allow-credentials`                                                                          | `app-setup.int-spec.ts`   | db     |
| Preflight de origem não listada (`https://evil.test`) → `204`, sem `access-control-allow-origin` nem `access-control-allow-credentials`, `vary` com `Origin`; `http://localhost:8081/` (com barra) → sem `allow-origin`                                                             | `app-setup.int-spec.ts`   | db     |
| `GET /auth/me` sem token com origem permitida → `401 unauthorized` com `allow-origin` e `expose-headers` contendo `Retry-After`                                                                                                                                                     | `app-setup.int-spec.ts`   | db     |
| `429` real: logins errados repetidos com o mesmo `uniqueIp()` e `Origin: http://localhost:8081` até o limite → `429 too_many_attempts` com `access-control-allow-origin`, `access-control-expose-headers` contendo `Retry-After` e o próprio `Retry-After` (regra 11)               | `app-setup.int-spec.ts`   | db     |
| `OPTIONS /auth/login` sem `Origin` → `204` vazio (nunca `text/plain`)                                                                                                                                                                                                               | `app-setup.int-spec.ts`   | db     |
| App com `createTestApp({ env: { CORS_ORIGINS: [] } })`: preflight sem `allow-origin` e `404 not_found`; `routes` sem `OPTIONS *` (prova que `enableCors` não foi chamado e não há `*`)                                                                                              | `app-setup.int-spec.ts`   | db     |
| Só JSON: `POST /auth/signup` com corpo válido em `application/x-www-form-urlencoded` → `415 bad_request` (`ApiError`), nenhuma linha em `users` para o e-mail (`rowsFor`), nenhuma em `auth_throttles` para o IP                                                                    | `app-setup.int-spec.ts`   | db     |
| Só JSON: `POST /auth/forgot-password` urlencoded com e-mail de usuário existente (`createUserWithSession`) → `415 bad_request`, nenhum e-mail (`mailsTo` vazio), nenhum token (`emailTokenRows` vazio)                                                                              | `app-setup.int-spec.ts`   | db     |
| Só JSON: `POST /auth/login` com `text/plain` e com `multipart/form-data` → `415 bad_request`; o mesmo corpo em `application/json` continua chegando ao handler (`401 invalid_credentials` ou o código atual)                                                                        | `app-setup.int-spec.ts`   | db     |
| Só JSON: `POST /auth/signup` com corpo e sem `Content-Type` (vetor `fetch` `no-cors` + `Blob`) → `415 bad_request`, nenhuma linha em `users` nem em `auth_throttles`; `application/json; charset=utf-8` chega ao handler (Portão C)                                                 | `app-setup.int-spec.ts`   | db     |
| Corpo > 1 MiB em `POST /auth/signup` (via `inject` com `uniqueIp`) → `413 payload_too_large`                                                                                                                                                                                        | `app-setup.int-spec.ts`   | db     |
| `GET /%E0%A4%A` no app inteiro → `400 bad_request`, corpo sem `%E0` nem a URL                                                                                                                                                                                                       | `app-setup.int-spec.ts`   | db     |
| Passeio por rotas: `OPTIONS *` existe e é ignorado; demais rotas seguem fechadas por padrão                                                                                                                                                                                         | `app.routes.int-spec.ts`  | db     |
| JSON malformado / corpo JSON vazio seguem `400 invalid_body` com o parser nativo do Fastify                                                                                                                                                                                         | testes existentes do 0003 | db     |
| `pnpm web` + `pnpm dev:api` com o `.env.example`: login no navegador sem erro de CORS no console                                                                                                                                                                                    | —                         | manual |

## Em aberto

Padrões escolhidos (gates pré-aprovados pelo usuário em 2026-12-04; confirmados na consolidação de
2026-12-05):

1. **`CORS_ORIGINS` vazio por padrão** (CORS desligado; o app nativo não precisa). O `.env.example` liga
   `http://localhost:8081` para o `pnpm web`.
2. **`strictPreflight: false`**: `OPTIONS` sem `Origin` responde `204` vazio em vez de `400 text/plain`,
   para não haver corpo de erro fora do `ApiError`. Nada sensível muda: o preflight de origem não listada
   continua sem `allow-origin` (fixado em teste).
3. **`414` com `code: "bad_request"`**, sem código novo (`uri_too_long`) em `@rastreio/shared`.
4. ~~`frameworkErrors` próprio~~: resolvido pelo achado 2, o `frameworkErrors` do Nest é mantido (com o
   `securityHook`).
5. **`methods` com `PATCH` e `DELETE`** já liberados, embora ainda não haja rota com eles.
6. **`maxAge: 600`** (10 min de cache do preflight).
7. **`415` com `code: "bad_request"`** para corpo que não é JSON, sem código novo
   (`unsupported_media_type`): o app sempre manda JSON, então só um cliente estranho vê esse erro.

## Revisões do plano

### Lente: security-privacy (com achados de testability e workaround rotulados) — 2026-12-05

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidência                                                                                                                                                                                                                                                                                                                                                                                               | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decisão                                                                                                                                                                                                                                                                                                                     |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | O objetivo "nenhum site estranho usa a API pelo navegador de alguém" não se sustenta: o CORS só barra a _leitura_ da resposta e os pedidos não simples. Um `<form method=post>` de outro site manda `application/x-www-form-urlencoded` sem preflight, e o Nest registra esse parser por padrão. Todos os campos de signup, login e forgot-password são strings, então o pedido passa no Zod e chega ao handler. Um site malicioso pode fazer os navegadores dos visitantes criarem contas ou dispararem e-mails de "esqueci a senha" a partir de muitos IPs, diluindo o limite por IP (regra 11).                                | `@nestjs/platform-fastify/adapters/fastify-adapter.js:904` (`registerUrlencodedContentParser` no `registerParserMiddleware`) e `:1336-1352` (parser padrão com `querystringParse`); `@nestjs/core/nest-application.js:131-132` (`bodyParser` ligado se não for `false`); `packages/shared/src/auth.ts:43-68` (só `z.string`/`emailSchema`); `main.ts` usa `NestFactory.create` sem `bodyParser: false`. | No escopo deste plano, que é o que dá sentido ao CORS: aceitar só `application/json`. Por exemplo, `NestFactory.create(..., { bodyParser: false })` mais `useBodyParser("application/json")`, ou remover o parser urlencoded no `createFastifyAdapter`/`configureApp`. Com isso, todo `POST` com corpo exige preflight. Teste de integração: `POST /auth/signup` e `/auth/forgot-password` com `content-type: application/x-www-form-urlencoded` e corpo válido → `400`/`415` no contrato `ApiError`, sem criar usuário nem enfileirar e-mail. Ajustar o texto do Objetivo. | aceito → Objetivo (3º item), Solução 3, `APP_OPTIONS` (Solução 2), testes "Só JSON"; `text/plain` também removido e `multipart` coberto                                                                                                                                                                                     |
| 2   | alta  | **[workaround]** O `handleFrameworkError` próprio duplica o `SafeExceptionFilter` (4xx sem log, 5xx com `describeError`) e, por isso, tira o `securityHook` do caminho do roteador (Em aberto 4). O problema real é menor do que o plano descreve. No caminho padrão, o Nest já converte `FST_ERR_BAD_URL`/`FST_ERR_MAX_PARAM_LENGTH` em `HttpException(msg, status, { cause })`. O filtro descarta a `message` (nada vaza) e já devolve `414 bad_request` (`default` do `bodyForStatus`). Erros 5xx (`FST_ERR_ASYNC_CONSTRAINT`) já viram `500 internal_error` com log por lista branca. Só o `400` sai errado (`invalid_body`). | `fastify-adapter.js:249-258` (`frameworkErrors` do Nest: `securityHook` + `reply.send(error)`) e `:1181-1188` (`mapException`); `apps/api/src/common/safe-exception.filter.ts` (`bodyForStatus`: `400 → invalid_body`, `default` 4xx → `bad_request`; `INTERNAL_ERROR` + `describeError` para o que não é `HttpException`).                                                                             | Não sobrescrever o `frameworkErrors`. No `SafeExceptionFilter`, quando a `cause` da `HttpException` for um `FastifyError` com `code === "FST_ERR_BAD_URL"` (ou qualquer `FST_ERR_*` do roteador), responder `{ code: "bad_request" }`. Isso dá uma única fonte do contrato de erro, mantém os headers de `useSecurityHeaders()` quando o deploy ligar o HSTS e elimina o Em aberto 4. Os testes de `400`/`414` reais na instância crua continuam valendo; o unit passa a ser do filtro.                                                                                     | aceito → Solução 4 (sem `handleFrameworkError`, `FST_ERR_BAD_URL` no filtro), unit no `safe-exception.filter.spec.ts`, Em aberto 4 resolvido. Testes de `400`/`414` na instância crua removidos: sem o filtro do Nest, o `reply.send(error)` do Fastify ecoaria a URL; o `400` fica no int-spec e o `414` no unit do filtro |
| 3   | média | **[testability]** A razão do `exposedHeaders` é o `429` (regra 11), mas o plano só testa o `401`. Falta provar que um `429` real, com origem permitida, leva `access-control-allow-origin`, `access-control-expose-headers: Retry-After` e o próprio `Retry-After`. A afirmação "`503` leva CORS" só vale para o `CapacityExceededError`: o `503` do desligamento (`return503OnClosing`) responde **antes** do `corsHook`.                                                                                                                                                                                                        | `fastify-adapter.js:325-345` (`runRequestSteps`: o `503` de desligamento vem antes do `corsHook` em `:350`); plano, Solução 2, último item; Plano de testes, linha do `GET /auth/me`.                                                                                                                                                                                                                   | Acrescentar um caso de `429` (login repetido com `uniqueIp()` e `Origin: http://localhost:8081`) que confira os três headers. Corrigir o texto: "o `503` de capacidade leva CORS; o `503` do desligamento não, e o app mostra erro de rede, o que é aceitável".                                                                                                                                                                                                                                                                                                             | aceito → teste do `429` com CORS; texto do `503` corrigido no Objetivo, Solução 2 e Fora de escopo                                                                                                                                                                                                                          |
| 4   | baixa | `checkOrigin` aceita `https://*.a.com`: `URL.parse` devolve `origin === item`. Quem configura acha que é curinga, mas a comparação exata nunca casa, e a falha fica silenciosa (falha fechada, sem risco de abrir demais).                                                                                                                                                                                                                                                                                                                                                                                                        | `node -e 'URL.parse("https://*.a.com").origin'` devolve `https://*.a.com`; `@fastify/cors/index.js:296-312` (`isRequestOriginAllowed` por igualdade).                                                                                                                                                                                                                                                   | Recusar `*` em qualquer posição do item como `"wildcard"`, com o mesmo teste do `*` sozinho.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → Solução 1 (`*` em qualquer posição) e teste em `env.spec.ts`                                                                                                                                                                                                                                                       |
| 5   | baixa | **[testability]** O teste de origem não listada só olha a ausência de `allow-origin`. Com `strictPreflight: false` e `origin` em array, o preflight de `https://evil.test` ainda responde `204` com `allow-methods`/`allow-headers`/`max-age`. É inofensivo, mas convém fixar esse comportamento e a ausência de `allow-credentials` também nesse caso.                                                                                                                                                                                                                                                                           | `@fastify/cors/index.js:181-215` (`addCorsHeaders` omite só o ACAO; `addPreflightHeaders` roda sempre).                                                                                                                                                                                                                                                                                                 | No caso `evil.test`, verificar `status 204`, ausência de `access-control-allow-origin` e de `access-control-allow-credentials`, e `vary` contendo `Origin`.                                                                                                                                                                                                                                                                                                                                                                                                                 | aceito → teste de origem não listada (`204`, sem ACAO/ACAC, `vary: Origin`)                                                                                                                                                                                                                                                 |
| 6   | baixa | As regras citadas não batem com as seções. A 2.6 trata de localização, não de log de URL. A 12 é o painel SUPERADMIN; o trecho relevante é "criptografados em trânsito", que justifica o `https` em produção.                                                                                                                                                                                                                                                                                                                                                                                                                     | `REGRAS_DE_NEGOCIO.md` §2 item 6, §12 última linha.                                                                                                                                                                                                                                                                                                                                                     | Citar 13 (dados pessoais) e o contrato do 0003 para o log; 12 ("em trânsito") para o `https`; 11 para o `Retry-After`.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | aceito → cabeçalho **Regras** (11, 12 em trânsito, 13); 2.6 removida                                                                                                                                                                                                                                                        |

Sem achados quanto ao padrão de lista vazia (falha fechada, `enableCors` não chamado, coberto por teste), a `credentials: false` (token no header), ao `allowedHeaders` explícito, ao `maxAge: 600` e ao `strictPreflight: false` (o `204` sem `Origin` não expõe nada).

## Decisões do usuário

- 2026-12-04: todos os portões (A a D) pré-aprovados pelo usuário para este plano; alvo de até ~500
  linhas num commit só. Os itens de "Em aberto" são os padrões escolhidos.
- 2026-12-05 (consolidação, portão B pré-aprovado): aceitos os 6 achados da revisão. Corpos só
  `application/json` (`bodyParser: false` + remoção do `text/plain` nativo; `415 bad_request` para o
  resto, sem efeito colateral); `frameworkErrors` do Nest mantido e `FST_ERR_BAD_URL` mapeado para
  `bad_request` no `SafeExceptionFilter` (sem `handleFrameworkError`); teste de `429` com
  `Retry-After` exposto e texto do `503` corrigido; `*` recusado em qualquer posição; preflight de origem
  não listada fixado (`204`, sem `allow-credentials`, `vary: Origin`); citações de regras corrigidas.
  Estimativa refeita: ~410 linhas. Status → `aprovado`.
- 2026-12-05 (Portão B, sessão principal, sob a pré-aprovação): confirmados os dois padrões da
  consolidação: `415` com `code: "bad_request"` (sem código novo) e `text/plain` passando de
  `400 invalid_body` para `415 bad_request`.
- 2026-12-05 (sessão principal, sob a pré-aprovação, depois do bloqueio da implementação): a premissa
  do achado alto 2 da revisão está errada. O Fastify responde aos erros do roteador com o contexto
  criado antes de o Nest instalar o handler dele, então o filtro nunca roda e a URL volta no corpo
  (provado pela implementação, com a causa em "Implementação"). Decisão: voltar ao desenho original
  (`handleFrameworkError` próprio, exportado, ligado no `frameworkErrors` do `createFastifyAdapter`).
  Status 4xx mantém o status com `bad_request`; qualquer outro vira `500 internal_error`, com log só pelo
  `describeError`, sem URL. O `isBadUrlError` do filtro sai, porque não seria usado. A perda do
  `securityHook` do Nest fica registrada para o plano do deploy (hoje não há plugin de headers de
  segurança registrado). Testes: unit do handler para 400/414/500 e int-spec da URL malformada.
- 2026-12-05 (Portão C (aprovação antecipada), sessão principal, sob a pré-aprovação): aplicados os 4
  itens "agora" da auditoria: (1) `docs/STACK.md` atribui o `400`/`414` do roteador ao
  `handleFrameworkError` (`app-setup.ts`), sem CORS e sem hooks; (2) `docs/MVP.md`, "Pré-requisitos do
  primeiro deploy": headers de segurança/HSTS também escritos pelo `handleFrameworkError`; (3)
  `app-setup.int-spec.ts`: `POST` com corpo e sem `Content-Type` → `415` sem efeito colateral, e
  `application/json; charset=utf-8` chega ao handler; (4) passagens do plano substituídas pela decisão
  pós-bloqueio marcadas/reescritas (Objetivo, Fora de escopo, Solução 4, linhas do filtro em "Arquivos"
  e "Plano de testes"). Também o comentário barato do "depois": o `createFastifyAdapter` diz que essas
  respostas não passam por nenhum hook.

## Implementação

Primeira passada bloqueada na Solução 4 (a premissa do achado 2 não se confirmou); retomada depois da
decisão "depois do bloqueio da implementação" em "Decisões do usuário".

**Por que a Solução 4 original não funciona** (fastify 5.12.8): `onBadUrl`/`onMaxParamLength`/
`onAsyncConstraintError` (`fastify.js:679-742`) montam o `Reply` com `routeEventContext`, criado no
construtor (`fastify.js:458`), cujo `errorHandler` é copiado de `server[kErrorHandler]` nesse momento
(`lib/context.js:56`). O `setErrorHandler` do Nest (`routes-resolver.js:102-103`) roda depois e troca
`this[kErrorHandler]` por um objeto novo (`fastify.js:815`). O `reply.send(error)` do `frameworkErrors`
padrão do Nest caía então no handler padrão do Fastify:
`400 {"statusCode":400,"code":"FST_ERR_BAD_URL","error":"Bad Request","message":"'/%E0%A4%A' is not a valid url component"}`
(URL ecoada, fora do `ApiError`; já era assim antes deste plano).

**Arquivos alterados**

- `apps/api/src/config/env.ts`: `CORS_ORIGINS` (`checkOrigin`, `*` em qualquer posição, `null`,
  `https://` em produção no `superRefine`, mensagens por posição); `APP_URL_*` → `ORIGIN_*`.
- `apps/api/src/config/env.spec.ts`: casos de `CORS_ORIGINS`; `CORS_ORIGINS` no `readBootEnv`.
- `apps/api/src/app-setup.ts`: `APP_OPTIONS`, `configureApp`, `removeContentTypeParser("text/plain")`,
  `handleFrameworkError` exportado e ligado no `frameworkErrors` do `createFastifyAdapter`.
- `apps/api/src/app-setup.spec.ts`: unit do `handleFrameworkError` (400, 414, 500 com log sem URL) e
  URL malformada na instância do adaptador.
- `apps/api/src/common/safe-exception.filter.ts`: só o comentário (os erros do roteador não passam pelo
  filtro). `isBadUrlError` e seus units removidos, conforme a decisão.
- `apps/api/src/app-setup.int-spec.ts` (novo), `apps/api/src/app.routes.int-spec.ts`,
  `apps/api/src/main.ts`, `apps/api/src/test/test-app.ts`, `apps/api/vitest.integration.config.ts`,
  `apps/api/.env.example`, `docs/STACK.md`.

**Comandos**

- `pnpm format`: ok.
- `pnpm check`: ok (api 206 unit, shared 62, mobile 1).
- `pnpm test:db` 3 vezes: 249/249 nas três.
- Sem migration (o banco não muda).

**Desvios**

- `handleFrameworkError(error, request, reply)` escreve em `reply.raw` (`writeHead` + `end`), como o
  próprio Fastify faz sem `frameworkErrors`. Motivo: o `reply.send` do Fastify tem argumentos genéricos
  por rota, que um tipo estrutural não satisfaz (o `fastify` não é dependência direta), e não há `any`.
  Efeito: nenhum hook `onSend` roda nessas respostas, o que é aceitável porque o `securityHook` do Nest já
  saía com a decisão.
- Rota "forgot-password" do plano = `POST /auth/password-reset/request`, a rota real.
- O plano cita um `bodyLimit` do `createFastifyAdapter`, mas o adaptador não define nenhum: o `413` usa o
  padrão de 1 MiB do Fastify.
- `*` e `null` aparecem por nome na mensagem do `CORS_ORIGINS`; o teste de "não ecoar o valor" pula
  esses dois.

**Portão C (aprovação antecipada), itens "agora" da auditoria**

- `docs/STACK.md`: `400`/`414` do roteador atribuídos ao `handleFrameworkError` (`app-setup.ts`), sem
  CORS e sem headers de segurança; `415` também para corpo sem `Content-Type`.
- `docs/MVP.md`, "Pré-requisitos do primeiro deploy": headers de segurança/HSTS também escritos pelo
  `handleFrameworkError`.
- `app-setup.int-spec.ts`: `POST /auth/signup` com corpo e sem `Content-Type` → `415`, sem usuário nem
  contador (conferido à parte que o `inject` com `Buffer` não manda `Content-Type`); login com
  `application/json; charset=utf-8` chega ao handler (`401 invalid_credentials`).
- Plano: Objetivo, Fora de escopo, Solução 4, "Arquivos" e "Plano de testes" reescritos conforme a decisão
  pós-bloqueio.
- Comentário do `createFastifyAdapter`: as respostas do roteador não passam por nenhum hook.

## Auditoria

2026-12-05, sobre o diff não commitado de `feat/cors-framework-errors`. `pnpm check` ok; `pnpm test:db`
249/249. Provas extras com um script fora do repositório (scratchpad) que importa o
`createFastifyAdapter` do `dist/` (buildado depois do último `src/app-setup.ts`), sobe numa porta
efêmera em `127.0.0.1` e fecha no fim; nenhum servidor ficou de pé.

### Completude

| Item do plano                                                                        | Estado                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. `CORS_ORIGINS` (`checkOrigin`, `*` em qualquer posição, `null`, `https` em prod.) | feito, com `ORIGIN_*` renomeados e mensagens por posição. `checkOrigin` exportado.                                                                                                                                                                                                                           |
| 2. `APP_OPTIONS` + `configureApp` usados por `main.ts` e `test-app.ts`               | feito; lista vazia não chama `enableCors`; opções exatamente as do plano.                                                                                                                                                                                                                                    |
| 3. Só `application/json` (`bodyParser: false`, sem `text/plain`)                     | feito.                                                                                                                                                                                                                                                                                                       |
| 4. Erros do roteador                                                                 | feito **pelo desenho da decisão pós-bloqueio** (`handleFrameworkError` no `frameworkErrors`), não pelo da Solução 4. O `safe-exception.filter.ts` só mudou o comentário; o `safe-exception.filter.spec.ts` da tabela "Arquivos" não mudou (os units foram para `app-setup.spec.ts`). Coerente com a decisão. |
| 5. Testes e ambiente                                                                 | feito: `test.env`, override no `configureApp`, passeio exige e ignora `OPTIONS *` (outra rota `OPTIONS` segue reprovada no `isMethod`), `inject` com `uniqueIp()` e `assertDefaultInjectIpUnused` no novo arquivo.                                                                                           |
| 6. Documentação                                                                      | `.env.example` ok. `docs/STACK.md` tem as duas linhas, mas **uma está errada**: diz que o `SafeExceptionFilter` normaliza "URL malformada → `400 bad_request`"; quem responde é o `handleFrameworkError` (`app-setup.ts`), e o filtro nunca vê esses erros (o próprio comentário novo do filtro diz isso).   |
| Plano de testes                                                                      | todos os casos db existem. O `414` está no unit do handler com erro fabricado, não com um erro real do Fastify (provado aqui à parte, ver Edge cases). Teste manual no navegador (`pnpm web`) não feito, registrado.                                                                                         |
| Feito fora do plano                                                                  | nada além do registrado em "Desvios" (`reply.raw`, rota real `/auth/password-reset/request`, sem `bodyLimit` próprio, `*`/`null` nomeados na mensagem).                                                                                                                                                      |
| Texto do plano                                                                       | Objetivo (último item: "Tudo pelo `SafeExceptionFilter`"), Fora de escopo ("o `frameworkErrors` do Nest é mantido"), Solução 4, linha do filtro em "Arquivos" e a linha do filtro no "Plano de testes" descrevem o desenho abandonado. A decisão está registrada, mas o corpo contradiz o que foi entregue.  |

### Edge cases

**Só JSON (regra 11).** Script com `inject` na instância do adaptador e uma rota `POST /p` que devolve o
corpo (os status são os do app inteiro; no app o corpo do `415` vira `{"code":"bad_request"}` pelo
filtro, já provado no int-spec):

| `Content-Type` (corpo `{"a":"b"}`)                                                                          | Resultado           | Avaliação                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `application/json`, `application/json; charset=utf-8`, `application/json;charset=UTF-8`, `APPLICATION/JSON` | `200`, corpo lido   | **trata** (o app e o `fetch` com `charset` continuam funcionando).                                                                                                               |
| `application/vnd.api+json`, `application/problem+json`, `text/json`                                         | `415`               | **falha de forma segura** (o app nunca manda; exige preflight de qualquer forma).                                                                                                |
| `text/plain`, `text/plain; charset=utf-8`, `TEXT/PLAIN`                                                     | `415`               | **trata** (parser nativo removido, sem curinga).                                                                                                                                 |
| `application/x-www-form-urlencoded`, `multipart/form-data; boundary=X`                                      | `415`               | **trata**.                                                                                                                                                                       |
| `application/json, text/plain` (lista inválida)                                                             | `415`               | **falha de forma segura**.                                                                                                                                                       |
| **sem `Content-Type`, com corpo**                                                                           | `415`               | **trata**, e é o vetor menos óbvio: `fetch(url, { method: "POST", mode: "no-cors", body: new Blob([json]) })` é pedido simples sem `Content-Type`. **Sem teste no repositório.** |
| sem `Content-Type`, sem corpo                                                                               | `200`, corpo `null` | **falha de forma segura**: chega ao handler sem corpo e o Zod recusa (`400 invalid_body`), sem efeito colateral.                                                                 |

O `415` nasce no parse do corpo, depois do `onRequest` (CORS) e antes do guard: nenhuma linha em
`auth_throttles`, nenhum e-mail (int-spec). `__proto__`/`constructor` continuam recusados pelos padrões
do Fastify (não testado aqui, inalterado).

**CORS.**

- Comparação exata, com barra final recusada: **trata** (int-spec). `Vary: Origin` também no preflight
  de origem não listada: **trata**.
- IDN no `CORS_ORIGINS` (`https://ação.test`): `URL.parse` devolve punycode, `not_canonical`; **falha de
  forma segura** (boot recusado; a mensagem "must be an origin only" não diz "use punycode", aceitável).
- IPv6 (`http://[::1]:8081`) e itens repetidos: aceitos, inofensivos.
- Produção: `startsWith("https://")` depois do `checkOrigin` canônico, equivale a `protocol === "https:"`:
  **trata**.
- `APP_URL` (o site) fora de `CORS_ORIGINS` em produção: nenhuma checagem; **falha de forma segura**
  (CORS fechado, o site não funciona e o erro aparece no primeiro teste). Candidato a aviso no plano do
  deploy.
- Erros do roteador (`400`/`414`) **não levam** `Access-Control-Allow-Origin`: o `frameworkErrors` roda
  antes de qualquer hook (`fastify.js:679-742`). O navegador vê "erro de rede". O app nunca gera URL
  malformada, então **falha de forma segura**, mas não está escrito em lugar nenhum (o plano só cita o
  `503` do desligamento).
- `OPTIONS *` não tem throttle: só devolve `204` com headers fixos, sem banco. Inofensivo.

**`handleFrameworkError` com `reply.raw`.** Socket TCP cru contra o servidor do script:

- `HEAD /%E0%A4%A?email=ana@example.com`: `400`, `Content-Type: application/json; charset=utf-8`,
  `Content-Length: 22`, **sem corpo** (o Node descarta o corpo em `HEAD`) e `Connection: keep-alive`.
  **Trata.**
- Três pedidos em pipeline na mesma conexão (`HEAD` ruim, `GET` ruim, `GET /ok`): as três respostas
  saem em ordem e a conexão continua utilizável. **Trata.**
- `POST /%E0%A4%A` com corpo de 13 bytes não lido, seguido de `GET /ok` na mesma conexão: o Node descarta
  o corpo, o `GET` responde `200`. **Trata** (sem dessincronizar o keep-alive).
- Envio duplo: o Fastify só chama o `frameworkErrors` e retorna; nenhum hook roda antes nem depois, então
  não há `headersSent` possível. **Trata.** Efeito colateral aceito: nenhum `onSend`/`onResponse`, ou
  seja, nenhum header de segurança nem CORS nessas respostas.
- `414` real (rota `/x/:id`, parâmetro de 101 caracteres): `414 application/json; charset=utf-8
  {"code":"bad_request"}`. **Trata**, e confirma que o erro real do Fastify tem `statusCode` numérico
  (o handler depende disso; o unit usa erro fabricado).
- Erro sem `statusCode` ou com status fora de 4xx (`FST_ERR_ASYNC_CONSTRAINT`): `500 internal_error` e log
  pelo `describeError` (sem mensagem). **Trata** (unit).

**URL e PII.** Corpo das respostas do roteador nunca contém a URL (int-spec e unit, com e-mail na query).
O log do `500` não leva a URL (unit). Ressalva: o Fastify chama `kLogController.incomingRequest` antes do
`frameworkErrors`; hoje o logger do Fastify está desligado (o adaptador não passa `logger`), mas se um
plano futuro ligar o logger do Fastify, a linha "incoming request" leva `req.url` (com e-mail na query) em
todas as rotas, não só aqui. **Seguro hoje**, armadilha para o plano de observabilidade.

**Concorrência, idempotência, fuso, limites numéricos:** a mudança é sem estado (configuração de
parsers, CORS e um handler puro); nada a tratar. `maxAge: 600` só afeta o cache do navegador.

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                         | Agora ou depois                                                                                                                                                                                       |
| ------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) Registrar que `400`/`414` do roteador saem sem CORS (o navegador vê erro de rede). (b) No plano do deploy, avisar quando `APP_URL` não estiver em `CORS_ORIGINS` em produção.                                                                                                                                                                           | depois: o app não gera essas URLs e o caso (b) falha fechado e aparece no primeiro teste.                                                                                                             |
| Modelagem/design                | 8    | O contrato de erro passou a ter duas fontes (`SafeExceptionFilter` e `handleFrameworkError`), e a escrita em `reply.raw` pula todo hook (`onSend`): headers de segurança e CORS precisarão ser escritos à mão aí. Para 10: um helper único que monte headers de resposta (CORS + segurança) usado pelos dois, quando o deploy ligar o HSTS.                 | depois (plano do deploy); **agora** só registrar a pendência fora do plano 0007 (item de Documentação).                                                                                               |
| Legibilidade                    | 9    | O comentário do `createFastifyAdapter` ("replaces the Nest default, which runs Nest's security hook") não diz o efeito prático: as respostas do roteador não passam por nenhum hook (CORS nem segurança). Uma frase.                                                                                                                                        | depois (cosmético).                                                                                                                                                                                   |
| Testes                          | 8    | (a) Caso "corpo sem `Content-Type`" → `415` no int-spec (vetor `fetch` `no-cors` + `Blob`, provado só nesta auditoria). (b) Caso positivo `application/json; charset=utf-8` chegando ao handler. (c) `414` com erro real (rota `/x/:id` na instância do adaptador em `app-setup.spec.ts`; hoje só erro fabricado). (d) `HEAD` com URL malformada sem corpo. | (a) e (b) **agora**: guardam a promessa central da regra 11 e o caminho real do app, duas linhas no `it.each`. (c) e (d) depois (provados aqui; o plano já prevê o `414` na primeira rota com `:id`). |
| Escalabilidade                  | 10   | Nada: sem estado, sem banco no preflight, `maxAge` reduz idas e voltas.                                                                                                                                                                                                                                                                                     | —                                                                                                                                                                                                     |
| Segurança/privacidade           | 9    | (a) Headers de segurança/HSTS também no `handleFrameworkError` quando o deploy os ligar. (b) Aviso de que ligar o logger do Fastify loga `req.url` (com e-mail na query) via `incomingRequest`.                                                                                                                                                             | depois (nenhum header de segurança existe hoje e o logger está desligado), mas (a) precisa entrar na lista "Pré-requisitos do primeiro deploy" **agora** para não se perder.                          |
| Manutenibilidade                | 8    | O corpo do plano contradiz o entregue (Objetivo, Fora de escopo, Solução 4, "Arquivos" e "Plano de testes" ainda falam do `frameworkErrors` do Nest e do `isBadUrlError`). Marcar essas passagens como substituídas pela decisão pós-bloqueio.                                                                                                              | **agora**: quem ler o plano depois (o 0009, o deploy) vai seguir o desenho errado.                                                                                                                    |
| Documentação                    | 7    | (a) `docs/STACK.md` atribui a URL malformada ao `SafeExceptionFilter`; corrigir para `handleFrameworkError` (`app-setup.ts`), citando `414` e que essas respostas não passam por hook (sem CORS). (b) `docs/MVP.md`, "Pré-requisitos do primeiro deploy": headers de segurança também nas respostas do `handleFrameworkError`.                              | **agora**: (a) é informação errada no documento de referência; (b) a decisão diz "fica registrada para o plano do deploy", mas só está dentro do 0007.                                                |

## Testes manuais

- 2026-12-05, API buildada (`dist/main.js`) rodando a partir de uma pasta sem `.env`, com variáveis
  inline (`NODE_ENV=development PORT=3999 MAIL_TRANSPORT=console CORS_ORIGINS=http://localhost:8081`,
  banco de dev):
  - preflight `OPTIONS /auth/login` de `http://localhost:8081`: `204`, `access-control-allow-origin`
    igual à origem, `vary: Origin`, `expose-headers: Retry-After`, `allow-headers: Authorization,
    Content-Type`, `max-age: 600`, sem `allow-credentials`;
  - preflight de `https://evil.test`: `204` sem `access-control-allow-origin` nem `allow-credentials`;
  - `POST /auth/signup` urlencoded com corpo válido: `415 {"code":"bad_request"}`; nenhuma linha em
    `users` para o e-mail (consulta só de leitura);
  - `GET /%E0%A4%A`: `400 application/json {"code":"bad_request"}`, sem a URL; log da API sem a URL e sem
    o e-mail;
  - servidor encerrado e porta 3999 livre (`lsof` vazio).
- Não feito: `pnpm web` + login no navegador (exige o app rodando; fica para o 0009 ou para o usuário).
