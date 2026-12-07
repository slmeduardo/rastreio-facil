# 0011 — Contas (app): cadastro e navegação zerada na troca de conta

- **Status:** commitado
- **Branch:** feat/signup-screen (empilhada sobre `feat/login-signup-screens`; o PR aponta para ela
  até o 0010 entrar na `main`)
- **Regras:** 1 (embarcador no site, motorista no app), 3 (cadastro só com e-mail e senha; um papel
  por conta, sem troca), 13 (aceite dos termos antes do cadastro; termos acessíveis a qualquer
  tempo), 11 (limite de tentativas do cadastro: `Retry-After` na tela, nada repete sozinho), 2.6 e 13
  (nenhum dado pessoal em URL ou log).
  Contratos herdados do 0010: decisão 12 (cadastro), decisão 2 (erros por campo com mapa por
  formulário), decisão 7 e auditoria, edge 1 (zerar a navegação na troca de conta, **obrigatório**
  aqui), e os itens "depois" da auditoria do 0010 que este plano absorve (ver "Solução", 1 e 2).

## Objetivo

Quem chega pela primeira vez consegue criar a conta sozinho, no celular ou no site. O que o motorista
e o embarcador ganham:

- **"Criar conta" a um toque do login.** O cadastro pede só o que a regra 3 pede: tipo de conta,
  e-mail, senha e o aceite dos termos. "Já tenho conta" volta ao login sem empilhar telas.
- **Escolha do tipo de conta sem armadilha.** Dois cartões grandes, nenhum marcado: "Sou embarcador —
  mando cargas e acompanho pelo site" e "Sou motorista — transporto e uso o app no celular". Embaixo:
  "O tipo de conta não muda depois. Quem for embarcador e motorista usa dois e-mails." (regra 3).
  Quem passa direto vê "Escolha o tipo de conta.", e nada é enviado.
- **Termos visíveis antes de aceitar** (regra 13): caixa "Li e aceito os termos de uso e a política
  de privacidade", a versão ("Versão: provisória (draft)") e o link "Ler os termos". Ir aos termos e
  voltar não apaga o que foi digitado. Os termos abrem também para quem já entrou (mesma URL
  `/terms`). Até o 0023 publicar o texto, a tela de termos diz que eles serão publicados antes do
  lançamento.
- **Senha nova sugerida pelo gerenciador de senhas:** com as dicas de "senha nova", o iOS oferece a
  senha forte (respeitando 8 a 128 caracteres), o Chrome sugere uma senha e, no site, o navegador
  oferece salvar a senha depois do cadastro (formulário de verdade, `<form>`). A dica "De 8 a 128
  caracteres." fica embaixo do campo, antes de errar.
- **Erros que dizem o que fazer:** "Este e-mail já tem uma conta." com o link "Ir para o login"; termos
  desatualizados com o texto do 0009; "Muitas tentativas. Tente de novo em 12 minutos." com o botão
  desligado até lá. O que foi digitado e escolhido continua em qualquer erro. Quem usa leitor de tela
  ouve o erro do tipo de conta ou dos termos, no app e no site.
- **Entrou, caiu no lugar certo:** depois de criar a conta, a pessoa já está entrada e vê a tela
  inicial do papel dela (0010, decisão 9), sem passar pelo login.
- **Trocar de conta começa do início:** quando a conta muda sem passar pelo login (hoje um `signIn`
  sobre outra sessão; no 0012, a adoção de outra aba), a área logada volta para `/`, sem a rota, os
  parâmetros nem o "voltar" da conta anterior na pilha do app. Nenhuma tela de A é desenhada para B,
  nem por um frame.

Como saberemos: `pnpm check` passa com os testes do "Plano de testes" (cadastro pelas rotas de verdade
com `renderWithAuth`; troca de conta com `toHavePathname("/")`). À mão: com `pnpm dev:api` e `pnpm
web`, criar uma conta de cada papel, ver o navegador oferecer salvar a senha; no iPhone (sem build
nova: este plano não traz dependência nativa), ver a caixa de aceite e a sugestão de senha forte.

## Fora de escopo

- **Sincronização da sessão entre abas no web:** **0012**, plano próprio (ver "Divisão"). O contrato
  continua o da decisão 10 do 0010, com os achados 6, 11 e 12; este plano entrega o pré-requisito
  (navegação zerada na troca de conta). O 0012 herda daqui um teste manual obrigatório: histórico do
  navegador ("voltar" **e** "avançar") depois da adoção de outra conta (achado 5).
- **"Esqueci a senha"** no login e no `email_taken`: **0013** (links do e-mail), com a rota
  `/forgot-password` (com `typedRoutes`, o link só entra junto com a rota).
- **Texto dos termos e da política** e a troca de `CURRENT_TERMS_VERSION`: **0023**. A tela `/terms`
  deste plano é provisória. Também no 0023: avaliar gravar canal (app/web) e versão do app junto do
  aceite (achado 9); hoje a API grava `userId`, `termsVersion` e `acceptedAt`, o que basta ao MVP.
- **Levar o e-mail digitado para o login** no `email_taken`: não vai pela URL (2.6) e o login já está
  montado embaixo na pilha (âncora do `(auth)`), então o valor inicial dele não muda. No web, o
  gerenciador de senhas preenche. Fica como está.
- **Testes unitários do `useSubmit`** (auditoria do 0010, Testes b/c): **0013**, que reusa o hook em
  formulários de um campo só.
- **Erros de campo acessíveis no web** (`aria-invalid`/`aria-describedby`; auditoria do 0010, edge
  15): continua pendente, sem plano marcado; os campos de texto do cadastro seguem o padrão do login.
  Papel e termos ganham aqui foco e `role="alert"` no web (decisão 8, achado 6).
- **`onAccountChange` verificável no `session-store`** (auditoria do 0010, Escalabilidade): **0015**,
  com o primeiro cache por conta.
- **Associated Domains / asset links** ("salvar senha" ligado ao site no iOS/Android): **0023**.
- **`@expo/ui`:** não entra neste plano (decisão 5). Reavaliar quando houver mais de um controle
  nativo que justifique a dependência e a development build nova.

## Divisão

A linha 0011 do `docs/MVP.md` (definida no "Divisão" do 0010) foi estimada em ~930 linhas. Planejada
em detalhe, com o reset da navegação (obrigatório pela auditoria do 0010), a troca do `Picker` por
cartões, os itens "depois" da auditoria do 0010 e os achados aceitos da revisão (envio de login e
cadastro compartilhado, termos fora dos grupos, caixa própria no lugar do `@expo/ui`, foco no web),
soma **~1.220** sem a sincronização entre abas e ~1.670 com ela. O 0009 passou 65% da estimativa e o
0010 passou 33%; com a mesma margem, o pacote inteiro passaria muito do teto de ~1.300. Corte: as
abas viram plano próprio. A ordem importa: a adoção de outra aba é o primeiro caminho real de troca
de conta sem o login, e só é segura depois do reset da navegação, que fica aqui.

| Plano    | Entrega                                                                                                                                                                                                                                      | Estimativa |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0011** | **Este plano.** Cadastro (contrato da decisão 12 do 0010), tela de termos provisória fora dos grupos, link "Criar conta", reset da navegação na troca de conta, contexto de envio e envio com `signIn` compartilhados.                       | ~1.220     |
| 0012     | Sincronização entre abas no web: decisão 10 do 0010 (com os achados 6, 11 e 12); teste de adoção de outra conta com uma rota aberta → `toHavePathname("/")`; teste manual do histórico do navegador ("voltar" e "avançar") depois da adoção. | ~450       |

**Renumeração** (aplicada em `docs/MVP.md` junto com este plano): abas **0012**; links do e-mail
0012 → **0013**; minha conta 0013 → **0014**; Pix 0014 → **0015**; código 0015 → **0016**; rastreio
no app 0016 → **0017**; pontos e mapa 0017 → **0018**; canhoto 0018 → **0019**; fechamento 0019 →
**0020**; carteira 0020 → **0021**; rotinas 0021 → **0022**; termos e lojas 0022 → **0023**. O
`docs/MVP.md` já foi atualizado (tabela, histórico, "Decisões para o usuário" e "Pré-requisitos").
Este PR atualiza a STACK.md e os comentários com número de plano (lista em "Arquivos"). O 0010, já
commitado, não é editado: onde ele diz "0011" para as abas, vale o 0012; vale a tabela do MVP.

Este PR em **quatro commits**:

1. `refactor(mobile): share the form submit context, the password field and the auth submit`:
   decisão 1.
2. `feat(mobile): reset navigation when the account changes`: decisão 2.
3. `feat(mobile): add the signup and terms screens`: decisões 3 a 8.
4. `docs: renumber plans after splitting tab sync`: STACK.md e comentários.

Se a implementação passar de ~1.300 linhas, o próximo corte é o commit 1, que vira um PR à parte
**antes** deste (o cadastro depende do `useAuthSubmit`), empilhado da mesma forma.

## Solução

### 1. Contexto de envio, campo de senha e envio com `signIn` compartilhados — auditoria do 0010 (Modelagem; desvio 6); achados 3 e 8

O cadastro é o segundo formulário, o momento que a auditoria do 0010 marcou para tirar a duplicação.

- `src/components/form-submit-context.ts` (novo): `FormSubmit`, `FormScreenProps`,
  `FormSubmitContext` e `useFormSubmit()`. `form-screen.tsx` e `form-screen.web.tsx` importam daqui e
  só desenham (no web, `./form-screen` resolve para o próprio `.web.tsx`; um terceiro arquivo resolve
  isso). **Um caminho só:** `form-screen*.tsx` não reexportam `useFormSubmit`; `submit-button.tsx`,
  `login-screen.tsx` e `form-screen.web.test.tsx` passam a importar de `form-submit-context`.
- `src/components/password-field.tsx` (novo): o `PasswordField` que hoje é local no login —
  `TextField` com `secureToggle`, `returnKeyType="go"` e `onSubmitEditing` → `useFormSubmit()?.requestSubmit()`.
  O login passa a importar daqui; o cadastro e o 0013 (nova senha) reusam.
- `TextField` ganha `description?: string`: texto de ajuda embaixo do campo, na cor
  `secondaryLabel`, trocado pelo erro quando há erro. O `accessibilityHint` passa a ser `error ??
description`. Usado pela dica "De 8 a 128 caracteres.".
- `src/api/field-errors.ts` ganha `withoutField<F extends string>(errors: FieldErrors<F>, field: F):
FieldErrors<F>` (sai do login).
- `src/features/auth/use-auth-submit.ts` (novo), usado pelo login, pelo cadastro e pelo 0013 (nova
  senha, que também responde `AuthResponse`). Guarda num lugar só a invariante do desvio 4 do 0010
  (o botão fica ocupado até gravar a sessão):

  ```ts
  export const STORE_FAILED =
    "Não foi possível guardar a sessão neste aparelho. Tente de novo.";

  export type AuthSubmitOutcome =
    | { kind: "skipped" } // already sending or cooling down
    | { kind: "signedIn" } // the guard leaves the screen
    | { kind: "storeFailed" } // account/session valid on the API, not written here
    | { kind: "failed"; error: ClientError };

  export function useAuthSubmit(): {
    submitAndSignIn(
      request: () => Promise<ApiResult<AuthResponse>>,
    ): Promise<AuthSubmitOutcome>;
    busy: boolean;
    coolingDown: boolean;
    error: ClientError | null;
    clearError(): void;
    storeFailed: boolean;
  };
  ```

  Por dentro: `useSubmit<AuthResponse>()` + `useAuth().signIn`; `storeFailed` volta a `false` no
  início de cada `submitAndSignIn` (auditoria do 0010, edge 16: o "Não foi possível guardar a
  sessão…" não fica na tela durante o próximo "Entrando…") e vira `true` quando o `signIn` não grava.
  O `invalid_body` continua na tela (cada uma tem seu mapa de mensagens): `outcome.kind === "failed"`
  e `error.kind === "api"` com `code === "invalid_body"` → `fieldErrorsFromApi(fields, messages)`.

- **Login:** passa a usar `useAuthSubmit`, `withoutField` e `PasswordField` compartilhados; o
  comportamento não muda, exceto o `storeFailed` limpo no início do envio. O aviso `notice` continua
  até o `signIn` (vem do store; mudar isso é outro contrato).

### 2. Navegação zerada na troca de conta — auditoria do 0010, edge 1 (obrigatório); achados 4 e 5

Hoje o `AccountStack` desenha `<Stack key={user.id} />`. A chave remonta os componentes, mas o `Stack`
novo reidrata o estado de navegação guardado na rota `(app)` do navegador raiz: a rota de A, os
parâmetros e a pilha do "voltar" continuam na sessão de B. Com rotas profundas (0018: `/cargas/123`),
a tela de A seria montada com o token de B.

**Decisão:** `CommonActions.reset` no navegador raiz, obtido por `useNavigation("/")` (explícito; não
o `useNavigation()` implícito que depende da posição do layout), despachado no `AccountStack`, que
devolve `null` até o reset. Não há primitiva de mais alto nível no expo-router para "zerar sem
desenhar" (`router.dismissAll()`/`replace("/")` navegam depois de desenhar a rota com B). O reset
fica no `AccountStack`, e não no `RootNavigator`, porque o `null` (nenhum frame de A para B) só pode
ser desenhado de dentro da área logada; o `RootNavigator` continua a única autoridade sobre **qual
grupo** se vê, e o comentário dele passa a dizer isso (ver abaixo). Sem fallback para
`resetRoot`: o primeiro teste da tabela é escrito antes da implementação e decide; se falhar, a
implementação para e reporta.

`src/navigation/route-names.ts` (novo): os nomes que o `reset` e o `RootNavigator` usam e que o
`typedRoutes` não confere.

```ts
/**
 * Route names used by navigation actions, which `typedRoutes` does not check. Keep in sync with
 * src/app/(app)/_layout.tsx, src/app/(app)/index.tsx and src/navigation/root-navigator.tsx.
 */
export const APP_GROUP = "(app)";
export const APP_HOME = "index";
```

`src/navigation/account-stack.tsx` passa a ser:

```tsx
export function AccountStack() {
  const { state } = useAuth();
  const rootNavigation = useNavigation("/"); // the root stack, where "(app)" keeps its state
  const userId = state.status === "signedIn" ? state.user.id : null;
  const [shownFor, setShownFor] = useState(userId);
  useLayoutEffect(() => {
    if (userId !== null && userId !== shownFor) {
      rootNavigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [
            {
              name: APP_GROUP,
              state: { index: 0, routes: [{ name: APP_HOME }] },
            },
          ],
        }),
      );
      setShownFor(userId);
    }
  }, [rootNavigation, userId, shownFor]);
  if (userId === null || userId !== shownFor) {
    return null; // never draws a route of the previous account for the new one
  }
  return <Stack key={userId} />;
}
```

- `CommonActions` e `useNavigation` vêm de `expo-router/react-navigation` e `expo-router` (skill
  expo-router: nada de `@react-navigation/*` direto na SDK 56+).
- **Contrato observável** (é o que os testes provam): depois de uma troca `signedIn` (A) →
  `signedIn` (B), o caminho é `/`, `router.canGoBack()` é `false`, e nenhuma rota de A é desenhada
  com B no `useAuth()`. A mesma conta (`signIn` de novo, `refreshUser`) mantém rota e estado. **O
  contrato vale para a pilha do app**, não para o histórico do navegador: no web, a entrada
  "avançar" com a URL de A pode continuar no histórico (o `reset` substitui a entrada atual, não
  apaga as seguintes). A API recusa recurso de outra conta, então o risco é de URL/estado, não de
  dado; o teste manual fica no 0012, onde a troca de conta no web passa a existir (ver "Divisão").
- O `null` sem sessão também tira a chave reserva `"signed-out"` (auditoria do 0010, Modelagem).
- Comentários: o do `RootNavigator` passa a "The guard decides which group is shown; on an account
  switch, `AccountStack` resets the navigation state of the signed-in area" (e as rotas fora dos
  grupos: `/terms` deste plano e os links do 0013); o de `createSessionStore` e o do `AccountStack`
  dizem que a troca de conta zera componentes **e** navegação. A STACK.md ("Rotas") também.
  O `RootNavigator` usa `APP_GROUP` no `<Stack.Screen name>`.

### 3. Rotas e links — decisão 12 do 0010; regra 13; achado 2

```
src/app/(auth)/signup.tsx   export { SignupScreen as default } from "@/features/auth/signup-screen"
src/app/terms.tsx           export { TermsScreen as default } from "@/features/legal/terms-screen"
```

- `/signup` dentro do `(auth)`: só sem sessão (o guarda do 0010 leva quem entrou para `/`). A âncora
  continua `login`, então abrir `/signup` direto deixa o login embaixo e o "voltar" do cabeçalho leva
  a ele.
- `/terms` **fora dos dois grupos** (regra 13: os termos e a política acessíveis a qualquer tempo,
  inclusive para quem já entrou; o 0014 e o `terms_outdated` vão linkar a mesma rota): no
  `RootNavigator`, `<Stack.Screen name="terms" options={{ headerShown: true }} />` fora dos
  `Stack.Protected`. Sem sessão, empilha sobre o `(auth)` (o cadastro fica montado embaixo); entrado,
  empilha sobre o `(app)`. A URL não muda.
- Login: embaixo do botão, "Ainda não tem conta?" e `<Link href="/signup">Criar conta</Link>` (no web,
  um `<a href>` de verdade).
- Cadastro: "Já tenho conta" → `<Link href="/login" dismissTo>` (volta ao login que já está na pilha,
  sem empilhar outro).
- "Ler os termos" → `<Link href="/terms">` (empilha; o cadastro fica montado embaixo, com o que foi
  digitado). Títulos por `Stack.Title`: "Criar conta" e "Termos de uso".

### 4. Escolha do papel (`src/features/auth/role-choice.tsx`) — regras 1 e 3

`RoleChoice({ value, onChange, error, disabled, ref })`, com `value: UserRole | null` (começa `null`;
nenhum papel pré-escolhido, decisão 12 do 0010, confirmada pelo usuário em 2026-12-05). `ref`
aponta para o primeiro cartão (foco no web, decisão 8):

- Rótulo visível "Tipo de conta". `View` com `accessibilityRole="radiogroup"` e
  `accessibilityLabel="Tipo de conta"`.
- Dois cartões `Pressable`, nesta ordem: embarcador ("Sou embarcador" / "Mando cargas e acompanho
  pelo site") e motorista ("Sou motorista" / "Transporto e uso o app no celular"). Cada um com
  `accessibilityRole="radio"`, `accessibilityState={{ checked, disabled }}`, `accessibilityLabel` com
  título e descrição, altura mínima 64, borda `tint` e marcador cheio quando marcado,
  `continuousCorners`. Tocar no marcado não desmarca (rádio).
- Embaixo: a nota da regra 3 ("O tipo de conta não muda depois…") em `secondaryLabel`; com erro, o
  erro na cor `danger` (`<Text selectable role="alert">`) no lugar da nota.
- `switch` exaustivo em `UserRole` para os textos (um papel novo no `shared` quebra o typecheck).

### 5. Aceite dos termos (`src/components/checkbox-field.tsx`) — regra 13; achado 1 (substitui o `@expo/ui`)

**Desvio da decisão 10 do 0009 e da decisão 12 do 0010** (`Checkbox` do `@expo/ui`). Motivo: no
`@expo/ui@58.1.0`, o `Checkbox` universal vira no iOS um `Toggle` do SwiftUI (um interruptor; o
VoiceOver lê "interruptor", não "caixa de seleção"), no web usa as cores do pacote e não as do
`theme.ts`, exige `react-native-worklets` e uma development build nova, e no jest-expo só seria
testável por um mock que é exatamente o `Pressable` abaixo (o teste provaria o mock). Com o `Picker`
já trocado por cartões no 0010, a caixa seria o único uso do `@expo/ui`. Nada é instalado.

- `CheckboxField({ label, value, onValueChange, error, disabled, testID, ref })`: um `Pressable` que
  cobre a caixa e o rótulo inteiro (área de toque com altura mínima 44), `accessibilityRole="checkbox"`,
  `accessibilityState={{ checked: value, disabled }}`, `accessibilityLabel={label}`, `onPress` →
  `onValueChange(!value)`. Marcador quadrado com borda `tint` e preenchido com `tint` e o ícone de
  visto quando marcado; com erro, a borda e o texto do erro embaixo em `danger` (`<Text selectable
role="alert">`). No web, o `Pressable` do `react-native-web` vira `role="checkbox"` com
  `aria-checked`, entra no Tab e responde a espaço.
- Texto do rótulo: "Li e aceito os termos de uso e a política de privacidade". Embaixo da caixa:
  "Versão: {termsVersionLabel(CURRENT_TERMS_VERSION)}" e o link "Ler os termos".
- `src/features/legal/terms-version.ts`: `termsVersionLabel(version)` → `"draft"` vira "provisória
  (draft)"; qualquer outra versão aparece como está. O cadastro e a tela de termos usam a mesma
  (`auth` importa de `legal`, nunca o contrário).

### 6. Tela de termos provisória (`src/features/legal/terms-screen.tsx`) — regra 13

`ScrollView` com `contentInsetAdjustmentBehavior="automatic"`, largura `FORM_MAX_WIDTH`: "Os termos de
uso e a política de privacidade serão publicados antes do lançamento." e "Versão: provisória
(draft)". Nada mais até o 0023 (texto legal não se improvisa; a API já recusa `"draft"` em produção).
Não depende de sessão (rota fora dos grupos).

### 7. Mensagens dos campos (`src/features/auth/signup-field-messages.ts`) — decisão 2 do 0010

`signupFieldMessages: FieldMessages<SignupField>`, com `SignupField = "email" | "password" | "role" |
"acceptedTermsVersion"` (as chaves do `signupRequestSchema`), no mecanismo do 0010 sem mexer nele:

- `email` → "Digite um e-mail válido." (qualquer issue e `null`).
- `password`: `too_small` → "A senha precisa ter pelo menos 8 caracteres."; `too_big` → "A senha pode
  ter no máximo 128 caracteres."; `null` → "Confira a senha." Números de `PASSWORD_MIN_LENGTH` e
  `PASSWORD_MAX_LENGTH` do `shared`. Senha vazia é `too_small` (mínimo 8) e recebe o primeiro texto.
- `role` → "Escolha o tipo de conta."
- `acceptedTermsVersion` → "Para criar a conta, aceite os termos."

### 8. Cadastro (`src/features/auth/signup-screen.tsx`) — regras 1, 3, 11, 13, 2.6; achados 6 e 7

Layout (`FormScreen` com `onSubmit={send}`), na ordem: "Crie sua conta com e-mail e senha.";
`RoleChoice`; e-mail; senha; `CheckboxField` com a versão e "Ler os termos"; mensagem geral
(`FormAlert`) e, no `email_taken`, o link; botão "Criar conta" (`busyLabel` "Criando conta…"); "Já
tenho conta".

| Campo  | Props                                                                                                                                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-mail | rótulo "E-mail"; `autoComplete="username"`, `textContentType="username"` (Em aberto 1, confirmado), `keyboardType="email-address"`, `autoCapitalize="none"`, `autoCorrect={false}`, `returnKeyType="next"`, `submitBehavior="submit"` → foca a senha            |
| Senha  | `PasswordField`; rótulo "Senha"; `autoComplete="new-password"`, `textContentType="newPassword"`, `passwordRules="minlength: 8; maxlength: 128;"` (iOS; números das constantes), `description` "De 8 a 128 caracteres."; "go" envia (a validação aponta o resto) |

Papel e caixa ficam desligados enquanto `busy`, como os campos.

Envio (`send`):

1. `signupRequestSchema.safeParse({ email, password, role: role ?? undefined, acceptedTermsVersion:
accepted ? CURRENT_TERMS_VERSION : "" })`. Uma validação só, o mesmo schema da API: sem papel e
   sem aceite caem nas issues normais.
2. Falhou → `fieldErrorsFrom(issues, signupFieldMessages)`. O primeiro campo com erro **na ordem da
   tela** (papel, e-mail, senha, termos; a ordem das issues é a do schema):
   - e-mail ou senha → recebe o foco (o leitor lê o erro no `accessibilityHint`);
   - papel ou termos → no iOS/Android, `AccessibilityInfo.announceForAccessibility(texto)`; no web
     (onde o `announceForAccessibility` do `react-native-web` é vazio), `focus()` no primeiro cartão
     ou na caixa (refs do `RoleChoice` e do `CheckboxField`). Em todas as plataformas, o texto do
     erro de papel e de termos sai com `role="alert"` (no web, o leitor lê ao aparecer).
     **Nenhuma requisição** (não gasta vaga do `signup_ip`, regra 11).
3. `const outcome = await submitAndSignIn(() => authApi.signup(api, parsed.data))` (decisão 1; o botão
   fica ocupado até gravar a sessão, desvio 4 do 0010).
4. `signedIn` → o guarda leva a `/` (tela inicial do papel). `storeFailed` → `STORE_FAILED` (o mesmo
   texto do login; a conta já existe, e o próximo passo é entrar). `skipped` → nada.
5. `failed` → `FormAlert` com `messageForError(error)`:
   - `409 email_taken` → "Este e-mail já tem uma conta." e, logo abaixo, `<Link href="/login"
dismissTo>Ir para o login</Link>`. Revelar que o e-mail existe é decisão da API (0003, "Este
     e-mail já tem conta" e Em aberto 7; limitada pelo `signup_ip` do 0004, que conta inclusive o
     `409`), não reaberta aqui (achado 13 da revisão do 0010; achado 10 desta revisão). Editar o
     e-mail limpa esse erro (`clearError()`), porque ele fala do e-mail anterior.
   - `409 terms_outdated` → o texto padrão ("Os termos de uso mudaram. Atualize o app (ou recarregue a
     página)…"); a caixa continua marcada (Em aberto 6).
   - `400 invalid_body` → também `fieldErrorsFromApi(fields, signupFieldMessages)`.
   - `429`/`503`/rede → como no login (`useSubmit` desliga o botão pelo `Retry-After`).
     O que foi digitado, o papel e a caixa ficam. Editar um campo limpa o erro **daquele** campo
     (`withoutField`).
6. Nada vai para o `console`, e o e-mail nunca vai para a URL (2.6, 13).

`src/api/auth-api.ts` ganha `signup(api, body: SignupRequest): Promise<ApiResult<AuthResponse>>`
(`POST /auth/signup`, `authResponseSchema`, `auth: false`).

## Arquivos

| Arquivo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Criar / alterar | O quê                                                                                                                             | Linhas (est.) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/mobile/src/components/form-submit-context.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | criar           | contexto e tipos (decisão 1)                                                                                                      | 25            |
| `apps/mobile/src/components/form-screen.tsx`, `form-screen.web.tsx`, `submit-button.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                    | alterar         | importam o contexto; sem duplicação nem reexportação                                                                              | 22            |
| `apps/mobile/src/components/password-field.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | criar           | `PasswordField` saído do login                                                                                                    | 25            |
| `apps/mobile/src/components/text-field.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | alterar         | `description`                                                                                                                     | 10            |
| `apps/mobile/src/components/checkbox-field.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | criar           | caixa própria com `Pressable` (decisão 5)                                                                                         | 60            |
| `apps/mobile/src/api/field-errors.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | alterar         | `withoutField` genérico                                                                                                           | 8             |
| `apps/mobile/src/features/auth/use-auth-submit.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | criar           | `useAuthSubmit`, `STORE_FAILED` (decisão 1)                                                                                       | 55            |
| `apps/mobile/src/navigation/route-names.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | criar           | `APP_GROUP`, `APP_HOME` (decisão 2)                                                                                               | 10            |
| `apps/mobile/src/navigation/account-stack.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | alterar         | reset da navegação com `useNavigation("/")` (decisão 2)                                                                           | 40            |
| `apps/mobile/src/navigation/root-navigator.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | alterar         | `terms` fora dos grupos; `APP_GROUP`; comentário das duas autoridades                                                             | 12            |
| `apps/mobile/src/features/auth/session-store.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | alterar         | comentário: troca de conta zera navegação                                                                                         | 3             |
| `apps/mobile/src/app/(auth)/signup.tsx`, `src/app/terms.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | criar           | rotas finas                                                                                                                       | 4             |
| `apps/mobile/src/features/auth/role-choice.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | criar           | decisão 4                                                                                                                         | 85            |
| `apps/mobile/src/features/legal/terms-version.ts`, `terms-screen.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | criar           | decisões 5 (rótulo da versão) e 6                                                                                                 | 40            |
| `apps/mobile/src/features/auth/signup-field-messages.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | criar           | decisão 7                                                                                                                         | 30            |
| `apps/mobile/src/features/auth/signup-screen.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | criar           | decisão 8                                                                                                                         | 165           |
| `apps/mobile/src/features/auth/login-screen.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | alterar         | `useAuthSubmit`, `withoutField` e `PasswordField` compartilhados; "Criar conta"                                                   | 40            |
| `apps/mobile/src/api/auth-api.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | alterar         | `signup`                                                                                                                          | 12            |
| `apps/mobile/src/navigation/app-root.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | alterar         | troca de conta → `/`, sem "voltar", sem render de A para B; mesma conta por `signIn` e por `refreshUser`; `/terms` entrado        | 80            |
| `apps/mobile/src/features/auth/signup-screen.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | criar           | decisões 3 a 8, com a ordem do foco                                                                                               | 310           |
| `apps/mobile/src/components/checkbox-field.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | criar           | papel, estado, toque, desligada, erro com `role="alert"`                                                                          | 35            |
| `apps/mobile/src/api/field-errors.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | alterar         | `signupFieldMessages` com issues reais do `signupRequestSchema`; `withoutField`                                                   | 48            |
| `apps/mobile/src/features/auth/login-screen.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | alterar         | "Criar conta" → `/signup`; `storeFailed` some no envio                                                                            | 25            |
| `apps/mobile/src/components/text-field.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | alterar         | `description` e `accessibilityHint`                                                                                               | 12            |
| `apps/mobile/src/components/form-screen.web.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | alterar         | `useFormSubmit` de `./form-submit-context` (achado 8)                                                                             | 2             |
| `docs/STACK.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | alterar         | "App": rotas do cadastro e `/terms` fora dos grupos, reset na troca de conta, formulários; números de plano (+1 a partir do 0012) | 40            |
| `docs/MVP.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | alterar         | divisão e renumeração (feito com este plano)                                                                                      | —             |
| comentários com número de plano: `apps/api/src/{auth/account-deletion.inventory,auth/account-deletion.service,auth/auth.constants,auth/email-verification.service,config/env,config/env.spec,db/schema,db/schema.int-spec,test/auth-fixtures}.ts`, `apps/mobile/src/{api/auth-api,api/field-errors,features/auth/local-data,features/auth/session-storage,features/auth/session-store}.ts`, `apps/mobile/src/{features/auth/logout-button,features/home/home-screen,navigation/root-navigator}.tsx`, `packages/shared/src/{auth,errors}.ts` | alterar         | 0022→0023, 0021→0022, …, 0012→0013 (do maior para o menor; só números de plano); "0011" das abas → 0012                           | 25            |

Total: ~645 de produção, ~510 de testes, ~65 de docs e comentários ≈ **1.220** linhas (antes da
revisão: ~1.075; +55 do `useAuthSubmit` e do `withoutField`, +100 de testes de foco, `refreshUser`,
`/terms` entrado e da caixa; −33 do `@expo/ui` e do mock, com a caixa própria 15 linhas maior).

## Plano de testes

jest-expo + Testing Library (preset iOS), telas pelas rotas de verdade (`renderWithAuth` com
`<AppRoot store>`), `flush()`/`advance(ms)` e `fromOutside()` do `render-with-auth`. Nenhum mock de
componente nativo (decisão 5).

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Teste                     | Tipo       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ---------- |
| Edge 1 do 0010 (escrito antes da decisão 2; decide a primitiva): conta A com `/draft` empurrada sobre `/` e texto no rascunho; `store.signIn(SHIPPER_SESSION)` → `toHavePathname("/")`, `router.canGoBack()` falso, o rascunho não está na tela e a tela inicial do embarcador aparece                                                                                                                                                                                                                       | `app-root.test.tsx`       | componente |
| Nenhum frame de A para B: a rota de teste registra o `user.id` do `useAuth()` em cada render; depois da troca, nenhum render com o id de B                                                                                                                                                                                                                                                                                                                                                                   | `app-root.test.tsx`       | componente |
| Mesma conta: `signIn` de novo com o mesmo `user.id` **e** `refreshUser` → continua em `/draft` com o texto                                                                                                                                                                                                                                                                                                                                                                                                   | `app-root.test.tsx`       | componente |
| Regra 13: entrado, `router.push("/terms")` → `toHavePathname("/terms")` com o texto provisório (não vai a `/`); voltar → `/`                                                                                                                                                                                                                                                                                                                                                                                 | `app-root.test.tsx`       | componente |
| Regra 3: os dois cartões começam com `checked: false`; tocar no motorista → ele `checked: true`, o embarcador `false`; tocar de novo não desmarca                                                                                                                                                                                                                                                                                                                                                            | `signup-screen.test.tsx`  | componente |
| Regras 3, 13 e 11 (antes de enviar): enviar vazio → "Escolha o tipo de conta.", "Digite um e-mail válido.", "A senha precisa ter pelo menos 8 caracteres.", "Para criar a conta, aceite os termos."; **nenhuma** chamada ao `fetch`; `announceForAccessibility` com "Escolha o tipo de conta."; os textos de papel e termos com `role="alert"`                                                                                                                                                               | `signup-screen.test.tsx`  | componente |
| Ordem do foco (a da tela, não a das issues): papel escolhido, e-mail inválido e senha curta → `focus` no e-mail; só a senha curta → `focus` na senha; nenhum anúncio nos dois (espião em `TextInput.prototype.focus`)                                                                                                                                                                                                                                                                                        | `signup-screen.test.tsx`  | componente |
| Só falta o aceite → só o texto dos termos, anúncio dele, nenhuma chamada                                                                                                                                                                                                                                                                                                                                                                                                                                     | `signup-screen.test.tsx`  | componente |
| Cadastro certo: `POST /auth/signup` com `{ email` minúsculo e sem espaço, `password`, `role: "driver"`, `acceptedTermsVersion: "draft" }`; sessão gravada; tela inicial do motorista                                                                                                                                                                                                                                                                                                                         | `signup-screen.test.tsx`  | componente |
| Um envio por vez: dois toques com o `fetch` segurado → uma chamada; "Criando conta…" com `{ busy: true, disabled: true }`                                                                                                                                                                                                                                                                                                                                                                                    | `signup-screen.test.tsx`  | componente |
| `409 email_taken` → alerta "Este e-mail já tem uma conta." e o link; tocar → `toHavePathname("/login")` e `router.canGoBack()` falso; campos do cadastro mantidos antes de sair; editar o e-mail tira o alerta                                                                                                                                                                                                                                                                                               | `signup-screen.test.tsx`  | componente |
| `409 terms_outdated` → o texto padrão e a caixa ainda `checked: true`; `400 invalid_body` com `fields: ["role"]` → texto embaixo dos cartões                                                                                                                                                                                                                                                                                                                                                                 | `signup-screen.test.tsx`  | componente |
| Regra 11: `429` com `Retry-After: 720` → "em 12 minutos" e botão desligado; `advance(720_000)` → ligado; uma chamada só                                                                                                                                                                                                                                                                                                                                                                                      | `signup-screen.test.tsx`  | componente |
| `signIn` que não grava → "Não foi possível guardar a sessão neste aparelho…"; continua no cadastro                                                                                                                                                                                                                                                                                                                                                                                                           | `signup-screen.test.tsx`  | componente |
| Termos: "Versão: provisória (draft)" no cadastro; "Ler os termos" → `/terms` com o texto provisório; voltar (`router.back()`) → e-mail, papel e caixa mantidos                                                                                                                                                                                                                                                                                                                                               | `signup-screen.test.tsx`  | componente |
| Dicas: e-mail `username`/`username`; senha `new-password`/`newPassword`, `passwordRules` "minlength: 8; maxlength: 128;", dica "De 8 a 128 caracteres." no `accessibilityHint`; travas da senha do 0010 valem                                                                                                                                                                                                                                                                                                | `signup-screen.test.tsx`  | componente |
| 2.6 e 13: `console.*` espiados sem chamada num fluxo com erro e noutro com sucesso; caminho sem parâmetros                                                                                                                                                                                                                                                                                                                                                                                                   | `signup-screen.test.tsx`  | componente |
| "Já tenho conta" → `/login` sem "voltar" para o cadastro; abrir `/signup` entrado → `/`                                                                                                                                                                                                                                                                                                                                                                                                                      | `signup-screen.test.tsx`  | componente |
| `CheckboxField`: `accessibilityRole="checkbox"`, `checked` segue `value`, toque → `onValueChange(!value)`, desligada não chama, erro com `role="alert"`                                                                                                                                                                                                                                                                                                                                                      | `checkbox-field.test.tsx` | componente |
| Decisão 7: `signupFieldMessages` com issues reais do `signupRequestSchema.safeParse` (vazio; senha de 7 e de 129; papel inválido; versão vazia) → os textos; `withoutField` tira só o campo pedido                                                                                                                                                                                                                                                                                                           | `field-errors.test.ts`    | unit       |
| Login: "Criar conta" → `/signup`; depois de um `signIn` que não grava, o próximo envio segurado não mostra o texto antigo                                                                                                                                                                                                                                                                                                                                                                                    | `login-screen.test.tsx`   | componente |
| `TextField`: `description` aparece e vai no `accessibilityHint`; com erro, o erro toma o lugar dos dois                                                                                                                                                                                                                                                                                                                                                                                                      | `text-field.test.tsx`     | componente |
| Web (Chrome, Safari, Firefox), com `pnpm dev:api` e `pnpm web`: criar conta de cada papel; um `POST` por envio (botão e Enter); o navegador sugere senha forte (Chrome) e oferece salvar; a caixa marca com clique e com espaço e é anunciada como caixa de seleção; Tab passa pelos cartões e pela caixa; ordem do Tab = ordem da tela; com VoiceOver (Safari) ou NVDA (Firefox), enviar vazio → foco no primeiro cartão e o erro lido; só sem aceite → foco na caixa e o erro lido; entrado, `/terms` abre | Testes manuais            | manual     |
| iOS e Android (sem build nova): a caixa desenha, marca e o VoiceOver/TalkBack a lê como caixa de seleção; o iOS sugere senha forte de 8 a 128 e a QuickType liga e-mail e senha; VoiceOver lê "Tipo de conta", "botão de opção, não selecionado" e anuncia "Escolha o tipo de conta."                                                                                                                                                                                                                        | Testes manuais            | manual     |

## Em aberto

Pré-aprovado pelo usuário (ver "Decisões do usuário"); os itens abaixo são os padrões escolhidos,
todos confirmados na consolidação de 2026-12-05.

1. **E-mail do cadastro com `autoComplete="username"`/`textContentType="username"`**, e não
   `email`/`emailAddress` como na decisão 12 e no Em aberto 7 do 0010. Motivo: o gerenciador de senhas
   do iOS e o do navegador ligam a senha nova ao campo marcado como usuário (orientação da Apple para
   Password AutoFill e do web.dev para formulários de cadastro); com `emailAddress` a senha forte pode
   ser salva sem o e-mail. `keyboardType="email-address"` continua. Confirmado (achado 10).
2. **Link do `email_taken` com o texto "Ir para o login"**, e não "Entrar com este e-mail": o e-mail
   não vai junto (nem pela URL, 2.6, nem para o login já montado), e o texto não promete o que não faz.
3. **Divisão:** abas no 0012 e renumeração +1 a partir dele (já aplicada no `docs/MVP.md`).
4. **Ordem dos cartões fixa** (embarcador, motorista), sem depender da plataforma; nenhum pré-escolhido.
5. **Caixa de aceite própria** (`Pressable`), sem `@expo/ui` (achado 1; substitui o antigo "`@expo/ui`
   mockado nos testes").
6. **`terms_outdated` sem ação extra:** só o texto; a caixa continua marcada (testado).

## Revisões do plano

### Lente: componentization (com achados rotulados de testability, security-privacy e workaround) — 2026-12-05

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Evidência                                                                                                                                                                                | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decisão                                                                                                                                                                                                                                         |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | [componentization/workaround] O `@expo/ui` entra (dependência nativa, peer `react-native-worklets`, development build nova, mock de ~30 linhas) para **uma** caixa de seleção, e o resultado é pior que um `Pressable`: no iOS o `Checkbox` universal é um `Toggle` do SwiftUI (um interruptor; o VoiceOver lê "interruptor", não "caixa de seleção", e o teste manual da linha 337 espera outra coisa); no web ele usa as cores do próprio pacote (`colors.primary[500]`, `gray[300]`), não o `tint`/`danger` do `theme.ts`; e o teste roda contra um mock que é exatamente o `Pressable` com `accessibilityRole="checkbox"` que o plano escreveria à mão, ou seja, prova o mock e não o componente. O `RoleChoice` já é um `Pressable` com papel acessível e estado; a caixa é o mesmo padrão. | `@expo/ui@58.1.0` `src/universal/Checkbox/index.ios.tsx` (renderiza `<Toggle isOn=…>`), `index.tsx` (web: `<input type="checkbox">` com estilos do pacote); plano, Solução 5 e linha 337 | `CheckboxField` próprio em `src/components/` com `Pressable` (`accessibilityRole="checkbox"`, `accessibilityState={{ checked, disabled }}`, rótulo tocável inteiro, altura mínima 44, marcador com `tint`), sem `@expo/ui`, sem `react-native-worklets`, sem mock, sem build nova. No web o `Pressable` do RNW vira `role="checkbox"` com `aria-checked` e responde a espaço. Reavaliar `@expo/ui` quando houver mais de um controle nativo que justifique a dependência. Corta ~60 linhas (mock + instalação) e um passo manual.                      | aceito → Solução 5 (desvio registrado da decisão 10 do 0009 e da 12 do 0010, com o motivo), Fora de escopo, Arquivos (sem `package.json`/`jest.setup.ts`; `checkbox-field.test.tsx`), Plano de testes, Em aberto 5, Objetivo (sem build nova)   |
| 2   | média | [componentization/security-privacy] `/terms` fica dentro do `(auth)` e a tela em `features/auth`: quem está **entrado** não consegue abrir os termos nem a política (o guarda leva a `/`). A regra 13 e a LGPD pedem a informação acessível a qualquer tempo, e o 0014 (minha conta) e o `terms_outdated` do 0009 vão precisar do mesmo link. O comentário do `RootNavigator` já prevê rotas fora dos dois grupos para os links do 0013.                                                                                                                                                                                                                                                                                                                                                         | `src/navigation/root-navigator.tsx:8-9` ("go outside both groups"); plano, Solução 3 ("Dentro do `(auth)`: só sem sessão"); REGRAS seção 13                                              | Rota `src/app/terms.tsx` fora dos grupos (um `<Stack.Screen name="terms" />` sem `Protected` no `RootNavigator`) e tela/`termsVersionLabel` em `src/features/legal/` (ou `terms/`), que `auth` importa. A URL `/terms` não muda. Teste: entrado, `/terms` abre (não vai a `/`).                                                                                                                                                                                                                                                                        | aceito → Solução 3 e 6, `src/features/legal/` (Solução 5 e 6), Arquivos (`root-navigator.tsx`), Plano de testes (`/terms` entrado; manual web)                                                                                                  |
| 3   | média | [componentization/smells] O fluxo de envio do login é copiado no cadastro: `safeParse` → `fieldErrorsFrom` → foco → `submit` com o `signIn` **dentro** (desvio 4 do 0010) → `storeFailed` → `invalid_body` com `fieldErrorsFromApi`; mais `withoutField` e `STORE_FAILED` (o plano diz "o mesmo texto do login"). O commit 1 tira a duplicação do contexto e cria outra, maior, com uma invariante sutil (o botão ocupado até gravar a sessão) em dois lugares.                                                                                                                                                                                                                                                                                                                                  | `src/features/auth/login-screen.tsx:40-43` (`withoutField`), `:19` (`STORE_FAILED`), `:58-87` (`send`); plano, Solução 8 passos 1-5                                                      | Mínimo: `withoutField<F>` genérico em `src/api/field-errors.ts` e `STORE_FAILED` exportado de um módulo de `features/auth` (ex.: `auth-messages.ts`). Melhor: `submitAndSignIn(submit, signIn, request)` (ou hook `useAuthSubmit`) em `features/auth`, devolvendo `{ result, signInFailed }`, usado pelo login e pelo cadastro (e pelo 0013, nova senha, que também responde `AuthResponse`).                                                                                                                                                          | aceito (a opção "melhor") → Solução 1 (`useAuthSubmit` com `submitAndSignIn` e `STORE_FAILED` em `use-auth-submit.ts`; `withoutField` em `field-errors.ts`), Solução 8 passos 3-5, commit 1, Arquivos                                           |
| 4   | média | [componentization/workaround] A navegação passa a ter duas autoridades: o `RootNavigator` diz "Who sees what is decided only here", e o `AccountStack` agora também despacha `reset` no navegador raiz por um `useNavigation()` implícito. Não há API de mais alto nível no expo-router para "zerar sem desenhar" (`router.dismissAll()`/`replace("/")` navegam depois de desenhar a rota com B), então `CommonActions.reset` + `null` é a primitiva certa; o problema é onde e quão explícito. O `useNavigation()` sem argumento, num layout, devolve a navegação da rota `(app)` no pai (o que funciona por acaso de posição); o fallback com `resetRoot` fica em aberto para a implementação.                                                                                                 | `src/navigation/root-navigator.tsx:5`; `node_modules/expo-router/build/useNavigation.d.ts` (aceita `useNavigation('/')` para o layout raiz); plano, Solução 2                            | Usar `useNavigation("/")` (explícito: o navegador raiz) e decidir agora entre ele e `useNavigationContainerRef().resetRoot` pelo primeiro teste da tabela, não "registrar o desvio" depois. Atualizar o comentário do `RootNavigator` para "o guarda decide grupo; o `AccountStack` zera a navegação na troca de conta" (ou mover o reset para o `RootNavigator`, que já lê `useAuth()`, mantendo uma autoridade só). Os nomes `"(app)"`/`"index"` do `reset` não são checados pelo `typedRoutes`: uma constante com comentário apontando os arquivos. | aceito → Solução 2 (`useNavigation("/")` + `CommonActions.reset`, sem fallback; reset fica no `AccountStack` com o motivo; comentário do `RootNavigator` corrigido; `route-names.ts`), Arquivos, Plano de testes (primeiro teste escrito antes) |
| 5   | média | [security-privacy/testability] No web, o `reset` não apaga o histórico do navegador: o React Navigation, ao reduzir a pilha, volta o histórico e substitui a entrada, mas a entrada "avançar" com a URL de A (`/draft`, no 0018 `/cargas/123`) continua; o botão "avançar" do navegador abre a rota de A com o token de B. `router.canGoBack()` falso não prova isso. A API recusa o recurso de outra conta, então o risco é de estado/URL, não de dado, mas é o caso real do 0012 (adoção de outra aba).                                                                                                                                                                                                                                                                                        | plano, Solução 2 "Contrato observável"; Plano de testes, linhas 317-319 (só jest, preset iOS)                                                                                            | Registrar no 0012 (onde a troca no web passa a existir) um teste manual: com `/draft` aberto como A, adotar B, conferir "voltar" **e** "avançar" do navegador. Aqui, dizer no contrato que ele vale para a pilha do app, não para o histórico do navegador.                                                                                                                                                                                                                                                                                            | aceito → Solução 2 (contrato limitado à pilha do app), Objetivo, Fora de escopo e Divisão (linha do 0012 com o teste manual do histórico)                                                                                                       |
| 6   | média | [testability] O anúncio do erro de papel/termos usa `AccessibilityInfo.announceForAccessibility`, que no `react-native-web` é vazio. No web, enviar sem papel não foca nada e não anuncia nada; o teste (preset iOS) passa com o espião e esconde isso.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `node_modules/react-native-web/dist/exports/AccessibilityInfo/index.js:79` (`announceForAccessibility(announcement) {}`); plano, Solução 8 passo 2 e linha 321                           | No web, focar o primeiro cartão (ou o grupo) quando o erro for de papel, e a caixa quando for de termos; ou o erro embaixo dos cartões com `role="alert"`. Acrescentar ao teste manual do web: leitor de tela ao enviar vazio.                                                                                                                                                                                                                                                                                                                         | aceito (as duas medidas) → Solução 8 passo 2 (foco no web + `role="alert"` em todas as plataformas), Solução 4 e 5 (`ref` e `role="alert"`), Plano de testes (`role="alert"` no jest; leitor de tela no manual web)                             |
| 7   | baixa | [testability] A regra "primeiro erro na ordem da tela, não a das issues" não tem teste: só o caso vazio (papel primeiro, anúncio). Falta "papel escolhido, e-mail inválido e senha curta → e-mail recebe o foco" e "só a senha curta → senha recebe o foco". Também falta afirmar que, no `terms_outdated`, a caixa continua marcada (Em aberto 6), e o caso de mesma conta via `refreshUser` (só `signIn` repetido é testado).                                                                                                                                                                                                                                                                                                                                                                  | plano, Solução 8 passo 2; Em aberto 6; Solução 2 ("`refreshUser` mantém")                                                                                                                | Espiar `TextInput.prototype.focus` (ou o `focus` do ref mockado) nos dois casos; uma linha a mais no teste do `terms_outdated`; um caso `refreshUser` no `app-root.test.tsx`.                                                                                                                                                                                                                                                                                                                                                                          | aceito → Plano de testes (ordem do foco; `terms_outdated` com a caixa marcada; mesma conta por `refreshUser`); ordem do Tab no manual web                                                                                                       |
| 8   | baixa | [componentization] `form-screen.web.test.tsx` importa `useFormSubmit` de `./form-screen.web`; com o contexto movido ele quebra, e não está em "Arquivos".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/components/form-screen.web.test.tsx:4`                                                                                                                                              | Incluir na tabela (importar de `./form-submit-context`). Decidir se `form-screen*.tsx` reexportam `useFormSubmit` (não: um caminho só).                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → Solução 1 (um caminho só, sem reexportação) e Arquivos (`form-screen.web.test.tsx` e também `submit-button.tsx`, que importa de `./form-screen`)                                                                                       |
| 9   | baixa | [security-privacy] Prova do aceite: a API grava `userId`, `termsVersion` e `acceptedAt`; o cliente só manda a versão quando a caixa está marcada. É o que dá para provar do lado do servidor e basta para o MVP; canal (app/web) e versão do app não são gravados.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `apps/api/src/db/schema.ts:105-117`                                                                                                                                                      | Nada neste plano. No 0023 (texto publicado), avaliar gravar o canal/versão do app junto do aceite.                                                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → Fora de escopo (item do 0023)                                                                                                                                                                                                          |
| 10  | baixa | [security-privacy] `email_taken` revela a conta, mas é decisão da API já limitada pelo `signup_ip`; o plano não reabre e não vaza o e-mail para URL ou log. `autoComplete="username"`/`textContentType="username"` no e-mail do cadastro está certo (é o que o login já usa e o que a Apple e o web.dev pedem para ligar a senha nova à conta).                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `src/features/auth/login-screen.tsx` (e-mail com `username`); plano, Em aberto 1                                                                                                         | Confirmar o Em aberto 1 como está.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → Em aberto 1 confirmado; Solução 8 passo 5 cita o achado                                                                                                                                                                                |

## Decisões do usuário

- 2026-12-04 (herdada do 0009): todos os portões (A a D) pré-aprovados para as telas de conta; PRs de
  até ~1.300 linhas, divididos em partes com número novo e renumeração do `docs/MVP.md` quando
  passarem disso. Os itens de "Em aberto" são os padrões escolhidos.
- 2026-12-05: pedido do 0011 com o escopo da linha 0011 do MVP como fixada pelo 0010 (decisão 12,
  decisão 10 com os achados 6, 11 e 12, e o reset da navegação com teste `toHavePathname("/")`), teto
  de ~1.300 linhas e pré-aprovação dos portões. Planejado em ~1.500 com as abas (~2.000 com a margem
  histórica): as abas viram o **0012** e o `docs/MVP.md` foi renumerado (+1 a partir do 0012) junto
  com este plano.
- 2026-12-05 (consolidação da revisão, portão B pré-aprovado): todos os achados aceitos.
  - **Caixa de aceite própria com `Pressable`**, sem `@expo/ui`, `react-native-worklets`, mock nem
    development build nova. Substitui a escolha do `Checkbox` do `@expo/ui` (decisão 10 do 0009,
    decisão 12 do 0010) porque no iOS ele é um interruptor (`Toggle`) e não uma caixa de seleção para
    o leitor de tela, ignora o tema no web, e seria o único uso do pacote, testado só por um mock
    idêntico ao componente próprio.
  - `/terms` fora dos grupos, em `features/legal` (regra 13: acessível também entrado).
  - `useAuthSubmit`/`submitAndSignIn` em `features/auth`, usado pelo login e pelo cadastro;
    `withoutField` genérico.
  - Reset da navegação com `useNavigation("/")` + `CommonActions.reset`, decidido agora (sem fallback),
    no `AccountStack`; comentário do `RootNavigator` corrigido; constantes `APP_GROUP`/`APP_HOME`.
  - Contrato do reset limitado à pilha do app; o 0012 herda o teste manual de "voltar"/"avançar" do
    navegador.
  - No web, foco no primeiro cartão ou na caixa e `role="alert"` nos erros de papel e termos; teste
    manual com leitor de tela.
  - Testes de ordem do foco, `terms_outdated` com a caixa marcada e mesma conta por `refreshUser`;
    `form-screen.web.test.tsx` (e `submit-button.tsx`) em "Arquivos".
  - Em aberto 1 (`username`) e os demais padrões confirmados.
  - Estimativa recalculada: ~1.075 → **~1.220** linhas (dentro do teto de ~1.300; se a implementação
    passar dele, o commit 1 vira um PR à parte, antes deste).

## Implementação

2026-12-06. Tamanho: **+1.513 / −168** linhas em código, testes e STACK.md (sem o `docs/MVP.md`, já
alterado com o plano, e sem este arquivo), contando os itens "agora" da auditoria (+176). Isso
**passa** o corte do plano ("se passar de ~1.300, o commit 1 vira um PR à parte"): +1.337 antes da
auditoria (~3% acima) e +1.513 depois (~16% acima). O commit 1 **não** foi separado: a decisão de
separá-lo ou não é do usuário e vai na lista de pendências do PR.

**Commits** (versões intermediárias dos arquivos que mudam em mais de um commit guardadas fora do
repositório; nada commitado):

1. `refactor(mobile): share the form submit context, the password field and the auth submit` —
   `components/form-submit-context.ts` (novo), `components/password-field.tsx` (novo),
   `features/auth/use-auth-submit.ts` (novo), `components/form-screen.tsx`, `form-screen.web.tsx`,
   `submit-button.tsx`, `text-field.tsx` (`description`), `api/field-errors.ts` (`withoutField`),
   `features/auth/login-screen.tsx`; testes `form-screen.web.test.tsx`, `text-field.test.tsx`,
   `field-errors.test.ts` (`withoutField`), `login-screen.test.tsx` (`storeFailed` some no envio).
   Verificado sozinho: `tsc`, jest (176) e biome do app.
2. `feat(mobile): reset navigation when the account changes` — `navigation/route-names.ts` (novo),
   `navigation/account-stack.tsx`, `navigation/root-navigator.tsx` (`APP_GROUP`, comentário),
   `features/auth/session-store.ts` (comentário), `navigation/app-root.test.tsx`. Os testes foram
   escritos antes e falharam sem o reset (`/draft` e um render com o id de B).
3. `feat(mobile): add the signup and terms screens` — `app/(auth)/signup.tsx`, `app/terms.tsx`,
   `components/checkbox-field.tsx` (+ teste), `features/auth/role-choice.tsx`,
   `features/auth/signup-field-messages.ts`, `features/auth/signup-screen.tsx` (+ teste),
   `features/legal/terms-version.ts`, `features/legal/terms-screen.tsx`, `api/auth-api.ts`
   (`signup`), `navigation/root-navigator.tsx` (`terms` fora dos grupos), `login-screen.tsx`
   ("Criar conta") e testes `app-root.test.tsx` (`/terms` entrado), `field-errors.test.ts`
   (`signupFieldMessages`), `login-screen.test.tsx` ("Criar conta"). Com a auditoria, também neste
   commit: `navigation/exit-to-start.tsx` (novo), `components/space-key.ts` (novo),
   `features/auth/role-choice.test.tsx` (novo), `features/legal/terms-screen.tsx` (saída),
   `checkbox-field.tsx`/`role-choice.tsx` (espaço no web), `checkbox-field.test.tsx` e
   `app-root.test.tsx` (saída de `/terms`, `endSession` com `/terms` aberto, canário do `reset`).
4. `docs: renumber plans after splitting tab sync` — `docs/STACK.md` (App: rotas, reset, `/terms`,
   formulários, cadastro, `useAuthSubmit`; números +1 a partir do 0012) e os comentários da lista em
   "Arquivos" (só números de plano, 0012–0022 → 0013–0023 numa passada; nenhum "0011" das abas no
   código). Comentários reescritos nos commits 2 e 3 mantêm a numeração antiga até este commit
   (inclusive o `exit-to-start.tsx`, criado no commit 3 com "plan 0012" e renumerado aqui).

**Comandos:** `pnpm format` (ok); `pnpm check` (ok: lint, typecheck, testes — app 205, API 16
arquivos, shared 5 arquivos); `npx expo export --platform web` com
`EXPO_PUBLIC_API_URL=https://api.example.com` (ok, bundles `signup` e `terms` gerados; saída
apagada). Banco não tocado (sem migration): `db:migrate`/`test:db` não se aplicam. Manual (passo 6,
parte automatizável): API (`dist/main.js`, de um diretório sem `.env`, variáveis na linha) e Metro
em 8081; Metro serve `/signup`, `/terms` e `/login` (200) e o bundle web; `POST /auth/signup` com a
origem do Metro e e-mail sintético → preflight `204` e `201` com
`access-control-allow-origin: http://localhost:8081`; repetido → `409 email_taken`. Os dois
processos foram parados; portas 3000 e 8081 livres. O Postgres já estava ligado e continua.

**Desvios:**

- **Payload do `reset` completo** (Solução 2). O código do plano (`CommonActions.reset({ index,
routes })`) é ignorado pelo roteador da SDK 58 (`BaseRouter`: "The RESET action payload must
  contain a complete navigation state…", seguido de "The action 'RESET' … was not handled"). Os
  testes passavam mesmo assim, só pelo `null` (desmontar o `Stack` filho apaga o estado aninhado),
  o que foi confirmado tirando o `dispatch`. Mantida a mesma primitiva (`useNavigation("/")` +
  `CommonActions.reset` + `null`), com o estado raiz inteiro: `{ ...rootNavigation.getState(),
index: 0, routes: [APP_AT_HOME] }` (`APP_AT_HOME` sem `key`, com `state` parcial do `(app)` em
  `index`). Sem avisos; conferido que o reset sozinho (sem o `null`) já leva a `/`. Prova automática:
  o teste-canário "canary of the RESET: a root route of A above (app) is gone too"
  (`app-root.test.tsx`; A com `/terms` aberto, `signIn(SHIPPER_SESSION)` → `/`, `canGoBack()` falso,
  tela do embarcador). Sem o `dispatch`, ele falha (`Received: "/terms"`), conferido e revertido; os
  outros testes de troca de conta passam só com o `null`. Revisar.
- `storeFailed` volta a `false` no início da ação do `useSubmit` (dentro de `submitAndSignIn`, não
  antes do `submit`): um envio ignorado (`skipped`) não apaga o texto. Equivalente na prática.
- Texto dos `<Link>` dentro de `<Text>` (a regra `noReactNativeRawText` do Biome não sabe que o
  `Link` desenha `Text`), em vez de mudar o `biome.json`.
- Marcador de visto da caixa: o caractere "✓" (sem biblioteca de ícones no projeto).
- `.expo/types/router.d.ts` (fora do git) só é regenerado pelo Metro (`expo start`); o `expo
export` não o atualiza. Na CI o arquivo não existe e o `tsc` não depende dele.

**Itens "agora" da auditoria (aplicados):**

1. `/terms` sem beco: `ExitToStart` (`src/navigation/exit-to-start.tsx`, reusável pelas rotas do
   0013) mostra "Ir para o início" quando não há nada embaixo na pilha raiz (lido do estado de
   navegação, `index > 0`, para reaparecer quando o guarda tira o `(app)`) e faz
   `<Link href="/" replace>`; o guarda escolhe o grupo. Testes: `/terms` direto com sessão (→ `/`)
   e sem (→ `/login`); entrado com `/terms` empurrado não mostra a saída; `endSession` com `/terms`
   aberto → a saída aparece e leva ao login com "Sua sessão terminou. Entre de novo.".
2. Espaço no web: `spaceKeyHandler` (`src/components/space-key.ts`) dá `onKeyDown` só no web à caixa
   e aos cartões (espaço → marca/escolhe, `preventDefault`; desligado não age). Testes com
   `Platform.OS = "web"` em `checkbox-field.test.tsx` e `role-choice.test.tsx` (e sem handler no
   nativo). A promessa de espaço no web (Solução 5, teste manual) fica valendo.
3. Canário do `reset` (acima, desvio 1).
4. Os quatro commits: continuam por fazer (nada é commitado aqui); intermediários guardados.
5. Documentação: tamanho real contra o corte (acima), espaço no web e desvio 1 citando o canário.

Depois `pnpm format` (ok) e `pnpm check` (ok; app 214 testes). Sem servidores nem export de novo.

**Pendente para o usuário (manual):** no navegador (Chrome, Safari, Firefox) com `pnpm dev:api` e
`pnpm web`: criar conta de cada papel, um `POST` por envio (botão e Enter), sugestão de senha forte e
oferta de salvar, caixa com clique e espaço anunciada como caixa de seleção, ordem do Tab, leitor de
tela ao enviar vazio (foco no primeiro cartão) e só sem aceite (foco na caixa), `/terms` entrado. No
iPhone/Android: caixa, VoiceOver/TalkBack, senha forte, QuickType, anúncio "Escolha o tipo de conta.".

## Auditoria

2026-12-06, sobre o working tree da `feat/signup-screen` (diff contra `HEAD`, nada commitado).
Rodado: `pnpm lint` (ok), `pnpm --filter mobile typecheck` / `api` / `shared` (ok),
`pnpm --filter mobile test` (18 suítes, 205 testes, ok). Banco não tocado. Provas extras com um teste
descartável fora do repositório (`--roots` apontando para o scratchpad; nenhum arquivo do projeto
alterado), citadas abaixo como "sonda".

### Completude

**Planejado e feito:** todos os arquivos da tabela "Arquivos" existem e fazem o que o plano diz:
`form-submit-context.ts` (um caminho só, sem reexportação; `submit-button`, login e
`form-screen.web.test` importam dele), `password-field.tsx`, `TextField.description` com
`accessibilityHint = error ?? description`, `withoutField` genérico, `useAuthSubmit` com os quatro
`outcome`s e `STORE_FAILED`, `route-names.ts`, `AccountStack` com reset + `null`, `RootNavigator`
com `APP_GROUP`, `terms` fora dos grupos e o comentário das duas autoridades, rotas finas
`(auth)/signup.tsx` e `terms.tsx`, `RoleChoice` (switch exaustivo, ordem fixa, `radiogroup`/`radio`,
`role="alert"`), `CheckboxField` próprio (sem `@expo/ui`), `features/legal/` (`terms-version`,
`terms-screen`; `auth` importa de `legal`, nunca o contrário), `signupFieldMessages`, `SignupScreen`
(validação pelo `signupRequestSchema`, ordem da tela no foco, anúncio nativo / foco no web,
`email_taken` com "Ir para o login" e `clearError` ao editar o e-mail, `terms_outdated` com a caixa
marcada), `authApi.signup`, link "Criar conta" no login. Renumeração dos comentários conferida
(0012–0022 → 0013–0023; nenhum "0012" sobrando no código que não seja das abas) e STACK.md
atualizada (Rotas, cadastro, `useAuthSubmit`, tabelas com +1). Todas as linhas do "Plano de testes"
automatizáveis têm teste correspondente.

**Planejado e não feito / divergente:**

1. **Os quatro commits** não existem: tudo está no working tree ("versões intermediárias guardadas
   fora do repositório"). Não é defeito de código, mas o PR ainda não está no formato do plano.
2. **Tamanho:** +1.337 / −168 (conferido: +381 em arquivos rastreados sem o `MVP.md`, +956 em
   arquivos novos). A seção "Implementação" diz "abaixo do corte", mas o corte do plano é "passar de
   ~1.300": passou por ~3%. Dentro da tolerância do "~", mas o texto deve dizer isso, e a decisão de
   não separar o commit 1 é do usuário.
3. **"A caixa responde a espaço" no web** (Solução 5, Plano de testes manual) é falso no código atual:
   no `react-native-web`, o `PressResponder` só aceita a barra de espaço quando o papel é `button`
   (`node_modules/react-native-web/dist/modules/usePressEvents/PressResponder.js:66-71`:
   `isValidKeyPress = key === 'Enter' || isSpacebar && isButtonish`, com `isButtonish` = elemento
   `<button>` ou `role="button"`). A caixa (`role="checkbox"`) e os cartões (`role="radio"`) só
   respondem a Enter. O teste manual do plano vai falhar nesse ponto. Ver Edge 1.
4. **Desvio 1 (payload completo do `reset`)** está correto (ver Edge 3), mas a afirmação "os testes
   passavam mesmo assim, só pelo `null`" continua verdadeira **depois** da correção: nenhum teste
   do `app-root.test.tsx` distingue o `reset` do `null`. Ver Edge 2.

**Feito sem estar no plano:** `AuthSubmit` exportado como tipo (ok); `Link` com `<Text>` dentro por
causa do Biome (registrado); "✓" como marcador (registrado); guarda `if (root !== undefined)` no
reset (não planejado; ver Edge 4). Nada fora de escopo foi implementado.

### Edge cases

| #   | Caso                                                                                                                                                                                   | Resultado                                  | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Web, teclado: Tab até a caixa de aceite ou um cartão de papel e apertar **espaço**                                                                                                     | **quebra** (nada acontece; só Enter marca) | `PressResponder.js:66-71` (acima). A regra 13 não é violada (dá para aceitar com clique ou Enter), mas o padrão ARIA de `checkbox`/`radio` é espaço, e o plano promete espaço. Correção pequena: `onKeyDown` no web (espaço → `onValueChange(!value)` / `onChange(role)`, com `preventDefault` para não rolar a página) nos dois componentes, e o teste manual mantido.                                                                                                                                                                                                                                                                                                                                                                                          |
| 2   | Regressão do `reset` (ex.: a próxima SDK volta a recusar o payload, ou `getState()` muda de forma): os testes percebem?                                                                | **não percebem** (provado)                 | Sonda: com um `AccountStack` sem o `dispatch` (só `null` + `key`), os testes "starts at / with nothing to go back to" e "not even one frame" **passam** — desmontar o `Stack` filho já limpa o estado aninhado do `(app)`. O que só o `reset` faz é tirar as rotas **da raiz** acima do `(app)`. Sonda: entrado como A, `router.push("/terms")`, `store.signIn(SHIPPER_SESSION)` → **com** o `dispatch`: `/`, `canGoBack()` falso, tela do embarcador; **sem** o `dispatch`: continua em `/terms` com `canGoBack()` verdadeiro. Esse é o teste que faltou para o desvio 1.                                                                                                                                                                                       |
| 3   | Desvio 1: chaves velhas, `routeKeySeq`, rotas pré-carregadas, tipo                                                                                                                     | trata                                      | `BaseRouter.js:54-82` da SDK 58: com `stale: false` (vindo do `...root`), confere `routeNames`, mantém `key` do navegador e **cunha chave nova** para rota sem `key` com `routeKeySeq = max(atual, payload)`; o `APP_AT_HOME` sem `key` recebe chave nova, e o estado parcial do `(app)` é completado por `createSeededNavigationState.completeExistingState` (chave nova derivada da rota). As pré-carregadas do stack ficam em `routes` depois do `index` (`StackRouter.js:40`) e somem com `routes: [APP_AT_HOME]`. Tipo: casa com o terceiro membro de `ResetState` (`routes` sem `key`); nada de `as`. A dependência é de detalhe interno (`TODO: support completing partial reset payloads at dispatch`, `BaseRouter.js:83`), daí a importância do Edge 2. |
| 4   | `rootNavigation.getState()` devolve `undefined`                                                                                                                                        | falha de forma **parcialmente** segura     | Não acontece hoje (o `AccountStack` só monta como tela do stack raiz). Se acontecer, o `dispatch` é pulado em silêncio e o `setShownFor` segue: o `null` + `key` ainda zeram o `(app)` (Edge 2), mas rotas da raiz acima dele (`/terms`, e no 0013 `/reset-password` e `/verify-email`) ficam com B. Um `if (__DEV__) console.warn(...)` no ramo `undefined` tornaria isso visível.                                                                                                                                                                                                                                                                                                                                                                              |
| 5   | `RESET` recusado pelo roteador (`Unhandled`)                                                                                                                                           | falha de forma parcialmente segura         | Só um `console.warn` do roteador; mesmo resultado do Edge 4. Os testes não espiam `console.warn` no caso da troca de conta; o teste do Edge 2 cobre o efeito.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 6   | `/terms` aberto **direto** (web: recarregar a página, abrir "Ler os termos" em aba nova — o link é um `<a href>` de verdade; nativo: deep link, e no 0014/0023 links de fora)          | **quebra** (beco sem saída no nativo)      | Sonda: `initialUrl: "/terms"` sem sessão e com sessão → `/terms` e `router.canGoBack()` **falso** nos dois. O cabeçalho não tem "voltar" e a tela não tem link; no nativo não há como chegar ao login nem à tela inicial sem fechar o app. No web, só digitando a URL. Introduzido por este PR (rota fora dos grupos, sem âncora).                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 7   | Entrado em `/terms`, a sessão termina (`401` no `refreshUser` da hidratação — ex.: web recarregado em `/terms` com token revogado; ou o `logout_incomplete`/exclusão de conta do 0014) | **quebra** (mesmo beco; aviso não aparece) | Sonda: entrado, `push("/terms")`, `store.endSession("session_expired")` → a raiz fica só com `terms` (`routes: [{ name: "terms" }]`), caminho `/terms`, `canGoBack()` falso, nenhum texto do login; `router.back()` → `"The action 'GO_BACK' was not handled"` e continua em `/terms`. O guarda tira o `(app)` mas não põe o `(auth)` embaixo de uma rota desprotegida. O aviso "sessão expirada" do login nunca é visto. Mesma correção do Edge 6.                                                                                                                                                                                                                                                                                                              |
| 8   | Troca de conta A → B com `/terms` aberto                                                                                                                                               | trata                                      | Sonda (Edge 2, com o código atual): vai a `/`, sem "voltar", tela inicial de B.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 9   | Troca rápida A → B → A antes do efeito; A → sair → B                                                                                                                                   | trata                                      | `useLayoutEffect` roda síncrono depois de cada commit, então cada troca é vista; A → `signedOut` → B desmonta o `AccountStack` pelo guarda e B monta com `shownFor = B` (sem reset, sem estado de A, coberto pelos testes do 0010).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 10  | Dois toques / Enter + toque durante o envio do cadastro                                                                                                                                | trata                                      | `useSubmit` serializa; teste "one request at a time" (uma chamada, "Criando conta…" `busy`/`disabled`). Papel, e-mail, senha e caixa desligados com `busy`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 11  | Cadastro criado na API, mas o aparelho não grava a sessão (`storeFailed`), e a pessoa segue o texto "Tente de novo"                                                                    | falha de forma segura, texto enganoso      | O segundo envio recebe `409 email_taken` (gasta outra vaga do `signup_ip`) e só então mostra "Ir para o login". Nada se perde (a conta existe), mas no cadastro o próximo passo certo é entrar, como o próprio plano diz (Solução 8, passo 4). Um texto do cadastro ("Sua conta foi criada, mas não foi possível guardar a sessão neste aparelho. Entre com seu e-mail e senha.") + o link do login resolveriam.                                                                                                                                                                                                                                                                                                                                                 |
| 12  | `terms_outdated` e reenvio com a caixa ainda marcada                                                                                                                                   | falha de forma segura                      | Repete o `409` (e conta no `signup_ip`) até atualizar o app; é o Em aberto 6, testado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 13  | Sem rede / `503` / `429` no cadastro                                                                                                                                                   | trata                                      | Mesmo `useSubmit` do login; `429` com `Retry-After: 720` testado no cadastro; rede e `503` testados no login (mesmo hook).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 14  | Senha nos limites (7, 8, 128, 129); e-mail com maiúsculas e espaços                                                                                                                    | trata                                      | `signupRequestSchema` (mesmo da API); testes com 7 e 129 e corpo normalizado (`field-errors.test.ts`, "posts the normalized body").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 15  | Ramo web do `pointAt` (foco no primeiro cartão / na caixa)                                                                                                                             | não testado                                | O preset é iOS; o ramo `Platform.OS === "web"` só tem o teste manual. Um teste com `Platform.OS` trocado e espião em `focus` do `Pressable` fecharia isso.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 16  | Web, grupo de rádio: setas                                                                                                                                                             | não trata (padrão ARIA incompleto)         | Cada cartão é uma parada de Tab e as setas não mudam a escolha. Funciona com Tab + Enter; padrão "roving tabindex" fica para depois.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 17  | Privacidade (2.6, 13)                                                                                                                                                                  | trata                                      | Nada em `console` (espião em erro e sucesso), caminho sem parâmetros, e-mail não vai para o login pela URL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 18  | Histórico do navegador ("avançar") depois da troca                                                                                                                                     | fora de escopo (0012), registrado          | Contrato limitado à pilha do app, como planejado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                               | Agora ou depois                                                                                                                                                                       |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 7    | (a) `/terms` sem saída quando aberto direto ou quando a sessão termina com ele aberto (Edges 6 e 7): botão/link "Voltar" que faz `router.back()` se `canGoBack()` e senão `router.replace("/")` (o guarda decide o grupo), ou âncora equivalente; (b) espaço na caixa e nos cartões no web (Edge 1); (c) texto próprio do `storeFailed` no cadastro (Edge 11).                    | (a) e (b) **agora**: introduzidos por este PR, baratos, e (b) é promessa explícita do plano e do teste manual. (c) depois: raro (falha de escrita no SecureStore/IndexedDB) e seguro. |
| Modelagem / design              | 8    | O `reset` depende de detalhe interno do roteador da SDK 58 (payload completo; estado aninhado parcial completado pelo `createSeededNavigationState`) e o `null` + `key` faz metade do trabalho de forma independente, o que esconde falhas do `reset` (Edge 2). Falta: um teste-canário (abaixo) e um aviso em `__DEV__` quando `getState()` vier `undefined` (Edge 4).           | Canário **agora** (em Testes). Aviso em `__DEV__` depois (o ramo é inalcançável hoje).                                                                                                |
| Legibilidade                    | 9    | `APP_AT_HOME` com tipo `Omit<Route<string>, "key"> & { state: PartialState<…> }` é preciso mas pesado; um comentário de uma linha dizendo por que `key` falta ("o roteador cunha uma nova") ajudaria. O resto (outcomes nomeados, `SCREEN_ORDER`, comentários de motivo) está claro.                                                                                              | Depois.                                                                                                                                                                               |
| Testes                          | 7    | (a) **teste que distingue o `reset` do `null`** (provado na sonda): entrado como A em `/terms`, `signIn(SHIPPER_SESSION)` → `toHavePathname("/")`, `canGoBack()` falso, tela do embarcador; sem ele, uma regressão do desvio 1 passa verde; (b) testes dos Edges 6 e 7 junto com a correção; (c) ramo web do `pointAt` (Edge 15); (d) `termsVersionLabel` com versão ≠ `"draft"`. | (a) e (b) **agora**. (c) e (d) depois (o manual cobre (c); (d) é trivial e só muda no 0023).                                                                                          |
| Escalabilidade                  | 8    | O beco dos Edges 6–7 vale para toda rota fora dos grupos: o 0013 traz `/reset-password` e `/verify-email`, abertas **sempre** direto por link de e-mail. A correção deve ser genérica (componente/opção de cabeçalho reusável para rotas fora dos grupos), não só na tela de termos. `useAuthSubmit` e `form-submit-context` já servem ao 0013.                                   | A correção da `/terms` **agora**; deixá-la reusável é barato e evita repetir no 0013.                                                                                                 |
| Segurança / privacidade         | 9    | Nada vaza para URL ou log (testado). Resta: se o `reset` for recusado, rotas da raiz de A continuam com B (Edges 4–5; hoje só `/terms`, sem dado de conta) — coberto pelo canário; e o "avançar" do navegador, já atribuído ao 0012.                                                                                                                                              | Canário agora (mesmo item de Testes); o resto no 0012.                                                                                                                                |
| Manutenibilidade                | 8    | Fazer os quatro commits do plano; registrar no comentário do `AccountStack` (ou na STACK.md) que, ao atualizar a SDK, o teste-canário é o que confere o `RESET`; acessibilidade de teclado do web concentrada nos dois componentes (`CheckboxField`, `RoleChoice`) para não divergir.                                                                                             | Commits **agora** (formato do PR). Nota de atualização de SDK depois (o canário já falha sozinho).                                                                                    |
| Documentação                    | 8    | (a) "Implementação": corrigir "abaixo do corte" (1.337 > ~1.300, ~3% acima) e registrar a decisão; (b) Solução 5, Plano de testes manual e STACK.md não devem prometer espaço enquanto o código não tratar (ou corrigir o código, item de Corretude); (c) o desvio 1 deve citar o teste que prova o `reset`.                                                                      | **Agora**, junto com os itens de código.                                                                                                                                              |

**Itens "agora"** (consolidados):

1. `/terms` sem beco: saída visível quando `router.canGoBack()` é falso (`router.replace("/")`, o
   guarda escolhe o grupo), reusável pelas rotas do 0013; testes: `initialUrl: "/terms"` com e sem
   sessão, e `endSession` com `/terms` aberto → chega ao login com o aviso.
2. Espaço marca a caixa e escolhe o cartão no web (`onKeyDown` só no web, com `preventDefault`).
3. Teste-canário do desvio 1: troca de conta com `/terms` aberto → `/`, sem "voltar".
4. Os quatro commits do plano.
5. Documentação: tamanho real vs. corte, espaço no web, desvio 1 citando o teste.

## Testes manuais
