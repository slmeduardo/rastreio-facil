# Cargas e rastreio

A vida de uma carga na API: criar, pagar, vincular, rastrear, comprovar e encerrar. Regras: seções 5 a 10
de [business-rules.md](../product/business-rules.md). O dinheiro fica em [payments.md](payments.md) e as
telas em [mobile.md](mobile.md).

## Rotas de carga

**Rotas** (só embarcador): `GET /loads/quote`, `POST /loads`, `GET /loads` (100 mais recentes),
`GET /loads/:id` e `PATCH /loads/:id/addresses` (corrige coleta/entrega em `paid`/`linked`, até 2 vezes;
`409 addresses_locked` fora disso e `409 address_edits_exhausted` depois de 2). `POST /loads` é idempotente
por `requestId`; no máximo 3 cargas aguardando pagamento `[A CONFIRMAR]`; provedor fora do ar desfaz a carga
(`503 pix_unavailable`), que some das listas.

**O que a carga traz** (parte 04): `name` opcional (até `RULES.LOAD_NAME_MAX_LENGTH`, coluna `loads.name` com
`CHECK`, gravado só em `load-payments.service.ts`), `timeline` (eventos em ordem, montados em `load-timeline.ts`
das horas da carga e dos códigos emitidos, numa consulta só para a lista inteira), `live` nas cargas em rastreio
e, na encerrada, `coveragePercent` (a cobertura gravada no fechamento). O motorista também vê o nome. A saída
de um motorista (liberado ou desistente) entra na linha do tempo na hora de `load_codes.revoked_at`; códigos antigos,
sem essa hora, usam a criação do código seguinte. Na parte 24: `trackingEndsAt` e `resultBy` só em `tracking`
(`trackingStartedAt + TRACKING_MAX_HOURS` e mais `UNPROVEN_SYNC_HOURS`), `pix.returned` (mesma regra de
`wasReturned`, em lote por `PixRecordsService.returnedByLoad` na lista, sem N+1), `driverFirstName` (primeira palavra
de `users.name` feita só de letras, apóstrofos e hífens, pulando `sr`, `sra`, `dr`, `dra` e `srta` com ou sem ponto,
em `driver-first-name.ts`; só em `linked` e `tracking`, `null` nos outros estados e sem nome se a conta do motorista
foi excluída; ADR 0029), `DriverLoad.trackingEndsAt` (`null` em `linked`, ISO em `tracking`) e `canReleaseDriver` só
quando o Pix não foi devolvido (a API recusa a liberação nesse caso).

## Busca de endereço

**Busca de endereço** (0023): `GET /places/search?q=` (só embarcador, até 5 resultados), atrás da porta
`Geocoder`. `GEOCODER` é obrigatório; `fake` (catálogo fixo) segue as mesmas travas do Pix simulado.
`GET /places/reverse?lat=&lng=` (parte 04, "Marcar no mapa") devolve o endereço de um ponto; o `fake` usa o item
do catálogo a até 1 km, senão "Ponto no mapa (lat, lng)". As duas seguem sem limite de taxa até o geocoder real
(parte 11). Provedor real e limite de uso `[A CONFIRMAR]`.

## Código, vínculo e cancelamento

**Código, vínculo e cancelamento** (0025): `markLoadPaid` emite o código (CSPRNG, 30 dias; nunca vai
para log). `GET`/`POST /driver/load` (só motorista, sem id na rota); código errado conta em
`link_code_email` (10 em 60 min, por conta `[A CONFIRMAR]`). O primeiro vence pelas travas de linha, e
`loads_one_active_per_driver` garante 1 carga ativa. `POST /loads/:id/cancel` devolve o preço como
crédito (Pix devolvido por MED ou estorno: `409`, vai ao suporte). Pix devolvido antes do vínculo
(`wasReturned`: qualquer MED, ou estornos acima dos pagamentos a mais): a prévia e o vínculo respondem `invalid_code`, contam como tentativa errada e revogam
o código ativo na mesma transação; o webhook que registra uma devolução também revoga o código ativo
da carga na mesma transação. Excluir conta com crédito exige `acknowledgeBalanceLoss`
(`409 balance_not_acknowledged`). Travas em `drizzle/0015` e `0016`.

## Prévia, interrupção e resultado do motorista

**Prévia, interrupção e resultado** (parte 05, [0053](../decisions/0053-driver-interrupts-trip.md)):
`POST /driver/load/preview` mostra coleta, entrega, distância em linha reta, prêmio e o nome da carga
(`name`, ou `null`) sem vincular; usa o mesmo limite `link_code_email` do vínculo e a mesma resposta
para código inexistente, usado ou devolvido. O código vai no corpo, nunca na URL. `POST /driver/loads/:id/interrupt` (só o motorista da carga, só em
`tracking`, `409 not_tracking` fora disso, repetir não muda nada) encerra na hora como entrega não
comprovada, com `loads.interrupted_at`. A troca de motorista grava `load_codes.revoked_at` e
`revoked_by`. `lastResult` junta cargas encerradas e códigos revogados, e o fim mais novo vence:
`completed`, `unproven_delivery`, `interrupted`, `released`, `cancelled` ou `low_coverage` (só cargas
encerradas antes da parte 14). Num `released`, `dropoffAddress` é o endereço de entrega como estava na
liberação: se houve correção de entrega depois, vale o `fromAddress` da primeira correção posterior
(parte 22). As colunas novas são imutáveis por gatilho (`drizzle/0028`).

## Rastreio

**Rastreio na API** (0026): `POST /driver/loads/:id/tracking` (consentimento: versão e hora em
`loads`, imutáveis) e `POST /driver/loads/:id/points` (lotes de até 500, 128 KiB, 120 envios em
10 min `[A CONFIRMAR]`; `recordedAt` é arredondado para baixo num múltiplo de 10 s
(`TRACKING_POINT_STEP_MS`) antes de gravar, então a chave primária `(load_id, recorded_at)` guarda no
máximo um ponto a cada 10 s por carga — o primeiro que chegar — e repetição não duplica (parte 22). Efeito
aceito: no fechamento pelo canhoto, um ponto até 10 s depois da foto pode ficar, arredondado para antes dela;
pontos de antes do início ou do futuro, com 5 min de folga, são descartados). `GET /loads/:id/tracking`: só o embarcador dono e só em `tracking` (`404`
fora disso), até os 5000 pontos mais novos. **Coordenada nunca vai para log nem para erro.**

**Números ao vivo** (parte 04, `live-numbers.ts`): o rastreio e a lista trazem `remainingKm` (linha reta do último
ponto à entrega, uma casa), `coveragePercent` (a mesma conta do fechamento), `lastSignalAt`, `quietSince` (sem ponto
há `RULES.SIGNAL_QUIET_MINUTES`) e `stoppedSince`. `remainingKm`, `lastSignalAt`, `quietSince` e `stoppedSince` contam
só os pontos na janela que o envio aceita (do início do rastreio ao relógio do banco, com os 5 min de folga), e a
lista lê os pontos de todas as cargas em rastreio numa consulta só (`readNewestTrackingPoints`, os 5000 mais novos).
Sem previsão de chegada: só distância em linha reta.

**Cobertura ao vivo com todos os pontos** (parte 24, AC-24.1, `live-coverage.ts`): `live.coveragePercent` na lista,
no detalhe e no rastreio do embarcador usa **todos** os pontos da carga em `[trackingStartedAt, min(now,
trackingEndsAt)]`, sem a folga de 5 min do relógio; a janela é capada no fim do prazo de rastreio para uma carga
perfeita continuar em 100% depois dele. `readLiveCoverageHoles` faz uma consulta só, com `lag()` sobre `recorded_at`
por carga, devolvendo o primeiro e o último horário e os pares consecutivos separados por mais de
`MOVING_GAP_ALLOWED_MS`, com as duas posições; as conversões `extract(epoch ...)` ficam no `SELECT` externo, depois
do filtro de buracos, e não no CTE. A janela é `MATERIALIZED` (o filtro `loads.status = 'tracking'` fica fora do
índice) e o intervalo por carga usa o índice primário `(load_id, recorded_at)`. `liveCoveragePercent` reproduz
`coveragePercent`: parado (< 300 m) conta inteiro, em movimento só falta o que passa de 30 min, antes do primeiro
ponto é movimento, o fim de `live` não tem posição e sem pontos falta o período menos 30 min. Os 5000 pontos de
`readNewestTrackingPoints` continuam limitando só o mapa e as demais contas.

## Canhoto e encerramento

**Canhoto e encerramento** (0028/0029): `POST /driver/loads/:id/receipt` (só o motorista da carga;
JPEG de até 5 MiB em base64; até 2 km do destino) e `POST /loads/:id/close` (embarcador dono, só em
`tracking`). A cobertura é a função pura `loads/coverage.ts`; o desfecho é decidido sob a trava da
linha e o banco o torna final (`drizzle/0020`). Depois de `trackingEndsAt` o encerramento pelo embarcador responde
`409 load_not_closable` (e a web esconde "Encerrar carga"). Pontos posteriores ao fim são apagados. A foto fica
atrás da porta `ReceiptStorage`, sem URL nem rota de leitura: `RECEIPT_STORAGE=local` (pasta
`RECEIPT_STORAGE_DIR`) só vale em máquina local e é recusado em produção; `RECEIPT_STORAGE=s3`
(parte 15) guarda num balde privado compatível com S3 via `aws4fetch` (SigV4 sobre `fetch`), no
estilo caminho `{S3_ENDPOINT}/{S3_BUCKET}/{chave}`, com `S3_ENDPOINT`, `S3_REGION` (padrão `auto`),
`S3_BUCKET`, `S3_ACCESS_KEY_ID` e `S3_SECRET_ACCESS_KEY`; `S3_ENDPOINT` não leva userinfo, query
nem fragmento, `S3_BUCKET` não leva `/` nem `..`, e produção exige `S3_ENDPOINT` com `https://`. O
`put` manda `Content-Type: image/jpeg` e `If-None-Match: *` (chave repetida responde `412` e vira
`ObjectExistsError`, nunca sobrescreve). Se o `put` falha por outro motivo, o encerramento apaga a
chave em melhor esforço, sem esconder o erro original, para um `PUT` que gravou e estourou o tempo
não deixar foto órfã. `get` com `404` devolve `null` e `delete` com `404` não é erro só quando o
corpo XML traz `<Code>NoSuchKey</Code>` (lido até 8 KiB); outro `404`, como `NoSuchBucket`, é erro.
Redirecionamentos não são seguidos (`redirect: "manual"`): qualquer 3xx é erro. Cada chamada tem
timeout de 20 s, inclusive lendo a resposta, e os erros não trazem a chave secreta nem a assinatura.
O balde privado, com acesso público bloqueado, é responsabilidade do dono
([launch-checklist.md](../product/launch-checklist.md)). No app, a foto
espera em `tracking.db` e sai depois dos pontos. A foto é apagada 90 dias depois do fim da carga
(`RECEIPT_PHOTO_RETENTION_DAYS`, regra 13): `GET /loads/:id/receipt` passa a responder
`410 receipt_expired`; a linha do canhoto fica com `photo_deleted_at`, e o gatilho
`delivery_receipts_immutable` (`drizzle/0033`) só aceita marcar essa coluna uma vez, de `NULL` para
uma data, com a carga encerrada há pelo menos 90 dias e sem mudar mais nada.

## Pagar na chegada

**Pagar na chegada** (parte 14, [0050](../decisions/0050-pay-on-arrival.md)): o canhoto aceito ou o
`POST /loads/:id/close` concluem a carga na hora como `completed`, com qualquer cobertura; o gatilho da carteira
(`drizzle/0022`) credita o prêmio na mesma transação. O encerramento do embarcador usa o relógio do banco lido sob a
trava, grava `closed_by = shipper` e calcula a cobertura com os pontos que já chegaram; ela fica congelada e é só
informação. No canhoto, o fim oficial é a hora da foto limitada ao relógio do banco, mas só são descartados os
pontos gravados depois da foto, no relógio do celular (o mesmo dos pontos): um celular adiantado, dentro da folga
aceita, não perde os últimos pontos. O encerramento do embarcador e a interrupção do motorista guardam todo ponto que
já chegou: ele foi gravado antes do encerramento, mesmo que um celular adiantado marque hora posterior. Depois do fim, pontos recebem `404` (o app para o GPS e limpa a fila) e um canhoto devolve o estado sem
guardar a foto. O banco recusa `low_coverage` novo e encerramento do embarcador fora de `tracking`, sem `completed` ou
depois do limite de rastreio (`drizzle/0031`). `shipper_closed_at` e `points_synced_at` são legado, sem escrita nova: a
rotina conclui na primeira volta a carga que a regra antiga deixou pendente, no `shipper_closed_at` dela.

## Rotinas

**Rotinas** (0031, `PeriodicTask`, em lotes, com trava de linha para mais de uma instância): cobrança
vencida consulta o provedor antes de expirar (ver [payments.md](payments.md#expiração-do-pix)); código
sem uso vira `code_expired` + crédito (60 s; Pix devolvido: só o código expira e vai ao suporte);
sem canhoto nem confirmação em 96 h de rastreio vira `unproven_delivery` só depois de mais 96 h de
janela de envio `[A CONFIRMAR]` (5 min): canhoto fotografado
dentro das 96 h ainda vale; foto, ponto e confirmação posteriores não (`drizzle/0026`); 90 dias após o fim, os pontos viram `route_summaries` (1 h; até 50 posições
com 2 casas `[A CONFIRMAR]`) e as fotos dos canhotos saem do armazenamento e ganham
`photo_deleted_at` (`receipt-retention.service.ts`, 1 h, em lotes de 100; apagar um arquivo que já
não existe não falha); cobranças e livros de crédito saem depois de `financial_retention()`
(24 h), com as travas ligadas.

## Sinais de fraude

**Sinais de fraude** (parte 09; `loads/fraud-flags.service.ts`): tarefa diária (`PeriodicTask`, `run()` público)
que grava em `fraud_flags` (só de inclusão; gatilhos recusam `UPDATE`, `DELETE` e `TRUNCATE`) e **nunca mexe em
dinheiro**. Cada sinal tem `dedupe_key` único e a gravação usa `ON CONFLICT DO NOTHING`, então rodar duas vezes não
duplica. Só olha dados recentes: cargas fechadas nos últimos 8 dias; `repeated_pair` conta cargas `closed` +
`completed` dos últimos 30 dias; `many_releases` conta códigos `revoked` (com `revoked_by` preenchido e `used_by`
motorista) dos últimos 7 dias. Sinais por carga (`mocked_location`, `fast_receipt`, `short_trip`) usam a carga na
`dedupe_key`; os dois por janela usam o início da semana ISO pelo relógio do banco (`date_trunc('week', now())`),
um alerta por par (embarcador + motorista) ou por motorista por semana:

- `mocked_location`: canhoto com `is_mocked` ou mais de `RULES.FRAUD_MOCKED_POINTS_PERCENT`% dos pontos com
  `is_mocked` (dos `tracking_points`, ou `route_summaries.mocked_count` quando os pontos já foram resumidos);
- `fast_receipt`: `delivery_receipts.taken_at - tracking_started_at < RULES.FRAUD_FAST_RECEIPT_MINUTES`;
- `short_trip`: carga concluída por canhoto em que a distância percorrida (soma dos pontos, ou
  `route_summaries.distance_meters`) é menor que `RULES.FRAUD_SHORT_TRIP_PERCENT`% da distância em linha reta
  coleta→entrega (`distanceMeters` do `shared`); sem pontos nem resumo, não há sinal;
- `repeated_pair`: mesmo embarcador e motorista com `RULES.FRAUD_REPEATED_PAIR_LOADS` ou mais cargas concluídas em
  `RULES.FRAUD_REPEATED_PAIR_DAYS` dias; `details` leva a contagem;
- `many_releases`: motorista com `RULES.FRAUD_RELEASES` ou mais códigos revogados em `RULES.FRAUD_RELEASES_DAYS`
  dias (liberação pelo embarcador, desistência do motorista ou prazo ocioso);
- `shared_device`: `RULES.FRAUD_SHARED_DEVICE_ACCOUNTS` ou mais contas vistas no mesmo aparelho em
  `RULES.FRAUD_SHARED_DEVICE_DAYS` dias, uma vez por aparelho por mês. A agregação roda em SQL
  (`group by installation_id having count(distinct user_id) >= ...`) e a gravação vai em páginas de
  até 500 instalações; a `dedupe_key` usa `HMAC-SHA256(THROTTLE_KEY_SECRET, "installation\0" + id)`
  mais o mês (nunca o id completo) e `details` leva `accounts`, `userIds` (ids das contas separados por
  vírgula) e `installationIdShort` (8 primeiros caracteres); `userId` é a primeira conta em ordem.

`details` guarda só contagens, medidas e o id encurtado (nunca coordenadas nem o id completo). O
suporte decide na parte 12; nenhum sinal bloqueia uma conta sozinho.
