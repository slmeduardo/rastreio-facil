# 04 — Telas do embarcador

- **Status:** entregue
- **Branch:** `feat/shipper-ui`
- **Regras:** 4.2, 4.3, 5.1, 5.2, 5.5, 5.6, 6.2, 6.4, 7 e 8 de [business-rules.md](../../product/business-rules.md)

## Objetivo

Hoje o embarcador vê texto corrido: a lista é uma coluna de cartões, o Pix é só um código para copiar e o detalhe
empilha botões. Depois desta parte, as telas são as do [protótipo](../../design/prototype-luz-de-posto.html) na
identidade Luz de Posto: lista com filtros, nova carga com nome e mapa, Pix com QR, detalhe com totem ao vivo,
linha do tempo e ações com confirmação, e a página de Créditos. No computador, lista e mapa ficam lado a lado.
Deu certo quando o dono cria, paga, envia o código, acompanha e encerra uma carga no site e no celular sem ler
nenhum texto antigo.

## Decisões fixas

Aprovadas pelo dono em 2026-12-18, sobre a [página do plano](https://claude.ai/artifact/LrahNMLtT1BtfrmjmCJRUs).

| Tema                  | Decisão                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordem                 | A parte roda agora, sobre a API de hoje, antes da 14. Os textos novos não citam cobertura como condição de prêmio. "Resultado em análise" fica como aviso simples até a 14 apagá-lo                                                         |
| Nome da carga         | Opcional, até 60 caracteres, coluna nova `loads.name`. Aparece na lista, no detalhe e na carga do motorista (regra 5.1)                                                                                                                     |
| Como a carga se chama | O nome, se houver; senão "Cidade da coleta → cidade da entrega". O código aparece só enquanto vale, em chips, no topo do cartão                                                                                                             |
| Nome do motorista     | Entra quando a parte 03 criar o nome ([0029](../../decisions/0029-driver-first-name-only.md), [0051](../../decisions/0051-name-at-signup.md)). Até lá, "Motorista vinculado"                                                                |
| Números ao vivo       | Km aproximados que faltam, em linha reta da última posição até a entrega, e cobertura até ali, calculados na API com `coverage.ts`. Sem previsão de chegada nem estrada ([0052](../../decisions/0052-approximate-live-numbers.md))          |
| Totem em rastreio     | Duas células: "faltam" (km, com "aprox.") e "cobertura". No canto, "posição de HH:MM". A célula da previsão sai                                                                                                                             |
| Sem sinal e parado    | Sem ponto novo há 15 min: "Aguardando sinal do motorista; os pontos chegam quando a internet voltar". Pontos a até 300 m por 15 min: "Parado desde HH:MM". Sempre Cinza de Placa (Regra da Calma). 15 min vira `RULES.SIGNAL_QUIET_MINUTES` |
| Motorista vinculado   | O totem não mostra distância até a coleta: antes do rastreio não há GPS (regras 6.1 e 6.3). Mostra "Aguardando o rastreio", "liga a 500 m da coleta" e a hora do vínculo                                                                    |
| Distância na criação  | "≈ 340 km em linha reta" entre coleta e entrega, sem tempo de viagem                                                                                                                                                                        |
| Filtros               | Cargas ativas: Todas, Aguardando Pix, Esperando motorista, Em rastreio. Histórico: Todas, Entregues, Canceladas, Outras. Busca por nome ou endereço nas duas. Tudo no app, sobre a lista que a API já entrega                               |
| Lista no site largo   | A partir de 640 px: lista à esquerda (360 px), mapa com totem e cartão da carga selecionada à direita. O `ListRow` selecionado anuncia `aria-current="true"` na web                                                                         |
| Mapa                  | Leaflet no site, como hoje. No app, a tela segue sem mapa: totem e painel sobre fundo Pátio                                                                                                                                                 |
| Marcar no mapa        | Só no site: pino arrastável no Leaflet, endereço pela busca reversa nova da porta `Geocoder`, simulada até a parte 11. No app, só a busca                                                                                                   |
| Pix                   | QR desenhado com `react-native-svg` a partir do copia e cola, contagem até o vencimento ("vence em 29:41") e "Pix vencido" ao zerar                                                                                                         |
| Dependência do QR     | `qrcode` (só JavaScript, sem rede nem código nativo), aprovada pelo dono                                                                                                                                                                    |
| Linha do tempo        | Eventos tirados de colunas que já existem: criada, paga, motorista vinculado (`load_codes.used_at`), rastreio iniciado, encerrada por você, canhoto enviado, resultado. A API entrega em `timeline`                                         |
| Ações                 | Cancelar, liberar motorista e encerrar abrem um diálogo com as consequências e um botão de confirmar. Encerrar só em rastreio. "Corrigir endereços" não aparece (parte 06)                                                                  |
| Créditos              | Página nova `/credits` no menu largo e na aba Conta no estreito: saldo e movimentos, da tabela `shipper_credit_entries`                                                                                                                     |
| Backend               | Muda: coluna `name`, `timeline`, números ao vivo em `GET /loads/:id/tracking` e um resumo ao vivo na lista, `GET /credits`. Nada de dinheiro muda                                                                                           |

## Fora do escopo

| Item                                         | Onde entra                             |
| -------------------------------------------- | -------------------------------------- |
| Pagar na chegada, sem "Resultado em análise" | Parte 14                               |
| Nome do motorista e do embarcador            | Parte 03                               |
| Corrigir endereços                           | Parte 06                               |
| Mapa no app com MapLibre                     | Parte 05                               |
| Previsão de chegada e nome da estrada        | Sem parte: precisa de serviço de rotas |
| Avisos por push e e-mail                     | Parte 08                               |
| Busca de endereço e Pix reais                | Parte 11                               |

## Arquivos

```text
packages/shared/src/
  load.ts                         alterado: name, timeline, live           backend
  tracking.ts                     alterado: remainingKm, coveragePercent, quietSince, stoppedSince   backend
  credits.ts                      novo: saldo e movimentos                 backend
  places.ts                       alterado: busca reversa para "marcar no mapa"   backend
  rules.ts                        alterado: SIGNAL_QUIET_MINUTES, LOAD_NAME_MAX_LENGTH   backend
apps/api/src/
  db/schema.ts + migration        loads.name                               database
  loads/loads.service.ts          name, timeline, live na lista            backend
  loads/tracking.service.ts       números ao vivo                          backend
  loads/live-numbers.ts           novo: km em linha reta, parado, sem sinal   backend
  loads/credits.controller.ts     novo: GET /credits                      backend
  places/geocoder.ts, fake-geocoder.ts, places.controller.ts   busca reversa   backend
apps/mobile/src/
  app/(app)/(tabs)/index.tsx, history.tsx   lista nova                     mobile-ui
  app/(app)/credits.tsx           novo                                     mobile-ui
  features/load/
    load-list.tsx                 reescrito: ListRow, filtros, busca       mobile-ui
    load-filters.ts               novo: fases e busca                      mobile-ui
    load-split-view.web.tsx       novo: lista e mapa lado a lado           mobile-ui
    new-load-screen.tsx           reescrito: nome, busca, mapa, resumo     mobile-ui
    pix-payment.tsx               novo: QR, copia e cola, contagem         mobile-ui
    pix-qr.tsx                    novo                                     mobile-ui
    load-screen.tsx               reescrito: totem por estado, ações       mobile-ui
    load-totem.ts                 novo: o que o totem mostra em cada estado   mobile-ui
    load-timeline.tsx             novo                                     mobile-ui
    load-actions.tsx              novo: diálogos de cancelar, liberar, encerrar   mobile-ui
    load-name.ts                  novo: nome ou "cidade → cidade"          mobile-ui
  features/credits/credits-screen.tsx   novo                               mobile-ui
  components/ui/list-row.tsx      alterado: selecionado na web             mobile-ui
  components/ui/dialog.tsx        novo: diálogo de confirmação             mobile-ui
  navigation/sections.ts          alterado: Créditos                       mobile-ui
```

Os testes de cada etapa são do `test-engineer`.

## Contratos

### API

```ts
// load.ts
loadSchema.extend({
  name: z.string().nullable(),               // até RULES.LOAD_NAME_MAX_LENGTH
  timeline: z.array(z.object({
    kind: z.enum(["created", "paid", "driver_linked", "driver_released", "tracking_started",
                  "shipper_closed", "receipt_sent", "closed"]),
    at: z.string(),
  })),
  /** Só em rastreio: o resumo ao vivo que a lista mostra. */
  live: z.object({ remainingKm: z.number(), coveragePercent: z.int(), lastSignalAt: z.string().nullable() }).nullable(),
});
createLoadRequestSchema.extend({ name: z.string().trim().max(60).optional() });
driverLoadSchema.extend({ name: z.string().nullable() });

// tracking.ts — LoadTracking ganha
remainingKm: number | null;      // null antes do primeiro ponto
coveragePercent: number;         // inteiro, arredondado para baixo
quietSince: string | null;       // último ponto há 15 min ou mais
stoppedSince: string | null;     // pontos a até 300 m há 15 min ou mais

// credits.ts — GET /credits, só da própria conta
{ balanceCents: number; entries: { id, kind, amountCents, createdAt, load: { id, name, pickupAddress, dropoffAddress } | null }[] }  // 50 mais recentes
```

### Totem por estado

| Estado                        | Título                        | Células                                    | Rodapé                                                        |
| ----------------------------- | ----------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| Aguardando pagamento          | Aguardando o Pix              | valor · vence em                           | —                                                             |
| Pix vencido                   | Pix vencido                   | —                                          | Nada foi cobrado. Crie outra carga                            |
| Paga, com código              | Código da carga               | código em chips                            | Envie ao motorista. O primeiro que usar fica com a carga      |
| Paga, sem troca restante      | Sem código disponível         | —                                          | Cancele para receber R$ 15 em crédito                         |
| Motorista vinculado           | Aguardando o rastreio         | 500 m liga o rastreio · vinculado às HH:MM | O rastreio liga sozinho perto da coleta                       |
| Em rastreio                   | A caminho de {cidade}         | faltam (aprox.) · cobertura                | Endereços travados desde o início do rastreio                 |
| Em rastreio, sem sinal        | Aguardando sinal              | faltam (aprox.) · cobertura                | Os pontos chegam quando a internet voltar                     |
| Em rastreio, parado           | Parado desde HH:MM            | faltam (aprox.) · cobertura                | Parar na estrada é normal                                     |
| Encerrada por você (até a 14) | Encerrada por você            | cobertura                                  | O resultado sai quando o celular do motorista enviar os dados |
| Concluída                     | Entrega comprovada            | entregue às HH:MM · cobertura              | R$ 7 vão para o motorista                                     |
| Cancelada                     | Cancelada                     | R$ 15 em crédito                           | —                                                             |
| Código vencido                | Código vencido                | R$ 15 em crédito                           | —                                                             |
| Não comprovada                | Entrega não comprovada        | cobertura                                  | —                                                             |
| Cobertura baixa (antigas)     | Encerrada com cobertura baixa | cobertura                                  | —                                                             |

### Linha da lista

Título: o nome da carga, ou "Cidade → Cidade" (a cidade é o trecho depois do último " - " do endereço, sem a UF;
sem " - ", o endereço inteiro). Com nome, o detalhe começa com "Cidade → Cidade · ". Km: inteiro a partir de 10
("152 km"), uma casa abaixo de 10 ("3,2 km"). Horas em HH:MM.

| Estado                                | Topo     | Detalhe                                   | Número    | Nota                | Cinza |
| ------------------------------------- | -------- | ----------------------------------------- | --------- | ------------------- | ----- |
| Aguardando pagamento                  | —        | Aguardando Pix                            | total Pix | vence HH:MM         | não   |
| Pix vencido                           | —        | Pix vencido                               | —         | —                   | sim   |
| Paga, com código                      | o código | Esperando motorista                       | —         | sem motorista       | sim   |
| Paga, sem código                      | —        | Sem código disponível                     | —         | —                   | sim   |
| Motorista vinculado                   | —        | Motorista vinculado                       | —         | aguardando rastreio | sim   |
| Em rastreio, com sinal                | —        | Em rastreio · posição de HH:MM            | km        | aprox.              | não   |
| Em rastreio, sem sinal (`quietSince`) | —        | Aguardando sinal desde HH:MM              | km ou —   | sem sinal           | sim   |
| Em rastreio, parado (`stoppedSince`)  | —        | Parado desde HH:MM                        | km        | parado              | sim   |
| Em rastreio, sem pontos               | —        | Em rastreio · aguardando o primeiro ponto | —         | sem sinal           | sim   |
| Encerrada por você (até a 14)         | —        | Encerrada por você                        | —         | —                   | sim   |
| Encerrada                             | —        | o rótulo de `loadStatusLabel`             | —         | —                   | —     |

Filtros: "Esperando motorista" junta paga e vinculada; "Em rastreio" inclui a encerrada por você. No histórico,
"Entregues" é `completed`, "Canceladas" é `cancelled`, e "Outras" são as demais encerradas e o Pix vencido. A busca
ignora maiúsculas e acentos e procura no nome e nos dois endereços.

### Textos

| Onde                 | Texto                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Campo de nome        | "Nome da carga (opcional)", dica "Por exemplo, NF 4821. O motorista também vê."                                                |
| Resumo               | "Rastreio da carga R$ 15,00 · Taxa do Pix R$ 0,15 · Distância ≈ 340 km em linha reta · Código sem uso em 30 dias vira crédito" |
| Botão de pagar       | "Pagar R$ 15,15 com Pix"; com crédito total, "Pagar com crédito"                                                               |
| WhatsApp             | "Código da carga no Rastreio Fácil: K7PM-4QXR-9TWD"                                                                            |
| Diálogo de encerrar  | Título "Encerrar a carga?" Texto "Confirma que você recebeu a carga, mesmo sem canhoto. Não pode ser desfeito."                |
| Diálogo de cancelar  | "R$ 15,00 viram crédito para outra carga. A taxa do Pix não volta, e o crédito não pode ser sacado."                           |
| Diálogo de liberar   | "O motorista sai da carga e um novo código é gerado. Só há uma troca por carga."                                               |
| Lista vazia          | "Você ainda não tem cargas. Crie uma, pague por Pix e envie o código ao motorista."                                            |
| Filtro sem resultado | "Nenhuma carga neste filtro."; nas ativas, sem filtro nem busca, "Nenhuma carga ativa."                                        |

## Etapas

Cada etapa termina com `pnpm check` verde e um commit; as etapas 1 e 2 também com `pnpm test:db`.

1. **Contratos.** `packages/shared` com os tipos acima e os valores novos em `RULES`.
2. **API e banco.** Migration de `loads.name`; nome na criação, lista, detalhe e carga do motorista; `timeline`;
   números ao vivo no rastreio e na lista; `GET /credits`. `security-reviewer`: localização e dinheiro.
   Fecha AC-04.12 e AC-04.13.
3. **Lista.** `ListRow`, filtros, busca, histórico, lista e mapa lado a lado no site largo, selecionado na web.
   Fecha AC-04.1 e AC-04.2.
4. **Nova carga e Pix.** Nome, busca, mapa, resumo, QR, copia e cola, contagem e vencido.
   Fecha AC-04.3, AC-04.4, AC-04.5 e AC-04.6.
5. **Detalhe.** Totem por estado, etapas, linha do tempo, código, diálogos, canhoto e estados finais.
   Fecha AC-04.7, AC-04.8, AC-04.9, AC-04.10 e AC-04.11.
6. **Créditos e conferência.** Página de Créditos; no navegador, o canhoto e a troca de motorista; teclado e
   leitor de tela; `ui-reviewer`, docs, CHANGELOG e PR. Fecha AC-04.14.

## Critérios de aceite

### AC-04.1 — Filtros da lista

- **Dado** um embarcador com cargas em fases diferentes
- **Quando** ele escolhe um filtro ou digita parte do nome ou do endereço
- **Então** só vê as cargas daquela fase que batem com a busca, e "Nenhuma carga neste filtro." quando não há
- **Prova:** teste `apps/mobile/src/features/load/load-list.test.tsx`

### AC-04.2 — Lista e mapa lado a lado

- **Dado** o site com 640 px ou mais
- **Quando** o embarcador escolhe uma carga da lista
- **Então** o mapa, o totem e o cartão dela aparecem à direita, e a linha escolhida tem `aria-current="true"`
- **Prova:** teste `apps/mobile/src/features/load/load-split-view.web.test.tsx`

### AC-04.3 — Nome opcional

- **Dado** a tela de nova carga
- **Quando** o embarcador dá um nome de até 60 caracteres, ou nenhum
- **Então** a carga aparece com o nome, ou com "cidade → cidade", na lista, no detalhe e para o motorista
- **Prova:** teste `apps/mobile/src/features/load/new-load-screen.test.tsx`

### AC-04.4 — Endereço pelo mapa

- **Dado** o site, na escolha da coleta ou da entrega
- **Quando** o embarcador marca e ajusta o pino no mapa e confirma
- **Então** o ponto vem com o endereço da busca reversa e as coordenadas do pino
- **Prova:** teste `apps/mobile/src/features/load/place-picker.web.test.tsx`

### AC-04.5 — Resumo sem previsão

- **Dado** coleta e entrega escolhidas
- **Quando** o resumo aparece
- **Então** mostra preço, crédito usado se houver, taxa do Pix, total e distância "em linha reta", sem tempo de viagem
- **Prova:** teste `apps/mobile/src/features/load/new-load-screen.test.tsx`

### AC-04.6 — Pix com QR

- **Dado** uma carga aguardando pagamento
- **Quando** o embarcador abre o detalhe
- **Então** vê o QR, o copia e cola com botão de copiar e a contagem até o vencimento; ao zerar, "Pix vencido"
- **Prova:** teste `apps/mobile/src/features/load/pix-payment.test.tsx`

### AC-04.7 — Código para o motorista

- **Dado** uma carga paga com código válido
- **Quando** o embarcador abre o detalhe
- **Então** vê o código em três grupos, copiar e "Enviar pelo WhatsApp" com o texto fixado; depois do vínculo, o código some
- **Prova:** teste `apps/mobile/src/features/load/load-screen.test.tsx`

### AC-04.8 — Totem ao vivo

- **Dado** uma carga em rastreio
- **Quando** chegam pontos, param de chegar ou ficam no mesmo lugar
- **Então** o totem mostra km aproximados e cobertura, "Aguardando sinal" ou "Parado desde HH:MM", sem previsão e sem cor de alerta
- **Prova:** teste `apps/mobile/src/features/load/load-totem.test.ts`

### AC-04.9 — Linha do tempo

- **Dado** uma carga que passou por várias fases
- **Quando** o embarcador abre o detalhe
- **Então** vê cada evento com a hora, na ordem em que aconteceu
- **Prova:** teste `apps/mobile/src/features/load/load-timeline.test.tsx`

### AC-04.10 — Ações com confirmação

- **Dado** uma carga paga, vinculada ou em rastreio
- **Quando** o embarcador toca em cancelar, liberar ou encerrar
- **Então** um diálogo mostra as consequências fixadas e só a confirmação executa; cada ação só aparece no estado em que vale
- **Prova:** teste `apps/mobile/src/features/load/load-actions.test.tsx`

### AC-04.11 — Estados finais

- **Dado** uma carga encerrada, com qualquer desfecho
- **Quando** o embarcador abre o detalhe
- **Então** vê o totem do desfecho, o canhoto quando houver e "Nova carga"
- **Prova:** teste `apps/mobile/src/features/load/load-screen.test.tsx`

### AC-04.12 — Números ao vivo na API

- **Dado** uma carga em rastreio com pontos
- **Quando** o embarcador pede o rastreio ou a lista
- **Então** recebe km em linha reta da última posição até a entrega, cobertura até ali, `quietSince` e `stoppedSince`; outra conta recebe `404`
- **Prova:** teste `apps/api/src/loads/live-numbers.int-spec.ts`

### AC-04.13 — Nome e linha do tempo na API

- **Dado** uma carga criada com nome
- **Quando** ela passa por pagamento, vínculo e rastreio
- **Então** detalhe, lista e carga do motorista trazem o nome, e `timeline` traz os eventos em ordem
- **Prova:** teste `apps/api/src/loads/loads.int-spec.ts`

### AC-04.14 — Créditos

- **Dado** um embarcador com créditos de cancelamento e de código vencido, e uso em carga
- **Quando** ele abre Créditos
- **Então** vê o saldo e os movimentos com a carga de cada um; outra conta não vê os dele
- **Prova:** teste `apps/api/src/payments/credits.int-spec.ts`

## Riscos e em aberto

| Risco ou pergunta                                   | Padrão se ninguém responder                                        |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| Cobertura calculada a cada consulta da lista (30 s) | Só para as cargas em rastreio; medir no `test:db` com 2.000 pontos |
| Conflito com a parte 03 em `navigation/sections.ts` | Quem entrar depois faz rebase; a 04 não toca nas telas de conta    |

## Decisões tomadas na execução

- **Etapa 1:** `LoadTracking` estende `LoadLive` em vez de repetir os campos; o mesmo `loadLiveSchema` serve à
  lista e ao rastreio. Até a etapa 2, a API devolve `name: null`, `timeline: []` e `live: null`.
- **Etapa 1:** o `knip` ignora `qrcode` e `@types/qrcode` até a etapa 4 usar o QR; a etapa 4 tira a exceção.
- **Etapa 2:** `GET /credits` fica em `loads/credits.controller.ts`: `payments/` não pode importar `auth/` pelas
  fronteiras do `eslint.config.mjs`, e `loads/` já pode. O serviço continua em `payments/shipper-credit.service.ts`.
- **Etapa 2:** o nome é gravado em `loads/load-payments.service.ts`, o único lugar que insere a carga.
- **Etapa 2:** `GET /places/reverse` segue sem limite de taxa, como a busca; o limite entra com o geocoder real
  (parte 11), quando cada chamada custar.
- **Etapa 2, limitação conhecida:** `driver_released` só aparece quando um código novo foi emitido depois do usado.
  Quando o segundo motorista desiste, não há código novo nem coluna com a hora da revogação, e a linha do tempo não
  mostra a saída; o totem "Sem código disponível" já conta o estado. Resolvido depois do merge da `main`: a parte 05
  criou `load_codes.revoked_at`, e a saída aparece na hora da revogação.
- **Etapa 2:** os números ao vivo usam os pontos na mesma janela que o envio aceita (do início do rastreio ao relógio
  do banco, com a folga de 5 min do relógio do aparelho); a lista lê os pontos de todas as cargas em rastreio numa
  consulta só.
- **Etapa 5:** a carga encerrada traz `coveragePercent` (a cobertura gravada no fechamento) para os totens finais.
- **Etapa 5:** o código fica em chips dentro do totem (prop `code` do `Totem`); o texto do WhatsApp e o copiar usam o
  código com hífens.
- **Etapa 5:** depois de uma ação aceita, nenhuma ação aparece até a carga voltar mudada, para não cancelar ou liberar
  duas vezes antes do recarregamento; uma recusa fecha o diálogo, recarrega a carga e mostra o alerta na página. Na
  espera de um `429`, o "Confirmar" do diálogo fica desligado; Escape e o voltar do Android não fecham o diálogo
  enquanto a ação roda.
- **Etapa 5:** no site largo o título da página acompanha a largura da tela: lista e nova carga na largura toda,
  detalhe em 720 px (`PAGE_MAX_WIDTH`), formulários em 420 px.
- **Etapa 5:** `components/confirm-action.tsx` continua, usado pelo motorista; `load-progress.tsx` e
  `shipper-tracking.tsx` saíram, trocados pelo totem e pelo `load-map.tsx`.
- **Etapa 6:** Créditos é uma seção do menu largo; lá o título não tem "Voltar" (o menu é a saída). No celular,
  aberta pela Conta, tem.
- **Etapa 6, revisão de interface:** corrigidos o valor do Pix cortado em 320 px (números menores no totem estreito
  da web), o "Confirmar encerramento" em vermelho como o cancelar, "Encerrada por você" com a célula de cobertura
  ("—" até os dados do motorista), endereços longos com o rótulo em cima abaixo de 480 px, mapa de 180 px no
  celular, nome da carga e "Linha do tempo" como `h2`, linha selecionada com fundo, os dois "Marcar no mapa" com
  nomes distintos e o trajeto em grafite com o caminhão âmbar.
- **Etapa 6, deixado para depois** (achados da revisão de interface, fora do escopo ou para a parte de
  acessibilidade): foco inicial do diálogo em "Voltar"; a barra de etapas anuncia como atual a etapa em andamento;
  coleta e entrega no mesmo ponto não são barradas; o pino não anda pelo teclado; anel de foco próprio; setas nos
  filtros em vez de uma parada de Tab por filtro; painel da direita vazio quando a busca não acha nada.
