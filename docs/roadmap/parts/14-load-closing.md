# 14 — Fim da carga e pagamento

- **Status:** entregue
- **Branch:** `feat/load-closing`, em cima de `feat/shipper-ui` (PR #46) enquanto ela não entra na `main`
- **Regras:** 4.4, 6.4, 7, 8 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Hoje o código ainda segue a regra antiga: a carga só paga o motorista com 70 % de cobertura, e quando o embarcador
encerra a carga ela fica "Resultado em análise" por até 96 h, esperando o celular do motorista. Depois desta parte,
**se a carga chegou, o motorista recebe** ([0050](../../decisions/0050-pay-on-arrival.md)): o canhoto aceito ou o
"Encerrar carga" do embarcador concluem a carga **na hora**, com R$ 7 para o motorista em qualquer cobertura, e os
termos de uso dizem isso. Deu certo quando nenhuma tela, rota ou texto fala mais em "cobertura baixa", "resultado em
análise" ou "70 %", e os testes de banco provam que uma carga encerrada pelo embarcador paga o motorista na mesma
transação.

## Decisões fixas

O dono pediu em 2026-12-18 que o trabalho seguisse sem esperar por ele. As escolhas abaixo são os padrões propostos
pelo Claude; cada uma está em "Riscos e em aberto" com o que muda se o dono discordar. Nenhuma mexe em dinheiro além
do que a [0050](../../decisions/0050-pay-on-arrival.md) já decidiu.

| Tema                                     | Decisão                                                                                                                                                                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desfechos                                | Uma carga nova termina em `completed`, `cancelled`, `code_expired` ou `unproven_delivery`. O banco recusa fechar uma carga como `low_coverage`                                                                                               |
| Cargas antigas `low_coverage`            | Ficam como estão (a 0050 vale para cargas decididas depois da mudança; carga fechada não muda). O contrato mantém o valor só para leitura, e a tela diz "Encerrada sem prêmio (regra anterior)"                                              |
| "Encerrar carga" do embarcador           | Fecha na hora, na mesma transação: `status = closed`, `outcome = completed`, `closed_by = shipper`, `closed_at` = relógio do banco, cobertura calculada com os pontos que já chegaram. O prêmio entra na carteira pelo gatilho que já existe |
| Cobertura ao encerrar                    | Calculada uma vez, no fechamento, e congelada. É só informação ([regra 7](../../product/business-rules.md#7-cobertura-do-rastreio))                                                                                                          |
| Pontos que chegam depois do fim          | Descartados. A API já responde 404 para pontos de uma carga fechada e o celular, ao ver o 404, para o rastreio e limpa a fila. Nada novo no contrato                                                                                         |
| Canhoto que chega depois do encerramento | Também descartado: a carga já foi concluída e paga. A rota do canhoto responde com o estado atual, sem guardar a foto                                                                                                                        |
| Canhoto offline sem encerramento         | Continua valendo quando chega depois: a carga sem canhoto e sem confirmação só vira `unproven_delivery` depois de `TRACKING_MAX_HOURS + UNPROVEN_SYNC_HOURS` (sem mudança)                                                                   |
| Espera do celular                        | Acaba: somem `POST /driver/loads/:id/sync-complete`, `decideOverdue`, `SYNC_DEADLINE_HOURS`, `MIN_COVERAGE_PERCENT` e o estado "embarcador encerrou, envie os pontos" do motorista                                                           |
| Cargas presas no meio da mudança         | Uma carga com `shipper_closed_at` preenchido e ainda em `tracking` (só pode existir em banco de desenvolvimento) é concluída pela tarefa periódica na primeira volta, como o novo "Encerrar carga", com `closed_at = shipper_closed_at`      |
| Colunas antigas                          | `shipper_closed_at` e `points_synced_at` ficam no banco, sem uso novo, para não reescrever cargas fechadas. Saem numa limpeza futura, se o dono quiser                                                                                       |
| Termos de uso                            | Reescritos pela [regra 13](../../product/business-rules.md#13-privacidade-lgpd-e-termos-de-uso). A versão continua `draft` (a revisão do advogado ainda não aconteceu), então ninguém precisa aceitar de novo                                |

## Fora do escopo

| Item                                                        | Onde entra                   |
| ----------------------------------------------------------- | ---------------------------- |
| Mostrar a cobertura para o motorista                        | Parte 07                     |
| Alerta para a equipe sobre cargas pagas com cobertura baixa | Parte 09                     |
| Guardar o canhoto que chega depois do encerramento          | Se o dono pedir (ver riscos) |
| Apagar as colunas `shipper_closed_at` e `points_synced_at`  | Limpeza futura               |
| Revisão jurídica dos termos e versão final                  | Parte 13                     |

## Arquivos

Dono: `backend` na API e no `shared`; `database` nas migrations; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/
  rules.ts                          alterar  remove MIN_COVERAGE_PERCENT e SYNC_DEADLINE_HOURS
  load.ts                           alterar  shipperClosedAt sai de Load e DriverActiveLoad; Load ganha closedBy; low_coverage marcado como legado
  tracking.ts                       alterar  shipperClosedAt sai de SendPointsResponse
apps/api/drizzle/
  0031_pay_on_arrival.sql           criar    troca os gatilhos de 0024 pelos novos: sem low_coverage novo, encerramento direto
apps/api/src/db/schema.ts           alterar  comentários das colunas antigas
apps/api/src/loads/
  load-closing.service.ts           alterar  byShipper fecha na hora; sai bySync e decideOverdue; tarefa periódica conclui as presas
  driver-tracking.controller.ts     alterar  sai a rota de sync
  tracking.service.ts               alterar  sem shipperClosedAt; view só em tracking
  loads.service.ts                  alterar  sem shipperClosedAt; devolve closedBy; live só em tracking
  load-timeline.ts                  alterar  shipper_closed só do shipper_closed_at antigo
  driver-loads.service.ts           alterar  lastResult sem low_coverage novo; sem shipperClosedAt
apps/mobile/src/
  api/load-api.ts                   alterar  sai confirmSync e shipperClosedAt
  features/tracking/upload-queue.ts alterar  sai o passo de confirmar o sync
  features/tracking/tracking-control.ts alterar sai markClosed por shipperClosedAt
  features/tracking/tracking-store.ts   alterar sai closedAt, se ficar sem uso
  features/driver/active-load.tsx   alterar  sai o estado "embarcador encerrou"
  features/driver/load-result.tsx   alterar  low_coverage → "Encerrada sem prêmio (regra anterior)"
  features/load/load-totem.ts       alterar  closed + closedBy shipper → "Encerrada por você", cobertura e R$ 7
  features/load/load-status.ts      alterar  sai "Resultado em análise"; low_coverage → regra anterior
  features/load/load-actions.tsx, load-map.tsx, load-row.ts, load-screen.tsx  alterar  sem shipperClosedAt
  features/legal/terms-content.ts   alterar  termos da regra 13
  features/design-system/*gallery*  alterar  estados novos
docs/architecture/loads.md, docs/architecture/payments.md, CHANGELOG.md  alterar
```

## Contratos

### API

```ts
// POST /loads/:id/close (embarcador), sem mudança de rota:
// 200 Load → a carga já volta closed/completed/shipper. Repetir não muda nada.
// 409 load_not_closable → fora de tracking ou depois do limite de rastreio.

// Some: POST /driver/loads/:id/sync-complete

// Load (embarcador) e DriverActiveLoad: sem shipperClosedAt.
// Load ganha closedBy?: "receipt" | "shipper", presente só em closed/completed.
// Linha do tempo: o evento "closed" já diz "Encerrada por você"; "shipper_closed" só nas cargas legadas.
// SendPointsResponse: { accepted, ignored }.

outcome: "completed" | "cancelled" | "code_expired" | "unproven_delivery" | "low_coverage"; // legado: só cargas fechadas antes desta parte
```

### Banco

- Fechar uma carga (`status` passa a `closed`) com `outcome = 'low_coverage'` é recusado.
- `closed_by = 'shipper'` exige `outcome = 'completed'`, carga vinda de `tracking` e `closed_at` dentro do limite de
  rastreio.
- `shipper_closed_at` não pode mais ser preenchido numa carga que não o tinha.
- Gatilho que já existe e continua: carga `completed` com motorista credita `driver_reward_cents` na carteira, com o
  período de segurança de 7 dias.

### Textos da interface

| Onde                                | Texto                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| Embarcador, carga encerrada por ele | "Encerrada por você" + cobertura em % + "O motorista recebe R$ 7."                 |
| Embarcador, diálogo de encerrar     | "Confirma que a carga chegou? O motorista recebe R$ 7 e o rastreio termina agora." |
| Motorista, resultado                | "Carga concluída. O embarcador confirmou a entrega. R$ 7 liberados em {data}."     |
| Legado `low_coverage`               | "Encerrada sem prêmio (regra anterior)"                                            |

## Etapas

Cada etapa termina com `pnpm check` verde, `pnpm test:db` verde quando a API ou o banco mudam, e um commit.

1. **Contratos.** `backend` ajusta `packages/shared`. O código que deixa de compilar é corrigido nas etapas
   seguintes, então esta etapa vai junto com a 2 no mesmo commit se o `pnpm check` não ficar verde sozinho.
2. **Banco e API.** `test-engineer` escreve os testes de AC-14.1 a AC-14.5; `database` escreve a migration;
   `backend` muda o fechamento. Fecha AC-14.1 a AC-14.5.
3. **App.** `test-engineer` e `mobile-ui`: motorista, embarcador, termos e galerias. Fecha AC-14.6 a AC-14.8.
4. **Documentos e entrega.** Arquitetura, CHANGELOG, ROADMAP, revisão de código e de segurança (dinheiro), PR.

## Critérios de aceite

### AC-14.1 — Encerrar paga na hora

- **Dado** uma carga em rastreio com motorista
- **Quando** o embarcador encerra
- **Então** a carga fica `closed`, `completed`, `closed_by = shipper`, com cobertura calculada, e a carteira do
  motorista tem R$ 7 a liberar em 7 dias, na mesma transação
- **Prova:** teste `apps/api/src/loads/closing.int-spec.ts`

### AC-14.2 — Cobertura baixa não tira o prêmio

- **Dado** uma carga com cobertura de 10 %
- **Quando** o canhoto é aceito ou o embarcador encerra
- **Então** o resultado é `completed` e o motorista recebe R$ 7
- **Prova:** teste `apps/api/src/loads/closing.int-spec.ts`

### AC-14.3 — O banco recusa `low_coverage` novo

- **Dado** uma carga em rastreio
- **Quando** alguém tenta fechá-la como `low_coverage` direto no banco
- **Então** o banco recusa
- **Prova:** teste `apps/api/src/db/schema.int-spec.ts`

### AC-14.4 — Depois do fim, nada muda a carga

- **Dado** uma carga encerrada pelo embarcador
- **Quando** chegam pontos ou um canhoto do celular do motorista
- **Então** os pontos recebem 404, o canhoto devolve o estado atual sem guardar a foto, e resultado, cobertura e
  carteira não mudam
- **Prova:** teste `apps/api/src/loads/closing.int-spec.ts`

### AC-14.5 — Carga presa na regra antiga é concluída

- **Dado** uma carga em `tracking` com `shipper_closed_at` preenchido
- **Quando** a tarefa periódica roda
- **Então** a carga fica `completed`, com `closed_at = shipper_closed_at`, e o motorista recebe
- **Prova:** teste `apps/api/src/loads/closing.int-spec.ts`

### AC-14.6 — O motorista vê o resultado na hora

- **Dado** o motorista com a carga em rastreio
- **Quando** o embarcador encerra e o app relê a carga
- **Então** o rastreio para, a fila é limpa e a tela mostra "Carga concluída" com o prêmio, sem o estado de espera
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx` e teste `apps/mobile/src/features/driver/trip-screen.test.tsx`

### AC-14.7 — O embarcador não vê mais "Resultado em análise"

- **Dado** uma carga encerrada pelo embarcador
- **Quando** ele abre a carga
- **Então** vê "Encerrada por você", a cobertura e "O motorista recebe R$ 7."
- **Prova:** teste `apps/mobile/src/features/load/load-totem.test.ts`

### AC-14.8 — Termos dizem a regra nova

- **Dado** a tela de termos de uso
- **Quando** alguém a abre no cadastro
- **Então** ela diz que o motorista recebe se a carga chegar, com qualquer cobertura, mostra a tabela da regra 8 e não
  menciona porcentagem mínima
- **Prova:** teste `apps/mobile/src/features/legal/terms-content.test.ts`

## Riscos e em aberto

| Risco ou pergunta                                                                                                                                                                                                | Padrão se ninguém responder                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| O embarcador encerra com o motorista sem sinal: a cobertura sai baixa, porque os pontos guardados no celular não entram depois                                                                                   | Aceito: cobertura é só informação. Reabrir se o embarcador reclamar                                                                      |
| O canhoto tirado antes do encerramento, mas enviado depois, é perdido                                                                                                                                            | Aceito: a carga já está paga. Guardar a foto exige mudar a trava do banco                                                                |
| Motorista desliga o rastreio, entrega e recebe (risco aceito na 0050)                                                                                                                                            | Parte 09 acompanha cargas pagas com cobertura baixa                                                                                      |
| O motorista conhece o destino: logo depois de iniciar o rastreio, um app de GPS falso pode mandar um canhoto "no destino" sem sair do lugar e receber R$ 7. A regra antiga também deixava (revisão de segurança) | Parte 09 marca para revisão canhoto com posição simulada ou cedo demais para a distância; a retenção de 7 dias é a janela de contestação |
| Termos sem revisão jurídica                                                                                                                                                                                      | Versão `draft` até a parte 13                                                                                                            |

## Decisões tomadas na execução

- **Etapa 2:** o check `loads_coverage_matches_outcome` exigia cobertura de pelo menos 70 % em `completed`. A
  `0031` o troca por um que aceita qualquer cobertura em `completed` (e mantém `low_coverage` antigo legível).
- **Etapa 2:** o teste de rotina que criava um encerramento pendente sintético saiu de `routines.int-spec.ts`: a
  rotina nova o concluiria ao subir. O caso legado é coberto pela AC-14.5.
- **Etapa 2:** o encerramento do embarcador numa carga legada (com `shipper_closed_at`) a conclui nessa hora, como a
  rotina faria.
- **Etapa 3:** com o encerramento na hora, `shipper_closed` e `closed` sairiam no mesmo instante com o mesmo texto
  ("Encerrada por você"). A linha do tempo emite `shipper_closed` só para cargas legadas.
