# 0018 — Contas (app): excluir conta

- **Status:** commitado
- **Branch:** feat/delete-account (empilhada sobre `feat/account-settings`, o PR 2 do 0017; o PR aponta
  para ela até o 0017 entrar na `main`).
- **Regras:** 3 ("Excluir conta: permitido no próprio app/site. Dados pessoais são apagados ou
  anonimizados; registros financeiros obrigatórios são mantidos"), 2.5 (transparência: dizer o que
  acontece **antes** de agir), 11 (limite de tentativas: `429` com `Retry-After`, sem repetição
  automática), 2.6 e 13 (nada de senha ou e-mail em URL ou log; dado de uma conta nunca enviado como
  outra; "como excluir os dados"), 4.2, 5.5, 5.6 e 6.4 (o que destrava a carga ativa, e em quanto
  tempo), 1 (site e app com o mesmo código). Contratos herdados: plano 0008 (API: decisões 1, 7, 10 e
  11), plano 0009 (decisões 8, 9 e 12), STACK.md "Exclusão de conta" (contrato da tela), "Contrato do
  `401` de uma ação autenticada" (0015/0017), "Escopo da conta" (0012/0017), "Limpeza local" e
  "Sincronização entre abas" (0013). Linha 0018 da "Divisão" do plano 0017.

## Objetivo

O motorista e o embarcador conseguem **excluir a própria conta no app e no site**, sozinhos, sabendo
antes o que acontece (regras 3 e 2.5; App Store 5.1.1(v) e Google Play exigem a exclusão dentro do
app):

- **Caminho curto e visível.** Em "Minha conta", abaixo de "Termos de uso e privacidade", o link
  **"Excluir conta"** (em vermelho) abre a tela "Excluir conta" (`/delete-account`). "Voltar" devolve a
  Minha conta.
- **Primeiro o que acontece, depois a senha** (contrato da tela, 0008 decisão 10). A tela diz, antes do
  campo:
  - "Ao excluir a conta:"
  - "Apagamos o seu e-mail e a sua senha, e você sai do Rastreio Fácil em todos os aparelhos."
  - "As cargas e os registros de pagamento ficam guardados pelo prazo exigido por lei, ligados a um
    código interno, e não ao seu e-mail."
  - "Não dá para desfazer. O seu e-mail fica livre para criar uma conta nova, do zero."
  - "Você recebe um e-mail avisando que a conta foi excluída."
  - "Para confirmar, digite a sua senha."
- **Um campo, um botão vermelho.** "Senha" e o botão **"Excluir conta"** ("Excluindo…" durante o
  envio), na cor de perigo. Nenhum diálogo a mais: a senha já é o passo deliberado (Em aberto 4).
- **Cada recusa diz o que fazer:**
  - senha errada → "Senha incorreta." (continua entrado, pode tentar de novo);
  - carga em andamento → o texto do papel e da situação da carga, com a ação que destrava e o prazo
    (tabela da decisão 7 do 0008; Solução 3). Ex.: motorista em rastreio: "Você tem uma carga em
    rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 horas
    de rastreio, e você não recebe o prêmio. Depois, tente de novo.";
  - muitas tentativas → "Muitas tentativas. Tente de novo em 12 minutos." com o botão desligado até lá;
  - serviço ocupado → o texto padrão;
  - sem internet, demora de mais de 15 s ou resposta estranha → "Não foi possível confirmar a
    exclusão. Se ela aconteceu, você recebe um e-mail e sai do app. Tente de novo." (a conta pode ter
    sido excluída mesmo assim; o app confere a conta na hora e sai se ela acabou).
- **Depois de excluir, sai de tudo.** O aparelho é apagado (sessão e dados da conta) **antes** de a
  tela sair, e vai para o login com **"Sua conta foi excluída."** (aviso informativo, não erro). No
  site, as **outras abas** abertas na mesma conta saem também (a chave da sessão some do
  `localStorage`); se outra aba já entrou em **outra conta**, essa sessão não é tocada. Nos outros
  aparelhos a API já apagou as sessões (0008): o próximo pedido deles recebe `401` e sai com "Sua
  sessão terminou.".
- **Nunca "Sua sessão terminou" por engano na própria tela.** Um `401` na exclusão mostra "Não foi
  possível concluir. Tente de novo." e o store decide a sessão (contrato do `401`, 0015/0017).

Sem mudança na API: `POST /auth/account/delete` (`@AnyRole()`, `204`) existe desde o 0008.

**Como saberemos que deu certo:** `pnpm check` verde com os testes do "Plano de testes" (os dois
projetos jest). À mão, no `pnpm web` com `MAIL_TRANSPORT=console`: entrar → Minha conta → "Excluir
conta" → senha errada ("Senha incorreta.") → senha certa → login com "Sua conta foi excluída.", o
e-mail de aviso no log da API, e uma segunda aba na mesma conta indo para o login sozinha; entrar de
novo com o mesmo e-mail e senha → "E-mail ou senha incorretos."; criar conta com o mesmo e-mail →
funciona (Testes manuais).

## Fora de escopo

- **Saldo e crédito ao excluir** (`[A CONFIRMAR]` da regra 3; seção 15, item 9): as tabelas não
  existem. O **0019** (crédito do embarcador) acrescenta a esta tela o aceite `acknowledgeBalanceLoss`
  e o `409 balance_not_acknowledged`; o **0025** (carteira) acrescenta o saldo do motorista e o `409
  withdrawal_pending` (contrato da decisão 8 do 0008, já na STACK.md). Cada um estende o
  `activeLoadMessage`/a tela e o teste dela.
- **Botões que levam à carga** ("Cancelar carga", "Encerrar carga", "Desistir", "Enviar canhoto"): as
  telas de carga não existem. Hoje a tela mostra só o texto; o plano que cria cada ação (0019 a 0024)
  confere a sua linha da tabela da Solução 3 e põe o botão (0008, decisão 7).
- **Aviso nas outras abas** de que a conta foi excluída: elas saem sem aviso, como num "Sair" em outra
  aba (Em aberto 6). Um aviso exigiria um dado novo no armazenamento compartilhado, com cleaner e
  revisão da adoção.
- **Link de exclusão na ficha das lojas** (Google Play pede um endereço web para pedir a exclusão): a
  página é o `/delete-account` do site (entrado). O endereço entra na ficha no **0027** (termos e
  lojas).
- **Pontos de localização no texto da tela** (inventário: `tracking_points` mantidos por 90 dias, art.
  7 VI; regras 6.3 e 13): a tabela não existe. O **0022** acrescenta à tela do motorista "Os pontos de
  localização das cargas ficam guardados por até 90 dias e depois são apagados." e troca "pelo prazo
  exigido por lei" por "pelo prazo da lei e dos termos".
- **Fila de pontos e fotos de uma conta excluída em outro aparelho:** esse aparelho sai por `401` com
  escopo `credential` (`session_expired`), e a fila e as fotos ficam até o próximo `signIn` de outro
  `user.id`. O **0021** (fila) e o **0023** (fotos) decidem o destino delas (por exemplo, descartar o
  lote que recebe `401` de uma conta sem sessão). Nota registrada no inventário (Solução 5).
- **Exclusão pelo suporte** (regra 12): plano do SUPERADMIN (0008, Fora de escopo).
- **Exportar dados** (regra 13): fora do MVP (`docs/MVP.md`).

## Divisão

Não precisa: um domínio só (conta no app), sem API. Estimativa em "Arquivos" (refeita na consolidação):
~1.230 linhas de código e testes, abaixo do teto de ~1.300. Para a revisão, **dois commits**:

1. `feat(mobile): end the session as a deleted account` — `endDeletedAccount` no store (lê a sessão
   guardada antes de limpar, limpa com escopo `account` antes do `signedOut`, nova tentativa do
   cleaner `session`, promove um `session_expired` do mesmo token), `endDeletedAccount` no `useAuth`,
   o aviso e o tom no login, e seus testes.
2. `feat(mobile): add the delete account screen` — `deleteAccount` no `auth-api`,
   `activeLoadMessage`, a tela, o link em Minha conta, o `destructive` do `SubmitButton`, testes e
   STACK.md.

## Solução

### 1. Cliente (`src/api/auth-api.ts`; 0008 decisão 1)

```ts
/**
 * Deletes the signed-in account (plan 0018): a `204`, and every session of the account is gone.
 * Irreversible, so it is never cancelled midway: no `signal` (the screen checks the account after).
 */
export function deleteAccount(
  api: ApiClient,
  token: string,
  body: AccountDeletionRequest,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/account/delete",
    body,
    response: null,
    auth: { token },
  });
}
```

- `sessionExpiry` **padrão** (`"end"`): o `401` passa pelo `onSessionExpired` → `handleExpiredToken`,
  que adota a sessão mais nova de outra aba ou encerra com `session_expired` (proposta da "Divisão" do
  0017, contra o `"return"` da decisão 12 do 0009; Em aberto 1).
- **Sem `signal`** (exceção ao "Escopo da conta", Em aberto 2): o escopo aborta em toda troca de token, e
  o cliente devolve `network` quando o sinal aborta, **mesmo que o `204` já tenha chegado**. Numa ação
  reversível (pedir o link) isso só pede outro toque; aqui a conta já foi excluída e a tela ficaria
  entrada com um token morto, mostrando "sem internet". Sem o sinal da conta, uma troca de token não
  descarta a resposta, e o store confere a conta depois (Solução 2, `endDeletedAccount`). **O timeout de
  15 s do cliente continua valendo** (e um proxy pode devolver `502` depois do commit): nesses casos a
  exclusão pode ter acontecido e a tela recebe `network`/`unexpected`, tratados com texto próprio e
  uma releitura da conta (Solução 4, passo 6; achado 1 de security-privacy). Cancelar o `fetch`
  também não desfaria nada no servidor.
  O resto do contrato vale: o escopo é capturado no começo (`null` → nada), o pedido vai com
  `scope.token`, e nada acontece em nome de outra conta.
- `token: string` e não `RequestScope`: o tipo deixa claro que o sinal não vai. O comentário do arquivo
  "Plans 0010-0018 append theirs" continua certo.

Erros (0008 decisão 1, conferidos no `account.controller.ts`): `400 invalid_body`, `401 unauthorized`,
**`403 invalid_credentials`** (senha errada; não `forbidden`, como dizia a linha 0018 da "Divisão" do
0017), `409 active_load` com `loadStatus`, `429 too_many_attempts` com `Retry-After`, `503
service_unavailable`.

### 2. Store e login (`session-store.ts`, `auth-context.tsx`, `login-screen.tsx`; 0009 decisões 8, 9 e 12)

- **Tipos:** `SignedOutNotice = SessionEndNotice | "logout_incomplete" | "account_deleted"`. O
  `SessionEndNotice` (do `endSession`) continua só `"session_expired"`, e o `END_SESSION_SCOPE` não muda:
  o fim por exclusão tem método próprio, porque precisa ler a sessão guardada e saber qual token foi
  excluído (achados 1 e 2 de testability). Os comentários "Plan 0018 adds" e "plan 0018 maps its
  notice" saem (o do `END_SESSION_SCOPE` passa a dizer que a exclusão usa `endDeletedAccount`).
- **Novo método** `endDeletedAccount(deleted: Pick<AccountScope, "token" | "userId">): Promise<void>`
  no `SessionStore`, em `inTransition` como os outros. A tela o chama no `204` com o escopo capturado
  no começo do envio. Ele **lê a sessão guardada antes de qualquer limpeza** (como o
  `handleExpiredTokenOnce`; um `read` que falha conta como `null`) e, **depois** dessa leitura, decide
  pelo estado do momento (transições não são serializadas):

  | Estado depois da leitura                                                                                                                 | Sessão guardada                                                       | Faz                                                                                                                                                                                              |
  | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `accountScope()?.userId === deleted.userId` (o token excluído ou um mais novo da mesma conta, morto também)                              | de **outro** `user.id` (outra aba entrou em B e esta ainda não releu) | **Nada é limpo.** `deadToken = currentToken` e `runner.request()`: a releitura adota B depois desta transição, como no `401` (achado 1 de testability).                                          |
  | idem                                                                                                                                     | `null`, a mesma conta, ou leitura que falhou                          | `endedToken = currentToken`, `replaceToken(null)`, **limpa** com `clearAccountData()` (escopo `account`) e **só depois** `setState(signedOut, "account_deleted")` (achado 4 de security-privacy) |
  | `signedOut` com `session_expired` e `endedToken === deleted.token` (um `401` concorrente encerrou este mesmo token antes)                | `null` ou o próprio `deleted.token`                                   | **Promove:** `setState(signedOut, "account_deleted")` na hora, e `pendingCleanup` = espera a limpeza anterior e roda `clearAccountData()` (o dono sai) (achado 2 de testability)                 |
  | idem                                                                                                                                     | outra sessão (outra aba entrou depois)                                | nada (quem gravou decidiu; o `signIn` de outra conta já limpou A)                                                                                                                                |
  | qualquer outro: `signedIn` em outra conta, `signedOut` por `logout` ou já `account_deleted`, `session_expired` de outro token, `loading` | —                                                                     | nada (achado 3 de testability)                                                                                                                                                                   |
  - A condição do primeiro caso usa o `accountScope()` (token atual **e** `signedIn`): durante um
    `logout` em curso o token já é `null`, e a exclusão não disputa com ele.
  - Limpar antes do `signedOut`, como o `logoutOnce`: fechar o app no meio não deixa a sessão da conta
    excluída no aparelho. Nessa janela o estado é `signedIn` com token `null` (como no logout): o
    `accountScope()` é `null` e um `401` atrasado é ignorado pelo `onSessionExpired`.
  - Idempotente: uma segunda chamada cai no "nada" (já `account_deleted`). **Não** chama
    `/auth/logout` (a sessão já não existe: 0008 decisão 10). Nunca grava aviso por cima de um
    `signedIn` (a promoção só acontece em `signedOut` e é síncrona com a conferência).
- **Nova tentativa do cleaner `session`** (achado 4 do 0009, como no `logout`): o `clearDeviceForLogout`
  vira `clearAccountData()` e serve ao `logoutOnce` e ao `endDeletedAccount`. O token já está morto na
  API, mas o `user` guardado tem o e-mail da conta excluída (regra 3). O retorno continua sendo o que
  ainda falhou; como o `endDeletedAccount` não o usa e o `logoutOnce` só olha o `session`, a perda das
  falhas de outros cleaners quando a nova tentativa dá certo (achado 5d de testability) fica escrita no
  comentário da função ("only the session result is merged"), sem consumidor novo. Se falhar duas
  vezes, o aviso continua `account_deleted` (Em aberto 5).
- **Outras abas** (web; 0013): a limpeza de escopo `account` apaga `rastreio.session`; as outras abas
  ouvem o `storage`, releem, acham a chave vazia com `signedIn` e vão para `signedOut` **sem aviso e sem
  limpeza** (passo 3 da releitura, já testado). Nenhum cleaner novo: o `ADOPTION_REVIEWED_CLEANERS` não
  muda.
- `useAuth()` ganha `endDeletedAccount` (a tela de exclusão é o único consumidor).
- **Login:** `noticeMessage` ganha `case "account_deleted": return "Sua conta foi excluída.";` (o
  `switch` já é exaustivo: o typecheck exige o caso). `noticeTone(notice): "error" | "info"`
  (exaustivo): `account_deleted` → `"info"` (cor do texto, não de erro), os outros → `"error"`. O
  `FormAlert` do aviso passa a receber o `tone`.

### 3. Texto da carga ativa (`src/features/account/active-load-message.ts`; 0008 decisão 7)

`activeLoadMessage(role: AuthUser["role"], status: AccountDeletionBlockingStatus): string`, função
pura, `switch` exaustivo no papel e, dentro, no status (`const _exhaustive: never`): um status novo no
`ACCOUNT_DELETION_BLOCKING_STATUSES` ou um papel novo quebra o typecheck até ganhar texto.

| Papel      | `loadStatus`               | Texto                                                                                                                                                                                     | Regra    |
| ---------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| embarcador | `awaiting_payment`         | "Você tem uma carga aguardando pagamento. Se não for paga, ela expira sozinha em até 30 minutos. Depois, tente de novo."                                                                  | 4.2      |
| embarcador | `paid`, `linked`           | "Você tem uma carga que ainda não começou a ser rastreada. Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão."                                    | 5.5, 4.3 |
| embarcador | `tracking`                 | "Uma carga sua está em rastreio. Use 'Encerrar carga' quando ela for entregue. Depois, tente de novo."                                                                                    | 6.4      |
| motorista  | `linked`                   | "Você tem uma carga vinculada. Desista da carga para excluir a conta. Você não recebe o prêmio dela."                                                                                     | 5.6      |
| motorista  | `tracking`                 | "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 horas de rastreio, e você não recebe o prêmio. Depois, tente de novo." | 6.4      |
| motorista  | `awaiting_payment`, `paid` | "Você tem uma carga em andamento. Conclua a carga antes de excluir a conta." (a API não manda: o motorista só bloqueia em `linked` e `tracking`; texto genérico, 0009 dec. 12)            | —        |

- Os prazos ficam em constantes locais com a regra no comentário: `PIX_EXPIRY_MINUTES = 30` (4.2) e
  `RECEIPT_DEADLINE_HOURS = 96` (6.4, `[A CONFIRMAR]` herdado: "Sem canhoto e sem confirmação até o
  prazo máximo (padrão: 96 h)"). O 0019 (Pix) e o 0024 (fechamento) levam os valores ao `shared` quando
  a API passar a usá-los, e esta função passa a importá-los.
- "Os R$ 15 viram crédito, que se perde com a exclusão" segue o padrão `[A CONFIRMAR]` da regra 3
  (seção 15, item 9: "perder conforme os termos"); o 0019 confere com o aceite do crédito.
- As duas linhas do motorista que levam à perda dizem "não recebe o prêmio" (regra 2.5: o que se perde,
  antes de agir; 6.4: sem canhoto até o prazo, o motorista recebe R$ 0). O `it.each` confere a frase
  nas linhas `linked` e `tracking` do motorista (achado 3 de security-privacy).
- Exportada de `features/account` (direção `account → auth`); o `messageForError` continua com o texto
  genérico "Você tem uma carga em andamento." para quem não passar o papel.

### 4. Tela "Excluir conta" (`/delete-account` no `(app)`; contrato da tela da STACK.md)

**Rota:** `src/app/(app)/delete-account.tsx` (arquivo fino) → `src/features/account/delete-account-
screen.tsx` (`DeleteAccountScreen`, ao lado da Minha conta). Dentro do `(app)`: o guarda só a monta
entrada, e o `AccountStack` a remonta quando o `user.id` muda (item 2 do contrato do `401`: a senha
digitada para A nunca é enviada como B). Aberta direto (recarregar no web), fica com a inicial embaixo
pelo `anchor = APP_HOME` (0017).

**Link em Minha conta** (`account-screen.tsx`): último item, depois dos termos, `<Link
href="/delete-account" style={[type.body, { color: colors.danger }]}><Text>Excluir conta</Text></Link>`
(`push`: "voltar" devolve a Minha conta). Para os dois papéis.

**Conteúdo** (`FormScreen`, título "Excluir conta"), de cima para baixo:

1. Os seis textos do "Objetivo" ("Ao excluir a conta:", o que sai, o que fica, sem volta, e-mail
   livre, e-mail de aviso, "Para confirmar, digite a sua senha."), numa constante exportada
   `DELETION_NOTICE_LINES: readonly string[]` e desenhados em `Text` comuns, **antes** do campo (o
   teste confere todos e a ordem).
2. `PasswordField` "Senha", `autoComplete="current-password"`, `textContentType="password"`,
   `disabled={busy}`, erro do campo (validação local ou `400`).
3. `FormAlert` do erro geral (`tone="error"`).
4. `SubmitButton` "Excluir conta" / "Excluindo…", `destructive`, `disabled={coolingDown}`; "go" no
   teclado também envia (o `PasswordField` já faz).

**`SubmitButton`** ganha `destructive?: boolean` (padrão `false`): fundo `colors.danger` no lugar de
`colors.tint`. Sem outra variante.

**Envio** (`send`, só no toque ou no "go"):

1. `const parsed = accountDeletionRequestSchema.safeParse({ password })`. Falha → erro do campo pelo
   `fieldErrorsFrom(issues, { password: loginFieldMessages.password })` (as regras do login: vazio →
   "Digite a senha."), foco no campo, nada enviado (não gasta tentativa: regra 11).
2. `const scope = accountScope(); if (scope === null) return;`
3. `submit.submit(async () => { … })`, com o passo 5 **dentro** da ação (o "Excluindo…" fica até o
   store terminar, e roda mesmo se a tela já desmontou, porque o `useSubmit` só deixa de atualizar o
   estado da tela):

   ```ts
   const result = await authApi.deleteAccount(api, scope.token, parsed.data);
   if (result.ok) {
     await endDeletedAccount({ token: scope.token, userId: scope.userId });
   } else if (result.error.kind === "network" || result.error.kind === "unexpected") {
     requestRefresh();
   }
   return result;
   ```
4. `null` (duplo toque, esperando) → nada. Erro → a tabela abaixo.
5. **`204`:** `endDeletedAccount` decide (tabela da Solução 2): a mesma conta sai com o aviso, com o
   aparelho limpo antes; outra conta guardada por outra aba (mesmo sem a releitura ainda) é adotada sem
   limpar nada; um `session_expired` do mesmo token é promovido a `account_deleted`; um `logout` no
   meio fica como está (Em aberto 3). O "voltar" durante o envio não impede nada disso.
6. **`network`/`unexpected`** (timeout de 15 s, `502` de proxy, resposta estranha): a exclusão pode ter
   acontecido. Texto próprio e `requestRefresh()`: se a conta acabou, o `GET /auth/me` recebe `401` e a
   sessão termina logo ("Sua sessão terminou.", Em aberto 1), sem esperar outra ação; se não acabou,
   nada muda e a pessoa tenta de novo (achado 1 de security-privacy).
7. Quem navega é o guarda: `signedOut` → `/login`, que mostra o aviso. Nenhum `router.replace` na
   tela.

| Resultado                        | Tela                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `204`, mesma conta               | `endDeletedAccount`: aparelho limpo, depois login com "Sua conta foi excluída." (`info`)                                                                             |
| `204`, outra conta ou sem sessão | `endDeletedAccount` decide (passo 5): adota B sem limpar; promove o `session_expired` do mesmo token; nada depois de um `logout`                                     |
| `400 invalid_body`               | erro do campo pelo `fieldErrorsFromApi(fields, { password: loginFieldMessages.password })`                                                                           |
| `401 unauthorized`               | `messageForSignedInAction`: "Não foi possível concluir. Tente de novo."; o store decide (adota a sessão mais nova de outra aba, ou login com "Sua sessão terminou.") |
| `403 invalid_credentials`        | "Senha incorreta." (override do `messageForSignedInAction`), foco no campo, senha mantida, continua entrado                                                          |
| `409 active_load`                | `activeLoadMessage(user.role, error.loadStatus)` (papel do `state.user` no render)                                                                                   |
| `429`                            | "Muitas tentativas. Tente de novo {wait}."; o `useSubmit` desliga pelo `Retry-After` e limpa o texto ao religar                                                      |
| `503`                            | texto padrão; desliga por `max(Retry-After, 1)` s                                                                                                                    |
| rede, inesperado                 | "Não foi possível confirmar a exclusão. Se ela aconteceu, você recebe um e-mail e sai do app. Tente de novo."; `requestRefresh()` (passo 6)                          |

O texto geral é uma função pura exportada da tela, `deletionErrorMessage(error, role)`: `active_load`
→ `activeLoadMessage`; `network` e `unexpected` → `DELETION_UNCONFIRMED` (o texto do passo 6); o resto
→ `messageForSignedInAction(error, { invalid_credentials: "Senha incorreta." })` (o tipo já impede trocar o `unauthorized`). O `invalid_body` não tem texto geral (vai
para o campo).

**Sem "escopo abortado" na tela:** o pedido não leva o sinal, então nunca volta `network` por troca de
token (só por timeout ou rede, passo 6); o passo 5 cobre o `204`, e um erro de outra conta não é desenhado (o `AccountStack` remontou a
área entrada). O `SIGNED_IN_ACTION_FAILED` aparece só pelo `401`.

**Privacidade:** a senha só existe no estado do componente e no corpo do `POST`; nada em `params`,
`href` ou `console` (testado). O e-mail não aparece na tela (o aviso diz "você recebe um e-mail").

### 5. Documentação

- STACK.md, "App", linha de abertura: "excluir conta (0018)" no lugar de "Excluir conta (0018) vem
  depois". "Exclusão de conta", "Contrato da tela (0018)": a rota `/delete-account`, o link em Minha
  conta, `403` → "Senha incorreta.", `409` → `activeLoadMessage` (função e arquivo), `204` →
  `endDeletedAccount` (a tabela da Solução 2: lê a sessão guardada antes, limpa antes do `signedOut`,
  nova tentativa do cleaner `session`, promoção do `session_expired` do mesmo token) e as outras abas
  saindo pela chave vazia; `network`/`unexpected` → texto próprio e `requestRefresh()`. "Escopo da
  conta": a exceção do sinal para ação irreversível (a exclusão), com o timeout de 15 s ainda valendo e
  a conferência da conta no store depois. "Contrato do `401`": a exclusão usa o `sessionExpiry` padrão.
- STACK.md, "Cliente HTTP": a linha do `sessionExpiry: "return"` troca "(logout, exclusão)" por "(logout)" (achado 2b de
  security-privacy).
- STACK.md, inventário da exclusão, linha "Aparelho" (achado 2a e 2c de security-privacy): "no `204`,
  escopo `account` (sessão, dono, filas), antes do `signedOut`; quando o aparelho não recebe o `204`
  (resposta perdida, sessão já encerrada por `logout`, outro aparelho da conta), sai por `401` com
  escopo `credential` e o dono (e, a partir do 0021/0023, a fila e as fotos) fica até o próximo
  `signIn` de outro `user.id`; o 0021 e o 0023 decidem o destino da fila e das fotos de uma conta
  excluída em outro aparelho".
- Sem mudança no `docs/MVP.md` (a linha 0018 já descreve a entrega).

## Arquivos

| Arquivo                                                           | Criar / alterar | O quê                                                                                                                            | Linhas  |
| ----------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `apps/mobile/src/api/auth-api.ts`                                 | alterar         | `deleteAccount(api, token, body)`                                                                                                | +20     |
| `apps/mobile/src/features/auth/session-store.ts`                  | alterar         | `account_deleted` no `SignedOutNotice`; `endDeletedAccount` (tabela da Solução 2); `clearDeviceForLogout` → `clearAccountData()` | +65/−10 |
| `apps/mobile/src/features/auth/session-store.test.ts`             | alterar         | `endDeletedAccount`: os cinco casos da tabela, limpeza antes do `signedOut`, nova tentativa, contrato G, sem `/auth/logout`      | +220    |
| `apps/mobile/src/features/auth/auth-context.tsx`                  | alterar         | `endDeletedAccount` no `useAuth`                                                                                                 | +2      |
| `apps/mobile/src/features/auth/login-screen.tsx`                  | alterar         | caso `account_deleted` no `noticeMessage`; `noticeTone`; `tone` no `FormAlert` do aviso                                          | +15     |
| `apps/mobile/src/features/auth/login-screen.test.tsx`             | alterar         | texto e tom do aviso (função e ponta a ponta)                                                                                    | +45     |
| `apps/mobile/src/components/submit-button.tsx`                    | alterar         | `destructive`                                                                                                                    | +4      |
| `apps/mobile/src/components/submit-button.test.tsx`               | criar           | cor com e sem `destructive`                                                                                                      | 25      |
| `apps/mobile/src/features/account/active-load-message.ts`         | criar           | `activeLoadMessage(role, status)` e os prazos                                                                                    | 55      |
| `apps/mobile/src/features/account/active-load-message.test.ts`    | criar           | as 8 combinações (`it.each`), prazos e "não recebe o prêmio" nos textos                                                          | 50      |
| `apps/mobile/src/features/account/delete-account-screen.tsx`      | criar           | `DeleteAccountScreen`, `deletionErrorMessage`, `DELETION_NOTICE_LINES`, `DELETION_UNCONFIRMED`                                   | 170     |
| `apps/mobile/src/features/account/delete-account-screen.test.tsx` | criar           | Plano de testes (tela) e o `it.each` unitário do `deletionErrorMessage`                                                          | 480     |
| `apps/mobile/src/app/(app)/delete-account.tsx`                    | criar           | rota fina                                                                                                                        | 1       |
| `apps/mobile/src/features/account/account-screen.tsx`             | alterar         | link "Excluir conta"                                                                                                             | +5      |
| `apps/mobile/src/features/account/account-screen.test.tsx`        | alterar         | o link, para os dois papéis, abre `/delete-account` e "voltar" devolve `/account`; `DRIVER_AGAIN` vem do helper                  | +30/−1  |
| `apps/mobile/src/test/render-with-auth.tsx`                       | alterar         | exporta `DRIVER_AGAIN` (dois consumidores)                                                                                       | +2      |
| `docs/STACK.md`                                                   | alterar         | Solução 5                                                                                                                        | docs    |

Total estimado: ~1.230 linhas de código e testes (produção ~340, testes ~890), abaixo do teto de
~1.300. Se a implementação passar do teto, o commit 1 (store e login, ~350 linhas) vira um PR próprio
empilhado.

## Plano de testes

Todos no projeto jest nativo, com o store real (`renderWithAuth`/`createTestStore`; `{ tabs: true }`
onde há outra aba), contrato (3) do `401`. Espiões em `console.*` sem chamada em toda a suíte da tela
(padrão do `account-screen.test.tsx`). "Segurado" = rota roteirizada com `"hold"` e respondida depois
com `held.answer(...)`; o `scriptedFetch` não rejeita sozinho no abort, então o teste do timeout
confere `held.init.signal.aborted` e responde `"network"`, como faria um `fetch` real.

| Regra / comportamento                                                                                                                                                                                                                                                                                      | Teste                                                     | Tipo              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ----------------- |
| 0008 dec. 7: texto de cada papel × status (8 combinações), com "30 minutos" e "96 horas" onde cabem; "não recebe o prêmio" nas linhas `linked` e `tracking` do motorista (2.5, 6.4); motorista com `awaiting_payment`/`paid` → genérico                                                                    | `active-load-message.test.ts` (`it.each`)                 | unit              |
| `deletionErrorMessage`: `403` → "Senha incorreta."; `401` → "Não foi possível concluir. Tente de novo."; `active_load` por papel; `429` com o tempo; `503` → padrão; `network` e `unexpected` → `DELETION_UNCONFIRMED`                                                                                     | `delete-account-screen.test.tsx` (`it.each`)              | unit              |
| `SubmitButton`: `destructive` → fundo `colors.danger`; sem ele → `colors.tint`                                                                                                                                                                                                                             | `submit-button.test.tsx`                                  | componente        |
| Link "Excluir conta" em Minha conta para motorista e embarcador; toque → `/delete-account`; "voltar" → `/account`                                                                                                                                                                                          | `account-screen.test.tsx`                                 | componente        |
| Contrato da tela (2.5): todas as `DELETION_NOTICE_LINES` aparecem, e cada uma vem antes de "Senha" e antes do botão (índices no texto achatado de `screen.toJSON()`)                                                                                                                                       | `delete-account-screen.test.tsx`                          | componente        |
| Nada enviado ao abrir; senha vazia → "Digite a senha.", nenhum `POST /auth/account/delete` (regra 11)                                                                                                                                                                                                      | `delete-account-screen.test.tsx`                          | componente        |
| `204`: corpo `{ password }`, `Authorization: Bearer <A>`; estado `signedOut` com `account_deleted`; sessão e dono apagados no armazenamento; nenhum `POST /auth/logout`; caminho `/login` com "Sua conta foi excluída."                                                                                    | `delete-account-screen.test.tsx`                          | componente        |
| Outras abas (0013): depois do `204` a chave da sessão está vazia (é o que as outras abas ouvem); e `otherTab.clear()` num store entrado → `signedOut` sem aviso (passo 3 já testado, citado)                                                                                                               | `delete-account-screen.test.tsx`, `session-store.test.ts` | componente / unit |
| `403 invalid_credentials` → "Senha incorreta."; continua entrado em `/delete-account`; a senha continua no campo; nova tentativa envia de novo                                                                                                                                                             | `delete-account-screen.test.tsx`                          | componente        |
| `409 active_load` → texto do papel (motorista `tracking`, embarcador `paid`); continua entrado                                                                                                                                                                                                             | `delete-account-screen.test.tsx` (`it.each`)              | componente        |
| `429` com `Retry-After: 720` → "Muitas tentativas. Tente de novo em 12 minutos.", botão desligado; `advance(720_000)` → texto some, botão volta, e `callsTo(DELETE)` tem **um** só `POST` (sem repetição automática, regra 11)                                                                             | `delete-account-screen.test.tsx`                          | componente        |
| `503` → texto padrão, botão desligado por 1 s; continua entrado                                                                                                                                                                                                                                            | `delete-account-screen.test.tsx`                          | componente        |
| Rede e corpo inesperado → `DELETION_UNCONFIRMED` e **um** `GET /auth/me` disparado; com o `/auth/me` → `200`, continua entrado                                                                                                                                                                             | `delete-account-screen.test.tsx` (`it.each`)              | componente        |
| Timeout (achado 1 de security-privacy): pedido segurado, `advance(15_000)` → `held.init.signal.aborted` verdadeiro, `held.answer("network")` → `DELETION_UNCONFIRMED`, um `GET /auth/me`; com ele → `401` → login com "Sua sessão terminou."                                                               | `delete-account-screen.test.tsx`                          | componente        |
| `400 invalid_body` com `password` → erro do campo                                                                                                                                                                                                                                                          | `delete-account-screen.test.tsx`                          | componente        |
| `401` sem outra sessão guardada: `t.session.holdNextRead()` antes do toque → `getByRole("alert")` = "Não foi possível concluir. Tente de novo.", nenhum "Sua sessão terminou" na tela, ainda `signedIn`; `open()` → `/login` com "Sua sessão terminou. Entre de novo."                                     | `delete-account-screen.test.tsx`                          | componente        |
| `401` com outra aba já tendo gravado um token novo de A (`otherTab.write(DRIVER_AGAIN, { notify: false })`) → adota sem sair; continua em `/delete-account` com "Não foi possível concluir. Tente de novo." (conferido depois da adoção)                                                                   | `delete-account-screen.test.tsx`                          | componente        |
| Sem sinal (Em aberto 2): pedido segurado, outra aba grava `DRIVER_AGAIN` (escopo aborta), `held.init.signal.aborted` **falso**; `204` → `signedOut` com `account_deleted`, armazenamento vazio                                                                                                             | `delete-account-screen.test.tsx`                          | componente        |
| Outra conta já adotada: pedido segurado, outra aba grava B (com aviso), `204` → B continua entrado em `/`, sem aviso; o `POST` saiu com o token de A                                                                                                                                                       | `delete-account-screen.test.tsx`                          | componente        |
| Outra conta ainda não relida (achado 1 de testability): pedido segurado, `otherTab.write(SHIPPER_SESSION, { notify: false })`, `204` → a sessão guardada continua a de B, o dono não é apagado, e depois da releitura B está entrado, sem aviso                                                            | `delete-account-screen.test.tsx`                          | componente        |
| "Voltar" durante o envio: pedido segurado, `router.back()`, `204` → `signedOut` com `account_deleted`, armazenamento vazio                                                                                                                                                                                 | `delete-account-screen.test.tsx`                          | componente        |
| Duplo toque: um só `POST`; campo desligado e "Excluindo…" durante o envio                                                                                                                                                                                                                                  | `delete-account-screen.test.tsx`                          | componente        |
| Privacidade (2.6, 13): a senha não aparece em `pathname`/`params`; nenhum `console.*` em sucesso e erro                                                                                                                                                                                                    | `delete-account-screen.test.tsx`                          | componente        |
| Store, caminho feliz: `endDeletedAccount(A)` roda os cleaners `account` e `credential` uma vez; um ouvinte do `subscribe` vê `session.current()` já nulo no momento em que o estado vira `signedOut` (limpa antes); aviso `account_deleted`; segunda chamada não limpa de novo; nenhum `POST /auth/logout` | `session-store.test.ts`                                   | unit              |
| Store, contrato G: `failClear = 2` → dono e `fake-queue` apagados mesmo assim (`accountData` uma vez), aviso `account_deleted`; `otherTab.write(SESSION_A)` → continua `signedOut`, `getToken()` nulo, nenhum `/auth/me` a mais                                                                            | `session-store.test.ts`                                   | unit              |
| Store, nova tentativa: `failClear = 1` → `session.current()` nulo e `accountData` chamado **uma** vez (a nova tentativa só roda o `session`); `session_expired` com `failClear = 1` **não** ganha nova tentativa (a sessão fica, como no teste atual)                                                      | `session-store.test.ts`                                   | unit              |
| Store, outra conta não relida (achado 1 de testability): `otherTab.write(SESSION_B, { notify: false })`, `endDeletedAccount(A)` → nenhum cleaner chamado, sessão guardada continua B, e depois do `flush()` B entrado sem aviso                                                                            | `session-store.test.ts`                                   | unit              |
| Store, `401` concorrente (achado 2 de testability): `fromOutside(() => store.refreshUser())` com `/auth/me` → `401` (vira `session_expired`, dono mantido), depois `endDeletedAccount(A)` com o mesmo token → aviso `account_deleted`, dono apagado                                                        | `session-store.test.ts`                                   | unit              |
| Store, `session_expired` de outro token: A entra, outra aba grava `DRIVER_AGAIN` e é adotado, `401` encerra com `DRIVER_AGAIN`, `endDeletedAccount` com o token antigo → aviso continua `session_expired`, nenhum cleaner a mais; e o mesmo token excluído com outra sessão guardada depois → nada         | `session-store.test.ts`                                   | unit              |
| Store, `logout` no meio (achado 3 de testability): `fromOutside(() => store.logout())`, `endDeletedAccount(A)` → `signedOut` com `notice: null`, nenhuma chamada de cleaner a mais, nenhum `POST /auth/logout` além do próprio                                                                             | `session-store.test.ts`                                   | unit              |
| Login: `noticeMessage("account_deleted", p)` = "Sua conta foi excluída." nas duas plataformas; `noticeTone` `info` só para ele                                                                                                                                                                             | `login-screen.test.tsx`                                   | unit              |
| Login de ponta a ponta (achado 6 de testability): store entrado, `fromOutside(() => store.endDeletedAccount(A))` → `/login`, `getByRole("alert")` com "Sua conta foi excluída." e `color: colors.label`; com `session_expired` → `colors.danger`                                                           | `login-screen.test.tsx`                                   | componente        |
| Manual (web): duas abas na mesma conta, excluir numa → a outra vai ao login; e-mail de aviso no log; mesmo e-mail e senha → "E-mail ou senha incorretos."; cadastro com o mesmo e-mail funciona                                                                                                            | Testes manuais                                            | manual            |
| Manual (achado 6 de security-privacy): abrir `/delete-account` no Chrome e no Safari com a senha salva e anotar se o campo chega preenchido sem interação; se chegar, reabrir o Em aberto 4                                                                                                                | Testes manuais                                            | manual            |

## Em aberto

Padrões escolhidos sob a **aprovação antecipada do usuário (2026-12-04)**; todos reversíveis. Os
`[A CONFIRMAR]` das regras tocados aqui são herdados e não mudam: saldo ao excluir (regra 3; seção 15,
item 9: "sacar antes, ou perder conforme os termos", que o texto do crédito do embarcador segue) e o
prazo de 96 h sem canhoto (6.4; seção 15, item 1), usado num texto.

1. **`401` da exclusão com `sessionExpiry` padrão (`"end"`)**, e não `"return"` + fim como conta
   excluída com "Sua conta pode já ter sido excluída…" como na decisão 12 do 0009. Motivo: o `401`
   também vem de uma troca de senha em outra aba (sessão mais nova guardada), e o `"return"` com escopo
   `account` apagaria a sessão nova. Custo: se o `204` se perder (timeout, rede, `502`), a tela mostra
   "Não foi possível confirmar a exclusão…" e relê a conta; o `401` do `/auth/me` leva ao login com
   "Sua sessão terminou." e não "Sua conta foi excluída."; o e-mail de aviso (0008) confirma. **O
   usuário pode reverter** para o desenho do 0009.
2. **Pedido de exclusão sem `signal`** (exceção ao contrato do escopo, só para ação irreversível), com a
   conta conferida pelo store depois do `204`. O timeout de 15 s do cliente continua valendo (Solução
   1). A alternativa (com sinal) perde o `204` numa troca de token da mesma conta e deixa a tela
   entrada com um token morto.
3. **`204` com a sessão já encerrada no meio:** por um `401` do **mesmo** token (a corrida com o
   `/auth/me`) → promovido a `account_deleted`, com o dono apagado; por um `logout` → nada (o logout já
   limpou o escopo `account` e o aviso fica `null`); por um `401` de **outro** token, ou com outra
   sessão guardada depois → nada, e o dono (`account-owner`, só o `user.id`) fica até o próximo
   `signIn`, que o apaga (sempre outro `user.id`). A fila e as fotos (0021/0023) só existem com carga
   ativa, que bloqueia a exclusão.
4. **Sem diálogo de confirmação** além da senha; botão vermelho e textos antes do campo. Um
   `Alert.alert` no nativo e `window.confirm` no web somariam um passo sem informação nova. Reaberto se
   o teste manual mostrar o campo preenchido sozinho pelo gerenciador de senhas.
5. **Falha dupla do cleaner `session` mantém o aviso `account_deleted`** (e não `logout_incomplete`):
   a conta acabou, e o token guardado está morto na API. A limpeza roda **antes** do `signedOut` (como
   no logout), então fechar o app no meio não deixa a sessão; mas, se as duas tentativas falharem, a
   próxima abertura **entra offline como a conta excluída** (regra 10: o `hydrate` entra com o `user`
   guardado, e a Minha conta mostra o e-mail dela) até o `/auth/me` responder `401`, o que sem rede
   pode demorar. Aceito no MVP (falha rara).
6. **Outras abas saem sem aviso** (como num "Sair" em outra aba).
7. **Textos**: título e botão "Excluir conta" / "Excluindo…"; aviso "Sua conta foi excluída." em tom
   informativo; "Senha incorreta."; "Não foi possível confirmar a exclusão. Se ela aconteceu, você
   recebe um e-mail e sai do app. Tente de novo."; os textos do "Objetivo" e da tabela da Solução 3
   (adaptados do resumo da decisão 7 do 0008, com "Depois, tente de novo." onde a espera resolve).
8. **Link "Excluir conta" em vermelho, no fim da Minha conta**, para os dois papéis.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

Rodaram **duas lentes** (security-privacy e testability), e não as seis: o 0018 se apoia em contratos
já revisados sob as seis lentes nos planos anteriores (0008, 0009, 0013, 0015, 0017: API da exclusão,
store, sincronização entre abas, contrato do `401`, escopo da conta). Decisões tomadas pelo
orquestrador sob a aprovação antecipada do usuário (2026-12-04), todas reversíveis.

### Lente: security-privacy — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Evidência                                                                                                                                                                                                                                                    | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                                                                                                                                                                     |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | "Sem o sinal, a resposta é sempre lida" não vale: o timeout de 15 s do cliente continua abortando o `fetch`. Se a exclusão demorar (espera do `FOR UPDATE` em `users`, hash sob carga) ou um proxy devolver 502 depois do commit, a conta é excluída e a tela recebe `network`/`unexpected`: continua entrada com token morto, o `user` com o e-mail da conta excluída fica no aparelho e o texto diz "Confira a internet". É o mesmo estado que o Em aberto 2 diz evitar, e a linha "Aparelho" do inventário ("apagado pelo app no `204`") não se cumpre até o próximo pedido.  | `apps/mobile/src/api/client.ts` (`setTimeout(() => controller.abort(), timeoutMs)`, `timeoutMs = 15_000`; o `catch` devolve `network`); `account-deletion.service.ts` (transação com `.for("update")`); STACK.md, linha "Aparelho" do inventário da exclusão | Corrigir a frase da Solução 1 e do Em aberto 2 ("sem o sinal da conta; o timeout de 15 s continua"). Em `network`/`unexpected` da exclusão: texto próprio ("Não foi possível confirmar a exclusão. Se ela aconteceu, você recebe um e-mail e sai do app. Tente de novo.") e `requestRefresh()`, para o `401` do `/auth/me` encerrar a sessão logo, sem esperar outra ação. Teste: pedido segurado, `advance(15_000)` → texto próprio e um `GET /auth/me` disparado.                                                                                                                            | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Solução 1 (frase do timeout), Solução 4 passos 3 e 6 e tabela (`DELETION_UNCONFIRMED` + `requestRefresh()`), Em aberto 1 e 2, Plano de testes (timeout com `advance(15_000)`; rede/inesperado) |
| 2   | média | O inventário e o contrato do `401` ficam desatualizados com as decisões deste plano. Há três caminhos em que o aparelho de uma conta excluída é limpo só com escopo `credential` (o `account-owner` e, a partir do 0021/0023, a fila e as fotos ficam): `204` com a sessão já encerrada (Em aberto 3), `204` perdido seguido de `401` (Em aberto 1 e achado 1) e os outros aparelhos da conta, que saem por `401` → `session_expired`. A linha "Aparelho" diz "apagado pelo app no `204`" sem exceção. A STACK.md também ainda diz `sessionExpiry: "return"` (logout, exclusão). | STACK.md, linha "Aparelho" do inventário; STACK.md, "Cliente HTTP" (`` `sessionExpiry: "return"` (logout, exclusão) ``); `session-store.ts` (`END_SESSION_SCOPE.session_expired = "credential"`); `local-data.ts` (`account-owner`, escopo `account`)        | Na Solução 5: (a) a linha "Aparelho" do inventário passa a dizer "no `204`, escopo `account`; quando o aparelho não recebe o `204` (resposta perdida, sessão já encerrada, outro aparelho), sai por `401` com escopo `credential`, e o resto fica até o próximo `signIn` de outro `user.id`"; (b) trocar "(logout, exclusão)" por "(logout)" no "Cliente HTTP"; (c) uma nota para o 0021/0023: a fila e as fotos de uma conta excluída em outro aparelho sobrevivem ao `401`, e esses planos decidem o destino delas (por exemplo, descartar o lote que recebe `401` de uma conta sem sessão). | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Solução 5 (linha "Aparelho" do inventário e "Cliente HTTP" da STACK.md, editados na implementação), Fora de escopo (nota para 0021/0023), Em aberto 3                                          |
| 3   | média | O texto do motorista em `tracking` oferece a espera de 96 h como caminho equivalente ao canhoto, mas não diz que, sem canhoto, ele recebe R$ 0. A regra 2.5 pede mostrar o que se pode perder **antes** de agir, e o próprio plano faz isso no `linked` ("Você não recebe o prêmio dela").                                                                                                                                                                                                                                                                                       | REGRAS 6.4 ("Sem canhoto e sem confirmação do embarcador até o prazo máximo (padrão: 96 h de rastreio): … o motorista recebe R$ 0"); REGRAS 2.5; Solução 3, linha motorista/`tracking`                                                                       | "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 horas de rastreio, e você não recebe o prêmio. Depois, tente de novo." O `it.each` do `active-load-message.test.ts` confere "não recebe o prêmio" nas duas linhas do motorista.                                                                                                                                                                                                                                                                                             | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Objetivo, Solução 3 (tabela e nota), Plano de testes (`it.each` confere "não recebe o prêmio")                                                                                                 |
| 4   | baixa | A ordem do `endSessionOnce` (`leave` antes da limpeza) e a falha dupla do cleaner `session` (Em aberto 5) deixam, se o app fechar nessa janela ou a limpeza falhar, a sessão guardada. Na abertura seguinte o `hydrate` entra **offline** com o `user` guardado (regra 10), mostrando o e-mail da conta excluída em Minha conta até o `/auth/me` responder `401`, o que pode demorar sem rede. O `logoutOnce` limpa antes do `signedOut` justamente por isso.                                                                                                                    | `session-store.ts` (`endSessionOnce`: `leave(notice)` e depois `clearLocalUserData`; `logoutOnce`: "The device is cleared before any network wait"; `hydrateOnce`: `enter(session.token, session.user)` antes do `refreshUser`)                              | Aceitável no MVP (a janela é curta e a falha é rara), mas registrar no Em aberto 5 que a consequência é "entra offline como a conta excluída até ter rede", e não só que "o token morto sai na próxima abertura". Alternativa barata: para `account_deleted`, limpar antes do `leave`, como o logout, mantendo a guarda de idempotência no início.                                                                                                                                                                                                                                             | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Solução 2 (limpar antes do `signedOut`, como o logout), Em aberto 5 (janela da falha dupla registrada), Plano de testes (ouvinte vê a sessão já apagada)                                       |
| 5   | baixa | O texto da tela não cita os pontos de localização, que ficam 90 dias depois da exclusão (base: art. 7 VI, não "prazo exigido por lei"). Hoje a tabela ainda não existe (0022), então nenhum motorista tem pontos.                                                                                                                                                                                                                                                                                                                                                                | STACK.md, inventário (`tracking_points`: mantidos, 90 dias, dono 0022); REGRAS 6.3 e 13 ("como … excluir os dados")                                                                                                                                          | Pôr em "Fora de escopo": o 0022 acrescenta à tela do motorista "Os pontos de localização das cargas ficam guardados por até 90 dias e depois são apagados." e ajusta "pelo prazo exigido por lei" para "pelo prazo da lei e dos termos".                                                                                                                                                                                                                                                                                                                                                       | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Fora de escopo (o 0022 acrescenta os pontos ao texto)                                                                                                                                          |
| 6   | baixa | Sem diálogo (Em aberto 4), o passo deliberado é a senha. Com `autoComplete="current-password"`, um gerenciador de senhas pode preencher o campo, e a exclusão vira um toque no botão vermelho. Não conferi se o Chrome ou o Safari preenchem um campo de senha sozinho, sem campo de usuário, ao carregar a página.                                                                                                                                                                                                                                                              | Solução 4, item 2 (`autoComplete="current-password"`)                                                                                                                                                                                                        | Manter o `autoComplete` (acessibilidade, gerenciadores). Nos Testes manuais, abrir `/delete-account` no Chrome e no Safari com a senha salva e anotar se o campo chega preenchido sem interação. Se chegar, reabrir o Em aberto 4.                                                                                                                                                                                                                                                                                                                                                             | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes (manual no Chrome e no Safari) e Em aberto 4 (reabre se preencher sozinho)                                                                                                     |

Sem achado nos outros pontos pedidos: o `401` com o `sessionExpiry` padrão só encerra se o token enviado ainda é o atual e adota só uma sessão guardada mais nova, sem nunca reabrir o `endedToken` (`onSessionExpired`, `handleExpiredTokenOnce`). Sem o sinal, a conferência `accountScope()?.userId === scope.userId` é síncrona com o começo do `endSessionOnce`, então não há janela entre a conferência e o `leave`. No `204` de outra conta, o `signIn` de B já limpou A com escopo `account` (`replaceSession`, `switching`). As outras abas saem pela chave vazia sem expor nada. O `409` só chega depois da senha certa (`delete`: `verifyPassword` antes do `findBlocker`), então os textos de carga ativa não revelam nada a quem não sabe a senha. A senha não vai para URL nem log (`client.ts` não loga; `redirect: "error"`).

### Lente: testability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidência                                                                                                                                                                                                                                                       | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decisão                                                                                                                                                                                                                                                                                                                        |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | média | O teste "Outra conta no meio" usa `otherTab.write(B)` com aviso imediato, então a releitura adota B **antes** do `204` e o passo 6 vê `userId` B. Ele não cobre a janela em que a outra aba já gravou B no armazenamento compartilhado e esta aba ainda não releu (evento `storage` a caminho, ou `applyStoredSession` esperando o `read`). Nessa janela o `accountScope()` ainda devolve A (estado em memória), o passo 6 chama `endSession("account_deleted")`, e o escopo `account` apaga `rastreio.session` e o dono: **a sessão de B**, que a outra aba usa, some e ela sai sem aviso. O `handleExpiredTokenOnce` lê o armazenamento antes de encerrar por isso; o caminho novo não lê.                                                      | `session-store.ts` (`accountScope` lê `state.user.id`; `endSessionOnce` limpa sem ler o armazenamento; `handleExpiredTokenOnce` lê antes); `memory-session.ts` (`otherTab.write(..., { notify: false })`); Plano de testes, linha "Outra conta no meio"         | Acrescentar o teste: pedido segurado, `otherTab.write(SHIPPER_SESSION, { notify: false })`, `204` → a sessão guardada continua a de B e o dono não é apagado. O teste vai falhar com o desenho atual: decidir a correção na Solução 2/4, por exemplo `endSession("account_deleted")` (ou um `endDeletedAccount(userId)` no store) que lê a sessão guardada e, se ela for de outro `user.id`, encerra só em memória e deixa a releitura adotar B.                                                                                                                                                                                                                                    | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → desenho corrigido: Solução 2 (`endDeletedAccount` lê a sessão guardada antes de limpar e adota B sem limpar), Solução 4 passo 5, Plano de testes (tela e store com `otherTab.write(SHIPPER_SESSION, { notify: false })` e depois `204`)           |
| 2   | média | Nenhum teste cobre a corrida com outro pedido da mesma conta: depois do commit da exclusão, um `GET /auth/me` em voo (foco da Minha conta na volta, `AppState` → `requestRefresh`) recebe `401` e pode chegar antes do `204`. O `401` encerra com `session_expired` (escopo `credential`). Quando o `204` chega, `accountScope()` é `null` e o passo 6 não faz nada. O login mostra "Sua sessão terminou." depois de uma exclusão que deu certo, e o dono fica. O resultado não foi decidido nem fixado em teste.                                                                                                                                                                                                                                 | `auth-context.tsx` (`AppState` "active" → `requestRefresh`); `account-screen.test.tsx` (releitura no foco); `session-store.ts` (`onSessionExpired` → `endSessionOnce("session_expired")`); Solução 4, passo 6; Em aberto 3                                      | Decidir o comportamento e escrever o teste: POST segurado, `fromOutside(() => store.refreshUser())` com `/auth/me` → `401`, depois `204`. Se o aviso deve ser `account_deleted`, o passo 6 precisa de um caminho para "a sessão desta conta acabou de terminar com o `endedToken` igual a `scope.token`", que troca o aviso e roda a limpeza `account`, coberto pelo teste. Se ficar como está, registrar isso no Em aberto 3 e fixar o resultado (`session_expired`, dono mantido) no teste, para ninguém mudar sem saber.                                                                                                                                                         | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → decidido: o `session_expired` do mesmo token (excluído) é promovido a `account_deleted`, com o escopo `account` limpo (dono apagado); de outro token/conta, nada. Solução 2 (tabela do `endDeletedAccount`), Em aberto 3, Plano de testes (store) |
| 3   | média | A linha "`204`, outra conta **ou sem sessão**" da tabela da Solução 4 e o Em aberto 3 não têm teste. O ramo "sem sessão" é o único em que o aviso **não** é `account_deleted` depois de uma exclusão feita.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Solução 4, tabela de resultados; Em aberto 3; Plano de testes (só "Outra conta no meio" e "Voltar durante o envio")                                                                                                                                             | Teste: pedido segurado, `fromOutside(() => store.logout())`, `204` → continua `signedOut` com `notice: null` (não `account_deleted`), nenhuma limpeza a mais (contar as chamadas do cleaner) e nenhum `POST /auth/logout` a mais além do próprio logout.                                                                                                                                                                                                                                                                                                                                                                                                                            | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Solução 2 (caso "nada" depois de `logout`), Em aberto 3, Plano de testes (store, `logout` no meio)                                                                                                                                                |
| 4   | média | "O texto da tela antes disso é o neutro" (teste do `401` sem outra sessão) não dá para observar. O `401` dispara `handleExpiredToken`, que lê o armazenamento e encerra. Com `flush()`, o erro da tela e o `signedOut` se resolvem no mesmo assentamento, e a tela desmonta antes de qualquer `expect`. O teste equivalente da Minha conta só confere o `/login`. Escrito assim, o teste passa mesmo se a tela mostrar "Sua sessão terminou".                                                                                                                                                                                                                                                                                                     | `account-screen.test.tsx`, "no newer session: the 401 ends it…" (só `/login` e o aviso); `memory-session.ts` (`holdNextRead`); `session-store.ts` (`handleExpiredTokenOnce` começa com `readSessionQuietly`)                                                    | Segurar a leitura do `401` com `t.session.holdNextRead()` antes do toque: conferir `getByRole("alert")` = "Não foi possível concluir. Tente de novo.", `queryByText(/Sua sessão terminou/)` nulo e ainda `signedIn`. Depois `open()` e conferir `/login` com "Sua sessão terminou. Entre de novo."                                                                                                                                                                                                                                                                                                                                                                                  | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes (`401` com `holdNextRead()`)                                                                                                                                                                                                      |
| 5   | média | Os testes do store para `account_deleted`, como estão descritos, quase não testam nada. (a) "falha duas vezes → aviso continua `account_deleted`" sempre passa, porque o `leave(notice)` vem antes da limpeza e nada muda o aviso depois. (b) "`endedToken` gravado (releitura com o mesmo token não entra)" só prova algo se a sessão continua guardada: com a limpeza bem-sucedida a releitura acha `null` e sai por outro caminho. (c) "nova tentativa só dele" não é conferido se ninguém contar as chamadas dos outros cleaners. (d) O `clearAccountData` herda do `clearDeviceForLogout` um retorno que perde as falhas de outros cleaners quando a nova tentativa do `session` dá certo (`return retry.failed`), e nenhum teste fixa isso. | `session-store.ts` (`endSessionOnce`: `leave` antes de `clearLocalUserData`; `clearDeviceForLogout` devolve só `retry.failed`); `session-store.test.ts` (padrão do contrato G com `failClear = 2` + `otherTab.write` do mesmo token; `accountData` é `jest.fn`) | Escrever como o contrato G do logout: `failClear = 2`, `endSession("account_deleted")` → o dono e o `fake-queue` foram apagados mesmo assim (`accountData` uma vez), e `otherTab.write(SESSION_A)` → continua `signedOut` com `account_deleted`, `getToken()` nulo e nenhum `/auth/me` a mais. `failClear = 1` → `session.current()` nulo e `accountData` chamado **uma** vez (a nova tentativa não repete os outros). Um caso de `session_expired` com `failClear = 1` confirma que ele **não** ganhou a nova tentativa (a sessão fica, como no teste atual da linha 803). Se o retorno do `clearAccountData` passar a ter consumidor, juntar as falhas das duas rodadas e testar. | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes (store: contrato G com `failClear = 2`, `failClear = 1` com `accountData` uma vez, `session_expired` sem nova tentativa); (d) registrado no comentário do `clearAccountData` (Solução 2), sem consumidor novo                     |
| 6   | baixa | O `noticeTone` é testado só como função. Nenhum teste prova que o login passa o `tone` ao `FormAlert`, e o commit 1 fica sem teste de ponta a ponta do caminho que ele cria (`endSession("account_deleted")` → login com o texto em cor de informação).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `login-screen.tsx` (`<FormAlert message={…} />` sem `tone`); `form-alert.test.tsx` (já confere a cor por `tone`)                                                                                                                                                | No `login-screen.test.tsx` do commit 1: store entrado, `fromOutside(() => store.endSession("account_deleted"))` → `/login`, `getByRole("alert")` com "Sua conta foi excluída." e `color: colors.label`. O mesmo com `session_expired` → `colors.danger`.                                                                                                                                                                                                                                                                                                                                                                                                                            | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes (login de ponta a ponta com a cor), Arquivos                                                                                                                                                                                      |
| 7   | baixa | O teste "Sem sinal" prova a exceção só pelo estado final. Uma prova direta e barata é o contrário do que a Minha conta confere hoje. O timeout de 15 s, que continua abortando (achado 1 de security-privacy), também fica sem teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `account-screen.test.tsx` (`expect(held?.init.signal.aborted).toBe(true)`); `client.ts` (`setTimeout(() => controller.abort(), timeoutMs)`)                                                                                                                     | Depois do `otherTab.write(DRIVER_AGAIN)`, `expect(held.init.signal.aborted).toBe(false)`. Se o achado 1 de security-privacy for aceito, o teste dele (`advance(15_000)` com o pedido segurado) entra nesta mesma suíte.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes ("Sem sinal" confere `signal.aborted` falso; teste do timeout na mesma suíte)                                                                                                                                                     |
| 8   | baixa | Detalhes do Plano de testes que não batem com o código. (a) `otherTab.write(DRIVER_AGAIN, { silent })`: a opção é `{ notify: false }`. (b) `DRIVER_AGAIN` é local do `account-screen.test.tsx`, e não um export do `render-with-auth`. (c) "os cinco textos" contra seis linhas no Objetivo (o cabeçalho "Ao excluir a conta:" fica de fora?). (d) "Ordem na árvore" não tem helper: no RNTL não há consulta de ordem.                                                                                                                                                                                                                                                                                                                            | `memory-session.ts` (`NotifyOption`); `account-screen.test.tsx:31`; Objetivo                                                                                                                                                                                    | (a) Corrigir para `{ notify: false }`. (b) Mover `DRIVER_AGAIN` para `render-with-auth.tsx`, já que são dois consumidores. (c) Exportar os textos como uma constante da tela e conferir todos. (d) Comparar os índices no texto achatado de `screen.toJSON()`: cada linha antes de "Senha" e antes do botão.                                                                                                                                                                                                                                                                                                                                                                        | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Plano de testes (`{ notify: false }`; `DRIVER_AGAIN` exportado de `render-with-auth.tsx`; `DELETION_NOTICE_LINES` com as seis linhas; ordem pelos índices no `screen.toJSON()` achatado), Arquivos                                                |
| 9   | baixa | Lacunas pequenas. O `destructive` do `SubmitButton` não tem teste (cor de perigo). No `429`, falta conferir que houve **um** `POST` depois do `advance(720_000)`, ou seja, sem repetição automática (regra 11), como faz a Minha conta. O `deletionErrorMessage` é puro e exportado, mas só é testado pela tela.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `submit-button.tsx` (`backgroundColor: colors.tint`); `account-screen.test.tsx:264` ("one POST"); Solução 4, `deletionErrorMessage`                                                                                                                             | Um caso de componente para `destructive` (`colors.danger`) e outro sem ele (`colors.tint`). `expect(t.http.callsTo(DELETE)).toHaveLength(1)` depois da espera. Um `it.each` unitário do `deletionErrorMessage`: `403` → "Senha incorreta.", `401` → neutro, `active_load` por papel, `429` com "{wait}".                                                                                                                                                                                                                                                                                                                                                                            | aceito (orquestrador, sob a aprovação antecipada do usuário de 2026-12-04) → Arquivos (`submit-button.test.tsx`), Plano de testes (`destructive`, um só `POST` no `429`, `it.each` do `deletionErrorMessage`)                                                                                                                  |

Sem achado na divisão em commits: o commit 1 fecha o typecheck sozinho (o `Record<SessionEndNotice, CleanupScope>` e o `switch` exaustivo do `noticeMessage` ganham o caso no mesmo commit; `endSession` no `useAuth` sem consumidor não é erro do Biome) e traz os próprios testes; o commit 2 só acrescenta. A tabela de 8 combinações do `activeLoadMessage` cobre o produto papel × `ACCOUNT_DELETION_BLOCKING_STATUSES` (4 status), com a exaustividade provada pelo typecheck. Os casos `403`/`409`/`503`/`400`/duplo toque/"voltar" durante o envio são viáveis com o `scriptedFetch` e os helpers que já existem.

## Decisões do usuário

- 2026-12-04 (herdada): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a D) para
  concluir o MVP; PRs de até ~1.300 linhas, divididos quando passarem disso.
- 2026-12-07: plano escrito sob essa aprovação, a partir da linha 0018 da "Divisão" do 0017. Padrões do
  "Em aberto" (1 a 8) escolhidos sob a mesma aprovação e reversíveis; o item 1 (`sessionExpiry` padrão
  em vez do `"return"` do 0009) é a proposta do 0017, registrada como padrão que o usuário pode
  reverter. Correção da linha da "Divisão" do 0017: a senha errada é `403 invalid_credentials`, não
  `forbidden`. Estimativa: ~860 linhas de código e testes.
- 2026-12-07 (consolidação, decisões do orquestrador sob a aprovação antecipada do usuário de
  2026-12-04): rodaram duas lentes (security-privacy e testability), porque o 0018 se apoia em
  contratos já revisados sob seis lentes nos planos anteriores. Todos os achados aceitos:
  - security-privacy 1: o timeout de 15 s continua valendo; em `network`/`unexpected` da exclusão, texto
    próprio ("Não foi possível confirmar a exclusão…") e `requestRefresh()`, para o `401` do
    `/auth/me` encerrar a sessão morta; teste com o pedido segurado e `advance(15_000)`.
  - security-privacy 2: inventário ("Aparelho") e "Cliente HTTP" da STACK.md atualizados na
    implementação (casos em que só o escopo `credential` é limpo e o `account-owner` fica); nota para o
    0021/0023 decidirem a fila e as fotos de uma conta excluída em outro aparelho.
  - security-privacy 3: o texto do motorista em rastreio diz "e você não recebe o prêmio", conferido no
    `it.each`.
  - security-privacy baixos: a exclusão limpa o aparelho **antes** do `signedOut`, como o logout (coube
    no desenho); a janela da falha dupla está no Em aberto 5; pontos de localização com o 0022;
    preenchimento automático nos testes manuais.
  - testability 1: desenho corrigido. O fim por exclusão vira o método `endDeletedAccount` do store, que
    lê a sessão guardada antes de limpar; se ela for de outra conta, não limpa nada e adota.
  - testability 2: decidido que um `session_expired` do mesmo token (excluído) é promovido a
    `account_deleted` quando o `204` chega: o aviso vira "Sua conta foi excluída." e o escopo `account`
    é limpo (dono removido). De outro token ou outra conta, nada.
  - testability 3 a 9: aceitos como recomendados.
  - Continuam padrões reversíveis pelo usuário: `401` → `"end"` (Em aberto 1), pedido sem sinal da conta
    (Em aberto 2), sem diálogo de confirmação (Em aberto 4) e os textos com os `[A CONFIRMAR]` herdados
    (Em aberto 7).
  - Estimativa refeita: ~1.230 linhas de código e testes (teto ~1.300). Status → `aprovado`.

## Implementação

(Preenchido pelo feature-implementer, 2026-12-07.)

Um PR, três commits (o plano previa dois; o plano e a STACK.md foram para um commit de docs à parte,
a pedido do orquestrador). ~1.110 linhas de código e testes (+1.111/−20), abaixo do teto de ~1.300.

1. `feat(mobile): end the session as a deleted account` (+342/−14):
   - `apps/mobile/src/features/auth/session-store.ts`: `account_deleted` no `SignedOutNotice`;
     `endDeletedAccount` (transição; a tabela da Solução 2: lê a sessão guardada primeiro, decide
     pelo estado depois da leitura, outra conta guardada → `deadToken` + releitura sem limpar, mesma
     conta → `endedToken`, `replaceToken(null)`, `clearAccountData()` e só então `signedOut`,
     promoção do `session_expired` do mesmo token encadeada no `pendingCleanup`);
     `clearDeviceForLogout` → `clearAccountData()` com o comentário "only the session result is
     merged"; `accountScope()` virou função interna (mesmo comportamento) para o
     `endDeletedAccount` usá-la; comentários "Plan 0018 adds"/"maps its notice" trocados.
   - `apps/mobile/src/features/auth/auth-context.tsx`: `endDeletedAccount` no `useAuth`.
   - `apps/mobile/src/features/auth/login-screen.tsx`: caso `account_deleted`, `noticeTone`, `tone`
     no `FormAlert` do aviso.
   - Testes: `session-store.test.ts` (describe "endDeletedAccount (plan 0018)", 11 casos),
     `login-screen.test.tsx` (texto/tom e ponta a ponta com a cor), `auth-context.test.tsx` (só o
     `endDeletedAccount` no store falso, exigido pelo tipo `SessionStore`).
2. `feat(mobile): add the delete account screen` (+769/−6):
   - `apps/mobile/src/api/auth-api.ts` (`deleteAccount`, sem `signal`, `sessionExpiry` padrão),
     `apps/mobile/src/components/submit-button.tsx` (`destructive`) e `submit-button.test.tsx`,
     `apps/mobile/src/features/account/active-load-message.ts` e `.test.ts`,
     `apps/mobile/src/features/account/delete-account-screen.tsx` e `.test.tsx`,
     `apps/mobile/src/app/(app)/delete-account.tsx`, `apps/mobile/src/features/account/account-screen.tsx`
     (link) e `.test.tsx` (link nos dois papéis; `DRIVER_AGAIN` do helper),
     `apps/mobile/src/test/render-with-auth.tsx` (exporta `DRIVER_AGAIN`).
3. `docs: describe the delete account screen`: `docs/STACK.md` (Solução 5: "App" de abertura,
   contrato da tela, linha "Aparelho" do inventário, "Cliente HTTP" sem "exclusão", exceção do sinal
   no "Escopo da conta", `sessionExpiry` padrão no contrato do `401`, transições, `useAuth`, Minha
   conta, nova entrada "Excluir conta", `SubmitButton` `destructive`; o `pnpm format` realinhou a
   tabela do inventário) e este plano.

**Desvios do plano**

- `PIX_EXPIRY_MINUTES` não foi criado: o `shared` já tem `RULES.PIX_VALID_MINUTES = 30` (regra 4.2),
  e o `activeLoadMessage` o importa (o próprio plano manda importar quando o valor estiver no
  `shared`). `RECEIPT_DEADLINE_HOURS = 96` ficou local, como previsto. O texto continua com "30
  minutos" (conferido no teste).
- `deletionErrorMessage` devolve `string | null`: `null` para `invalid_body` (o plano diz que ele não
  tem texto geral e vai para o campo); o `it.each` unitário confere esse caso também.
- `auth-context.test.tsx` não estava na tabela de Arquivos: o store falso precisa do método novo para
  o typecheck (+1 linha).
- O teste do link em Minha conta não confere a cor: o `Link` aplica o estilo no `Text` externo e o
  `getByText` devolve o interno; o teste confere o link nos dois papéis, a rota e o "voltar".
- `.expo/types/router.d.ts` (ignorado pelo git) foi regenerado sem Metro, chamando o
  `regenerateDeclarations` do `@expo/router-server` por um script temporário no scratchpad (apagado),
  para o `typedRoutes` aceitar `href="/delete-account"` localmente.

**Mutações (guardas provadas, todas revertidas; arquivo final idêntico ao de antes)**

| Mutação                                                                                                 | Testes que falharam                                                                                                                             |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `endDeletedAccount` sem a guarda "sessão guardada de outro `user.id`" (`if (false)`)                    | store: "another account stored by another tab, not read yet…"; tela: "another account stored but not read yet: B's session and the owner stay…" |
| sem a promoção `session_expired` → `account_deleted` (`&& false`)                                       | store: "a concurrent 401 of the same token ended it first → promoted to account_deleted, owner cleared"                                         |
| promoção sem conferir `endedToken === deleted.token`                                                    | store: "a session_expired of another token, or another session stored after it → nothing"                                                       |
| `signedOut` antes da limpeza no caso da mesma conta                                                     | store: "same account: clears every cleaner once, before the signedOut…"                                                                         |
| `network`/`unexpected` com o texto padrão (`messageForSignedInAction`) em vez de `DELETION_UNCONFIRMED` | `deletionErrorMessage` › network e › unexpected; tela: "no network…", "an unexpected body…", "the 15 s timeout…"                                |
| sem o `requestRefresh()` em `network`/`unexpected`                                                      | tela: "no network…", "an unexpected body…", "the 15 s timeout…" (nenhum `GET /auth/me` disparado)                                               |

**Comandos e resultado**

- Por commit (estados intermediários montados a partir das cópias, um projeto jest por vez):
  commit 1 → `pnpm lint` ok, `tsc --noEmit` ok, jest native 36 suítes/595 testes ok, jest web 5/27
  ok; commit 2 → lint ok, tsc ok, native 39/639 ok, web 5/27 ok. Estado final restaurado e conferido
  arquivo a arquivo (idêntico).
- Final: `pnpm format` (sem mudanças) e `pnpm check` (lint, typecheck e testes de todos os pacotes)
  verdes. Banco não tocado (sem migration); `pnpm db:migrate`/`pnpm test:db` não se aplicam. Nenhum
  dev server nem Postgres iniciado.
- Testes manuais (web com `MAIL_TRANSPORT=console`; Chrome e Safari com senha salva) não rodados:
  ficam para a seção "Testes manuais".

## Auditoria

(Preenchido pelo implementation-auditor, 2026-12-07, sobre o working tree de `feat/delete-account`
contra `HEAD` = `f3a9207`.)

Verificação rodada: `pnpm lint` ok (261 arquivos), `tsc --noEmit` do mobile ok, jest `native` 39
suítes/639 testes ok e jest `web` 5/27 ok (um projeto por vez). Banco não tocado. Diff: +392/−20 nos
arquivos alterados e 719 linhas nos 6 arquivos novos (~1.110, como diz a Implementação).

### Completude

Planejado e feito (item a item):

- **Solução 1** (`auth-api.ts`): `deleteAccount(api, token, body)` com `auth: { token }`, sem `signal`,
  `sessionExpiry` padrão e `response: null`; o comentário cita o timeout de 15 s. Confere.
- **Solução 2** (`session-store.ts`): `account_deleted` no `SignedOutNotice`; `SessionEndNotice` e
  `END_SESSION_SCOPE` sem mudança, com os comentários trocados; `endDeletedAccount` em `inTransition`.
  `endDeletedAccountOnce` lê a sessão guardada (`readSessionQuietly`, falha → `null`) **antes** de
  decidir e decide pelo `accountScope()` depois da leitura. As cinco linhas da tabela batem:
  (1) mesma conta + guardada de outro `user.id` → `deadToken = current.token`, `runner.request()`,
  nada limpo; (2) mesma conta + `null`/mesma conta/leitura falha → `endedToken`, `replaceToken(null)`,
  `clearAccountData()` aguardado e **só depois** `setState(signedOut, "account_deleted")`;
  (3) `signedOut`/`session_expired` com `endedToken === deleted.token` e guardada `null` ou o próprio
  token → `setState` na hora e `pendingCleanup.then(clearAccountData)`; (4) mesma situação com outra
  sessão guardada → nada; (5) resto → nada. Nenhum caminho chama `/auth/logout`.
  `clearDeviceForLogout` → `clearAccountData()` com o comentário "only the session result is merged".
- **`useAuth`** expõe `endDeletedAccount`. **Login**: `case "account_deleted"`, `noticeTone`
  exaustivo, `tone` no `FormAlert` do aviso.
- **Solução 3**: `activeLoadMessage` com `switch` exaustivo duplo; os 8 textos batem com a tabela
  (motorista `linked` e `tracking` dizem "não recebe o prêmio"). Desvio aceitável: usa
  `RULES.PIX_VALID_MINUTES` do `shared` em vez de criar `PIX_EXPIRY_MINUTES` (o plano manda importar
  quando existir).
- **Solução 4**: rota fina, link vermelho em Minha conta (dois papéis), `DELETION_NOTICE_LINES` (6
  linhas, antes do campo), `PasswordField` com `current-password`, `SubmitButton destructive`,
  validação local sem gastar tentativa, `accountScope()` capturado, `endDeletedAccount`/`requestRefresh`
  **dentro** da ação do `useSubmit`, `deletionErrorMessage` puro (`invalid_body` → `null`, desvio
  registrado), `403` → "Senha incorreta." com foco e senha mantida, nenhum `router.replace`.
- **Solução 5** (STACK.md): linha de abertura do "App", contrato da tela, inventário "Aparelho" com os
  casos de escopo `credential` e a nota para 0021/0023, "Cliente HTTP" com "(logout)", exceção do
  sinal no "Escopo da conta", `sessionExpiry` padrão no contrato do `401`, `useAuth`, Minha conta,
  entrada "Excluir conta" e `destructive`. Tudo presente.
- **Plano de testes**: todas as linhas automatizáveis têm teste (conferido nome a nome). As duas
  linhas manuais (duas abas + e-mail no log; preenchimento automático no Chrome/Safari) **não foram
  rodadas**.

Feito sem estar no plano: `auth-context.test.tsx` (+1 linha, exigida pelo tipo; registrado);
`accountScope` virou função interna (mesmo comportamento). Nada mais.

Divergência de documentação: a seção "Implementação" fala em "um PR, três commits", mas nada foi
commitado: o working tree tem tudo sem commit, e os três estados intermediários estão só como cópias
em `scratchpad/0018-commit{1,2,3}`. Os commits ainda precisam ser criados (ou o texto ajustado).

Limpeza do implementador: o script temporário do `regenerateDeclarations` não está mais no
scratchpad; `.expo/types/router.d.ts` existe e cita `/delete-account` (3 ocorrências); os
diretórios ignorados do repo (`node_modules`, `.expo`, `dist`, `.turbo`, `apps/api/.env`, só a
existência conferida, sem ler) continuam lá; `git stash` vazio; o scratchpad mantém as cópias de
planos anteriores (0004 em diante) e o diretório irmão `~/Developer/study/guru-simulator` existe.
Nenhuma evidência de algo apagado fora do repo/scratchpad.

### Edge cases

| Caso                                                                                    | Resultado                                                                                                                                                                                                                                                                                                                                  | Evidência                                                                                                                              |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Outra aba trocou para **B** e esta já releu (estado B) quando o `204` de A chega        | **trata**: `accountScope().userId` é B → cai no "nada"; B segue entrado, sem aviso                                                                                                                                                                                                                                                         | tela: "another account already adopted…"                                                                                               |
| Outra aba gravou **B** e esta **ainda não releu**                                       | **trata**: lê B antes de limpar → `deadToken` + releitura; sessão e dono de B ficam                                                                                                                                                                                                                                                        | store: "another account stored by another tab, not read yet…"; tela: "…stored but not read yet…"; mutação `if (false)` derruba os dois |
| Outra aba gravou um token **novo da mesma conta** (C) antes do `204`                    | **trata**: C também morreu na API → limpa tudo, `account_deleted`                                                                                                                                                                                                                                                                          | store `it.each` "a newer token of the same account"; tela "no signal…" (`signal.aborted` falso)                                        |
| `401` concorrente do `/auth/me` (mesmo token) chega antes do `204`                      | **trata**: promovido a `account_deleted`, dono apagado; o `pendingCleanup` é trocado no mesmo tick do `setState`, então um `signIn` logo depois espera a limpeza                                                                                                                                                                           | store: "a concurrent 401 of the same token…"                                                                                           |
| Ordem inversa (o `204` lê primeiro, depois o `401`)                                     | **trata**: `replaceToken(null)` faz o `handleExpiredTokenOnce` sair por `currentToken !== sentToken`                                                                                                                                                                                                                                       | leitura do código (`handleExpiredTokenOnce`, 1ª conferência)                                                                           |
| `session_expired` de **outro** token, ou outra sessão guardada depois                   | **trata**: nada                                                                                                                                                                                                                                                                                                                            | store: "a session_expired of another token…"                                                                                           |
| `logout` antes do `204`                                                                 | **trata**: aviso fica `null`, sem limpeza nem `/auth/logout` a mais                                                                                                                                                                                                                                                                        | store: "a logout first…"                                                                                                               |
| `logout` **durante** a limpeza do `endDeletedAccount` (estado `signedIn`, token `null`) | **falha de forma segura**: o `logoutOnce` espera o `pendingCleanup`, limpa de novo e grava `signedOut` com `notice: null` por cima do `account_deleted` (o aviso se perde; nada vaza, sem `/auth/logout` porque o token é `null`). Só alcançável se outro ponto da UI chamar `logout` nessa janela de milissegundos                        | leitura do código (`logoutOnce` → `await pendingCleanup`; continuações na ordem de registro)                                           |
| Chamada repetida (idempotência)                                                         | **trata**: a 2ª cai no "nada" (já `account_deleted`); durante a 1ª (token `null`, `signedIn`) também cai no "nada"                                                                                                                                                                                                                         | store: "…idempotent"                                                                                                                   |
| Leitura da sessão **rejeita**                                                           | **limpa como mesma conta** (decisão do plano). Em tese apagaria a sessão de B se B estivesse guardada e ilegível; na prática as plataformas não rejeitam (item ilegível vira `null`, comentário do `previousOwners`)                                                                                                                       | store `it.each` "the read rejects"                                                                                                     |
| Outra aba grava B **entre a leitura e o `removeItem`** (TOCTOU)                         | **quebra em tese**: o escopo `account` apagaria a chave de B e a aba de B sairia sem aviso. Janela de milissegundos no web; no caso da promoção a janela inclui o `await pendingCleanup`. É o mesmo risco já aceito no `logoutOnce` e no `replaceSession` (nenhum lê de novo antes de limpar); `localStorage` não tem transação entre abas | leitura do código; não reproduzível no `memory-session` sem gancho entre `read` e `clear`                                              |
| Falha dupla do cleaner `session`                                                        | **falha de forma segura** (contrato G): dono e fila apagados, `endedToken` impede readoção, aviso `account_deleted`; a sessão morta fica e a próxima abertura entra offline como a conta excluída até o `401` (Em aberto 5)                                                                                                                | store: "contract G…"                                                                                                                   |
| Timeout de 15 s / `502` de proxy depois do commit                                       | **trata**: `DELETION_UNCONFIRMED` + `requestRefresh()`; o `401` do `/auth/me` leva ao login com "Sua sessão terminou." (não "Sua conta foi excluída.", Em aberto 1) e o dono fica até o próximo `signIn` (inventário)                                                                                                                      | tela: "the 15 s timeout…", it.each rede/502                                                                                            |
| **Offline** de verdade (o `fetch` rejeita na hora)                                      | **trata, com texto impreciso**: mostra "Não foi possível confirmar a exclusão. Se ela aconteceu…", embora o pedido nem tenha saído; o `requestRefresh` também falha e nada muda. Seguro, mas o texto não diz "confira a internet"                                                                                                          | `deletionErrorMessage` (`network` → `DELETION_UNCONFIRMED` sem distinguir)                                                             |
| `500` da API                                                                            | **trata**: o service só responde erro antes do commit (o pós-commit é best effort e nunca lança), então o texto padrão está certo                                                                                                                                                                                                          | `account-deletion.service.ts`, passo 5 ("never throws")                                                                                |
| Exclusão simultânea em dois aparelhos/abas da mesma conta                               | **falha de forma segura**: o segundo recebe `401` (linha sumiu) → neutro, depois "Sua sessão terminou." (ou sai pela chave vazia no web)                                                                                                                                                                                                   | service passo 2 (`→ 401`); contrato do `401`                                                                                           |
| `409` com `loadStatus` fora do enum                                                     | **falha de forma segura**: o cliente valida o corpo → `unexpected` → `DELETION_UNCONFIRMED` + releitura                                                                                                                                                                                                                                    | `client.ts` (`unexpected` para corpo fora do contrato)                                                                                 |
| Duplo toque / "go" durante o `429` ou `503`                                             | **trata**: `useSubmit` devolve `null`; um só `POST`                                                                                                                                                                                                                                                                                        | tela: "two taps…", "429…one POST"                                                                                                      |
| "Voltar" durante o envio                                                                | **trata**: a ação roda até o fim fora da tela                                                                                                                                                                                                                                                                                              | tela: "back during the send…"                                                                                                          |
| `Retry-After` 720 → "12 minutos"; limites numéricos                                     | **trata** (herdado do `useSubmit`/`messageForSignedInAction`)                                                                                                                                                                                                                                                                              | tela: "429…"                                                                                                                           |
| Fuso horário                                                                            | não se aplica (nenhuma data na tela; o e-mail com `deletedAt` é da API)                                                                                                                                                                                                                                                                    | —                                                                                                                                      |
| Conta nova com o **mesmo e-mail** criada em outra aba antes do `204`                    | **trata**: a comparação é por `user.id`, não por e-mail → adota a conta nova sem limpar                                                                                                                                                                                                                                                    | leitura do código (`stored.user.id !== deleted.userId`)                                                                                |
| `[A CONFIRMAR]` herdados                                                                | os 96 h (6.4) ficam numa constante local com o comentário; o crédito que se perde (regra 3) só no texto do embarcador. **Lacuna:** o texto do embarcador em `tracking` não diz o prazo de 96 h (o Objetivo pede "a ação que destrava e o prazo"; a tabela da Solução 3 omitiu), embora a carga dele também feche sozinha                   | `active-load-message.ts`, `shipperMessage("tracking")`                                                                                 |
| Botões citados no `409` ("Encerrar carga", "Cancele", "Desista") ainda não existem      | **aceito** (Fora de escopo); hoje o `409` é inalcançável (não há cargas)                                                                                                                                                                                                                                                                   | Fora de escopo                                                                                                                         |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                    | Agora ou depois                                                                                                                                          |
| ------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) texto do embarcador em `tracking` sem o prazo de 96 h, ao contrário do motorista e do Objetivo; (b) `network` por falta de rede imediata mostra "Se ela aconteceu…" em vez de pedir para conferir a internet (distinguir timeout/abort de `fetch` rejeitado exigiria um `kind` novo no cliente)    | Depois: (a) no 0024 (fechamento), quando o prazo for ao `shared` e o `409` passar a ser alcançável; (b) melhoria de texto, seguro como está              |
| Modelagem / design              | 9    | Janela TOCTOU entre a leitura da sessão e a limpeza (também no `logoutOnce`/`replaceSession`): reler a chave logo antes do `clear` do cleaner `session`, ou um cleaner `session` que só apaga se o `user.id` guardado ainda é o esperado (compare-and-delete)                                          | Depois: herdado, janela de milissegundos, exige mudança no contrato dos cleaners de todos os fluxos; vale um plano de endurecimento próprio              |
| Legibilidade                    | 9    | `endDeletedAccountOnce` mistura duas formas de limpar (aguarda e depois `setState` vs `setState` e depois aguarda): um comentário de uma linha no caso da promoção explicando por que a ordem é inversa (já está `signedOut`, a sessão saiu pelo escopo `credential`)                                  | Depois: cosmético                                                                                                                                        |
| Testes                          | 9    | (a) nenhum teste de tela para a promoção e o `logout` no meio (só no store, como o plano pediu); (b) `409` na tela com 2 das 8 combinações (as 8 no unit); (c) TOCTOU sem teste (exigiria gancho no `memory-session` entre `read` e `clear`); (d) `logout` durante a limpeza (aviso perdido) sem teste | Depois: (a)/(b) a cobertura unitária basta e as mutações provaram as guardas; (c)/(d) junto com o endurecimento do design                                |
| Escalabilidade                  | 10   | Nada: um `POST` por toque, sem repetição automática, releitura coalescida pelo `refreshRunner`; nenhum custo por número de abas além do evento `storage` que já existe                                                                                                                                 | —                                                                                                                                                        |
| Segurança / privacidade         | 9    | (a) teste manual de preenchimento automático (Chrome/Safari) não rodado, e ele decide o Em aberto 4 (sem diálogo); (b) TOCTOU que, em tese, apagaria a chave de B; (c) caminhos de escopo `credential` deixam o `account-owner` (só o `user.id`) até o próximo `signIn` (documentado no inventário)    | (a) **Agora** (antes do merge, pelo usuário: é a condição do próprio plano para manter "sem diálogo"); (b) depois (ver design); (c) depois, 0021/0023    |
| Manutenibilidade                | 9    | `RECEIPT_DEADLINE_HOURS` duplicado localmente até o 0024; os textos do `409` são longos e citam botões que ainda não existem (cada plano 0019–0024 precisa lembrar de conferir a sua linha)                                                                                                            | Depois: previsto no plano (0019–0024)                                                                                                                    |
| Documentação                    | 8    | (a) "Implementação" diz "um PR, três commits" mas nada está commitado (só cópias em `scratchpad/0018-commit{1,2,3}`); (b) "Testes manuais" vazio; (c) a lacuna do prazo do embarcador em `tracking` não está registrada no plano                                                                       | (a) **Agora**: criar os três commits (ou corrigir o texto) antes de abrir o PR; (b) **agora**, junto com o item de segurança (a); (c) depois, com o 0024 |

**Itens "agora":**

1. Criar os três commits descritos na "Implementação" (hoje tudo está sem commit no working tree), ou
   ajustar o texto para refletir o estado real, antes de abrir o PR empilhado.
2. Rodar os testes manuais do plano antes do merge (usuário): duas abas no web (a outra vai ao login;
   e-mail de aviso no log; login antigo → "E-mail ou senha incorretos."; cadastro com o mesmo e-mail
   funciona) e o preenchimento automático no Chrome e no Safari em `/delete-account`; se o campo chegar
   preenchido sem interação, reabrir o Em aberto 4 (diálogo de confirmação). Registrar em "Testes
   manuais".

Nenhuma correção de código é necessária agora: as regras e as tabelas das Soluções 2 a 4 estão
implementadas e provadas por teste, e as lacunas encontradas são seguras ou herdadas.

## Testes manuais

(O que foi testado à mão e o resultado.)
