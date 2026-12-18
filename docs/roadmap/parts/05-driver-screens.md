# 05 — Telas do motorista

- **Status:** em execução
- **Branch:** `feat/driver-ui`
- **Regras:** 4.4, 4.5, 5.3, 5.6, 5.7, 6.1, 6.3, 6.4 e 8 de [business-rules.md](../../product/business-rules.md)

## Objetivo

Hoje o motorista vê textos soltos e botões empilhados. Depois desta parte, ele cola o código, confere a carga antes
de pegá-la, entende o consentimento em passos, sabe a qualquer momento se o rastreio está ligado, fotografa o
canhoto perto do destino, interrompe a viagem se o caminhão quebrar e saca R$ 7 pela carteira. Deu certo quando o
dono percorre no celular os estados do [protótipo](../../design/prototype-luz-de-posto.html) (seção Motorista), com as
mudanças da [revisão do fluxo](../../design/README.md#onde-o-protótipo-não-vale-mais), e nada o surpreende.

## Decisões fixas

Aprovadas pelo dono em 2026-12-18: as recomendações das perguntas 1, 2, 4 e 5, e MapLibre agora na pergunta 3.

| Tema                   | Decisão                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API do motorista       | Esta parte traz a fatia da API que só o motorista usa: prévia do código, interromper a viagem, resultado da última carga com todos os desfechos e saque de R$ 7                                                                                                                                            |
| Parte 14               | Continua com o pagamento na chegada, o fim da "cobertura baixa" e da espera, e os termos. Até ela chegar, a tela trata os estados antigos com texto neutro                                                                                                                                                 |
| Prévia antes de pegar  | "Ver carga" mostra coleta, entrega, distância e prêmio sem vincular; só "Pegar esta carga" vincula. Errar o código na prévia conta como tentativa errada                                                                                                                                                   |
| Mapa no celular        | MapLibre nativo (`@maplibre/maplibre-react-native` 11.5.2) com blocos gratuitos do OpenFreeMap, sem chave ([0057](../../decisions/0057-maplibre-native-openfreemap.md)). Na web e nos testes, a rota desenhada em `react-native-svg` substitui o mapa. Exige build de desenvolvimento: não roda no Expo Go |
| Abas                   | Somem enquanto a carga está em rastreio (a viagem é tela cheia); voltam ao fim                                                                                                                                                                                                                             |
| Consentimento          | Três passos: o que o app coleta → por que "o tempo todo" → pedido do sistema. Negado, explica e oferece "Abrir ajustes"                                                                                                                                                                                    |
| Início automático      | Fica na parte 07. Aqui, "Iniciar rastreio agora" é o botão principal; o lugar do "liga sozinho" e do "Rastreamento precisa de ajuste" fica reservado                                                                                                                                                       |
| Números da viagem      | Km aproximados até a entrega (linha reta), hora da posição e pontos guardados, todos do celular. Cobertura não aparece para o motorista nesta parte                                                                                                                                                        |
| Canhoto                | Câmera de hoje (`expo-camera`) em tela cheia com moldura; trava a mais de 2 km; foto recusada, sem permissão e na fila têm tela própria                                                                                                                                                                    |
| Interromper a viagem   | Só em rastreio, com confirmação que diz "você não recebe nada por esta carga"; termina na hora como entrega não comprovada ([0053](../../decisions/0053-driver-interrupts-trip.md))                                                                                                                        |
| Saque                  | Mínimo de R$ 7 ([0049](../../decisions/0049-withdrawal-minimum-seven.md)); confirmação com Saque − taxa = Você recebe                                                                                                                                                                                      |
| Chave Pix sem autofill | Campos de CPF e chave com `autoComplete="off"` e nomes que o Chrome não reconhece como e-mail; só "Senha da conta" é `current-password`                                                                                                                                                                    |
| Nome no cabeçalho      | "Olá, {nome}" quando a parte 03 trouxer o nome; antes disso, "Início"                                                                                                                                                                                                                                      |
| Código errado          | A API não diz se o código existe ou já foi usado (proteção contra adivinhação): uma mensagem só, "Código não encontrado ou já usado"                                                                                                                                                                       |

## Fora do escopo

| Item                                                                 | Onde entra |
| -------------------------------------------------------------------- | ---------- |
| Pagar na chegada, tirar "cobertura baixa" e a espera de 96 h         | Parte 14   |
| Termos de uso novos                                                  | Parte 14   |
| Nome no cadastro e em Minha conta                                    | Parte 03   |
| Aviso "O embarcador corrigiu a entrega" (de → para)                  | Parte 06   |
| Início automático a 500 m, guia de bateria, aviso "O rastreio parou" | Parte 07   |
| Mapa no site do embarcador (continua Leaflet)                        | Parte 04   |
| Push e e-mail                                                        | Parte 08   |

## Arquivos

Dono: `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/
  rules.ts                         alterar  MIN_WITHDRAWAL_CENTS 700
  load.ts                          alterar  driverLoadPreviewSchema; lastResult com todos os desfechos
apps/api/src/loads/
  driver-load.controller.ts        alterar  POST /driver/load/preview
  driver-loads.service.ts          alterar  prévia com o mesmo limite de tentativas do vínculo
  driver-tracking.controller.ts    alterar  POST /driver/loads/:id/interrupt
  load-closing.service.ts          alterar  interromper: entrega não comprovada na hora
apps/api/drizzle/                  criar    migration: trava aceita não comprovada antes do prazo quando interrompida
apps/mobile/src/
  app/(app)/(tabs)/_layout.tsx     alterar  esconder abas em rastreio
  api/load-api.ts                  alterar  previewLoad, interruptTrip
  app.config.ts, package.json      alterar  plugin e dependência do MapLibre (principal)
  jest.setup.ts                    alterar  dublê do MapLibre nos testes
  components/ui/route-strip.tsx    criar    rota desenhada (coleta, caminhão, entrega): web, testes e sem rede
  components/ui/driver-map.tsx     criar    MapLibre em tela cheia: coleta, entrega, caminhão, trajeto
  components/ui/driver-map.web.tsx criar    usa a route-strip
  components/ui/code-input.tsx     criar    campo do código em grupos de 4, maiúsculas
  components/ui/dialog.tsx         criar    confirmação em folha (desistir, interromper, sacar)
  features/driver/                 criar    pasta nova, substitui load/driver-load.tsx
    driver-home.tsx                         código + carteira resumida
    load-preview.tsx                        "Ver carga" → "Pegar esta carga"
    active-load.tsx                         vinculada: endereços, iniciar, desistir
    consent-steps.tsx                       os três passos
    trip-screen.tsx                         em rastreio: totem, números, interromper
    receipt-camera.tsx                      câmera e estados do canhoto
    load-result.tsx                         concluída, confirmada, não comprovada, interrompida, liberado, cancelada
    trip-numbers.ts                         km, último envio, guardados (função pura)
    date-format.ts                          dd/mm e HH:MM (função pura)
  features/wallet/
    wallet-screen.tsx              alterar  visual novo, mínimo de RULES, movimentos
    withdraw-dialog.tsx            criar    Saque − taxa = Você recebe
    pix-key-form.tsx               alterar  sem autofill
  features/tracking/
    tracking-panel.tsx             alterar  só a lógica; a tela passa para features/driver
    receipt-flow.ts                alterar  só a lógica; a tela passa para receipt-camera
docs/product/business-rules.md, docs/architecture/loads.md, CHANGELOG.md   alterar
```

## Contratos

### API nova

```ts
// POST /driver/load/preview { code }  → 200 (POST: o código não vai para a URL nem para logs) | 404 invalid_code | 409 driver_has_active_load | 429
type DriverLoadPreview = {
  pickup: LoadPlace; dropoff: LoadPlace;
  distanceMeters: number; // linha reta
  rewardCents: number;
  name: string | null;    // nome opcional da carga, quando a parte 04 trouxer
};

// POST /driver/loads/:id/interrupt  → 200 DriverActiveLoad | 404 | 409 not_tracking
// Repetir não muda nada. Termina como unproven_delivery, com interruptedAt.

// lastResult passa a cobrir tudo que tirou o motorista da carga:
outcome: "completed" | "unproven_delivery" | "interrupted" | "released" | "cancelled" | "low_coverage";
endedAt: string; availableAt?: string; // quando o prêmio libera para saque
closedBy?: "receipt" | "shipper";      // só em completed
```

`low_coverage` some quando a parte 14 chegar; até lá a tela mostra "Carga encerrada sem prêmio".

### Estados da aba Início

| Estado da API                      | Tela                                                        | Abas |
| ---------------------------------- | ----------------------------------------------------------- | ---- |
| Sem carga                          | Campo do código, carteira resumida, último resultado        | Sim  |
| Prévia aberta                      | Coleta, entrega, distância, "R$ 7 se você concluir"         | Não  |
| `linked`                           | Endereços, "Iniciar rastreio agora", desistir               | Sim  |
| `tracking`, longe do destino       | Totem "Rastreio ligado", km, envio, guardados               | Não  |
| `tracking`, a até 2 km             | "Entregou? Envie o canhoto."                                | Não  |
| Canhoto na fila                    | "Canhoto salvo no celular"                                  | Não  |
| `shipperClosedAt` (até a parte 14) | "O embarcador encerrou a carga. Enviando os últimos dados…" | Não  |

### Textos

| Onde                | Texto                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cabeçalho do Início | Olá, {nome} · Tem um código de carga?                                                                                                                                     |
| Campo               | Código da carga · botão "Ver carga" · nota: Maiúsculas ou minúsculas, tanto faz. Uma carga ativa por vez.                                                                 |
| Código errado       | **Código não encontrado ou já usado** · Confira as letras e os números. Depois de muitos erros seguidos, o app pausa por um tempo.                                        |
| Muitos erros        | **Muitos códigos errados** · Tente de novo às {hora}.                                                                                                                     |
| Já tem carga        | **Você já tem uma carga ativa** · Conclua ou desista dela para pegar outra.                                                                                               |
| Prévia              | Você ganha se concluir · R$ 7 · Agora nenhum dinheiro se move · Pegar esta carga · Agora não                                                                              |
| Consentimento 1     | O que o app coleta · Só durante esta carga.                                                                                                                               |
| Consentimento 2     | Permita a localização "o tempo todo" · Assim o rastreio continua com a tela apagada.                                                                                      |
| Em rastreio         | Rastreio ligado · posição de {HH:MM} · {km} até a entrega · {n} guardados · Siga viagem. Sem sinal, o app guarda os pontos e envia depois.                                |
| Interromper         | **Interromper a viagem?** · A carga termina agora e você não recebe nada por ela. Use se o caminhão quebrou ou a entrega não vai acontecer. · Interromper viagem · Voltar |
| Perto do destino    | Entregou? Envie o canhoto. · Fotografar canhoto                                                                                                                           |
| Longe               | A foto precisa ser tirada a até 2 km do destino.                                                                                                                          |
| Sem câmera          | **Sem acesso à câmera** · Para enviar o canhoto, permita o uso da câmera nos ajustes do celular. · Abrir ajustes · Voltar                                                 |
| Foto não aceita     | **Foto não aceita** · A foto não foi aceita. Tire outra. · Fotografar de novo                                                                                             |
| Canhoto na fila     | **Canhoto salvo no celular** · Ele é enviado quando houver internet, e vale o horário da foto: {HH:MM}. · Enviar agora                                                    |
| Concluída           | Carga concluída · R$ 7,00 seu prêmio · libera {dd/mm}                                                                                                                     |
| Confirmada          | O embarcador confirmou a entrega · R$ 7,00 seu prêmio                                                                                                                     |
| Interrompida        | Viagem interrompida · R$ 0 nesta carga · Você já pode pegar outra carga.                                                                                                  |
| Não comprovada      | **Entrega não comprovada** · O canhoto não chegou a tempo. Você já pode pegar outra carga.                                                                                |
| Liberado            | Você saiu desta carga · O código que você usou não vale mais. Você já pode pegar outra carga.                                                                             |
| Cancelada           | **Carga cancelada** · O embarcador cancelou esta carga. Você já pode pegar outra.                                                                                         |
| Carteira            | Disponível para saque · {R$ x} em espera · libera {dd/mm} · Saque mínimo de R$ 7,00                                                                                       |
| Saque               | Sacar {valor}? · Saque · Taxa do Pix · Você recebe                                                                                                                        |

## Etapas

Cada etapa termina com `pnpm check` verde e um commit. Código pelo OpenCode, revisão pelo Opus.

1. **API do motorista.** Prévia do código, interromper a viagem, `lastResult` completo, mínimo de R$ 7; migration
   da trava; testes de integração. Fecha AC-05.2, AC-05.7 e a parte de API de AC-05.9.
2. **Início e código.** `CodeInput`, `Dialog`, `RouteStrip`, pasta `features/driver`, Início sem carga, prévia,
   erros do código, carga vinculada e desistir no visual novo. Fecha AC-05.1, AC-05.2 e AC-05.3.
3. **Consentimento e viagem.** Três passos, negado e ajustes, tela de viagem sem abas, números do celular,
   interromper. Fecha AC-05.4, AC-05.5, AC-05.6 e AC-05.7.
4. **Canhoto e resultado.** Câmera em tela cheia, longe, sem permissão, recusada, na fila; telas de resultado.
   Fecha AC-05.8 e AC-05.9.
5. **Carteira.** Visual novo, mínimo de R$ 7, confirmação com taxa, em processamento, falhou, e-mail não
   confirmado, chave Pix sem autofill. `security-reviewer`, docs, CHANGELOG e PR. Fecha AC-05.10 e AC-05.11.

## Critérios de aceite

### AC-05.1 — Início sem carga

- **Dado** um motorista sem carga ativa
- **Quando** abre o app
- **Então** vê o campo do código no cabeçalho, a carteira resumida e o último resultado, com as abas
- **Prova:** teste `apps/mobile/src/features/driver/driver-home.test.tsx`

### AC-05.2 — Prévia não vincula

- **Dado** um código válido
- **Quando** o motorista toca em "Ver carga" e depois em "Agora não"
- **Então** a carga continua livre para outro motorista e nenhuma troca foi gasta; "Pegar esta carga" vincula
- **Prova:** teste `apps/api/src/loads/driver-loads.int-spec.ts` e teste `apps/mobile/src/features/driver/load-preview.test.tsx`

### AC-05.3 — Erros do código

- **Dado** um código errado, muitos erros seguidos ou uma carga já ativa
- **Quando** o motorista toca em "Ver carga"
- **Então** vê a mensagem da tabela de textos, e o código malformado nem chega à API
- **Prova:** teste `apps/mobile/src/features/driver/driver-home.test.tsx`

### AC-05.4 — Consentimento em passos

- **Dado** uma carga vinculada
- **Quando** o motorista toca em "Iniciar rastreio agora"
- **Então** passa pelos três passos antes do pedido do sistema, e "Agora não" volta sem iniciar
- **Prova:** teste `apps/mobile/src/features/driver/consent-steps.test.tsx`

### AC-05.5 — Permissão negada

- **Dado** a localização negada ou só "durante o uso"
- **Quando** o rastreio tenta ligar
- **Então** a tela explica e oferece "Abrir ajustes" e "Já permiti"
- **Prova:** teste `apps/mobile/src/features/driver/consent-steps.test.tsx`

### AC-05.6 — Viagem em tela cheia

- **Dado** uma carga em rastreio
- **Quando** o motorista abre o app
- **Então** as abas somem e ele vê "Rastreio ligado", km aproximados, último envio e pontos guardados
- **Prova:** teste `apps/mobile/src/features/driver/trip-screen.test.tsx` e teste `apps/mobile/src/features/driver/trip-numbers.test.ts`

### AC-05.7 — Interromper a viagem

- **Dado** uma carga em rastreio
- **Quando** o motorista confirma "Interromper viagem"
- **Então** a carga termina na hora como entrega não comprovada, R$ 0 para ele, o rastreio desliga e ele pode colar
  outro código; repetir não muda nada
- **Prova:** teste `apps/api/src/loads/closing.int-spec.ts` e teste `apps/mobile/src/features/driver/trip-screen.test.tsx`

### AC-05.8 — Canhoto

- **Dado** uma carga em rastreio
- **Quando** o motorista está a mais de 2 km, sem permissão de câmera, com foto recusada ou sem internet
- **Então** cada caso tem a tela da tabela de estados, e a foto sem internet fica na fila com o horário da foto
- **Prova:** teste `apps/mobile/src/features/driver/receipt-camera.test.tsx`

### AC-05.9 — Resultado

- **Dado** uma carga concluída, confirmada, não comprovada, interrompida, com motorista liberado ou cancelada
- **Quando** o motorista abre o Início
- **Então** vê o resultado com o valor e, se ganhou, quando libera para saque
- **Prova:** teste `apps/api/src/loads/driver-loads.int-spec.ts` e teste `apps/mobile/src/features/driver/load-result.test.tsx`

### AC-05.10 — Saque de R$ 7

- **Dado** R$ 7 disponíveis, e-mail confirmado e chave Pix
- **Quando** o motorista saca
- **Então** vê Saque − taxa = Você recebe antes de confirmar, depois "Saque em processamento"; se falhar, o valor volta
- **Prova:** teste `apps/api/src/wallet/wallet.int-spec.ts` e teste `apps/mobile/src/features/wallet/wallet-screen.test.tsx`

### AC-05.11 — Chave Pix sem preenchimento do navegador

- **Dado** o formulário da chave Pix no Chrome com e-mail e senha salvos
- **Quando** a tela abre
- **Então** CPF e chave ficam vazios; só "Senha da conta" pode ser preenchida
- **Prova:** teste `apps/mobile/src/features/wallet/pix-key-form.web.test.tsx` e conferência manual no Chrome (print no PR)

## Riscos e em aberto

| Risco ou pergunta                                                                                                                                       | Padrão se ninguém responder                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Partes 03, 04 e 05 andam juntas e todas mexem em `shared/load.ts`                                                                                       | Mudanças só aditivas; quem entra depois faz rebase                                    |
| A parte 14 pode mudar `lastResult` de novo                                                                                                              | Ela só remove `low_coverage`; a tela já trata a ausência                              |
| A prévia abre uma porta para adivinhar códigos                                                                                                          | Mesmo limite de tentativas do vínculo, testado                                        |
| Parte 07 mexe em `features/tracking`                                                                                                                    | Aqui só se move a tela para `features/driver`; a lógica fica                          |
| Câmera, abas e permissão só se conferem em aparelho                                                                                                     | Testes e navegador; o dono confere no iPhone e no Samsung antes do merge              |
| Interromper com o canhoto ainda na fila do celular tira o prêmio de uma entrega real                                                                    | A tela não oferece "Interromper" enquanto houver canhoto na fila (etapa 3, com teste) |
| O embarcador ainda não vê que a viagem foi interrompida (0053)                                                                                          | A API guarda `interrupted_at`; mostrar no site fica com a parte 04 ou a 14            |
| O resultado `released` mostra o endereço atual da entrega; quando a edição de endereço (regra 5.4) existir, um motorista liberado veria o endereço novo | Guardar o endereço do momento da liberação ou omiti-lo, na parte que trouxer a edição |
| Ao abrir o app sem internet, a carga vem de `tracking.db` só se o rastreio estiver ativo; uma carga só vinculada some até voltar a rede                 | Parte 07 (cache da carga no aparelho)                                                 |

## Decisões tomadas na execução

- **A prévia é `POST /driver/load/preview`**, não `GET`: o código não vai para a URL nem para logs.
- **Quem revogou o código** fica em `load_codes.revoked_at` e `revoked_by` (`shipper`, `driver`, `idle`), para o
  resultado `released`; desistir (`driver`) não gera resultado. Códigos revogados antes da migration não aparecem.
- **O prazo da carga vinculada (`idle`) também é `released`**: a tela usa um texto neutro, "Você saiu desta carga",
  em vez de dizer que o embarcador trocou de motorista.
- **A migration 0028 foi corrigida antes de publicar** (imutabilidade das colunas novas e índice em
  `load_codes.used_by`), por pedido da revisão. As partes 03 e 04 também criaram uma 0028: quem entrar depois
  renumera no rebase.
- **"Pausa por um tempo", sem número:** a API bloqueia por 60 minutos depois de 10 códigos errados (`link_code_email`); o aviso do 429 já mostra a hora exata da volta.
- **A entrega não comprovada não lança dinheiro**: só a carga `completed` credita o motorista (gatilho da 0022);
  a interrupção só fecha a carga.
- **Hora da posição em vez de último envio:** o último envio pediria gravar mais dados no `tracking.db`, que a
  parte 07 reescreve; a tela mostra a hora da posição lida agora, e a fila vem de `trackingStore.count()`.
- **O sincronismo do rastreio fica no Início:** `useTrackingSync` roda em qualquer estado, para parar o celular
  quando a carga acaba fora da tela da viagem.
