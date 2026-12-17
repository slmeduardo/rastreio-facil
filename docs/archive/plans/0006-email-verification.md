# 0006 — Contas (API): verificação de e-mail

- **Status:** commitado
- **Branch:** feat/email-verification (empilhada sobre `feat/auth-recovery`; o PR aponta para ela até o
  0005 entrar na `main`).
- **Regras:** 3 (o login é livre; a verificação de e-mail só é exigida para **sacar**), 4.5 (saque exige
  e-mail verificado), 11 (limite de tentativas), 12 (ações do painel registradas), 2.6 e 13
  (privacidade: token só como `sha256` no banco, nenhum e-mail ou token em log, nenhuma linha morta
  guardada).

## Objetivo

Ainda não há tela (as telas são o **0009**). O que muda é a API:

- **O motorista confirma o e-mail quando quiser, sem travar nada.** Login, cargas e rastreio continuam
  livres para conta não verificada (regra 3). Na carteira (0016), quem ainda não verificou vê "confirme
  seu e-mail para sacar" e um botão que pede o link. Ele recebe um e-mail com
  `<APP_URL>/verify-email#token=…`, abre, toca em "confirmar e-mail" e pronto: o `emailVerified` de
  `/auth/me` passa a `true`. O link vale **48 horas**, então dá para abrir no fim do dia, numa parada.
- **Funciona em qualquer aparelho.** A confirmação não exige estar logado: o link aberto no navegador do
  celular confirma a conta dele mesmo que o app esteja em outro aparelho.
- **Pedir de novo não estraga o link que já está na caixa** (até 3 válidos, como no 0005), e quem já
  verificou não recebe e-mail inútil (a resposta é a mesma `202`).
- **Quem recebe o e-mail sabe o que está confirmando.** O e-mail diz que uma conta de **motorista** foi
  criada com aquele endereço e em que data, e pede "se não foi você, **não confirme**". Quem teve o
  e-mail usado por outra pessoa não entrega a ela, num clique distraído, um dos requisitos do saque.
- **Ninguém usa o botão para encher a caixa de alguém.** No máximo 3 e-mails de verificação por hora
  por endereço (mais os 3 de recuperação de senha do 0005, que têm conta própria: no pior caso 6 e-mails
  por hora, 3 de cada tipo). Mesmo quem cadastrar uma conta com o e-mail de outra pessoa só manda 3
  e-mails de verificação por hora a ela.
- **Um link válido nunca é barrado.** As duas confirmações por link (nova senha do 0005 e e-mail deste
  plano) passam a ter limite por IP, mas só **tokens inválidos** contam (30 por hora, com conta separada
  por rota). Um motorista atrás do mesmo IP de operadora que alguém insistindo com links velhos continua
  conseguindo trocar a senha e confirmar o e-mail.
- **Tokens vencidos somem sozinhos** do banco (expurgo agendado, regra 13), em vez de ficarem até o
  próximo pedido daquela conta.

**Como saberemos que deu certo:** `pnpm check` e `pnpm test:db` verdes com os testes do "Plano de
testes": um pedido de motorista não verificado gera exatamente um e-mail com o link certo, o papel e a
data; a confirmação com esse token responde `204` e `/auth/me` devolve `emailVerified: true`; o mesmo
token de novo dá `400 invalid_token`; o 31º token inválido no mesmo IP dá `429` com `Retry-After`, nas
duas rotas, enquanto um token válido no mesmo IP ainda confirma; um token vencido some depois do
`purgeExpired`; nenhum log contém o e-mail ou o token.

## Fora de escopo

- **Exigir a verificação no saque:** é a regra do 0016 (`emailVerified` já está no `AuthUser`).
- **Verificação de e-mail de embarcador:** só motorista saca (regra 4.5; crédito de embarcador não é
  sacável). Se um dia for preciso, basta abrir o `@Roles` da rota de pedido.
- **Telas** `/verify-email` e o botão "confirmar e-mail" na carteira/minha conta: 0009 (contrato da tela
  com token já registrado na STACK.md, sem a exceção do item 4: aqui o `POST` também só acontece no
  clique em "confirmar e-mail"; a tela repete o aviso "não confirme", decisão 8).
- **Enviar o link no cadastro:** não (Em aberto 2).
- **Trocar o e-mail da conta:** não existe no MVP (o contrato para quando existir fica na STACK.md,
  decisão 9).
- **Itens "depois" da auditoria do 0005 que não cabem aqui** (ver "Solução", decisão 9): `issue` sem
  usuário devolver `null` (0008, que acrescenta `deleted_at`), teste do ramo "login trava primeiro"
  (provado com `psql` no 0005), fila/outbox do envio (plano do provedor real), lista de escopos do teste
  de schema escrita à mão.

## Solução

### Decisões

1. **Duas rotas novas** em `auth/email-verification.controller.ts` (`@Controller("auth/email-verification")`),
   ambas com `Cache-Control: no-store`, como toda rota de `/auth`:

   | Rota                                    | Marca              | Corpo                      | Respostas                                                                                         |
   | --------------------------------------- | ------------------ | -------------------------- | ------------------------------------------------------------------------------------------------- |
   | `POST /auth/email-verification/request` | `@Roles("driver")` | nenhum                     | `202` sem corpo; `401` sem sessão; `403` para embarcador; `429 too_many_attempts` + `Retry-After` |
   | `POST /auth/email-verification/confirm` | `@Public()`        | `{ token }` (43 base64url) | `204`; `400 invalid_body` (`fields: ["token"]`); `400 invalid_token`; `429` + `Retry-After`       |

   O pedido exige sessão porque só o dono da conta pede (regra 3) e o destinatário é o e-mail da própria
   sessão: não há corpo, então não há enumeração. É só de motorista porque só motorista saca (regras
   4.3 e 4.5; achado 4). A confirmação é pública porque o link pode abrir num navegador sem sessão
   (Objetivo, item 2); o token é a credencial.

2. **Pedido** (`EmailVerificationService.request(user: AuthUser, ip: string)`, `ip` do `@Ip()` só para
   compor o `ThrottleSubject`), nesta ordem:
   1. `user.emailVerified === true` → retorna sem contar tentativa e sem e-mail (a sessão foi lida do
      banco nesta mesma requisição pelo `SessionGuard`, então o valor é atual).
   2. `throttle.hit("verify_request_email", { email: user.email, ip })` (regra 11). A chave é o
      **e-mail**, não o `user.id`: o limite protege a caixa de correio, e o e-mail é único em `users`.
      Um `429` aqui não chama `issue` nem o `Mailer`.
   3. `sendVerificationLink(userId)`: lê `email`, `role` e `created_at` de `users` (o `AuthUser` não tem
      a data do cadastro, e o painel de suporte só tem o id), `emailTokens.issue(userId,
      "email_verification")`, `buildAppLink(appUrl, VERIFY_EMAIL_PATH, token)`, monta o e-mail
      (decisão 8) e envia em segundo plano (decisão 7). Público para o painel de suporte (regra 12),
      sem os limites HTTP, como o `sendResetLink`; o JSDoc dos dois diz: "quem chama pelo painel grava
      a auditoria da ação (regra 12); este método não grava" (achado 6).

   Corrida aceita: um pedido simultâneo à confirmação pode mandar um link para uma conta que acabou de
   ficar verificada; usá-lo dá `204` sem mudar nada (decisão 3; testado, achado 10).

3. **Confirmação** (`EmailVerificationService.confirm(input, ip)`), mesma ordem de travas da confirmação
   de senha (edge 3 do 0005: `users` primeiro, sem ciclo de deadlock):
   1. `findValid(token, "email_verification")` (um `SELECT` por índice único);
   2. `null` → `throttle.hit("verify_confirm_ip", { ip })`: passou do limite → `429` + `Retry-After`;
      senão → `400 invalid_token` (decisão 4);
   3. transação: `UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $u
      RETURNING id` (trava a linha), depois `consume`. Sem linha no `UPDATE` ou `consume` falso →
      rollback, `hit("verify_confirm_ip")` (fora da transação) e `400 invalid_token` (ou `429`, se o
      `hit` passar do limite). O `coalesce` mantém a data da primeira verificação: confirmar de novo uma
      conta já verificada (por exemplo, pela troca de senha do 0005) é `204` idempotente;
   4. `204`. Não mexe em sessões nem em tokens de `password_reset`.

4. **Limite das confirmações: só tokens inválidos contam** (vindo do 0005, Em aberto 4 e achado 6 de
   `security-privacy`; desenho trocado pelos achados 1 e 2 desta revisão). Dois escopos, um por rota,
   `{ kind: "ip", limit: 30, windowMinutes: 60 }`: `reset_confirm_ip` e `verify_confirm_ip`.
   - O `findValid` vem **primeiro**; só um resultado `null` (ou a perda da corrida no `consume`) chama
     `hit`. Um token válido nunca recebe `429`, então quem divide o IP (CGNAT móvel) com alguém
     insistindo não perde a recuperação de senha nem a verificação.
   - Não existe `countFailuresOnly` nem `refund`: não há vaga a devolver, e some o `refund` de melhor
     esforço depois do commit e o ramo do `503`.
   - O token tem 256 bits: o limite não protege contra adivinhação, não reduz carga (cada token inválido
     ainda faz o `SELECT` e o `UPSERT` do `hit`); só sinaliza o abuso com `429` e `Retry-After`. A rajada de hashes com **um** token válido na nova senha continua limitada pelo `hashLimiter`
     (2 + 16, aceito no 0005) e acaba quando o primeiro uso consome o token.
   - Escopos separados porque custa uma linha: reabrir um link de verificação já usado (`400`) não gasta
     a vaga da troca de senha no mesmo IP.
   - `PasswordResetService.confirm`: `findValid` → `null` → `hit("reset_confirm_ip")` → `429` ou
     `400`, **antes** do hash (um token inválido nunca calcula hash, como já era); `consume` falso → `hit`
     depois do rollback → `400`/`429`. O `503` do hash não conta (o token era válido). O `clear` dos
     escopos de login continua depois do commit.
   - `400 invalid_body` (token fora do formato) é recusado pelo `ZodValidationPipe` antes do serviço e
     não conta.

5. **Números** em `THROTTLE_RULES` (`[A CONFIRMAR]`, Em aberto 1), com a lista do check
   `auth_throttles_scope_valid` (`THROTTLE_SCOPES` em `db/schema.ts`) atualizada de 6 para 9 escopos:

   | Escopo                 | Chave            | Limite | Janela | Conta                                   |
   | ---------------------- | ---------------- | ------ | ------ | --------------------------------------- |
   | `verify_request_email` | e-mail           | 3      | 60 min | todo pedido de conta não verificada     |
   | `reset_confirm_ip`     | IP (/64 no IPv6) | 30     | 60 min | token inválido na nova senha            |
   | `verify_confirm_ip`    | IP (/64 no IPv6) | 30     | 60 min | token inválido na verificação de e-mail |

   `EMAIL_TOKEN_MAX_VALID` (3) continua igual ao limite dos dois escopos de pedido; um teste unitário
   passa a provar isso (Notas > Modelagem do 0005). Os escopos de pedido são independentes: a mesma
   caixa recebe até 3 e-mails de verificação **e** 3 de recuperação por hora (achado 7; o Objetivo diz
   isso).

6. **Expurgo agendado de `email_tokens`** (vindo do 0005, achado 2 e Notas > Escalabilidade), no padrão
   do 0004:
   - `EmailTokenService.purgeExpired()`: `DELETE FROM email_tokens WHERE expires_at < now()` (relógio
     do banco);
   - `EmailTokenService` implementa `OnModuleInit` (purga no boot e agenda) e
     `BeforeApplicationShutdown` (para o timer e espera a purga em curso, antes de o `DatabaseService`
     fechar o pool), a cada `EMAIL_TOKEN_PURGE_EVERY_MS = 60 * 60_000` (os tokens vivem de 60 min a
     48 h; de hora em hora basta);
   - o agendamento sai do `ThrottleService` para um helper `common/periodic-task.ts`
     (`PeriodicTask`: `start()` roda uma vez aguardando e agenda `setInterval(...).unref()`, pula um
     ciclo se o anterior ainda roda, loga falha só com `describeError`; `stop()` limpa e espera). Os
     dois serviços o usam; o `throttle.service.spec.ts` continua passando sem mudança, o que prova a
     extração;
   - índice `email_tokens_expires_idx` em `expires_at`, como o `auth_throttles_expires_idx`.

7. **Envio em segundo plano num lugar só:** `mail/send-in-background.ts`,
   `sendInBackground(mailer, message, logger, context)` =
   `Promise.resolve().then(() => mailer.send(message)).catch((e) => logger.error(\`${context}\n${describeError(e)}\`))`.
   Resolve dois "depois" do 0005: um `send`que lança de forma síncrona vira rejeição logada, não`500`
   (edge 12, que revelaria a conta no pedido de senha), e o log ganha contexto
   (`"password reset mail failed"`, `"email verification mail failed"`) em vez de só "Request failed:"
   (Notas > Legibilidade). O `PasswordResetService.sendResetLink` passa a usá-lo.

8. **E-mail** (`auth/email-verification.mail.ts`, pt-BR, texto puro, como o do 0005; achado 3):
   - assunto: "Confirme seu e-mail no Rastreio Fácil";
   - corpo:
     1. "Uma conta de **motorista** foi criada no Rastreio Fácil com este e-mail em **dd/mm/aaaa**."
        (papel de `ROLE_LABEL = { driver: "motorista", shipper: "embarcador" }`; data de
        `users.created_at` com `Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo",
        dateStyle: "short" })`, `[A CONFIRMAR]` fuso, Em aberto 1);
     2. "Se foi você, confirme o e-mail para poder sacar seus prêmios. Abra o link abaixo em até 48
        horas e toque em \"confirmar e-mail\":", o link;
     3. "Se não foi você, **não confirme**: apenas ignore este e-mail. A conta não poderá sacar."
   - as 48 horas vêm de `EMAIL_TOKEN_TTL_MINUTES.email_verification / 60`;
   - papel e data não expõem nada a quem já recebe o e-mail; nenhum outro dado pessoal entra.
   - **Contrato da tela `/verify-email` (0009)**, registrado na STACK.md junto ao contrato das telas
     com token: antes do botão "confirmar e-mail", a tela mostra "Só confirme se foi você quem criou
     uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página." (a tela não tem o
     papel nem a data: a confirmação é pública e o token só é lido no `POST`).

9. **Itens "depois" da auditoria do 0005 e baixas desta revisão, incluídos por serem baratos e tocarem
   os mesmos arquivos:**
   - edge 12 e legibilidade do log → decisão 7;
   - `Executor` duplicado → um tipo só, `export type DbExecutor = Pick<Database, "select" | "insert" |
     "update" | "delete" | "execute">` em `db/database.service.ts`, usado por `SessionService.create` e
     `EmailTokenService.consume`;
   - `EMAIL_TOKEN_MAX_VALID` = limite dos escopos de pedido → teste em `auth/auth.constants.spec.ts`;
   - `maskEmail` com local de até 2 letras revela tudo → passa a `***@dominio` nesse caso;
   - aviso do `ConsoleMailer` deixa de citar só "password reset links" ("links with tokens");
   - contrato de exclusão de `email_tokens` (apagar antes de `sessions`, `deleted_at IS NULL` no `UPDATE`
     das confirmações e no `issue`) registrado na STACK.md, para o 0008 achar;
   - **contrato de troca de e-mail** na STACK.md (achado 5): o token de verificação não guarda o
     endereço; quem implementar troca de e-mail apaga os `email_tokens` de `email_verification` do
     usuário e zera `email_verified_at` na mesma transação;
   - **auditoria do painel** no JSDoc de `sendVerificationLink` e `sendResetLink` (achado 6, decisão 2).

   Já resolvidos no 0005 (não repetir): `APP_URL` só `http:`/`https:`, `EMAIL_TOKEN_MAX_VALID >= 1` por
   tipo, teste de concorrência do teto de 3.

### Banco

Migration `0006_email_verification` (gerada por `pnpm db:generate --name email_verification`):

- `DROP`/`ADD CONSTRAINT auth_throttles_scope_valid` com os 9 escopos (padrão do 0005);
- `CREATE INDEX email_tokens_expires_idx ON email_tokens (expires_at)`.

Tabelas pequenas e recentes: sem `NOT VALID` nem `CONCURRENTLY` (STACK.md, "Tabelas grandes").

### Contratos em `packages/shared`

`emailVerificationConfirmSchema = z.object({ token: emailTokenSchema })` e o tipo
`EmailVerificationConfirm`. Nenhum código de erro novo (o `403` já existe no `SessionGuard`).

## Arquivos

| Arquivo                                                             | Criar / alterar | O quê                                                                                                                                                                                                                         |
| ------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/auth.ts`                                       | alterar         | `emailVerificationConfirmSchema` e tipo                                                                                                                                                                                       |
| `packages/shared/src/auth.test.ts`                                  | alterar         | token de 42/44 caracteres e com `+` recusado                                                                                                                                                                                  |
| `apps/api/src/auth/auth.constants.ts`                               | alterar         | 3 escopos, `VERIFY_EMAIL_PATH = "/verify-email"`, `EMAIL_TOKEN_PURGE_EVERY_MS`                                                                                                                                                |
| `apps/api/src/auth/auth.constants.spec.ts`                          | criar           | `EMAIL_TOKEN_MAX_VALID` = limites de `reset_request_email` e `verify_request_email`                                                                                                                                           |
| `apps/api/src/db/schema.ts`                                         | alterar         | `THROTTLE_SCOPES` + 3; `email_tokens_expires_idx`                                                                                                                                                                             |
| `apps/api/drizzle/0006_email_verification.sql` + snapshot + journal | criar (gerado)  | decisão "Banco"                                                                                                                                                                                                               |
| `apps/api/src/db/schema.int-spec.ts`                                | alterar         | lista de escopos do teste do check + 3                                                                                                                                                                                        |
| `apps/api/src/db/database.service.ts`                               | alterar         | `DbExecutor`                                                                                                                                                                                                                  |
| `apps/api/src/db/test-database.ts`                                  | alterar         | `assertDefaultInjectIpUnused` inclui `reset_confirm_ip` e `verify_confirm_ip`                                                                                                                                                 |
| `apps/api/src/common/periodic-task.ts` (+ `.spec.ts`)               | criar           | decisão 6                                                                                                                                                                                                                     |
| `apps/api/src/auth/throttle.service.ts`                             | alterar         | usa `PeriodicTask`                                                                                                                                                                                                            |
| `apps/api/src/auth/email-token.service.ts`                          | alterar         | `purgeExpired`, ciclo de vida, `DbExecutor`                                                                                                                                                                                   |
| `apps/api/src/auth/email-token.service.spec.ts`                     | criar           | agenda: boot, a cada hora, nada depois do shutdown                                                                                                                                                                            |
| `apps/api/src/auth/session.service.ts`                              | alterar         | `DbExecutor`                                                                                                                                                                                                                  |
| `apps/api/src/auth/email-verification.{service,controller,mail}.ts` | criar           | decisões 1 a 4 e 8                                                                                                                                                                                                            |
| `apps/api/src/auth/email-verification.int-spec.ts`                  | criar           | ver "Plano de testes"                                                                                                                                                                                                         |
| `apps/api/src/auth/password-reset.service.ts`                       | alterar         | `hit("reset_confirm_ip")` só em token inválido; `sendInBackground`; JSDoc de auditoria                                                                                                                                        |
| `apps/api/src/auth/password-reset.int-spec.ts`                      | alterar         | limite da confirmação                                                                                                                                                                                                         |
| `apps/api/src/auth/auth.module.ts`                                  | alterar         | controller e service novos; exporta `EmailVerificationService`                                                                                                                                                                |
| `apps/api/src/mail/send-in-background.ts`                           | criar           | decisão 7                                                                                                                                                                                                                     |
| `apps/api/src/mail/console.mailer.ts`, `mail.spec.ts`               | alterar         | `maskEmail`, aviso; testes de `sendInBackground`                                                                                                                                                                              |
| `apps/api/src/app.routes.int-spec.ts`                               | alterar         | `PUBLIC_ROUTES` + `POST /auth/email-verification/confirm`                                                                                                                                                                     |
| `apps/api/src/test/auth-fixtures.ts`                                | alterar         | `tokenFromMail(message, path = RESET_PASSWORD_PATH)`                                                                                                                                                                          |
| `docs/STACK.md`                                                     | alterar         | verificação de e-mail, 3 linhas na tabela de escopos, regra "só token inválido conta", expurgo de `email_tokens`, contrato de exclusão, contrato de troca de e-mail, aviso "não confirme" no contrato da tela `/verify-email` |
| `docs/MVP.md`                                                       | alterar         | marca 0006 nos pré-requisitos do deploy quando commitado                                                                                                                                                                      |

Estimativa: ~235 linhas de produção, ~335 de testes, ~50 de docs (≈ 620, fora snapshot). Um commit.

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                   | Teste                                                                  | Tipo      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------- |
| Pedido de motorista não verificado: `202` sem corpo, `no-store`, 1 e-mail para o e-mail da sessão com link `<APP_URL>/verify-email#token=<43>`, 1 linha `email_verification` com `sha256` do token e prazo de 172.800 s (± 5)           | `email-verification.int-spec.ts`                                       | db        |
| Conta já verificada: `202`, nenhum e-mail, nenhum token, nenhuma linha em `auth_throttles`                                                                                                                                              | idem                                                                   | db        |
| Pedido sem sessão: `401 unauthorized`                                                                                                                                                                                                   | `app.routes.int-spec.ts` (já cobre toda rota não pública)              | db        |
| Pedido de embarcador: `403`, nenhum e-mail, nenhum token, nenhuma linha em `auth_throttles` (regra 4.5)                                                                                                                                 | `email-verification.int-spec.ts`                                       | db        |
| `verify_request_email`: 4º pedido em 1 h → `429` com `Retry-After`; chave = e-mail da sessão (`throttleRow`); depois do `429`: `issue` não chamado (spy), linhas `email_verification` do usuário continuam 3, nenhum e-mail novo        | idem                                                                   | db        |
| Pedir de novo não derruba o link anterior (os 2 tokens confirmam; o primeiro usado apaga o outro)                                                                                                                                       | idem                                                                   | db        |
| Confirmação: `204`; `/auth/me` → `emailVerified: true`; `email_verified_at` preenchido; nenhum token `email_verification` sobra; sessões e tokens `password_reset` intactos; nenhuma linha em `auth_throttles`                          | idem                                                                   | db        |
| Confirmar conta já verificada mantém o `email_verified_at` original (`coalesce`); **corrida aceita**: token emitido com `sendVerificationLink` **depois** de verificar confirma com `204` e não muda `email_verified_at`                | idem                                                                   | db        |
| Token usado de novo, vencido (`ageEmailToken`), inventado ou de `password_reset` → `400 invalid_token` e +1 em `verify_confirm_ip`; 42 caracteres → `400 invalid_body` com `fields: ["token"]` e sem contar tentativa                   | idem                                                                   | db        |
| Mesmo token em paralelo: um `204`, um `400`; o perdedor conta +1 em `verify_confirm_ip`                                                                                                                                                 | idem                                                                   | db        |
| Confirmação funciona sem `Authorization` e com sessão de **outra** conta (verifica a conta do token)                                                                                                                                    | idem                                                                   | db        |
| `verify_confirm_ip`: `seedThrottle` com 30 → token inválido dá `429` com `Retry-After` e não escreve em `users` nem em `email_tokens`; **token válido no mesmo IP dá `204`** e `attempts` continua 30                                   | idem                                                                   | db        |
| Escopos separados: 30 falhas em `verify_confirm_ip` não impedem a nova senha no mesmo IP (`reset_confirm_ip` sem linha)                                                                                                                 | idem                                                                   | db        |
| `reset_confirm_ip` na nova senha: `seedThrottle` com 30 → token inválido dá `429` sem calcular hash (`hashLimiter.run` não chamado); token válido no mesmo IP dá `200`; `503` do hash não conta; `400` conta                            | `password-reset.int-spec.ts`                                           | db        |
| Regra 13 nos logs: `Logger.prototype.error`/`warn`/`log` espionados durante pedido, confirmação, `400 invalid_token` e `429` (pedido e confirmação); nenhuma chamada contém o e-mail do usuário nem o token                             | `email-verification.int-spec.ts`                                       | db        |
| E-mail: assunto; papel "motorista" e data do cadastro em `dd/mm/aaaa` (fuso de São Paulo, cadastro às 01:00 UTC aparece no dia anterior); "não confirme"; "48 horas" vindo da constante; nenhum dado pessoal além do link, papel e data | idem + `email-verification.mail.spec.ts`                               | db / unit |
| Check aceita `verify_request_email`, `reset_confirm_ip` e `verify_confirm_ip`                                                                                                                                                           | `schema.int-spec.ts`                                                   | db        |
| `purgeExpired` apaga só vencidos (um vencido via `ageEmailToken`, um válido do mesmo usuário fica)                                                                                                                                      | `email-token.int-spec.ts`                                              | db        |
| Agenda do expurgo: boot, 60 min, nada depois do `beforeApplicationShutdown`; falha logada sem mensagem e o próximo ciclo roda                                                                                                           | `periodic-task.spec.ts`, `email-token.service.spec.ts` (timers falsos) | unit      |
| `sendInBackground`: rejeição e `throw` síncrono viram 1 `logger.error` com o contexto e sem o e-mail da mensagem do erro                                                                                                                | `mail.spec.ts`                                                         | unit      |
| `maskEmail("ab@x.com")` → `***@x.com`; `driver@…` continua `d***@…`                                                                                                                                                                     | `mail.spec.ts`                                                         | unit      |
| `EMAIL_TOKEN_MAX_VALID` = limites dos escopos de pedido                                                                                                                                                                                 | `auth.constants.spec.ts`                                               | unit      |
| Nenhum teste usa o IP padrão do `inject` nos escopos limitados                                                                                                                                                                          | `afterAll` com `assertDefaultInjectIpUnused`                           | db        |

Testes de expurgo e de token vencido podem ser esvaziados por uma purga de boot de outro arquivo em
paralelo (o vencido some antes); o teste do `purgeExpired` confere o **válido** que fica e o vencido que
some, e continua verdadeiro nos dois casos. Os 4 pedidos do limite correm em sequência. O teste de
logs não usa `ConsoleMailer` com e-mail completo: ele já mascara (`maskEmail`), e o spy confere o texto
final de cada chamada.

## Em aberto

Nenhum item bloqueia. Padrões escolhidos sob a pré-aprovação:

1. **[A CONFIRMAR] Números e formato:** link de verificação **48 h** (já no 0005);
   `verify_request_email` **3/h**; `reset_confirm_ip` e `verify_confirm_ip` **30 tokens inválidos/h**
   por IP (mesmo critério de CGNAT do `signup_ip`; token válido nunca conta). Data do e-mail no fuso
   `America/Sao_Paulo`. Trocar é mudar uma constante.
2. **Não enviar o link no cadastro.** A verificação só importa no saque (regra 3); enviar no cadastro
   gastaria e-mail com contas que nunca sacam e confundiria quem ainda não sabe por que confirmar. O
   0016 mostra o botão na hora em que faz sentido.
3. **Conta criada com o e-mail de outra pessoa:** se a dona do e-mail clicar no link, verifica a conta
   de quem a criou. Mitigações: o e-mail diz papel e data e pede "se não foi você, não confirme"
   (decisão 8), a tela repete o aviso antes do botão e o `POST` só acontece no clique (contrato da
   tela), e a dona do e-mail pode tomar a conta pela recuperação de senha, que derruba todas as
   sessões. CPF único por conta no saque (regra 3) limita o resto.
4. **Confirmação devolve `204`, não uma sessão:** confirmar e-mail não é login. O app logado relê
   `/auth/me`.
5. **Expurgo de hora em hora**, com índice em `expires_at`.
6. **Estimativa ≈ 620 linhas**, pouco acima de ~600: o corte possível seria tirar o `PeriodicTask` (e
   duplicar ~25 linhas de agenda), o que não vale a pena.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

### Lente: security-privacy (+ testability e workaround, rotulados) — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidência                                                                                                                     | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decisão                                                                                                                                                                                                                                         |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **[security + workaround]** O `email_token_confirm_ip` cobra a vaga **antes** do `findValid` (`hit` e depois `refund`). Com isso um IP bloqueado recusa até um token **válido**. Motoristas ficam atrás de CGNAT móvel, e quem divide o IP com alguém mal-intencionado (ou com 30 cliques em links velhos/usados) fica sem trocar a senha por até 1 h. É um DoS da recuperação justamente na conta que precisa dela. O token tem 256 bits, então o limite não protege contra adivinhação: só limita a carga. O desenho "hit antes + refund no sucesso/503" copia o `login_ip`, mas lá não há como saber se a tentativa é boa sem o hash. Aqui o `findValid` é um `SELECT` barato por índice único. | Decisão 4; `email-token.service.ts` (`findValid` só lê); `throttle.service.ts` (`hit`/`refund`); Em aberto 1 (critério CGNAT) | Inverter a ordem: `findValid` primeiro; se der `null`, `hit` (ou dá `429`, ou dá `400`); se for válido, segue sem contar. Se o `consume` falhar dentro da transação, também conta `hit`. Com isso some o `countFailuresOnly`, junto com o `refund` de melhor esforço e o ramo do `503`, e um token válido nunca leva `429`. A rajada de hashes com um token válido continua limitada pelo `hashLimiter` (2+16) e acaba quando o primeiro uso consome o token. Se o plano mantiver o desenho atual, registre o DoS por IP compartilhado como risco aceito no Em aberto 1. | aceito → decisões 3 e 4 (`findValid` primeiro, `hit` só em token inválido ou `consume` perdido; `countFailuresOnly`/`refund` removidos), Objetivo item 6, Plano de testes (token válido dá `204`/`200` com o IP no limite)                      |
| 2   | média | **[security]** O escopo de confirmação é **um só** para as duas rotas. Falhas na verificação de e-mail (link de 48 h, clicado de novo depois de usado: o próprio plano diz que isso dá `400`) gastam a vaga da **troca de senha** no mesmo IP. O cenário mais comum, "abri o link de novo", passa a bloquear a recuperação.                                                                                                                                                                                                                                                                                                                                                                        | Decisões 4 e 5; Plano de testes ("mesmo token de novo → 400")                                                                 | Separar em `reset_confirm_ip` e `verify_confirm_ip`, ou aplicar o achado 1, que deixa os tokens válidos fora do limite. No mínimo, um teste que prove a interação escolhida.                                                                                                                                                                                                                                                                                                                                                                                             | aceito → resolvido pelo achado 1 e, como custa uma linha, escopos separados `reset_confirm_ip`/`verify_confirm_ip` (decisões 4 e 5, Banco: 9 escopos); teste "escopos separados" no Plano de testes                                             |
| 3   | média | **[security]** Em aberto 3 (conta criada com o e-mail de outra pessoa): o e-mail diz apenas "confirme que este e-mail é seu" e a tela só tem "confirmar e-mail". A dona do e-mail não tem como saber que está confirmando uma conta **de outra pessoa**, de um papel que ela talvez nem use. Um clique distraído entrega a quem cadastrou um dos dois requisitos do saque (regra 4.5).                                                                                                                                                                                                                                                                                                             | Decisão 8; Em aberto 3; regra 3 e 4.5                                                                                         | No e-mail, deixar explícito "alguém criou uma conta de **motorista** com este e-mail em <data>; se não foi você, não confirme" (papel e data não expõem nada a quem já recebe o e-mail). A frase "ignore" vira "não confirme". Registrar no contrato da tela do 0009 que ela repete esse aviso antes do botão.                                                                                                                                                                                                                                                           | aceito → decisão 8 (texto com papel, data e "não confirme"; contrato da tela `/verify-email` na STACK.md), decisão 2.3 (`sendVerificationLink` lê `role` e `created_at`), Objetivo item 4, Em aberto 3, Plano de testes (e-mail)                |
| 4   | baixa | **[security]** O pedido é `@AnyRole()`, mas a verificação só é exigida no saque e só motorista saca (crédito de embarcador não é sacável, seção 13). Embarcador pode gerar e-mails sem nenhum efeito.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Decisão 1; regras 3, 4.3 e 4.5                                                                                                | `@Roles("driver")` (embarcador leva `403`) e um teste negativo; ou justificar o `@AnyRole` no plano.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → decisão 1 (`@Roles("driver")`), Fora de escopo, Plano de testes (embarcador → `403`)                                                                                                                                                   |
| 5   | baixa | **[security]** O token de verificação não fica preso ao endereço para o qual foi enviado. Hoje isso é inofensivo (não existe troca de e-mail no MVP), mas um plano futuro de troca de e-mail confirmaria o endereço novo com um link mandado ao antigo.                                                                                                                                                                                                                                                                                                                                                                                                                                            | Fora de escopo ("Trocar o e-mail"); `email-token.service.ts` (linha sem e-mail)                                               | Acrescentar ao contrato da STACK.md (decisão 9, último item): "trocar o e-mail apaga os `email_tokens` de `email_verification` e zera `email_verified_at`".                                                                                                                                                                                                                                                                                                                                                                                                              | aceito → decisão 9 (contrato de troca de e-mail na STACK.md), Arquivos (`docs/STACK.md`)                                                                                                                                                        |
| 6   | baixa | **[security]** O `sendVerificationLink` fica público para o painel de suporte "sem os limites HTTP", mas a regra 12 exige que toda ação do painel seja registrada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decisão 2.3; regra 12                                                                                                         | Uma linha no JSDoc: quem chama pelo painel grava a auditoria (como já vale para o `sendResetLink`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | aceito → decisão 2.3 e decisão 9 (JSDoc de `sendVerificationLink` e `sendResetLink`)                                                                                                                                                            |
| 7   | baixa | **[security]** Somando `reset_request_email` (3/h) e `verify_request_email` (3/h), a mesma caixa recebe até 6 e-mails por hora. O Objetivo promete 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Objetivo item 4; decisão 5 (escopos independentes no `throttleKeyHash`)                                                       | Corrigir o texto do Objetivo ("3 por hora de cada tipo") ou aceitar isso explicitamente.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | aceito → Objetivo item 5 ("3 de cada tipo, até 6 por hora") e decisão 5; o teto não muda                                                                                                                                                        |
| 8   | média | **[testability]** Falta provar a regra 13 (nenhum e-mail ou token em log) nas rotas novas. Só o `sendInBackground` tem esse teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Regras do plano (2.6 e 13); Plano de testes                                                                                   | No `email-verification.int-spec.ts`, espionar `Logger.prototype.error`/`warn` durante pedido, confirmação, `400` e `429`, e afirmar que nenhuma chamada contém o e-mail nem o token.                                                                                                                                                                                                                                                                                                                                                                                     | aceito → Plano de testes ("Regra 13 nos logs", também `log`)                                                                                                                                                                                    |
| 9   | baixa | **[testability]** "`429` sem ler token" não diz como isso será observado. O 4º pedido com `429` diz "sem e-mail", mas não diz "sem nova linha em `email_tokens`".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Plano de testes, linhas do `email_token_confirm_ip` e do `verify_request_email`                                               | Espionar `EmailTokenService.findValid` (não chamado) e contar as linhas `email_verification` do usuário (continuam 3) depois do `429`.                                                                                                                                                                                                                                                                                                                                                                                                                                   | aceito → Plano de testes: no pedido, `issue` não chamado e linhas continuam 3; na confirmação, com o achado 1 o `findValid` passa a rodar antes do `hit`, então a prova vira "sem escrita em `users`/`email_tokens`" e "sem hash" na nova senha |
| 10  | baixa | **[testability]** Falta o caso negativo da corrida aceita na decisão 2: um token emitido para uma conta já verificada confirma com `204` e não muda `email_verified_at`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decisão 2 ("Corrida aceita"); decisão 3                                                                                       | Basta somar uma asserção ao teste do `coalesce` (gerar o token com `issue` depois de verificar).                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | aceito → Plano de testes (linha do `coalesce`, token via `sendVerificationLink` depois de verificar)                                                                                                                                            |

## Decisões do usuário

- 2026-12-04 (pré-aprovação, sessão principal): o usuário pré-aprovou todos os portões (A a D) deste
  ciclo. Escopo: linha 0006 do `docs/MVP.md` (verificação de e-mail; regra 3, só exigida para sacar,
  login livre) mais o que o 0005 adiou para cá (expurgo agendado de `email_tokens` no padrão do 0004,
  escopo de limite nas duas confirmações e itens "depois" da auditoria que sejam baratos). Reusar
  `EmailTokenService`, `Mailer`, `ThrottleService` e as fixtures. Meta de ~600 linhas, um commit. "Em
  aberto" lista os padrões escolhidos, sem perguntas bloqueantes.
- 2026-12-04 (consolidação da revisão, sessão principal, sob a pré-aprovação): aceitos os 4 achados
  médios. (1) `findValid` primeiro e `hit` só em token inválido; saem `countFailuresOnly` e `refund`.
  (2) Resolvido pelo 1, e os escopos ficam separados por rota (`reset_confirm_ip`, `verify_confirm_ip`)
  porque não custa nada. (3) E-mail com papel, data e "não confirme"; o aviso se repete no contrato da
  tela do 0009. (8) Spy do `Logger` provando que pedido, confirmação, `400` e `429` não logam e-mail nem
  token. Baixas aceitas por serem baratas: pedido só para `@Roles("driver")` (só motorista saca; não
  há verificação de embarcador agora), contrato "token não preso ao endereço" na STACK.md, nota de
  auditoria do painel no JSDoc, texto do Objetivo corrigido para "3 de cada tipo", `429` do pedido
  provando que não há `issue` nem linha nova, teste da corrida aceita. Status → `aprovado`.
- 2026-12-04 (Portão C, aprovação antecipada; aplicado pela sessão principal): os dois itens "agora"
  da auditoria, só documentação. (1) STACK.md e decisão 4: o limite das confirmações não reduz carga,
  só sinaliza com `429`. (2) `docs/MVP.md`: critério "marcado só quando o PR está na `main`"; o item
  0005/0006 voltou a `[ ]`. Os itens "depois" ficam para os planos citados na auditoria. Teste manual
  do passo 6 feito na implementação; Portão D pela pré-aprovação.

## Implementação

2026-12-04, feature-implementer. Nada commitado (o commit é da sessão principal).

**Arquivos criados**

- `apps/api/drizzle/0006_email_verification.sql` + `meta/0006_snapshot.json` (gerados por
  `pnpm db:generate --name email_verification`; `_journal.json` alterado pelo gerador). SQL revisado:
  `DROP CONSTRAINT auth_throttles_scope_valid`, `CREATE INDEX email_tokens_expires_idx ON email_tokens
  USING btree (expires_at)`, `ADD CONSTRAINT auth_throttles_scope_valid` com os 9 escopos. Sem
  `--custom`. Nenhuma migration commitada (0000–0005) foi tocada.
- `apps/api/src/common/periodic-task.ts` e `.spec.ts` (decisão 6).
- `apps/api/src/mail/send-in-background.ts` (decisão 7).
- `apps/api/src/auth/email-verification.service.ts`, `.controller.ts`, `.mail.ts` (decisões 1 a 4 e 8),
  `email-verification.int-spec.ts` e `email-verification.mail.spec.ts`.
- `apps/api/src/auth/email-token.service.spec.ts`, `apps/api/src/auth/auth.constants.spec.ts`.

**Arquivos alterados**

- `packages/shared/src/auth.ts` (`emailVerificationConfirmSchema`, `EmailVerificationConfirm`) e
  `auth.test.ts` (43 aceito; 42, 44 e com `+` recusados).
- `apps/api/src/auth/auth.constants.ts` (3 escopos, `VERIFY_EMAIL_PATH`, `EMAIL_TOKEN_PURGE_EVERY_MS`).
- `apps/api/src/db/schema.ts` (`THROTTLE_SCOPES` + 3, `email_tokens_expires_idx`),
  `db/schema.int-spec.ts` (lista do teste do check + 3), `db/database.service.ts` (`DbExecutor`),
  `db/test-database.ts` (`assertDefaultInjectIpUnused` com `reset_confirm_ip` e `verify_confirm_ip`).
- `apps/api/src/auth/throttle.service.ts` (usa `PeriodicTask`; `throttle.service.spec.ts` sem mudança,
  passa), `email-token.service.ts` (`purgeExpired`, `OnModuleInit`/`BeforeApplicationShutdown`,
  `DbExecutor`), `session.service.ts` (`DbExecutor`), `password-reset.service.ts` (`hit
  ("reset_confirm_ip")` só em token inválido ou `consume` perdido, `sendInBackground`, JSDoc de
  auditoria), `auth.module.ts` (controller/service novos; exporta `EmailVerificationService`).
- `apps/api/src/auth/password-reset.int-spec.ts` (bloco `reset_confirm_ip`: `429` sem hash e token
  válido no mesmo IP com `200`; `503` e token válido não contam, `400` conta; perdedor da corrida
  conta), `auth/email-token.int-spec.ts` (`purgeExpired`).
- `apps/api/src/mail/console.mailer.ts` (`maskEmail` com local de até 2 letras → `***@dominio`; aviso
  "links with tokens"), `mail/mailer.ts` (JSDoc), `mail/mail.spec.ts` (`maskEmail`, aviso,
  `sendInBackground`: rejeição e `throw` síncrono).
- `apps/api/src/app.routes.int-spec.ts` (`PUBLIC_ROUTES` + `POST /auth/email-verification/confirm`),
  `apps/api/src/test/auth-fixtures.ts` (`tokenFromMail(message, path = RESET_PASSWORD_PATH)`).
- `docs/STACK.md` (verificação de e-mail, 3 linhas na tabela de escopos, regra "só token inválido
  conta", escopos de pedido independentes, expurgo de `email_tokens` com `PeriodicTask`, contrato de
  exclusão, contrato de troca de e-mail, item 6 do contrato das telas com o aviso "não confirme",
  `sendInBackground`, `maskEmail`, lista do `assertDefaultInjectIpUnused`).
- `docs/MVP.md` (pré-requisito "0005 e 0006 entregues" marcado `[x]`).

**Comandos e resultado**

- `pnpm format`: ok. `pnpm check` (lint + typecheck + test): ok (api 15 arquivos / 185 testes, shared
  62, mobile 1).
- `pnpm db:migrate`: ok no banco de dev (só os NOTICEs de schema/tabela `drizzle` já existentes).
- `pnpm test:db`: 3 execuções seguidas, todas 8 arquivos / 235 testes verdes.
- Scripts de migration do CI: `ci-migrations-append-only.sh` ok (nenhuma migration commitada alterada,
  conferido também com `git diff --diff-filter=MDR HEAD`); `ci-migrations-journal.sh` ok;
  `ci-migrations-applied.sh` (com `DB_CONTAINER=rastreio-facil-db-1`) ok;
  `ci-migrations-in-sync.sh` falha localmente **só** porque os arquivos da 0006 ainda não estão
  commitados (o script olha o `git status`); o `drizzle-kit generate` dele respondeu "No schema
  changes, nothing to migrate", ou seja, schema e migrations estão em sincronia. Deve passar depois
  do commit.
- Postgres já estava ligado; continua ligado.

**Desvios e interpretações**

- Na nova senha, `UPDATE users` sem linha também conta `hit("reset_confirm_ip")` (o plano cita só o
  `consume` falso nessa rota, mas na verificação conta os dois; tratei igual: ambos são "token
  perdido"). Hoje só ocorre com a conta apagada (0008).
- `invalidToken()` ficou duplicado (4 linhas) em `password-reset.service.ts` e
  `email-verification.service.ts`, em vez de criar um arquivo comum fora da lista do plano.
- `PeriodicTask.start()` propaga a falha da purga do boot (como o `ThrottleService` já fazia: a API
  não sobe); falhas agendadas, inclusive `throw` síncrono, só são logadas.
- O teste do limite `verify_confirm_ip` foi dividido em dois: depois do `429` o contador fica em
  `limit + 1` (o `least` do `hit`), e um token válido não o altera; num teste separado, com o contador
  em 30, o token válido dá `204` e `attempts` continua 30.
- Tamanho: ~390 linhas alteradas + ~940 em arquivos novos (≈ 1.330 com docs e testes), bem acima da
  estimativa de ~620; a maior parte é teste (`email-verification.int-spec.ts` tem 426 linhas).
- `docs/MVP.md`: marquei o item "0005 e 0006 entregues" já nesta mudança, porque o commit da sessão
  principal leva os dois. Observação: o item do 0004 continua `[ ]` apesar de commitado; não mexi.

## Auditoria

2026-12-04, implementation-auditor. Leitura do `git diff` e dos arquivos novos; `pnpm check` verde
(api 15 arquivos / 185 testes, shared 62, mobile 1); `pnpm test:db` verde (8 arquivos / 235 testes,
banco descartável `rastreio_test`); no banco de dev, só leitura: `email_tokens_expires_idx` existe e o
check `auth_throttles_scope_valid` tem os 9 escopos.

### Completude

Todos os itens da tabela "Arquivos" e do "Plano de testes" foram feitos. Conferências específicas:

- **Throttle "find-first / hit-on-failure"**: nas duas rotas, `findValid` → `null` → `refuseToken(ip)`
  (`hit` + `400`/`429`); dentro da transação, `UPDATE` sem linha ou `consume` falso lança `TokenLost`,
  o `transaction` faz rollback e o `catch` chama `refuseToken` fora dela. Token válido nunca chama `hit`
  (provado: contador em 30 continua 30 depois do `204`/`200`). No `PasswordResetService`, o hash
  continua depois do `findValid`, então token inválido nunca calcula hash (spy do `hashLimiter.run`);
  `503` não conta (teste). Desvio declarado: `UPDATE` sem linha também conta na nova senha; coerente
  com a verificação, só ocorre com conta apagada (0008). Aceito.
- **`PeriodicTask`**: extração fiel. Diferença de comportamento em relação ao `ThrottleService` antigo:
  o ciclo agendado agora passa por `Promise.resolve().then(...)`, então um `throw` síncrono vira log em
  vez de exceção não tratada (melhora). `throttle.service.spec.ts` sem mudança e verde; nenhuma
  regressão encontrada. A ordem dos campos importa (`purge` usa `this.logger`, declarado antes) — hoje
  correto nos dois serviços.
- **`sendInBackground`**: usado nos dois serviços; `throw` síncrono e rejeição testados.
- **Texto do e-mail**: papel, data em `America/Sao_Paulo` (01:00 UTC → dia anterior, testado), "48
  horas" da constante, "não confirme".
- **Migration 0006**: gerada, só `DROP`/`CREATE INDEX`/`ADD CHECK`; roda dentro da transação do
  migrator, tabelas pequenas. Nenhuma migration commitada tocada.
- **Feito sem estar no plano**: extração de `updatePassword` no `PasswordResetService` (necessária para
  o `try/catch` do `TokenLost`, mas infla o diff em ~50 linhas movidas); JSDoc do `mailer.ts` e do
  `schema.ts`. Nada indevido.
- **Docs**: STACK.md acompanhou todos os itens da decisão 9 e a tabela de escopos. Duas falhas:
  1. STACK.md e decisão 4 dizem que o limite das confirmações "só segura a carga de `SELECT`s por IP".
     **Falso**: como o `findValid` vem primeiro (de propósito), um IP já bloqueado continua fazendo o
     `SELECT` do `findValid` **e** o `UPSERT` do `hit` a cada token inválido. O limite não reduz carga
     (aumenta: +1 escrita por token inválido); ele só sinaliza `429`/`Retry-After` ao cliente e dá
     visibilidade. É o desenho certo (achado 1), mas o texto precisa dizer isso.
  2. `docs/MVP.md`: o item "0005 e 0006 entregues" foi marcado `[x]`, enquanto o do 0004 continua
     `[ ]`. Nenhum dos três está na `main` (`main` só tem os 2 commits de bootstrap; 0004 está em
     `feat/auth-hardening`/`feat/auth-recovery`, 0005 em `feat/auth-recovery`). O plano do deploy
     "confere item a item": hoje a lista diz que 0005/0006 estão entregues e 0004 não, o que não
     corresponde a nenhum critério. Falta uma regra escrita (ex.: "`[x]` quando commitado no
     branch do plano" → marcar o 0004 também; ou "`[x]` só quando na `main`" → desmarcar 0005/0006).
- **Tamanho (~1.330 vs ~620)**: produção ≈ 430 (estimado 235), testes ≈ 800 (estimado 335), docs ≈ 100.
  A diferença é quase toda teste, e o int-spec de 426 linhas cobre exatamente as 20 linhas do Plano de
  testes. Removível sem perder cobertura (~90 linhas): o segundo teste de `email-token.service.spec.ts`
  (falha logada) repete o de `periodic-task.spec.ts` — bastaria um teste de que `onModuleInit`/
  `beforeApplicationShutdown` ligam e desligam a agenda; no int-spec, as asserções do texto (data,
  "48 horas", "não confirme") repetem o unit `email-verification.mail.spec.ts` (o int-spec só precisa do
  link, do papel e da data do usuário real); `invalidToken`/`TokenLost`/`refuseToken` duplicados nos
  dois serviços (~15 linhas). Nada disso é necessário para o merge.

### Edge cases

| Caso                                                                             | Resultado              | Evidência                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dois `confirm` simultâneos com o mesmo token                                     | trata                  | Trava da linha de `users` + `DELETE … RETURNING`; teste `[204, 400]` e `attempts = 1` nas duas rotas.                                                                                                                                                                                                                                    |
| 4 pedidos simultâneos de verificação                                             | trata                  | `hit` é um `UPSERT` atômico; `issue` com `FOR NO KEY UPDATE` mantém ≤ 3 (provado no 0005).                                                                                                                                                                                                                                               |
| Conta verifica entre o `SessionGuard` e o `hit`                                  | trata (corrida aceita) | Link extra confirma com `204` e `coalesce` mantém a data (teste "accepted race").                                                                                                                                                                                                                                                        |
| IP bloqueado em `verify_confirm_ip` com token válido                             | trata                  | `204` e `attempts` intacto (teste).                                                                                                                                                                                                                                                                                                      |
| IP bloqueado continua mandando tokens inválidos                                  | falha de forma segura  | `429`, mas cada tentativa ainda custa `SELECT` + `UPSERT` (código: `refuseToken` depois do `findValid`). Sem risco de dado; a carga é a mesma de antes + 1 escrita. Ver Documentação.                                                                                                                                                    |
| `hit` falha por erro de banco dentro do `refuseToken`                            | falha de forma segura  | Vira `500` genérico (filtro com `describeError`); nenhum token ou e-mail no log.                                                                                                                                                                                                                                                         |
| `TokenLost` lançado dentro da transação                                          | trata                  | Drizzle faz rollback e relança a mesma instância; `instanceof` no `catch` (teste da corrida conta 1).                                                                                                                                                                                                                                    |
| `mailer.send` lança de forma síncrona                                            | trata                  | `sendInBackground` (unit). Fecha o edge 12 do 0005 no pedido de senha.                                                                                                                                                                                                                                                                   |
| Fuso: cadastro entre 00:00 e 03:00 UTC                                           | trata                  | Unit "01:00 UTC → dia anterior". Brasil sem horário de verão desde 2019; o `tzdata` do ICU resolve. Node oficial tem ICU completo.                                                                                                                                                                                                       |
| `sendVerificationLink` chamado pelo painel para **embarcador**                   | quebra (texto)         | `ROLE_LABEL.shipper` existe e é testado, mas o corpo diz "para poder sacar seus prêmios" e "A conta não poderá sacar", falso para embarcador. Hoje inalcançável pela HTTP (`@Roles("driver")`); só o painel futuro chegaria lá.                                                                                                          |
| Usuário apagado entre a sessão e `sendVerificationLink`                          | falha de forma segura  | `throw new Error("user not found")` → `500` genérico, tentativa já contada. Hoje não existe exclusão (0008).                                                                                                                                                                                                                             |
| Expurgo de boot de outro arquivo de teste apaga o token "vencido" antes do teste | trata                  | Token ausente também dá `400` e conta; `purgeExpired` confere o válido que fica.                                                                                                                                                                                                                                                         |
| Purga agendada sobreposta / shutdown durante purga                               | trata                  | `periodic-task.spec.ts` (pula ciclo; `stop` aguarda).                                                                                                                                                                                                                                                                                    |
| Mail lido logo após `sendVerificationLink` direto (sem HTTP)                     | trata, mas frágil      | O `send` roda um microtask depois do retorno; o teste "accepted race" passa por ordem FIFO de microtasks (determinístico pela especificação). Se `sendInBackground` ganhar outro `await` antes do `send`, esse teste quebra. O comentário do `MemoryMailer` ("grava antes de retornar") continua verdadeiro, mas não basta mais sozinho. |
| `429` numa confirmação com link velho, vindo de CGNAT congestionado              | falha de forma segura  | A pessoa vê `429` em vez de `400`; o 0009 precisa tratar `429` na tela como "link inválido ou muitas tentativas" (não registrado no contrato da tela).                                                                                                                                                                                   |
| Regras `[A CONFIRMAR]` (48 h, 3/h, 30/h, fuso)                                   | trata                  | Todas em constantes; o teste do `EMAIL_TOKEN_MAX_VALID` = limites impede divergência.                                                                                                                                                                                                                                                    |

Determinismo dos testes: IPs únicos via `inject`, filtros pelo e-mail/usuário do próprio teste, prazos
pelo relógio do banco, timers falsos nos units, `assertDefaultInjectIpUnused` no `afterAll`. A suíte
passou de novo nesta auditoria (e 3 vezes na implementação). Único ponto frágil: o da linha acima.

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                              | Agora ou depois                                                                                                 |
| ------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | Texto do e-mail coerente com o papel (sem "sacar seus prêmios" para embarcador) ou `sendVerificationLink` recusar embarcador.                                                                                                                                    | Depois: inalcançável pela HTTP; resolver quando o painel (regra 12) chamar o método.                            |
| Modelagem/design                | 8    | (a) Registrar que o limite das confirmações é sinalização, não proteção de carga (ou, se a carga importar, um `peek` só de leitura não serve: barraria token válido — então manter e documentar). (b) `invalidToken`/`TokenLost`/`refuseToken` num helper comum. | (a) Agora, junto com a Documentação (só texto). (b) Depois: 15 linhas duplicadas, sem risco.                    |
| Legibilidade                    | 9    | Remover a duplicação acima; JSDoc do `confirm` ótimo.                                                                                                                                                                                                            | Depois.                                                                                                         |
| Testes                          | 9    | Enxugar repetições (2º teste do `email-token.service.spec.ts`, asserções de texto repetidas no int-spec); tornar o teste "accepted race" independente da ordem de microtasks (`await vi.waitFor(...)` no `mailsTo`).                                             | Depois: cobertura completa e suíte estável; é só custo de manutenção.                                           |
| Escalabilidade                  | 8    | `DELETE` de expurgo sem lote (ok com o índice e o volume do MVP); envio sem fila/outbox; +1 `UPSERT` por token inválido.                                                                                                                                         | Depois: plano do provedor de e-mail real (outbox) e quando houver volume.                                       |
| Segurança/privacidade           | 9    | Contrato da tela `/verify-email` e `/reset-password` (0009) dizer como mostrar `429` da confirmação; teste de log também no caminho de falha do envio real (hoje só unit).                                                                                       | Depois: 0009 e plano do provedor.                                                                               |
| Manutenibilidade                | 8    | Duplicação entre os dois serviços; dependência da ordem de campos (`logger` antes de `purge`) sem comentário; diff 2× a estimativa.                                                                                                                              | Depois.                                                                                                         |
| Documentação                    | 7    | (1) Corrigir na STACK.md e na decisão 4 a frase "o limite só segura a carga de `SELECT`s por IP". (2) Regra única para os `[x]` dos pré-requisitos do deploy no `docs/MVP.md` (0004 `[ ]` vs 0005/0006 `[x]`, nenhum na `main`).                                 | **Agora**: os dois vão no mesmo commit, são texto, e o (2) é a lista que o plano do deploy confere item a item. |

**Itens "agora"** (só docs, sem mudança de código):

1. STACK.md (parágrafo "Nas confirmações por link só token inválido conta") e decisão 4 deste plano:
   trocar "o limite só segura a carga de `SELECT`s por IP" por algo como "o limite não reduz carga (o
   `findValid` e o `hit` rodam mesmo bloqueado): ele só devolve `429`/`Retry-After` a quem insiste".
2. `docs/MVP.md`, "Pré-requisitos do primeiro deploy": escrever o critério de `[x]` e aplicá-lo aos
   três itens de forma igual — ou marcar o 0004 `[x]` (critério "commitado"), ou deixar 0004, 0005 e
   0006 `[ ]` até entrarem na `main` (critério "na `main`", o mais seguro para um checklist de deploy).

## Testes manuais

2026-12-04, feature-implementer. API compilada (`pnpm --filter @rastreio/api build`) e rodada com
`node apps/api/dist/main.js` a partir de um diretório sem `.env` (variáveis na linha de comando:
`NODE_ENV=development PORT=3999 DATABASE_URL=<banco de dev> TRUST_PROXY=false MAIL_TRANSPORT=console
APP_URL=http://localhost:8081`). Contas sintéticas `manual-driver-<aleatório>@example.com` e
`manual-shipper-<aleatório>@example.com` criadas por `POST /auth/signup` no banco de dev.

- `GET /auth/me` do motorista antes: `emailVerified: false`.
- `POST /auth/email-verification/request` do motorista: `202`, `Cache-Control: no-store`. O log do
  `ConsoleMailer` trouxe assunto "Confirme seu e-mail no Rastreio Fácil", "Uma conta de motorista foi
  criada no Rastreio Fácil com este e-mail em 04/12/2026.", "em até 48 horas", o link
  `http://localhost:8081/verify-email#token=<43 caracteres>` e "Se não foi você, não confirme".
- `POST /auth/email-verification/confirm` com o token do link, **sem** `Authorization`: `204`.
- `GET /auth/me` depois: `emailVerified: true`.
- O mesmo token de novo: `400 {"code":"invalid_token"}`.
- Pedido do embarcador: `403 {"code":"forbidden"}`. Pedido sem sessão: `401 {"code":"unauthorized"}`.
- O e-mail completo do motorista não aparece no log (0 ocorrências; destinatário mascarado). Nenhuma
  linha de erro no log.
- Servidor parado com `SIGTERM` (processo saiu); porta 3999 conferida livre com `lsof`.
