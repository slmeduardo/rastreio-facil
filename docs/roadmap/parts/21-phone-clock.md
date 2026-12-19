# 21 — Celular com relógio errado

- **Status:** em execução
- **Branch:** `feat/phone-clock`
- **Regras:** 6.2, 6.4 e 8 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Um motorista com o relógio do celular errado (mais de 5 minutos) não perde pontos nem o canhoto, e o app avisa para
ligar a hora automática. Hoje a API recusa o que vem fora da folga de 5 minutos: os pontos viram `ignored` e saem da
fila, o canhoto volta `invalid_receipt`, e sem o "Encerrar carga" do embarcador o motorista fica sem os R$ 7.
Deu certo quando um celular 10 minutos adiantado ou atrasado entrega pontos e canhoto aceitos, e vê o aviso.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                 | Decisão                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hora do servidor     | Toda resposta da API leva `x-server-time` com os milissegundos desde 1970 (no mesmo gancho dos cabeçalhos de segurança, inclusive nos erros do roteador). Não é segredo nem dado pessoal                                                                                                              |
| Diferença do relógio | O app mede `offset = servidor − (envio + chegada) / 2` em cada resposta com o cabeçalho, ignorando respostas que demoraram mais de 10 s. Guarda o último valor em memória e no armazenamento local do aparelho, com a data da medida, e usa o guardado por até 7 dias (o app pode abrir sem internet) |
| Quando corrigir      | Só com diferença de 1 minuto ou mais; abaixo disso, nada muda (a folga da API já cobre)                                                                                                                                                                                                               |
| Canhoto              | A hora da foto passa a ser `Date.now() + offset`, gravada assim na fila. Uma nova tentativa manda a mesma hora                                                                                                                                                                                        |
| Pontos               | A hora de um ponto vem do sistema de localização, que às vezes já usa a hora do GPS (certa). Por isso, em cada entrega de posições, um ponto só é corrigido se a hora dele estiver mais perto do relógio do celular do que da hora corrigida (`                                                       | agora − t | ≤   | agora + offset − t | `). A hora corrigida é gravada na fila; uma nova tentativa manda a mesma hora, sem duplicar ponto |
| Aviso                | Com diferença de 2 minutos ou mais, o painel de rastreio do motorista mostra um aviso: "O relógio do celular está errado. Ative data e hora automáticas nas configurações do celular." Some quando a diferença cai abaixo de 2 minutos                                                                |
| Servidor             | A folga de 5 minutos e as recusas continuam iguais: a correção é do app                                                                                                                                                                                                                               |
| Site                 | O site do embarcador não rastreia: lê o cabeçalho, mas não usa                                                                                                                                                                                                                                        |

## Fora do escopo

| Item                                                       | Onde entra                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------ |
| Pontos já recusados antes desta versão                     | Perdidos                                                     |
| Rastreio com o app minimizado                              | Parte 07                                                     |
| Corrigir a hora no servidor a partir de um `sentAt` do app | Não: uma nova tentativa teria outra hora e duplicaria pontos |

## Arquivos

Dono: `backend` na API; `mobile-ui` no app; `test-engineer` nos testes.

```text
apps/api/src/app-setup.ts                          alterar  x-server-time em toda resposta
apps/api/src/app-setup.int-spec.ts (ou o teste dos cabeçalhos)  alterar
apps/mobile/src/api/server-clock.ts                criar    mede, guarda e lê a diferença
apps/mobile/src/api/client.ts                      alterar  mede a cada resposta
apps/mobile/src/features/tracking/handle-locations.ts  alterar  corrige a hora dos pontos
apps/mobile/src/features/tracking/receipt-flow.ts  alterar  corrige a hora da foto
apps/mobile/src/features/tracking/tracking-panel.tsx  alterar  aviso
apps/mobile/src/features/tracking/tracking-texts.ts   alterar  texto do aviso
apps/mobile/src/features/auth/local-data.ts         alterar  se guardar algo novo, um cleaner (escopo do aparelho, não da conta)
testes ao lado de cada arquivo
docs/architecture/mobile.md, api.md                 alterar
```

## Contratos

```ts
// apps/mobile/src/api/server-clock.ts
export const CLOCK_CORRECTION_MIN_MS = 60_000;
export const CLOCK_WARNING_MIN_MS = 120_000;
export function recordServerTime(serverMs: number, sentAtMs: number, receivedAtMs: number): void;
export function clockOffsetMs(): number; // 0 sem medida válida
export function correctedNow(): number;
export function correctLocationTime(timestampMs: number, phoneNowMs: number): number;
```

Cabeçalho: `x-server-time: 1797670000000`.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Cabeçalho na API. Fecha AC-21.1.
2. Medida e guarda da diferença no app. Fecha AC-21.2.
3. Correção do canhoto e dos pontos. Fecha AC-21.3 e AC-21.4.
4. Aviso no painel. Fecha AC-21.5.

## Critérios de aceite

### AC-21.1 — A API diz a hora

- **Dado** qualquer requisição, com sucesso ou erro (inclusive `404` e `400` do roteador)
- **Quando** a API responde
- **Então** a resposta tem `x-server-time` com a hora do servidor em milissegundos
- **Prova:** teste `apps/api/src/app-setup.int-spec.ts`

### AC-21.2 — O app mede e guarda a diferença

- **Dado** respostas com `x-server-time` 10 minutos à frente do celular, uma delas demorando 12 s
- **Quando** o app as recebe
- **Então** a diferença fica em 10 minutos (a resposta lenta é ignorada), sobrevive a reabrir o app e vale por até 7 dias
- **Prova:** teste `apps/mobile/src/api/server-clock.test.ts`

### AC-21.3 — Canhoto com a hora certa

- **Dado** um celular 10 minutos adiantado
- **Quando** o motorista fotografa o canhoto
- **Então** a fila guarda e envia a hora corrigida, e uma nova tentativa manda a mesma hora
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx`

### AC-21.4 — Pontos com a hora certa, sem corrigir a hora do GPS

- **Dado** um celular 10 minutos adiantado e duas entregas de posições, uma com a hora do relógio do celular e outra com a hora do GPS
- **Quando** o app guarda os pontos
- **Então** só os da primeira são corrigidos; com diferença menor que 1 minuto, nada muda
- **Prova:** teste `apps/mobile/src/api/server-clock.test.ts`

### AC-21.5 — Aviso de relógio errado

- **Dado** um rastreio ativo e uma diferença de 3 minutos
- **Quando** o painel de rastreio aparece
- **Então** mostra "O relógio do celular está errado. Ative data e hora automáticas nas configurações do celular.", que some com diferença de 30 s
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                           | Padrão se ninguém responder                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| O sistema mistura hora do GPS e do relógio na mesma entrega | A regra é por ponto, não por entrega                                                        |
| A pessoa muda a hora do celular no meio da viagem           | A próxima resposta da API corrige a diferença; pontos já gravados ficam com a hora da época |
| Proxy do provedor remove cabeçalhos desconhecidos           | Conferir no deploy real (parte 13); sem o cabeçalho, nada muda em relação a hoje            |

## Decisões tomadas na execução

Só o que a spec não previa.

- **Offset é dado do aparelho, sem cleaner:** fica em chave própria (`rastreio.clock-offset`) no
  `SecureStore` nativo e no `localStorage` web, com a data da medida; sobrevive a sair, excluir ou
  trocar de conta, porque não é dado da conta. Entrou em `EXCEPTIONS` do
  `local-data-coverage.test.ts`; `LOCAL_DATA_CLEANERS` e a revisão da adoção de abas não mudam.
- **Leitura síncrona:** o contrato é síncrono, então o nativo usa `getItem`/`setItem` síncronos do
  `SecureStore` (com `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; a remoção usa `deleteItemAsync` sem
  esperar) e a web usa o `localStorage` direto. O núcleo comum (`server-clock-core.ts`) recebe um
  adaptador síncrono; leitura que falha vale como sem medida, gravação que falha mantém o valor em
  memória.
- **Expiração na leitura:** a validade de 7 dias é conferida a cada leitura contra a data medida
  (`|agora − medida| > 7 dias`), então um relógio do aparelho atrasado não derruba a medida na hora;
  medida vencida ou inválida é apagada do armazenamento.
- **Aviso reativo:** o offset muda a cada resposta sem re-render; `server-clock` expõe
  `subscribeServerClock` e `tracking-panel(.web).tsx` exporta `TrackingClockNotice` (via
  `useSyncExternalStore`), desenhado no `TripScreenView` de `features/driver/trip-screen.tsx`, que é
  onde o painel de rastreio vive desde a parte 05. Na web o componente devolve `null`.
- **Cabeçalho legível no site:** `x-server-time` entrou em `exposedHeaders` do CORS (`app-setup.ts`)
  junto com `Retry-After`; sem isso o cliente web não consegue lê-lo.
- **Onde o corte de 1 minuto vale:** `clockOffsetMs()` devolve a última medida válida (inclusive
  abaixo de 1 min); o corte de `CLOCK_CORRECTION_MIN_MS` vale em `correctedNow()` e
  `correctLocationTime()`. O cliente só aceita `x-server-time` numérico positivo e ignora ida e volta
  negativa ou acima de 10 s; a data da medida é o `receivedAtMs`.
