# 0013 — Contas (app): sincronização da sessão entre abas no web

- **Status:** commitado
- **Branch:** feat/tab-sync (empilhada sobre `feat/web-tab-sync`, o 0012; o PR aponta para ela até o
  0012 entrar na `main`). Um PR só, com os testes de rota (ver "Divisão").
- **Regras:** 3 (contas: sair é sair; uma sessão por conta), 2.6 (só o dono vê os próprios dados:
  nada de A desenhado ou enviado como B), 4 e 5.1 (uma ação de A nunca termina na conta de B), 10
  ("Estrada sem internet": adotar outra aba não depende da rede), 13 (nenhum dado pessoal em log, URL
  ou anotação de teste). Contrato herdado: **"Contrato para o 0013" do 0012** (itens A a J, já
  revisado pelas seis lentes) e os itens "depois" da auditoria do 0012 marcados para o 0013.

## Objetivo

Parte 2 de 2 da sincronização entre abas (a parte 1 é o 0012). O que o embarcador ganha no site:

- **Sair numa aba tira todas**, sem recarregar e sem aviso: num computador compartilhado nenhuma aba
  esquecida continua mostrando a conta (regra 3).
- **Entrar numa aba entra nas outras**, sem digitar de novo; a aba de login vai para `/`.
- **Trocar de conta não deixa sobra**: a aba que estava em A recomeça em `/` como B, sem texto,
  rota de pilha ou componente de A desenhado para B (regra 2.6; reset do `AccountStack` do 0011).
- **A sessão expirou numa aba, expirou em todas.** O aviso "Sua sessão terminou" aparece só na aba
  que recebeu o `401`; as outras vão ao login sem aviso (item D do contrato). A aba que viu o aviso
  não volta a entrar com o mesmo token morto, nem se a limpeza do aparelho falhar.
- **Voltar do bfcache** (sair do site e "voltar") mostra a sessão de agora, não a de quando a aba foi
  guardada, e confere a conta com a API.
- **Nada muda no celular**: o app nativo é um processo só (`tabSync` é `null`).

Como saberemos: `pnpm check` verde com os dois projetos jest (um por vez) **em cada commit**; os
casos do item I do contrato e os itens "depois" da auditoria do 0012 passam (lista em "Plano de
testes"), inclusive com eventos reais do jsdom entre duas janelas da mesma origem; e o roteiro manual
(item J) em Chrome, Safari e Firefox, registrado em "Testes manuais" sem nenhum valor de sessão.

## Fora de escopo

- **Recarregar a página na troca de conta** (`location.assign("/")`): `[A CONFIRMAR]`, decisão do
  usuário (Em aberto 1). Este plano não recarrega.
- **"Voltar"/"avançar" automatizado** depois da troca: as rotas não rodam no jsdom com a Testing
  Library de React Native (sondagem do 0012); segue no roteiro manual (item J, roteiro 2).
- **Leitura síncrona da chave no `pageshow`**: só entra se o roteiro 4 mostrar um quadro vivo de A
  (decisão 2 do 0012). Se mostrar, o plano volta para revisão com esse acréscimo (~15 linhas).
- **`onAccountChange`** (cache por conta em memória): 0016, saindo do `enter` quando o `user.id`
  muda (Fora de escopo do 0012). Este PR não cria o gancho; o comentário no ponto da adoção aponta
  para ele.
- **`network` ambíguo para escrita com escopo** (nota de corretude da auditoria do 0012): uma
  escrita pode ter sido aceita pela API antes do abort. Fica para o 0016, primeiro consumidor de
  escrita com escopo (idempotência ou reconsulta).
- **Aplicar `accountScope()` a telas**: nenhuma tela atual precisa (0012, Fora de escopo); 0015 e
  0016.
- **Busca periódica por aba**, `BroadcastChannel`, `navigator.locks`, aviso "Você saiu em outra
  aba": fora (0012, decisão 2 e item D).
- **Pastas `__tests__`**: o app não usa; o ajuste de nomes da decisão 7 cobre só os dois nomes de
  arquivo de teste web.

## Divisão

**Um PR só** (`feat/tab-sync`, sobre `feat/web-tab-sync`), por decisão do orquestrador na
implementação (2026-12-06, ver "Decisões do usuário"): um plano = um PR. Seis commits, cada um verde
em lint, typecheck e nos dois projetos jest (verificado na "Implementação"; testability 4):

1. `fix(mobile): treat a throwing canRun as not allowed in the coalesced runner` (decisão 6).
2. `test(mobile): let the session fakes play another tab` (decisão 5: `memory-session.ts`, com o
   `holdNextRead` no lugar do `holdRead`).
3. `feat(mobile): sync the session between browser tabs` (decisões 1 a 4: store, ligação no app,
   `createTestStore({ tabs })`, guarda dos cleaners, testes do store **e o `dispose: () => {}` do
   store falso em `auth-context.test.tsx`**, sem o qual o `tsc` deste commit fica vermelho).
4. `test(mobile): prove the tab sync with real browser events` (decisão 7: projeto `web`, inclusive
   `session-store.web.test.ts`).
5. `test(mobile): cover account changes from another tab in the routes` (`app-root.test.tsx`).
6. `docs: describe the tab sync between browser tabs` (decisão 8 e este plano; o `docs/MVP.md` não
   muda).

O roteiro manual (item J, inclusive o roteiro 2 das rotas) é o critério de aceite do comportamento.

**Histórico (substituído):** a consolidação de 2026-12-06 tinha aplicado o plano B (~1.080 linhas
estimadas, ~1.300 com o desvio do 0012): os testes de rota iriam num PR empilhado
(`feat/tab-sync-routes`) e o `docs/MVP.md` registraria "dois PRs" na linha 0013. A decisão do
orquestrador na implementação manteve um PR só (limite de ~1.500 linhas; ficou em ~1.210).

## Solução

As decisões de comportamento estão no contrato do 0012 e **não são rediscutidas aqui**; cada item
abaixo diz onde o contrato vira código. Novos padrões escolhidos por este plano estão marcados
**(novo)** e listados em "Em aberto".

### 1. Ligação no store (contrato A)

`session-store.ts`:

```ts
export type SessionStoreOptions = {
  // ...as today
  /** Web: hears other tabs (plan 0013). Native and most tests: absent or `null`. */
  tabSync?: TabSync | null;
};

export type SessionStore = {
  // ...as today
  /** Stops hearing other tabs and drops a queued re-read. Only tests call it. */
  dispose(): void;
};
```

Estado novo dentro de `createSessionStore`:

```ts
let transitionsInFlight = 0;
let endedToken: string | null = null; // contract G: the token this tab ended (logout or 401)
let unsubscribeTabs: () => void = () => {};
const runner = createCoalescedRunner(applyStoredSession, () => transitionsInFlight === 0);

async function inTransition<T>(run: () => Promise<T>): Promise<T> {
  transitionsInFlight += 1;
  try {
    return await run();
  } finally {
    transitionsInFlight -= 1;
    if (transitionsInFlight === 0) {
      runner.resume(); // a re-read asked for meanwhile runs after the final state
    }
  }
}
```

- `signIn`, `logout` e `endSession` públicos passam a ser `(…) => inTransition(() => xOnce(…))`;
  o `failSignIn` roda dentro do `signIn`, portanto dentro da transição. O `inTransition` incrementa
  de forma síncrona, antes do primeiro `await` (o `void endSession(...)` do `401` conta na hora).
- `hydrate()`: na primeira chamada, **antes** do `inTransition`, assina dentro de um `try`
  (testability 4b do 0012):

  ```ts
  try {
    unsubscribeTabs = options.tabSync?.subscribe(() => runner.request()) ?? (() => {});
  } catch {
    // No sync in this tab; the session itself still opens.
  }
  hydration = inTransition(() => hydrateOnce().catch(() => leave(null)));
  ```

  O `inTransition` envolve o `hydrateOnce().catch(...)` **inteiro** (testability 5): a releitura
  pedida durante o `hydrate` roda depois do estado final. Uma segunda chamada devolve a mesma
  `hydration` e não assina de novo.
- `refreshUser` **não** é transição (contrato A).
- `dispose()`: `unsubscribeTabs()` e `runner.cancel()`. O app nunca chama; os testes chamam, inclusive
  no `sessionStore` do app em `session-store.web.test.ts` (decisão 7).
- `sessionStore` do app passa `tabSync` (de `./tab-sync`: o Metro e o preset `jest-expo/web`
  resolvem `tab-sync.web.ts`; o nativo, `null`).

### 2. `applyStoredSession` (contrato B, passos 2 a 5 da decisão 10 do 0010)

```ts
async function applyStoredSession(): Promise<void> {
  const startedAt = generation;
  await pendingCleanup;
  const stored = await storage.read(); // rejects → the runner swallows it: nothing changes
  if (generation !== startedAt || transitionsInFlight > 0) {
    runner.request(); // a local transition won the race; read again after it
    return;
  }
  // ...steps 3 to 5
}
```

- **Passo 3:** `stored === null` com `signedIn` → `leave(null)`, sem cleaners e sem aviso. Com
  `signedOut` → nada (o `notice` atual, como `session_expired`, fica).
- **Passo 4:** `stored.token !== currentToken && stored.token !== endedToken` →
  `enter(stored.token, stored.user)`, sem perguntar, e logo depois **`void refreshUser()` em toda
  adoção** (security-privacy 4 desta revisão). Comentário no ponto da adoção: "No local cleanup:
  every device cleaner was reviewed for the adoption (`ADOPTION_REVIEWED_CLEANERS` in
  local-data-coverage.test.ts). Plan 0016 hooks `onAccountChange` here and in `signIn`."
  - **Por que sempre:** o contrato B4 pedia o `/auth/me` só quando "o `user.id` mudou". O valor
    relido pode ser antigo em qualquer adoção: na volta do bfcache (`pageshow`) a chave pode ter sido
    gravada dias antes, e uma conta banida ou com token revogado (regra 3) apareceria entrada com o
    `user` guardado. Chamar sempre é mais estrito que o contrato, tira o caso especial e custa um
    pedido por aba por login feito em outra aba. Sem rede, continua entrado (regra 10); um `401`
    encerra pelo caminho de hoje.
  - O `enter` chama o `replaceToken`: o `/auth/me` de A em andamento é descartado pela
    `generation`, o escopo de A é abortado e um `401` de A não encerra B (`sentToken !==
    currentToken`).
- **Passo 5:** `stored.token === currentToken` e `!sameUser(state.user, stored.user)` →
  `setState({ status: "signedIn", user: stored.user })`, **sem** `replaceToken` e sem `refreshUser`
  (o escopo não aborta; item da auditoria do 0012, segurança b). Mesmo `user` → nenhum `setState`.

  ```ts
  /** Same user for the stored format: no hand-written field list (smells 6 of plan 0012). */
  function sameUser(a: AuthUser, b: AuthUser): boolean {
    const token = "x".repeat(43); // any valid token: only the user part differs
    return serializeSession({ token, user: a }) === serializeSession({ token, user: b });
  }
  ```

  O token fixo casa com o `OPAQUE_TOKEN_PATTERN` (`/^[A-Za-z0-9_-]{43}$/`, `@rastreio/shared`).

### 3. `refreshUser` não sobrescreve outra aba; `endedToken` (contratos C e G)

- `refreshUser`, depois das conferências de hoje:

  ```ts
  let stored: StoredSession | null;
  try {
    stored = await storage.read();
  } catch {
    return; // unknown storage: never write over it
  }
  if (generation !== startedAt || currentToken !== token) {
    return;
  }
  if (stored?.token !== token) {
    runner.request(); // another tab changed the session: adopt it instead of writing over it
    return;
  }
  // setState + write in the same tick, as today
  ```

  No nativo é uma leitura a mais do SecureStore por `refreshUser` (uma por abertura): inofensivo.
- **`endedToken`** (era `loggedOutToken`; security-privacy 2 e 3): o token que **esta aba**
  encerrou, por "Sair" ou por `401`. A releitura nunca adota esse token de novo.
  - `logout`: logo depois de capturar o token, `if (token !== null) endedToken = token;`. Sempre,
    não só no `logout_incomplete`: depois de um "Sair" bem-sucedido a chave está vazia e o token só
    voltaria por uma escrita atrasada, que o item C já impede; guardar sempre é mais simples e
    igualmente seguro.
  - `endSession`: depois da conferência de `signedIn` e **antes** do `leave(notice)`,
    `if (currentToken !== null) endedToken = currentToken;`. Cobre a limpeza `credential` do `401`
    que falha (o `removeItem` lança, ou o SecureStore): a chave fica com o token morto, e um
    `pageshow` ou um `storage` depois não volta a entrar com ele.
  - Um `null` nunca sobrescreve: um `endSession` ou `failSignIn` que termine entre o `await
    pendingCleanup` e a captura do token no `logout` não apaga a guarda de um "Sair" anterior.
    Sobrescrito só pelo próximo token encerrado; nunca limpo.

### 4. Guarda dos cleaners revisados para a adoção (contrato B)

`local-data-coverage.test.ts` (security-privacy 1: **todos** os cleaners, de qualquer escopo, porque
a adoção não roda nenhum):

```ts
/**
 * Adoption of another tab's session (plan 0013) clears nothing on the device: it is only right
 * while every cleaner of LOCAL_DATA_CLEANERS, of any scope, is listed here with the reason.
 * A new one means reviewing the adoption.
 */
const ADOPTION_REVIEWED_CLEANERS: Record<string, string> = {
  session: "written by the other tab that signed in",
  "account-owner": "written by the tab that signed in, before the session",
};
```

Caso novo: os nomes de **todos** os itens de `LOCAL_DATA_CLEANERS` (sem filtro de escopo) são
exatamente as chaves do mapa (falha com "every device cleaner needs a review of the tab adoption
(plan 0013)"). O 0018 acrescenta `tracking-queue` com "native only: one process, no tabs"; o 0020,
`receipt-photos` com a sua razão.

### 5. Fakes de "outra aba" (contrato H)

`src/test/memory-session.ts`: `memorySession(initial, { tabs: true })` (**novo:** a opção é o
segundo argumento, para os chamadores do 0012 não mudarem) devolve também:

- `tabSync: TabSync`: um `Set` de listeners; `listenerCount()` para o teste "uma assinatura".
- `otherTab.write(session, { notify = true })` e `otherTab.clear({ notify = true })`: mudam a memória
  **sem** passar pelo `storage` (não disparam o `hold`/`failWrite` desta aba, nem o espião de
  escritas do `setup()`); avisam os listeners se `notify`, como o navegador faz só nas outras abas.
  `write` com o mesmo `serializeSession` e `clear` com a memória já vazia **não** avisam
  (scalability 2). `notify: false` guarda um aviso pendente.
- `otherTab.notify()`: avisa uma vez (o aviso adiado do refreshUser atrasado, scalability 1; ou um
  `pageshow` persistido, quando nada mudou). Sem `writeRaw`.
- O dono da outra aba: o teste grava com `owner.storage.write(id)` antes do `otherTab.write`, na
  ordem da outra aba (dono antes da sessão). O fake de sessão não conhece o dono.

**`holdNextRead` no lugar do `holdRead`** (testability 1). O `holdRead` de hoje segura **todas** as
leituras (inclusive a do `previousOwners` do `signIn`) e responde com o valor do momento do
`openReads()`, o que não reproduz a leitura antiga que o passo 2 descarta. Nenhum teste usa o
`holdRead` (`grep` em `apps/mobile/src`), então ele sai junto com `openReads`:

```ts
/**
 * Holds only the next `read`: it snapshots the stored value when it starts and answers with that
 * snapshot at `open()`, like a slow keystore read that a local transition overtakes.
 */
holdNextRead(): { open(): void };
```

O `failRead` vale no momento do `open()`. `readsInFlight` e `maxReadsInFlight` ficam como estão (a
leitura segurada conta como em andamento).

`src/test/render-with-auth.tsx`:

- `createTestStore({ session, tabs })` passa `tabSync: session.tabSync` quando `tabs` e devolve o
  `session` com o `otherTab`.
- `const openStores = new Set<SessionStore>()`, preenchido pelo `createTestStore`; o `afterEach` de
  nível de módulo que já existe faz `dispose` de todos **antes** de responder os pedidos abertos e do
  `jest.useRealTimers()` (testability 2). O `setup()` de `session-store.test.ts` faz o mesmo com um
  `Set` próprio e um `afterEach` no topo do arquivo.

### 6. Executor: `canRun` que lança (item "depois" da auditoria do 0012)

`coalesced-runner.ts` (**novo:** `canRun` que lança conta como "não pode agora"):

```ts
function allowed(): boolean {
  try {
    return canRun();
  } catch {
    return false; // the request stays pending until a resume() finds it allowed
  }
}
```

`resume` e o `while` do laço usam `allowed()`. Mantém "nunca rejeita" e "nenhum pedido se perde". O
JSDoc ganha "a `canRun` that throws counts as not allowed". O `canRun` do store não lança; isto
fecha a quebra leve registrada na auditoria.

### 7. Prova com o navegador de verdade (projeto `web`; itens "depois" da auditoria do 0012)

- **Segunda aba no jsdom (novo):** um `iframe` sem `src` no mesmo documento é outra janela da mesma
  origem: compartilha o armazenamento local e recebe o `storage` das escritas da janela principal, e
  vice-versa (jsdom 26: `HTMLFrameElement-impl.js:137,150` põe a janela em `windowsInSameOrigin`;
  `Storage-impl.js:22-32` dispara para todas menos a que escreveu). Sondado em 2026-12-06 com o
  jsdom do repositório: escrita na principal → o `iframe` ouve uma vez; escrita no `iframe` → a
  principal ouve uma vez, com `event instanceof StorageEvent` verdadeiro na principal. Auxiliar
  local nos arquivos web: `otherTabWindow()` cria o `iframe` e o remove no `afterEach`.
  - **Sondagem de dois casos seguidos** (testability 5): o jsdom nunca tira a janela de
    `windowsInSameOrigin` e remover o `iframe` só a fecha. Na implementação, rodar dois casos
    seguidos com criação e remoção e registrar o resultado na "Implementação". Se aparecer erro ou
    ruído das janelas fechadas, criar um `iframe` por arquivo (`beforeAll`/`afterAll`).
- **Relógio e espera (testability 2):** o `storage` do jsdom sai num `setTimeout` do próprio Node
  (`Storage-impl.js:74,81,89`), fora do relógio falso do Jest. Os arquivos web declaram
  `jest.useRealTimers()` no `beforeEach` e esperam por **condição**, nunca por tempo fixo:
  `waitFor` da Testing Library (limite padrão) ou um auxiliar local
  `waitForState(store, predicate)` que assina o store e rejeita depois de 1 s. O
  `afterStorageEvents` de 10 ms só continua onde se afirma uma **ausência**, e sempre depois de uma
  presença esperada por condição.
- **Controle positivo** (`session-storage.web.test.ts`): o caso existente "a escrita desta aba não
  dispara `storage` no próprio `window`" ganha a segunda janela ouvindo: a principal grava e apaga →
  **primeiro** espera o `iframe` ouvir (`key: "rastreio.session"`, por condição) e **só depois**
  afirma que a principal não ouviu. O jsdom entrega a todas as janelas na mesma volta do `forEach`,
  então a ordem torna a ausência confiável. Sem isso o teste passaria se o jsdom nunca disparasse
  nada.
- **Integração com o store** (`tab-sync.web.test.ts`, achado 12c): `createSessionStore` com
  `createWebSessionStorage(() => window.localStorage)`, `tabSync` real do módulo e fetch falso,
  `dispose` no `afterEach`; (a) a outra janela grava `"x"` na chave de sessão → `signedOut` e a chave
  apagada; (b) a outra janela grava dono e sessão válidos de B → `signedIn` B. Este arquivo **não**
  importa o `sessionStore` do app.
- **Ligação do app** (testability 3: **arquivo próprio**, `session-store.web.test.ts`, um único caso):
  o `sessionStore` exportado, com `jest.mock("expo/fetch")` devolvendo rejeição (sem rede), restrito
  a este arquivo: `hydrate()` sem sessão, a outra janela grava A → `signedIn` A e continua entrado
  depois do `/auth/me` falhar (regra 10). O `afterEach` faz `sessionStore.dispose()`,
  `window.localStorage.clear()` e remove o `iframe`. Prova a linha `tabSync` do `sessionStore`, que
  nenhum outro teste exercita (sem ela o store não adota e o caso falha). Se importar o
  `session-store` no preset web exigir mais mocks do que o `expo/fetch`, o implementador os
  acrescenta e registra; se não der, registra o desvio e o caso fica no roteiro manual 1.
- **Nomes de teste web (novo):** o projeto `web` aceita também `*.test.web.ts(x)` (o padrão do
  `jest-expo/web`): `testMatch` com `<rootDir>/src/**/*.web.test.ts?(x)` e
  `<rootDir>/src/**/*.test.web.ts?(x)`. O `native` já não casa com esse nome (o `testMatch` padrão
  do Jest exige `.test.ts` no fim). Conferência na implementação (testability 6): criar um arquivo
  de sondagem temporário `src/features/auth/probe.test.web.ts`, rodar `jest --selectProjects web
  --listTests` (lista os arquivos web e a sondagem) e `--selectProjects native --listTests` (nenhum
  deles), apagar a sondagem e registrar a saída na "Implementação".

### 8. STACK.md e MVP.md

`docs/STACK.md`, "App": linha de abertura (0013 feito); "Sessão no aparelho": `TabSync` e executor
**ligados** ao store (tira o "Ainda não ligadas"); `session-store`: transições, releitura com os
passos 3 a 5, `/auth/me` em toda adoção, `refreshUser` que relê antes de gravar, `endedToken` (por
"Sair" e por `401`), `dispose` só para testes, sair por outra aba sem aviso, última escrita vence;
guarda `ADOPTION_REVIEWED_CLEANERS` com todos os cleaners; "Rotas": o critério do histórico (item E)
e o resultado do roteiro manual no lugar de "o avançar do web fica para o 0013"; "Testes":
`otherTab` e `holdNextRead` no `memory-session.ts`, segunda janela por `iframe` no projeto `web`,
relógio real e espera por condição nos testes web, os dois nomes de teste web.

`docs/MVP.md`: não muda (um PR só; a nota "dois PRs" do plano B foi substituída, ver "Divisão").

### Histórico do navegador (contrato E)

Sem código novo: o `AccountStack` do 0011 já faz o reset quando o `user.id` muda, e a adoção passa
por ele. O critério de aceite e o contrato das rotas por id ficam como no item E; o roteiro 2 os
confere. Estado de componente de A visto com B é **bloqueio**: o PR não sobe e o plano volta para
revisão.

## Arquivos

Um PR (`feat/tab-sync`):

| Arquivo                                                     | Criar / alterar | O quê                                                                                                                                                                                                  | Linhas (est.) |
| ----------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| `apps/mobile/src/features/auth/session-store.ts`            | alterar         | `tabSync?`, `transitionsInFlight`, `inTransition`, executor, assinatura no `hydrate`, `applyStoredSession` (com `refreshUser` em toda adoção), `sameUser`, `endedToken`, `refreshUser` relê, `dispose` | 95            |
| `apps/mobile/src/features/auth/coalesced-runner.ts`         | alterar         | `allowed()`: `canRun` que lança conta como falso                                                                                                                                                       | 10            |
| `apps/mobile/src/test/memory-session.ts`                    | alterar         | opção `{ tabs }`: `tabSync`, `listenerCount`, `otherTab.write/clear/notify`; `holdNextRead` no lugar de `holdRead`/`openReads`                                                                         | 65            |
| `apps/mobile/src/test/render-with-auth.tsx`                 | alterar         | `createTestStore({ tabs })`, `openStores` e `dispose` no `afterEach`                                                                                                                                   | 20            |
| `apps/mobile/src/features/auth/auth-context.test.tsx`       | alterar         | store falso ganha `dispose: () => {}` (typecheck; commit 3)                                                                                                                                            | 1             |
| `apps/mobile/package.json`                                  | alterar         | `testMatch` do `web` com `*.test.web.ts?(x)`                                                                                                                                                           | 1             |
| `apps/mobile/src/features/auth/local-data-coverage.test.ts` | alterar         | `ADOPTION_REVIEWED_CLEANERS` com todos os cleaners e o caso da guarda                                                                                                                                  | 20            |
| `apps/mobile/src/features/auth/session-store.test.ts`       | alterar         | `describe("tab sync (plan 0013)")`: casos do item I + itens da auditoria + achados desta revisão; `dispose` no `afterEach`                                                                             | 525           |
| `apps/mobile/src/features/auth/coalesced-runner.test.ts`    | alterar         | `canRun` que lança: nada roda, nada rejeita, `resume` depois roda uma vez                                                                                                                              | 30            |
| `apps/mobile/src/features/auth/session-storage.web.test.ts` | alterar         | controle positivo com o `iframe`, relógio real, ausência afirmada depois da presença                                                                                                                   | 25            |
| `apps/mobile/src/features/auth/tab-sync.web.test.ts`        | alterar         | integração com o store (12c e adoção real), `waitForState`, relógio real                                                                                                                               | 60            |
| `apps/mobile/src/features/auth/session-store.web.test.ts`   | criar           | ligação do `sessionStore` do app (um caso; `dispose`, `localStorage.clear()` e remoção do `iframe`)                                                                                                    | 55            |
| `docs/STACK.md`                                             | alterar         | decisão 8                                                                                                                                                                                              | 30            |
| `docs/MVP.md`                                               | não muda        | a linha 0013 já descreve o plano (sem "dois PRs")                                                                                                                                                      | —             |
| `docs/plans/0013-tab-sync.md`                               | criar           | este plano                                                                                                                                                                                             | —             |

Também no mesmo PR (era o PR 2 do plano B):

| Arquivo                                        | Criar / alterar | O quê                                                                         | Linhas (est.) |
| ---------------------------------------------- | --------------- | ----------------------------------------------------------------------------- | ------------- |
| `apps/mobile/src/navigation/app-root.test.tsx` | alterar         | `describe("another tab (plan 0013)")`: cinco casos de rota e o espião de logs | 140           |

Total: **~1.080** linhas de código e testes estimadas (~180 de código, ~870 de testes, ~30 de
docs); feitas ~1.210 (ver "Implementação"). Não mudam: `tab-sync.ts`, `tab-sync.web.ts`, `session-format.ts`,
`session-storage*.ts`, `local-data.ts`, `client.ts`, `account-stack.tsx`, `auth-context.tsx`,
`error-messages.ts`, telas.

## Plano de testes

`session-store.test.ts` (unit, projeto `native`, fakes com `{ tabs: true }`):

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                         | Teste                   | Tipo |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---- |
| Regra 3, passo 3: A entrado, outra aba apaga → `signedOut`, `notice: null`, nenhum cleaner, dono intacto, `getToken()` nulo, escopo de A abortado                                                                                                                                                                                                                                                             | `session-store.test.ts` | unit |
| Passo 3: `signedOut` com `session_expired`, outra aba apaga (`notify()`) → o aviso continua                                                                                                                                                                                                                                                                                                                   | `session-store.test.ts` | unit |
| Passo 4: `signedOut`, outra aba grava A → `signedIn` A e um `/auth/me` com o token de A                                                                                                                                                                                                                                                                                                                       | `session-store.test.ts` | unit |
| Passo 4 (security-privacy 4): A entrado, outra aba grava token novo de A → token novo, escopo anterior abortado e **um** `/auth/me` com o token novo; variante `pageshow` (`notify()` com a chave já mudada) idem; sem rede → continua entrado                                                                                                                                                                | `session-store.test.ts` | unit |
| Regras 2.6, 4: A entrado com `/auth/me` de A segurado, outra aba grava B (dono B) → `signedIn` B; o `200` e depois o `401` de A não mudam estado nem armazenamento; sai um `/auth/me` com o token de B                                                                                                                                                                                                        | `session-store.test.ts` | unit |
| Contrato G: `logout` de A com limpeza da sessão falhando (`logout_incomplete`), outra aba regrava o token de A → continua `signedOut` com o aviso                                                                                                                                                                                                                                                             | `session-store.test.ts` | unit |
| Contrato G (security-privacy 3): "Sair" bem-sucedido de A, outra aba regrava o mesmo token de A → continua `signedOut`, nenhum `/auth/me`                                                                                                                                                                                                                                                                     | `session-store.test.ts` | unit |
| Contrato G (security-privacy 2): `endSession("session_expired")` de A com o cleaner de sessão falhando (`failClear`), depois `otherTab.notify()` → continua `signedOut` com `session_expired`, `getToken()` nulo, nenhum `/auth/me`                                                                                                                                                                           | `session-store.test.ts` | unit |
| Contrato G (security-privacy 3): "Sair" de A, depois um `logout` que captura `null` (um `endSession` termina entre o `await pendingCleanup` e a captura) → a outra aba regrava A e a aba continua `signedOut`                                                                                                                                                                                                 | `session-store.test.ts` | unit |
| Passo 5: `it.each(Object.keys(authUserSchema.shape))`: só aquele campo muda → `user` novo, mesmo token, nenhum `/auth/me`. Alternativas tipadas `{ [K in keyof AuthUser]: AuthUser[K] }`: um campo novo no schema quebra o `tsc` (testability 7)                                                                                                                                                              | `session-store.test.ts` | unit |
| Passo 5 + auditoria (segurança b): mesma sessão relida (`notify()` sem mudança, como o `pageshow`) → nenhum aviso aos ouvintes, `accountScope()` capturado antes **não** abortado, e um `401` de pedido feito com esse escopo encerra a sessão (`endSession`)                                                                                                                                                 | `session-store.test.ts` | unit |
| Evento durante `signIn(B)` local com a escrita segurada → nada muda até o fim, depois uma releitura; outra aba grava C depois da escrita de B → adota C                                                                                                                                                                                                                                                       | `session-store.test.ts` | unit |
| Evento durante `logout` local, outra aba gravou B no meio → adota B; evento durante o `hydrate` → lido logo depois do estado final                                                                                                                                                                                                                                                                            | `session-store.test.ts` | unit |
| Passo 2 (testability 1), releitura segurada com `holdNextRead` (valor do início da leitura) com A guardado: (a) `signIn(B)` local no meio → B; (b) `logout` no meio → `signedOut`; (c) `endSession` no meio → `session_expired` continua. Em cada um, além do estado final: registro de estados via `subscribe` sem A depois da transição, nenhum `/auth/me` com o token de A depois dela, `getToken()` certo | `session-store.test.ts` | unit |
| Executor (era o (d) do passo 2): evento durante o `signIn` → `maxReadsInFlight() === 1` e uma releitura depois do fim                                                                                                                                                                                                                                                                                         | `session-store.test.ts` | unit |
| Contrato C: `/auth/me` de A segurado; outra aba apaga (`notify: false`); solta o `200`; `notify()` → armazenamento vazio, `signedOut`, dono intacto. Variante: outra aba grava B com dono B → armazenamento B, `signedIn` B                                                                                                                                                                                   | `session-store.test.ts` | unit |
| Contrato C: `refreshUser` com a releitura rejeitando (`failRead` depois do `hydrate`) → não grava, estado de antes                                                                                                                                                                                                                                                                                            | `session-store.test.ts` | unit |
| Testability 5 (0012): `clearIfReinstalled` rejeita e outra aba grava B durante o `hydrate` → `signedIn` B, `getToken()` = B                                                                                                                                                                                                                                                                                   | `session-store.test.ts` | unit |
| Testability 4b (0012): `tabSync.subscribe` que lança → `hydrate` resolve e entra com a sessão guardada                                                                                                                                                                                                                                                                                                        | `session-store.test.ts` | unit |
| Releitura com `read` rejeitando → nada muda e o próximo aviso tenta de novo; `hydrate` duas vezes → `listenerCount() === 1`; `dispose()` → eventos depois não mudam nada e `listenerCount() === 0`; sem `tabSync` → `hydrate` igual ao nativo                                                                                                                                                                 | `session-store.test.ts` | unit |
| Decisão F: depois de adotar C, `signIn(B)` local → cleaners `account` uma vez, dono B, armazenamento B, `signedIn` B                                                                                                                                                                                                                                                                                          | `session-store.test.ts` | unit |

**Prova de mutação do passo 2** (testability 1), registrada na "Implementação": com o `if
(generation !== startedAt || transitionsInFlight > 0)` removido, os casos (a), (b) e (c) falham.
Se algum passar, o caso é reescrito antes do PR.

Demais arquivos:

| Regra / comportamento                                                                                                                                                             | Teste                                 | Tipo       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------- |
| Decisão 6: `canRun` que lança → `request()` não lança, `run` não roda, nenhuma rejeição não tratada; `canRun` volta a `true` e `resume()` → roda uma vez                          | `coalesced-runner.test.ts`            | unit       |
| Contrato B (guarda, security-privacy 1): os nomes de **todos** os cleaners de `LOCAL_DATA_CLEANERS`, de qualquer escopo, são exatamente as chaves de `ADOPTION_REVIEWED_CLEANERS` | `local-data-coverage.test.ts`         | unit       |
| Auditoria do 0012 (controle positivo): a principal grava e apaga → espera o `iframe` ouvir `storage` com `key: "rastreio.session"`; só depois afirma que a principal não ouviu    | `session-storage.web.test.ts` (`web`) | unit       |
| Achado 12c: store + armazenamento real + `tabSync` real; o `iframe` grava `"x"` na chave → `signedOut` e a chave apagada (espera por condição)                                    | `tab-sync.web.test.ts` (`web`)        | unit       |
| Adoção real: o `iframe` grava dono e sessão de B → `signedIn` B (espera por condição)                                                                                             | `tab-sync.web.test.ts` (`web`)        | unit       |
| Ligação do app, regra 10: `sessionStore` exportado, `expo/fetch` rejeitando; o `iframe` grava A → `signedIn` A e continua depois do `/auth/me` sem rede                           | `session-store.web.test.ts` (`web`)   | unit       |
| Testability 5: dois casos seguidos criando e removendo o `iframe` sem erro nem evento a mais                                                                                      | sondagem na implementação             | manual     |
| Decisão 7: com a sondagem `probe.test.web.ts`, `jest --selectProjects web --listTests` inclui `*.web.test.ts(x)` e `*.test.web.ts(x)`; o `native` não                             | comando na implementação              | manual     |
| Item J: roteiro manual 1 a 6 (Chrome, Safari, Firefox)                                                                                                                            | "Testes manuais"                      | manual     |
| **PR 2.** Regra 2.6, item E: `/draft` aberto como A com texto, outra aba grava B → `toHavePathname("/")`, `canGoBack()` falso, sem "Rascunho", `draftRenders` sem `SHIPPER.id`    | `app-root.test.tsx`                   | componente |
| **PR 2.** Regra 3: `/draft` aberto, outra aba apaga → `/login` sem `role="alert"`                                                                                                 | `app-root.test.tsx`                   | componente |
| **PR 2.** Login aberto, outra aba grava A → `/` com a tela do motorista; mesma conta com `emailVerified: true` em `/draft` → `/draft` e o texto continuam                         | `app-root.test.tsx`                   | componente |
| **PR 2.** Decisão F: login aberto, `POST /auth/login` de B segurado, outra aba grava C → `/` como C; solta B → `/` como B, `canGoBack()` falso, sem alerta                        | `app-root.test.tsx`                   | componente |
| **PR 2.** Regras 2.6 e 13: espião em `console.error`/`warn`/`log` vazio durante todos os casos acima (`afterEach` do `describe`)                                                  | `app-root.test.tsx`                   | componente |

O roteiro manual é o item J do contrato do 0012, sem mudança, com dois acréscimos: no fim do roteiro
2, registrar a recomendação sobre o Em aberto 1 (recarregar ou não); no roteiro 4, se aparecer um
quadro vivo de A, parar e voltar o plano para revisão (Fora de escopo, leitura síncrona).

## Em aberto

Pré-aprovado pelo usuário (ver "Decisões do usuário"); os itens 2 a 7 são padrões escolhidos por
este plano ou pelo orquestrador na consolidação.

1. **`[A CONFIRMAR]` Recarregar a página na troca de conta (web)** (Em aberto 1 do 0012, item E).
   Padrão: **não recarregar**; o reset do `AccountStack` com o critério corrigido. Alternativa:
   `location.assign("/")` só com `navigator.onLine` num `account-stack.web.tsx` (~15 linhas + um
   teste), que apaga o "avançar" e os snapshots de A e zera caches em memória, ao custo de uma
   recarga. **Decisão sua**, de preferência depois do roteiro manual 2.
2. **`/auth/me` em toda adoção do passo 4** (decisão 2; security-privacy 4): mais estrito que o
   contrato B4 ("só se o `user.id` mudou"); um pedido por aba por login feito em outra aba.
3. **`endedToken` guardado em todo `logout` e em todo `endSession`**, só com token não nulo
   (decisão 3; security-privacy 2 e 3).
4. **`canRun` que lança conta como "não pode agora"** e o pedido espera o próximo `resume()`
   (decisão 6).
5. **Segunda aba no jsdom por `iframe`** para o controle positivo, a integração e a ligação do app,
   com relógio real e espera por condição (decisão 7).
6. **O projeto `web` aceita os dois nomes** (`*.test.web.ts(x)` e `*.web.test.ts(x)`), em vez de
   uma guarda que recuse um deles (decisão 7).
7. **Plano B aplicado**: ~1.080 linhas (~1.300 com o desvio do 0012); os testes de rota vão num PR
   empilhado do mesmo plano, sem número novo (ver "Divisão").

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

Só duas lentes (security-privacy e testability) rodaram para o 0013: o mesmo desenho já tinha
passado pelas seis lentes no 0012 ("Contrato para o 0013"). Decisões abaixo tomadas pelo
orquestrador sob a aprovação antecipada do usuário (2026-12-04).

### Lente: security-privacy — 2026-12-06

Não repete os achados 1 a 6 da lente security-privacy do 0012 (todos já no contrato). Conferido e
certo: a releitura usa `readValid` + `parseStoredSession`, então a adoção só entra com um valor no
schema; o passo 5 não chama `replaceToken` (o escopo não aborta e um `401` real continua encerrando);
o `refreshUser` relê antes de gravar e não grava se a leitura falhar; o `canRun` que lança cai em
"não roda" (falha fechada, decisão 6); a decisão 2 (`/auth/me` também na adoção a partir de
`signedOut`) é mais segura que o contrato pedia.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidência                                                                                                                                            | Recomendação                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                                                          |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **A guarda da adoção só olha os cleaners de escopo `account`.** A adoção não roda **nenhum** cleaner, nem os de escopo `credential`. Hoje o único `credential` é `session`, que a outra aba grava, então está certo. Um cleaner `credential` novo (dado preso ao token, como registro de push ou cache de resposta autenticada) passaria pela guarda sem revisão e ficaria de A para B na troca A → B por outra aba (regra 2.6). O texto do plano diz "every account-scoped cleaner", mas a premissa da adoção é "nada local é limpo", que vale para todos os escopos.                                                | Seção 4 (`ADOPTION_REVIEWED_CLEANERS` só com `account-owner`; caso "os nomes de escopo `account`"); `local-data.ts:24-25` (`session` é `credential`) | A guarda passa a exigir **todos** os nomes de `LOCAL_DATA_CLEANERS`, de qualquer escopo, como chaves do mapa: `session: "written by the other tab that signed in"` e `account-owner` como está. O JSDoc e a mensagem de falha dizem "every cleaner". Custo: uma linha no mapa e um filtro a menos no teste.                                                          | aceito → Solução 4 (mapa com `session` e `account-owner`, caso sem filtro de escopo, JSDoc e mensagem), comentário da adoção (Solução 2, passo 4), Plano de testes ("Contrato B (guarda)"), STACK.md (Solução 8) |
| 2   | baixa | **`endSession` não guarda o token que encerrou.** O `loggedOutToken` só é gravado no `logout`. Se a limpeza `credential` do `401` falhar (o `removeItem` lança, ou o SecureStore no nativo), a chave continua com o token morto de A. Qualquer releitura depois (`pageshow`, ou um `storage` de outra aba) adota A de novo: a aba que mostrou "Sua sessão terminou" volta a mostrar a conta. Com rede, o `refreshUser` da decisão 2 recebe `401` e sai de novo. Sem rede, continua entrada com um token morto (regra 3, computador compartilhado). É o mesmo buraco do achado 4 do 0012, pelo outro caminho de saída. | Seção 3 (só o `logout` grava); `session-store.ts:261-269` (`endSession` com escopo `credential`); contrato G                                         | Gravar o token também no `endSession`, antes do `leave(notice)`, e renomear para `endedToken` (o token que esta aba encerrou, por "Sair" ou por `401`). Um caso no Plano de testes: `endSession` com o cleaner de sessão falhando, depois `otherTab.notify()` → continua `signedOut` com `session_expired`.                                                          | aceito → Solução 1 (`endedToken`), Solução 3 (`endSession` grava antes do `leave`), Plano de testes (caso "Contrato G (security-privacy 2)"), Em aberto 3, Objetivo                                              |
| 3   | baixa | **`loggedOutToken = token` também quando o token capturado é `null`.** O `logout` captura `currentToken` depois do `await pendingCleanup`. Se um `endSession` ou um `failSignIn` terminou nesse meio, o token é `null`, e a atribuição apaga a guarda de um "Sair" anterior desta aba. O caso é raro, mas a regra "nunca limpo" do plano deixa de valer. Além disso, o Plano de testes só prova a guarda no `logout_incomplete`. O caso "Sair" bem-sucedido, que justifica a decisão 3 ("guardar sempre"), fica sem teste.                                                                                            | Seção 3 ("Sobrescrito pelo próximo `logout`; nunca limpo"); `session-store.ts:271-275`                                                               | `if (token !== null) loggedOutToken = token;`. Acrescentar o caso: "Sair" bem-sucedido, a outra aba regrava o mesmo token de A → continua `signedOut`.                                                                                                                                                                                                               | aceito → Solução 3 (`if (token !== null)` no `logout` e no `endSession`), Plano de testes (casos "Sair" bem-sucedido e captura `null`)                                                                           |
| 4   | baixa | **A justificativa para pular o `/auth/me` na mesma conta com token novo não vale para o `pageshow`.** A frase "a outra aba acabou de receber o `user` da API" vale para o evento `storage`. Não vale para a volta do bfcache, quando a chave pode ter sido gravada dias antes. Uma conta banida ou com o token revogado (regra 3) aparece entrada com o `user` guardado até o primeiro pedido. O efeito é só visual, porque a API decide pelo token. O caso é o mesmo do achado 3 do 0012, que o plano corrigiu só para o `user.id` diferente.                                                                        | Seção 2, passo 4 (interpretação "o `user.id` mudou"); Em aberto 2                                                                                    | Chamar `void refreshUser()` em **toda** adoção do passo 4, porque a troca de token já é rara: um pedido por aba por login feito em outra aba, e sem rede continua entrado. Assim desaparece o caso especial da interpretação. Se o caso especial ficar, corrigir a justificativa para dizer que vale só para o `storage` e registrar o `pageshow` como risco aceito. | aceito → Solução 2, passo 4 (`refreshUser` em toda adoção; caso especial removido), Plano de testes (passo 4 com token novo e variante `pageshow`), Em aberto 2                                                  |

### Lente: testability — 2026-12-06

Não repete as lentes do 0012 nem a security-privacy acima. Conferido e certo: o `iframe` sem `src`
entra em `windowsInSameOrigin` e o `storage` vai para todas as janelas menos a que escreveu (jsdom
26.1.0, `HTMLFrameElement-impl.js:149-150`, `Storage-impl.js:22-32`). O projeto `native` usa o
`testMatch` padrão do Jest (o `jest-expo` base não define um), então `*.test.web.ts` fica fora dele.
O caso da ligação do app falha se a linha `tabSync` faltar, porque o store não adota. O plano B do
commit 5 não é pré-requisito de nada.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Evidência                                                                                                                                                                            | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decisão                                                                                                                                                                                                                                                              |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **Os casos (a) a (d) do passo 2 não falham sem o passo 2, ao contrário do que o plano afirma.** O `holdRead` responde com o valor da memória no momento do `openReads()`, não no início da leitura. Ele também segura **todas** as leituras, inclusive a do `previousOwners` do `signIn`. (b) O `logout` apaga a memória de forma síncrona (`clear` sem `await` antes de `session = null`) antes que o teste consiga abrir a leitura, então a releitura sem guarda lê `null` com a aba já `signedOut` e não muda nada. (c) É o mesmo caso com o `endSession`: `leave` e depois `clear`. (a) Sem a guarda, a releitura entra em A no meio do `signIn(B)`, mas o `signIn` termina em `enter(B)`, então o estado final "B" passa do mesmo jeito. (d) Prova o `canRun` do executor, não o passo 2. Na prática, a leitura antiga que o passo 2 descarta (SecureStore no nativo, ou a lacuna depois do `await pendingCleanup`) não é reproduzível com o fake de hoje. | `memory-session.ts:17-20,36-48` ("answers with the value of that moment"); `session-store.ts:205` (`previousOwners` lê), `:261-268`, `:275-277`; Plano de testes, linha do "Passo 2" | Trocar o `holdRead` global por um portão por leitura que **guarda o valor do início da leitura**: `holdNextRead(): { open(): void }` segura só a próxima leitura (a releitura) e responde com o valor de quando ela começou. Isso não quebra nada: hoje ninguém usa o `holdRead`, conforme o `grep`. Nos casos (a) a (c), afirmar também os passos intermediários: um registro de estados via `subscribe` sem A no meio, nenhum `/auth/me` com o token antigo, e `getToken()`. Na "Implementação", registrar a prova de mutação: com o `if` do passo 2 removido, os casos (a) a (c) falham. Reclassificar o (d) como "executor". | aceito → Solução 5 (`holdNextRead` no lugar de `holdRead`/`openReads`), Plano de testes (linha "Passo 2" com estados intermediários, linha "Executor" com o antigo (d), parágrafo "Prova de mutação do passo 2"), Divisão (commit 2), Arquivos (`memory-session.ts`) |
| 2   | média | **O `storage` do jsdom sai num `setTimeout` real do Node, não no timer da janela.** O `setTimeout` do `Storage-impl.js` é o do módulo, fora do relógio falso do Jest. Com relógio falso, o `advanceTimersByTimeAsync` não entrega o evento. Com relógio real, a espera fixa de 10 ms (`afterStorageEvents`) cobre o evento, mas não a cadeia assíncrona do store (`pendingCleanup`, `read`, `enter`, `/auth/me` rejeitado). Os casos de integração e o da ligação do app ficam sujeitos a corrida e podem falhar de vez em quando.                                                                                                                                                                                                                                                                                                                                                                                                                              | `Storage-impl.js:74,81,89`; `session-storage.web.test.ts:17`                                                                                                                         | Nos dois arquivos web, declarar relógio real (`jest.useRealTimers()` no `beforeEach`). Esperar por **condição**: um `waitForState(store, pred)` com limite, ou o `waitFor` da Testing Library, em vez de um tempo fixo. No controle positivo, a ordem garante o resultado: primeiro esperar o `iframe` ouvir e só depois afirmar que a principal não ouviu, porque o `forEach` entrega a todas as janelas na mesma volta.                                                                                                                                                                                                        | aceito → Solução 7 ("Relógio e espera", "Controle positivo"), Plano de testes (linhas web com espera por condição e ordem), STACK.md (Solução 8)                                                                                                                     |
| 3   | média | **O `sessionStore` do app vaza entre os casos de `tab-sync.web.test.ts`.** O singleton é criado na importação do módulo. O `hydrate` dele é memoizado e assina o `window` real, e ele não entra no `openStores`. Os casos 12c e "adoção real" do mesmo arquivo escrevem pelo `iframe` e também acordam o singleton, que passa a ler, apagar o `"x"` ou adotar B e chamar o `expo/fetch` falso. O resultado depende da ordem dos casos, e o caso da ligação só pode rodar uma vez por arquivo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `session-store.ts:326-333`; seção 7, "Ligação do app"; seção 5 (`openStores` só no `createTestStore`)                                                                                | Pôr a ligação do app num arquivo próprio (`session-store.web.test.ts`) com um único caso e com `sessionStore.dispose()`, `localStorage.clear()` e remoção do `iframe` no `afterEach`. Outra opção é carregá-la com `jest.isolateModules`. Assim o `jest.mock("expo/fetch")` também fica restrito a esse arquivo.                                                                                                                                                                                                                                                                                                                 | aceito → Solução 7 ("Ligação do app" em `session-store.web.test.ts`; `tab-sync.web.test.ts` não importa o singleton), Arquivos (arquivo novo), Plano de testes                                                                                                       |
| 4   | média | **O commit 3 só fica verde se levar o `dispose` do store falso.** O tipo `SessionStore` ganha `dispose()` no commit 3, e o `auth-context.test.tsx` monta um `SessionStore` literal. A tabela "Arquivos" lista a mudança, mas a lista de commits não a põe em nenhum. Se ela ficar para depois, o `tsc` do commit 3 fica vermelho.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `auth-context.test.tsx:25`; "Divisão", commit 3; "Arquivos"                                                                                                                          | Nomear o `auth-context.test.tsx` no commit 3. Rodar `pnpm check` em cada commit antes do push (`git rebase --exec "pnpm check"`) e registrar isso na "Implementação".                                                                                                                                                                                                                                                                                                                                                                                                                                                            | aceito → Divisão (commit 3 nomeia `auth-context.test.tsx`; `git rebase --exec "pnpm check"` em cada commit), Objetivo ("em cada commit"), Arquivos                                                                                                                   |
| 5   | baixa | **A sondagem do `iframe` foi feita num caso só.** O jsdom nunca tira a janela de `windowsInSameOrigin`, e remover o `iframe` só a fecha (`close()`). Cada caso seguinte entrega `storage` também às janelas fechadas dos casos anteriores. É provavelmente inofensivo, mas ninguém provou isso com o `afterEach` de remoção que o plano propõe.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `HTMLFrameElement-impl.js:150` (só `push`), `:231-240` (`_detach` → `close()`)                                                                                                       | Na implementação, sondar dois casos seguidos com criação e remoção, e registrar o resultado. Se aparecer erro ou ruído, criar um `iframe` por arquivo (`beforeAll`/`afterAll`).                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → Solução 7 ("Sondagem de dois casos seguidos"), Plano de testes (linha de sondagem)                                                                                                                                                                          |
| 6   | baixa | **A conferência da decisão 7 não tem arquivo para listar.** Não existe nenhum `*.test.web.ts(x)`, então o `--listTests` não prova que o novo `testMatch` casa com esse nome.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | seção 7, "Nomes de teste web"; `ls src/features/auth`                                                                                                                                | Criar um arquivo de sondagem temporário, rodar os dois `--listTests`, apagar o arquivo e registrar a saída na "Implementação".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | aceito → Solução 7 ("Nomes de teste web", sondagem `probe.test.web.ts`), Plano de testes                                                                                                                                                                             |
| 7   | baixa | **O `it.each(Object.keys(authUserSchema.shape))` do passo 5 precisa de um valor alternativo válido para cada campo.** Se for um mapa solto, um campo novo no schema quebra em tempo de execução com um valor inválido, e o `serializeSession` lança, em vez de a falha apontar o que falta.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Plano de testes, linha do "Passo 5"                                                                                                                                                  | Tipar as alternativas como `Record<keyof AuthUser, AuthUser[keyof AuthUser]>` (ou `{ [K in keyof AuthUser]: AuthUser[K] }`), para o `tsc` exigir o campo novo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | aceito → Plano de testes (linha "Passo 5" com `{ [K in keyof AuthUser]: AuthUser[K] }`)                                                                                                                                                                              |

## Decisões do usuário

- 2026-12-04 (herdada do 0009): aprovação antecipada do usuário (2026-12-04) de todos os portões (A a
  D) para concluir o MVP; PRs de até ~1.300 linhas, divididos com número novo quando passarem disso.
  Os itens de "Em aberto" são os padrões escolhidos, menos o item 1 (`[A CONFIRMAR]`), que continua
  do usuário com o padrão "não recarregar".
- 2026-12-06: plano escrito a partir do "Contrato para o 0013" do 0012 (itens A a J), sem rediscutir
  as decisões dele, mais os itens "depois" da auditoria do 0012 destinados a este plano (controle
  positivo com segunda janela; `holdRead`/`readsInFlight`/`maxReadsInFlight` exercitados; reler o
  mesmo token não aborta o escopo; nomes `*.test.web.ts` fora dos dois projetos; `canRun` que
  lança). Padrões novos: Em aberto 2 a 7.
- 2026-12-06 (consolidação; decisões do orquestrador sob a aprovação antecipada do usuário
  (2026-12-04)):
  - Só duas lentes (security-privacy e testability) rodaram no 0013, porque o mesmo desenho já tinha
    sido revisado pelas seis lentes no 0012.
  - Todos os achados aceitos (11 de 11). security-privacy 1 (média): a guarda exige todos os nomes
    de `LOCAL_DATA_CLEANERS`, de qualquer escopo, inclusive `session`. security-privacy 2 e 3:
    `endedToken` gravado também pelo `endSession`, só com token não nulo, com testes do `endSession`
    e do "Sair" bem-sucedido. security-privacy 4: `refreshUser` em toda adoção do passo 4 (muda o Em
    aberto 2). testability 1 (alta): `holdNextRead()` no lugar do `holdRead`, estados
    intermediários afirmados e prova de mutação do passo 2. testability 2 a 4: relógio real e espera
    por condição nos arquivos web, ordem no controle positivo; ligação do app em arquivo próprio
    com `dispose`, limpeza e remoção do `iframe`; `auth-context.test.tsx` no commit 3 e `pnpm check`
    em cada commit. testability 5 a 7: aceitos como recomendados.
  - Tamanho reestimado: ~1.080 linhas (~1.300 com o desvio do 0012). **Plano B aplicado**: os testes
    de rota vão num PR empilhado (`feat/tab-sync-routes`) do mesmo plano; o `docs/MVP.md` registra
    os dois PRs na linha 0013, sem renumerar. Status → `aprovado`.
- 2026-12-06 (implementação; decisão do orquestrador sob a aprovação antecipada do usuário
  (2026-12-04), que substitui o plano B da "Divisão"): **um PR só** (um plano = um PR). Os testes de
  rota de `app-root.test.tsx` entram como o último commit de código desta mesma branch
  (`feat/tab-sync`), não num PR empilhado; não existe `feat/tab-sync-routes`. Por isso o
  `docs/MVP.md` **não** ganha "(dois PRs …)" na linha 0013. Parar e reportar só se o total real
  passasse claramente de ~1.500 linhas de código e testes (ficou em ~1.210, ver "Implementação").

## Implementação

Feito em 2026-12-06 na branch `feat/tab-sync` (sobre `feat/web-tab-sync`), **sem commit** (o
orquestrador commita). Um PR só, por decisão do orquestrador (ver "Decisões do usuário"): os testes de
rota entram como o commit 5 desta branch.

**Commits** (estado de cada um salvo à parte e verificado; ver "Comandos"):

| #   | Mensagem                                                                      | Arquivos                                                                                                                    | Linhas (+/−) |
| --- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | `fix(mobile): treat a throwing canRun as not allowed in the coalesced runner` | `coalesced-runner.ts`, `coalesced-runner.test.ts`                                                                           | +64 / −4     |
| 2   | `test(mobile): let the session fakes play another tab`                        | `src/test/memory-session.ts`                                                                                                | +95 / −19    |
| 3   | `feat(mobile): sync the session between browser tabs`                         | `session-store.ts`, `render-with-auth.tsx`, `auth-context.test.tsx`, `local-data-coverage.test.ts`, `session-store.test.ts` | +702 / −16   |
| 4   | `test(mobile): prove the tab sync with real browser events`                   | `apps/mobile/package.json`, `session-storage.web.test.ts`, `tab-sync.web.test.ts`, `session-store.web.test.ts` (novo)       | +253 / −2    |
| 5   | `test(mobile): cover account changes from another tab in the routes`          | `src/navigation/app-root.test.tsx`                                                                                          | +98          |
| 6   | `docs: describe the tab sync between browser tabs`                            | `docs/STACK.md`, este plano                                                                                                 | docs         |

Total de código e testes: **~1.210 linhas acrescentadas** (~150 de código, ~1.060 de testes e fakes),
contra ~1.080 estimadas (+12%); abaixo do limite de ~1.500 do orquestrador.

**O que foi feito, por decisão:**

- **1 (store):** `tabSync?` nas opções, `dispose()` no tipo, `transitionsInFlight`, `inTransition`
  em `signIn`/`logout`/`endSession` (os públicos chamam `signInOnce`/`logoutOnce`/`endSessionOnce`)
  e no `hydrateOnce().catch(...)` inteiro; assinatura única no `hydrate` dentro de `try`; o
  `sessionStore` do app passa `tabSync` de `./tab-sync`.
- **2:** `applyStoredSession` com os passos 2 a 5, `refreshUser` em toda adoção e `sameUser` pelo
  `serializeSession`; comentário da adoção apontando `ADOPTION_REVIEWED_CLEANERS` e o 0016.
- **3:** `refreshUser` relê antes de gravar (leitura que rejeita: não grava; token guardado
  diferente: `runner.request()`); `endedToken` gravado no `logout` (logo depois de capturar o
  token) e no `endSession` (antes do `leave`), só com token não nulo.
- **4:** `ADOPTION_REVIEWED_CLEANERS` com `session` e `account-owner` e o caso "every device cleaner
  needs a review of the tab adoption (plan 0013)" (todos os nomes, sem filtro de escopo).
- **5:** `memorySession(initial, { tabs: true })` (sobrecarga: sem a opção o tipo é o de antes) com
  `tabSync`, `listenerCount()`, `otherTab.write/clear/notify`; `holdNextRead()` no lugar de
  `holdRead`/`openReads`. `createTestStore({ tabs })` e `openStores` com `dispose` no `afterEach`,
  antes de responder os pedidos abertos; o mesmo no `setup()` de `session-store.test.ts` (que ganhou
  também `tabSync` e `installMarker` opcionais, para os casos do `subscribe` que lança e do
  `clearIfReinstalled` que rejeita).
- **6:** `allowed()` no executor, usado no `resume` e no `while`; JSDoc atualizado.
- **7:** `testMatch` do `web` com os dois nomes; controle positivo com `iframe`; integração com o
  store em `tab-sync.web.test.ts` (12c e adoção real); ligação do app em `session-store.web.test.ts`
  (só o `jest.mock("expo/fetch")` foi preciso, nenhum outro mock).
- **8:** `docs/STACK.md` ("App", "Sessão no aparelho", `session-store`, "Limpeza local", "Rotas",
  "Testes").

**Prova de mutação do passo 2** (pedida pela testability 1): com o `if (generation !== startedAt ||
transitionsInFlight > 0) { runner.request(); return; }` removido de `applyStoredSession`, falham
**exatamente** os três casos e nada mais (3 failed, 63 passed em `session-store.test.ts`):

```
● tab sync (plan 0013) › step 2: a re-read older than a local transition is dropped › (a) signIn(B) in the middle → B, never A again
● tab sync (plan 0013) › step 2: a re-read older than a local transition is dropped › (b) logout in the middle → signedOut, never C
● tab sync (plan 0013) › step 2: a re-read older than a local transition is dropped › (c) endSession in the middle → session_expired stays, never C
```

Mutações extras, feitas pelo mesmo caminho (código restaurado depois de cada uma):

| Mutação                                                    | Casos que falham                                                                   |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `endedToken = token` sem o `if (token !== null)` no logout | "a later logout that captures no token keeps the guard of the earlier one"         |
| `endSession` sem gravar o `endedToken`                     | "a 401 whose session cleanup fails, then a re-read → still session_expired"        |
| `refreshUser` sem o `if (stored?.token !== token)`         | os dois casos do contrato C (sair e entrar B em silêncio)                          |
| adoção sem o `void refreshUser()`                          | os quatro casos do passo 4 (inclusive a variante `pageshow`)                       |
| executor com `canRun()` em vez de `allowed()`              | os dois casos novos de `coalesced-runner.test.ts`                                  |
| `sessionStore` do app sem a linha `tabSync`                | o caso de `session-store.web.test.ts`                                              |
| store de `tab-sync.web.test.ts` com `tabSync: null`        | os dois casos de integração                                                        |
| `console.warn` inserido num caso de rota                   | o `afterEach` do `describe("another tab (plan 0013)")` (o espião de logs funciona) |

**Sondagens:**

- **`iframe` em dois casos seguidos** (testability 5): rodada com dois casos temporários em
  `session-storage.web.test.ts`, cada um criando um `iframe`, gravando a chave de sessão na janela
  principal e removendo o `iframe` no `afterEach`. Nenhum erro no console e nenhum evento vindo das
  janelas fechadas. Ruído encontrado, de outra origem: o `window.localStorage.clear()` do
  `beforeEach` dispara `storage` com `key: null` num timer do Node, e o `iframe` criado logo depois
  (no mesmo tique) também o recebe. Por isso o controle positivo ignora `key: null` e os arquivos
  web continuam com um `iframe` por caso (sem `beforeAll`). Os casos da sondagem foram apagados.
- **Nomes de teste web** (decisão 7), com a sondagem `src/features/auth/probe.test.web.ts` criada e
  apagada:

  ```
  $ jest --selectProjects web --listTests
  src/features/auth/tab-sync.web.test.ts
  src/features/auth/session-store.web.test.ts
  src/features/auth/probe.test.web.ts
  src/features/auth/session-storage.web.test.ts
  $ jest --selectProjects native --listTests | grep -E "web|probe"
  src/components/form-screen-web.test.tsx
  ```

  O `native` lista 20 arquivos, nenhum `*.web.test.*` nem `*.test.web.*` (o `form-screen-web.test.tsx`
  é um teste nativo, com hífen).

**Comandos e resultado:**

- Cada estado intermediário (commits 1 a 5), montado a partir do `HEAD` com os arquivos salvos de
  cada commit, passou em `pnpm lint`, `tsc --noEmit` do app e nos dois projetos jest, um de cada vez
  (no lugar do `git rebase --exec "pnpm check"`, que o orquestrador roda depois de commitar):

  | Estado | `native`              | `web`               |
  | ------ | --------------------- | ------------------- |
  | 1      | 20 suítes, 236 testes | 2 suítes, 21 testes |
  | 2      | 20 suítes, 236 testes | 2 suítes, 21 testes |
  | 3      | 20 suítes, 269 testes | 2 suítes, 21 testes |
  | 4      | 20 suítes, 269 testes | 3 suítes, 24 testes |
  | 5      | 20 suítes, 274 testes | 3 suítes, 24 testes |

- Árvore final: `pnpm format` (nenhuma correção) e `pnpm check` verde (lint; typecheck; `shared` 83
  testes, API 222, app `native` 274 e `web` 24). Banco não tocado (sem `db:migrate`/`test:db`). O
  Postgres já estava ligado e não foi mexido; nenhum dev server subiu.

**Desvios do plano:**

1. **Um PR só** em vez do plano B (decisão do orquestrador): os commits 6 e 7 do PR 2 viraram o
   commit 5 (rotas) desta branch, e o de docs passou a ser o 6. O `docs/MVP.md` não muda (a linha
   0013 já descreve o plano; a menção "dois PRs" não se aplica).
2. **Casos (b) e (c) do passo 2 com o valor antigo C, não A:** com o `endedToken`, o token de A já é
   recusado depois do `logout`/`endSession` da própria aba, então uma releitura antiga com A não
   provaria o passo 2 (a mutação passaria). Os dois casos usam uma sessão C gravada pela outra aba
   sem aviso antes da releitura segurada; a afirmação "nenhum `/auth/me` com o token antigo" vale
   para C. O caso (a) usa A, como no plano.
3. **Caso "captura `null`" do contrato G:** reproduzido com um segundo `logout` já em `signedOut`
   (também captura `null`), em vez de encaixar um `endSession` entre o `await pendingCleanup` e a
   captura; a guarda provada é a mesma (`if (token !== null)`, confirmada pela mutação).
4. **`createTestStore` sempre cria o fake com `{ tabs: true }`** e só liga o `tabSync` ao store com
   `tabs: true`: o `otherTab` existe em todo teste de tela, mas sem `tabs` o store não ouve.
5. **Executor:** o caso conta também os eventos durante a releitura segurada (três avisos durante o
   `signIn` → uma releitura; dois durante ela → mais uma; `maxReadsInFlight() === 1`).
6. **`waitFor` da Testing Library de React Native** nos arquivos web, só como espera (sem desenhar
   nada), como a seção 7 permite; o `STACK.md` registra.

**Depois da auditoria (2026-12-06):** aplicados os itens "agora" 2 e 3. Item 2: cabeçalho
("Branch"), "Divisão" (um PR só; o plano B ficou como nota histórica) e "Arquivos" (`docs/MVP.md`
não muda; tabela do PR 2 juntada a este PR) acertados. Item 3: no `docs/STACK.md`, a frase dos
testes `web` agora diz que a Testing Library de React Native não desenha ali e que o `waitFor`
entra só como espera; a frase dos `404` de rotas por id virou contrato para o 0016 em diante. O
item 1 (roteiro manual J) continua com o usuário. Arquivos no commit 6.

**Pendente (não automatizável aqui):** o roteiro manual do item J (1 a 6, Chrome, Safari e
Firefox), inclusive a recomendação sobre o Em aberto 1 no fim do roteiro 2 e a conferência do
quadro vivo de A no roteiro 4. "Testes manuais" continua vazio até alguém rodar.

## Auditoria

Auditado em 2026-12-06 sobre a árvore de trabalho de `feat/tab-sync` (diff contra o `HEAD`, sem
commit). Verificado aqui: `tsc --noEmit` do app e `pnpm lint` verdes; `native` 20 suítes / 274
testes; `web` 3 suítes / 24 testes, **rodado 8 vezes seguidas sem falha** (sondagem de
intermitência). Banco não tocado, nenhum dev server.

### Completude

**Contrato do 0012 (A a J):**

| Item                    | Situação                                                 | Evidência                                                                                                                                                                                                                      |
| ----------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Ligação              | feito                                                    | `tabSync?`, `transitionsInFlight`, `inTransition` em `signIn`/`logout`/`endSession` e no `hydrateOnce().catch(...)` inteiro; assinatura única antes do `inTransition`, num `try`; `dispose()`; `sessionStore` passa `tabSync`. |
| B. `applyStoredSession` | feito (B4 mais estrito, Em aberto 2)                     | passos 1 a 5 como no plano; `sameUser` por `serializeSession`; comentário da adoção cita `ADOPTION_REVIEWED_CLEANERS` e o 0016.                                                                                                |
| C. `refreshUser` relê   | feito                                                    | releitura com `try`, nova conferência de `generation`/token, `runner.request()` se o token guardado mudou; `setState` e `write` no mesmo tique.                                                                                |
| D. Sair sem aviso       | feito                                                    | `leave(null)` no passo 3; teste de rota "the other tab signs out → the login, without a notice".                                                                                                                               |
| E. Histórico            | sem código (como previsto); **critério manual pendente** | teste de rota cobre `/`, `canGoBack()` falso e `draftRenders`; "voltar/avançar" só no roteiro 2.                                                                                                                               |
| F. Última ação vence    | feito                                                    | caso do store e caso de rota (login de B segurado, C adotado, B vence).                                                                                                                                                        |
| G. `endedToken`         | feito (estendido ao `401`)                               | gravado no `logout` e no `endSession`, só não nulo; quatro casos; mutações registradas.                                                                                                                                        |
| H. Fakes                | feito                                                    | `memorySession(_, { tabs: true })`, `otherTab`, `holdNextRead`, `openStores` + `dispose` no `afterEach` dos dois lugares.                                                                                                      |
| I. Casos de teste       | feito (adaptados às decisões 2 e testability 1)          | todos os casos das tabelas do "Plano de testes" existem com o nome esperado; o "sem `/auth/me` se o `user.id` não mudou" foi substituído pela decisão 2, de propósito.                                                         |
| J. Roteiro manual       | **não feito**                                            | "Testes manuais" vazio; é o critério de aceite do Objetivo e pode bloquear (item E, roteiro 4).                                                                                                                                |

**Itens "depois" da auditoria do 0012:** controle positivo com segunda janela (feito, com a ordem
presença → ausência); `holdRead`/`readsInFlight`/`maxReadsInFlight` exercitados (`holdNextRead` e o
caso do executor); reler o mesmo token não aborta o escopo (feito, com o `401` do escopo ainda
encerrando); `*.test.web.ts` (feito, sondagem registrada); `canRun` que lança (feito, dois casos).

**Prova de mutação conferida (amostra):** removi o `if (generation !== startedAt ||
transitionsInFlight > 0)` inteiro e rodei `session-store.test.ts`: falham exatamente (a), (b) e (c)
(3 failed, 63 passed), como a "Implementação" diz. Arquivo restaurado e conferido por `shasum`.
**Achado extra:** removendo **só** a metade `|| transitionsInFlight > 0` (ficando `if (generation
!== startedAt)`), `session-store.test.ts` e `app-root.test.tsx` passam inteiros (84/84). Ver Edge
case 1.

**Feito fora do plano:** `setup()` de `session-store.test.ts` ganhou `tabSync` e `installMarker`
opcionais (registrado); `createTestStore` cria sempre o fake com abas (desvio 4); o caso do executor
conta também os eventos durante a releitura segurada (desvio 5). Nada de código de produção fora do
plano.

**Planejado e não feito:** roteiro manual (J) e a recomendação do Em aberto 1; `docs/MVP.md` (não
se aplica mais, desvio 1). Cabeçalho do plano ("Branch" ainda cita `feat/tab-sync-routes`) e a
seção "Divisão" ("Plano B aplicado", tabela de dois PRs) contradizem a decisão de implementação; a
tabela "Arquivos" ainda lista o `docs/MVP.md`.

**Desvios 2 a 6, julgados:**

- **2 (C no lugar de A em (b)/(c)):** correto e necessário. Com o `endedToken`, A já seria recusado
  pelo passo 4, então uma leitura antiga com A passaria mesmo sem o passo 2. Com C, a mutação
  falha (conferido acima).
- **3 (captura `null` por um segundo `logout`):** aceitável. Exercita a mesma linha (`if (token !==
  null)`) e a mutação dela falha; perde-se só o encaixe exato com o `endSession` entre o `await
  pendingCleanup` e a captura, que não muda a lógica.
- **4 (`createTestStore` sempre com `{ tabs: true }`):** inofensivo. O store só ouve com `tabs:
  true`; o `otherTab` existir em todo teste de tela não muda nenhum comportamento.
- **5 (executor conta eventos durante a releitura):** acréscimo útil, prova o "uma em andamento e
  uma na fila" com o store real.
- **6 (`waitFor` da RNTL nos testes web):** funciona e é estável (8 rodadas), mas contradiz a frase
  do `STACK.md` "No `web` só entram testes **sem** a Testing Library de React Native". A frase
  precisa dizer "sem desenhar com ela; o `waitFor` serve como espera".

**Docs:** `STACK.md` acompanhou bem (sessão, limpeza, rotas, testes). Dois ajustes: a contradição do
desvio 6, e "Rotas de recurso por id respondem `404` à conta errada e a tela trata" está escrito como
fato presente, mas é contrato para o 0016 em diante (não existe rota assim hoje).

### Edge cases

1. **Metade `transitionsInFlight > 0` do passo 2 sem teste (sobrevive à mutação).** Com as
   transições de hoje ela é quase inalcançável: `signIn` e `endSession` incrementam a `generation`
   na hora; o `logout` só incrementa depois do `await pendingCleanup`, mas a releitura também
   espera o mesmo `pendingCleanup` **antes** de ler e foi registrada primeiro, então acorda primeiro,
   e o `logout` troca o token antes de a leitura voltar. Se um dia uma transição nova demorar a
   trocar o token, sem essa metade a releitura adotaria C no meio de um "Sair" de A, e o `logout`
   capturaria **C** (encerra C na API e deixa o token de A sem revogar: regra 4/5.1). Hoje: **trata**
   (defesa em profundidade), sem prova. Para depois: um comentário no `if` explicando o caso, ou um
   teste com uma transição fictícia.
2. **Releitura antiga contra o `refreshUser` da mesma aba (passo 5).** O `refreshUser` não é
   transição e não muda a `generation`. Se a leitura da releitura capturar o `user` antigo e o
   `refreshUser` fizer `setState(user novo)` + `write` antes de ela continuar, o passo 5 volta o
   estado para o `user` antigo (mesma conta, mesmo token) até o próximo aviso. No web a leitura é
   síncrona dentro de uma promessa e as duas cadeias teriam de se intercalar nas mesmas microtarefas:
   teórico. Efeito: **falha de forma segura** (nunca outra conta; no pior caso `emailVerified` volta
   a `false` e a próxima abertura corrige).
3. **Nativo deixou de ser "nada muda".** O executor existe sempre, e o `refreshUser` agora lê o
   SecureStore antes de gravar. O `readValid` nativo **apaga a chave e devolve `null`** se o
   `getItemAsync` lançar; o `refreshUser` vê token diferente, chama `runner.request()`, o
   `applyStoredSession` lê `null` e faz `leave(null)`: o motorista sai em silêncio, sem aviso. Antes
   do 0013 o `refreshUser` regravava a sessão (curava a chave). O caso exige uma falha do keystore
   segundos depois de um `hydrate` que leu bem, e com o `/auth/me` respondido (com rede): raro.
   **Falha de forma segura** (sai, não vaza), mas contradiz "Nada muda no celular" e o "inofensivo"
   da Solução 3. Para depois: registrar no `STACK.md`, ou ler de novo só com `tabSync` presente.
4. **`dispose()` não é terminal.** Ele tira o ouvinte e esvazia a fila, mas um `refreshUser` que
   termine depois ainda pode chamar `runner.request()`, e a releitura roda num store "descartado";
   um `hydrate()` chamado depois de um `dispose()` que veio antes do primeiro `hydrate` assinaria de
   novo. Hoje os dois `afterEach` respondem os pedidos abertos com erro de rede (o `refreshUser`
   volta antes da releitura), então **não acontece nos testes**; o app nunca chama `dispose`. Sem
   ouvinte depois do `dispose` (conferido no teste "hydrate twice subscribes once…" e no
   `removeEventListener` do `tab-sync.web.ts`). Para depois: um `disposed` que torne `request` e
   `hydrate` inertes.
5. **Intermitência nos testes web.** Relógio real no `beforeEach`, espera por condição (`waitFor` e
   `waitForState` com 1 s), `iframe` por caso removido no `afterEach`, `localStorage.clear()` no
   início e no fim; o ruído `key: null` do `clear()` é filtrado no controle positivo; 8 rodadas
   verdes. Risco residual: a ausência final de `session-store.web.test.ts` ("continua entrado depois
   da rejeição", 10 ms fixos) **passa vazia** numa máquina lenta, porque o estado já era `signedIn`
   antes: é um falso verde possível, não uma intermitência. Aceitável; a mutação "sair no erro de
   rede" seria pega só quando os 10 ms bastam.
6. **Várias abas e rajadas.** Cada aviso vira no máximo uma releitura em andamento e uma na fila
   (provado). Um login numa aba gera um `/auth/me` em cada outra aba (Em aberto 2, aceito). Não há
   ping-pong: o passo 5 não grava, e o `refreshUser` grava o mesmo valor nas outras abas (o
   navegador não avisa valor igual). **Trata.**
7. **Ordem de eventos durante transições** (`signIn`, `logout`, `hydrate`, `endSession`): adiadas
   até o fim e relidas uma vez (casos de "local transitions go first" e passo 2). **Trata.**
8. **Sem rede:** adoção continua entrada com o `/auth/me` falhando (unit e web com o `sessionStore`
   real). **Trata** (regra 10).
9. **`storage` com `key: null`** (outra aba ou o usuário limpa o armazenamento do site): o
   `tab-sync.web.ts` aceita `null`, a releitura lê `null` e sai sem aviso. **Trata.**
10. **Token encerrado reaparecendo** (`logout_incomplete`, `401` com limpeza falhando, escrita
    atrasada de outra aba, `pageshow`): **trata** em memória. Depois de recarregar a página o
    `endedToken` some e o `hydrate` volta a entrar com o token morto até o primeiro `401`; é o
    comportamento do 0010 (fora do escopo do 0013), sem rede fica entrado com token morto (regra 3,
    risco já aceito no contrato G).
11. **Dados nulos / formato:** `"x"` na chave → `readValid` apaga e todas as abas saem (web real,
    12c). **Trata.** `sameUser` só recebe `user` validado (API ou `parseStoredSession`), então o
    `serializeSession` não lança ali.
12. **Logs (regra 13):** nenhum `console.*` novo no código; o espião de logs das rotas tem mutação
    registrada; as mensagens de `waitForState` só levam o `status`. **Trata.**
13. **Fuso horário, limites numéricos, idempotência de API:** não se aplicam (nenhum tempo, número
    ou escrita na API nova). `endSession` continua idempotente (dois `401` limpam uma vez).

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                | Agora ou depois                                                                                                                             |
| ------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 8    | (1) Roteiro manual J nos três navegadores, com o critério do item E (estado de A com B é bloqueio) e a checagem do quadro vivo de A no `pageshow` (roteiro 4). (2) Decidir o comportamento nativo do edge case 3 (aceitar e registrar, ou reler só com `tabSync`). (3) Edge case 2, teórico.                                                                                                       | (1) **agora**, antes do merge: é o critério de aceite e pode mandar o plano de volta. (2) e (3) depois: falham de forma segura e são raros. |
| Modelagem / design              | 9    | Executor e releitura alcançáveis no nativo pelo `refreshUser` (edge 3); `dispose()` não terminal (edge 4).                                                                                                                                                                                                                                                                                         | Depois: só testes chamam `dispose`, e o nativo só cai nisso com falha do keystore.                                                          |
| Legibilidade                    | 9    | Um comentário no `if` do passo 2 explicando por que a metade `transitionsInFlight > 0` existe (edge 1), já que nenhum teste a mostra.                                                                                                                                                                                                                                                              | Depois: não muda comportamento.                                                                                                             |
| Testes                          | 8    | (1) Metade `transitionsInFlight > 0` sobrevive à mutação (edge 1): teste com uma transição que demora a trocar o token, ou registro de que é defesa em profundidade. (2) Ausência de 10 ms em `session-store.web.test.ts` pode passar vazia (edge 5). (3) Nenhum teste de `refreshUser` terminando depois do `dispose`. (4) Roteiro manual pendente.                                               | (4) **agora** (é o mesmo item da corretude). (1) a (3) depois: a lógica está certa e a prova de mutação pedida pelo plano passou.           |
| Escalabilidade                  | 9    | Um `/auth/me` por aba por login em outra aba; sem deduplicação entre abas (sem `navigator.locks`, decisão 2 do 0012).                                                                                                                                                                                                                                                                              | Depois: custo pequeno, decisão já aceita.                                                                                                   |
| Segurança / privacidade         | 9    | Confirmar à mão que o `pageshow` não mostra quadro vivo de A (roteiro 4) e o critério do item E; edge 3 sai sem aviso no nativo (seguro).                                                                                                                                                                                                                                                          | Roteiro **agora** (mesmo item); o resto depois.                                                                                             |
| Manutenibilidade                | 9    | `ADOPTION_REVIEWED_CLEANERS` e os fakes deixam o próximo plano seguro; falta só o `disposed` (edge 4) e o `otherTabWindow`/`waitForState` duplicados em três arquivos web (poderiam ir para `src/test/`).                                                                                                                                                                                          | Depois: três cópias pequenas, sem divergência hoje.                                                                                         |
| Documentação                    | 7    | (1) Cabeçalho ("Branch" cita `feat/tab-sync-routes`), "Divisão" ("Plano B aplicado", dois PRs) e "Arquivos" (`docs/MVP.md`) contradizem a decisão de um PR só. (2) `STACK.md`: "No `web` só entram testes sem a Testing Library" contra o `waitFor` usado (desvio 6). (3) `STACK.md`: a frase dos `404` de rotas por id está no presente, mas é contrato para o 0016+. (4) "Testes manuais" vazio. | (1) a (3) **agora**: baratos e enganam quem lê o PR. (4) agora, com o roteiro.                                                              |

**Itens "agora":**

1. Rodar o roteiro manual J (1 a 6) em Chrome, Safari e Firefox e registrar em "Testes manuais"
   sem nenhum valor de sessão, com a recomendação do Em aberto 1 (roteiro 2) e a checagem do quadro
   vivo de A (roteiro 4). Depende do usuário; bloqueia o merge, não a abertura do PR.
2. Acertar o plano: linha "Branch" e "Divisão" (um PR só, sem `feat/tab-sync-routes`), e a linha do
   `docs/MVP.md` em "Arquivos" (não muda, desvio 1).
3. Acertar o `STACK.md`: a frase dos testes `web` sem a RNTL (o `waitFor` entra só como espera) e a
   frase dos `404` de rotas por id como contrato futuro, não fato presente.

## Testes manuais

(O que foi testado à mão e o resultado. Nenhum valor de `rastreio.session` copiado aqui.)
