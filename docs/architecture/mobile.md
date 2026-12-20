# App: motorista no celular, embarcador na web

Um código Expo só para o app do motorista (iOS e Android) e o site do embarcador. Quem pode importar quem
está em [overview.md](overview.md#quem-pode-importar-quem); a aparência, em [DESIGN.md](../../DESIGN.md).
Os números entre parênteses (0009, 0013…) são os planos do [arquivo](../archive/README.md).

## URL da API

**URL da API:** `EXPO_PUBLIC_API_URL` (`apps/mobile/.env.example`; copiar para `.env.local`), lida
estaticamente em `src/config/api-url.ts`. Só uma origem (sem caminho nem `/` no fim), `https://`
obrigatório fora de dev (regra 12). O mesmo `parseApiBaseUrl` roda no `app.config.ts`: `expo
export` e os builds EAS (`NODE_ENV=production`) falham com uma URL `http://`, menos o perfil
`development` (`APP_VARIANT=development`: dev client, o JS vem do Metro local com o `.env.local`).
Não é segredo (vai no bundle).

**EAS:** cada perfil do `eas.json` lê o ambiente de mesmo nome
(`"environment"`); o valor fica no EAS, não no repositório. Antes do primeiro
`eas build --profile development` (projeto já ligado com `eas init`), rodar uma vez em
`apps/mobile`:
`npx eas-cli@latest env:create --environment development --name EXPO_PUBLIC_API_URL --value http://localhost:3000 --visibility plaintext`
(só passa a validação da config; o app usa a URL do `.env.local` servida pelo Metro). `preview` e
`production` recebem a URL `https://` da API quando ela existir (deploy).

## Cliente da API

**Cliente** (`src/api/client.ts`): `fetch` do `expo/fetch` tipado pelos schemas do `shared`, sem
axios nem React Query. Devolve `{ ok, data }` ou `{ ok: false, error }` (`api` com o `ApiError` e
`retryAfterSeconds`, `network`, `unexpected`), nunca lança. `Content-Type` só com corpo;
`redirect: "error"`; timeout de 15 s; **nenhuma repetição automática** (regra 11: `429`/`503`
devolvem o `Retry-After` e a tela desliga o botão até lá); **nenhum log**. Um `401 unauthorized`
chama `onSessionExpired(tokenEnviado)`, e só encerra a sessão se o token ainda é o atual;
`sessionExpiry: "return"` (logout) só devolve o erro. `signal?` (o do escopo da conta,
abaixo): já abortado, o pedido não sai; abortado durante, o pedido é cancelado (o mesmo
`AbortController` do timeout); nos dois casos devolve `network`, sem `ClientError` novo. Lê
`x-server-time` em toda resposta e alimenta o relógio do celular (abaixo). Rotas em
`src/api/auth-api.ts`.

**Respostas tolerantes (parte 23):** os schemas de resposta que o app do motorista lê
(`DriverLoad`, `DriverActiveLoad`, `DriverLoadResult`, `DriverLoadPreview` e
`loadAddressChangeSchema`, em `packages/shared/src/load.ts`) são `z.object`: um campo novo de uma
API mais nova é ignorado e um app antigo instalado continua funcionando. Os schemas de pedido
continuam como estavam (estritos) e a API continua devolvendo só os campos do contrato.

## Rotas e navegação

**Rotas** (`src/app/`, arquivos finos que apontam para `src/features/*`): `_layout.tsx` só desenha
o `AppRoot` (`src/navigation/app-root.tsx`: `AuthProvider` > `SplashGate` > `StatusBar` +
`RootNavigator`). O `RootNavigator` usa `Stack.Protected` por estado: `(app)` com
`guard={signedIn}` e `redirectTo="/login"`, `(auth)` com `guard={!signedIn}` e `redirectTo="/"`
(sem o `redirectTo`, o guarda manda para o próprio grupo, que não tem rota). Entrar ou sair só
muda o `session-store`; quem navega é o guarda (nenhum `router.replace` nas telas). O
`(app)/_layout.tsx` é o `AccountStack` (`src/navigation/account-stack.tsx`): o guarda decide o
grupo; quando o `user.id` muda sem passar pelo login (`signIn` sobre outra sessão; no 0013, a
adoção de outra aba), o `AccountStack` despacha `CommonActions.reset` no navegador raiz
(`useNavigation("/")`, com o estado raiz completo: o roteador ignora `RESET` parcial) para
`(app)` → `(tabs)` em `index` e desenha `null` até lá; depois, `<Stack key={user.id} />`. Resultado: caminho
`/`, nada para "voltar", nenhum componente nem rota de A desenhado para B. O `(app)/_layout.tsx`
também exporta `unstable_settings = { anchor: APP_TABS }` (0017, de `route-names.ts`, a mesma
fonte do reset): `/account` aberto direto ou pelo "Pedir um novo link" fica com as abas embaixo. A mesma conta (`signIn`
de novo, `refreshUser`, o mesmo token relido de outra aba) mantém rota e estado. A adoção de
outra aba passa pelo mesmo reset. O contrato vale para a pilha do app, não para o histórico do
navegador: "voltar"/"avançar" restaura o snapshot de navegação guardado de A (rota, `params`,
pilha), mas com os componentes montados do zero para B; nenhum estado de componente de A pode
aparecer com B (critério do item E do 0012, conferido no roteiro manual 2 do 0013, em "Testes
manuais" do plano). Contrato para as rotas de recurso por id (0021 em diante; nenhuma existe hoje): a API responde
`404` à conta errada e a tela trata. Nomes de rota usados em ações ficam
em `src/navigation/route-names.ts` (o `typedRoutes` não os confere). O `typedRoutes` confere os
`href` só localmente, com o `.expo/types/router.d.ts` (ignorado pelo git) regenerado depois de
uma rota nova; na CI o `Href` é largo, e a guarda são os testes de `pathname` das telas.
`(auth)/_layout.tsx` usa `unstable_settings.anchor = "login"` (o `initialRouteName` está obsoleto
na SDK 58): `/signup` e `/forgot-password` (0016) abertos direto ficam com o login embaixo; uma
navegação de fora do grupo só põe o login embaixo com `withAnchor`. Fora dos dois grupos, abertas com ou sem sessão: `/terms`
(regra 13; provisória até o 0032), `/account-deletion` (parte 19, `ACCOUNT_DELETION_ROUTE`), `/reset-password` (0015) e `/verify-email` (0017), com o token
do fragmento capturado antes do roteador (abaixo). A página pública `/account-deletion`
(`features/legal/account-deletion-screen.tsx`) usa `ACCOUNT_DELETION_TEXT`, a mesma constante de
`terms-content.ts`, e o botão sem sessão abre `/login?next=delete-account`. Só o login lê `next`,
por uma lista fechada (`LOGIN_NEXT` e `parseLoginNext`, em `features/auth/login-next.ts`): valor
desconhecido é ignorado e o login segue ao início. No sucesso, a intenção (só em memória, presa à
conta que entrou) é consumida uma vez pelo `AccountStack`, que abre `/delete-account` sobre o
início; o "Voltar" do cabeçalho volta ao início nesse caso. Essas rotas desenham `ExitToStart`
(`src/navigation/exit-to-start.tsx`): sem nada embaixo na pilha raiz (aberta direto, ou a sessão
terminou com ela aberta), "Ir para o início" faz `replace("/")` e o guarda escolhe o grupo.
`/reset-password` é `RESET_PASSWORD_ROUTE` e `/verify-email` é `VERIFY_EMAIL_ROUTE` em
`route-names.ts` (os caminhos do `shared` sem a `/`; testes conferem), as duas com `headerShown`;
`/reset-password` e sai depois do `200` por
`router.dismissTo("/")`, que troca a rota mesmo quando `/` não está na pilha. Títulos com
`Stack.Title`, desenhados pelo cabeçalho comum (abaixo); o título da aba do navegador é fixo. A tela inicial escolhe o conteúdo pelo papel e por
`process.env.EXPO_OS` (regra 1) e nunca esconde rota: autorização é da API (`403`). **O Início sempre mostra o e-mail inteiro da conta no subtítulo** (AC-03.2): com nome, o subtítulo
fica em duas linhas, "Olá, {nome}" no motorista ou o nome da empresa no embarcador e, abaixo, o
e-mail completo; sem nome, "Você entrou como {e-mail}". No celular, o `AppBar` quebra a linha em
vez de cortar (`subtitleWraps`); no site largo, o `PageTitle` do embarcador mostra as mesmas linhas.
Em Minha conta o subtítulo é o nome (sem "Olá"), ou o e-mail quando não há nome. Depois de uma troca
de senha por link, o e-mail inteiro no Início continua sendo a pista contra um link repassado por
outra pessoa, até o contrato do `peek` (mostrar a conta do link antes de usá-lo) ser cumprido
(0014, Desenho B; plano 0030).

**Casca (parte 02).** Toda pilha usa `stackHeader` (`src/navigation/stack-header.tsx`): o `AppBar`
grafite com o título e "Voltar" quando há para onde voltar; `/delete-account` e `/edit-name` voltam
sempre à Conta (`router.dismissTo`). A área logada é `(app)` → `(tabs)` (`src/navigation/app-tabs.tsx`, com as abas
sem visual do `expo-router/ui`): as quatro rotas de aba (`index`, `wallet`, `account`, `history`)
existem para os dois papéis em ordem fixa, e `tabsFor(role)` (`sections.ts`) escolhe as três visíveis,
na ordem do papel; a do outro papel tem gatilho escondido e `RoleGate` manda para `/`. As abas ficam
montadas ao trocar, e o `ContentPage` não chama `Stack.Title` dentro delas (`InTabsContext`): o título
vem da aba ativa. No web a partir de 640 px (`useWideWeb`), o embarcador ganha o `TopMenu` acima da
pilha, em toda tela logada, e o cabeçalho vira o `PageTitle` claro; as abas somem. A barra de abas e
o menu não são elementos acessíveis únicos (no iOS isso esconderia os filhos): o papel fica no
contêiner, e cada aba ou link é um elemento. Decisão da barra própria: [0054](../decisions/0054-own-tab-bar.md).

## Sessão no aparelho

**Sessão no aparelho** (`src/features/auth/session-storage.ts` e `.web.ts`): `{ token, user }` em
`rastreio.session`, validado na gravação e na leitura (`OPAQUE_TOKEN_PATTERN` do `shared`).
Nativo: `expo-secure-store` com `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (legível com a tela
bloqueada, nunca restaurado em outro aparelho), config plugin com `faceIDPermission: false` e
`configureAndroidBackup: true`; leitura que falha apaga o item e abre sem sessão. Web:
`localStorage` (risco de XSS aceito no 0003; nenhum script de terceiros nem HTML do servidor; CSP
nos pré-requisitos do deploy). Marcador de instalação `rastreio.installed` no
`expo-sqlite/kv-store` (nativo): ausente → apaga o Keychain antes de ler, porque o do iOS sobrevive
à desinstalação.

**Porta `TabSync`** (`tab-sync.ts`: `null` no nativo, um processo só;
`tab-sync.web.ts`): `subscribe(listener)` avisa "outra aba pode ter mudado a sessão; leia de novo"
no evento `storage` da chave `rastreio.session` (ou `key: null`, armazenamento inteiro apagado) e
no `pageshow` com `persisted` (volta do bfcache, que perdeu os eventos de enquanto estava
guardada). O listener não recebe valor: quem ouve sempre relê. O `window` é lido na assinatura
(importar sem página não quebra). Separada do `SessionStorage` (que só lê, grava e apaga), como o
marcador de instalação. Com ela, `createCoalescedRunner(run, canRun)`
(`coalesced-runner.ts`): rajadas viram no máximo uma releitura em andamento e uma na fila, nenhum
pedido se perde, `canRun` falso (ou que lança) adia até `resume()`.

**Ligadas ao store** (0013):
o `sessionStore` do app recebe o `tabSync` da plataforma (abaixo).

## Dono da sessão: `session-store`

**`session-store`** (`src/features/auth/session-store.ts`): dono do token e do cliente, fora do
React (as tarefas em segundo plano do 0026 usam o mesmo). `hydrate()` antes da primeira tela (a
splash fica até lá); com sessão guardada abre entrado na hora e relê `/auth/me` em segundo plano:
sem rede, `5xx` ou corpo inesperado continua entrado (offline); `401` sai (salvo a sessão mais
nova de outra aba, abaixo). `signIn` de outro `user.id` apaga os dados da conta anterior antes de
gravar; se gravar falhar, não entra.

**`signIn` sobre outra sessão revoga a anterior** (0014; regra 3, "sair é sair"): guarda o token
anterior antes de largá-lo e, depois do resultado (mesmo de falha: a conta anterior já saiu
deste navegador), manda `POST /auth/logout` com ele quando não é nulo e é diferente do novo.
Melhor esforço, como no `logout()`; o `401` dele é ignorado (o token já não é o atual).
`logout()` apaga o aparelho **antes** de mandar o `POST /auth/logout` (com o token capturado, em
segundo plano) e devolve `failed: ["session"]` se não conseguiu apagar a sessão; o estado fica
`signedOut` com `notice: "logout_incomplete"`, que o login mostra (a tela inicial já desmontou).
O estado pode ir de `signedIn` (A) direto a `signedIn` (B): o `AccountStack` zera componentes e
navegação da área logada (ver [Rotas e navegação](#rotas-e-navegação)), e todo cache em memória por conta é zerado quando o
`user.id` muda, não só no `signedOut`.

**Toda troca de token** passa por `replaceToken` (o único
lugar que atribui o token): avança a `generation` (respostas de `/auth/me` mais velhas são
descartadas) e aborta o escopo da conta, criando outro; `enter(token, user)` e `leave(notice)`
juntam a troca com o estado.

**Escopo da conta** (`accountScope()`: `AccountScope = RequestScope &
{ userId }`, ou `null` sem sessão; o `RequestScope = { token, signal }` é do `api/client.ts`, que
não importa de `features/`; regras 2.6, 4 e 5.1): toda ação de tela que continua depois de um `await` e manda
pedido autenticado captura o escopo no começo (`null` → não faz nada), manda cada pedido com
`auth: { token: scope.token }` e `signal: scope.signal`, e confere `scope.signal.aborted` antes de
cada etapa que não é pedido (navegar, gravar estado local). Depois de uma troca de conta a etapa
seguinte não sai; se já saiu, vai com o token de A, e um `401` dela não encerra B. O `userId` diz a
uma ação abortada se a conta ainda é a mesma (um token novo da mesma conta não remonta a tela).
Primeiros consumidores: 0017 (pedido de verificação), 0018 (exclusão) e 0024 (Pix). **Exceção:
ação irreversível** (a exclusão, 0018): o pedido vai com `scope.token` mas **sem** `signal`, para
uma troca de token não descartar um `204` que já chegou; o timeout de 15 s do cliente continua
valendo, e o store confere a conta depois (`endDeletedAccount`).

**Sincronização entre abas** (web, 0013; no nativo `tabSync` é
`null`): `signIn`, `logout`, `endSession`, `endDeletedAccount` (0018), `handleExpiredToken` e o
`hydrate` inteiro são
**transições** (`transitionsInFlight`); o `refreshUser` não é. O `hydrate()` assina o `tabSync`
uma vez (um `subscribe` que lança só deixa a aba sem sincronização), e cada aviso pede ao executor uma
releitura (`applyStoredSession`), que só roda sem transição em andamento. A releitura espera a
limpeza pendente, lê sem engolir erro (leitura que rejeita: nada muda, o próximo aviso tenta de
novo) e se descarta se a `generation` mudou ou uma transição começou no meio (pede outra para
depois). Depois: chave vazia com `signedIn` → `signedOut` **sem aviso e sem limpeza** (a outra aba
saiu, por "Sair" ou `401`; com `signedOut` o aviso atual fica); token diferente → adota com
`enter` **sem perguntar** e chama `refreshUser` em **toda** adoção (o valor relido pode ser
antigo, como na volta do bfcache; sem rede continua entrado); mesmo token e `user` diferente →
só o `user` (sem trocar o token: o escopo não aborta); mesmo `user` → nada (comparado pelo
`serializeSession`, sem lista de campos).

**`endedToken`**: o token que esta aba encerrou, por
"Sair" ou por `401` (só quando não nulo; nunca limpo), nunca é adotado de novo, nem se a limpeza
do aparelho falhar.

**`401` de um token velho** (0014): o `onSessionExpired` (só quando o token
enviado é o atual) chama a transição `handleExpiredToken(sentToken)`, que lê a chave
(`readSessionQuietly`). Se o token guardado não é nulo e é diferente do enviado e do
`endedToken`, outra aba gravou uma sessão mais nova (a troca de senha derruba todas as sessões da
conta e grava a nova): guarda **`deadToken`** (o token que a API recusou, ainda o atual até a
releitura), não limpa nem sai e pede a releitura, que adota a sessão guardada (a mesma conta com
o token novo, ou outra conta) sem nenhum `signedOut` no meio. Leitura que falha, chave vazia ou o
mesmo token → o fim da sessão com `session_expired`, como antes. O `deadToken` nunca é adotado de
novo, como o `endedToken`. `endSession` continua incondicional: quem o chama encerra. O
`refreshUser` relê a sessão antes de gravar: se a leitura falha não grava, e se o token guardado
mudou pede a releitura em vez de sobrescrever outra aba; se o `user` da resposta é igual ao do
estado e ao guardado (`sameUser`), sai sem `setState` nem escrita (0017: nenhum `useAuth`
re-renderiza a cada foco).

**`replaceUser(user)`** (parte 03, AC-03.3; ADR 0056) troca o usuário da mesma conta no estado e no
armazenamento mantendo o token e o escopo; roda como transição (`inTransition`), para uma releitura
de outra aba esperar a gravação. Guarda `generation` e token no início e avança um `userEpoch` que o
`refreshUser` confere: um `GET /auth/me` que saiu antes do `PATCH` não traz o nome antigo de volta.
Depois de cada `await` confere se a `generation` mudou, se o token atual é o mesmo e se o
armazenamento ainda guarda esse token (`await storage.read()`, repetida porque uma leitura lenta
pode devolver um retrato anterior à escrita de outra aba); se outro token está guardado, não grava
nem muda o estado e pede uma releitura pelo runner (que adota a sessão da outra aba). Ignora outra
conta, sessão ausente, logout/limpeza no meio e falha de leitura; a gravação avisa as outras abas
pelo `TabSync`. No celular, a limpeza de um logout, de um `401` ou da exclusão pode terminar antes da
gravação: se o token encerrado (`endedToken`) ficou guardado, `replaceUser` limpa de novo.

**`requestRefresh()`** (0017) passa o `refreshUser` por um
`createCoalescedRunner` próprio, sempre liberado: uma rajada (foco e primeiro plano juntos) vira no
máximo um `GET /auth/me` em andamento e um na fila, e nenhum pedido se perde; o `refreshUser`
direto continua para o `hydrate` e a adoção. Duas abas entrando
ao mesmo tempo: vence a última escrita. `dispose()` desfaz a assinatura e as releituras na fila; só
os testes chamam. O `AuthProvider`
(`auth-context.tsx`) expõe o estado por `useSyncExternalStore` (o `useAuth` também traz
`accountScope`, `requestRefresh` e `endDeletedAccount`, este só para a tela de exclusão) e **relê a conta a cada volta ao primeiro plano** (0017):
`AppState` `"change"` → `store.requestRefresh()` só em `"active"` (no web, o `react-native-web`
liga isso ao `visibilitychange`), para o app inteiro (o saque do 0030 herda). Fica no
`AuthProvider` e não no store: as tarefas de segundo plano usam o store sem árvore. O papel guardado escolhe a
tela, nunca uma permissão: autorização é sempre da API.

**Contrato do `401` de uma ação autenticada** (0015; o 0017 aplica): um `401` **não** quer dizer
que a aba saiu. O `handleExpiredToken` pode estar adotando a sessão mais nova de outra aba, e o
escopo só aborta depois de duas leituras do armazenamento, ou seja, depois que a tela já recebeu
o `401` (o cliente não repete). Por isso: (1) **todo `401`** de uma ação autenticada mostra "Não
foi possível concluir. Tente de novo." e nunca "Sua sessão terminou"; a tela não lê
`scope.signal` para escolher o texto, e o fim da sessão tem dono: o guarda, com o aviso
`session_expired` no login. (2) **Uma ação autenticada que envia dados digitados só existe dentro
de `(app)`**, onde o `AccountStack` remonta a tela quando o `user.id` muda; uma tela fora de
`(app)` (`/reset-password`, `/verify-email`, `/terms`) com ação autenticada guarda o `user.id` da
montagem e descarta o formulário quando ele muda (formulário com `key={user.id}`), para que o
toque seguinte nunca envie para a conta adotada o que foi digitado para a anterior (regra 13).
(3) O teste dessa tela usa o store real (`renderWithAuth` com `{ tabs: true }`), não um escopo
falso, para pegar a ordem dos `await`. O texto do (1) é o `messageForSignedInAction(error,
overrides?)` (`api/error-messages.ts`; a exclusão, 0018, usa o `sessionExpiry` padrão e troca só o
`invalid_credentials` por "Senha incorreta."): o `messageForError` com o `unauthorized` sempre trocado
por `SIGNED_IN_ACTION_FAILED`, aplicado por último, e o tipo dos `overrides` não deixa uma tela
trocá-lo. Toda ação autenticada de tela usa essa função.

**Escopo abortado da mesma conta**
(outra aba entrou de novo, ou a adoção depois de um `401`): o pedido volta `network`, e a tela
confere `accountScope()?.userId === scope.userId` para mostrar o mesmo texto neutro (outra conta:
sai calada, o `AccountStack` remonta).

## Limpeza dos dados locais

**Limpeza local** (`src/features/auth/local-data.ts`): `clearLocalUserData({ scope })` roda todos
os `stop` e depois todos os `clear` da lista estática `LOCAL_DATA_CLEANERS`, nunca lança e devolve
os nomes que falharam (o aviso no console leva só o nome). Escopo `credential` (só a sessão): fim
da sessão por `401`; os dados da conta ficam com o dono (`rastreio.account-owner`, só o `user.id`)
e são retomados quando a mesma conta entra de novo (regra 10). Escopo `account` (tudo): sair,
excluir a conta, entrar com outro `user.id`.

**Regra:** todo plano que guarda dado da conta no
aparelho acrescenta um cleaner com escopo (e `stop` se coleta em segundo plano) e a linha no teste
de guarda `local-data-coverage.test.ts`, que falha para qualquer arquivo de `src/` que use
`expo-secure-store`, `expo-sqlite`, `expo-file-system`, `expo-task-manager` ou
`@react-native-async-storage/async-storage` (por `import`, `require()` ou `import()`),
`localStorage`, `sessionStorage`, `indexedDB` ou `document.cookie` sem estar ligado a um cleaner
ou à lista de exceções. O offset do relógio (`api/server-clock.ts` e `.web.ts`) é fato do aparelho, não
dado da conta: fica nas exceções, sem cleaner. A regex tem um teste com exemplos positivos e negativos. A adoção da
sessão de outra aba (0013) não roda **nenhum** cleaner: o mesmo teste exige que todo cleaner de
`LOCAL_DATA_CLEANERS`, de qualquer escopo, esteja em `ADOPTION_REVIEWED_CLEANERS` com o motivo
(um cleaner novo obriga a rever a adoção).

## Formulários

**Formulários** (`src/components/`): `FormScreen` (`ScrollView` com inset automático do teclado e
largura máxima `FORM_MAX_WIDTH`); no web, `form-screen.web.tsx` envolve o conteúdo num `<form>` do
DOM e envia com `requestSubmit()`, para Chrome, Safari e Firefox oferecerem salvar a senha. O
contexto de envio (`useFormSubmit`) fica só em `form-submit-context.ts`, que as duas versões
importam. `PasswordField` (`password-field.tsx`): `secureToggle` e "go" envia o formulário.
`TextField` com rótulo visível e anunciado, `description` (ajuda embaixo, trocada pelo erro), erro
embaixo (o `accessibilityHint` é o erro ou a ajuda) e
`secureToggle` ("Mostrar senha"), que fixa `autoCorrect={false}`, `autoCapitalize="none"` e
`spellCheck={false}`. `SubmitButton` (`busy`/`disabled` no `accessibilityState`, altura mínima
48; `destructive` troca o fundo `colors.tint` por `colors.danger`, 0018) e `FormAlert` (`accessibilityRole="alert"`; no iOS também
`AccessibilityInfo.announceForAccessibility`, porque o VoiceOver não tem live region; `tone`
`error`, o padrão, em `colors.danger`, ou `info`, em `colors.label`, para avisos como o do
"Esqueci a senha", com o mesmo papel e anúncio). Com a
senha visível, o Android usa `keyboardType="visible-password"`. Sem `requestSubmit` (Safari < 16),
o formulário web chama o envio direto. `CheckboxField` é um `Pressable` com
`accessibilityRole="checkbox"` (no web, `role="checkbox"` com `aria-checked`, Tab e Enter), sem
`@expo/ui`; o erro sai com `role="alert"`. Estado (marcado, selecionado, ocupado)
vai sempre por `aria-checked`, `aria-selected` e `aria-busy`: o `react-native-web` ignora o
`accessibilityState`, e o React Native entende os dois. O `react-native-web` só aceita espaço em
`role="button"`: a caixa e os cartões de papel recebem `onKeyDown` só no web
(`components/space-key.ts`, espaço com `preventDefault`). Dicas de preenchimento: e-mail sempre
`autoComplete="username"`/`textContentType="username"`; senha do login `current-password`, do
cadastro e da nova senha `new-password`/`newPassword` com `passwordRules` (8 a 128), com o texto
do erro em `features/auth/password-messages.ts` (`newPasswordMessage`, dos dois formulários); o
aviso "salvar senha" ligado ao domínio no iOS/Android é do 0032.

## Envio de formulários

**Envio** (`src/hooks/use-submit.ts`): `useSubmit()` faz um envio por vez (ref, não só estado) e
nunca repete sozinho; `429` desliga o botão pelo `Retry-After` (60 s sem o header) e limpa a
mensagem ao religar; `503` desliga por `max(Retry-After, 1)` s e a mensagem fica. Antes, a tela
valida com o schema do `shared` (`fieldErrorsFrom` com o mapa de textos do formulário, em
`src/api/field-errors.ts`; não gasta tentativa). O texto do erro vem de `messageForError`
(`src/api/error-messages.ts`, `switch` exaustivo nos códigos; `{wait}` = `formatRetryAfter`, com o
`Retry-After` limitado a 24 h). Formulários que respondem `AuthResponse` (login, cadastro, nova
senha do 0015) usam `useAuthSubmit()` (`src/features/auth/use-auth-submit.ts`): `submitAndSignIn`
grava a sessão dentro do envio (o botão fica ocupado até gravar) e devolve `skipped`, `signedIn`,
`storeFailed` (texto `STORE_FAILED`, limpo no próximo envio) ou `failed`. `withoutField` limpa só o
erro do campo editado.

**Espera depois de um sucesso** (`src/hooks/use-resend-cooldown.ts`, 0016):
`useResendCooldown()` desliga por `RESEND_COOLDOWN_SECONDS` (60 s) depois de um `202`, separado
do `useSubmit` (que só desliga por erro); `isCoolingDown()` é uma ref para o envio, e a tela
decide a qual e-mail a espera vale (só desliga quando o campo é o mesmo e-mail normalizado). A
espera vive na montagem da tela; o limite de verdade é o da API. O 0017 reusa o hook.
`resendAgainText(coolingDown)`, ao lado, é o fim dos avisos de envio ("Você pode pedir de novo em
1 minuto." ou, quando a espera acaba, "Não chegou? Você pode pedir de novo.", que faz o segundo
envio ser anunciado de novo).

## Tokens visuais

**Tokens** (`src/theme/`): a paleta do [DESIGN.md](../../DESIGN.md) em `palette.ts`, os nomes usados pelas
telas (`colors`, `spacing`, `radius`, `type`, `elevation`) em `index.ts` e a Archivo Narrow dos números em
`fonts.ts`. Só tema claro. Cor escrita fora de `src/theme/` reprova em `no-raw-colors.test.ts`. Os componentes
ficam em `src/components/ui/`, com a galeria em `/design-system` e a das telas do motorista em `/driver-gallery` (dados fictícios, `?only=<id>` para uma tela só), só em dev. O `Chip` (`components/ui/chip.tsx`)
marca estado (`pending`, `ok`, `live`) com texto visível e lido pelo leitor de tela, sem papel de botão.

## Captura do token dos links

**Captura do token dos links** (0014; contrato "Link com o token no fragmento", itens 1 a 3): o
`main` do `apps/mobile/package.json` é `./src/entry.ts`, que importa
`./links/link-token-capture` **antes** de `expo-router/entry` (imports de efeito rodam na ordem;
o `organizeImports` do Biome não os reordena). `src/links/` fica fora de `features/` porque é
código de boot: os **arquivos de boot** (`link-token.ts`, `link-token-capture.ts` e `.web.ts`)
só importam `@rastreio/shared` e `./link-token`, nada de `features/`, React ou armazenamento
(`src/entry.test.ts` confere a ordem, o `main` e essa regra). O resto da pasta (telas do 0015 e
do 0017) pode usar React, mas nenhum arquivo de boot o importa. O `entry.test.ts` acha os
arquivos de boot pela listagem de `src/links/` (qualquer extensão `.[cm]?[jt]sx?`, menos os
testes) menos `LINK_SCREEN_FILES`: um arquivo novo na pasta é de boot até entrar nessa lista. `createLinkTokenStore()` devolve
`{ capture(env), get(path), forget(path), subscribe }`, com o token **só em memória** (recarregar
perde o token; o link continua valendo); `linkTokens` é a instância do app, e as telas chamam
`forget` só depois do resultado final. `capture` só age num caminho de `LINK_TOKEN_PATHS` (sem
`/` final) com fragmento: lê o `hash` uma vez com `readLinkFragment`, chama
`history.replaceState(null, "", pathname)` (qualquer fragmento sai da barra e da entrada da aba,
com token ou não, mas não do histórico global; o roteador dá um `id` à entrada sem `id`) e guarda o token (malformado também; `null` não guarda), avisando
só quando o valor muda. `startLinkTokenCapture(window, store)` captura na hora e em todo
**`popstate`**, com `hashchange` de reserva, e devolve o `unsubscribe`. O `popstate` é o que
importa: numa navegação só de fragmento (link colado numa aba já em `/reset-password`) o navegador
o dispara antes do `hashchange`, e o roteador também o ouve e devolveria o `#token` à barra; como
o ouvinte da captura é registrado antes, ele roda primeiro e o roteador lê a URL já sem o hash.
Nenhum log. A captura compara o `pathname` exato (sem a `/` final): `/Reset-Password`, um
caminho com `%` ou o app servido sob um subcaminho não são capturados, e o token fica na barra.
É seguro hoje porque a API só gera os caminhos exatos sobre `APP_URL`, que é uma origem; se o
site um dia tiver `baseUrl`, a captura precisa dele. O `replaceState(null, "", pathname)`
descarta também a query (ex.: `?utm=…` de um provedor de e-mail), de propósito. Plataforma por
arquivo: `link-token-capture.web.ts` chama a captura;
`link-token-capture.ts` (nativo) é vazio até o 0032 (o link `https://` abre no navegador do
celular).

**Documento web:** `web.output: "single"` explícito no `app.config.ts` (só ele usa o
`public/index.html`), e o `public/index.html` (do `expo customize`) tem `<meta name="referrer"
content="no-referrer" />` no `<head>`; `src/web-document.test.ts` confere os dois. O header
`Referrer-Policy` e a CSP do servidor estático continuam no deploy.

## Telas de link

**Telas de link** (0015, genérico no 0017; arquivos de tela em `src/links/`, que nenhum arquivo de
boot importa; o `entry.test.ts` os lista em `LINK_SCREEN_FILES` e falha se `src/links/` ganhar
uma subpasta):
`useLinkToken(path, store?)` lê o token do caminho por `useSyncExternalStore` e o classifica com
o `opaqueTokenSchema` (`none`, `malformed` com o texto cru, que só serve para notar outro valor e
nunca é desenhado, logado nem enviado, ou `ready`). `replaced` fica `true` quando chega outro
valor não nulo nesta montagem e assim fica até desmontar; o primeiro token depois de nenhum e o
mesmo token reaberto depois de um `forget` não contam (calculado no render, idempotente no
`StrictMode`). `forgetIfCurrent(store, path, token)` esquece só se o caminho ainda guarda aquele
token: a resposta de um token antigo nunca derruba um link novo.

**Um nome por estado do link**
(`link-view.ts`): `noLink`, `incomplete`, `invalid` e `ready` valem para a visão, o problema e as
telas; o `LinkToken` cru (`none`/`malformed`/`ready`) só o `linkView` lê. `linkView({ link,
replaced, outcome, isFinal })` é puro e genérico nos resultados finais `F` de cada tela: 1. um
resultado final vence qualquer link (devolvido como está); 2. um `LinkOutcome` (`invalid`,
`incomplete` ou `tooManyAttempts`, cada um com o token que o produziu) vale enquanto o token foi
esquecido ou ainda é o mesmo (outro token ou um link cortado o deixa velho); 3. sem link →
`noLink`; 4. cortado → `incomplete`; 5. `ready` com `replaced`. `linkOutcomeFor(error, token)`
mapeia a falha da confirmação: `invalid_token` → `invalid`; `too_many_attempts` → `tooManyAttempts`
com o `LINK_TOO_MANY_ATTEMPTS` e a espera; `invalid_body` com `token` → `incomplete`; o resto
(`503`, rede, inesperado, `invalid_body` sem `token`) → `null`, e a tela decide (o token fica).
`forgetsToken`: `invalid` e `tooManyAttempts` esquecem o token, `incomplete` não.
`useLinkOutcome(path, isFinal)` guarda o resultado acima do `key` do formulário e devolve
`report(next, token)`: um final nunca é trocado; um resultado de link de um token que já não é o
do caminho não troca um resultado guardado (o `429` de um link novo fica sobre o `invalid` de um
antigo); o resultado é gravado e o token esquecido (`forgetIfCurrent`) no mesmo tique, e o React
desenha os dois juntos, então a tela nunca mostra "sem link" no meio. `LinkProblem` (`problem`
do tipo `LinkProblemView`, cujo `message` do `invalid`, o texto do `429` com a espera, troca o
texto; `path`, que escolhe o texto nativo do "sem link"; `platform` como prop; `next`) desenha o
texto e o `ExitToStart`, sem pedido e sem tocar no store. `next: LinkNext` é uma escolha só:
`{ kind: "request", href }` desenha "Pedir um novo link" (`<Link replace withAnchor>`: a tela do
link sai da pilha e o `anchor` do grupo de destino fica embaixo, provado com uma rota de grupo de
teste), `{ kind: "hint", text }` desenha o texto depois do problema, e `null` nada. A Nova senha
passa `request` para `/forgot-password` só sem sessão (o guarda do `(auth)` mandaria quem está
entrado para `/`), senão `null`. Os textos ficam em `link-messages.ts`, dono dos literais:
`LINK_TEXTS` por caminho do `LINK_TOKEN_PATHS` (`noLinkNative` e `replaced`; um caminho novo no
`shared` quebra o `tsc` até ganhar os textos) e `noLinkMessage(platform, path)` (o do web, igual
em todos os caminhos, pede para abrir o link de novo, porque recarregar perde o token; os outros
pedem o navegador do celular).

**Direção `links → api`:** o texto do `invalid_token` é do
`api/error-messages.ts` (`INVALID_TOKEN_MESSAGE`, usado pelo `messageForError`), e o
`link-messages.ts` o reexporta como `LINK_INVALID_MESSAGE`; o `api/` não importa de `links/`.
Páginas sem formulário (estados de link, inicial, termos) usam o `ContentPage({ title, children })`
(`src/components/content-page.tsx`: `Stack.Title` e `ScrollView` com `FORM_MAX_WIDTH`, como o
`FormScreen`).

**Nova senha** (`features/auth/reset-password-screen.tsx`): `ResetFinal`
(`signedIn` ou `storeFailed`) com `isResetFinal`, e `resetPasswordView` = `linkView` mais o
`signedInAs` no `ready`; o formulário monta com `key={token}`, então um link novo esvazia senha,
erros e envio e mostra o aviso do link trocado (`LINK_TEXTS[RESET_PASSWORD_PATH].replaced`), e os
três problemas de link são um caso só (`LinkProblem`).

**Senha trocada encerra o fluxo:**
`signedIn` ou `storeFailed` valem com qualquer link (a senha já mudou na API), e um `200` de um
link antigo depois de um link novo leva a `/` com o e-mail inteiro e deixa o link novo guardado
sem gastá-lo.

**`429` do `confirm` = link inválido:** a API só conta tokens inválidos, então a
tela esquece o token e mostra o `LinkProblem` com a espera, sem formulário e sem reenvio. `503` e
falta de rede mantêm o token e a senha; um `invalid_body` com `password` fica na tela (texto do
campo). Com ou sem sessão, o formulário mostra "Ao salvar, você sai dos outros aparelhos.";
entrado, mostra também o aviso de troca de conta ("Você está conectado como {e-mail mascarado}.
Ao salvar a nova senha, você entra na conta deste link."), com a conta atual mascarada (`maskEmail`:
`a…@example.com`); o app não sabe de qual conta é o link.

**Confirmar e-mail** (0017; parte 03;
`features/account/verify-email-screen.tsx`, rota `/verify-email`): `Verified = { kind: "verified" }`
como final, `useLinkOutcome` e `linkView` sem visão própria. O formulário (`key={token}`) mostra o
aviso do link trocado, o aviso "Foi você?" com "Só confirme se foi você quem criou uma conta no
Rastreio Fácil com este e-mail. Se não foi, feche esta página." e "Confirmar libera o saque da
carteira.", e o botão `VERIFY_EMAIL_ACTION_LABEL` ("Confirmar e-mail", do `shared`, o mesmo nome do
aviso de envio). Nunca mostra o e-mail da sessão aberta (nem mascarado): o link pode ser de outra
conta. `confirmEmailVerification` é `auth: false`: **nunca** sai com `Authorization`, nem entrado.
`204` → `verified` (`Notice` de sucesso "E-mail confirmado" · "O e-mail deste link foi confirmado.
Você já pode voltar.", neutro quanto à conta, e `<Link href="/" dismissTo>` "Ir para o início") e
`requestRefresh()` (sem sessão, nada). `invalid_token`/`429` esquecem o token; `invalid_body` com
`token` o guarda; `503` e rede mantêm o botão. `next`: motorista entrado e não confirmado →
`request` para `/account`; sem sessão → `hint` "Para pedir outro link, entre no app e abra Minha
conta."; senão `null`.

## Cadastro

**Cadastro** (`src/features/auth/signup-screen.tsx`): tipo de conta em cartões de rádio
(`role-choice.tsx`, nenhum marcado, ordem fixa), e-mail, senha e aceite dos termos com a versão
(`features/legal/terms-version.ts`) e o link "Ler os termos". O texto de ajuda do nome segue o papel: motorista "O
embarcador da carga vê só seu primeiro nome."; embarcador "Aparece no topo do site." (parte 24; o motorista não vê
nada do embarcador, regra 5.3). Valida com o `signupRequestSchema`;
o primeiro erro na ordem da tela recebe o foco (e-mail/senha) ou é anunciado (papel/termos; no web,
foco no primeiro cartão ou na caixa). `409 email_taken` mostra "Ir para o login"
(`<Link dismissTo>`) e "Esqueci a senha" (0016); editar o e-mail tira o alerta e os dois links.

## Esqueci a senha

**Esqueci a senha** (0016; `features/auth/forgot-password-screen.tsx`, rota `/forgot-password` no
`(auth)`): aberta pelo link "Esqueci a senha" do login (abaixo da senha) e do `email_taken` do
cadastro, sem `params` (o e-mail digitado lá não vai junto). Pede o link com
`requestPasswordReset` (`POST /auth/password-reset/request`, sempre `202`); o aviso é o mesmo
com ou sem conta. Um `FormAlert` só: o erro do envio vence o aviso do último `202` (`tone`
`info`). Depois do `202`, "Enviar de novo" fica desligado 60 s enquanto o campo for o mesmo
e-mail normalizado (`emailSchema`); outro e-mail religa na hora, e editar não religa um
`429`/`503`.

## Minha conta

**Minha conta** (0017; parte 03; `features/account/account-screen.tsx`, rota `/account` no `(app)`):
linhas Nome (abre `/edit-name`, `accessibilityRole="link"` e rótulo "Nome, {nome}. Alterar nome" ou
"Nome. Adicionar nome"), E-mail inteiro, Tipo de conta (`ROLE_LABEL`), a confirmação do e-mail do
motorista com `Chip` "Confirmado" ou "Pendente", o link "Termos de uso e privacidade" (regra 13) e,
por último, o link "Excluir conta" em `colors.danger` (0018, os dois papéis).
`emailVerificationOf(user)` (`features/account/email-verification.ts`, puro): embarcador →
`notApplicable` (nada), motorista → `verified` (`Chip` "Confirmado") ou `pending` (`Chip`
"Pendente" + `EmailVerificationSection`, montada só nesse caso: some com o estado do envio quando a
conta é confirmada). A seção pede o link com `requestEmailVerification(api, scope)` (escopo da
conta, `sessionExpiry` padrão), mostra um `FormAlert` (interrupção, senão o erro pelo
`messageForSignedInAction`, senão o aviso do `202` com `resendAgainText`) e desliga o botão por
60 s com o `useResendCooldown` (sem `sentTo`: o e-mail é o da conta). Depois do `202`,
`requestRefresh()`: uma conta já confirmada recebe `202` sem e-mail, e a releitura corrige a tela.

**Alterar nome** (parte 03, AC-03.3; ADR 0056; `features/account/edit-name-screen.tsx`, rota
`/edit-name` por cima das abas, voltar leva a Conta): o mesmo `nameSchema` do cadastro, com rótulo
e ajuda por papel ("Seu primeiro nome" no motorista, "Nome da empresa" no embarcador; ajuda da parte 24:
"O embarcador da carga vê só seu primeiro nome." e "Aparece no topo do site."), `PATCH
/auth/me` no escopo da conta e, no `200`, `replaceUser` e `router.dismissTo("/account")`. Se o
escopo abortou depois do envio: mesma conta (token novo de outra aba) mostra o texto neutro
`SIGNED_IN_ACTION_FAILED`; outra conta sai calada (`AccountStack` remonta). O nome fica só no estado
da tela e no corpo do pedido; nunca na rota, navegação ou log.

**Releitura no foco** (`useFocusEffect` → `requestRefresh()`); a volta ao primeiro plano é do
`AuthProvider`. Nenhum dado novo no aparelho (nenhum cleaner novo).

## Excluir conta

**Excluir conta** (0018; parte 03, AC-03.9; `features/account/delete-account-screen.tsx`, rota
`/delete-account` no `(app)`): os textos do contrato da tela ([Exclusão de conta](auth.md#exclusão-de-conta),
com o nome apagado) antes do campo "Para confirmar, digite a sua senha" (`current-password`) e do
`SubmitButton` `destructive` "Excluir conta"/"Excluindo…"; sem diálogo a mais. Validação local com o
`accountDeletionRequestSchema` e as mensagens da senha do login (vazio → "Digite a senha.", nada
enviado). O envio captura o `accountScope()`, manda `deleteAccount(api, scope.token, body)` e,
**dentro** da ação do `useSubmit`, chama `endDeletedAccount` no `204` ou `requestRefresh()` em
rede/inesperado. O texto geral é `deletionErrorMessage(error, role)` (puro); `invalid_body` vai para o
campo. Em `409 balance_not_acknowledged` (motorista: saldo; embarcador: crédito), um `Notice` mostra o
valor com `formatCents` e o que se perde; o motorista vê o botão "Ir para a carteira" (`/wallet`), e a
caixa "Aceito perder {valor} de saldo|crédito" mantém o botão desligado até ser marcada; o envio
seguinte leva `acknowledgeBalanceLoss: true`. Em `409 active_load`, um `Notice` de erro com título
"Carga em andamento" (`ACTIVE_LOAD_TITLE`) mostra `activeLoadMessage(role, loadStatus)` (sem prazos
automáticos) e o botão "Ver cargas" leva a `/`. Quem navega é o guarda. A senha só existe no estado da
tela e no corpo do `POST`.

## Telas do embarcador

**Telas do embarcador** (0024, só no site): lista na tela inicial, `/loads/new` e `/loads/[id]`
(`features/load/`). O `requestId` se repete só quando o resultado é desconhecido; a tela da carga relê
a cada 5 s enquanto aguarda o pagamento; "Simular pagamento" só com `__DEV__`.

**Parte 04.** A lista (`load-list.tsx`) tem busca e filtros (`load-filters.ts`), uma linha por carga
(`load-row.ts`) com o título de `load-name.ts` (nome ou "cidade → cidade"); no site largo, Início e Histórico são a
lista (360 px) ao lado da carga escolhida (`load-split-view.tsx`). A nova carga tem nome, "Marcar no mapa"
(`place-picker.web.tsx`, só web) e o Pix com QR (`pix-payment.tsx`, dependência `qrcode`) e contagem. O detalhe
(`LoadDetail`) mostra o totem de cada estado (`load-totem.ts`, puro), a barra de etapas, o código em chips com
WhatsApp e copiar, a linha do tempo, o mapa (`load-map.tsx`: rastreio ao vivo ou rota) e as ações em `Dialog`
(`load-actions.tsx`); depois de uma ação aceita, nenhuma ação aparece até a carga voltar mudada. Créditos
(`/credits`, `features/credits/`) ficam no menu largo e na Conta do celular. No site largo o `PageTitle` acompanha a
largura da tela (`layout`: formulário 420 px, página 720 px ou largura toda).

**Parte 24 (AC-24.3, AC-24.4, AC-24.5, AC-24.6, AC-24.8).** O totem (`load-totem.ts`) mostra "Motorista: {nome}"
em `linked` e `tracking` (prop opcional `driver` do `Totem`, linha sob o título e no rótulo acessível; `driverFirstName`
da API, ADR 0029; todos os subestados de rastreio, inclusive o prazo encerrado), "Pix devolvido" em `paid` com
`pix.returned` (nota "O pagamento desta carga foi devolvido pelo banco. Fale com o suporte.", sem crédito) e, passado
`trackingEndsAt`, "Prazo do rastreio encerrado" com a nota até `resultBy` (via `trackingExpired`, em `load-status.ts`).
`load-actions.tsx` esconde "Cancelar carga" com `pix.returned` e "Encerrar carga" depois de `trackingEndsAt`. O totem
de `linked` não cita mais distância até a coleta nem o rastreio automático: rodapé "O motorista inicia o rastreio no
app ao sair para a coleta.". O `PixPayment` mostra "Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação." quando a
contagem zera e a API ainda não disse `expired`; só com `status: "expired"` mostra "Pix vencido. Nada foi cobrado. Crie
outra carga.".

## Mapa do embarcador

**Mapa do embarcador** (só web): `leaflet` com blocos de `tile.openstreetmap.org`. O navegador
pede os blocos a um terceiro, que vê o IP, a origem do app e a região olhada; a política de uso
desses blocos não garante serviço em produção. Provedor e aviso de privacidade `[A CONFIRMAR]`.

## Mapa do motorista

**Mapa do motorista** (só nativo): MapLibre nativo (`@maplibre/maplibre-react-native` 11.5.2) com
blocos gratuitos do `tiles.openfreemap.org`, sem chave ([0057](../decisions/0057-maplibre-native-openfreemap.md)).
O provedor vê o IP e a região olhada. Sem rede ou nos testes e na web, a rota desenhada em
`RouteStrip` substitui o mapa. Exige build de desenvolvimento: não roda no Expo Go.

## Celular com relógio errado

**Relógio do celular** (parte 21; `src/api/server-clock.ts`, `.web.ts` e `server-clock-core.ts`): cada
resposta com `x-server-time` mede `offset = servidor − (envio + chegada) / 2`; respostas com mais de
10 s de ida e volta são ignoradas. O último valor fica em memória e no armazenamento do aparelho
(`SecureStore` no nativo, `localStorage` na web) com a data da medida e vale por 7 dias, para o app
abrir sem internet; no nativo a remoção sobrescreve a chave com string vazia em vez de usar
`deleteItemAsync`. É fato do aparelho, não dado da conta: não tem cleaner e está nas exceções do
`local-data-coverage.test.ts`. O cliente (`src/api/client.ts`) mede em toda resposta com o cabeçalho.
O núcleo guarda um par de referência `(relógio de parede, monotônico)` a cada medida e ao carregar o
registro; se o salto `(parede decorrida) − (monotônica decorrida)` tiver magnitude de pelo menos 60 s
e cancelar o offset (`|jump − offset| <= max(30 s, 10% × |offset|)`), o relógio foi corrigido à mão e
o offset é descartado da memória e do armazenamento, notificando os ouvintes; um salto só de
suspensão do aparelho que não casa com o offset mantém a medida.
A correção só vale com `|offset| >= 60 s` (`CLOCK_CORRECTION_MIN_MS`, no offset bruto), e o valor
aplicado é arredondado ao múltiplo de 10 s mais próximo para que a mesma posição repetida gere o mesmo
`recordedAt`; `clockOffsetMs()` continua devolvendo o offset bruto. O canhoto grava
`takenAt = correctedNow()` na fila (nova tentativa manda a mesma hora) e cada entrega de posições é
classificada uma única vez, pelo ponto mais novo do lote: se ele estiver mais perto do relógio do
celular do que da hora corrigida (`|agora − t| <= |agora + offset − t|`), todos os pontos do lote
recebem o offset; senão nenhum recebe, preservando a hora do GPS. A hora corrigida fica na fila. Com
`|offset| >= 120 s` (`CLOCK_WARNING_MIN_MS`) o painel do rastreio (`TrackingClockNotice` em
`tracking-panel.tsx`, desenhado por `trip-screen.tsx`) mostra o `Notice` "O relógio do celular está
errado. Ative data e hora automáticas nas configurações do celular." e some quando cai abaixo disso
ou quando o offset é descartado; na web o aviso não aparece. O site lê o cabeçalho (exposto no CORS),
mas não usa. O servidor não muda: a folga de 5 min e as recusas continuam iguais.

## Tela de erro

**Tela de erro** (parte 23, AC-23.8): `src/app/_layout.tsx` exporta o `ErrorBoundary` de
`src/components/error-boundary.tsx` (componente de função com `{ error, retry }` do Expo Router,
`ErrorBoundaryProps`). Um erro de renderização mostra "Algo deu errado. Tente de novo." sem nunca
desenhar `error.message` nem outro dado do erro; o botão "Tentar de novo" chama `retry` e redesenha
a rota.

## Rastreio no celular

**Rastreio no app** (0027, `features/tracking`): nada de localização antes do consentimento e do
"Iniciar rastreio agora" no próprio aparelho. Fila em SQLite (`tracking.db`), lotes de 500, um
envio por minuto em segundo plano; `404 not_found` para e apaga. Sem sessão (`401`) a coleta para e
a fila fica para a mesma conta; sair, excluir ou trocar de conta para e apaga. Conta excluída em
outro aparelho: a fila nunca é enviada e sai na próxima entrada de outra conta `[A CONFIRMAR]`.
Cadência (60 s, 50 m) e aviso de silêncio (10 min) `[A CONFIRMAR]`. O consentimento (`tracking-texts.ts`)
diz que quem vê é o embarcador da carga só enquanto ela está em rastreio e a equipe de suporte quando precisa resolver
um problema; `CURRENT_TRACKING_CONSENT_VERSION` continua `draft`. Os termos (`terms-content.ts`) dizem que a equipe de
suporte pode ver os dados de uma carga, inclusive os pontos de rastreio, para resolver um problema (acesso
`[A CONFIRMAR]`) e que os mapas vêm do OpenStreetMap (site) e do OpenFreeMap (app do motorista).

**Fim do prazo no app** (parte 24, AC-24.2): `trackingWindowEnded` compara o relógio corrigido (parte 21) com
`DriverLoad.trackingEndsAt`. Vencido o prazo, `syncTracking` e a tarefa em segundo plano (`handleLocations`, que lê o
retrato da carga no aparelho) param a coleta só quando a fila está vazia (`hasPendingUpload`: sem canhoto e sem
pontos); enquanto houver algo na fila, descartam novas posições e repetem `uploadPending`, que envia pontos e canhoto
e apaga a fila ao terminar. `syncTracking` devolve `"expired"` sem apagar nada. Um `linked` atrasado do mesmo
carregamento não apaga o rastreio recém-iniciado por `startTracking`. `TripScreen` lê o mesmo prazo com um único timer
que se ajusta quando o relógio do servidor muda (voltando ao normal se o relógio corrigido ficar antes do prazo) e é
limpo ao sair, esconde só o botão "Fotografar canhoto" (um canhoto já salvo continua mostrando "Canhoto salvo no
celular" e "Enviar agora"), esconde o estado "Rastreio desligado" e mostra o `Notice` "O prazo de 96 h do rastreio
acabou. Se você tirou a foto do canhoto antes, ela ainda é enviada. Sem a foto, a carga termina como entrega não
comprovada até {data e hora}." (data calculada de `trackingEndsAt + RULES.UNPROVEN_SYNC_HOURS`, formato `shortDate` +
`clockTime`, "dd/mm às HH:MM"), mantendo "Interromper a viagem". As telas de carga vinculada (`active-load.tsx`) e de
viagem (`trip-screen.tsx`) mostram o nome da
carga quando existe. O Início do motorista reconsulta `GET /driver/load` a cada 60 s enquanto a carga está `linked` ou
`tracking`, pelo mesmo `useApiQuery` do rastreio e do retrato offline (um único timer; o intervalo de 30 s só existe
quando `data === null`), então correções de endereço e a liberação aparecem sem reabrir o app (AC-24.7). Na web, o
prazo do rastreio em `load-status.ts` e `load-totem.ts` também usa o relógio corrigido (`correctedNow()`) por padrão.

**Viagem sem internet** (parte 23, AC-23.1): o `tracking-store` (SQLite nativo; no web é no-op)
guarda `load_snapshot`, o último `DriverLoad` respondido pela API, preso ao `userId` e apagado pelo
mesmo cleaner (`tracking-queue`) junto com a fila. O Início do motorista regrava o retrato só quando
os dados da API mudam (não a cada erro de releitura) e o apaga quando a resposta não tem carga ou
vem `404`. Quando a leitura de `GET /driver/load` falha sem dado e o erro não é `401` nem `404`
(rede, `5xx`, portal cativo ou resposta inesperada), a tela lê o retrato e mostra a viagem pelo
mesmo `ActiveLoad`/`TripScreen` (com a carga vinculada também), com o `Notice` "Sem internet. O que
você fizer fica salvo e é enviado quando houver sinal." no painel, roda o `syncTracking` a partir
dele, permite o canhoto e tenta a API de novo a cada 30 s; quando a rede volta, a resposta da API
substitui o retrato sozinha. Sem retrato, o estado antigo "Sua carga continua" continua valendo. O
`syncTracking` com o retrato nunca apaga a fila por divergência (o retrato pode estar velho), e
quando a viagem termina (canhoto enviado, interrupção ou `ended`) o retrato em memória também é
limpo.

**GPS do canhoto e permissão** (parte 23, AC-23.2 e AC-23.3): `currentPosition()` espera no máximo
20 s por `getCurrentPositionAsync` e, sem resposta ou em erro, usa `getLastKnownPositionAsync` com
`maxAge: 600_000` (10 min); sem nenhuma, lança e a câmera cai no estado de erro de GPS que já
existe. A resposta traz o `timestamp` e `isLastKnown` da posição; a viagem mostra o horário da
própria posição (não o relógio atual) e não esconde o botão do canhoto por distância quando ela é
a última conhecida. O `ReceiptFlow` passa um `AbortSignal` e "Cancelar" e o voltar do aparelho
cancelam a espera mesmo com `busy`; a foto temporária da câmera é apagada mesmo nessa corrida, e
"Cancelar" fica desabilitado depois que a foto foi guardada. O botão do canhoto aparece com o
rastreio `on` ou `blocked` (não em `off`), e a posição da foto pede só a permissão de localização
"durante o uso" (`requestForegroundLocationPermission`; na web devolve `false`), nunca "o tempo
todo". Se `setReceipt` não guardar a foto (não há rastreio ativo no celular), o canhoto diz que não
deu para guardar a foto e manda abrir a viagem com internet, em vez de dizer que a API recusou.

**Canhoto recusado** (parte 23, AC-23.5): quando `upload-queue` apaga um canhoto recusado pela API,
guarda só o código (`receipt_refusal`, em `tracking-store`, apagado junto com a conta) e a viagem
mostra o texto que já existe para o código (`messageForApiCode`) no estado inicial do canhoto, com
o botão para tirar outra foto; gravar uma foto nova (`setReceipt`) limpa o motivo. A viagem relê o
motivo a cada leitura de 60 s.

**Sair da conta com fila** (parte 23, AC-23.4): `LogoutButton` lê o rastreio ativo, a contagem de
pontos e o canhoto antes de sair. Se houver qualquer um, abre um `Dialog` destrutivo ("Sair da
conta?" · "Você tem um canhoto ou pontos de rastreio que ainda não foram enviados. Se sair agora,
eles se perdem e a entrega pode ficar sem comprovação.") com "Sair mesmo assim" e "Voltar"; sem
nada pendente sai direto. Falha ao ler a fila segue saindo como antes (a limpeza de conta ainda
apaga os dados).
