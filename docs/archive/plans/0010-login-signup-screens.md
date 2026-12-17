# 0010 — Contas (app): mensagens de erro, rotas protegidas, login e sair

- **Status:** commitado
- **Branch:** feat/login-signup-screens (empilhada sobre `feat/account-screens`; o PR aponta para ela
  até o 0009 entrar na `main`). O nome fica, mesmo com o cadastro indo para o 0011: a branch já existe
  e o 0011 empilha sobre ela.
- **Regras:** 1 (embarcador no site, motorista no app), 3 (login livre, um papel por conta), 11 (limite
  de tentativas: o tempo do `Retry-After` chega à tela e nada repete sozinho), 2.6 e 13 (nenhum dado
  pessoal em URL, log ou aparelho além do necessário; sair apaga o aparelho), 10 (sem internet o
  motorista continua entrado). Contratos herdados do 0009: decisões 4 (`429`/`503`), 5 (mensagens
  pt-BR), 6 (erros por campo), 8 (`logout()` e `failed`) e 10 (rotas, formulário, "Sair", tela por
  papel), e os itens da auditoria do 0009 adiados para o 0010.

## Objetivo

O app e o site passam a ter porta de entrada. O que o motorista e o embarcador ganham:

- **Abrir o app e cair no lugar certo.** Quem não entrou vê o login; quem entrou vê a tela inicial, sem
  o login piscar antes (a splash do 0009 segura até ler a sessão). Abrir `/` sem sessão leva ao login;
  abrir `/login` já entrado leva ao início. No navegador, o botão "voltar" depois de entrar não
  devolve o formulário de login.
- **Preenchimento pelo gerenciador de senhas.** As dicas de preenchimento certas fazem o iCloud
  Keychain, o Google e o navegador sugerirem o e-mail e a senha já guardados. No navegador o login é um
  formulário de verdade (`<form>`), então Chrome, Safari e Firefox oferecem salvar a senha depois do
  primeiro login. No celular, o aviso "salvar senha" ligado ao site depende de Associated Domains e de
  asset links, que ficam para o 0022 (Fora de escopo). "Mostrar senha" para quem digita no celular, na
  boleia, sem o teclado aprender a senha.
- **Erros que dizem o que fazer, em português**, sem jargão: "E-mail ou senha incorretos.", "Não foi
  possível falar com o servidor. Confira a internet e tente de novo." O campo errado é apontado embaixo
  dele **antes** de enviar, e isso não gasta tentativa (regra 11).
- **Limite de tentativas com hora para voltar:** "Muitas tentativas. Tente de novo em 12 minutos.", e o
  botão "Entrar" fica desligado até lá e religa sozinho. O app não repete nada (achado 2 do 0004:
  repetir numa troca de turno gasta as vagas de todos no mesmo IP).
- **Um toque, um pedido:** "Entrar" desliga e mostra "Entrando…" enquanto espera, e o duplo toque não
  manda duas vezes. O que foi digitado continua nos campos em qualquer erro.
- **Tela inicial pelo papel e pelo aparelho** (regra 1): o motorista no celular vê o prêmio e "Em
  breve: colar o código da carga"; o embarcador no site vê "Em breve: criar uma carga"; o motorista no
  site lê "O rastreio funciona no app do celular."; o embarcador no celular lê "As telas do embarcador
  ficam no site.". Os dois veem com qual e-mail entraram e o botão "Sair".
- **"Sair" sai na hora** (0009, decisão 8). Se o aparelho não conseguir apagar a sessão, o login diz
  "Não foi possível apagar a sessão deste aparelho…". Sessão vencida (`401`) volta ao login com "Sua
  sessão terminou. Entre de novo.".
- **Trocar de conta não deixa nada da anterior na tela:** a área logada é montada de novo quando a conta
  muda, então nenhum formulário começado por uma conta é enviado pela outra.
- **Leitor de tela:** todo campo tem rótulo, todo erro é anunciado (`accessibilityRole="alert"`), e o
  botão anuncia "ocupado" e "desligado".

Como saberemos: `pnpm check` passa com os testes do "Plano de testes" (jest-expo + Testing Library, com
as rotas de verdade pelo `renderRouter` e a mesma árvore da raiz do app). À mão, com `pnpm dev:api` e
`pnpm web`: entrar, errar a senha 11 vezes e ver o tempo de espera, sair, e ver o navegador oferecer
salvar a senha. Numa development build, o iOS sugere a senha pela barra QuickType (ícone da chave).

## Fora de escopo

- **Cadastro** (escolha do papel, aceite dos termos com `CURRENT_TERMS_VERSION`, tela de termos
  provisória, `@expo/ui`, `409 email_taken`, `409 terms_outdated`, link "Criar conta" no login):
  **0011**, plano próprio (ver "Divisão").
- **Sincronização entre abas no web** (sair numa aba tira as outras; entrar numa aba entra nas
  outras): **0011**. Saiu deste PR porque, com os achados da revisão, o 0010 passaria de ~1.500 linhas
  (ver "Divisão"). O contrato fica fixado aqui, na decisão 10, para o 0011 só implementar.
- **Aviso "salvar senha" do iOS/Android ligado ao domínio** (Associated Domains `webcredentials:`,
  `apple-app-site-association`, `assetlinks.json`, `ios.associatedDomains` e asset links no
  `app.json`): **0022** (domínio e lojas), depois de confirmar na documentação da Apple e do Android
  Credential Manager o que cada um exige. Este PR acrescenta a linha no `docs/MVP.md`.
- **Link "Esqueci a senha" no login** e o caminho "recuperar a senha" do `email_taken`: **0012** (links
  do e-mail), junto com a rota `/forgot-password`. Com `typedRoutes` ligado, um `Link` para uma rota que
  ainda não existe quebra o typecheck; o 0012 cria a rota e o link no mesmo PR.
- **Confirmação ao sair com carga em andamento** ("Os pontos ainda não enviados desta carga serão
  perdidos"): **0016** (rastreio), como decidido no 0009 (Em aberto 11).
- **Voltar para a URL pedida depois de entrar** (`/cargas/123` sem sessão → login → `/cargas/123`): não
  há rota profunda ainda. O 0014 (Pix, primeira lista de cargas) decide.
- **Itens da auditoria do 0009 que ficam para o 0016** (primeiro cleaner `account` de verdade, a fila de
  pontos): erro transitório do Keychain antes do primeiro desbloqueio não apagar a sessão; dono dos
  dados apagado por último; fila única de transições do `session-store`; teste do `sessionStore` padrão
  ligado a `LOCAL_DATA_CLEANERS`.
- **Design system completo:** só os tokens mínimos que as telas deste plano usam (decisão 4).

## Divisão

A linha 0010 do `docs/MVP.md` (definida no "Divisão" do 0009) somava, planejada em detalhe, **~2.050
linhas**: ~1.350 da base (mensagens, rotas, login, sair, abas) mais ~700 do cadastro. O 0009 previu o
corte: "se o 0010 passar do teto ao ser planejado, o corte dele é o cadastro (vira plano próprio, com
renumeração)". Depois da revisão, os achados aceitos levavam o 0010 a ~1.650 linhas. Por isso aplicou-se
o segundo corte já previsto: a sincronização entre abas (com os achados 6, 11 e 12 da revisão) também
vai para o 0011.

| Plano    | Entrega                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Estimativa |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| **0010** | **Este plano.** `messageForError`, o mecanismo de erros por campo com o mapa do login, `formatRetryAfter` e o teto do `parseRetryAfter`; tokens mínimos; componentes de formulário (com `<form>` no web) e `src/hooks/use-submit.ts`; `src/navigation/` (`AppRoot`, `RootNavigator`) com `Stack.Protected`, os grupos `(auth)`/`(app)` e o `(app)` com chave por conta; login; tela inicial por papel e plataforma; "Sair" com o aviso de falha; `render-with-auth`; teste de guarda mais amplo; renumeração nos docs e comentários. | ~1.425     |
| 0011     | Cadastro (contrato na decisão 12) **e** sincronização entre abas no web (contrato na decisão 10).                                                                                                                                                                                                                                                                                                                                                                                                                                    | ~930       |

**Renumeração** (já aplicada em `docs/MVP.md`, "Ordem dos planos"): cadastro **0011**; links do e-mail
0011 → **0012**; minha conta 0012 → **0013**; Pix 0013 → **0014**; código 0014 → **0015**; rastreio no
app 0015 → **0016**; pontos e mapa 0016 → **0017**; canhoto 0017 → **0018**; fechamento 0018 →
**0019**; carteira 0019 → **0020**; rotinas 0020 → **0021**; termos e lojas 0021 → **0022**. Este PR
atualiza os números na STACK.md e nos comentários do código (lista em "Arquivos"). O 0009, já
commitado, não é editado (vale a tabela do MVP). A linha 0011 do MVP passa a citar as abas, e a 0022
ganha os Associated Domains e os asset links.

Este PR em **quatro commits**:

1. `feat(mobile): add pt-BR error messages, field errors and retry-after formatting`: decisões 1 a 3,
   o teste de guarda (decisão 11) e seus testes.
2. `feat(mobile): protect routes and add the login screen`: decisões 4 a 8 e o `render-with-auth`.
3. `feat(mobile): add the role home and logout`: decisão 9.
4. `docs: renumber plans after splitting signup`: STACK.md ("App"), MVP.md (linhas 0011 e 0022) e
   comentários com número de plano.

Se a implementação ainda passar de ~1.500 linhas, o próximo corte é o `form-screen.web.tsx` (~45
linhas), que vira limitação conhecida ("Safari sem aviso de salvar") até o 0011.

## Solução

### 1. Mensagens pt-BR (`src/api/error-messages.ts`) — regras 11, 2.6

Contrato da decisão 5 do 0009, sem mudança de texto:

```ts
export type MessageOverrides = Partial<Record<ApiErrorCode, string>>; // may contain "{wait}"
export function messageForError(error: ClientError, overrides?: MessageOverrides): string;
```

- `switch` exaustivo em `error.kind` e, para `api`, em `error.error.code`, com `const _exhaustive: never
= code` no `default`: um código novo no `shared` (o 0014 e o 0015 acrescentam os seus) quebra o
  typecheck até ganhar texto.
- `too_many_attempts` → `"Muitas tentativas. Tente de novo {wait}."` com `{wait}` =
  `formatRetryAfter(error.retryAfterSeconds)`. Os overrides também podem usar `{wait}` (o 0012 troca o
  texto nos links: "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo.").
- Os outros textos são os da tabela da decisão 5 do 0009 (`invalid_body` → "Confira os campos
  destacados."; `network` → "Não foi possível falar com o servidor. Confira a internet e tente de
  novo."; `unexpected` e `not_found`/`payload_too_large`/`bad_request`/`internal_error` → "Algo deu
  errado do nosso lado. Tente de novo."; e assim por diante). Os textos de `email_taken` e
  `terms_outdated` ficam com o padrão; o 0011 acrescenta as ações em volta.
- Nenhum texto inclui o e-mail digitado nem dado do servidor, e nada é logado (2.6, 13).

### 2. Erros por campo: mecanismo comum, textos por formulário — regra 11 (revisão, achado 3)

Decisão 6 do 0009. O app não tem `zod` como dependência (desvio 3 do 0009), então as issues têm um tipo
estrutural. `src/api/field-errors.ts` guarda **só o mecanismo**; cada formulário declara os seus textos,
e o 0011 e o 0012 acrescentam os deles sem tocar neste módulo:

```ts
export type FieldIssue = {
  path: readonly PropertyKey[];
  code: string;
  minimum?: number | bigint;
};
export type FieldMessages<F extends string> = Record<F, (issue: FieldIssue | null) => string>; // null: from the API
export type FieldErrors<F extends string> = Partial<Record<F, string>>;
export function fieldErrorsFrom<F extends string>(
  issues: readonly FieldIssue[],
  messages: FieldMessages<F>,
): FieldErrors<F>;
export function fieldErrorsFromApi<F extends string>(
  fields: readonly string[],
  messages: FieldMessages<F>,
): FieldErrors<F>;
```

- A primeira issue de cada campo ganha (`path[0]`). Caminhos fora das chaves de `messages` são
  ignorados, e a tela mostra a mensagem geral do `invalid_body`.
- `fieldErrorsFromApi(fields, messages)`: no `400 invalid_body` da API (app e API fora de sincronia),
  cada campo conhecido recebe `messages[field](null)`.
- `src/features/auth/login-field-messages.ts`, `loginFieldMessages: FieldMessages<"email" | "password">`:
  - `email` → "Digite um e-mail válido." (qualquer issue, e também `null`);
  - `password`: `too_small` com `minimum === 1` → "Digite a senha."; outro `too_small` ou `too_big` →
    "A senha precisa ter de 8 a 128 caracteres." (números de `PASSWORD_MIN_LENGTH`/`PASSWORD_MAX_LENGTH`
    do `shared`); `null` → "Confira a senha.". No login, o único `too_big` é passar de 128, e o texto
    vale igual.

### 3. `Retry-After`: teto e texto (`src/api/retry-after.ts`) — regra 11; auditoria do 0009

- **Teto** (auditoria do 0009, edge "`Retry-After` gigante" → `Infinity`): `parseRetryAfter` limita o
  resultado a `RETRY_AFTER_MAX_SECONDS = 86_400` (24 h), tanto nos segundos quanto na data HTTP. As
  janelas da regra 11 vão até 60 min; o teto só protege o `setTimeout` (que dispara na hora com valores
  acima de ~24,8 dias) e o texto.
- `formatRetryAfter(seconds: number | null): string`: `null` → "daqui a pouco"; `≤ 60` → "em 1
  minuto"; `< 3600` → "em N minutos" (arredonda para cima); `≥ 3600` → "em 1 hora" / "em N horas"
  (para cima). Sem contagem regressiva (Em aberto 8 do 0009).

### 4. Tokens mínimos (`src/theme.ts`) — skill expo-design-system

Não há sistema de design no app (nem biblioteca de estilo, nem arquivo de tema). Um arquivo só, com o
que as telas deste plano repetem; vira `src/theme/` quando uma classe precisar de arquivo próprio.

- `colors`: `label`, `secondaryLabel`, `separator`, `background`, `fieldBackground`, `tint`, `onTint`,
  `danger`, com o `Color` do `expo-router` em `Platform.select` (`ios`: `Color.ios.*`; `android`:
  `Color.android.dynamic.*`; `default`, para o web: hex), como na skill expo-native-ui. Claro e escuro
  vêm do sistema.
- `spacing` (`xs 4`, `sm 8`, `md 16`, `lg 24`, `xl 32`), `radius` (`md 10`, com `borderCurve:
"continuous"`), `type` (`title` 28/700, `body` 17, `footnote` 13).
- `FORM_MAX_WIDTH = 420`: no navegador do escritório o formulário não se estica na tela inteira.

### 5. Componentes de formulário (`src/components/`) — decisão 10 do 0009

Campos e botões em React Native, como decidido no 0009 (o `TextInput` universal do `@expo/ui` não
documenta `autoComplete`/`textContentType`, e o botão precisa de `busy`/`disabled` testáveis).

- `form-screen.tsx` — `FormScreen({ onSubmit, children })`: `ScrollView` como primeiro filho da rota,
  com `contentInsetAdjustmentBehavior="automatic"`, `keyboardShouldPersistTaps="handled"` e
  `automaticallyAdjustKeyboardInsets` (o botão principal nunca fica embaixo do teclado no iOS; no
  Android o `adjustResize` padrão do Expo resolve). O conteúdo fica centralizado com `maxWidth:
FORM_MAX_WIDTH`. Fornece `FormSubmitContext` com `requestSubmit()`, que no nativo chama `onSubmit`
  direto. `useFormSubmit()` lê o contexto.
- `form-screen.web.tsx` — mesma API (revisão, achado 9; regra de arquivo por plataforma da skill
  expo-project-structure): envolve o conteúdo num `<form noValidate onSubmit={(e) => {
e.preventDefault(); onSubmit(); }}>` do DOM. O `requestSubmit()` do contexto chama
  `formRef.current?.requestSubmit()`, o que gera um evento `submit` de verdade (Safari 16+, Chrome,
  Firefox). É esse evento que o Safari e o Firefox usam para oferecer salvar a senha. Nenhum `<button
type="submit">` escondido, para o Enter não enviar duas vezes; o duplo envio já é barrado pelo
  `useSubmit`.
- `text-field.tsx` — `TextField`: rótulo visível (`Text`) e `accessibilityLabel` com o mesmo texto. O
  erro do campo aparece embaixo, em `<Text selectable>` na cor `danger`, e é repetido no
  `accessibilityHint` do campo para o leitor de tela. `editable={!disabled}`. Repassa as props do
  `TextInput` (`autoComplete`, `textContentType`, `keyboardType`, `returnKeyType`, `onSubmitEditing`,
  `ref`). Com `secureToggle`, o campo é `secureTextEntry` e ganha o botão "Mostrar senha"/"Ocultar
  senha" (`accessibilityRole="button"`, com o mesmo rótulo visível e anunciado). **Com `secureToggle`,
  `autoCorrect={false}`, `autoCapitalize="none"` e `spellCheck={false}` ficam fixos, com a senha
  visível ou não**, e essas props não podem ser sobrescritas pela tela. Assim nem o teclado preditivo
  nem o corretor do navegador aprendem a senha (revisão, achado 7). `textContentType`/`autoComplete`
  continuam os da tela.
- `submit-button.tsx` — `SubmitButton`: `Pressable` com `accessibilityRole="button"`,
  `accessibilityState={{ disabled, busy }}`, `disabled` quando `busy` ou `disabled`. O `onPress` chama
  `useFormSubmit().requestSubmit()`. Ocupado, mostra `ActivityIndicator` e o texto `busyLabel`
  ("Entrando…"). Altura mínima de 48 (alvo de toque). Aceita `onPress` próprio para botões fora de
  formulário ("Sair").
- `form-alert.tsx` — `FormAlert`: mensagem geral (erro ou aviso) em `<Text selectable>` com
  `accessibilityRole="alert"` e `accessibilityLiveRegion="polite"` (Android). Não desenha nada sem
  mensagem.

### 6. `useSubmit` (`src/hooks/use-submit.ts`) — regra 11; decisão 4 do 0009 (revisão, achado 2)

Fica em `src/hooks/` (skill expo-project-structure), não em `features/auth`. O 0012, o 0013 e o 0015 o
usam sem depender da feature de contas.

```ts
export function useSubmit<T>(): {
  submit(action: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null>; // null: ignored
  busy: boolean;
  coolingDown: boolean;
  error: ClientError | null;
  clearError(): void;
};
```

- **Um envio por vez:** um `useRef` (e não só estado) barra o segundo toque no mesmo ciclo. Enquanto
  `busy` ou `coolingDown`, `submit` devolve `null` sem chamar a ação.
- **Espera do `429`/`503`:** erro `api` com `status` `429` → o botão desliga por `retryAfterSeconds`
  (sem o header: 60 s); `503` → desliga por `max(retryAfterSeconds ?? 1, 1)` s. Um `setTimeout` religa.
  Ao religar depois de um `429`, o erro é limpo, para o "em 12 minutos" não ficar velho na tela. Depois
  de um `503`, a mensagem fica (1 s seria pouco para ler). **Nenhuma repetição automática.**
- O timer é limpo e o estado não é atualizado depois de desmontar (a tela de login desmonta quando o
  `signIn` vira o guarda, decisão 7).
- O texto não sai daqui: a tela chama `messageForError(error)`.

### 7. Rotas protegidas — decisão 10 do 0009; skill expo-router (revisão, achados 1 e 4)

```
src/app/
  _layout.tsx            <AppRoot />
  (auth)/_layout.tsx     Stack; unstable_settings = { initialRouteName: "login" }
  (auth)/login.tsx       export { LoginScreen as default } from "@/features/auth/login-screen"
  (app)/_layout.tsx      AccountStack: <Stack key={user.id} />
  (app)/index.tsx        export { HomeScreen as default } from "@/features/home/home-screen"
src/navigation/
  app-root.tsx           AppRoot({ store }) = AuthProvider > SplashGate > StatusBar + RootNavigator
  root-navigator.tsx     RootNavigator (Stack.Protected por estado)
  account-stack.tsx      AccountStack (usado pelo (app)/_layout)
```

- `src/app/index.tsx` sai (vira `(app)/index.tsx`; `/` continua existindo, dentro do grupo).
- `src/navigation/app-root.tsx` — `AppRoot({ store }: { store?: SessionStore })`, com a mesma árvore e
  o `SplashScreen.preventAutoHideAsync()` que hoje estão no `_layout.tsx`. O `_layout.tsx` fica só com
  `export default function RootLayout() { return <AppRoot />; }`, e o `render-with-auth` usa `<AppRoot
store={testStore} />` como `_layout` no `renderRouter`. Assim o teste monta a mesma árvore do app.
  Os nomes dos grupos `(app)`/`(auth)` ficam em `src/navigation/`, ao lado de `app/`, e não em
  `features/auth`.
- `src/navigation/root-navigator.tsx`:

  ```tsx
  const { state } = useAuth();
  const signedIn = state.status === "signedIn";
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Protected guard={signedIn}>
      <Stack.Screen name="(app)" />
    </Stack.Protected>
    <Stack.Protected guard={!signedIn}>
      <Stack.Screen name="(auth)" />
    </Stack.Protected>
  </Stack>;
  ```

  O `SplashGate` (0009) garante que o `RootNavigator` nunca vê `loading`. Entrar ou sair só muda o
  estado do `session-store`, e quem navega é o guarda (nenhum `router.replace` nas telas). As rotas
  `/reset-password` e `/verify-email` do 0012 entram fora dos dois `Protected`.

- **Uma montagem por conta** (achado 1): `AccountStack` lê `useAuth()` e desenha `<Stack key={state.user.id}
/>` (sem `signedIn` ele não é montado, por causa do guarda). Uma troca `signedIn` (A) → `signedIn` (B)
  não passa pelo guarda (`signIn` com outra conta já entrada; adoção de outra aba no 0011). Com a chave,
  o grupo `(app)` inteiro é montado de novo e nenhum estado de componente de A sobra na sessão de B. No
  `session-store` fica escrito, num comentário em `createSessionStore`, que qualquer cache em memória
  por conta (a partir do 0014) é zerado quando o `user.id` muda, e não só no `signedOut`.
- Títulos com `Stack.Title` em cada tela ("Entrar", "Rastreio Fácil"). No web, viram o título da aba.
- **Papel guardado só escolhe a tela** (0009, achado 15): nenhuma rota é escondida por papel, e a API
  responde `403` ao que não é do papel.

### 8. Login (`src/features/auth/login-screen.tsx`) — regras 3, 11, 2.6

Layout (`FormScreen` com `onSubmit={send}`): título "Entrar"; aviso do estado (`FormAlert`, abaixo);
"Entre com o e-mail e a senha da sua conta."; campos; mensagem geral; botão.

| Campo  | Props                                                                                                                                                                                                                                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-mail | rótulo "E-mail"; `autoComplete="username"`, `textContentType="username"` (o iOS liga o e-mail à senha no Keychain; no web vira `autocomplete="username"`), `keyboardType="email-address"`, `autoCapitalize="none"`, `autoCorrect={false}`, `returnKeyType="next"` → foca a senha |
| Senha  | rótulo "Senha"; `secureToggle` (com as travas da decisão 5); `autoComplete="current-password"`, `textContentType="password"`, `returnKeyType="go"`, `onSubmitEditing` → `useFormSubmit().requestSubmit()`                                                                        |

Envio (`send`):

1. `loginRequestSchema.safeParse({ email, password })` (o mesmo schema da API). Se falhar,
   `fieldErrorsFrom(issues, loginFieldMessages)` vai para baixo dos campos, o foco vai para o primeiro
   campo com erro e **nenhuma requisição** é feita.
2. `useSubmit().submit(() => authApi.login(api, parsed.data))`.
3. `ok` → `signIn(data)`. `{ ok: false }` (o aparelho não gravou a sessão) → "Não foi possível guardar
   a sessão neste aparelho. Tente de novo." `{ ok: true }` → o guarda leva a `/` e a tela desmonta.
4. Erro → `FormAlert` com `messageForError(error)`; `invalid_body` também preenche os campos por
   `fieldErrorsFromApi(fields, loginFieldMessages)`. O e-mail e a senha digitados ficam (decisão 10 do
   0009). Editar um campo limpa o erro **daquele** campo, não a mensagem geral.

Aviso do estado (`signedOut.notice`), por `noticeMessage(notice, platform)` com `switch` exaustivo
(`platform` vem de `process.env.EXPO_OS` na tela e é parâmetro para o teste cobrir as duas variantes;
revisão, achado 5):

- `"session_expired"` → "Sua sessão terminou. Entre de novo."
- `"logout_incomplete"` (decisão 9) → nativo: "Não foi possível apagar a sessão deste aparelho. Feche
  o app e abra de novo."; web: "Não foi possível apagar a sessão deste aparelho. Feche esta aba e abra
  o site de novo."

O e-mail nunca vai para a URL (nem como parâmetro de rota, nem no `history`) e nada do fluxo vai para o
`console` (2.6, 13).

### 9. Tela inicial e "Sair" — regra 1; decisão 8 do 0009

- `src/features/home/home-screen.tsx` lê `useAuth()` e desenha `HomeContent({ user, platform })`
  (`platform` = `process.env.EXPO_OS`; é prop para o teste cobrir as quatro combinações):

  | Papel × plataforma | Conteúdo                                                                              |
  | ------------------ | ------------------------------------------------------------------------------------- |
  | motorista, nativo  | "Conclua a carga e receba R$ 7,00" (como hoje) e "Em breve: colar o código da carga." |
  | embarcador, web    | "Em breve: criar uma carga."                                                          |
  | motorista, web     | "O rastreio funciona no app do celular." (links das lojas no 0022)                    |
  | embarcador, nativo | "As telas do embarcador ficam no site."                                               |

  Sempre: "Você entrou como <e-mail>" em `<Text selectable>` e o `LogoutButton`. `switch` exaustivo em
  `UserRole`.

- `src/features/auth/logout-button.tsx`: "Sair" (`SubmitButton` com `onPress` próprio, `busyLabel`
  "Saindo…") chama `logout()`. Sem confirmação neste plano (Fora de escopo, 0016).
- **Aviso de falha depois de sair:** o guarda desmonta a tela inicial assim que o estado vira
  `signedOut`, então o aviso não pode ficar nela. Mudança pequena no `session-store`: o tipo do aviso
  vira `SignedOutNotice = SessionEndNotice | "logout_incomplete"`, e o `logout()` termina com
  `setState({ status: "signedOut", notice: failed.includes("session") ? "logout_incomplete" : null })`.
  O `LogoutResult` continua igual. O login mostra o aviso (decisão 8).

### 10. Várias abas no web — contrato para o 0011 (auditoria do 0009; revisão, achados 6, 11 e 12)

**Não é implementado neste PR** (ver "Divisão"). Fica fixado aqui para o 0011 só implementar. A troca
de conta sem sobras na tela já está coberta pela decisão 7 (`AccountStack` com chave).

O evento `storage` do navegador avisa as **outras** abas quando uma grava ou apaga o `localStorage`.

- `SessionStorage` (`session-format.ts`) ganha `subscribe?(listener: () => void): () => void`. Só o
  web implementa. `createWebSessionStorage(getStorage, events = window)`, com `events:
Pick<Window, "addEventListener" | "removeEventListener">` injetável (o teste passa um `EventTarget`
  falso; achado 11), escuta `"storage"` filtrando `event.key === SESSION_KEY || event.key === null`
  (`clear()` de outra aba). O nativo não implementa (um processo só).
- `SessionStore` ganha `dispose(): void`, que desfaz a assinatura. Só os testes chamam, e o
  `createTestStore` o registra no `afterEach` (achado 12d).
- `session-store`: ao fim do `hydrate()`, se `storage.subscribe` existir, assina com `syncFromStorage()`:
  1. **Ignora o evento se houver transição local em andamento** (`signIn`, `logout` ou `endSession`;
     contador `transitionsInFlight`). A transição local grava ou apaga a chave no fim, e as outras abas
     reagem a isso (achado 6).
  2. Guarda `const startedAt = generation`, espera `pendingCleanup` e lê o armazenamento. **Se a
     `generation` mudou ou uma transição começou durante a espera, descarta** (achado 6).
  3. `null` com o estado `signedIn` → `currentToken = null`, `generation += 1`, `signedOut` **sem
     aviso** e **sem limpeza** (a outra aba já limpou; no web os dados `account` são só o dono, que ela
     apagou).
  4. Token diferente do `currentToken` → adota a sessão guardada (`currentToken`, `generation += 1`,
     `signedIn` com o `user` guardado), sem perguntar: a outra aba entrou, e o `signIn` dela já fez a
     troca de conta com limpeza (0009, decisão 8). Se for outra conta, o `AccountStack` monta tudo de
     novo (decisão 7).
  5. Mesmo token com `user` diferente (`refreshUser` da outra aba) → atualiza só o `user`.
- Leitura que falha no meio → nada muda (o próximo evento ou a próxima abertura resolve).
- **Valor fora do formato** (outra versão do app, extensão): o `readValid` apaga a chave, e com isso
  **todas** as abas saem. É aceito, porque é o mesmo efeito de abrir o app com a sessão corrompida, e
  tem teste (achado 12c).
- O `logout_incomplete` não se propaga: a aba que falhou é a que avisa.
- Testes do 0011: `subscribe` com o `EventTarget` falso (chave certa, `null`, outra chave, remoção);
  vazio → `signedOut` sem cleaner; token novo → `signedIn`; mesmo token com `user` novo; `/auth/me`
  antigo descartado; evento durante um `signIn` local com o `fetch` segurado → estado final do `signIn`
  local e armazenamento intacto; valor inválido → `signedOut`; adotar outra conta com o início montado
  → estado local zerado; teste manual com duas abas.

### 11. Teste de guarda mais amplo — auditoria do 0009 (edge "Teste de guarda contra `require()`…")

`local-data-coverage.test.ts`: a regex passa a casar também `require("…")` e `import("…")` dos mesmos
módulos, `@react-native-async-storage/async-storage`, `\bsessionStorage\b`, `\bindexedDB\b` e
`document.cookie`. Um caso de teste confere a regex contra uma lista de linhas de exemplo (positivas e
negativas), para ela não parar de casar sem ninguém perceber. Nenhum arquivo novo deste plano guarda
dado no aparelho.

### 12. Contrato do cadastro para o 0011 (decidido aqui)

Para o 0011 só implementar:

- Rotas `(auth)/signup` e `(auth)/terms`; link "Criar conta" no login e "Já tenho conta" no cadastro.
- `signupFieldMessages` em `features/auth`, com `email`, `password`, `role` e `acceptedTermsVersion`,
  no mecanismo da decisão 2.
- **Papel sem valor pré-escolhido** (regra 3: um papel por conta, sem troca depois; confirmado pelo
  usuário em 2026-12-05): dois cartões `Pressable` em `accessibilityRole="radiogroup"`, cada um
  `accessibilityRole="radio"` com `accessibilityState={{ checked }}`: "Sou embarcador — mando cargas e
  acompanho pelo site" e "Sou motorista — transporto e uso o app no celular". Enviar sem escolher →
  "Escolha o tipo de conta." **Desvio da decisão 10 do 0009** (`Picker` segmentado do `@expo/ui`): o
  `Picker` universal do SDK 58 (`@expo/ui@58.1.0`, `PickerProps.selectedValue: T` obrigatório,
  aparências só `menu`/`wheel`) não tem estado "nenhum escolhido" nem modo segmentado, e um papel
  pré-escolhido é uma armadilha para quem passa direto.
- **Aceite dos termos:** `Checkbox` do `@expo/ui` (universal; `value`, `onValueChange`, `label`,
  `disabled`, `testID`), dentro de `Host`, com o rótulo "Li e aceito os termos de uso e a política de
  privacidade". Embaixo, "Versão: provisória (draft)" e o link "Ler os termos" para `/terms`, que
  mostra "Os termos de uso e a política de privacidade serão publicados antes do lançamento." e a
  versão (`CURRENT_TERMS_VERSION`), até o 0022 publicar o texto (seção 13). O corpo do `POST` só leva
  `acceptedTermsVersion: CURRENT_TERMS_VERSION` com a caixa marcada. Sem marcar → "Para criar a conta,
  aceite os termos." e nenhuma requisição. `npx expo install @expo/ui react-native-worklets` (peer
  exigido). O 0011 começa confirmando que o `Checkbox` desenha no jest-expo; se não desenhar, mocka o
  módulo no `jest.setup.ts`.
- Senha com `autoComplete="new-password"`, `textContentType="newPassword"`, `passwordRules` no iOS
  (`minlength: 8; maxlength: 128;`) e a dica "De 8 a 128 caracteres."; e-mail com `autoComplete="email"`,
  `textContentType="emailAddress"`. O formulário usa o `FormScreen` (com `<form>` no web).
- `201` → `signIn(data)`. `409 email_taken` → "Este e-mail já tem uma conta." e o link "Entrar com este
  e-mail" para `/login` (sem o e-mail na URL; 2.6). O 0012 acrescenta "Esqueci a senha". O 0011 cita a
  decisão da API que aceitou revelar a existência do e-mail no `email_taken` (limitada pela regra 11)
  em vez de reabri-la (revisão, achado 13). `409 terms_outdated` → texto da decisão 5 do 0009.
  `429`/`503` como no login.
- Sincronização entre abas: decisão 10.
- **Zerar a navegação na troca de conta (obrigatório no 0011; auditoria do 0010, edge 1):** a chave do
  `AccountStack` remonta os componentes, mas o `Stack` novo reidrata o estado de navegação guardado no
  pai (a rota aberta de A, com parâmetros e a pilha do "voltar", continua na sessão de B). Antes de
  adotar a sessão de outra aba, o 0011 reseta a pilha do `(app)` para `/` quando o `user.id` muda,
  com teste que confere `toHavePathname("/")` depois da troca.

## Arquivos

| Arquivo                                                                                                                               | Criar / alterar | O quê                                                                                                                                                                     | Linhas (est.) |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/mobile/src/api/error-messages.ts`                                                                                               | criar           | `messageForError`, `MessageOverrides`, `{wait}`                                                                                                                           | 70            |
| `apps/mobile/src/api/field-errors.ts`                                                                                                 | criar           | `fieldErrorsFrom`, `fieldErrorsFromApi`, `FieldMessages<F>` (só o mecanismo)                                                                                              | 40            |
| `apps/mobile/src/features/auth/login-field-messages.ts`                                                                               | criar           | `loginFieldMessages`                                                                                                                                                      | 25            |
| `apps/mobile/src/api/retry-after.ts`                                                                                                  | alterar         | teto de 24 h; `formatRetryAfter`                                                                                                                                          | 20            |
| `apps/mobile/src/theme.ts`                                                                                                            | criar           | `colors`, `spacing`, `radius`, `type`, `FORM_MAX_WIDTH`                                                                                                                   | 35            |
| `apps/mobile/src/components/{form-screen,text-field,submit-button,form-alert}.tsx`                                                    | criar           | decisão 5 (`FormSubmitContext`, travas da senha)                                                                                                                          | 160           |
| `apps/mobile/src/components/form-screen.web.tsx`                                                                                      | criar           | `<form>` com `requestSubmit()`                                                                                                                                            | 45            |
| `apps/mobile/src/hooks/use-submit.ts`                                                                                                 | criar           | decisão 6                                                                                                                                                                 | 70            |
| `apps/mobile/src/navigation/{app-root,root-navigator,account-stack}.tsx`                                                              | criar           | decisão 7                                                                                                                                                                 | 55            |
| `apps/mobile/src/app/_layout.tsx`                                                                                                     | alterar         | só `<AppRoot />`                                                                                                                                                          | 5             |
| `apps/mobile/src/app/(auth)/_layout.tsx`, `(auth)/login.tsx`, `(app)/_layout.tsx`, `(app)/index.tsx`; `src/app/index.tsx` (apagar)    | criar / apagar  | grupos e rotas finas                                                                                                                                                      | 30            |
| `apps/mobile/src/features/auth/login-screen.tsx`                                                                                      | criar           | decisão 8, `noticeMessage(notice, platform)`                                                                                                                              | 110           |
| `apps/mobile/src/features/home/home-screen.tsx`                                                                                       | alterar         | `HomeContent` por papel e plataforma                                                                                                                                      | 60            |
| `apps/mobile/src/features/auth/logout-button.tsx`                                                                                     | criar           | "Sair"                                                                                                                                                                    | 30            |
| `apps/mobile/src/features/auth/session-store.ts`                                                                                      | alterar         | `SignedOutNotice` com `logout_incomplete`; comentário sobre caches por conta                                                                                              | 15            |
| `apps/mobile/src/test/render-with-auth.tsx`                                                                                           | criar           | `createTestStore`, `scriptedFetch`, `renderWithAuth` (`AppRoot` como `_layout`), `flush()`/`advance(ms)` sobre `advanceTimersByTimeAsync`, volta aos timers reais         | 75            |
| `apps/mobile/src/api/error-messages.test.ts`                                                                                          | criar           | todos os códigos (tabela), `{wait}`, overrides                                                                                                                            | 45            |
| `apps/mobile/src/api/field-errors.test.ts`                                                                                            | criar           | mecanismo com um mapa de teste; `loginFieldMessages` com issues reais do `loginRequestSchema`; `fieldErrorsFromApi`                                                       | 50            |
| `apps/mobile/src/api/retry-after.test.ts`                                                                                             | alterar         | teto; `formatRetryAfter`                                                                                                                                                  | 25            |
| `apps/mobile/src/navigation/app-root.test.tsx`                                                                                        | criar           | guardas; nova montagem ao trocar de conta                                                                                                                                 | 85            |
| `apps/mobile/src/features/auth/login-screen.test.tsx`                                                                                 | criar           | decisões 5, 6 e 8                                                                                                                                                         | 180           |
| `apps/mobile/src/features/home/home-screen.test.tsx`                                                                                  | alterar         | quatro combinações; "Sair" e aviso                                                                                                                                        | 80            |
| `apps/mobile/src/features/auth/session-store.test.ts`                                                                                 | alterar         | `logout_incomplete`                                                                                                                                                       | 20            |
| `apps/mobile/src/features/auth/local-data-coverage.test.ts`                                                                           | alterar         | regex mais ampla e seus exemplos                                                                                                                                          | 15            |
| `apps/mobile/jest.setup.ts`                                                                                                           | alterar         | mock do `expo-splash-screen`, se o preset não mockar (usado pelo `AppRoot` no teste)                                                                                      | 5             |
| `docs/STACK.md`                                                                                                                       | alterar         | "App": rotas, `src/navigation`, `src/hooks`, formulário (`<form>` no web), `useSubmit`, tokens; números de plano (+1 a partir do 0011)                                    | 45            |
| `docs/MVP.md`                                                                                                                         | alterar         | divisão e renumeração (feito com este plano); linha 0011 com as abas; linha 0022 com Associated Domains/asset links `[A CONFIRMAR na doc]`                                | 30            |
| `apps/api/src/**`, `apps/mobile/src/features/auth/*.ts`, `apps/mobile/src/api/auth-api.ts`, `packages/shared/src/**` (só comentários) | alterar         | números de plano: 0011→0012, 0012→0013, 0013→0014, 0014→0015, 0015→0016, 0016→0017, 0017→0018, 0018→0019, 0019→0020, 0020→0021, 0021→0022 (aplicar do maior para o menor) | 20            |

Total: ~770 de produção, ~575 de testes (com o `render-with-auth`), ~95 de docs e comentários ≈
**1.425** linhas. O 0009 passou 65% da estimativa (testes do `session-store`). Se este passar de
~1.500, o `form-screen.web.tsx` sai (ver "Divisão").

## Plano de testes

Todos em jest-expo + Testing Library (preset iOS). As telas são testadas pelas rotas de verdade
(`renderRouter` do `expo-router/testing-library`, com `<AppRoot store={testStore} />` como `_layout`) e
`createTestStore` (armazenamento em memória, `fetch` roteirizado, cleaners falsos, marcador nulo). O
`renderRouter` liga `jest.useFakeTimers()` sozinho, então todo teste de tela espera pelos helpers
`flush()`/`advance(ms)` do `render-with-auth` (`await act(async () => jest.advanceTimersByTimeAsync(ms))`),
e o `afterEach` volta aos timers reais (revisão, achado 10).

| Regra / comportamento                                                                                                                                                                                                                                                                             | Teste                         | Tipo       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------- |
| Decisão 5 do 0009: cada `ApiErrorCode` de `API_ERROR_CODES` tem texto não vazio (laço sobre a lista do `shared`) e os textos da tabela; `network` e `unexpected`; `429` com 720 s → "Muitas tentativas. Tente de novo em 12 minutos."; sem `Retry-After` → "daqui a pouco"; override com `{wait}` | `error-messages.test.ts`      | unit       |
| Decisão 2: mecanismo com um mapa de teste (primeira issue ganha, caminho desconhecido ignorado, `fieldErrorsFromApi(["a", "x"])`); `loginFieldMessages` com issues reais de `loginRequestSchema.safeParse` (e-mail vazio, inválido, com espaço; senha vazia; senha de 129) → os textos            | `field-errors.test.ts`        | unit       |
| Regra 11: `parseRetryAfter("9"×400)` → 86 400; data HTTP a 2 dias → 86 400; `formatRetryAfter`: `null`, 0, 10, 60, 61, 720, 3600, 3601, 7200                                                                                                                                                      | `retry-after.test.ts`         | unit       |
| Guardas: sem sessão, `/` → login; entrado, `/login` → início; `signIn` com o login aberto → início; `endSession` com o início aberto → login com "Sua sessão terminou. Entre de novo."                                                                                                            | `app-root.test.tsx`           | componente |
| Achado 1: com a conta A entrada e uma rota de teste em `(app)` que guarda estado local (um `TextInput` com texto digitado), `store.signIn(B)` → a rota é montada de novo e o campo volta vazio; `signIn` de novo com a **mesma** conta → o estado continua                                        | `app-root.test.tsx`           | componente |
| Regra 11 (antes de enviar): e-mail inválido e senha vazia → textos embaixo dos campos e **nenhuma** chamada ao `fetch`                                                                                                                                                                            | `login-screen.test.tsx`       | componente |
| Login certo: `POST /auth/login` com o corpo normalizado (e-mail minúsculo, sem espaço); sessão gravada no armazenamento em memória; a tela inicial aparece                                                                                                                                        | `login-screen.test.tsx`       | componente |
| Um envio por vez: dois toques com o `fetch` segurado → **uma** chamada; botão com `accessibilityState` `{ busy: true, disabled: true }` e "Entrando…"                                                                                                                                             | `login-screen.test.tsx`       | componente |
| `401 invalid_credentials` → "E-mail ou senha incorretos." com `role="alert"`; e-mail e senha continuam nos campos; continua no login                                                                                                                                                              | `login-screen.test.tsx`       | componente |
| Regra 11: `429` com `Retry-After: 720` → texto com "em 12 minutos" e botão desligado; `advance(719_000)` → ainda desligado; `advance(1_000)` → ligado e o texto some; **uma** chamada ao `fetch` em todo o caso                                                                                   | `login-screen.test.tsx`       | componente |
| `503` com `Retry-After: 1` → "O serviço está ocupado…", botão desligado por 1 s, mensagem fica; rede (`fetch` rejeitado) → texto de rede; `400 invalid_body` com `fields: ["email"]` → texto embaixo do e-mail                                                                                    | `login-screen.test.tsx`       | componente |
| `signIn` que não grava (armazenamento falha) → "Não foi possível guardar a sessão neste aparelho…" e continua no login                                                                                                                                                                            | `login-screen.test.tsx`       | componente |
| Dicas de preenchimento: e-mail com `autoComplete="username"`/`textContentType="username"`; senha com `current-password`/`password` e `secureTextEntry` até "Mostrar senha"                                                                                                                        | `login-screen.test.tsx`       | componente |
| Achado 7: com a senha oculta **e** visível, o campo tem `autoCorrect={false}`, `autoCapitalize="none"` e `spellCheck={false}`                                                                                                                                                                     | `login-screen.test.tsx`       | componente |
| 2.6 e 13 (achado 14): durante um fluxo com erro e outro com sucesso, `console.log/info/warn/error` espiados não são chamados; o estado do router não tem parâmetros (`usePathname`/`useGlobalSearchParams` sem e-mail)                                                                            | `login-screen.test.tsx`       | componente |
| Achado 5: `noticeMessage("logout_incomplete", "ios")` e `(…, "web")` → os dois textos; `"session_expired"` → o texto único                                                                                                                                                                        | `login-screen.test.tsx`       | unit       |
| Regra 1: `HomeContent` nas quatro combinações papel × plataforma mostra o texto da tabela e o e-mail                                                                                                                                                                                              | `home-screen.test.tsx`        | componente |
| "Sair": volta ao login, armazenamento vazio, `POST /auth/logout` mandado depois; cleaner `session` que falha duas vezes → login com o aviso `logout_incomplete`                                                                                                                                   | `home-screen.test.tsx`        | componente |
| `logout()` com falha da sessão → `signedOut` com `notice: "logout_incomplete"`; sem falha → `notice: null`                                                                                                                                                                                        | `session-store.test.ts`       | unit       |
| Guarda: a regex casa `require("expo-sqlite")`, `import("expo-file-system")`, `sessionStorage`, `indexedDB`, `document.cookie`, AsyncStorage; não casa `localStorageKey` nem texto parecido                                                                                                        | `local-data-coverage.test.ts` | unit       |
| Achado 9: no Chrome, Safari e Firefox, entrar com o "Entrar" e com o Enter na senha → **um** `POST` (aba Rede) e o navegador oferece salvar a senha; no segundo acesso, preenche                                                                                                                  | Testes manuais                | manual     |
| Achado 8: numa development build no iPhone, a barra QuickType mostra a chave e preenche e-mail e senha do Keychain; no Android, o Google oferece o preenchimento. O aviso "salvar" ligado ao domínio **não** é esperado (0022)                                                                    | Testes manuais                | manual     |
| Leitor de tela: VoiceOver lê "E-mail, campo de texto", anuncia o erro e "Entrar, ocupado"; no web, a ordem do Tab é e-mail → mostrar senha → senha → Entrar                                                                                                                                       | Testes manuais                | manual     |
| Regra 11 contra a API real: com `pnpm dev:api` e `pnpm web`, 11 senhas erradas → "em 15 minutos" e botão desligado                                                                                                                                                                                | Testes manuais                | manual     |
| Teclado: no iPhone pequeno, o botão "Entrar" fica visível com o teclado aberto; "ir" no teclado envia                                                                                                                                                                                             | Testes manuais                | manual     |

O `form-screen.web.tsx` não tem teste automático: o preset iOS não desenha DOM. O caminho nativo do
`FormSubmitContext` é coberto pelos testes do login, e o web pelo teste manual do achado 9.

Processos: no máximo `pnpm dev:api` e `pnpm web` ao mesmo tempo; tudo encerrado no fim (8 GB de RAM).

## Em aberto

Nenhum item pendente. Os padrões foram confirmados pelo usuário em 2026-12-05 (ver "Decisões do
usuário"):

1. Cadastro em plano próprio (0011) e renumeração +1 a partir dele.
2. Papel sem pré-escolha, em dois cartões `radio` (decisão 12).
3. `429` sem `Retry-After` desliga o botão por 60 s; `503` por 1 s (ou pelo `Retry-After`).
4. A mensagem do `429` some quando o botão religa; a do `503` fica.
5. Sem confirmação ao sair até o 0016.
6. "Esqueci a senha" só no 0012, junto com a rota.
7. E-mail no login com `autoComplete="username"`; `email` só no cadastro.
8. Sem "voltar para a URL pedida": depois de entrar, o guarda sempre leva a `/`.
9. Sincronizar abas adota a sessão da outra aba (inclusive de outra conta) sem perguntar. É seguro com a
   nova montagem por conta (decisão 7) e entra no 0011 (decisão 10).

Fica para o 0022: confirmar na documentação da Apple (Associated Domains, `webcredentials:`) e do
Android Credential Manager (asset links) o que o aviso "salvar senha" ligado ao site exige.

## Revisões do plano

### Lente: componentization — 2026-12-05

Lente pedida: `componentization`. A pedido da sessão principal, os achados de outras lentes vêm marcados
com o nome dela entre colchetes.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Evidência                                                                                                                               | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decisão                                                                                                                                                                                  |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | [security-privacy] Quando uma aba adota a conta de outra (decisão 10, passo 3; Em aberto 9), o estado vai de `signedIn` (A) direto a `signedIn` (B). O guarda `Stack.Protected guard={signedIn}` não muda, então o grupo `(app)` **não desmonta**: estado de componente, formulários meio preenchidos e caches em memória de A continuam na tela, agora com o token de B. A partir do 0014 isso deixa enviar como B um formulário que A começou (ex.: "criar carga"), e mostra dados de A na sessão de B. Não dá para mandar `signedOut` seguido de `signedIn` no mesmo tick: o React junta as duas atualizações e o resultado é o mesmo. Também não se pode contar com o `signIn` da outra aba apagar a chave antes: os eventos `storage` chegam fora de ordem em relação à leitura do passo 1. | `session-store.ts` (`setState` só avisa os ouvintes); decisão 7 (`guard={signedIn}`); decisão 10, passo 3                               | Montar o `(app)` com uma chave por conta: `(app)/_layout.tsx` lê `useAuth()` e desenha `<Stack key={state.user.id} />`. Assim, trocar de conta remonta tudo e nada de A sobra na tela. Para os caches fora do React que vierem no 0014, documentar no `session-store` que qualquer cache por conta é zerado quando o `user.id` muda (ou expor um `onAccountChange`). Teste: com o início montado e um campo com estado local, adotar a conta B faz o campo voltar vazio. | aceito → decisão 7 (`AccountStack` com `key={user.id}`, comentário sobre caches por conta no `session-store`); teste em `app-root.test.tsx`                                              |
| 2   | média | `useSubmit` é genérico (`ApiResult<T>`, `429`/`503`), mas fica em `features/auth`. O 0012 (links), o 0013 (minha conta) e o 0015 (código) vão importar de `features/auth`, e uma feature passa a depender de outra só por causa de um hook de formulário.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | decisão 6; skill expo-project-structure ("`hooks/` — reusable hooks")                                                                   | Mover para `src/hooks/use-submit.ts`, com o teste ao lado. Custo zero agora, e evita mexer em quatro planos depois.                                                                                                                                                                                                                                                                                                                                                      | aceito → decisão 6 (`src/hooks/use-submit.ts`)                                                                                                                                           |
| 3   | média | `FieldName` é uma união central que cada plano edita ("0011 adds role…; 0012 token"), e `fieldErrorsFrom` guarda os textos de todos os formulários. Isso junta, num módulo de `src/api`, regras de texto de features diferentes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | decisão 2 (`FieldName`, textos fixos por campo)                                                                                         | Em `src/api/field-errors.ts`, deixar só o mecanismo: `fieldErrorsFrom<F extends string>(issues, messages: FieldMessages<F>)`, em que `FieldMessages<F>` mapeia cada campo para uma função `(issue) => string`. Cada formulário declara o seu mapa: `loginFieldMessages` em `features/auth`, e o 0011 e o 0012 acrescentam os deles sem tocar na API comum. `fieldErrorsFromApi(fields, messages)` segue a mesma forma.                                                   | aceito → decisão 2 (`FieldMessages<F>`; `loginFieldMessages`; `signupFieldMessages` no contrato da decisão 12)                                                                           |
| 4   | média | Os testes não montam a composição real da raiz. O `_layout.tsx` usa o `sessionStore` padrão (`AuthProvider` com `store = sessionStore`), então o `renderRouter` precisa de um `_layout` de teste escrito à mão, que pode divergir do de verdade (ordem `AuthProvider > SplashGate > RootNavigator`). Além disso, o `RootNavigator` fica em `features/auth`, mas conhece os nomes dos grupos de rota `(app)`/`(auth)`, que pertencem a `app/`.                                                                                                                                                                                                                                                                                                                                                    | `src/app/_layout.tsx`; `auth-context.tsx` (`store = sessionStore`); decisão 7                                                           | Criar `src/navigation/app-root.tsx` com `AppRoot({ store }: { store?: SessionStore })` = `AuthProvider > SplashGate > StatusBar + RootNavigator`, e o `RootNavigator` no mesmo diretório. O `_layout.tsx` vira `<AppRoot />` e o `render-with-auth` usa `<AppRoot store={testStore} />` como `_layout` no `renderRouter`. Assim o teste cobre a mesma árvore do app.                                                                                                     | aceito → decisão 7 (`src/navigation/app-root.tsx`, `root-navigator.tsx`); `render-with-auth` usa o `AppRoot`                                                                             |
| 5   | média | [testability] `noticeMessage` lê `process.env.EXPO_OS` direto. No jest-expo (preset iOS) só o texto nativo do `logout_incomplete` é testado; o do web ("Feche esta aba…") fica sem teste. O `HomeContent` já recebe `platform` como prop pelo mesmo motivo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | decisão 8 ("`process.env.EXPO_OS`"); decisão 9 (`HomeContent({ user, platform })`)                                                      | Usar `noticeMessage(notice, platform)` e testar as duas variantes.                                                                                                                                                                                                                                                                                                                                                                                                       | aceito → decisão 8 (`noticeMessage(notice, platform)`); teste das duas variantes                                                                                                         |
| 6   | média | [security-privacy] O `syncFromStorage` corre ao mesmo tempo que uma transição local. Exemplo: esta aba está no meio do próprio `signIn`, com `currentToken = null` e esperando o `pendingCleanup`, quando o evento adota a conta da outra aba. O `previousOwners()` passa a ver um dono diferente, o `signIn` aplica a limpeza `account` e apaga a chave, e a outra aba sai. O estado acaba convergindo, mas com saídas indevidas e um caminho sem teste.                                                                                                                                                                                                                                                                                                                                        | `session-store.ts` (`signIn`: `currentToken = null; generation += 1; await pendingCleanup; previousOwners()`); decisão 10, passos 1 a 3 | No `syncFromStorage`, guardar a `generation` antes de esperar e descartar o resultado se ela mudou. Ignorar o evento enquanto houver `signIn`, `logout` ou `endSession` em andamento (contador ou flag). Teste: evento `storage` durante um `signIn` local com o `fetch` segurado → o estado final é o do `signIn` local e o armazenamento não foi apagado.                                                                                                              | aceito → decisão 10, passos 1 e 2 (contrato do 0011, junto com as abas)                                                                                                                  |
| 7   | média | [security-privacy] Com "Mostrar senha" ligado, o campo deixa de ser `secureTextEntry`, e o plano só desliga `autoCorrect`/`autoCapitalize` no e-mail. O teclado (Gboard, preditivo do iOS) pode aprender a senha e sugeri-la em outros apps. No web, sem `spellCheck={false}`, a senha visível pode ir para o corretor do navegador.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | decisão 5 (`secureToggle`); tabela de campos da decisão 8                                                                               | No `TextField` com `secureToggle`, fixar `autoCorrect={false}`, `autoCapitalize="none"` e `spellCheck={false}`, com a senha visível ou não, e manter `textContentType`/`autoComplete`. Teste: com a senha visível, as três props seguem desligadas.                                                                                                                                                                                                                      | aceito → decisão 5 (`TextField` com `secureToggle`); teste com a senha oculta e visível                                                                                                  |
| 8   | média | [workaround] O plano promete que "o app oferece salvar a senha depois do primeiro login" e põe isso no teste manual em Expo Go. No iOS, o aviso de salvar no Keychain e o preenchimento ligado ao site dependem de Associated Domains (`webcredentials:`) e de um `apple-app-site-association` no domínio. O Expo Go não tem a entitlement do app. No Android, ligar app e site no Google exige `assetlinks.json`. Sem isso, o teste manual vai falhar ou passar por acaso (sem salvar, só com o ícone de chave).                                                                                                                                                                                                                                                                                | Objetivo ("Entrar com o gerenciador de senhas"); "Como saberemos"; Testes manuais ("iOS (Expo Go…) oferece o Keychain")                 | Neste plano, prometer só o **preenchimento** (sugestão do QuickType/Autofill com as dicas certas). Pôr `ios.associatedDomains`, `android.intentFilters`/asset links e os arquivos `.well-known` no 0022 (domínio e lojas) e registrar isso no `docs/MVP.md`. Antes, confirmar na documentação da Apple e do Android Credential Manager. Ajustar o teste manual para development build.                                                                                   | aceito → Objetivo, Fora de escopo e Em aberto (só o preenchimento agora; Associated Domains/asset links no 0022, depois de confirmar na documentação); teste manual em development build |
| 9   | média | [workaround] No web, o react-native-web não desenha `<form>`. O Chrome detecta o login bem-sucedido quando o campo de senha some (o guarda desmonta a tela, então funciona). O Safari e o Firefox costumam depender do envio de um formulário para oferecer salvar. O teste manual "Chrome/Safari oferecem salvar" pode falhar só no Safari.                                                                                                                                                                                                                                                                                                                                                                                                                                                     | decisão 5 (`FormScreen` = `ScrollView`); Testes manuais                                                                                 | Criar `form-screen.web.tsx` com `<form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>` em volta do conteúdo e o botão como `type="submit"` no web, com as mesmas props do nativo (regra de arquivo por plataforma da skill expo-project-structure). Se preferir não fazer, registrar "Safari sem aviso de salvar" como limitação conhecida.                                                                                                                      | aceito → decisão 5 (`form-screen.web.tsx` com `<form>` e `requestSubmit()`); teste manual nos três navegadores                                                                           |
| 10  | média | [testability] O `renderRouter` liga `jest.useFakeTimers()` sozinho (`node_modules/expo-router/build/testing-library/index.js:67`). Todos os testes de tela rodam com relógio falso, inclusive o login com sucesso e o `fetch` segurado. Sem `await act(async …)` e `jest.advanceTimersByTimeAsync`, as promessas do `signIn` e do `setTimeout` do `useSubmit` se misturam, e os testes ficam instáveis ou passam sem esperar.                                                                                                                                                                                                                                                                                                                                                                    | `renderRouter` (index.js:64-67); Plano de testes (testes de componente)                                                                 | Fazer o `render-with-auth` expor helpers `flush()`/`advance(ms)` sobre `advanceTimersByTimeAsync` e voltar aos timers reais no `afterEach`. Escrever o caso 719 s → 720 s com esses helpers.                                                                                                                                                                                                                                                                             | aceito → `render-with-auth` (`flush`/`advance`, timers reais no `afterEach`) e Plano de testes                                                                                           |
| 11  | média | [testability] O `subscribe` do web usaria o `window` global, mas o teste roda no preset iOS e hoje o web só é testado pela fábrica `createWebSessionStorage(getStorage)`, que é injetável. Disparar eventos `storage` num `window` global no jest-expo é frágil.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `session-storage.web.ts` (`createWebSessionStorage(getStorage)`); `session-storage.test.ts:5`                                           | Mudar para `createWebSessionStorage(getStorage, events: Pick<Window, "addEventListener" \| "removeEventListener">)`, em que o padrão é o `window`, e no teste passar um `EventTarget` falso.                                                                                                                                                                                                                                                                             | aceito → decisão 10 (`createWebSessionStorage(getStorage, events)`; contrato do 0011)                                                                                                    |
| 12  | média | [testability] Faltam casos negativos na sincronização entre abas: (a) adotar outra conta com o início montado remonta a tela (achado 1); (b) evento durante um `signIn` local (achado 6); (c) evento com valor fora do formato (outra versão do app ou uma extensão): o `readValid` apaga a chave, e com isso **todas** as abas saem. O comportamento é aceitável, mas tem de estar escrito e testado; (d) a assinatura feita no `hydrate` nunca é desfeita, e cada `createTestStore` deixa um ouvinte vivo entre os testes.                                                                                                                                                                                                                                                                     | decisão 10; `session-storage.web.ts` (`readValid` remove o inválido); Plano de testes ("Abas")                                          | Acrescentar os casos (a) a (c). Para o (d), dar ao `SessionStore` um `dispose()` que só os testes chamam, ou fazer o `createTestStore` registrar a limpeza no `afterEach`.                                                                                                                                                                                                                                                                                               | aceito → (a) teste em `app-root.test.tsx` neste PR; (b), (c) e (d) `dispose()` na decisão 10 (contrato do 0011)                                                                          |
| 13  | baixa | [security-privacy] Enumeração de contas: o login usa um único `invalid_credentials` ("E-mail ou senha incorretos."), e a validação local não revela nada sobre a conta. Sem ação no 0010. O `409 email_taken` do contrato do 0011 revela que o e-mail existe. Isso já está aceito pela API e limitado pela regra 11, mas o 0011 deve citar essa decisão em vez de reabri-la.                                                                                                                                                                                                                                                                                                                                                                                                                     | decisão 1; decisão 12 (`email_taken`)                                                                                                   | Nenhuma no 0010. No 0011, uma linha que aponte a decisão da API sobre `email_taken`.                                                                                                                                                                                                                                                                                                                                                                                     | aceito → decisão 12 (o 0011 cita a decisão da API)                                                                                                                                       |
| 14  | baixa | [testability] O teste "nenhum texto contém o e-mail" passa sempre, porque os textos são constantes e o `messageForError` não recebe o e-mail. Ele não prova nada além do que o tipo já garante.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Plano de testes, linha 2.6                                                                                                              | Trocar por um teste que garanta o que pode quebrar: o e-mail não vai para a URL (`router` sem params depois de um erro) e não há `console.*` durante o fluxo de login (espiar o `console` no teste da tela).                                                                                                                                                                                                                                                             | aceito → Plano de testes (sem `console.*` e sem parâmetros de rota; o teste que sempre passava saiu)                                                                                     |

## Decisões do usuário

- 2026-12-04 (herdada do 0009): todos os portões (A a D) pré-aprovados pelo usuário para as telas de
  conta; PRs de até ~1.300 linhas, divididos em partes com número novo e renumeração do `docs/MVP.md`
  quando passarem disso. Os itens de "Em aberto" são os padrões escolhidos.
- 2026-12-05: pedido do 0010 com o escopo da linha 0010 do MVP; teto de ~1.300 linhas com o cadastro
  como corte se passar. Planejado em ~2.050: cadastro vira o **0011** e o `docs/MVP.md` foi
  renumerado (+1 a partir do 0011) junto com este plano.
- 2026-12-05 (consolidação da revisão; portão B pré-aprovado): aceitos o achado alto (1) e todos os
  médios (2 a 12) e baixos (13, 14), conforme a coluna "Decisão" da revisão. Mudanças no corpo:
  `AccountStack` com `key={user.id}` e teste de nova montagem (decisão 7); `useSubmit` em `src/hooks`
  (decisão 6); `fieldErrorsFrom` genérico com mapa por formulário (decisão 2); `src/navigation/app-root.tsx`
  usado pelo `_layout` e pelo `render-with-auth` (decisão 7); `noticeMessage(notice, platform)`
  (decisão 8); travas de autocorreção na senha e `form-screen.web.tsx` com `<form>` e `requestSubmit()`
  (decisão 5); helpers de relógio falso (Plano de testes); só o preenchimento é prometido, e o aviso
  "salvar" ligado ao domínio vai para o 0022, depois de confirmar na documentação; teste "sem e-mail"
  trocado por console/URL.
- 2026-12-05: com os achados, o 0010 ia a ~1.650 linhas, acima de ~1.500. **A sincronização entre abas
  foi para o 0011**, com os achados 6, 11 e 12 incorporados ao contrato (decisão 10). 0010 ≈ 1.425;
  0011 ≈ 930.
- 2026-12-05: padrões do "Em aberto" confirmados: cartões de papel sem pré-escolha; "Esqueci a senha"
  no 0012; `429` sem `Retry-After` = 60 s; sem confirmação ao sair até o 0016; adoção da sessão de outra
  aba sem perguntar (segura com a nova montagem por conta); depois de entrar, sempre `/`.
- 2026-12-05: Status → `aprovado`.
- 2026-12-05, **Portão C (aprovação antecipada)**, pela pré-aprovação dos portões A a D (herdada do
  0009), sobre os itens "agora" da auditoria:
  1. `form-screen.web.tsx`: sem `HTMLFormElement.requestSubmit` (Safari < 16), chamar `onSubmit()`
     direto (edge 12), com teste.
  2. `app-root.test.tsx`: corrigir o comentário falso e afirmar o comportamento real da troca de
     conta (campo presente e vazio, caminho mantido); registrar na STACK.md e no contrato do 0011
     (decisão 12 e linha 0011 do `docs/MVP.md`) que zerar a navegação na troca de conta é
     obrigatório lá (edge 1).
  3. Como o VoiceOver não pôde ser conferido aqui: `AccessibilityInfo.announceForAccessibility` no
     `FormAlert` no iOS, com teste (edge 14); e `keyboardType="visible-password"` no Android com a
     senha visível (edge 13).
  4. Tamanho: a sessão principal aceita ~1.900 linhas em 4 commits e mantém o `form-screen.web.tsx`
     (sem o corte previsto em "Divisão").

## Implementação

2026-12-05. Nada commitado; os quatro commits ficam separáveis pela lista abaixo (versões
intermediárias dos arquivos que mudam em mais de um commit guardadas fora do repositório, no
scratchpad da sessão, em `0010-commit1/` a `0010-commit3/`).

**Commit 1** (`feat(mobile): add pt-BR error messages, field errors and retry-after formatting`):
`apps/mobile/src/api/error-messages.ts` e `.test.ts`, `src/api/field-errors.ts` e `.test.ts`,
`src/features/auth/login-field-messages.ts`, `src/api/retry-after.ts` e `.test.ts`,
`src/features/auth/local-data-coverage.test.ts`. Verificado sozinho: `pnpm check` passou (141
testes no app).

**Commit 2** (`feat(mobile): protect routes and add the login screen`): `src/theme.ts`;
`src/components/{form-screen,form-screen.web,text-field,submit-button,form-alert}.tsx` e os testes
`src/components/{form-screen.web,text-field,form-alert}.test.tsx` (Portão C);
`src/hooks/use-submit.ts`; `src/navigation/{app-root,root-navigator,account-stack}.tsx` e
`app-root.test.tsx`; `src/app/_layout.tsx`, `src/app/(auth)/{_layout,login}.tsx`,
`src/app/(app)/{_layout,index}.tsx`, `src/app/index.tsx` apagado; `src/features/auth/login-screen.tsx`
e `.test.tsx` (sem o `logout_incomplete`); `src/features/auth/session-store.ts` (só o comentário dos
caches por conta); `src/test/render-with-auth.tsx`. Verificado no estado do commit: `pnpm check`
passou (161 testes). Depois do Portão C, este commit também leva o fallback sem
`requestSubmit`, o anúncio do `FormAlert` no iOS, o `visible-password` no Android e a correção do
teste de troca de conta em `app-root.test.tsx`.

**Commit 3** (`feat(mobile): add the role home and logout`): `src/features/home/home-screen.tsx` e
`.test.tsx`, `src/features/auth/logout-button.tsx`, `src/features/auth/session-store.ts`
(`SignedOutNotice`, `logout_incomplete`) e `.test.ts`, `src/features/auth/login-screen.tsx` e
`.test.tsx` (`noticeMessage` com `logout_incomplete` e o teste das duas variantes). Verificado:
`pnpm check` passou (168 testes).

**Commit 4** (`docs: renumber plans after splitting signup`): `docs/STACK.md` ("App" reescrita,
"Estrutura", números +1 a partir do 0011), `docs/MVP.md` (renumeração já feita com o plano; linhas
0011 com as abas e 0022 com Associated Domains/asset links `[A CONFIRMAR na doc]`); comentários com
número de plano em `apps/api/src/{auth/account-deletion.inventory,auth/account-deletion.service,auth/auth.constants,auth/email-verification.service,config/env,config/env.spec,db/schema,db/schema.int-spec,test/auth-fixtures}.ts`,
`apps/mobile/src/api/auth-api.ts`, `apps/mobile/src/features/auth/{local-data,session-storage,session-store}.ts`
e `packages/shared/src/{auth,errors}.ts` (só números antigos; os comentários novos deste plano já
usam a numeração nova). Nenhuma mudança de schema nem migration.

**Comandos e resultado:**

- `pnpm format`: sem pendências. `pnpm check`: passa (lint, typecheck dos 3 pacotes; testes: app
  168, API 16 arquivos, shared 5 arquivos). Nenhum `console.*` na saída dos testes do app.
- `npx expo export --platform web` (com `EXPO_PUBLIC_API_URL=https://…`, saída no scratchpad e
  apagada depois): o bundle web gera, com `login`, `index` e os três `_layout`; o `<form>`
  (`noValidate`, `requestSubmit`) está no chunk do login.
- Passo manual, parte automatizável: API (`node apps/api/dist/main.js` de um diretório sem `.env`,
  variáveis na linha de comando) e `pnpm web` (`EXPO_PUBLIC_API_URL=http://localhost:3000`). O Metro
  serviu `/login` (200) e o bundle (200, ~5 MB, com o texto do login, o `requestSubmit` e a URL da
  API). Pela API, com a origem `http://localhost:8081`: preflight CORS 204; usuário sintético
  `dev-login-0010@example.com` (embarcador, senha `senha-dev-0010`) criado por `POST /auth/signup`;
  senha errada → `401 invalid_credentials`; certa → 200; `POST /auth/logout` → 204. Os dois
  servidores foram parados e as portas 3000 e 8081 ficaram livres. O Postgres já estava de pé e
  continua.
- **Falta clicar** (sem automação de navegador): com `pnpm dev:api` e `pnpm web`, entrar com o
  usuário sintético e ver "Em breve: criar uma carga." e "Você entrou como …"; errar a senha e ver
  "E-mail ou senha incorretos." com os campos preenchidos; "Sair" volta ao login; 11 senhas erradas
  → "em 15 minutos" e botão desligado; o navegador oferecer salvar a senha (Chrome, Safari,
  Firefox; um `POST` por envio, com o botão e com Enter); demais itens de "Testes manuais" do Plano
  de testes (QuickType, VoiceOver, teclado no iPhone pequeno).

**Desvios do plano:**

1. `(auth)/_layout.tsx` usa `unstable_settings = { anchor: "login" }` em vez de `initialRouteName`:
   na SDK 58 o `initialRouteName` está obsoleto (`settings.anchor ?? settings.initialRouteName`,
   mesma semântica) e escreve um `console.warn`, que quebraria o teste "sem `console.*`".
2. `RootNavigator`: `Stack.Protected` com `redirectTo` explícito (`"/login"` no `(app)`, `"/"` no
   `(auth)`). Sem ele, o guarda manda para o primeiro filho liberado, o grupo `(auth)`, que não tem
   rota própria, e `/` sem sessão caía em "Unmatched Route" (visto no teste). Comportamento igual ao
   do plano.
3. `render-with-auth` ganhou `fromOutside(action)`: chamadas do store de fora da tela
   (`signIn` de outra conta, `endSession`) rodam dentro de `act` (sem isso o React avisa no
   console). O `renderWithAuth` hidrata o store antes de desenhar.
4. O `useSubmit` envolve também o `signIn` na ação do login (o botão fica ocupado até gravar a
   sessão; um toque durante a gravação não manda outro `POST`).
5. O botão "Mostrar senha" fica na linha do rótulo, antes do campo, para a ordem do Tab no web ser a
   do teste manual (e-mail → mostrar senha → senha → Entrar).
6. `FormSubmitContext` duplicado em `form-screen.tsx` e `form-screen.web.tsx` (no web, `./form-screen`
   resolve para o próprio `.web.tsx`, então um não pode importar o outro); a API é a mesma.
7. `Stack.Title` recebe o texto por constante (`{TITLE}`): o lint `noReactNativeRawText` do Biome
   recusa texto cru fora de `<Text>`.
8. `jest.setup.ts` não mudou: o preset do jest-expo já mocka o `expo-splash-screen`.

**Tamanho:** ≈1.900 linhas (≈1.780 antes do Portão C, mais ~110 de docs e ~95 de código e testes do
Portão C). Aceito pela sessão principal no Portão C: 4 commits, com o `form-screen.web.tsx` mantido
(sem o corte previsto em "Divisão").

**Portão C** (itens em "Decisões do usuário"): 1, 2 e 3 no commit 2 (código e testes); a STACK.md
("Rotas" e "Formulários") e a linha 0011 do `docs/MVP.md` no commit 4; o contrato do 0011 no plano
(decisão 12). `pnpm format` e `pnpm check` passam depois (app 173 testes, sem `console.*`).

## Auditoria

2026-12-05, sobre a árvore de trabalho da `feat/login-signup-screens` (nada commitado). `pnpm check`
passa (lint, typecheck dos 3 pacotes; app 168 testes, rodados também sem cache do turbo). As provas
abaixo marcadas "(sonda)" vieram de testes temporários em `apps/mobile/src/zz-audit/`, apagados
depois; nenhum arquivo de código foi alterado.

### Completude

- **Planejado e feito:** decisões 1 a 9 e 11, todos os arquivos da tabela "Arquivos" (exceto o
  `jest.setup.ts`, desvio 8: o preset já mocka o `expo-splash-screen`), `render-with-auth` com
  `flush`/`advance` e timers reais no `afterEach`, todos os casos automáticos do "Plano de testes"
  (laço sobre `API_ERROR_CODES`, 719 s → 720 s, `503` com mensagem que fica, `invalid_body` com
  `fields`, sessão que não grava, travas da senha oculta e visível, `console.*`/rota sem e-mail,
  `noticeMessage` nas duas plataformas, quatro combinações papel × plataforma, "Sair" com e sem
  falha, regex com exemplos), `docs/STACK.md` ("App" reescrita, renumeração) e `docs/MVP.md`.
- **Desvios conferidos:** (1) `anchor` no lugar de `initialRouteName` confere com a skill expo-router
  (`route-structure.md`: "`initialRouteName` was renamed to `anchor`"). (2) `redirectTo` explícito:
  confirmado no `expo-router@58.0.32` (`views/Protected.d.ts`: "Defaults to the containing
  navigator's anchor"; `layouts/GuardContext.js`, `getNavigatorFallback`); a raiz não tem `anchor`,
  então sem `redirectTo` o destino seria o primeiro filho liberado, o grupo sem rota. Prop pública,
  não é gambiarra. (3) a (8) estão justificados e coerentes com o código.
- **Feito sem estar no plano:** `fromOutside` no `render-with-auth`; `continuousCorners` no tema;
  `PasswordField` local no login; `submitBehavior="submit"` no e-mail; caso "não lê chaves herdadas"
  (`Object.hasOwn`) no `field-errors.test.ts`. Todos pequenos e coerentes.
- **Não feito / pendente:** os quatro commits (esperado: o usuário commita); toda a seção "Testes
  manuais" (salvar senha nos três navegadores, um `POST` com Enter e com botão, QuickType, VoiceOver,
  teclado no iPhone pequeno, 11 senhas erradas contra a API real); a decisão do usuário sobre o
  tamanho (~1.890 linhas contra ~1.425 estimadas e gatilho de ~1.500). Nenhum teste unitário próprio
  do `useSubmit` (o plano não pedia; ele é coberto pela tela de login, mas alguns ramos não, ver
  Edge cases).
- **Docs:** a STACK.md diz "trocar de conta monta a área logada de novo", o que vale para o estado dos
  componentes mas não para o estado de navegação (ver o primeiro edge case).

### Edge cases

| #   | Caso                                                              | Resultado                          | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ----------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Troca A → B com uma rota com parâmetro aberta (`/loads/123` de A) | **quebra em parte**                | (sonda) depois de `store.signIn(SHIPPER_SESSION)`, `getPathnameWithParams()` = `/loads/123`, a tela de A continua aberta (com o estado local zerado: rascunho `""`). O `key` remonta os componentes, mas o `Stack` novo reidrata o estado de navegação guardado na rota `(app)` do pai (rotas, parâmetros, pilha do "voltar"). O comentário do teste ("The new mount starts at the group's first route") é falso, e o teste só passa porque confere a ausência do texto. Hoje não há caminho de UI para A → B (o login só aparece sem sessão); vira real com a adoção de outra aba no 0011 e com rotas profundas no 0014 (B abre a carga de A; a API nega, mas a URL e a pilha de A ficam). |
| 2   | Deep link sem sessão para rota dentro de `(app)` (`/cargo`)       | trata                              | (sonda) vai para `/login` e a rota não desenha.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 3   | Deep link entrado para `/login`; `/` sem sessão                   | trata                              | `app-root.test.tsx` (dois casos).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 4   | "Voltar" do navegador depois de entrar                            | não verificado                     | Só no teste manual. Pelo guarda, `/login` entrado redireciona a `/`, então no pior caso há um salto, não o formulário.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 5   | Dois `submit` no mesmo tick                                       | trata                              | (sonda, `renderHook`) o segundo devolve `null` e a ação roda uma vez. O teste da tela não prova isso: o segundo `fireEvent.press` já encontra o botão desligado; só o `submitEditing` passa pela trava do `ref`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 6   | `429` sem `Retry-After`                                           | trata                              | (sonda) desligado em 59.999 ms, religado em 60.000 ms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 7   | `429` com `Retry-After: 0` (data HTTP no passado, proxy)          | falha de forma segura              | (sonda) o erro e o `coolingDown` somem no `setTimeout(0)`: "Muitas tentativas" nem chega a ser lido, e o `formatRetryAfter(0)` diria "em 1 minuto". Nada repete sozinho. A API nunca manda 0 (`greatest(1, ceil(...))` em `throttle.service.ts:86`).                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 8   | `Retry-After` gigante                                             | trata                              | teto de 86.400 s; `setTimeout` de 86,4 M ms, abaixo de 2^31.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 9   | App em segundo plano ou fechado durante a espera                  | falha de forma segura              | No iOS os timers param em segundo plano: o botão fica desligado mais tempo. App fechado perde a espera, e a API (dona do limite) responde `429` de novo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 10  | Desmontar durante a espera ou o pedido                            | trata                              | `useEffect` limpa o timer e `mounted` barra `setState`; o login com sucesso desmonta sem aviso do React (teste de `console.*`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 11  | Web: Enter na senha + clique no botão; Enter no e-mail            | trata                              | `react-native-web@0.21` (`TextInput/index.js:279-285`) faz `preventDefault()` no Enter quando há `onSubmitEditing`, então o navegador não faz envio implícito; cada Enter gera um `requestSubmit()` e um `submit`. Mesmo num formulário futuro de um campo só (0012), o segundo envio cairia na trava do `useSubmit`. Só o teste manual confirma no DOM.                                                                                                                                                                                                                                                                                                                                    |
| 12  | Web sem `HTMLFormElement.requestSubmit` (Safari < 16)             | **quebra**                         | `formRef.current?.requestSubmit()` lança `TypeError`; o "Entrar" e o Enter não fazem nada. Público pequeno no fim de 2026, mas é um login morto sem mensagem.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 13  | Senha visível                                                     | trata (iOS/web); parcial (Android) | `autoCorrect`/`autoCapitalize`/`spellCheck` fixos e não sobrescrevíveis (tipo `Omit`), testados oculta e visível. No Android, alguns teclados ignoram `NO_SUGGESTIONS`; `keyboardType="visible-password"` com a senha visível é o reforço usual. No iOS, religar `secureTextEntry` apaga o campo no próximo toque (comportamento do sistema).                                                                                                                                                                                                                                                                                                                                               |
| 14  | Leitor de tela: anúncio do erro geral                             | provável falha no iOS              | `accessibilityRole="alert"` vira live region no web e `accessibilityLiveRegion` cobre o Android, mas no iOS o papel `alert` não anuncia sozinho (o VoiceOver não tem live region; precisa de `AccessibilityInfo.announceForAccessibility`). Confirmar no teste manual do VoiceOver.                                                                                                                                                                                                                                                                                                                                                                                                         |
| 15  | Leitor de tela: erro por campo                                    | trata no nativo; **não no web**    | Nativo: o erro vai no `accessibilityHint` e o foco vai ao primeiro campo com erro (lido ao focar). Web: o `react-native-web@0.21` não mapeia `accessibilityHint` (nenhuma ocorrência no pacote), e não há `aria-invalid`/`aria-describedby`; o erro do campo é só visual. (sonda) nenhum `alert` com só erros de campo.                                                                                                                                                                                                                                                                                                                                                                     |
| 16  | Aviso `session_expired` + erro do envio seguinte                  | falha de forma segura              | O `notice` só some no `signIn`; depois de um `401` ficam dois `alert` na tela ("Sua sessão terminou…" e "E-mail ou senha incorretos."). Também o `STORE_FAILED` continua na tela durante o próximo "Entrando…" (`storeFailed` só muda no fim).                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 17  | `signIn` que não grava depois de um `200`                         | falha de forma segura              | Não entra, mensagem certa (teste). A sessão criada na API fica órfã até vencer (nenhum `POST /auth/logout` com o token novo); herdado do 0009, sem vazamento no aparelho.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 18  | Dois toques em "Sair"                                             | trata                              | (sonda) um `POST /auth/logout`; o botão fica `busy`/desligado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 19  | Transição para `signedOut` com o `AccountStack` montado           | falha de forma segura              | No render da saída o `AccountStack` pode receber a chave `"signed-out"` antes do guarda tirar o grupo; o `HomeScreen` devolve `null` fora de `signedIn`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 20  | `refreshUser` com o mesmo `user.id` (papel ou e-mail novos)       | trata                              | A chave não muda, o estado fica (teste "same account keeps the state").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 21  | Código novo em `ApiErrorCode`, `SignedOutNotice` ou `UserRole`    | trata                              | `switch` com `never` em `messageForError`/`defaultMessage`, `noticeMessage` e `RoleContent`; o laço sobre `API_ERROR_CODES` pega texto vazio.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 22  | Privacidade: e-mail na URL ou no log                              | trata                              | Teste de `console.*` e do estado do router; o e-mail só aparece em "Você entrou como" (`selectable`, intencional).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Agora ou depois                                                                                                                                                                                                                                                         |
| ------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 8    | (a) Troca de conta zerar também a navegação (edge 1): no `AccountStack`, ao mudar o `user.id`, resetar a pilha para `/` (ou guardar a chave fora do estado do pai), com teste que confere `toHavePathname("/")`. (b) Fallback quando não houver `requestSubmit` (edge 12): `typeof form.requestSubmit === "function" ? form.requestSubmit() : onSubmit()`. (c) Anúncio do erro geral no iOS (edge 14). (d) Esconder o `notice` e o `STORE_FAILED` ao começar um envio novo (edge 16). | (a) **depois, obrigatório no 0011**: no 0010 não há caminho de UI para A → B; a adoção de outra aba do 0011 é o primeiro. (b) **agora**: uma linha, e sem ela o login morre sem aviso. (c) **agora**, junto do teste manual do VoiceOver, se ele confirmar. (d) depois. |
| Modelagem/design                | 9    | `FormSubmitContext`/`useFormSubmit` duplicados em `form-screen.tsx` e `.web.tsx` (desvio 6): mover contexto e tipos para `form-submit-context.ts`, que os dois importam. Chave reserva `"signed-out"` no `AccountStack` poderia ser evitada recebendo o `user` do guarda.                                                                                                                                                                                                             | depois: o 0011 é o segundo formulário e é o momento natural.                                                                                                                                                                                                            |
| Legibilidade                    | 9    | Corrigir o comentário falso em `app-root.test.tsx` ("The new mount starts at the group's first route").                                                                                                                                                                                                                                                                                                                                                                               | **agora**: comentário errado num teste de segurança engana o 0011.                                                                                                                                                                                                      |
| Testes                          | 8    | (a) O teste de troca de conta afirmar o que acontece (campo presente e vazio, e o caminho), não só a ausência do texto. (b) Testes unitários do `useSubmit`: dois `submit` no mesmo tick, `429` sem header (60 s), `Retry-After: 0`, desmontar na espera. (c) O teste de "dois toques" não prova a trava do `ref` (o segundo toque encontra o botão desligado). (d) Nenhum teste do `form-screen.web.tsx` (limitação do preset, só manual).                                           | (a) **agora**, junto da correção do comentário. (b) e (c) depois (as sondas desta auditoria mostram que o código está certo; o 0012 reusa o hook e pode trazê-los). (d) depois (Playwright não está na stack).                                                          |
| Escalabilidade                  | 9    | O contrato "cache por conta é zerado quando o `user.id` muda" existe só em comentário; um `onAccountChange` no `session-store` o tornaria verificável.                                                                                                                                                                                                                                                                                                                                | depois: o 0014 traz o primeiro cache.                                                                                                                                                                                                                                   |
| Segurança/privacidade           | 8    | (a) Estado de navegação de A sobrevivendo para B (edge 1). (b) No Android, `keyboardType="visible-password"` com a senha visível. (c) Erros de campo acessíveis no web (`aria-invalid`/`aria-describedby`), edge 15, que também é acessibilidade. (d) Sessão órfã na API depois de `signIn` que não grava (edge 17).                                                                                                                                                                  | (a) depois, obrigatório no 0011. (b), (c) depois. (d) depois (expira sozinha; herdado do 0009).                                                                                                                                                                         |
| Manutenibilidade                | 9    | Mesmo item da duplicação do contexto; e o PR com ~1.890 linhas, acima do teto combinado.                                                                                                                                                                                                                                                                                                                                                                                              | o tamanho: **agora** (decisão do usuário antes do merge); o resto depois.                                                                                                                                                                                               |
| Documentação                    | 9    | STACK.md: dizer que a nova montagem por conta zera os componentes, não a navegação (até o item (a) de corretude). Preencher "Testes manuais" com o resultado.                                                                                                                                                                                                                                                                                                                         | **agora**: os dois são parte do merge.                                                                                                                                                                                                                                  |

**Itens "agora":**

1. `form-screen.web.tsx`: fallback sem `requestSubmit` (edge 12).
2. `app-root.test.tsx`: corrigir o comentário e afirmar o comportamento real da troca de conta (campo
   presente e vazio; caminho conhecido), e registrar na STACK.md e no contrato do 0011 que o reset da
   navegação na troca de conta é obrigatório lá (edge 1).
3. Rodar os testes manuais pendentes (salvar senha nos três navegadores com um `POST` por envio,
   VoiceOver, QuickType, teclado, 11 senhas erradas) e, se o VoiceOver não anunciar o `FormAlert`,
   acrescentar `AccessibilityInfo.announceForAccessibility` no iOS (edge 14).
4. Decisão do usuário sobre o tamanho (~1.890 linhas).

## Testes manuais

2026-12-05, nesta máquina, sem automação de navegador nem aparelho.

**Feito:**

- API (`node apps/api/dist/main.js`, sem `.env`) e `pnpm web` ao mesmo tempo, depois parados (portas
  3000 e 8081 livres). Metro serviu `/login` e o bundle (com o `<form>`, o `requestSubmit` e a URL da
  API). `npx expo export --platform web` gera o bundle (saída apagada).
- Pela API com a origem do Metro: preflight CORS 204; usuário sintético `dev-login-0010@example.com`
  (embarcador, senha `senha-dev-0010`) criado; senha errada → `401 invalid_credentials`; certa →
  200; logout → 204.
- Automatizado no lugar do manual onde deu: fallback sem `requestSubmit` (teste do
  `form-screen.web.tsx`), anúncio do erro no iOS (`announceForAccessibility`, teste do `FormAlert`),
  `visible-password` no Android (teste do `TextField`).

**Falta (usuário), com `pnpm dev:api` e `pnpm web`:**

- Entrar com o usuário sintético: "Em breve: criar uma carga." e "Você entrou como …"; "Voltar" do
  navegador não devolve o formulário.
- Senha errada: "E-mail ou senha incorretos." com os campos preenchidos; 11 senhas erradas → "em 15
  minutos" e "Entrar" desligado.
- "Sair" volta ao login.
- Chrome, Safari e Firefox: um `POST` por envio (botão e Enter na senha, aba Rede); o navegador
  oferece salvar a senha e preenche no segundo acesso; ordem do Tab e-mail → mostrar senha → senha →
  Entrar.
- Development build: QuickType com a chave no iPhone; Google preenche no Android; VoiceOver lê
  "E-mail, campo de texto", "Entrar, ocupado" e anuncia o erro geral; no iPhone pequeno, "Entrar"
  visível com o teclado e "ir" envia.
