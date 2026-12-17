# 0009 — Contas (app): base das telas (URL da API, cliente tipado, sessão no aparelho)

- **Status:** commitado
- **Branch:** feat/account-screens (empilhada sobre `feat/account-deletion`; o PR aponta para ela até o
  0008 entrar na `main`).
- **Regras:** 3 (um papel por conta; login livre), 11 (limite de tentativas: o cliente entrega o
  `Retry-After` e não repete sozinho), 2.6 e 13 (nenhum dado pessoal guardado ou logado sem motivo;
  apagar do aparelho ao sair ou excluir; parar a coleta de localização de quem saiu), 10 (estrada sem
  internet: os dados do rastreio não se perdem quando a sessão vence), 12 ("criptografados em trânsito":
  `https` fora de dev), 1 (embarcador no site, motorista no app). Contratos de tela já escritos no 0003
  (Em aberto 9: token no `expo-secure-store` e no `localStorage`), 0004 (`429`/`503` com `Retry-After`,
  sem repetir sozinho), 0005/0006 (contrato das telas com token no fragmento), 0007 (`Retry-After`
  exposto pelo CORS), 0008 (decisão 10: `clearLocalUserData()`, `401` × `403`) e na STACK.md
  ("Autenticação").

## Objetivo

Primeira de quatro partes das telas de conta (ver "Divisão"). Este PR **não desenha tela nova**: ele
entrega, testada, a base que decide como o motorista e o embarcador vão viver as telas dos planos 0010 a 0012. As decisões de usabilidade ficam presas em código e testes aqui, uma vez só:

- **Quem entrou continua entrado**, no celular e no navegador: a sessão fica guardada no aparelho
  (Keychain/Keystore no nativo, `localStorage` no web) e é lida **antes** de desenhar a primeira tela,
  então o login nunca pisca antes da tela inicial. Se o armazenamento do aparelho falhar, o app abre no
  login, nunca numa splash eterna.
- **Sem internet, o motorista não é jogado para fora.** Abrindo sem sinal, ele continua entrado com os
  dados da última vez; só sai quando a API disser que a sessão acabou (`401`). Isso importa para o
  rastreio offline (0015–0017).
- **Sessão vencida não apaga o trabalho do motorista.** Um `401` (senha trocada por link em outro
  aparelho, sessão de 180 dias) apaga só a credencial; os pontos ainda não enviados e as fotos do canhoto
  (0015/0017) ficam e são retomados quando **a mesma conta** entrar de novo (regra 10). Outra conta
  entrando no mesmo aparelho nunca vê nem envia os dados da anterior.
- **"Sair" sai na hora:** o aparelho é limpo antes de qualquer espera de rede; fechar o app logo depois
  não deixa ninguém entrado. Se o aparelho não conseguir apagar a sessão, a tela diz.
- **O limite de tentativas (regra 11) chega às telas com o tempo do `Retry-After`;** o app **nunca**
  repete um pedido sozinho (repetir na troca de turno gastaria as vagas de todos no mesmo IP, achado 2
  do 0004). Os textos ("Muitas tentativas. Tente de novo em 12 minutos.") entram no 0010 com o primeiro
  formulário (ver "Divisão").
- **Sair e excluir apagam do aparelho tudo o que é da conta, e param quem ainda coleta** (a localização
  em segundo plano do 0015), por uma função só, `clearLocalUserData()`, à qual cada plano futuro
  acrescenta a sua linha; um teste falha se um plano guardar dado no aparelho sem acrescentá-la.
- **O site do embarcador usa sempre os contratos atuais do `shared`**, sem depender de um `dist/`
  compilado (hoje o `pnpm web` lê o `dist/`, que pode estar velho).

Como saberemos: `pnpm check` passa com os testes de lógica e de componente (jest-expo + Testing
Library) listados no "Plano de testes"; à mão, `pnpm web` abre a tela atual com `packages/shared/dist`
apagado, o app e o `expo export` recusam `EXPO_PUBLIC_API_URL` inválida, e os testes de aparelho
(tela bloqueada, reinstalação no iOS) passam (Testes manuais).

## Fora de escopo

- **Telas.** Rotas protegidas, login, sair e cadastro: **0010**. Esqueci a senha, nova senha
  (`/reset-password#token=…`) e confirmar e-mail (`/verify-email#token=…`): **0011**. Minha conta
  (pedido de verificação) e excluir conta: **0012**. Os contratos que elas seguem estão nas decisões 10 a
  12, para os próximos planos não decidirem de novo.
- **Mensagens pt-BR dos erros, erros por campo e `formatRetryAfter`:** movidos para o **0010** na
  consolidação (o PR passaria de ~1.300 linhas; ver "Divisão"). O contrato deles continua decidido aqui
  (decisões 5 e 6), para o 0010 só implementar.
- **`src/test/render-with-auth.tsx`:** também no 0010, junto com a primeira tela que o usa. Os testes
  deste PR montam o provedor direto.
- **`@expo/ui`**: entra no 0010 (decisão 10).
- **React Query / cache de consultas:** não entra (decisão 3; Em aberto 2). O 0013 reavalia com as
  listas de cargas.
- **Deep link / universal link** para abrir os links do e-mail direto no app nativo: 0021 (lojas).
- **Sair de todos os aparelhos, lista de sessões:** fora do MVP (0003).
- **CSP e headers do servidor estático do site** (`Referrer-Policy`, HSTS): aplicados no deploy; este PR
  só registra a CSP completa nos pré-requisitos do deploy do `docs/MVP.md` (Em aberto 3).
- **Captura do token do fragmento e `src/entry.ts`:** 0011 (decisão 11 define o contrato).
- **Cookie `HttpOnly` no web:** não entra; condição para reabrir no Em aberto 3.

## Divisão

O escopo pedido (linha 0009 antiga do `docs/MVP.md`: cadastro, login, esqueci a senha, nova senha,
confirmar e-mail, minha conta e excluir conta) soma **~4.100 linhas** estimadas depois da revisão, três
vezes o teto de ~1.300 por PR. Dividido em quatro planos, cada um um PR, empilhados nesta ordem:

| Plano    | Entrega                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Estimativa |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0009** | **Este plano.** `EXPO_PUBLIC_API_URL` (validada no app e no build); condição `browser` no `shared`; `OPAQUE_TOKEN_PATTERN` no `shared`; cliente da API (`fetch` tipado pelos schemas do `shared`, `redirect: "error"`, `401` comparando o token enviado); `parseRetryAfter`; sessão no aparelho (`expo-secure-store` com config plugin, marcador de instalação no iOS, `localStorage`); `clearLocalUserData()` com escopos e paradas; `session-store` fora do React e `AuthProvider` ligado ao layout raiz com a splash. CSP nos pré-requisitos do deploy. Renumeração dos planos nos docs e comentários.                                    | ~1.350     |
| 0010     | Mensagens pt-BR de todos os `ApiErrorCode` (`messageForError`), erros por campo e `formatRetryAfter` (decisões 4 a 6, movidos do 0009); `render-with-auth`; grupos `(auth)`/`(app)` com `Stack.Protected`; componentes de formulário e `useSubmit` (decisão 10); login; tela inicial por papel com "Sair" (sincroniza abas no web; mostra a falha de apagar a sessão); cadastro com papel (`Picker` do `@expo/ui`), aceite dos termos (`Checkbox` do `@expo/ui`, tela de termos provisória com `CURRENT_TERMS_VERSION`) e `409 email_taken` com caminhos para entrar ou recuperar a senha; links "Criar conta" e "Esqueci a senha" no login. | ~1.300     |
| 0011     | Links do e-mail, com o contrato do fragmento (decisão 11): `src/entry.ts` capturando o token antes do `expo-router/entry`; esqueci a senha (`202` sempre igual); `/reset-password` (senha nova, sessão nova no `200` pelo `signIn` que troca de conta com limpeza, `429` como "link inválido ou muitas tentativas", `503` mantém o link); `/verify-email` (aviso "Só confirme se foi você…" antes do botão, `204` relê `/auth/me` se entrado); `public/index.html` com `Referrer-Policy: no-referrer`; validação da CSP com `expo export -p web`; caminhos dos links movidos para o `shared`.                                                | ~800       |
| 0012     | Minha conta (`List` do `@expo/ui`: e-mail, papel, situação da verificação); "Enviar link de confirmação" só para motorista (`202`); excluir conta (texto do contrato antes da senha, `403` "Senha incorreta.", `409 active_load` com texto e ação por papel e `loadStatus` da decisão 7 do 0008, `401` depois do envio como "provavelmente excluída", `204` → `endSession("account_deleted")` com limpeza de escopo `account`; decisão 12).                                                                                                                                                                                                  | ~650       |

A ordem segue o uso: sem a base, nenhuma tela; sem login e cadastro, nada a recuperar; minha conta e a
exclusão dependem dos três. A exclusão (exigência das lojas) chega antes de qualquer envio às lojas
(0021). A revisão de segurança acrescentou ~450 linhas a este PR (escopos de limpeza, `session-store`,
comparação de token, marcador de instalação, teste de guarda); para ficar no teto, o grupo coeso
"textos que as telas mostram" (mensagens, erros por campo, `formatRetryAfter`, ~220 linhas com testes)
e o helper de teste das telas (~45) foram para o 0010, que tem o primeiro formulário. Se o 0010 passar
do teto ao ser planejado, o corte dele é o cadastro (vira plano próprio, com renumeração).

**Renumeração** (já aplicada em `docs/MVP.md`, "Ordem dos planos"): Pix 0010 → **0013**, código 0011 →
**0014**, rastreio no app 0012 → **0015**, pontos e mapa 0013 → **0016**, canhoto 0014 → **0017**,
fechamento 0015 → **0018**, carteira 0016 → **0019**, rotinas 0017 → **0020**, termos e lojas 0018 →
**0021**. Este PR atualiza os números na STACK.md e nos comentários do código (lista em "Arquivos"); os
planos 0001–0008, já commitados, não são editados (vale a tabela do MVP, como nas renumerações
anteriores). As migrations commitadas não mudam. A linha 0010 do MVP ganha "mensagens de erro"; a linha
0009 perde.

Este PR em **três commits** para a revisão:

1. `feat(mobile): add the typed API client and validate the API URL` — env (app e `app.config.ts`),
   condição `browser`, `OPAQUE_TOKEN_PATTERN`, cliente, `parseRetryAfter`, setup do Jest, e seus testes.
2. `feat(mobile): keep the session on the device and expose the auth state` — config plugin do
   `expo-secure-store`, armazenamento, marcador de instalação, `clearLocalUserData` com o teste de
   guarda, `session-store`, `AuthProvider`, layout raiz com a splash, e seus testes.
3. `docs: renumber plans after splitting the account screens` — STACK.md (seção nova "App"), CSP nos
   pré-requisitos do deploy (`docs/MVP.md`) e comentários com número de plano.

## Solução

### 1. URL da API: `EXPO_PUBLIC_API_URL`

- `src/config/parse-api-base-url.ts`: função pura `parseApiBaseUrl(raw, { isDev })`, sem import de React
  Native (o `app.config.ts` a importa no Node):
  - obrigatória; `new URL(raw).origin === raw` (só origem, sem caminho nem `/` no fim; mesma regra do
    `APP_URL` da API, STACK.md "Link com o token no fragmento");
  - `https:` obrigatório quando `isDev` é falso: regra 12. Em dev, `http:` é aceito
    (`http://localhost:3000` no web; no celular, o IP da rede local, porque a API já escuta em
    `0.0.0.0`).
  - inválida → `throw new Error("EXPO_PUBLIC_API_URL must be an origin like http://localhost:3000")`.
- `src/config/api-url.ts`: `API_BASE_URL = parseApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, { isDev:
__DEV__ })`, lida **estaticamente** (o Expo só embute a variável escrita assim, na hora do bundle;
  skill expo-data-fetching). Inválida → erro no carregamento do módulo: tela vermelha em dev.
- **Validação no build** (achado 13): o `app.config.ts` chama o mesmo `parseApiBaseUrl` com `isDev:
process.env.NODE_ENV !== "production"` (o `expo export` e o EAS de produção rodam com `production`; o
  `expo start` com `development`). Um `expo export -p web` com o `.env.local` de dev (`http://`) falha o
  build em vez de publicar um site quebrado. Só o `AuthProvider` padrão importa `API_BASE_URL`; o
  provedor aceita `baseUrl` por prop (testes).
- `apps/mobile/.env.example` (commitado) com `EXPO_PUBLIC_API_URL=http://localhost:3000` e a instrução
  de copiar para `.env.local` (já ignorado: `.env*.local`). Builds EAS recebem o valor pelo `env` de cada
  perfil no `eas.json` quando a URL de produção existir (deploy).
- Tipo em `src/config/env.d.ts` (`NodeJS.ProcessEnv`, `EXPO_PUBLIC_API_URL?: string`). Não é segredo
  (vai no bundle); nenhuma outra variável `EXPO_PUBLIC_`.
- **Jest** (achado 11): `apps/mobile/jest.setup.ts` em `jest.setupFiles` define
  `process.env.EXPO_PUBLIC_API_URL = "http://localhost:3000"`, para que qualquer teste que importe o
  provedor padrão (0010–0012) não quebre no carregamento.

### 2. `shared` no web: condição `browser`

`packages/shared/package.json` exporta `react-native` → `src/index.ts` (Metro nativo) e `default` →
`dist/` (Node). O Metro do **web** usa só a condição `browser` (`@expo/metro-config`:
`unstable_conditionsByPlatform.web = ["browser"]`), então hoje o `pnpm web` cai no `default` e lê o
`dist/`: sem `pnpm build` antes, ou com um `dist/` velho, o site do embarcador valida com contratos
antigos, sem erro nenhum. Acrescentar `"browser": "./src/index.ts"` logo depois de `react-native`. O
Node (API, Vitest) não usa `browser`, e o TypeScript do app já lê `src/` por `customConditions:
["react-native"]`. STACK.md, "Como o `shared` é consumido": "Metro (app nativo e web) usa as condições
`react-native`/`browser` e lê `src/*.ts`".

### 2b. Formato do token opaco no `shared` (achado 10)

Em `packages/shared/src/auth.ts`: `OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/` e `opaqueTokenSchema`
(32 bytes aleatórios em base64url, o formato das sessões em `apps/api/src/auth/session-token.ts` e dos
links do e-mail). `EMAIL_TOKEN_PATTERN`/`emailTokenSchema` passam a ser aliases de compatibilidade
(mesmo valor, usados pela API) e `authResponseSchema.token` passa a `opaqueTokenSchema`. O cliente
valida a resposta do login por esse schema, e o `storedSessionSchema` usa o mesmo: um token fora do
formato falha **na gravação** (o `signIn` devolve erro), nunca só na próxima abertura. A API só emite
tokens nesse formato, então o contrato não muda para ela (teste no `shared`).

### 3. Cliente da API (`src/api/client.ts`)

Sem axios (skill expo-data-fetching) e sem React Query (Em aberto 2): `fetch` com um invólucro pequeno,
tipado pelos schemas do `shared`.

```ts
export type ClientError =
  | { kind: "api"; status: number; error: ApiError; retryAfterSeconds: number | null }
  | { kind: "network" } // no connection, DNS, CORS refused, redirect, 15 s timeout
  | { kind: "unexpected"; status: number }; // body outside the contract, never shown raw

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ClientError };

createApiClient({ baseUrl, fetch, getToken, onSessionExpired, timeoutMs = 15_000 }).request<T>({
  method, path, body?, response, // z.ZodType<T> | null (null = 202/204 without body)
  auth, // boolean | { token: string }: true sends the current token; an object sends that token
  sessionExpiry = "end", // "end" | "return" (decision 3, 401)
});
// onSessionExpired(sentToken: string): void
```

- **Resultado, não exceção:** a tela faz `switch` no `kind` e no `code`, e o TypeScript obriga a tratar
  o erro.
- `fetch` injetado (padrão: `fetch` de `expo/fetch`, preferência da skill; no web é o do navegador),
  com um tipo mínimo `FetchLike` (`status`, `headers.get`, `text()`): os testes passam um falso, sem
  mock global.
- `Content-Type: application/json` **só quando há corpo**: a API responde `415` a corpo sem esse tipo
  (STACK.md), e o `POST /auth/logout` vai sem corpo e sem o header. `Authorization: Bearer <token>` só
  com `auth` e token presente. `auth: { token }` existe para o `logout` (decisão 8), que manda o token
  já apagado do aparelho.
- **`redirect: "error"`** em todo pedido (achado 12): um `307/308` de proxy mal configurado não reenvia
  a senha para outro destino; vira `network`. A API nunca redireciona.
- Sucesso: com `response: null`, nenhum `JSON.parse`; senão `text()` → `JSON.parse` →
  `response.safeParse`. Falhou → `unexpected` (protege a tela de um proxy que devolve HTML).
- Erro: corpo validado por `apiErrorSchema` (estrito); fora dele → `unexpected`. `Retry-After` lido em
  todo erro por `parseRetryAfter` (decisão 4).
- **`401` só derruba a sessão quando é desta sessão** (achado 3): `status === 401`, `code ===
"unauthorized"`, a requisição levou token e `sessionExpiry === "end"` → `onSessionExpired(sentToken)`
  com o token **enviado**, e devolve o erro. Quem decide se ainda é a sessão atual é o `session-store`
  (decisão 8). O `401 invalid_credentials` do login não derruba nada. O 0012 usa `sessionExpiry:
"return"` no `POST /auth/account/delete`, onde um `401` depois do envio significa "provavelmente
  excluída" (0008, edge "resposta `204` perdida") e tem texto próprio; o `logout` também usa `"return"`.
  `403` nunca derruba (0008: senha errada na exclusão é `403` para não deslogar).
- Timeout de 15 s com `AbortController` → `network`. **Nenhuma repetição automática** (decisão 4).
- **Nada de dado pessoal em log** (2.6, 13): o cliente não loga corpo, token, e-mail nem o objeto do
  erro. Não há log no cliente.

Rotas em `src/api/auth-api.ts`, uma função por rota, com os schemas do `shared`: `login`
(`loginRequestSchema` → `authResponseSchema`), `me` (`meResponseSchema`), `logout(token)` (sem corpo,
`null`, `auth: { token }`, `sessionExpiry: "return"`). Os planos 0010–0012 acrescentam as suas
(`signup`, `requestPasswordReset`, `confirmPasswordReset`, `requestEmailVerification`,
`confirmEmailVerification`, `deleteAccount`).

### 4. `429` e `503`: `Retry-After` sem insistir (`src/api/retry-after.ts`)

- **Neste PR:** `parseRetryAfter(header, nowMs)`: inteiro de segundos ≥ 0 (o que a API manda, 0004
  decisão 6) ou data HTTP convertida pelo relógio do aparelho; outro valor → `null`. O header chega ao JS
  do web porque o 0007 o expõe (`exposedHeaders: ["Retry-After"]`).
- **No 0010** (mesmo arquivo): `formatRetryAfter(seconds)`: `null` → "daqui a pouco"; `≤ 60` → "em 1
  minuto"; `< 3600` → "em N minutos" (arredonda para cima); `≥ 3600` → "em N horas" (para cima). As
  janelas da regra 11 vão até 60 min.
- **Contrato para as telas** (decisão 10): `429` → "Muitas tentativas. Tente de novo em 12 minutos." e o
  botão de enviar fica desligado até `agora + Retry-After`; `503 service_unavailable` (`Retry-After: 1`,
  fila do hash cheia) → "O serviço está ocupado. Tente de novo em alguns segundos.", botão desligado por
  1 s. **Nenhuma repetição automática**, nem no `503`: o achado 2 do 0004 mostrou que repetir sozinho
  numa rajada gasta vagas do `login_ip` e leva a `429`.

### 5. Mensagens pt-BR (`src/api/error-messages.ts`) — implementadas no 0010

Contrato decidido aqui; arquivo e testes no 0010.
`messageForError(error: ClientError, overrides?: Partial<Record<ApiErrorCode, string>>): string`, com um
`switch` exaustivo no `code` (`never` no `default`): um código novo no `shared` (o 0013 e o 0014
acrescentam os seus) quebra o typecheck do app até ganhar texto.

| Código / tipo                                                     | Texto padrão                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `invalid_body`                                                    | "Confira os campos destacados." (os campos vêm de `fields`, decisão 6)                      |
| `email_taken`                                                     | "Este e-mail já tem uma conta." (o 0010 acrescenta os caminhos para entrar ou recuperar)    |
| `terms_outdated`                                                  | "Os termos de uso mudaram. Atualize o app (ou recarregue a página) para ver a versão nova." |
| `invalid_credentials`                                             | "E-mail ou senha incorretos." (o 0012 troca por "Senha incorreta." na exclusão)             |
| `unauthorized`                                                    | "Sua sessão terminou. Entre de novo."                                                       |
| `forbidden`                                                       | "Esta ação não está disponível para o seu tipo de conta."                                   |
| `too_many_attempts`                                               | "Muitas tentativas. Tente de novo {em N minutos}." (o 0011 troca nos links, decisão 11)     |
| `invalid_token`                                                   | "Este link não vale mais: já foi usado, venceu ou veio incompleto. Peça um novo."           |
| `service_unavailable`                                             | "O serviço está ocupado. Tente de novo em alguns segundos."                                 |
| `active_load`                                                     | "Você tem uma carga em andamento." (o 0012 usa o texto por papel e `loadStatus`)            |
| `not_found`, `payload_too_large`, `bad_request`, `internal_error` | "Algo deu errado do nosso lado. Tente de novo."                                             |
| `network`                                                         | "Não foi possível falar com o servidor. Confira a internet e tente de novo."                |
| `unexpected`                                                      | "Algo deu errado do nosso lado. Tente de novo."                                             |

O texto não revela se um e-mail tem conta além do que a API já revela (`email_taken` no cadastro, 0003
Em aberto 7).

### 6. Erros por campo, antes de enviar (`src/api/field-errors.ts`) — implementados no 0010

As telas validam com o **mesmo schema** que a API usa (`loginRequestSchema.safeParse` etc.); erro →
mensagem embaixo do campo e **nenhuma requisição** (não gasta tentativa da regra 11).
`fieldErrorsFrom(issues)` devolve `Partial<Record<"email" | "password" | "token", string>>` pelo
`path[0]` e o tipo da issue: e-mail → "Digite um e-mail válido."; senha vazia → "Digite a senha.";
`too_small`/`too_big` da senha → "A senha precisa ter de 8 a 128 caracteres." (números lidos de
`PASSWORD_MIN_LENGTH`/`PASSWORD_MAX_LENGTH`); `token` → "Este link veio incompleto. Copie o link inteiro
do e-mail ou peça um novo." (0011). `fieldErrorsFromApi(fields)` faz o mesmo para um `400
invalid_body` da API (app e API fora de sincronia), com a mensagem padrão de cada campo.

### 7. Sessão no aparelho (`src/features/auth/session-storage.ts` e `.web.ts`)

Decisão do 0003 (Em aberto 9), confirmada aqui:

- Um item só, chave `rastreio.session`, valor JSON `{ token, user }` validado por
  `storedSessionSchema` (`token` = `opaqueTokenSchema`, decisão 2b; `user` = `authUserSchema`) **na
  gravação e na leitura** (achado 10): `write()` com sessão fora do schema rejeita e não grava.
  Corrompido ou fora do schema na leitura → apagado e tratado como "sem sessão". O `user` guardado
  (`id`, e-mail, papel, verificado) é o que permite abrir offline (Objetivo) e saber de quem são os dados
  de escopo `account` (decisão 9); é dado pessoal e sai no `clearLocalUserData()`.
- **Nativo (`session-storage.ts`):** `expo-secure-store`, instalado com `npx expo install
expo-secure-store` em `apps/mobile` (versão da SDK 58), com `keychainAccessible:
SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`: o envio de pontos em segundo plano (0015) precisa
  ler o token com a tela bloqueada, e `THIS_DEVICE_ONLY` impede que o token siga num backup restaurado
  em outro aparelho.
- **Config plugin** (achado 5): `app.config.ts` ganha `["expo-secure-store", { faceIDPermission: false,
configureAndroidBackup: true }]` na lista `plugins` (o `npx expo install` não escreve num
  `app.config.ts`). `faceIDPermission: false` evita o `NSFaceIDUsageDescription` em inglês de uma
  biometria que o app não usa (revisão das lojas); `configureAndroidBackup: true` exclui o arquivo
  cifrado do backup automático do Android (restaurado sem a chave do Keystore, a leitura falharia). O
  Expo Go já inclui o módulo; o _development build_ precisa ser refeito (`eas build --profile
development`) porque o módulo nativo e o plugin são novos.
- **Leitura que lança** (achado 5): `read()` envolve `getItemAsync` em `try/catch` (Keystore
  invalidado, restauração de backup): erro → `deleteItemAsync` (também em `try`) e `null`. A hidratação
  termina sempre (`signedOut`), nunca fica em `loading`. `write()` e `clear()` propagam a falha (quem
  chama decide: `signIn` devolve erro; `clearLocalUserData` reporta).
- **Reinstalação no iOS** (achado 5): o Keychain sobrevive à desinstalação, então reinstalar abriria
  entrado na conta anterior. Marcador de instalação `rastreio.installed` no `expo-sqlite/kv-store`
  (`expo-sqlite` já instalado; fica no sandbox do app e some na desinstalação). Na hidratação nativa:
  marcador ausente → `clear()` do armazenamento seguro, depois grava o marcador; só então lê. Falha ao
  ler o marcador → segue sem apagar (não desloga a cada abertura por um erro do SQLite; risco residual
  registrado em Em aberto 10). No Android a desinstalação já apaga o Keystore; o marcador roda igual
  (inofensivo). No web não há marcador.
- **Web (`session-storage.web.ts`):** `localStorage` (persistente: o embarcador volta no dia seguinte
  entrado), com o risco de XSS registrado no 0003. Mitigação no app: nenhum script de terceiros e nenhum
  HTML vindo do servidor (`dangerouslySetInnerHTML`, `WebView` com HTML); CSP completa nos
  pré-requisitos do deploy (Em aberto 3). `localStorage` que lança (modo privado, cota) → mesmo
  tratamento do nativo. A sincronização entre abas (evento `storage`) é do 0010, junto com "Sair".
- Interface `SessionStorage` (`read(): Promise<StoredSession | null>`, `write(session)`, `clear()`),
  resolvida pela extensão de plataforma do Metro (fora de `app/`, onde a skill do Expo Router proíbe
  extensões). O `session-store` recebe a implementação na criação (padrão: a da plataforma), para os
  testes usarem uma em memória.

### 8. Estado de autenticação: `session-store` fora do React e `AuthProvider`

Achado 8: o envio de pontos do 0015 roda numa tarefa do `expo-task-manager`, fora da árvore React e com
o app fechado, e precisa do mesmo token, do mesmo cliente e do mesmo caminho de "sessão expirada". Por
isso o dono da sessão é um módulo comum, e o React só o observa.

`src/features/auth/session-store.ts`:

```ts
type AuthState =
  | { status: "loading" }
  | { status: "signedOut"; notice: "session_expired" | null } // 0012 adds "account_deleted"
  | { status: "signedIn"; user: AuthUser };

createSessionStore({ storage, cleaners, fetch, baseUrl, installMarker }): SessionStore;
// SessionStore: getState(), subscribe(listener), hydrate(), signIn(response), logout(),
// endSession(notice), refreshUser(), api (the single ApiClient), getToken()
export const sessionStore: SessionStore; // default instance with the platform storage and API_BASE_URL
```

- O token vive numa variável do módulo (`currentToken`), não em `useRef`. O cliente é criado uma vez, com
  `getToken = () => currentToken` e `onSessionExpired = (sent) => { if (sent === currentToken)
endSession("session_expired"); }` (achado 3): um `401` de um pedido feito com um token anterior (o
  `/auth/me` da hidratação que volta depois de um `signIn` novo) não derruba a sessão nova.
- **Hidratação antes de desenhar** (skill expo-data-fetching, "Gate on hydration"): `loading` até
  `hydrate()` terminar (marcador de instalação, depois `read()`). Com sessão guardada → `signedIn` na
  hora, com o `user` guardado; em seguida `GET /auth/me` em segundo plano: `200` atualiza o `user`
  (estado e armazenamento); `401 unauthorized` → `endSession("session_expired")` pelo cliente; rede,
  `5xx` ou `unexpected` → continua entrado (offline). Sem sessão, ou leitura que falhou → `signedOut`.
- **`signIn(response)`** (achado 2): se há sessão guardada (ou em memória) de **outro** `user.id`, roda
  `clearLocalUserData({ scope: "account" })` antes (dados da conta anterior: fila, fotos); mesmo `id`,
  só troca a credencial e os dados `account` ficam (a fila do motorista que entrou de novo depois de um
  `401` é retomada, achado 1). Depois grava `{ token, user }` **antes** de mudar o estado; se gravar
  falhar, devolve erro e não entra (não fica entrado só em memória para sair ao reabrir). Vale para o
  login, o cadastro e o `200` do `/reset-password` do 0011, que abre entrado em outra conta.
- **`endSession(notice)`** (achados 1 e 3): **idempotente** (sem efeito se já `signedOut`). Para
  `"session_expired"`: `clearLocalUserData({ scope: "credential" })`: a sessão guardada sai inteira
  (token e `user`), e os dados `account` ficam com o `accountOwner` (o `user.id` dono deles, decisão 9),
  para o próximo `signIn` comparar. Para `"account_deleted"` (0012): `clearLocalUserData({ scope:
"account" })`, tudo.
- **`logout()`** (achado 4): captura o token, roda `clearLocalUserData({ scope: "account" })`, muda o
  estado para `signedOut` sem aviso, e **só então** manda `POST /auth/logout` com o token capturado
  (`auth: { token }`, `sessionExpiry: "return"`) em segundo plano, resultado ignorado. Fechar o app ou a
  aba durante a espera de rede não deixa nada no aparelho. Sem rede, a sessão na API vence em até 30
  dias sem uso (STACK.md, "Prazos"; Em aberto 5). Se o `clearLocalUserData` reportar falha do cleaner
  `session`, tenta mais uma vez; persistindo, `logout()` devolve `{ ok: false, failed: ["session"] }` e o
  0010 mostra "Não foi possível apagar a sessão deste aparelho. Feche o app e abra de novo." O estado já
  é `signedOut`; se o token ainda estiver no aparelho na próxima abertura, a API responde `401` ao
  `/auth/me` (a sessão foi revogada pelo `POST`, ou vence) e o `endSession` tenta apagar de novo.
- `refreshUser()`: relê `/auth/me` (o 0011 usa depois de confirmar o e-mail).
- `subscribe`/`getState` seguem o contrato do `useSyncExternalStore` (estado imutável, nova referência a
  cada mudança).

`src/features/auth/auth-context.tsx`: `AuthProvider` com `store` por prop (padrão: `sessionStore`)
chama `store.hydrate()` uma vez no efeito de montagem e expõe `useAuth()` = `useSyncExternalStore(
store.subscribe, store.getState)` + as ações e `store.api`. É só a ponte para a UI; a tarefa do 0015 usa
`sessionStore` direto.

- O layout raiz (`src/app/_layout.tsx`) chama `SplashScreen.preventAutoHideAsync()` no módulo, não
  desenha o `Stack` enquanto `loading` e chama `SplashScreen.hideAsync()` ao sair dele. No web não há
  splash; o `localStorage` responde em milissegundos.
- Neste PR o layout raiz só envolve o `Stack` atual com o `AuthProvider` e a splash: a tela inicial
  continua a mesma até o 0010.

### 9. `clearLocalUserData()` (`src/features/auth/local-data.ts`)

Contrato da decisão 10 do 0008 e da linha "Aparelho" do inventário (STACK.md), com os escopos do achado
1 e as paradas do achado 9:

```ts
export type CleanupScope = "credential" | "account";

export type LocalDataCleaner = {
  name: string;
  scope: CleanupScope; // "credential": cleared on every session end; "account": only on logout,
  //                      deletion or sign-in of another user.id
  stop?: () => Promise<void>; // stops whoever keeps writing (0015: background location task)
  clear: () => Promise<void>;
};

export const LOCAL_DATA_CLEANERS: readonly LocalDataCleaner[] = [
  { name: "session", scope: "credential", clear: () => deviceSession.clear() },
  {
    name: "account-owner",
    scope: "account",
    clear: () => accountOwner.clear(),
  },
  // 0015: { name: "tracking-queue", scope: "account", stop: stopLocationTask, clear: ... }
  // 0017: { name: "receipt-photos", scope: "account", clear: ... }
];

export async function clearLocalUserData(options: {
  scope: CleanupScope; // "account" also runs the "credential" cleaners
  cleaners?: readonly LocalDataCleaner[];
}): Promise<{ failed: string[] }>;
```

- **Escopos** (achado 1): `"credential"` roda só os cleaners `credential` (a sessão); `"account"` roda
  todos. Um `401` (`endSession("session_expired")`) apaga a credencial e mantém os dados `account`; sair
  por pedido, excluir a conta e entrar com outro `user.id` apagam tudo (achado 2).
- **Dono dos dados `account`:** `accountOwner` guarda o `user.id` dos dados `account` no aparelho (chave
  `rastreio.account-owner` no mesmo armazenamento da sessão, só o `id`, sem e-mail). Gravado no
  `signIn`; sobrevive ao `endSession("session_expired")`; apagado no escopo `account`. É o que o
  `signIn` compara (decisão 8) quando a sessão já foi apagada por um `401`.
- **Paradas antes de apagar** (achado 9): a função roda **todos os `stop`** dos cleaners do escopo
  (`Promise.allSettled`) e só depois **todos os `clear`**: a tarefa de localização do 0015 para antes de
  a fila ser apagada, e não regrava a fila de quem saiu (regra 13). Neste PR nenhum cleaner tem `stop`;
  o tipo e a ordem já ficam testados com cleaners falsos.
- Lista **estática**, não um registro em tempo de execução: quem revisa o 0015/0017 vê a linha nova num
  lugar só.
- **Não lança** (quem sai não pode ficar preso) e **devolve os nomes que falharam** (achado 4): `{
failed: ["session"] }`. Falha também vira `console.warn("local data cleanup failed: <name>")`, só com o
  nome, nunca o erro (pode conter o caminho do arquivo ou o valor).
- **Teste de guarda** (achado 9, `local-data-coverage.test.ts`): varre `apps/mobile/src/**/*.{ts,tsx}`
  (fora de testes) por imports de `expo-secure-store`, `expo-sqlite`, `expo-file-system`,
  `expo-task-manager` e por `localStorage`, e falha se o arquivo não estiver numa tabela
  `LOCAL_DATA_SOURCES` do teste que liga cada arquivo ao `name` de um cleaner de `LOCAL_DATA_CLEANERS`,
  ou à lista de exceções explícita com o motivo (neste PR: o marcador de instalação, que não guarda dado
  da conta). Quem acrescentar um armazenamento sem cleaner vê o teste vermelho.
- Não há cache de consultas nem rascunho persistido nestes planos: formulários vivem em memória e somem
  com a rota; o `user` em memória some com o estado. Se o 0013 adotar React Query, ganha a linha
  `queryClient.clear()` (escopo `account`).
- STACK.md registra a regra junto ao inventário: todo plano que guarda dado da conta no aparelho
  acrescenta um cleaner com escopo (e `stop` se coleta em segundo plano) e a linha no teste de guarda.

### 10. Contrato para as telas do 0010–0012 (decidido aqui)

- **Rotas e grupos (0010):** `src/app/(auth)/` (`login`, `signup`, `forgot-password`, `terms`) e
  `src/app/(app)/` (`index` = `/`, `account/index`, `account/delete`), arquivos finos que apontam para
  `src/features/*` (STACK.md "Estrutura"; skill expo-router). O layout raiz usa `Stack.Protected
guard={status === "signedIn"}` em volta de `(app)` e `guard={status === "signedOut"}` em volta de
  `(auth)` (o `expo-router` instalado da SDK 58 tem `Protected` com `guard`/`redirectTo`): quem não
  entrou e abre `/` cai em `/login`; quem entrou e abre `/login` cai em `/`. `reset-password.tsx` e
  `verify-email.tsx` ficam **fora** dos grupos (0011): abrem entrado ou não, e nunca são
  redirecionados (o redirecionamento perderia o fragmento).
- **Papel guardado só escolhe a tela** (achado 15): o `role` do `user` guardado (editável à mão no
  `localStorage`) decide qual tela desenhar, nunca uma permissão; autorização é sempre da API (`403
forbidden`).
- **Formulário:** valida com o schema do `shared` antes de enviar (decisão 6); um envio por vez (botão
  `busy`, duplo toque = uma requisição); o que foi digitado fica em todo erro; mensagem por
  `messageForError` em `<Text selectable>` com `accessibilityRole="alert"`; `429`/`503` pela decisão 4.
  Campos com `autoComplete`/`textContentType` (`email`, `current-password`, `new-password`) para o
  gerenciador de senhas funcionar no iOS, no Android e no navegador.
- **"Sair" (0010):** chama `logout()`; com `failed` não vazio mostra o aviso da decisão 8.
- **`@expo/ui`** (skill expo-ui, instalado com `npx expo install @expo/ui react-native-worklets`, peer
  exigido): `Checkbox` (aceite dos termos) e `Picker` segmentado (papel) no 0010; `List`/`ListItem`
  (minha conta) no 0012. Campos de texto e botões de envio ficam no React Native (`TextInput`,
  `Pressable`): o `TextInput` universal usa `useNativeState` + worklets e não documenta
  `autoComplete`/`textContentType`, e o botão precisa de `busy`/`disabled` testáveis. O 0010 começa
  confirmando que o `@expo/ui` desenha no jest-expo; se não, mocka o módulo no setup do Jest, sem trocar
  de componente.
- **Tela inicial por papel e plataforma (0010):** motorista no web → "O rastreio funciona no app do
  celular."; embarcador no nativo → "As telas do embarcador ficam no site." (regra 1; `process.env.EXPO_OS`).

### 11. Contrato do fragmento para o 0011 (`/reset-password`, `/verify-email`)

Itens 1 a 6 do "Contrato das telas com token" da STACK.md, implementados assim:

- `src/features/auth/link-token.ts`: `captureLinkToken(path, env = { location, history })`, função pura
  com o ambiente injetado. Só no web e só se `location.pathname === path`: lê `location.hash` **uma
  vez**, extrai `token` com `new URLSearchParams(hash.slice(1))`, guarda num `Map` em memória e chama
  `history.replaceState(null, "", path)` em seguida. A tela lê com `getLinkToken(path)` e apaga com
  `forgetLinkToken(path)` só depois do sucesso (o `useState` inicial roda duas vezes no `StrictMode`;
  ler e apagar na mesma chamada perderia o token).
- **Entrada própria** (achado 7): `apps/mobile/package.json` passa a `"main": "./src/entry.ts"`, que
  chama `captureLinkTokens()` (os dois caminhos) e **depois** `import "expo-router/entry"` (import
  dinâmico ou `require` após a chamada, para a ordem ser garantida mesmo com o hoisting de `import`). É
  o primeiro código do bundle por construção, sem depender de quando o roteador avalia o `_layout` nem
  reexecutar no Fast Refresh. Teste manual no 0011: abrir `/reset-password#token=…` frio, com e sem
  sessão, e conferir o token capturado e a URL limpa.
- Sem token (link aberto de novo, no nativo, ou cortado) → estado "Este link não vale mais" com o caminho
  para pedir outro (`/forgot-password` ou minha conta), sem chamar a API.
- `POST` só no clique (item 4); `429` nos links → "Link inválido ou muitas tentativas. Tente de novo {em
  N minutos} ou peça um link novo." (lacuna registrada na auditoria do 0006). O `200` do
  `/reset-password` entra pelo `signIn`, que limpa os dados de outra conta (decisão 8).
- `Referrer-Policy: no-referrer` por `public/index.html` (`npx expo customize public/index.html`,
  `web.output: "single"` explícito no `app.config.ts`; o `+html.tsx` só vale para saída estática) e, no
  deploy, pelo header do servidor estático.
- Nenhum script de terceiros no app (item 2); um SDK de erro futuro precisa do `beforeSend` que tira o
  fragmento.

### 12. Contrato da exclusão para o 0012

Decisão 10 do 0008: texto antes da senha; `403` → "Senha incorreta."; `429` pela decisão 4; `409
active_load` → `activeLoadMessage(role, loadStatus)` com a tabela da decisão 7 do 0008 (`switch`
exaustivo em papel × `AccountDeletionBlockingStatus`; motorista com `awaiting_payment`/`paid`, que a API
não manda, cai no texto genérico); `401` com `sessionExpiry: "return"` → `endSession("account_deleted")`
com "Sua conta pode já ter sido excluída. Tente entrar; se não conseguir, a exclusão foi concluída.";
`204` → `endSession("account_deleted")` (escopo `account`: apaga tudo e para a coleta) sem chamar
`/auth/logout`.

### 13. Testes: jest-expo para tudo no app

O `apps/mobile` já usa **jest-expo** (`"test": "jest"`, preset `jest-expo`, Testing Library RN 14), como
diz a STACK.md (Vitest para `shared` e API; jest-expo para o app). A lógica pura do app (URL,
`Retry-After`, cliente, armazenamento, `session-store`) também roda no Jest: um runner por pacote, sem
um segundo config, e o Turbo já roda `test` em todos (Em aberto 6). O preset padrão é iOS; o
`session-storage.web.ts` é importado pelo caminho explícito no teste. `jest.setup.ts` define
`EXPO_PUBLIC_API_URL` (decisão 1). O `session-store` é testado sem React (armazenamento em memória,
`fetch` falso, cleaners falsos); o `AuthProvider` só com um componente sonda (ponte e splash).

## Arquivos

| Arquivo                                                      | Criar / alterar | O quê                                                                                                                                    | Linhas (est.) |
| ------------------------------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `packages/shared/package.json`                               | alterar         | condição `browser` → `./src/index.ts`                                                                                                    | 1             |
| `packages/shared/src/auth.ts`                                | alterar         | `OPAQUE_TOKEN_PATTERN`, `opaqueTokenSchema`; `EMAIL_TOKEN_*` como aliases; `authResponseSchema.token`                                    | 8             |
| `packages/shared/src/auth.test.ts`                           | alterar         | token de 43 caracteres aceito; 42/44 e caractere fora do base64url recusados no `authResponseSchema`                                     | 12            |
| `apps/mobile/package.json`, `pnpm-lock.yaml`                 | alterar         | `expo-secure-store` (via `npx expo install`); `jest.setupFiles`                                                                          | 3 + lock      |
| `apps/mobile/app.config.ts`                                  | alterar         | plugin `expo-secure-store` (`faceIDPermission: false`, `configureAndroidBackup: true`); validação de `EXPO_PUBLIC_API_URL`               | 12            |
| `apps/mobile/jest.setup.ts`                                  | criar           | `EXPO_PUBLIC_API_URL` para os testes                                                                                                     | 3             |
| `apps/mobile/.env.example`                                   | criar           | `EXPO_PUBLIC_API_URL` e como copiar para `.env.local`                                                                                    | 5             |
| `apps/mobile/src/config/env.d.ts`                            | criar           | tipo de `EXPO_PUBLIC_API_URL`                                                                                                            | 8             |
| `apps/mobile/src/config/parse-api-base-url.ts`               | criar           | `parseApiBaseUrl` (puro, usado pelo app e pelo `app.config.ts`)                                                                          | 25            |
| `apps/mobile/src/config/api-url.ts`                          | criar           | `API_BASE_URL`                                                                                                                           | 5             |
| `apps/mobile/src/api/client.ts`                              | criar           | `createApiClient`, `ClientError`, `ApiResult`, `FetchLike`; `redirect: "error"`; `onSessionExpired(sentToken)`                           | 115           |
| `apps/mobile/src/api/auth-api.ts`                            | criar           | `login`, `me`, `logout(token)`                                                                                                           | 25            |
| `apps/mobile/src/api/retry-after.ts`                         | criar           | `parseRetryAfter` (o 0010 acrescenta `formatRetryAfter`)                                                                                 | 18            |
| `apps/mobile/src/features/auth/session-storage.ts`           | criar           | interface, `storedSessionSchema`, nativo com `expo-secure-store` (`try/catch`, validação na gravação), `accountOwner`                    | 60            |
| `apps/mobile/src/features/auth/install-marker.ts`            | criar           | marcador `rastreio.installed` no `expo-sqlite/kv-store` (nativo); `install-marker.web.ts` não faz nada (5)                               | 25            |
| `apps/mobile/src/features/auth/session-storage.web.ts`       | criar           | web com `localStorage`                                                                                                                   | 30            |
| `apps/mobile/src/features/auth/local-data.ts`                | criar           | `LocalDataCleaner` com `scope`/`stop`, `LOCAL_DATA_CLEANERS`, `clearLocalUserData` (paradas antes, devolve `failed`)                     | 45            |
| `apps/mobile/src/features/auth/session-store.ts`             | criar           | `createSessionStore`, `sessionStore`: token, cliente, `hydrate`, `signIn`, `logout`, `endSession`, `refreshUser`, `subscribe`            | 130           |
| `apps/mobile/src/features/auth/auth-context.tsx`             | criar           | `AuthProvider`, `useAuth` (`useSyncExternalStore`)                                                                                       | 40            |
| `apps/mobile/src/app/_layout.tsx`                            | alterar         | `AuthProvider`, splash até hidratar                                                                                                      | 25            |
| `apps/mobile/src/config/parse-api-base-url.test.ts`          | criar           | decisão 1                                                                                                                                | 40            |
| `apps/mobile/src/api/client.test.ts`                         | criar           | decisão 3                                                                                                                                | 165           |
| `apps/mobile/src/api/retry-after.test.ts`                    | criar           | `parseRetryAfter`                                                                                                                        | 20            |
| `apps/mobile/src/features/auth/session-storage.test.ts`      | criar           | nativo (mock de `expo-secure-store`), web (`Storage` falso), marcador de instalação                                                      | 95            |
| `apps/mobile/src/features/auth/local-data.test.ts`           | criar           | decisão 9 (escopos, ordem `stop` → `clear`, `failed`)                                                                                    | 55            |
| `apps/mobile/src/features/auth/local-data-coverage.test.ts`  | criar           | teste de guarda dos armazenamentos                                                                                                       | 50            |
| `apps/mobile/src/features/auth/session-store.test.ts`        | criar           | decisão 8 sem React                                                                                                                      | 175           |
| `apps/mobile/src/features/auth/auth-context.test.tsx`        | criar           | ponte `useSyncExternalStore` e splash                                                                                                    | 55            |
| `docs/STACK.md`                                              | alterar         | seção nova "App" (env, cliente, sessão, `session-store`, escopos de limpeza, contratos 10–12, testes); `shared` no web; números de plano | 80            |
| `docs/MVP.md`                                                | alterar         | renumeração (já aplicada); mensagens movidas para a linha 0010; CSP completa nos pré-requisitos do deploy                                | 8             |
| `apps/api/src/**`, `packages/shared/src/**` (só comentários) | alterar         | 0010→0013, 0011→0014, 0016→0019, 0017→0020, 0018→0021; caminhos dos links "plan 0009" → 0011                                             | 12            |

Total: ~580 de produção (com config), ~670 de testes, ~100 de docs e comentários ≈ **1.350** linhas,
dentro da margem de ~1.300 pedida. Se a implementação passar de ~1.400, o próximo corte coeso é levar o
teste de guarda (`local-data-coverage.test.ts`, ~50) para o 0010, como primeiro commit dele (nenhum
armazenamento novo entra entre os dois PRs).

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                | Teste                         | Tipo       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------- |
| URL da API: `http://localhost:3000` em dev aceita; com caminho, `/` final, vazia, ausente ou inválida → erro com a mensagem; `http:` fora de dev → erro e `https:` aceita (regra 12)                                                                                                                                                                                 | `parse-api-base-url.test.ts`  | unit       |
| Token opaco: 43 caracteres base64url aceito; 42, 44 e `+`/`=` recusados em `authResponseSchema` e `emailTokenSchema`                                                                                                                                                                                                                                                 | `auth.test.ts` (shared)       | unit       |
| Cliente: `Content-Type` só com corpo; `Authorization` só com `auth` e token (atual ou o passado em `auth: { token }`); `redirect: "error"` em todo pedido; sucesso validado pelo schema; `response: null` não chama `JSON.parse`; HTML no lugar de JSON → `unexpected`                                                                                               | `client.test.ts`              | unit       |
| Cliente: erro fora do `apiErrorSchema` (campo extra, código desconhecido) → `unexpected`; `fetch` rejeitado (inclui redirecionamento) → `network`; timeout de 15 s (relógio falso do Jest) → `network` e o `AbortSignal` abortado                                                                                                                                    | `client.test.ts`              | unit       |
| Regra 11: `429` com `Retry-After: 720` → `retryAfterSeconds: 720`; sem header → `null`; `503` com `Retry-After: 1` → `1`; o `fetch` é chamado **uma** vez em cada caso (sem repetição)                                                                                                                                                                               | `client.test.ts`              | unit       |
| `401 unauthorized` com token → `onSessionExpired` uma vez **com o token enviado**; `401 invalid_credentials` sem token → não chamado; `401` com `sessionExpiry: "return"` → não chamado; `403` → não chamado                                                                                                                                                         | `client.test.ts`              | unit       |
| 2.6/13: nenhuma chamada a `console.*` durante sucesso e erro (espiões em `log`/`warn`/`error`), logo nada do corpo, token ou e-mail                                                                                                                                                                                                                                  | `client.test.ts`              | unit       |
| `parseRetryAfter`: `"720"`, `"0"`, data HTTP (relógio fixo), `"-1"`, `"1.5"`, `"abc"`, `null`                                                                                                                                                                                                                                                                        | `retry-after.test.ts`         | unit       |
| Sessão nativa: `write` chama `setItemAsync` com `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; `write` com token fora do formato rejeita sem gravar; `read` de item corrompido ou fora do schema → `null` e `deleteItemAsync`; `getItemAsync` que rejeita → `null` e `deleteItemAsync`; `clear` apaga                                                    | `session-storage.test.ts`     | unit       |
| Sessão web: `write`/`read`/`clear` num `Storage` falso; item corrompido → `null` e removido; `getItem` que lança → `null`                                                                                                                                                                                                                                            | `session-storage.test.ts`     | unit       |
| Marcador de instalação: ausente → sessão apagada e marcador gravado antes da leitura; presente → sessão lida; leitura do marcador que falha → sessão lida, nada apagado                                                                                                                                                                                              | `session-storage.test.ts`     | unit       |
| `clearLocalUserData`: escopo `credential` chama só cleaners `credential`; `account` chama todos; todos os `stop` antes de qualquer `clear` (ordem registrada); um que rejeita não impede os outros, a função resolve com `failed: [name]`; o aviso tem só o nome                                                                                                     | `local-data.test.ts`          | unit       |
| Teste de guarda: todo arquivo de `src/` que importa armazenamento ou `expo-task-manager`, ou usa `localStorage`, está ligado a um cleaner existente ou à lista de exceções; um cleaner citado na tabela existe em `LOCAL_DATA_CLEANERS`                                                                                                                              | `local-data-coverage.test.ts` | unit       |
| Hidratação: sem sessão → `signedOut`; com sessão → `signedIn` com o `user` guardado **antes** de o `/auth/me` responder; `/auth/me` `200` com e-mail verificado atualiza estado e armazenamento; armazenamento que lança → `signedOut`, não `loading`                                                                                                                | `session-store.test.ts`       | unit       |
| Offline: `/auth/me` com erro de rede, `500` ou corpo inesperado → continua `signedIn` e o armazenamento fica                                                                                                                                                                                                                                                         | `session-store.test.ts`       | unit       |
| Sessão expirada (achado 1): `/auth/me` `401 unauthorized` → `signedOut` com `session_expired`, sessão apagada, cleaner `account` falso **intacto** e dono `account` guardado                                                                                                                                                                                         | `session-store.test.ts`       | unit       |
| Corrida (achado 3): `/auth/me` da sessão A segurado, `signIn` de B, o `/auth/me` de A volta `401` → continua `signedIn` como B; dois `401` simultâneos → `endSession` limpa uma vez; `401` do próprio `logout` → `signedOut` **sem** `session_expired`                                                                                                               | `session-store.test.ts`       | unit       |
| Troca de conta (achado 2): dados de A (sessão ou dono `account` após `401`) + `signIn` de B → cleaner `account` falso chamado antes da gravação; `signIn` de A depois de um `401` → cleaner `account` **não** chamado (fila retomada)                                                                                                                                | `session-store.test.ts`       | unit       |
| `logout` (achado 4): com `fetch` que nunca resolve, armazenamento vazio e `signedOut` sem aviso **antes** de o `fetch` resolver; o `POST /auth/logout` leva o token capturado e não tem `Content-Type`; cleaner `account` falso chamado; cleaner `session` que falha duas vezes → `{ ok: false, failed: ["session"] }`                                               | `session-store.test.ts`       | unit       |
| `signIn`: grava e passa a `signedIn`; armazenamento que falha ao gravar → continua `signedOut` e devolve erro                                                                                                                                                                                                                                                        | `session-store.test.ts`       | unit       |
| Ponte React: `useAuth()` reflete as mudanças do store (sonda); splash: em `loading` o layout raiz não desenha o `Stack`; `hideAsync` chamado ao hidratar (mock de `expo-splash-screen`)                                                                                                                                                                              | `auth-context.test.tsx`       | componente |
| Web lê o `shared` da fonte: apagar `packages/shared/dist`, `pnpm web`, a tela inicial abre com o prêmio formatado                                                                                                                                                                                                                                                    | Testes manuais                | manual     |
| `EXPO_PUBLIC_API_URL=http://localhost:3000/` (barra no fim) → `pnpm web` mostra o erro; com o valor certo, abre; `npx expo export -p web` com `http://` → o build falha com a mensagem                                                                                                                                                                               | Testes manuais                | manual     |
| Cliente contra a API real: com `pnpm dev:api` e `pnpm web`, no console do navegador (dev), `login` com conta criada por `curl` devolve `ok: true`; 11 senhas erradas devolvem `retryAfterSeconds` > 0 (prova o `exposedHeaders` do 0007)                                                                                                                             | Testes manuais                | manual     |
| Aparelho (development build refeito): `npx expo prebuild --no-install` mostra o plugin sem `NSFaceIDUsageDescription` e com a regra de backup do Android; sessão gravada, app em segundo plano, tela bloqueada, `SecureStore.getItemAsync` numa tarefa de teste lê o token (`AFTER_FIRST_UNLOCK`); iOS: entrar, desinstalar, reinstalar → abre no estado `signedOut` | Testes manuais                | manual     |

Processos: no máximo `pnpm dev:api` e `pnpm web` ao mesmo tempo; tudo encerrado no fim (8 GB de RAM).

## Em aberto

Padrões escolhidos (o usuário pré-aprovou os portões; cada item pode ser revisto):

1. **Quatro planos** (0009 base; 0010 mensagens, login, sair e cadastro; 0011 links do e-mail; 0012
   minha conta e exclusão) e renumeração do MVP (+3 a partir do Pix). Alternativa: dois PRs de ~1.900
   linhas, acima do teto pedido.
2. **Sem React Query** até o 0012: há uma leitura só (`/auth/me`) e o resto são envios; `fetch` +
   `session-store` bastam, e o "cache de consultas" do contrato do 0008 é só o `user` guardado. O 0013
   decide com as listas de cargas.
3. **Token no `localStorage` no web** (0003, Em aberto 9), com risco de XSS. Mitigações no app (nada de
   script de terceiros nem HTML do servidor) e a **CSP completa** como header do servidor estático,
   registrada neste PR nos pré-requisitos do deploy do `docs/MVP.md` e validada no 0011 com `expo export
-p web`: `default-src 'self'; script-src 'self'; connect-src 'self' <API_ORIGIN>; img-src 'self'
data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
form-action 'self'` (`connect-src` e `img-src` restritos limitam a exfiltração; `'unsafe-inline'` em
   estilos porque o `react-native-web` injeta `<style>`), mais `Referrer-Policy: no-referrer`.
   **Cookie `HttpOnly; Secure; SameSite=Strict`** fica de fora (exige site e API no mesmo site
   registrável, CSRF e um segundo modo de autenticação). Reabrir quando o domínio de produção existir
   com site e API no mesmo domínio, ou quando entrar o primeiro script de terceiros. `[A CONFIRMAR]`
4. **Offline mantém entrado** com o `user` guardado (e-mail incluso) até a API responder `401`. A
   alternativa (sair sem rede) quebraria o rastreio offline do 0015.
5. **"Sair" sem rede** apaga tudo no aparelho na hora; a sessão na API vence em até 30 dias sem uso. Sem
   fila para mandar o logout depois (o token já foi apagado, de propósito).
6. **Jest para a lógica pura do app** (não Vitest): um runner por pacote; a preferência por Vitest vale
   para `shared` e API, como diz a STACK.md.
7. **`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`** no Keychain: necessário para o envio em segundo plano do
   0015; restaurar backup em outro aparelho pede login de novo.
8. **Espera do `429` em minutos arredondados para cima** ("em 1 minuto" mesmo para 10 s), sem contagem
   regressiva; o botão religa sozinho (implementado no 0010).
9. **`@expo/ui` só onde cabe** (`Checkbox`, `Picker`, `List`); campos de texto e botões de envio em
   React Native (decisão 10).
10. **Marcador de instalação que falha ao ler** mantém a sessão (não desloga a cada abertura por erro do
    SQLite); o risco residual é reinstalar no iOS com o SQLite quebrado e abrir entrado.
11. **"Sair" com rastreio em andamento** (0015): a regra de quem apaga o quê está aqui (escopo
    `account`, com `stop` antes); se "Sair" avisa ou bloqueia durante uma carga em trânsito, e o texto,
    o 0015 decide. Padrão proposto: avisar "Os pontos ainda não enviados desta carga serão perdidos" e
    pedir confirmação. `[A CONFIRMAR]`

## Revisões do plano

### Lente: security-privacy — 2026-12-05

Lente pedida: `security-privacy`. Achados de outras lentes vêm marcados no começo (`[componentização]`,
`[testabilidade]`, `[workaround]`). Conferido sem achado: a condição `browser` no `shared` (o Vitest da API
e do `shared` roda em ambiente Node, sem `browser`; o TypeScript do app usa `customConditions:
["react-native"]` do `expo/tsconfig.base`, que já lê `src/`), `expo/fetch` no web (é o
`globalThis.fetch`, `fetch.web.ts`) e o `AbortSignal` no nativo (`fetch.ts:44-89`).

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Evidência                                                                                                                                                                                                               | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decisão                                                                                                                                                                                                                                             |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **Sessão expirada apaga a fila offline do rastreio.** `endSession("session_expired")` chama `clearLocalUserData()`, que pela própria regra do plano vai apagar a fila de pontos (0015) e as fotos do canhoto (0017). Um `401` não é raro nem culpa do motorista: a troca de senha por link revoga **todas** as sessões, e toda sessão tem teto de 180 dias mesmo com uso. O motorista que redefine a senha no navegador no meio da viagem perde os pontos não enviados, a cobertura e os R$ 7.                                                                                                                                                          | `password-reset.service.ts:48,171` (revoga todas); `auth.constants.ts:12` (`SESSION_MAX_AGE_DAYS = 180`); regra 10 ("Estrada sem internet… envia depois; sem prejuízo"); plano §8 `endSession`, §9                      | Separar dois contratos aqui, antes de o 0015 herdar: `clearLocalUserData()` (sair por pedido e exclusão: apaga tudo) e `endSession` por `401`, que apaga **só a credencial** e mantém os dados da conta marcados com `user.id`; ao entrar de novo, mesmo `id` retoma a fila, `id` diferente aplica o achado 2. Na lista, cada cleaner declara `scope: "credential" \| "account"`. Decidir também se "Sair" com rastreio em andamento avisa ou bloqueia (o 0015 decide o texto, a regra de quem apaga o quê fica aqui). Testes: `401` deixa um cleaner `account` falso intacto; `logout` e exclusão o apagam. | aceito → Objetivo; §8 `endSession` (escopo `credential`); §9 (`scope`, `accountOwner`); testes de `session-store` e `local-data`; Em aberto 11 (aviso ao sair durante a carga fica para o 0015)                                                     |
| 2   | alta  | **Entrar por cima de outra conta mistura dados.** `signIn` só grava `{ token, user }`. O `/reset-password` fica fora dos grupos e abre entrado (§10); o `200` dele faz `signIn` da conta B com o aparelho ainda cheio dos dados da conta A (hoje só a sessão, que é sobrescrita; com o 0015/0017, a fila de pontos e as fotos de A seriam enviadas com o token de B). Vale também para o computador do escritório do embarcador.                                                                                                                                                                                                                        | Plano §8 `signIn`, §10 (rotas fora dos grupos), divisão do 0011 ("sessão nova no `200`")                                                                                                                                | Contrato de `signIn`: se há sessão guardada (ou dado `account` do achado 1) de outro `user.id`, roda `clearLocalUserData()` antes de gravar; mesmo `id`, só troca a credencial. Teste: sessão de A guardada + `signIn` de B → cleaner falso chamado; `signIn` de A → não chamado.                                                                                                                                                                                                                                                                                                                            | aceito → §8 `signIn` (outro `user.id` roda `clearLocalUserData({ scope: "account" })` antes de gravar); §11 (`200` do `/reset-password`); teste "Troca de conta"                                                                                    |
| 3   | média | **Corrida do `401` com token velho.** `onSessionExpired` dispara se "a requisição levou token", sem conferir se ainda é o token atual. Um `/auth/me` de hidratação (ou qualquer pedido) de uma sessão anterior que volta com `401` depois de um `signIn` novo derruba a sessão nova. O mesmo vale para o `401` do próprio `POST /auth/logout`: a pessoa pediu para sair e recebe "Sua sessão terminou" (`endSession` e `logout` disputam o aviso). Vários `401` simultâneos chamam `endSession` várias vezes.                                                                                                                                           | Plano §3 ("`401` só derruba a sessão quando…"), §8 (`logout`, `getToken` por `useRef`)                                                                                                                                  | O cliente passa o token **enviado** para `onSessionExpired(sentToken)`; o provedor só encerra se `sentToken === tokenRef.current`. `logout()` usa `sessionExpiry: "return"`. `endSession` idempotente (sem efeito se já `signedOut`). Testes para os três casos.                                                                                                                                                                                                                                                                                                                                             | aceito → §3 (`onSessionExpired(sentToken)`); §8 (comparação com `currentToken`, `endSession` idempotente, `logout` com `sessionExpiry: "return"`); teste "Corrida"                                                                                  |
| 4   | média | **"Sair" deixa o token no aparelho por até 15 s, e às vezes para sempre.** O plano espera o `POST /auth/logout` (até 15 s sem rede) e só depois apaga. Se o app é fechado (ou a aba do navegador) nesse intervalo, a pessoa achou que saiu e o próximo a abrir entra na conta dela. Além disso, `clearLocalUserData()` engole a falha do cleaner `session`: a tela vai para `signedOut`, mas o token pode continuar no Keychain/`localStorage` e voltar na próxima abertura.                                                                                                                                                                            | Plano §8 `logout()`, §9 (`allSettled`, "a função não lança")                                                                                                                                                            | `[workaround]` Ler o token, apagar o aparelho **primeiro**, mudar o estado e mandar o `logout` com o token capturado em segundo plano (melhor esforço, resultado ignorado). `clearLocalUserData()` continua sem lançar, mas devolve os nomes que falharam; falha do `session` tenta de novo uma vez e, se persistir, a tela mostra "Não foi possível apagar a sessão deste aparelho" (e a hidratação seguinte apaga de novo). Teste: `logout` sem rede → armazenamento vazio **antes** de o `fetch` resolver.                                                                                                | aceito → §8 `logout()` (limpa primeiro, depois `POST` com o token capturado; repete o cleaner `session` uma vez e devolve `failed`); §9 (`clearLocalUserData` devolve `{ failed }`); §10 "Sair"; teste `logout`                                     |
| 5   | média | **`expo-secure-store` precisa do config plugin, e o `npx expo install` não o escreve num `app.config.ts`.** Sem o plugin, o Android faz backup automático do arquivo cifrado sem a chave do Keystore (restaurado em outro aparelho, a leitura falha); com o plugin sem opções, o iOS ganha um `NSFaceIDUsageDescription` em inglês que o app não usa (revisão das lojas). Além disso, o plano só trata item "corrompido ou fora do schema"; `getItemAsync` que **lança** (Keystore invalidado, restauração) derrubaria a hidratação em `loading` para sempre. E o Keychain do iOS sobrevive à desinstalação: reinstalar abre entrado na conta anterior. | `expo-secure-store@58.0.3` `plugin/src/withSecureStore.ts` (`configureAndroidBackup` padrão `true`, `faceIDPermission` padrão em inglês), `src/SecureStore.ts:16,40,56`; `app.config.ts` (lista `plugins` sem o módulo) | Acrescentar ao `app.config.ts` `["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: true }]` (linha na tabela de Arquivos). `read()` com `try/catch` em volta de `getItemAsync`: erro → `deleteItemAsync` (também em `try`) e `null`. Para a reinstalação no iOS: marcador de "primeira abertura" fora do Keychain (ex.: arquivo do `expo-file-system` ou `expo-sqlite`, já instalado) que, ausente, apaga a sessão antes de hidratar; ou registrar como risco aceito em "Em aberto". Testes: `getItemAsync` que rejeita → `signedOut`, não `loading`.                                  | aceito → §7 (config plugin com `faceIDPermission: false`, `read()` com `try/catch`, marcador de instalação no `expo-sqlite/kv-store`); Arquivos (`app.config.ts`, `install-marker.ts`); testes de armazenamento e manuais de aparelho; Em aberto 10 |
| 6   | média | **A CSP proposta não segura o token do `localStorage`.** Com o token legível por qualquer script da origem, a CSP é a defesa principal, e `script-src 'self'` sozinha não limita para onde um script injetado manda o token nem impede o site de ser emoldurado (excluir conta e nova senha). O `react-native-web` injeta `<style>` em tempo de execução, então uma CSP copiada sem `style-src` quebra o site.                                                                                                                                                                                                                                          | Plano §7 (web), Em aberto 3; STACK.md "Contrato das telas com token" item 2                                                                                                                                             | Registrar no Em aberto 3 a CSP completa a validar no 0011 com `expo export -p web`: `default-src 'self'; script-src 'self'; connect-src 'self' <API_ORIGIN>; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`. `connect-src` e `img-src` restritos são o que limita a exfiltração.                                                                                                                                                                                                                                    | aceito → Em aberto 3 (CSP completa) e `docs/MVP.md`, pré-requisitos do deploy; validação no 0011                                                                                                                                                    |
| 7   | média | `[workaround]` **Captura do fragmento no escopo do módulo do `_layout` depende de quando o expo-router carrega esse módulo**, o que não é contrato público: se o roteador inicializar o linking (e reescrever a URL pelo `history`) antes de avaliar o layout, o token se perde em silêncio. O efeito colateral também é reexecutado pelo Fast Refresh e é difícil de testar no lugar onde está.                                                                                                                                                                                                                                                        | Plano §11 ("no escopo do módulo do layout raiz"); `apps/mobile/package.json` `"main": "expo-router/entry"`                                                                                                              | Entrada própria: `"main": "./src/entry.ts"` com `captureLinkTokens()` e depois `import "expo-router/entry"`. É o primeiro código do bundle por construção, sem depender da ordem interna do roteador. Teste manual no 0011: abrir `/reset-password#token=…` frio, com e sem sessão, e conferir o token capturado e a URL limpa.                                                                                                                                                                                                                                                                              | aceito → §11 (`src/entry.ts` como `main`, captura antes do `expo-router/entry`); Divisão (0011)                                                                                                                                                     |
| 8   | média | `[componentização]` **Cliente e token presos dentro do `AuthProvider`.** O token vive num `useRef` e o cliente no `useMemo` do provedor, expostos só por `useAuth().api`. O envio de pontos do 0015 roda numa tarefa do `expo-task-manager`, fora da árvore React (e com o app fechado), e vai precisar do token, do cliente e do mesmo caminho de "sessão expirada" (achado 1). Sem isso, o 0015 cria um segundo cliente com regras próprias de `401`. Também é o que torna os achados 2 e 3 simples de garantir.                                                                                                                                      | Plano §8 (último item), §3; `expo-task-manager` já em `apps/mobile/package.json`                                                                                                                                        | Um módulo `src/features/auth/session-store.ts` fora do React (estado + `subscribe`, lido no provedor por `useSyncExternalStore`) dono do token, de `signIn`/`endSession`/`logout` e do cliente; o provedor vira só a ponte para a UI. Custo agora: ~mesmas linhas; depois do 0010–0012 usarem `useAuth().api`, vira refatoração.                                                                                                                                                                                                                                                                             | aceito → §8 (`session-store.ts` fora do React, `useSyncExternalStore` no `AuthProvider`); Arquivos                                                                                                                                                  |
| 9   | média | **`clearLocalUserData` só apaga; não para quem continua coletando.** O contrato é uma lista de `clear()` de armazenamentos. Ao sair ou excluir, a tarefa de localização em segundo plano (0015) precisa ser **parada antes** de apagar a fila, senão continua coletando posição de quem já saiu (LGPD, regra 13) e regrava a fila apagada. O teste "contém `session`" também não prova completude.                                                                                                                                                                                                                                                      | Plano §9; regra 13 (dado de localização só "para quê"); inventário "Aparelho" da STACK.md (l. 298)                                                                                                                      | No tipo, `{ name, stop?, clear }` com ordem garantida (todos os `stop` antes dos `clear`), ou uma lista `LOCAL_DATA_STOPPERS` separada, escrita agora para o 0015 só acrescentar a linha. `[testabilidade]` Teste de guarda: varre `src/` por imports de `expo-secure-store`, `localStorage`, `expo-sqlite`, `expo-file-system` e `expo-task-manager` e falha se o arquivo não estiver mapeado num cleaner/stopper (lista de exceções explícita).                                                                                                                                                            | aceito → §9 (`stop` opcional, todos os `stop` antes dos `clear`; teste de guarda `local-data-coverage.test.ts`)                                                                                                                                     |
| 10  | média | **Formato do token da sessão validado só na leitura, com o padrão de outro token.** `storedSessionSchema` usa `EMAIL_TOKEN_PATTERN` e o `authResponseSchema.token` é `z.string()`. Hoje os dois têm 43 caracteres (`session-token.ts:14`), mas se divergirem o `signIn` grava, entra, e na próxima abertura a leitura apaga tudo e sai sem erro.                                                                                                                                                                                                                                                                                                        | `packages/shared/src/auth.ts` (`EMAIL_TOKEN_PATTERN`, `authResponseSchema`); `apps/api/src/auth/session-token.ts:13-14`                                                                                                 | No `shared`: `OPAQUE_TOKEN_PATTERN` (ou `SESSION_TOKEN_PATTERN`) usado por `emailTokenSchema`, `authResponseSchema.token` e `storedSessionSchema`; `write()` valida com o mesmo schema e falha o `signIn` (§8 já trata gravação que falha).                                                                                                                                                                                                                                                                                                                                                                  | aceito → §2b (`OPAQUE_TOKEN_PATTERN` no `shared`, `authResponseSchema.token`); §7 (validação na gravação); teste no `shared`                                                                                                                        |
| 11  | média | `[testabilidade]` **`API_BASE_URL` lança no carregamento do módulo**, e o `AuthProvider` usa o cliente padrão: todo teste que importa o provedor (e o `render-with-auth` dos planos 0010–0012) quebra se `EXPO_PUBLIC_API_URL` não estiver no ambiente do Jest. O que só o aparelho prova também não está nos testes manuais: leitura com a tela bloqueada (`AFTER_FIRST_UNLOCK`), backup do Android e reinstalação no iOS (achado 5).                                                                                                                                                                                                                  | Plano §1, §8, §13; tabela "Plano de testes"                                                                                                                                                                             | `jest.setupFiles` com `process.env.EXPO_PUBLIC_API_URL = "http://localhost:3000"` (ou o provedor recebe `baseUrl` e só o `_layout` importa `API_BASE_URL`). Acrescentar aos testes manuais (development build): sessão lida após bloquear a tela com o app em segundo plano; desinstalar e reinstalar no iOS.                                                                                                                                                                                                                                                                                                | aceito → §1 (`jest.setup.ts`; provedor aceita `baseUrl`); Plano de testes (testes manuais de aparelho)                                                                                                                                              |
| 12  | baixa | O cliente segue redirecionamentos: um `307/308` de proxy mal configurado reenvia o corpo (senha) para outro destino. O `fetch` já tira o `Authorization` entre origens, mas não o corpo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Plano §3; `expo/src/winter/fetch/fetch.types.ts:10` (`redirect` suportado)                                                                                                                                              | `redirect: "error"` em todo pedido → `network`. A API nunca redireciona.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | aceito → §3 (`redirect: "error"`); teste do cliente                                                                                                                                                                                                 |
| 13  | baixa | `[workaround]` `EXPO_PUBLIC_API_URL` inválida só é descoberta quando o app abre: um `expo export -p web` de produção com o `.env.local` de dev (`http://localhost:3000`) publica um site que quebra no navegador de todos.                                                                                                                                                                                                                                                                                                                                                                                                                              | Plano §1                                                                                                                                                                                                                | Validar também no `app.config.ts` (roda no build e no EAS) com o mesmo `parseApiBaseUrl` e `isDev` vindo do `APP_VARIANT`/`NODE_ENV`, falhando o build.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | aceito → §1 (`parse-api-base-url.ts` puro, validado no `app.config.ts` com `NODE_ENV`); teste manual do `expo export`                                                                                                                               |
| 14  | baixa | `[workaround]` O ideal no web seria cookie `HttpOnly; Secure; SameSite=Strict`, fora do alcance de XSS. Exige API e site no mesmo site registrável, CSRF e um segundo modo de autenticação na API; o 0003 já decidiu pelo `localStorage`.                                                                                                                                                                                                                                                                                                                                                                                                               | 0003 Em aberto 9; plano Em aberto 3                                                                                                                                                                                     | Manter, e registrar no Em aberto 3 a condição para reabrir: quando o domínio de produção existir com site e API no mesmo domínio, ou quando entrar o primeiro script de terceiros.                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → Em aberto 3 (cookie fora, condição para reabrir) e Fora de escopo                                                                                                                                                                          |
| 15  | baixa | O `user` guardado no web pode ser editado à mão (`role`). O plano não diz que ele só decide a tela, nunca permissão.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Plano §7, §8 (hidratação com o `user` guardado)                                                                                                                                                                         | Uma frase no contrato do §10: o papel guardado escolhe a tela; autorização é sempre da API (`403 forbidden`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → §10 ("Papel guardado só escolhe a tela")                                                                                                                                                                                                   |

## Decisões do usuário

- 2026-12-04: todos os portões (A a D) pré-aprovados pelo usuário para as telas de conta; PRs de até
  ~1.300 linhas, divididos em partes com número novo e renumeração do `docs/MVP.md` quando passarem
  disso. Os itens de "Em aberto" são os padrões escolhidos.
- 2026-12-05 (consolidação da revisão security-privacy, portão B pré-aprovado): aceitos os 15 achados.
  Altas: `401` apaga só a credencial (cleaners com `scope: "credential" | "account"`, dados da conta
  ligados ao `user.id` pelo `accountOwner`); `signIn` de outro `user.id` roda `clearLocalUserData`
  antes. Médias: `onSessionExpired(sentToken)` comparado ao token atual, `endSession` idempotente e
  `logout` com `sessionExpiry: "return"`; `logout` limpa primeiro e chama a API depois, e
  `clearLocalUserData` devolve os cleaners que falharam; config plugin do `expo-secure-store` com
  `faceIDPermission: false`, hidratação que sobrevive a `getItemAsync` que lança, marcador de instalação
  para o Keychain do iOS; CSP completa nos pré-requisitos do deploy; `src/entry.ts` próprio no 0011;
  `session-store` fora do React com `useSyncExternalStore`; `stop` antes de `clear` e teste de guarda;
  `OPAQUE_TOKEN_PATTERN` no `shared` validado na gravação; `jest.setupFiles` com `EXPO_PUBLIC_API_URL` e
  testes manuais de aparelho. Baixas: `redirect: "error"`, validação da URL no build, cookie `HttpOnly`
  com condição para reabrir, papel guardado só escolhe a tela.
- 2026-12-05: para manter o PR perto de ~1.300 linhas depois dos achados, mensagens pt-BR
  (`error-messages.ts`), erros por campo (`field-errors.ts`), `formatRetryAfter` e o helper
  `render-with-auth.tsx` foram para o **0010** (contratos continuam decididos aqui, decisões 4 a 6).
  Estimativas: 0009 ~1.350, 0010 ~1.300, 0011 ~800, 0012 ~650. Status → `aprovado`.
- 2026-12-05 (Portão B, sessão principal, sob a pré-aprovação): respostas às perguntas da consolidação.
  1. CSP completa e token no `localStorage`: seguem `[A CONFIRMAR]`, como pré-requisito do deploy.
  2. "Sair" com carga em trânsito: aceita a proposta (aviso de perda dos pontos não enviados com
     confirmação); o 0015 decide os detalhes. `[A CONFIRMAR]`
  3. Falha ao ler o marcador de instalação mantém a sessão: risco aceito.
  4. As duas mudanças pendentes no `docs/MVP.md` entram neste PR, feitas pelo implementador.
  5. Tamanho ~1.350 linhas aceito; se passar de ~1.400, o teste de guarda vai para o 0010.
- 2026-12-05 (Portão C (aprovação antecipada), sob a pré-aprovação, depois da auditoria): corrigir
  agora, no 0009:
  1. Respostas atrasadas da sessão anterior: o `signIn` invalida o token anterior no começo e um
     contador de geração é conferido no `refreshUser`; um `401` de A não apaga a sessão de B.
  2. O `200` atrasado do `/auth/me` de A não sobrescreve a sessão de B (mesmo mecanismo).
  3. `signIn` que falha depois da limpeza da troca de conta vai a `signedOut` (sem A entrado com dono
     B). Testes para as duas corridas e para a falha de gravação.
  4. Troca de conta aborta (`signedOut`, `{ ok: false }`) se `clearLocalUserData` devolver `failed`.
  5. EAS: o perfil `development` lê `EXPO_PUBLIC_API_URL` de uma variável de ambiente do EAS
     (`environment` no `eas.json`), sem URL pessoal no repositório; o comando fica na STACK.md.
  6. O texto do desvio 7 passa a descrever o comportamento real do nativo e do web.
     Ficam para depois (0010/0015), como na auditoria: erro transitório do Keychain, dono apagado por
     último, fila única de transições, teste de guarda mais amplo, limite do `Retry-After`. Tamanho do PR
     continua decisão do usuário.

## Implementação

Feita em 2026-12-05 pelo feature-implementer, na branch `feat/account-screens`, sem commit; correções
do Portão C aplicadas no mesmo dia. Arquivos por commit, como em "Divisão". `apps/mobile/app.config.ts`
e `apps/mobile/package.json` mudam nos commits 1 e 2: as versões de cada commit estão no scratchpad da
sessão, em `0009-commit1/` e `0009-commit2/` (mesmos caminhos relativos; a do commit 2 é a da árvore).

**Commit 1 — `feat(mobile): add the typed API client and validate the API URL`**

- `packages/shared/package.json` (condição `browser`), `packages/shared/src/auth.ts`
  (`OPAQUE_TOKEN_PATTERN`, `opaqueTokenSchema`, `EMAIL_TOKEN_*` como aliases,
  `authResponseSchema.token`), `packages/shared/src/auth.test.ts`.
- `apps/mobile/app.config.ts` (só a chamada a `parseApiBaseUrl`, com o perfil `development` aceitando
  `http://`), `apps/mobile/package.json` (só `jest.setupFiles`), `apps/mobile/eas.json`
  (`environment` por perfil), `apps/mobile/jest.setup.ts`, `apps/mobile/.env.example`.
- `apps/mobile/src/config/`: `env.d.ts`, `parse-api-base-url.ts`, `api-url.ts`,
  `parse-api-base-url.test.ts`.
- `apps/mobile/src/api/`: `client.ts`, `auth-api.ts`, `retry-after.ts`, `client.test.ts`,
  `retry-after.test.ts`.

**Commit 2 — `feat(mobile): keep the session on the device and expose the auth state`**

- `apps/mobile/package.json` (`expo-secure-store ~58.0.3`, por `npx expo install`) e
  `pnpm-lock.yaml`; `apps/mobile/app.config.ts` (plugin `expo-secure-store`).
- `apps/mobile/src/features/auth/`: `session-format.ts`, `session-storage.ts`,
  `session-storage.web.ts`, `install-marker.ts`, `install-marker.web.ts`, `local-data.ts`,
  `session-store.ts`, `auth-context.tsx` e os testes `session-storage.test.ts`, `local-data.test.ts`,
  `local-data-coverage.test.ts`, `session-store.test.ts`, `auth-context.test.tsx`.
- `apps/mobile/src/app/_layout.tsx` (`preventAutoHideAsync`, `AuthProvider`, `SplashGate`).

**Commit 3 — `docs: renumber plans after splitting the account screens`**

- `docs/STACK.md` ("Como o `shared` é consumido", seção nova "App" com o comando do EAS, regra do
  cleaner junto ao inventário, números de plano no texto e no inventário).
- `docs/MVP.md` (renumeração já aplicada; "mensagens de erro" saiu da linha 0009 e entrou na 0010;
  CSP e `Referrer-Policy` nos pré-requisitos do deploy).
- Só comentários: `apps/api/src/auth/{account-deletion.inventory,account-deletion.service,auth.constants,email-verification.service}.ts`,
  `apps/api/src/config/{env,env.spec}.ts`, `apps/api/src/db/{schema,schema.int-spec}.ts`,
  `apps/api/src/test/auth-fixtures.ts`, `packages/shared/src/{auth,errors}.ts` (o comentário do
  `CURRENT_TERMS_VERSION` em `auth.ts` pode ir no commit 1 junto com o resto do arquivo).
  `schema.ts` mudou só num comentário: nenhuma migration gerada nem tocada.

**Comandos e resultado**

- `npx expo install expo-secure-store` em `apps/mobile` (pnpm): `58.0.3`. O lockfile também perdeu
  uma cópia duplicada de `vitest`/`vite`/`@vitest/mocker` (resolução do pnpm; sem versão nova).
- `pnpm format`: ok. `pnpm check`: lint, typecheck (3 pacotes) e testes ok: shared 83, API 222,
  mobile 89 (9 suítes), depois das correções do Portão C. Os dois testes de corrida falham com o
  código anterior à correção (conferido tirando a invalidação do token no `signIn`).
- EAS simulado com `EAS_BUILD=1 npx expo config` (modo `production`, como no servidor):
  `APP_VARIANT=development` com `http://localhost:3000` passa; `APP_VARIANT=production` falha.
- `pnpm test:db` (Postgres já estava ligado): 10 arquivos, 317 testes ok.
- `npx expo export --platform web` (saída no scratchpad, apagada depois): com
  `EXPO_PUBLIC_API_URL=http://localhost:3000` o build falha com a mensagem da decisão 1; com
  `https://api.example.com` e `packages/shared/dist` movido para fora, o bundle sai (o `shared` vem de
  `src/` pela condição `browser`), usa `localStorage` e não contém `expo-secure-store` nem o marcador.
  Nenhum Metro ou dev server ficou rodando.
- `npx expo config`: plugin `expo-secure-store` com `faceIDPermission: false`; sem a variável, a
  leitura da config falha com a mensagem.

**Desvios do plano**

1. **Tamanho:** ~2.230 linhas (produção ~860, testes ~1.160, docs e comentários ~200), acima dos
   ~1.400 da decisão 5. O corte previsto (levar o teste de guarda, 68 linhas, para o 0010) **não foi
   aplicado**: sozinho não traz o PR para perto do teto, e remover a guarda é decisão do usuário. Para
   aplicá-lo: apagar `local-data-coverage.test.ts` e a frase sobre ele em STACK.md ("App" e
   inventário). Os testes passaram do estimado (165 → ~240 no cliente, 175 → ~370 no store).
2. **`session-format.ts`** (arquivo novo, fora da tabela): no web, `./session-storage` resolve para o
   próprio `.web.ts`, então o tipo `SessionStorage`, as chaves, `storedSessionSchema` e os parsers
   ficaram num módulo sem import nativo, usado pelas duas versões.
3. **`storedSessionSchema = authResponseSchema`** e `ResponseSchema<T>` estrutural no cliente: o
   `zod` não é dependência do app e nenhuma dependência nova era permitida; o formato é o mesmo
   (`{ token: opaqueTokenSchema, user: authUserSchema }`).
4. **`app.config.ts` importa `./src/config/parse-api-base-url.ts` com a extensão**: o carregador de
   config do Expo não resolve o import sem extensão (o Node 26 tira os tipos sozinho).
5. **`AuthProvider` recebe `store` (não `baseUrl`)** por prop, como no §8; o §1 citava `baseUrl`.
   `SplashGate` (em `auth-context.tsx`) é o que o layout usa para não desenhar o `Stack` em `loading`;
   é ele que o teste de splash monta.
6. **`createSessionStore` recebe também `accountOwner`** (armazenamento do dono dos dados) e o marcador
   como `clearIfReinstalled(clear)`, que apaga sessão e dono quando ausente.
7. **Dono ilegível:** os armazenamentos do nativo e do web nunca lançam na leitura: item ilegível ou
   fora do formato é apagado e lido como `null`, então o `signIn` o trata como "sem dono" e **não**
   limpa (falha aberta registrada na auditoria, para o 0015). Só um armazenamento que rejeite (os
   falsos dos testes) cai no caso "desconhecido", que limpa o escopo `account`. Ordem de gravação:
   dono, depois sessão.
8. **`endSession` muda o estado antes de limpar** (idempotência síncrona para `401` simultâneos); o
   `signIn` e o `logout` esperam uma limpeza pendente. Portão C: o `signIn` zera o token atual e soma
   um contador de geração antes de qualquer espera (o `logout` e o `endSession` também somam); o
   `refreshUser` só aplica a resposta da mesma geração e do mesmo token. Falha ao gravar → `signedOut`
   e limpeza (`account` se houve troca de conta, para tirar o dono novo; senão `credential`);
   `clearLocalUserData` com `failed` na troca de conta → `signedOut`, `{ ok: false }`, nada de B
   gravado. Não foi preciso uma fila única de transições. `SessionEndNotice` tem só `"session_expired"`;
   o 0012 acrescenta `"account_deleted"` ao tipo e ao mapa `END_SESSION_SCOPE`.
9. **`logout()` devolve `{ ok: false, failed: ["session"] }` só para a sessão**; falha de outro
   cleaner fica no `console.warn` (o texto da tela é sobre a sessão).
10. O teste de guarda tipa localmente as poucas funções de `node:fs` (`jest.requireActual`): o app não
    tem `@types/node`.
11. **Perfil `development` do EAS aceita `http://`** (`APP_VARIANT=development` no `app.config.ts`): o
    servidor do EAS lê a config em modo `production`, e o dev client recebe o JS do Metro local.
    `preview` e `production` continuam exigindo `https://`.
12. O pedido do coordenador citava "entry/CSP/index.html" no `expo export`: pelo plano, `src/entry.ts`
    e `public/index.html` são do 0011 e a CSP só entrou nos pré-requisitos do deploy; nada disso foi
    criado aqui.

## Auditoria

Feita em 2026-12-05 sobre o diff não commitado da `feat/account-screens`. `pnpm check` rodado de
novo: lint, typecheck e testes ok (shared 5 arquivos, API 16 arquivos, mobile 9 suítes / 85
testes), sem `apps/mobile/.env.local` (o CI fica igual). `pnpm test:db` não foi repetido (a API só
mudou comentários). As provas de corrida abaixo rodaram com um teste descartável no scratchpad
(jest-expo com `rootDir` do app), sem tocar no código.

### Completude

- **Feito como planejado:** `parseApiBaseUrl` puro e validado no app e no `app.config.ts` (provado:
  `loadModuleSync` do `@expo/require-utils` com `NODE_ENV=production` e `http://` lança a mensagem;
  com `https://` devolve o plugin `expo-secure-store` com `faceIDPermission: false`,
  `configureAndroidBackup: true`); `.env.example`, `env.d.ts`, `jest.setup.ts`; condição `browser`
  no `shared`; `OPAQUE_TOKEN_PATTERN`/`opaqueTokenSchema` com aliases e `authResponseSchema.token`;
  cliente (`Content-Type` só com corpo, `redirect: "error"`, timeout com `AbortController` cobrindo
  também o `text()`, `onSessionExpired(sentToken)`, sem log, sem repetição); `parseRetryAfter`;
  armazenamento nativo/web com validação na gravação e na leitura; marcador de instalação;
  `clearLocalUserData` com escopos, `stop` antes de `clear` e `failed`; teste de guarda;
  `session-store` fora do React; `AuthProvider`/`useSyncExternalStore`; splash no layout; STACK.md
  (seção "App", `shared` no web, regra do cleaner no inventário), MVP.md e renumeração nos
  comentários (conferida no diff da API: só comentários, nenhuma migration).
- **Conferido nas dependências:** `faceIDPermission: false` remove o `NSFaceIDUsageDescription`
  (`createPermissionsPlugin`); a consulta do Keychain no iOS não inclui `kSecAttrAccessible`
  (`SecureStoreModule.swift:186-205`), então `deleteItemAsync`/`getItemAsync` com as opções acham o
  item; `expo/fetch` nativo implementa `redirect` (`NativeRequestRedirect.swift`).
- **Fora do plano, justificado nos desvios:** `session-format.ts`, `SplashGate`, `accountOwner` e
  `clearIfReinstalled` injetados no store, `endSession` que muda o estado antes de limpar,
  `pendingCleanup`. O desvio 3 (sem `zod` no app; `ResponseSchema<T>` estrutural) não perde
  segurança de tipos: o `T` sai do `safeParse` do schema do `shared`, e o resultado do zod 4 é
  atribuível ao tipo estrutural. O desvio 4 (`.ts` no import do `app.config.ts`) funciona com o
  carregador do Expo, que tem caminho próprio de transpilação além do `stripTypeScriptTypes` do Node.
- **Não feito / divergente:**
  1. **Tamanho:** ~2.230 linhas contra ~1.350 (desvio 1). Decisão do usuário, não do código.
  2. **Desvio 7 não vale no nativo:** "dono ilegível → trata como outra conta" só acontece com os
     armazenamentos falsos dos testes. O `readValid` nativo e o web nunca lançam: erro de leitura
     apaga o item e devolve `null`, e `previousOwners()` lê isso como "sem dono" (não limpa).
  3. **Splash no layout real:** o teste monta o `SplashGate`, não o `_layout.tsx` (desvio 5,
     aceitável; o layout é 10 linhas).
  4. **EAS:** `eas.json` não tem `EXPO_PUBLIC_API_URL` em nenhum perfil e o `.env.local` é ignorado
     pelo git; como o `app.config.ts` agora lança sem a variável, o `eas build --profile development`
     pedido nos testes manuais deve falhar na leitura da config no servidor do EAS. Nem o plano nem a
     STACK.md dizem o que pôr no perfil de desenvolvimento.

### Edge cases

| Caso                                                                                                                                         | Resultado                                  | Evidência                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `401` de A chega **durante** o `signIn(B)` (gravação em curso; ex.: `/reset-password` do 0011 com o `/auth/me` da hidratação ainda pendente) | **quebra** (falha segura para privacidade) | Provado: estado final `signedIn` B, armazenamento `null`, dono B. O `currentToken` ainda é A durante as esperas do `signIn`, então `onSessionExpired(A)` passa na comparação e o `endSession` apaga a sessão de B recém-gravada. B fica entrado só em memória e sai na próxima abertura, exatamente o que a decisão 8 proíbe. Com reset da própria senha (A revoga todas as sessões de A) o `401` é o caso provável. |
| `200` do `/auth/me` de A chega durante o `signIn(B)`                                                                                         | **quebra** (privacidade)                   | Provado: memória `signedIn` B, armazenamento com a **sessão de A**, dono B. `refreshUser` compara `currentToken !== token` (ainda A) e regrava `{ token: A, user: A }` depois do `write(B)`. Na próxima abertura entra A com os dados `account` marcados como de B; no 0015, A enviaria a fila de B.                                                                                                                 |
| `signIn(B)` com A entrado e falha ao gravar a sessão                                                                                         | **quebra** (estado incoerente)             | Leitura do código: a limpeza `account` já apagou a sessão de A e o dono já virou B (`accountOwner.write` antes do `storage.write`); o `signIn` devolve `{ ok: false }` mas o estado continua `signedIn` A com `currentToken` A. A segue coletando (0015) com o dono B; o próximo `signIn` de B retoma esses dados.                                                                                                   |
| Troca de conta com cleaner `account` que falha                                                                                               | **quebra** a partir do 0015                | `signIn` ignora o `failed` de `clearLocalUserData` e grava o dono B por cima: a fila de A que não foi apagada passa a ser "de B". Hoje inofensivo (os dois cleaners atuais são sobrescritos pela gravação).                                                                                                                                                                                                          |
| `logout` com cleaner `account` que falha e dono apagado                                                                                      | **quebra** a partir do 0015                | Os `clear` rodam em paralelo: o dono some, a fila fica órfã; o próximo `signIn` de qualquer conta não vê dono e não limpa. O `logout` devolve `ok: true` (desvio 9).                                                                                                                                                                                                                                                 |
| Dono ilegível no nativo                                                                                                                      | falha aberta                               | Ver Completude, item 2.                                                                                                                                                                                                                                                                                                                                                                                              |
| Dois `401` simultâneos; `401` atrasado de A depois do `signIn(B)` terminado; `401` do próprio `logout`                                       | trata                                      | Testes "races (finding 3)"; `endSession` muda o estado de forma síncrona antes de qualquer `await`.                                                                                                                                                                                                                                                                                                                  |
| `signIn` logo depois de um `401` (limpeza ainda rodando)                                                                                     | trata                                      | `await pendingCleanup` no `signIn` e no `logout`.                                                                                                                                                                                                                                                                                                                                                                    |
| `logout` sem rede / app fechado durante a espera                                                                                             | trata                                      | Limpa, muda o estado e só depois manda o `POST`; teste com `fetch` que nunca responde.                                                                                                                                                                                                                                                                                                                               |
| `logout` chamado duas vezes                                                                                                                  | trata (limpeza dupla, inofensiva)          | Ambos passam pelo `await pendingCleanup` já resolvido.                                                                                                                                                                                                                                                                                                                                                               |
| `logout`/tarefa em segundo plano antes de a hidratação terminar                                                                              | falha segura (raro)                        | Se a leitura da hidratação resolver depois da limpeza, o estado volta a `signedIn`. A UI não alcança (o `SplashGate` não desenha nada); a tarefa do 0015 precisa chamar `hydrate()` antes.                                                                                                                                                                                                                           |
| `getItemAsync` que lança no iOS **antes do primeiro desbloqueio** (relançamento em segundo plano do 0015)                                    | falha segura, mas desloga                  | `SecureStoreModule.swift` lança para qualquer status ≠ sucesso/não encontrado; o `readValid` apaga o item. Erro transitório (`errSecInteractionNotAllowed`) vira logout sem `401`, contra o Objetivo ("só sai com `401`"). Os dados `account` ficam (escopo).                                                                                                                                                        |
| Marcador ausente e `clear()` do Keychain que falha (reinstalação no iOS)                                                                     | falha aberta uma vez                       | `clearIfReinstalled` engole o erro e a hidratação lê a sessão antiga; a próxima abertura tenta de novo.                                                                                                                                                                                                                                                                                                              |
| Hidratação que nunca resolve (promessa nativa presa)                                                                                         | splash eterna                              | Sem timeout em `hydrate()`; só erros são tratados. Improvável.                                                                                                                                                                                                                                                                                                                                                       |
| `localStorage` bloqueado / cota                                                                                                              | trata                                      | Leitura → `null`; gravação rejeita → `signIn` `{ ok: false }` (teste).                                                                                                                                                                                                                                                                                                                                               |
| Várias abas no web                                                                                                                           | fora do escopo (0010)                      | Sem evento `storage`; um `signIn` noutra aba troca dono/sessão por baixo desta.                                                                                                                                                                                                                                                                                                                                      |
| `Retry-After` gigante (`"9"×400`)                                                                                                            | **quebra** de leve                         | Provado: `parseRetryAfter` devolve `Infinity`; o `formatRetryAfter` do 0010 precisa limitar.                                                                                                                                                                                                                                                                                                                         |
| `Retry-After` em data RFC 850 ou asctime                                                                                                     | falha segura (`null`)                      | Provado: os dois devolvem `null` (a RFC 9110 manda aceitar). A API só manda segundos. `Date.parse` do Hermes com IMF-fixdate não foi provado no aparelho.                                                                                                                                                                                                                                                            |
| Relógio do aparelho errado                                                                                                                   | trata para segundos; data HTTP sai errada  | Só a data HTTP usa o relógio; a API manda segundos.                                                                                                                                                                                                                                                                                                                                                                  |
| Proxy devolve HTML ou `401` fora do contrato                                                                                                 | trata                                      | `unexpected`, sem derrubar a sessão (teste).                                                                                                                                                                                                                                                                                                                                                                         |
| `expo start --no-dev` com URL `http://`                                                                                                      | quebra só em dev                           | Config aceita (`NODE_ENV` ≠ production), app lança com `__DEV__` falso. Sem impacto em produção.                                                                                                                                                                                                                                                                                                                     |
| API acrescenta campo obrigatório ao `authResponseSchema`                                                                                     | falha segura, desloga todos                | `storedSessionSchema = authResponseSchema`: sessões antigas falham na leitura e são apagadas na atualização do app.                                                                                                                                                                                                                                                                                                  |
| Teste de guarda contra `require()`, `import()` dinâmico, `AsyncStorage`, `sessionStorage`, `indexedDB`, `document.cookie`                    | não detecta                                | A regex só casa `from "<módulo>"` e `localStorage`.                                                                                                                                                                                                                                                                                                                                                                  |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Agora ou depois                                                                                                                                                                                                  |
| ------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 7    | (a) Invalidar o token anterior no começo do `signIn` (ou um contador de geração conferido em `onSessionExpired` e em `refreshUser`), para respostas atrasadas da sessão anterior não apagarem nem sobrescreverem a nova. (b) `signIn` que falha depois da limpeza de troca de conta vai a `signedOut` (e não deixa o dono B com A entrado). (c) Troca de conta aborta (`{ ok: false }`) se a limpeza devolver `failed`. (d) Erro transitório de leitura do Keychain não apaga a sessão. (e) Dono só sai depois de todos os outros cleaners `account` darem certo. | (a)-(c) **agora**: duas corridas provadas e o 0011 (`/reset-password` entrado) é o próximo a exercitar; o contrato é deste plano. (d)-(e) depois, no 0015 (antes disso não há fila nem tarefa em segundo plano). |
| Modelagem / design              | 8    | Serializar as transições do store (`signIn`/`endSession`/`logout`/gravação do `refreshUser`) numa fila única em vez de `pendingCleanup` + comparações pontuais; separar `storedSessionSchema` do `authResponseSchema` (formato do aparelho versionado à parte); `readValid` distinguir "ilegível" de "ausente" para o `previousOwners`.                                                                                                                                                                                                                           | Fila: agora, se for o jeito de corrigir (a)-(c); senão depois. Schema e `readValid`: depois (0015).                                                                                                              |
| Legibilidade                    | 9    | Comentar no `refreshUser` por que a gravação vem depois do `setState`, e no `signIn` a ordem dono → sessão e o que acontece se a segunda falhar.                                                                                                                                                                                                                                                                                                                                                                                                                  | Depois (junto com a correção de (b)).                                                                                                                                                                            |
| Testes                          | 8    | Casos para as duas corridas no meio do `signIn` e para a falha de gravação na troca de conta; teste do `sessionStore` padrão ligado a `LOCAL_DATA_CLEANERS`/`accountOwner` (hoje só a fábrica é testada); regex do teste de guarda cobrindo `require`/`import()`, `AsyncStorage`, `sessionStorage`, `indexedDB`; `parseRetryAfter` com número enorme.                                                                                                                                                                                                             | Testes das corridas e da falha: **agora** (acompanham a correção). Guarda e `Retry-After`: depois (0010/0015, quando entra o primeiro uso).                                                                      |
| Escalabilidade                  | 9    | `parseRetryAfter` limitar o valor (ex.: até 24 h) para não devolver `Infinity`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Depois (0010, no `formatRetryAfter`).                                                                                                                                                                            |
| Segurança / privacidade         | 7    | Corrida do `200` (sessão de A gravada com dono B) e falha de gravação na troca de conta (A entrado com dono B) são caminhos de mistura de contas; dono ilegível no nativo falha aberto; dono apagado com fila órfã no `logout`; teste de guarda com pontos cegos.                                                                                                                                                                                                                                                                                                 | Corridas e falha de gravação: **agora**. Resto: 0015, antes do primeiro cleaner `account` real.                                                                                                                  |
| Manutenibilidade                | 8    | PR com ~2.230 linhas (65% acima do teto) sem corte aplicado; desvio 7 descreve um comportamento que o código nativo não tem.                                                                                                                                                                                                                                                                                                                                                                                                                                      | Corrigir o texto do desvio 7 agora (ou corrigir o código); o tamanho é decisão do usuário.                                                                                                                       |
| Documentação                    | 9    | Dizer onde fica `EXPO_PUBLIC_API_URL` do perfil `development` do EAS (sem ela a config lança no servidor de build, e o teste manual de aparelho depende desse build); registrar na STACK.md que a tarefa do 0015 chama `sessionStore.hydrate()` antes de usar o token.                                                                                                                                                                                                                                                                                            | EAS: **agora** (bloqueia o teste manual pendente). `hydrate` na tarefa: depois (0015).                                                                                                                           |

## Testes manuais

Feitos nesta implementação (status `testado`; os de aparelho e de navegador ficam com o usuário):

- `expo export -p web` com `http://` falha com a mensagem; com `https://` e sem `packages/shared/dist`
  o bundle sai (substitui, para o build, o "apagar o `dist` e abrir o `pnpm web`").

Pendentes para o usuário (precisam de navegador com a API rodando ou de um celular):

- [ ] `pnpm web` com `packages/shared/dist` apagado: a tela inicial abre com o prêmio formatado.
- [ ] `EXPO_PUBLIC_API_URL=http://localhost:3000/` em `apps/mobile/.env.local` → `pnpm web` mostra o
      erro; com o valor certo, abre.
- [ ] Com `pnpm dev:api` e `pnpm web`: no console do navegador (dev), `login` com conta criada por
      `curl` devolve `ok: true`; 11 senhas erradas devolvem `retryAfterSeconds` > 0.
- [ ] Development build refeito (`eas build --profile development`, depois do `eas env:create` da
      STACK.md, "App"): `npx expo prebuild --no-install`
      sem `NSFaceIDUsageDescription` e com a regra de backup do Android; sessão lida com o app em
      segundo plano e a tela bloqueada (`AFTER_FIRST_UNLOCK`); iOS: entrar, desinstalar, reinstalar →
      abre `signedOut`.
