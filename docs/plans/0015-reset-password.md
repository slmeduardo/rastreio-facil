# 0015 — Contas (app): nova senha (tela do link de reset e módulo das telas de link)

- **Status:** commitado
- **Branch:** feat/reset-password (empilhada sobre `feat/email-links`, o 0014; o PR aponta para ela
  até o 0014 entrar na `main`)
- **Regras:** 3 (recuperação de senha por e-mail; sair é sair), 11 (limites de tentativas: `429` com
  `Retry-After`, nenhuma repetição automática), 2.6 e 13 (o token nunca vai para URL, log ou outra
  conta; nada de uma conta aparece para outra), 1 (site e app com o mesmo código). Contratos
  herdados: "Contrato das telas com token", itens 4 e 5 (STACK.md; planos 0005 e 0006); "Desenho
  revisado para o 0015" do plano 0014 (seções A, B, D e E), com os achados das seis lentes já
  aceitos lá; itens da Auditoria do 0014 adiados para cá.

## Objetivo

Quem esqueceu a senha e recebeu o link por e-mail consegue, pelo site, **criar uma senha nova e
entrar na conta** sem passar pelo login:

- **O link abre uma tela de verdade.** Hoje `/reset-password` cai na página "não encontrada". Passa
  a mostrar "Nova senha", com um campo só, "Mostrar senha", a ajuda "De 8 a 128 caracteres." e o
  botão "Salvar nova senha". Ao salvar, a pessoa já entra na conta, e a tela inicial mostra "Você
  entrou como {e-mail}", com o e-mail **inteiro** da conta do link. É a pista contra um link
  repassado por outra pessoa (0014, security-privacy 2, mínimo).
- **Cada problema do link tem uma saída clara, sem gastar nada.** Link ausente (recarregou a
  página, ou abriu `/reset-password` sem o link), link cortado pelo cliente de e-mail, link já usado
  ou vencido: cada caso tem o seu texto e um caminho para o início. Nenhum desses estados manda
  pedido à API. A tela só manda a senha quando a pessoa toca em "Salvar nova senha" (contrato,
  item 4).
- **Quem já está entrado sabe o que vai acontecer.** Entrado como A e abrindo o link de B, a tela
  avisa "Você está conectado como a…@example.com. Ao salvar a nova senha, você entra na conta deste
  link.". Depois do `200`, B entra e o token de A é revogado na API (0014, Solução 4.2).
- **Um link novo nunca usa a senha digitada para o anterior, e a troca não passa por rotina.** Se
  outro link chega à mesma aba com a tela aberta, o campo de senha volta vazio e aparece, em
  destaque de alerta, "O link desta página mudou. Só crie a senha se você acabou de abrir outro link
  do nosso e-mail."
- **Senha trocada encerra o fluxo.** Se o envio do link anterior termina com sucesso depois que um
  link novo chegou, a pessoa vai para a tela inicial com o e-mail inteiro da conta trocada. A tela
  não pede para criar a senha de novo, e o link novo fica guardado sem ser gasto.
- **Limite de tentativas respeitado:** um `429` quer dizer que o link não vale (a API só conta
  tokens inválidos). A tela trata como link inválido, mostra quanto esperar e não deixa reenviar o
  mesmo link. Um `503` ou a falta de rede mantêm o link para tentar de novo.

**Como saberemos que deu certo:** `pnpm check` verde com os testes do "Plano de testes" (os dois
projetos jest). À mão, no `pnpm web` com `MAIL_TRANSPORT=console`, o link do log abre a tela, a
senha nova funciona no login seguinte e o mesmo link, aberto de novo, diz "Este link não vale
mais…" (Testes manuais).

## Fora de escopo

- **Tela "Esqueci a senha"** (`/forgot-password`, espera de 60 s depois do `202`,
  `use-resend-cooldown.ts`, `authApi.requestPasswordReset`, "Esqueci a senha" no login e no
  `409 email_taken` do cadastro): **0016** (ver "Divisão"). O desenho é o da seção C do "Desenho
  revisado para o 0015" do plano 0014, sem mudança.
- **"Pedir um novo link" no `LinkProblem`** (props `requestHref` e `canRequestNew`, com os testes):
  **0016**, que é quem cria a rota `/forgot-password`. Até lá, os textos dizem "peça um novo" sem o
  link (Em aberto 2).
- **Movidos para o 0016 na consolidação** (ver "Divisão"): `BOOT_FILES` por glob no
  `entry.test.ts` (Auditoria do 0014, Notas, Testes (b)); o teste "duas abas com troca de senha" do
  `app-root.test.tsx` (0014, Solução 4.1; testability 5 do 0014); `FormAlert` com `tone`; a nota da
  "Captura do token" sobre a query descartada e o `pathname` exato (Auditoria do 0014, Edges 10 e
  11).
- **`/verify-email`**, minha conta e excluir conta: **0017**. Eles reusam `useLinkToken`,
  `LinkProblem` e `link-messages.ts` deste plano e aplicam o contrato do `401` da Solução 5.
- **Mostrar a conta do link antes de usá-lo** (`POST /auth/password-reset/peek`): continua contrato
  do primeiro plano que pedir CPF ou chave Pix (hoje **0024**, carteira e saque), como decidido no
  0014 (Fora de escopo). O mínimo entra aqui: o e-mail da conta aparece depois do `200`.
- **Deep link no app nativo** (universal links / App Links): **0026**. No nativo, a tela só mostra o
  texto "Abra o link do e-mail no navegador do celular…".
- **`endedToken = previousToken` no `signInOnce`** (Auditoria do 0014, Edge case 8, "depois"): é uma
  falha segura e não muda nesta tela. Continua pendente, sem plano.
- **Trocar a senha estando entrado** e "sua senha foi alterada" por e-mail: fora do MVP (0005,
  decisão 7).

## Divisão

O 0014 estimou "esqueci a senha e nova senha" em ~1.300 linhas, no teto, e já registrou o corte
para o caso de passar: "Esqueci a senha" num plano próprio, porque a "Nova senha" sem a tela de
pedido continua útil (o link vem da API). Estimado de novo a partir do código atual, o conjunto
fica em **~1.800 linhas** de código e testes (as telas de login e cadastro com os testes delas
somam 415 e 550 linhas, e o 0014 passou 35 % da própria estimativa). Ficam dois planos, cada um
verde sozinho.

**Nova estimativa na consolidação.** Os achados aceitos somam ~+180 linhas ao 0015 (estado `done`
e `tooManyAttempts`, tabela de precedência com 24 linhas, testes do `replaced` em `StrictMode`, as
corridas com `200` e a saída com envio em andamento, o cabeçalho e o "sem link" do web), o que
levaria o 0015 a ~1.500. Sem renumerar, as peças que não dependem da tela foram para o 0016:

| Peça movida para o 0016                                                 | Linhas | Por que é separável                                                                           |
| ----------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| `BOOT_FILES` por glob (`LINK_SCREEN_FILES`, canário) no `entry.test.ts` | ~25    | Pendência da Auditoria do 0014. A lista à mão de hoje continua certa nesta entrega            |
| Teste "duas abas com troca de senha" (`app-root.test.tsx`)              | ~55    | Prova a adoção do 0014 (Solução 4.1), que já tem testes próprios; não usa esta tela           |
| `FormAlert tone`                                                        | ~28    | O aviso do link trocado passou a usar o tom de alerta (security-privacy 4); o 0016 usa `info` |
| `requestHref` e `canRequestNew` do `LinkProblem`, com os testes         | ~35    | Sem a rota `/forgot-password` a prop não tem quem a passe                                     |

| Plano    | Entrega                                                                                                                                                                                                                                                                     | Estimativa |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0015** | **Este plano.** Módulo das telas de link (`useLinkToken`, `LinkProblem`, `link-messages.ts`); tela "Nova senha" (`resetPasswordView`, e-mail mascarado, token trocado, `dismissTo`); `authApi.confirmPasswordReset`; `password-messages.ts`; contrato do `401` na STACK.md. | ~1.400     |
| 0016     | "Esqueci a senha": tela, `use-resend-cooldown.ts`, `authApi.requestPasswordReset`, "Esqueci a senha" no login e no `email_taken`, "Pedir um novo link" ligado no `LinkProblem` da nova senha; e as quatro peças acima.                                                      | ~750       |

O 0015 fica ~7 % acima do teto. As peças que sobram (máscara e aviso de "conectado como", corridas
com link novo, `429` como link inválido) são a segurança da própria tela e não saem sem deixar a
tela insegura entre os dois merges. Se a implementação passar de ~1.500 linhas, o implementador
para e avisa antes de abrir o PR.

**Renumeração** (`docs/MVP.md` já atualizado nesta etapa): nova senha **0015**; esqueci a senha
**0016**; confirmar e-mail, minha conta e excluir conta 0016 → **0017**; Pix 0017 → **0018**;
código 0018 → **0019**; rastreio no app 0019 → **0020**; pontos e mapa 0020 → **0021**; canhoto
0021 → **0022**; fechamento 0022 → **0023**; carteira 0023 → **0024**; rotinas 0024 → **0025**;
termos e lojas 0025 → **0026**. As citações na STACK.md e nos comentários de código são
renumeradas no commit de documentação deste plano (Solução 6), como nas divisões anteriores. A
consolidação não renumera nada.

Commits (cada um verde em lint, typecheck e nos dois projetos jest):

1. `feat(mobile): add the link screen module` (Solução 1).
2. `feat(mobile): add the new password screen` (Soluções 2 a 4).
3. `docs: describe the new password screen and renumber the plans` (Soluções 5 e 6).

## Solução

### 1. Módulo das telas de link (`src/links/`; 0014, Desenho A; componentização 1)

Arquivos **de tela**, não de boot: podem usar React e `components/`, e nenhum arquivo de boot os
importa (0014, Solução 2). Nesta entrega, a lista `BOOT_FILES` do `entry.test.ts` continua à mão
(o glob vai para o 0016). Os arquivos novos não entram nela, e um arquivo de boot que os
importasse já falha, porque eles não estão em `BOOT_ALLOWED_IMPORTS`.

**`src/links/use-link-token.ts`**

```ts
export type LinkToken =
  | { kind: "none" }
  | { kind: "malformed"; raw: string }
  | { kind: "ready"; token: string };
/** Pure: the token kept for a path, classified with `opaqueTokenSchema`. */
export function classifyLinkToken(raw: string | null): LinkToken;
/** `replaced`: this mount already saw another token for the path (a new link arrived). */
export function useLinkToken(
  path: LinkTokenPath,
  store?: LinkTokenStore, // default `linkTokens`
): { link: LinkToken; replaced: boolean };
/** Forgets the path only if it still holds `token` (a newer link is never dropped). */
export function forgetIfCurrent(store: LinkTokenStore, path: LinkTokenPath, token: string): void;
```

- `useSyncExternalStore(store.subscribe, () => store.get(path))` lê o valor cru (uma `string`
  estável). `classifyLinkToken` devolve `ready` quando o `opaqueTokenSchema` aceita, `malformed`
  com o texto cru quando não (o `%` inválido do 0014, Em aberto 4, cai aqui) e `none` para `null`.
- O `raw` do `malformed` só existe para a tela saber que **chegou outro** valor (Solução 2). Ele não
  é desenhado, logado nem enviado.
- `replaced`: uma ref guarda o último valor **não nulo** visto nesta montagem. Fica `true` quando
  chega um valor não nulo diferente dele e continua `true` até a tela desmontar (inclusive depois de
  um `forget`). A transição de `null` para o primeiro token (tela aberta sem link e o link chega
  depois; testability 4 do 0014) **não** conta como troca, nem o mesmo token reaberto depois de um
  `forget` (o link inválido aberto de novo). Um token **diferente** depois de um "inválido" conta. O
  cálculo é feito no render, sem efeito, para que o aviso e o formulário novo apareçam no mesmo
  render. A regra é idempotente, então aguenta o render duplo do `StrictMode` (testado).
- `forgetIfCurrent`: a tela chama esta função em vez de `store.forget`, porque a resposta de um
  token antigo pode chegar depois de um link novo (Solução 2, "corrida").

**`src/links/link-messages.ts`** (funções e constantes puras; 0014, Desenho A; testability 3 do
0014). É o dono dos textos: os testes literais ficam no `link-messages.test.ts`.

| Nome                     | Texto                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noLinkMessage("web")`   | "Não encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página não basta). Se ele venceu, peça outro."          |
| `noLinkMessage(outro)`   | "Abra o link do e-mail no navegador do celular. Depois, entre no app com a senha nova." (`ios`, `android` e `undefined`)                                |
| `LINK_MALFORMED_MESSAGE` | "O link veio incompleto. Abra o link inteiro do e-mail ou peça um novo."                                                                                |
| `LINK_INVALID_MESSAGE`   | "Este link não vale mais: já foi usado, venceu ou veio incompleto. Peça um novo."                                                                       |
| `LINK_TOO_MANY_ATTEMPTS` | "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo." (override do `too_many_attempts`, com o `{wait}` do `messageForError`) |
| `LINK_REPLACED_MESSAGE`  | "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail." (security-privacy 4)                                   |

- **Uma fonte só para o texto do link inválido:** o `defaultMessage("invalid_token")` de
  `src/api/error-messages.ts` passa a devolver `LINK_INVALID_MESSAGE` (hoje o mesmo texto está
  escrito lá). Assim a tela e o texto padrão não divergem (Em aberto 5).

**`src/links/link-problem.tsx`**

```tsx
type LinkProblemProps = {
  kind: "none" | "malformed" | "invalid";
  platform: string | undefined; // `process.env.EXPO_OS`, a prop like `HomeContent`
  /** Replaces the text of `kind` (the `429` of the new password, with its wait). */
  message?: string;
};
```

- Desenha o texto (`type.body`, `colors.label`, `selectable`) e o `ExitToStart`. Não manda pedido
  nenhum e não toca no store: esquecer o token é decisão da tela.
- O texto vem de `message`, quando há, ou do `kind` (`none` pela plataforma).
- "Pedir um novo link" (`requestHref` e `canRequestNew`) entra no 0016, junto com a rota
  `/forgot-password` que o `typedRoutes` exige.

### 2. Tela "Nova senha" (`/reset-password`; 0014, Desenho B; contrato, itens 4 e 5; regras 3 e 11)

**Rota:** `src/app/reset-password.tsx` (arquivo fino) → `src/features/auth/reset-password-screen.tsx`.
`ResetPasswordScreen` lê `process.env.EXPO_OS` e o passa como `platform` para
`ResetPasswordContent`, como `HomeScreen` e `HomeContent` (testability 4). Os testes de tela
renderizam `ResetPasswordContent` com `"web"` e com `"ios"`. Em `route-names.ts`,
`RESET_PASSWORD_ROUTE = "reset-password"` (comentário: "= `RESET_PASSWORD_PATH` sem a `/`"). No
`RootNavigator`, `<Stack.Screen name={RESET_PASSWORD_ROUTE} options={{ headerShown: true }} />`, ao
lado de `terms`. Título "Nova senha" (`Stack.Title`).

**Estado da tela (`src/features/auth/reset-password-view.ts`; smells 2 do 0014).** Função pura, sem
React:

```ts
export type ResetOutcome =
  | { kind: "signedIn" }
  | { kind: "storeFailed" }
  | { kind: "invalid" | "incomplete"; token: string }
  | { kind: "tooManyAttempts"; token: string; message: string };
export type ResetPasswordView =
  | { kind: "done" }
  | { kind: "storeFailed" }
  | { kind: "noLink" }
  | { kind: "incomplete" }
  | { kind: "invalid"; message: string | null }
  | { kind: "form"; token: string; signedInAs: string | null; replaced: boolean };
export function resetPasswordView(input: {
  link: LinkToken;
  replaced: boolean;
  outcome: ResetOutcome | null;
  signedInEmail: string | null;
}): ResetPasswordView;
```

Precedência, nesta ordem:

1. **Senha trocada encerra o fluxo** (security-privacy 1): `outcome` `signedIn` → `done`;
   `storeFailed` → `storeFailed`. Valem com **qualquer** link, inclusive um token novo que chegou
   durante o envio, porque a senha já mudou na API (e a API apaga os outros tokens de reset do mesmo
   usuário, `email-token.service.ts:102-121`). O `storeFailed` segue a mesma regra do `signedIn`
   (Em aberto 11).
2. **`outcome` do link** (`invalid`, `incomplete`, `tooManyAttempts`) guarda o token que o produziu
   e vale só enquanto o link atual é `none` (o token foi esquecido) ou `ready` com o **mesmo**
   token. Um `ready` com outro token **ou um `malformed`** (que não tem `token`) torna o `outcome`
   velho, e ele é ignorado sem efeito para limpá-lo (testability 3; Em aberto 3). `invalid` →
   `{ kind: "invalid", message: null }`; `tooManyAttempts` → `{ kind: "invalid", message }`;
   `incomplete` → `incomplete`.
3. `link.kind === "none"` → `noLink`.
4. `link.kind === "malformed"` → `incomplete`.
5. `ready` → `form`, com `signedInAs = signedInEmail === null ? null : maskEmail(signedInEmail)` e
   o `replaced` do hook.

A tela só faz `switch (view.kind)` e guarda o `outcome` num `useState` **acima** do `key` do
formulário. `noLink` desenha `LinkProblem kind="none"`, `incomplete` desenha `kind="malformed"` e
`invalid` desenha `kind="invalid"` com o `message`. `storeFailed` desenha "Sua senha foi trocada,
mas não foi possível guardar a sessão neste aparelho. Entre com a senha nova." (`FormAlert`), o
link "Ir para o login" (`<Link href="/login" replace>`; se a aba ainda estiver entrada, o guarda
manda para `/`) e o `ExitToStart`. `done` não desenha nada (`null`), e um efeito em
`view.kind === "done"` chama `router.dismissTo("/")`.

**Formulário (`ResetPasswordForm`, no mesmo arquivo da tela, montado com `key={view.token}`).**

- Por que `key`: um token novo **remonta** o formulário. Senha, erros de campo, erro geral e o
  estado de envio voltam a zero por construção, sem efeito que possa rodar depois de um toque
  (security-privacy 3 do 0014). Com `replaced`, o `FormAlert` (tom padrão, de alerta; security-privacy
  4) mostra `LINK_REPLACED_MESSAGE` acima do campo.
- Texto: "Crie uma nova senha para a sua conta." Com `signedInAs`, um segundo parágrafo diz "Você
  está conectado como {signedInAs}. Ao salvar a nova senha, você entra na conta deste link."
  (security-privacy 4 do 0014: mascarado).
- `PasswordField` com o rótulo "Nova senha", `autoComplete="new-password"`,
  `textContentType="newPassword"`, `passwordRules` (8 a 128), `description` "De 8 a 128
  caracteres." e `disabled={busy}`. `SubmitButton` "Salvar nova senha" / "Salvando…", com
  `disabled={coolingDown}`. Depois vem o `ExitToStart`. Não há campo de usuário (0014, Em aberto
  6).
- **Envio só no toque** (contrato, item 4): `passwordResetConfirmSchema.safeParse({ token, password
  })`. Se falhar, o erro do campo vem de `resetPasswordFieldMessages` (`{ password:
  newPasswordMessage }`, declarado na tela; smells 7 do 0014), o foco vai para o campo e nada sai.
  Se passar, `submitAndSignIn(() => authApi.confirmPasswordReset(api, parsed.data))`.
- **Resultados** (o `useAuthSubmit` já grava a sessão dentro do envio; contrato, item 5):

  | Resultado                          | Tela                                                                                                                                                                                      | Token                             |
  | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
  | `signedIn` (`200`)                 | `onOutcome({ kind: "signedIn" })` → `done` → `dismissTo("/")`. A home mostra "Você entrou como {e-mail}".                                                                                 | `forgetIfCurrent`                 |
  | `storeFailed`                      | `onOutcome({ kind: "storeFailed" })`                                                                                                                                                      | `forgetIfCurrent`                 |
  | `400 invalid_token`                | `onOutcome({ kind: "invalid", token })`                                                                                                                                                   | `forgetIfCurrent`                 |
  | `400 invalid_body` com `token`     | `onOutcome({ kind: "incomplete", token })`                                                                                                                                                | mantém (é o mesmo texto quebrado) |
  | `400 invalid_body` com `password`  | erro do campo (`newPasswordMessage(null)` = "Confira a senha.")                                                                                                                           | mantém                            |
  | `429` (security-privacy 3)         | `onOutcome({ kind: "tooManyAttempts", token, message: messageForError(error, { too_many_attempts: LINK_TOO_MANY_ATTEMPTS }) })`: link inválido com a espera, sem formulário e sem reenvio | `forgetIfCurrent`                 |
  | `503`, rede, inesperado            | `messageForError(error)` (texto padrão); `503` desliga por `max(Retry-After, 1)` s                                                                                                        | mantém                            |
  | `skipped` (duplo toque, esperando) | nada                                                                                                                                                                                      | mantém                            |

  Por que o `429` é link inválido: no `confirm`, o `throttle.hit("reset_confirm_ip")` só roda em
  `refuseToken`, ou seja, com token desconhecido, vencido ou perdido
  (`password-reset.service.ts:104-107` e `:118-146`). Um token válido nunca passa pelo limite. Então
  reenviar o mesmo token depois da espera sempre falharia e gastaria mais uma das 30 vagas do IP,
  que é compartilhado por quem está na mesma rede (regra 11; achado 2 do 0004). A senha digitada
  fica em todo erro que mantém o formulário.
- **Corrida com um link novo** (Em aberto 6): se o token muda com um pedido em andamento, o
  formulário antigo desmonta. Depois de desmontar, o `useSubmit` só deixa de atualizar o próprio
  estado e **devolve** o resultado (`use-submit.ts:72-75`). O handler do formulário antigo continua
  rodando (`onOutcome`, `forgetIfCurrent`), e isso é inofensivo: um `invalid`, `incomplete` ou
  `tooManyAttempts` traz o token antigo e é ignorado pela precedência, e o `forgetIfCurrent` nunca
  esquece o link novo. Um `signedIn` ou `storeFailed` encerra o fluxo **de propósito**
  (security-privacy 1): a aba entra na conta do link antigo (o `signIn` roda dentro do envio, e foi
  a senha que a pessoa de fato enviou), a tela vai para `done` → `dismissTo("/")`, a home mostra o
  e-mail **inteiro** dessa conta, e o token novo fica no store sem ser gasto. Se os dois links são
  da mesma conta, a API já apagou o token novo, e reabri-lo mostra "Este link não vale mais…". A
  tela nunca pede para criar a senha de novo depois de uma troca que já aconteceu.
- **Sair com o envio em andamento** (security-privacy 5): "Ir para o início" desmonta a tela. Se o
  `200` chegar depois, o `signIn` acontece mesmo assim (troca A por B e revoga A), o
  `forgetIfCurrent` esquece o token, e o `AccountStack` leva à home de B, que mostra o e-mail
  inteiro de B.
- **Saída depois do `200`:** `dismissTo("/")` troca a rota mesmo quando ela não está na pilha
  (0014, workaround, nota final). As três posições da pilha estão no "Plano de testes". Com A
  entrada e (app) embaixo, o `AccountStack` já despacha o `RESET` para (app) em `index` quando o
  `user.id` muda. O `dismissTo` que vier depois não acha nada para mudar, e o resultado é o mesmo:
  `/` sem nada para voltar.
- Nenhum log, nenhum `console`. O token não vai para `params`, `href` nem estado de navegação
  (testado, testability 9).

### 3. `maskEmail` e `password-messages.ts`

- `src/features/auth/mask-email.ts`: `maskEmail("ana@example.com") === "a…@example.com"`. Mantém o
  primeiro caractere da parte local, o `…` e o domínio inteiro (0014, Em aberto 7). Uma parte local
  de um caractere também vira `x…@` (não revela o tamanho). Um texto sem `@` vira `…` (não acontece
  com um `AuthUser`, porque o `emailSchema` exige `@`; é só defesa).
- `src/features/auth/password-messages.ts`: `newPasswordMessage` (o corpo de hoje de
  `signupFieldMessages.password`: `null` → "Confira a senha.", `too_big` → "pode ter no máximo
  128", o resto → "precisa ter pelo menos 8"). O `signup-field-messages.ts` passa a usar a função.
  Os textos do cadastro não mudam, e os testes dele continuam iguais.

### 4. API do app (0014, Desenho D)

- `src/api/auth-api.ts`: `confirmPasswordReset(api, body: PasswordResetConfirm)` →
  `POST /auth/password-reset/confirm`, `response: authResponseSchema`, `auth: false`. O
  `requestPasswordReset` fica para o 0016. Comentário da linha 11: "Plans 0010-0017 append theirs".
- `FormAlert` não muda nesta entrega (o `tone` foi para o 0016, ver "Divisão").

### 5. Contrato do `401` de uma ação autenticada (Auditoria do 0014, Edge case 6; security-privacy 2)

Só documentação. Esta tela não usa sessão (`auth: false`). Na STACK.md, em "`session-store`", o
contrato abaixo, que o 0017 aplica:

> Um `401` de uma ação autenticada **não** quer dizer que a aba saiu. O `handleExpiredToken` pode
> estar adotando a sessão mais nova de outra aba, e o escopo só aborta depois de duas leituras do
> armazenamento, ou seja, depois que a tela já recebeu o `401` (o cliente não repete). Por isso:
>
> 1. **Todo `401`** de uma ação autenticada mostra "Não foi possível concluir. Tente de novo." e
>    nunca "Sua sessão terminou". A tela não lê `scope.signal` para escolher o texto. O fim da
>    sessão tem dono: o guarda, com o aviso `session_expired` no login.
> 2. **Uma ação autenticada que envia dados digitados só existe dentro de `(app)`**, onde o
>    `AccountStack` remonta a tela quando o `user.id` muda. Uma tela fora de `(app)`
>    (`/reset-password`, `/verify-email`, `/terms`) que tenha ação autenticada guarda o `user.id` da
>    montagem e descarta o formulário quando ele muda (formulário com `key={user.id}`), para que o
>    toque seguinte nunca envie para a conta adotada o que foi digitado para a anterior (regra 13).
> 3. O teste dessa tela usa o store real (`renderWithAuth` com `{ tabs: true }`) e não um escopo
>    falso, para pegar a ordem dos `await`.

### 6. Documentação

- STACK.md, "App": a linha de abertura (0015 = nova senha; 0016 = esqueci a senha; 0017 =
  confirmar e-mail e minha conta). Em "Rotas": `/reset-password` com `RESET_PASSWORD_ROUTE`,
  `headerShown` e saída por `dismissTo("/")`. Uma linha nova **"Telas de link"**: `useLinkToken`
  (`replaced`, `forgetIfCurrent`), `LinkProblem` (`platform` e `message` como prop) e
  `link-messages.ts`; a regra "senha trocada encerra o fluxo" e "`429` do `confirm` = link
  inválido".
- STACK.md, "`session-store`": o contrato da Solução 5. Em "Rotas" ou "Tela inicial": **toda tela
  inicial por papel mantém a linha "Você entrou como {e-mail}" (inteiro)** até o contrato do `peek`
  ser cumprido (0014, Desenho B; plano 0024).
- STACK.md, "Formulários": a nova senha com `new-password`/`newPassword` e `passwordRules`, como o
  cadastro; `password-messages.ts`.
- STACK.md, "Captura do token": a linha longa apontada pela Auditoria do 0014 (Completude, S5) é
  quebrada. A nota das Edges 10 e 11 vai com o 0016.
- STACK.md e comentários de código: citações de 0016 a 0025 renumeradas (ver "Divisão"). Os
  comentários que citam "the new password of plan 0015" (`use-auth-submit.ts`, `password-field.tsx`,
  `field-errors.ts`) continuam certos. `root-navigator.tsx` e `exit-to-start.tsx` passam a citar
  0015 e 0017. `auth-api.ts:11` vira "0010-0017". `session-store.ts` e `local-data.ts` são conferidos
  à mão (o `grep` lista, mas o dono de cada citação é conferido um por um).
- `docs/MVP.md`: já atualizado nesta etapa (a linha do 0016 cita as peças movidas).

## Arquivos

| Arquivo                                                               | Criar / alterar | O quê                                                                                                                           | Linhas |
| --------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `apps/mobile/src/links/use-link-token.ts`                             | criar           | `LinkToken`, `classifyLinkToken`, `useLinkToken` (`replaced`), `forgetIfCurrent`                                                | 50     |
| `apps/mobile/src/links/use-link-token.test.tsx`                       | criar           | classificação (`it.each`), hook com store próprio (`renderHook`, sem wrapper e com `StrictMode`), `replaced`, `forgetIfCurrent` | 140    |
| `apps/mobile/src/links/link-messages.ts`                              | criar           | `noLinkMessage(platform)` e as constantes                                                                                       | 35     |
| `apps/mobile/src/links/link-messages.test.ts`                         | criar           | os textos literais (dono); `noLinkMessage` com `it.each(["web", "ios", "android", undefined])`                                  | 30     |
| `apps/mobile/src/links/link-problem.tsx`                              | criar           | texto por `kind` ou `message`, `ExitToStart`                                                                                    | 55     |
| `apps/mobile/src/links/link-problem.test.tsx`                         | criar           | três `kind` × plataforma; `message` substitui o texto; nenhum pedido                                                            | 70     |
| `apps/mobile/src/api/error-messages.ts`                               | alterar         | `invalid_token` → `LINK_INVALID_MESSAGE`                                                                                        | 3      |
| `apps/mobile/src/api/error-messages.test.ts`                          | alterar         | `invalid_token` comparado com `LINK_INVALID_MESSAGE` (não com o literal)                                                        | 3      |
| `apps/mobile/src/api/auth-api.ts`                                     | alterar         | `confirmPasswordReset`; comentário                                                                                              | 15     |
| `apps/mobile/src/features/auth/mask-email.ts`                         | criar           | `maskEmail`                                                                                                                     | 12     |
| `apps/mobile/src/features/auth/mask-email.test.ts`                    | criar           | `it.each` (normal, um caractere, sem `@`)                                                                                       | 20     |
| `apps/mobile/src/features/auth/password-messages.ts`                  | criar           | `newPasswordMessage`                                                                                                            | 18     |
| `apps/mobile/src/features/auth/signup-field-messages.ts`              | alterar         | usa `newPasswordMessage`                                                                                                        | −8     |
| `apps/mobile/src/features/auth/reset-password-view.ts`                | criar           | `ResetOutcome`, `ResetPasswordView`, `resetPasswordView`                                                                        | 65     |
| `apps/mobile/src/features/auth/reset-password-view.test.ts`           | criar           | precedência em 24 linhas (`it.each`), máscara, `replaced`                                                                       | 110    |
| `apps/mobile/src/features/auth/reset-password-screen.tsx`             | criar           | `ResetPasswordScreen`, `ResetPasswordContent` (`platform`, `switch`, efeito do `done`) e `ResetPasswordForm` com `key`          | 205    |
| `apps/mobile/src/features/auth/reset-password-screen.test.tsx`        | criar           | Plano de testes, tela                                                                                                           | 410    |
| `apps/mobile/src/test/link-capture.ts`                                | criar           | `captureLink(path, fragment)` sobre `linkTokens` (ambiente falso); registra o próprio `afterEach(forgetLinks)` (testability 7)  | 22     |
| `apps/mobile/src/app/reset-password.tsx`                              | criar           | rota fina                                                                                                                       | 2      |
| `apps/mobile/src/navigation/route-names.ts`                           | alterar         | `RESET_PASSWORD_ROUTE`                                                                                                          | 3      |
| `apps/mobile/src/navigation/root-navigator.tsx`                       | alterar         | `Stack.Screen` com `headerShown`; comentário                                                                                    | 3      |
| `apps/mobile/src/navigation/app-root.test.tsx`                        | alterar         | rota pela constante e cabeçalho; entrado como A com o link de B; sair com o envio em andamento                                  | 135    |
| `apps/mobile/src/navigation/exit-to-start.tsx` e outros (comentários) | alterar         | renumeração (Solução 6)                                                                                                         | ~30    |
| `docs/STACK.md`                                                       | alterar         | Soluções 5 e 6                                                                                                                  | ~50    |
| **Total**                                                             |                 | código ~480, testes ~920 (código e testes ~1.400); comentários e docs ~80                                                       | ~1.480 |

## Plano de testes

Os testes de tela rodam no projeto jest `native`, onde `process.env.EXPO_OS` é `ios`. Por isso a
tela recebe `platform` como prop (`ResetPasswordContent`), e o "sem link" é provado com `"web"` e
com `"ios"`. Pela rota (`app-root.test.tsx`), a tela mostra o texto do celular. Um
`reset-password-screen.web.test.tsx` com `renderRouter` fica fora: ainda não há teste de tela no
projeto `web` (testability 4).

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Teste                                        | Tipo       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------- |
| `classifyLinkToken`: `null` → `none`; 43 caracteres válidos → `ready`; 42 caracteres, `%E0%A4%A` cru, espaço → `malformed` com o `raw`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `use-link-token.test.tsx` (`it.each`)        | unit       |
| `useLinkToken` com store próprio, `it.each` sobre dois wrappers (nenhum e `StrictMode`; testability 10): sem token → `none`; `capture` de X dentro de `act` → `ready` sem `replaced`; X → `forget` → X de novo → `replaced` continua `false`; X → Y → `replaced` `true`; depois `forget` → `none` com `replaced` ainda `true`; `unmount` e um `renderHook` novo com Y → `false` (testability 2)                                                                                                                                                                                                                                                       | `use-link-token.test.tsx` (`renderHook`)     | unit       |
| `forgetIfCurrent`: esquece quando o token bate; não esquece quando o caminho tem outro token                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `use-link-token.test.tsx`                    | unit       |
| Textos dos links com o literal (o dono é o `link-messages.ts`); `noLinkMessage`: o texto do web para `"web"` e o do celular para `"ios"`, `"android"` e `undefined`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `link-messages.test.ts` (`it.each`)          | unit       |
| `LinkProblem`: cada `kind` mostra o seu texto, com o `none` pela plataforma (`"web"` e `"ios"`); `message` substitui o texto do `kind`; "Ir para o início" aparece sem nada embaixo (dentro de `renderRouter` com uma rota de teste); nenhum pedido                                                                                                                                                                                                                                                                                                                                                                                                   | `link-problem.test.tsx`                      | componente |
| Uma fonte só: `messageForError` do `invalid_token` `toBe(LINK_INVALID_MESSAGE)` (importado, não o literal; testability 6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `error-messages.test.ts` (já existe)         | unit       |
| `resetPasswordView`, tabela inteira (testability 3): `outcome` ∈ {`null`, `invalid`, `incomplete`, `storeFailed`} × link ∈ {`none`, `ready` com o mesmo token, `ready` com outro token, `malformed`} (16 linhas), mais `signedIn` e `tooManyAttempts` × os quatro links (8 linhas), cada uma com o resultado escrito. `signedIn` → `done` e `storeFailed` → `storeFailed` com qualquer link; `invalid`/`incomplete` com `malformed` ou outro token → o resultado do link; `tooManyAttempts` com o mesmo token → `invalid` com o `message`, com outro → `form`. Nas linhas `form`: `signedInEmail` `null` e e-mail (mascarado), e `replaced` repassado | `reset-password-view.test.ts` (`it.each`)    | unit       |
| `maskEmail`: `ana@example.com` → `a…@example.com`; `a@x.co` → `a…@x.co`; sem `@` → `…`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `mask-email.test.ts` (`it.each`)             | unit       |
| Contrato, item 4: nenhum `POST /auth/password-reset/confirm` ao montar, sem sessão **e** entrado, depois de `advance(60_000)` e de remontar (`http.callsTo`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `reset-password-screen.test.tsx`             | componente |
| "Sem link" por plataforma (testability 4): `platform="web"` → "Não encontramos o link nesta página…"; `"ios"` → "Abra o link do e-mail no navegador do celular…"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `reset-password-screen.test.tsx` (`it.each`) | componente |
| Tela aberta sem token mostra o "sem link"; `captureLink` dentro de `act` → formulário, sem aviso de link novo e sem pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `reset-password-screen.test.tsx`             | componente |
| Token trocado (security-privacy 3 do 0014; security-privacy 4): senha digitada, outro token capturado → campo vazio, "O link desta página mudou…" com papel `alert`, nenhum pedido; tocar "Salvar" com a senha nova manda o token **novo**; `expect(screen).toHaveSearchParams({})` e o estado de navegação serializado sem nenhum dos dois tokens (testability 9)                                                                                                                                                                                                                                                                                    | `reset-password-screen.test.tsx`             | componente |
| Validação local (regra 11, não gasta tentativa): senha de 7 caracteres → "A senha precisa ter pelo menos 8 caracteres.", foco no campo, nenhum pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `reset-password-screen.test.tsx`             | componente |
| Regra 3, `200` sem sessão: o corpo enviado é `{ token, password }`; a sessão é gravada; o caminho vira `/`; a home mostra "Você entrou como" com o e-mail **inteiro** de B; `linkTokens.get` → `null`; `toHaveSearchParams({})` e estado de navegação sem o token (testability 9)                                                                                                                                                                                                                                                                                                                                                                     | `reset-password-screen.test.tsx`             | componente |
| `dismissTo` nas três posições: aberta direto sem sessão; empurrada sobre o login (sem sessão); empurrada sobre a home entrada como a mesma conta. Nos três, depois do `200`, o caminho é `/` e `router.canGoBack()` é falso                                                                                                                                                                                                                                                                                                                                                                                                                           | `reset-password-screen.test.tsx` (`it.each`) | componente |
| `invalid_token` → texto do link inválido, `linkTokens.get` → `null`, sem formulário; depois, `captureLink` com o **mesmo** token (link reaberto; testability 2) → continua o texto do link inválido, sem formulário, e `http.callsTo(confirm)` tem um pedido só. `invalid_body` com `token` → "O link veio incompleto…" e o token fica; com `password` → "Confira a senha." no campo                                                                                                                                                                                                                                                                  | `reset-password-screen.test.tsx`             | componente |
| Regra 11, `429` com `Retry-After: 720` (security-privacy 3) → "Link inválido ou muitas tentativas. Tente de novo em 12 minutos ou peça um link novo.", sem formulário, `linkTokens.get` → `null`; depois de `advance(720_000)`, continua sem formulário e sem segundo `POST`                                                                                                                                                                                                                                                                                                                                                                          | `reset-password-screen.test.tsx`             | componente |
| `503` com `Retry-After: 2` e erro de rede → texto padrão, token mantido, senha mantida; o reenvio sai depois da espera                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `reset-password-screen.test.tsx` (`it.each`) | componente |
| Duplo toque → um pedido só                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `reset-password-screen.test.tsx`             | componente |
| `storeFailed` (gravação da sessão falha, `failWrite`): "Sua senha foi trocada, mas…", "Ir para o login" leva a `/login`, token esquecido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `reset-password-screen.test.tsx`             | componente |
| Corrida com `invalid_token`: pedido segurado (`"hold"`), outro token capturado, resposta `400 invalid_token` do pedido antigo → o formulário do token novo continua, e `linkTokens.get` devolve o token novo                                                                                                                                                                                                                                                                                                                                                                                                                                          | `reset-password-screen.test.tsx`             | componente |
| Corrida com `200` (security-privacy 1): pedido segurado, outro token capturado, o pedido antigo responde `200` → caminho `/`, a home mostra o e-mail **inteiro** da conta do link antigo, `linkTokens.get` devolve o token novo e há um `POST` só                                                                                                                                                                                                                                                                                                                                                                                                     | `reset-password-screen.test.tsx`             | componente |
| Regras 2.6 e 13: espiões em `console.*` sem chamada no fluxo inteiro (sucesso e erros)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `reset-password-screen.test.tsx`             | componente |
| Rota no caminho do `shared` (testability 1; componentização 4 do 0014): unit `"/" + RESET_PASSWORD_ROUTE === RESET_PASSWORD_PATH`; `renderWithAuth` com `initialUrl: RESET_PASSWORD_PATH` → a tela não é a "não encontrada". Cabeçalho: o implementador confirma primeiro se o título do `Stack.Title` aparece no `renderRouter`; se aparecer, verifica pelo papel `header` com o nome "Nova senha" ou `getAllByText("Nova senha")` com **dois** resultados (título e rótulo). Um `getByText("Nova senha")` sozinho não vale, porque o rótulo do campo o satisfaz                                                                                     | `app-root.test.tsx`                          | componente |
| Entrado como A (`DRIVER`, `ana@example.com`), link de B (`SHIPPER`) (security-privacy 1, 2 e 4 do 0014): aviso com `a…@example.com`; depois do `200` de B, `POST /auth/logout` com o `Authorization` de A, e responder `401` a ele mantém B; a home mostra o e-mail de B                                                                                                                                                                                                                                                                                                                                                                              | `app-root.test.tsx`                          | componente |
| Sair com o envio em andamento (security-privacy 5): entrado como A, link de B, senha digitada, pedido segurado, tocar "Ir para o início" → home de A; responder `200` → a home mostra o e-mail inteiro de B e `linkTokens.get` → `null`                                                                                                                                                                                                                                                                                                                                                                                                               | `app-root.test.tsx`                          | componente |

## Em aberto

Padrões escolhidos sob a aprovação antecipada do usuário (2026-12-04). Nenhum item `[A CONFIRMAR]`
novo das regras. Os itens 1 e 2 são padrões que o usuário pode reverter.

1. **Divisão em dois com renumeração** (0015 nova senha, ~1.400; 0016 esqueci a senha, ~750), pelo
   corte que o 0014 já tinha previsto, mais as quatro peças movidas na consolidação (ver
   "Divisão"). A alternativa, um PR de ~2.150 linhas, passa muito do teto. **Reversível pelo
   usuário.**
2. **Sem "Pedir um novo link" até o 0016.** Os textos já dizem "peça um novo" e ficam assim. Os
   dois PRs são empilhados, então o intervalo só existe entre um merge e outro. A alternativa seria
   trazer a rota `/forgot-password` vazia para cá, mas isso exporia uma tela pela metade.
   **Reversível pelo usuário.**
3. **Token trocado = formulário remontado por `key`**, e o `outcome` do link guarda o token que o
   produziu. Assim não há efeito de limpeza que possa rodar depois de um toque, e a precedência
   continua numa função pura. O `replaced` fica `true` até a tela desmontar.
4. **`maskEmail`**: primeiro caractere, `…` e domínio inteiro, inclusive para a parte local de um
   caractere (não revela o tamanho).
5. **Uma fonte só para o texto do link inválido** (`LINK_INVALID_MESSAGE`, usado também pelo
   `messageForError`). O `src/api/` passa a importar de `src/links/link-messages.ts`, que é puro e
   não é arquivo de boot.
6. **`200` de um link antigo depois de um link novo encerra o fluxo** (security-privacy 1): a aba
   entra na conta do link antigo, vai para `/` com o e-mail inteiro, e o token novo fica intacto no
   store. A alternativa, um estado próprio "Sua senha foi trocada pelo link anterior.", foi
   descartada: a home já mostra a conta, e é um estado a menos.
7. **Pendências da Auditoria do 0014 sem ligação com a tela vão para o 0016** (glob do
   `BOOT_FILES`, teste das duas abas, nota das Edges 10 e 11), para o 0015 ficar perto do teto.
8. **Aviso do link trocado com texto que pede para conferir a origem e tom de alerta** (o padrão do
   `FormAlert`, security-privacy 4). Com isso, o `FormAlert tone` não tem uso aqui e vai para o
   0016.
9. **Contrato do `401` de ação autenticada** (security-privacy 2): todo `401` mostra "Não foi
   possível concluir. Tente de novo."; ação autenticada com dados digitados só dentro de `(app)`,
   ou a tela guarda o `user.id` e descarta o formulário quando ele muda; teste com o store real. O
   texto é proposto aqui, e o 0017 aplica.
10. **`429` do `confirm` = link inválido** (security-privacy 3): esquece o token e mostra o
    `LinkProblem` com a espera, sem formulário.
11. **`storeFailed` também encerra o fluxo com qualquer link**, como o `signedIn`. É uma extensão do
    security-privacy 1 feita na consolidação: a senha já mudou, então pedir a senha de novo para um
    link que chegou durante o envio teria o mesmo problema. A alternativa (o `storeFailed` de um
    token velho é ignorado) mostraria o formulário do link novo depois de uma troca.

## Revisões do plano

(O desenho desta tela foi revisado pelas seis lentes dentro do plano 0014, seções "Desenho revisado
para o 0015" e "Revisões do plano", com todos os achados aceitos. Os achados que apontam para cá
estão citados na Solução pelo nome da lente e o número. Por isso, para o 0015 só rodaram **duas
lentes**, security-privacy e testability, dirigidas às decisões novas deste plano (Em aberto 2 a
9 da versão em rascunho). Todos os achados foram aceitos e consolidados em 2026-12-07.)

### Lente: security-privacy — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidência                                                                                                                                                                                                                               | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decisão                                                                                                                                                                                                                    |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **O `200` atrasado do link antigo (Em aberto 6) manda criar a senha de novo, quando ela já foi trocada.** Depois do `200`, o formulário do link novo aparece com "Abrimos um link novo. Crie a senha de novo." e "Ao salvar a nova senha, você entra na conta deste link.". A API, ao consumir um token de reset, apaga **todos** os outros tokens de reset do mesmo usuário. (a) Caso comum, os dois links são da mesma conta: o token novo já está morto, a pessoa digita de novo, recebe `invalid_token` e gasta uma vaga de `reset_confirm_ip` do IP. (b) Caso do 0014, security-privacy 3, em que uma página com acesso à janela navega para `#token=<do atacante>` durante o envio: a tela pede, com todas as letras, que a vítima crie uma senha na conta injetada, logo depois de ela ter trocado a própria. O remount por `key` impede reusar a senha **em silêncio**, mas o texto convida a pessoa a digitá-la de novo.                                                                                                                                                      | `apps/api/src/auth/email-token.service.ts:102-121` (`consume` apaga os outros tokens do mesmo usuário e propósito); `password-reset.service.ts:149-174`; plano, Solução 2 ("Corrida com um link novo") e Em aberto 6                    | Tratar o `signedIn` de um token que **não é mais o atual** como fim do fluxo, e não como "formulário novo": seguir pelo `done` (`dismissTo("/")`). A home mostra o e-mail **inteiro** da conta que acabou de ser trocada, e o token novo fica no store sem ser gasto (se a pessoa quiser, reabre o link). Para isso, o `setDone` precisa ficar na tela, acima do `key`, como o `onOutcome`. Outra opção é um estado `doneByPreviousLink`, sem formulário, com o texto "Sua senha foi trocada pelo link anterior." e o e-mail inteiro. Teste: a mesma "Corrida", com o pedido antigo respondendo `200` → caminho `/`, o e-mail inteiro da conta do link antigo na home, `linkTokens.get` com o token novo e nenhum segundo `POST`. | aceito → Solução 2 ("Precedência", item 1: `signedIn`/`storeFailed` encerram o fluxo com qualquer link; "Corrida com um link novo"); Em aberto 6 e 11; Plano de testes ("Corrida com `200`")                               |
| 2   | média | **O contrato do `401` com sessão adotada (Em aberto 9) depende de uma corrida que o código não garante, e fora do `AccountStack` o "botão ligado" envia os dados de uma conta como outra.** (a) O cliente chama `onSessionExpired` e devolve o `401` na mesma hora. O `handleExpiredTokenOnce` espera um `storage.read()` e só então pede a releitura, e o `applyStoredSession` espera outra leitura antes do `enter()` que aborta o escopo. Quando a tela recebe o `401`, `scope.signal.aborted` ainda é `false` justamente no caso da adoção, e a tela cai no ramo "escopo intacto". Se ela mostrar o texto padrão, aparece "Sua sessão terminou. Entre de novo." numa aba que continua entrada, que é o que o contrato queria evitar. (b) "A troca de conta, se houve, já remonta a tela pelo `AccountStack`" só vale dentro de `(app)`. `/reset-password`, `/verify-email` e `/terms` ficam fora dos grupos. Uma tela fora dele com ação autenticada e o botão ligado pega no toque seguinte o `accountScope()` da conta adotada (C) e envia o que foi digitado para A (regra 13). | `apps/mobile/src/api/client.ts:134-143`; `features/auth/session-store.ts:168-176`, `:221-247` e `:401-411`; `api/error-messages.ts:44-45`; `navigation/root-navigator.tsx:9-11` e `:21-30`; `navigation/account-stack.tsx:18-24`        | Reescrever o contrato sem ler o escopo no instante do `401`. Para **todo** `401` de uma ação autenticada, a tela mostra "Não foi possível concluir. Tente de novo." e nunca "Sua sessão terminou". O fim da sessão já tem dono, o guarda com o aviso `session_expired` do login. Escrever também que uma ação autenticada que envia dados digitados só existe dentro de `(app)`. Uma tela fora dele (o 0017, se `/verify-email` ganhar ação autenticada) guarda o `user.id` da montagem e descarta o formulário quando ele muda. O teste do 0017 usa o store real (`renderWithAuth`, `{ tabs: true }`) e não um escopo falso, para pegar a ordem dos `await`.                                                                     | aceito → Solução 5 (contrato reescrito para a STACK.md: todo `401` com o texto neutro; ação com dados digitados só em `(app)`, ou `user.id` guardado e formulário descartado; teste do 0017 com o store real); Em aberto 9 |
| 3   | média | **Um `429` no `confirm` quer dizer que o token já é inválido, e mesmo assim a tela guarda o token e, depois da espera, deixa reenviá-lo.** No serviço, um token válido nunca passa pelo limite: o `throttle.hit("reset_confirm_ip")` só roda em `refuseToken`, ou seja, com token desconhecido, vencido ou perdido. O reenvio que a tabela da Solução 2 e o Plano de testes pedem ("o reenvio usa o **mesmo** token") vai falhar sempre e gasta mais uma das 30 vagas do IP, compartilhado por quem está na mesma rede (regra 11; achado 2 do 0004, troca de turno). O Teste manual 6 também espera o `429` ao salvar com um link **válido**, o que não acontece: o link válido passa. Isto não está nas revisões do 0014.                                                                                                                                                                                                                                                                                                                                                             | `apps/api/src/auth/password-reset.service.ts:104-107` e `:118-146`; `auth.constants.ts:64` (`reset_confirm_ip`, 30 por 60 min); plano, Solução 2 (tabela, linha `429`), Plano de testes (linha do `Retry-After: 720`), Testes manuais 6 | Tratar o `429` do `confirm` como link inválido: `onOutcome({ kind: "invalid", token })` com `forgetIfCurrent`, e o `LinkProblem kind="invalid"` mostra o texto `LINK_TOO_MANY_ATTEMPTS` com o `{wait}`, sem formulário e sem reenvio. Outra opção, mínima, é manter o formulário, mas esquecer o token e não religar o botão. Teste: `429` → token esquecido e nenhum `POST` depois de `advance(720_000)`. Teste manual 6: depois de 30 tokens inválidos, um link **válido** salva (o IP compartilhado não bloqueia um link de verdade), e o 31º token inválido mostra o texto do `429`.                                                                                                                                          | aceito → Solução 2 (linha `429` da tabela e `tooManyAttempts`); Solução 1 (`LinkProblem.message`); Em aberto 10; Plano de testes (linha do `429`); Testes manuais 6 corrigido                                              |
| 4   | baixa | **O aviso do link trocado é o único sinal contra o 0014, security-privacy 3, e hoje parece rotina.** "Abrimos um link novo. Crie a senha de novo." manda seguir em frente, e o `tone="info"` (`colors.label`) o apresenta como informação neutra.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | plano, Solução 1 (`LINK_REPLACED_MESSAGE`), Solução 2 (formulário), Em aberto 8                                                                                                                                                         | Um texto que peça para conferir a origem, por exemplo "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail.". O `tone` pode continuar `info`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → Solução 1 (`LINK_REPLACED_MESSAGE` novo) e Solução 2 (aviso no tom padrão, de alerta); Em aberto 8 (`FormAlert tone` vai para o 0016)                                                                             |
| 5   | baixa | **"O `useSubmit` descarta o resultado (`mounted`)" não é o que o código faz.** Depois de desmontar, ele só deixa de atualizar o estado e **devolve** o resultado. O handler do formulário desmontado ainda roda `onOutcome`, `forgetIfCurrent` e `setDone`. Hoje isso é seguro, pela precedência e pelo `forgetIfCurrent`, mas a justificativa está errada. Falta também o caso "Ir para o início" com o envio em andamento: o `200` chega, o `signIn` troca A por B (revoga A) com a pessoa já na home de A, e o `AccountStack` leva à home de B.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `apps/mobile/src/hooks/use-submit.ts:72-75`; `features/auth/use-auth-submit.ts:37-46`; plano, Solução 2 ("Corrida com um link novo")                                                                                                    | Corrigir o texto: "o handler continua rodando, e a precedência e o `forgetIfCurrent` tornam isso inofensivo". Acrescentar ao Plano de testes: sair pelo `ExitToStart` com o pedido segurado e responder `200` → a home mostra o e-mail inteiro de B e `linkTokens.get` → `null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → Solução 2 ("Corrida com um link novo" com o texto corrigido; "Sair com o envio em andamento"); Plano de testes (linha em `app-root.test.tsx`)                                                                     |

Conferido e sem achado: o remount por `key` com o `outcome` marcado pelo token (Em aberto 3). Um `outcome` velho nunca vale para outro token, e um token esquecido e reaberto (o mesmo link de novo) mostra o mesmo resultado sem pedido. O `maskEmail` (Em aberto 4) não falha com `@` dentro de aspas nem com caractere não ASCII, porque o `emailSchema` só aceita `\x21-\x7E` e o `z.email()` (`packages/shared/src/auth.ts:24-32`). Também não revela o tamanho da parte local. O intervalo sem "Pedir um novo link" (Em aberto 2) não abre nada. O `src/api/` importa de `link-messages.ts`, que não é arquivo de boot (Em aberto 5). O glob de `BOOT_FILES` falha fechado (Em aberto 7). O `raw` do `malformed` não é desenhado, logado nem enviado.

### Lente: testability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Evidência                                                                                                                                                                                                                                            | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                                                                                       |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **O teste da rota pelo `headerShown` passa mesmo sem o cabeçalho.** O plano manda verificar "cabeçalho 'Nova senha' visível", mas o `PasswordField` da mesma tela tem o rótulo "Nova senha". Um `getByText("Nova senha")` acha o rótulo com o cabeçalho escondido, ou seja, também com um `RESET_PASSWORD_ROUTE` que não bate com o arquivo da rota. Além disso, nenhum teste do app consulta hoje um título de `Stack.Title` (`signup-screen.tsx:114` e `home-screen.tsx:34` têm título, e nenhum teste o procura), então não está provado que o cabeçalho do native stack aparece no `renderRouter`.                                                                                                  | Solução 2 (rótulo "Nova senha" e título "Nova senha"); `root-navigator.tsx:19` (`headerShown: false` por padrão); nenhuma consulta de título nos `*.test.tsx`; Plano de testes, linha "Rota no caminho do `shared`"                                  | Antes de tudo, confirmar num teste que o título aparece no `renderRouter`. Se aparecer, verificar `getAllByText("Nova senha")` com **dois** resultados (título e rótulo) ou consultar pelo papel `header`. Se não aparecer, provar a ligação de outro jeito: um unit `"/" + RESET_PASSWORD_ROUTE === RESET_PASSWORD_PATH` e, no `app-root.test.tsx`, a tela aberta em `RESET_PASSWORD_PATH` não é a "não encontrada". Outra opção é trocar o rótulo do campo para "Senha nova", e aí o texto do título passa a ser único.                                      | aceito → Plano de testes ("Rota no caminho do `shared`": unit da constante, tela não é a "não encontrada", cabeçalho que o rótulo não satisfaz)                                               |
| 2   | média | **Um teste do `replaced` não pode falhar, e faltam os casos que a Solução 1 e o Em aberto 3 afirmam.** (a) "O mesmo token de novo não muda nada": o `capture` do store já ignora o mesmo token sem notificar, então o hook nunca vê a repetição. O teste passa com qualquer `replaced`. (b) Não há teste para `forget` seguido do **mesmo** token, que pela regra da ref **não** é troca. É o caso "reabrir o link depois do inválido", que o security-privacy dá como conferido ("mostra o mesmo resultado sem pedido"), e não há teste de hook nem de tela para ele. (c) Falta provar que o `true` fica até desmontar (por exemplo, depois de um `forget`) e que uma montagem nova começa em `false`. | `apps/mobile/src/links/link-token.ts:51` (`tokens.get(path) === token` → `return`, sem `notify`); Solução 1 (`replaced`); Em aberto 3; Plano de testes, linha do `useLinkToken`                                                                      | Trocar (a) por: token X → `forget` → X de novo → `replaced` continua `false`. Acrescentar: X → Y (`true`) → `forget` → `link.kind === "none"` com `replaced` ainda `true`; `unmount` e um `renderHook` novo com Y → `false`. Na tela: `invalid_token` → `captureLink` com o **mesmo** token → texto do link inválido, sem formulário e `http.callsTo(confirm)` com um pedido só.                                                                                                                                                                               | aceito → Solução 1 (`replaced`); Plano de testes (`useLinkToken` com forget e o mesmo token, `true` até desmontar, montagem nova em `false`; `invalid_token` e o mesmo link reaberto na tela) |
| 3   | média | **A matriz da precedência não cobre o `malformed` com um `outcome`.** O plano testa o `outcome` com o link `none` ou com o mesmo token, e o `outcome` com **outro** token `ready`. O `malformed` não tem `token` (tem `raw`), e a regra "o mesmo token" não diz se ele conta. Se a implementação só invalidar o `outcome` com um `ready` diferente, um link cortado que chega depois de um `invalid` mostra "Este link não vale mais" no lugar de "O link veio incompleto". Nada no plano pega isso.                                                                                                                                                                                                    | Solução 2, "Precedência", item 1; `ResetOutcome` e `LinkToken` (Soluções 1 e 2); Plano de testes, linha do `resetPasswordView`                                                                                                                       | Gerar a tabela inteira por produto: `outcome` ∈ {`null`, `invalid`, `incomplete`, `storeFailed`} × link ∈ {`none`, `ready` com o mesmo token, `ready` com outro token, `malformed`}, com o resultado esperado escrito em cada uma das 16 linhas (`it.each`), mais `signedInEmail` `null` ou e-mail nas linhas `form`. Fixar no texto da Solução 2 que um `malformed` sempre torna o `outcome` velho.                                                                                                                                                           | aceito → Solução 2 ("Precedência", item 2: `malformed` sempre torna o `outcome` velho); Plano de testes (24 linhas: 16 do produto, mais `signedIn` e `tooManyAttempts`)                       |
| 4   | média | **Os testes de tela rodam só no projeto `native`, em que `process.env.EXPO_OS` é `ios`, e o plano não diz qual texto de "sem link" eles esperam.** A tela só tem uso real no web, mas `reset-password-screen.test.tsx` não casa com o `testMatch` do projeto `web`. No `native`, o `noLink` mostra "Abra o link do e-mail no navegador do celular…". Um teste escrito com o texto do web ("recarregar a página não basta") falha, e um escrito com o texto do celular descreve um cenário que não existe. O caminho web inteiro (captura no `.web.ts` → `linkTokens` → tela) fica sem teste de tela.                                                                                                    | `apps/mobile/package.json` (projetos `native` e `web`; o `testMatch` do web só pega `*.web.test.ts?(x)`); `jest-expo/config/getPlatformPreset.js:65` (define `EXPO_OS` por plataforma); `home-screen.tsx:16-19` (mesmo padrão, `platform` como prop) | Escrever no Plano de testes que a tela, no `native`, espera o texto do celular, e que o texto do web é provado no `LinkProblem` com `platform="web"` e no `link-messages.test.ts`. Para cobrir a ligação web, passar `platform` como prop do conteúdo da tela (a rota passa `process.env.EXPO_OS`), como a home faz, e testar o "sem link" com `"web"` numa rota de teste. Um `reset-password-screen.web.test.tsx` com `renderRouter` seria a prova completa, mas ainda não existe nenhum teste de tela no projeto web. Fica como opção, se o custo for baixo. | aceito → Solução 2 (`platform` como prop de `ResetPasswordContent`); Plano de testes (nota de abertura e "sem link" com `"web"` e `"ios"`); o teste `.web.test.tsx` fica fora                 |
| 5   | baixa | **Parte do canário já é feita pelo Jest.** O `it.each` com uma lista vazia lança "`.each` called with an empty Array", então um glob que não acha nada já falha. O que o canário acrescenta é a presença dos **três** nomes (um filtro que tire `link-token.ts` por engano).                                                                                                                                                                                                                                                                                                                                                                                                                            | `node_modules/.pnpm/jest-each@30.5.2/node_modules/jest-each/build/index.js:336`                                                                                                                                                                      | Manter só o teste "contém os três arquivos de boot" (`expect.arrayContaining`, não igualdade, para não desfazer o glob) e corrigir o comentário ("canário de um filtro que tira demais").                                                                                                                                                                                                                                                                                                                                                                      | aceito → vai com o glob para o 0016 (Divisão): lá entra só "contém os três", com `expect.arrayContaining`, e o comentário corrigido                                                           |
| 6   | baixa | **O teste "uma fonte só" não prova uma fonte só.** O `error-messages.test.ts` compara `invalid_token` com o texto literal, e continua verde se o texto estiver escrito nos dois arquivos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `apps/mobile/src/api/error-messages.test.ts:38-41`; Solução 1, "Uma fonte só"; Em aberto 5                                                                                                                                                           | Nessa linha, trocar o literal por `LINK_INVALID_MESSAGE` e deixar o literal no `link-messages.test.ts`, onde fica o dono do texto.                                                                                                                                                                                                                                                                                                                                                                                                                             | aceito → Plano de testes (`toBe(LINK_INVALID_MESSAGE)` no `error-messages.test.ts`; literal no `link-messages.test.ts`); Arquivos                                                             |
| 7   | baixa | **O `forgetLinks()` depende de cada arquivo lembrar o `afterEach`.** O `linkTokens` é um singleton do módulo e sobrevive entre os testes do mesmo arquivo. Um `ready` que sobra muda o resultado do teste seguinte ("sem link" vira formulário).                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Arquivos, `src/test/link-capture.ts`; `src/test/render-with-auth.tsx` (registra o próprio `afterEach`)                                                                                                                                               | Registrar o `afterEach(forgetLinks)` dentro do `link-capture.ts`, como o `render-with-auth.tsx` já faz com os stores e os pedidos abertos.                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → Arquivos (`src/test/link-capture.ts` registra o próprio `afterEach(forgetLinks)`)                                                                                                    |
| 8   | baixa | **O `canRequestNew = !signedIn` da tela fica sem teste nesta entrega,** porque sem o `requestHref` o link nunca aparece. No `link-problem.test.tsx`, com o `typedRoutes`, o `requestHref` do teste precisa ser uma rota que existe.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Solução 1 (`LinkProblem`); Solução 2 (`canRequestNew = !signedIn`); `app.config.ts` (`typedRoutes: true`)                                                                                                                                            | No `link-problem.test.tsx`, usar `"/terms"` como `requestHref`. Registrar no 0016, que liga o link, o teste de tela "entrado → `invalid` sem 'Pedir um novo link'; sem sessão → com o link".                                                                                                                                                                                                                                                                                                                                                                   | aceito → vai para o 0016 com `requestHref`/`canRequestNew` (Fora de escopo; Divisão): `"/terms"` no `link-problem.test.tsx` e o teste de tela entrado/sem sessão                              |
| 9   | baixa | **"O token não vai para `params`, `href` nem estado de navegação" não tem teste.** Nesta tela, só os espiões de `console` cobrem a regra 2.6.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Solução 2, último item; regras 2.6 e 13                                                                                                                                                                                                              | No teste do `200` e no do token trocado: `expect(screen).toHaveSearchParams({})` e o estado de navegação serializado sem o token.                                                                                                                                                                                                                                                                                                                                                                                                                              | aceito → Plano de testes (`toHaveSearchParams({})` e estado de navegação sem o token no `200` e no token trocado); Solução 2, último item                                                     |
| 10  | baixa | **O `replaced` escreve uma ref durante o render, e o `renderHook` não roda em `StrictMode`.** A regra pegajosa aguenta o render duplo, mas nada prova isso. O próprio `link-token.test.ts` já se preocupa com a leitura dupla.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Solução 1 (`replaced` calculado no render); `link-token.test.ts:153`                                                                                                                                                                                 | Rodar os casos do `replaced` também com `wrapper: StrictMode` (`it.each` sobre os dois wrappers).                                                                                                                                                                                                                                                                                                                                                                                                                                                              | aceito → Plano de testes (`useLinkToken` com `it.each` sobre os wrappers, incluindo `StrictMode`); Solução 1 (`replaced` idempotente)                                                         |

Conferido e sem achado: a divisão em commits fica verde em cada passo. O commit 1 traz os três `LINK_SCREEN_FILES` junto com o glob, então o teste "todo `LINK_SCREEN_FILES` existe" passa. A mudança do `error-messages.ts` não altera o texto, então o teste literal continua verde. O lint é só Biome, sem regra de export não usado, então as constantes que só o commit 2 usa não quebram o commit 1. O commit 3 só tem documentação e comentários. O `storeFailed` dá para testar com o `failWrite` do `memory-session.ts`. A "Corrida" é testável com o `"hold"` do `scriptedFetch`, e o `dismissTo` e o `canGoBack()` já são usados pelos testes do cadastro. A linha do `429` ("o reenvio usa o mesmo token") depende do security-privacy 3 e muda junto com ele, por isso não está repetida aqui.

## Decisões do usuário

- 2026-12-04 (herdada do 0009): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a
  D) para concluir o MVP; PRs de até ~1.300 linhas, divididos quando passarem disso.
- 2026-12-07: plano escrito a partir do "Desenho revisado para o 0015" do 0014, sem reabrir as
  decisões de lá. Dividido em dois (0015 nova senha; 0016 esqueci a senha), com a renumeração de
  0016–0025 para 0017–0026 no `docs/MVP.md`. Os padrões do "Em aberto" foram escolhidos sob a
  aprovação antecipada. Status → `rascunho`.
- 2026-12-07 (consolidação, decidida pelo orquestrador sob a aprovação antecipada de 2026-12-04):
  - Só duas lentes rodaram para o 0015 (security-privacy e testability), porque o desenho já tinha
    passado pelas seis dentro do 0014; as duas foram dirigidas às decisões novas.
  - Security-privacy 1: um `signedIn` vindo de um token que não é mais o atual encerra o fluxo
    (`dismissTo("/")`, a home mostra o e-mail inteiro) e deixa o token novo intacto. Na
    consolidação, o `storeFailed` passou a seguir a mesma regra (Em aberto 11).
  - Security-privacy 2: todo `401` de ação autenticada mostra "Não foi possível concluir. Tente de
    novo."; ação autenticada com dados digitados só dentro de `(app)`, ou a tela fora dele guarda o
    `user.id` e descarta o formulário quando ele muda; o teste do 0017 usa o store real. Vai para o
    contrato na STACK.md (Solução 5).
  - Security-privacy 3: o `429` do `confirm` é tratado como link inválido (esquece o token,
    `LinkProblem` com a espera); Testes manuais 6 corrigido.
  - Security-privacy 4 e 5 (baixos): aviso do link trocado com texto que pede para conferir a
    origem e no tom de alerta; frase do `useSubmit` corrigida; teste de sair por "Ir para o início"
    com o envio em andamento.
  - Testability 1 a 4 e todos os baixos (5 a 10): aceitos como recomendados (`platform` como prop e
    "sem link" do web; tabela de precedência completa, com `malformed` sempre tornando o `outcome`
    velho; testes do `replaced` trocados, incluindo `forget` seguido do mesmo token e `StrictMode`;
    teste do cabeçalho que o rótulo do campo não satisfaz).
  - Mantidos como padrão, **reversíveis pelo usuário**: a divisão (0015 nova senha, 0016 esqueci a
    senha) e o intervalo sem "Pedir um novo link" até o 0016.
  - Nova estimativa: ~1.500 linhas com os achados. Sem renumerar, foram para o 0016 as peças que não
    dependem da tela: `BOOT_FILES` por glob, o teste das duas abas, o `FormAlert tone` e o
    `requestHref`/`canRequestNew` do `LinkProblem` (~140 linhas). O 0015 fica em ~1.400 (código e
    testes) e o 0016 em ~750. Status → `aprovado`.
- 2026-12-07 (implementação, decidida pelo orquestrador sob a aprovação antecipada de 2026-12-04):
  aceitar ~1.400 linhas de código e testes neste PR; parar e avisar só se passar claramente de
  ~1.600. Resultado: ~1.330 (abaixo do limite).

## Implementação

Feita em 2026-12-07, só o escopo do 0015 (nada das peças movidas para o 0016). Sem migration, sem
Postgres e sem dev server.

**Commits** (nenhum commit feito; cada estado intermediário foi conferido sozinho: Biome, `tsc` do
app e os dois projetos jest, um de cada vez):

1. `feat(mobile): add the link screen module` (Solução 1): `apps/mobile/src/links/use-link-token.ts`
   e `.test.tsx`, `link-messages.ts` e `.test.ts`, `link-problem.tsx` e `.test.tsx`;
   `apps/mobile/src/api/error-messages.ts` e `.test.ts` (`invalid_token` → `LINK_INVALID_MESSAGE`).
   Verde: lint, typecheck, `native` 350 testes, `web` 27.
2. `feat(mobile): add the new password screen` (Soluções 2 a 4):
   `apps/mobile/src/features/auth/mask-email.ts` e `.test.ts`, `password-messages.ts`,
   `signup-field-messages.ts`, `reset-password-view.ts` e `.test.ts`, `reset-password-screen.tsx` e
   `.test.tsx`; `apps/mobile/src/test/link-capture.ts`; `apps/mobile/src/app/reset-password.tsx`;
   `apps/mobile/src/navigation/route-names.ts`, `root-navigator.tsx` (só o `Stack.Screen`),
   `app-root.test.tsx`; `apps/mobile/src/api/auth-api.ts` (só o `confirmPasswordReset`). Verde:
   lint, typecheck, `native` 405 testes, `web` 27.
3. `docs: describe the new password screen and renumber the plans` (Soluções 5 e 6):
   `docs/STACK.md`, `docs/MVP.md` (já renumerado antes), este plano; citações 0016–0025 → 0017–0026
   nos comentários de `apps/mobile/src/` (`api/auth-api.ts` "0010-0017", `navigation/root-navigator.tsx`
   e `exit-to-start.tsx` "0015 e 0017", `links/link-token.ts`, `links/link-token-capture.ts`,
   `features/auth/session-store.ts`, `local-data.ts`, `logout-button.tsx`, `session-storage.ts`,
   `features/home/home-screen.tsx`, `features/legal/terms-screen.tsx`, `terms-version.ts`), de
   `apps/api/src/` (`auth/account-deletion.inventory.ts`, `account-deletion.service.ts`,
   `email-verification.service.ts`, `config/env.ts`, `env.spec.ts`, `db/schema.ts`,
   `schema.int-spec.ts`, `test/auth-fixtures.ts`) e de `packages/shared/src/` (`auth.ts`,
   `errors.ts`), como no commit de documentação do 0014. Cada citação foi conferida pelo dono
   (as de `session-store.ts` e `local-data.ts` uma a uma); as que dizem "the new password of plan
   0015" ficaram.

**Tamanho:** código e testes do app +1.312/−18 (commits 1 e 2); renumeração 12 linhas na API e no
`shared` e 18 no app; STACK.md +80/−34.

**Comandos e resultado (árvore final):** `pnpm format` (Biome, nada a corrigir); `pnpm check`
verde (lint; typecheck dos quatro pacotes; `shared` 6 arquivos, API 16 arquivos de teste, app
`native` 29 suítes/405 testes e `web` 5 suítes/27 testes). Sem banco: `db:migrate`/`test:db` não se
aplicam.

**Desvios e notas:**

- **Cabeçalho no teste da rota:** o `renderRouter` não desenha o cabeçalho do native stack (nem o
  título "Termos de uso" do `/terms`, conferido numa sonda temporária, já apagada). Segui o
  caminho que o próprio Plano de testes dá para esse caso: o unit
  `"/" + RESET_PASSWORD_ROUTE === RESET_PASSWORD_PATH` e a rota abrindo a tela de verdade (texto do
  "sem link" do celular e, com o link, o campo). O `headerShown` fica para o roteiro manual 1.
- **`captureLink(path, token)`** em vez de `(path, fragment)`: monta o fragmento com o
  `linkFragment` do `shared` e roda dentro de `act` (assíncrono, como o `act` da Testing Library 14).
- **Tipos do `typedRoutes`:** o `.expo/types/router.d.ts` local (ignorado pelo git) não tinha
  `/reset-password` e o `router.push(RESET_PASSWORD_PATH)` do teste não passava no `tsc` local. Foi
  regerado com o `regenerateDeclarations` do `@expo/router-server`, sem subir o Metro. A CI não tem
  esse arquivo e não é afetada.
- **`400 invalid_body` com `password`:** só o texto do campo ("Confira a senha."), sem o texto geral
  "Confira os campos destacados." (a tabela da Solução 2 só pede o do campo).
- **Testes a mais, dentro do desenho:** no hook, um link cortado depois de um token também conta como
  troca, e o hook só lê o próprio caminho; no `LinkProblem`, "Ir para o início" leva ao login sem
  pedido. Os espiões de `console` do `reset-password-screen.test.tsx` valem para o arquivo inteiro
  (`afterEach`), cobrindo sucesso e todos os erros. "Remontar" no teste do contrato, item 4, é
  desmontar e montar de novo com o mesmo `linkTokens`.
- Os estados sem formulário usam um `ScrollView` local (`Page`) com o mesmo layout do `/terms`; o
  formulário usa o `FormScreen`.
- Os Testes manuais não foram rodados (nenhum dev server).

**Itens "agora" da Auditoria, aplicados (2026-12-07):**

1. `reset-password-screen.tsx`: o `onOutcome` do formulário passa por `keepOutcome`, que mantém um
   `signedIn`/`storeFailed` já guardado (um resultado posterior de um formulário antigo não o
   substitui). Teste novo em `reset-password-screen.test.tsx` ("a final outcome stays"): X segurado
   → link Y → envio de Y segurado → X `200` com `failWrite` → Y `400 invalid_token` → continua "Sua
   senha foi trocada…", sem formulário (conferido que falha sem a correção). Vai no commit 2.
2. `docs/STACK.md`: a linha de 142 caracteres do contrato das telas com token foi quebrada. Vai no
   commit 3.

Estado do commit 2 conferido de novo sozinho (lint, `tsc`, `native` 406 testes, `web` 27); árvore
final com `pnpm format` e `pnpm check` verdes.

## Auditoria

Auditoria de 2026-12-07 sobre a árvore de trabalho da `feat/reset-password` (diff contra `HEAD`,
base `feat/email-links`), só o escopo do 0015. Conferido aqui: `pnpm lint` e `pnpm typecheck`
verdes; jest `native` 29 suítes/405 testes e `web` 5 suítes/27 testes verdes, rodados um de cada
vez. Sem banco (nada a migrar). Diff do app: +1.330/−36 linhas (código e testes), dentro do limite
de ~1.600 combinado na implementação.

### Completude

**Planejado e feito (item a item):**

- Solução 1: `use-link-token.ts` (`classifyLinkToken`, `useLinkToken` com `replaced` calculado no
  render, `forgetIfCurrent`), `link-messages.ts` (os seis textos, literais iguais aos do plano),
  `link-problem.tsx` (`kind`, `platform`, `message`; sem pedido e sem tocar no store) e
  `error-messages.ts` lendo `LINK_INVALID_MESSAGE`, com o teste comparando com a constante
  importada (testability 6). Nenhum arquivo de boot importa o módulo novo.
- Solução 2: rota fina `src/app/reset-password.tsx`, `RESET_PASSWORD_ROUTE`, `Stack.Screen` com
  `headerShown`, `ResetPasswordScreen` → `ResetPasswordContent({ platform })`, `resetPasswordView`
  puro com a precedência exata do plano (o código em `reset-password-view.ts:38-75` e a tabela de 24
  linhas do teste batem uma a uma), `outcome` em `useState` acima do `key={view.token}`, efeito do
  `done` com `dismissTo("/")`, `storeFailed` com "Ir para o login" e `ExitToStart`. Tabela de
  resultados: `signedIn`/`storeFailed` → `onOutcome` antes do `forgetIfCurrent` (o comentário
  explica: a view nunca passa por "sem link"); `invalid_token` e `429` esquecem só se o token ainda
  é o atual; `invalid_body` com `token` mantém; com `password` só o texto do campo; `503`/rede
  mantêm token e senha (o `useSubmit` faz o `max(Retry-After, 1)`); `skipped` não faz nada.
- Solução 3: `maskEmail` e `newPasswordMessage`; `signup-field-messages.ts` usa a função e os
  textos do cadastro não mudaram (os testes dele continuam iguais e verdes).
- Solução 4: `authApi.confirmPasswordReset` com `auth: false` e `authResponseSchema`; comentário
  "0010-0017".
- Solução 5: o contrato do `401` está na STACK.md, em "`session-store`", com os três itens.
- Solução 6: STACK.md ("App", "Rotas" com a linha do "Você entrou como {e-mail}" inteiro,
  "Telas de link", "Formulários", "Testes do app", árvore de pastas) e renumeração nos
  comentários.
- Plano de testes: todas as linhas têm teste correspondente (conferido linha a linha), inclusive
  as corridas com `invalid_token` e com `200`, o `429` com `advance(720_000)` e um `POST` só, o
  contrato item 4 sem sessão **e** entrado e depois de remontar, as três posições do `dismissTo`
  com `canGoBack()` falso, e A entrado com o link de B (aviso mascarado, `logout` com o
  `Authorization` de A, `401` dele mantém B).

**Renumeração só em comentários:** conferido no `git diff -U0` dos 23 arquivos fora das telas: toda
linha trocada é comentário, JSDoc, nome de teste (`schema.int-spec.ts:307`) ou doc. A única mudança
de código nesses arquivos é a do `signup-field-messages.ts` (planejada, Solução 3). O mapeamento
(+1 para tudo ≥ 0016, com 0016 antigo → 0017) bate com a tabela do `docs/MVP.md` em cada citação
(guardas de `loads` em 0018/0019, carteira 0024, expurgo 0025, termos 0026, rastreio 0020, canhoto
0022). O `git grep` não acha citação velha em `apps/*/src` nem em `packages/shared/src`.

**Planejado e não feito:**

- STACK.md, "Captura do token": a linha longa da Auditoria do 0014 (S5) **não foi quebrada, foi
  deslocada**. Em `HEAD` ela tinha 137 caracteres (linha 144); agora a linha 145 tem 142
  ("obrigatório em produção; fora dela o padrão é … **Contrato das telas com token**
  (`/reset-password`").
- Cabeçalho "Nova senha": desvio documentado (o `renderRouter` não desenha o cabeçalho do native
  stack). Ver "Edge cases", 9: a ligação do nome está provada de forma transitiva, o valor
  `headerShown: true` não.

**Feito sem estar no plano (todos registrados em "Implementação", nenhum problemático):** o
componente `Page` (layout dos estados sem formulário), o `aboutPassword` (tira o texto geral do
`invalid_body` de senha), `captureLink(path, token)` no lugar de `(path, fragment)`, os testes
extras do hook (só lê o próprio caminho; link cortado depois de um token conta como troca) e do
`LinkProblem` ("Ir para o início" leva ao login), e a regeneração local do
`.expo/types/router.d.ts`.

**Fora, de propósito (0016):** `BOOT_FILES` por glob, teste das duas abas, `FormAlert tone`,
`requestHref`/`canRequestNew`. Nenhum deles aparece no diff.

**Docs e testes acompanharam:** sim (exceto a linha longa acima). O plano registra que os Testes
manuais não foram rodados.

### Edge cases

1. **`signedIn`/`storeFailed` de um token velho encerram o fluxo sem tocar no token novo.**
   **Trata.** `reset-password-view.ts:40-43` devolve `done`/`storeFailed` com qualquer link (4 + 4
   linhas da tabela), e o `forgetIfCurrent` do handler antigo não esquece o novo. Provado na tela
   ("200 of the old link ends the flow": `/`, e-mail inteiro, `linkTokens.get` = token novo, um
   `POST` só). O `storeFailed` com token velho só está provado na unidade, não na tela.
2. **O resultado terminal não é "pegajoso": um resultado posterior sobrescreve o `storeFailed`.**
   **Quebra (raro).** O `onOutcome` é `setOutcome` simples (`reset-password-screen.tsx:94`). O
   formulário do token novo tem o próprio `useSubmit`, então dá para enviar Y com X ainda em voo
   (o "duplo toque → um pedido só" vale por formulário). Sequência: X segurado → link Y chega →
   pessoa envia Y → X responde `200` e a gravação falha → tela `storeFailed` (fica montada, não
   navega) → Y responde `400 invalid_token` (a API apagou Y, se é a mesma conta) →
   `onOutcome({ kind: "invalid", token: Y })` e `forgetIfCurrent(Y)` → link `none` → a view vira
   "Este link não vale mais…" e **some** o "Sua senha foi trocada… Entre com a senha nova.". Isso
   contraria a regra 1 da precedência e o Em aberto 11 (a pessoa acha que a senha não mudou). Com
   `signedIn` o efeito do `done` já tirou a tela da pilha antes de Y responder, então o caso real
   é o do `storeFailed`. Correção pequena: `setOutcome((prev) => prev?.kind === "signedIn" ||
   prev?.kind === "storeFailed" ? prev : next)`, com um teste de tela.
3. **Um resultado de link de um token velho vale para um `none` que é de outro token.** **Falha de
   forma segura (texto errado).** `appliesTo` (`reset-password-view.ts:21-23`) aceita qualquer
   `outcome` quando o link é `none`, sem saber **qual** token foi esquecido. Com dois envios
   (item 2): Y recebe `429` (`tooManyAttempts` com "Tente de novo em 12 minutos…", Y esquecido) e
   depois X recebe `invalid_token` → o `outcome` vira `{ invalid, X }`, que "vale" para o `none`, e
   o texto da espera é trocado pelo texto genérico. Nenhum formulário volta e nada é enviado, então
   é só o texto. A tabela de 24 linhas não pega isso porque usa o mesmo `T` no `outcome` e no
   link. Correção: o handler só grava um resultado de link se `linkTokens.get(path) === token` no
   momento (antes do `forgetIfCurrent`), ou o hook expõe o último token não nulo visto.
4. **`429` → `tooManyAttempts` esquece o token.** **Trata.** `forgetIfCurrent` logo depois do
   `onOutcome` (`reset-password-screen.tsx:225-233`); a view aplica o resultado ao `none` e mostra
   o `LinkProblem` com a espera. Provado: texto com "em 12 minutos", sem formulário,
   `linkTokens.get` → `null`, e depois de `advance(720_000)` continua sem formulário e com um `POST`
   só. Sem `Retry-After`, o texto vira "daqui a pouco" (`formatRetryAfter(null)`). O texto da espera
   fica estático na tela (sem contagem), o que é aceitável porque o link já não vale.
5. **`useLinkToken` `{ link, replaced }`.** **Trata.** A ref só guarda valores não nulos, então
   `forget` + mesmo token não conta e um token diferente depois de um `forget` conta, como o plano
   pede. Os seis casos rodam com e sem `StrictMode` (`describe.each(WRAPPERS)`), inclusive "fica
   `true` depois do `forget`" e "montagem nova começa em `false`". Escrever a ref no render é seguro
   também num render descartado do modo concorrente: a mutação só anda na direção do valor real do
   store, e o store é a fonte da verdade. Consequência aceita pelo plano: um link novo e legítimo
   colado **na mesma aba** depois de um "inválido" mostra o aviso de alerta "O link desta página
   mudou…" (falso alarme pequeno; o link do e-mail costuma abrir aba nova, que começa em `false`).
6. **A tela nunca manda pedido ao montar.** **Trata.** Não há efeito que chame a API: o único
   efeito é o do `done`. Provado sem sessão e entrado, depois de `advance(60_000)` e de remontar.
   O `ResetPasswordForm` só envia em `onSubmit`.
7. **Token fora de `params`, estado de navegação e console.** **Trata.** O token só existe no
   `linkTokens`, em props e no `key` do React (visível no DevTools, não em log nem em URL).
   `expectNoTokenInRoutes` (`toHaveSearchParams({})` e `getRouterState()` serializado sem os dois
   tokens) roda no token trocado e no `200`. Os espiões de `console.*` valem para o arquivo inteiro.
   Conferido que o `jest.restoreAllMocks()` do `describe` "before sending" não esvazia os espiões
   antes da checagem: no jest-mock 30.5.2, o `restore` do `spyOn` só repõe o método original e não
   chama `mockReset`, então as chamadas continuam contadas. O `raw` do `malformed` não é desenhado
   (o `LinkProblem` só recebe `kind`).
8. **`maskEmail`.** **Trata.** `lastIndexOf("@")` com `at < 1` → `…` (cobre sem `@` e `@` no
   início); parte local de um caractere não revela tamanho. Como o `emailSchema` só aceita ASCII
   visível, `slice(0, 1)` nunca corta um par substituto. O ramo "`@` no início" não tem caso no
   `it.each`.
9. **Desvio do teste do cabeçalho.** **Falha de forma segura.** O par de testes prova a ligação do
   nome por transitividade: "abre a tela, não a não encontrada" prova que o arquivo da rota responde
   em `RESET_PASSWORD_PATH`, e o unit prova `RESET_PASSWORD_ROUTE === RESET_PASSWORD_PATH` sem a
   `/`; logo o `name` do `Stack.Screen` é o do arquivo. O que fica sem prova automática é só o valor
   `headerShown: true` (e o `Stack.Title`), igual ao `/terms` hoje. Se alguém trocar para `false`, a
   tela continua funcional, só sem título nem "voltar" no nativo; no web, a aba perde o título.
   Coberto pelo roteiro manual 1, que ainda não rodou.
10. **Token sempre válido para o `passwordResetConfirmSchema`.** **Trata.** O `form` só existe com
    link `ready`, classificado pelo mesmo `opaqueTokenSchema` que o `emailTokenSchema` do
    `confirm`, então o `safeParse` nunca falha no `token` (o que deixaria a falha sem texto, porque
    `resetPasswordFieldMessages` só tem `password`).
11. **`storeFailed` estando entrado como A.** **Trata.** O `failSignIn` faz `leave(null)` e o
    `signInOnce` revoga o token de A mesmo na falha (`session-store.ts:327-333`), então "Entre com a
    senha nova" e "Ir para o login" estão certos. A sessão nova de B criada pela API fica órfã no
    servidor (não é revogada): é o mesmo comportamento do login e do cadastro, anterior a este
    plano.
12. **Sair com o envio em andamento / recarregar / offline.** **Trata.** "Ir para o início" com o
    pedido segurado → home de A, e o `200` leva à home de B com o e-mail inteiro e esquece o token
    (testado). Recarregar perde o token → texto do "sem link" do web (testado por plataforma). Rede
    caída mantém token e senha e deixa reenviar (testado). Fuso horário e limites numéricos não se
    aplicam além do `Retry-After` (teto de 24 h já no `parseRetryAfter`) e dos 8 a 128 caracteres
    (`newPasswordMessage`, compartilhado com o cadastro e testado lá).
13. **Comentários renumerados só em comentários.** **Trata** (ver Completude). Fora do escopo do
    `grep` do plano, `apps/api/drizzle/0008_account_deletion_guards.sql:2` diz "the purge of plan
    0017", que já estava errado antes desta entrega (o expurgo era 0024 e agora é 0025). Não deve
    ser corrigido editando uma migration aplicada. Fica registrado.
14. **Tipos do `typedRoutes`.** **Falha de forma segura.** Sem o `.expo/types/router.d.ts` (CI) o
    `Href` é largo e o `tsc` passa; com um arquivo local velho, o `tsc` falha até alguém regenerar.
    Afeta só máquinas de dev, e o `expo start` regenera.

### Notas

| Aspecto               | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                              | Agora ou depois                                                                                                                                                               |
| --------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras  | 8    | (a) Resultado terminal pegajoso: um `invalid`/`tooManyAttempts` que chega depois de um `storeFailed` não pode trocar a tela (Edge 2). (b) Um resultado de link só vale se o token ainda era o atual quando chegou (Edge 3)                                                                                                                       | (a) **agora**: contraria a regra 1 da própria precedência, e a correção é uma linha mais um teste. (b) depois: só troca o texto, sem formulário nem pedido                    |
| Modelagem/design      | 9    | O `none` do `LinkToken` não diz qual token foi esquecido, por isso o `appliesTo` aceita qualquer `outcome` com `none`. Guardar o token esquecido (ou filtrar no handler) fecha a ambiguidade                                                                                                                                                     | Depois, junto com o (b) acima                                                                                                                                                 |
| Legibilidade          | 9    | `reset-password-screen.tsx` (286 linhas) junta três componentes e um `send` com dois `switch` seguidos. Separar o mapeamento erro → `ResetOutcome` numa função pura (como o `resetPasswordView`) deixaria o handler curto e testável sem tela                                                                                                    | Depois: o arquivo está claro e comentado; vale quando o 0017 repetir o padrão no `/verify-email`                                                                              |
| Testes                | 8    | (1) Teste de tela para o Edge 2 (envio de Y com X em voo, X → `storeFailed`, Y → `invalid_token` → continua o texto do `storeFailed`). (2) `storeFailed` de token velho na tela (hoje só unidade). (3) `headerShown` sem prova automática (Edge 9). (4) Caso `"@x.co"` no `maskEmail`. (5) `ExitToStart` não é conferido no estado `storeFailed` | (1) **agora**, com a correção (a). (2)-(5) depois: a unidade cobre (2); (3) depende de um jeito de ler as opções do `Stack.Screen` ou do roteiro manual 1; (4)-(5) cosméticos |
| Escalabilidade        | 9    | O `useLinkToken`, o `LinkProblem` e o `link-messages.ts` já servem ao 0017. O `resetPasswordView` e o `ResetOutcome` são específicos; o 0017 vai precisar de uma versão própria (ou de uma genérica com o `appliesTo`)                                                                                                                           | Depois (0017)                                                                                                                                                                 |
| Segurança/privacidade | 9    | Tudo o que o plano pede está provado (token fora de URL, estado e log; `429` esquece; e-mail mascarado no aviso e inteiro na home). Falta: a sessão nova órfã no `storeFailed` (Edge 11, herdado do login) e o Edge 2 (a pessoa pode achar que a senha não mudou e não perceber uma troca feita por link repassado)                              | Edge 2 **agora** (mesmo item da corretude). Sessão órfã depois: é comportamento anterior, comum ao login e ao cadastro, e pede um plano próprio                               |
| Manutenibilidade      | 9    | O valor de `headerShown` e o título não têm teste (Edge 9). O `.expo/types` local velho quebra o `tsc` de quem não regenerou (Edge 14); uma linha na STACK.md ("rode `expo start` ou regenere os tipos depois de criar uma rota") evitaria a surpresa                                                                                            | Depois                                                                                                                                                                        |
| Documentação          | 8    | (1) A linha longa de "Captura do token" foi deslocada, não quebrada (142 caracteres, STACK.md:145), e era item da Solução 6. (2) Citação velha "purge of plan 0017" na migration 0008 (anterior, não editável; anotar na STACK.md ou no plano do expurgo). (3) Testes manuais não rodados                                                        | (1) **agora**: item planejado e trivial. (2) depois, no 0025. (3) depois: precisa de dev server e é parte do fechamento manual do usuário                                     |

**Itens "agora":**

1. Tornar `signedIn`/`storeFailed` pegajosos no `setOutcome` da tela (um resultado posterior não os
   substitui), com um teste de tela: X segurado → link Y → envio de Y segurado → X `200` com
   `failWrite` → Y `400 invalid_token` → continua "Sua senha foi trocada…".
2. Quebrar a linha de 142 caracteres da STACK.md:145 ("Captura do token"/contrato das telas com
   token), que era item da Solução 6.

## Testes manuais

Roteiros a rodar (resultado preenchido depois):

1. `MAIL_TRANSPORT=console`, `pnpm web`, sem sessão: pedir o link pela API (`POST
   /auth/password-reset/request`) e abrir o link do log numa aba nova. A tela "Nova senha" aparece e
   a barra fica sem `#`. Salvar uma senha nova leva à home com "Você entrou como {e-mail}". Sair e
   entrar com a senha nova. Abrir o mesmo link de novo: "Este link não vale mais…".
2. Recarregar a página com o formulário aberto: "Não encontramos o link nesta página…".
3. Com uma senha digitada, colar outro link (pedido de novo) na mesma aba: o campo esvazia e aparece
   "O link desta página mudou…" em destaque de alerta.
4. Duas abas entradas como A, uma na home. Na outra, abrir o link de A e salvar. A primeira aba
   continua entrada (recarregar ou esperar o `/auth/me`), sem passar pelo login (0014, Testes
   manuais 5).
5. Entrado como A, abrir o link de B: o aviso mostra o e-mail de A mascarado. Salvar: a home mostra
   o e-mail de B. Um `GET /auth/me` com o token antigo de A (copiado antes pelo DevTools) responde
   `401`.
6. `429` do `confirm` (`reset_confirm_ip`, 30 por hora; só tokens inválidos contam): mandar 30
   confirmações com token inválido pelo `curl`. Depois, abrir um link **válido** e salvar: entra
   (o limite do IP não bloqueia um link de verdade). Por fim, abrir `/reset-password#token=` com um
   token inventado de 43 caracteres e salvar: aparece "Link inválido ou muitas tentativas. Tente de
   novo em …", sem formulário, e recarregar mostra o "sem link" (o token foi esquecido).
7. `npx expo export -p web` e servir o `dist` com a CSP do `docs/MVP.md`: nenhuma violação no
   console na tela "Nova senha" (0014, Solução 3, "o 0015 repete a validação nas telas novas").
8. iOS/Android (dev client): `npx uri-scheme open rastreiofacil://reset-password --ios` (e
   `--android`) mostra "Abra o link do e-mail no navegador do celular…" e "Ir para o início".
