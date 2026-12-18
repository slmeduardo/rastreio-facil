# 07 — Rastreio em aparelho

- **Status:** aprovada
- **Branch:** `feat/device-tracking`
- **Regras:** 6.1, 6.2, 6.3, 6.4, 7 e 13 de [business-rules.md](../../product/business-rules.md)

## Objetivo

O motorista cola o código, guarda o celular e dirige por dias; a posição é gravada com o app minimizado, com ou
sem internet, e chega ao embarcador sempre que houver rede. Deu certo quando uma viagem real, com pernoite e
trecho sem internet, termina com pelo menos 90 % de cobertura num iPhone e num Samsung.

Substitui o [rascunho 0037](../../archive/plans/0037-auto-start.md), do início automático.

## Decisões fixas

Aprovadas pelo dono em 2026-12-17.

| Tema                | Decisão                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Execução            | Guardada para o futuro: só quando o dono pedir. Aí, as etapas 1 a 3 podem vir antes das telas; as outras, depois da parte 06                 |
| Custo               | Só bibliotecas gratuitas: `expo-location`, já em uso ([0020](../../decisions/0020-expo-location-tracking.md))                                |
| Dependências novas  | `expo-notifications`, `expo-background-task` e `expo-battery`                                                                                |
| Cadência            | 1 ponto a cada 5 min em movimento e a cada 10 min parado, escolhido pelo app ([0046](../../decisions/0046-tracking-cadence.md))              |
| Regra 7             | O tempo em movimento é limitado pela distância, a 20 km/h ([0047](../../decisions/0047-moving-time-from-distance.md))                        |
| Prêmio              | Não depende mais da cobertura ([0050](../../decisions/0050-pay-on-arrival.md)): a regra 7 só corrige o número mostrado                       |
| Prazo do rastreio   | 7 dias, em vez de 96 h ([0048](../../decisions/0048-seven-day-tracking-limit.md))                                                            |
| Offline             | Gravar primeiro, enviar depois. Vale a hora do celular; sem internet nunca é falha ([regra 6.2](../../product/business-rules.md#62-durante)) |
| Início sem internet | A API aceita a hora informada pelo celular, entre o vínculo do motorista e agora                                                             |
| Rastreio parado     | Notificação local, sem servidor: 45 min sem posição em movimento, 12 h parado                                                                |
| Guia de bateria     | Fica nesta parte, porque só dá para conferir em aparelho; a parte 05 reserva o lugar na tela                                                 |
| Destino             | "Entregou? Envie o canhoto" sai da posição já recebida, sem outra área armada                                                                |
| Se o app morrer     | A volta automática é melhor esforço; a garantia é o aviso "O rastreio parou"                                                                 |
| Aparelhos de teste  | iPhone e Samsung, do dono                                                                                                                    |

## Fora do escopo

| Item                                               | Onde entra                                                |
| -------------------------------------------------- | --------------------------------------------------------- |
| Push e e-mail pelo servidor                        | Parte 08                                                  |
| Aparência final das telas do motorista             | Parte 05                                                  |
| Analisar GPS falso (o indicador já é gravado)      | Parte 09                                                  |
| Declaração e vídeo de localização em segundo plano | Parte 13 e [checklist](../../product/launch-checklist.md) |
| Biblioteca paga                                    | Só se a etapa 3 ou a 8 reprovar, reabrindo a 0020         |

## Arquivos

```
packages/shared/src/
  rules.ts, tracking.ts            alterar   backend     valores e contrato do início
apps/api/src/loads/
  tracking.service.ts              alterar   backend     início informado pelo celular
  coverage.ts                      alterar   backend     valores de RULES e tempo pela distância
  load-closing.service.ts          alterar   backend     prazo de 7 dias
apps/api/drizzle/                  criar     database    migration com as três travas do prazo
apps/mobile/
  app.config.ts, package.json      alterar   principal   plugins e dependências
  src/entry.ts                     alterar   mobile-ui   registrar as tarefas novas
  src/features/auth/
    session-storage.ts             alterar   mobile-ui   falha de leitura não apaga a sessão
    session-store.ts               alterar   mobile-ui   "ilegível" é diferente de "saiu"
  src/features/account/
    active-load-message.ts         alterar   mobile-ui   "7 dias", vindo de RULES
  src/features/legal/
    terms-content.ts               alterar   mobile-ui   "7 dias", vindo de RULES
  src/features/design-system/
    design-system-screen.tsx       alterar   mobile-ui   exemplo do totem
  src/features/tracking/
    sampling.ts                    criar     mobile-ui   que pontos gravar (função pura)
    handle-locations.ts            alterar   mobile-ui   gravar sempre, enviar se houver sessão
    location-updates.ts            alterar   mobile-ui   opções por plataforma
    tracking-store.ts, -types.ts   alterar   mobile-ui   fase, última posição, último ponto
    upload-queue.ts                alterar   mobile-ui   ordem: início, pontos, canhoto
    flush-task.ts, .web.ts         criar     mobile-ui   envio periódico
    stall-alert.ts, .web.ts        criar     mobile-ui   aviso "O rastreio parou"
    pickup-area.ts, .web.ts        criar     mobile-ui   área de 500 m da coleta
    readiness.ts                   criar     mobile-ui   o que falta ajustar no celular
    readiness-panel.tsx            criar     mobile-ui   "Rastreamento pronto / precisa de ajuste"
    parked-since.ts                criar     mobile-ui   "Parado desde" (função pura)
    tracking-panel.tsx             alterar   mobile-ui   consentimento antes do início
    shipper-tracking.tsx           alterar   mobile-ui   mensagens do embarcador
docs/architecture/                 alterar   principal   loads.md e mobile.md
docs/product/                      alterar   principal   regras 6.2, 6.4 e 7, e mvp.md
```

## Contratos

### O caminho de uma posição

```
sistema entrega a posição ─▶ sampling decide ─▶ fila em tracking.db ─▶ lote de até 500 ─▶ API
                                   │
                                   └─▶ última posição recebida (sempre, sobrescreve a anterior)
```

### Valores novos em `RULES`

| Nome                         | Valor | Uso                                                           |
| ---------------------------- | ----- | ------------------------------------------------------------- |
| `POINT_MOVING_MINUTES`       | 5     | Intervalo entre pontos em movimento                           |
| `POINT_PARKED_MINUTES`       | 10    | Intervalo entre pontos parado, o sinal de vida                |
| `PARKED_RADIUS_METERS`       | 300   | Substitui `STATIONARY_METERS`; o app e a API usam o mesmo     |
| `MOVING_GAP_ALLOWED_MINUTES` | 30    | Substitui `MOVING_GAP_ALLOWED_MS`                             |
| `STALL_ALERT_MOVING_MINUTES` | 45    | Aviso "O rastreio parou" em movimento                         |
| `STALL_ALERT_PARKED_HOURS`   | 12    | O mesmo aviso, parado                                         |
| `SILENT_AFTER_MINUTES`       | 30    | "Aguardando sinal" no site; hoje são 10, menos que a cadência |
| `MOVING_SPEED_FLOOR_KMH`     | 20    | Velocidade que converte distância em tempo na regra 7         |
| `TRACKING_MAX_DAYS`          | 7     | Substitui `TRACKING_MAX_HOURS` (96)                           |

`SYNC_DEADLINE_HOURS` e `UNPROVEN_SYNC_HOURS` continuam em 96.

### Que pontos gravar (`sampling.ts`)

Função pura. Recebe a posição nova, o último ponto gravado e a última posição recebida. Nesta ordem:

1. Sem ponto gravado: grava.
2. Mais antiga que a última recebida: descarta.
3. Mais de 10 min 30 s desde a última recebida, e ela não foi gravada: **grava a última recebida** e segue.
4. A menos de 300 m do último ponto gravado: grava se passaram 10 min. Senão, grava se passaram 5 min.
5. Os intervalos têm 30 s de folga: o Android entrega um pouco antes ou depois do pedido.
6. A posição nova vira a última recebida, gravada ou não.

A regra 3 protege o dinheiro do motorista. O iPhone não entrega nada com o caminhão parado; sem ela, o último
ponto fica quilômetros antes do pernoite e a noite inteira conta como movimento sem sinal. A última posição
também entra na fila antes do canhoto, da confirmação de sincronização e de cada envio periódico.

### Cobertura (regra 7)

Para cada intervalo entre dois pontos a 300 m ou mais, em minutos:

```
movimento = menor(duração, distância em linha reta ÷ 20 km/h)
falta     = maior(0, movimento − 30 − queda do servidor no intervalo)
```

Sem posição num dos lados, como antes do primeiro ponto, `movimento` é a duração. Intervalos a menos de 300 m
continuam cobertos por inteiro.

### Prazo de 7 dias

| Onde                                          | Hoje           | Passa a ser                |
| --------------------------------------------- | -------------- | -------------------------- |
| Ponto, canhoto e "Encerrar carga" aceitos até | 96 h do início | 7 dias do início           |
| Entrega não comprovada decidida depois de     | 192 h          | 7 dias mais 96 h, ou 264 h |
| Textos do app                                 | "96 horas"     | "7 dias"                   |

As travas `loads_unproven_after_window`, `loads_close_within_limit` e `delivery_receipts_within_limit` são
recriadas numa migration nova; a `0026` não é editada. Os testes que usam 96, 100, 191 e 192 h passam a calcular
pelo `RULES`.

### Opções do `expo-location`

| Opção               | Android                                    | iOS                                             |
| ------------------- | ------------------------------------------ | ----------------------------------------------- |
| `distanceInterval`  | 0, para receber posição também parado      | 100 m; **nunca perto de 300 m** (ver a 0046)    |
| `timeInterval`      | 5 min                                      | Não existe nesta plataforma                     |
| `deferredUpdates*`  | Não usar                                   | Não usar: prende na memória a posição da parada |
| `foregroundService` | Só com o app aberto; o sistema recusa fora | Não existe nesta plataforma                     |

Ao voltar para a frente, o app confere se o serviço do Android está entre as opções da tarefa e, se não estiver,
registra de novo com ele.

### Estado no celular (`tracking.db`)

- `active` ganha `phase` (`armed`, `starting` ou `tracking`), `consented_at`, `started_at`, as coordenadas de
  coleta e destino, e se o aviso do destino já saiu.
- `latest` e `last_stored`: uma linha cada. Precisam sobreviver ao app morto.
- `armed`: consentiu, espera a coleta, sem GPS contínuo. `starting`: gravando, a API ainda não sabe.
- Nada foi publicado: a tabela pode ser recriada, sem migração.
- Sair, trocar ou excluir a conta apaga tudo, desarma a área e cancela os avisos (seção 6.3).

### Início do rastreio

`POST /driver/loads/:id/tracking` ganha dois campos opcionais, sem mudar o banco:

```ts
{ consentVersion: string; consentedAt?: string; startedAt?: string } // ISO 8601, hora do celular
```

- A API limita `startedAt` entre o vínculo do motorista e agora. Ausente, vale agora, como hoje.
- `consentedAt` nunca é depois de `startedAt`. Repetir a chamada não muda nada.
- Ordem de envio: início, pontos, canhoto ou confirmação. Um `404` continua apagando tudo.
- O texto do consentimento passa a citar a área da coleta e ganha versão nova.

### Sessão em segundo plano

- Erro ao ler o armazenamento seguro **não apaga** a sessão. Só conteúdo lido e inválido é apagado.
- Sem sessão legível, a posição é gravada na fila e o rastreio continua; o envio espera.
- Só sair da conta, `401` ou conta excluída desligam o rastreio.

### Textos

| Onde                    | Texto                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Aviso, rastreio parou   | **O rastreio parou** · Toque para abrir o app e continuar. O que já foi gravado está guardado. |
| Aviso, chegou à coleta  | **Rastreio ligado** · Você chegou à coleta. Abra o app uma vez para manter o rastreio firme.   |
| Aviso, perto do destino | **Entregou? Envie o canhoto.** · Tire a foto a até 2 km do destino.                            |
| Motorista, à espera     | O rastreio liga sozinho quando você chegar à coleta.                                           |
| Embarcador, parado      | Parado desde 21:40                                                                             |
| Embarcador, sem sinal   | Aguardando sinal do motorista; os dados serão sincronizados depois.                            |

Nenhum aviso mostra endereço, coordenada ou código: aparecem na tela bloqueada.

### O que o celular precisa ter ajustado

| Item                        | Bloqueia? | Como ajustar                                                                    |
| --------------------------- | --------- | ------------------------------------------------------------------------------- |
| Localização "sempre"        | Sim       | Ajustes do app                                                                  |
| GPS ligado                  | Sim       | Ajustes do sistema                                                              |
| Notificações                | Não       | Pedido do sistema, depois do consentimento                                      |
| Bateria sem restrição       | Não       | Ajuste de bateria do Android, com o passo a passo de Samsung, Xiaomi e Motorola |
| Não fechar o app arrastando | Não       | Só orientação                                                                   |

### Roteiro em aparelho

Build `preview`, e não `development`: em segundo plano o app precisa do próprio JavaScript, sem o Metro. Só
contas e cargas sintéticas.

| #   | Cenário                                                       | Duração     |
| --- | ------------------------------------------------------------- | ----------- |
| A   | Dirigir com a tela bloqueada e outro app aberto               | 1 h         |
| B   | O mesmo em modo avião, e depois voltar a rede                 | 1 h         |
| C   | Pernoite: parado a noite toda, fora da tomada, e dirigir cedo | 8 h ou mais |
| D   | Fechar o app arrastando e dirigir                             | 1 h         |
| E   | Reiniciar o celular, não abrir o app e dirigir                | 1 h         |
| F   | Chegar à coleta com o app fechado, com e sem internet         | 30 min      |

Anotar por cenário: pontos gravados, maior buraco, cobertura, bateria gasta e versão do sistema.

## Etapas

As etapas 1 a 3 não têm tela e vêm primeiro, porque testam cedo o maior risco do produto.

1. Valores em `RULES`, `sampling.ts`, última posição, opções por plataforma e a regra 7 no `coverage.ts`
   (AC-07.1 a AC-07.4, AC-07.19).
2. Sessão e gravação em segundo plano (AC-07.5, AC-07.6).
3. Ensaio dos cenários A a E no iPhone e no Samsung, com o que existe até aqui. Reprovou: parar e rever a 0020
   antes de construir o resto.
4. Prazo de 7 dias: migration, API e textos (AC-07.20, AC-07.21).
5. Envio periódico e aviso "O rastreio parou" (AC-07.7 a AC-07.9).
6. Consentimento antecipado, área da coleta e início offline (AC-07.10 a AC-07.13).
7. Pronto ou precisa de ajuste, aviso do destino e mensagens do embarcador (AC-07.14 a AC-07.16).
8. Roteiro completo nos dois aparelhos (AC-07.17, AC-07.18).

## Critérios de aceite

### AC-07.1 — Cadência

- **Dado** um rastreio ligado
- **Quando** o caminhão anda e depois para
- **Então** a fila recebe 1 ponto a cada 5 min andando e 1 a cada 10 min parado, mesmo com posições mais frequentes
- **Prova:** teste `apps/mobile/src/features/tracking/sampling.test.ts`

### AC-07.2 — Pernoite sem nenhuma posição

- **Dado** um iPhone que não entrega posições com o caminhão parado
- **Quando** o caminhão para 8 h e volta a andar
- **Então** a última posição antes da parada entra na fila e a parada fica entre dois pontos a menos de 300 m
- **Prova:** teste `apps/mobile/src/features/tracking/sampling.test.ts`

### AC-07.3 — Viagem de três dias paga o motorista

- **Dado** uma viagem simulada de 72 h com paradas e pernoites, filtrada pela cadência nova
- **Quando** a API calcula a cobertura (regra 7)
- **Então** o resultado é de pelo menos 99 %
- **Prova:** teste `apps/api/src/loads/coverage.spec.ts`

### AC-07.4 — Última posição antes do canhoto

- **Dado** uma última posição que ainda não foi para a fila
- **Quando** o motorista envia o canhoto ou o app confirma a sincronização
- **Então** ela é enviada antes
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx`

### AC-07.5 — Sessão ilegível não desliga o rastreio

- **Dado** um rastreio ligado e o armazenamento seguro com erro de leitura
- **Quando** chega uma posição
- **Então** ela é gravada, o rastreio continua e a sessão não é apagada
- **Prova:** teste `apps/mobile/src/features/tracking/background-session.test.ts`

### AC-07.6 — Sair da conta desliga tudo

- **Dado** um rastreio armado ou ligado
- **Quando** o motorista sai da conta
- **Então** param o GPS, a área, o envio periódico e os avisos, e a fila é apagada (seção 6.3)
- **Prova:** teste `apps/mobile/src/features/tracking/background-session.test.ts`

### AC-07.7 — Envio sem posição nova

- **Dado** pontos na fila e o caminhão parado
- **Quando** o sistema roda o envio periódico com rede
- **Então** a última posição e a fila são enviadas sem abrir o app
- **Prova:** teste `apps/mobile/src/features/tracking/flush-task.test.ts`

### AC-07.8 — O rastreio parou

- **Dado** um rastreio em movimento, com ou sem internet
- **Quando** passam 45 min sem nenhuma posição
- **Então** o celular mostra "O rastreio parou", e abrir o app retoma a gravação mesmo offline
- **Prova:** teste `apps/mobile/src/features/tracking/stall-alert.test.ts`

### AC-07.9 — Parada não é alarme falso

- **Dado** uma última posição a menos de 20 km/h ou a menos de 300 m do último ponto
- **Quando** passam 45 min sem posição
- **Então** nenhum aviso aparece antes de 12 h
- **Prova:** teste `apps/mobile/src/features/tracking/stall-alert.test.ts`

### AC-07.10 — Nada de localização antes do consentimento

- **Dado** um motorista que colou o código e ainda não concordou
- **Quando** a tela da carga aparece
- **Então** nenhuma permissão é pedida, nenhuma posição é lida e nenhuma área é armada
- **Prova:** teste `apps/mobile/src/features/tracking/pickup-area.test.tsx`

### AC-07.11 — Início na coleta

- **Dado** um motorista que concordou
- **Quando** ele entra nos 500 m da coleta, ou já está lá ao concordar
- **Então** o rastreio liga sozinho; fora da área, "Iniciar rastreio agora" continua disponível
- **Prova:** teste `apps/mobile/src/features/tracking/pickup-area.test.tsx`

### AC-07.12 — Início sem internet

- **Dado** um celular sem internet na coleta
- **Quando** o rastreio liga e a rede volta horas depois
- **Então** o app envia primeiro o início com a hora do celular, e a API aceita os pontos gravados no meio
- **Prova:** teste `apps/mobile/src/features/tracking/pickup-area.test.tsx`

### AC-07.13 — Hora de início limitada

- **Dado** um início com hora anterior ao vínculo do motorista ou no futuro
- **Quando** a API recebe
- **Então** ela grava a hora do vínculo ou a hora atual, e repetir o envio não muda nada
- **Prova:** teste `apps/api/src/loads/tracking.int-spec.ts`

### AC-07.14 — Pronto ou precisa de ajuste

- **Dado** um celular com um item da tabela desajustado
- **Quando** o motorista abre a carga
- **Então** vê "Precisa de ajuste", o item e um botão que abre o ajuste certo; tudo certo, vê "Rastreamento pronto"
- **Prova:** teste `apps/mobile/src/features/tracking/readiness.test.tsx`

### AC-07.15 — Entregou? Envie o canhoto

- **Dado** um rastreio ligado
- **Quando** chega uma posição a até 2 km do destino
- **Então** o aviso aparece uma única vez e o rastreio continua até o canhoto (regra 6.4)
- **Prova:** teste `apps/mobile/src/features/tracking/stall-alert.test.ts`

### AC-07.16 — Mensagens calmas para o embarcador

- **Dado** um embarcador com a carga aberta
- **Quando** os últimos pontos ficam a menos de 300 m entre si, ou faltam pontos há 30 min
- **Então** ele vê "Parado desde" com a hora, ou "Aguardando sinal do motorista"; nunca um alarme
- **Prova:** teste `apps/mobile/src/features/tracking/parked-since.test.tsx`

### AC-07.17 — Viagem real

- **Dado** um iPhone e um Samsung com a build `preview`
- **Quando** os cenários A, B, C e F do roteiro são feitos
- **Então** cada um termina com pelo menos 90 % de cobertura e nenhum ponto gravado se perde
- **Prova:** manual, tabela do roteiro preenchida no PR, com aparelho, versão do sistema e capturas

### AC-07.18 — App morto

- **Dado** um iPhone e um Samsung com o rastreio ligado
- **Quando** os cenários D e E do roteiro são feitos
- **Então** o rastreio volta sozinho ou o aviso "O rastreio parou" aparece
- **Prova:** manual, tabela do roteiro preenchida no PR, com o que cada sistema fez

### AC-07.19 — Noite calada não vira falta

- **Dado** dois pontos com 8 h e 5 km entre eles
- **Quando** a API calcula a cobertura (regra 7)
- **Então** o intervalo conta como coberto; com 400 km no mesmo tempo, continua contando como falta
- **Prova:** teste `apps/api/src/loads/coverage.spec.ts`

### AC-07.20 — Prazo de 7 dias

- **Dado** um rastreio iniciado há mais de 96 h e menos de 7 dias
- **Quando** chegam um ponto, o canhoto ou o encerramento do embarcador
- **Então** a API e o banco aceitam; depois de 7 dias, recusam (regra 6.4)
- **Prova:** teste `apps/api/src/loads/routines.int-spec.ts`

### AC-07.21 — Entrega não comprovada espera a sincronização

- **Dado** uma carga sem canhoto nem encerramento
- **Quando** passam 7 dias do início
- **Então** ela só é decidida 96 h depois, e um canhoto fotografado dentro do prazo ainda vale
- **Prova:** teste `apps/api/src/loads/routines.int-spec.ts`

## Riscos e em aberto

Nenhuma pergunta espera o dono. O que sobra é risco, com o que fazer.

| Risco ou pergunta                                                                                                         | Padrão se ninguém responder                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A build `preview` só aceita API em `https`, e a API não está publicada                                                    | Túnel `https` gratuito para o Mac durante o teste, com dados sintéticos, ligado pelo dono |
| Build de iPhone pelo EAS exige conta paga da Apple                                                                        | Instalar pelo Xcode com Apple ID gratuito; a instalação expira em poucos dias             |
| O Android pode segurar as posições com o celular imóvel e fora da tomada                                                  | Medir no cenário C; a 0047 protege o prêmio e a bateria sem restrição reduz o problema    |
| Fora do app aberto, o Android recusa o serviço com notificação: na coleta, o rastreio começa com poucas posições por hora | Ligar mesmo assim e pedir, no aviso, para abrir o app uma vez                             |
| iPhone fechado à força: a documentação do Expo diz que o rastreio para, e há relatos de que o iOS 26 não reabre o app     | Contar só com o aviso; medir no cenário D                                                 |
| O iPhone decide quando roda o envio periódico, muitas vezes só de madrugada                                               | Aceitar: parado, o embarcador pode ver "Aguardando sinal", e a cobertura não muda         |
| Não há Xiaomi nem Motorola para o teste, e cada marca economiza bateria de um jeito                                       | Escrever o guia pela documentação e marcar "não verificado em aparelho" no PR             |
| Viagem curta com o celular calado fica mais fácil de aprovar ([0047](../../decisions/0047-moving-time-from-distance.md))  | Aceitar; a parte 09 olha padrões suspeitos                                                |

## Decisões tomadas na execução

Vazio até a parte começar.
