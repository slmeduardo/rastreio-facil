# 24 — Regras de negócio que o código não seguia

- **Status:** em execução
- **Branch:** `fix/audit-rules`
- **Regras:** 3, 4.2, 5.1, 5.4 a 5.6, 6.1 a 6.4, 7 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Fechar as divergências entre `business-rules.md` e o código que a auditoria de conformidade de 2026-12-20 achou e
que não dependem do dono. Deu certo quando:

- a cobertura ao vivo de uma viagem longa e perfeita fica em 100%;
- passadas as 96 h de rastreio, o celular para de coletar, o embarcador não vê mais "Encerrar carga" e os dois sabem
  quando sai o resultado;
- o embarcador de uma carga com Pix devolvido não recebe promessa de crédito;
- o embarcador vê o primeiro nome do motorista (ADR 0029), e os textos de cadastro dizem a verdade;
- consentimento e termos dizem quem vê os pontos e de onde vem o mapa do app;
- o motorista com carga vinculada vê correção, cancelamento e liberação sem reabrir o app.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto". A parte 07 continua guardada.

| Tema                                        | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cobertura ao vivo (M1)                      | A cobertura de `live` (lista, detalhe e rastreio do embarcador) passa a considerar **todos** os pontos da carga entre `trackingStartedAt` e agora, não só os 5.000 mais novos. Os 5.000 continuam limitando só o que vai para o mapa e as demais contas (km restante, silêncio, parada). Para não ler dezenas de milhares de pontos, o banco devolve só os **buracos**: com `lag()` por carga, os pares de pontos consecutivos separados por mais de 30 min (com as duas posições), mais o primeiro e o último ponto de cada carga. A conta em TypeScript reproduz exatamente `coveragePercent` (buraco parado < 300 m conta inteiro; em movimento só falta o que passa de 30 min; antes do primeiro ponto é movimento; o fim de `live` não tem posição). Um teste compara a conta nova com `coveragePercent` sobre pontos sorteados                                                                                                                            |
| Fim do prazo de rastreio (M3)               | `DriverLoad` ganha `trackingEndsAt` (ISO; `trackingStartedAt + RULES.TRACKING_MAX_HOURS`; `null` quando `linked`) e `Load` ganha `trackingEndsAt` e `resultBy` (ISO; `trackingStartedAt + TRACKING_MAX_HOURS + UNPROVEN_SYNC_HOURS`), os dois só em `tracking`. No celular, com o relógio corrigido pelo servidor (parte 21), quando o prazo passa: as atualizações de posição param (a fila continua enviando o que já foi coletado, inclusive um canhoto já tirado), o botão do canhoto some e a viagem mostra o aviso "O prazo de 96 h do rastreio acabou. Se você tirou a foto do canhoto antes, ela ainda é enviada. Sem a foto, a carga termina como entrega não comprovada até {data e hora}." O botão "Interromper a viagem" continua. Na web, passado `trackingEndsAt`, "Encerrar carga" some e o totem mostra o título "Prazo do rastreio encerrado" com a nota "Sem foto do canhoto, a carga termina como entrega não comprovada até {data e hora}." |
| Pix devolvido na carga paga (M2, só a tela) | `Load.pix` ganha `returned: boolean` (verdade quando `wasReturned` da parte 20 vale para a cobrança). Com `returned`, o totem de `paid` sem código mostra o título "Pix devolvido" e a nota "O pagamento desta carga foi devolvido pelo banco. Fale com o suporte." e a ação "Cancelar carga" não aparece. O destino da carga (fechar, cancelar sem crédito) é decisão do dono                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Primeiro nome do motorista (F1, M4)         | `Load` ganha `driverFirstName: string \| null`: o primeiro nome (primeira palavra de `users.name`, sem espaços nas pontas) do motorista vinculado, só em `linked` e `tracking`; `null` nos outros casos e se a conta do motorista foi excluída. Nada além do primeiro nome (ADR 0029). A tela da carga mostra "Motorista: {nome}" no totem de `linked` e `tracking`. Texto de ajuda do nome: motorista "O embarcador da carga vê só seu primeiro nome."; embarcador "Aparece no topo do site." (o motorista não vê nada do embarcador, regra 5.3)                                                                                                                                                                                                                                                                                                                                                                                                               |
| Quem vê os pontos (M5)                      | O consentimento diz: "Quem vê: o embarcador desta carga, só enquanto ela está em rastreio, e a equipe de suporte, quando precisa resolver um problema." e `CURRENT_TRACKING_CONSENT_VERSION` continua `draft` (ainda não há versão publicada). Nos termos, "A equipe pode consultar o banco de dados" vira "A equipe de suporte pode ver os dados de uma carga, inclusive os pontos de rastreio, para resolver um problema. Quem tem esse acesso: [A CONFIRMAR]." e o parágrafo do mapa cita também o OpenFreeMap: "Os mapas vêm do OpenStreetMap (no site) e do OpenFreeMap (no app do motorista), que recebem o endereço IP do aparelho e a região do mapa exibida."                                                                                                                                                                                                                                                                                          |
| Início do rastreio (M6)                     | O totem de `linked` deixa de dizer que o rastreio liga sozinho: "O motorista inicia o rastreio no app ao sair para a coleta." e o item de 300 m sai                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Carga vinculada sem recarregar (M7)         | A tela do motorista consulta a carga ativa de novo a cada 60 s enquanto a carga está `linked` e o app está em primeiro plano (o padrão que já existe para offline e rastreio; sem timer duplicado)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Nome da carga para o motorista (M8)         | As telas de carga vinculada e em viagem mostram o nome da carga quando existe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Pix vencido (M9)                            | Quando o relógio zera, a tela mostra "Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação." até a API dizer `expired`; só então "Pix vencido. Nada foi cobrado. Crie outra carga."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Fora do escopo

| Item                                                               | Onde entra                             |
| ------------------------------------------------------------------ | -------------------------------------- |
| O que fazer com a carga paga cujo Pix foi devolvido                | Decisão do dono (artifact)             |
| Reter o prêmio quando há MED depois do vínculo                     | Decisão do dono (parte 20)             |
| Pix (cobranças, pagamentos, devoluções) no painel                  | Próxima parte                          |
| Revisão registrada do suporte, banimento avulso de aparelho ou CPF | Decisão do dono                        |
| Exclusão de conta banida                                           | Decisão jurídica do dono               |
| Liberar o motorista logo no fim das 96 h                           | Decisão do dono; parte 07 muda o prazo |

## Arquivos

```text
apps/api/src/loads/tracking.service.ts, live-coverage.ts (novo)   alterar  buracos no banco, cobertura com todos os pontos
apps/api/src/loads/loads.service.ts, driver-loads.service.ts       alterar  trackingEndsAt, resultBy, pix.returned, driverFirstName
packages/shared/src/load.ts                                        alterar  campos novos
apps/mobile/src/features/load/load-totem.ts, load-actions.tsx      alterar  fim do prazo, Pix devolvido, motorista, texto do início
apps/mobile/src/features/load/pix-payment.tsx                      alterar  prazo acabou sem a API
apps/mobile/src/features/driver/driver-home.tsx, trip-screen.tsx, active-load.tsx  alterar  fim do prazo, nova consulta, nome da carga
apps/mobile/src/features/tracking/*                                alterar  parar a coleta no fim do prazo
apps/mobile/src/features/tracking/tracking-texts.ts                alterar  consentimento
apps/mobile/src/features/legal/terms-content.ts                    alterar  suporte e OpenFreeMap
apps/mobile/src/features/auth/signup-screen.tsx, account/edit-name-screen.tsx  alterar  ajuda do nome
docs/product/business-rules.md, docs/architecture/loads.md, mobile.md  alterar
```

## Contratos

Sem rota nova nem código de erro novo. Campos novos nas respostas (os esquemas de resposta aceitam campos a mais
desde a parte 23):

- `DriverLoad.trackingEndsAt: string | null`;
- `Load.trackingEndsAt?: string`, `Load.resultBy?: string` (só em `tracking`);
- `Load.pix.returned: boolean`;
- `Load.driverFirstName: string | null`.

Textos da interface: exatamente os da tabela "Decisões fixas".

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Cobertura ao vivo com todos os pontos. Fecha AC-24.1.
2. Fim do prazo de rastreio no app e na web. Fecha AC-24.2 e AC-24.3.
3. Pix devolvido, primeiro nome do motorista e textos de cadastro. Fecha AC-24.4 e AC-24.5.
4. Consentimento, termos e início do rastreio. Fecha AC-24.6.
5. Carga vinculada, nome da carga e Pix vencido. Fecha AC-24.7 e AC-24.8.

## Critérios de aceite

### AC-24.1 — Cobertura ao vivo de viagem longa

- **Dado** uma carga em rastreio com mais de 5.000 pontos sem buraco desde o início
- **Quando** o embarcador vê a carga
- **Então** a cobertura é 100%, e para pontos sorteados (com buracos parados e em movimento) ela é igual à de
  `coveragePercent`
- **Prova:** teste `apps/api/src/loads/live-numbers.int-spec.ts`

### AC-24.2 — Fim do prazo no app do motorista

- **Dado** uma carga em rastreio cujo `trackingEndsAt` já passou pelo relógio corrigido
- **Quando** o motorista abre a viagem
- **Então** as atualizações de posição param, o botão do canhoto some, o aviso do fim do prazo aparece com a data, e
  "Interromper a viagem" continua
- **Prova:** teste `apps/mobile/src/features/driver/trip-screen.test.tsx`

### AC-24.3 — Fim do prazo na web

- **Dado** uma carga em rastreio cujo `trackingEndsAt` já passou
- **Quando** o embarcador abre a carga
- **Então** "Encerrar carga" não aparece e o totem mostra "Prazo do rastreio encerrado" com a data de `resultBy`; a API
  devolve `trackingEndsAt` e `resultBy` só em `tracking`
- **Prova:** teste `apps/mobile/src/features/load/load-totem.test.ts`

### AC-24.4 — Pix devolvido não promete crédito

- **Dado** uma carga `paid` cuja cobrança foi devolvida
- **Quando** o embarcador abre a carga
- **Então** vê "Pix devolvido" com o texto de suporte, sem "Cancelar carga" e sem promessa de crédito; a API devolve
  `pix.returned: true`
- **Prova:** teste `apps/api/src/loads/loads.int-spec.ts`

### AC-24.5 — Primeiro nome do motorista

- **Dado** uma carga `linked` ou `tracking` com motorista "Ana Maria Souza"
- **Quando** o embarcador lê a carga
- **Então** a API devolve `driverFirstName: "Ana"` e nada mais do motorista, `null` em outros estados, e a tela mostra
  "Motorista: Ana"
- **Prova:** teste `apps/api/src/loads/loads.int-spec.ts`

### AC-24.6 — Consentimento e termos dizem quem vê

- **Dado** o consentimento de rastreio e os termos
- **Quando** o motorista os lê
- **Então** a equipe de suporte e o OpenFreeMap aparecem, e o totem de `linked` não diz que o rastreio liga sozinho
- **Prova:** teste `apps/mobile/src/features/legal/terms-content.test.ts`

### AC-24.7 — Carga vinculada se atualiza

- **Dado** um motorista com carga `linked` e o app aberto
- **Quando** o embarcador corrige um endereço ou libera o motorista
- **Então** em até 60 s a tela mostra a mudança, sem timer duplicado
- **Prova:** teste `apps/mobile/src/features/driver/driver-home.test.tsx`

### AC-24.8 — Pix vencido sem a API

- **Dado** um Pix cujo relógio zerou e a API ainda diz `pending`
- **Quando** o embarcador olha a tela
- **Então** vê "Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação." e só com `expired` vê "Nada foi
  cobrado"
- **Prova:** teste `apps/mobile/src/features/load/pix-payment.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                                | Padrão se ninguém responder                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Carga paga com Pix devolvido fica presa (não fecha, não cancela) | Fica como está, com o texto de suporte; o dono decide o destino       |
| Motorista preso à carga por mais 96 h depois do prazo            | Pode interromper a viagem; liberar na hora é decisão do dono          |
| Termos com [A CONFIRMAR]                                         | Revisão jurídica antes do lançamento                                  |
| Consulta de buracos lenta em carga com muitos pontos             | Usa o índice de `tracking_points` por carga e horário; medir no teste |

## Decisões tomadas na execução

Só o que a spec não previa.

- O contrato do motorista só ganhou `DriverLoad.trackingEndsAt`; o aviso do app calcula o instante do resultado somando
  `RULES.UNPROVEN_SYNC_HOURS` e formata com `shortDate`/`clockTime` ("dd/mm às HH:MM"). O totem da web usa
  `formatDateTime` (dia/mês, hora:minuto), o mesmo formato da linha do tempo.
- "Motorista: {nome}" entrou como prop opcional `driver` do `Totem` (linha sob o título, também no rótulo acessível),
  sem mexer nos rodapés fixos de cada estado.
- `pix.returned` em lote (`PixRecordsService.returnedByLoad`) usa três consultas fixas (cobranças, reversões e
  pagamentos extras), com a mesma regra de `wasReturned` e sem locks de leitura.
- A consulta de buracos usa `WITH windows ... AS MATERIALIZED` para manter o filtro `loads.status = 'tracking'` fora
  do índice de `tracking_points`; o intervalo por carga usa o índice primário `(load_id, recorded_at)` (conferido com
  `EXPLAIN`).
- Fim do prazo no app: a tarefa em segundo plano lê `trackingEndsAt` do retrato da carga no aparelho, descarta novas
  posições e, enquanto houver canhoto ou pontos na fila, mantém a coleta viva e repete o envio (`hasPendingUpload`);
  quando a fila esvazia, para as atualizações. O mesmo critério vale em `syncTracking` e no efeito da viagem. Depois do
  prazo, a viagem continua mostrando o estado do canhoto já salvo ("Canhoto salvo no celular", "Enviar agora"). O
  estado expirado é limpo se o relógio corrigido voltar para antes do prazo. `syncTracking` ignora uma resposta `linked`
  do mesmo carregamento pedida antes ou durante um `startTracking`, para não apagar o rastreio recém-iniciado.
- A cobertura ao vivo (`loads.service.ts` e `tracking.service.ts`) é medida até
  `min(agora, trackingEndsAt(startedAt))`, na janela de buracos e em `liveCoveragePercent`, para uma carga perfeita
  continuar em 100% depois do prazo.
- Na web, `trackingExpired` e `loadTotem` usam o relógio corrigido (`correctedNow()`) por padrão, igual ao app.
- `driverFirstName` virou o módulo `driver-first-name.ts`: primeira palavra feita só de letras (`\p{L}`), apóstrofos e
  hífens, pulando `sr`, `sra`, `dr`, `dra` e `srta` (com ou sem ponto, sem diferenciar maiúsculas); sem palavra válida,
  `null`.
- `canReleaseDriver` fica ausente quando `pix.returned` é verdade, porque a API recusa a liberação nesse caso.
- Na consulta de buracos, `extract(epoch ...)` só ocorre no `SELECT` externo, após o filtro de buracos; o CTE mantém
  `lag()` e os `min`/`max` sobre `recorded_at`.
