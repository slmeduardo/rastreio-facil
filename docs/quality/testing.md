# Testes

| O quê                                                  | Ferramenta                                | Comando                                   |
| ------------------------------------------------------ | ----------------------------------------- | ----------------------------------------- |
| Regras e contratos (`packages/shared`) e API sem banco | Vitest, `*.test.ts` e `*.spec.ts`         | `pnpm test`                               |
| Regras no banco e rotas da API                         | Vitest com Postgres, `*.int-spec.ts`      | `pnpm db:up` e `pnpm test:db`             |
| Telas e lógica do app                                  | jest-expo e Testing Library, `*.test.tsx` | `pnpm test`                               |
| Código do app que só existe na web                     | jest-expo/web, `*.web.test.ts`            | `pnpm --filter @rastreio/mobile test:web` |

Um critério de aceite é provado citando o ID dele no nome do teste: `it("AC-09.1 refuses …")`. Ver
[Definição de Pronto](definition-of-done.md).

## Banco de teste

O `pnpm test:db` usa `postgres://rastreio:rastreio@localhost:5432/rastreio_test` e não lê o `.env`. O banco
`rastreio_test` é recriado a cada execução. `TEST_DATABASE_URL` é opcional e só pode mudar a porta ou a
credencial: com outro host que não seja local (`localhost`, `127.0.0.1` ou `[::1]`) ou outro banco que não
`rastreio_test`, os testes se recusam a rodar. Rode um `test:db` por vez.

## Testes da API com limite de tentativas

**Testes com limite de tentativas:** toda chamada a rota limitada usa `inject` de
`test/auth-fixtures.ts`, que dá a cada requisição um IP único (`uniqueIp()`, /64 aleatório em
`2001:db8::/32`): os arquivos de integração rodam em paralelo e dividem os contadores. O `afterAll`
do `app.routes.int-spec.ts`, do `auth.int-spec.ts`, do `password-reset.int-spec.ts` e do
`email-verification.int-spec.ts` falha se existir linha de `login_ip`/`signup_ip`/`reset_request_ip`/
`reset_confirm_ip`/`verify_confirm_ip` do IP padrão do `inject` (`127.0.0.1`). Todo teste HTTP com mais de 18 logins ou cadastros roda **em
sequência** (`for … await`): em paralelo, o `hashLimiter` (2 + 16 por worker) responderia `503`. A
concorrência do limite é provada no `ThrottleService`, que não calcula hash. Prazos de
`auth_throttles` são lidos e movidos pelo banco (`throttleRow`, `ageThrottle`, `seedThrottle`).

## Testes do app

**Testes:** jest-expo para todo o app, inclusive a lógica pura (um runner por pacote); Vitest
continua no `shared` e na API. `jest.setup.ts` define `EXPO_PUBLIC_API_URL`. Dois projetos jest
em `apps/mobile/package.json`, rodados **um de cada vez** (`pnpm test` roda `native` e depois
`web`; `pnpm test:web` só o `web`; 8 GB de RAM): `native` (preset `jest-expo`, iOS) com tudo menos
`*.web.test.ts(x)`, e `web` (preset `jest-expo/web`, jsdom com `StorageEvent`,
`PageTransitionEvent`, `window` e armazenamento do navegador de verdade) só com
`src/**/*.web.test.ts(x)` e `src/**/*.test.web.ts(x)` (os dois nomes; o `native` não casa com o
segundo). Nos testes `web` o relógio é real (`jest.useRealTimers()` no `beforeEach`: o jsdom
dispara o `storage` num timer do próprio Node, fora do relógio falso) e a espera é por
**condição** (`waitFor` ou um `waitForState(store, predicado)` com limite de 1 s); uma espera fixa
curta só antes de afirmar uma **ausência**, e depois de uma presença esperada. Exceção: o
`link-token.web.test.ts` usa timers falsos, porque o jsdom dispara o `popstate` e o `hashchange`
de uma navegação de fragmento num `setTimeout(0)` da janela (`jest.advanceTimersByTime(0)`), e
ouve o `popstate` pelo `browserHistoryAdapter` do roteador (caminho interno, de propósito). A **outra aba** é
um `iframe` sem `src`: outra janela da mesma origem, com o mesmo armazenamento e o `storage` das
escritas da principal (e vice-versa); criado por caso e removido no `afterEach`. No `web` a
Testing Library de React Native **não desenha nada** (ela não desenha sobre o `react-native-web`
no jsdom: "Text strings must be rendered within a `<Text>`"); o `waitFor` dela entra só como
espera. No `native`, os arquivos `.web.ts(x)` são importados pelo caminho explícito: o
`form-screen.web.tsx` tem `form-screen-web.test.tsx` (sem DOM, o caso do Safari sem
`requestSubmit`); o `<form>` de verdade só tem teste manual. Fakes de sessão em memória
(`memorySession` com falhas, escrita segurada, `holdNextRead()` que segura só a próxima leitura e
responde com o valor de quando ela começou, e contadores de leituras; `memoryOwner`) num arquivo
só: `src/test/memory-session.ts`. Com `{ tabs: true }` ganha a **outra aba** em memória:
`tabSync`, `listenerCount()` e `otherTab.write/clear/notify` (muda a memória sem passar pelo
`storage` desta aba e avisa, como o navegador; mesmo valor não avisa; `{ notify: false }` adia
até `notify()`, que também faz o papel do `pageshow`). Telas pelas rotas de verdade:
`src/test/render-with-auth.tsx` (`createTestStore` em memória com `fetch` roteirizado, e
`{ tabs: true }` para ouvir a outra aba; o `afterEach` faz `dispose` de todos os stores criados;
`renderWithAuth` com `<AppRoot store>` como `_layout` no `renderRouter`; `routes` acrescenta rotas
de teste, como componente ou como módulo `{ default, unstable_settings }`, para um grupo com
`anchor`). O `renderRouter` liga
timers falsos: os testes esperam com `flush()`/`advance(ms)`, chamam o store de fora da tela com
`fromOutside()`, e o `afterEach` volta aos timers reais. Telas de link: `src/test/link-capture.ts`
(`captureLink(path, token)` sobre o `linkTokens` do app, dentro de `act`; importar o arquivo
registra o `afterEach` que esquece os tokens, porque o `linkTokens` sobrevive entre os testes).
Primeiro plano: `src/test/app-state.ts` (`captureAppState()`, chamado antes de renderizar: limpa
o mock do `AppState.addEventListener` do preset, já que o projeto não tem `clearMocks`, e devolve
`emit(state)` e o `remove` de cada assinatura). Releituras são medidas **pela diferença**: o
`hydrate` já manda um `GET /auth/me`, então o teste guarda `n` antes do gatilho, espera `n + 1` e
responde o último pedido (um `script` feito antes do gatilho não prova nada). Uma regra de direção
no `entry.test.ts`: nenhum arquivo de `src/api/` importa de `src/links/` (0017).
