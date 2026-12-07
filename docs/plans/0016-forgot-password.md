# 0016 — Contas (app): esqueci a senha (pedido do link, espera depois do envio, links no login e no cadastro)

- **Status:** commitado
- **Branch:** feat/forgot-password (empilhada sobre `feat/reset-password`, o 0015; o PR aponta para
  ela até o 0015 entrar na `main`)
- **Regras:** 3 (recuperação de senha por e-mail), 11 (limites de tentativas: `429` com
  `Retry-After`, nenhuma repetição automática, nenhum envio que só gasta a cota), 2.6 e 13 (o e-mail
  digitado não vai para URL nem log; a resposta não revela se a conta existe), 1 (site e app com o
  mesmo código). Desenho herdado: "Desenho revisado para o 0015" do plano 0014, seções A (as saídas
  do `LinkProblem`), C ("Esqueci a senha") e D (`requestPasswordReset`, `FormAlert tone`), com os
  achados das seis lentes já aceitos lá (scalability 1: espera de 60 s; testability 8: o segundo
  envio é anunciado; Em aberto 6: o e-mail do login não vem pela URL). Peças movidas do 0015 (ver a
  "Divisão" do 0015) e pendências da Auditoria do 0014 (Notas, Testes (b); Edges 10 e 11).

## Objetivo

Quem esqueceu a senha consegue, **sozinho e sem suporte**, pedir o link de nova senha pelo app ou
pelo site, e quem caiu num link que não vale mais consegue pedir outro com um toque:

- **"Esqueci a senha" no login.** Abaixo do campo de senha, o link "Esqueci a senha" abre a tela
  "Esqueci a senha": um campo de e-mail, o botão "Enviar link" e "Voltar para o login". O e-mail
  digitado no login **não** é levado para lá (0014, Em aberto 6): ele nunca passa pela URL.
- **A resposta é a mesma, exista a conta ou não** (0005, decisão 7; regras 2.6 e 13). Depois do
  envio, a tela diz "Se houver uma conta com ana@example.com, enviamos um link para criar uma nova
  senha. Confira também a caixa de spam. Você pode pedir de novo em 1 minuto.". A tela "Esqueci a
  senha" não revela quem tem conta (o cadastro continua revelando pelo `email_taken`, resíduo
  aceito no 0005, Em aberto 3; security-privacy 3).
- **Sem rajada de reenvios** (0014, scalability 1; regra 11). Depois do envio o botão vira "Enviar
  de novo" e fica desligado por 60 s. Quando a espera acaba, a última frase vira "Não chegou? Você
  pode pedir de novo.". Quem toca de novo e de novo enquanto o e-mail não chega não queima as 3
  tentativas por hora em segundos nem fica 1 h preso num `429`. Digitar **outro** e-mail religa o
  botão na hora (outro destinatário, outra vaga do limite); apagar e redigitar o mesmo e-mail não
  religa (security-privacy 1).
- **O segundo envio dá retorno** (0014, testability 8): o texto muda ("Não chegou?…" → "Você pode
  pedir de novo em 1 minuto."), então o leitor de tela anuncia de novo.
- **"Este e-mail já tem uma conta." no cadastro tem saída para quem esqueceu a senha.** Ao lado de
  "Ir para o login" aparece "Esqueci a senha".
- **Link vencido, cortado ou ausente → "Pedir um novo link".** Na tela "Nova senha" (0015), sem
  sessão, os três problemas de link ganham o link "Pedir um novo link", que abre "Esqueci a senha".
  Entrado, o link não aparece (o grupo `(auth)` não abre com sessão).

Sem mudança na API: `POST /auth/password-reset/request` já existe (0005) e já responde `202` sempre.

**Como saberemos que deu certo:** `pnpm check` verde com os testes do "Plano de testes" (os dois
projetos jest). À mão, no `pnpm web` com `MAIL_TRANSPORT=console`: "Esqueci a senha" no login → o
e-mail → o link aparece no log da API → a tela "Nova senha" do 0015 → entra com a senha nova
(Testes manuais).

## Fora de escopo

- **Mostrar a conta do link antes de usá-lo** (`peek`): continua contrato do plano 0024 (0014,
  Fora de escopo).
- **`/verify-email`, minha conta e excluir conta:** **0017**. O 0017 reusa o `useResendCooldown`
  (no "Enviar link de confirmação", mesmo limite de 3/h) e passa o próprio `requestHref` ao
  `LinkProblem`.
- **Espera que sobrevive à saída da tela.** A espera de 60 s vive na montagem da tela: sair e voltar
  zera a espera. O limite de verdade continua na API (`reset_request_email` 3/h,
  `reset_request_ip` 30/h). Guardar a espera fora da tela (store, armazenamento) fica para quando
  houver dado de uso pedindo (Em aberto 6).
- **Auditoria do 0015, Edge case 3 ("depois"):** um resultado de link de um token velho sobre um
  `none` de outro token troca só o texto. Continua pendente, sem plano.
- **Auditoria do 0014, Edge case 8 (`endedToken = previousToken`):** continua pendente, sem plano.
- **Deep link no app nativo:** **0026**. O link do e-mail continua abrindo no navegador do celular.

## Solução

### 1. `useResendCooldown` (`src/hooks/use-resend-cooldown.ts`; 0014, scalability 1; regra 11)

```ts
/** The wait after a request that went out (`202`), before the same email can be asked again. */
export const RESEND_COOLDOWN_SECONDS = 60;

export type ResendCooldown = {
  /** For the render (button off, the notice text). */
  coolingDown: boolean;
  /** For the submit handler: a ref, so a submit in the same render cycle is already blocked. */
  isCoolingDown(): boolean;
  /** Starts (or restarts) the wait. */
  start(): void;
};
export function useResendCooldown(seconds?: number): ResendCooldown;
```

- Um `setTimeout` guardado numa ref, como o `useSubmit` (`use-submit.ts`): `start` limpa o timer
  anterior e marca a ref e o estado; o fim do timer desmarca os dois. Um efeito de montagem limpa o
  timer ao desmontar (nenhum timer vivo, nenhum `setState` depois de desmontar).
- Sem `cancel`: editar o e-mail não cancela a espera (security-privacy 1, Solução 2), então nenhum
  uso pediria o método. O 0017 também não precisa (o e-mail da verificação é o da conta).
- Separado do `useSubmit` de propósito: o `useSubmit` desliga o botão por causa de um **erro**
  (`429`/`503`, pelo `Retry-After`) e nunca depois de um sucesso (0010, decisão 6). A espera do
  `202` vale para **um** e-mail, e quem decide se o campo é o mesmo e-mail é a tela. O botão fica
  desligado com `submit.coolingDown || sameEmailCoolingDown` (Solução 2).
- A espera não tem contagem regressiva, como o `429` (`formatRetryAfter`, sem relógio na tela): o
  texto diz "em 1 minuto" (`formatRetryAfter(RESEND_COOLDOWN_SECONDS)`) até a espera acabar.

### 2. Tela "Esqueci a senha" (`/forgot-password` no grupo `(auth)`; 0014, Desenho C; regras 3 e 11)

**Rota:** `src/app/(auth)/forgot-password.tsx` (arquivo fino) →
`src/features/auth/forgot-password-screen.tsx` (`ForgotPasswordScreen`). Fica no `(auth)` (0014,
componentização, nota final; decisão 10 do 0009): só abre sem sessão, e o guarda manda quem está
entrado para `/`. O `anchor = "login"` do `(auth)/_layout.tsx` deixa o login embaixo quando a tela
é aberta direto. Título "Esqueci a senha" (`Stack.Title`; no web, o título da aba). Não há
constante em `route-names.ts` (ela só existe para ações de navegação). O `typedRoutes` confere o
`href="/forgot-password"` só localmente, com o `.expo/types/router.d.ts` regenerado; na CI o `Href`
é largo, e a guarda são os testes de `pathname` do login, do cadastro e da Nova senha
(testability 5).

**Conteúdo**, de cima para baixo:

1. Texto: "Digite o e-mail da sua conta. Enviamos um link para você criar uma nova senha."
   (`colors.secondaryLabel`, como o login).
2. `TextField` "E-mail": `autoComplete="username"`, `textContentType="username"`,
   `keyboardType="email-address"`, `autoCapitalize="none"`, `autoCorrect={false}`,
   `returnKeyType="send"`, `onSubmitEditing={() => void send()}`, `disabled={busy}`. Começa vazio.
3. Um `FormAlert` só, com `tone`: o erro do envio, quando há (`tone="error"`); senão o aviso do
   envio, quando o campo é o e-mail do último `202` (`fieldIsSentTo`, abaixo; `tone="info"`); senão
   nada.
4. `SubmitButton`: "Enviar de novo" com `fieldIsSentTo` e "Enviar link" nos outros casos;
   `busyLabel="Enviando…"`; `disabled={submit.coolingDown || sameEmailCoolingDown}`.
5. "Voltar para o login": `<Link href="/login" dismissTo>` (o mesmo padrão do "Já tenho conta" do
   cadastro), centralizado.

**Estado:** `email` (o texto do campo), `fieldErrors`, `sentTo: string | null` (o e-mail
**normalizado** do último `202`, o `parsed.data.email`; guardado em estado para o render e numa ref
`sentToRef` para o `send`, pela mesma razão do `isCoolingDown()`), o `useSubmit<undefined>()` e o
`useResendCooldown()`. Não usa `useAuthSubmit`: a resposta não é `AuthResponse` e não entra
ninguém.

**Mesmo e-mail** (security-privacy 1): `normalizedEmail(text)` devolve o `emailSchema.safeParse(text)`
de `@rastreio/shared` (trim + minúsculas, a mesma normalização do `passwordResetRequestSchema`) ou
`null` quando não é e-mail válido. Derivados no render:

- `fieldIsSentTo = sentTo !== null && normalizedEmail(email) === sentTo`;
- `sameEmailCoolingDown = cooldown.coolingDown && fieldIsSentTo`.

**Envio** (`send`, só no toque, no "enviar" do teclado ou no Enter do `<form>` do web):

1. `passwordResetRequestSchema.safeParse({ email })`. Falhou → `fieldErrorsFrom(issues,
   forgotPasswordFieldMessages)` (`{ email: () => "Digite um e-mail válido." }`, declarado na tela,
   como o `resetPasswordFieldMessages` do 0015; smells 7 do 0014), foco no campo, nada sai (não gasta
   tentativa; regra 11).
2. `if (cooldown.isCoolingDown() && parsed.data.email === sentToRef.current) return;` (o botão
   desligado não basta: o teclado e o Enter do web chamam o `onSubmit` do `FormScreen` direto).
3. `submit.submit(() => authApi.requestPasswordReset(api, parsed.data))`.

| Resultado                          | Tela                                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `202`                              | `sentToRef.current = parsed.data.email`, `setSentTo(...)`, `cooldown.start()` (reinicia os 60 s), `setFieldErrors({})`. O campo mantém o que foi digitado |
| `400 invalid_body` com `email`     | "Digite um e-mail válido." no campo (`fieldErrorsFromApi`) e "Confira os campos destacados." no alerta, como o login                                      |
| `429`                              | "Muitas tentativas. Tente de novo {wait}." (texto padrão); o `useSubmit` desliga pelo `Retry-After` e limpa o texto ao religar                            |
| `503`, rede, inesperado            | texto padrão do `messageForError`; `503` desliga por `max(Retry-After, 1)` s (`useSubmit`)                                                                |
| `skipped` (duplo toque, esperando) | nada                                                                                                                                                      |

**Texto do aviso** (função pura `sentMessage(email, coolingDown)`, exportada da tela e testada sem
render):

- Com a espera: "Se houver uma conta com {email}, enviamos um link para criar uma nova senha.
  Confira também a caixa de spam. Você pode pedir de novo {wait}." (`{wait}` =
  `formatRetryAfter(RESEND_COOLDOWN_SECONDS)`, "em 1 minuto").
- Depois da espera: a mesma frase, terminando em "Não chegou? Você pode pedir de novo."

O texto muda quando a espera acaba e muda de volta no envio seguinte. Como o efeito de anúncio do
`FormAlert` depende de `[message]`, o segundo `202` é anunciado no iOS (0014, testability 8).

**Precedência do alerta:** `submit.error` (texto do `messageForError`, `tone="error"`) vence o
aviso. Um `429` depois de envios que deram certo mostra a espera do `429`, e quando o `useSubmit`
limpa o erro ao religar, o aviso do último `202` volta (se o campo ainda é aquele e-mail), já com
"Não chegou?…". Um `503` fica até o próximo envio, mesmo depois que o botão religa (o `useSubmit`
só limpa o erro do `429` ao religar, `use-submit.ts:88-98`, e limpa qualquer erro no começo de
cada envio); o aviso só volta com o `202` seguinte (testability 2).

**Editar o e-mail** (`onChangeText`): `setEmail` e tira o erro do campo. Nada mais: o `sentTo` e a
espera ficam (security-privacy 1). Tudo o que muda vem dos derivados:

- Campo com **outro** e-mail (ou incompleto): o aviso some, o botão vira "Enviar link" e liga na
  hora (outro destinatário, outra vaga do limite; 0014, Desenho C).
- Campo de volta ao **mesmo** e-mail normalizado (apagar e redigitar uma letra, colar o mesmo,
  `" ANA@example.com"`) durante a espera: o aviso volta ainda com "…em 1 minuto.", o botão volta a
  "Enviar de novo" desligado, e o `send` não sai.
- Só o último e-mail fica lembrado: enviar A, depois B, e voltar a A religa o botão. Aceito: a API
  limita (`reset_request_email` 3/h).

Editar **não** religa um `429` nem um `503`: quem desliga é o `useSubmit`, e o `429` pode ser do IP,
que vale para qualquer e-mail (Em aberto 4).

**Privacidade:** o e-mail só existe no estado da tela e no corpo do `POST`. Nada em `params`,
`href`, estado de navegação ou `console` (testado). O aviso mostra o e-mail **que a pessoa
digitou**, normalizado, e nunca diz se ele tem conta.

### 3. Links para a tela

- **Login** (`login-screen.tsx`): logo abaixo do `PasswordField`, `<Link href="/forgot-password"
  style={linkStyle}><Text>Esqueci a senha</Text></Link>` (`push` no `(auth)`: "voltar" devolve o
  login com o que foi digitado). Sem `params` (0014, Em aberto 6).
- **Cadastro** (`signup-screen.tsx`): com `emailTaken`, abaixo de "Ir para o login", `<Link
  href="/forgot-password" style={linkStyle}><Text>Esqueci a senha</Text></Link>`. Some junto com o
  alerta quando o e-mail é editado (o `clearError` que já existe). A pilha fica login → cadastro →
  esqueci; "Voltar para o login" (`dismissTo`) volta ao login sem nada para "voltar".

### 4. "Pedir um novo link" no `LinkProblem` (peça movida do 0015; 0014, Desenho A; testability 8 do 0015)

```tsx
type LinkProblemProps = {
  kind: "none" | "malformed" | "invalid";
  platform: string | undefined;
  message?: string;
  /** Where a new link is asked for; shown only with `canRequestNew`. */
  requestHref?: Href;
  /** The screen passes `true` only when the request route opens (signed out, for `/forgot-password`). */
  canRequestNew?: boolean;
};
```

- Com `requestHref !== undefined && canRequestNew === true`, o `LinkProblem` desenha `<Link
  href={requestHref} replace>` "Pedir um novo link" entre o texto e o `ExitToStart`, nos três
  `kind`. `replace`: a tela do link inválido sai da pilha, e com o `anchor` do `(auth)` o login fica
  embaixo de "Esqueci a senha" (Em aberto 5). Provado nos testes por `router.canGoBack()` igual
  antes e depois do toque e por `router.back()` levando a `/login`, não a `/reset-password`
  (testability 3; o `dismissTo` sozinho passaria também com `push`).
- **Nova senha** (`reset-password-screen.tsx`): os três `LinkProblem` (`noLink`, `incomplete`,
  `invalid`) recebem `requestHref="/forgot-password"` e `canRequestNew={state.status !==
  "signedIn"}`. Entrado, o guarda do `(auth)` mandaria para `/`, então o link não aparece (0014,
  Desenho A). O `ExitToStart` continua.
- Os textos de `link-messages.ts` não mudam: já dizem "peça um novo" / "peça outro".

### 5. `FormAlert` com `tone` (peça movida do 0015; 0014, Desenho D)

`FormAlert({ message, tone = "error" }: { message: string | null; tone?: "error" | "info" })`.
`info` usa `colors.label`; `error` continua `colors.danger`. O papel `alert`, o
`accessibilityLiveRegion="polite"` e o anúncio no iOS são os mesmos nos dois tons. Nenhum uso atual
muda (o padrão é `error`; o aviso do link trocado do 0015 continua no tom de alerta,
security-privacy 4 do 0015).

### 6. API do app

`src/api/auth-api.ts`: `requestPasswordReset(api, body: PasswordResetRequest):
Promise<ApiResult<undefined>>` → `POST /auth/password-reset/request`, `response: null` (o `202`
não tem corpo; o cliente já devolve `{ ok: true, data: undefined }` para `2xx` sem schema),
`auth: false`. Comentário da linha 12: "Plans 0010-0017 append theirs" (o 0017 ainda acrescenta o
pedido de verificação).

### 7. `BOOT_FILES` por glob (peça movida do 0015; Auditoria do 0014, Notas, Testes (b); testability 5 do 0015)

No `entry.test.ts`, a lista à mão vira a listagem de `src/links/`:

```ts
/** The screen files of src/links/ (plan 0015): React allowed, and no boot file imports them. */
const LINK_SCREEN_FILES = ["link-messages.ts", "link-problem.tsx", "use-link-token.ts"];
/** Every other source file of src/links/ is a boot file: a new one is checked without editing this. */
const BOOT_FILES = readdirSync(`${__dirname}/links`)
  .filter(
    (name) =>
      /\.[cm]?[jt]sx?$/.test(name) && !name.includes(".test.") && !LINK_SCREEN_FILES.includes(name),
  )
  .map((name) => `links/${name}`);
```

- O `readdirSync` vem do mesmo `jest.requireActual<Fs>("node:fs")` (o tipo `Fs` local ganha
  `readdirSync(path: string): string[]`; o app não tem tipos do Node).
- O filtro aceita `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs` (e as variantes): um `.js` posto
  em `src/links/` também é conferido como de boot (security-privacy 4).
- Falha fechada: um arquivo novo em `src/links/` é de boot até alguém o pôr em `LINK_SCREEN_FILES`,
  e um nome renomeado deixa de ser de tela. Um glob vazio já falha no `it.each` (o Jest recusa lista
  vazia; testability 5 do 0015).
- Dois testes novos: "every `LINK_SCREEN_FILES` exists" (uma entrada velha na lista é apontada) e o
  canário "finds the three boot files" com `expect(BOOT_FILES).toEqual(expect.arrayContaining([...
  os três ...]))`, não igualdade, para não desfazer o glob. Comentário: "canary of a filter that
  takes out too much".

### 8. Teste "duas abas com troca de senha" (peça movida do 0015; 0014, Solução 4.1; testability 5 do 0014)

No `app-root.test.tsx`, no `describe("another tab (plan 0013)")` (que já tem os espiões de
`console`): a outra aba trocou a senha de A (a API derrubou as sessões de A e a outra aba gravou o
token novo), e esta aba recebe o `401` do token velho **antes** do evento `storage`.

1. `draftOfDriver()` (entrado como A, `/draft` aberto, "carga de A" digitado), e um `subscribe` que
   grava todos os estados.
2. `t.session.otherTab.write({ token: "N".repeat(43), user: DRIVER }, { notify: false })`.
3. `t.http.script("GET /auth/me", { status: 401, body: { code: "unauthorized" } }, { status: 200,
   body: { user: DRIVER } })` e `fromOutside(() => t.store.refreshUser())`.
4. Esperado: o caminho continua `/draft` com "carga de A"; nenhum estado gravado é `signedOut`;
   nenhum `alert`; `t.session.current()?.token` é o token novo; os `Authorization` das três
   chamadas `GET /auth/me` são, em ordem, `[A, A, N]` (a hidratação de A, segurada sem script; o
   `401` com A; o `200` com N depois da adoção) (testability 4). Opcional: responder depois a
   chamada segurada da hidratação com `200` e A, e conferir que nada muda (`currentToken !== token`,
   `session-store.ts:268`).
5. `t.session.otherTab.notify()` depois não muda nada (mesmo token).
6. **Outra conta** (security-privacy 2), no mesmo `describe`: "a outra aba trocou a senha de B e
   entrou; o `401` de A chega antes do `storage`". `draftOfDriver()` como A, `otherTab.write({
   token: "N".repeat(43), user: B }, { notify: false })`, `GET /auth/me` → `401` e depois `200` com
   B. Esperado: caminho `/` de B, `router.canGoBack()` falso, nenhum quadro com "carga de A" (o
   espião do canário "no route of account A is drawn for account B", `app-root.test.tsx:162`),
   nenhum estado `signedOut` e `t.session.current()?.user` igual a B.

Os dois testes passam de primeira sobre o código de hoje (o commit 2 só tem teste). A prova de que
eles pegam alguma coisa é por mutação e fica registrada em "Implementação": tirar o ramo `deadToken
= sentToken; runner.request()` (`session-store.ts:406-409`) faz o teste da mesma conta falhar com
um estado `signedOut` (testability 4).

### 9. Documentação

- STACK.md, "App": a linha de abertura passa a incluir "esqueci a senha (0016)" e deixa só o 0017
  como "vem depois". Em "Rotas": `/forgot-password` no `(auth)` (login embaixo pelo `anchor`).
  Em "Telas de link": `requestHref`/`canRequestNew` do `LinkProblem` ("Pedir um novo link", só sem
  sessão, com `replace`). Em "Formulários": `FormAlert tone`. Em "Envio": `useResendCooldown`
  (60 s depois de um `202`, separado do `useSubmit`; a tela só desliga quando o campo é o mesmo
  e-mail normalizado; o 0017 reusa). Na nota do `typedRoutes`: confere localmente com o
  `router.d.ts` regenerado; na CI a guarda são os testes de `pathname`.
- STACK.md, "Captura do token" (Auditoria do 0014, Edges 10 e 11): uma frase sobre o caminho exato
  e a query. "A captura compara o `pathname` exato (sem a `/` final): `/Reset-Password`, um caminho
  com `%` ou o app servido sob um subcaminho não são capturados, e o token fica na barra. É seguro
  hoje porque a API só gera os caminhos exatos sobre `APP_URL`, que é uma origem; se o site um dia
  tiver `baseUrl`, a captura precisa dele. O `replaceState(null, "", pathname)` descarta também a
  query (ex.: `?utm=…` de um provedor de e-mail), de propósito." A seção também diz que
  `src/entry.test.ts` acha os arquivos de boot pela listagem de `src/links/` (qualquer extensão
  `.[cm]?[jt]sx?`) menos `LINK_SCREEN_FILES`.
- Comentários: `root-navigator.tsx:10` diz "plans 0015 and 0016 (/reset-password, /verify-email)",
  e o dono do `/verify-email` é o 0017 (a renumeração do 0015 deixou passar); vira "0015 and 0017".
  `auth-api.ts:12` vira "0010-0017".
- `docs/MVP.md`: a linha do 0016 já descreve esta entrega; não muda.

## Arquivos

| Arquivo                                                         | Criar / alterar | O quê                                                                                                                                   | Linhas |
| --------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `apps/mobile/src/hooks/use-resend-cooldown.ts`                  | criar           | `RESEND_COOLDOWN_SECONDS`, `useResendCooldown` (sem `cancel`)                                                                           | 40     |
| `apps/mobile/src/hooks/use-resend-cooldown.test.tsx`            | criar           | `renderHook` com timers falsos locais: começa desligado; ref no mesmo `act`; 59 s/60 s; reinício; delta do `getTimerCount` ao desmontar | 80     |
| `apps/mobile/src/components/form-alert.tsx`                     | alterar         | `tone`                                                                                                                                  | 8      |
| `apps/mobile/src/components/form-alert.test.tsx`                | alterar         | `info` com `colors.label`, papel `alert` e anúncio; padrão `error` com `colors.danger`                                                  | 30     |
| `apps/mobile/src/api/auth-api.ts`                               | alterar         | `requestPasswordReset`; comentário                                                                                                      | 14     |
| `apps/mobile/src/features/auth/forgot-password-screen.tsx`      | criar           | `ForgotPasswordScreen`, `sentMessage`, `forgotPasswordFieldMessages`, `normalizedEmail`, `sentToRef`                                    | 165    |
| `apps/mobile/src/features/auth/forgot-password-screen.test.tsx` | criar           | Plano de testes, tela (com a ida e volta do e-mail, `429`/`503` não religados, precedência do `503`, anúncios por texto)                | 400    |
| `apps/mobile/src/app/(auth)/forgot-password.tsx`                | criar           | rota fina                                                                                                                               | 2      |
| `apps/mobile/src/features/auth/login-screen.tsx`                | alterar         | link "Esqueci a senha"                                                                                                                  | 6      |
| `apps/mobile/src/features/auth/login-screen.test.tsx`           | alterar         | o link abre `/forgot-password` com o campo vazio; "voltar" mantém o login                                                               | 20     |
| `apps/mobile/src/features/auth/signup-screen.tsx`               | alterar         | "Esqueci a senha" no `email_taken`                                                                                                      | 6      |
| `apps/mobile/src/features/auth/signup-screen.test.tsx`          | alterar         | o link aparece só no `email_taken`, abre a tela e some ao editar o e-mail                                                               | 20     |
| `apps/mobile/src/links/link-problem.tsx`                        | alterar         | `requestHref`, `canRequestNew`                                                                                                          | 15     |
| `apps/mobile/src/links/link-problem.test.tsx`                   | alterar         | com `"/terms"` como `requestHref`: aparece e navega com `replace` (`canGoBack` igual); some sem `canRequestNew` e sem `requestHref`     | 45     |
| `apps/mobile/src/features/auth/reset-password-screen.tsx`       | alterar         | os três `LinkProblem` com `requestHref` e `canRequestNew`                                                                               | 8      |
| `apps/mobile/src/features/auth/reset-password-screen.test.tsx`  | alterar         | sem sessão: o link nos três problemas, `router.back()` → `/login`; entrado: sem o link nos três (`it.each`)                             | 65     |
| `apps/mobile/src/entry.test.ts`                                 | alterar         | `BOOT_FILES` pela listagem, `LINK_SCREEN_FILES`, dois testes                                                                            | 25     |
| `apps/mobile/src/navigation/app-root.test.tsx`                  | alterar         | duas abas com troca de senha: mesma conta (`[A, A, N]`) e outra conta B                                                                 | 90     |
| `apps/mobile/src/navigation/root-navigator.tsx`                 | alterar         | comentário (0017)                                                                                                                       | 1      |
| `docs/STACK.md`                                                 | alterar         | Solução 9                                                                                                                               | ~28    |
| **Total**                                                       |                 | código ~265, testes ~775 (código e testes ~1.040); comentários e docs ~29                                                               | ~1.069 |

Reestimado depois das revisões (de ~860 para ~1.040 de código e testes; quase tudo em testes: a ida
e volta do e-mail, os negativos de `429`/`503`, a prova do `replace`, o caso da outra conta B).
Fica abaixo do teto de ~1.300 linhas de código e testes. Se a implementação passar de ~1.200, o
implementador avisa antes de abrir o PR; passar de ~1.300 pede dividir (o candidato é tirar os
commits 1 e 2, só de teste, para um PR próprio).

Commits (cada um verde em lint, typecheck e nos dois projetos jest):

1. `test(mobile): find the boot files by listing src/links` (Solução 7).
2. `test(mobile): cover a password change in another tab` (Solução 8).
3. `feat(mobile): add the forgot password screen` (Soluções 1, 2, 3, 5 e 6). Antes do `tsc` local,
   regenerar o `.expo/types/router.d.ts` (ignorado pelo git) para incluir `/forgot-password`, como
   no 0015 (`regenerateDeclarations`); sem isso o typecheck local falha nos `href` (testability 5).
4. `feat(mobile): ask for a new link from the new password screen` (Solução 4).
5. `docs: describe the forgot password screen` (Solução 9).

## Plano de testes

Os testes de tela rodam no projeto jest `native` (iOS), com `renderWithAuth` e o
`scriptedFetch`; o tempo anda com `advance(ms)` (timers falsos do `renderRouter`).

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Teste                                         | Tipo       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------- |
| `useResendCooldown` (testability 1): no próprio arquivo, `beforeEach(jest.useFakeTimers)` e `afterEach(jest.useRealTimers)`, tempo com `act(() => jest.advanceTimersByTime(ms))` (sem importar o `render-with-auth`). `false` no começo; dentro do **mesmo** `act`, `start()` e logo `isCoolingDown()` → `true` antes de qualquer re-render; depois do `act`, `coolingDown` `true`; `59_999` ms continua; `+1` → `false`; `start` no meio reinicia os 60 s; desmontar com a espera ativa → `jest.getTimerCount()` volta ao valor de antes do `start`                 | `use-resend-cooldown.test.tsx` (`renderHook`) | unit       |
| `sentMessage`: com e sem espera, com o literal (o dono é a tela); o e-mail entra como veio                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `forgot-password-screen.test.tsx` (`it.each`) | unit       |
| `FormAlert`: `tone="info"` desenha com `colors.label`, papel `alert` e anuncia no iOS; sem `tone`, `colors.danger` (os usos de hoje não mudam)                                                                                                                                                                                                                                                                                                                                                                                                                       | `form-alert.test.tsx`                         | componente |
| Validação local (regra 11): vazio e `ana@` → "Digite um e-mail válido.", foco no campo, nenhum pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `forgot-password-screen.test.tsx`             | componente |
| Regra 3, `202`: o corpo é `{ email: "ana@example.com" }` a partir de `" Ana@Example.COM "`; o aviso com o e-mail normalizado e "Você pode pedir de novo em 1 minuto."; botão "Enviar de novo" desligado; o campo mantém o texto; nenhuma sessão gravada                                                                                                                                                                                                                                                                                                              | `forgot-password-screen.test.tsx`             | componente |
| Espera de 60 s (scalability 1 do 0014): durante a espera, tocar o botão e o "enviar" do teclado (`submitEditing` no campo) não fazem pedido; `advance(59_000)` continua desligado; `advance(1_000)` → ligado e o aviso termina em "Não chegou? Você pode pedir de novo."                                                                                                                                                                                                                                                                                             | `forgot-password-screen.test.tsx`             | componente |
| Segundo envio anunciado (testability 8 do 0014; testability 6): espião em `announceForAccessibility` com `mockImplementation(() => {})`; depois da espera, tocar "Enviar de novo" faz o segundo `POST`; `toHaveBeenNthCalledWith` 1, 2 e 3 com "…em 1 minuto.", "…Não chegou? Você pode pedir de novo." e "…em 1 minuto."                                                                                                                                                                                                                                            | `forgot-password-screen.test.tsx`             | componente |
| Editar o e-mail durante a espera (security-privacy 1): para outro e-mail, o aviso some, o botão vira "Enviar link" ligado e o envio seguinte vai com o e-mail novo (e reinicia a espera para ele). Ida e volta: `ana@example.com` → `ana@example.co` → `ana@example.com`, e também `" ANA@example.com"`: o aviso volta com "…em 1 minuto.", "Enviar de novo" desligado, e o toque e o `submitEditing` não fazem `POST`                                                                                                                                               | `forgot-password-screen.test.tsx`             | componente |
| Regra 11, `429` com `Retry-After: 720` → "Muitas tentativas. Tente de novo em 12 minutos.", botão desligado, um `POST` só; `advance(720_000)` → ligado e o texto some. Com um `202` antes: depois do `429`, o aviso do `202` volta com "Não chegou?…". Negativo (testability 2a): `202`, `advance(60_000)`, `429` com `Retry-After: 720`, editar para outro e-mail → botão continua desligado com "Enviar link", o texto do `429` fica e o toque não faz `POST`; `advance(720_000)` → liga, o alerta some (o campo não é o `sentTo`) e o envio sai com o e-mail novo | `forgot-password-screen.test.tsx`             | componente |
| `503` com `Retry-After: 2` e erro de rede → texto padrão, o e-mail digitado fica; o reenvio sai depois da espera do `503`. Precedência (testability 2b): `202`, `advance(60_000)`, `503` com `Retry-After: 2`, `advance(2_000)` → botão ligado e o alerta continua com o texto do `503` (sem "Não chegou?…"); editar o e-mail não o tira nem religa antes dos 2 s; o `202` seguinte volta a mostrar o aviso                                                                                                                                                          | `forgot-password-screen.test.tsx` (`it.each`) | componente |
| `400 invalid_body` com `["email"]` → "Digite um e-mail válido." no campo e "Confira os campos destacados."                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `forgot-password-screen.test.tsx`             | componente |
| Duplo toque com o pedido segurado (`"hold"`) → um pedido só                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `forgot-password-screen.test.tsx`             | componente |
| Rotas: aberta direto (`initialUrl: "/forgot-password"`), "Voltar para o login" → `/login` e `router.canGoBack()` falso; entrado, `/forgot-password` → `/` (guarda)                                                                                                                                                                                                                                                                                                                                                                                                   | `forgot-password-screen.test.tsx`             | componente |
| Regras 2.6 e 13: espiões em `console.*` sem chamada (sucesso e erros); `toHaveSearchParams({})` e o estado de navegação serializado sem o e-mail                                                                                                                                                                                                                                                                                                                                                                                                                     | `forgot-password-screen.test.tsx`             | componente |
| Login: "Esqueci a senha" abre `/forgot-password` com o campo vazio (o e-mail do login não vai junto) e sem `params`; "voltar" devolve o login com o e-mail digitado                                                                                                                                                                                                                                                                                                                                                                                                  | `login-screen.test.tsx`                       | componente |
| Cadastro: o link não existe antes do envio nem com `terms_outdated`; com `409 email_taken` aparece e abre `/forgot-password`; editar o e-mail o tira; "Voltar para o login" chega a `/login` sem nada para voltar                                                                                                                                                                                                                                                                                                                                                    | `signup-screen.test.tsx`                      | componente |
| `LinkProblem` (testability 8 do 0015; testability 3): `requestHref="/terms"` com `canRequestNew` → "Pedir um novo link" nos três `kind`; `router.canGoBack()` guardado antes do toque, e depois do toque o caminho é `/terms` com o mesmo `canGoBack()` (com `push` viraria `true`); nenhum pedido; sem `canRequestNew` ou sem `requestHref` → o link não existe; "Ir para o início" continua                                                                                                                                                                        | `link-problem.test.tsx`                       | componente |
| Nova senha sem sessão: "sem link", link cortado e `invalid_token` mostram "Pedir um novo link"; o toque leva a `/forgot-password`, e `router.back()` leva a `/login`, não a `/reset-password` (testability 3); "Voltar para o login" chega a `/login` sem nada para voltar. Entrado como A, `it.each` nos três problemas → sem o link, com "Ir para o início" (testability 8 do 0015; testability 6)                                                                                                                                                                 | `reset-password-screen.test.tsx`              | componente |
| `BOOT_FILES` pela listagem (filtro `.[cm]?[jt]sx?`; security-privacy 4): todo `LINK_SCREEN_FILES` existe; o canário acha os três arquivos de boot (`expect.arrayContaining`); cada arquivo de boot só importa `@rastreio/shared` e `./link-token` (o teste que já existe, agora sobre a listagem)                                                                                                                                                                                                                                                                    | `entry.test.ts`                               | unit       |
| Duas abas com troca de senha (0014, Solução 4.1): Solução 8, itens 1 a 5 (tokens das três `GET /auth/me` iguais a `[A, A, N]`; testability 4) e item 6, outra conta B sem quadro de A (security-privacy 2); prova por mutação do `deadToken` registrada em "Implementação"                                                                                                                                                                                                                                                                                           | `app-root.test.tsx`                           | componente |

## Em aberto

Padrões escolhidos sob a aprovação antecipada do usuário (2026-12-04). Nenhum item `[A CONFIRMAR]`
novo das regras: a seção 3 só pede "recuperação de senha por e-mail", e os limites (3/h por e-mail,
30/h por IP) já são `[A CONFIRMAR]` do 0005. Os itens abaixo são padrões novos deste plano, todos
reversíveis pelo usuário.

1. **Título e textos.** Título "Esqueci a senha" (o mesmo nome do link que leva à tela); texto de
   abertura "Digite o e-mail da sua conta. Enviamos um link para você criar uma nova senha."; botão
   "Enviar link" e, depois do primeiro `202`, "Enviar de novo". Os textos do aviso são os do 0014,
   Desenho C, sem mudança.
2. **Um alerta só, erro antes do aviso.** O `FormAlert` mostra o erro do envio quando há e, senão, o
   aviso do último `202`. A alternativa (dois alertas) faria o leitor de tela ler dois anúncios
   seguidos com mensagens que parecem se contradizer ("enviamos" e "muitas tentativas").
3. **A espera de 60 s num hook próprio**, `useResendCooldown`, e não num `cooldownAfterSuccess` do
   `useSubmit`: o `useSubmit` continua sobre erros, e a tela é dona de decidir se o campo é o
   mesmo e-mail da espera (security-privacy 1). O 0017 reusa o hook.
4. **Editar o e-mail não religa um `429` nem um `503`, e não cancela a espera do `202`.** O `429`
   pode ser do limite do IP (30/h), que vale para qualquer e-mail, e a tela não sabe qual dos dois
   foi. A espera do `202` vale para o e-mail enviado: o botão só liga com **outro** e-mail
   normalizado no campo (security-privacy 1), e voltar ao mesmo e-mail desliga de novo.
5. **"Pedir um novo link" com `replace`, nos três problemas de link e em toda plataforma.** A tela do
   link quebrado sai da pilha e o login fica embaixo de "Esqueci a senha" (`anchor`). No nativo o
   link também aparece: o pedido funciona no app, e o link do e-mail abre no navegador do celular
   (texto do "sem link" do 0015).
6. **A espera vive na montagem da tela.** Sair e voltar zera a espera; o limite da API (3/h por
   e-mail) continua valendo. Guardar a espera fora da tela custaria estado global para um caso que
   a API já limita.
7. **"Esqueci a senha" no cadastro abre por cima do cadastro** (`push`), e o e-mail do cadastro não
   vai junto, pela mesma razão do login (0014, Em aberto 6). "Voltar para o login" usa `dismissTo`
   e chega ao login sem nada para "voltar".
8. **Comentário do `root-navigator.tsx`** ("0015 and 0016" → "0015 and 0017"): resíduo da
   renumeração do 0015, corrigido no commit de docs deste plano.

## Revisões do plano

Só duas lentes rodaram no 0016 (security-privacy e testability): o desenho já tinha sido revisado
pelas seis lentes dentro do plano 0014 ("Desenho revisado para o 0015", seções A, C e D), e as peças
movidas foram aceitas nas revisões do 0015. As duas lentes miraram as decisões novas deste plano
(Em aberto 1 a 8, o teste de duas abas e o `BOOT_FILES` por glob).

### Lente: security-privacy — 2026-12-07

Escopo: só o que é novo no 0016 (Em aberto 1 a 8, o teste de duas abas e o `BOOT_FILES` por glob).
Sem achado nos itens 1, 2 (um alerta só: o `429` esconde o aviso e não revela qual balde estourou),
3, 5 (`replace` tira a tela do link da pilha; `canRequestNew` segue o mesmo `status === "signedIn"`
do guarda, `root-navigator.tsx:17`), 6 (a API é o limite de verdade: `reset_request_email` 3/h conta
com e sem conta, `password-reset.int-spec.ts:193-210`) e 8. O `output: "single"` do web
(`app.json`) também descarta um envio do `<form>` antes da hidratação com o e-mail na query.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Evidência                                                                                                                                                                                                                                              | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                   |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | Editar o e-mail cancela a espera em **qualquer** mudança, mesmo quando o campo volta ao mesmo e-mail (apagar e redigitar uma letra, colar o mesmo endereço, o corretor mexer no campo). A justificativa "outro destinatário, outra vaga do limite" não vale nesse caso. O botão religa e o toque seguinte gasta outra das 3 vagas do mesmo e-mail e emite mais um token válido. É exatamente o "envio que só gasta a cota" que a espera de 60 s quer evitar, e quem acha que o e-mail não chegou tende a "corrigir" o endereço redigitando. | Solução 2, "Editar o e-mail" (`sentTo !== null` → `setSentTo(null)` + `cooldown.cancel()`); Objetivo ("Trocar o e-mail religa o botão na hora"); regra 11; 0014 scalability 1 (`EMAIL_TOKEN_MAX_VALID = 3`)                                            | Não cancelar a espera ao editar. Guardar `sentTo` (normalizado) e derivar: botão desligado e `send` bloqueado quando `cooldown.isCoolingDown() && normalize(email) === sentTo`; o aviso some enquanto o campo difere de `sentTo` e volta (ainda com a espera) se o campo voltar ao mesmo e-mail. A normalização é a do `passwordResetRequestSchema` (trim + minúsculas). Só o último e-mail fica lembrado (A → envia B → A religa), o que é aceitável porque a API limita. Teste: durante a espera, editar `ana@example.com` → `ana@example.co` → `ana@example.com`: botão desligado, nenhum `POST`; `" ANA@example.com"` também conta como o mesmo. | aceito → Objetivo (3º item), Solução 1 (sem `cancel`), Solução 2 ("Mesmo e-mail", `sentToRef`, "Editar o e-mail"), Em aberto 4, Plano de testes (ida e volta, sem `POST`) |
| 2   | média | O teste de duas abas (Solução 8) só cobre a outra aba gravando um token novo da **mesma** conta A. Falta o caso negativo de privacidade no mesmo caminho: o `401` chega antes do `storage`, e a outra aba gravou a sessão de **outra** conta B (trocou a senha de B pelo link e entrou). A adoção passa pelo mesmo `enter(stored.token, stored.user)`. Se ela não trocar a montagem por conta, o `/draft` com "carga de A" fica na tela de B. O caso de B existente só cobre o caminho do evento `storage`, não o do `401` primeiro.        | `session-store.ts:238-249` (adoção com `enter` + `refreshUser`), `:407` (`deadToken`); `app-root.test.tsx:162` (canário "no route of account A is drawn for account B") e `:218` (outra conta só pelo `storage`); Solução 8, itens 1 a 5 (só `DRIVER`) | Acrescentar no mesmo `describe` o caso "a outra aba trocou a senha de B e entrou; o `401` de A chega antes do `storage`": `otherTab.write({ token: "N"…, user: B }, { notify: false })`, `GET /auth/me` → `401` e depois `200` com B. Esperado: caminho `/` de B, `canGoBack()` falso, nenhum quadro com "carga de A" (o mesmo espião do canário da linha 162), nenhum estado `signedOut` e `current().user` igual a B. Conta ~25 linhas a mais.                                                                                                                                                                                                     | aceito → Solução 8, item 6; Plano de testes (duas abas); Arquivos (`app-root.test.tsx` 90)                                                                                |
| 3   | baixa | O Objetivo diz "Ninguém descobre pela tela quem tem conta", mas o 0016 liga a tela justamente ao `409 email_taken` do cadastro, que revela a conta. Esse resíduo foi aceito no 0005 (Em aberto 3). A frase vale para **esta** tela, não para o app, e um leitor do plano ou da STACK.md pode tomá-la como garantia do produto.                                                                                                                                                                                                              | Objetivo, 2º item; Em aberto 7; `docs/plans/0005-*.md:213-216` ("Resíduo aceito: o cadastro já revela a conta pelo `409 email_taken`")                                                                                                                 | Reescrever: "A tela 'Esqueci a senha' não revela quem tem conta (o cadastro continua revelando pelo `email_taken`, resíduo aceito no 0005)." Sem mudança de código.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → Objetivo, 2º item                                                                                                                                                |
| 4   | baixa | O filtro do glob, `/\.tsx?$/`, deixa de fora um arquivo `.js`/`.mjs` posto em `src/links/`. Esse arquivo não seria conferido como de boot, embora a falha fechada seja a razão do glob. Hoje não há nenhum, então o risco é teórico.                                                                                                                                                                                                                                                                                                        | Solução 7 (`filter((name) => /\.tsx?$/.test(name) …)`)                                                                                                                                                                                                 | Usar `/\.[cm]?[jt]sx?$/`, ou listar tudo menos `.test.` e `LINK_SCREEN_FILES` e falhar com uma extensão desconhecida.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → Solução 7 (filtro `/\.[cm]?[jt]sx?$/`), Solução 9, Plano de testes (`BOOT_FILES`)                                                                                |

### Lente: testability — 2026-12-07

Escopo: só o que é novo no 0016. Conferido sem achado: o glob vazio falha no `it.each` (`jest-each@30.5.2`, `build/index.js:336`, "called with an empty Array of table data"); o glob de hoje acha exatamente os três arquivos de boot e deixa de fora os `.test.`/`.web.test.`; a contagem de 3 anúncios do segundo envio bate com o `FormAlert` (`form-alert.tsx:7-12`, efeito em `[message]`; o `setError(null)` do começo do envio não muda a mensagem, que já é o aviso); a ordem dos commits funciona (1 e 2 só testam código existente, e o 4 usa a rota criada no 3).

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidência                                                                                                                                                                                                                                   | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decisão                                                                                                                                               |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O teste do `useResendCooldown` usa `renderHook` e `advance(59_999)`, mas os timers falsos só são ligados pelo `renderRouter`. O `advance` fica no `render-with-auth.tsx`, que importa o `AppRoot` e registra o `afterEach` global com `useRealTimers`. Sem `jest.useFakeTimers()`, o `advance` não adianta nada e o `getTimerCount()` não faz sentido. Além disso, "nenhum aviso de `act`" ao desmontar não prova nada: o React 19 não avisa mais sobre `setState` depois de desmontar. A afirmação da ref ("um envio no mesmo ciclo de render já é bloqueado") também fica sem teste. | `render-with-auth.tsx:13` ("`renderRouter` turns on fake timers by itself"), `:129-133`, `:148-158`; Solução 1; Plano de testes, linha do `useResendCooldown`                                                                               | No arquivo do hook: `beforeEach(jest.useFakeTimers)` e `afterEach(jest.useRealTimers)`, com `act(() => jest.advanceTimersByTime(ms))` local (sem importar o `render-with-auth`). Dentro **do mesmo** `act`, chamar `result.current.start()` e logo depois `result.current.isCoolingDown()`, que deve ser `true` antes de qualquer re-render; o mesmo para o `cancel()`. Para o desmontar, comparar `jest.getTimerCount()` com o valor de antes do `start` (prova de verdade: quebrar a limpeza faz o número subir). Tirar "nenhum aviso de `act`" da tabela. | aceito → Plano de testes (`useResendCooldown`: timers falsos no arquivo, ref no mesmo `act`, delta do `getTimerCount`, sem a frase do aviso de `act`) |
| 2   | média | Duas decisões do "Em aberto" não têm teste negativo. (a) Em aberto 4: editar o e-mail **não** religa um `429` nem um `503`. A linha "Editar o e-mail durante a espera" só cobre a espera do `202`, então uma implementação que chame `submit.clearError()` ou religue o botão ao editar passa no teste. (b) Em aberto 2, para o `503`: o erro fica depois da espera de 2 s e esconde o aviso até o próximo envio. Só o caminho do `429` (o aviso volta) é testado.                                                                                                                     | Solução 2, "Editar o e-mail" e "Precedência do alerta"; Em aberto 2 e 4; `use-submit.ts:88-98` (só o `429` limpa o erro)                                                                                                                    | (a) `202`, `advance(60_000)`, tocar → `429` com `Retry-After: 720`, editar o e-mail: o botão continua desligado com o rótulo "Enviar link", o texto do `429` continua e o toque não faz `POST`. Depois de `advance(720_000)`: o botão liga, o alerta some (o `sentTo` foi zerado) e o envio sai com o e-mail novo. (b) `202`, `advance(60_000)`, tocar → `503` com `Retry-After: 2`, `advance(2_000)`: o botão liga, o alerta continua com o texto do `503` (sem "Não chegou?…"), e o próximo `202` volta a mostrar o aviso.                                 | aceito → Solução 2 ("Precedência do alerta"), Plano de testes (`429` e `503`)                                                                         |
| 3   | média | O `replace` do "Pedir um novo link" (Em aberto 5) não fica provado. O teste de tela "o toque leva a `/forgot-password` e 'Voltar para o login' chega a `/login` sem nada para voltar" também passa com `push`, porque o `dismissTo` desempilha até o login de qualquer jeito. O teste do `LinkProblem` só confere o caminho.                                                                                                                                                                                                                                                           | Solução 4 (`<Link href={requestHref} replace>`); Plano de testes, linhas do `LinkProblem` e da Nova senha; `link-problem.test.tsx:14-21` (`/probe` como rota raiz)                                                                          | No `link-problem.test.tsx`: guardar `router.canGoBack()` antes do toque e, depois do toque, conferir `/terms` e o mesmo `canGoBack()` (com `push`, ele vira `true`). No `reset-password-screen.test.tsx`: depois do toque, `router.back()` leva a `/login`, não a `/reset-password`.                                                                                                                                                                                                                                                                         | aceito → Solução 4, Plano de testes (`LinkProblem` com `canGoBack`, Nova senha com `router.back()`)                                                   |
| 4   | média | No teste de duas abas, "o **segundo** `GET /auth/me` leva `Bearer NNN…`" aponta para a chamada errada. O `draftOfDriver` hidrata uma sessão guardada, e o `hydrateOnce` já dispara um `GET /auth/me` sem script, que fica segurado. A ordem das chamadas fica: [0] hidratação com A, segurada; [1] o `401` com A; [2] o `200` com N. Com `[1]`, o teste falha. Se alguém "consertar" o índice no chute, a afirmação pode perder o sentido. E o commit 2 só tem teste: ele passa de primeira sobre o código atual e ninguém o vê falhar.                                                | `session-store.ts:197-199` (`enter` + `void refreshUser()` na hidratação); `render-with-auth.tsx:57-59` ("A route without a script stays unanswered (the `/auth/me` of a stored session…)"); `app-root.test.tsx:209-216`; Solução 8, item 4 | Conferir as três chamadas: `callsTo("GET /auth/me").map(c => c.init.headers.Authorization)` igual a `[A, A, N]`, ou usar `.at(-1)` para o token novo. Opcional e barato: depois da adoção, responder a chamada segurada da hidratação com `200` e o usuário A, e conferir que nada muda (`currentToken !== token`, `session-store.ts:268`). Registrar em "Implementação" a prova por mutação: tirar o ramo `deadToken = sentToken; runner.request()` (`session-store.ts:406-409`) faz o teste falhar com um estado `signedOut`.                              | aceito → Solução 8 (itens 4 e a prova por mutação), Plano de testes (duas abas)                                                                       |
| 5   | baixa | "Cada commit verde em typecheck" não vale numa máquina de dev no commit 3. O `.expo/types/router.d.ts` local (ignorado pelo git) não tem `/forgot-password`, e o `tsc` falha nos `href` até alguém regenerar o arquivo. Na CI, o `Href` é largo, então "o `typedRoutes` confere o `href`" (Solução 2) não protege o PR: quem pega um caminho errado são os testes de tela que conferem o `pathname`.                                                                                                                                                                                   | `apps/mobile/.gitignore:7`; `.expo/types/router.d.ts` (só `/reset-password`, `/terms`, `/login`, `/signup`); 0015, Implementação ("regenerado com o `regenerateDeclarations`") e Auditoria, Edge 14                                         | Na lista de commits, anotar que o commit 3 regenera o `router.d.ts` local, como no 0015. Na Solução 2, trocar a frase por "o `typedRoutes` confere localmente; na CI, os testes de `pathname` do login, do cadastro e da Nova senha são a guarda".                                                                                                                                                                                                                                                                                                           | aceito → Solução 2 (nota do `typedRoutes`), commit 3 (regenerar o `router.d.ts` local), Solução 9                                                     |
| 6   | baixa | Entrado, só o `invalid_token` é testado sem "Pedir um novo link". O "sem link" e o link cortado ficam só pela leitura do código, embora o `canRequestNew` seja passado nos três `LinkProblem` separadamente (Solução 4). Na contagem de anúncios, `toHaveBeenCalledTimes(3)` não confere **quais** textos foram lidos.                                                                                                                                                                                                                                                                 | Solução 4 (três `LinkProblem`: `noLink`, `incomplete`, `invalid`); Plano de testes, linhas da Nova senha e do "Segundo envio anunciado"                                                                                                     | Fazer o teste de quem está entrado com `it.each` nos três problemas. No teste de anúncio, usar `toHaveBeenNthCalledWith(1..3, …)` com "…em 1 minuto.", "…Não chegou?…" e "…em 1 minuto.", e `mockImplementation(() => {})` como no `form-alert.test.tsx:12-14`.                                                                                                                                                                                                                                                                                              | aceito → Plano de testes (Nova senha entrado com `it.each`; anúncios com `toHaveBeenNthCalledWith`)                                                   |

## Decisões do usuário

- 2026-12-04 (herdada do 0009): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a
  D) para concluir o MVP; PRs de até ~1.300 linhas, divididos quando passarem disso.
- 2026-12-07: plano escrito a partir do "Desenho revisado para o 0015" do 0014 (seções A, C e D) e
  da "Divisão" do 0015, sem reabrir decisões. Os padrões novos do "Em aberto" (1 a 8) foram
  escolhidos sob essa aprovação e ficam reversíveis pelo usuário. Estimativa: ~860 linhas de código e
  testes.
- 2026-12-07 (consolidação, decidida pelo orquestrador sob a aprovação antecipada do usuário
  (2026-12-04)): só duas lentes rodaram (security-privacy e testability), porque o desenho já tinha
  passado pelas seis lentes dentro do 0014; elas miraram as decisões novas. Todos os achados foram
  aceitos:
  - security-privacy 1: editar o e-mail não cancela a espera; o botão fica desligado e o envio
    bloqueado enquanto a espera está ativa e o e-mail normalizado do campo é igual ao `sentTo`
    (o `cancel` sai do hook); teste da ida e volta da edição sem `POST`.
  - security-privacy 2: caso da outra conta B no `describe` de duas abas (`/` de B, sem voltar,
    nenhum quadro de A pelo canário que já existe).
  - security-privacy 3 e 4 (baixas): frase do Objetivo reescrita; filtro do glob com
    `.[cm]?[jt]sx?`.
  - testability 1 a 4 e 5, 6 (baixas): timers falsos no arquivo do hook, ref conferida no mesmo
    `act`, delta do `getTimerCount`, sem a afirmação do aviso de `act`; negativos de `429`/`503`
    não religados pela edição e a precedência do `503`; `replace` provado por `canGoBack` e
    `router.back()`; tokens das três `/auth/me` `[A, A, N]` e a prova por mutação do `deadToken`
    em "Implementação"; nota de regenerar o `.expo/types` para o `tsc` local; `it.each` de quem
    está entrado e anúncios conferidos por texto.
  - Reestimativa: ~1.040 linhas de código e testes (~1.069 com docs), abaixo do teto de ~1.300.
    Status: aprovado.

## Implementação

Implementado em 2026-12-07 na `feat/forgot-password`, sem commit (os cinco commits do plano ficam
separáveis). Linhas adicionadas: código ~293, testes ~715 (código e testes ~1.008, abaixo dos
~1.200 do aviso), docs ~39 na STACK.md.

**Arquivos por commit**

1. `test(mobile): find the boot files by listing src/links`: `apps/mobile/src/entry.test.ts`
   (`readdirSync` no tipo `Fs` local, `LINK_SCREEN_FILES`, `BOOT_FILES` pela listagem com
   `/\.[cm]?[jt]sx?$/`; `it.each` "lists %s, a file that exists in src/links/" e o canário "finds
   the three boot files" com `expect.arrayContaining`).
2. `test(mobile): cover a password change in another tab`: `apps/mobile/src/navigation/app-root.test.tsx`
   (um `describe` dentro de "another tab (plan 0013)", com os dois casos: mesma conta A, com os
   `Authorization` `[A, A, N]`, a resposta segurada da hidratação respondida sem mudar nada e o
   `notify()` sem efeito; outra conta B, com `/` de B, `canGoBack()` falso e nenhum quadro de A).
3. `feat(mobile): add the forgot password screen`: `apps/mobile/src/hooks/use-resend-cooldown.ts`
   (+ `.test.tsx`), `apps/mobile/src/components/form-alert.tsx` (+ `.test.tsx`),
   `apps/mobile/src/api/auth-api.ts` (`requestPasswordReset`; comentário "0010-0017"),
   `apps/mobile/src/features/auth/forgot-password-screen.tsx` (+ `.test.tsx`),
   `apps/mobile/src/app/(auth)/forgot-password.tsx`, `apps/mobile/src/features/auth/login-screen.tsx`
   (+ `.test.tsx`), `apps/mobile/src/features/auth/signup-screen.tsx` (+ `.test.tsx`). O
   `.expo/types/router.d.ts` local (ignorado pelo git) foi regenerado com o `regenerateDeclarations`
   do `@expo/router-server` (`EXPO_ROUTER_APP_ROOT=src/app`), sem Metro, e agora tem
   `/forgot-password`.
4. `feat(mobile): ask for a new link from the new password screen`:
   `apps/mobile/src/links/link-problem.tsx` (+ `.test.tsx`),
   `apps/mobile/src/features/auth/reset-password-screen.tsx` (+ `.test.tsx`).
5. `docs: describe the forgot password screen`: `apps/mobile/src/navigation/root-navigator.tsx`
   (comentário "0015 and 0017"), `docs/STACK.md`, este plano.

Nenhum arquivo apagado nem renomeado. Nenhuma mudança no banco nem na API (sem migration, sem
`test:db`).

**Comandos e resultado**

- Cada estado intermediário (HEAD + commits 1..k, k = 0 a 5) foi montado a partir das pastas de cada
  commit e conferido com `pnpm lint`, `pnpm --filter @rastreio/mobile typecheck` e os dois projetos
  jest, um de cada vez: todos verdes (native 406 → 410 → 412 → 445 → 458 → 458 testes; web 27 em
  todos). O estado 5 é idêntico, arquivo a arquivo (`cmp`), à árvore final.
- `pnpm format`: sem correções. `pnpm check`: verde (lint, typecheck dos 4 pacotes; testes da API
  16 arquivos, do `shared` 6 arquivos, do app 458 no `native` e 27 no `web`).
- Nenhum dev server, Postgres nem Metro iniciado. Os arquivos temporários de sondagem foram apagados.

**Prova por mutação do `deadToken` (testability 4):** tirar de `handleExpiredTokenOnce`
(`session-store.ts`) o ramo `if (stored !== null && stored.token !== sentToken && stored.token !==
endedToken) { deadToken = sentToken; runner.request(); return; }` faz os **dois** testes de duas
abas falharem na primeira afirmação depois do `401`: `expect(recorded.statuses).not.toContain(
"signedOut")`, com `Received array: ["signedOut"]` (o caminho vira `/login`). O arquivo foi
restaurado e o teste volta a passar.

Outras mutações conferidas na mão (e desfeitas): tirar a limpeza do timer do `useResendCooldown`
faz o teste do desmontar falhar (1 timer a mais); tirar a guarda `isCoolingDown() && target ===
sentToRef.current` do `send` faz falhar os testes da espera (toque/teclado) e da ida e volta do
e-mail; tirar o `replace` do "Pedir um novo link" faz falhar os três testes de `canGoBack()` do
`link-problem.test.tsx`.

**Itens "agora" da Auditoria (aplicados depois dela):**

- Testes (a): `use-resend-cooldown.test.tsx` ganhou "start after unmount (a request answered after
  the screen left) creates no timer" (`unmount()`, depois o `start` guardado, e
  `settledTimerCount()` igual ao de antes). Prova por mutação: tirar `if (!mounted.current) {
  return; }` do `start` faz o teste falhar (`Expected: 1`, `Received: 2`); restaurado, passa. Vai
  no commit 3.
- Corretude (a) / Testes (b): o roteiro manual 4 ganhou o "voltar" do cabeçalho e o Voltar do
  navegador depois de "Pedir um novo link" no web, marcado como pendente com o dono.
- Reverificado: o estado do commit 3 (HEAD + commits 1 a 3) em lint, typecheck do app e os dois
  projetos jest, um de cada vez; `pnpm format` e `pnpm check` na árvore final.

**Desvios do plano**

1. **`withAnchor` no "Pedir um novo link" (Solução 4; Em aberto 5).** O plano supõe que, com
   `replace`, o `anchor = "login"` do `(auth)` põe o login embaixo de "Esqueci a senha". Isso só vale
   quando a URL é aberta direto (`initialUrl: "/forgot-password"` → `canGoBack()` verdadeiro); numa
   navegação vinda de fora do grupo (a Nova senha é rota raiz), o expo-router só aplica o anchor com
   `withAnchor`. Sem ele, o teste pedido pelo plano (`router.back()` depois do toque leva a `/login`)
   falhava nos três problemas: o caminho ficava em `/forgot-password` e o React Navigation avisava
   "The action 'GO_BACK' was not handled by any navigator". O `LinkProblem` desenha
   `<Link href={requestHref} replace withAnchor>`, com um comentário explicando; o comportamento é
   o que o plano descreve, e a STACK.md registra a regra. Para revisão do auditor.
2. **`useResendCooldown.start()` não faz nada depois de desmontar** (ref `mounted`, como no
   `useSubmit`). O `send` chama `cooldown.start()` depois do `await`; se a tela sair durante o
   pedido, sem a guarda ficaria um timer vivo de 60 s depois da limpeza do efeito, contra "nenhum
   timer vivo" da Solução 1.
3. **Teste do `getTimerCount` do hook:** a contagem é lida depois de `act(() =>
   jest.advanceTimersByTime(0))`, porque o React deixa timers de atraso zero próprios entre o
   `start`/`unmount` e a leitura (sem isso, a contagem oscila de 3 a 9). A afirmação continua sendo
   o delta: `before + 1` com a espera, `before` depois de desmontar.
4. **`form-alert.test.tsx` e o teste de anúncio da tela chamam `announce.mockClear()`** depois do
   `spyOn`: o `announceForAccessibility` já é um `jest.fn` do jest-expo, o `spyOn` devolve o mesmo
   mock, e as chamadas dos testes anteriores do arquivo apareciam na contagem.
5. **Comentário do `auth-api.ts`** ("0010-0017", Solução 9) foi no commit 3, junto do
   `requestPasswordReset` (Solução 6), para nenhum arquivo aparecer em dois commits; o do
   `root-navigator.tsx` ficou no commit 5, como no plano.
6. **Testes a mais, dentro do desenho:** os atributos do campo (dicas de preenchimento,
   `returnKeyType="send"`, começa vazio); o `429` e o aviso em `colors.danger`/`colors.label`; no
   `LinkProblem`, `canRequestNew={false}` explícito também esconde o link; na Nova senha sem sessão,
   o campo de "Esqueci a senha" abre vazio.

## Auditoria

Auditado em 2026-12-07 sobre a árvore de trabalho da `feat/forgot-password` (diff contra `HEAD`,
mais os 6 arquivos novos). Conferido pelo auditor: `pnpm lint` verde (238 arquivos),
`pnpm --filter @rastreio/mobile typecheck` verde (com o `.expo/types/router.d.ts` local já
regenerado), jest `native` 458/458 e jest `web` 27/27, um projeto de cada vez. Sem banco, sem dev
server, sem mudança de código. As provas por mutação registradas em "Implementação" **não** foram
refeitas pelo auditor (exigiriam editar código); ficam aceitas pelo registro.

### Completude

Item a item contra as Soluções 1 a 9, a tabela de Arquivos e o Plano de testes:

| Item do plano                                                                    | Estado                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. `useResendCooldown` (sem `cancel`, ref + estado, limpeza ao desmontar)        | feito. A mais: guarda `mounted` no `start()` (desvio 2), sem teste próprio (ver Notas, Testes)                                                                                                                                                                          |
| 2. Tela "Esqueci a senha" (rota fina, campo, um alerta, rótulos, `sentToRef`)    | feito, fiel ao desenho: `normalizedEmail` pelo `emailSchema` (o mesmo de `passwordResetRequestSchema`, `packages/shared/src/auth.ts:71`), guarda `isCoolingDown() && target === sentToRef.current` no `send`, `disabled={submit.coolingDown \|\| sameEmailCoolingDown}` |
| 3. Links no login e no cadastro, sem `params`                                    | feito; testado com `toHaveSearchParams({})` e o estado do roteador serializado sem o e-mail nos dois                                                                                                                                                                    |
| 4. `LinkProblem` `requestHref`/`canRequestNew`, três `LinkProblem` da Nova senha | feito, com `withAnchor` a mais (desvio 1, analisado abaixo)                                                                                                                                                                                                             |
| 5. `FormAlert tone`                                                              | feito; padrão `error` preservado e testado                                                                                                                                                                                                                              |
| 6. `requestPasswordReset`                                                        | feito (`response: null`, `auth: false`); comentário "0010-0017"                                                                                                                                                                                                         |
| 7. `BOOT_FILES` pela listagem                                                    | feito (filtro `.[cm]?[jt]sx?`, `LINK_SCREEN_FILES`, `it.each` de existência, canário com `arrayContaining`)                                                                                                                                                             |
| 8. Duas abas com troca de senha (A, A, N; outra conta B)                         | feito. Mesma conta: `[A, A, N]`, a resposta segurada da hidratação respondida sem efeito, `notify()` sem efeito, nenhum `signedOut`, nenhum `alert`. Conta B: `/` de B, `canGoBack()` falso, `draftRenders` sem B, `current().user` igual a B                           |
| 9. Documentação (STACK.md, comentários)                                          | feito: "App", "Rotas" (com a regra do `withAnchor`), "Telas de link", "Formulários", "Envio", `typedRoutes`, Edges 10/11 da captura, listagem do `entry.test.ts`, `hooks/` no mapa de pastas; `root-navigator.tsx` e `auth-api.ts` corrigidos                           |
| Plano de testes (17 linhas)                                                      | todas cobertas. Os testes a mais (desvio 6) ficam dentro do desenho                                                                                                                                                                                                     |

**Feito sem estar no plano:** (a) `withAnchor` no `LinkProblem`; (b) a guarda `mounted` do
`start()`; (c) no caso da conta B, `await t.owner.storage.write(SHIPPER.id)` antes do
`otherTab.write`, o mesmo padrão dos testes de outra conta que já existiam (`app-root.test.tsx:221`),
sem comentário dizendo que simula a outra aba gravando o dono; (d) `announce.mockClear()` nos testes
de anúncio (desvio 4). Todos justificados em "Implementação".

**Desvio 1, `withAnchor`: é a correção certa.** Lido em
`expo-router/build/global-state/resolveNavigationDestination.js:186-240`: o `anchor` de um grupo só
entra quando o roteador **cria** o estado daquele navegador (`createDestinationState`), e só com
`withAnchor` (`hasAnchor = withAnchor && initialRouteName && initialRouteName !== targetRoute.name`);
o `initialUrl` passa pela configuração de linking, que aplica o anchor sozinha. Como a Nova senha é
rota raiz, o `REPLACE` na pilha raiz cria o estado do `(auth)` do zero, e só com `withAnchor` ele vem
`[login, forgot-password]`. Efeitos colaterais conferidos: a pilha raiz já existe, então o `withAnchor`
não mexe nela; o `(app)/_layout.tsx` não tem `anchor`, então um `requestHref` do 0017 para uma rota do
`(app)` não ganharia nada embaixo; entrado, o link não é desenhado (`canRequestNew` falso, testado nos
três problemas); o `ExitToStart` não muda. Ressalvas nos Edge cases 1 e 2 (web e pilha com `(auth)`
embaixo).

### Edge cases

| #   | Caso                                                                                                                                                                                                                                                                                                                     | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Web: `replace withAnchor` e o histórico do navegador.** O login entra no estado de navegação, mas não no `history` do navegador. "Voltar" do cabeçalho leva ao login (o `useLinking` troca a URL); o botão Voltar **do navegador** em `/forgot-password` sai do app (volta ao que havia antes do link, ex. o webmail). | **Não testado**: os testes de tela rodam só no projeto `native` (iOS); o `web` só tem os `.web.test.*`. Pela leitura, falha de forma segura (nenhum token nem e-mail volta à barra: a captura já tirou o `#token`, e o `replace` tirou `/reset-password`). Cobrir no roteiro manual 4 (ver "agora").                                                                                                                           |
| 2   | **Pilha raiz com `(auth)` já embaixo da Nova senha** (`[(auth){login}, reset-password]`): `REPLACE` de `reset-password` por `(auth)` deixaria duas entradas `(auth)` na pilha raiz.                                                                                                                                      | **Inalcançável hoje**: nenhuma navegação no app leva a `/reset-password` (só `app/reset-password.tsx`, `route-names.ts` e o guarda o citam), no web o link do e-mail é carga completa (`output: "single"`) e no nativo não há deep link até o 0026. Hipótese não provada; fica para o 0026 conferir com um teste (`initialUrl: "/login"` + navegação a `/reset-password` + "Pedir um novo link" + `router.back()` duas vezes). |
| 3   | Sessão entra (outra aba) com a tela do link quebrado aberta.                                                                                                                                                                                                                                                             | Trata: `canRequestNew` é derivado do `state.status` a cada render, o link some. Um toque no meio da troca cai no guarda do `(auth)` e vai para `/` (falha segura).                                                                                                                                                                                                                                                             |
| 4   | Mesmo e-mail com outra grafia (`" ANA@example.com"`, colar, apagar e redigitar).                                                                                                                                                                                                                                         | Trata e testado (`forgot-password-screen.test.tsx:213-228`): `normalizedEmail` usa o mesmo `emailSchema` do corpo, então comparação e envio nunca divergem.                                                                                                                                                                                                                                                                    |
| 5   | **Digitar um e-mail que passa pelo `sentTo`** (enviado `ana@example.com`, a pessoa digita `ana@example.com.br`; ou enviado `ana@example.co` e digita `ana@example.com`).                                                                                                                                                 | Funciona, com ruído: no caractere em que o campo é igual ao `sentTo`, o aviso reaparece, o botão vira "Enviar de novo" desligado e, no iOS, o `FormAlert` **anuncia** o aviso inteiro (efeito em `[message]`); no caractere seguinte tudo volta. O mesmo vale para cada ida e volta ao e-mail enviado. Não quebra regra nenhuma; é um incômodo de leitor de tela. Depois (ver Notas).                                          |
| 6   | Tela sai durante o pedido (`Voltar para o login` com o `POST` no ar).                                                                                                                                                                                                                                                    | Trata: o `useSubmit` devolve o resultado mesmo desmontado; o `send` chama `setSentTo` (sem efeito no React 19) e `cooldown.start()`, que não cria timer (`mounted.current === false`). Lido no código; **sem teste** (ver "agora").                                                                                                                                                                                            |
| 7   | Editar o campo durante o pedido (resposta de A chega com o campo em B).                                                                                                                                                                                                                                                  | Não acontece: `disabled={submit.busy}` vira `editable={false}` (`text-field.tsx:84`), inclusive no web. O `sentTo` é sempre o `target` do envio, não o campo.                                                                                                                                                                                                                                                                  |
| 8   | Duplo envio (toque + Enter do web/teclado no mesmo ciclo).                                                                                                                                                                                                                                                               | Trata: o `locked` do `useSubmit` (ref) e o `isCoolingDown()` (ref). Testado com `"hold"` e com `submitEditing` durante a espera.                                                                                                                                                                                                                                                                                               |
| 9   | `429` do IP depois de trocar de e-mail; `503` e edição.                                                                                                                                                                                                                                                                  | Trata e testado (`:258-276`, `:301-318`): editar não religa nem limpa o erro; o `429` limpa o texto ao religar e o aviso volta só se o campo for o `sentTo`.                                                                                                                                                                                                                                                                   |
| 10  | Erro de rede (sem espera) depois de um `202` de A, enviando B; voltar a A.                                                                                                                                                                                                                                               | Trata pela leitura: o erro vence o aviso (texto de rede fica), e o botão fica desligado por `sameEmailCoolingDown` enquanto durar a espera de A. Sem teste específico; coberto pela combinação dos testes de precedência e da ida e volta.                                                                                                                                                                                     |
| 11  | Aba em segundo plano (web) ou app suspenso (nativo) durante os 60 s.                                                                                                                                                                                                                                                     | Falha de forma segura: navegadores atrasam timers em abas ocultas e o nativo pausa o JS; a espera só pode durar **mais**, nunca menos. Sair e voltar à tela zera a espera (aceito, Em aberto 6; a API limita).                                                                                                                                                                                                                 |
| 12  | StrictMode (montar, limpar, montar).                                                                                                                                                                                                                                                                                     | Trata: o efeito do hook põe `mounted.current = true` de novo na segunda montagem, como o `useSubmit`.                                                                                                                                                                                                                                                                                                                          |
| 13  | Tocar "Esqueci a senha" no login com o login no ar.                                                                                                                                                                                                                                                                      | Falha de forma segura: o link não é desligado pelo `busy`; se o login der certo, o guarda tira o `(auth)` inteiro, inclusive "Esqueci a senha".                                                                                                                                                                                                                                                                                |
| 14  | **`BOOT_FILES` e subpastas.** O `readdirSync` não é recursivo: um arquivo de boot posto em `src/links/<pasta>/` não é conferido, contra o "falha fechada" da Solução 7.                                                                                                                                                  | Falha aberta, mas teórica (não há subpasta hoje). Depois: falhar quando a listagem tiver uma entrada que não é arquivo (`withFileTypes`), ou listar recursivamente.                                                                                                                                                                                                                                                            |
| 15  | Privacidade do e-mail.                                                                                                                                                                                                                                                                                                   | Trata e testado: sem `params` nos dois links, estado do roteador serializado sem o e-mail (login, cadastro, sucesso e erro da tela), espiões em todo `console.*` no `afterEach` do arquivo da tela. O aviso mostra o e-mail normalizado e não diz se há conta.                                                                                                                                                                 |
| 16  | Regras `[A CONFIRMAR]` (3/h por e-mail, 30/h por IP, do 0005).                                                                                                                                                                                                                                                           | Não tocadas: o app não codifica esses números; só a espera de 60 s, que é padrão do 0014 e reversível.                                                                                                                                                                                                                                                                                                                         |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                   | Agora ou depois                                                                                                                                                                       |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) Comportamento do `replace withAnchor` no histórico do navegador não verificado (Edge 1). (b) O ruído do Edge 5 (aviso e anúncio ao passar pelo `sentTo` digitando).                                                                                                                                                                                                                                               | (a) **agora**, só no roteiro manual (custa uma linha). (b) depois: não viola regra; resolver pedindo dado de uso ou com um anúncio só no `202` (não por mudança de campo)             |
| Modelagem / design              | 9    | `sentTo` em estado **e** em ref, sincronizados à mão no `202`; um `useLatest`/helper único evitaria a dupla escrita. O `withAnchor` fica fixo no `LinkProblem` para todo `requestHref`, o que vale hoje, mas é uma suposição sobre o grupo de destino que o 0017 precisa reconferir.                                                                                                                                  | depois (o 0017 já mexe no `LinkProblem` e no hook)                                                                                                                                    |
| Legibilidade                    | 9    | No teste da conta B, uma linha de comentário dizendo que o `owner.storage.write(SHIPPER.id)` simula a outra aba gravando o dono de B (hoje só se entende lendo o 0012).                                                                                                                                                                                                                                               | depois                                                                                                                                                                                |
| Testes                          | 8    | (a) O desvio 2 (`start()` depois de desmontar não cria timer) não tem teste: no `use-resend-cooldown.test.tsx`, `unmount()`, depois `result.current.start()` e `settledTimerCount()` igual ao de antes. Sem ele, tirar a guarda `mounted` não falha nada. (b) O `withAnchor` só é provado no projeto `native` (iOS); o web fica no roteiro manual. (c) Edge 2 e Edge 14 sem teste. (d) As mutações estão só em prosa. | (a) **agora**: são ~6 linhas e é o único comportamento novo sem guarda. (b) agora via roteiro manual (Corretude a). (c) e (d) depois (c: o 0026 traz o caso; d: aceito como registro) |
| Escalabilidade                  | 9    | A espera vive na montagem (sair e voltar zera). O limite real é o da API, e o plano decidiu isso (Em aberto 6).                                                                                                                                                                                                                                                                                                       | depois, quando houver dado de uso                                                                                                                                                     |
| Segurança / privacidade         | 9    | (a) `BOOT_FILES` não recursivo (Edge 14). (b) Resíduo do `email_taken` no cadastro, aceito desde o 0005 e fora deste plano.                                                                                                                                                                                                                                                                                           | depois (nenhum dos dois é explorável hoje)                                                                                                                                            |
| Manutenibilidade                | 9    | O 0017 vai reusar `useResendCooldown` e `LinkProblem`; falta um teste do `LinkProblem` com `requestHref` para uma rota de grupo com `anchor` no próprio `link-problem.test.tsx` (hoje o `withAnchor` só é exercido pela Nova senha), para que a regra não dependa de um consumidor.                                                                                                                                   | depois (o 0017 é o segundo consumidor)                                                                                                                                                |
| Documentação                    | 9    | (a) STACK.md não diz o efeito do Edge 1 (no web, o login fica no estado de navegação mas não no histórico do navegador). (b) Duas linhas reescritas passam da largura do resto da seção (`docs/STACK.md:662` e `:697`, 113 e 107 colunas).                                                                                                                                                                            | depois (a: depois do roteiro manual 4 confirmar o comportamento; b: cosmético)                                                                                                        |

**Itens "agora" (antes do PR):**

1. Teste do desvio 2 no `apps/mobile/src/hooks/use-resend-cooldown.test.tsx`: depois de
   `unmount()`, chamar `result.current.start()` e conferir que `settledTimerCount()` continua igual
   ao valor de antes; conferir por mutação (tirar o `if (!mounted.current) return;` faz o teste
   falhar).
2. Roteiro manual 4 (este plano, "Testes manuais"): depois de "Pedir um novo link" no web, conferir
   (i) o "voltar" do cabeçalho leva a `/login`; (ii) o botão Voltar **do navegador** não volta a
   `/reset-password` nem mostra o `#token` na barra. Registrar o resultado; se (ii) tiver efeito
   inesperado, a STACK.md ganha a frase do Edge 1.

## Testes manuais

Roteiros a rodar (resultado preenchido depois):

1. `MAIL_TRANSPORT=console`, `pnpm web`, sem sessão: no login, digitar um e-mail e tocar "Esqueci a
   senha": a tela abre com o campo vazio e a barra mostra só `/forgot-password`. Pedir o link de uma
   conta existente: aparece o aviso e "Enviar de novo" desligado; depois de 1 minuto o texto muda
   para "Não chegou?…". O link do log da API abre "Nova senha", e a senha nova funciona.
2. Pedir para um e-mail **sem** conta: o mesmo aviso, e nada no log de e-mail.
3. Pedir 4 vezes o mesmo e-mail (esperando a espera entre cada uma): o quarto pedido mostra
   "Muitas tentativas. Tente de novo em …".
4. Abrir um link já usado: "Este link não vale mais…" com "Pedir um novo link", que leva a "Esqueci
   a senha"; "Voltar para o login" chega ao login. Entrado, o mesmo link não mostra "Pedir um novo
   link".
   No web, depois de "Pedir um novo link": o "voltar" do cabeçalho leva a `/login`, e o botão Voltar
   **do navegador** não volta a `/reset-password` nem mostra o `#token` na barra (Auditoria, Edge
   1). **Pendente, com o dono** (precisa do `pnpm web` e da API; nenhum dev server foi subido).
5. No cadastro, usar um e-mail que já tem conta: "Esqueci a senha" aparece ao lado de "Ir para o
   login".
6. VoiceOver (iOS, dev client) ou leitor de tela no web: o aviso do `202` é lido, e o segundo envio
   é lido de novo.
7. iOS/Android (dev client): o fluxo de pedido funciona no app; o link do e-mail abre no navegador
   do celular.
