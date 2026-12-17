# 0014 — Contas (app): links do e-mail, parte 1 (captura do token e sessão na troca de senha)

- **Status:** commitado
- **Branch:** feat/email-links (empilhada sobre `feat/tab-sync`, o 0013; o PR aponta para ela até o
  0013 entrar na `main`)
- **Regras:** 3 (recuperação de senha por e-mail; sair é sair), 2.6 e 13 (o token do link nunca vai
  para URL, histórico ou log; nada de uma conta aparece para outra), 1 (site e app com o mesmo
  código). Contratos herdados: "Link com o token no fragmento" e "Contrato das telas com token"
  (STACK.md, planos 0005 e 0006); decisão 11 do 0009 (captura em `src/entry.ts`, caminhos no
  `shared`); `session-store`, `TabSync` e `accountScope` (0009–0013).

## Objetivo

Esta é a base que as telas de "Esqueci a senha" e "Nova senha" (0015) e de "Confirmar e-mail" (0016)
precisam para serem seguras. Ela já vale sozinha para os links que a API envia hoje (0005, 0006):

- **O token do link nunca fica para trás.** Quem abre no site um link de nova senha ou de confirmação
  de e-mail não deixa o `#token=…` na barra, no histórico da aba ("voltar") nem em log. O token sai
  do endereço antes de o roteador ler a URL. O histórico **global** do navegador (e a sincronização
  dele) pode já ter gravado a URL da navegação, com o fragmento, antes de qualquer JS rodar; o
  `replaceState` não apaga essa entrada. Ali a defesa é o token ser de uso único e vencer (60 min no
  reset). Isso vale também para o link colado numa aba
  que **já está** em `/reset-password`, caso em que o navegador só troca o fragmento. Nenhum pedido
  sai da página com `Referer`. Até o 0015, o link abre a página "não encontrada" do app (como hoje),
  mas já com a barra limpa.
- **Trocar a senha em uma aba não derruba as outras.** Quando a conta troca a senha, a API derruba
  todas as sessões dela, e a aba que trocou grava a sessão nova. Se um pedido de outra aba, ainda com
  o token antigo, recebe `401` antes de o aviso entre abas chegar, essa aba **adota** a sessão nova.
  Ela não apaga a sessão nem leva as duas abas ao login. Sem esta correção, o 0015 transformaria esse
  caso raro em comum.
- **Entrar em outra conta encerra a anterior de verdade.** Quando a aba já está entrada como A e
  entra como B (o link de nova senha de B aberto no computador do escritório, no 0015), o token de A
  é **revogado na API** e não só apagado do navegador (regra 3, "sair é sair").

**Como saberemos que deu certo:** `pnpm check` passa com os testes do "Plano de testes" (os dois
projetos jest). À mão, no `pnpm web`, o link do `MAIL_TRANSPORT=console` abre com a barra já sem o
`#token` e "voltar" não traz o token de volta. O `npx expo export -p web` sai com `<meta
name="referrer" content="no-referrer">` e sem violação da CSP do `docs/MVP.md`.

## Fora de escopo

- **Telas "Esqueci a senha" e "Nova senha"**: **0015**. O desenho delas já foi revisado e está em
  "Desenho revisado para o 0015" (abaixo); o 0015 parte dele.
- **Tela "Confirmar e-mail" (`/verify-email`)**: **0016**, junto com o pedido de verificação em minha
  conta. A captura deste plano já tira da URL o token de `/verify-email`.
- **Mostrar a conta do link antes de usá-lo** (`POST /auth/password-reset/peek` público, que valida o
  token sem gastá-lo, com o mesmo `hit("reset_confirm_ip")`, e devolve o e-mail; a tela mostraria
  "Nova senha para {e-mail}" e um campo `username` oculto para o gerenciador de senhas). Fica como
  **contrato do primeiro plano que pedir CPF ou chave Pix a um motorista** (hoje a carteira e saque,
  **0023**). Antes de coletar esses dados, esse plano precisa mostrar a conta e pedir confirmação ou
  reautenticação, para fechar a confusão de conta do link de reset (revisão security-privacy, achado
  2). O mínimo entra no 0015: o e-mail da conta aparece depois do `200`.
- **Abrir o link direto no app nativo** (universal links / App Links, captura pelo `Linking`):
  **0025**.
- **Trocar a senha estando entrado** e **"sua senha foi alterada" por e-mail**: fora do MVP (0005,
  decisão 7).
- **Headers do servidor estático** (`Referrer-Policy`, CSP, HSTS): deploy (`docs/MVP.md`,
  pré-requisitos). Aqui entram só a meta tag e a validação da CSP com o `expo export`.

## Divisão

A linha "links do e-mail" do `docs/MVP.md` foi estimada de novo depois da consolidação das seis
lentes. Os achados aceitos (captura por `popstate`, store injetável, `useLinkToken` e `LinkProblem`,
união de estados da nova senha, espera depois do `202`, revogação da sessão anterior, testes do
roteador, da entrada e do documento web) levam "esqueci a senha e nova senha" a **~2.000 linhas**
(código e testes), acima do teto de ~1.300. A divisão fica em três planos, cada um com valor próprio
e verde sozinho:

| Plano    | Entrega                                                                                                                                                                                                                                                                                                                              | Estimativa |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| **0014** | **Este plano.** Caminhos e formato do fragmento no `shared` (a API tipada por eles); captura do token em `src/links/`, chamada por `src/entry.ts` antes do roteador (`popstate`, `hashchange` de reserva); meta `no-referrer`; `401` de token velho adota a sessão nova de outra aba; `signIn` sobre outra sessão revoga a anterior. | ~680       |
| 0015     | "Esqueci a senha" (com a espera de 60 s depois do `202`) e "Nova senha" (`useLinkToken`, `LinkProblem`, `ResetPasswordView`, e-mail mascarado, e-mail da conta depois do `200`), links no login e no `email_taken`, rotas de API e `FormAlert` com tom. Desenho em "Desenho revisado para o 0015".                                   | ~1.300     |
| 0016     | `/verify-email` (reusa `useLinkToken`, `LinkProblem` e a espera do reenvio), minha conta (pedido de verificação) e excluir conta. Era o 0015.                                                                                                                                                                                        | ~950       |

**Renumeração** (`docs/MVP.md` atualizado nesta etapa): esqueci a senha e nova senha **0015**;
confirmar e-mail, minha conta e excluir conta 0015 → **0016**; Pix 0016 → **0017**; código 0017 →
**0018**; rastreio no app 0018 → **0019**; pontos e mapa 0019 → **0020**; canhoto 0020 → **0021**;
fechamento 0021 → **0022**; carteira 0022 → **0023**; rotinas 0023 → **0024**; termos e lojas 0024 →
**0025**. As citações desses números na STACK.md são atualizadas no commit de documentação deste
plano (Solução 5).

O 0015 fica no teto. Se passar ao ser planejado, o corte é "Esqueci a senha" (tela, espera e links no
login e no cadastro) num plano próprio, com nova renumeração. A "Nova senha" sem a tela de pedido
continua útil, porque o link vem da API.

Commits (cada um verde em lint, typecheck e nos dois projetos jest):

1. `refactor(shared): move the email link paths and fragment format to the shared package`
   (Solução 1).
2. `feat(mobile): capture the email link token before the router` (Soluções 2 e 3).
3. `fix(mobile): adopt another tab's newer session when an old token gets a 401` (Solução 4.1).
4. `fix(mobile): revoke the previous session when signing in over it` (Solução 4.2).
5. `docs: describe the email link capture and renumber the plans` (Solução 5).

## Solução

### 1. Caminhos e formato do fragmento no `shared` (decisão 11 do 0009; regra 2.6)

`packages/shared/src/links.ts` (novo, exportado pelo `index.ts`). Nenhum uso de `URL` ou
`URLSearchParams`: o `shared` também roda no React Native (`exports["react-native"]`), onde o polyfill
não implementa todos os setters e getters.

```ts
export const RESET_PASSWORD_PATH = "/reset-password";
export const VERIFY_EMAIL_PATH = "/verify-email";
export const LINK_TOKEN_PATHS = [RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH] as const;
export type LinkTokenPath = (typeof LINK_TOKEN_PATHS)[number];
export const LINK_TOKEN_PARAM = "token";
/** "#token=<encoded>": the only place that writes the fragment format. */
export function linkFragment(token: string): string;
/** The token of a `location.hash` ("" or "#…"), or null when there is none. */
export function readLinkFragment(hash: string): string | null;
```

- `readLinkFragment`: tira o `#`, separa por `&` e pega o primeiro par `token=`. Valor vazio ou par
  ausente devolve `null`. Valor com `%` inválido (o `decodeURIComponent` lança) devolve o texto **cru**:
  o link chegou, só que estragado, e a tela do 0015 vai dizer "link incompleto" (o
  `opaqueTokenSchema` recusa o `%`), e não "sem link".
- API: as constantes `RESET_PASSWORD_PATH` e `VERIFY_EMAIL_PATH` **saem** do
  `apps/api/src/auth/auth.constants.ts`. Os cinco importadores (`password-reset.service.ts`,
  `email-verification.service.ts`, `email-verification.int-spec.ts`, `account-deletion.int-spec.ts`,
  `test/auth-fixtures.ts`) passam a importar de `@rastreio/shared`. Assim há uma casa só.
- `apps/api/src/mail/app-link.ts`: `buildAppLink(appUrl: string, path: LinkTokenPath, token: string)`
  com `url.hash = linkFragment(token)`. Um terceiro link de e-mail com token não compila sem entrar em
  `LINK_TOKEN_PATHS`, e por isso nunca cai num caminho que o app não limpa. Os testes da API que
  conferem o link literal (`/reset-password#token=`) continuam iguais e provam que o formato não
  mudou.

### 2. Captura do token (`src/links/`; contrato da STACK.md, itens 1 e 2)

Pasta nova `apps/mobile/src/links/`, fora de `features/`, porque é código de boot. Os **arquivos de
boot** (`link-token.ts`, `link-token-capture.ts`, `link-token-capture.web.ts`) só importam
`@rastreio/shared` e uns aos outros. Eles não importam `features/`, React nem armazenamento, para o
`entry.ts` não carregar nada pesado ou com efeito antes do roteador. O `entry.test.ts` confere essa
lista. O resto da pasta, que chega no 0015 (`useLinkToken`, `LinkProblem`, `link-messages.ts`), pode
usar React e `components/`, mas nenhum arquivo de boot importa esses módulos.

```ts
// src/links/link-token.ts
export type LinkEnv = {
  location: Pick<Location, "pathname" | "hash">;
  history: Pick<History, "replaceState">;
};
export type LinkTokenStore = {
  capture(env: LinkEnv): void;
  get(path: LinkTokenPath): string | null;
  forget(path: LinkTokenPath): void;
  subscribe(listener: () => void): () => void;
};
export function createLinkTokenStore(): LinkTokenStore;
/** The app's instance: the capture module writes it, the link screens (0015, 0016) read it. */
export const linkTokens: LinkTokenStore;
/** Captures now and on every `popstate` (and `hashchange` as a fallback); returns the unsubscribe. */
export function startLinkTokenCapture(
  win: Pick<Window, "location" | "history" | "addEventListener" | "removeEventListener">,
  store: LinkTokenStore,
): () => void;
```

- `capture(env)`: só age se o `pathname` (sem `/` final) está em `LINK_TOKEN_PATHS` **e** o `hash`
  não está vazio. Lê o `hash` **uma vez** com `readLinkFragment` e guarda o resultado num `Map` em
  memória, mesmo malformado (`null` não guarda). **Logo em seguida** chama
  `history.replaceState(null, "", pathname)`: qualquer fragmento nesses caminhos sai da URL, tenha
  token ou não. Os ouvintes só são avisados quando o valor guardado muda.
- **`replaceState(null, …)`, como diz o contrato** (sem desvio). Na abertura fria e na navegação só de
  fragmento, a entrada é nova e o `state` dela já é `null`. O roteador dá um `id` à entrada sem `id`
  (`browserHistory.js:240-245`), então o "voltar" continua funcionando (revisão workaround, achado 2).
- **`popstate`, e não só `hashchange`** (revisão workaround, achado 1). Numa navegação só de
  fragmento, como o link colado numa aba que já está em `/reset-password`, o navegador dispara
  `popstate` **antes** de `hashchange`. O expo-router ouve `popstate`, lê `pathname + hash`, guarda o
  hash como parâmetro `#` e devolve o `#<token>` à barra no `replaceState` dele. Como o `entry.ts`
  roda antes do roteador, o ouvinte de `popstate` da captura é registrado primeiro no mesmo `window`
  e roda primeiro. Quando o roteador lê a URL, ela já é `/reset-password` sem hash, e nenhum
  `params['#']` chega ao estado de navegação. O `hashchange` fica de reserva, para um navegador que
  não dispare `popstate` na troca de fragmento; ali a captura acha o hash vazio e não faz nada.
- O token vive **só em memória**. Recarregar a página perde o token, mas o link do e-mail continua
  valendo (Em aberto 2). As telas do 0015 e 0016 chamam `forget` só depois do resultado final.
- Nenhum log, nenhum `console`. Os arquivos não citam os nomes dos armazenamentos do navegador (a
  regex do `local-data-coverage.test.ts` casaria).
- **Plataforma por arquivo**, como `tab-sync`, `session-storage` e `install-marker`:
  `link-token-capture.web.ts` chama `startLinkTokenCapture(window, linkTokens)`. O
  `link-token-capture.ts` nativo é vazio, com o comentário "Native: nothing to capture until plan
  0025". No nativo não há `location`: o link do e-mail é `https://` (`APP_URL`) e abre no navegador do
  celular até o 0025.
- **Entrada própria** (achado 7 do 0009): `apps/mobile/package.json` passa a ter `"main":
  "./src/entry.ts"`.

  ```ts
  // The link token leaves the URL before the router reads it (plan 0014). Order matters.
  import "./links/link-token-capture";
  import "expo-router/entry";
  ```

  Imports de efeito são avaliados na ordem. O `entry.test.ts` confere três coisas: o import de
  `./links/link-token-capture` vem antes do `expo-router/entry`; `package.json` tem `main ===
  "./src/entry.ts"`; e os imports dos arquivos de boot estão na lista permitida (`@rastreio/shared`
  e `./link-token`). O `organizeImports` do Biome não reordena imports de efeito, e o teste garante
  isso.

### 3. `Referrer-Policy` e CSP (contrato, item 3)

- `app.config.ts`: `web: { favicon, output: "single" }` explícito. É o padrão, mas o
  `public/index.html` só vale para `single` (`@expo/cli` `webTemplate.js:72-77`).
- `apps/mobile/public/index.html`, gerado por `npx expo customize public/index.html`, com `<meta
  name="referrer" content="no-referrer" />` no `<head>`. O header do servidor continua sendo
  pré-requisito do deploy.
- `src/web-document.test.ts`: lê o `public/index.html` e confere a meta dentro do `<head>`. Também
  confere `web.output === "single"` na config retornada pelo `app.config.ts`. Assim, rodar o
  `customize` de novo ou trocar o `output` quebra um teste.
- Validação manual da CSP do `docs/MVP.md` com `npx expo export -p web` (Testes manuais 4). O 0015
  repete a validação nas telas novas.

### 4. Sessão (`src/features/auth/session-store.ts`; regra 3)

#### 4.1 `401` de um token velho adota a sessão mais nova de outra aba

Hoje o `onSessionExpired` chama `endSession("session_expired")`, que apaga a chave
`rastreio.session` sem olhar o que está nela. O cenário que o 0015 torna comum: a aba 2 troca a senha
da conta A e a API derruba **todas** as sessões de A. A aba 2 grava o token novo. Se um pedido da aba
1 com o token antigo recebe `401` antes de o evento `storage` chegar, a aba 1 apaga a sessão que a aba
2 acabou de gravar, e as duas saem.

- `onSessionExpired(sentToken)` (só quando `sentToken === currentToken`, como hoje) chama uma
  transição com nome próprio, `handleExpiredToken(sentToken)`, que entra na mesma fila das outras
  transições. Ela lê a chave com `readSessionQuietly()`. Se o token guardado não é nulo e é
  diferente de `sentToken` e do `endedToken`, outra aba gravou uma sessão mais nova. Nesse caso a
  transição guarda `deadToken = sentToken`, **não** limpa nada nem sai, e pede a releitura com
  `runner.request()`. A releitura adota a sessão guardada pelo caminho do 0013, seja A com o token
  novo ou outra conta C. Leitura que falha (`null`), chave vazia ou o mesmo token levam a
  `endSessionOnce("session_expired")`, o caminho atual.
- `endSession` continua **incondicional**: quem o chama encerra (revisão smells, achado 1).
- Campo novo `deadToken`: o token que a API recusou (`401`) e que ainda é o corrente até a releitura.
  Ele nunca é readotado: o `applyStoredSession` ignora uma sessão guardada com `token === deadToken`,
  como já faz com o `endedToken`. O comentário do `endedToken` ("The token this tab ended (logout or
  401)") continua verdadeiro.
- No nativo a chave só tem o próprio token, então nada muda.

#### 4.2 `signIn` sobre outra sessão revoga a anterior (revisão security-privacy, achado 1)

O `signInOnce` guarda `previousToken = currentToken` antes do `replaceToken(null)`. Depois do
`enter(...)`, se `previousToken` não é nulo e é diferente de `response.token`, chama `void
authApi.logout(api, previousToken)`. É melhor esforço, como no `logoutOnce`. O `401` desse pedido é
ignorado pelo `sentToken !== currentToken` do `onSessionExpired`. Quando a própria conta troca a
senha, a API já apagou as sessões, e o `401` é esperado e inofensivo. Hoje só o 0015 chega a esse
caminho, porque o login e o cadastro só abrem sem sessão. Se o `signIn` falhar depois de largar A
(`failSignIn`), o token de A também é revogado: A já saiu deste navegador (Em aberto 3).

### 5. Documentação

- STACK.md, "App": a linha de abertura (0014 = captura e sessão; 0015 = esqueci a senha e nova senha;
  0016 = confirmar e-mail e minha conta). Em "Rotas": `src/entry.ts` como `main`; `src/links/` e a
  regra dos arquivos de boot; `popstate` com `hashchange` de reserva; `replaceState(null, …)`. Em
  "Estrutura": a linha `links/`. No `session-store`: `handleExpiredToken`, `deadToken` e "`signIn`
  sobre outra sessão revoga a anterior". O contrato "Link com o token no fragmento" passa a apontar
  `linkFragment`/`readLinkFragment` como o formato.
- STACK.md: as citações de 0015 a 0024 renumeradas (ver "Divisão").
- `docs/MVP.md`: já atualizado nesta etapa (tabela, parágrafo da ordem e "Decisões para o usuário").
  O pré-requisito de CSP continua citando "plano 0014, Testes manuais 4".
- Os comentários que citam "links of plan 0014 (/reset-password, /verify-email)"
  (`root-navigator.tsx`, `exit-to-start.tsx`) passam a citar 0015 e 0016.

## Arquivos

| Arquivo                                                              | Criar / alterar | O quê                                                                                  | Linhas |
| -------------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------- | ------ |
| `packages/shared/src/links.ts`                                       | criar           | caminhos, `LinkTokenPath`, `LINK_TOKEN_PARAM`, `linkFragment`, `readLinkFragment`      | 40     |
| `packages/shared/src/links.test.ts`                                  | criar           | ida e volta do fragmento, casos negativos                                              | 60     |
| `packages/shared/src/index.ts`                                       | alterar         | exporta `links.ts`                                                                     | 1      |
| `apps/api/src/auth/auth.constants.ts`                                | alterar         | as duas constantes saem                                                                | 6      |
| `apps/api/src/auth/password-reset.service.ts` e mais 4               | alterar         | importam os caminhos de `@rastreio/shared` (lista na Solução 1)                        | 10     |
| `apps/api/src/mail/app-link.ts`                                      | alterar         | `path: LinkTokenPath`, `linkFragment`                                                  | 5      |
| `apps/mobile/package.json`                                           | alterar         | `"main": "./src/entry.ts"`                                                             | 1      |
| `apps/mobile/src/entry.ts`                                           | criar           | captura antes do `expo-router/entry`                                                   | 4      |
| `apps/mobile/src/entry.test.ts`                                      | criar           | ordem, `main` e lista permitida dos arquivos de boot                                   | 45     |
| `apps/mobile/src/links/link-token.ts`                                | criar           | `createLinkTokenStore`, `linkTokens`, `startLinkTokenCapture`                          | 75     |
| `apps/mobile/src/links/link-token-capture.ts`                        | criar           | nativo: vazio, com comentário                                                          | 2      |
| `apps/mobile/src/links/link-token-capture.web.ts`                    | criar           | `startLinkTokenCapture(window, linkTokens)`                                            | 4      |
| `apps/mobile/src/links/link-token.test.ts`                           | criar           | store e captura com ambiente falso                                                     | 90     |
| `apps/mobile/src/links/link-token.web.test.ts`                       | criar           | jsdom: abertura fria, navegação de fragmento com o `browserHistoryAdapter` do roteador | 90     |
| `apps/mobile/src/links/link-token-capture.web.test.ts`               | criar           | importar o módulo captura de verdade                                                   | 30     |
| `apps/mobile/app.config.ts`                                          | alterar         | `web.output: "single"`                                                                 | 1      |
| `apps/mobile/public/index.html`                                      | criar           | `expo customize` + meta `no-referrer`                                                  | 30     |
| `apps/mobile/src/web-document.test.ts`                               | criar           | meta no `<head>` e `output: "single"`                                                  | 25     |
| `apps/mobile/src/features/auth/session-store.ts`                     | alterar         | `handleExpiredToken`, `deadToken`, revogação da sessão anterior                        | 35     |
| `apps/mobile/src/features/auth/session-store.test.ts`                | alterar         | Solução 4 pelo `401` real, sem `signedOut` intermediário                               | 120    |
| `apps/mobile/src/navigation/root-navigator.tsx`, `exit-to-start.tsx` | alterar         | comentários                                                                            | 2      |
| `docs/STACK.md`, `docs/MVP.md`                                       | alterar         | Solução 5 e renumeração                                                                | 60     |
| **Total**                                                            |                 | código e testes ~680; docs ~60                                                         | ~740   |

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Teste                                        | Tipo       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------- |
| Caminhos e formato iguais aos que a API manda: os testes da API que conferem `http://localhost:8081/reset-password#token=…` e `/verify-email#token=…` continuam verdes sem mudança                                                                                                                                                                                                                                                                                                                                                                | `mail.spec.ts`, `*.int-spec.ts` (já existem) | unit / db  |
| `LINK_TOKEN_PATHS` contém os dois caminhos; `readLinkFragment(linkFragment(t)) === t` para tokens de 43 caracteres e com caracteres que precisam de codificação; `#token=abc` → `abc`; `#foo=1`, `#`, `""` e `#token=` → `null`; `#foo=1&token=x` → `x`; `#token=%E0%A4%A` → texto cru                                                                                                                                                                                                                                                            | `links.test.ts` (`it.each`)                  | unit       |
| Captura: `/reset-password#token=<43>` → `get` devolve o token; `replaceState` chamado **uma vez** com `(null, "", "/reset-password")`, depois da leitura do `hash`                                                                                                                                                                                                                                                                                                                                                                                | `link-token.test.ts`                         | unit       |
| Captura: `/verify-email#token=…` também; `/reset-password/` (barra final) também; `/login#token=…` não lê nem troca a URL; `/reset-password#foo=1` troca a URL e não guarda nada                                                                                                                                                                                                                                                                                                                                                                  | `link-token.test.ts` (`it.each`)             | unit       |
| Store: `forget` apaga só o caminho dele; `subscribe` avisa na captura de um valor novo e no `forget`, e não avisa quando o mesmo token é capturado de novo; ler duas vezes devolve o mesmo token (`StrictMode`); duas stores criadas não compartilham nada                                                                                                                                                                                                                                                                                        | `link-token.test.ts`                         | unit       |
| `startLinkTokenCapture` devolve o `unsubscribe`: depois dele, um `popstate` não captura                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `link-token.test.ts`                         | unit       |
| Regras 2.6 e 13: espiões em `console.*` sem chamada em todos os casos                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `link-token.test.ts`                         | unit       |
| Abertura fria no jsdom: `history.pushState(null, "", "/reset-password#token=<43>")` + `startLinkTokenCapture(window, store)` → `location.href` sem `#`, `history.state` `null`                                                                                                                                                                                                                                                                                                                                                                    | `link-token.web.test.ts`                     | unit (web) |
| Navegação de fragmento com o roteador (revisão workaround, achado 1; testability, achado 1): aba em `/reset-password`; `startLinkTokenCapture(window, store)`; **depois** `createBrowserHistoryAdapter().listen(spy)` (caminho interno `expo-router/build/global-state/browserHistoryAdapter`, de propósito); `location.hash = "token=<43>"`; `jest.advanceTimersByTime(0)` → `spy` recebeu `path: "/reset-password"` sem `#`, `location.hash === ""` e `store.get` devolve o token. Um ouvinte de `hashchange` também é chamado e não troca nada | `link-token.web.test.ts`                     | unit (web) |
| A captura roda de verdade: `history.pushState(null, "", "/reset-password#token=<43>")`, `jest.isolateModules(() => require("./link-token-capture"))` (resolve o `.web.ts`) → URL sem `#` e `linkTokens.get` com o token                                                                                                                                                                                                                                                                                                                           | `link-token-capture.web.test.ts`             | unit (web) |
| Entrada: o import de `./links/link-token-capture` vem antes do `expo-router/entry`; `package.json` tem `main === "./src/entry.ts"`; os arquivos de boot só importam `@rastreio/shared` e `./link-token`                                                                                                                                                                                                                                                                                                                                           | `entry.test.ts`                              | unit       |
| Documento web: `public/index.html` tem `<meta name="referrer" content="no-referrer"` dentro do `<head>`; o `app.config.ts` devolve `web.output === "single"`                                                                                                                                                                                                                                                                                                                                                                                      | `web-document.test.ts`                       | unit       |
| Solução 4.1, mesma conta: aba entrada com A; `otherTab.write({ token novo, user: A }, { notify: false })`; um pedido autenticado pelo `api` recebe `401` → continua `signedIn` A com o token novo; a chave **não** é apagada; todos os estados gravados por `subscribe` são `signedIn` (nenhum `signedOut`, nenhum aviso `session_expired`); uma escrita posterior do token antigo não é readotada                                                                                                                                                | `session-store.test.ts`                      | unit       |
| Solução 4.1, outra conta: a outra aba gravou C; `401` do token de A → estado final C; nenhum cleaner `account`/`credential` chamado por esta aba; a chave fica com C; nenhum `signedOut` intermediário                                                                                                                                                                                                                                                                                                                                            | `session-store.test.ts`                      | unit       |
| Solução 4.1, caminho atual: chave vazia, mesmo token ou leitura que rejeita, com `401` pelo `api` → `signedOut` com o aviso e limpeza `credential`                                                                                                                                                                                                                                                                                                                                                                                                | `session-store.test.ts` (`it.each`)          | unit       |
| `endSession("session_expired")` chamado direto com uma sessão mais nova guardada continua encerrando (incondicional)                                                                                                                                                                                                                                                                                                                                                                                                                              | `session-store.test.ts`                      | unit       |
| Solução 4.2: entrado como A, `signIn(B)` → `POST /auth/logout` com o `Authorization` de A **depois** da escrita de B; responder `401` a ele mantém B entrado. `signIn` sem sessão anterior não chama `logout`. `signIn` de A sobre A (token novo) revoga o token antigo, e o `401` não muda nada. `signIn` que falha na escrita também revoga A                                                                                                                                                                                                   | `session-store.test.ts`                      | unit       |

## Desenho revisado para o 0015 (não implementado aqui)

As seis lentes revisaram as telas junto com este plano. O que foi aceito já está incorporado abaixo, e
o plano 0015 parte deste desenho: detalha a tabela de arquivos e confere a estimativa. Regras 3 e 11.

**A. Módulo das telas de link (`src/links/`, reusado pelo 0016; componentização, achado 1).**

- `useLinkToken(path, store = linkTokens)` devolve `{ kind: "none" } | { kind: "malformed" } | {
  kind: "ready"; token }`. Usa `useSyncExternalStore(store.subscribe, () => store.get(path))` e o
  `opaqueTokenSchema`.
- `<LinkProblem kind="none" | "malformed" | "invalid" platform requestHref canRequestNew />` desenha o
  texto e as saídas: "Pedir um novo link" (só com `canRequestNew`, que a tela passa como `true` sem
  sessão) e `ExitToStart`. O `platform` é prop, como no `HomeContent` (testability, achado 3).
- `link-messages.ts` tem as funções puras `noLinkMessage(platform)` e os textos abaixo. Web: "Não
  encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página
  não basta). Se ele venceu, peça outro." Nativo: "Abra o link do e-mail no navegador do celular.
  Depois, entre no app com a senha nova." Incompleto: "O link veio incompleto. Abra o link inteiro do
  e-mail ou peça um novo." Inválido: "Este link não vale mais: já foi usado, venceu ou veio
  incompleto. Peça um novo." `429` (override): "Link inválido ou muitas tentativas. Tente de novo
  {wait} ou peça um link novo." Token trocado: "Abrimos um link novo. Crie a senha de novo."
- `src/hooks/use-resend-cooldown.ts` cuida da espera depois de um envio que deu certo (o 0016 reusa no
  "Enviar link de confirmação").

**B. "Nova senha" (`/reset-password`, fora dos grupos; contrato, itens 4 e 5).** A rota
`src/app/reset-password.tsx` aponta para `src/features/auth/reset-password-screen.tsx`. No
`RootNavigator`, `<Stack.Screen name={RESET_PASSWORD_ROUTE} options={{ headerShown: true }} />`, com
`RESET_PASSWORD_ROUTE = "reset-password"` em `route-names.ts` (componentização, achado 4). Título
"Nova senha".

- O estado vem de uma função pura, `resetPasswordView(link, outcome, signedInEmail)`, que devolve a
  união `ResetPasswordView = { kind: "noLink" } | { kind: "incomplete" } | { kind: "form";
  signedInAs: string | null } | { kind: "invalid" } | { kind: "storeFailed" }` (smells, achado 2). A
  entrada é o `useLinkToken` mais **um** `outcome` local (o último resultado relevante: `invalid_token`,
  `invalid_body` com `token`, `storeFailed`). A tela só faz `switch`. `noLink`, `incomplete` e
  `invalid` desenham o `LinkProblem`.
- Formulário: "Crie uma nova senha para a sua conta." Entrado, aparece "Você está conectado como
  {e-mail mascarado}. Ao salvar a nova senha, você entra na conta deste link." O e-mail é mascarado
  por `maskEmail` (`ana@example.com` → `a…@example.com`, domínio inteiro; security-privacy, achado 4).
  `PasswordField` "Nova senha" (`new-password`/`newPassword`, `passwordRules`, ajuda "De 8 a 128
  caracteres."), botão "Salvar nova senha" / "Salvando…" e `ExitToStart`. O texto do erro de senha
  vem de `password-messages.ts` (`newPasswordMessage`), que o cadastro também usa (smells, achado 7).
- Envio só no toque: `passwordResetConfirmSchema.safeParse({ token, password })` e depois
  `submitAndSignIn(() => authApi.confirmPasswordReset(api, data))`. O `200` grava a sessão (o
  `signIn` limpa os dados de outro `user.id` e revoga a sessão anterior, Solução 4.2), esquece o token
  e sai com `router.dismissTo("/")` num efeito disparado por `done`. `invalid_token` esquece o token e
  mostra o inválido. `invalid_body` com `token` vira o incompleto; com `password`, erro do campo. O
  `429` usa o override e desliga o botão pelo `Retry-After`. `503` e erro de rede mostram o texto
  padrão e mantêm o token. `storeFailed` mostra "Sua senha foi trocada, mas não foi possível guardar a
  sessão neste aparelho. Entre com a senha nova." com "Ir para o login" e esquece o token.
- **Token trocado com a tela montada** (security-privacy, achado 3): quando o token do caminho muda
  para outro valor, a tela limpa o campo de senha e o erro e mostra o aviso "Abrimos um link novo…".
  Nenhum pedido sai com o token novo e a senha antiga.
- **A conta aparece depois do `200`** (security-privacy, achado 2, mínimo): a tela inicial mostra
  "Você entrou como {e-mail}" inteiro (`home-screen.tsx`). O 0015 registra na STACK.md que toda tela
  inicial por papel mantém essa linha até o contrato do `peek` (Fora de escopo) ser cumprido.

**C. "Esqueci a senha" (`/forgot-password` no grupo `(auth)`).** E-mail (`username`), botão "Enviar
link" / "Enviando…" e "Voltar para o login" (`<Link href="/login" dismissTo>`). O e-mail não vem do
login pela URL.

- `202` → `FormAlert tone="info"`: "Se houver uma conta com {e-mail normalizado}, enviamos um link
  para criar uma nova senha. Confira também a caixa de spam. Você pode pedir de novo {wait}." O texto
  é o mesmo, exista a conta ou não (0005).
- **Espera de 60 s depois do `202`** (scalability, achado 1): "Enviar de novo" fica desligado por
  `RESEND_COOLDOWN_SECONDS = 60`, com o formatador do `429`. Quando a espera acaba, a última frase
  vira "Não chegou? Você pode pedir de novo.". O texto muda, então o segundo `202` volta a ser
  anunciado (testability, achado 8). Editar o e-mail tira o aviso e religa o botão na hora (outro
  destinatário, outra vaga do limite 3/h).
- `429` mostra "Muitas tentativas. Tente de novo {wait}." com o botão desligado. `503` e erro de rede
  mostram o texto padrão.
- Links novos: "Esqueci a senha" no login (abaixo da senha) e no cadastro com `409 email_taken`.

**D. Infra das telas:** `authApi.requestPasswordReset` (`202`, `auth: false`) e
`authApi.confirmPasswordReset` (`authResponseSchema`, `auth: false`). O `FormAlert` ganha
`tone?: "error" | "info"`: `info` usa `colors.label`, com o mesmo papel `alert` e o mesmo anúncio no
iOS.

**E. Testes do 0015** (além dos casos do plano original: `429`/`503` com `Retry-After`, duplo toque,
`storeFailed` e as três posições da pilha para o `dismissTo`):

- `resetPasswordView` com `it.each` cobrindo a precedência; `noLinkMessage` com `it.each(["web",
  "ios", "android"])`; `maskEmail`.
- `LinkProblem` e `useLinkToken`: "sem link", "malformado" e "inválido", sem nenhum pedido; "Pedir um
  novo link" só com `canRequestNew`.
- Tela aberta sem token e depois `act(() => store.capture(fakeEnv(...)))` → o formulário aparece e
  nenhum pedido sai (testability, achado 4). Com a senha digitada, um token novo esvazia o campo e
  mostra o aviso (security-privacy, achado 3).
- Nenhum `POST /auth/password-reset/confirm` ao montar: `http.callsTo(...)` vazio sem sessão **e**
  entrado, depois de `advance(60_000)` e de remontar (testability, achado 6).
- O `200` sem sessão mostra o e-mail de B na tela inicial (security-privacy, achado 2).
- `app-root.test.tsx`, entrado como A com o link de B: aviso com o e-mail mascarado de A. Depois do
  `200` de B, `POST /auth/logout` com o `Authorization` de A, e um `401` a ele mantém B. No caso
  "mesma conta", a rota de baixo (`/draft`) continua montada (testability, achado 5).
- A rota existe no caminho do `shared`: `renderRouter` com `initialUrl: RESET_PASSWORD_PATH` mostra o
  cabeçalho "Nova senha"; a constante é usada em todos os testes de tela (testability, achado 9;
  componentização, achado 4).
- "Esqueci a senha": `202` → botão desligado, segundo toque sem pedido; `advance(60_000)` → liga e o
  texto muda; o segundo envio faz o pedido e é anunciado de novo; editar o e-mail religa na hora.

## Em aberto

Padrões escolhidos sob a aprovação antecipada do usuário (2026-12-04). Nenhum item `[A CONFIRMAR]`
novo das regras.

1. **Divisão em três com renumeração** (0014 base, 0015 telas de senha, 0016 verificação e conta). Uma
   alternativa seria manter "esqueci e nova senha" num PR de ~2.000 linhas, acima do teto
   combinado. Não é recomendada.
2. **Token só em memória:** recarregar a página perde o token, e a tela do 0015 explica que basta
   abrir o link de novo. Guardar no armazenamento da aba exigiria um cleaner e deixaria a credencial
   fora da memória.
3. **`signIn` que falha depois de largar A também revoga A.** A já saiu deste navegador, e deixá-lo
   válido no servidor contradiz "sair é sair". A alternativa, revogar só no sucesso, é a recomendação
   literal da revisão.
4. **`%` inválido no fragmento** devolve o texto cru, e a tela diz "incompleto", não "sem link".
5. **Nativo:** sem captura e sem deep link até o 0025; o link abre no navegador do celular.
6. **Decididos para o 0015:** um campo de senha só (sem "repita a senha"), com "Mostrar senha"; o
   "Esqueci a senha" não traz o e-mail do login; sem aviso "senha alterada" depois do `200` (chegar à
   tela inicial entrado é a confirmação); espera de 60 s depois do `202`; e o gerenciador de senhas no
   web sem campo de usuário até o `peek` (Fora de escopo) ou o 0025.
7. **"Você está conectado como" com o e-mail mascarado** (`a…@example.com`) em todo lugar em que
   aparece. A tela inicial continua com o e-mail inteiro, porque é a própria conta e é a pista contra
   a confusão de conta.

## Revisões do plano

### Lente: workaround — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Evidência                                                                                                                                                                                                                                                                                                                                                                      | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                                                                                           |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | Ouvir só `hashchange` chega tarde: numa navegação só de fragmento o navegador dispara `popstate` **antes** de `hashchange`, e o expo-router já ouve `popstate`. Ele lê `pathname + search + hash`, trata a troca só de hash como `NAVIGATE_TO_HREF` com o hash como parâmetro `#` da rota e, depois do commit, faz `replaceState({ id }, "", path)` com o `path` gerado pelo estado, que **anexa `#<token>` de novo**. Ordem: `popstate` (o roteador põe na fila) → `hashchange` (a captura limpa a URL) → o roteador aplica o `replace` e devolve o token à barra. O token também fica no estado de navegação (`params['#']`). O `link-token.web.test.ts` não pega isso porque roda sem o roteador. | `node_modules/expo-router/build/global-state/browserHistoryAdapter.js:13-19,95-107`; `.../global-state/browserHistory.js:208-219` ("the route keeps its state and gets the hash as a param") e `:237-245` (entrada sem `id` → evento `replace` com `getPathForState`); `.../fork/getPathFromState.js:199-200` (`path += '#' + params['#']`); `BrowserHistorySync.js:22` (fila) | `startLinkTokenCapture` assina **`popstate`** (e mantém `hashchange` só como reserva). Como o `entry.ts` roda antes do roteador, o ouvinte dele é registrado primeiro e roda primeiro no mesmo alvo: o `readChange` do roteador já lê `/reset-password` sem hash. Teste com o roteador de verdade no projeto web (`app-root.test.tsx` ou um `reset-password-route.web.test.tsx`): aba em `/reset-password`, `pushState` + `dispatchEvent(new PopStateEvent("popstate"))` + `HashChangeEvent`, e depois do `flush` conferir `location.hash === ""` e que nenhum `params['#']` chega à tela. O Teste manual 5 deve olhar a barra **depois** de o roteador assentar. Corrigir o texto da decisão 2 e da STACK.md. | aceito → Solução 2 (`popstate`, `hashchange` de reserva, ouvinte registrado pelo `entry.ts` antes do roteador); teste com o `browserHistoryAdapter` em `link-token.web.test.ts`; Testes manuais 3 |
| 2   | baixa | O desvio `replaceState(history.state, …)` em vez de `null` tem uma justificativa errada. Uma navegação de fragmento cria uma entrada **nova**, com `state` `null`; o `{ id }` do roteador fica na entrada anterior. No momento da captura o `history.state` é `null` nos dois caminhos (abertura fria e fragmento), e o roteador atribui um `id` à entrada sem `id` (`change.id === null` → `addHistoryEntry(..., 'replace')`). O desvio do contrato não é necessário.                                                                                                                                                                                                                               | `browserHistory.js:240-245`; `browserHistoryAdapter.js:14`                                                                                                                                                                                                                                                                                                                     | Voltar ao `replaceState(null, "", pathname)` do contrato (sem registrar desvio na STACK.md), ou manter `history.state` dizendo que é só defesa e não "preservar o índice do roteador". O teste "`history.state` preservado" passa a ser "a entrada ganha um `id` do roteador e o voltar funciona".                                                                                                                                                                                                                                                                                                                                                                                                             | aceito → Solução 2 (`replaceState(null, "", pathname)`, sem desvio do contrato)                                                                                                                   |

O resto não depende de limitação da ferramenta. Conferi no código: a decisão 5 (comparar o token guardado com o `currentToken` dentro da transição) é a correção certa sem mexer na API. `dismissTo("/")` troca a rota quando ela não está na pilha (`StackRouter.js:411-422`). O `public/index.html` vale para `output: "single"` (`@expo/cli` `webTemplate.js:72-77`). O token só em memória e o nativo até o 0024 são escolhas explícitas, e o custo do ideal (cleaner, Associated Domains) está registrado.

### Lente: scalability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidência                                                                                                                                                                                                                                                                                                | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decisão                                                                                                        |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | média | Depois do `202`, "Enviar de novo" fica ligado na hora. O `useSubmit` só esfria depois de `429`/`503`, nunca depois de um sucesso. Quem não vê o e-mail chegar em segundos (atraso do provedor, spam) toca de novo e de novo. Cada toque gasta uma das 3 vagas de `reset_request_email`, emite um token (`EMAIL_TOKEN_MAX_VALID = 3`) e dispara um envio. No terceiro toque a pessoa fica 1 h presa num `429`, com 3 e-mails a caminho e 3 links válidos. Com 10× ou 1000× usuários, isso multiplica os envios (custo e reputação do remetente no provedor) sem ajudar ninguém. O envio também é `sendInBackground`, sem fila (outbox adiada para o plano do provedor real, 0005/0006). Uma rajada de reenvios pressiona justamente o caminho que não tem backpressure. | `apps/mobile/src/hooks/use-submit.ts:17-28` (`cooldownSeconds` só para `429`/`503`); `auth.constants.ts` (`reset_request_email` 3/60 min, `EMAIL_TOKEN_MAX_VALID` 3); `password-reset.service.ts` (`request` → `sendResetLink` → `sendInBackground`); plano, decisão 6 ("O botão vira 'Enviar de novo'") | Na tela, depois do `202`, desligar "Enviar de novo" por um prazo fixo (ex.: 60 s, constante em `link-messages.ts` ou na tela) com o texto "Você pode pedir de novo {wait}." e o mesmo formatador do `429`. Editar o e-mail religa o botão, porque é outro destinatário e outra vaga. Não precisa mudar a API nem o `useSubmit`: basta um timer local ou um `cooldownAfterSuccess` opcional no `useSubmit`, se o 0015 também precisar dele no "Enviar link de confirmação" (mesmo limite de 3/h). Teste em `forgot-password-screen.test.tsx`: `202` → botão desligado; segundo toque não faz pedido; `advance(60_000)` → liga; editar o e-mail liga na hora. | aceito → Desenho do 0015, C (espera de 60 s depois do `202`; `use-resend-cooldown.ts`, que o 0016 pode reusar) |

Fora isso, nada relevante para esta lente. O plano é quase todo cliente: um `Map` em memória com no máximo 2 entradas, um ouvinte de navegação por aba e uma leitura do armazenamento por `401` (decisão 5). Nada disso cresce com usuários, motoristas ou pontos de GPS. O lado da API que o plano usa já foi revisado no 0005/0006 e não muda aqui. Os limites por IP com CGNAT, o `findValid` antes do `hit`, os índices `sessions_user_idx`/`email_tokens_*`, o expurgo e a fila/outbox de e-mail estão registrados e adiados lá. O `503` da confirmação (fila de hash 2+16) já mantém o token e respeita o `Retry-After`.

### Lente: smells — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Evidência                                                                                                                                                                                                                                   | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | média | A decisão 5 põe a regra "outra aba gravou uma sessão mais nova" dentro de `endSessionOnce`, então `endSession("session_expired")` passa a às vezes **não** encerrar. O nome do método público mente, e os testes (`app-root.test.tsx:87,98`) e o próprio plano o chamam como "encerrar". Além disso, `endedToken` deixa de ser "um token que esta aba já largou" e passa a poder ser **igual ao `currentToken`** com o estado `signedIn`. Esse estado intermediário fica representável e contradiz o comentário do campo ("The token this tab ended (logout or 401)"). Quem ler `applyStoredSession` ou a próxima mudança da store vai partir da invariante antiga.                                                                                                                                                       | `apps/mobile/src/features/auth/session-store.ts:25` (`SessionEndNotice` só tem `session_expired`), `:116-117` (comentário do `endedToken`), `:168-172` (`onSessionExpired` → `endSession`), `:356-367` (`endSessionOnce`); plano, decisão 5 | Separar a decisão do encerramento. O `onSessionExpired` chama uma transição com nome próprio (ex.: `expireOrAdopt(sentToken)` / `handleExpiredToken`) que lê a chave e decide entre `runner.request()` e `endSessionOnce`. `endSession` continua incondicional. Guardar o token morto num campo com nome próprio (ex.: `deadToken`, "rejeitado pela API, ainda corrente até a releitura") ou atualizar o comentário do `endedToken` com a nova invariante. Os testes da decisão 5 exercitam o caminho do `401` pelo `api` (`fetch` falso com `401`), e não chamando `endSession` direto.       | aceito → Solução 4.1 (`handleExpiredToken`, campo `deadToken`, `endSession` incondicional; testes pelo `401` real)     |
| 2   | média | O estado da tela "Nova senha" vem de **três fontes** que podem se contradizer: o token do `useSyncExternalStore` (nulo → "sem link", fora do formato → "incompleto"), estado local da tela (`invalid_token`, `invalid_body` com `token` → "incompleto", `done`) e o `storeFailed` do `useAuthSubmit`. O token é esquecido em três ramos (sucesso, `invalid_token`, `storeFailed`), mas não no `invalid_body` com `token`. Então "incompleto" vem às vezes do token e às vezes de um booleano local. Já um `forgetLinkToken` feito antes de o estado local ser gravado mostra "sem link" por um render. Também ficam representáveis combinações sem sentido, como `storeFailed` com o formulário visível ou `invalid_token` com token presente. A tabela de estados "nesta ordem" depende da ordem dos `if` no componente. | plano, decisão 4 (tabela de estados e "Envio"); `apps/mobile/src/features/auth/use-auth-submit.ts:21-22,51-53` (`storeFailed` booleano próprio)                                                                                             | Uma união discriminada `ResetPasswordView = { kind: "noLink" } \| { kind: "incomplete" } \| { kind: "form"; signedInAs: string \| null } \| { kind: "invalid" } \| { kind: "storeFailed" }`, derivada por uma função pura `resetPasswordView(token, outcome, platform)` a partir do token e de **um** `outcome` local (o último `AuthSubmitOutcome` relevante). A tela só faz `switch`. O "incompleto" do `invalid_body` vira `outcome`, e não um segundo caminho. Teste unitário da função com `it.each` cobrindo a precedência da tabela, o que alivia os 240 linhas de teste de componente. | aceito → Desenho do 0015, B (`ResetPasswordView` derivada pela função pura `resetPasswordView`, com teste unitário)    |
| 3   | média | `link-token.ts` é descrito como "função pura com o ambiente injetado", mas `captureLinkToken` grava num `Map` e num conjunto de ouvintes **de módulo** e avisa os ouvintes. É um singleton com efeito, não uma função pura. `startLinkTokenCapture` assina `hashchange` sem devolver como desassinar. Nada no contrato limpa o `Map` entre testes do mesmo arquivo, então `link-token.test.ts`, `reset-password-screen.test.tsx` e `app-root.test.tsx` herdam tokens uns dos outros dentro do arquivo, ou dependem de `forgetLinkToken` em todo `afterEach`.                                                                                                                                                                                                                                                              | plano, decisão 2 (assinaturas e "Função pura…"); contraste com `createSessionStore(options)` em `session-store.ts:100` e `tabSync` injetado (`tab-sync.ts:2-5`)                                                                             | `createLinkTokenStore()` devolve `{ capture(env), get, forget, subscribe }`, e `startLinkTokenCapture(win, store)` devolve o `unsubscribe`. O módulo exporta uma instância padrão (`linkTokens`) que o `link-token-capture.ts` e a tela usam. Os testes criam a sua, ou a tela recebe o store por prop/contexto como o `HomeContent` recebe `platform`. Tirar "pura" do texto.                                                                                                                                                                                                                 | aceito → Solução 2 (`createLinkTokenStore()`, instância `linkTokens`, `startLinkTokenCapture` devolve o `unsubscribe`) |
| 4   | média | O contrato "todo caminho de link com token é capturado" fica só na convenção. `LINK_TOKEN_PATHS` vai para o `shared`, mas `buildAppLink(appUrl, path: string, token)` continua aceitando qualquer `string`. Um terceiro link de e-mail criado na API (ex.: confirmar troca de e-mail) compila e manda `#token=` para um caminho que o `captureLinkToken` ignora, e o token fica na barra e no histórico (regra 2.6). O plano também usa `LinkTokenPath` na assinatura de `getLinkToken` sem dizer de onde o tipo vem.                                                                                                                                                                                                                                                                                                     | `apps/api/src/mail/app-link.ts` (`path: string`); plano, decisões 1 e 2 (`getLinkToken(path: LinkTokenPath)`)                                                                                                                               | No `shared`, exportar `type LinkTokenPath = (typeof LINK_TOKEN_PATHS)[number]`. Tipar `buildAppLink(appUrl: string, path: LinkTokenPath, token: string)` e usar `LINK_TOKEN_PARAM` no `url.hash`. Assim a API não consegue mandar um link com token para um caminho que o app não limpa. Acrescentar uma linha na tabela de arquivos.                                                                                                                                                                                                                                                          | aceito → Solução 1 (`LinkTokenPath` no `shared`; `buildAppLink(appUrl, path: LinkTokenPath, token)`)                   |
| 5   | baixa | `auth.constants.ts` reexporta `RESET_PASSWORD_PATH`/`VERIFY_EMAIL_PATH` do `shared` "para os imports da API não mudarem". Ficam duas casas para a mesma constante, e o comentário "plan 0014" fica num arquivo que não é mais o dono. São só 5 arquivos importando.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `apps/api/src/auth/auth.constants.ts` (duas constantes); importadores: `password-reset.service.ts:17`, `email-verification.service.ts:11`, `email-verification.int-spec.ts:33`, `account-deletion.int-spec.ts`, `test/auth-fixtures.ts:8`   | Apagar as constantes do `auth.constants.ts` e importar de `@rastreio/shared` nos 5 arquivos (mesmo commit 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → Solução 1 (constantes apagadas do `auth.constants.ts`; os 5 arquivos importam de `@rastreio/shared`)          |
| 6   | baixa | `link-token-capture.ts` decide a plataforma com `if (process.env.EXPO_OS === "web")`. Nos módulos de efeito, o app separa por arquivo (`tab-sync.ts`/`.web.ts`, `session-storage.ts`/`.web.ts`, `install-marker.ts`/`.web.ts`) e usa `EXPO_OS` só como prop de tela (`home-screen.tsx:16`, `login-screen.tsx:85`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `apps/mobile/src/features/auth/tab-sync.ts:4-5`; `install-marker.web.ts`; `session-storage.web.ts`                                                                                                                                          | `link-token-capture.web.ts` com a chamada e `link-token-capture.ts` vazio (comentário "Native: nothing to capture until plan 0024"), como o `tab-sync`.                                                                                                                                                                                                                                                                                                                                                                                                                                        | aceito → Solução 2 (`link-token-capture.web.ts`; o `.ts` nativo vazio)                                                 |
| 7   | baixa | `reset-password-field-messages.ts` (`{ password: signupFieldMessages.password }`) faz a tela de nova senha depender de uma entrada da tela de cadastro, e o arquivo só existe para isso. Se o cadastro mudar o texto (ex.: "crie uma senha para a conta nova"), a nova senha muda junto sem querer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `apps/mobile/src/features/auth/signup-field-messages.ts:11-20`; plano, decisão 4 e tabela de arquivos                                                                                                                                       | Extrair `newPasswordMessage` (as regras de 8 a 128 caracteres) para `password-messages.ts` e usar nos dois `FieldMessages`. Se o arquivo de 8 linhas virar só isso, declarar o `resetPasswordFieldMessages` na própria tela.                                                                                                                                                                                                                                                                                                                                                                   | aceito → Desenho do 0015, B (`password-messages.ts` com `newPasswordMessage`, usado pelo cadastro e pela nova senha)   |

### Lente: componentization — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Evidência                                                                                                                                                                                                                                                                               | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                     |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | A parte **genérica** de uma tela de link fica dentro da tela de nova senha, e o 0015 vai ter que copiá-la. Os estados "sem link" (web/nativo), "link incompleto" (`opaqueTokenSchema` falha **ou** `invalid_body` com `token`), "link inválido" (`invalid_token`, que esquece o token), o override do `429` e as saídas ("Pedir um novo link" só sem sessão + `ExitToStart`) valem igual para `/verify-email`. O plano só compartilha os **textos** (`link-messages.ts`, "o 0015 reusa"). A classificação do token, a regra de quando esquecê-lo e o bloco de saídas ficam nas ~170 linhas de `reset-password-screen.tsx`. É outro corte que o achado 2 de smells (união de estados dentro da tela).                                                                                                                         | plano, decisão 4 (tabela de estados; "Envio": `invalid_body`/`invalid_token`/`429`), tabela de arquivos (`link-messages.ts` "o 0015 reusa"); "Divisão" (0015: "`429`/link inválido com os textos deste plano")                                                                          | No módulo do link, criar `useLinkToken(path)`, que devolve `{ kind: "none" } \| { kind: "malformed" } \| { kind: "ready"; token }` (faz o `useSyncExternalStore` e o `opaqueTokenSchema`), e `<LinkProblem kind="none" \| "malformed" \| "invalid" />`, que desenha o texto e as saídas, com o "Pedir um novo link" recebendo o `href` do pedido (`/forgot-password` aqui; o 0015 passa o dele). A tela de nova senha só cuida do formulário, do `200` e do `storeFailed`. Os testes de "sem token / malformado / nenhum pedido" vão para o teste do módulo, e o 0015 não os repete. | aceito → Desenho do 0015, A (`useLinkToken(path)` e `<LinkProblem>` em `src/links/`)                                                        |
| 2   | média | O código que roda **antes do roteador** mora numa pasta de domínio. O `src/entry.ts` (raiz de boot) importa `features/auth/link-token-capture`, e a tela (e no 0015 a de minha conta/verificação) importa `features/auth/link-token`. A garantia "o token sai da URL antes de o roteador ler" depende de esse grafo **não** puxar nada pesado nem com efeito. Mas `features/auth` é justamente a pasta de `auth-context`, `session-store` e `local-data`, e nada impede um import futuro (ex.: `STORE_FAILED` de `use-auth-submit`, ou `auth-context` para ler a sessão) de carregar React, a store e o armazenamento antes do `expo-router/entry`. O `entry.test.ts` só confere a ordem das duas linhas, não o que a captura arrasta. Pela STACK.md, `features/` é "uma pasta por domínio" e `navigation/` é "raiz do app". | `docs/STACK.md`, "Estrutura" (`navigation/` raiz; `features/` domínio); plano, decisão 2 (`entry.ts`, "Order matters"), tabela de arquivos (`features/auth/link-token*.ts`, `link-messages.ts`); `apps/mobile/src/features/auth/` (30 arquivos, `auth-context.tsx`, `session-store.ts`) | Mover `link-token.ts`, `link-token-capture(.web).ts`, `link-messages.ts` e o `useLinkToken`/`LinkProblem` do achado 1 para uma pasta própria (`src/links/` ou `src/navigation/links/`), registrada na "Estrutura" da STACK.md com a regra "`link-token*` só importa `@rastreio/shared`; nada de `features/`, React ou armazenamento". O `entry.test.ts` passa a conferir também os imports de `link-token-capture*.ts` e `link-token.ts` (lista permitida), não só a ordem.                                                                                                          | aceito → Solução 2 (pasta `src/links/`, regra dos arquivos de boot, lista permitida no `entry.test.ts`) e Solução 5 (Estrutura da STACK.md) |
| 3   | média | O **formato do fragmento** fica dividido entre os dois lados. O `shared` leva só o nome (`LINK_TOKEN_PARAM`). A API escreve `token=${encodeURIComponent(token)}` à mão, e o app lê com `URLSearchParams(hash.slice(1)).get(...)`. São duas implementações do mesmo contrato, e só o teste literal da API (`/reset-password#token=`) prende uma delas. Se um lado mudar a codificação ou acrescentar um segundo parâmetro, o outro não quebra em nenhum teste. Mover o `buildAppLink` inteiro para o `shared` também não serve: ele usa `new URL(...).hash =`, e o `shared` é resolvido no React Native (`"react-native": "./src/index.ts"`), onde o polyfill de `URL`/`URLSearchParams` do RN não implementa vários setters e getters.                                                                                       | `apps/api/src/mail/app-link.ts` (`url.hash = \`token=${encodeURIComponent(token)}\``); plano, decisão 2 (`new URLSearchParams(hash.slice(1)).get("token")`); `packages/shared/package.json` (`exports["react-native"]`)                                                                 | No `shared/links.ts`, criar duas funções de texto puro, sem `URL`/`URLSearchParams`: `linkFragment(token): string` (`"#token=" + encodeURIComponent(token)`) e `readLinkFragment(hash): string \| null`. A API usa a primeira no `buildAppLink` (`url.hash = linkFragment(token)`) e o `captureLinkToken` usa a segunda. O teste de ida e volta (incluindo `#token=abc`, `#foo=1`, `#`, `%` inválido) fica em `links.test.ts`. O `link-token.test.ts` passa a testar só o efeito (URL e `Map`).                                                                                      | aceito → Solução 1 (`linkFragment`/`readLinkFragment` em texto puro; ida e volta em `links.test.ts`)                                        |
| 4   | baixa | O nome da rota de nova senha aparece como literal solto em três lugares: o arquivo `src/app/reset-password.tsx`, o `<Stack.Screen name="reset-password">` do `RootNavigator` e o `RESET_PASSWORD_PATH`. O projeto já tem `route-names.ts` justamente para os nomes que o `typedRoutes` não confere. O teste de rota (decisão 1) prende o arquivo ao caminho, mas não o `Stack.Screen`: um nome errado ali só perde o `headerShown`/título, sem falhar teste nenhum.                                                                                                                                                                                                                                                                                                                                                          | `apps/mobile/src/navigation/route-names.ts:1-6`; `root-navigator.tsx` (`name="terms"` literal, mesmo padrão); plano, decisões 1 e 4                                                                                                                                                     | Acrescentar `RESET_PASSWORD_ROUTE = "reset-password"` em `route-names.ts` (comentário: "= `RESET_PASSWORD_PATH` sem a `/`"), usar no `RootNavigator` e conferir no `app-root.test.tsx` que a tela aberta por `RESET_PASSWORD_PATH` mostra o cabeçalho "Nova senha".                                                                                                                                                                                                                                                                                                                  | aceito → Desenho do 0015, B (`RESET_PASSWORD_ROUTE` em `route-names.ts`; cabeçalho conferido no teste de rota)                              |

Nada a apontar no resto. A decisão 5 fica no `session-store`, que já é o dono da chave e da transição. As duas rotas novas ficam em `auth-api.ts`, no padrão "uma função por rota". O `FormAlert` ganha `tone` em vez de um componente novo. `forgot-password` no `(auth)` e `reset-password` fora dos grupos seguem a decisão 10 do 0009. As fronteiras de `LinkTokenPath`, do reexport em `auth.constants.ts`, do `.web.ts` e do `createLinkTokenStore` já foram apontadas na lente smells (achados 3 a 6).

### Lente: security-privacy — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Evidência                                                                                                                                                                                                                                                      | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                               |
| --- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | Este é o primeiro caminho em que `signIn` roda **com outra sessão viva** na aba: o login e o cadastro ficam no `(auth)`, que só abre sem sessão. O `signInOnce` só faz `replaceToken(null)` e grava a sessão nova. O token de A sai do aparelho, mas **não é revogado na API**: nenhum `authApi.logout(api, token)`, ao contrário do `logoutOnce`. No computador do escritório (o cenário do objetivo), "a conta anterior sai deste navegador inteiro" vale só localmente: a sessão de A continua válida no servidor até vencer, e quem copiou o token antes (extensão, outra aba com DevTools) continua dentro. Isso contradiz "sair é sair" (regra 3, como o plano a cita). Quando é a própria conta A que troca a senha, a API já apaga todas as sessões, então o problema só aparece na troca de conta. | `apps/mobile/src/features/auth/session-store.ts:314-338` (`signInOnce`, sem chamada à API) vs `:370-393` (`logoutOnce` → `void authApi.logout(api, token)`); plano, Objetivo ("Link aberto numa aba já entrada em outra conta") e decisão 4 (`200` → `signIn`) | No `signInOnce`, guardar o token anterior antes do `replaceToken(null)` e, depois do `enter`, chamar `void authApi.logout(api, previousToken)` quando ele não é nulo e é diferente do novo. Isso é melhor esforço, como no `logoutOnce`. Um `401` desse pedido é ignorado pelo `sentToken !== currentToken` do `onSessionExpired` (linha 168-172), e na troca da própria senha ele é esperado e inofensivo. Teste em `app-root.test.tsx` (caso "Entrado como A, link de B"): `http.calls` contém `POST /auth/logout` com o `Authorization` de A **depois** do `200` de B, e responder `401` a ele mantém B entrado. Registrar na STACK.md ("`signIn` sobre outra sessão revoga a anterior").                                                                                                                                                                                         | aceito → Solução 4.2 (revogação do token anterior, melhor esforço; teste em `session-store.test.ts`; no `app-root.test.tsx` do 0015)                                                  |
| 2   | média | O link entra na conta **do link**, não na de quem o abre. Com a aba sem sessão, nada na tela "Nova senha" diz qual é essa conta. Isso permite a confusão de conta clássica de reset ("login CSRF"): o atacante pede o link da **própria** conta e o repassa ("seu acesso expirou, crie uma senha aqui"). A vítima cria uma senha e passa a usar a conta do atacante. Como motorista, ela informaria ali **CPF e chave Pix no primeiro saque**, e "um CPF por conta" (regras 3 e 11) prende o CPF dela na conta do atacante, que também recebe os dados e as cargas dela. O aviso "Você está conectado como…" só cobre quem já está entrado. Hoje a única pista depois do `200` é o "Você entrou como {email}" da home provisória, que os planos das homes por papel podem tirar.                            | `apps/mobile/src/features/home/home-screen.tsx:37`; plano, decisão 4 (tabela, "Formulário"), Em aberto 5 (sem aviso pós-`200`) e 8 ("o app não sabe o e-mail do token"); `REGRAS_DE_NEGOCIO.md` seções 3 e 11 (um CPF por conta)                               | Mínimo neste plano: mostrar a conta **antes** de a pessoa agir. O texto do e-mail de reset já diz o endereço; a tela, depois do `200`, mostra "Você entrou como {e-mail}" (pode ser o próprio `FormAlert tone="info"` na tela inicial, ou manter o requisito escrito na STACK.md para as homes do 0016+). Acrescentar ao teste "`200` sem sessão" do plano a asserção de que o e-mail de B aparece. Ideal (registrar em Em aberto 8 com o custo): um `POST /auth/password-reset/peek` público que, só no toque em "Continuar", valida o token sem consumi-lo, com o mesmo `hit("reset_confirm_ip")`, e devolve o e-mail. A tela mostra então "Nova senha para {e-mail}", e o mesmo valor alimenta um campo `username` oculto para o gerenciador de senhas, o que resolve o Em aberto 8 junto. Quem tem o token já pode tomar a conta, então devolver o e-mail não expõe nada a mais. | aceito (mínimo) → Desenho do 0015, B e E (o e-mail da conta aparece depois do `200`, com teste); o `peek` vira contrato do primeiro plano que pedir CPF ou chave Pix (Fora de escopo) |
| 3   | baixa | Com o ouvinte de `hashchange`, o token pode **trocar debaixo de um formulário já preenchido**. Um site que a aba abriu (sem `noopener`) ou que abriu a aba pode navegar a janela para `/reset-password#token=<do atacante>`, e navegação só de fragmento não recarrega a página. O `useSyncExternalStore` troca o token e a senha digitada continua no campo. Ao tocar "Salvar", a pessoa cria a senha **dela** na conta do atacante. É uma variante do achado 2, com a senha que a vítima escolheu para si.                                                                                                                                                                                                                                                                                                | plano, decisão 2 (`startLinkTokenCapture`: "captura agora + ouve `hashchange`"; a tela lê por `useSyncExternalStore`) e decisão 4 ("Tudo o que se digita fica em todo erro")                                                                                   | Quando o token do caminho muda para um valor diferente com a tela montada, limpar o campo de senha e o erro, e mostrar "Abrimos um link novo. Crie a senha de novo." (texto em `link-messages.ts`). Teste em `reset-password-screen.test.tsx`: digitar, capturar outro token, o campo fica vazio e nenhum pedido sai com o token novo e a senha antiga. Conferir também que todo link externo do app usa `rel="noopener"` (o padrão do `Linking.openURL`/`<Link target="_blank">` no web).                                                                                                                                                                                                                                                                                                                                                                                           | aceito → Desenho do 0015, B e E (token trocado limpa a senha e avisa; teste)                                                                                                          |
| 4   | baixa | O texto do aviso para quem está entrado diverge dentro do plano. O Objetivo diz "Você está conectado como a…@…" (mascarado), enquanto a tabela da decisão 4 e o Em aberto 6 dizem `{email}` inteiro. Do lado da privacidade, o e-mail inteiro é aceitável: quem está nesse navegador já vê a home de A. Mas a implementação e o teste precisam de uma fonte só.                                                                                                                                                                                                                                                                                                                                                                                                                                             | plano, Objetivo (4º item), decisão 4 (tabela, "Formulário"), Em aberto 6                                                                                                                                                                                       | Alinhar o Objetivo ao Em aberto 6 (e-mail inteiro) ou registrar a máscara como decisão, com a função de máscara e o teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → e-mail **mascarado** no "conectado como" (Desenho do 0015, B; Em aberto 7)                                                                                                   |

Conferido e sem achado: a decisão 5 falha fechada (leitura que rejeita ou chave vazia → sai e limpa `credential`) e nunca readota o token morto (`endedToken`). O pedido de reset conta toda tentativa, exista a conta ou não (`password-reset.service.ts:66-73`), e o texto do `202` é único, então nem o `429` nem a tela revelam quem tem conta. O token não vai a log no app: o único `console` de produção é o `local-data.ts:58`, sem dado. Nenhum SDK de terceiros no `apps/mobile/package.json` (contrato, item 2). O `POST` só acontece no toque (item 4). O vazamento do token pela URL via roteador (`params['#']`) já está no achado 1 de workaround.

### Lente: testability — 2026-12-07

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Evidência                                                                                                                                                                                                                                                                                                                           | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decisão                                                                                                         |
| --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | média | Falta um jeito viável de testar automaticamente a correção do achado 1 de workaround. Nenhum teste do projeto `web` renderiza React ou o roteador: os três `*.web.test.ts` são de módulos sem tela, e o `form-screen-web.test.tsx` roda no projeto nativo. O `renderRouter` com `@testing-library/react-native` 14 sob `jest-expo/web` (react-native-web + jsdom) é infraestrutura nova e não provada, e a correção ficaria dependendo só do Teste manual 5. Há um caminho mais barato e exato: o adaptador do roteador é JS puro e ouve `popstate` no `window`. O jsdom também reproduz a ordem do navegador: numa navegação de fragmento, dispara `popstate` e depois `hashchange`, os dois num `window.setTimeout(0)`. Por isso, com timers falsos, eles só chegam depois de `advance`, e o `waitFor` do plano depende disso. | `apps/mobile/package.json` (`jest.projects`: `web` só casa `*.web.test.ts(x)`); `node_modules/expo-router/build/global-state/browserHistoryAdapter.js:13-19` (`readChange`) e `:98-107` (`listen` → `popstate`); jsdom 26 `living/window/SessionHistory.js:135-153` (`setTimeout(fireEvents, 0)`, `popstate` antes de `hashchange`) | Em `link-token.web.test.ts`: `startLinkTokenCapture(window)`, depois `createBrowserHistoryAdapter().listen(spy)` (import de `expo-router/build/global-state/browserHistoryAdapter`, um caminho interno de propósito: o teste quebra quando o roteador mudar), depois `location.hash = "token=<43>"` e por fim `jest.advanceTimersByTime(0)` (ou timers reais). Conferir `spy` com `{ path: "/reset-password" }`, sem `#`, e `location.hash === ""`. Isso prova a ordem `popstate` sem `dispatchEvent` manual. Um teste do roteador renderizado no `web` só entra se um spike no commit 2 mostrar que o `renderRouter` funciona lá. | aceito → Plano de testes (`link-token.web.test.ts` com o `browserHistoryAdapter`)                               |
| 2   | média | Nada automatizado prova que a captura **roda** no app. Os testes chamam `captureLinkToken`/`startLinkTokenCapture` direto, e o `entry.test.ts` só confere a ordem das linhas do `entry.ts`. Se o `"main"` do `package.json` voltar a `expo-router/entry` (ex.: um `expo install`/template que o reescreva), ou se o `if (process.env.EXPO_OS === "web")` do `link-token-capture.ts` errar, o `entry.ts` nunca é avaliado e todos os testes continuam verdes. O token fica na barra.                                                                                                                                                                                                                                                                                                                                              | `apps/mobile/package.json:5` (`"main": "expo-router/entry"` hoje); plano, decisão 2 (`entry.ts`, `link-token-capture.ts`) e Plano de testes ("Ordem da entrada")                                                                                                                                                                    | O `entry.test.ts` também confere `require("../package.json").main === "./src/entry.ts"`. Criar `link-token-capture.web.test.ts` (projeto `web`): `history.pushState(null, "", "/reset-password#token=<43>")`, `jest.isolateModules(() => require("./link-token-capture"))`, e conferir a URL sem `#` e `getLinkToken` com o token. No nativo, importar o módulo não faz nada (o `EXPO_OS` vem embutido pelo babel do projeto).                                                                                                                                                                                                     | aceito → Plano de testes (`entry.test.ts` confere o `main`; `link-token-capture.web.test.ts`)                   |
| 3   | média | A linha "Nova senha sem token (**web e nativo**) → texto certo" não roda como está escrita. O `process.env.EXPO_OS` é embutido pelo babel **por projeto jest** (o `native` vê `ios`), e o `reset-password-screen.test.tsx` roda no projeto nativo. Se a tela ler `EXPO_OS` direto, o texto do web ("Não encontramos o link nesta página…") e o "Pedir um novo link" do web nunca são exercitados. O app já resolve isso com o padrão `platform` como prop ou parâmetro.                                                                                                                                                                                                                                                                                                                                                          | `node_modules/jest-expo/config/getPlatformPreset.js:61-66` ("inlines such as … `process.env.EXPO_OS`"); `home-screen.tsx:16-21` (`HomeContent platform`, "a prop so the tests cover the four combinations"); `login-screen.tsx:27,85` (`noticeMessage(notice, platform)`)                                                           | O texto "sem link" sai de uma função pura `noLinkMessage(platform)` em `link-messages.ts`, testada com `it.each(["web", "ios", "android"])`, e a tela recebe `platform` como o `HomeContent`. Com o `LinkProblem` da componentização (achado 1), o `platform` é prop dele. O teste de componente cobre um caso por ramo passando a prop.                                                                                                                                                                                                                                                                                           | aceito → Desenho do 0015, A e E (`noLinkMessage(platform)` pura; `platform` como prop do `LinkProblem`)         |
| 4   | média | O lado da **tela** do `hashchange` não é testado. Os testes provam que o módulo avisa os ouvintes (`subscribeLinkTokens`) e que a URL é limpa no jsdom, mas nenhum teste monta a tela em "sem link" e depois captura um token. Um erro na ligação `useSyncExternalStore(subscribe, () => getLinkToken(path))`, como um `path` diferente ou um snapshot que não muda, só aparece no Teste manual 5.                                                                                                                                                                                                                                                                                                                                                                                                                               | plano, decisão 2 ("A tela lê com `useSyncExternalStore`…") e Plano de testes (só `link-token.test.ts`/`.web.test.ts` para a chegada do token)                                                                                                                                                                                       | Em `reset-password-screen.test.tsx`: abrir `RESET_PASSWORD_PATH` sem token e ver o texto "sem link". Depois, `act(() => captureLinkToken(fakeEnv("/reset-password", "#token=<43>")))` deve mostrar o formulário, e nenhum pedido pode sair. O mesmo teste é a base do caso "token troca com senha digitada" (security-privacy, achado 3).                                                                                                                                                                                                                                                                                          | aceito → Desenho do 0015, E (tela montada sem token recebe o token capturado)                                   |
| 5   | média | Os testes da decisão 5 cobrem só a outra aba gravando um token novo **da mesma conta A**. Ficam de fora dois casos que a mudança também altera. (a) A outra aba entrou em **outra conta C** e o `401` velho de A chega. Antes, a aba 1 apagava a chave e derrubava C em todas as abas; agora adota C pelo `applyStoredSession`, sem limpeza local e confiando na revisão `ADOPTION_REVIEWED_CLEANERS`. Esse ramo merece um teste próprio. (b) O "não derruba ninguém" do Objetivo pede que **nunca** haja um `signedOut` intermediário: um estado transitório desmonta o `AccountStack` e o guarda leva ao login, mesmo que o estado final seja `signedIn`. Conferir só o estado final não pega isso.                                                                                                                            | `session-store.ts:236-243` (adoção sem limpeza, `stored.token !== endedToken`), `:356-367` (`endSessionOnce`); plano, decisão 5 e Plano de testes (linhas da decisão 5, só "user: A")                                                                                                                                               | Em `session-store.test.ts`, acrescentar o `it` "outra aba gravou C": estado final C, nenhum cleaner `account`/`credential` chamado por esta aba e a chave com C. Em todos os casos da decisão 5, gravar **todos** os estados por `subscribe` e conferir que nenhum é `signedOut` e que o aviso `session_expired` nunca aparece. No `app-root.test.tsx`, o caso "mesma conta" confere também que a rota atual (ex.: `/draft`) continua montada.                                                                                                                                                                                     | aceito → Plano de testes (caso C e nenhum `signedOut` intermediário); a rota mantida fica no Desenho do 0015, E |
| 6   | baixa | "Abrir a tela com token não faz pedido (`http.calls` vazio)" falha ou engana com sessão: o `scriptedFetch` registra **todo** pedido, inclusive o `GET /auth/me` sem resposta de uma sessão guardada, e o aviso "Você está conectado como…" só aparece entrado. Além disso, "nada ao montar" deveria valer também depois de remontar e de passar o tempo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `src/test/render-with-auth.tsx` (`scriptedFetch`: "A route without a script stays unanswered (the `/auth/me` of a stored session…)", `calls.push` incondicional)                                                                                                                                                                    | Conferir `http.callsTo("POST /auth/password-reset/confirm")` vazio, sem sessão **e** entrado, depois de `advance(60_000)` e de um `rerender`/remontagem.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → Desenho do 0015, E (`callsTo` do confirm, sem sessão e entrado, depois de `advance` e de remontar)     |
| 7   | baixa | A meta `no-referrer` e o `web.output: "single"` (a condição para o `public/index.html` valer) só são verificados no Teste manual 4. Rodar `expo customize public/index.html` de novo, ou trocar o `output` para `static`, apaga a defesa sem quebrar nenhum teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | plano, decisão 3 e Testes manuais 4; workaround, nota final (`webTemplate.js:72-77`)                                                                                                                                                                                                                                                | Um teste unitário curto: ler `public/index.html` e conferir `<meta name="referrer" content="no-referrer"` dentro do `<head>`, e conferir `web.output === "single"` no `app.config.ts` (importado como função de config).                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → Solução 3 e Plano de testes (`web-document.test.ts`)                                                   |
| 8   | baixa | O segundo `202` em "Enviar de novo" com o mesmo e-mail não tem caso de teste e não dá retorno nenhum. O texto do `FormAlert` é idêntico, então nada muda na tela, e o efeito do iOS (dependência `[message]`) **não** anuncia de novo. Se o achado 1 de scalability for aceito (espera depois do `202`), o teste muda para ele.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `src/components/form-alert.tsx:7-12` (`useEffect(…, [message])`); plano, decisão 6 e Plano de testes ("botão 'Enviar de novo'")                                                                                                                                                                                                     | Acrescentar o caso "segundo envio" no `forgot-password-screen.test.tsx`: o pedido sai, e existe um retorno verificável (anúncio de novo ou texto/estado do botão, conforme a decisão de scalability 1).                                                                                                                                                                                                                                                                                                                                                                                                                            | aceito → Desenho do 0015, C e E (o texto muda quando a espera acaba; o segundo envio é anunciado)               |
| 9   | baixa | O teste de rota da decisão 1 ("um caminho renomeado de um lado só quebra o teste") não está no Plano de testes, e nada exige que os testes de tela usem a constante. Se eles abrirem `"/reset-password"` literal, uma renomeação no `shared` não quebra nenhum teste do app.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | plano, decisão 1 (último item) e Plano de testes (linha 1 só cita os testes da API)                                                                                                                                                                                                                                                 | Acrescentar a linha "a rota do app existe no caminho do `shared`": `renderRouter` com `initialUrl: RESET_PASSWORD_PATH` importado de `@rastreio/shared` acha o título "Nova senha". Usar a constante em todos os testes de tela e do `app-root`.                                                                                                                                                                                                                                                                                                                                                                                   | aceito → Desenho do 0015, E (rota aberta pelo `RESET_PASSWORD_PATH` do `shared`; constante em todos os testes)  |

O resto do plano de testes está bem coberto: `it.each` da captura com os casos negativos (`/login#token`, `#foo=1`, token cortado), `429`/`503` com `Retry-After` e reenvio com o mesmo token, `storeFailed`, duplo toque e as três posições da pilha para o `dismissTo`. Os achados de outras lentes que já trazem o teste deles (store injetável, `401` pelo `api`, logout do token anterior, e-mail de B visível) não são repetidos aqui.

## Decisões do usuário

- 2026-12-04 (herdada do 0009): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a
  D) para concluir o MVP; PRs de até ~1.300 linhas, divididos quando passarem disso.
- 2026-12-07: plano escrito com os padrões do "Em aberto" escolhidos sob essa aprovação; a
  verificação de e-mail foi para o plano seguinte (`docs/MVP.md` atualizado).
- 2026-12-07 (consolidação, decidida pelo orquestrador sob a aprovação antecipada de 2026-12-04):
  - Todos os 27 achados das seis lentes foram aceitos. Workaround 1 (alta): a captura ouve
    `popstate`, com `hashchange` de reserva, registrada no `entry.ts` antes do roteador, e é testada
    com o `browserHistoryAdapter` do roteador. Workaround 2: `replaceState(null, …)`. Scalability 1:
    espera de ~60 s depois do `202` ("Você pode pedir de novo {wait}"; editar o e-mail religa), e o
    0016 pode reusar. Smells 1 a 7, componentização 1 a 4 e testability 1 a 9 foram aceitos como
    recomendados.
  - Security-privacy 1: `signIn` sobre outra sessão revoga a anterior (melhor esforço, com teste).
    Security-privacy 2, só o **mínimo**: o e-mail da conta aparece depois do `200`, com teste. O
    `peek` público vira contrato do primeiro plano que pedir CPF ou chave Pix (Fora de escopo).
    Security-privacy 3: o token trocado limpa a senha e avisa. Security-privacy 4: e-mail
    **mascarado** no "conectado como".
  - Mantidos: `/verify-email` fora deste PR (agora no 0016) e nenhum aviso "Senha alterada".
  - Nova estimativa de ~2.000 linhas: dividido em três (0014 captura e sessão, ~680; 0015 esqueci e
    nova senha, ~1.300; 0016 verificação, minha conta e exclusão, ~950), com renumeração no
    `docs/MVP.md` (0015 a 0024 → 0016 a 0025). Status → `aprovado`.

## Implementação

2026-12-07. Cinco commits separáveis, como na "Divisão" (cada estado intermediário conferido com
lint, typecheck e testes; o 1 também com `test:db`).

**Arquivos por commit**

1. `refactor(shared): …` — `packages/shared/src/links.ts` e `links.test.ts` (novos),
   `packages/shared/src/index.ts`; API: `auth/auth.constants.ts` (constantes removidas),
   `auth/password-reset.service.ts`, `auth/email-verification.service.ts`,
   `auth/email-verification.int-spec.ts`, `auth/account-deletion.int-spec.ts`,
   `test/auth-fixtures.ts` (importam de `@rastreio/shared`) e `mail/app-link.ts`
   (`path: LinkTokenPath`, `linkFragment`). `mail.spec.ts` e os `*.int-spec.ts` que conferem o link
   literal não mudaram.
2. `feat(mobile): …` — `apps/mobile/package.json` (`main`), `app.config.ts` (`web.output`),
   `public/index.html` (novo, `expo customize` + meta), `src/entry.ts`, `src/entry.test.ts`,
   `src/web-document.test.ts`, `src/links/link-token.ts`, `link-token-capture.ts`,
   `link-token-capture.web.ts`, `link-token.test.ts`, `link-token.web.test.ts`,
   `link-token-capture.web.test.ts` (todos novos).
3. `fix(mobile): adopt …` — `src/features/auth/session-store.ts` (`handleExpiredToken`,
   `deadToken`, guarda no `applyStoredSession`) e `session-store.test.ts` (Solução 4.1).
4. `fix(mobile): revoke …` — os mesmos dois arquivos (Solução 4.2).
5. `docs: …` — `docs/STACK.md`, `docs/MVP.md` (já renumerado antes), este plano e os comentários de
   `src/navigation/root-navigator.tsx` e `exit-to-start.tsx`.

Tamanho: código e testes +916/−33 (estimativa ~680; os testes cresceram, em especial os da
Solução 4); docs +108/−57, fora este plano.

**Comandos e resultado**

- `pnpm format`: sem mudanças. `pnpm check`: verde (lint; typecheck dos 3 pacotes; shared 99
  testes, API 222, mobile `native` 315 e `web` 27, depois dos itens da Auditoria).
- `pnpm --filter @rastreio/api test:db` (Postgres que já estava no ar; nenhuma migration): 317
  testes verdes.
- Estados intermediários (commits 1 a 4, aplicados sobre o `HEAD`): biome, typecheck e os dois
  projetos jest um de cada vez, todos verdes (`native` 274 → 303 → 311 → 315 depois dos itens da Auditoria; `web` 24 → 27).
- Testes de mutação à mão (desfeitos): registrar o adaptador do roteador **antes** da captura faz o
  `link-token.web.test.ts` falhar com `path: "/reset-password#token=…"`; voltar o
  `onSessionExpired` a `endSession` faz falhar os dois casos de adoção da Solução 4.1; tirar a
  guarda do `deadToken` faz falhar a "escrita posterior do token antigo".
- `npx expo export -p web` (saída no scratchpad, apagada depois): `index.html` com `<meta
  name="referrer" content="no-referrer" />` e `lang="en"`, e o bundle `entry-*.js` com a captura
  (`"popstate","hashchange"`). A validação da CSP no navegador (Testes manuais 4) não foi feita.

**Desvios e notas**

- `public/index.html`: o `lang="%LANG_ISO_CODE%"` do modelo do Expo quebra a regra
  `a11y/useValidLang` do Biome. Ficou um `biome-ignore` com o motivo (o Expo troca o marcador por
  `web.lang` no build), em vez de mudar o idioma do documento, que está fora do escopo.
- `link-token.test.ts`: o `startLinkTokenCapture` recebe uma janela falsa com cast
  (`as unknown as Parameters<typeof startLinkTokenCapture>[0]`), porque `Pick<Window, "location">`
  exige o `Location` inteiro. Só no teste.
- `capture`: o `replaceState` usa o `pathname` como veio (com a `/` final, se houver); só a
  comparação com `LINK_TOKEN_PATHS` ignora a `/` final.
- `signInOnce` virou um invólucro de `replaceSession` (o corpo de antes): guarda o token anterior,
  roda a troca e, com qualquer resultado, revoga o anterior. É a mesma ordem do plano (depois da
  gravação de B; na falha, depois do `failSignIn`).
- `session-store.test.ts`: o caso "taken as A, then signIn(B) → … its next request never goes out"
  esperava `http.calls` vazio; agora confere que só o `POST /auth/logout` de A (Solução 4.2) saiu.
- STACK.md: além do pedido, uma nota em "Testes" sobre os timers falsos do
  `link-token.web.test.ts` (exceção à regra de relógio real nos testes `web`).
- Comentários de código com números antigos: renumerados no commit 5 (item "agora" 2 da
  Auditoria, abaixo).

**Itens "agora" da Auditoria (aplicados depois dela)**

1. Commit 3: `handleExpiredTokenOnce` reconfere `currentToken !== sentToken` logo depois da
   leitura (o token mudou no meio → retorna sem encerrar nem adotar), com o comentário de que as
   transições não se serializam. Dois testes de regressão no bloco do 0014 do
   `session-store.test.ts`: `holdNextRead` + `401` + `signIn(B)` → B continua entrado e gravado; e um
   `logout` concorrente (limpeza segurada) termina `signedOut` sem nenhum estado com aviso. Sem a
   guarda os dois falham (mutação conferida e desfeita). A mesma mudança foi levada ao estado do
   commit 4.
2. Commit 5: 29 citações de plano renumeradas em comentários e nomes de teste (0014 → 0015 para a
   nova senha em `use-auth-submit.ts`, `password-field.tsx` e `field-errors.ts`; 0015–0024 →
   0016–0025 em `auth-api.ts`, `local-data.ts`, `logout-button.tsx`, `session-storage.ts`,
   `session-store.ts`, `home-screen.tsx`, `terms-screen.tsx`, `terms-version.ts`, `shared/auth.ts`,
   `shared/errors.ts`, `account-deletion.inventory.ts`, `account-deletion.service.ts`,
   `email-verification.service.ts`, `env.ts`, `env.spec.ts`, `schema.ts`, `schema.int-spec.ts`,
   `auth-fixtures.ts`). Conferidos à mão: `auth-api.ts:11` vira "Plans 0010-0016" (rotas do 0015 e
   do 0016) e `session-store.ts:244` vira 0017 (o primeiro cache em memória por conta, o mesmo plano
   do comentário da linha 94). Nos estados dos commits 1, 3 e 4 esses arquivos ficam com a
   numeração antiga.
3. Commit 5: o Objetivo e a STACK.md (contrato, item 1, e "Captura do token dos links") dizem agora
   que o `replaceState` limpa a barra e o histórico da aba, não o histórico global do navegador,
   onde a defesa é o token de uso único e com prazo; o Teste manual 1 olha `chrome://history`.

Verificação depois dos itens: estados dos commits 3 e 4 com typecheck e os dois projetos jest, um de
cada vez; `pnpm format`, `pnpm check` e `test:db` na árvore final (resultados abaixo, na lista de
comandos).

## Auditoria

2026-12-07, sobre o working tree da `feat/email-links` (diff contra o `HEAD`, base `feat/tab-sync`).
Só o escopo do 0014: o "Desenho revisado para o 0015" não foi cobrado.

Conferido por mim: `pnpm lint` (216 arquivos, limpo), `pnpm typecheck`, shared 99, API 222, mobile
`web` 27 e `native` 313 (um projeto de cada vez), todos verdes. `npx expo export -p android` (saída
no scratchpad, apagada; `EXPO_PUBLIC_API_URL` falso) monta o bundle a partir do `main` novo
(`entry-*.js`) e **sem** `popstate` no bundle nativo: o `.ts` vazio é o que entra no nativo. Um teste
temporário (criado, rodado e apagado; ver Edge cases 1) provou a única falha de corretude encontrada.

### Completude

Plano × diff, item a item:

| Item do plano                                                                                      | Feito? | Observação                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1 `links.ts` (caminhos, `LinkTokenPath`, `LINK_TOKEN_PARAM`, `linkFragment`, `readLinkFragment`)  | sim    | Texto puro, sem `URL`. `%` inválido → cru; primeiro `token=`; vazio → `null`.                                                                                                                                                                         |
| S1 constantes saem do `auth.constants.ts`; 5 importadores no `shared`                              | sim    | Os 5 arquivos listados.                                                                                                                                                                                                                               |
| S1 `buildAppLink(appUrl, path: LinkTokenPath, token)` com `linkFragment`                           | sim    | `url.hash = "#token=…"`: o setter do `URL` aceita o `#` inicial, e os testes literais da API (`mail.spec.ts`, `*.int-spec.ts`) não mudaram e passam. Links idênticos.                                                                                 |
| S2 `src/links/` (store injetável, `linkTokens`, `startLinkTokenCapture` com `unsubscribe`)         | sim    | `popstate` + `hashchange` de reserva; `replaceState(null, "", pathname)`; `/` final só na comparação.                                                                                                                                                 |
| S2 plataforma por arquivo (`.web.ts` chama; `.ts` nativo vazio)                                    | sim    | Confirmado também pelo export Android (nada de captura no bundle nativo).                                                                                                                                                                             |
| S2 `main: "./src/entry.ts"` e ordem dos imports                                                    | sim    | `entry.test.ts` prende ordem, `main` e a lista permitida.                                                                                                                                                                                             |
| S3 `web.output: "single"` + `public/index.html` com a meta                                         | sim    | O `index.html` é o modelo do `@expo/cli` 58 **byte a byte** mais a meta e dois comentários (conferido com `diff`). `single` já era o padrão: o CLI testa `["static","server"].includes(output ?? "")`, então explicitar não muda nada no web de hoje. |
| S3 `web-document.test.ts`                                                                          | sim    |                                                                                                                                                                                                                                                       |
| S4.1 `handleExpiredToken`, `deadToken`, guarda no `applyStoredSession`, `endSession` incondicional | sim    | Ver Edge cases 1: falta reconferir o token depois da leitura.                                                                                                                                                                                         |
| S4.2 `signIn` sobre outra sessão revoga a anterior (inclusive na falha)                            | sim    | Envolvido em `signInOnce` → `replaceSession`; a revogação sai depois do resultado, com o token capturado antes do `replaceToken(null)`.                                                                                                               |
| S5 STACK.md (abertura, Rotas, Estrutura, `session-store`, contrato do fragmento, renumeração)      | sim    | Uma linha ficou sem quebra (~140 colunas, "nem ao `Referer`. `APP_URL` é uma origem canônica…"). Cosmético.                                                                                                                                           |
| S5 comentários de `root-navigator.tsx` e `exit-to-start.tsx`                                       | sim    |                                                                                                                                                                                                                                                       |
| Plano de testes (todas as linhas)                                                                  | sim    | Todos os casos listados existem, inclusive o adaptador do roteador, o `isolateModules` e os três ramos de `endSessionOnce` por `it.each`.                                                                                                             |
| Testes manuais 1–6                                                                                 | não    | Nenhum rodado à mão. O 4 (CSP no navegador) é critério de sucesso do Objetivo; o 6 ficou parcialmente coberto pelo export Android acima (monta; não foi aberto num aparelho).                                                                         |

Feito sem estar no plano: a nota na STACK.md sobre timers falsos no `link-token.web.test.ts`
(justificada: o jsdom dispara os eventos de fragmento num `setTimeout(0)`); o ajuste do teste antigo
"its next request never goes out" (agora espera só o `logout` de A, coerente com a S4.2). Ambos
registrados em "Implementação".

**Renumeração dos comentários de código:** **sim, devem ser renumerados no commit de docs deste PR.**
Todas as divisões anteriores fizeram isso no próprio commit de renumeração (`cd6af73`, `2202698`,
`e6aa24e`, `c850fe2` mexem em `account-deletion.inventory.ts`, `env.ts`, `schema.ts`,
`session-store.ts`, `local-data.ts`, `use-auth-submit.ts`, `password-field.tsx` etc.). Deixar para
depois quebra o padrão e deixa o código mentindo justo onde o 0015 vai mexer
(`use-auth-submit.ts:27` e `password-field.tsx:12` dizem "nova senha do 0014";
`session-store.ts:24,76` dizem que o 0015 traz o `account_deleted`, que agora é do 0016). Há também
casos que precisam de olho, não de `sed`: `auth-api.ts:11` ("Plans 0010-0015 append theirs") vira
0010–0016, e o comentário de `session-store.ts:244` ("Plan 0016 hooks `onAccountChange`") precisa
conferir qual plano é o dono hoje. A lista do "Implementação" bate com o `grep` (≈25 ocorrências em
≈20 arquivos).

### Edge cases

1. **`401` de A cuja leitura ainda não voltou, e um `signIn(B)` nesse meio → B é encerrado.**
   **Quebra (regressão deste PR), provado.** Antes, o `401` chamava `endSessionOnce` sem nenhum
   `await` antes do teste de estado: A saía na hora e um `signIn(B)` posterior partia de `signedOut`.
   Agora o `handleExpiredTokenOnce` espera o `readSessionQuietly()` e, se a leitura devolve A (o
   retrato de antes do `signIn`), chama `endSessionOnce("session_expired")` **sem reconferir
   `currentToken === sentToken`**; como `inTransition` só conta transições e não as serializa, o
   `signIn(B)` já terminou e é B quem sai, com o aviso e a limpeza `credential`. Teste temporário em
   `session-store.test.ts` (A assentada; `holdNextRead()`; `GET /x` → `401`; `signIn(SESSION_B)`
   resolve `{ ok: true }`; abre a leitura) → estado final `{ status: "signedOut", notice:
   "session_expired" }` em vez de B. A janela é estreita no web (o `localStorage` responde numa
   microtarefa) e maior no nativo (SecureStore assíncrono), e hoje só o 0015 chega a `signIn` com
   sessão; mas o mesmo `await` também deixa um `logout()` concorrente terminar com o aviso
   `session_expired` em vez de nenhum. Correção de uma linha, no começo do ramo depois da leitura:
   `if (currentToken !== sentToken) return;` (o token já mudou: quem o trocou decidiu), mais o teste
   acima como regressão.
2. **Vários `401` do mesmo token velho ao mesmo tempo.** Trata: cada um entra no
   `handleExpiredToken`, todos acham a sessão nova, gravam o mesmo `deadToken` e o executor coalesce
   as releituras; sem sessão nova, o `endSessionOnce` é idempotente.
3. **Releitura que falha depois do ramo "adotar".** Falha de forma segura: o `runner` engole a
   rejeição, a aba fica entrada com o token morto até o próximo pedido, cujo `401` volta ao
   `handleExpiredToken` e agora (leitura falha → `null`) encerra.
4. **`deadToken` é um slot só.** Um segundo `401` (do token adotado) sobrescreve o primeiro; se algo
   regravasse o token morto original, ele seria adotado de novo. Falha de forma segura: nenhuma aba
   grava um token que não é o dela (o `refreshUser` só grava se a chave tem o próprio token), e a
   readoção levaria a outro `401` → leitura com o mesmo token → fim. Não vale um `Set` agora.
5. **Adoção de C pelo `401` (outra conta).** Trata, com teste (nenhum cleaner desta aba, chave com
   C, nenhum `signedOut`). Depende da revisão `ADOPTION_REVIEWED_CLEANERS` do 0013, como o caminho
   normal do `storage`.
6. **O pedido que tomou o `401` e a sessão foi adotada.** O chamador recebe o erro `401` mesmo assim
   (o `api` não refaz). Hoje só o `/auth/me` e o `logout` usam sessão, então não aparece; a primeira
   tela com ação autenticada (0016+) precisa decidir se mostra "sessão expirou" quando a aba
   continua entrada. Registrar como contrato, não código agora.
7. **Revogação do `signIn`: `401`, sem rede, mesmo token.** Trata: o cliente nunca lança (o `void`
   não gera rejeição solta); o `401` chega com `sentToken = A ≠ currentToken` e é ignorado, nos três
   casos testados (B, A de novo com token novo, falha na escrita). Sem rede, A vale no servidor até
   vencer: melhor esforço, documentado. Mesmo token (`response.token === previousToken`) não revoga.
8. **`signIn` que falha e cuja limpeza também falha.** Falha de forma segura: A não vai para o
   `endedToken`, então se a chave ainda guardar A uma releitura pode readotar A, já revogado; o
   `401` seguinte cai em "mesmo token" e encerra. Marcar `endedToken = previousToken` no
   `signInOnce` fecharia isso sem custo.
9. **Ordem dos ouvintes e do bundle.** Trata: provado pelo teste com o `browserHistoryAdapter` (e
   pela mutação descrita em "Implementação"); o export web confirma a captura no `entry-*.js`. O
   Biome não reordena imports de efeito, e o `entry.test.ts` pega se alguém reordenar à mão.
10. **`/reset-password/` (barra final).** Trata: compara sem a barra e o `replaceState` mantém o
    caminho como veio (o roteador já lida com ele). **`/Reset-Password`, caminho com `%`, app
    servido sob subcaminho:** não captura, e o token fica na barra. Seguro hoje porque a API só
    gera os caminhos exatos sobre `APP_URL`, que é uma origem (`new URL(v).origin === v`), mas
    vale uma linha na STACK.md: se o site um dia tiver `baseUrl`, a captura precisa dele.
11. **Query no link (`?utm=…#token=…`, ex.: rastreamento do provedor de e-mail).** O
    `replaceState(null, "", pathname)` descarta a query junto. É bom para a privacidade, mas não
    está escrito; uma frase na STACK.md basta.
12. **`#` sozinho.** `location.hash` é `""`; a URL fica com um `#` no fim, sem token. Inofensivo.
13. **Histórico global do navegador e a sincronização dele.** **Falha parcial, não verificada à
    mão.** O `replaceState` limpa a barra e o histórico da **sessão** (o "voltar"), mas Chrome e
    Firefox gravam a visita no histórico global com a URL da navegação, fragmento incluído, antes de
    qualquer JS rodar; o `replaceState` acrescenta a URL limpa e não apaga a anterior. O Objetivo
    ("não deixa o `#token=…` … no histórico, na sincronização do navegador") promete mais do que o
    mecanismo entrega. A mitigação real já existe: o token é de uso único e vence (60 min para
    reset). Corrigir o texto e acrescentar ao Teste manual 1 conferir `chrome://history`.
14. **Nada loga o token.** Trata: espiões em `console.*` sem chamadas em todos os casos da captura;
    nenhum arquivo de boot importa algo que logue; o `api` não loga.
15. **Nativo com o `main` novo.** Trata no bundle (export Android ok, sem a captura web); abrir num
    aparelho (Teste manual 6) não foi feito.
16. **`public/index.html` × web de hoje.** Nada muda além da meta: mesmo modelo, mesmo `output`,
    mesmo `lang` (`web.lang` ausente → `"en"`, como antes). O `biome-ignore` do `lang` é correto (o
    marcador é trocado no build) e pontual. Dois resíduos herdados do modelo do Expo: `httpEquiv`
    (atributo JSX, ignorado pelo navegador) e o documento em `lang="en"` num app em português (um
    leitor de tela pronuncia errado). Os dois são do modelo, não deste plano.

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                         | Agora ou depois                                                                                                                                      |
| ------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 8    | (a) Reconferir `currentToken === sentToken` depois da leitura no `handleExpiredTokenOnce`, com o teste de regressão (Edge 1). (b) `endedToken = previousToken` no `signInOnce` (Edge 8).                                                                                                                                    | (a) **agora**: regressão introduzida por este PR, prova pronta, uma linha. (b) depois: falha de forma segura.                                        |
| Modelagem/design                | 9    | Store injetável, plataforma por arquivo, `LinkTokenPath` na API e `endSession` incondicional estão certos. Falta só tornar explícito que transições não se serializam (o plano diz "entra na mesma fila", e não há fila): o comentário do `handleExpiredToken` deveria dizer que qualquer `await` exige reconferir o token. | Agora, junto com (a) acima (é o mesmo comentário).                                                                                                   |
| Legibilidade                    | 9    | Comentários com números de plano antigos (≈25) contradizem o código novo; uma linha longa na STACK.md.                                                                                                                                                                                                                      | **Agora**, no commit de docs (ver Testes/Doc).                                                                                                       |
| Testes                          | 8    | (a) Teste da corrida do Edge 1. (b) `BOOT_FILES` é uma lista à mão: um `link-token-*.ts` novo escapa da lista permitida; trocar por um glob de `src/links/` menos os arquivos que não são de boot. (c) Teste manual 4 (CSP) e 6 (aparelho) não rodados.                                                                     | (a) **agora**. (b) depois: os arquivos não-boot só chegam no 0015, que deve trocar a lista pelo glob. (c) à mão, antes do merge (tarefa do usuário). |
| Escalabilidade                  | 10   | Nada cresce com usuários: um `Map` de até 2 entradas, 2 ouvintes por aba, 1 leitura por `401` e 1 `POST` por troca de conta.                                                                                                                                                                                                | —                                                                                                                                                    |
| Segurança/privacidade           | 8    | (a) Texto honesto sobre o histórico global e a sincronização (Edge 13), com `chrome://history` no Teste manual 1. (b) O header `Referrer-Policy`/CSP no deploy (já pré-requisito). (c) Revogação sem rede deixa A válido até vencer (aceito, melhor esforço).                                                               | (a) **agora** (só texto, no commit de docs). (b) deploy. (c) depois/aceito.                                                                          |
| Manutenibilidade                | 8    | Renumerar os comentários (padrão das quatro divisões anteriores); glob no `entry.test.ts`; a importação do caminho interno do `expo-router` é proposital e documentada (quebra o teste quando o roteador mudar, que é o que se quer).                                                                                       | Renumeração **agora**; glob depois (0015).                                                                                                           |
| Documentação                    | 8    | (a) Comentários renumerados. (b) Corrigir a promessa de "histórico e sincronização" (Edge 13). (c) Uma frase sobre query descartada e `baseUrl` (Edges 10–11). (d) Quebrar a linha longa da STACK.md. (e) Registrar o contrato do Edge 6 para as telas com ação autenticada.                                                | (a), (b) **agora**; (c), (d), (e) depois (cabem no 0015, que mexe na mesma seção).                                                                   |

**Itens "agora" (antes de abrir o PR):**

1. `session-store.ts`, `handleExpiredTokenOnce`: depois do `await readSessionQuietly()`, `if
   (currentToken !== sentToken) return;` antes de gravar `deadToken` e antes do `endSessionOnce`;
   comentário dizendo que as transições não se serializam. Teste de regressão no bloco do 0014 do
   `session-store.test.ts` (`holdNextRead` + `401` + `signIn(B)` → B continua entrado e gravado).
   Entra no commit 3.
2. Commit 5 (docs): renumerar os ≈25 comentários de código listados em "Implementação" (0014 → 0015
   para a nova senha; 0015–0024 → 0016–0025), como em `cd6af73`/`2202698`/`e6aa24e`/`c850fe2`,
   olhando à mão `auth-api.ts:11` e `session-store.ts:244`.
3. Commit 5 (docs): no Objetivo e na STACK.md, trocar "não deixa o token … no histórico, na
   sincronização do navegador" por "na barra e no histórico da aba (voltar)", dizendo que o
   histórico global pode guardar a URL da navegação e que a defesa ali é o uso único com prazo; e
   acrescentar ao Teste manual 1 olhar `chrome://history`.

## Testes manuais

Roteiros a rodar (resultado preenchido depois):

1. `MAIL_TRANSPORT=console`, `pnpm web`: pedir o link pela API (`POST
   /auth/password-reset/request`) e abrir o link do log numa aba nova. A barra mostra
   `/reset-password` sem `#` (a página "não encontrada" fica até o 0015), e "voltar" no navegador não
   traz o token. Abrir `chrome://history` e anotar se a visita aparece com o `#token=…` (esperado:
   pode aparecer; o token é de uso único e vence).
2. O mesmo com um link de `/verify-email`.
3. Numa aba já em `/reset-password`, colar `/reset-password#token=…` na barra. Olhar a barra **depois**
   de o roteador assentar (um segundo) e conferir que ela continua sem `#`. Abrir o React DevTools e
   conferir que nenhum parâmetro `#` está na rota.
4. `npx expo export -p web`: o `dist/index.html` tem a meta `no-referrer`. Servir o `dist` com a CSP do
   `docs/MVP.md` (meta tag provisória, sem `frame-ancestors`) e conferir que o console não mostra
   violação no login, no cadastro e na página de um link.
5. A Solução 4 não tem roteiro à mão aqui, porque só a tela do 0015 chega a esse caminho. Ela é
   coberta pelos testes do `session-store` e volta nos Testes manuais do 0015 (duas abas, troca de
   senha numa delas, e o link de outra conta numa aba entrada).
6. iOS/Android (dev client): o app abre como antes (o `main` novo não quebra o nativo).
