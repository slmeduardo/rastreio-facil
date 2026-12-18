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
sem essa hora, usam a criação do código seguinte.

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
crédito (Pix devolvido por MED ou estorno: `409`, vai ao suporte). Excluir conta com crédito exige
`acknowledgeBalanceLoss` (`409 balance_not_acknowledged`). Travas em `drizzle/0015` e `0016`.

## Prévia, interrupção e resultado do motorista

**Prévia, interrupção e resultado** (parte 05, [0053](../decisions/0053-driver-interrupts-trip.md)):
`POST /driver/load/preview` mostra coleta, entrega, distância em linha reta e prêmio sem vincular; usa
o mesmo limite `link_code_email` do vínculo e a mesma resposta para código inexistente ou usado. O
código vai no corpo, nunca na URL. `POST /driver/loads/:id/interrupt` (só o motorista da carga, só em
`tracking`, `409 not_tracking` fora disso, repetir não muda nada) encerra na hora como entrega não
comprovada, com `loads.interrupted_at`. A troca de motorista grava `load_codes.revoked_at` e
`revoked_by`. `lastResult` junta cargas encerradas e códigos revogados, e o fim mais novo vence:
`completed`, `unproven_delivery`, `interrupted`, `released`, `cancelled` ou `low_coverage` (só cargas
encerradas antes da parte 14). As colunas novas são imutáveis por gatilho (`drizzle/0028`).

## Rastreio

**Rastreio na API** (0026): `POST /driver/loads/:id/tracking` (consentimento: versão e hora em
`loads`, imutáveis) e `POST /driver/loads/:id/points` (lotes de até 500, 128 KiB, 120 envios em
10 min `[A CONFIRMAR]`; repetição não duplica; pontos de antes do início ou do futuro, com 5 min de
folga, são descartados). `GET /loads/:id/tracking`: só o embarcador dono e só em `tracking` (`404`
fora disso), até os 5000 pontos mais novos. **Coordenada nunca vai para log nem para erro.**

**Números ao vivo** (parte 04, `live-numbers.ts`): o rastreio e a lista trazem `remainingKm` (linha reta do último
ponto à entrega, uma casa), `coveragePercent` (a mesma conta do fechamento), `lastSignalAt`, `quietSince` (sem ponto
há `RULES.SIGNAL_QUIET_MINUTES`) e `stoppedSince`. Contam só os pontos na janela que o envio aceita (do início do
rastreio ao relógio do banco, com os 5 min de folga), e a lista lê os pontos de todas as cargas em rastreio numa
consulta só (`readNewestTrackingPoints`). Sem previsão de chegada: só distância em linha reta.

## Canhoto e encerramento

**Canhoto e encerramento** (0028/0029): `POST /driver/loads/:id/receipt` (só o motorista da carga;
JPEG de até 5 MiB em base64; até 2 km do destino) e `POST /loads/:id/close` (embarcador dono, só em
`tracking`). A cobertura é a função pura `loads/coverage.ts`; o desfecho é decidido sob a trava da
linha e o banco o torna final (`drizzle/0020`). Pontos posteriores ao fim são apagados. A foto fica
atrás da porta `ReceiptStorage`, sem URL nem rota de leitura; `RECEIPT_STORAGE=local` (obrigatório,
pasta `RECEIPT_STORAGE_DIR`) é recusado em produção. Provedor real `[A CONFIRMAR]`. No app, a foto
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
informação. Depois do fim, pontos recebem `404` (o app para o GPS e limpa a fila) e um canhoto devolve o estado sem
guardar a foto. O banco recusa `low_coverage` novo e encerramento do embarcador fora de `tracking`, sem `completed` ou
depois do limite de rastreio (`drizzle/0031`). `shipper_closed_at` e `points_synced_at` são legado, sem escrita nova: a
rotina conclui na primeira volta a carga que a regra antiga deixou pendente, no `shipper_closed_at` dela.

## Rotinas

**Rotinas** (0031, `PeriodicTask`, em lotes, com trava de linha para mais de uma instância): código
sem uso vira `code_expired` + crédito (60 s; Pix devolvido: só o código expira e vai ao suporte);
sem canhoto nem confirmação em 96 h de rastreio vira `unproven_delivery` só depois de mais 96 h de
janela de envio `[A CONFIRMAR]` (5 min): canhoto fotografado
dentro das 96 h ainda vale; foto, ponto e confirmação posteriores não (`drizzle/0026`); 90 dias após o fim, os pontos viram `route_summaries` (1 h; até 50 posições
com 2 casas `[A CONFIRMAR]`) e as fotos dos canhotos saem do armazenamento e ganham
`photo_deleted_at` (`receipt-retention.service.ts`, 1 h, em lotes de 100; apagar um arquivo que já
não existe não falha); cobranças e livros de crédito saem depois de `financial_retention()`
(24 h), com as travas ligadas.
