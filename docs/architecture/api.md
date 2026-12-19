# API: o que vale para qualquer rota

NestJS com Fastify. Quem pode importar quem está em [overview.md](overview.md#quem-pode-importar-quem).
Cada domínio tem seu documento: [auth.md](auth.md), [loads.md](loads.md) e [payments.md](payments.md).

## Quem pode chamar cada rota

**Toda rota declara quem pode chamá-la**, com exatamente uma marca: `@Public()`, `@AnyRole()` ou
`@Roles("shipper" | "driver")`. A guarda global (`SessionGuard`) responde `500` para rota sem marca
ou com duas, `401 unauthorized` sem sessão válida e `403 forbidden` com o papel errado. O
`app.routes.int-spec.ts` chama toda rota registrada sem token: tornar uma rota pública exige editar a
lista `PUBLIC_ROUTES` dele. Dono da carga (2.6) é regra de cada serviço.

## Formato de erro

**Toda resposta de erro é um `ApiError`** (`packages/shared/src/errors.ts`): `{ code }`, e só dois
códigos com campo extra: `{ code: "invalid_body", fields }` só com o caminho dos campos, nunca o
valor, e `{ code: "active_load", loadStatus }` (`409` da exclusão de conta, plano 0008). O `SafeExceptionFilter`
global normaliza também os erros que o Fastify cria (JSON malformado, corpo grande, rota inexistente,
tipo de corpo não aceito). Os erros do **roteador** do Fastify não chegam ao filtro: URL malformada
(`400`) e parâmetro longo demais (`414`) são respondidos pelo `handleFrameworkError` (`app-setup.ts`)
com `{ code: "bad_request" }`, sem ecoar a URL; outro erro do roteador vira `500 internal_error`,
logado só pelo `describeError`. Essas respostas não passam por nenhum hook: saem sem CORS (o
navegador vê erro de rede), mas com os headers de segurança e a hora do servidor escritos pelo próprio
`handleFrameworkError` (abaixo).

## Hora do servidor

**Hora do servidor** (`app-setup.ts`, parte 21): toda resposta leva `x-server-time` com os
milissegundos desde 1970 (`Date.now()`), inclusive os erros do roteador de `handleFrameworkError` e
os erros do `SafeExceptionFilter`. O header sai no mesmo gancho `onSend` dos headers de segurança e
está em `exposedHeaders` do CORS para o site conseguir lê-lo. Não é segredo nem dado pessoal; o site
não rastreia e não usa o valor, o app nativo mede a diferença do relógio do celular por ele.

## Só corpo JSON

**A API só aceita corpo `application/json`** (`bodyParser: false` no Nest e sem o parser `text/plain`
do Fastify, `app-setup.ts`): qualquer outro tipo, ou corpo sem `Content-Type`, recebe `415 bad_request` antes do guard e do
handler. Assim um formulário de outro site não cria conta nem dispara e-mail (regra 11).

## IP do cliente

**IP do cliente:** `@Ip()` = `request.ip` do Fastify, que segue o `TRUST_PROXY`: `false` (padrão; o
IP do socket) ou lista de IPs, CIDRs e `loopback`/`linklocal`/`uniquelocal`. Número, `true` e CIDR
mais largo que /8 (IPv4) ou /7 (IPv6), como `0.0.0.0/0`, são recusados no boot: no Fastify instalado o número ignora o `X-Forwarded-For` (todos os clientes
cairiam no IP do proxy) e o `true` deixa o cliente escolher o próprio IP.

## Cabeçalhos do aparelho

**Cabeçalhos do aparelho (parte 17):** o app manda em toda requisição, todos opcionais,
`x-installation-id` (UUID v4), `x-app-platform` (`ios`, `android` ou `web`), `x-app-version` e
`x-os-version` (até 32 caracteres de `[0-9A-Za-z.+-]`); os nomes e formatos ficam em
`packages/shared/src/device.ts`. Cabeçalho ausente ou fora do formato é ignorado, nunca recusa a
requisição (versões antigas do app). Os quatro estão em `allowedHeaders` do CORS (`app-setup.ts`). O
que a API grava e como usa o aparelho está em [auth.md](auth.md#aparelho-e-versão-do-app).

## Variáveis de ambiente

**Env validado uma vez, a partir do valor cru:** `src/load-env.ts` (importado logo depois do
`reflect-metadata` no `main.ts`) carrega o `.env` com `process.loadEnvFile`, sem sobrescrever o que
já existe; `readBootEnv(process.env)` (`app-setup.ts`) valida; o `ConfigModule` usa
`ignoreEnvFile: true` e vê o mesmo env cru. **`createFastifyAdapter(env)`** (`app-setup.ts`) é o
único ponto de configuração do Fastify (`trustProxy`), usado pelo `main.ts` e pelo `createTestApp`
(que aceita `{ env }` para sobrescrever o que o adaptador lê).

## Caixa de suporte

**`SUPPORT_EMAIL`** (`config/env.ts`): caixa de suporte monitorada citada no aviso de exclusão,
com as regras do e-mail do cadastro. Opcional fora de produção (o aviso cita "o endereço de suporte
publicado nos termos de uso"); o `assertDeployable` recusa produção sem ele.

## Envio de e-mail

**E-mail (`mail/`):** `Mailer` é uma classe abstrata (token de injeção do Nest), escolhida por
`MAIL_TRANSPORT`, **sem valor padrão** (sem ele a API não sobe): `console` (`ConsoleMailer`, loga a
mensagem com o destinatário mascarado e avisa no boot) só em máquina local; `memory`
(`MemoryMailer`, grava de forma síncrona) nos testes; `smtp` (`SmtpMailer`, nodemailer) é o
transporte real da parte 15. `assertDeployable` recusa `console` e `memory` em produção, que só
aceita `smtp`. Com `smtp`, são obrigatórios `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM`
(`SMTP_PORT` padrão 465); `MAIL_FROM` aceita `Nome <endereco@dominio>` ou só o endereço, validado
como e-mail. A porta 465 usa TLS direto e qualquer outra exige STARTTLS (`requireTLS`), com o
certificado sempre conferido. A conexão tem até 10 s, a resposta até 20 s, o pool reúne no máximo
2 conexões reaproveitadas (fechado no desligamento da API) e o texto é sempre puro, sem HTML. O
`SmtpMailer` não loga nada: o erro não carrega destinatário, assunto nem texto na mensagem. Os
e-mails de segurança (senha, verificação, exclusão e painel) passam por `sendInBackground`
(`mail/send-in-background.ts`): não são aguardados, e uma rejeição ou um `throw` síncrono vira um
`logger.error` com o contexto (`"password reset mail failed"`, `"email verification mail failed"`,
`"account deletion mail failed"`) e só o `describeError`, nunca um `500` — um destinatário recusado
pelo servidor SMTP não aparece no log. Os avisos de carga (parte 08) saem pela caixa de saída
`notification_outbox`, cujo worker aguarda o `Mailer` para marcar envio ou retry
([notifications.md](notifications.md)).

## Regras de log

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
