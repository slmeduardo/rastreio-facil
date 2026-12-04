# 0003 — Contas (API): cadastro com aceite dos termos, login e sessões

- **Status:** commitado
- **Branch:** feat/accounts (empilhada sobre `feat/ci`; o PR aponta para ela até o 0002 entrar na `main`)
- **Regras:** 3 (cadastro só com e-mail e senha, um papel por conta), 12 (ninguém vê a senha: só o
  hash Argon2id é guardado), 13 (termos e privacidade aceitos **antes** do cadastro), 2.6 (privacidade:
  nada de dado pessoal em log; só quem deve vê cada dado). A seção 11 (limite de tentativas de login)
  fica no 0004 (ver "Divisão").

## Objetivo

Ainda não há tela (as telas são o 0006). O que muda é a API, que passa a ter contas de verdade:

- **Motorista e embarcador criam a conta só com e-mail, senha e o papel** (motorista ou embarcador),
  marcando que aceitam os termos e a política de privacidade. Já saem logados: o cadastro devolve a
  sessão, sem passo de confirmação (a verificação de e-mail só vai ser exigida para sacar, regra 3).
- **Entram com e-mail e senha** e continuam logados por 30 dias desde o último uso, até no máximo 180
  dias desde o login. O motorista que usa o app todo dia digita a senha uma vez a cada seis meses; quem
  some por mais de 30 dias entra de novo. Um aparelho perdido não fica logado para sempre.
- **Saem** (logout) e a sessão daquele aparelho deixa de valer na hora, no servidor.
- **Erros claros e iguais nas duas pontas:** "este e-mail já tem conta", "e-mail ou senha incorretos"
  (sem dizer qual dos dois), "os termos mudaram, aceite a versão nova". **Toda** resposta de erro da API,
  inclusive JSON malformado e rota inexistente, tem um `code` estável que o app traduz; as regras de
  e-mail e senha são as mesmas no app e na API (`packages/shared`).
- **Base para os próximos planos:** toda rota da API declara quem pode chamá-la: `@Public()`,
  `@Roles("shipper")`/`@Roles("driver")` ou `@AnyRole()`. Uma rota sem nenhuma dessas marcas é recusada
  (fechada por padrão para sessão **e** para papel), e um teste percorre todas as rotas registradas.
  Qualquer handler recebe o usuário logado (`id`, `role`).

**Como saberemos que deu certo:** os testes de integração do "Plano de testes" passam contra o Postgres
(`pnpm test:db`), cobrindo cadastro, login, logout, `/auth/me`, sessão expirada, prazo absoluto,
renovação e o aceite gravado; o teste que percorre as rotas só aceita sem sessão as quatro rotas
públicas; e um erro **real** do banco durante o cadastro gera no log só o nome do erro, o SQLSTATE e a
constraint, sem e-mail, SQL nem `detail` (teste automatizado, não só manual).

## Fora de escopo

- **Limite de tentativas de login e de cadastro** (11), **recuperação de senha** e **verificação de
  e-mail** (3): plano **0004**. Os três dividem a mesma peça (contador de tentativas por e-mail e por IP)
  e o envio de e-mail. **Nenhum deploy público antes do 0004**: sem ele, o login fica aberto a força
  bruta. A lista verificável fica em `docs/MVP.md`, seção "Pré-requisitos do primeiro deploy".
- **Teto de concorrência do hash de senha** (semáforo com `503`) e **CORS para o Expo web**
  (`CORS_ORIGINS`, `configureApp()` compartilhado entre `main.ts` e testes): movidos para o **0004** para
  manter este PR revisável (ver "Divisão"). Nenhum dos dois é necessário antes do primeiro deploy público
  (semáforo) nem antes das telas web do 0006 (CORS).
- **Excluir conta** (3 e 13, exigência das lojas): plano **0005**. O contrato que este plano já deixa
  pronto para ele está em "Divisão".
- **Telas** (cadastro, login, esqueci a senha, minha conta, excluir conta) e onde o app guarda o token:
  plano **0006**.
- **Texto** dos termos e da política de privacidade (13): plano **0015**. Aqui só se grava qual versão
  foi aceita, e a versão é `"draft"` até lá (a API recusa subir em produção com ela).
- **Acesso por carga** (só o embarcador **daquela** carga vê o mapa, 2.6): no plano de cada rota (0007
  em diante). Este plano entrega o papel obrigatório por rota; dono da carga é regra de cada serviço.
- **Banimento** (3 e 11), CPF (3, no primeiro saque, 0013), contas de suporte e 2º fator (12).
- **Trocar e-mail, trocar senha logado, "sair de todos os aparelhos", lista de sessões:** fora do MVP.
  A troca de senha pelo "esqueci a senha" (0004) derruba todas as sessões e é o caminho de "sair de
  todos os aparelhos"; o prazo absoluto de 180 dias limita o resto.
- **`trustProxy` / IP real atrás de proxy:** só importa para o limite por IP (0004) e o deploy.
- **Limpeza de sessões vencidas:** a consulta já ignora sessões vencidas; apagar as linhas fica para
  as rotinas (**0014**).
- **Re-hash no login quando o custo do Argon2 mudar:** os parâmetros ficam no próprio hash, então dá para
  fazer depois sem migração.

## Divisão

O bloco 1 do MVP (Contas), somado ao aceite dos termos do bloco 11, passa de ~2.500 linhas num PR só.
Dividido em quatro planos, cada um com um PR, em ordem (já renumerados em `docs/MVP.md`):

| Plano    | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Estimativa |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0003** | **Este plano.** Senha (Argon2id nativo), sessões opacas com prazo deslizante e absoluto, cadastro com aceite dos termos, login, logout, `/auth/me`, guarda global de sessão e papel, filtro de erros que sempre devolve `ApiError` e loga por lista branca, recusa de boot em produção com termos `"draft"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | ~1.590     |
| 0004     | Tabela `auth_throttles` (chaves `sha256(e-mail)` e `sha256(IP)`, expiração curta) e `ThrottleService` (Postgres, sem Redis): login por e-mail e por IP, cadastro por IP, pedido de nova senha por e-mail. Interface `Mailer` com `ConsoleMailer` (dev) e `MemoryMailer` (testes). Tabela `email_tokens` (`password_reset`, `email_verification`). A troca de senha apaga todas as sessões do usuário ("sair de todos os aparelhos"). **Vindos do 0003:** teto de concorrência do hash (semáforo, `503 service_unavailable`) e CORS (`CORS_ORIGINS` normalizado por `new URL(item).origin`, só `https:` em produção, `configureApp()` usado pelo `main.ts` e pelo `test-app.ts`) e `frameworkErrors` no `FastifyAdapter` para o `FST_ERR_BAD_URL` sair como `ApiError` (Em aberto 13). O plano 0004 reavalia a própria divisão (CORS e semáforo podem virar um PR próprio). | ~900       |
| 0005     | `DELETE /account` com a senha atual. Apaga `sessions` e `email_tokens`, anonimiza `users` (e-mail vira `deleted-<id>@invalid`, hash inválido, `deleted_at`) e aplica o contrato abaixo. Saldo ao excluir: `[A CONFIRMAR]` da regra 3 (padrão: sacar antes ou perder, conforme os termos).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | ~350       |
| 0006     | Telas Expo Router: escolha do papel, cadastro com aceite dos termos, login, esqueci a senha, minha conta, excluir conta; embarcador no Expo web. Token no `expo-secure-store` (nativo) e no `localStorage` (web). Cliente HTTP com os contratos do `shared` (inclusive `apiErrorSchema`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | ~700       |

**Por que o 0003 fica em ~1.590 linhas:** é a menor fatia que funciona sozinha (sem login não há sessão
para testar, sem sessão não há guarda) e as revisões acrescentaram proteções que só fazem sentido
nascendo junto com a guarda e o filtro (papel obrigatório, prazo absoluto, erro sempre com `code`, log
por lista branca, aceite imutável). Para compensar, o semáforo do hash e o CORS foram para o 0004. A
conta está em "Arquivos": ~750 de produção, ~790 de testes (~50%) e ~50 de docs. Cortar mais exigiria
separar o filtro de erros do cadastro, e o cadastro sem o filtro vaza e-mail no log no primeiro erro do
banco. As estimativas do 0004 a 0006 são grosseiras e serão refeitas em cada plano.

**Contrato de exclusão de conta (vale do 0003 em diante).** Toda tabela **ou coluna com dado pessoal**
(FK para `users`, e-mail, IP, aparelho, CPF) declara, no próprio plano, o que acontece quando a conta é
excluída (0005) e por quanto tempo o dado fica (regra 3: "dados pessoais são apagados ou anonimizados"):

| Tabela                                   | Na exclusão                                                                                                                                                                                                                  | Plano      |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `users`                                  | anonimizada (e-mail, hash, `deleted_at`); a linha fica por causa das FKs de `loads`                                                                                                                                          | 0005       |
| `sessions`                               | apagadas                                                                                                                                                                                                                     | 0003       |
| `terms_acceptances`                      | mantidas como prova do aceite (13). Para a LGPD, `user_id` é dado pseudonimizado; a base legal para guardar é o exercício regular de direitos (art. 7º, VI, e art. 16), por `[A CONFIRMAR]` anos (consulta jurídica do 0015) | 0003       |
| `auth_throttles`                         | sem tratamento na exclusão: a chave é `sha256(e-mail)`/`sha256(IP)` (nunca o valor em claro) e a linha expira em minutos/horas                                                                                               | 0004       |
| `email_tokens`                           | apagados                                                                                                                                                                                                                     | 0004, 0005 |
| `loads`, `load_codes`, `tracking_points` | definido no 0005, junto com o item 6 de "Em aberto" do 0001                                                                                                                                                                  | 0005       |
| registros financeiros                    | **mantidos** (regra 3: "registros financeiros obrigatórios são mantidos"); cada plano de dinheiro (0007, 0013) diz quais e por quanto tempo                                                                                  | 0007, 0013 |

FKs continuam `ON DELETE no action` (convenção do 0001): a exclusão apaga ou anonimiza na ordem
certa, de propósito, e uma tabela esquecida faz o `DELETE` falhar em vez de apagar em cascata.

## Solução

### Decisões de base (e por quê)

1. **Hash de senha com Argon2id do próprio Node (`crypto.argon2`), sem dependência.** O projeto exige
   Node ≥ 26 (`engines`, `.nvmrc`), e o `node:crypto` traz Argon2 embutido desde a 24.7: sem módulo
   nativo, sem build no `pnpm install`. O Argon2id é a **primeira** recomendação da OWASP (Password
   Storage Cheat Sheet); scrypt e bcrypt só entram quando ele não existe (e o bcrypt ainda corta a senha
   em 72 bytes). Parâmetros: a linha da OWASP `m = 19456 KiB (19 MiB), t = 2, p = 1`, sal (`nonce`) de 16
   bytes de `crypto.randomBytes`, tag de 32 bytes. Medido no M2: ~23 ms por hash. Formato guardado em
   `users.password_hash`, o PHC padrão (base64 sem `=`), que outras ferramentas leem:

   ```
   $argon2id$v=19$m=19456,t=2,p=1$<sal base64>$<hash base64>
   ```

   Os parâmetros ficam no próprio hash, então dá para subir o custo depois sem invalidar senhas antigas.
   A verificação lê `m`, `t` e `p` do hash e recusa (`false`, sem calcular) algoritmo diferente de
   `argon2id`, versão diferente de `19` ou parâmetros fora de limites sãos (`m ≤ 65536`, `t ≤ 10`,
   `p ≤ 4`), para que uma linha corrompida não vire um hash de 4 GiB. Comparação com
   `crypto.timingSafeEqual`. A senha passa por `normalize("NFKC")` antes do hash, para que "ç" digitado
   em teclados diferentes dê o mesmo resultado. Regra 12: ninguém vê a senha, só o hash existe.
2. **Sessão = token opaco aleatório, guardado só como hash no banco. Sem JWT.** O token são 32 bytes
   de `crypto.randomBytes` em base64url (43 caracteres), enviado no header
   `Authorization: Bearer <token>`. O banco guarda só `sha256(token)` em hex. Por quê:
   - **Revogar é apagar a linha:** logout (aqui), troca de senha (0004), exclusão (0005) e banimento
     (depois) valem na hora. Com JWT, isso exigiria uma lista de revogação consultada a cada chamada,
     ou seja, o mesmo acesso ao banco, mais uma chave secreta para guardar e girar.
   - **Uma consulta por chamada** (índice único em `token_hash`), barato no volume do MVP.
   - **SHA-256 basta para o token** (e não Argon2) porque ele tem 256 bits aleatórios: não há
     dicionário para testar. Quem lê o banco não consegue usar as sessões.
   - **Header, não cookie:** o app nativo não tem cookie e o mesmo cliente serve o Expo web. Sem cookie
     não há CSRF. Onde o web guarda o token (e o risco de XSS) é decisão do 0006.
   - Respostas de `/auth/*` levam `Cache-Control: no-store` (OWASP Session Management): nenhum cache
     intermediário nem o cache HTTP do navegador guarda o token.
3. **Sessão desliza por 30 dias de inatividade, com teto absoluto de 180 dias desde o login.** Todo
   cálculo de prazo usa **só o relógio do banco** (`now()`), com intervalos vindos das constantes
   (`make_interval(days => ${SESSION_TTL_DAYS})`); nenhum `30`, `29` ou `180` literal no SQL. Na
   criação, `expires_at = now() + TTL`. Numa chamada autenticada, se faltar menos de
   `SESSION_TTL_DAYS - SESSION_RENEW_AFTER_DAYS` dias (29) e o prazo ainda não estiver no teto, a guarda
   **aguarda** o `UPDATE` que empurra para `least(now() + TTL, created_at + MAX_AGE)` (no máximo uma
   escrita por sessão por dia). Sessão com `created_at` além de 180 dias não vale, mesmo que
   `expires_at` diga o contrário. O token vazado que alguém use a cada 29 dias morre em 180 dias.
4. **Fechado por padrão, para sessão e para papel.** Um `SessionGuard` global (`APP_GUARD`) exige que
   toda rota tenha **exatamente uma** destas marcas: `@Public()` (sem sessão), `@AnyRole()` (qualquer
   usuário logado) ou `@Roles("shipper" | "driver")` (logado e com o papel). Rota sem marca, ou com mais
   de uma, responde `500 internal_error` e loga só o nome do controller e do handler: o erro aparece no
   primeiro teste, não em produção. Papel errado → `403 forbidden`. Públicas neste plano: `GET /health`,
   `POST /auth/signup` e `POST /auth/login`. Regra 2.6 (só quem deve vê cada dado) começa aqui: um
   `driver` nunca chama uma rota de `shipper` por esquecimento.
5. **Erros: toda resposta é `ApiError`, e o log é por lista branca** (2.6 e 13; pendência do 0001
   "tratamento de erros do banco sem dados pessoais no log"). Hoje um erro do banco chega ao log padrão
   do Nest com a mensagem do `DrizzleQueryError`, que traz o SQL **e os parâmetros** (e-mail, hash), e o
   `PostgresError` do postgres.js ainda tem `detail` (`Key (email)=(ana@…) already exists`) e
   `query`/`parameters`. Um filtro global (`APP_FILTER`, `SafeExceptionFilter`) troca isso:
   - **Resposta:** `HttpException` cujo corpo já é um `ApiError` válido (`apiErrorSchema`) passa como
     está. Qualquer outra `HttpException` (as que o adaptador Fastify cria para JSON malformado, corpo
     grande demais e rota inexistente vêm com o corpo padrão do Nest) é normalizada pelo status:
     `400 → invalid_body` (com `fields: []`), `401 → unauthorized`, `403 → forbidden`,
     `404 → not_found`, `413 → payload_too_large`, `503 → service_unavailable`, outro `4xx →
     bad_request`, outro `5xx → internal_error`. Erro que não é `HttpException` → `500 internal_error`.
   - **Log (para qualquer erro que vira 5xx):** só `name`, `code` (SQLSTATE ou código do Fastify),
     `constraint_name` (se houver), os mesmos três do `cause` (um nível) e as linhas da `stack` que
     começam com `"    at "` (4 espaços, o formato do V8; só os frames, depois de pular as
     `message.split("\n").length` linhas do cabeçalho: a mensagem pode ter várias linhas, e uma delas
     pode imitar um frame, então "tirar a primeira linha" não basta). **Nunca** `message`, `detail`, `query`, `parameters`, `cause` inteiro nem o
     objeto do erro. `4xx` não é logado. A regra vai para o STACK.md.
6. **Termos em `"draft"` até existir texto.** `CURRENT_TERMS_VERSION = "draft"` no `shared`. O
   `validateEnv` recusa subir a API com `NODE_ENV=production` enquanto a versão for `"draft"`: o 0015
   (texto publicado) vira pré-requisito técnico do deploy, não só combinado. Um aceite de `"draft"` só
   existe em dev e teste. Regra 13: ninguém em produção aceita um texto que não existe.
7. **Contratos em `packages/shared`** (Zod 4): o app valida o formulário com o mesmo schema que a API
   usa no corpo da requisição. Os `code` de erro e o `apiErrorSchema` também ficam lá, para o app
   traduzir para pt-BR e validar a resposta.

### Banco

Duas migrations: `0002_accounts_sessions.sql` (gerada por `pnpm db:generate --name accounts_sessions`)
e `0003_accounts_guards.sql` (custom, `pnpm db:generate --custom --name accounts_guards`). As tabelas
são novas e `users` está vazia em todo banco existente: sem cuidado de lock (STACK.md).

#### `sessions` (3)

| Coluna       | Tipo                                            |
| ------------ | ----------------------------------------------- |
| `id`         | uuid PK, `gen_random_uuid()`                    |
| `user_id`    | uuid not null → `users`                         |
| `token_hash` | text not null; `sha256(token)` em hex minúsculo |
| `expires_at` | timestamptz not null                            |
| `created_at` | timestamptz not null default now()              |

| Nome                             | Regra                                                                |
| -------------------------------- | -------------------------------------------------------------------- |
| `sessions_token_hash_format`     | `token_hash ~ '^[0-9a-f]{64}$'`                                      |
| `sessions_expires_after_created` | `expires_at > created_at`                                            |
| `sessions_token_hash_unique`     | índice único em `token_hash`                                         |
| `sessions_user_idx`              | índice em `user_id` (0004 e 0005 apagam todas as sessões do usuário) |

O check de formato impede gravar o token puro por engano (43 caracteres base64url nunca casam). O
`INSERT` calcula `expires_at` com `now()` no mesmo comando que preenche `created_at` (`default now()`),
então os dois usam o mesmo instante e o check `expires_after_created` nunca compara relógios diferentes.

#### `terms_acceptances` (13)

Uma linha por aceite, **nunca atualizada** (o banco recusa `UPDATE`, ver abaixo): prova qual versão a
pessoa aceitou e quando. Quando os termos mudarem (0015), o novo aceite é outra linha.

| Coluna          | Tipo                               |
| --------------- | ---------------------------------- |
| `id`            | uuid PK, `gen_random_uuid()`       |
| `user_id`       | uuid not null → `users`            |
| `terms_version` | text not null                      |
| `accepted_at`   | timestamptz not null default now() |

| Nome                                    | Regra                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `terms_acceptances_version_length`      | `length(terms_version) between 1 and 32` (32 = `TERMS_VERSION_MAX_LENGTH` do `shared`; comentário no `schema.ts` aponta para ele, como já é feito com os papéis) |
| `terms_acceptances_user_version_unique` | índice único em `(user_id, terms_version)`                                                                                                                       |

Um único aceite cobre termos **e** política de privacidade (os dois documentos andam com a mesma
versão). Não se grava IP nem aparelho (minimização; ver "Em aberto").

#### `0003_accounts_guards.sql`: papel imutável e aceite imutável (3 e 13)

"Uma conta tem um papel; quem quiser os dois usa dois e-mails." Nenhuma rota troca o papel, e o banco
passa a recusar também um `UPDATE` manual. O aceite dos termos é prova e também não muda. Os dois
reaproveitam a função `reject_change()` do 0001 (que reporta o nome do trigger como constraint):

```sql
CREATE TRIGGER "users_role_immutable" BEFORE UPDATE ON "users" FOR EACH ROW
  WHEN (NEW."role" IS DISTINCT FROM OLD."role") EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "terms_acceptances_immutable" BEFORE UPDATE ON "terms_acceptances" FOR EACH ROW
  EXECUTE FUNCTION "reject_change"();
```

E-mail e hash de `users` continuam mutáveis (a anonimização do 0005 precisa). `DELETE` em
`terms_acceptances` continua permitido até o 0005 decidir (STACK.md já diz que as travas não valem para
`DELETE`). O cabeçalho do `schema.ts` passa a citar também `drizzle/0003_accounts_guards.sql`. Sem
coluna nova em `users` neste plano (`deleted_at` é do 0005).

### Contratos em `packages/shared`

`src/auth.ts`:

- `emailSchema`: `z.string().trim().toLowerCase()` → `z.email()`, no máximo 254 caracteres e só ASCII
  imprimível (`/^[\x21-\x7E]+$/`). Só ASCII garante que `toLowerCase()` do JS e `lower()` do Postgres
  (check `users_email_lowercase`) dão o mesmo resultado; sem isso, um e-mail com acento viraria erro
  500 em vez de 400. É uma restrição consciente (registrada no STACK.md): e-mails internacionalizados
  são raros no público-alvo; se um dia forem necessários, a saída é comparar só no banco (`citext` ou
  índice único em `lower(email)`) e tirar a normalização duplicada.
- `passwordSchema` (cadastro): `z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH)`, sem `trim`
  e sem regra de composição (NIST SP 800-63B: comprimento importa, "1 maiúscula e 1 símbolo" não).
  Constantes `PASSWORD_MIN_LENGTH = 8` e `PASSWORD_MAX_LENGTH = 128`.
- `loginRequestSchema`: `{ email: emailSchema, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) }`.
  O login não aplica o mínimo de 8: se a regra mudar um dia, quem já tem conta continua entrando.
- `userRoleSchema`: `z.enum(["shipper", "driver"])` (mesma lista de `USER_ROLES` do schema; o
  `schema.ts` não importa o `shared`, regra do 0001; o teste do banco compara).
- `TERMS_VERSION_MAX_LENGTH = 32`; `CURRENT_TERMS_VERSION = "draft"` (decisão 6). O app só envia o
  cadastro com a caixa marcada, mandando essa constante.
- `signupRequestSchema`: `{ email, password, role, acceptedTermsVersion:
  z.string().min(1).max(TERMS_VERSION_MAX_LENGTH) }`.
- `authUserSchema`: `{ id: uuid, email, role, emailVerified: boolean }`, tipo `AuthUser`;
  `authResponseSchema`: `{ token: string, user: authUserSchema }`; `meResponseSchema`: `{ user }`.

`src/errors.ts`:

- `API_ERROR_CODES`: `invalid_body`, `email_taken`, `terms_outdated`, `invalid_credentials`,
  `unauthorized`, `forbidden`, `not_found`, `payload_too_large`, `bad_request`, `service_unavailable`,
  `internal_error`. Os planos seguintes acrescentam códigos aqui (0004: `too_many_attempts`).
- `ApiError` é união discriminada: `{ code: "invalid_body"; fields: string[] } | { code:
  Exclude<ApiErrorCode, "invalid_body"> }`. O app só lê `fields` depois de checar o `code`.
- `apiErrorSchema`: a mesma união em Zod com `z.strictObject` (nada além de `code` e `fields`). Usado
  pelo filtro (decide se um corpo passa como está), pelos testes (`expectApiError`) e pelo app (0006).

### Endpoints (módulo `auth`)

Corpo sempre validado por `ZodValidationPipe(schema)`. Corpo inválido → `400 { code: "invalid_body",
fields: ["email", ...] }`: só o caminho dos campos, nunca o valor (a senha não volta na resposta). As
quatro rotas respondem com `Cache-Control: no-store` (`@Header()` em cada handler).

| Rota                | Acesso       | Sucesso               | Erros                                                       |
| ------------------- | ------------ | --------------------- | ----------------------------------------------------------- |
| `POST /auth/signup` | `@Public()`  | `201 { token, user }` | `400 invalid_body`, `409 email_taken`, `409 terms_outdated` |
| `POST /auth/login`  | `@Public()`  | `200 { token, user }` | `400 invalid_body`, `401 invalid_credentials`               |
| `POST /auth/logout` | `@AnyRole()` | `204`                 | `401 unauthorized`                                          |
| `GET /auth/me`      | `@AnyRole()` | `200 { user }`        | `401 unauthorized`                                          |

O `user` das três respostas sai de uma única função `toAuthUser(row): AuthUser`
(`auth/auth-user.ts`), que converte `emailVerifiedAt` em `emailVerified`.

**Cadastro** (`AuthService.signup`):

1. `acceptedTermsVersion !== CURRENT_TERMS_VERSION` → `409 terms_outdated` (app antigo; o 0006 mostra
   "Os termos foram atualizados" e recarrega o texto). Regra 13: sem aceite da versão vigente, sem conta.
   Sai antes do hash, então é barato.
2. `hashPassword(password)`.
3. Numa transação: `INSERT users` (`email_verified_at` nulo), `INSERT terms_acceptances`, cria a
   sessão. Não há `SELECT` antes: o e-mail repetido é pego pelo índice `users_email_unique`
   (`isUniqueViolation(error, USERS_EMAIL_UNIQUE)`), o que também resolve dois cadastros simultâneos.
   Vira `409 email_taken`. Qualquer outra violação sobe para o filtro (500).
4. Resposta `201` com token e usuário.

Dizer "este e-mail já tem conta" revela que o e-mail existe. É a escolha de usabilidade (quem esqueceu
que tinha conta entende na hora); a mitigação é o limite por IP do 0004 (ver "Em aberto").

**Login** (`AuthService.login`):

1. Busca o usuário por e-mail (já normalizado pelo schema).
2. **Sempre** roda `verifyPassword`: se o usuário não existe, compara contra `await getDummyHash()`, um
   hash de bytes aleatórios gerado com os parâmetros atuais na primeira chamada e guardado em memória
   (promessa memoizada). Assim o tempo de resposta não revela se o e-mail existe e o hash fictício nunca
   fica fora de sincronia com o custo.
3. Usuário inexistente ou senha errada → a mesma resposta `401 invalid_credentials`.
4. Cria a sessão e responde `200` (`@HttpCode(200)`).

**Logout:** apaga a linha da sessão atual (`sessionId` vem da guarda). `204`.

**Me:** devolve `{ user }` a partir do que a guarda já carregou (sem segunda consulta).

### Sessão e guarda

- `auth/session-token.ts`: `generateSessionToken(): { token, tokenHash }`, `isWellFormedToken(value)`
  (`^[A-Za-z0-9_-]{43}$`) e `hashSessionToken(token)`. Geração e checagem de formato no mesmo lugar,
  usadas pelo serviço e pela guarda.
- `SessionService` (consulta e comando separados, nomes honestos):
  - `create(db | tx, userId)`: gera o token e grava `token_hash` e `expires_at = now() +
    make_interval(days => SESSION_TTL_DAYS)`. Devolve o token puro (só existe na resposta).
  - `find(token)`: só lê. `SELECT` de `sessions` com `JOIN users` por `token_hash`, com
    `expires_at > now()` **e** `created_at > now() - make_interval(days => SESSION_MAX_AGE_DAYS)`.
    Calcula no próprio SQL `needs_renewal = expires_at < now() + make_interval(days => SESSION_TTL_DAYS
    - SESSION_RENEW_AFTER_DAYS) and expires_at < created_at + make_interval(days =>
      SESSION_MAX_AGE_DAYS)`(a segunda parte evita reescrever todo dia uma sessão que já chegou ao teto).
    Devolve`{ sessionId, needsRenewal, user: AuthUser }`ou`null`.
  - `renew(sessionId)`: só escreve. `UPDATE sessions SET expires_at = least(now() +
    make_interval(days => SESSION_TTL_DAYS), created_at + make_interval(days => SESSION_MAX_AGE_DAYS))`.
  - `revoke(sessionId)`: `DELETE`.
- `auth/access.decorators.ts`: `@Public()`, `@AnyRole()`, `@Roles(...roles: UserRole[])` e as chaves de
  metadado. O `health.controller.ts` importa só isso, não a guarda.
- `auth/current-auth.decorator.ts`: `@CurrentAuth()` (lê `request.auth`) e o tipo
  `AuthContext = { sessionId: string; user: AuthUser }`.
- `SessionGuard` (global), nesta ordem:
  1. Lê as marcas do handler e da classe (`Reflector.getAllAndOverride`). Nenhuma ou mais de uma →
     loga `Route without access metadata: <Controller>.<handler>` e lança
     `InternalServerErrorException({ code: "internal_error" })`.
  2. `@Public()` → libera.
  3. `Authorization` não casa com `Bearer <token>` bem formado (`isWellFormedToken`) → `401
     unauthorized` **sem** ir ao banco.
  4. `find(token)`; `null` → `401 unauthorized`.
  5. `needsRenewal` → `await renew(sessionId)` (aguardado, para que a resposta só saia com o prazo
     gravado; o teste lê o banco logo depois).
  6. `@Roles(...)` sem o papel do usuário → `403 forbidden`.
  7. Põe `{ sessionId, user }` em `request.auth`.
- Constantes em `auth/auth.constants.ts`: `SESSION_TTL_DAYS = 30`, `SESSION_RENEW_AFTER_DAYS = 1`,
  `SESSION_MAX_AGE_DAYS = 180`, `ARGON2_PARAMS = { memory: 19456, passes: 2, parallelism: 1,
  tagLength: 32 }`, `ARGON2_SALT_BYTES = 16`, `ARGON2_LIMITS` (decisão 1), `USERS_EMAIL_UNIQUE =
  "users_email_unique"`.

### Infra da API

- `common/zod-validation.pipe.ts`: `safeParse`; erro → `BadRequestException({ code: "invalid_body",
  fields })`. Zod 4 não copia o valor de entrada nas issues por padrão; o pipe usa só `issue.path`.
- `common/db-errors.ts`: `pgErrorInfo(error): { code: string; constraint?: string } | null` (lê
  `error.cause` do `DrizzleQueryError` ou o próprio `PostgresError`) e `isUniqueViolation(error,
  constraint)` em cima dele (`code === "23505"`). O filtro usa o mesmo `pgErrorInfo`: a forma do erro do
  driver é lida num lugar só.
- `common/safe-exception.filter.ts`: o filtro da decisão 5. Responde pela `FastifyReply`.
- `config/env.ts`: depois do `envSchema.safeParse`, `assertDeployable(env, termsVersion =
  CURRENT_TERMS_VERSION)` lança `Invalid environment: terms version "draft" cannot run in production`
  quando `NODE_ENV === "production"` e a versão é `"draft"` (decisão 6). O parâmetro existe para o teste
  provar os dois lados sem mexer na constante.
- `health.controller.ts`: `@Public()`; o `503` passa a lançar `ServiceUnavailableException({ code:
  "service_unavailable" })`, já no formato `ApiError` (o `health.controller.spec.ts` continua igual: só
  confere o tipo da exceção).
- `app.module.ts`: importa `AuthModule`; registra `APP_GUARD` (`SessionGuard`) e `APP_FILTER`
  (`SafeExceptionFilter`); `ConfigModule.forRoot({ ..., ignoreEnvFile: process.env.NODE_ENV === "test"
  })`, para que os testes nunca leiam o `apps/api/.env` de quem roda.
- `main.ts`: sem mudança neste plano (CORS foi para o 0004).

Nenhuma dependência nova em nenhum pacote.

### Infra de testes

- **Ambiente:** `vitest.integration.config.ts` ganha `test.env: { NODE_ENV: "test", DATABASE_URL:
  resolveTestDatabaseUrl() }`. Vale antes de qualquer `import` dos arquivos de teste (o `ConfigModule`
  lê `process.env` na hora do import do `AppModule`), não depende do `.env` e funciona na CI, que não tem
  `.env` nem `DATABASE_URL`. É o único mecanismo: o `DatabaseService` real é usado, sem sobrescrita.
- **`src/test/test-app.ts`:** `createTestApp()` sobe o `AppModule` com `FastifyAdapter`, registra um hook
  `onRoute` no Fastify antes do `init()` (lista de rotas para o teste de acesso), e devolve `{ app, db,
  routes }`. Uso: **um app por arquivo**, `beforeAll` cria e `afterAll` chama `await app.close()` (o
  `onApplicationShutdown` fecha o pool; sem isso o worker do Vitest não encerra). O `beforeAll` confere
  `select current_database()` = `rastreio_test` **pela conexão do app** (`app.get(DatabaseService)`).
  As chamadas usam `app.inject()`, sem abrir porta.
- **`src/test/auth-fixtures.ts`:**
  - `uniqueEmail()` → `test-${randomUUID()}@example.com`.
  - `rowsFor(db, email)` → usuário, aceites e sessões daquele e-mail, numa consulta por tabela.
    **Toda** verificação no banco filtra por `email` ou `user_id` do próprio teste; nada de `count(*)`
    global (os arquivos de integração rodam em paralelo e gravam de verdade, sem rollback).
  - `ageSession(db, tokenHash, { createdDaysAgo, expiresInDays })`: um único `UPDATE` de `created_at` e
    `expires_at` com o relógio do banco (`now() - $n * interval '1 day'`, que aceita fração; o
    `make_interval` só aceita inteiro). Prazo nos testes é controlado **só pelo banco**: nada de
    `vi.useFakeTimers` (não afeta o `now()` do Postgres).
  - `createUserWithSession(app, { role })`: insere o usuário com um hash pré-calculado uma vez por
    arquivo e cria a sessão pelo `SessionService` real, sem passar pelo `/auth/signup`. Só o cadastro e
    o login HTTP pagam o custo real do hash; os parâmetros de produção não são baixados em teste.
  - `expectApiError(res, status, code)`: confere o status e valida o corpo com `apiErrorSchema`. Usado
    em **todo** caso de erro.
- `tsconfig.build.json`: `src/test/**` no `exclude`, como já é feito com o `test-database.ts`.

### Documentação

- `docs/STACK.md`, nova seção "Autenticação": token opaco com `sha256` no banco, Argon2id nativo (formato
  PHC, parâmetros OWASP), prazos (30 dias deslizantes, 180 absolutos, relógio do banco), marcas de acesso
  obrigatórias (`@Public`/`@AnyRole`/`@Roles`), `ApiError` em toda resposta, e-mail só ASCII (restrição
  consciente), e as regras de log:
  - **Erros:** só `name`, `code`, `constraint_name` e frames da `stack`; nunca `message`, `detail`,
    `query`, `parameters`, `cause` inteiro nem o objeto do erro (`console.log(error)` é proibido).
  - **Requisições:** quem ligar log de requisição (`pino`/`logger: true`) usa `redact:
    ['req.headers.authorization', 'req.body']` e nunca loga corpo de `/auth/*`.
  - "Estrutura" ganha `auth/`, `common/` e `test/` em `apps/api/src`.
- `docs/MVP.md`, nova seção "Pré-requisitos do primeiro deploy" (o plano do deploy confere item a item):
  0004 entregue (limite de tentativas, semáforo do hash); HTTPS com HSTS (regra 12, "criptografados em
  trânsito"); `CORS_ORIGINS` só com `https://`; `trustProxy` configurado para o proxy real;
  termos publicados (0015) e `CURRENT_TERMS_VERSION` diferente de `"draft"` (a API não sobe sem isso);
  `NODE_ENV=production`; consulta jurídica e contábil (item 5 de "Decisões para o usuário").

## Arquivos

| Arquivo                                                  | Criar / alterar | O quê                                                                                              | Linhas (est.) |
| -------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------- | ------------- |
| `packages/shared/src/auth.ts`                            | criar           | schemas de e-mail, senha, cadastro, login, resposta; constantes; `CURRENT_TERMS_VERSION = "draft"` | 65            |
| `packages/shared/src/errors.ts`                          | criar           | `API_ERROR_CODES`, `ApiError` (união discriminada), `apiErrorSchema`                               | 30            |
| `packages/shared/src/auth.test.ts`                       | criar           | testes dos schemas e do `apiErrorSchema`                                                           | 70            |
| `packages/shared/src/index.ts`                           | alterar         | exporta `auth` e `errors`                                                                          | 2             |
| `apps/api/src/db/schema.ts`                              | alterar         | `sessions`, `termsAcceptances`; cabeçalho cita a migration custom                                  | 45            |
| `apps/api/drizzle/0002_accounts_sessions.sql` + snapshot | criar (gerado)  | tabelas e índices                                                                                  | —             |
| `apps/api/drizzle/0003_accounts_guards.sql` + snapshot   | criar (custom)  | triggers `users_role_immutable` e `terms_acceptances_immutable`                                    | 10            |
| `apps/api/src/db/schema.int-spec.ts`                     | alterar         | checks, índices e triggers novos; lista de papéis igual à do `shared`                              | 85            |
| `apps/api/src/config/env.ts`                             | alterar         | `assertDeployable` (termos `"draft"` em produção)                                                  | 15            |
| `apps/api/src/config/env.spec.ts`                        | criar           | unit de `assertDeployable`                                                                         | 25            |
| `apps/api/src/app.module.ts`                             | alterar         | `AuthModule`, `APP_GUARD`, `APP_FILTER`, `ignoreEnvFile` em teste                                  | 12            |
| `apps/api/src/health/health.controller.ts`               | alterar         | `@Public()`; `503` com `code`                                                                      | 3             |
| `apps/api/src/common/zod-validation.pipe.ts`             | criar           | pipe Zod → `400 invalid_body`                                                                      | 25            |
| `apps/api/src/common/db-errors.ts`                       | criar           | `pgErrorInfo`, `isUniqueViolation`                                                                 | 25            |
| `apps/api/src/common/safe-exception.filter.ts`           | criar           | normaliza toda resposta em `ApiError`; log por lista branca                                        | 70            |
| `apps/api/src/common/safe-exception.filter.spec.ts`      | criar           | unit (erros fabricados, mapeamento por status)                                                     | 75            |
| `apps/api/src/common/safe-exception.filter.int-spec.ts`  | criar           | erro **real** do Postgres passando pelo filtro                                                     | 45            |
| `apps/api/src/auth/auth.constants.ts`                    | criar           | prazos da sessão, parâmetros e limites do Argon2, nome da constraint                               | 20            |
| `apps/api/src/auth/password.ts`                          | criar           | `hashPassword`, `verifyPassword`, `getDummyHash` (Argon2id, PHC)                                   | 65            |
| `apps/api/src/auth/password.spec.ts`                     | criar           | unit                                                                                               | 60            |
| `apps/api/src/auth/session-token.ts`                     | criar           | gerar, checar formato e fazer hash do token                                                        | 20            |
| `apps/api/src/auth/session.service.ts`                   | criar           | `create`, `find`, `renew`, `revoke`                                                                | 75            |
| `apps/api/src/auth/access.decorators.ts`                 | criar           | `@Public`, `@AnyRole`, `@Roles`                                                                    | 25            |
| `apps/api/src/auth/current-auth.decorator.ts`            | criar           | `@CurrentAuth`, `AuthContext`                                                                      | 20            |
| `apps/api/src/auth/session.guard.ts`                     | criar           | guarda global (marcas, token, renovação, papel)                                                    | 65            |
| `apps/api/src/auth/session.guard.spec.ts`                | criar           | unit (rota sem marca, papel, header malformado sem banco, renovação aguardada)                     | 50            |
| `apps/api/src/auth/auth-user.ts`                         | criar           | `toAuthUser`                                                                                       | 15            |
| `apps/api/src/auth/auth.service.ts`                      | criar           | `signup`, `login`                                                                                  | 75            |
| `apps/api/src/auth/auth.controller.ts`                   | criar           | 4 rotas                                                                                            | 50            |
| `apps/api/src/auth/auth.module.ts`                       | criar           | módulo                                                                                             | 12            |
| `apps/api/src/test/test-app.ts`                          | criar           | `createTestApp()` com lista de rotas (só testes)                                                   | 40            |
| `apps/api/src/test/auth-fixtures.ts`                     | criar           | `uniqueEmail`, `rowsFor`, `ageSession`, `createUserWithSession`, `expectApiError` (só testes)      | 60            |
| `apps/api/src/auth/auth.int-spec.ts`                     | criar           | testes HTTP (`app.inject`) contra o Postgres                                                       | 230           |
| `apps/api/src/app.routes.int-spec.ts`                    | criar           | percorre todas as rotas registradas sem token                                                      | 45            |
| `apps/api/vitest.integration.config.ts`                  | alterar         | `test.env`                                                                                         | 6             |
| `apps/api/tsconfig.build.json`                           | alterar         | `exclude` de `src/test/**`                                                                         | 1             |
| `docs/STACK.md`                                          | alterar         | seção "Autenticação", regras de log, "Estrutura"                                                   | 35            |
| `docs/MVP.md`                                            | alterar         | seção "Pré-requisitos do primeiro deploy" (a renumeração já foi feita junto com este plano)        | 15            |
| **Total**                                                |                 | produção ~750, testes ~790 (~50%), docs ~50                                                        | **~1.590**    |

Os arquivos gerados (SQL e snapshot da `0002`) e a renumeração do `docs/MVP.md` (já feita) não entram na conta.

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                                                                                                | Teste                                                                                                          | Tipo   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------ |
| E-mail normalizado: `" Ana@Example.COM "` vira `ana@example.com` (3)                                                                                                                                                                                                                                                                 | `auth.test.ts`                                                                                                 | unit   |
| E-mail inválido, com acento ou com mais de 254 caracteres é recusado                                                                                                                                                                                                                                                                 | `auth.test.ts` (`it.each`)                                                                                     | unit   |
| Senha do cadastro: 7 recusa, 8 aceita, 128 aceita, 129 recusa; espaços não são removidos                                                                                                                                                                                                                                             | `auth.test.ts`                                                                                                 | unit   |
| Login aceita senha de 1 caractere (não aplica o mínimo do cadastro); recusa 129                                                                                                                                                                                                                                                      | `auth.test.ts`                                                                                                 | unit   |
| Papel só `shipper` ou `driver` (3)                                                                                                                                                                                                                                                                                                   | `auth.test.ts`                                                                                                 | unit   |
| `apiErrorSchema`: `invalid_body` sem `fields` recusa; `unauthorized` com `fields` recusa; campo extra recusa                                                                                                                                                                                                                         | `auth.test.ts`                                                                                                 | unit   |
| Hash: formato `$argon2id$v=19$m=19456,t=2,p=1$…`, sal diferente a cada chamada, senha certa confere, errada não (12)                                                                                                                                                                                                                 | `password.spec.ts`                                                                                             | unit   |
| Hash: lê os parâmetros do próprio hash (um hash com `m=12288,t=3,p=1`, outra linha da OWASP, ainda confere)                                                                                                                                                                                                                          | `password.spec.ts`                                                                                             | unit   |
| Hash malformado (`"hash"`, partes faltando), `$argon2i$`, `v=16`, `scrypt$…` e `m=4194304` → `false`, sem exceção e sem calcular                                                                                                                                                                                                     | `password.spec.ts`                                                                                             | unit   |
| NFKC: forma composta e decomposta de "ç" conferem com o mesmo hash                                                                                                                                                                                                                                                                   | `password.spec.ts`                                                                                             | unit   |
| `getDummyHash()`: usa os parâmetros atuais; duas chamadas devolvem o mesmo valor (memoizado)                                                                                                                                                                                                                                         | `password.spec.ts`                                                                                             | unit   |
| Termos `"draft"` + `NODE_ENV=production` → `assertDeployable` lança; `development` + `"draft"` passa; `production` + `"2027-01-01"` passa (13)                                                                                                                                                                                       | `env.spec.ts`                                                                                                  | unit   |
| Filtro: `DrizzleQueryError` fabricado com e-mail na `message` e `PostgresError` com `detail` → `500 { code: "internal_error" }`; nenhum argumento do logger espião contém o e-mail; contém `name`, `code` e `constraint_name`                                                                                                        | `safe-exception.filter.spec.ts`                                                                                | unit   |
| Filtro: `Error("ana@example.com")` comum e erro com mensagem de várias linhas → o log tem só `name` e linhas `   at`, sem o e-mail                                                                                                                                                                                                   | `safe-exception.filter.spec.ts`                                                                                | unit   |
| Filtro: `HttpException` com corpo `ApiError` válido passa com status e corpo originais; `HttpException` com corpo padrão do Nest vira `400 invalid_body` (`fields: []`), `404 not_found`, `413 payload_too_large`, `405 bad_request`; `4xx` não loga                                                                                 | `safe-exception.filter.spec.ts`                                                                                | unit   |
| Filtro com erro **real**: `INSERT` direto de um e-mail repetido (`test-<uuid>@example.com`) no `rastreio_test`; o erro capturado passa por `SafeExceptionFilter.catch` (`ArgumentsHost` falso, `Logger` espião): nem e-mail, nem `detail`, nem SQL no log nem na resposta; `constraint_name = users_email_unique` no log             | `safe-exception.filter.int-spec.ts`                                                                            | db     |
| Guarda: handler sem marca e handler com duas marcas → `500 internal_error` e log com `<Controller>.<handler>`; `@Roles("shipper")` com `driver` → `403 forbidden`; header malformado → `401` sem chamar `SessionService.find`; `needsRenewal` → `renew` chamado e aguardado antes de liberar                                         | `session.guard.spec.ts` (`Reflector` real, serviço falso)                                                      | unit   |
| `sessions_token_hash_format`: token puro de 43 caracteres e hex maiúsculo são recusados                                                                                                                                                                                                                                              | `schema.int-spec.ts` (`expectViolation`)                                                                       | db     |
| `sessions_expires_after_created`, `sessions_token_hash_unique`                                                                                                                                                                                                                                                                       | `schema.int-spec.ts`                                                                                           | db     |
| `terms_acceptances_version_length` (vazio e 33 caracteres), `terms_acceptances_user_version_unique`                                                                                                                                                                                                                                  | `schema.int-spec.ts`                                                                                           | db     |
| `terms_acceptances_immutable`: `UPDATE` de `terms_version` ou `accepted_at` falha; `DELETE` continua permitido (13)                                                                                                                                                                                                                  | `schema.int-spec.ts`                                                                                           | db     |
| `users_role_immutable`: trocar o papel falha; trocar e-mail e hash continua permitido (anonimização, 0005)                                                                                                                                                                                                                           | `schema.int-spec.ts`                                                                                           | db     |
| Lista de papéis do banco = `userRoleSchema.options` do `shared`                                                                                                                                                                                                                                                                      | `schema.int-spec.ts`                                                                                           | db     |
| Os testes usam o `rastreio_test` (`current_database()` pela conexão do app)                                                                                                                                                                                                                                                          | `auth.int-spec.ts`, `app.routes.int-spec.ts` (`beforeAll`)                                                     | db     |
| Fechado por padrão: toda rota registrada no Fastify, chamada **sem token**, dá `401 unauthorized`, menos `PUBLIC_ROUTES = ["GET /health", "HEAD /health", "POST /auth/signup", "POST /auth/login"]` (que não dão `401`); a lista de públicas registradas é **igual** a `PUBLIC_ROUTES`. Tornar uma rota pública exige editar o teste | `app.routes.int-spec.ts` (hook `onRoute`)                                                                      | db     |
| Cadastro feliz: `201`, token de 43 caracteres, `emailVerified: false`, `Cache-Control: no-store`; no banco (`rowsFor`), e-mail minúsculo, hash `$argon2id$…` (nunca a senha), 1 `terms_acceptances` com a versão vigente, 1 sessão com `sha256(token)`                                                                               | `auth.int-spec.ts`                                                                                             | db     |
| Cadastro com e-mail já usado (com outra caixa) → `409 email_taken`, sem segunda linha para aquele e-mail (3)                                                                                                                                                                                                                         | `auth.int-spec.ts`                                                                                             | db     |
| Dois cadastros simultâneos com o mesmo e-mail → `[a, b].map(status).sort()` = `[201, 409]`                                                                                                                                                                                                                                           | `auth.int-spec.ts` (`Promise.all`)                                                                             | db     |
| Versão dos termos diferente → `409 terms_outdated`, nenhuma linha para aquele e-mail (13)                                                                                                                                                                                                                                            | `auth.int-spec.ts`                                                                                             | db     |
| Corpo inválido → `400 invalid_body` com `fields`; a resposta não contém a senha enviada                                                                                                                                                                                                                                              | `auth.int-spec.ts` (`expectApiError`)                                                                          | db     |
| JSON malformado → `400 invalid_body` (`fields: []`), sem eco do corpo; rota inexistente → `404 not_found`                                                                                                                                                                                                                            | `auth.int-spec.ts` (`expectApiError`)                                                                          | db     |
| Login feliz → `200`, `Cache-Control: no-store`, nova sessão; duas sessões do mesmo usuário convivem (dois aparelhos)                                                                                                                                                                                                                 | `auth.int-spec.ts`                                                                                             | db     |
| Login com e-mail inexistente e com senha errada → mesmo status e mesmo corpo (`401 invalid_credentials`)                                                                                                                                                                                                                             | `auth.int-spec.ts`                                                                                             | db     |
| Login com e-mail inexistente chama `verifyPassword(<senha>, await getDummyHash())` exatamente uma vez (o tempo não revela o e-mail)                                                                                                                                                                                                  | `auth.int-spec.ts` (`vi.mock("./password.js")` envolvendo a função real)                                       | db     |
| `/auth/me` sem header, com header malformado, com token desconhecido → `401 unauthorized`                                                                                                                                                                                                                                            | `auth.int-spec.ts`                                                                                             | db     |
| Sessão vencida: `ageSession({ createdDaysAgo: 31, expiresInDays: -1 })` → `401`                                                                                                                                                                                                                                                      | `auth.int-spec.ts`                                                                                             | db     |
| Prazo absoluto: `ageSession({ createdDaysAgo: 181, expiresInDays: 10 })` → `401`                                                                                                                                                                                                                                                     | `auth.int-spec.ts`                                                                                             | db     |
| Renovação: (i) `expiresInDays: 28` → `/auth/me` → `expires_at` entre `now() + 30 dias - 5 s` e `now() + 30 dias`, ambos lidos do banco; (ii) `expiresInDays: 29.5` → `expires_at` depois **igual** ao de antes; (iii) depois da renovação, o mesmo token continua dando `200`                                                        | `auth.int-spec.ts`                                                                                             | db     |
| Renovação no teto: `ageSession({ createdDaysAgo: 175, expiresInDays: 5 })` → `/auth/me` → `expires_at = created_at + 180 dias` exato; um segundo `/auth/me` não muda o valor                                                                                                                                                         | `auth.int-spec.ts`                                                                                             | db     |
| Logout → `204`; o mesmo token dá `401` em seguida; a outra sessão do usuário continua valendo                                                                                                                                                                                                                                        | `auth.int-spec.ts`                                                                                             | db     |
| Fluxo pelo `curl` com `pnpm dev:api`: cadastro, `/auth/me`, logout, `/auth/me` de novo dá `401`; log sem e-mail ao forçar erro do banco                                                                                                                                                                                              | seção "Testes manuais" deste plano (confirmação; a prova automatizada é o `safe-exception.filter.int-spec.ts`) | manual |

Dados dos testes: só sintéticos (`test-<uuid>@example.com`), porque os logs da CI são públicos
(STACK.md). Cada teste HTTP usa um e-mail único (`uniqueEmail()`) e toda verificação no banco filtra por
ele ou pelo `user_id` dele, já que as chamadas passam pela API e não dá para envolver em transação com
rollback. Testes que só precisam de "um usuário logado" usam `createUserWithSession`.

## Em aberto

Nenhum item bloqueia este plano. Os padrões abaixo foram escolhidos sob a pré-aprovação do usuário
(ver "Decisões do usuário") e podem ser revistos em qualquer portão.

1. **Custo do Argon2id:** `m = 19 MiB, t = 2, p = 1` (~23 ms no M2; ~19 MiB × 4 threads do libuv ≈
   76 MiB no pico). Rever no plano do primeiro deploy, medindo no servidor. O teto de concorrência
   (semáforo) entra no 0004.
2. **Sessão:** 30 dias desde o último uso, no máximo 180 dias desde o login (decidido na consolidação das
   revisões).
3. **Senha:** 8 a 128 caracteres, sem regra de composição, sem checar listas de senhas vazadas no MVP.
4. **Versão dos termos:** `CURRENT_TERMS_VERSION = "draft"` até o 0015 publicar o texto; a API não sobe
   em produção com `"draft"`. **No 0015:** versionar o texto publicado de forma imutável (arquivo com a
   versão no nome e `sha256` do conteúdo no `shared`) e seguir a regra "texto mudou ⇒ versão nova".
   **[A CONFIRMAR] texto jurídico dos termos e da política** (13 e riscos 1, 3 e 5 da seção 14): fica
   com o 0015 e com a consulta jurídica já prevista no MVP.
5. **Aceite sem IP nem aparelho:** só usuário, versão e data (minimização). Se a consulta jurídica pedir
   mais prova, acrescenta-se coluna no 0015.
6. **[A CONFIRMAR] prazo de guarda de `terms_acceptances` depois da exclusão da conta** (LGPD, base legal
   de exercício regular de direitos): padrão proposto, enquanto a consulta jurídica do 0015 não responde,
   é guardar por 5 anos.
7. **"Este e-mail já tem conta"** no cadastro (revela que o e-mail existe), mitigado pelo limite por IP
   do 0004. Alternativa mais fechada: sempre responder "verifique seu e-mail", que exige o envio de
   e-mail no cadastro e piora a usabilidade.
8. **Sem deploy público antes do 0004** (limite de tentativas, regra 11): agora uma lista verificável em
   `docs/MVP.md`, "Pré-requisitos do primeiro deploy".
9. **Token no web** (0006): padrão `localStorage`, com o risco de XSS registrado lá. Alternativa: cookie
   `httpOnly`, que exige proteção contra CSRF.
10. **E-mail só ASCII:** recusa e-mails internacionalizados (raros no público-alvo). Restrição consciente,
    registrada no STACK.md.
11. **Os `[A CONFIRMAR]` da regra 3** (CPF, saldo ao excluir a conta) não são decididos aqui: 0013 e
    0005.
12. **Tamanho do PR (~1.590 linhas):** acima do alvo de ~1.100 mesmo depois de mover o semáforo e o CORS
    para o 0004. Se preferir PRs menores, a próxima fatia coesa a separar é o **contrato de erros**
    (`errors.ts`, pipe, `db-errors`, filtro e seus testes, ~330 linhas) num PR anterior ao cadastro.
    Padrão: manter junto, porque o cadastro sem o filtro vaza e-mail no log.
13. **Pendência do 0004: `FST_ERR_BAD_URL` fora do `ApiError`.** Uma URL com percent-encoding inválido
    é respondida pelo próprio Fastify, antes do Nest, então o `SafeExceptionFilter` não a vê. Resposta
    observada (`GET /%E0%A4%A`): `400 {"statusCode":400,"code":"FST_ERR_BAD_URL","error":"Bad
    Request","message":"'/%E0%A4%A' is not a valid url component"}`. Quebra a promessa "toda resposta
    de erro tem `code` estável" (o corpo não é `ApiError` e ecoa a URL; sem dado pessoal hoje).
    Correção no 0004: `frameworkErrors` no `FastifyAdapter`, respondendo `400 bad_request`, dentro do
    `configureApp()` usado pelo `main.ts` e pelo `test-app.ts`, com teste no `app.routes.int-spec.ts`.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

### Lente: workaround — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidência                                                                                                                                                                                                                                                                                                                                         | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Decisão                                                                                                                                                                     |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | A decisão 1 escolhe scrypt porque "Argon2 e bcrypt pedem módulo nativo". Isso está desatualizado: o projeto exige Node ≥ 26, e o Node traz `crypto.argon2` embutido desde a 24.7, sem dependência e sem build. O Argon2id é a **primeira** recomendação da OWASP; o scrypt só entra "quando o Argon2id não está disponível". Portanto o scrypt aqui é uma limitação de ferramenta que já não existe. Os ajustes que vêm dele também somem: `maxmem` de 64 MiB e pico de ~128 MiB no threadpool.    | `package.json` (`"engines": { "node": ">=26" }`), `.nvmrc` = 26, `node -v` = v26.13.0. Executado aqui: `crypto.argon2('argon2id', { memory: 19456, passes: 2, parallelism: 1, tagLength: 32, nonce: 16 bytes })` → chave de 32 bytes em ~23 ms no M2, sem aviso de experimental. OWASP Password Storage Cheat Sheet: Argon2id m=19 MiB, t=2, p=1. | Trocar por Argon2id via `crypto.argon2` (promisificado), com m=19456 KiB, t=2, p=1, sal de 16 bytes e tag de 32 bytes. Guardar no formato PHC padrão `$argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>`, que outras ferramentas leem e que mantém os parâmetros no próprio hash, como o plano já quer. Remover `maxmem`, recalcular o pico em "Em aberto" 1 (~19 MiB × 4 ≈ 76 MiB) e ajustar os testes de `password.spec.ts`: formato, parâmetros lidos do hash e `DUMMY_HASH`. O custo é parecido com o do scrypt, e o tamanho do PR não muda. Se preferirem manter o scrypt, corrigir a justificativa no plano e no STACK.md. | aceito → Solução, decisão 1 (Argon2id via `crypto.argon2`, PHC, m=19456/t=2/p=1); `password.spec.ts`; Em aberto 1; STACK.md                                                 |
| 2   | média | Pela decisão 5, toda `HttpException` "passa como está". Só que o adaptador Fastify do Nest converte JSON malformado (`FST_ERR_CTP_*`), corpo grande demais e rota inexistente em `HttpException` com o corpo padrão do Nest (`{ statusCode, message, error }`), sem `code` de `API_ERROR_CODES`. A promessa "cada erro tem um `code` estável que o app traduz" fica valendo só para os erros que o próprio código lança. O teste "JSON malformado → 400" só confere o status, então não pega isso. | `node_modules/@nestjs/platform-fastify/adapters/fastify-adapter.js:1181-1197` (`mapException` → `new HttpException(error.message, error.statusCode)`); `@nestjs/core/router/routes-resolver.js:94-103` (o `setErrorHandler` manda esses erros para os filtros globais).                                                                           | No `SafeExceptionFilter`, normalizar **toda** resposta para o formato `ApiError`. Se o corpo da `HttpException` já tiver `code`, passa como está. Se não tiver, mapear pelo status: 400 → `invalid_body`, 401 → `unauthorized`, 404 → `not_found`, 413 → `payload_too_large`, e acrescentar esses códigos em `API_ERROR_CODES`. No int-spec, conferir o `code` no caso de JSON malformado e acrescentar um caso de rota inexistente.                                                                                                                                                                                       | aceito → decisão 5 (toda resposta normalizada para `ApiError` pelo status); códigos novos em `errors.ts`; testes de JSON malformado e rota inexistente com `expectApiError` |
| 3   | baixa | Restringir o e-mail a ASCII contorna a diferença entre o `toLowerCase()` do JS e o `lower()` do Postgres no check `users_email_lowercase`. Isso recusa e-mails internacionalizados (raros no público-alvo).                                                                                                                                                                                                                                                                                        | `apps/api/src/db/schema.ts:53`; plano, "Contratos" (`emailSchema`).                                                                                                                                                                                                                                                                               | Aceitável no MVP. Registrar em STACK.md que é uma restrição consciente. Se um dia for preciso aceitar e-mails internacionalizados, a saída ideal é fazer a comparação só no banco (índice único em `lower(email)` ou `citext`) e tirar a normalização duplicada.                                                                                                                                                                                                                                                                                                                                                           | aceito → `emailSchema` (Contratos), Em aberto 10 e STACK.md                                                                                                                 |
| 4   | baixa | `DUMMY_HASH` é uma string fixa no código. Quando o custo mudar, alguém precisa gerar de novo à mão; o teste pega a divergência, mas isso continua sendo trabalho manual.                                                                                                                                                                                                                                                                                                                           | Plano, "Login" passo 2; `password.spec.ts` ("`DUMMY_HASH` tem os parâmetros atuais").                                                                                                                                                                                                                                                             | Gerar o hash fictício uma vez, de forma preguiçosa, no primeiro login (hash de bytes aleatórios com os parâmetros atuais) e guardar em memória. Assim ele nunca fica fora de sincronia, e o teste vira "o hash fictício usa os parâmetros atuais".                                                                                                                                                                                                                                                                                                                                                                         | aceito → Login passo 2 (`getDummyHash()` preguiçoso e memoizado); teste em `password.spec.ts`                                                                               |
| 5   | baixa | `test-app.ts` define `process.env.DATABASE_URL` antes do import **e** também sobrescreve o `DatabaseService`. São dois mecanismos para a mesma coisa; a atribuição em `process.env` só serve para passar pelo `validateEnv` do `ConfigModule.forRoot`.                                                                                                                                                                                                                                             | `apps/api/src/app.module.ts` (`ConfigModule.forRoot({ validate: validateEnv })`); `database.service.ts` lê `DATABASE_URL` do `ConfigService`.                                                                                                                                                                                                     | Ficar com um só: definir a variável de ambiente antes do import já faz o `DatabaseService` real apontar para o `rastreio_test`, e aí a sobrescrita é dispensável. Menos código e o teste exercita o provedor de produção.                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → Infra de testes (só `test.env`; `DatabaseService` real, sem sobrescrita)                                                                                           |

As duas migrations (tabelas geradas mais o trigger custom) não são contorno a corrigir: o drizzle-kit não gera triggers, e o plano segue o padrão do 0001.

### Lente: smells — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Evidência                                                                                                                         | Recomendação                                                                                                                                                                                                                                                                                                                      | Decisão                                                                                                                    |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O `authenticate(token)` tem nome de consulta, mas escreve: renova `expires_at` dentro do guard. Com isso, todo `GET` autenticado (inclusive `/auth/me`) pode gerar um `UPDATE`, e esse efeito não aparece em quem lê o guard nem em quem chama o método. É consulta e comando misturados num nome só.                                                                                                                                                                                                                                                                                                          | Plano, "Sessão e guarda" (`authenticate`: `SELECT` … "Se faltar menos de 29 dias, `UPDATE`…").                                    | Separar em `find(tokenHash)` (puro) e `touch(sessionId, expiresAt)`, e deixar o guard chamar os dois de forma explícita. Outra saída é manter um método só com nome honesto, como `authenticateAndRenew`. O teste de renovação continua igual.                                                                                    | aceito → Sessão e guarda (`find` só lê, `renew` só escreve; a guarda chama os dois)                                        |
| 2   | média | A regra do prazo da sessão está espalhada por três lugares com formas diferentes. São as constantes `SESSION_TTL_DAYS = 30` e `SESSION_RENEW_AFTER_DAYS = 1`, o texto "faltar menos de 29 dias" e o SQL literal `interval '30 days'`. Além disso, o plano não diz se o `create` calcula `expires_at` com o relógio do Node ou com o `now()` do banco, enquanto a renovação e o filtro de vencimento usam `now()` do banco. Se os dois relógios divergirem, a sessão nasce com prazo diferente do renovado, e o check `sessions_expires_after_created` compara um valor do Node com o `default now()` do banco. | Plano, decisão 3, "Sessão e guarda" e `auth.constants.ts`; `schema.ts` (`createdAt()` = `defaultNow()`).                          | Usar um só relógio, o do banco: `create`, `touch` e o filtro calculam `now() + make_interval(days => ${SESSION_TTL_DAYS})`, e o limiar de renovação vem das constantes, com `SESSION_TTL_DAYS - SESSION_RENEW_AFTER_DAYS` passado como parâmetro. Nenhum `30` ou `29` literal deve sobrar no SQL nem no texto.                    | aceito → decisão 3 e Sessão e guarda (só `now()` do banco; `make_interval` com as constantes; nenhum literal)              |
| 3   | média | O plano diz que `terms_acceptances` "nunca é atualizada", mas o banco permite `UPDATE`. A convenção do projeto (cabeçalho do `schema.ts`) é que invariante de negócio fica no banco, e a própria migration custom deste plano já reaproveita `reject_change()`. É prova jurídica (13) num estado inválido que o banco aceita.                                                                                                                                                                                                                                                                                  | Plano, "`terms_acceptances` (13)"; `apps/api/src/db/schema.ts:19-21`; `apps/api/drizzle/0001_loads_update_guards.sql:3`.          | Na mesma `0003_users_role_immutable.sql`, que pode passar a se chamar `0003_accounts_guards`, acrescentar `BEFORE UPDATE ON terms_acceptances FOR EACH ROW EXECUTE FUNCTION reject_change()`, sem `WHEN`. No `schema.int-spec.ts`, cobrir que um `UPDATE` falha. O `DELETE` continua permitido, por enquanto, até o 0005 decidir. | aceito → Banco (`0003_accounts_guards.sql` com `terms_acceptances_immutable`); teste em `schema.int-spec.ts`               |
| 4   | baixa | O `user` da resposta (`{ id, email, role, emailVerified }`) é montado em três lugares: `signup` e `login` a partir da linha de `users`, e `/auth/me` a partir do `AuthContext`, que guarda `emailVerifiedAt`. A conversão de `emailVerifiedAt` em `emailVerified` acaba repetida.                                                                                                                                                                                                                                                                                                                              | Plano, "Endpoints" e "Sessão e guarda" (`authenticate` devolve `emailVerifiedAt`; `authUserSchema` tem `emailVerified: boolean`). | Criar uma única função `toAuthUser(row): AuthUser` no `auth`, usada pelas três rotas, e tipar o retorno com `z.infer<typeof authUserSchema>`.                                                                                                                                                                                     | aceito → `auth/auth-user.ts` (`toAuthUser`), usado pelas três rotas                                                        |
| 5   | baixa | `session.guard.ts` junta quatro coisas: o guard, `@Public()`, `@CurrentAuth()` e `AuthContext`. Por isso o `health.controller.ts` vai importar o arquivo do guard só para pegar um decorator de metadados. Além disso, o formato do token (`[A-Za-z0-9_-]{43}`) fica no guard, enquanto a geração (32 bytes em base64url) fica no `SessionService`.                                                                                                                                                                                                                                                            | Plano, "Sessão e guarda" e "Arquivos" (`session.guard.ts`, `health.controller.ts`).                                               | Separar em `auth/public.decorator.ts`, `auth/current-auth.decorator.ts` (com `AuthContext`) e `session.guard.ts`. Juntar geração e checagem de formato num `auth/session-token.ts` (`generateToken`, `isWellFormedToken`, `hashToken`), usado pelo serviço e pelo guard.                                                          | aceito → `access.decorators.ts`, `current-auth.decorator.ts`, `session-token.ts`                                           |
| 6   | baixa | Os mesmos limites aparecem como literais em vários lugares. O login usa `.max(128)` em vez de `PASSWORD_MAX_LENGTH`. `acceptedTermsVersion` usa `.max(32)` e repete o check `between 1 and 32` sem constante. O nome `"users_email_unique"` vira string solta no `AuthService`. A forma do erro do driver (`cause.code`, `cause.constraint_name`) é lida tanto no `db-errors.ts` quanto no filtro.                                                                                                                                                                                                             | Plano, "Contratos" e "Infra da API".                                                                                              | Usar `PASSWORD_MAX_LENGTH` no login e criar `TERMS_VERSION_MAX_LENGTH`, com um comentário no `schema.ts` apontando para ele, como já é feito com os papéis. No `db-errors.ts`, expor um único `pgErrorInfo(error): { code, constraint } \| null`, usado por `isUniqueViolation` e pelo filtro.                                    | aceito → `PASSWORD_MAX_LENGTH` no login, `TERMS_VERSION_MAX_LENGTH`, `USERS_EMAIL_UNIQUE`, `pgErrorInfo` em `db-errors.ts` |
| 7   | baixa | `ApiError = { code; fields?: string[] }` permite estados que não fazem sentido, como `fields` em `unauthorized` ou `invalid_body` sem `fields`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Plano, "Contratos" (`API_ERROR_CODES`, `ApiError`).                                                                               | Usar uma união discriminada: `{ code: "invalid_body"; fields: string[] } \| { code: Exclude<ApiErrorCode, "invalid_body"> }`, para que o app só leia `fields` depois de checar o `code`.                                                                                                                                          | aceito → `errors.ts` (união discriminada + `apiErrorSchema` estrito)                                                       |

### Lente: security-privacy — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Evidência                                                                                                                                                                     | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decisão                                                                                                                                                                                                                                                                                         |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | A sessão desliza sem prazo absoluto, e não existe "sair de todos os aparelhos" nem lista de sessões. Um token vazado (aparelho perdido, `localStorage` lido por XSS no web, ver item 8 de "Em aberto") que seja usado uma vez a cada 30 dias **nunca vence**. A única forma de derrubá-lo é a troca de senha do 0004, e a pessoa não tem como saber que precisa fazer isso.                                                                                                                                                                                                                                   | Plano, decisão 3, "Fora de escopo" ("sair de todos os aparelhos… fora do MVP") e "Em aberto" 2.                                                                               | Adotar já o limite absoluto, que não exige coluna nova: no `authenticate`, acrescentar `AND sessions.created_at > now() - make_interval(days => SESSION_MAX_AGE_DAYS)` (180) e não renovar além de `created_at + 180 dias`. Teste: sessão com `created_at` recuado 181 dias → `401`. Registrar no 0004 que a troca de senha **e** a verificação de e-mail são o caminho de "sair de todos".                                                                                                                                                                                                           | aceito → decisão 3 (`SESSION_MAX_AGE_DAYS = 180` no `find` e no teto do `renew`); testes de prazo absoluto e de renovação no teto; 0004 registrado como "sair de todos os aparelhos" (Divisão)                                                                                                  |
| 2   | média | "Checar o papel é de quem usa": a sessão é fechada por padrão, mas a **autorização por papel é aberta por padrão**. Num plano futuro, uma rota que esqueça de checar o papel deixa um `driver` chamar uma rota de `shipper` (criar carga, ver mapa) e vice-versa. É o mesmo risco que a decisão 4 evita para a sessão.                                                                                                                                                                                                                                                                                        | Plano, "Fora de escopo" (papéis) e decisão 4; regra 2.6 (só o embarcador da carga vê a localização).                                                                          | Como a guarda nasce aqui, tornar o papel também obrigatório e explícito. Criar `@Roles("shipper" \| "driver")` e `@AnyRole()`. A guarda responde `403` (novo código `forbidden`) quando o papel não confere e **recusa a rota sem nenhum dos três decorators** (`@Public`, `@Roles`, `@AnyRole`), com `500` e log do nome do handler. Um teste que percorre o `DiscoveryService` e falha se alguma rota não tiver metadado. `/auth/me` e `/auth/logout` ficam com `@AnyRole()`. Acesso por carga (dono da carga) continua no plano de cada rota.                                                      | aceito → decisão 4 (`@Public`/`@AnyRole`/`@Roles`, `403 forbidden`, rota sem marca ou com duas → `500`); `session.guard.spec.ts`; teste de rotas usa o `onRoute` do Fastify em vez do `DiscoveryService` (cobre o mesmo, ver testability 3)                                                     |
| 3   | média | O `SafeExceptionFilter` só define a regra para erro **do banco** ("nunca `message` nem `stack` de erro do banco"). Para os outros erros, não diz o que vai para o log. Mensagens de erro que não vêm do banco também carregam entrada: `SyntaxError` do `JSON.parse`, `ZodError` lançado fora do pipe (o `message` do Zod 4 é o JSON das issues), `TypeError` com valor interpolado. Detalhe relevante: o `PostgresError` do postgres.js tem `detail` (`Key (email)=(ana@…) already exists`), e `query`/`parameters` não enumeráveis. Um `console.log(error)` ou `logger.error(error)` futuro vaza tudo isso. | Plano, decisão 5; `node_modules/.pnpm/postgres@4.1.1/node_modules/postgres/src/errors.js:88-89` (`query` e `parameters` presentes, `enumerable: !!debug`).                    | Regra única por lista branca, para qualquer erro: o log recebe `name`, `code`, `constraint_name` (se houver) e a `stack` **sem a primeira linha** (a linha da mensagem). Nunca `message`, `detail`, `cause` inteiro nem o objeto do erro. Escrever isso no STACK.md. No `safe-exception.filter.spec.ts`, acrescentar um `Error("ana@example.com")` comum e um `PostgresError` com `detail` e conferir que o e-mail não aparece em nenhum argumento do logger espião.                                                                                                                                  | aceito → decisão 5 (lista branca; frames da `stack` filtrados por `   at`, porque a mensagem pode ter várias linhas); STACK.md; casos novos no `safe-exception.filter.spec.ts`                                                                                                                  |
| 4   | média | O aceite grava uma versão (`"2026-12-04"`) que ainda **não tem texto** (0015), e nada amarra a versão ao conteúdo. Como prova (13), "aceitou a versão X" vale pouco se o texto da versão X puder ser editado depois sem trocar o rótulo. Além disso, o MVP prevê produção a partir do 0007 ("antes do 0007 ir para produção"), antes do 0015. Contas reais podem nascer aceitando um texto que não existe.                                                                                                                                                                                                    | Plano, "Contratos" (`CURRENT_TERMS_VERSION`) e "Em aberto" 4; `docs/MVP.md:76` e `:92`; regra 13 ("antes do pagamento e do cadastro").                                        | (a) Usar como versão um rótulo que a API recuse em produção enquanto o texto não existir: por exemplo, `CURRENT_TERMS_VERSION = "draft"` e, no `validateEnv`/boot, falhar com `NODE_ENV=production` e versão `draft`. Assim o 0015 vira pré-requisito técnico do deploy, não só combinado. (b) No 0015, versionar o texto publicado de forma imutável (arquivo com a versão no nome e `sha256` do conteúdo em `shared`) e registrar a regra "texto mudou ⇒ versão nova". Acrescentar essa nota em "Em aberto" 4.                                                                                      | aceito → decisão 6 (`"draft"` + `assertDeployable`), `env.spec.ts`; parte (b) em Em aberto 4 para o 0015                                                                                                                                                                                        |
| 5   | média | "Nenhum deploy público antes do 0004" é só texto, e o limite do 0004 (por e-mail e por IP) não cobre o custo do hash. Cada scrypt ocupa 32 MiB e uma thread do threadpool do libuv (4 por padrão), e o cadastro e o login são públicos e não autenticados. Com muitos IPs, ou mesmo com poucos pedidos simultâneos, o pico de memória cresce sem teto e o threadpool fica preso. O DNS (`getaddrinfo`) e o resto de `crypto`/`fs` dividem esse threadpool, então o `/health` e as rotas autenticadas também ficam lentos.                                                                                     | Plano, "Fora de escopo" (deploy), decisão 1, "Em aberto" 1 e 7; o `crypto.scrypt` assíncrono roda no threadpool do libuv.                                                     | (a) Pôr um teto de concorrência no `password.ts`: semáforo de N hashes simultâneos (N = 2, por exemplo). Pedidos além de uma fila curta recebem `503` com código próprio. São cerca de 15 linhas e fecham o problema de memória independentemente do 0004. (b) Transformar a frase em checklist verificável: criar em `docs/MVP.md` uma seção "Pré-requisitos do primeiro deploy" com 0004 (limite), HTTPS/HSTS (regra 12, "criptografados em trânsito"), `CORS_ORIGINS` só com `https://`, `trustProxy`, termos publicados (achado 4) e `NODE_ENV=production`. O plano do deploy confere essa lista. | (a) aceito e **movido para o 0004** → Fora de escopo e Divisão (sem deploy público antes do 0004, e o PR passou de ~1.100 linhas; o pico de memória já é limitado pelas 4 threads do libuv, ~76 MiB com Argon2id); (b) aceito → Documentação, `docs/MVP.md` "Pré-requisitos do primeiro deploy" |
| 6   | média | O contrato de exclusão só cobre "toda tabela com **FK** para `users`". Dado pessoal guardado **sem FK** fica fora dele. O caso mais próximo é o `auth_throttles` do 0004, chaveado por e-mail e por IP, que continua guardando o e-mail original depois da exclusão. O mesmo vale para futuros registros de auditoria e de banimento (por aparelho).                                                                                                                                                                                                                                                          | Plano, "Divisão" ("Contrato de exclusão de conta"); tabela do 0004 (`auth_throttles`: "login por e-mail e por IP"); regra 3 ("dados pessoais são apagados ou anonimizados").  | Reescrever o critério do contrato: "toda tabela **ou coluna com dado pessoal** (FK para `users`, e-mail, IP, aparelho, CPF) declara o que acontece na exclusão e por quanto tempo fica". Acrescentar já a linha `auth_throttles` (0004): guardar a chave como `sha256(e-mail)`/`sha256(IP)` e apagar por expiração curta, o que dispensa tratar a exclusão.                                                                                                                                                                                                                                           | aceito → Divisão, critério do contrato reescrito (tabela **ou coluna** com dado pessoal) e linhas `auth_throttles` (`sha256`, expiração curta) e `email_tokens`                                                                                                                                 |
| 7   | baixa | O plano diz que `terms_acceptances` fica "sem dado pessoal (só `user_id`…)". Para a LGPD, `user_id` é dado pseudonimizado, e a linha de `users` continua existindo (anonimizada) com FKs de cargas, financeiro etc. O que justifica guardar é a base legal (cumprimento de obrigação / exercício regular de direitos, art. 7º, II e VI, e art. 16), não a ausência de dado pessoal. Faltam também o prazo de guarda e a regra para os `DELETE` permitidos.                                                                                                                                                    | Plano, "Contrato de exclusão" (linha `terms_acceptances`); regra 13 ("como exportar e excluir os dados").                                                                     | Trocar a justificativa por "mantidas como prova do aceite (base legal: exercício regular de direitos), por `[A CONFIRMAR]` anos" e levar o prazo para a consulta jurídica do 0015.                                                                                                                                                                                                                                                                                                                                                                                                                    | aceito → linha `terms_acceptances` do contrato (base legal, art. 7º VI e art. 16); prazo em Em aberto 6                                                                                                                                                                                         |
| 8   | baixa | As respostas de `signup` e `login` trazem o token no corpo e não definem cache. Um proxy ou cache intermediário (e o cache HTTP do navegador no Expo web) pode guardar a resposta.                                                                                                                                                                                                                                                                                                                                                                                                                            | Plano, "Endpoints" (`201 { token, user }`, `200 { token, user }`). OWASP Session Management Cheat Sheet (`Cache-Control: no-store` em respostas com identificador de sessão). | Pôr `Cache-Control: no-store` nas quatro rotas de `auth` (`@Header()` no controller) e conferir isso no int-spec do cadastro feliz.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | aceito → Endpoints (`@Header("Cache-Control", "no-store")` nas quatro rotas); conferido no cadastro e no login felizes                                                                                                                                                                          |
| 9   | baixa | `CORS_ORIGINS` valida cada item com `z.url()`, que aceita barra final, caminho e `http://` em produção. O `@fastify/cors` compara a string exata com o header `Origin`, que nunca tem barra. `http://localhost:8081/` falha em silêncio, e uma origem `http://` em produção passa.                                                                                                                                                                                                                                                                                                                            | Plano, "Infra da API" (`config/env.ts`); `@fastify/cors@11.4.3` (dependência do `@nestjs/platform-fastify@12.6.0`).                                                           | Normalizar com `new URL(item).origin` e recusar item cujo `origin !== item` sem a barra. Com `NODE_ENV=production`, exigir `https:`. Teste unit do `envSchema`.                                                                                                                                                                                                                                                                                                                                                                                                                                       | aceito e **movido para o 0004** junto com o CORS → Divisão (linha 0004)                                                                                                                                                                                                                         |
| 10  | baixa | O token viaja no header `Authorization`. Hoje nada loga headers (o `FastifyAdapter` sobe sem logger), mas o primeiro plano que ligar log de requisição (`pino`/`logger: true`) passa a gravar o token e, nas rotas públicas, o corpo com a senha.                                                                                                                                                                                                                                                                                                                                                             | `apps/api/src/main.ts:8` (`new FastifyAdapter()` sem `logger`); plano, decisão 2.                                                                                             | Na seção "Autenticação" do STACK.md, registrar: "log de requisição só com `redact: ['req.headers.authorization', 'req.body']`; nunca logar corpo de `/auth/*`".                                                                                                                                                                                                                                                                                                                                                                                                                                       | aceito → Documentação (STACK.md, regra de `redact` para log de requisição)                                                                                                                                                                                                                      |

Conferido sem achado: parâmetros do scrypt (`N=2^15, r=8, p=3` é a linha de 32 MiB da OWASP), token de 256 bits guardado como `sha256`, check de formato contra token puro, `timingSafeEqual`, `DUMMY_HASH` no login (e o cadastro roda o hash antes do `INSERT`, então o `409` não tem tempo diferente), `fields` só com o caminho, sessão e aceite na mesma transação, sem `credentials` no CORS.

### Lente: testability — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidência                                                                                                                                                                                                                                     | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decisão                                                                                                                                                 |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O teste "Sessão vencida (`expires_at` recuado no banco) → `401`" esbarra no próprio check `sessions_expires_after_created`. A sessão acabou de ser criada (`created_at = now()`), então recuar só o `expires_at` para o passado viola o check e o `UPDATE` do teste falha antes de chegar à API. O mesmo vale para qualquer teste futuro de prazo absoluto (achado 1 de security-privacy).                                                                                                                                                                                                                                                                                                                                        | Plano, "Banco" (`expires_at > created_at`) e "Plano de testes" (sessão vencida).                                                                                                                                                              | Criar no int-spec um helper `ageSession(tokenHash, { createdDaysAgo, expiresInDays })` que faz um único `UPDATE` de `created_at` e `expires_at` com o relógio do banco (`now() - make_interval(...)`). O caso vencido usa `createdDaysAgo: 31, expiresInDays: -1`. Registrar no plano que o controle de tempo é **só pelo banco**: nada de `vi.useFakeTimers` (não afeta o `now()` do Postgres e, se o `create` usar o relógio do Node, mistura os dois; ver smells 2).                                                                                                             | aceito → `ageSession` em `auth-fixtures.ts`; tempo só pelo banco, sem `vi.useFakeTimers` (Infra de testes)                                              |
| 2   | média | A renovação não está especificada a ponto de dar um teste determinístico. (a) Não diz se o `UPDATE` de renovação é aguardado antes da resposta. Se for "dispara e esquece" para economizar latência, o teste que lê `expires_at` logo após o `/auth/me` fica intermitente. (b) "Volta a 30" não tem tolerância definida. (c) "Não é escrita" só se prova comparando o valor exato antes e depois.                                                                                                                                                                                                                                                                                                                                 | Plano, decisão 3 e "Sessão e guarda" (`authenticate`); "Plano de testes" (renovação).                                                                                                                                                         | Fixar no plano que o `UPDATE` é aguardado no guard. No teste: (i) `ageSession(..., expiresInDays: 28)` → `GET /auth/me` → `expires_at` entre `now() + 30 dias - 5 s` e `now() + 30 dias`, ambos lidos do banco; (ii) `expiresInDays: 29.5` → o `expires_at` lido depois é **igual** (`toEqual`) ao lido antes; (iii) depois da renovação, o mesmo token continua dando `200`.                                                                                                                                                                                                       | aceito → decisão 3 e guarda passo 5 (`renew` aguardado); linha de renovação do Plano de testes com janela de 5 s, igualdade exata e token ainda válido  |
| 3   | média | O teste "Fechado por padrão" confere só duas rotas (`/health` aberta, `/auth/me` fechada). Isso não prova a promessa "toda rota nova exige sessão": `/auth/me` daria `401` mesmo com um guard local, e uma rota que um plano futuro marcar `@Public()` por engano passa sem ninguém perceber. Por ser a base dos próximos planos, essa é a regra que mais precisa de um teste que continue valendo sozinho.                                                                                                                                                                                                                                                                                                                       | Plano, "Objetivo" (último item), decisão 4 e "Plano de testes".                                                                                                                                                                               | No int-spec, listar todas as rotas registradas no Fastify (hook `onRoute` registrado no `test-app.ts` antes do `init`, ou `app.getHttpAdapter().getInstance().printRoutes()`). Chamar cada uma **sem token** e exigir `401 unauthorized`, menos as de uma lista explícita `PUBLIC_ROUTES = ["GET /health", "HEAD /health", "POST /auth/signup", "POST /auth/login"]`, ignorando o `OPTIONS` do CORS. Assim, tornar uma rota pública passa a exigir editar o teste, o que fica visível no PR. Se o achado 2 de security-privacy for aceito, o mesmo teste cobre o metadado de papel. | aceito → `app.routes.int-spec.ts` (hook `onRoute`, `PUBLIC_ROUTES` explícita, igualdade da lista de públicas)                                           |
| 4   | média | O `test-app.ts` diz "define `process.env.DATABASE_URL` antes de importar o `AppModule`". Com `import` estático isso não funciona: o ESM avalia o `app.module.js` antes do corpo do `test-app.ts`, e o `ConfigModule.forRoot` lê o `process.env` e o `.env` **na hora do import**, porque o `loadEnv` roda de forma síncrona até o primeiro `await`. Localmente, quem tiver `apps/api/.env` (copiado do `.env.example`) sobe a API com o banco de dev e com o `CORS_ORIGINS` do arquivo. Na CI, sem `.env`, o boot falha. O teste de CORS também passa a depender do arquivo local. Combinado com o achado 5 de workaround (tirar a sobrescrita do `DatabaseService`), a única barreira passa a ser o `select current_database()`. | `node_modules/@nestjs/config/dist/config.module.js:46-125` (`forRoot` → `loadEnv` lê `process.env` e `.env` de `process.cwd()`); `apps/api/src/app.module.ts` (`ConfigModule.forRoot` no decorator); `apps/api/vitest.integration.config.ts`. | Definir o ambiente dos testes no `vitest.integration.config.ts`, com `test.env: { NODE_ENV: "test", DATABASE_URL: resolveTestDatabaseUrl(), CORS_ORIGINS: "http://localhost:8081" }`, onde o import é feito na config. Assim ele vale antes de qualquer módulo e não depende do `.env`. Outra opção é `envFilePath`/`ignoreEnvFile` quando `NODE_ENV === "test"`. O `select current_database()` do `beforeAll` deve usar a conexão **do app** (`app.get(DatabaseService)`), não um cliente próprio, para provar o que a API usa.                                                    | aceito → `vitest.integration.config.ts` com `test.env`; `ignoreEnvFile` em teste no `AppModule`; `current_database()` pela conexão do app               |
| 5   | média | O teste de CORS não exercita o código de produção. O `enableCors` fica no `main.ts`, que o `test-app.ts` não importa (ele sobe o `AppModule` direto). O teste passa a validar uma cópia da configuração ou falha porque o CORS não foi ligado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Plano, "Infra da API" (`main.ts`: `app.enableCors(...)`) e "Arquivos" (`test-app.ts`); `apps/api/src/main.ts`.                                                                                                                                | Extrair `configureApp(app: NestFastifyApplication, config: ConfigService<Env, true>)` (CORS hoje e o que mais vier para o `main.ts`, como limite de corpo) num arquivo próprio, chamado pelo `main.ts` e pelo `test-app.ts`. Acrescentar o caso "com `CORS_ORIGINS` vazio, nenhum header `access-control-*`" num teste unit do `configureApp` ou do `envSchema`.                                                                                                                                                                                                                    | aceito e **movido para o 0004** junto com o CORS → `configureApp()` na linha 0004 da Divisão (sem CORS no 0003, o `main.ts` não muda)                   |
| 6   | média | O critério de sucesso diz que "um erro do banco durante o cadastro gera no log só o nome do erro e da constraint". Só que o único teste automatizado disso é o `safe-exception.filter.spec.ts`, que usa um erro **fabricado**. Se a forma real do `DrizzleQueryError` (mensagem com SQL e parâmetros, `cause` = `PostgresError` com `detail`) for diferente da que o teste imagina, o teste passa e o log vaza. A prova com erro real fica só no `curl` manual.                                                                                                                                                                                                                                                                   | Plano, "Como saberemos que deu certo", decisão 5 e "Plano de testes" (filtro: unit; log: manual).                                                                                                                                             | Acrescentar um caso **db** no `auth.int-spec.ts` (ou num `safe-exception.filter.int-spec.ts`): provocar um erro real no `rastreio_test` (por exemplo, `INSERT` de um e-mail repetido `ana-<uuid>@example.com` direto pelo Drizzle), capturar o erro e passá-lo ao `SafeExceptionFilter.catch` com um `ArgumentsHost` falso e o `Logger` espião. Conferir que nem o e-mail, nem `detail`, nem o SQL aparecem em nenhum argumento do log nem na resposta, e que `constraint_name` = `users_email_unique` aparece. Com isso, o teste manual vira confirmação, não a única prova.       | aceito → `safe-exception.filter.int-spec.ts` (erro real do Postgres); critério de sucesso do Objetivo atualizado                                        |
| 7   | média | "Tempo igual para e-mail inexistente" ficou como revisão manual, mas o comportamento que importa (rodar `verifyPassword` contra o `DUMMY_HASH`) é testável de forma determinística, sem medir tempo. Revisão de código não impede que uma refatoração futura (um `if (!user) return 401` antecipado) remova a proteção.                                                                                                                                                                                                                                                                                                                                                                                                           | Plano, "Login" passo 2 e "Plano de testes" (linha "manual").                                                                                                                                                                                  | No `auth.int-spec.ts`, usar `vi.mock("./password.js", async (orig) => ({ ...(await orig()), verifyPassword: vi.fn((await orig()).verifyPassword) }))` e conferir que o login com e-mail inexistente chama `verifyPassword(<senha>, DUMMY_HASH)` exatamente uma vez. Se o hash virar provider injetável, usar um espião no provider. A linha do plano de testes passa de "manual" para "db".                                                                                                                                                                                         | aceito → Plano de testes (`vi.mock("./password.js")` conferindo `verifyPassword(<senha>, await getDummyHash())`); linha passou de manual para db        |
| 8   | média | Os testes HTTP gravam de verdade (sem rollback), e o Vitest roda os arquivos `*.int-spec.ts` em paralelo por padrão. Asserções como "nenhuma linha criada" (`terms_outdated`), "sem segunda linha" (`email_taken`) e "1 sessão" ficam frágeis se contarem a tabela inteira: o resultado passa a depender da ordem dos testes e de outros arquivos. O plano diz que cada teste usa um e-mail único, mas não diz que **toda** asserção no banco é filtrada por ele.                                                                                                                                                                                                                                                                 | Plano, "Plano de testes" (parágrafo final); `apps/api/vitest.integration.config.ts` (sem `fileParallelism`); `schema.int-spec.ts` usa rollback, o `auth.int-spec.ts` não.                                                                     | Registrar a regra no plano: toda consulta de verificação filtra por `email` ou `user_id` do próprio teste, nunca `count(*)` global. Criar helpers `uniqueEmail()` (`test-${randomUUID()}@example.com`) e `rowsFor(email)` que devolvem usuário, aceites e sessões de uma vez. No caso de cadastro simultâneo, comparar `[a.statusCode, b.statusCode].sort()` com `[201, 409]`, porque a ordem não é determinística.                                                                                                                                                                 | aceito → Infra de testes (`uniqueEmail`, `rowsFor`, regra de filtrar por e-mail/`user_id`); cadastro simultâneo com status ordenados                    |
| 9   | baixa | Custo do hash nos testes. Medido aqui: ~170 ms por scrypt (`N=2^15, r=8, p=3`) no M2. O `auth.int-spec` faz ~17 hashes (cada cadastro e cada login) e o `password.spec` ~10, ou seja, ~3 s e ~1,7 s, que dobram num runner da CI. Hoje é aceitável, mas cresce em todo plano futuro que precise de "um usuário logado" para testar outra rota.                                                                                                                                                                                                                                                                                                                                                                                    | `node -e` com `scryptSync` e os parâmetros do plano (168 ms/hash).                                                                                                                                                                            | Criar no `test-app.ts` um `createUserWithSession({ role })` que insere o usuário com um hash pré-calculado uma vez por arquivo e cria a sessão pelo `SessionService` real, sem passar pelo `/auth/signup`. O cadastro e o login HTTP continuam com custo real só nos testes deles. Não baixar os parâmetros no ambiente de teste: o `password.spec` precisa provar os de produção.                                                                                                                                                                                                  | aceito → `createUserWithSession` em `auth-fixtures.ts` (com Argon2id o custo caiu para ~23 ms/hash, mas o helper continua útil para os próximos planos) |
| 10  | baixa | O plano não diz o ciclo de vida do app nos testes: uma instância por arquivo (`beforeAll`/`afterAll` com `app.close()`) ou uma por teste. Subir o Nest por teste multiplica o tempo e abre um pool de 10 conexões a cada vez. Sem o `app.close()`, o pool do postgres.js fica aberto e o Vitest não encerra o worker.                                                                                                                                                                                                                                                                                                                                                                                                             | Plano, "`test-app.ts`"; `database.service.ts` (`max: 10`, fecha em `onApplicationShutdown`).                                                                                                                                                  | Fixar no plano: `createTestApp()` uma vez por arquivo no `beforeAll` e `await app.close()` no `afterAll`, que dispara o `onApplicationShutdown` e fecha o pool.                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → Infra de testes (um app por arquivo, `app.close()` no `afterAll`)                                                                              |
| 11  | baixa | Não há verificação central da forma dos erros. Cada caso confere `status` e `code` do seu jeito, e nada garante que **todo** erro das rotas siga o `ApiError` do `shared` (o que inclui `fields` só em `invalid_body`, ver smells 7).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Plano, "Contratos" (`ApiError`) e "Endpoints".                                                                                                                                                                                                | Criar no int-spec um `expectApiError(res, status, code)` que valida o corpo com um `apiErrorSchema` exportado do `shared` (`z.strictObject`) e usá-lo em todo caso de erro, inclusive JSON malformado e rota inexistente (achado 2 de workaround). Fica um só ponto que prova o contrato que o app vai consumir.                                                                                                                                                                                                                                                                    | aceito → `expectApiError` + `apiErrorSchema` estrito; usado em todo caso de erro                                                                        |

Conferido sem achado: o caso de cadastro simultâneo de fato concorre (os dois hashes rodam em paralelo no threadpool e os dois `INSERT` disputam o índice único). O `terms_outdated` é checado antes do hash, então sai barato. A CI tem folga (`timeout-minutes: 10`, e o `test:db` deve somar menos de 15 s).

## Decisões do usuário

- 2026-12-04: o usuário pré-aprovou todos os portões do MVP ("dou ok para tudo que voce propor"). Os
  padrões de "Em aberto" valem como decididos, sem parar nos portões para perguntas de escolha.
- 2026-12-04 (orientação da sessão principal, sob a pré-aprovação): preferir recursos nativos a
  dependências (`crypto.scrypt`, token opaco com hash no banco), e-mail atrás de uma interface com
  implementação de dev/teste, limite de login sem Redis, dividir se passar de um PR revisável.
  Resultado: bloco 1 dividido em 0003–0006 e `docs/MVP.md` renumerado (Pix passa a 0007, lojas a 0015).
- 2026-12-04 (consolidação das quatro revisões, sob a pré-aprovação; portão B dado pela pré-aprovação,
  status `aprovado`). Aceitos todos os achados altos e médios e os baixos de custo pequeno. O que mudou:
  - **Hash:** scrypt trocado por **Argon2id nativo** (`crypto.argon2`, parâmetros OWASP, formato PHC) em
    todo o plano e no STACK.md; `DUMMY_HASH` fixo virou `getDummyHash()` preguiçoso.
  - **Sessão:** teto absoluto de **180 dias**; prazos só com o relógio do banco e constantes;
    `authenticate` separado em `find` (lê) e `renew` (escreve, aguardado pela guarda); sem reescrita
    diária de sessão que já está no teto.
  - **Acesso:** `@Public`/`@AnyRole`/`@Roles` obrigatórios em toda rota (sem marca → `500`), `403
    forbidden`, teste que percorre todas as rotas do Fastify.
  - **Erros e log:** toda resposta vira `ApiError` (mapeamento por status, códigos novos); log por lista
    branca (frames da `stack`, nunca `message`/`detail`); teste com erro real do Postgres.
  - **Termos:** `CURRENT_TERMS_VERSION = "draft"` e a API não sobe em produção com ele; `UPDATE` em
    `terms_acceptances` recusado por trigger (migration custom renomeada para `0003_accounts_guards`);
    justificativa LGPD (base legal) e prazo `[A CONFIRMAR]` (Em aberto 6).
  - **Contrato de exclusão:** critério passa a ser "toda tabela ou coluna com dado pessoal"; chaves do
    `auth_throttles` (0004) como `sha256`.
  - **Docs:** seção "Pré-requisitos do primeiro deploy" no `docs/MVP.md`; regras de log (erros e
    requisições) e e-mail só ASCII no STACK.md.
  - **Testes:** `test.env` na config de integração, `ignoreEnvFile` em teste, `ageSession`,
    `createUserWithSession`, `uniqueEmail`/`rowsFor`, `expectApiError`, um app por arquivo,
    `vi.mock` do `verifyPassword`, `session.guard.spec.ts`, `env.spec.ts`.
  - **Movidos para o 0004** para conter o PR: teto de concorrência do hash (semáforo, `503`) e CORS
    (com a normalização de `CORS_ORIGINS` e o `configureApp()`). Mesmo assim o 0003 ficou em ~1.590
    linhas (era ~1.050); a próxima fatia a separar, se o usuário quiser, está em Em aberto 12.
- 2026-12-04 (Portão B, sessão principal, sob a pré-aprovação): respostas às perguntas da consolidação.
  1. **Tamanho:** manter um PR só (~1.590 linhas), como o usuário preferiu no 0001, mas em **dois
     commits**: primeiro o contrato de erros (`errors.ts`, pipe, `db-errors`, filtro e testes), depois
     cadastro, login e sessões. O revisor pode ler commit a commit.
  2. **Guarda de `terms_acceptances` após a exclusão:** 5 anos, `[A CONFIRMAR]` na consulta jurídica.
  3. **0004:** reavaliar a divisão quando o plano dele for escrito.
- 2026-12-04 (Portão C (aprovação antecipada), sessão principal, sob a pré-aprovação): itens da
  auditoria escolhidos para aplicar agora.
  1. `auth.int-spec.ts`, "never renews past 180 days since login": `expiresInDays: 2`, para que o
     `renew` rode e o `least(..., created_at + MAX_AGE)` seja provado; prova por mutação temporária
     (`least(...)` → `now() + TTL`), revertida.
  2. `describeError`: pular as `message.split("\n").length` primeiras linhas da `stack` antes de manter
     as que começam com `"    at "`, com teste `"x\n    at ana@example.com"`; corrigir "3 espaços" →
     `"    at "` no STACK.md e na decisão 5.
  3. Registrar o `FST_ERR_BAD_URL` (`frameworkErrors` no `configureApp()`) como pendência do 0004, com
     a resposta observada.
  4. Preencher "Testes manuais" com o fluxo `curl` contra o `pnpm dev:api` no banco de dev (usuário
     sintético `teste+0003@example.com`), parando o servidor no fim.
     Fora desta rodada: o rebase sobre a `feat/ci` (item 4 da auditoria).

## Implementação

2026-12-04, feature-implementer. Feito em dois commits, como decidido no Portão B.

**Commit 1: contrato de erros**

- Criados: `packages/shared/src/errors.ts`, `packages/shared/src/errors.test.ts`,
  `apps/api/src/common/zod-validation.pipe.ts`, `apps/api/src/common/db-errors.ts`,
  `apps/api/src/common/safe-exception.filter.ts`, `apps/api/src/common/safe-exception.filter.spec.ts`,
  `apps/api/src/common/safe-exception.filter.int-spec.ts`.
- Alterados nas versões intermediárias: `packages/shared/src/index.ts` (só `errors`),
  `apps/api/src/app.module.ts` (só `APP_FILTER`) e `apps/api/src/health/health.controller.ts` (só o
  `503` com `code`). Conferido numa worktree temporária: lint, typecheck, `pnpm test` e `pnpm test:db`
  passam com o commit 1 sozinho.

**Commit 2: cadastro, login e sessões**

- Criados: `packages/shared/src/auth.ts`, `packages/shared/src/auth.test.ts`,
  `apps/api/drizzle/0002_accounts_sessions.sql` + `meta/0002_snapshot.json` (gerados com
  `pnpm db:generate --name accounts_sessions`), `apps/api/drizzle/0003_accounts_guards.sql` +
  `meta/0003_snapshot.json` (`pnpm db:generate --custom --name accounts_guards`),
  `apps/api/src/config/env.spec.ts`, `apps/api/src/auth/` (`auth.constants.ts`, `password.ts`,
  `password.spec.ts`, `session-token.ts`, `session.service.ts`, `access.decorators.ts`,
  `current-auth.decorator.ts`, `session.guard.ts`, `session.guard.spec.ts`, `auth-user.ts`,
  `auth.service.ts`, `auth.controller.ts`, `auth.module.ts`, `auth.int-spec.ts`),
  `apps/api/src/test/test-app.ts`, `apps/api/src/test/auth-fixtures.ts`,
  `apps/api/src/app.routes.int-spec.ts`.
- Alterados: `apps/api/drizzle/meta/_journal.json` (duas entradas novas no fim),
  `apps/api/src/db/schema.ts`, `apps/api/src/db/schema.int-spec.ts`, `apps/api/src/config/env.ts`,
  `apps/api/src/app.module.ts` (`AuthModule`, `APP_GUARD`, `ignoreEnvFile`),
  `apps/api/src/health/health.controller.ts` (`@Public()`), `packages/shared/src/index.ts` (`auth`),
  `apps/api/vitest.integration.config.ts`, `apps/api/tsconfig.build.json`, `docs/STACK.md`,
  `docs/MVP.md` (seção "Pré-requisitos do primeiro deploy"; a renumeração já estava feita) e este plano.

**Comandos e resultado**

- `pnpm format`: sem pendências.
- `pnpm check`: lint, typecheck e testes unitários passam (shared 44, api 74, mobile 1).
- `pnpm db:migrate` no banco de dev `rastreio`: `0002` e `0003` aplicadas (4 linhas em
  `drizzle.__drizzle_migrations`). `pnpm test:db`: 133 testes passam (4 arquivos).
- `pnpm --filter @rastreio/api build`: passa; `dist/` não tem `test/` nem specs.
- Scripts da CI: `ci-migrations-journal.sh` ok; `ci-migrations-applied.sh` ok;
  `ci-migrations-append-only.sh` com `BASE_SHA=$(git rev-parse feat/ci)` ok (mas compara commits, então
  só vale de verdade depois do commit); `ci-migrations-in-sync.sh` falha só pelo falso positivo
  documentado no STACK.md (arquivos não commitados em `apps/api/drizzle`); a parte real dele
  (`db:generate` sem mudança) respondeu "No schema changes".
- Prova manual de "fechado por padrão": tirar o `@AnyRole()` do `logout` faz o
  `app.routes.int-spec.ts` falhar com `500` e o log `Route without access metadata:
  AuthController.logout` (revertido em seguida).

**Desvios do plano**

1. Os testes do `apiErrorSchema` ficaram em `packages/shared/src/errors.test.ts` (o plano dizia
   `auth.test.ts`), para que o commit 1 leve os testes do próprio contrato.
2. `ZodValidationPipe` descarta o caminho vazio: um corpo que nem é objeto (ou ausente) dá
   `fields: []`, em vez de `[""]`.
3. `SafeExceptionFilter`: o `name` logado é o do construtor (o `DrizzleQueryError` não define `name` e
   apareceria como `Error`); `code` e `constraint_name` só entram no log se forem identificadores
   (`^[A-Za-z0-9_.$-]{1,128}$`), para que uma mensagem posta em `code` não vaze. Uma `HttpException`
   com status fora de 400–599 vira `500 internal_error`.
4. `getDummyHash()` esquece a promessa se o hash falhar, para não memoizar uma rejeição.
5. `verifyPassword` também recusa, sem calcular, sal com menos de 8 bytes, hash com menos de 4 bytes e
   `m` abaixo do mínimo do Argon2 (`8 × p`), além dos limites do plano.
6. `app.routes.int-spec.ts`: para rotas `HEAD` não públicas confere só o status `401` (resposta de
   `HEAD` não tem corpo para o `expectApiError`).
7. `createTestApp()` faz a conferência de `current_database()` pela conexão do app (e falha se não for
   `rastreio_test`); os dois arquivos a chamam no `beforeAll`.
8. `schema.int-spec.ts` também cobre os limites aceitos (versão de 1 e 32 caracteres, hex de 63
   caracteres recusado, papel desconhecido além dos dois válidos).

**Portão C (correções da auditoria), 2026-12-04**

- Alterados: `apps/api/src/auth/auth.int-spec.ts` ("never renews past 180 days since login" com
  `expiresInDays: 2` e conferência de que o `expires_at` mudou; commit 2),
  `apps/api/src/common/safe-exception.filter.ts` (`stackFrames()` pula as
  `message.split("\n").length` linhas do cabeçalho antes de filtrar `"    at "`; commit 1),
  `apps/api/src/common/safe-exception.filter.spec.ts` (teste `"x\n    at ana@example.com"`; commit 1),
  `docs/STACK.md` (regra de log com `"    at "` e o salto do cabeçalho; commit 2) e este plano
  (decisão 5, Divisão 0004, Em aberto 13, Decisões do usuário, Testes manuais). Os dois arquivos do
  filtro não têm versão intermediária: vão inteiros no commit 1.
- Provas por mutação (revertidas): trocar o `least(now() + TTL, created_at + MAX_AGE)` do `renew` por
  `now() + TTL` faz "never renews past 180 days since login" falhar (`expected false to be true`); trocar
  `.slice(headerLines)` por `.slice(0)` faz "drops a message line that looks like a stack frame" falhar.
- Comandos: `pnpm format` (biome ajustou a formatação do plano); `pnpm check` passa (shared 44, api 75,
  mobile 1); `pnpm db:migrate` no banco de dev sem migration nova; `pnpm test:db` passa (133 testes, 4
  arquivos). Fluxo `curl` em "Testes manuais".
- Desvios: nenhum. O rebase sobre a `feat/ci` (item 4 da auditoria) não fez parte desta rodada.

## Auditoria

2026-12-04, implementation-auditor. Leitura do diff não commitado de `feat/accounts` (base `48e80fb`),
`pnpm check` (verde: shared 44, api 74, mobile 1), `pnpm test:db` rodado **3 vezes seguidas** (133/133
nas três, ~1,2 s), sondas HTTP num teste descartável fora do repositório (scratchpad, contra o
`rastreio_test`) e consultas só de leitura no banco de dev `rastreio`.

### Completude

**Feito conforme o plano.** Todos os arquivos da tabela "Arquivos" existem e fazem o que ela diz:
contratos no `shared` (`auth.ts`, `errors.ts`, união discriminada com `z.strictObject`), Argon2id nativo
em PHC com limites e NFKC, token opaco com `sha256` no banco, `SessionService` com `find`/`renew`/
`revoke` só com o relógio do banco e constantes, guarda global fechada por padrão (sessão e papel, 0 ou
2+ marcas → `500` com `Controller.handler` no log), filtro global com mapeamento por status e log por
lista branca, `assertDeployable`, `ignoreEnvFile` em teste, `test.env` na config de integração,
`createTestApp` conferindo `current_database()` pela conexão do app, fixtures, `src/test/**` fora do
build, STACK.md (seção "Autenticação", regras de log, "Estrutura") e MVP.md ("Pré-requisitos do primeiro
deploy"). Nenhuma dependência nova.

**Migrations.** `0002` confere com o `schema.ts` (checks, FKs `no action`, índices com os nomes do
plano); `0003` tem exatamente os dois triggers do plano, reaproveitando `reject_change()` (mensagem só
com o nome do trigger, sem dado). `meta/0003_snapshot.json` é idêntico ao `0002` salvo `id`/`prevId`, e
a cadeia `prevId` está certa (`0001 → 0002 → 0003`). No banco de dev, `drizzle.__drizzle_migrations`
tem 4 linhas e os `hash` das linhas 3 e 4 são o `sha256` dos arquivos atuais (os arquivos não mudaram
depois de aplicados); `users` e `sessions` vazias. **Nenhum item desta auditoria exige mudar 0002 ou
0003.**

**Desvios** (todos registrados em "Implementação" e aceitáveis): testes do `apiErrorSchema` em
`errors.test.ts`; `fields` sem caminho vazio; `name` do construtor e `code`/`constraint` só se forem
identificadores; status fora de 400–599 → `500`; `getDummyHash` não memoiza rejeição; limites mínimos
extras no `verifyPassword`; `HEAD` não público confere só o status. Todos endurecem, nenhum afrouxa.

**Planejado e não feito / pendente:**

1. **"Testes manuais"** (fluxo por `curl` com `pnpm dev:api`, linha final do "Plano de testes"): seção
   vazia.
2. **Commits:** nada commitado ainda (o plano pede dois commits). A `feat/ci` andou um commit
   (`ecd6446`, só `docs/plans/0002-ci.md`) desde a base `48e80fb`: rebase antes do PR.
3. **Tamanho:** ~1.950 linhas em arquivos novos (sem snapshots nem este plano) + ~300 alteradas, ou seja
   ~2.100 a 2.200 contra ~1.590 estimadas (+35%). Os dois commits do Portão B continuam sendo o que
   torna o PR revisável.

**Feito sem estar no plano:** só os desvios acima. Nada fora de escopo (sem CORS, semáforo, throttle).

### Edge cases

Sondas rodadas com `app.inject` contra o `AppModule` real (arquivo descartável no scratchpad, removível;
nada no repositório foi tocado). "Trata" = comportamento correto; "seguro" = falha sem vazar nem
liberar; "quebra" = viola uma promessa do plano.

| Caso                                                                                        | Resultado                    | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Renovação no teto de 180 dias (`least(...)` do `renew`)                                     | trata, **mas não testado**   | O código está certo, porém o teste "never renews past 180 days" usa `createdDaysAgo: 175, expiresInDays: 5`, o que já põe `expires_at = created_at + 180` exato: `needs_renewal` dá **false** (consulta no banco: `cap test (175,5) needs_renewal = f`; com `expiresInDays: 2` dá `t`). O `renew` nunca roda nesse teste, e trocar `least(now()+TTL, created_at+MAX_AGE)` por `now()+TTL` passaria em todos os testes. O próprio plano especificou (175, 5).               |
| URL com percent-encoding inválido (`GET /%E0%A4%A`)                                         | **quebra** (contrato)        | `400 {"statusCode":400,"code":"FST_ERR_BAD_URL","error":"Bad Request","message":"'/%E0%A4%A' is not a valid url component"}`: o Fastify responde antes do Nest, o filtro não vê, e o corpo não é `ApiError` (ecoa a URL). Viola "**toda** resposta de erro tem `code` estável". Correção: `frameworkErrors` no `FastifyAdapter`, que precisa valer no `main.ts` e no `test-app.ts`, ou seja, o `configureApp()` do 0004. Sem dado pessoal hoje (a URL não carrega e-mail). |
| Linha de mensagem que começa com `"    at "`                                                | **quebra** (latente)         | `describeError(new TypeError("bad value\n    at ana@example.com"))` loga `    at ana@example.com`. Hoje não é explorável: a mensagem do `DrizzleQueryError` põe os parâmetros numa linha só, e-mail não tem espaço nem quebra, a senha nunca vai ao SQL. Passa a ser com o primeiro campo de texto livre (endereço, observação da carga). Correção barata: descartar as `error.message.split("\n").length` primeiras linhas da `stack` antes de filtrar os frames.         |
| JSON malformado, `text/plain`, corpo `null`, `[]`, ausente, `__proto__`                     | trata                        | Todos `400 {"code":"invalid_body","fields":[]}`, sem eco.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Corpo > 1 MiB                                                                               | trata                        | `413 {"code":"payload_too_large"}`.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Campos extras no cadastro (`id`, `emailVerifiedAt`)                                         | trata                        | `201`, ignorados (`z.object` descarta): sem atribuição em massa.                                                                                                                                                                                                                                                                                                                                                                                                           |
| E-mail com acento                                                                           | trata                        | `400 fields: ["email"]` (nunca chega ao check do banco).                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Enumeração pelo login (tempo)                                                               | trata                        | e-mail inexistente 17,5–18,2 ms, senha errada 17,1–17,8 ms; corpo idêntico. Só a **primeira** chamada com e-mail inexistente depois do boot paga um hash a mais (`getDummyHash` preguiçoso): um oráculo de uma vez por processo, irrelevante com o limite do 0004; aquecer no `onModuleInit` resolve.                                                                                                                                                                      |
| Enumeração pelo cadastro                                                                    | seguro (por decisão)         | `409 email_taken` revela o e-mail (Em aberto 7); o hash roda antes do `INSERT`, então o tempo de `201` e `409` é igual.                                                                                                                                                                                                                                                                                                                                                    |
| Cadastro simultâneo com o mesmo e-mail                                                      | trata                        | Índice único + transação; teste `Promise.all` estável nas 3 rodadas.                                                                                                                                                                                                                                                                                                                                                                                                       |
| Logout duas vezes / logout concorrente com renovação                                        | trata                        | 2º logout → `401`; `UPDATE` de renovação numa linha apagada não faz nada.                                                                                                                                                                                                                                                                                                                                                                                                  |
| Duas renovações concorrentes                                                                | trata                        | Idempotente (`least(now()+TTL, ...)`), no máximo duas escritas.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `Authorization: bearer <token>` (minúsculo) e dois espaços                                  | seguro                       | `401`. A RFC 9110 diz que o esquema não diferencia caixa; o cliente é nosso (0006), então basta o app mandar `Bearer`. Aceitar `/^Bearer /i` é melhoria opcional.                                                                                                                                                                                                                                                                                                          |
| `HEAD /auth/me` com token                                                                   | trata                        | `200`, renova como o `GET` (mesmo handler); sem token dá `401` (coberto pelo teste de rotas).                                                                                                                                                                                                                                                                                                                                                                              |
| Marcas na classe e no handler ao mesmo tempo (ex.: `@Roles` na classe, `@Public` no método) | seguro                       | `getAllAndOverride` por chave soma 2 marcas → `500` no primeiro teste. Mais estrito que o necessário, mas fecha por padrão.                                                                                                                                                                                                                                                                                                                                                |
| `403` ainda renova a sessão                                                                 | seguro                       | A renovação vem antes do papel; o dono do token é legítimo, só a rota é errada.                                                                                                                                                                                                                                                                                                                                                                                            |
| Fuso horário / horário de verão                                                             | trata                        | Tudo `timestamptz` e `now()` do banco; banco em `UTC`. Com `America/Sao_Paulo` na sessão o cálculo do teto dá o mesmo valor. Num fuso com horário de verão, `make_interval(days => 30)` vira 30 dias de calendário (±1 h): inofensivo.                                                                                                                                                                                                                                     |
| Hash armazenado corrompido / gigante                                                        | trata                        | `false` sem calcular (teste com espião no `argon2`).                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Senha que cresce no NFKC (ex.: "ﷺ" vira 18 caracteres)                                      | trata                        | O limite de 128 vale antes da normalização; no pior caso ~2.300 caracteres, custo irrelevante para o Argon2.                                                                                                                                                                                                                                                                                                                                                               |
| Rajada de cadastro/login (custo do hash, força bruta)                                       | não tratado (fora de escopo) | Sem semáforo nem limite: 0004, e o deploy público está bloqueado pela lista do `docs/MVP.md`.                                                                                                                                                                                                                                                                                                                                                                              |
| Crescimento de `sessions` vencidas                                                          | não tratado (fora de escopo) | Consulta ignora vencidas pelo índice único em `token_hash`; limpeza no 0014.                                                                                                                                                                                                                                                                                                                                                                                               |
| Respostas de erro das rotas `/auth/*` com `no-store`                                        | trata                        | `401 invalid_credentials` e `400` saem com `Cache-Control: no-store`; nenhum corpo de erro tem token.                                                                                                                                                                                                                                                                                                                                                                      |
| Determinismo dos testes                                                                     | trata                        | Prazo só pelo relógio do banco, janela de 5 s na renovação, filtros por e-mail/`user_id` próprios, um app por arquivo. 3 rodadas seguidas verdes.                                                                                                                                                                                                                                                                                                                          |

Prova real do log: o `safe-exception.filter.int-spec.ts` usa um `DrizzleQueryError` de verdade (e-mail
repetido no `rastreio_test`); nas sondas, nenhum `4xx` chamou `Logger.error`. O caminho HTTP completo
(cadastro → erro real do banco → filtro registrado pelo `APP_FILTER`) não tem teste próprio, como o
plano previa; o teste de rotas prova que o filtro está registrado (`401`/`404` em `ApiError`).

Detalhe de doc: o STACK.md e a decisão 5 dizem "linhas que começam com `   at`" (3 espaços); o código
usa `"    at "` (4, o formato do V8). O código está certo.

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                             | Agora ou depois                                                                                                                                                                          |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) `FST_ERR_BAD_URL` sai sem `ApiError`, contra "toda resposta de erro tem `code`". Regras 3, 12 e 13 e os prazos estão certos.                                                                                                                                                                                | **Depois (0004)**: a correção mora no `configureApp()` que o 0004 já cria; sem cliente que leia isso antes do 0006 e sem dado pessoal. Registrar no plano 0004 agora.                    |
| Modelagem / design              | 9    | (a) erros do Fastify fora do Nest sem ponto único de configuração (mesma causa acima); (b) esquema `Bearer` sensível à caixa.                                                                                                                                                                                   | Depois: (a) no 0004; (b) opcional, o cliente é nosso.                                                                                                                                    |
| Legibilidade                    | 9    | Comentário/STACK com "3 espaços" vs. 4 no código; `needsRenewal` em SQL numa linha longa (poderia ser um `sql` nomeado como `TTL`/`MAX_AGE`).                                                                                                                                                                   | Depois (cosmético).                                                                                                                                                                      |
| Testes                          | 8    | (a) **o teste do teto de 180 dias não executa o `renew`** (`expiresInDays: 5` → `needs_renewal = false`): usar `expiresInDays: 2` (ou acrescentar o caso) para que o `least()` seja provado; (b) sem teste de integração de `413`/`text/plain`/URL inválida; (c) `403` só em unit (não há rota `@Roles` ainda). | **(a) agora** (1 linha, sem isso uma regressão no teto passa verde). (b) depois, junto da correção do 0004. (c) depois, no primeiro plano com `@Roles` (0007).                           |
| Escalabilidade                  | 8    | Teto de concorrência do hash (pico de memória/threadpool); limpeza de sessões vencidas.                                                                                                                                                                                                                         | Depois (0004 e 0014): ambos já planejados e o deploy público está bloqueado até lá.                                                                                                      |
| Segurança / privacidade         | 8    | (a) limite de tentativas (força bruta) e semáforo: 0004; (b) frames forjáveis no log (linha de mensagem que começa com `"    at "`); (c) aquecer o `getDummyHash` no boot.                                                                                                                                      | (a) depois (0004, bloqueia deploy). (b) **recomendado agora** (barato, o filtro e a regra do STACK.md nascem neste PR), obrigatório antes do 1º campo de texto livre (0007). (c) depois. |
| Manutenibilidade                | 9    | PR ~35% acima da estimativa; branch atrás da `feat/ci`.                                                                                                                                                                                                                                                         | **Agora**: rebase sobre a `feat/ci` e os dois commits do Portão B (é o que mantém o PR revisável).                                                                                       |
| Documentação                    | 9    | "Testes manuais" vazia; "3 espaços" no STACK.md/plano; o gap do `FST_ERR_BAD_URL` não está registrado em lugar nenhum.                                                                                                                                                                                          | **Agora**: preencher "Testes manuais" (fluxo `curl` do plano) e registrar o gap no 0004. O "3 espaços" pode ir junto, é uma linha.                                                       |

**Itens "agora" (antes do commit/PR):**

1. `auth.int-spec.ts`, "never renews past 180 days since login": trocar `expiresInDays: 5` por `2`
   (ou acrescentar esse caso), para que o `renew` rode e o `least(..., created_at + MAX_AGE)` seja
   provado. Conferir que trocar o `least` por `now() + TTL` faz o teste falhar.
2. Preencher "Testes manuais" (cadastro, `/auth/me`, logout, `/auth/me` → `401`, log sem e-mail ao
   forçar erro do banco), parando o `pnpm dev:api` no fim.
3. Registrar o `FST_ERR_BAD_URL` (corpo padrão do Fastify, fora do filtro) como pendência do 0004
   (`frameworkErrors` no `configureApp()`), já que quebra a promessa "toda resposta de erro tem `code`".
4. Rebase sobre a `feat/ci` atual (`ecd6446`) e os dois commits do Portão B.
5. Recomendado (barato): no `describeError`, pular as linhas da mensagem antes de filtrar os frames, com
   um teste `"x\n    at ana@example.com"`; e corrigir "3 espaços" → `"    at "` no STACK.md.

Migrations `0002` e `0003`: nenhuma mudança necessária.

## Testes manuais

2026-12-04, feature-implementer (Portão C). `pnpm dev:api` contra o banco de dev `rastreio` (já com
`0002` e `0003`; `pnpm db:migrate` respondeu "migrations applied successfully" sem nada novo), com as
variáveis passadas na linha de comando (valores do `docker-compose.yml`, sem ler o `.env`). Usuário
sintético `teste+0003@example.com`, que **ficou** no banco de dev.

```sh
NODE_ENV=development PORT=3000 DATABASE_URL=postgres://rastreio:rastreio@localhost:5432/rastreio pnpm dev:api
B=http://localhost:3000
curl -s -X POST $B/auth/signup -H 'content-type: application/json' \
  -d '{"email":"teste+0003@example.com","password":"senha de teste 0003","role":"driver","acceptedTermsVersion":"draft"}'
curl -s $B/auth/me -H "authorization: Bearer $TOKEN"
curl -s -X POST $B/auth/logout -H "authorization: Bearer $TOKEN"
curl -s $B/auth/me -H "authorization: Bearer $TOKEN"
curl -s -X POST $B/auth/signup -H 'content-type: application/json' \
  -d '{"email":"TESTE+0003@example.com","password":"outra senha 0003","role":"shipper","acceptedTermsVersion":"draft"}'
curl -s "$B/%E0%A4%A"
```

| Passo                                    | Resultado                                                                                                                                                               | Ok         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `GET /health`                            | `200 {"status":"ok","database":"up"}`                                                                                                                                   | sim        |
| Cadastro                                 | `201 {"token":"<43 caracteres>","user":{"id":"f6b8870f-…","email":"teste+0003@example.com","role":"driver","emailVerified":false}}`                                     | sim        |
| `/auth/me` com o token                   | `200 {"user":{…mesmo usuário…}}`                                                                                                                                        | sim        |
| Logout                                   | `204`, corpo vazio                                                                                                                                                      | sim        |
| `/auth/me` de novo                       | `401 {"code":"unauthorized"}`                                                                                                                                           | sim        |
| Cadastro repetido (e-mail em maiúsculas) | `409 {"code":"email_taken"}`: erro real do Postgres (`23505` em `users_email_unique`), tratado pelo `isUniqueViolation`                                                 | sim        |
| Log da API durante o fluxo               | nenhuma linha nova; `grep -ciE 'example\.com\|insert\|select\|teste\+0003'` no log inteiro = `0`                                                                        | sim        |
| `GET /%E0%A4%A`                          | `400 {"statusCode":400,"code":"FST_ERR_BAD_URL","error":"Bad Request","message":"'/%E0%A4%A' is not a valid url component"}` (confirma Em aberto 13, pendência do 0004) | não (0004) |

Observações:

- O cadastro repetido é um `4xx` e não passa pelo log do filtro (por regra). O caminho de `5xx` com erro
  real do banco (log só com `name`/`code`/`constraint_name`/frames) está provado no
  `safe-exception.filter.int-spec.ts`; aqui a confirmação é que o fluxo inteiro não deixou e-mail nem
  SQL no log da API.
- O log do **container do Postgres** (`docker logs`) registra o `ERROR` com o `DETAIL: Key (email)=(…)
  already exists.`, ou seja, o e-mail. É o comportamento padrão do Postgres e fica fora da API, mas vale
  para a regra "nada de dado pessoal em log" no plano do primeiro deploy (por exemplo,
  `log_error_verbosity = terse` no servidor gerenciado, ou retenção curta desses logs).
- O servidor foi parado no fim (`pkill` do `turbo`/`nest start`, saída 143); `lsof -iTCP:3000` sem
  ninguém escutando. O Postgres continuou ligado.
