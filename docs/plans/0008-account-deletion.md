# 0008 — Contas (API): excluir conta (pseudonimizar a conta, manter registros)

- **Status:** commitado
- **Branch:** feat/account-deletion (empilhada sobre `feat/cors-framework-errors`; o PR aponta para ela
  até o 0007 entrar na `main`).
- **Regras:** 3 ("Excluir conta: permitido no próprio app/site. Dados pessoais são apagados ou
  anonimizados; registros financeiros obrigatórios são mantidos"; saldo ao excluir `[A CONFIRMAR]`),
  13 (LGPD: "como exportar e excluir os dados"; nada de dado pessoal guardado sem motivo), 11 (limite de
  tentativas; "um CPF por conta" e banimento não podem ser contornados apagando a conta), 12 (dados
  sensíveis; a senha nunca é vista; suporte), 4.2 e 4.3 (Pix atrasado e crédito), 5.3, 5.5, 5.6, 6.4 e 8
  (carga ativa, como ela termina, desfecho decidido uma vez). Contrato de exclusão escrito no 0003
  ("Divisão"), no 0004, no 0005 ("Divisão") e na STACK.md (Tokens de e-mail).

## Objetivo

O motorista e o embarcador conseguem **excluir a própria conta pela API** (a tela vem no 0009), como
exigem a Apple (App Store Review Guideline 5.1.1(v): conta criada no app tem de poder ser excluída no
app) e o Google Play (exclusão no app e por um link na web, que o Expo web atende no 0018):

- **Um pedido só, com a senha atual.** A pessoa digita a senha e confirma; a resposta é `204`. Todos os
  aparelhos saem na hora (todas as sessões são apagadas), e nenhum link de e-mail pendente (nova senha,
  verificação) funciona mais.
- **O e-mail fica livre.** Depois de excluir, o mesmo e-mail pode criar uma conta nova, do zero (Em
  aberto 3). A conta antiga não volta, nem por "esqueci a senha".
- **Os dados da conta são apagados; os registros ficam ligados a um identificador interno.** O e-mail
  vira `deleted-<id>@invalid`, o hash da senha é trocado por um valor que nunca confere, e as datas de
  verificação e de troca de senha são apagadas. A linha de `users` fica, só com `id`, papel e datas,
  porque cargas, aceites dos termos e (no futuro) lançamentos financeiros apontam para ela (regra 3:
  registros obrigatórios são mantidos). Isso é **pseudonimização** (LGPD art. 12 e 13), não
  anonimização: cargas e aceites continuam sendo dado pessoal, guardados com base legal e prazo por item
  (inventário, decisão 11) e tratados no fim do prazo pelo 0017. O texto da tela (0009) e dos termos
  (0018) diz exatamente isso.
- **Não dá para sumir no meio de uma carga, mas sempre há uma saída no app.** Embarcador com carga
  aguardando pagamento, paga, vinculada ou em rastreio, e motorista com carga vinculada ou em rastreio,
  recebem `409 active_load` com o status da carga que bloqueia. A tela mostra, para cada papel e status,
  a ação que resolve no próprio app e o prazo máximo (decisão 7).
- **Quem excluiu fica sabendo.** Um e-mail curto, só com a **data** ("sua conta foi excluída em
  05/12/2026"), vai para o endereço antigo, sem link, com o endereço de suporte (`SUPPORT_EMAIL`). Se
  alguém com a senha roubada excluir a conta, o dono descobre e sabe a quem escrever (Em aberto 5).
- **Senha errada tem limite.** Uma sessão roubada não vira um jeito de adivinhar a senha: 5 tentativas
  por hora por conta (Em aberto 2), como no login.

Como saberemos: `account-deletion.int-spec.ts` passa (exclusão feliz conferida contra o inventário
declarado, senha errada, limite, carga ativa por papel e status, corridas com login, troca de senha e
verificação pelo código real, cadastro do mesmo e-mail depois), o `schema.int-spec.ts` prova a
anonimização obrigatória, a linha congelada, o `assert_user_active` e que toda FK e coluna de `users`
está no inventário, e `curl` contra `pnpm dev:api` exclui uma conta criada à mão (Testes manuais).

## Fora de escopo

- **Tela "excluir conta"** em "minha conta": **0009** (contrato na decisão 10).
- **Saldo do motorista e crédito do embarcador** ao excluir (`[A CONFIRMAR]` da regra 3): as tabelas
  ainda não existem. Este plano deixa o ponto de extensão (`findBlocker`) e o contrato que o 0010, o
  0011 e o 0016 seguem (decisão 8).
- **Tratar endereços e coordenadas de cargas no fim da retenção** (item 6 de "Em aberto" do 0001):
  rotina do **0017**, com o contrato da decisão 7.
- **Apagar de vez a linha de `users`** quando nada mais aponta para ela (depois dos 5 anos de
  `terms_acceptances`): rotina do **0017**.
- **Triggers `assert_user_active` em `loads` e `load_codes`**: cada tabela ganha o seu no plano que
  cria a primeira rota que a escreve (0010 e 0011; contrato na decisão 9).
- **Exportar dados** (13): fora do MVP (`docs/MVP.md`, pedido por e-mail).
- **Exclusão pelo suporte** (regra 12) e **banimento** (3, 11): plano do SUPERADMIN. O
  `AccountDeletionService.anonymize` fica separado da rota para o painel chamar, e quem chamar pelo painel
  grava a auditoria (como no `sendResetLink`).
- **Prazo dos backups e roteiro de restauração**: plano do primeiro deploy, com o item novo nos
  pré-requisitos do `docs/MVP.md` (decisão 11, linha "Backups").
- **Reply-To com o `SUPPORT_EMAIL`** e apagar o contato no provedor de e-mail (art. 18 §6): plano do
  provedor de e-mail real (o `MailMessage` não tem Reply-To hoje).

## Divisão

Não precisa de outro plano: um domínio só (contas), sem tela. Estimativa em "Arquivos": ~360 linhas de
produção, ~640 de testes e ~95 de docs (~1.095), dentro do teto de ~1.100 combinado na consolidação. A
maior parte é teste de corrida e de inventário, que não faz sentido separar da exclusão. Para a revisão,
**três commits**:

1. `feat(api): guard account-dependent flows against deleted users` — migrations (coluna, checks,
   `users_deleted_final`, `assert_user_active`), filtros `deleted_at IS NULL` nos fluxos existentes,
   `issue` sem `throw`, e seus testes (`schema.int-spec.ts` sem o teste de inventário,
   `email-token`, `password-reset`, `email-verification`).
2. `feat(api): declare the account deletion inventory and SUPPORT_EMAIL` — `account-deletion.inventory.ts`
   e o teste dele no `schema.int-spec.ts`, `SUPPORT_EMAIL` em `env.ts`/`assertDeployable`/`.env.example`
   e seus testes, código `active_load` e schema do pedido no `shared`.
3. `feat(api): add account deletion endpoint` — serviço, controller, e-mail, `account-deletion.int-spec.ts`,
   STACK.md e MVP.md.

## Solução

### 1. Rota: `POST /auth/account/delete` (e não `DELETE /account`)

O 0003 citou `DELETE /account`. Muda para `POST /auth/account/delete` porque:

- a API só aceita corpo `application/json` (0007) e a senha precisa ir no corpo; corpo em `DELETE` não
  tem semântica definida (RFC 9110, 9.3.5) e há proxies e clientes que o descartam;
- fica sob `/auth`, com as outras rotas de conta, e herda a regra "`/auth/*` com `Cache-Control:
  no-store` e corpo nunca logado" (STACK.md, Regras de log).

| Item    | Valor                                                                                                                                                                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marca   | `@AnyRole()` (embarcador e motorista)                                                                                                                                                                                                                                                                                  |
| Corpo   | `accountDeletionRequestSchema = z.object({ password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })` (as regras do login: conta antiga continua podendo sair)                                                                                                                                                           |
| Sucesso | `204` sem corpo, `Cache-Control: no-store`                                                                                                                                                                                                                                                                             |
| Erros   | `400 invalid_body`; `401 unauthorized` (sem sessão, ou conta já excluída por outro pedido); `403 invalid_credentials` (senha errada, ou trocada durante o pedido); `409 active_load` com `loadStatus`; `429 too_many_attempts` com `Retry-After`; `503 service_unavailable` (fila do hash cheia, sem gastar tentativa) |

**Senha errada é `403`, não `401`:** `401` fica reservado para "sem sessão válida", que o cliente do 0009
trata como "sair e ir ao login"; quem errou a senha continua logado e tenta de novo. O código é o mesmo
`invalid_credentials` do login (sem código novo).

**`409` com o status que bloqueia** (achado 5): `packages/shared/src/errors.ts` ganha o código
`active_load` e uma variante própria no `apiErrorSchema` (estrito, como `invalid_body`):

```ts
| { code: "active_load"; loadStatus: AccountDeletionBlockingStatus }
// z.strictObject({ code: z.literal("active_load"), loadStatus: z.enum(ACCOUNT_DELETION_BLOCKING_STATUSES) })
```

`ACCOUNT_DELETION_BLOCKING_STATUSES = ["awaiting_payment", "paid", "linked", "tracking"] as const` fica
em `packages/shared/src/auth.ts` (o app escolhe o texto por papel e status; o papel ele já tem do
`/auth/me`). `OTHER_CODES` passa a excluir `active_load`. O `SafeExceptionFilter` já valida o corpo com
`apiErrorSchema`, então a variante nova passa sem mudança nele (teste novo no `.spec`). STACK.md, regra
"Toda resposta de erro": acrescentar `active_load` como o segundo código com campo extra.

**Senha e não "sessão recente":** a sessão vale 30 dias deslizantes (0003), então "recente" exigiria
uma coluna nova (`sessions.authenticated_at`) e a pessoa precisaria sair e entrar só para excluir. A
senha atual é a prova mais simples de que quem segura o celular é o dono (Em aberto 1).

### 2. Banco (`users.deleted_at`, anonimização obrigatória, linha congelada, conta ativa)

`schema.ts`, tabela `users`:

```ts
/** Set once by the account deletion (plan 0008); the row stays for the FKs, with no personal data. */
deletedAt: timestamp({ withTimezone: true }),
```

e um check (regra 3: excluída ⇒ dados da conta apagados, garantido pelo banco):

```ts
check(
  "users_deleted_anonymized",
  sql`${t.deletedAt} is null or (${t.email} = 'deleted-' || ${t.id}::text || '@invalid'
      and ${t.passwordHash} = '!' and ${t.emailVerifiedAt} is null and ${t.passwordChangedAt} is null)`,
),
```

- `deleted-<uuid>@invalid`: passa no `users_email_lowercase` (o `uuid::text` é minúsculo), é único por
  conta (não colide com `users_email_unique`) e usa o TLD reservado `.invalid` (RFC 2606): nunca recebe
  e-mail. Libera o e-mail original para um cadastro novo (Em aberto 3).
- `password_hash = '!'`: não casa com o `PHC_PATTERN`, então `verifyPassword` devolve `false` sem
  calcular hash. De qualquer forma, nenhum fluxo chega a ele (decisão 4).
- `role`, `created_at` e `updated_at` ficam: o papel é imutável (`users_role_immutable`) e diz se a
  linha é embarcador ou motorista nos registros de carga e dinheiro. Ligados ao `id`, eles continuam
  pseudônimos (achado 1): base legal e prazo na decisão 11.
- `password_changed_at` zerado (padrão do Em aberto 11 do 0005, confirmado pelo usuário em 2026-12-04).

Migration gerada `0007_account_deletion.sql` (`pnpm db:generate --name account_deletion`): `ADD COLUMN
deleted_at`, `ADD CONSTRAINT users_deleted_anonymized` e a troca do check `auth_throttles_scope_valid`
com o escopo novo (decisão 5). `users` e `auth_throttles` são pequenas no MVP (sem deploy público): sem
`NOT VALID`; `SET LOCAL lock_timeout = '5s'` no topo, como pede a STACK.md.

Migration custom `0008_account_deletion_guards.sql` (`pnpm db:generate --custom --name
account_deletion_guards`):

```sql
-- A deleted account is final: no UPDATE brings it back or changes it (section 3; plan 0008).
CREATE TRIGGER "users_deleted_final" BEFORE UPDATE ON "users" FOR EACH ROW
  WHEN (OLD."deleted_at" IS NOT NULL) EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Nothing new may point to a deleted account (plan 0008, decision 9). TG_ARGV[0] names the FK column.
-- FOR SHARE, not a plain read: see the plan. An unknown id is left to the FK (23503).
CREATE FUNCTION "assert_user_active"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  removed timestamptz;
BEGIN
  IF target IS NULL THEN RETURN NEW; END IF;
  SELECT "deleted_at" INTO removed FROM "users" WHERE "id" = target FOR SHARE;
  IF FOUND AND removed IS NOT NULL THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sessions_user_active" BEFORE INSERT ON "sessions" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('user_id');
--> statement-breakpoint
CREATE TRIGGER "email_tokens_user_active" BEFORE INSERT ON "email_tokens" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('user_id');
```

Efeitos:

- `users_deleted_final`: nenhum fluxo esquecido (nova senha, verificação, painel futuro) reativa ou
  "desanonimiza" a conta. `DELETE` continua permitido (rotina do 0017). Um plano futuro que precise
  mexer em linha excluída (banimento, por exemplo) troca o trigger por migration.
- `assert_user_active` (achado 7): nenhuma sessão ou token nasce para conta excluída, mesmo que um
  fluxo futuro esqueça o filtro. **Por que `FOR SHARE` e não um `SELECT` simples:** o trigger é
  `BEFORE INSERT` e a checagem da FK é um trigger `AFTER`. Com leitura simples, numa corrida o `INSERT`
  leria a versão antiga da linha (`deleted_at` nulo) sem esperar, e só depois a FK, com `FOR KEY SHARE`,
  esperaria a exclusão terminar e passaria (o `id` não muda): a sessão nasceria para a conta excluída.
  Com `FOR SHARE`, o trigger conflita com o `FOR UPDATE` da exclusão, espera o commit e, em `READ
  COMMITTED`, relê a versão nova da linha e recusa. No sentido inverso, a exclusão espera o `INSERT`
  terminar e apaga a linha nova. Custo: uma trava de linha em `users` por login, cadastro ou e-mail
  pedido; os fluxos que já travam a linha na mesma transação (login `FOR SHARE`, `issue` `FOR NO KEY
  UPDATE`, `UPDATE` da nova senha, `INSERT` do cadastro) não esperam por si mesmos.
- Id inexistente não é decidido pelo trigger: a FK continua respondendo `23503` (testes existentes
  inalterados).
- Cabeçalho do `schema.ts` passa a citar o arquivo `0008_account_deletion_guards.sql`.

### 3. `AccountDeletionService` (`auth/account-deletion.service.ts`)

`delete(user: AuthUser, password: string, ip: string): Promise<void>`, nesta ordem:

1. **Limite primeiro** (regra 11, como no login): `throttle.hit("delete_account_email", { email:
   user.email, ip })`. `429` não calcula hash.
2. **Lê o hash** fora da transação: `SELECT password_hash FROM users WHERE id = $u AND deleted_at IS
   NULL`. Sem linha → `401 unauthorized` (outro pedido já excluiu).
3. **Confere a senha** com `verifyPassword` dentro do mesmo `refundOnCapacity` do `AuthService`
   (extraído para `auth/refund-on-capacity.ts`, usado pelos dois): `503` devolve a vaga. Errada →
   `403 invalid_credentials` (a vaga fica gasta).
4. **Transação**, sempre na ordem de travas dos outros fluxos (`users` primeiro; sem ciclo de deadlock
   com a nova senha, a verificação, o `issue`, o login e o `assert_user_active`):
   1. `SELECT id, email, password_hash FROM users WHERE id = $u AND deleted_at IS NULL FOR UPDATE`.
      Sem linha → `401 unauthorized`. `password_hash` diferente do lido no passo 2 → `403
      invalid_credentials` (a senha mudou por link enquanto o hash rodava; mesma ideia do login do 0005,
      decisão 13). O `email` lido aqui (e não o do `AuthUser` do guard) é o usado nos passos 5 (achado
      10). `FOR UPDATE` conflita com o `FOR SHARE` do `assert_user_active` e com o `FOR KEY SHARE` da
      FK de uma carga nova (decisão 9).
   2. `findBlocker(tx, user)`: devolve o primeiro impedimento ou `null`. Hoje, só cargas ativas
      (decisão 7). Impedimento → rollback e `409 active_load` com `loadStatus`; a senha estava certa,
      então `throttle.clear("delete_account_email", …)` como melhor esforço.
   3. `DELETE FROM email_tokens WHERE user_id = $u` (contrato do 0005/STACK.md: antes de `sessions`).
   4. `DELETE FROM sessions WHERE user_id = $u` (todas, inclusive a do pedido).
   5. `anonymize(tx, userId)`: `UPDATE users SET email = 'deleted-' || id::text || '@invalid',
      password_hash = '!', email_verified_at = NULL, password_changed_at = NULL, deleted_at = now()
      WHERE id = $u AND deleted_at IS NULL RETURNING deleted_at` (o check `users_deleted_anonymized`
      falharia com qualquer coluna esquecida).
5. **Depois do commit, melhor esforço** (falha só é logada com `describeError`, a resposta continua
   `204`, como no `confirm` da nova senha):
   - `logger.log("account deleted " + userId)` (achado 3): só o uuid, que sozinho não identifica
     ninguém. É o registro durável de que o pedido do titular foi atendido e a lista que o roteiro de
     restauração de backup reaplica (decisão 11, "Backups");
   - `clear` de `login_email`, `login_email_ip` (o IP do pedido), `reset_request_email`,
     `verify_request_email` e `delete_account_email`, com o e-mail lido no passo 4.1 (contrato do 0004
     e do 0005). As linhas de escopo por IP e de `login_email_ip` de outros IPs não têm e-mail nem FK
     (HMAC com segredo) e somem pelo expurgo em até janela + 10 min;
   - e-mail de aviso por `sendInBackground` (decisão 6).

**Limitação aceita (achado 11):** um pedido de verificação em voo (guard passou antes da exclusão) pode
fazer `throttle.hit("verify_request_email", e-mail antigo)` depois do `clear`. A linha (HMAC, sem FK)
dura até a janela do escopo e no pior caso limita os pedidos de verificação de uma conta nova com o
mesmo e-mail nessa janela. Não vale uma trava a mais no fluxo de verificação.

`anonymize(tx, userId)` e `findBlocker(tx, user)` são públicos (o painel do suporte, os planos de
dinheiro e o roteiro de restauração os usam); `delete` é o caminho HTTP.

### 4. Fluxos existentes passam a ignorar conta excluída

Contrato do 0005 e da STACK.md, mais o achado "edge 13" da auditoria do 0005 (`issue` que lança vira
`500` no pedido de nova senha):

| Onde                                            | Mudança                                                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EmailTokenService.issue`                       | `SELECT … WHERE id = $u AND deleted_at IS NULL FOR NO KEY UPDATE`; sem linha → devolve `null` (tipo `Promise<string \| null>`), sem `throw` e sem token |
| `PasswordResetService.request`                  | busca com `deleted_at IS NULL` (alguém pode digitar `deleted-<id>@invalid`)                                                                             |
| `PasswordResetService.sendResetLink`            | `issue` devolveu `null` → não envia nada; o pedido continua `202`                                                                                       |
| `PasswordResetService.updatePassword`           | `UPDATE users … WHERE id = $u AND deleted_at IS NULL RETURNING` (primeiro comando; sem linha → `TokenLost` → `400 invalid_token`)                       |
| `EmailVerificationService.sendVerificationLink` | busca com `deleted_at IS NULL`; sem linha, ou `issue` devolveu `null` → retorna sem enviar (era `throw` → `500`)                                        |
| `EmailVerificationService.markVerified`         | `UPDATE users … WHERE id = $u AND deleted_at IS NULL RETURNING` (sem linha → `TokenLost` → `400 invalid_token`, como hoje)                              |
| `AuthService.login`                             | busca e `FOR SHARE` com `deleted_at IS NULL`: e-mail `deleted-…` cai no hash fictício (mesmo tempo, `401`)                                              |
| `SessionService.find`                           | `isNull(users.deletedAt)` no `WHERE` (defesa em profundidade: as sessões já foram apagadas na mesma transação)                                          |

Com o trigger `users_deleted_final`, um `UPDATE` sem o filtro falharia com `500` em vez de reativar a
conta; o filtro faz a resposta ser a certa (`400`/`202`/`401`). Os testes de corrida da decisão 4 são
montados para distinguir os dois casos (`400` com filtro, `500` sem).

**Corridas** (todas pela trava da linha de `users`):

- **Nova senha × exclusão.** Se a nova senha trava primeiro, a exclusão espera, encontra outro hash e
  responde `403` (a pessoa digitou a senha antiga); se a exclusão termina primeiro enquanto o `confirm`
  calcula o hash novo (depois do `findValid`), o `UPDATE` com filtro não acha a linha e responde `400
  invalid_token`.
- **Verificação × exclusão.** Igual: ou verifica antes (e a exclusão zera `email_verified_at`), ou o
  `UPDATE` do `markVerified` não acha a linha e responde `400`.
- **Login × exclusão.** Login trava primeiro (`FOR SHARE`) → a exclusão espera e apaga a sessão nova;
  exclusão termina enquanto o login calcula o hash → o login relê, não encontra a linha com aquele hash
  e `deleted_at IS NULL`, e responde `401`.
- **Pedido de nova senha/verificação × exclusão.** `issue` trava a linha com `FOR NO KEY UPDATE`, que
  conflita com o `FOR UPDATE`: ou o token nasce antes e a exclusão o apaga, ou o `issue` vê `deleted_at`
  e devolve `null` (`202` sem e-mail).
- **Duas exclusões simultâneas.** A segunda espera, não encontra a linha com `deleted_at IS NULL` e
  responde `401`.

### 5. Limite de tentativas: escopo `delete_account_email`

`THROTTLE_RULES.delete_account_email = { kind: "email", limit: 5, windowMinutes: 60 }` (`[A
CONFIRMAR]`, Em aberto 2) e o mesmo valor em `THROTTLE_SCOPES` do `schema.ts` (o int-spec compara as
duas listas). Chave = e-mail da sessão (HMAC com segredo, como os outros). Toda tentativa conta, como no
pedido de nova senha; `503` devolve a vaga; carga ativa (`409`) limpa o escopo (a senha estava certa).
Linha nova na tabela de escopos da STACK.md.

### 6. E-mail de aviso (`auth/account-deletion.mail.ts`) e `SUPPORT_EMAIL`

`accountDeletionMail(email, deletedAt, supportEmail)` → `MailMessage` para o endereço antigo, assunto
"Sua conta no Rastreio Fácil foi excluída", corpo (achados 1 e 6):

> Sua conta no Rastreio Fácil foi excluída em 05/12/2026. Não é possível reativá-la. Você pode criar
> uma conta nova com este e-mail quando quiser.
>
> Se não foi você: troque a senha do seu e-mail e nos avise em `<SUPPORT_EMAIL>`.

- **Só a data** (`dd/MM/yyyy`, fuso `America/Sao_Paulo`, como o e-mail de verificação), sem hora nem
  papel: o e-mail fica guardado no provedor e na caixa da pessoa, e a hora exata é igual ao
  `deleted_at` (ligaria a mensagem à linha pseudônima).
- **Sem link** (não há token, e um link num e-mail de "conta excluída" é isca de phishing).
- Não diz "responda a este e-mail": o `MailMessage` não tem Reply-To e o chat de suporte (regra 12)
  exige conta.
- Enviado depois do commit, por `sendInBackground` com o contexto `"account deletion mail failed"`.
  Única vez em que o e-mail antigo é usado depois da exclusão; ele só vive na memória do pedido (13).

**`SUPPORT_EMAIL`** (`config/env.ts`): `emailSchema.optional()` (o mesmo do cadastro: ASCII, minúsculo).
Opcional fora de produção; `assertDeployable` recusa produção sem ele (`"Invalid environment: SUPPORT_EMAIL
is required in production"`), na mesma lista das travas de deploy. Sem valor (só em dev e teste), o
corpo troca a última frase por "nos avise pelo endereço de suporte publicado nos termos de uso" (texto
fixo testado). `.env.example` ganha a linha comentada. Item novo nos pré-requisitos do deploy do
`docs/MVP.md`: caixa monitorada.

### 7. Cargas (tabelas do 0001; nenhuma rota as escreve ainda)

`findBlocker` faz, dentro da transação:

```sql
select status from loads
 where (shipper_id = $u and status in ('awaiting_payment', 'paid', 'linked', 'tracking'))
    or (driver_id  = $u and status in ('linked', 'tracking'))
 order by created_at
 limit 1
```

(usa `loads_shipper_idx` e o índice parcial `loads_one_active_per_driver`). As listas vêm de
`ACTIVE_LOAD_STATUSES_BY_ROLE` em `auth/auth.constants.ts` (`shipper`: os 4 de
`ACCOUNT_DELETION_BLOCKING_STATUSES`; `driver`: `linked`, `tracking`), testada contra
`loads.status.enumValues` (STACK.md: "teste cada valor usado numa regra"; achado 12). O status devolvido
vai no `409` (decisão 1).

**Texto e saída por papel e status** (achado 5; regras 4.2, 5.5, 5.6, 6.4). Cada caso tem uma ação no
próprio app e um prazo máximo, o que mantém o bloqueio aceitável para Apple e Google:

| Papel      | `loadStatus`       | Texto do 0009 (resumo)                                                                                            | Ação no app            | Prazo máximo               |
| ---------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------- | -------------------------- |
| embarcador | `awaiting_payment` | "Você tem uma carga aguardando pagamento. Se não pagar, ela expira sozinha em até 30 min; depois, tente de novo." | nenhuma (esperar)      | 30 min (4.2)               |
| embarcador | `paid`, `linked`   | "Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão."                      | "Cancelar carga" (5.5) | imediato                   |
| embarcador | `tracking`         | "Uma carga sua está em rastreio. Use 'Encerrar carga' quando ela for entregue."                                   | "Encerrar carga" (6.4) | imediato                   |
| motorista  | `linked`           | "Desista da carga para excluir a conta. Você não recebe o prêmio dela."                                           | "Desistir" (5.6)       | imediato                   |
| motorista  | `tracking`         | "Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 h de rastreio."                | "Enviar canhoto" (6.4) | 96 h `[A CONFIRMAR]` (6.4) |

Os botões levam à tela da carga quando ela existir (0010, 0011, 0014); até lá a tela do 0009 mostra só o
texto. Cada plano que cria a ação confere a linha dele nesta tabela.

`closed` e `payment_expired` **não** bloqueiam. Na exclusão, as cargas, os códigos (`load_codes.used_by`)
e os pontos **ficam como estão**, apontando para a linha pseudônima (regra 3: registros obrigatórios
mantidos; regra 8: o desfecho nunca muda). Padrão proposto (Em aberto 4), a confirmar na consulta
jurídica já prevista no MVP:

- **Pontos brutos**: seguem o prazo de 90 dias (6.3, rotina do 0017), não são apagados na exclusão: são
  a prova da cobertura numa contestação do embarcador dentro desse prazo.
- **Endereços e coordenadas da carga**: mantidos com a carga, que é o registro do serviço pago (risco 4
  da seção 14, nota fiscal), pelo prazo da decisão 11.
- **Contrato para o 0017** (achado 1): no fim da retenção fiscal, carga cuja conta de embarcador **ou**
  de motorista está excluída perde os dados que localizam pessoas: endereços de coleta e entrega
  apagados (ou trocados por cidade/UF, se a coluna exigir valor) e coordenadas arredondadas para 2 casas
  decimais (~1 km); ou a carga é apagada inteira se nenhum lançamento financeiro ainda depender dela. O
  0017 escolhe entre os dois com o schema de lançamentos do 0011 em mãos e testa os dois papéis.
- **Quando houver resumo de rota e histórico de endereços** (0013, 5.4): cada plano declara o que fazer
  na exclusão, no mesmo contrato, e acrescenta sua linha ao inventário (decisão 11).

### 8. Dinheiro (`[A CONFIRMAR]` da regra 3): contrato para o 0010, o 0011 e o 0016

Padrão da regra 3 e da seção 15, item 9: **sacar antes, ou aceitar a perda conforme os termos**. Como as
tabelas não existem, este plano só fixa o contrato (registrado na STACK.md):

- **0010 e 0011: Pix atrasado ou duplicado de conta excluída** (achado 4; regras 4.2, 14.3): **não vira
  crédito**. O valor é devolvido ao pagador pelo Pix (devolução do PSP) e registrado como lançamento
  próprio (entrada e devolução), sem gerar crédito em conta que ninguém usa. A cobrança no PSP é criada
  com vencimento igual aos 30 min da carga, para reduzir o caso. O teste do 0011 cobre os dois casos
  (atrasado e duplicado) para embarcador excluído.
- **0011 (crédito do embarcador, 4.3; não é sacável):** crédito > 0 não bloqueia; o pedido passa a exigir
  `acknowledgeBalanceLoss: true` no corpo quando há crédito, senão `409 balance_not_acknowledged`. Os
  lançamentos ficam (registro financeiro), o saldo vira perda registrada num lançamento próprio, sem gerar
  dinheiro (2).
- **0016 (carteira do motorista):** saque em andamento **bloqueia** (`findBlocker` → `409
  withdrawal_pending`), porque o envio pode falhar e o valor voltaria para uma conta que não existe (4.5);
  saldo disponível ou em carência > 0 exige o mesmo `acknowledgeBalanceLoss: true`. "A receber se
  concluir" é promessa, não saldo (4.4), e já é coberto pela carga ativa.
- **CPF (0016) e banimento (plano próprio):** "um CPF por conta" e "banir CPF" precisam sobreviver à
  exclusão (regra 11), senão excluir e recriar contorna o bloqueio. Quem criar a coluna de CPF declara o
  que guarda (por exemplo, HMAC do CPF com segredo, com base legal e prazo `[A CONFIRMAR]`) e a linha no
  inventário.

`findBlocker`, o schema do pedido e `ACCOUNT_DELETION_INVENTORY` são os pontos de extensão: cada plano
acrescenta seu caso e seu teste.

### 9. Contrato para os próximos planos: escrever em nome de um usuário

A FK de uma carga nova pega `FOR KEY SHARE` na linha de `users`, que **não** é afetada pelo `UPDATE` da
anonimização (não muda a chave). A garantia fica no banco (achado 7): **toda tabela nova com FK para
`users` que cria vínculo ativo ganha um trigger `assert_user_active('<coluna>')`** na migration do plano
que a escreve pela primeira vez:

- `loads`: `BEFORE INSERT` (`shipper_id`) e `BEFORE INSERT OR UPDATE OF driver_id` (`driver_id`) no
  **0010** (criar carga) e no **0011** (colar código), cada um na sua migration;
- `load_codes`: `BEFORE UPDATE OF used_by` (`used_by`) no **0011**;
- tabelas de saque e carteira: no **0016**.

O serviço continua respondendo certo antes de bater no trigger: transação que cria vínculo começa por
`SELECT id FROM users WHERE id = $u AND deleted_at IS NULL FOR SHARE` (sem linha → `401 unauthorized`);
o trigger é a rede de segurança (sem ele, um esquecimento viraria dado novo para conta excluída; com
ele, vira `500`). O teste de inventário (decisão 11) falha quando aparece uma FK nova para `users`, e o
mapa diz se ela precisa do trigger (`guard: true`), conferido pelo mesmo teste via `pg_trigger`.

### 10. Tela do 0009 (contrato mínimo, registrado na STACK.md)

- Em "minha conta", "Excluir conta" abre uma tela que diz, **antes** do campo de senha (regra 2.5,
  transparência): o que é apagado (e-mail, senha, acesso em todos os aparelhos), o que fica (cargas e
  registros financeiros, ligados a um identificador interno e não ao seu e-mail, pelo prazo exigido por
  lei), que não dá para desfazer e que o e-mail fica livre para uma conta nova.
- `409 active_load` → texto e ação por papel e `loadStatus` (tabela da decisão 7); `403` → "senha
  incorreta"; `429` → "tente de novo em N minutos" (`Retry-After`).
- `204` → **apagar todo o armazenamento local do usuário** (achado 2): token, cache de consultas
  (inclui o e-mail), rascunhos e, a partir do 0013/0014, as filas offline de pontos e fotos de canhoto;
  depois voltar ao início, sem chamar `/auth/logout` (a sessão já não existe). O 0009 implementa isso
  como uma função `clearLocalUserData()` usada também pelo logout, e os planos 0013/0014 registram nela
  cada armazenamento novo.

### 11. Inventário: o que acontece com cada dado pessoal

Consolida os contratos do 0003, 0004, 0005, 0006 e da STACK.md (critério do 0003: toda tabela ou coluna
com dado pessoal). Vai para a STACK.md, seção "Autenticação", como "Exclusão de conta". Base legal pela
LGPD (art. 7 para o tratamento, art. 16 para guardar depois do pedido); prazos `[A CONFIRMAR]` na
consulta jurídica e contábil do MVP (achado 1):

| Dado                                                         | Na exclusão                                                                                                                                                 | Base legal                                                 | Prazo                                                                        | Dono               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------ |
| `users.email`                                                | `deleted-<id>@invalid`                                                                                                                                      | —                                                          | apagado na hora                                                              | 0008               |
| `users.password_hash`                                        | `'!'` (nunca confere)                                                                                                                                       | —                                                          | apagado na hora                                                              | 0008               |
| `users.email_verified_at`, `password_changed_at`             | `NULL`                                                                                                                                                      | —                                                          | apagado na hora                                                              | 0008               |
| `users.id`, `role`, `created_at`, `updated_at`, `deleted_at` | mantidos (pseudônimo)                                                                                                                                       | art. 16 I (obrigação legal: registros fiscais) e art. 7 VI | até não haver FK apontando (rotina do 0017)                                  | 0008 / 0017        |
| `sessions`, `email_tokens`                                   | apagados, todos (`email_tokens` antes)                                                                                                                      | —                                                          | apagados na hora                                                             | 0008               |
| `terms_acceptances`                                          | mantidos                                                                                                                                                    | art. 7 VI (prova do aceite em processo)                    | 5 anos depois da exclusão `[A CONFIRMAR]`                                    | 0003 / 0017        |
| `auth_throttles` com e-mail na chave (5 escopos)             | `clear` depois do commit                                                                                                                                    | art. 7 IX (segurança)                                      | apagado na hora (exceção: achado 11, até a janela)                           | 0008               |
| `auth_throttles` por IP e `login_email_ip` de outros IPs     | sem e-mail em claro (HMAC com segredo)                                                                                                                      | art. 7 IX (segurança)                                      | janela + 10 min (expurgo)                                                    | 0004               |
| `loads` (endereços, coordenadas), `load_codes`               | mantidos apontando para o pseudônimo                                                                                                                        | art. 16 I (registro do serviço pago, nota fiscal)          | 5 anos depois do fim da carga `[A CONFIRMAR]`; depois, contrato da decisão 7 | 0010 / 0017        |
| `tracking_points`                                            | mantidos                                                                                                                                                    | art. 7 VI (contestação da cobertura)                       | 90 dias (6.3)                                                                | 0013 / 0017        |
| Crédito, carteira, saque, CPF                                | contrato da decisão 8                                                                                                                                       | art. 16 I (registros financeiros); CPF: a definir          | a definir no plano dono `[A CONFIRMAR]`                                      | 0011 / 0016        |
| Provedor de e-mail (logs, lista de supressão, mensagens)     | nada a apagar hoje (`console`/`memory`); o plano do provedor decide se apaga o contato pela API dele e avisa da eliminação (art. 18 §6)                     | art. 7 V (execução do contrato: e-mails da conta)          | retenção do provedor, conferida no deploy                                    | plano do provedor  |
| PSP (nome e CPF/CNPJ de quem pagou o Pix)                    | não fica com a gente além do que o 0010 declarar; o PSP guarda por obrigação própria; aviso da eliminação (art. 18 §6) se o 0010 compartilhar dado da conta | art. 16 I (regulação do Pix, do lado do PSP)               | definido no 0010                                                             | 0010               |
| Aparelho (token, cache, filas offline)                       | apagado pelo app no `204` (decisão 10)                                                                                                                      | —                                                          | apagado na hora                                                              | 0009 / 0013 / 0014 |
| Logs da API                                                  | nada de e-mail nem senha; o corpo da rota nunca é logado; fica `account deleted <uuid>`                                                                     | art. 7 II e VI (prova de que o pedido foi atendido)        | retenção dos logs ≥ retenção dos backups (deploy)                            | 0008 / deploy      |
| Backups                                                      | ficam até o prazo do backup; **restaurar reaplica a exclusão** (abaixo)                                                                                     | art. 7 IX (continuidade do serviço)                        | prazo do backup (plano do deploy)                                            | deploy             |

**Restauração de backup** (achado 3): restaurar um snapshot anterior a uma exclusão traria de volta
e-mail e hash. Item novo nos pré-requisitos do primeiro deploy (`docs/MVP.md`): o roteiro de restauração
lê as linhas `account deleted <uuid>` do log posteriores ao ponto restaurado e chama
`AccountDeletionService.anonymize` (com o apagar de `sessions` e `email_tokens`) para cada uma **antes**
de abrir a API ao público; e a retenção dos logs é pelo menos a dos backups.

**Inventário verificado pelo banco** (achado 9): `auth/account-deletion.inventory.ts` exporta

```ts
export const ACCOUNT_DELETION_INVENTORY = {
  usersColumns: {
    id: "kept",
    role: "kept",
    created_at: "kept",
    updated_at: "kept",
    deleted_at: "set",
    email: "anonymized",
    password_hash: "anonymized",
    email_verified_at: "anonymized",
    password_changed_at: "anonymized",
  },
  userForeignKeys: {
    "sessions.user_id": { onDelete: "deleted", guard: true },
    "email_tokens.user_id": { onDelete: "deleted", guard: true },
    "terms_acceptances.user_id": { onDelete: "kept", guard: false },
    "loads.shipper_id": { onDelete: "kept", guard: false }, // guard in 0010
    "loads.driver_id": { onDelete: "kept", guard: false }, // guard in 0011
    "load_codes.used_by": { onDelete: "kept", guard: false }, // guard in 0011
  },
} as const satisfies AccountDeletionInventory;
```

O `schema.int-spec.ts` lê as colunas de `users` (`information_schema.columns`) e as FKs que apontam para
`users` (`pg_constraint` com `confrelid = 'users'::regclass`) e exige **igualdade exata** com o mapa: item
novo no banco ou no mapa falha até alguém declarar o destino. Para cada FK com `guard: true`, confere em
`pg_trigger` que existe o trigger `assert_user_active` na tabela. O teste do check percorre as colunas
`anonymized` (uma esquecida por vez → falha), e o teste da exclusão feliz confere `count = 0` nas FKs
`deleted` e linhas intactas nas `kept`. Regra na STACK.md: **todo plano que cria coluna com dado pessoal,
FK para `users` ou envio de dado para terceiro acrescenta sua linha ao inventário (tabela e mapa)**.

## Arquivos

| Arquivo                                                 | Criar / alterar | O quê                                                                                                                                                               | Linhas (est.) |
| ------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `packages/shared/src/auth.ts`                           | alterar         | `accountDeletionRequestSchema` e tipo; `ACCOUNT_DELETION_BLOCKING_STATUSES` e tipo                                                                                  | 14            |
| `packages/shared/src/errors.ts`                         | alterar         | código e variante `active_load` com `loadStatus`; `OTHER_CODES` sem ela                                                                                             | 10            |
| `packages/shared/src/auth.test.ts`                      | alterar         | schema do pedido (vazio, longo demais, campos extras ignorados)                                                                                                     | 20            |
| `packages/shared/src/errors.test.ts`                    | alterar         | `active_load` exige `loadStatus` válido e recusa campo extra                                                                                                        | 15            |
| `apps/api/src/db/schema.ts`                             | alterar         | `users.deletedAt`, check `users_deleted_anonymized`, escopo `delete_account_email`, cabeçalho                                                                       | 15            |
| `apps/api/drizzle/0007_account_deletion.sql` + snapshot | criar (gerado)  | coluna, check, troca do check de escopos, `lock_timeout`                                                                                                            | 10 (+ json)   |
| `apps/api/drizzle/0008_account_deletion_guards.sql`     | criar (custom)  | `users_deleted_final`, `assert_user_active()`, triggers em `sessions` e `email_tokens`                                                                              | 30            |
| `apps/api/src/config/env.ts`                            | alterar         | `SUPPORT_EMAIL` opcional; `assertDeployable` exige em produção                                                                                                      | 12            |
| `apps/api/src/config/env.spec.ts`                       | alterar         | `SUPPORT_EMAIL`: inválido recusado, ausente em dev aceito, ausente em produção recusado                                                                             | 25            |
| `apps/api/.env.example`                                 | alterar         | linha `SUPPORT_EMAIL` comentada                                                                                                                                     | 2             |
| `apps/api/src/auth/auth.constants.ts`                   | alterar         | regra `delete_account_email`, `ACTIVE_LOAD_STATUSES_BY_ROLE`                                                                                                        | 15            |
| `apps/api/src/auth/account-deletion.inventory.ts`       | criar           | `ACCOUNT_DELETION_INVENTORY` e tipo                                                                                                                                 | 35            |
| `apps/api/src/auth/refund-on-capacity.ts`               | criar           | `refundOnCapacity` extraído do `AuthService`                                                                                                                        | 30            |
| `apps/api/src/auth/auth.service.ts`                     | alterar         | usa `refundOnCapacity`; `deleted_at IS NULL` no login                                                                                                               | -20 / +10     |
| `apps/api/src/auth/account-deletion.service.ts`         | criar           | `delete`, `findBlocker`, `anonymize`, log `account deleted <uuid>`                                                                                                  | 150           |
| `apps/api/src/auth/account.controller.ts`               | criar           | `POST /auth/account/delete`                                                                                                                                         | 30            |
| `apps/api/src/auth/account-deletion.mail.ts`            | criar           | texto do aviso (só data, `SUPPORT_EMAIL` ou texto fixo)                                                                                                             | 35            |
| `apps/api/src/auth/auth.module.ts`                      | alterar         | controller e service novos; exporta `AccountDeletionService` (painel)                                                                                               | 5             |
| `apps/api/src/auth/email-token.service.ts`              | alterar         | `issue` com `deleted_at IS NULL` e retorno `string \| null`                                                                                                         | 8             |
| `apps/api/src/auth/password-reset.service.ts`           | alterar         | filtros da decisão 4; `null` do `issue`                                                                                                                             | 8             |
| `apps/api/src/auth/email-verification.service.ts`       | alterar         | filtros da decisão 4; sem `throw "user not found"`                                                                                                                  | 8             |
| `apps/api/src/auth/session.service.ts`                  | alterar         | `isNull(users.deletedAt)` no `find`                                                                                                                                 | 2             |
| `apps/api/src/test/auth-fixtures.ts`                    | alterar         | `insertLoad(db, { shipperId, driverId?, status })` (linha mínima válida pelos checks), `userRow(db, id)`                                                            | 45            |
| `apps/api/src/auth/account-deletion.int-spec.ts`        | criar           | ver "Plano de testes"                                                                                                                                               | 390           |
| `apps/api/src/auth/account-deletion.mail.spec.ts`       | criar           | texto, fuso, só data, sem papel, sem link, com e sem `SUPPORT_EMAIL`                                                                                                | 40            |
| `apps/api/src/common/safe-exception.filter.spec.ts`     | alterar         | `active_load` com `loadStatus` passa; com campo extra vira `internal_error`                                                                                         | 10            |
| `apps/api/src/db/schema.int-spec.ts`                    | alterar         | check, `users_deleted_final`, `assert_user_active`, escopo novo, inventário                                                                                         | 90            |
| `apps/api/src/auth/email-token.int-spec.ts`             | alterar         | `issue` de conta excluída → `null`, nenhuma linha                                                                                                                   | 20            |
| `apps/api/src/auth/password-reset.int-spec.ts`          | alterar         | pedido para `deleted-<id>@invalid` → `202` sem e-mail                                                                                                               | 15            |
| `apps/api/src/auth/email-verification.int-spec.ts`      | alterar         | `sendVerificationLink` de conta excluída não lança                                                                                                                  | 15            |
| `apps/api/src/auth/auth.constants.spec.ts`              | alterar         | `ACTIVE_LOAD_STATUSES_BY_ROLE` ⊂ `loads.status.enumValues` e = `ACCOUNT_DELETION_BLOCKING_STATUSES` (embarcador)                                                    | 10            |
| `docs/STACK.md`                                         | alterar         | "Exclusão de conta" (inventário com base e prazo, regra do inventário, decisões 8 e 9, contrato da tela), escopo novo, `active_load` no `ApiError`, `SUPPORT_EMAIL` | 80            |
| `docs/MVP.md`                                           | alterar         | pré-requisitos do deploy: `SUPPORT_EMAIL` com caixa monitorada; roteiro de restauração que reaplica exclusões; retenção de logs ≥ backups                           | 15            |

Total aproximado: ~360 de produção, ~640 de testes, ~95 de docs (~1.095).

## Plano de testes

| Regra / comportamento                                  | Teste                                                                                                                                                                                                                                                                                                                                                     | Tipo |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 3: exclusão feliz apaga e pseudonimiza tudo            | motorista com 2 sessões, tokens de `password_reset` e `email_verification`, verificado e com `password_changed_at`, linhas de `auth_throttles` dos 5 escopos de e-mail → `204`; `users` com os valores da decisão 2 e `deleted_at` preenchido; para cada FK do inventário: `deleted` → 0 linhas, `kept` → intactas; 0 linhas de throttle dessas chaves    | db   |
| Registro do pedido atendido (achado 3)                 | spy no `Logger.log`: uma linha `account deleted <uuid>` e nenhuma com o e-mail                                                                                                                                                                                                                                                                            | db   |
| 3: todos os aparelhos saem                             | a outra sessão chama `/auth/me` → `401`                                                                                                                                                                                                                                                                                                                   | db   |
| 3: links pendentes morrem                              | confirmar a nova senha e a verificação com tokens emitidos antes → `400 invalid_token`                                                                                                                                                                                                                                                                    | db   |
| 3: conta não volta                                     | login com o e-mail antigo → `401`; com `deleted-<id>@invalid` e `!` → `401`; pedido de nova senha para os dois → `202` e nenhum e-mail                                                                                                                                                                                                                    | db   |
| 3: e-mail livre (Em aberto 3)                          | cadastro com o e-mail antigo depois da exclusão → `201`, `id` novo, papel pode ser outro                                                                                                                                                                                                                                                                  | db   |
| Aviso por e-mail (decisão 6)                           | `mailsTo(app, emailAntigo)` tem 1 mensagem sem `http`, com o `SUPPORT_EMAIL` do ambiente de teste; falha do `send` só loga                                                                                                                                                                                                                                | db   |
| E-mail lido sob a trava (achado 10)                    | `gateNextHash` segura o hash da exclusão; `UPDATE users SET email` direto; soltar → `204`, aviso vai para o e-mail novo e os `clear` usam o novo                                                                                                                                                                                                          | db   |
| Senha errada                                           | `403 invalid_credentials`; nada muda; conta continua logada                                                                                                                                                                                                                                                                                               | db   |
| 11: limite                                             | 5 senhas erradas → 6ª `429` com `Retry-After`, sem calcular hash (spy no `hashLimiter.run`); `503` (gate do hash) não gasta vaga                                                                                                                                                                                                                          | db   |
| 5.3/8: carga ativa bloqueia, por papel e status        | `insertLoad` em cada par (papel, status) da tabela da decisão 7 → `409` com `{ code: "active_load", loadStatus: <status> }` e nada muda; `closed` e `payment_expired` → `204` e a carga intacta com `shipper_id`/`driver_id` iguais                                                                                                                       | db   |
| `409` limpa o limite                                   | depois do `409`, `throttleRow("delete_account_email")` não existe                                                                                                                                                                                                                                                                                         | db   |
| Corrida nova senha × exclusão (achado 8)               | (a) `gateNextHash` segura o hash da exclusão; nova senha por link conclui; soltar → exclusão `403`, conta viva. (b) `gateNextHash` segura o hash do `confirm` (depois do `findValid`); exclusão conclui; soltar → `400 invalid_token` (sem o filtro seria `500` do trigger)                                                                               | db   |
| Corrida verificação × exclusão (achado 8)              | `vi.spyOn(emailTokens, "findValid")` que chama a rota de exclusão e só então devolve o id real → `confirm` da verificação `400 invalid_token`; `users` segue com os valores da decisão 2                                                                                                                                                                  | db   |
| Corrida login × exclusão (achado 8)                    | `gateNextHash` segura o `verifyPassword` do login real; exclusão conclui; soltar → login `401` e 0 sessões do usuário                                                                                                                                                                                                                                     | db   |
| Corrida `issue` × exclusão                             | `issue` depois da exclusão → `null`, nenhuma linha em `email_tokens`                                                                                                                                                                                                                                                                                      | db   |
| Duas exclusões simultâneas                             | `Promise.all` de duas → uma `204`, outra `401`                                                                                                                                                                                                                                                                                                            | db   |
| Falha no meio da transação                             | `vi.spyOn(service, "anonymize")` rejeita → `500`; sessões, tokens e `users` intactos                                                                                                                                                                                                                                                                      | db   |
| Filtro do `SessionService.find` (achado 12)            | sessão criada antes; `anonymize(tx, id)` chamado direto (sem apagar sessões) → `/auth/me` com aquela sessão `401`                                                                                                                                                                                                                                         | db   |
| Acesso                                                 | sem token → `401` (já coberto pelo `app.routes.int-spec.ts`); embarcador e motorista → `204`                                                                                                                                                                                                                                                              | db   |
| Corpo                                                  | sem `password`, vazio, 129 caracteres, `text/plain` → `400`/`415`                                                                                                                                                                                                                                                                                         | db   |
| Banco: anonimização obrigatória                        | `UPDATE users SET deleted_at = now()` sem anonimizar → `users_deleted_anonymized`; para cada coluna `anonymized` do inventário, esquecida uma por vez → falha                                                                                                                                                                                             | db   |
| Banco: conta excluída congelada                        | qualquer `UPDATE` em linha excluída (inclusive `deleted_at = NULL`) → `users_deleted_final`; `DELETE` da linha sem FKs continua permitido                                                                                                                                                                                                                 | db   |
| Banco: nada novo aponta para conta excluída (achado 7) | `INSERT` em `sessions` e `email_tokens` para conta excluída → `sessions_user_active` / `email_tokens_user_active`; para id inexistente → `23503` da FK; para conta ativa → aceito. Corrida: transação aberta com o `FOR UPDATE` da exclusão; `INSERT` de sessão em outra conexão espera; commit da exclusão → o `INSERT` falha com `sessions_user_active` | db   |
| Banco: inventário completo (achado 9)                  | colunas de `users` e FKs para `users` = chaves de `ACCOUNT_DELETION_INVENTORY`; `guard: true` ⇒ trigger `assert_user_active` na tabela (`pg_trigger`)                                                                                                                                                                                                     | db   |
| Banco: escopo novo                                     | `THROTTLE_SCOPES` = chaves de `THROTTLE_RULES` (teste existente pega a falta); `insert` com `delete_account_email` aceito                                                                                                                                                                                                                                 | db   |
| Valores usados em regra                                | cada status de `ACTIVE_LOAD_STATUSES_BY_ROLE` existe em `loads.status.enumValues` (unit) e bloqueia (db, acima)                                                                                                                                                                                                                                           | unit |
| `ApiError` com `active_load`                           | schema aceita `{ code, loadStatus }` válido; recusa sem `loadStatus`, com status fora da lista ou campo extra; o filtro passa a variante                                                                                                                                                                                                                  | unit |
| `SUPPORT_EMAIL`                                        | ausente em `development` aceito; ausente em `production` → `assertDeployable` lança; e-mail inválido recusado no schema                                                                                                                                                                                                                                   | unit |
| Texto do aviso                                         | data em `America/Sao_Paulo` (01:00 UTC → dia anterior), sem hora, sem papel, sem `http`, sem token; com `SUPPORT_EMAIL` cita o endereço, sem ele usa o texto fixo                                                                                                                                                                                         | unit |
| Log sem dado pessoal                                   | falha do `clear` pós-commit e do `send`: log tem o contexto e não tem o e-mail                                                                                                                                                                                                                                                                            | db   |

## Em aberto

Nenhum item bloqueia. Padrões escolhidos sob a pré-aprovação do usuário:

1. **Reautenticação por senha** (e não sessão recente): a senha atual no corpo. Sessão de 30 dias
   deslizantes não prova presença; "sessão recente" exigiria coluna nova e sair/entrar.
2. **`delete_account_email`: 5 tentativas por 60 min** por e-mail `[A CONFIRMAR]`, mesma ordem de
   grandeza do `login_email_ip` (10/15 min), mais fechado porque quem chega aqui já tem uma sessão.
3. **Mesmo e-mail pode se cadastrar de novo, na hora.** Guardar o e-mail (ou um hash dele) para
   impedir seria manter dado pessoal sem necessidade (regra 3), e não impede nada que outro e-mail não
   faça. A proteção contra abuso é por CPF e banimento (0016 e plano de banimento), que guardam o que
   precisam com base legal própria (decisão 8). A conta nova não herda nada da antiga.
4. **Cargas antigas mantidas sem mexer** (endereços, coordenadas, códigos) por 5 anos depois do fim da
   carga, depois tratadas pelo 0017 (decisão 7); pontos brutos até os 90 dias da regra 6.3. Prazos e
   bases legais `[A CONFIRMAR]` na consulta jurídica e contábil (item 6 do 0001).
5. **E-mail de aviso depois da exclusão:** sim, só com a data, sem link, com `SUPPORT_EMAIL` `[A
   CONFIRMAR]`.
6. **`terms_acceptances`: 5 anos** depois da exclusão (decisão do usuário no 0003, `[A CONFIRMAR]`
   jurídico); o expurgo é do 0017.
7. **Saldo e crédito:** contrato da decisão 8 (avisar e exigir `acknowledgeBalanceLoss`; saque em
   andamento bloqueia), aplicado no 0011 e no 0016. Pix atrasado ou duplicado de conta excluída é
   devolvido, não vira crédito (0010/0011) `[A CONFIRMAR]` junto com o item de 4.2.
8. **Embarcador com Pix aguardando pagamento é bloqueado** (até 30 min), em vez de expirar a carga na
   hora: expirar à força pediria a regra de pagamento atrasado (4.2), que não existe no MVP.
9. **Rota `POST /auth/account/delete`** no lugar do `DELETE /account` do 0003 (decisão 1).
10. **Senha errada → `403 invalid_credentials`** (não `401`), para o app não deslogar quem errou a senha.
11. **Motorista em rastreio espera até 96 h** (ou manda o canhoto) para excluir: o prazo é o da regra
    6.4 `[A CONFIRMAR]`; se ele mudar, muda a tabela da decisão 7.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

### Lente: security-privacy (com achados rotulados [testability] e [workaround]) — 2026-12-05

Conferido e sem achado: reautenticação por senha com `delete_account_email` (5/h; a sessão roubada
ganha no máximo 5 palpites/h além dos do login), ordem de travas (`users` primeiro), corridas com login
(o `FOR SHARE` do login já compara `password_hash`, que vira `'!'`), `issue`, nova senha e duas
exclusões; filtros `deleted_at IS NULL` cobrem todas as leituras e escritas de `users` hoje
(`grep from(users)|update(users)|innerJoin(users)` em `apps/api/src`: 8 pontos, todos na tabela da
decisão 4); nada de e-mail ou id em log de requisição (só `describeError`).

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidência                                                                                                                                       | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                               | Decisão                                                                                                                                                              |
| --- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | A linha fica **pseudonimizada, não anonimizada**: o `id` continua ligado a cargas (endereços e coordenadas, que para embarcador pessoa física podem ser a casa dele; pontos do motorista por 90 dias), a `terms_acceptances` (`accepted_at` = `users.created_at`) e a e-mails guardados pelo provedor: o de verificação diz papel e data do cadastro, e o aviso de exclusão diz papel e data e hora exatas (= `deleted_at`). A contraparte da carga também sabe quem era. LGPD art. 12 e 13: dado pseudonimizado continua pessoal. "Nada de dado pessoal sobra na conta" e "as datas não identificam ninguém sozinhas" prometem mais do que entregam. | Objetivo (l. 24-28), decisão 2 (l. 119-121), decisão 6; `email-verification.service.ts:59-61` e `emailVerificationMail(user.email, link, user)` | Trocar o texto (Objetivo, tela do 0009, termos do 0018) para "dados da conta apagados; registros de cargas e dinheiro ficam ligados a um identificador interno por N anos, por obrigação legal". Pôr **base legal e prazo por linha** do inventário (art. 16). Contrato para o 0017: ao fim da retenção, a carga de conta excluída perde endereços (ou arredonda as coordenadas) ou é apagada. No aviso por e-mail, mandar só a data (sem hora nem papel). | aceito → Objetivo (pseudonimização), decisão 2, decisão 7 (contrato do 0017), decisão 10 (texto), decisão 11 (base e prazo por linha), decisão 6 (só a data)         |
| 2   | média | O inventário não lista **terceiros nem o aparelho**. Faltam: provedor de e-mail (logs e listas de supressão), PSP (o 0010 recebe nome e CPF/CNPJ de quem pagou o Pix), SDK de erro/analytics futuros, e o art. 18 §6 (avisar da eliminação os agentes com quem o dado foi compartilhado). No app, a decisão 10 só apaga o token: ficam o cache de consultas com o e-mail e, a partir do 0013/0014, a fila offline de pontos e fotos de canhoto.                                                                                                                                                                                                       | Decisão 10 (l. 303), decisão 11 (tabela, l. 310-325)                                                                                            | Acrescentar ao inventário as linhas "Provedor de e-mail", "PSP (pagador do Pix)" e "Aparelho (armazenamento local)", cada uma com o plano dono. O contrato do 0009 passa a ser "no `204`, apagar **todo** o armazenamento local do usuário (token, cache, filas)". Na STACK.md, regra: todo plano que cria coluna com dado pessoal, FK para `users` ou envio para terceiro acrescenta sua linha ao inventário.                                             | aceito → decisão 11 (linhas provedor de e-mail, PSP com art. 18 §6, aparelho; regra do inventário na STACK.md), decisão 10 (`clearLocalUserData`)                    |
| 3   | média | **Backup ressuscita conta excluída.** Restaurar um snapshot anterior à exclusão traz de volta e-mail e hash, e o login volta a funcionar. "Ficam até o prazo do backup" só fala da retenção, não da restauração. Além disso, não fica nenhum registro durável de que o pedido do titular foi atendido, fora o próprio `deleted_at` (que some junto num restore).                                                                                                                                                                                                                                                                                      | Decisão 11, linha "Backups"; fora de escopo (l. 57-58)                                                                                          | Depois do commit, logar `account deleted` com **só o uuid**, que sozinho não identifica ninguém (melhor esforço, como o `clear`). Contrato para o plano do deploy: o runbook de restauração reaplica `anonymize` aos ids excluídos depois do ponto restaurado. Registrar isso na linha "Backups".                                                                                                                                                          | aceito → decisão 3 passo 5 (log `account deleted <uuid>`), decisão 11 (Backups, restauração; logs ≥ backups), `docs/MVP.md`                                          |
| 4   | média | `payment_expired` não bloqueia, mas a regra 4.2 transforma Pix atrasado ou duplicado em **crédito**. Se o embarcador excluiu a conta, nasce crédito numa conta que ninguém usa: é dinheiro de terceiro guardado (risco 14.3), e o dado do pagador chega pelo PSP. A decisão 8 não cobre esse caso.                                                                                                                                                                                                                                                                                                                                                    | Decisão 7 (l. 254), decisão 8; REGRAS 4.2, 14.3                                                                                                 | Pôr no contrato do 0010 e do 0011: pagamento atrasado ou duplicado de conta excluída é **devolvido** pelo Pix (não vira crédito) e registrado como lançamento. A cobrança no PSP vence junto com os 30 min da carga.                                                                                                                                                                                                                                       | aceito → decisão 8 (Pix atrasado/duplicado de conta excluída é devolvido, contrato do 0010/0011), Em aberto 7                                                        |
| 5   | média | O texto do `409` está errado para o embarcador em `tracking`: ele **não pode cancelar** (5.5), mas pode "Encerrar carga" (6.4). O motorista em `tracking` só sai mandando o canhoto ou pelo prazo de 96 h (6.4). Para a loja (Apple 5.1.1(v), Google Play), o bloqueio é defensável se cada caso tiver uma ação no próprio app e um prazo máximo; o texto atual manda "cancelar" quem não pode cancelar.                                                                                                                                                                                                                                              | Decisão 7, tabela (l. 251-252); REGRAS 5.5, 5.6, 6.4                                                                                            | Texto por (papel, status), não por papel: `awaiting_payment` → até 30 min; `paid`/`linked` → cancelar (ou, para o motorista, desistir); `tracking` → embarcador "Encerrar carga", motorista "envie o canhoto; no máximo 96 h". O `409` traz o status que bloqueia (ou o app consulta a carga ativa) para a tela escolher o texto. Testar cada par.                                                                                                         | aceito → decisão 1 (`loadStatus` no `409`), decisão 7 (tabela por papel e status com ação e prazo), Plano de testes, Em aberto 11                                    |
| 6   | média | O aviso diz "responda a este e-mail ou fale com o suporte", mas nenhum dos dois canais existe para quem excluiu: `MailMessage` não tem From nem Reply-To monitorado, e o suporte da regra 12 é um chat dentro do app, que exige conta.                                                                                                                                                                                                                                                                                                                                                                                                                | Decisão 6 (l. 225-226); `mail/mailer.ts:2-6`; REGRAS 12                                                                                         | Endereço de suporte em configuração (`SUPPORT_EMAIL`), citado no texto e usado como Reply-To quando entrar o provedor real. Texto honesto: "não dá para reativar; se não foi você, troque a senha do seu e-mail e nos avise em <endereço>".                                                                                                                                                                                                                | aceito → decisão 6 (`SUPPORT_EMAIL`, texto sem "responda"), `env.ts`/`assertDeployable`, `docs/MVP.md`; Reply-To no plano do provedor (Fora de escopo)               |
| 7   | média | [workaround] A decisão 9 (`FOR SHARE` antes de criar vínculo) é uma convenção escrita na STACK.md, mas o projeto garante invariantes no próprio banco. Hoje nada impede `INSERT` em `sessions`, `email_tokens`, `loads` (`shipper_id`/`driver_id`) ou `load_codes.used_by` apontando para conta excluída: basta um plano futuro esquecer a regra.                                                                                                                                                                                                                                                                                                     | `schema.ts:17-21` (invariantes no banco); decisão 9                                                                                             | Criar a função `assert_user_active()`: `BEFORE INSERT` (e `UPDATE OF driver_id`/`used_by`), faz `SELECT 1 FROM users WHERE id = NEW.<col> AND deleted_at IS NULL FOR SHARE` e, sem linha, chama `reject_change`. O `FOR SHARE` conflita com o `FOR UPDATE` da exclusão, então a corrida continua resolvida. Custo: uma migration custom e um teste por tabela. Com isso, a convenção vira só uma explicação.                                               | aceito → decisão 2 (`assert_user_active` com `FOR SHARE` em `sessions` e `email_tokens`, justificativa), decisão 9 (contrato de `loads`/`load_codes` para 0010/0011) |
| 8   | média | [testability] A "ordem inversa" da corrida nova senha × exclusão **não prova** o filtro de `updatePassword`: a exclusão apaga os tokens, então `findValid` já devolve `null` e a resposta é `400` antes do `UPDATE`. O teste passa com ou sem o filtro. O mesmo vale para `markVerified`, e a corrida verificação × exclusão, descrita na decisão 4, nem aparece no plano de testes. A corrida login × exclusão usa uma transação manual, não o código real do login.                                                                                                                                                                                 | `password-reset.service.ts:118-119`, `email-verification.service.ts:90-92`; Plano de testes (l. 375-376)                                        | Nova senha: `gateNextHash` no hash do `confirm` (que roda depois do `findValid`); excluir a conta enquanto ele espera; soltar → `400 invalid_token` (sem o filtro, seria `500` do trigger). Verificação: `vi.spyOn(emailTokens, "findValid")` que exclui a conta antes de devolver o id → `400`. Login: `gateNextHash` no `verifyPassword` do login real, a exclusão conclui, soltar → `401`.                                                              | aceito → decisão 4 (corridas), Plano de testes (nova senha com gate no `confirm`, verificação com spy no `findValid`, login com gate no hash real)                   |
| 9   | média | [testability] Nada verifica o inventário de forma automática: uma FK nova para `users` ou uma coluna nova em `users` com dado pessoal entra sem decisão, e o check `users_deleted_anonymized` não é atualizado.                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decisão 11; `schema.int-spec.ts`                                                                                                                | No `schema.int-spec.ts`, ler do `information_schema` as FKs que apontam para `users.id` e as colunas de `users`, e comparar com um mapa exportado (por exemplo `ACCOUNT_DELETION_INVENTORY`: coluna → "mantida", "anonimizada" ou "apagada"). Item novo falha até alguém declarar o destino. O teste do check percorre as colunas marcadas como "anonimizada".                                                                                             | aceito → decisão 11 (`ACCOUNT_DELETION_INVENTORY` e teste no `schema.int-spec.ts`, inclusive `guard`)                                                                |
| 10  | baixa | `delete` usa o e-mail do snapshot do guard (`AuthUser`) para limpar os limites e mandar o aviso. Se a troca de e-mail prevista na STACK.md acontecer entre o guard e a trava, o aviso vai para o endereço errado e os limites do endereço atual ficam.                                                                                                                                                                                                                                                                                                                                                                                                | `STACK.md:129-132`; decisão 3                                                                                                                   | Ler `email` no `SELECT … FOR UPDATE` do passo 4.1 e usar esse valor.                                                                                                                                                                                                                                                                                                                                                                                       | aceito → decisão 3 passo 4.1 (`email` lido sob `FOR UPDATE`), Plano de testes                                                                                        |
| 11  | baixa | Um `POST` de pedido de verificação em voo (guard passou antes da exclusão) faz `throttle.hit("verify_request_email", e-mail antigo)` depois do `clear` pós-commit. A linha (HMAC) dura até 60 min e pode limitar a conta nova criada com o mesmo e-mail.                                                                                                                                                                                                                                                                                                                                                                                              | `email-verification.service.ts:55-56`                                                                                                           | Aceitar e documentar na decisão 3, ou fazer o `hit` só quando a conta ainda existe.                                                                                                                                                                                                                                                                                                                                                                        | aceito (documentar) → decisão 3, "Limitação aceita"; inventário (exceção na linha de throttles)                                                                      |
| 12  | baixa | [testability] Nenhum teste prova o filtro de `SessionService.find`, porque as sessões já foram apagadas. E o teste unit de `ACTIVE_LOAD_STATUSES_BY_ROLE` depende de `LOAD_STATUSES`, que não é exportado.                                                                                                                                                                                                                                                                                                                                                                                                                                            | `session.service.ts:52`; `schema.ts:195`                                                                                                        | Inserir direto uma sessão para uma conta excluída (hoje é possível) → `/auth/me` `401`. Usar `loads.status.enumValues` no teste.                                                                                                                                                                                                                                                                                                                           | aceito → Plano de testes (`anonymize` direto, já que o trigger impede inserir sessão), decisão 7 (`loads.status.enumValues`)                                         |

## Decisões do usuário

- 2026-12-05: todos os portões (A a D) pré-aprovados pelo usuário para este plano; alvo de até ~900
  linhas no PR. Os itens de "Em aberto" são os padrões escolhidos.
- 2026-12-05 (consolidação, portão B pré-aprovado): os 9 achados médios e os 3 baixos da lente
  security-privacy aceitos. O que mudou: o plano diz "pseudonimização", com base legal e prazo por linha
  do inventário e contrato para o 0017 tratar cargas no fim da retenção; aviso por e-mail só com a data;
  inventário ganha provedor de e-mail, PSP (art. 18 §6) e aparelho, e a tela do 0009 apaga todo o
  armazenamento local; log `account deleted <uuid>` e roteiro de restauração nos pré-requisitos do
  deploy (`docs/MVP.md`); Pix atrasado de embarcador excluído é devolvido, não vira crédito (0010/0011);
  `409 active_load` traz `loadStatus` e a tela tem texto, ação e prazo por papel e status;
  `SUPPORT_EMAIL` opcional em dev e exigido em produção pelo `assertDeployable`; trigger
  `assert_user_active()` com `FOR SHARE` em `sessions` e `email_tokens` agora (contrato para `loads` e
  `load_codes` no 0010/0011); testes de corrida com `gateNextHash` e spy no `findValid` (inclui
  verificação × exclusão); teste de inventário contra o banco. Teto do PR sobe para ~1.100 linhas, em
  três commits ("Divisão"). Status → `aprovado`.

## Implementação

Feita em 2026-12-05 pelo feature-implementer, na branch `feat/account-deletion`, sem commit. Três
commits separáveis, como em "Divisão" (as versões intermediárias dos arquivos que mudam em mais de um
commit ficaram no scratchpad da sessão, `0008-commit1/` e `0008-commit2/`).

**Commit 1 — `feat(api): guard account-dependent flows against deleted users`**

- `apps/api/src/db/schema.ts`: `users.deletedAt`, check `users_deleted_anonymized`, escopo
  `delete_account_email` em `THROTTLE_SCOPES`, cabeçalho citando `0008_account_deletion_guards.sql`.
- `apps/api/drizzle/0007_account_deletion.sql` (gerado; `SET LOCAL lock_timeout = '5s'` acrescentado no
  topo), `0008_account_deletion_guards.sql` (custom), `meta/0007_snapshot.json`, `meta/0008_snapshot.json`,
  `meta/_journal.json` (só entradas novas).
- `apps/api/src/auth/auth.constants.ts`: `THROTTLE_RULES.delete_account_email` (5 / 60 min).
- `auth.service.ts` (login com `deleted_at IS NULL` na busca e no `FOR SHARE`), `session.service.ts`,
  `email-token.service.ts` (`issue` → `string | null`), `password-reset.service.ts`,
  `email-verification.service.ts` (filtros da decisão 4; sem `throw "user not found"`).
- Testes: `schema.int-spec.ts` (check, coluna esquecida uma a uma, `users_deleted_final`, `DELETE`
  permitido, `assert_user_active` em `sessions` e `email_tokens`, FK `23503`, corrida com duas
  conexões e espera conferida em `pg_stat_activity`, escopo novo), `email-token.int-spec.ts`,
  `password-reset.int-spec.ts`, `email-verification.int-spec.ts`; `test/auth-fixtures.ts` com
  `issueEmailToken`, `ANONYMIZED_USER` e `markAccountDeleted`.

**Commit 2 — `feat(api): declare the account deletion inventory and SUPPORT_EMAIL`**

- `apps/api/src/auth/account-deletion.inventory.ts`; `schema.int-spec.ts` (teste do inventário:
  colunas, FKs e triggers `assert_user_active` × `guard`; o teste "coluna esquecida" passa a percorrer
  as colunas `anonymized` do inventário).
- `apps/api/src/config/env.ts` (`SUPPORT_EMAIL`, trava no `assertDeployable`), `env.spec.ts`,
  `apps/api/.env.example`, `apps/api/vitest.integration.config.ts` (`SUPPORT_EMAIL` sintético).
- `apps/api/src/auth/auth.constants.ts` (`ACTIVE_LOAD_STATUSES_BY_ROLE`) e `auth.constants.spec.ts`.
- `packages/shared/src/auth.ts` (`accountDeletionRequestSchema`, `ACCOUNT_DELETION_BLOCKING_STATUSES`),
  `errors.ts` (`active_load` com `loadStatus`), `auth.test.ts`, `errors.test.ts`;
  `apps/api/src/common/safe-exception.filter.spec.ts`.

**Commit 3 — `feat(api): add account deletion endpoint`**

- `apps/api/src/auth/refund-on-capacity.ts` (extraído) e `auth.service.ts` usando-o;
  `account-deletion.service.ts`, `account.controller.ts`, `account-deletion.mail.ts`,
  `account-deletion.mail.spec.ts`, `auth.module.ts`, `account-deletion.int-spec.ts` (37 testes);
  `test/auth-fixtures.ts` (`insertLoad`, `userRow`).
- `docs/STACK.md` ("Exclusão de conta" com inventário, regra do inventário, contratos das decisões 8,
  9 e 10, restauração; escopo novo; `active_load`; `SUPPORT_EMAIL`; `refundOnCapacity`),
  `docs/MVP.md` (pré-requisitos: `SUPPORT_EMAIL` monitorado, roteiro de restauração, logs ≥ backups).

**Comandos e resultado (estado final):** `pnpm format` (ok), `pnpm check` (ok: shared 76 testes, api
222), `pnpm db:migrate` (0007 e 0008 aplicadas no banco de dev, que só tem usuários sintéticos),
`pnpm test:db` 3 vezes seguidas (317 testes, todas verdes), scripts de CI de migration: in-sync ("No
schema changes"; o aviso de arquivos soltos é só porque 0007/0008 ainda não estão commitados, e o
`db:generate` não criou nada novo), journal ("Everything's fine"), append-only (nenhuma migration
commitada alterada) e applied (9 = 9). Estados intermediários conferidos aplicando as versões salvas
sobre a `HEAD`: commit 1 sozinho (`pnpm lint`, `pnpm check`, `pnpm test:db` com 277 testes, in-sync)
e commits 1+2 (`pnpm lint`, `pnpm check`, `pnpm test:db` com 280 testes). Mutações conferidas: sem o
filtro `deleted_at IS NULL` nos `UPDATE` da nova senha e da verificação, 4 testes de corrida falham
(`500` do trigger em vez de `400`); sem o `FOR SHARE` no `assert_user_active`, o teste da corrida em
`schema.int-spec.ts` falha. Postgres já estava ligado e continua ligado.

**Desvios do plano:**

1. **`deleted-<id>@invalid` não passa no `emailSchema`** (o `z.email()` exige ponto no domínio), então
   pela API o login e o pedido de nova senha com esse endereço respondem `400 invalid_body` no pipe,
   e não `401`/`202` como no Plano de testes. Os testes conferem o `400` por HTTP e provam os filtros
   chamando `AuthService.login` (→ `401`) e `PasswordResetService.request` (nenhum e-mail, nenhum
   token) direto.
2. **`active_load` com campo extra vira `409 { code: "bad_request" }`, não `internal_error`:** o
   `SafeExceptionFilter` troca um corpo inválido pelo código padrão do status (`< 500` →
   `bad_request`), e o plano diz para não mexer nele. O teste confere isso e que o campo não vaza.
3. **`apps/api/vitest.integration.config.ts`** (fora da tabela "Arquivos") ganhou
   `SUPPORT_EMAIL: "suporte@example.com"`, necessário para o teste "com o `SUPPORT_EMAIL` do ambiente
   de teste".
4. **Helpers a mais em `test/auth-fixtures.ts`:** `issueEmailToken` (o `issue` agora devolve
   `string | null`), `ANONYMIZED_USER` e `markAccountDeleted` (os testes do commit 1 precisam de uma
   conta excluída antes de existir o serviço).
5. **Testes a mais no commit 1:** em `password-reset.int-spec.ts` e `email-verification.int-spec.ts`,
   corridas que anonimizam só a linha de `users` (o token fica), para provar o filtro do `UPDATE`
   sem depender do serviço; e `sendVerificationLink` com a conta excluída antes do `issue`.
6. **`assertDeployable`:** a trava do `SUPPORT_EMAIL` fica entre a dos termos e a do provedor de
   e-mail, para ser testável (hoje `MAIL_TRANSPORT` só aceita `console`/`memory`, que produção sempre
   recusa).
7. **No `409`, o `clear("delete_account_email")` usa o e-mail da sessão** (a mesma chave do `hit`); os
   `clear` depois do commit usam o e-mail lido sob a trava, como o plano manda.
8. **Comentário do `0008_account_deletion_guards.sql`:** "see the plan" trocado por uma explicação
   curta do `FOR SHARE` (o SQL é o do plano).

## Auditoria

2026-12-05, implementation-auditor, sobre a árvore não commitada da `feat/account-deletion`.
Verificação própria: `pnpm check` (ok) e `pnpm test:db` (10 arquivos, 317 testes, verdes); só o banco
descartável `rastreio_test` foi recriado, o de dev não foi tocado.

### Completude

Item a item contra "Arquivos" e "Plano de testes": **tudo o que foi planejado está feito.**

- Produção: `schema.ts` (coluna, check, escopo, cabeçalho), `0007` (gerada + `SET LOCAL lock_timeout`),
  `0008` (custom, SQL igual ao do plano), `env.ts`/`assertDeployable`/`.env.example`,
  `auth.constants.ts`, `account-deletion.inventory.ts` (igual ao do plano), `refund-on-capacity.ts`
  (extraído; `AuthService` usa), `account-deletion.service.ts`, `account.controller.ts`,
  `account-deletion.mail.ts`, `auth.module.ts` (exporta o serviço), e todos os pontos da decisão 4
  (`issue`, `request`, `sendResetLink`, `updatePassword`, `sendVerificationLink`, `markVerified`, login
  nas duas leituras, `SessionService.find`). `shared`: schema do pedido, lista de status, variante
  `active_load` e `OTHER_CODES`.
- **Filtro `deleted_at IS NULL` em toda leitura/escrita de `users`:** `grep` de `from(users)`,
  `update(users)`, `innerJoin(users` e SQL cru com `users` em `apps/api/src` (fora testes): 11 pontos,
  todos filtrados, exceto o `insert` do cadastro (não precisa: o e-mail `deleted-…@invalid` não passa no
  `emailSchema` e é único por id). Nenhuma consulta crua a `users` fora do Drizzle.
- Testes: cada linha do "Plano de testes" tem teste correspondente (conferido por nome e corpo em
  `account-deletion.int-spec.ts`, `schema.int-spec.ts`, `*.spec.ts`). Destaques: o teste feliz é
  dirigido pelo inventário (exige ao menos uma linha em cada FK antes de excluir, então uma FK nova sem
  dado de teste quebra o teste e não passa em silêncio); o teste do inventário compara colunas, FKs **e
  o argumento** de cada `assert_user_active` (via `pg_get_triggerdef`) com o mapa.
- Fora do plano, e justificado na seção "Desvios": `vitest.integration.config.ts` (`SUPPORT_EMAIL`
  sintético) e helpers em `auth-fixtures.ts`. Nada mais.
- Docs: `STACK.md` cobre rota, ordem, banco, contratos das decisões 8, 9 e 10, inventário com base e
  prazo, regra do inventário, restauração, escopo novo, `active_load`, `SUPPORT_EMAIL` e
  `refundOnCapacity`; `MVP.md` tem os três pré-requisitos de deploy. Única defasagem: o "Plano de
  testes" ainda diz `401`/`202` para `deleted-<id>@invalid` e `internal_error` para `active_load` com
  campo extra; os dois desvios estão registrados em "Desvios" (suficiente).
- **Desvios avaliados:** (1) `deleted-…@invalid` → `400 invalid_body` no login e no pedido de nova
  senha: **aceitável e até melhor**. O `400` vem do pipe para qualquer domínio sem ponto, então não diz
  nada sobre a existência da conta; e impede que alguém cadastre um e-mail com cara de pseudônimo. Os
  filtros continuam provados chamando os serviços direto (defesa em profundidade, se o `emailSchema`
  um dia aceitar domínio sem ponto). (2) `active_load` com campo extra → `409 bad_request`: coerente com
  o filtro (`< 500` → código padrão do status) e o teste prova que o campo não vaza. (6) ordem no
  `assertDeployable`: só testabilidade. (7) `clear` do `409` com o e-mail da sessão: é a mesma chave do
  `hit`, correto.

### Edge cases

| Caso                                                             | Resultado                              | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assert_user_active` em corrida com a exclusão                   | **trata**                              | `FOR SHARE` conflita com o `FOR UPDATE`; em READ COMMITTED o `SELECT … FOR SHARE` relê a versão nova (EvalPlanQual) e recusa. Teste de duas conexões com espera conferida em `pg_stat_activity`; mutação sem `FOR SHARE` falha (relatado na Implementação). Em REPEATABLE READ viraria erro de serialização: falha segura.                                                                                                                                                                                                       |
| Ordem de travas / deadlock                                       | **trata**                              | Trigger é `BEFORE INSERT`: `users` é travada antes da linha nova de `sessions`/`email_tokens`; exclusão, login, `issue` e `confirm` começam por `users`. O `touch` de sessão do guard trava só `sessions` (a FK não é rechecada sem mudar a chave): a exclusão espera, sem ciclo.                                                                                                                                                                                                                                                |
| `assert_user_active` com nome de coluna errado ou sem argumento  | **falha de forma segura (pelo teste)** | `to_jsonb(NEW) ->> 'coluna_inexistente'` é `NULL` e o trigger **deixa passar em silêncio**; o que pega é o teste do inventário, que extrai o argumento e compara com `<tabela>.<coluna>` da FK. Os eventos (`INSERT` vs `UPDATE OF driver_id`) não são conferidos: responsabilidade do 0010/0011.                                                                                                                                                                                                                                |
| Carga criada em corrida com a exclusão                           | **quebra no futuro, documentado**      | O `FOR UPDATE` conflita com o `FOR KEY SHARE` da FK; se a exclusão trava primeiro, a FK espera e depois passa (a chave não muda) e a carga nasce para conta excluída. Nenhuma rota escreve `loads` hoje; o contrato da decisão 9 manda o trigger no 0010/0011.                                                                                                                                                                                                                                                                   |
| Duas exclusões simultâneas                                       | **trata**                              | Teste `Promise.all` → `[204, 401]`; o segundo vê `deleted_at` no passo 2 ou no `FOR UPDATE`.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Resposta `204` perdida na rede e o app repete                    | **falha de forma segura**              | Repetição → `401` (sessão já apagada); nada muda no banco. O app (0009) vai ao login, onde o login dá `401`: UX confusa, mas sem dano. Cabe ao 0009 tratar `401` logo depois de um envio de exclusão como "provavelmente excluída".                                                                                                                                                                                                                                                                                              |
| Pedido que encontra a conta já excluída (`gone`) depois do `hit` | **falha de forma segura, com resíduo** | O `hit("delete_account_email", e-mail antigo)` do pedido perdedor pode acontecer depois do `clear` do vencedor: 1 tentativa (HMAC, sem FK) fica até 60 min e conta contra uma conta nova com o mesmo e-mail que queira se excluir nessa hora. Mesma classe da "Limitação aceita" (achado 11), não citada. Impacto mínimo.                                                                                                                                                                                                        |
| Senha trocada durante o hash da exclusão                         | **trata**                              | Hash relido sob `FOR UPDATE`; teste com `gateNextHash` → `403`, conta viva, login com a senha nova `200`.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Exclusão durante o hash da nova senha / verificação / login      | **trata**                              | Três testes de corrida pelo código real; sem o filtro do `UPDATE`, `500` do trigger (mutação relatada).                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `issue` concorrente que trava antes da exclusão                  | **trata (não testado em corrida)**     | `FOR NO KEY UPDATE` conflita com `FOR UPDATE`; a exclusão espera e apaga o token. O teste cobre só o `issue` **depois** da exclusão (como o plano pediu).                                                                                                                                                                                                                                                                                                                                                                        |
| Falha no meio da transação                                       | **trata**                              | `anonymize` rejeitado → `500`, tudo intacto, sessão viva (teste).                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Falha de `clear` ou do envio depois do commit                    | **trata**                              | `204`, log só com contexto/`describeError` (testes provam ausência do e-mail no log).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Queda do processo entre o commit e o `logger.log`                | **quebra silenciosa (rara)**           | A linha `account deleted <uuid>` é o insumo do roteiro de restauração; se não sair, uma restauração posterior ressuscita a conta. O `deleted_at` no banco é durável até o restore. Janela de microssegundos; o roteiro de restauração (deploy) pode também cruzar com `deleted_at` de um snapshot mais novo.                                                                                                                                                                                                                     |
| Fuso do aviso                                                    | **trata**                              | `Intl` com `America/Sao_Paulo`; `deletedAt` vem do `now()` do banco; teste unit com 01:00 UTC → dia anterior.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Abuso do aviso: cadastrar o e-mail de outra pessoa e excluir     | **falha de forma segura**              | O cadastro não prova posse do e-mail, então dá para fazer o aviso "sua conta foi excluída" chegar a um terceiro. Limitado por `signup_ip` e o texto é inofensivo (sem link). Mesmo vetor já existe no e-mail de verificação.                                                                                                                                                                                                                                                                                                     |
| Corpo: vazio, 129 caracteres, `text/plain`, campos extras        | **trata**                              | `400`/`415` sem gastar tentativa (testes); campos extras ignorados (`z.object`, como no login).                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Migrations: `SET LOCAL lock_timeout` no migrator                 | **trata**                              | Conferido no `drizzle-orm/pg-core/dialect.js`: `migrate` roda todas as pendentes num só `session.transaction`, então `SET LOCAL` vale até o fim do lote, **inclusive para a 0008**. Se a 0008 rodasse sozinha (0007 aplicada num lote anterior), o `CREATE TRIGGER` em `users`/`sessions`/`email_tokens` (`SHARE ROW EXCLUSIVE`, bloqueia escritas) ficaria sem `lock_timeout`. Hoje impossível na prática: não há deploy e as duas entram juntas em qualquer banco novo. Fora de transação (psql), `SET LOCAL` só gera WARNING. |
| `0007`: `ADD CONSTRAINT` sem `NOT VALID`                         | **trata**                              | Tabelas pequenas, sem deploy público; todas as linhas existentes têm `deleted_at` nulo.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Determinismo dos testes                                          | **trata**                              | Corridas por `gateNextHash`/spy (sem `sleep`), e-mails e IPs únicos, espera em `pg_stat_activity` no teste de duas conexões; implementação rodou 3×, aqui mais 1× verde. Os testes de log usam spy em `Logger.prototype` com `vi.waitFor` para o envio em background.                                                                                                                                                                                                                                                            |
| Regras `[A CONFIRMAR]`                                           | **documentadas**                       | 5/60 min, 96 h do motorista, prazos do inventário, `SUPPORT_EMAIL`: valores em um só lugar (`THROTTLE_RULES`, tabela da STACK.md), fáceis de trocar.                                                                                                                                                                                                                                                                                                                                                                             |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                         | Agora ou depois                                                                                                                                                                                               |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) resíduo de `delete_account_email` no caminho `gone` (registrar como limitação aceita, junto do achado 11, ou fazer o `hit` depois de confirmar que a conta existe); (b) `[A CONFIRMAR]` jurídicos e de prazo resolvidos | Depois: (a) é 1 tentativa por até 60 min num caso de corrida; (b) depende da consulta jurídica do MVP                                                                                                         |
| Modelagem / design              | 9    | `assert_user_active` recusar coluna inexistente (`IF NOT (to_jsonb(NEW) ? TG_ARGV[0]) THEN RAISE`) em vez de passar em silêncio; o teste já cobre hoje                                                                      | Depois, na migration do 0010 (o primeiro a acrescentar trigger), com `CREATE OR REPLACE FUNCTION`                                                                                                             |
| Legibilidade                    | 9    | `Outcome` e `afterCommit` claros; o `login` ficou mais aninhado com o `refundOnCapacity` livre (poderia extrair `findAndVerify`)                                                                                            | Depois (cosmético)                                                                                                                                                                                            |
| Testes                          | 9    | corrida real `issue` antes da exclusão (token nasce e é apagado); o teste do inventário conferir também o evento dos triggers (`INSERT`/`UPDATE OF`)                                                                        | Depois: o primeiro é coberto pela ordem de travas já provada nos outros testes; o segundo só importa quando o 0010/0011 criarem triggers `UPDATE OF`                                                          |
| Escalabilidade                  | 9    | os 5 `clear` pós-commit são 5 idas ao banco (um `DELETE … WHERE (scope, key) IN …` resolveria); `findBlocker` com `OR` em duas colunas depende de `BitmapOr` (ok com os índices atuais)                                     | Depois: exclusão de conta é rara                                                                                                                                                                              |
| Segurança / privacidade         | 9    | durabilidade do registro `account deleted <uuid>` (sai só no log, depois do commit); aviso pode ir a terceiro via cadastro com e-mail alheio                                                                                | Depois: o primeiro no plano do deploy (roteiro de restauração pode cruzar com `deleted_at` do snapshot mais novo ou com uma tabela de auditoria do SUPERADMIN); o segundo no plano que exigir posse do e-mail |
| Manutenibilidade                | 9    | `SET LOCAL lock_timeout` próprio na 0008, para ela não depender de rodar no mesmo lote da 0007                                                                                                                              | Depois/nunca: as duas sempre rodam juntas (sem deploy); editar agora exigiria perguntar ao usuário, porque a 0008 já foi aplicada no dev (STACK.md). Fica a regra para as próximas migrations custom          |
| Documentação                    | 9    | "Plano de testes" ainda com `401`/`202` para `deleted-…@invalid` e `internal_error` no campo extra (os desvios explicam); limitação do caminho `gone` não citada                                                            | Depois (o registro em "Desvios" basta para a revisão)                                                                                                                                                         |

**Itens "agora": nenhum.** Não há bug nem lacuna que bloqueie o commit: tudo o que o plano pediu está
feito e provado por teste, e os pontos abaixo de 10 na tabela são resíduos raros, já cobertos por teste ou
dependentes de planos futuros.

## Testes manuais

2026-12-05, API compilada (`node apps/api/dist/main.js`) na porta 3999, com variáveis só na linha de
comando (`NODE_ENV=development`, `DATABASE_URL` do Postgres local, `MAIL_TRANSPORT=console`,
`SUPPORT_EMAIL=suporte@example.com`) e o processo rodando fora de `apps/api` (o `.env` não foi lido).
Usuário sintético `manual-<uuid>@example.com`, motorista:

| Passo                                                   | Resultado                                                                                                                                                                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/signup`                                     | `201`, sessão                                                                                                                                                                                                                 |
| `POST /auth/account/delete` com senha errada            | `403 {"code":"invalid_credentials"}`, `Cache-Control: no-store`                                                                                                                                                               |
| `POST /auth/account/delete` com a senha certa           | `204` sem corpo, `Cache-Control: no-store`                                                                                                                                                                                    |
| `GET /auth/me` com a sessão antiga                      | `401 {"code":"unauthorized"}`                                                                                                                                                                                                 |
| `POST /auth/login` com o e-mail e a senha antigos       | `401 {"code":"invalid_credentials"}`                                                                                                                                                                                          |
| `POST /auth/signup` com o mesmo e-mail, como embarcador | `201`, `id` novo, papel `shipper`                                                                                                                                                                                             |
| Linha no banco                                          | `email = deleted-<id>@invalid`, `password_hash = !`, papel `driver`, datas de verificação e troca nulas, `deleted_at` preenchido; 0 sessões, 0 tokens, 1 aceite dos termos mantido                                            |
| Log                                                     | `LOG [AccountDeletionService] account deleted <uuid>`; o `ConsoleMailer` mostrou o aviso para `m***@example.com` com "foi excluída em 05/12/2026" e "nos avise em suporte@example.com."; o e-mail completo não aparece no log |

Servidor parado depois (porta 3999 livre); Postgres continua ligado.
