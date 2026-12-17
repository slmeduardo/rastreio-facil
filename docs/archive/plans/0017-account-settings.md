# 0017 — Contas (app): confirmar e-mail e minha conta (pedido de verificação)

- **Status:** commitado
- **Branch:** dois PRs empilhados (ver "Divisão"): `refactor/link-screens` (PR 1, sobre
  `feat/forgot-password`, o 0016) e `feat/account-settings` (PR 2, sobre o PR 1). Cada PR aponta para a
  branch de baixo até ela entrar na `main`.
- **Regras:** 3 (verificação de e-mail: o login é livre, só o saque exige), 4.5 (saque exige e-mail
  verificado), 11 (limites de tentativas: `429` com `Retry-After`, nenhum envio que só gasta a cota),
  2.6 e 13 (nada de token nem e-mail em URL ou log; dados de uma conta nunca enviados como outra),
  13 (termos acessíveis a qualquer tempo), 1 (site e app com o mesmo código). Contratos herdados: STACK.md
  "Link com o token no fragmento" (itens 1 a 6), "Contrato do `401` de uma ação autenticada" (0015),
  "Escopo da conta" (0012), "Telas de link" (0015/0016). API pronta: plano 0006 (verificação de
  e-mail). Pendências dos planos 0014 a 0016 apontadas para o 0017 (ver "Pendências herdadas").

## Objetivo

O motorista consegue, **sozinho e sem suporte**, confirmar o e-mail que vai precisar para sacar o
prêmio (regras 3 e 4.5), e todo usuário tem uma tela "Minha conta":

- **"Minha conta"**, aberta pelo link "Minha conta" da tela inicial. Mostra o e-mail da conta e o tipo
  ("Motorista" ou "Embarcador"), e o link "Termos de uso e privacidade" (regra 13: os termos ficam a um
  toque, também entrado).
- **Só para o motorista**, a situação do e-mail: "E-mail confirmado." ou "E-mail não confirmado. Você
  precisa confirmar o e-mail para sacar o prêmio." Sem confirmação, o botão "Enviar link de
  confirmação". Depois do envio: "Enviamos um link para ana@example.com. Abra o link e toque em
  'Confirmar e-mail'. Confira também a caixa de spam. Você pode pedir de novo em 1 minuto." O botão vira
  "Enviar de novo" e fica desligado por 60 s (a mesma espera do "Esqueci a senha"), e o texto termina
  em "Não chegou? Você pode pedir de novo." quando a espera acaba.
- **A situação se atualiza sozinha.** Quem confirma no navegador do celular e volta ao app vê
  "E-mail confirmado." sem sair e entrar: o app relê a conta sempre que volta ao primeiro plano (em
  qualquer tela, para o saque do 0025 herdar), e Minha conta relê ao ganhar foco. Se a conta já estava
  confirmada quando o motorista pediu o link, a tela se corrige logo depois do envio.
- **"Confirmar e-mail"** (`/verify-email`), a página do link do e-mail, abre com ou sem sessão. Antes
  do botão, o aviso do contrato: "Só confirme se foi você quem criou uma conta no Rastreio Fácil com
  este e-mail. Se não foi, feche esta página." Nada é enviado ao abrir a página (um leitor de links não
  gasta o link); só o toque em "Confirmar e-mail" (o mesmo nome que o e-mail manda tocar) confirma.
  Depois: "O e-mail deste link foi confirmado. Você já pode voltar ao app." com "Ir para o início" (o
  texto não sugere que a conta entrada foi a confirmada: o link pode ser de outra conta).
- **Link vencido, usado ou cortado → caminho claro.** O motorista entrado e ainda sem confirmação vê
  "Pedir um novo link", que abre "Minha conta" (com a tela inicial embaixo). Sem sessão, a página diz
  "Para pedir outro link, entre no app e abra Minha conta."
- **Nunca "Sua sessão terminou" por engano.** Um `401` no pedido do link, ou uma troca de token da
  mesma conta no meio do pedido, mostra "Não foi possível concluir. Tente de novo." (contrato do 0015);
  quem encerra a sessão, quando for o caso, é o guarda.

Sem mudança na API: `POST /auth/email-verification/request` (`@Roles("driver")`, `202`) e `POST
/auth/email-verification/confirm` (`@Public()`, `204`) já existem (0006).

**Como saberemos que deu certo:** `pnpm check` verde com os testes do "Plano de testes" (os dois
projetos jest), nos dois PRs. À mão, no `pnpm web` com `MAIL_TRANSPORT=console`: entrar como motorista
→ Minha conta → "Enviar link de confirmação" → o link aparece no log da API → "Confirmar e-mail" → "O
e-mail deste link foi confirmado." → de volta em Minha conta, "E-mail confirmado." (Testes manuais).

## Fora de escopo

- **Excluir conta:** **0018** (ver "Divisão"). O link "Excluir conta" em Minha conta entra com ele.
- **Mostrar a conta do link antes de usá-lo** (`peek`): continua contrato do primeiro plano que pedir
  CPF ou chave Pix (0014, Fora de escopo; agora **0025**, carteira e saque). A confirmação de e-mail não
  troca de conta nem pede dado sensível, então não precisa dele.
- **Trocar e-mail ou senha estando entrado:** não existe no MVP (o contrato de troca de e-mail da
  STACK.md vale para quando existir).
- **`onAccountChange`** (cache em memória por conta): continua com o primeiro plano que tiver cache
  (Pix, agora **0019**). Minha conta não guarda nada fora dos componentes, que o `AccountStack` remonta
  quando o `user.id` muda.
- **Deep link no app nativo:** **0027** (antes 0026). O link do e-mail continua abrindo no navegador
  do celular.
- **`sentTo` em estado e ref num helper (`useLatest`)** (Auditoria do 0016, Modelagem): esta entrega
  não tem `sentTo` (o e-mail do pedido é o da conta, fixo na montagem); fica para quando um segundo
  formulário com e-mail digitado aparecer.
- **Auditoria do 0016, Edge 2** (pilha raiz com `(auth)` embaixo da Nova senha): continua com o 0027,
  que traz o deep link.
- **Espera do reenvio só no cliente** (revisão workaround #3, aceito como comportamento do MVP): os 60
  s zeram ao sair da tela, e o limite real é o da API (3 por hora por e-mail). Um quarto pedido recebe
  `429` com a espera real, que a tela já mostra. Se incomodar, a API passa a devolver o próximo horário
  permitido no `202` e a tela usa esse valor (sem plano ainda).
- **"Para pedir outro link…" como link para `/login`** (revisão workaround #4): fica texto. O guarda do
  `(auth)` leva a `/` depois do login, sem retorno a `/account`, então o ganho é pequeno. Um pedido
  público por e-mail continua fora (regra 11: abriria envio a caixas de terceiros e enumeração).
- **Limite de concorrência no envio de e-mail** (revisão scalability #3): o `sendInBackground` da API
  não tem fila nem limite. Antes da campanha "confirme o e-mail para sacar" do **0025**, o **0026**
  (rotinas) põe o `ConcurrencyLimiter` que já existe (`common/concurrency-limiter.ts`) ou uma fila no
  envio.
- **Rastro da confirmação** (revisão security-privacy #3): a API grava só o `email_verified_at`. O
  **0025** (carteira e saque) guarda IP e data da confirmação (ou um evento de auditoria) antes de o
  e-mail verificado liberar dinheiro (regras 4.5, 11 e 12).
- **O e-mail da API usar o `VERIFY_EMAIL_ACTION_LABEL`** (revisão componentization #8): este plano não
  muda a API. A constante nasce no `shared` e o app a usa (botão e aviso); o
  `email-verification.mail.ts` passa a usá-la no **0027** (revisão dos textos antes das lojas). Até lá,
  o e-mail diz "confirmar e-mail" em minúsculas, o mesmo rótulo.

## Divisão

A linha 0017 do `docs/MVP.md` juntava três telas. Estimada inteira, passava de ~2.000 linhas de código
e testes (confirmar e-mail ~520, minha conta ~400, excluir conta ~650, mais a refatoração das telas de
link), acima do teto de ~1.300. Dois planos, cada um num domínio:

| Plano    | Entrega                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Estimativa             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| **0017** | Este plano, em **dois PRs**: (1) o módulo das telas de link genérico e o `ContentPage`; (2) `/verify-email`, Minha conta com o pedido de verificação, a releitura no primeiro plano, o `anchor` do `(app)`.                                                                                                                                                                                                                                                                                                                                                                                                      | PR 1 ~500; PR 2 ~1.290 |
| **0018** | Excluir conta: rota `(app)/delete-account`, link "Excluir conta" em Minha conta; texto antes da senha (contrato da tela da STACK.md); `POST /auth/account/delete` com o escopo da conta; `403` → "Senha incorreta."; `409 active_load` → `activeLoadMessage(role, loadStatus)` (tabela da decisão 7 do 0008, `switch` exaustivo); `429`/`503` pelo `useSubmit`; `401` pelo `messageForSignedInAction` (proposta: `sessionExpiry` padrão `"end"`, e não `"return"` como no 0009, decisão 12, para o `handleExpiredToken` decidir); `204` → `endSession("account_deleted")` (escopo `account`) e o aviso no login. | ~650                   |

**Por que dois PRs no 0017** (reestimativa da consolidação): os achados aceitos das revisões somaram
~270 linhas (gatilho de primeiro plano no `AuthProvider`, `refreshUser` sem escrita quando nada mudou,
`useLinkOutcome`, `emailVerificationOf`, `EmailVerificationSection`, `messageForSignedInAction` e os
testes por diferença de chamadas), e o total foi a ~1.790 linhas de código e testes. O refactor do
módulo de link (Solução 1) não depende de nada novo e se prova sozinho (a suíte de tela da Nova senha
passa, e o diff dela só troca referências aos textos; decisão 2), então vira o **PR 1** (`refactor(mobile): share the link outcome and page between
link screens`, branch `refactor/link-screens`). O resto é o **PR 2**, na `feat/account-settings`.
Ficam no mesmo plano, sem número novo, para não renumerar de novo o `docs/MVP.md` e as citações: o PR
1 não entrega tela nova e só existe para o PR 2. Se o PR 2 passar de ~1.300 na implementação, o
implementador avisa antes de abrir; o candidato a sair é o gatilho de primeiro plano com o
`refreshUser` sem escrita (Solução 2, ~130 linhas com testes), como PR próprio entre os dois.

Renumeração (`docs/MVP.md` já atualizado e formatado): excluir conta **0018**; Pix 0018 → **0019**;
código 0019 → **0020**; rastreio no app 0020 → **0021**; pontos e mapa 0021 → **0022**; canhoto 0022 →
**0023**; fechamento 0023 → **0024**; carteira 0024 → **0025**; rotinas 0025 → **0026**; termos e lojas
0026 → **0027**. As citações no código e na STACK.md são renumeradas no commit de docs do PR 2
(Solução 7), como nas divisões anteriores.

## Solução

### 1. Módulo das telas de link genérico (PR 1; `src/links/`; Auditoria do 0015, Escalabilidade e Legibilidade)

O 0015 deixou o `resetPasswordView` e o mapeamento erro → resultado dentro da Nova senha, e a
Auditoria pediu "uma versão própria ou uma genérica" quando o 0017 repetisse o padrão. Fica a
genérica. **Um nome por estado do link no módulo inteiro** (revisão smells #1): os nomes do `LinkView`
(`noLink`, `incomplete`, `invalid`, `ready`) valem também para o `LinkProblem` e para as telas; o
`LinkToken` do `use-link-token.ts` (`none`/`malformed`/`ready`) é a entrada crua e só o `linkView` o lê.

**`src/links/link-view.ts`** (arquivo novo):

```ts
/** A link result of a confirmation: carries the token that produced it (never applies to another). */
export type LinkOutcome =
  | { kind: "invalid" | "incomplete"; token: string }
  | { kind: "tooManyAttempts"; token: string; message: string };

/** What a link screen shows when its link cannot be used (the `LinkProblem` input). */
export type LinkProblemView =
  | { kind: "noLink" }
  | { kind: "incomplete" }
  | { kind: "invalid"; message: string | null };

/** `F`: the screen's final outcomes, returned as they are. */
export type LinkView<F> = F | LinkProblemView | { kind: "ready"; token: string; replaced: boolean };

/**
 * Pure (0015, Solução 2): 1. a final outcome wins over any link; 2. a link outcome while it applies
 * (the token is forgotten or is still the one that produced it); 3. no link; 4. a cut link; 5. ready.
 */
export function linkView<F extends { kind: string }>(input: {
  link: LinkToken;
  replaced: boolean;
  outcome: LinkOutcome | F | null;
  isFinal: (outcome: LinkOutcome | F) => outcome is F;
}): LinkView<F>;

/**
 * Pure: the link outcome of a failed confirmation. `null` means "not about the link: the screen
 * decides" (`503`, network, unexpected, `invalid_body` without `token`; the token stays).
 * `invalid_token` → invalid; `too_many_attempts` → the `LINK_TOO_MANY_ATTEMPTS` text with its wait
 * (only invalid tokens are counted); `invalid_body` with `token` → incomplete.
 */
export function linkOutcomeFor(error: ClientError, token: string): LinkOutcome | null;

/** `invalid` and `tooManyAttempts` forget the token (it never passes again); `incomplete` keeps it. */
export function forgetsToken(outcome: LinkOutcome): boolean;
```

- O `appliesTo` (hoje privado no `reset-password-view.ts`) muda para cá, sem mudar a regra.
- **Direção `links → api`** (revisão componentization #2): o `linkOutcomeFor` importa `ClientError` e
  `messageForError` do `api/`. Para não fechar um ciclo, o texto do `invalid_token` passa a ser do
  `api/error-messages.ts` (`INVALID_TOKEN_MESSAGE`, o mesmo literal de hoje), e o `link-messages.ts` o
  reexporta como `LINK_INVALID_MESSAGE` (telas e testes atuais não mudam; o `link-messages.test.ts`
  continua conferindo o literal). O `api/` deixa de importar de `links/`.

**`src/links/use-link-outcome.ts`** (revisão smells #3; arquivo novo): a regra "um resultado final
vence tudo e nunca é trocado" e "grava o resultado antes de esquecer o token" num lugar só.

```ts
export function useLinkOutcome<F extends { kind: string }>(
  path: LinkTokenPath,
  isFinal: (outcome: LinkOutcome | F) => outcome is F,
): {
  outcome: LinkOutcome | F | null;
  /** Keeps a final outcome for good; stores `next` first, then forgets `token` (if it is still the
   * path's) when `next` is final or `forgetsToken(next)`. */
  report(next: LinkOutcome | F, token: string): void;
};
```

O estado fica acima do `key` do formulário (a tela chama o hook; o formulário recebe o `report`). O
`keepOutcome` da Nova senha e os `onOutcome` + `forgetIfCurrent` repetidos no `send` dela somem.

**`LinkProblem`** (`link-problem.tsx`; revisão smells #1 e #2):

```ts
/** The way to a new link: one choice, so no prop is silently ignored. */
export type LinkNext = { kind: "request"; href: Href } | { kind: "hint"; text: string } | null;

type LinkProblemProps = {
  problem: LinkProblemView; // its `message` (the `429` text) replaces the default text
  path: LinkTokenPath; // the native "no link" text of the path
  platform: string | undefined;
  next: LinkNext;
};
```

`request` desenha "Pedir um novo link" (`replace withAnchor`, como hoje); `hint` desenha o texto depois
do texto do problema; `null`, nada. Cada tela tem um caso só para os três problemas (`default:
<ContentPage><LinkProblem problem={view} …/></ContentPage>`).

**Textos por caminho** (`link-messages.ts`; revisões scalability #2 e componentization #5):

```ts
export const LINK_TEXTS: Record<LinkTokenPath, { noLinkNative: string; replaced: string }> = {
  [RESET_PASSWORD_PATH]: { noLinkNative: /* o de hoje */, replaced: /* LINK_REPLACED_MESSAGE de hoje */ },
  [VERIFY_EMAIL_PATH]: {
    noLinkNative: "Abra o link do e-mail no navegador do celular.",
    replaced: "O link desta página mudou. Só confirme se você acabou de abrir outro link do nosso e-mail.",
  },
};
export function noLinkMessage(platform: string | undefined, path: LinkTokenPath): string; // web: o de hoje
```

Um caminho novo no `LINK_TOKEN_PATHS` do `shared` quebra o `tsc` até ganhar os textos. O
`LINK_REPLACED_MESSAGE` sai (a Nova senha lê `LINK_TEXTS[RESET_PASSWORD_PATH].replaced`). O texto
"Para pedir outro link, entre no app e abra Minha conta." **não** fica em `links/`: é da tela do
`/verify-email` (Solução 4), que o passa no `next`.

**`ContentPage`** (`src/components/content-page.tsx`; revisão componentization #3): `ContentPage({
title, children })` com o `Stack.Title` e o `ScrollView` com `FORM_MAX_WIDTH`, `padding` e `gap` (o
`Page` de hoje da Nova senha). Usado pela Nova senha, pela inicial e pelos termos neste PR (as duas
cópias do bloco saem), e pelas telas do PR 2. Não é arquivo de `links/`, então não entra no
`LINK_SCREEN_FILES`.

**Fim do aviso de reenvio** (revisão smells #6): `resendAgainText(coolingDown)` em
`hooks/use-resend-cooldown.ts`, ao lado do `RESEND_COOLDOWN_SECONDS` ("Você pode pedir de novo {wait}."
/ "Não chegou? Você pode pedir de novo."). O `sentMessage` do 0016 passa a usá-lo; o literal é
conferido no `use-resend-cooldown.test.tsx`, e o `forgot-password-screen.test.tsx` passa sem edição.

**Nova senha migrada, sem mudança de comportamento:**

- `reset-password-view.ts`: `ResetFinal = { kind: "signedIn" } | { kind: "storeFailed" }`, `isResetFinal`
  e `resetPasswordView` reduzido ao `linkView` mais o `signedInAs` (e-mail mascarado) no `ready`. A
  visão `form` passa a se chamar `ready`.
- `reset-password-screen.tsx`: `useLinkOutcome(RESET_PASSWORD_PATH, isResetFinal)`, o `send` usa
  `linkOutcomeFor(failure, token)` e `report`; só o `invalid_body` com `password` fica na tela (o
  `null` do `linkOutcomeFor`); os três `LinkProblem` viram um (`next` = `request` para
  `/forgot-password` sem sessão, senão `null`); `ContentPage` no lugar do `Page`.
- **Prova do refactor:** o `reset-password-screen.test.tsx` passa, e o diff dele só troca referências
  aos textos (decisão 2), sem mudar asserção nem passo. O
  `reset-password-view.test.ts` perde os casos de precedência (agora em `link-view.test.ts` e
  `use-link-outcome.test.tsx`) e fica com o mapeamento do `ready` (`signedInAs`).

**`entry.test.ts`**: `LINK_SCREEN_FILES` ganha `link-view.ts` e `use-link-outcome.ts`. E fecha a
Auditoria do 0016, Edge 14: a listagem usa `withFileTypes` e falha se `src/links/` tiver uma subpasta.

**`LinkProblem` com grupo de `anchor`** (Auditoria do 0016, Manutenibilidade): rotas de teste
`(probe)/_layout` com `unstable_settings: { anchor: "start" }`, `(probe)/start` e `(probe)/target`;
`next={{ kind: "request", href: "/target" }}` a partir de `/probe` (raiz) → depois do toque, caminho
`/target`, `router.canGoBack()` verdadeiro e `router.back()` leva a `/start`. Para isso o
`render-with-auth.tsx` aceita em `routes` também um módulo de rota (`{ default, unstable_settings }`),
que o `renderRouter` já aceita (`context-stubs.d.ts`).

### 2. Cliente, store e contexto (PR 2; regras 3 e 11; contrato do `401` do 0015; escopo da conta do 0012)

- **Escopo** (revisão componentization #6 e testability #2): `RequestScope = { token: string; signal:
  AbortSignal }` em `api/client.ts`. No store, `AccountScope = RequestScope & { userId: string }`, e o
  `accountScope()` devolve o `user.id` da sessão junto (`null` sem sessão). O `api/` continua sem
  importar de `features/`.
- `src/api/auth-api.ts`:
  - `requestEmailVerification(api, scope: RequestScope): Promise<ApiResult<undefined>>` → `POST
    /auth/email-verification/request`, sem corpo, `response: null`, `auth: { token: scope.token }`,
    `signal: scope.signal`, `sessionExpiry` padrão (`"end"`: o `401` passa pelo `handleExpiredToken`
    do store, que adota a sessão mais nova de outra aba ou encerra).
  - `confirmEmailVerification(api, body: EmailVerificationConfirm): Promise<ApiResult<undefined>>` →
    `POST /auth/email-verification/confirm`, `response: null`, `auth: false` (a rota é pública; o
    token do link é a credencial; **nunca** sai com `Authorization`, nem entrado).
- `src/api/error-messages.ts` (revisão smells #5):
  - `SIGNED_IN_ACTION_FAILED = "Não foi possível concluir. Tente de novo."` (item 1 do contrato do
    `401`).
  - `messageForSignedInAction(error: ClientError, overrides?: Omit<MessageOverrides,
    "unauthorized">): string`: o `messageForError` com o `unauthorized` sempre trocado pelo texto
    neutro, aplicado por último. O tipo impede uma tela de sobrescrevê-lo. Toda ação autenticada de tela
    usa essa função (Minha conta agora; excluir conta no 0018, com `{ forbidden: "Senha incorreta." }`).
    O texto padrão do `unauthorized` não muda (o login ainda o usa pelo aviso `session_expired`).
- **Store** (`session-store.ts`):
  - **`refreshUser` sem escrita quando nada mudou** (revisão scalability #1): depois do `ok` e das
    conferências de geração, se `sameUser(state.user, novo)` e `sameUser(stored.user, novo)` (a função
    que já existe), sai sem `setState` nem `storage.write`. Nenhum consumidor do `useAuth` re-renderiza
    à toa a cada foco.
  - **`requestRefresh(): void`** (revisão workaround #1): `refreshRunner = createCoalescedRunner(
    refreshUser, () => true)`, o `CoalescedRunner` que já existe. Uma rajada (foco e primeiro plano
    juntos) vira no máximo um `GET /auth/me` em andamento e um na fila; um pedido durante uma leitura
    nunca se perde (a fila lê de novo, e a resposta da última leitura é a que vale). O `dispose` cancela
    a fila. O `refreshUser` direto continua para o `hydrate`, a adoção e os testes.
- **`AuthProvider`** (`auth-context.tsx`; revisão workaround #1): um `useEffect` liga
  `AppState.addEventListener("change", …)` e chama `store.requestRefresh()` só em `"active"` (no web, o
  `react-native-web` liga isso ao `visibilitychange`); a limpeza chama `remove()`. Vale para o app
  inteiro: o saque do 0025 herda a regra pronta. Fica no `AuthProvider`, a ponte com a UI, e não no
  store: as tarefas de segundo plano do 0021 usam o store sem árvore e não precisam do gatilho.
- `useAuth()` ganha `accountScope` e `requestRefresh`. É o primeiro consumidor de tela do escopo.
- **Quem pode e precisa confirmar** (revisão smells #4; regras 3 e 4.5, espelho do `@Roles("driver")`):
  `src/features/account/email-verification.ts`, função pura `emailVerificationOf(user: AuthUser):
  "notApplicable" | "verified" | "pending"` (embarcador → `notApplicable`; motorista → pelo
  `emailVerified`). Minha conta faz o `switch` sobre ela; o `/verify-email` usa `=== "pending"`; o 0025
  a reusa.

### 3. Minha conta (PR 2; `/account` no grupo `(app)`; regras 3, 4.5, 11 e 13)

**Rota:** `src/app/(app)/account.tsx` (arquivo fino) → `src/features/account/account-screen.tsx`
(`AccountScreen`, pasta nova do domínio "conta"; a tela de exclusão do 0018 fica ao lado). A direção das
features é `account → auth` (nunca o contrário). `ContentPage` com o título "Minha conta". Aberta pelo
link "Minha conta" da tela inicial (`<Link href="/account">`, `push`: "voltar" devolve a inicial),
logo acima da linha "Você entrou como {e-mail}", que **fica** (STACK.md, contrato do `peek`).

**`anchor` do `(app)`** (Auditoria do 0016, Modelagem e Manutenibilidade; revisão componentization #7):
`src/app/(app)/_layout.tsx` passa a exportar `unstable_settings = { anchor: APP_HOME }` (de
`route-names.ts`, a mesma fonte do reset do `AccountStack`), como o `(auth)` faz com o login. Assim
`/account` aberto direto (recarregar no web) ou pelo "Pedir um novo link" (`replace withAnchor`) fica
com a tela inicial embaixo, e o "voltar" do cabeçalho existe.

**Conteúdo**, de cima para baixo:

1. "E-mail" e o e-mail **inteiro** (`selectable`; é a conta de quem está vendo).
2. "Tipo de conta" e o rótulo do papel: `ROLE_LABEL: Record<AuthUser["role"], string> = { driver:
   "Motorista", shipper: "Embarcador" }` (revisão smells #8; o `Record` já é exaustivo pelo tipo).
3. "Confirmação do e-mail", pelo `emailVerificationOf(user)`:
   - `notApplicable` (embarcador; não saca, regras 3 e 4.5): nada, nem o rótulo.
   - `verified`: "E-mail confirmado." Nada mais.
   - `pending`: `<EmailVerificationSection email={user.email} />` (abaixo). Montada **só** nesse caso
     (revisão componentization #4): o embarcador não monta os hooks do envio, e quando `emailVerified`
     vira `true` a seção desmonta e o estado do envio some junto.
4. `<Link href="/terms">` "Termos de uso e privacidade" (a rota fica fora dos grupos e abre entrada).

O papel escolhe a tela, nunca uma permissão: se o papel guardado estiver errado, a API responde `403`
e a seção mostra o texto padrão do `forbidden`.

**Releitura no foco**: `useFocusEffect` (`expo-router`) chama `requestRefresh()`. A volta ao primeiro
plano é do `AuthProvider` (Solução 2); a tela não liga `AppState`. Quando `emailVerified` vira `true`, a
seção vira "E-mail confirmado." No web, a aba que confirmou e está entrada na mesma conta grava o `user`
novo, e as outras abas o adotam pelo `TabSync` ("mesmo token e `user` diferente → só o `user`", 0013).

**`EmailVerificationSection`** (`src/features/account/email-verification-section.tsx`): "E-mail não
confirmado. Você precisa confirmar o e-mail para sacar o prêmio.", um `FormAlert` (precedência: o texto
de interrupção, senão o erro do envio, senão o aviso do último `202` em `tone="info"`, senão nada; a
mesma ordem do 0016) e o `SubmitButton` com `onPress` (fora de `FormScreen`: não há campo): "Enviar link
de confirmação" antes do primeiro `202` e "Enviar de novo" depois, `busyLabel "Enviando…"`,
`disabled={submit.coolingDown || cooldown.coolingDown}`.

**Envio** (`send`, só no toque):

1. `if (cooldown.isCoolingDown()) return;` (ref, como no 0016; provada no `use-resend-cooldown.test.tsx`).
2. `const scope = accountScope(); if (scope === null) return;` (contrato do escopo). `setInterrupted(false)`.
3. `const result = await submit.submit(() => authApi.requestEmailVerification(api, scope));`
4. `null` (duplo toque, esperando) → nada.
5. **Escopo abortado** (revisão testability #2): `if (scope.signal.aborted) { if
   (accountScope()?.userId === scope.userId) setInterrupted(true); return; }`. O store aborta o escopo
   em **toda** troca de token. Outra conta: a seção sai calada (o `AccountStack` já remonta a área
   entrada; nada de estado da conta anterior). **A mesma conta** (outra aba entrou de novo como A, ou a
   adoção depois de um `401`): a tela não remonta, então mostra `SIGNED_IN_ACTION_FAILED` ("Não foi
   possível concluir. Tente de novo."), sem depender da ordem das microtarefas; o botão volta, e a cota
   da API (3/h) segura o reenvio.

| Resultado                                  | Tela                                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `202`                                      | `setSent(true)`, `cooldown.start()` e `requestRefresh()` (revisão workaround #2). Aviso "Enviamos um link para {e-mail}…" (abaixo)                             |
| `401`                                      | `messageForSignedInAction(error)`: "Não foi possível concluir. Tente de novo."; o store decide a sessão (contrato do 0015). Adotada outra sessão de A: passo 5 |
| `403 forbidden`                            | texto padrão ("Esta ação não está disponível para o seu tipo de conta.")                                                                                       |
| `429`                                      | "Muitas tentativas. Tente de novo {wait}."; o `useSubmit` desliga pelo `Retry-After` e limpa o texto ao religar                                                |
| `503`, rede, inesperado                    | texto padrão; `503` desliga por `max(Retry-After, 1)` s                                                                                                        |
| escopo abortado, mesma conta (`userId`)    | "Não foi possível concluir. Tente de novo." (passo 5)                                                                                                          |
| escopo abortado, outra conta ou sem sessão | nada (passo 5)                                                                                                                                                 |

**`202` de uma conta já confirmada** (revisão workaround #2): a API responde `202` sem enviar e-mail
(0006). O `requestRefresh()` depois do `202` traz `emailVerified: true`, e a seção desmonta: a tela
mostra "E-mail confirmado." sem o aviso falso. A API dizer "já confirmado" mudaria o contrato do 0006 e
fica fora do MVP.

**Texto do aviso** (função pura `verificationSentMessage(email, coolingDown)`, exportada da seção e
testada sem render): `` `Enviamos um link para ${email}. Abra o link e toque em
'${VERIFY_EMAIL_ACTION_LABEL}'. Confira também a caixa de spam. ${resendAgainText(coolingDown)}` ``.
O `VERIFY_EMAIL_ACTION_LABEL = "Confirmar e-mail"` fica em `packages/shared/src/links.ts` (revisão
componentization #8), usado pelo aviso e pelo botão do `/verify-email`. O texto muda quando a espera
acaba, então o `FormAlert` anuncia de novo no iOS (0014, testability 8). Não diz "se houver uma conta":
a conta é a de quem está entrado.

**Sem `sentTo`:** a espera vale para o único e-mail possível, o da conta. Outra conta remonta a tela
(e zera a espera) pelo `AccountStack`; abrir `/terms` por cima não desmonta, e a espera continua.

**Contrato do `401`** (0015), aplicado: (1) texto neutro, nunca "Sua sessão terminou", pelo
`messageForSignedInAction` e pelo passo 5. (2) A ação não envia dados digitados e está dentro de
`(app)`; o `AccountStack` remonta a área entrada quando o `user.id` muda. (3) Os testes usam o store
real com `{ tabs: true }`.

**Privacidade:** o e-mail aparece só na tela da própria conta; nada em `params`, `href` ou `console`
(testado). Nenhum dado novo guardado no aparelho: **nenhum cleaner novo** em `LOCAL_DATA_CLEANERS`, e
o `ADOPTION_REVIEWED_CLEANERS` não muda.

### 4. Confirmar e-mail (PR 2; `/verify-email`, fora dos grupos; contrato do fragmento, itens 1 a 6)

**Rota:** `src/app/verify-email.tsx` (arquivo fino) → `src/features/account/verify-email-screen.tsx`
(revisão componentization #1: a confirmação do e-mail não mexe em credencial nem sessão, e fica ao lado
da Minha conta e do `emailVerificationOf`; direção `account → auth`). `VerifyEmailScreen` →
`VerifyEmailContent({ platform })`, como a Nova senha. `VERIFY_EMAIL_ROUTE = "verify-email"` em
`route-names.ts` (o `VERIFY_EMAIL_PATH` do `shared` sem a `/`; testado como o `RESET_PASSWORD_ROUTE`) e
`<Stack.Screen name={VERIFY_EMAIL_ROUTE} options={{ headerShown: true }} />` no `RootNavigator`. Título
"Confirmar e-mail" (`ContentPage`). A captura do 0014 já tira o token da barra.

**Estado** (sem view própria; o `verify-email-view.ts` do rascunho sai): `type Verified = { kind:
"verified" }`, `isVerified`, `useLinkOutcome(VERIFY_EMAIL_PATH, isVerified)` e `linkView({ link,
replaced, outcome, isFinal: isVerified })`. O `verified` vence qualquer link (um `204` atrasado de um
link antigo depois de um link novo ainda mostra a confirmação e deixa o link novo guardado) e nunca é
trocado por um resultado posterior: as duas regras são do `useLinkOutcome` e do `linkView`.

| Visão                             | Tela                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `noLink`, `incomplete`, `invalid` | `<LinkProblem problem={view} path={VERIFY_EMAIL_PATH} platform={platform} next={next} />` (o `invalid` com o texto do `429` quando houver)                                                                                                                                                                                                                                                                                     |
| `ready` (`key={token}`)           | aviso do link trocado (`replaced`, `LINK_TEXTS[VERIFY_EMAIL_PATH].replaced`), "Toque no botão para confirmar o e-mail da sua conta.", o aviso do item 6 do contrato ("Só confirme se foi você quem criou uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página."), `FormAlert` do erro, `SubmitButton` `VERIFY_EMAIL_ACTION_LABEL` / "Confirmando…" (`onPress`; `disabled={coolingDown}`) e `ExitToStart` |
| `verified`                        | "O e-mail deste link foi confirmado. Você já pode voltar ao app." (`FormAlert tone="info"`, anunciado; revisão security-privacy #2: neutro quanto à conta) e `<Link href="/" dismissTo>` "Ir para o início"                                                                                                                                                                                                                    |

**`next`** (derivado a cada render; uma escolha só, revisão smells #2):

- entrado e `emailVerificationOf(user) === "pending"` → `{ kind: "request", href: "/account" }` (só
  quem pode pedir: a rota é de motorista e só abre entrado);
- sem sessão → `{ kind: "hint", text: VERIFY_SIGNED_OUT_HINT }`, com `VERIFY_SIGNED_OUT_HINT = "Para
  pedir outro link, entre no app e abra Minha conta."` exportado da tela;
- senão (embarcador, motorista confirmado) → `null`.

O `withAnchor` fixo do `LinkProblem` vale também para o `(app)`, que ganhou `anchor` (Solução 3):
`router.back()` depois do toque leva a `/`.

**Envio** (só no toque; item 4 do contrato): `emailVerificationConfirmSchema.safeParse({ token })` (o
token já é `ready`; a validação só estreita o tipo) e `submit.submit(() =>
authApi.confirmEmailVerification(api, data))`.

| Resultado                    | Tela                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `204`                        | `report({ kind: "verified" }, token)` (grava e esquece o token) e `requestRefresh()` (sem sessão, não faz nada) |
| `400 invalid_token`, `429`   | `linkOutcomeFor` → `invalid` (com o texto do `429` e a espera) e `report` (esquece o token); sem botão          |
| `400 invalid_body` (`token`) | `incomplete` pelo `report`; o token fica                                                                        |
| `503`, rede, inesperado      | `linkOutcomeFor` → `null`: texto padrão; o token fica; `503` desliga o botão por `max(Retry-After, 1)` s        |
| `skipped`                    | nada                                                                                                            |

**Por que fica na página depois do `204`** (item 5 do contrato, ajustado): a confirmação não devolve
sessão, e quem abre o link é quase sempre o motorista no navegador do celular, que vai voltar ao app.
Sair para `/` mandaria quem está sem sessão ao login sem dizer que deu certo. A tela mostra a
confirmação e a saída; o token já foi esquecido, então nada pode ser reenviado. A STACK.md ganha essa
exceção no item 5.

**Sem ação autenticada:** a confirmação é `auth: false` e não tem campo digitado, então o item (2) do
contrato do `401` não se aplica (nada é enviado em nome de uma conta). A tela não mostra a conta
entrada: o link confirma a conta para a qual foi enviado, o aviso do item 6 cobre quem não criou a
conta, e o texto do `verified` não diz qual conta foi. A sessão adotada de outra aba só muda o `next`.

**Privacidade:** o token só existe no `linkTokens` (memória) e no corpo do `POST`; **nenhum
`Authorization` no `POST`, também entrado** (testado; revisão security-privacy #1); nada em `console`
(testado).

### 5. Home

`HomeContent` ganha `<Link href="/account" style={linkStyle}><Text>Minha conta</Text></Link>` acima de
"Você entrou como {e-mail}", para os dois papéis e as duas plataformas (PR 2). O `ContentPage` entra no
PR 1.

### 6. Testes: suporte

- `render-with-auth.tsx` (PR 1): `routes` aceita módulo de rota (Solução 1).
- `src/test/app-state.ts` (PR 2; revisão testability #3): `captureAppState()` faz `mockClear()` no
  `AppState.addEventListener` do preset do jest, guarda só as chamadas com `"change"` feitas depois e
  devolve `emit(state)` e o `remove` daquela chamada (`mock.results[i].value.remove`). O projeto não tem
  `clearMocks`, então sem isso as chamadas de testes anteriores contam.
- **Medir pela diferença** (revisão testability #1): o `renderWithAuth` chama `store.hydrate()`, que já
  dispara um `GET /auth/me`. Todo teste de releitura guarda `n = callsTo("GET /auth/me").length` antes
  do gatilho, espera `n + 1` depois e responde **esse** pedido (`callsTo(…).at(-1).answer(…)`). Um
  `script` feito antes do gatilho não prova nada.

### 7. Documentação e renumeração (PR 2)

- STACK.md, "App": linha de abertura com "confirmar e-mail e minha conta (0017)" e "excluir conta
  (0018) vem depois". "Rotas": `/account` no `(app)` com `anchor = APP_HOME`; `/verify-email` com
  `VERIFY_EMAIL_ROUTE`. "Telas de link": `link-view.ts` (`LinkOutcome`, `LinkProblemView`, `linkView`,
  `linkOutcomeFor`, `forgetsToken`), `useLinkOutcome`, `LinkNext`, `LINK_TEXTS`, direção `links → api`,
  `ContentPage`. Contrato do fragmento, item 5: "/verify-email mostra a confirmação na própria página
  (não há sessão devolvida)". Item novo "Minha conta" (seção do motorista, `emailVerificationOf`,
  releitura no foco; volta ao primeiro plano no `AuthProvider`, coalescida). Contrato do `401`:
  `messageForSignedInAction` e o caso do escopo abortado da mesma conta. "Escopo da conta":
  `RequestScope`, `userId` no `AccountScope`, "Primeiros consumidores: 0017 (pedido de verificação),
  0018 (exclusão) e 0019 (Pix)". (O PR 1 atualiza só a parte "Telas de link" que ele muda.)
- **Renumeração** (+1 para tudo ≥ 0018, do maior para o menor; e o 0017 que fala da **exclusão** vira
  0018): na STACK.md (41 citações; as de exclusão são "A tela do 0017 mostra" e "Contrato da tela
  (0017)") e nos comentários de `apps/mobile/src`, `apps/api/src` e `packages/shared/src` (33
  citações em 22 arquivos, por `grep -rnE "\b00(1[7-9]|2[0-6])\b"`, nunca em `apps/api/drizzle`, que
  não se edita). Conferidos à mão: `session-store.ts` ("plan 0017 maps its notice" e "Plan 0017 adds
  account_deleted" → 0018; "Plan 0018 hooks onAccountChange" e "from plan 0018 on" → 0019;
  "plan 0020" das tarefas → 0021), `local-data.ts`, `auth-api.ts` ("Plans 0010-0018"),
  `root-navigator.tsx` e `exit-to-start.tsx` ("0015 and 0017" continua: `/verify-email` é deste
  plano).

## Pendências herdadas

| Origem                                                  | Item                                                                             | Aqui                                                                    |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 0015, Auditoria, Escalabilidade                         | `resetPasswordView` específico; o 0017 precisa de uma versão própria ou genérica | Solução 1 (`linkView` e `useLinkOutcome` genéricos; as duas telas usam) |
| 0015, Auditoria, Legibilidade                           | mapeamento erro → resultado numa função pura                                     | Solução 1 (`linkOutcomeFor`)                                            |
| 0015, Solução 5 (contrato do `401`)                     | "o 0017 aplica"                                                                  | Soluções 2 e 3; testes com o store real                                 |
| 0016, Auditoria, Manutenibilidade                       | teste do `LinkProblem` com uma rota de grupo com `anchor` no próprio arquivo     | Solução 1 (fim)                                                         |
| 0016, Auditoria, Modelagem (`withAnchor` fixo)          | reconferir para o grupo de destino do 0017                                       | Solução 3 (`anchor` do `(app)`) e teste do `router.back()`              |
| 0016, Auditoria, Modelagem (`sentTo` em estado e ref)   | helper único                                                                     | Fora de escopo (sem `sentTo` aqui)                                      |
| 0016, Auditoria, Edge 14 (`BOOT_FILES` não recursivo)   | falhar com subpasta                                                              | Solução 1 (`withFileTypes`)                                             |
| 0016, Fora de escopo                                    | reusar o `useResendCooldown` e passar o próprio caminho de pedido                | Soluções 1 (`resendAgainText`, `LinkNext`), 3 e 4                       |
| 0014/0016, `peek`                                       | contrato do plano que pedir CPF ou Pix                                           | Fora de escopo (0025)                                                   |
| 0009 decisão 12; `session-store.ts` (`account_deleted`) | aviso e escopo da exclusão                                                       | 0018                                                                    |

## Arquivos

Linhas: código e testes alterados (`+`/`−` quando há remoção relevante).

**PR 1 — `refactor/link-screens`**

| Arquivo                                                      | Criar / alterar | O quê                                                                                            | Linhas   |
| ------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------ | -------- |
| `apps/mobile/src/links/link-view.ts`                         | criar           | `LinkOutcome`, `LinkProblemView`, `LinkView<F>`, `linkView`, `linkOutcomeFor`, `forgetsToken`    | 80       |
| `apps/mobile/src/links/link-view.test.ts`                    | criar           | precedência com e sem final (`it.each`), `appliesTo`, mapeamento de cada código, `forgetsToken`  | 110      |
| `apps/mobile/src/links/use-link-outcome.ts`                  | criar           | `useLinkOutcome(path, isFinal)`                                                                  | 35       |
| `apps/mobile/src/links/use-link-outcome.test.tsx`            | criar           | final nunca trocado; grava antes de esquecer; esquece só o token atual; `incomplete` não esquece | 55       |
| `apps/mobile/src/links/link-messages.ts`                     | alterar         | `LINK_TEXTS`, `noLinkMessage(platform, path)`, reexporta `LINK_INVALID_MESSAGE`                  | +20/−12  |
| `apps/mobile/src/links/link-messages.test.ts`                | alterar         | textos por caminho (`it.each`)                                                                   | 20       |
| `apps/mobile/src/links/link-problem.tsx`                     | alterar         | `problem`, `path`, `next: LinkNext`                                                              | +20/−20  |
| `apps/mobile/src/links/link-problem.test.tsx`                | alterar         | os três `next`; texto nativo por caminho; grupo com `anchor`                                     | 60       |
| `apps/mobile/src/components/content-page.tsx`                | criar           | `ContentPage`                                                                                    | 25       |
| `apps/mobile/src/api/error-messages.ts`                      | alterar         | `INVALID_TOKEN_MESSAGE` (sai o import de `links/`)                                               | 4        |
| `apps/mobile/src/hooks/use-resend-cooldown.ts` e `.test.tsx` | alterar         | `resendAgainText` e o literal                                                                    | 14       |
| `apps/mobile/src/features/auth/forgot-password-screen.tsx`   | alterar         | `resendAgainText`                                                                                | +2/−4    |
| `apps/mobile/src/features/auth/reset-password-view.ts`       | alterar         | `ResetFinal`, `isResetFinal`, delega ao `linkView`                                               | +15/−40  |
| `apps/mobile/src/features/auth/reset-password-view.test.ts`  | alterar         | fica só o `signedInAs` do `ready`                                                                | +10/−50  |
| `apps/mobile/src/features/auth/reset-password-screen.tsx`    | alterar         | `useLinkOutcome`, `linkOutcomeFor`, um `LinkProblem`, `ContentPage`                              | +35/−95  |
| `apps/mobile/src/features/home/home-screen.tsx`              | alterar         | `ContentPage`                                                                                    | +3/−12   |
| `apps/mobile/src/features/legal/terms-screen.tsx`            | alterar         | `ContentPage`                                                                                    | +3/−12   |
| `apps/mobile/src/entry.test.ts`                              | alterar         | `LINK_SCREEN_FILES` com os dois arquivos; `withFileTypes` e falha com subpasta                   | 12       |
| `apps/mobile/src/test/render-with-auth.tsx`                  | alterar         | `routes` aceita módulo de rota                                                                   | 5        |
| `docs/STACK.md`                                              | alterar         | "Telas de link" do que o PR 1 muda                                                               | ~15      |
| **Total PR 1**                                               |                 | ~+525/−245 (código ~+240/−195 líquido ~+45; testes ~+285/−50)                                    | **~500** |

**PR 2 — `feat/account-settings`**

| Arquivo                                                           | Criar / alterar | O quê                                                                                                                                          | Linhas     |
| ----------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `packages/shared/src/links.ts`                                    | alterar         | `VERIFY_EMAIL_ACTION_LABEL`                                                                                                                    | 2          |
| `apps/mobile/src/api/client.ts`                                   | alterar         | `RequestScope`                                                                                                                                 | 3          |
| `apps/mobile/src/api/auth-api.ts`                                 | alterar         | `requestEmailVerification`, `confirmEmailVerification`; comentário                                                                             | 30         |
| `apps/mobile/src/api/error-messages.ts`                           | alterar         | `SIGNED_IN_ACTION_FAILED`, `messageForSignedInAction`                                                                                          | 15         |
| `apps/mobile/src/api/error-messages.test.ts`                      | alterar         | o `unauthorized` neutro, com e sem override de `forbidden`; os outros códigos iguais                                                           | 20         |
| `apps/mobile/src/features/auth/session-store.ts`                  | alterar         | `AccountScope` com `userId`; `refreshUser` sem escrita quando igual; `requestRefresh` coalescido; `dispose`                                    | 25         |
| `apps/mobile/src/features/auth/session-store.test.ts`             | alterar         | `GET /auth/me` igual → nenhum `write` nem aviso a ouvintes; rajada de `requestRefresh` → um em andamento e um na fila; `accountScope().userId` | 55         |
| `apps/mobile/src/features/auth/auth-context.tsx`                  | alterar         | `AppState` → `requestRefresh`; `accountScope` e `requestRefresh` no `useAuth`                                                                  | 15         |
| `apps/mobile/src/features/auth/auth-context.test.tsx`             | alterar         | `"active"` → um `requestRefresh`; `"background"`/`"inactive"` → nenhum; desmontar chama `remove` uma vez                                       | 45         |
| `apps/mobile/src/test/app-state.ts`                               | criar           | `captureAppState()`                                                                                                                            | 25         |
| `apps/mobile/src/features/account/email-verification.ts`          | criar           | `emailVerificationOf`                                                                                                                          | 15         |
| `apps/mobile/src/features/account/email-verification.test.ts`     | criar           | os dois papéis e os dois estados (`it.each`)                                                                                                   | 20         |
| `apps/mobile/src/features/account/account-screen.tsx`             | criar           | `AccountScreen`, `ROLE_LABEL`, releitura no foco                                                                                               | 70         |
| `apps/mobile/src/features/account/email-verification-section.tsx` | criar           | `EmailVerificationSection`, `verificationSentMessage`, envio com o passo 5                                                                     | 105        |
| `apps/mobile/src/features/account/account-screen.test.tsx`        | criar           | Plano de testes, Minha conta (inclui a seção)                                                                                                  | 360        |
| `apps/mobile/src/app/(app)/account.tsx`                           | criar           | rota fina                                                                                                                                      | 2          |
| `apps/mobile/src/app/(app)/_layout.tsx`                           | alterar         | `unstable_settings = { anchor: APP_HOME }`                                                                                                     | 3          |
| `apps/mobile/src/features/home/home-screen.tsx`                   | alterar         | link "Minha conta"                                                                                                                             | 6          |
| `apps/mobile/src/features/home/home-screen.test.tsx`              | alterar         | o link nos dois papéis; abre `/account` e "voltar" devolve a inicial                                                                           | 20         |
| `apps/mobile/src/features/account/verify-email-screen.tsx`        | criar           | `VerifyEmailScreen`, `VerifyEmailContent`, `VERIFY_SIGNED_OUT_HINT`, formulário com `key={token}`                                              | 120        |
| `apps/mobile/src/features/account/verify-email-screen.test.tsx`   | criar           | Plano de testes, Confirmar e-mail                                                                                                              | 330        |
| `apps/mobile/src/app/verify-email.tsx`                            | criar           | rota fina                                                                                                                                      | 2          |
| `apps/mobile/src/navigation/route-names.ts`                       | alterar         | `VERIFY_EMAIL_ROUTE`                                                                                                                           | 3          |
| `apps/mobile/src/navigation/root-navigator.tsx`                   | alterar         | `Stack.Screen` do `/verify-email`                                                                                                              | 2          |
| `apps/mobile/src/navigation/app-root.test.tsx`                    | alterar         | `/account` aberto direto + `signIn` de B → `/` sem "voltar"; `VERIFY_EMAIL_ROUTE` igual ao caminho do `shared` sem a `/`                       | 25         |
| `docs/STACK.md`                                                   | alterar         | Solução 7                                                                                                                                      | ~40        |
| comentários em `apps/`, `packages/` (22 arquivos)                 | alterar         | renumeração (Solução 7)                                                                                                                        | ~33        |
| **Total PR 2**                                                    |                 | código ~435, testes ~855 (código e testes **~1.290**); docs e comentários ~75                                                                  | **~1.365** |

O PR 2 fica no limite do teto de ~1.300 linhas de código e testes. Se a implementação passar, o
implementador avisa antes de abrir o PR e separa o gatilho de primeiro plano com o `refreshUser` sem
escrita (Solução 2) num PR entre os dois (ver "Divisão").

Commits (cada um verde em lint, typecheck e nos dois projetos jest; antes do `tsc` local dos commits
do PR 2 com rota nova, regenerar o `.expo/types/router.d.ts`, ignorado pelo git, para incluir
`/account` e `/verify-email`, como no 0016):

PR 1:

1. `refactor(mobile): share the link outcome and page between link screens` (Solução 1; a suíte de
   tela da Nova senha sem mudança).
2. `docs: describe the shared link screen module` (STACK.md, "Telas de link").

PR 2:

1. `feat(mobile): re-read the account when the app comes to the foreground` (Solução 2: escopo,
   `refreshUser` sem escrita, `requestRefresh`, `AuthProvider`, `messageForSignedInAction`,
   `emailVerificationOf`; `captureAppState`).
2. `feat(mobile): add the my account screen` (Solução 3, o `requestEmailVerification`, Solução 5 e o
   `anchor`).
3. `feat(mobile): add the confirm email screen` (Solução 4 e o `confirmEmailVerification`).
4. `docs: describe the confirm email and my account screens` (Solução 7, renumeração inclusa).

## Plano de testes

Os testes de tela rodam no projeto jest `native` (iOS), com `renderWithAuth`, `scriptedFetch` e o
store real; o tempo anda com `advance(ms)`. Os de duas abas usam `{ tabs: true }` (contrato do `401`,
item 3). Toda releitura é medida pela diferença de `GET /auth/me` (Solução 6).

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                   | Teste                                               | Tipo       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------- |
| **PR 1.** Refactor sem mudança de comportamento: `forgot-password-screen.test.tsx` passa sem edição; `reset-password-screen.test.tsx` passa com o diff só trocando referências aos textos (decisão 2)                                                                                                                                                                   | testes existentes                                   | componente |
| `linkView`: final vence `noLink`, cortado e outro token; resultado de link vale com o token esquecido ou o mesmo token; outro token ou link cortado o deixa velho; sem link → `noLink`; malformado → `incomplete`; `ready` com `replaced`                                                                                                                               | `link-view.test.ts` (`it.each`)                     | unit       |
| `linkOutcomeFor`: `invalid_token` → `invalid`; `429` com `Retry-After: 720` → `tooManyAttempts` com "…em 12 minutos…"; `invalid_body` com `token` → `incomplete`; com `password`, `503`, `network`, `unexpected` → `null`. `forgetsToken`: `invalid` e `tooManyAttempts` sim, `incomplete` não                                                                          | `link-view.test.ts`                                 | unit       |
| `useLinkOutcome`: um final nunca é trocado por um resultado posterior; o resultado é gravado antes de o token ser esquecido; esquece só se o token ainda é o do caminho; `incomplete` não esquece                                                                                                                                                                       | `use-link-outcome.test.tsx`                         | componente |
| Textos por caminho: `noLinkMessage` web igual nos dois caminhos e nativo diferente; `LINK_TEXTS[…].replaced` por caminho; `LINK_INVALID_MESSAGE === INVALID_TOKEN_MESSAGE`                                                                                                                                                                                              | `link-messages.test.ts` (`it.each`)                 | unit       |
| `LinkProblem`: `next` `request` desenha "Pedir um novo link"; `hint` desenha o texto e nenhum link; `null` nenhum dos dois; texto nativo do "sem link" do `/verify-email`; o `message` do `invalid` troca o texto                                                                                                                                                       | `link-problem.test.tsx` (`it.each`)                 | componente |
| `LinkProblem` com grupo de `anchor` (Auditoria do 0016): a partir de `/probe`, toque → `/target`, `canGoBack()` verdadeiro, `router.back()` → `/start`                                                                                                                                                                                                                  | `link-problem.test.tsx`                             | componente |
| `BOOT_FILES`: `link-view.ts` e `use-link-outcome.ts` estão em `LINK_SCREEN_FILES` e existem; a listagem não tem subpasta (Edge 14 do 0016)                                                                                                                                                                                                                              | `entry.test.ts`                                     | unit       |
| `resendAgainText` com e sem espera (literal)                                                                                                                                                                                                                                                                                                                            | `use-resend-cooldown.test.tsx`                      | unit       |
| **PR 2.** `messageForSignedInAction`: `unauthorized` → "Não foi possível concluir. Tente de novo."; com override de `forbidden`, o `forbidden` muda e o `unauthorized` continua neutro; os outros códigos com o texto padrão                                                                                                                                            | `error-messages.test.ts`                            | unit       |
| Store: `GET /auth/me` com o mesmo `user` → nenhum `storage.write` e nenhum aviso aos ouvintes; `user` diferente → um `write` e um aviso; três `requestRefresh` seguidos → um `GET /auth/me` em andamento e, depois dele, um só; `dispose` cancela a fila; `accountScope()` traz o `userId`                                                                              | `session-store.test.ts`                             | unit       |
| Primeiro plano (`AuthProvider`, `captureAppState`): `emit("active")` → `GET /auth/me` `n + 1`; `"background"` e `"inactive"` → `+0`; desmontar o provider chama o `remove` daquela chamada uma vez                                                                                                                                                                      | `auth-context.test.tsx`                             | componente |
| `emailVerificationOf`: embarcador → `notApplicable` (confirmado ou não); motorista → `verified`/`pending`                                                                                                                                                                                                                                                               | `email-verification.test.ts` (`it.each`)            | unit       |
| Minha conta, conteúdo (regras 3 e 4.5): motorista não confirmado vê e-mail inteiro, "Motorista", "E-mail não confirmado…" e "Enviar link de confirmação"; confirmado vê "E-mail confirmado." sem botão; embarcador vê "Embarcador" e nenhuma seção de confirmação; os dois veem "Termos de uso e privacidade", que abre `/terms`                                        | `account-screen.test.tsx` (`it.each`)               | componente |
| Navegação: "Minha conta" na inicial abre `/account` e "voltar" devolve a inicial; `/account` aberto direto (`initialUrl`) tem `canGoBack()` verdadeiro e `router.back()` → `/` (`anchor`)                                                                                                                                                                               | `home-screen.test.tsx`, `account-screen.test.tsx`   | componente |
| Releitura no foco (regra 3): aberto em `/`, `n = callsTo("GET /auth/me").length`; tocar "Minha conta" → `n + 1`; responder **esse** pedido com `emailVerified: true` → "E-mail confirmado.", sem botão nem aviso. `push("/terms")` e `back()` → `+1`                                                                                                                    | `account-screen.test.tsx`                           | componente |
| Releitura no primeiro plano com Minha conta aberta: `emit("active")` → `+1`, respondido com `emailVerified: true` → "E-mail confirmado."; `emit("background")` → `+0`                                                                                                                                                                                                   | `account-screen.test.tsx`                           | componente |
| `202` (regra 3): um `POST /auth/email-verification/request` sem corpo e com `Authorization` de A; o aviso com o e-mail e "…em 1 minuto."; botão "Enviar de novo" desligado; `advance(59_000)` desligado, `advance(1_000)` → ligado e "Não chegou? Você pode pedir de novo."; o segundo `202` anuncia de novo (`announceForAccessibility` com `toHaveBeenNthCalledWith`) | `account-screen.test.tsx`                           | componente |
| `202` de conta já confirmada (revisão workaround #2): depois do `202`, `GET /auth/me` `n + 1`; respondido com `emailVerified: true` → "E-mail confirmado." e nenhum "Enviamos um link…"                                                                                                                                                                                 | `account-screen.test.tsx`                           | componente |
| Espera e desmontagem: depois do `202`, `push("/terms")` e `back()` → botão ainda desligado; voltar à inicial e abrir de novo → "Enviar link de confirmação" ligado                                                                                                                                                                                                      | `account-screen.test.tsx`                           | componente |
| `verificationSentMessage` com e sem espera (literal, com o `VERIFY_EMAIL_ACTION_LABEL`)                                                                                                                                                                                                                                                                                 | `account-screen.test.tsx` (`it.each`)               | unit       |
| Regra 11: `429` com `Retry-After: 720` → "Muitas tentativas. Tente de novo em 12 minutos.", desligado, um `POST` só, `advance(720_000)` → ligado e o texto some; `503` com `Retry-After: 2` e rede → texto padrão; `403` → texto do `forbidden`; duplo toque com `"hold"` → um pedido (é o `useSubmit`; a ref do passo 1 é provada no `use-resend-cooldown.test.tsx`)   | `account-screen.test.tsx` (`it.each`)               | componente |
| Contrato do `401`, mesma conta (store real, `{ tabs: true }`): a outra aba gravou um token novo de A sem avisar; o pedido leva `401`; **depois de um `flush()` que conclui a adoção**, "Não foi possível concluir. Tente de novo.", nunca "Sua sessão terminou"; nenhum estado `signedOut`; continua em `/account` com `store.getToken()` novo                          | `account-screen.test.tsx`                           | componente |
| Escopo abortado, mesma conta (revisão testability #2): `POST` segurado, `session.otherTab` grava um token novo de A, `flush()`, responder `202` → "Não foi possível concluir. Tente de novo.", sem aviso de envio e sem espera; ainda em `/account`, com `store.getToken()` novo                                                                                        | `account-screen.test.tsx`                           | componente |
| Contrato do `401`, sessão encerrada: sem sessão mais nova guardada, o `401` leva ao login com o aviso `session_expired` (o guarda é o dono do texto)                                                                                                                                                                                                                    | `account-screen.test.tsx`                           | componente |
| Escopo da conta, outra conta (regras 2.6 e 13): pedido segurado, a outra aba adota B → o pedido segurado tem `signal.aborted`; caminho `/` de B, sem "voltar", nenhum quadro de Minha conta com o e-mail de A; responder o pedido depois não desenha aviso nem texto; nenhum `POST` com o token de B                                                                    | `account-screen.test.tsx`                           | componente |
| Outra aba confirma (0013, "mesmo token, `user` diferente"): `session.otherTab` grava o mesmo token com `emailVerified: true` → Minha conta mostra "E-mail confirmado."                                                                                                                                                                                                  | `account-screen.test.tsx`                           | componente |
| Privacidade: espiões em `console.*` sem chamada; estado de navegação sem o e-mail; nenhum cleaner novo (o `local-data-coverage.test.ts` continua igual e verde)                                                                                                                                                                                                         | `account-screen.test.tsx`                           | componente |
| `/verify-email`, rota: `initialUrl: VERIFY_EMAIL_PATH` mostra o cabeçalho "Confirmar e-mail"; `VERIFY_EMAIL_ROUTE` é o caminho sem a `/`                                                                                                                                                                                                                                | `verify-email-screen.test.tsx`, `app-root.test.tsx` | componente |
| Item 4 do contrato: nenhum `POST /auth/email-verification/confirm` ao montar, sem sessão e entrado, depois de `advance(60_000)` e de remontar                                                                                                                                                                                                                           | `verify-email-screen.test.tsx`                      | componente |
| Item 6 do contrato: o aviso "Só confirme se foi você…" aparece antes do botão "Confirmar e-mail"                                                                                                                                                                                                                                                                        | `verify-email-screen.test.tsx`                      | componente |
| `204` sem sessão: corpo `{ token }`, sem `Authorization`; "O e-mail deste link foi confirmado. Você já pode voltar ao app."; `linkTokens.get(VERIFY_EMAIL_PATH)` nulo; `GET /auth/me` `+0`; "Ir para o início" → `/login`                                                                                                                                               | `verify-email-screen.test.tsx`                      | componente |
| `204` entrado como A (revisão security-privacy #1): o `POST /auth/email-verification/confirm` sai **sem** `Authorization`; `GET /auth/me` `n + 1` depois do `204`, **com** o token de A; respondido com `emailVerified: true`, o estado do store tem A confirmado; "Ir para o início" → `/`                                                                             | `verify-email-screen.test.tsx`                      | componente |
| Problemas de link: sem link (web e nativo), cortado, `invalid_token` (token esquecido), `429` (texto com a espera, token esquecido, sem botão), `invalid_body` com `token` (token guardado), `503`/rede (texto padrão, token guardado, botão de volta). Uma linha entrada (`400 invalid_token` entrado como A): o `POST` sai sem `Authorization`                        | `verify-email-screen.test.tsx` (`it.each`)          | componente |
| `next`: entrado como motorista não confirmado → "Pedir um novo link" nos três problemas; o toque leva a `/account` e `router.back()` → `/` (não `/verify-email`). Embarcador, motorista confirmado → nem link nem texto. Sem sessão → "Para pedir outro link…" e nenhum link                                                                                            | `verify-email-screen.test.tsx` (`it.each`)          | componente |
| Sessão adotada com a página aberta: sem sessão num problema de link, `session.otherTab` grava um motorista não confirmado → aparece "Pedir um novo link" e o texto "Para pedir outro link…" some                                                                                                                                                                        | `verify-email-screen.test.tsx`                      | componente |
| Link trocado com a tela aberta: aviso "O link desta página mudou. Só confirme…"; o `204` atrasado do token antigo mostra a confirmação e deixa o token novo guardado; um `400` atrasado do token antigo não derruba o formulário do novo                                                                                                                                | `verify-email-screen.test.tsx`                      | componente |
| Privacidade: espiões em `console.*` sem chamada em sucesso e erro                                                                                                                                                                                                                                                                                                       | `verify-email-screen.test.tsx`                      | componente |
| `AccountStack` com o `anchor`: `/account` aberto, `signIn` de B → `/` sem "voltar" (o reset continua indo para `APP_HOME`)                                                                                                                                                                                                                                              | `app-root.test.tsx`                                 | componente |

## Em aberto

Padrões escolhidos sob a aprovação antecipada do usuário (2026-12-04). Nenhum item `[A CONFIRMAR]`
novo das regras: a seção 3 já diz que a verificação só é exigida para sacar, e os limites (3/h por
e-mail no pedido, 30/h por IP na confirmação) são `[A CONFIRMAR]` do 0006. Todos os itens abaixo são
reversíveis pelo usuário.

1. **Divisão em dois planos com renumeração** (0017 confirmar e-mail e Minha conta; 0018 excluir conta;
   Pix e seguintes +1), e **o 0017 em dois PRs** (refactor do módulo de link; o resto). A alternativa
   (um PR de ~1.790 linhas) passa do teto combinado.
2. **`/verify-email` fica na página depois do `204`** ("O e-mail deste link foi confirmado. Você já pode
   voltar ao app." e "Ir para o início"), em vez de sair para `/` como a Nova senha. A confirmação não
   devolve sessão, e sair mandaria quem está sem sessão ao login sem retorno. O item 5 do contrato na
   STACK.md ganha essa exceção.
3. **"Pedir um novo link" no `/verify-email` só para o motorista entrado e não confirmado**, para
   `/account`; sem sessão, o texto "Para pedir outro link, entre no app e abra Minha conta." (a rota de
   pedido exige sessão de motorista).
4. **`anchor = APP_HOME` no `(app)`**: `/account` aberto direto ou pelo "Pedir um novo link" fica com a
   inicial embaixo.
5. **A seção de confirmação só para o motorista.** O embarcador não saca (regras 3 e 4.5) e a rota de
   pedido é `@Roles("driver")`; mostrar "não confirmado" sem ação só confundiria.
6. **Releitura da conta no foco de Minha conta e em toda volta ao primeiro plano** (`requestRefresh`
   coalescido, no `AuthProvider`), sem botão "Atualizar". Custa um `GET /auth/me` por abertura da tela e
   por volta ao app; sem escrita nem re-render quando nada mudou.
7. **Espera de 60 s depois do `202` com o `useResendCooldown`**, sem `sentTo` (o e-mail é o da conta).
   Sair e voltar zera a espera, como no 0016; o limite de verdade é o da API (3/h).
8. **`401` de ação autenticada com `messageForSignedInAction`** e `sessionExpiry` padrão (`"end"`):
   quem decide a sessão é o store. O 0018 segue o mesmo padrão na exclusão (proposta na "Divisão").
9. **Textos.** Títulos "Minha conta" e "Confirmar e-mail"; botões "Enviar link de confirmação" /
   "Enviar de novo" / "Enviando…" e "Confirmar e-mail" / "Confirmando…" (o e-mail da API manda tocar
   em "confirmar e-mail"); rótulos "E-mail", "Tipo de conta", "Confirmação do e-mail"; link "Termos de
   uso e privacidade"; confirmação "O e-mail deste link foi confirmado. Você já pode voltar ao app.".
10. **Termos em Minha conta.** O link para `/terms` atende a regra 13 (termos a qualquer tempo) com uma
    linha; a rota já abre entrada (0011).
11. **Módulo de link genérico agora** (`linkView`, `useLinkOutcome`, `linkOutcomeFor`, `LinkNext`), com
    a Nova senha migrada, em vez de copiar o padrão. A prova é a suíte de tela da Nova senha passar, com
    o diff dela só trocando referências aos textos (decisão 2).
12. **Escopo abortado da mesma conta mostra o texto neutro** ("Não foi possível concluir. Tente de
    novo."), mesmo que o e-mail possa ter saído; o botão volta e a cota da API segura o reenvio.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

### Lente: workaround — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidência                                                                                                                                                                                           | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decisão                                                                                                                                                                                                       |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | A releitura da conta ao voltar ao primeiro plano fica **na tela** Minha conta, um paliativo local para a falta de um sinal de "conta mudou". O `user.emailVerified` vai importar em outras telas (carteira e saque, 0025, regra 4.5), e cada uma teria de repetir o ouvinte de `AppState`, ou mostraria um estado velho até o próximo `hydrate`. O store já é o dono da releitura (`refreshUser` no `hydrateOnce` e na adoção), mas não tem gatilho de primeiro plano. O `refreshUser` também não é coalescido: foco e `"active"` próximos fazem dois `GET /auth/me` em paralelo. | `session-store.ts:199`, `:248`, `:261-291` (sem `AppState`); Solução 3, "Releitura da conta"; Em aberto 6                                                                                           | Pôr o gatilho de primeiro plano no store (ou no `AuthProvider`): `AppState` `"change"` → `"active"` chama um `refreshUser` coalescido pelo `CoalescedRunner` que já existe (`coalesced-runner.ts`), para o app inteiro. A tela fica só com o `useFocusEffect`. Custo parecido (~15 linhas saem da tela e vão para o store, mais um teste no `session-store.test.ts`), e o 0025 herda a regra pronta. Se ficar na tela, registrar no Fora de escopo que o 0025 move o gatilho para o store.                                       | aceito → Solução 2 (`requestRefresh` coalescido pelo `CoalescedRunner`; gatilho de `AppState` no `AuthProvider`), Solução 3 (a tela fica só com o `useFocusEffect`), Plano de testes (store e `auth-context`) |
| 2   | média | O `202` de uma conta **já confirmada** não envia e-mail (o serviço sai antes do envio), mas a tela mostra "Enviamos um link para {e-mail}…" e liga a espera. O plano conta com a releitura ao montar para corrigir isso, mas ela só roda no foco. Se o toque vier antes do `GET /auth/me` da montagem responder, ou se a confirmação foi feita em outro aparelho com a tela já aberta, o texto fica falso até o próximo foco.                                                                                                                                                     | `email-verification.service.ts:58` (`if (user.emailVerified) return;`); `email-verification.controller.ts:17-18` ("`202` … also when the account is already verified"); Solução 3, "Texto do aviso" | Sem mudar a API: depois do `202`, `void refreshUser()`. Se a conta já estava confirmada, a seção vira "E-mail confirmado." e o aviso some, porque ele é derivado do `user`. É uma linha, com um caso no teste do `202` (`GET /auth/me` com `emailVerified: true` depois do `POST` → "E-mail confirmado." sem aviso). O ideal seria a API dizer "já confirmado" (por exemplo `200 { alreadyVerified: true }`, porque aqui não há risco de enumeração: a conta é a da sessão). Isso muda o contrato do 0006 e não vale para o MVP. | aceito → Solução 3 (`requestRefresh()` depois do `202`; "`202` de uma conta já confirmada"), Plano de testes (linha "`202` de conta já confirmada")                                                           |
| 3   | baixa | A espera de 60 s só existe no cliente e zera ao sair da tela, enquanto o limite real é 3 pedidos por hora por e-mail. O texto "Você pode pedir de novo em 1 minuto" pode ser seguido de um `429` de quase uma hora no quarto pedido. O `429` com `Retry-After` já trata isso, então não há dano, só uma promessa que a API pode não cumprir.                                                                                                                                                                                                                                      | `auth.constants.ts:63` (`verify_request_email: limit 3, windowMinutes 60`); Em aberto 7                                                                                                             | Aceitável no MVP. Se um dia incomodar, o ideal é a API devolver o próximo horário permitido no `202` (ou um `Retry-After` informativo), e a tela usaria esse valor em vez dos 60 s fixos.                                                                                                                                                                                                                                                                                                                                        | aceito como comportamento do MVP → Fora de escopo ("Espera do reenvio só no cliente")                                                                                                                         |
| 4   | baixa | Sem sessão, o link vencido só leva ao texto "entre no app e abra Minha conta", porque o pedido exige sessão de motorista. Isso parece um paliativo, mas é a solução certa: um pedido público por e-mail abriria envio para caixas de terceiros e enumeração de contas (regra 11).                                                                                                                                                                                                                                                                                                 | `email-verification.controller.ts:20` (`@Roles("driver")`); Em aberto 3                                                                                                                             | Manter. No máximo, transformar o `hint` em link para `/login`. Sem retorno para `/account` depois do login, porque o guarda do `(auth)` leva a `/`, o ganho é pequeno.                                                                                                                                                                                                                                                                                                                                                           | aceito (manter) → Fora de escopo ("'Para pedir outro link…' como link para `/login`")                                                                                                                         |

Os outros pontos não são paliativos. O `anchor` do `(app)` corrige também o recarregar no web. O `linkOutcomeFor` esquece o token no `429`, o que está certo, porque o `verify_confirm_ip` só conta tokens inválidos (`email-verification.service.ts:93-100`). O `AppState` do `react-native-web` usa `visibilitychange` (`node_modules/react-native-web/dist/exports/AppState/index.js:20`), como o plano afirma.

### Lente: scalability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                               | Evidência                                                                                                                                                | Recomendação                                                                                                                                                                                                                                                                                    | Decisão                                                                                                                      |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | baixa | A releitura no foco e no primeiro plano chama `refreshUser`, que **sempre** faz `setState` com um `user` novo e grava no storage quando a resposta é `ok`, mesmo se nada mudou. Cada abertura de Minha conta re-renderiza todos os consumidores do `useAuth` e grava no SecureStore ou no `localStorage`. Hoje isso é barato. Com as telas pesadas que vêm depois (mapa e pontos, 0022), o custo de cada foco cresce sem que nada tenha mudado.      | `session-store.ts:286-291` (`setState` e `storage.write` sem comparar); Solução 3, "Releitura da conta"; Em aberto 6                                     | No `refreshUser`, comparar o `user` novo com o atual campo a campo (o `AuthUser` é plano) e sair sem `setState` nem `write` quando forem iguais. São ~5 linhas no store, mais um caso no `session-store.test.ts` (`GET /auth/me` igual → nenhum `write`). Se ficar fora, registrar para o 0022. | aceito → Solução 2 (`refreshUser` sai sem `setState` nem `write` pelo `sameUser`), Plano de testes (`session-store.test.ts`) |
| 2   | baixa | Os textos por caminho entram como funções soltas (`noLinkMessage(platform, path)`, `linkReplacedMessage(path)`) mais uma constante avulsa (`VERIFY_SIGNED_OUT_HINT`). Quando um terceiro caminho de link entrar no `LINK_TOKEN_PATHS` (por exemplo a troca de e-mail, que a STACK.md já prevê), nada obriga a escrever os textos dele, e o caminho novo cai no texto de outro.                                                                       | `link-token.ts:1` (`LinkTokenPath` vem do `shared`); Solução 1, "Textos por caminho"                                                                     | Um `LINK_TEXTS: Record<LinkTokenPath, { noLinkNative; replaced; signedOutHint? }>` em `link-messages.ts`. Um caminho novo no `shared` passa a falhar no `tsc` até ganhar os textos. O custo é o mesmo número de linhas.                                                                         | aceito → Solução 1 (`LINK_TEXTS: Record<LinkTokenPath, …>`)                                                                  |
| 3   | baixa | O "Enviar de novo" a cada 60 s gera um token e um envio novos a cada toque. O envio sai por `sendInBackground`, sem limite de concorrência nem fila. O limite por e-mail (3/h) segura cada usuário, mas nada segura o total: uma campanha "confirme o e-mail para sacar" (0025) com 1000× motoristas abre um envio SMTP simultâneo por pedido no mesmo processo. Com o provedor lento, quem não recebe pede de novo depois de 60 s e o atraso piora. | `mail/send-in-background.ts:10-21` (sem limiter; o `common/concurrency-limiter.ts` existe e só o `password.ts` usa); `auth.constants.ts:63`; Em aberto 7 | Fora do escopo deste plano, que não muda a API. Registrar no Fora de escopo, apontado para o 0026 (rotinas), que o envio de e-mail ganha limite de concorrência (o `ConcurrencyLimiter` que já existe) ou fila antes da campanha do 0025.                                                       | aceito → Fora de escopo ("Limite de concorrência no envio de e-mail", 0026)                                                  |

Sem outros achados. O `GET /auth/me` da releitura é uma busca por índice (`session.guard.ts` → `sessions.find`) e renova a sessão no máximo uma vez por dia (`SESSION_RENEW_AFTER_DAYS = 1`), então aguenta 1000× motoristas abrindo a tela. O `verify_confirm_ip` (30/h) não barra motoristas atrás do mesmo IP de operadora (CGNAT), porque um token válido nunca conta (`email-verification.service.ts:93-100`). Os `email_tokens` têm índice no hash e limpeza a cada hora (`email-token.service.ts:127`), e o `EMAIL_TOKEN_MAX_VALID = 3` acompanha o limite de 3/h, então os reenvios não derrubam links ainda válidos.

### Lente: smells — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidência                                                                                                                                                                                                                     | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decisão                                                                                                                                  |
| --- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O mesmo estado do link tem três vocabulários: `LinkToken` (`none`/`malformed`/`ready`), `LinkView` (`noLink`/`incomplete`/`invalid`/`ready`, que vira `form` na Nova senha e `confirm` no e-mail) e `LinkProblem.kind` (`none`/`malformed`/`invalid`). Por isso cada tela traduz à mão com três blocos `<LinkProblem>` quase iguais, que só mudam o `kind` e o `message`. A Nova senha já tem os três, e o `/verify-email` copia o padrão (tabela da Solução 4). Resultado: seis blocos e duas traduções de nome que precisam andar juntas.           | `reset-password-screen.tsx:106-137` (três `LinkProblem` com os mesmos `requestHref`/`canRequestNew`); `link-problem.tsx:8` (`kind: "none" \| "malformed" \| "invalid"`); Solução 1 (`LinkView`), Solução 4 (tabela de visões) | O `LinkProblem` recebe o problema já pronto: `problem: Extract<LinkView, { kind: "noLink" \| "incomplete" \| "invalid" }>`, e o `textOf` faz o `switch` sobre os nomes do `LinkView`. Cada tela passa a ter um caso só (`default: <LinkPage><LinkProblem problem={view} …/></LinkPage>`). Um nome por estado no módulo inteiro. O `ready` mantém o mesmo nome nas duas telas (sem `form`/`confirm`).                                                                                                               | aceito → Solução 1 (um nome por estado; `LinkProblemView`; `LinkProblem` recebe `problem`; `ready` nas duas telas)                       |
| 2   | média | No `LinkProblem`, a forma de pedir outro link vira três props soltas, e as três permitem estados inválidos. `requestHref` sem `canRequestNew` não faz nada. `canRequestNew` sem `requestHref` é ignorado em silêncio. O `hint` novo é descartado quando o link aparece ("desenhado só quando 'Pedir um novo link' não aparece"). Uma tela que passe as três pode achar que mostra o `hint` e não mostra.                                                                                                                                              | `link-problem.tsx:13-16`, `:52` (`requestHref !== undefined && canRequestNew`); Solução 1 ("`hint?: string`, desenhado depois do texto só quando…"); Solução 4 (`canRequestNew={…}` e `hint={signedIn ? undefined : …}`)      | Uma prop só, discriminada: `next: { kind: "request"; href: Href } \| { kind: "hint"; text: string } \| null`. A tela decide uma vez (`/verify-email`: motorista não confirmado → `request`; sem sessão → `hint`; senão `null`) e o componente não esconde nada. O teste "hint só sem o link" deixa de ser necessário, porque o tipo garante isso.                                                                                                                                                                  | aceito → Solução 1 (`next: LinkNext`), Solução 4 (`next` do `/verify-email`), Plano de testes (`link-problem.test.tsx`)                  |
| 3   | média | A regra "um resultado final vence tudo e nunca é trocado" fica copiada em quatro lugares. Nas duas views: o `resetPasswordView` trata `signedIn`/`storeFailed` antes do `linkView`, e o `verifyEmailView` trata `verified` antes. Nos dois `keepOutcome` das telas: o da Nova senha já existe e o plano cria outro para o `verified`. Os dois `send` também repetem "`onOutcome` primeiro, depois `forgetIfCurrent` se `forgetsToken`". O `forgetsToken` existe, mas a ordem e a chamada ficam a cargo de cada tela.                                  | `reset-password-screen.tsx:69-73` (`keepOutcome`), `:211-214` e `:235-243` (`onOutcome` + `forgetIfCurrent`); `reset-password-view.ts:37-43`; Solução 4 ("O `keepOutcome` não troca um `verified`…"; tabela do `204`)         | Pôr no módulo de link um `useLinkOutcome<F extends { kind: string }>(path, isFinal: (o) => o is F)`, que devolve `outcome` e `report(outcome, token)`. O `report` aplica o "final vence", grava o resultado **antes** e esquece o token quando é final ou `forgetsToken`. O `linkView` recebe `outcome: LinkOutcome \| F \| null` e devolve o final como está. As duas views específicas encolhem para o mapeamento do `ready`. O teste da precedência final fica em `link-view.test.ts`, e não mais em cada view. | aceito → Solução 1 (`useLinkOutcome(path, isFinal)`; `linkView` com `isFinal`), Solução 4 (sem `verify-email-view.ts`)                   |
| 4   | média | A regra de negócio "quem pode e precisa pedir a confirmação do e-mail" (motorista e não confirmado, regras 3 e 4.5, espelho do `@Roles("driver")`) aparece escrita duas vezes, em telas diferentes: a seção de Minha conta (`user.role === "driver"` e depois `user.emailVerified`) e o `canRequestNew` do `/verify-email` (`signedIn && user.role === "driver" && !user.emailVerified`). O 0025 (saque exige e-mail verificado) vai precisar da mesma pergunta pela terceira vez.                                                                    | Solução 3, "Conteúdo" item 3; Solução 4, parágrafo depois da tabela de visões; `REGRAS_DE_NEGOCIO.md` seções 3 e 4.5                                                                                                          | Função pura no domínio da conta, por exemplo `emailVerificationOf(user): "notApplicable" \| "verified" \| "pending"` em `features/account/email-verification.ts`, testada com `it.each` pelos dois papéis. Minha conta faz o `switch` sobre ela, e o `/verify-email` usa `=== "pending"`.                                                                                                                                                                                                                          | aceito → Solução 2 (`emailVerificationOf` em `features/account/email-verification.ts`), Soluções 3 e 4                                   |
| 5   | média | `SIGNED_IN_ACTION_MESSAGES` é um objeto de overrides que "toda ação autenticada de tela passa" ao `messageForError`. A regra depende de cada tela lembrar dela, e quando a tela tem overrides próprios a ordem da mistura passa a importar. O 0018 já tem um (`403` → "Senha incorreta."): `{ ...mine, ...SIGNED_IN_ACTION_MESSAGES }` e `{ ...SIGNED_IN_ACTION_MESSAGES, ...mine }` dão o mesmo resultado hoje, mas nada impede uma tela de sobrescrever o `unauthorized` e voltar a mostrar um texto que fala de sessão, contra o contrato do 0015. | `error-messages.ts:7` (`MessageOverrides = Partial<Record<…>>`), `:16`; Solução 2 (`SIGNED_IN_ACTION_MESSAGES`); Divisão, linha do 0018                                                                                       | Uma função no lugar do objeto: `messageForSignedInAction(error, overrides?: Omit<MessageOverrides, "unauthorized">)`, que aplica o texto neutro por último. O tipo impede a sobrescrita e o nome diz quando usar. Teste: override com `forbidden` mantém o `unauthorized` neutro.                                                                                                                                                                                                                                  | aceito → Solução 2 (`messageForSignedInAction` com `Omit<MessageOverrides, "unauthorized">`), Plano de testes (`error-messages.test.ts`) |
| 6   | baixa | O fim do aviso depois do envio ("Você pode pedir de novo {wait}." / "Não chegou? Você pode pedir de novo.") fica copiado entre o `sentMessage` do 0016 e o `verificationSentMessage` novo, os dois ligados ao `RESEND_COOLDOWN_SECONDS`. Os dois testes também repetem o mesmo literal.                                                                                                                                                                                                                                                               | `forgot-password-screen.tsx:38-43`; Solução 3, "Texto do aviso"                                                                                                                                                               | `resendAgainText(coolingDown)` exportado de `hooks/use-resend-cooldown.ts`, ao lado da constante. Cada tela monta só a primeira parte. Um teste do literal no `use-resend-cooldown.test.tsx`.                                                                                                                                                                                                                                                                                                                      | aceito → Solução 1 (`resendAgainText` em `use-resend-cooldown.ts`)                                                                       |
| 7   | baixa | O `linkOutcomeFor` devolve `null` em dois casos com significados diferentes: "o token fica, mostre o texto padrão" (`503`, rede) e "não é do link" (`invalid_body` com `password`, que a Nova senha ainda precisa tratar). Depois do `null`, a tela tem de olhar o erro de novo para separar os dois.                                                                                                                                                                                                                                                 | Solução 1 (comentário do `linkOutcomeFor`: "`invalid_body` without `token`" junto com `503` e rede); `reset-password-screen.tsx:244-251`                                                                                      | Aceitável. Se incomodar: documentar no tipo de retorno que `null` quer dizer "a tela decide" e manter o `aboutPassword` como o único ponto que olha o erro de novo. Não vale um tipo novo só para isso.                                                                                                                                                                                                                                                                                                            | aceito → Solução 1 (doc do `linkOutcomeFor`: `null` = "a tela decide")                                                                   |
| 8   | baixa | `ROLE_LABEL` tem nome de constante, mas o plano diz "`switch` exaustivo", o que é uma função. Além disso, o rótulo do papel fica privado em Minha conta, enquanto a `role-choice.tsx` tem os próprios textos do papel ("Sou motorista").                                                                                                                                                                                                                                                                                                              | Solução 3, "Conteúdo" item 2; `role-choice.tsx:13-15`                                                                                                                                                                         | `ROLE_LABEL: Record<AuthUser["role"], string>`. O `Record` já é exaustivo pelo tipo e dispensa o `switch`. Os textos da `role-choice` continuam lá, porque são outra frase.                                                                                                                                                                                                                                                                                                                                        | aceito → Solução 3 (`ROLE_LABEL: Record<AuthUser["role"], string>`)                                                                      |

Sem outros achados. O `scope` estrutural no `auth-api.ts` (sem importar de `features/`), a remontagem pelo `AccountStack` no lugar de estado por conta e o `LinkPage` tirado da Nova senha não têm smell.

### Lente: componentization — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Evidência                                                                                                                                                                                                                                       | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decisão                                                                                                                  |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | média | A confirmação do e-mail fica partida entre duas features. O pedido e a regra "quem pode pedir" ficam em `features/account/`, e a página do link e a view ficam em `features/auth/`. Se a função de elegibilidade do achado 4 de smells for para `features/account/`, como ele propõe, o `verify-email-screen.tsx` (auth) passa a importar de `account`, enquanto o `account-screen.tsx` já importa o `auth-context` de `auth`. Isso cria uma dependência nos dois sentidos entre as features. A `auth/` hoje cuida de credenciais e sessão (login, cadastro, senha, store), e confirmar o e-mail não mexe em nenhuma delas. | Solução 3 (`features/account/account-screen.tsx`), Solução 4 (`features/auth/verify-email-screen.tsx`, `verify-email-view.ts`); smells #4; `features/home/home-screen.tsx:4-5` (o padrão atual: a feature importa de `auth`, nunca o contrário) | Pôr `verify-email-screen.tsx`, `verify-email-view.ts` e os testes deles em `features/account/`, ao lado da Minha conta e da função de elegibilidade. A regra das regras 3 e 4.5 fica privada de uma feature, a direção continua `account → auth` e a rota fina `app/verify-email.tsx` só muda o import. O custo é zero linhas: são arquivos novos.                                                                                                                                      | aceito → Solução 4 (`verify-email-screen.tsx` em `features/account/`; direção `account → auth`)                          |
| 2   | média | O `linkOutcomeFor` cria um ciclo entre `links/` e `api/`. Ele recebe `ClientError` e chama `messageForError` com `LINK_TOO_MANY_ATTEMPTS`, então `links/link-view.ts` passa a importar `@/api/client` e `@/api/error-messages`. Só que o `api/error-messages.ts` já importa `@/links/link-messages` (`LINK_INVALID_MESSAGE`). Nenhum arquivo de `links/` importa `api/` hoje.                                                                                                                                                                                                                                               | `api/error-messages.ts:2`; `links/*.ts*` (nenhum import de `@/api`); Solução 1 (`linkOutcomeFor(error: ClientError, …)`)                                                                                                                        | Fixar a direção `links → api`, já que o módulo de link interpreta erros do cliente. O texto padrão do código `invalid_token` passa a ser do `api/error-messages.ts` (por exemplo `INVALID_TOKEN_MESSAGE`), e o `link-messages.ts` o reexporta como `LINK_INVALID_MESSAGE`, para os testes e telas atuais não mudarem. Uma linha muda de arquivo, e o `link-messages.test.ts` continua dono do literal.                                                                                  | aceito → Solução 1 ("Direção `links → api`": `INVALID_TOKEN_MESSAGE` no `api/`, reexportado como `LINK_INVALID_MESSAGE`) |
| 3   | média | O `LinkPage` sai da Nova senha e vira componente de `links/`, mas o que ele faz (`ScrollView` com `FORM_MAX_WIDTH`, `padding`, `gap` e `Stack.Title`) não tem nada de link. O mesmo bloco já está copiado na inicial e nos termos, e Minha conta seria a quarta cópia ("`ScrollView` com a largura do formulário, como a inicial"). Em `links/`, o arquivo também precisa entrar na lista `LINK_SCREEN_FILES` do `entry.test.ts` para não ser tratado como arquivo de boot.                                                                                                                                                 | `features/home/home-screen.tsx:23-34`, `features/legal/terms-screen.tsx:17-28`, `features/auth/reset-password-screen.tsx` (`Page`); Solução 1 (`LinkPage`), Solução 3 ("Conteúdo")                                                              | Criar `components/content-page.tsx` (`ContentPage({ title, children })`, ~25 linhas, as mesmas do `LinkPage`), usado pelas duas telas de link e por Minha conta. A inicial e os termos podem migrar no mesmo commit 1 (−24 linhas) ou ficar para depois. O `link-page.tsx` sai do plano e do `LINK_SCREEN_FILES`.                                                                                                                                                                       | aceito → Solução 1 (`components/content-page.tsx`, com a inicial e os termos migrados no PR 1); sai o `link-page.tsx`    |
| 4   | média | O `AccountScreen` (~165 linhas) junta o layout comum aos dois papéis e todo o estado da seção do motorista: `useSubmit`, `useResendCooldown`, `sent`, `send`, o aviso e a releitura. Por isso o embarcador monta hooks que nunca usa, e o 0018 ("Excluir conta" ao lado) e o 0025 (saque) vão crescer o mesmo arquivo.                                                                                                                                                                                                                                                                                                      | Solução 3 ("Conteúdo", "Envio", "Releitura"); Arquivos (`account-screen.tsx`, 165 linhas)                                                                                                                                                       | Separar `EmailVerificationSection({ email })` em `features/account/email-verification-section.tsx`, com o envio, a espera, o aviso e o `verificationSentMessage`. Montar a seção só para o motorista não confirmado. Quando `emailVerified` vira `true`, ela desmonta e o estado do envio some junto, sem lógica a mais. O `AccountScreen` fica com o e-mail, o papel, os termos e a releitura (que vale para a tela). Os testes da seção podem continuar no `account-screen.test.tsx`. | aceito → Solução 3 (`EmailVerificationSection`, montada só para o motorista não confirmado)                              |
| 5   | baixa | O módulo genérico de link passaria a conhecer textos de uma feature: `VERIFY_SIGNED_OUT_HINT` ("…entre no app e abra Minha conta.") cita uma tela de outro domínio, e `noLinkMessage`/`linkReplacedMessage` falam de "senha" e de "confirmar".                                                                                                                                                                                                                                                                                                                                                                              | Solução 1, "Textos por caminho"; `links/link-messages.ts:5-9`                                                                                                                                                                                   | O `hint` já é prop do `LinkProblem`, então o `VERIFY_SIGNED_OUT_HINT` vai para a tela do `/verify-email`. Os textos por caminho (o "sem link" nativo e o link trocado) podem ficar em `links/` como tabela por `LinkTokenPath` (smells/scalability #2), porque o caminho é vocabulário do próprio módulo.                                                                                                                                                                               | aceito → Solução 1 (textos por caminho em `LINK_TEXTS`) e Solução 4 (`VERIFY_SIGNED_OUT_HINT` na tela)                   |
| 6   | baixa | O tipo do escopo aparece duas vezes: `AccountScope` em `features/auth/session-store.ts` e um tipo estrutural igual no `auth-api.ts`, para o `api/` não importar de `features/`. A direção está certa, mas o dono do tipo está do lado errado, porque quem consome `token` e `signal` é o cliente.                                                                                                                                                                                                                                                                                                                           | `session-store.ts:44` (`AccountScope = { token; signal }`); Solução 2 ("O tipo do `scope` é estrutural")                                                                                                                                        | Declarar `RequestScope = { token: string; signal: AbortSignal }` em `api/client.ts`, usado pelo `auth-api.ts`, e fazer `export type AccountScope = RequestScope` no store. Fica um tipo só, e o `api/` continua sem importar de `features/`.                                                                                                                                                                                                                                            | aceito → Solução 2 (`RequestScope` em `api/client.ts`; `AccountScope = RequestScope & { userId }`)                       |
| 7   | baixa | O `anchor: "index"` do `(app)` e o reset do `AccountStack` (`APP_HOME`) têm de apontar para a mesma rota ("o mesmo `anchor`"), mas o plano escreve o literal no layout. O `route-names.ts` existe justamente para isso e pede sincronia manual com `app/(app)/_layout.tsx`.                                                                                                                                                                                                                                                                                                                                                 | `navigation/route-names.ts:1-8`; `navigation/account-stack.tsx:13-15`; Solução 3 (`unstable_settings = { anchor: "index" }`)                                                                                                                    | `export const unstable_settings = { anchor: APP_HOME };` no `app/(app)/_layout.tsx`. Uma fonte só para as duas regras.                                                                                                                                                                                                                                                                                                                                                                  | aceito → Solução 3 (`anchor: APP_HOME`)                                                                                  |
| 8   | baixa | A palavra que o e-mail manda tocar e o rótulo do botão são um contrato entre a API e o app sem fonte única. O e-mail diz `toque em "confirmar e-mail"` (minúsculo) e o app diz "Confirmar e-mail" no botão e no `verificationSentMessage`. Os caminhos do link já ficam em `packages/shared/src/links.ts` exatamente por esse motivo.                                                                                                                                                                                                                                                                                       | `apps/api/src/auth/email-verification.mail.ts:39`; `packages/shared/src/links.ts:12`; Em aberto 9                                                                                                                                               | Pôr `VERIFY_EMAIL_ACTION_LABEL = "Confirmar e-mail"` em `shared/links.ts`, usado pelo e-mail, pelo botão e pelo aviso. Se mexer na API fugir do escopo ("sem mudança na API"), registrar no Fora de escopo e ao menos usar a constante nas duas telas do app.                                                                                                                                                                                                                           | aceito → Solução 3 (`VERIFY_EMAIL_ACTION_LABEL` no `shared`, usado pelo app); Fora de escopo (o e-mail da API no 0027)   |

Sem outros achados. A rota fina em `app/` com a tela em `features/`, o `accountScope` exposto pelo `useAuth`, o `requestEmailVerification` no `auth-api.ts` (sem importar de `features/`) e o `withAnchor` continuando no `LinkProblem` respeitam as fronteiras atuais.

### Lente: security-privacy — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Evidência                                                                                                                                          | Recomendação                                                                                                                                                                                                                                                                                                                                  | Decisão                                                                                                                                                     |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O plano promete "nenhum `Authorization` no pedido" de confirmação, mas só testa isso **sem sessão**, onde não existe token para vazar. O caso que importa é a página aberta **entrado**: um `auth: true` por engano (o padrão do cliente anexa o `getToken()`) mandaria o token da sessão de B junto com o token do link de A. O teste "`204` entrado como A" confere só o `GET /auth/me` e o estado do store. Os testes da Nova senha também não olham o cabeçalho, então não há precedente que cubra isso. | `api/client.ts:81` (`req.auth ? getToken() : null`); Solução 4, "Privacidade"; Plano de testes, linhas "`204` sem sessão" e "`204` entrado como A" | No teste "`204` entrado como A", conferir que o `POST /auth/email-verification/confirm` sai **sem** `Authorization`, e o `GET /auth/me` seguinte sai com o token de A. No `it.each` dos problemas de link, fazer pelo menos uma linha entrada que confira o mesmo no `400`.                                                                   | aceito → Solução 2 (`auth: false`, nunca `Authorization`), Solução 4 (Privacidade), Plano de testes ("`204` entrado como A" e a linha entrada do `it.each`) |
| 2   | baixa | Quem está entrado como B e abre o link de A (outra conta, por exemplo um e-mail repassado ou a mesma pessoa com duas contas, regra 3) vê "E-mail confirmado. Você já pode voltar ao app.". Depois, no app, B continua "não confirmado". A página não diz qual conta foi confirmada, e o texto sugere que foi a conta entrada. Não vaza dado de A nem confirma B, mas fica uma pista falsa num fluxo que é pré-requisito do saque (regra 4.5).                                                                | Solução 4, tabela de visões (`verified`) e "Sem ação autenticada" ("A tela não mostra a conta entrada"); contrato do fragmento, item 6             | Texto neutro quanto à conta, sem mostrar a de A: "O e-mail deste link foi confirmado. Você já pode voltar ao app.". Alternativa: depois do `refreshUser`, se ainda houver um motorista entrado e não confirmado, mostrar "A conta em que você entrou continua sem confirmação" com o link para `/account`. A primeira opção custa só o texto. | aceito → Objetivo e Solução 4 ("O e-mail deste link foi confirmado. Você já pode voltar ao app.")                                                           |
| 3   | baixa | A confirmação grava só o `email_verified_at`, sem IP nem aparelho de quem confirmou. Como o e-mail verificado libera o saque (regra 4.5) e o antifraude depende de rastro (regras 11 e 12, "logs" no painel), uma contestação do tipo "não fui eu que confirmei", depois de um cadastro feito com o e-mail de outra pessoa, fica sem evidência. Este plano não muda a API, então isso não entra aqui.                                                                                                        | `email-verification.service.ts:121-124` (só `coalesce(email_verified_at, now())`); REGRAS 11 e 12                                                  | Registrar no Fora de escopo, apontado para o 0025 (carteira e saque): guardar IP e data da confirmação (ou um evento de auditoria) antes de o e-mail verificado liberar dinheiro.                                                                                                                                                             | aceito → Fora de escopo ("Rastro da confirmação", 0025)                                                                                                     |

Sem outros achados. O pedido usa o e-mail da sessão e é `@Roles("driver")` (`email-verification.controller.ts:20`), então não abre envio para caixas de terceiros nem enumeração de contas. O `429` da confirmação só aparece depois de um token inválido (`refuseToken`), então esquecer o token nesse caso está certo. A rota `/account` fica dentro do `(app)` com o guarda, e o e-mail inteiro aparece só para o dono, fora de `params` e de `console` (testado). Nenhum dado novo fica guardado no aparelho. Os itens 1 a 4 e 6 do contrato do fragmento estão cobertos, e a mudança do item 5 não reenvia nada, porque o token é esquecido no `204`.

### Lente: testability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidência                                                                                                                                                                                                                                                                                    | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decisão                                                                                                                                                                         |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | O teste "montar faz `GET /auth/me`" passa mesmo **sem** a releitura na tela. O `renderWithAuth` chama `store.hydrate()` antes de renderizar, e com sessão guardada o `hydrateOnce` já dispara `refreshUser`, ou seja, um `GET /auth/me` que fica segurado. Um `script("GET /auth/me", { emailVerified: true })` feito antes responde a esse pedido do store, não ao da tela, e "E-mail confirmado." aparece de qualquer jeito. O mesmo vale para "`204` entrado como A: `GET /auth/me` depois do `204`" no `/verify-email`. O gatilho do `useFocusEffect` (voltar a Minha conta com ela montada) não tem teste, e o `AppState` não tem caso negativo.                                                                                                                                                                             | `render-with-auth.tsx:150-163` (`await store.hydrate()` antes do `renderRouter`); `session-store.ts:198-199` (`enter` + `void refreshUser()`); `scriptedFetch` responde por ordem de rota (`render-with-auth.tsx:58-92`); Plano de testes, linhas "Releitura" e "`204` entrado como A"       | Medir pela diferença. Abrir em `/` (a inicial não relê), guardar `n = callsTo("GET /auth/me").length`, tocar "Minha conta" e esperar `n + 1`. Responder **esse** pedido (`callsTo(...).at(-1).answer(...)`) com `emailVerified: true` e conferir "E-mail confirmado." sem botão nem aviso. Foco: `push("/terms")` e `back()` dão `+1`. `AppState` `"background"` dá `+0` e `"active"` dá `+1`. No `/verify-email` entrado, a mesma diferença em volta do `204`.                                                         | aceito → Solução 6 ("Medir pela diferença"), Plano de testes (releitura no foco e no primeiro plano, `204` entrado; negativos de `"background"`)                                |
| 2   | média | O passo 4 (`if (scope.signal.aborted) return;`) supõe que um escopo abortado sempre significa outra conta, que o `AccountStack` remonta. Só que o store aborta o escopo em **toda** troca de token, inclusive da mesma conta (outra aba que entra de novo como A, ou a adoção depois do `401`), e nesse caso a tela **não** remonta. Com o `POST` em andamento, o cliente devolve `network` mesmo que o `202` tenha chegado. A tela sai calada: sem aviso, sem espera e com o botão ligado, embora o e-mail tenha saído, e o próximo toque gasta cota (regra 11). Nenhum teste cobre esse caso. No teste do `401` da mesma conta, o texto "Não foi possível concluir…" só aparece se a continuação da tela rodar antes da adoção (`handleExpiredToken` → runner → `enter` → `abort`), ou seja, depende da ordem das microtarefas. | `session-store.ts:145-152` (`replaceToken` aborta sempre); `account-stack.tsx` (comentário "The same account … keeps both"); `client.ts:114-116` (abortado → `network` depois da resposta); `session-store.ts:401-410`; Solução 3, tabela do envio ("não chega à tela: o passo 4 sai antes") | Definir o comportamento para o mesmo `user.id`. Por exemplo: o passo 4 só sai calado se o `user.id` mudou. Se for a mesma conta, mostrar o `SIGNED_IN_ACTION_MESSAGES` ("Não foi possível concluir. Tente de novo."), sem depender da ordem. Teste novo: `POST` segurado, `session.otherTab` grava um token novo de A, `flush()`, responder `202`, e conferir o texto escolhido, ainda em `/account`, com `store.getToken()` novo. No teste do `401`, conferir o texto **depois** de um `flush()` que conclua a adoção. | aceito → Solução 3 (passo 5: `userId` no escopo; mesma conta → texto neutro), Plano de testes ("Escopo abortado, mesma conta"; o `401` conferido depois do `flush()` da adoção) |
| 3   | baixa | Capturar o ouvinte com `spyOn(AppState, "addEventListener")` tem armadilhas. No preset do jest, o `AppState` é um `jest.fn` de módulo que devolve um `{ remove: jest.fn() }` novo a cada chamada, e o projeto não tem `clearMocks`, então as chamadas de testes anteriores continuam lá (o 0016 já precisou de `mockClear()` no `announceForAccessibility`). "Desmontar remove o ouvinte" só pode ser provado pelo `remove` daquela chamada.                                                                                                                                                                                                                                                                                                                                                                                      | `@react-native/jest-preset/jest/mocks/AppState.js`; `apps/mobile/package.json` (sem `clearMocks`); `forgot-password-screen.test.tsx:181`                                                                                                                                                     | Criar um helper no `account-screen.test.tsx` (ou em `src/test/`) que faça `mockClear()`, filtre as chamadas com `"change"` feitas depois do render e devolva `emit(state)` e o `remove` (`mock.results[i].value.remove`). Conferir `remove` chamado uma vez depois de `back()` até a inicial.                                                                                                                                                                                                                           | aceito → Solução 6 (`src/test/app-state.ts`, `captureAppState`), Plano de testes (`auth-context.test.tsx`)                                                                      |
| 4   | baixa | Dois comportamentos declarados não têm teste. (a) "Sair e voltar zera a espera" (Em aberto 7): voltar à inicial desmonta a tela, mas abrir `/terms` por cima não desmonta, e a espera continua. (b) No `/verify-email`, "a sessão adotada de outra aba só muda o `canRequestNew` e o `hint`".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Em aberto 7; Solução 4, "Sem ação autenticada"                                                                                                                                                                                                                                               | (a) Depois do `202`: `push("/terms")` e `back()` → o botão continua desligado; voltar à inicial e abrir de novo → "Enviar link de confirmação" ligado. (b) Sem sessão num problema de link: `session.otherTab` grava um motorista não confirmado → aparece "Pedir um novo link" e o `hint` some.                                                                                                                                                                                                                        | aceito → Plano de testes ("Espera e desmontagem" e "Sessão adotada com a página aberta")                                                                                        |
| 5   | baixa | O passo 1 (`isCoolingDown()` por ref) só age no mesmo ciclo de render. No teste de tela, "tocar de novo não faz pedido" esbarra antes no `disabled` do botão, então não prova o passo 1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Solução 3, "Envio" passo 1; `use-resend-cooldown.ts` (`isCoolingDown`)                                                                                                                                                                                                                       | Aceitável. A ref já é provada no `use-resend-cooldown.test.tsx`. Só não descrever o teste de tela como prova do passo 1.                                                                                                                                                                                                                                                                                                                                                                                                | aceito → Solução 3 (passo 1 provado no `use-resend-cooldown.test.tsx`), Plano de testes (linha da regra 11)                                                                     |
| 6   | baixa | Só dá para provar à mão: a volta ao primeiro plano no web (`visibilitychange` pelo `react-native-web`), a aba de Minha conta atualizada pelo `TabSync` depois da confirmação em outra aba, e o retorno do navegador ao app nativo. Nenhum teste de tela roda no projeto jest `web` (nenhum `*.web.test.tsx` usa `renderRouter`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Testes manuais 2 e 6; `package.json` (projeto `web` só com `*.web.test.ts(x)`)                                                                                                                                                                                                               | Manter nos Testes manuais e escrever lá o resultado esperado de cada um. Opcional e barato: um caso no `native` com `{ tabs: true }` em que `session.otherTab` grava o mesmo token com `emailVerified: true` e Minha conta passa a mostrar "E-mail confirmado." (o caminho "mesmo token, `user` diferente" do 0013).                                                                                                                                                                                                    | aceito → Testes manuais 2 e 6 (resultado esperado escrito), Plano de testes ("Outra aba confirma")                                                                              |

Sem outros achados. Os testes do `202`, do `429`, do `503`, do contrato do fragmento (itens 4 e 6), do link trocado e da prova do refactor sem edição estão bem amarrados à regra que cada um cobre.

## Decisões do usuário

- 2026-12-04 (herdada do 0009): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a
  D) para concluir o MVP; PRs de até ~1.300 linhas, divididos quando passarem disso.
- 2026-12-07: plano escrito sob essa aprovação. A linha 0017 do `docs/MVP.md` foi dividida (0017
  confirmar e-mail e Minha conta; 0018 excluir conta) e os planos seguintes renumerados (+1), com o
  `docs/MVP.md` formatado pelo Biome. Os padrões do "Em aberto" (1 a 11) foram escolhidos sob a mesma
  aprovação e ficam reversíveis. Estimativa: ~1.250 linhas de código e testes.
- 2026-12-07 (consolidação, sob a aprovação antecipada de 2026-12-04; decisões do orquestrador): todos
  os achados das seis lentes **aceitos** (coluna "Decisão" de cada tabela). Altas: nenhuma. Médias:
  workaround #1 (gatilho de primeiro plano no `AuthProvider` com o `CoalescedRunner`; a tela só com o
  `useFocusEffect`) e #2 (`requestRefresh()` depois do `202`, com teste); smells #1 a #5 (um nome por
  estado e `LinkProblem` com `problem`; `next` único; `useLinkOutcome(path, isFinal)`;
  `emailVerificationOf` em `features/account`; `messageForSignedInAction` que não deixa trocar o
  `unauthorized`); componentization #1 a #4 (`/verify-email` em `features/account`, direção `account →
  auth`; texto do `invalid_token` dono no `api/` e reexportado; `components/content-page.tsx`;
  `EmailVerificationSection` só para o motorista não confirmado); security-privacy #1 (`POST` de
  confirmação sem `Authorization` também entrado, o `GET /auth/me` seguinte com o token de A, e uma
  linha entrada no `it.each`); testability #1 e #2 (contar `GET /auth/me` antes e depois de cada
  gatilho e responder o último; negativos de foco e `"background"`; escopo abortado da mesma conta com
  texto neutro e testado; o texto do `401` conferido só depois da adoção). Baixas: aceitas; workaround
  #3 registrado como comportamento do MVP, #4 mantido; e-mail com `ConcurrencyLimiter` (0026) e rastro
  da confirmação (0025) no "Fora de escopo"; texto neutro "O e-mail deste link foi confirmado.".
  Mantidos como padrões reversíveis: a divisão 0017/0018, ficar na página depois do `204`, a seção só
  para o motorista e a proposta do `401` para o 0018. **Reestimativa:** ~1.790 linhas de código e
  testes; o refactor do módulo de link (antigo commit 1) virou o **PR 1** do mesmo plano (~500), e o
  resto o **PR 2** (~1.290), sem número de plano novo e sem renumerar o `docs/MVP.md` (ver "Divisão").
  Status → `aprovado`.
- 2026-12-07 (sob a aprovação antecipada de 2026-12-04; decisões do orquestrador, reversíveis):
  1. **Dois PRs empilhados no mesmo plano 0017** (PR 1 `refactor/link-screens`, PR 2
     `feat/account-settings`), aceitos como exceção a "um plano = um PR", para evitar outra
     renumeração. O usuário pode pedir um número de plano separado para o PR 1.
  2. **Prova do refactor, ajustada (opção 1):** o plano se contradizia. A Solução 1 tira o
     `LINK_REPLACED_MESSAGE` e torna o `path` obrigatório no `noLinkMessage`, mas o
     `reset-password-screen.test.tsx` (e o `app-root.test.tsx`) usam os dois. Fica a API do plano, e
     nesses dois testes mudam **só as referências aos textos** (`noLinkMessage(p)` →
     `noLinkMessage(p, RESET_PASSWORD_PATH)`; `LINK_REPLACED_MESSAGE` →
     `LINK_TEXTS[RESET_PASSWORD_PATH].replaced`), sem mudar asserção nem passo. A prova passa a ser
     "a suíte passa e o diff dela só troca referências aos textos" (diff em "Implementação").
- 2026-12-07 (sob a aprovação antecipada de 2026-12-04; decisão do orquestrador, reversível): o PR 2
  ficou com **+1.496/−23** linhas de código e testes, ~7% acima do limite de ~1.400 combinado para a
  implementação. **Fica um PR só**: o desdobramento previsto na "Divisão" (gatilho de primeiro plano
  e `refreshUser` sem escrita num PR próprio) **não** é aplicado. O commit 1 do PR 2 já é esse
  recorte, então o usuário pode pedir a separação depois sem retrabalho (uma branch no commit 1).

## Implementação

### PR 1 — `refactor/link-screens` (implementado em 2026-12-07; o PR 2 continua pendente)

O `Status` continua `aprovado` porque falta o PR 2.

**Commit 1 — `refactor(mobile): share the link outcome and page between link screens`**

- Criados: `apps/mobile/src/links/link-view.ts` e `link-view.test.ts`, `links/use-link-outcome.ts` e
  `use-link-outcome.test.tsx`, `src/components/content-page.tsx`.
- Alterados: `links/link-messages.ts` e `.test.ts`, `links/link-problem.tsx` e `.test.tsx`,
  `api/error-messages.ts`, `hooks/use-resend-cooldown.ts` e `.test.tsx`,
  `features/auth/forgot-password-screen.tsx`, `features/auth/reset-password-view.ts` e `.test.ts`,
  `features/auth/reset-password-screen.tsx`, `features/home/home-screen.tsx`,
  `features/legal/terms-screen.tsx`, `entry.test.ts`, `test/render-with-auth.tsx`; só as
  referências aos textos em `features/auth/reset-password-screen.test.tsx` e
  `navigation/app-root.test.tsx` (decisão 2 acima).
- Tamanho (`git diff --stat` do código e dos testes): 22 arquivos, +706/−384. Acima da estimativa
  (~+525/−245) e abaixo do teto de ~800 do PR 1: a tabela de precedência foi para o
  `link-view.test.ts` com o resultado de cada caso escrito, e o `link-problem.test.tsx` foi
  reescrito para o `problem`/`next`.

**Commit 2 — `docs: describe the shared link screen module`**: `docs/STACK.md` ("Telas de link",
`resendAgainText`, `routes` do `renderWithAuth`, `components/` na estrutura), este plano e o
`docs/MVP.md` (divisão 0017/0018 e renumeração, já preparados antes). Nenhum comentário de
código foi renumerado no PR 1: a renumeração fica no commit de docs do PR 2 (Solução 7).

**Prova do refactor:** `reset-password-screen.test.tsx` e `forgot-password-screen.test.tsx` passam.
O `forgot-password-screen.test.tsx` não teve nenhuma edição. O diff inteiro do
`reset-password-screen.test.tsx` é este (só referências aos textos):

```diff
-  LINK_REPLACED_MESSAGE,
+  LINK_TEXTS,
-    expect(screen.getByText(noLinkMessage(platform))).toBeOnTheScreen();
+    expect(screen.getByText(noLinkMessage(platform, RESET_PASSWORD_PATH))).toBeOnTheScreen();
-    expect(screen.getByText(noLinkMessage("web"))).toBeOnTheScreen();
+    expect(screen.getByText(noLinkMessage("web", RESET_PASSWORD_PATH))).toBeOnTheScreen();
-    expect(screen.queryByText(LINK_REPLACED_MESSAGE)).toBeNull();
+    expect(screen.queryByText(LINK_TEXTS[RESET_PASSWORD_PATH].replaced)).toBeNull();
-    expect(screen.getByRole("alert")).toHaveTextContent(LINK_REPLACED_MESSAGE);
+    expect(screen.getByRole("alert")).toHaveTextContent(LINK_TEXTS[RESET_PASSWORD_PATH].replaced);
```

O do `app-root.test.tsx` é uma linha: `noLinkMessage("ios")` → `noLinkMessage("ios",
RESET_PASSWORD_PATH)`.

**Desvios do plano:**

- Os dois testes acima tiveram as referências aos textos trocadas (decisão 2). O `app-root.test.tsx`
  não estava na tabela "Arquivos" do PR 1.
- `link-problem.test.tsx`: o destino `/target` é uma rota só de teste, fora das rotas tipadas de
  `src/app`. Por isso entra como `"/target" as Href` (constante `TEST_TARGET`).
- `use-link-outcome.test.tsx`: "gravado antes de esquecer" é conferido por um registro dos renders
  (nenhum render com resultado `null` e link `none`). Dentro de `act` o React junta as duas
  atualizações, então o teste prova o efeito visível e não a ordem das chamadas em si.
- Verificação extra, revertida na hora: sem o `withAnchor` no `LinkProblem`, 4 testes falham
  (entre eles o novo teste do grupo com `anchor`).

**Comandos e resultado:**

- Estado do commit 1 (docs como no `HEAD`): `pnpm lint` ok; `tsc --noEmit` do mobile ok;
  `jest --selectProjects native` 33 suítes e 490 testes ok; `jest --selectProjects web` 5 suítes e
  27 testes ok.
- Estado final (commit 2): árvore restaurada e conferida arquivo a arquivo com as cópias de cada
  commit; `pnpm format` sem mudanças; `pnpm check` verde (lint, typecheck dos 4 pacotes, Vitest do
  `shared` e da API, jest `native` 490 e `web` 27).
- Sem banco: o PR 1 não toca no schema (`db:migrate`/`test:db` não se aplicam). Nenhum servidor
  de desenvolvimento iniciado.

### PR 2 — `feat/account-settings` (implementado em 2026-12-07)

Quatro commits, como a lista "Commits" do PR 2. Nenhum commit feito pelo implementador: os arquivos
de cada commit ficaram separados para quem commita.

**Commit 1 — `feat(mobile): re-read the account when the app comes to the foreground`** (+317/−11)

- Criados: `apps/mobile/src/features/account/email-verification.ts` e `.test.ts`,
  `apps/mobile/src/test/app-state.ts` (`captureAppState`).
- Alterados: `api/client.ts` (`RequestScope`), `api/error-messages.ts` e `.test.ts`
  (`SIGNED_IN_ACTION_FAILED`, `messageForSignedInAction`), `features/auth/session-store.ts` e
  `.test.ts` (`AccountScope` com `userId`, `refreshUser` sem escrita quando nada mudou,
  `requestRefresh` coalescido, `dispose`), `features/auth/auth-context.tsx` e `.test.tsx` (`AppState`
  → `requestRefresh`; `accountScope` e `requestRefresh` no `useAuth`), `entry.test.ts` (Auditoria do
  PR 1, Manutenibilidade: nenhum arquivo de `src/api/` importa de `src/links/`).

**Commit 2 — `feat(mobile): add the my account screen`** (+625/−1)

- Criados: `features/account/account-screen.tsx` e `.test.tsx`,
  `features/account/email-verification-section.tsx`, `app/(app)/account.tsx`.
- Alterados: `packages/shared/src/links.ts` (`VERIFY_EMAIL_ACTION_LABEL`), `api/auth-api.ts`
  (`requestEmailVerification`), `app/(app)/_layout.tsx` (`anchor: APP_HOME`),
  `features/home/home-screen.tsx` e `.test.tsx` (link "Minha conta"), `navigation/app-root.test.tsx`
  (`/account` aberto direto e `signIn` de B).

**Commit 3 — `feat(mobile): add the confirm email screen`** (+554/−11)

- Criados: `features/account/verify-email-screen.tsx` e `.test.tsx`, `app/verify-email.tsx`.
- Alterados: `api/auth-api.ts` (`confirmEmailVerification`), `navigation/route-names.ts`
  (`VERIFY_EMAIL_ROUTE`), `navigation/root-navigator.tsx`, `navigation/app-root.test.tsx` (nome da
  rota e a rota abrindo a tela), `links/use-link-outcome.ts` e `.test.tsx` (Auditoria do PR 1, Edge 3:
  um resultado de link de um token que já não é o do caminho não troca um resultado guardado, com o
  teste "`429` do token novo, depois `invalid` de T → continua o texto com a espera"; o comentário
  do `report` passa a dizer que é o agrupamento do React que junta gravar e esquecer, e o teste de
  renders foi renomeado para o que prova), `features/auth/reset-password-screen.tsx` (comentário de
  uma linha no `default` exaustivo; Auditoria do PR 1, Legibilidade).

**Commit 4 — `docs: describe the confirm email and my account screens`**

- `docs/STACK.md` (Solução 7) e este plano.
- Renumeração (Solução 7): 29 citações em 18 arquivos de `apps/mobile/src`, `apps/api/src` e
  `packages/shared/src` (+1 para ≥ 0018; "Plan 0017 adds account_deleted" e "plan 0017 maps its
  notice" → 0018; "Plans 0010-0017" → "0010-0018" no `auth-api.ts`), nada em `apps/api/drizzle`. As
  citações do 0017 que falam deste plano (`link-token.ts`, `link-messages.ts`, `exit-to-start.tsx`,
  `root-navigator.tsx`) ficaram. Na STACK.md, 34 citações (as duas da exclusão, "A tela do 0017
  mostra" e "Contrato da tela (0017)", → 0018).

**Tamanho:** código e testes **+1.496/−23** (estimativa ~1.290), acima do teto de ~1.300 e do
limite de ~1.400 combinado para a implementação. O desdobramento previsto na "Divisão" (o gatilho de
primeiro plano com o `refreshUser` sem escrita num PR próprio entre o PR 1 e o PR 2) **não foi
aplicado**: fica para a decisão de quem abre os PRs. O commit 1 já é esse recorte (~+317 com o
`messageForSignedInAction`, o `emailVerificationOf` e o teste do `entry`; só a parte de primeiro
plano é ~+200), então separar é só pôr uma branch no commit 1.

**Desvios do plano:**

- `auth-context.test.tsx` usa um store falso e confere as chamadas de `requestRefresh` (a tabela
  "Arquivos" pede isso); o `GET /auth/me` `n + 1` do primeiro plano é provado no
  `account-screen.test.tsx`, com o store real.
- O cabeçalho "Confirmar e-mail" não é conferido em teste: o `renderRouter` não desenha o cabeçalho
  da pilha nativa (como no `/reset-password`, 0015). O teste confere que a rota abre a tela de verdade
  (texto do "sem link" do celular e, com o link, o botão); o título fica para o roteiro manual.
- Os testes de Minha conta respondem a releitura do foco ao abrir a tela (o `requestRefresh` é
  coalescido: com ela sem resposta, a do `202` iria para a fila e não sairia `n + 1`).
- `api/error-messages.test.ts` compara o `invalid_token` com `INVALID_TOKEN_MESSAGE` em vez de
  `LINK_INVALID_MESSAGE` (opcional da Auditoria do PR 1), e por isso o teste do `entry` vale para
  todos os arquivos de `src/api/`, inclusive testes.
- `useLinkOutcome`: o "velho" é calculado antes do `setOutcome` (lido dentro do atualizador, o React
  poderia rodá-lo depois de o token ser esquecido e descartar um resultado válido).
- `verify-email-screen.tsx` exporta também `VERIFY_ONLY_IF_YOURS` e `VERIFIED_MESSAGE`, para os
  testes não repetirem os literais.
- O `.expo/types/router.d.ts` local (ignorado pelo git) foi regenerado com o `regenerateDeclarations`
  do `@expo/router-server`, sem Metro, e agora tem `/account` e `/verify-email`.

**Comandos e resultado:**

- Estados dos commits 1, 2 e 3 (cada um montado a partir do `HEAD` com os arquivos dos commits
  anteriores): `pnpm lint`, `tsc --noEmit` do mobile, `jest --selectProjects native` e `--selectProjects
  web` (um por vez), todos verdes; os números estão no relatório do implementador.
- Estado final: `pnpm format` sem mudanças; `pnpm check` verde (lint, typecheck dos 4 pacotes,
  Vitest do `shared` e da API, jest `native` 581 e `web` 27); `pnpm test:db` verde (317 testes, no
  Postgres que já estava ligado; o PR só muda o nome de um teste e comentários da API). Sem
  migration. Nenhum servidor de desenvolvimento iniciado.
- Verificação extra, revertida na hora: sem o `anchor` do `(app)` e sem o `setInterrupted` do passo
  5, 2 testes de Minha conta falham; sem a regra do resultado velho no `useLinkOutcome` e com
  `auth: true` na confirmação, 3 testes falham.

## Auditoria

### PR 1 — `refactor/link-screens` (auditado em 2026-12-07; o PR 2 ainda não foi implementado)

Base: árvore de trabalho contra o `HEAD` (`56beda2`, `feat/forgot-password`); as mudanças ainda não
estão em commit. Verificado nesta auditoria: `pnpm lint` ok; `tsc --noEmit` do mobile ok; `jest
--selectProjects native` 33 suítes e 490 testes ok; `jest --selectProjects web` 5 suítes e 27 testes
ok (um projeto por vez). Sem banco e sem servidor de desenvolvimento. Código: +706/−384 (17
alterados + 5 novos), como registrado em "Implementação".

#### Completude

Tudo o que a Solução 1, a Solução 5 (só o `ContentPage`), a Solução 6 (`routes` com módulo) e a tabela
"Arquivos" do PR 1 pedem está feito:

- `link-view.ts` com `LinkOutcome`, `LinkProblemView`, `LinkView<F>`, `linkView`, `linkOutcomeFor` e
  `forgetsToken`; o `appliesTo` mudou para cá sem mudar a regra (mesma expressão). A tabela de
  precedência inteira (5 resultados × 4 links, cada resultado escrito) foi para o `link-view.test.ts`,
  com um `F` genérico (`Done`) em vez dos finais da Nova senha.
- `useLinkOutcome(path, isFinal)`: "um final vence e nunca é trocado" no `setOutcome` com função
  (mesma regra do `keepOutcome` antigo, agora pelo `isFinal`), e "grava antes de esquecer"
  (`setOutcome` e depois `forgetIfCurrent`, que só esquece o token se ele ainda é o do caminho). O
  `keepOutcome` e os pares `onOutcome` + `forgetIfCurrent` sumiram do `send`.
- `LinkProblem` com `problem`, `path`, `platform` e um `next: LinkNext` só (`request` | `hint` |
  `null`), com `switch` exaustivo; os três casos de problema da Nova senha viraram um `default`. A
  exaustividade continua garantida pelo tipo: no `default`, `view` é exatamente `LinkProblemView`, e um
  `ResetFinal` novo quebraria o `problem={view}` no `tsc`.
- Direção `links → api`: `INVALID_TOKEN_MESSAGE` no `api/error-messages.ts` (mesmo literal), o
  `link-messages.ts` o reexporta como `LINK_INVALID_MESSAGE`, o `link-messages.test.ts` continua
  conferindo o literal e ganhou `LINK_INVALID_MESSAGE === INVALID_TOKEN_MESSAGE`. Nenhum arquivo de
  produção de `api/`, `hooks/` ou `components/` importa de `links/` (conferido com `grep`); sobra só
  o `api/error-messages.test.ts`, que importa `LINK_INVALID_MESSAGE` (teste, sem ciclo em tempo de
  execução).
- `LINK_TEXTS: Record<LinkTokenPath, …>` com os dois caminhos; `noLinkMessage(platform, path)` com o
  texto do web igual nos dois; `LINK_REPLACED_MESSAGE` removido (nenhuma referência restante a
  `LINK_REPLACED_MESSAGE`, `canRequestNew`, `requestHref` ou `ResetOutcome` em `src/` e na STACK.md).
  O texto "Para pedir outro link, entre no app…" corretamente **não** entrou em `links/`.
- `ContentPage`: o bloco `ScrollView` + `Stack.Title` é idêntico, propriedade a propriedade, ao `Page`
  da Nova senha e aos blocos da inicial e dos termos (mesma ordem: `Stack.Title` antes dos filhos).
  Sem mudança de layout.
- `resendAgainText` com o literal conferido; `sentMessage` produz exatamente a mesma frase;
  `forgot-password-screen.test.tsx` sem edição.
- `entry.test.ts`: os dois arquivos novos em `LINK_SCREEN_FILES` e a listagem com `withFileTypes`
  que falha com subpasta (Edge 14 do 0016).
- Grupo com `anchor` no `link-problem.test.tsx` (Auditoria do 0016), com `render-with-auth.tsx`
  aceitando módulo de rota.
- STACK.md ("Telas de link", `resendAgainText`, `routes`, `components/`) acompanhou; o `docs/MVP.md`
  traz a divisão 0017/0018 e a renumeração.

**Refactor puro (foco pedido):** confirmado por leitura e pelos testes.

- `reset-password-screen.test.tsx`: o diff só troca referências aos textos (o import de
  `LINK_REPLACED_MESSAGE` → `LINK_TEXTS`, 2× `noLinkMessage(p)` → `noLinkMessage(p,
  RESET_PASSWORD_PATH)`, 2× `LINK_REPLACED_MESSAGE` → `LINK_TEXTS[RESET_PASSWORD_PATH].replaced`).
  Nenhuma asserção nem passo mudou. `app-root.test.tsx`: uma linha, igual. Bate com a decisão 2.
- Nova senha: os mesmos ramos de antes. `signedIn`/`storeFailed` gravam e esquecem o token;
  `invalid_token` e `429` esquecem; `invalid_body` com `token` guarda; com `password` vira texto de
  campo; `503`, rede e inesperado não fazem nada (o `linkOutcomeFor` devolve `null` e o `if` final só
  age no `invalid_body`). O `message` do `LinkProblem` antigo trocava o texto de qualquer `kind`, mas a
  Nova senha só o passava no `invalid`, então restringir ao `invalid` não muda nada visível. "Pedir um
  novo link" só sem sessão, como antes (`next = null` com sessão). `done` → `signedIn` e `form` →
  `ready` são só nomes internos.
- Inicial e termos: só a troca pelo `ContentPage` (o conteúdo fica igual). "Esqueci a senha": só o
  `resendAgainText`.

**Desvios** (todos registrados em "Implementação"): o `app-root.test.tsx` fora da tabela "Arquivos";
`"/target" as Href` só no teste; a prova do "grava antes de esquecer" mede o efeito visível e não a
ordem das chamadas. **Inconsistências que sobraram no plano:** a primeira linha do "Plano de
testes" e o item "Prova do refactor" da Solução 1 ainda dizem "passa **sem edição**", contrariando a
decisão 2. Além disso, "Implementação" descreve dois commits, mas a árvore ainda não tem commit.

#### Edge cases

| #   | Caso                                                                                                                                                                                                  | Resultado                                                                                                                                                                                                                                                                                                                                                                                                           | Evidência                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Resposta atrasada do formulário antigo (token T) com um final, depois de um link novo (OTHER)                                                                                                         | **Trata** (sem mudança)                                                                                                                                                                                                                                                                                                                                                                                             | `report` grava o final e `forgetIfCurrent(T)` não derruba OTHER; teste "forgets only the token that is still the path's" e a tabela (`done` × `other` → `done`) |
| 2   | Um final já gravado e um resultado de link atrasado (ou outro final)                                                                                                                                  | **Trata**                                                                                                                                                                                                                                                                                                                                                                                                           | o updater devolve `current` quando `isFinal(current)`; teste "a final outcome is never replaced"                                                                |
| 3   | Resultado de link **atrasado de T** que sobrescreve o resultado de link **atual de OTHER**: por exemplo, OTHER leva `429` (texto com a espera, OTHER esquecido) e depois chega o `invalid_token` de T | **Falha de forma segura**, mas o texto piora: o estado vira `invalid(T)`, o link está `none`, então `appliesTo` vale e a tela mostra o texto genérico do `invalid` sem a espera. Com `incomplete(OTHER)` (token guardado) seguido de `invalid(T)`, a tela volta ao formulário de OTHER. Já era assim antes (o `keepOutcome` tinha a mesma regra), então **não é regressão**. O `/verify-email` do PR 2 herda o caso | leitura do `report` (só o final é protegido) e da linha `invalid` × `none` da tabela                                                                            |
| 4   | "Grava antes de esquecer" com a ordem invertida no hook                                                                                                                                               | **Não provado pelo teste.** Dentro do `act` o React junta o `setOutcome` e a notificação do `useSyncExternalStore`, então o teste de renders passaria também com a ordem trocada. Na prática, as duas chamadas são síncronas no mesmo tique e o React 18+ as junta igual fora do `act`, então o risco real é baixo                                                                                                  | `use-link-outcome.test.tsx` e a nota em "Desvios"                                                                                                               |
| 5   | `isFinal` passado como lambda inline                                                                                                                                                                  | **Trata**: o `report` só muda de identidade a cada render, sem efeito que dependa dele (o formulário só o chama no `send`). Na Nova senha, `isResetFinal` é de módulo e estável                                                                                                                                                                                                                                     | `useCallback([path, isFinal])`                                                                                                                                  |
| 6   | Um `F` cujo `kind` colide com um `kind` de link (`"invalid"`, `"ready"`, `"noLink"`…)                                                                                                                 | **Quebra em silêncio** se acontecer: o `isFinal` e o `switch` da tela confundiriam os dois. Hoje não acontece (`signedIn`/`storeFailed`), e o PR 2 vai usar `confirmed`                                                                                                                                                                                                                                             | o tipo só exige `F extends { kind: string }`                                                                                                                    |
| 7   | `report` depois de a tela desmontar ("Ir para o início" com o pedido em andamento)                                                                                                                    | **Trata** (sem mudança): o `setState` desmontado é inofensivo no React 18 e o `forgetIfCurrent` ainda esquece um token inválido                                                                                                                                                                                                                                                                                     | leitura                                                                                                                                                         |
| 8   | `StrictMode` (updater chamado duas vezes)                                                                                                                                                             | **Trata**: o updater é puro e o `forgetIfCurrent` fica fora dele                                                                                                                                                                                                                                                                                                                                                    | leitura                                                                                                                                                         |
| 9   | Caminho novo em `LINK_TOKEN_PATHS`                                                                                                                                                                    | **Falha de forma segura** no `tsc` (o `Record` exige os textos)                                                                                                                                                                                                                                                                                                                                                     | tipo do `LINK_TEXTS`                                                                                                                                            |
| 10  | `platform` `undefined`/`android`                                                                                                                                                                      | **Trata**: texto nativo do caminho                                                                                                                                                                                                                                                                                                                                                                                  | `link-messages.test.ts` (`it.each` com os 8 casos)                                                                                                              |
| 11  | Um arquivo de `api/` volta a importar de `links/` (ciclo)                                                                                                                                             | **Não detectado por teste.** Só o comentário guarda a direção; o `entry.test.ts` só confere os arquivos de boot                                                                                                                                                                                                                                                                                                     | `grep`                                                                                                                                                          |
| 12  | Uma subpasta ou um link simbólico para pasta em `src/links/`                                                                                                                                          | Subpasta: **falha de forma segura** (teste novo). Link simbólico: `isDirectory()` é falso e o caso escaparia, mas é irrelevante no repo                                                                                                                                                                                                                                                                             | `entry.test.ts`                                                                                                                                                 |
| 13  | Espera do `429` congelada no texto ("em 12 minutos" não diminui)                                                                                                                                      | Comportamento herdado do 0015, sem mudança                                                                                                                                                                                                                                                                                                                                                                          | `linkOutcomeFor` calcula o texto uma vez                                                                                                                        |
| 14  | Token e e-mail em log ou URL                                                                                                                                                                          | **Trata**: nenhum `console` novo; o `hint` é texto da tela; as rotas de teste não levam o token                                                                                                                                                                                                                                                                                                                     | leitura e `expectNoTokenInRoutes` da suíte da Nova senha                                                                                                        |

#### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Agora ou depois                                                                                                                                                                                                                                  |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Corretude das regras de negócio | 9    | Edge 3: um resultado de link de um token que **não é mais o atual** não deveria trocar um resultado de link guardado. Exemplo de regra no `report`: ignorar um `next` não final quando `current` não é `null` e `linkTokens.get(path) !== token`. Precisa de teste no `use-link-outcome.test.tsx` (`429` de OTHER e depois `invalid` de T → continua o texto com a espera).                                                                                                                                                             | **Depois (PR 2)**: não é regressão (o 0015 já era assim), a janela é estreita (dois pedidos em voo com links diferentes) e o resultado é seguro. Mas o `/verify-email` herda o caso, então convém fechar no hook antes de a segunda tela usá-lo. |
| Modelagem / design              | 9    | Edge 6: impedir pelo tipo que `F["kind"]` colida com os `kind` de link e de visão (por exemplo, `F extends { kind: Exclude<string, …> }` não funciona com `string`; uma saída é um parâmetro `F extends { kind: FinalKind }` com `FinalKind` sem os literais reservados, conferido por um `type` de teste que precisa falhar no `tsc`).                                                                                                                                                                                                 | Depois: dois finais hoje, nenhum colide, e o PR 2 só acrescenta `confirmed`.                                                                                                                                                                     |
| Legibilidade                    | 9    | O `default` da Nova senha não diz por que é exaustivo (o `problem={view}` só compila se `view` for exatamente `LinkProblemView`). Falta um comentário de uma linha. O comentário do `report` promete uma ordem que, na prática, é garantida pelo agrupamento de atualizações do React. Vale dizer isso para o próximo leitor não confiar só na ordem.                                                                                                                                                                                   | Depois: não confunde quem lê hoje; pode entrar no PR 2, quando o `/verify-email` copiar o padrão.                                                                                                                                                |
| Testes                          | 9    | (a) Teste do edge 3 (ver Corretude). (b) A ordem "grava antes de esquecer" não é provada (edge 4). Um teste que prove a ordem precisa observar o store do token no momento do `forget`, por exemplo com `linkTokens.subscribe` lendo `result.current.outcome` por uma ref atualizada no render, ou com um espião no `forgetIfCurrent` que registre se o `setOutcome` já foi chamado. Se não for possível de forma robusta, basta reescrever o teste e a documentação como "nunca há render com `null` e `none`", que é o que ele prova. | Depois: o comportamento visível está provado e a troca de ordem não teria efeito com o agrupamento do React 18+.                                                                                                                                 |
| Escalabilidade                  | 10   | — (o `linkView`/`useLinkOutcome` genéricos, o `LINK_TEXTS` por caminho que quebra o `tsc` e o `LinkNext` cobrem a segunda tela sem cópia)                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                                                                                                                |
| Segurança / privacidade         | 10   | — (nenhum fluxo de dado novo; o esquecimento do token tem a mesma semântica; nenhum log; o `hint` não carrega dado)                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                                                                                                                                                                                                                                |
| Manutenibilidade                | 9    | Edge 11: um teste que falhe se algum arquivo de produção de `src/api/` importar `@/links/…` (cabe no `entry.test.ts`, que já tem o `importsOf`; ~8 linhas). Opcional: o `api/error-messages.test.ts` comparar com `INVALID_TOKEN_MESSAGE` em vez de `LINK_INVALID_MESSAGE`, para nem o teste de `api/` depender de `links/`.                                                                                                                                                                                                            | Depois (PR 2): hoje a direção está certa (conferida com `grep`), e o PR 2 mexe no `error-messages.ts` (`messageForSignedInAction`), que é o momento natural de travá-la.                                                                         |
| Documentação                    | 9    | O plano se contradiz em dois pontos: a primeira linha do "Plano de testes" e o item "Prova do refactor" da Solução 1 ainda dizem "passa **sem edição**", e a decisão 2 e a "Implementação" dizem "só troca referências aos textos". "Implementação" descreve dois commits que ainda não existem. A STACK.md está completa e correta.                                                                                                                                                                                                    | **Agora**: só texto. Ajustar as duas frases para apontar a decisão 2, e fazer os dois commits como descritos (ou ajustar a "Implementação" ao que for commitado).                                                                                |

### PR 2 — `feat/account-settings` (auditado em 2026-12-07)

Base: árvore de trabalho contra o `HEAD` (`aff5ab9`, o PR 1 já em commit); as mudanças do PR 2
ainda não estão em commit. Verificado nesta auditoria: `pnpm lint` ok; `tsc --noEmit` do mobile ok;
`jest --selectProjects native` 36 suítes e 581 testes ok; `jest --selectProjects web` 5 suítes e 27
testes ok (um projeto por vez). Sem banco (o PR só muda comentários e o nome de um teste da API) e
sem servidor de desenvolvimento. Tamanho conferido: `git diff --numstat` sem `docs/` (+403/−50) mais
os arquivos novos (1.120 linhas) dá ~+1.523/−50, dos quais ~29 de cada lado são a renumeração:
bate com o "+1.496/−23" da "Implementação". A decisão de manter um PR só está em "Decisões do
usuário".

#### Completude

**Soluções 2 a 7 e a tabela "Arquivos" do PR 2: tudo feito**, arquivo a arquivo:

- **Cliente:** `RequestScope` no `client.ts`; `requestEmailVerification` com `auth: { token }`,
  `signal` e `sessionExpiry` padrão; `confirmEmailVerification` com `auth: false`.
- **Mensagens:** `SIGNED_IN_ACTION_FAILED` e `messageForSignedInAction` (o `unauthorized` entra
  **depois** do espalhamento dos `overrides`).
- **Store:** `AccountScope = RequestScope & { userId }`, e o `accountScope()` agora também exige
  `status === "signedIn"`. O `refreshUser` sai sem `setState` nem `write` quando o `user` é igual no
  estado e no armazenamento. `requestRefresh` passa pelo `createCoalescedRunner(refreshUser, () =>
  true)`, e o `dispose` cancela a fila.
- **`AuthProvider`:** `AppState` `"change"` → `requestRefresh` só em `"active"`, com `remove()` na
  limpeza. `useAuth` ganha `accountScope` e `requestRefresh`.
- **Features:** `emailVerificationOf` com `switch` exaustivo. `AccountScreen` com `ROLE_LABEL`
  (`Record`), `useFocusEffect` e a seção montada só no `pending`. `EmailVerificationSection` segue os
  passos 1 a 5 e a tabela de resultados. `/verify-email` com `useLinkOutcome(…, isVerified)`, `next`
  derivado do estado e `VERIFIED_MESSAGE` neutro.
- **Rotas e navegação:** rotas finas; `anchor: APP_HOME` no `(app)`; `VERIFY_EMAIL_ROUTE` e
  `Stack.Screen`; link "Minha conta" na inicial, acima de "Você entrou como".
- **Docs e renumeração:** STACK.md (Solução 7 inteira: `requestRefresh`, `messageForSignedInAction`,
  `RequestScope`/`userId`, "Primeiros consumidores", exceção do item 5, `useLinkOutcome` com a
  regra nova). Renumeração conferida contra o `HEAD` com `git grep -P "\b00(1[7-9]|2[0-6])\b"`:
  todas as citações ≥ 0018 subiram +1, as duas da exclusão foram para 0018, e as do 0017 que falam
  deste plano ficaram. O diff dos 13 arquivos renumerados é só de comentários, **com uma exceção
  registrada**: o título de um `it` no `schema.int-spec.ts` ("purge of plan 0026"). Nada em
  `apps/api/drizzle`.

**Itens "depois (PR 2)" da Auditoria do PR 1:**

| Item do PR 1                                         | Situação                                                                                                                                                                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Corretude, edge 3 (resultado velho troca o guardado) | **Feito.** O `stale` é calculado antes do `setOutcome` (fora do atualizador, com o motivo no comentário). Há dois testes: o `429` novo fica sobre o `invalid` de T, e o resultado velho ainda é gravado quando não há nenhum. Vale também para a Nova senha. |
| Legibilidade (comentário do `default`; do `report`)  | **Feito** nas duas telas e no `report`, que passa a dizer que é o agrupamento do React que junta os dois renders.                                                                                                                                            |
| Testes (b), ordem "grava antes de esquecer"          | **Feito** do jeito barato: o teste foi renomeado para o que prova ("nunca um render sem os dois").                                                                                                                                                           |
| Manutenibilidade, edge 11 (`api/` → `links/`)        | **Feito**: `entry.test.ts` confere todos os arquivos de `src/api/` (testes inclusos), e o `error-messages.test.ts` usa o `INVALID_TOKEN_MESSAGE`.                                                                                                            |
| Modelagem, edge 6 (`F["kind"]` colidindo)            | **Não feito** (era "depois" sem prazo). O `verified` não colide com `noLink`/`incomplete`/`invalid`/`ready`/`tooManyAttempts`.                                                                                                                               |
| Documentação (frases "sem edição")                   | **Parcial.** A Solução 1 e a primeira linha do "Plano de testes" foram corrigidas, mas o item 11 do "Em aberto" ainda diz "A prova é a suíte de tela da Nova senha passar sem edição".                                                                       |

**Desvios** (todos em "Implementação" e aceitáveis):

- O `auth-context.test.tsx` usa um store falso. O `n + 1` do primeiro plano é provado no
  `account-screen.test.tsx`, com o store real.
- O título "Confirmar e-mail" não é testado, porque o `renderRouter` não desenha o cabeçalho.
- Os testes respondem a releitura do foco ao abrir a tela.
- `VERIFY_ONLY_IF_YOURS` e `VERIFIED_MESSAGE` são exportados.
- O `accountScope()` com a conferência de `status` não estava no plano, mas é mais seguro.

**Feito sem estar no plano:** só o teste do `entry` sobre `src/api/`, que vem da Auditoria do PR 1.

**Lacuna de documentação:** a "Implementação" diz que os números de cada commit estão "no relatório
do implementador", fora do plano.

#### Edge cases

| #   | Caso                                                                                                                                                                             | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidência                                                                                                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rajada de gatilhos (foco + `"active"` + o `202`)                                                                                                                                 | **Trata**: no máximo um `GET /auth/me` em voo e um na fila. Um pedido durante uma leitura não se perde                                                                                                                                                                                                                                                                                                                                                                                | `session-store.test.ts` ("three requestRefresh…"); `coalesced-runner.ts`                                                                                       |
| 2   | `refreshUser` **direto** (`hydrate`, adoção) em paralelo com o do `refreshRunner` (exemplo: recarregar o web em `/account`, com o `GET` do `hydrate` e o do foco ao mesmo tempo) | **Falha de forma segura.** Saem dois `GET /auth/me` (um a mais). Se a confirmação cair entre as duas leituras do servidor e as respostas chegarem fora de ordem, a resposta antiga (`emailVerified: false`) passa na conferência de geração e grava por cima da nova. Minha conta volta a "não confirmado" até o próximo foco. A janela é muito estreita, e o `emailVerified` só sobe na API                                                                                          | leitura do `refreshUser` (só confere `generation`/`token`, não a ordem das leituras); `hydrateOnce` e `applyStoredSession` chamam o `refreshUser` sem o runner |
| 3   | `refreshUser` com `user` igual no estado e diferente no armazenamento                                                                                                            | **Trata**: grava (repara o armazenamento) e chama `setState` com um `user` igual, o que gera um render a mais. Raro                                                                                                                                                                                                                                                                                                                                                                   | leitura (`sameUser(state) && sameUser(stored)`)                                                                                                                |
| 4   | `requestRefresh` com o app ainda em `loading` ou sem sessão                                                                                                                      | **Trata**: o `refreshUser` sai sem token. A `SplashGate` não desenha nada em `loading`                                                                                                                                                                                                                                                                                                                                                                                                | teste "signed out → requestRefresh sends nothing"; `SplashGate`                                                                                                |
| 5   | `"background"`/`"inactive"`; desmontar o provider                                                                                                                                | **Trata**: nenhuma releitura; o `remove` é chamado uma vez e um `emit` depois disso não age                                                                                                                                                                                                                                                                                                                                                                                           | `auth-context.test.tsx` (os dois casos); `account-screen.test.tsx` (`background` → `+0`)                                                                       |
| 6   | Web, `visibilitychange`                                                                                                                                                          | **Trata**, conferido no código do `react-native-web`: `document.visibilitychange` emite `"active"` ou `"background"` (nunca `"inactive"`), e o `addEventListener` devolve uma assinatura com `remove`. Fora do DOM ele devolve `undefined`, e o `subscription.remove()` quebraria, mas o efeito só roda no cliente e o web é `output: "single"`. Duas janelas visíveis lado a lado não emitem nada, e quem cobre a mesma conta é o `TabSync`. Sem teste automático (Testes manuais 2) | `node_modules/react-native-web/dist/exports/AppState/index.js`; `app.json` (`output: "single"`)                                                                |
| 7   | Nativo: `"active"` volta depois de qualquer `"inactive"` (central de notificações, Face ID, diálogo de permissão) e, no Android, pode chegar logo na abertura                    | **Trata**, com custo: um `GET /auth/me` a cada volta, coalescido. Na abertura ele pode correr junto com o do `hydrate` (edge 2). A rota não tem limite de tentativas (`auth.controller.ts`, `@Get("me")`), então não gasta cota                                                                                                                                                                                                                                                       | leitura                                                                                                                                                        |
| 8   | Sessão vencida ao voltar ao primeiro plano                                                                                                                                       | **Trata** (mudança de comportamento, desejável): o `401` do `GET /auth/me` passa pelo `handleExpiredToken`. O app adota uma sessão mais nova ou vai ao login com `session_expired` já na volta, e não só na próxima ação. Sem rede, continua entrado                                                                                                                                                                                                                                  | `refreshUser` (comentário "A 401 already went through onSessionExpired")                                                                                       |
| 9   | Escopo abortado, **mesma conta** (outra aba entrou de novo como A; adoção depois de um `401`)                                                                                    | **Trata**: mostra "Não foi possível concluir. Tente de novo.", sem aviso de envio e sem espera, e continua em `/account`                                                                                                                                                                                                                                                                                                                                                              | `account-screen.test.tsx` (os dois casos "same account"); sem o `setInterrupted`, falha (verificação do implementador)                                         |
| 10  | Escopo abortado, **mesma conta**, e a resposta é `429` ou `503`                                                                                                                  | **Falha de forma segura, com texto enganoso.** O `interrupted` vence o `submit.error`, então a tela diz "Tente de novo." enquanto o `useSubmit` deixa o botão desligado pelo `Retry-After` (até 12 min), sem dizer a espera. Quando a espera acaba, o texto continua (agora certo). Precisa de troca de token **durante** um `429`, uma janela estreita                                                                                                                               | leitura (`errorText = interrupted ? … : …`; `useSubmit` liga o `coolingDown` de qualquer jeito)                                                                |
| 11  | Escopo abortado, **mesma conta**, resposta `202`: o e-mail pode ter saído                                                                                                        | **Comportamento aceito** (Em aberto 12): texto neutro, sem a espera de 60 s. A cota da API (3/h) segura o reenvio                                                                                                                                                                                                                                                                                                                                                                     | Em aberto 12                                                                                                                                                   |
| 12  | Escopo abortado, **outra conta** ou sessão encerrada                                                                                                                             | **Trata**: `accountScope()?.userId` diferente ou `null` → nada é desenhado. O `AccountStack` vai para o `/` de B sem "voltar", e nenhum `POST` sai com o token de B                                                                                                                                                                                                                                                                                                                   | `account-screen.test.tsx` ("another account adopted…", "no newer session…")                                                                                    |
| 13  | Uma tela tentar trocar o texto do `unauthorized`                                                                                                                                 | **Trata.** Um literal `{ unauthorized }` não compila (excesso de propriedade). Uma variável do tipo `MessageOverrides` compila, mas não muda nada em execução: o `unauthorized` neutro é aplicado depois do espalhamento                                                                                                                                                                                                                                                              | `error-messages.ts` (`{ ...overrides, unauthorized: … }`); `error-messages.test.ts`                                                                            |
| 14  | `202` de uma conta já confirmada                                                                                                                                                 | **Trata**: o `requestRefresh()` traz `emailVerified: true`, a seção desmonta e o aviso falso some. Se a releitura do foco ainda estiver em voo, a do `202` vai para a fila e não se perde                                                                                                                                                                                                                                                                                             | `account-screen.test.tsx` ("an account already confirmed…")                                                                                                    |
| 15  | `/verify-email`: um leitor de links ou uma pré-carga abre a página                                                                                                               | **Trata**: nenhum `POST` ao montar, depois de 60 s nem ao remontar, com e sem sessão                                                                                                                                                                                                                                                                                                                                                                                                  | `verify-email-screen.test.tsx` (item 4)                                                                                                                        |
| 16  | `/verify-email` entrado como A com um link de **outra** conta                                                                                                                    | **Trata**: o `POST` sai sem `Authorization`. O texto é neutro ("O e-mail deste link…"), e a releitura de A não muda nada (sem escrita, pela regra do `refreshUser`)                                                                                                                                                                                                                                                                                                                   | `verify-email-screen.test.tsx` (Authorization `undefined`, também no `invalid_token` entrado); `VERIFIED_MESSAGE`                                              |
| 17  | "Pedir um novo link" com o `user` guardado velho (motorista já confirmado em outro aparelho)                                                                                     | **Falha de forma segura**: o link aparece. O toque abre Minha conta, que relê no foco e mostra "E-mail confirmado."                                                                                                                                                                                                                                                                                                                                                                   | `nextOf(state)`; `useFocusEffect`                                                                                                                              |
| 18  | `next` por estado: embarcador, motorista confirmado, sem sessão, sessão adotada com a página aberta                                                                              | **Trata**: `null`; `null`; `hint`; e o `request` aparece quando outra aba entra com um motorista não confirmado                                                                                                                                                                                                                                                                                                                                                                       | `verify-email-screen.test.tsx` ("the way to a new link")                                                                                                       |
| 19  | Regra do resultado velho no `useLinkOutcome`: `verified` atrasado de T depois de OTHER; `invalid` de T sobre o `429` de OTHER; `invalid` de T sem nada guardado                  | **Trata**: o final passa sempre (`!isFinal(next)`) e deixa OTHER guardado. O `429` novo fica. O velho é gravado, mas o `linkView` o ignora (o `appliesTo` é falso com OTHER), então o formulário de OTHER fica                                                                                                                                                                                                                                                                        | `use-link-outcome.test.tsx` (dois testes novos); `verify-email-screen.test.tsx` ("late 204", "late 400")                                                       |
| 20  | `anchor` do `(app)`: `/account` aberto direto, e depois a troca de conta                                                                                                         | **Trata**: `canGoBack()` é verdadeiro e o `back()` leva a `/`. O `signIn` de B leva a `/` sem "voltar", porque o reset do `AccountStack` continua indo para o `APP_HOME`. O `TabSync` com a mesma conta não remonta (outra aba confirma → "E-mail confirmado."). A inicial fica montada embaixo de `/account`, sem efeito colateral (não faz pedido)                                                                                                                                  | `app-root.test.tsx`; `account-screen.test.tsx` ("opened directly", "another tab confirmed")                                                                    |
| 21  | Espera de 60 s com `/terms` por cima, e depois sair da tela                                                                                                                      | **Trata**: a espera continua com `/terms` por cima e zera ao sair da tela (comportamento do MVP, Fora de escopo)                                                                                                                                                                                                                                                                                                                                                                      | `account-screen.test.tsx` ("the wait survives /terms…")                                                                                                        |
| 22  | Sem rede: na releitura e no pedido                                                                                                                                               | **Trata**: a releitura não muda nada e o pedido mostra o texto de rede                                                                                                                                                                                                                                                                                                                                                                                                                | `refreshUser` (`!result.ok`); `account-screen.test.tsx` ("no network")                                                                                         |
| 23  | E-mail e token em log ou rota                                                                                                                                                    | **Trata**: espiões em `console.*` em todos os testes das duas telas (`afterEach`), e o estado de navegação não tem o e-mail                                                                                                                                                                                                                                                                                                                                                           | `account-screen.test.tsx`; `verify-email-screen.test.tsx`                                                                                                      |
| 24  | Comentários renumerados                                                                                                                                                          | **Trata**: só comentários, mais o título de um `it` da API. Nenhuma citação ≥ 0018 ficou para trás                                                                                                                                                                                                                                                                                                                                                                                    | `git diff -U0` dos 13 arquivos; `git grep -P` no `HEAD`                                                                                                        |

#### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                     | Agora ou depois                                                                                                                                                   |
| ------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) Edge 10: com o escopo abortado da mesma conta, só mostrar o texto neutro quando o `submit.error` não for de espera (`429`/`503`), ou juntar os dois ("…Tente de novo {wait}."). (b) Edge 2: uma resposta mais antiga do `GET /auth/me` não pode gravar por cima de uma mais nova (contador de leitura no `refreshUser`, ou todos os chamadores passando pelo `refreshRunner`).                                      | Depois. As duas janelas são muito estreitas e falham de forma segura. (b) antes do 0025, quando o `emailVerified` liberar saque: lá a tela precisa ser confiável. |
| Modelagem / design              | 9    | Duas portas para o mesmo efeito: o `refreshUser` direto (`hydrate`, adoção) e o `requestRefresh` coalescido. Passar o `hydrate` e a adoção pelo `refreshRunner` (ou expor só o `requestRefresh` e um `refreshNow` que espera a fila) fecha o edge 2 e tira o `GET` duplicado da abertura. Continua aberto o edge 6 do PR 1 (`F["kind"]` sem proteção de tipo).                                                          | Depois: muda o `hydrate`, que tem muitos testes, e não há bug visível hoje.                                                                                       |
| Legibilidade                    | 9    | O `errorText` da seção é um ternário aninhado com três fontes (interrupção, erro, aviso); uma função pura `sectionAlert({ interrupted, error, notice })` com a precedência escrita leria melhor e já seria o lugar da correção do edge 10.                                                                                                                                                                              | Depois (junto com o edge 10).                                                                                                                                     |
| Testes                          | 9    | (a) Teste do edge 10 (escopo abortado da mesma conta com `429`). (b) Um teste no projeto `web` com o `AppState` do `react-native-web` e um `visibilitychange` no `jsdom`, para o gatilho do web não depender só do roteiro manual. (c) Opcional: o título "Confirmar e-mail" (limite do `renderRouter`, como no 0015). O resto do "Plano de testes" está coberto, medido pela diferença de chamadas e com o store real. | Depois: (a) junto com a correção; (b) é barato, mas o código do `react-native-web` foi conferido nesta auditoria e o Teste manual 2 cobre.                        |
| Escalabilidade                  | 9    | Um `GET /auth/me` (uma consulta de sessão na API) a cada volta ao primeiro plano, sem intervalo mínimo; no iOS cada `"inactive"` → `"active"` conta. Um intervalo mínimo no cliente (por exemplo, ignorar o `"active"` a menos de 30 s da última leitura bem-sucedida, sem afetar o foco de Minha conta nem o pós-`202`) reduz a carga quando a base crescer.                                                           | Depois: carga trivial no MVP. Rever no 0026 (rotinas e carga) ou quando a métrica de `/auth/me` aparecer.                                                         |
| Segurança / privacidade         | 10   | — A confirmação sai sem `Authorization` também entrada (testado, inclusive no erro). O texto do `204` é neutro. Nada é enviado ao abrir. Escopo por conta com `userId`. Nenhum log. O e-mail fica fora das rotas. Nenhum dado novo no aparelho.                                                                                                                                                                         | —                                                                                                                                                                 |
| Manutenibilidade                | 9    | O PR ficou ~7% acima do limite combinado (decisão do orquestrador: um PR só), e a revisão humana pesa mais. O `captureAppState` depende da forma do mock do preset do jest (`mock.results[i].value.remove`): um comentário diz isso, mas uma troca de versão do preset quebra o apoio sem uma mensagem clara (um `throw` explícito se o `remove` não existir ajudaria).                                                 | Depois: o PR está bem dividido em commits (o commit 1 pode virar PR sem retrabalho), e o apoio só afeta testes.                                                   |
| Documentação                    | 9    | (a) O item 11 do "Em aberto" ainda diz "a suíte de tela da Nova senha passar sem edição" (contradiz a decisão 2). (b) A "Implementação" descreve quatro commits que não existem (árvore sem commit). (c) Os números verdes de cada estado de commit ficaram "no relatório do implementador", fora do plano. STACK.md completa e correta para tudo o que o PR 2 muda.                                                    | **Agora** (a) e (b): só texto e o commit como descrito. (c) Depois (opcional).                                                                                    |

**Itens "agora":** só documentação e commits. Nenhum código precisa mudar antes de abrir o PR.

1. Corrigir o item 11 do "Em aberto" para apontar a decisão 2 ("a suíte passa e o diff só troca
   referências aos textos").
2. Fazer os quatro commits do PR 2 como descritos em "Implementação", ou ajustar a "Implementação"
   ao que for commitado.

## Testes manuais

Roteiros a rodar (resultado preenchido depois):

1. `MAIL_TRANSPORT=console`, `pnpm web`, entrado como motorista não confirmado: inicial → "Minha
   conta" → "Enviar link de confirmação": aviso com o e-mail e "Enviar de novo" desligado; depois de
   1 minuto, "Não chegou?…".
2. O link do log da API numa aba nova: a barra mostra só `/verify-email`; o aviso "Só confirme…"
   aparece; "Confirmar e-mail" → "O e-mail deste link foi confirmado…". Na aba de Minha conta (mesma conta), a situação
   vira "E-mail confirmado." sem recarregar (pelo `TabSync` ou ao voltar à aba).
3. Abrir o mesmo link de novo: "Este link não vale mais…"; sem "Pedir um novo link" (já confirmado).
   Numa aba anônima (sem sessão): o texto "Para pedir outro link, entre no app e abra Minha conta.".
4. Embarcador: Minha conta sem a seção de confirmação; "Termos de uso e privacidade" abre os termos.
5. Recarregar em `/account`: o "voltar" do cabeçalho leva à inicial.
6. iOS/Android (dev client): Minha conta pede o link; o link abre no navegador do celular, confirma, e
   ao voltar ao app a situação já é "E-mail confirmado.".
7. VoiceOver (iOS) ou leitor de tela no web: o aviso do `202` é lido, e o segundo envio é lido de novo;
   "O e-mail deste link foi confirmado…" é lido no `/verify-email`.
