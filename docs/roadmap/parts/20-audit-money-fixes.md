# 20 — Correções da auditoria de dinheiro

- **Status:** entregue
- **Branch:** `fix/audit-money`
- **Regras:** 2.3, 4.2, 4.4 e 5.1 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Fechar três falhas achadas na auditoria de 2026-12-19. Deu certo quando:

- um Pix pago no prazo nunca vira "pagamento atrasado" só porque o aviso do provedor chegou depois;
- um Pix devolvido (MED) não deixa nenhum motorista pegar a carga;
- a prévia do código mostra o nome da carga.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                                          | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pix pago no prazo com aviso atrasado          | Antes de expirar uma cobrança `pending` vencida, a rotina pergunta ao provedor (`getCharge`), **fora** de transação, uma cobrança por vez. Se o provedor diz `paid` com `paidAt` até o fim do prazo, o pagamento é aplicado como o webhook faria (mesma função `receive`, numa transação com a cobrança travada), e a carga vira `paid`. Se diz que não foi pago, a cobrança expira como hoje. Se o provedor falha ou demora, aquela cobrança fica para a próxima rodada, até 24 h depois do prazo; passado isso, expira como hoje e o log avisa o suporte (`Pix for support: txid=… expired_without_provider_answer`). Cobrança `creating` (sem id no provedor) expira como hoje |
| Pix devolvido antes do vínculo                | Vincular (`POST /driver/load`) e a prévia (`POST /driver/load/preview`) respondem `invalid_code` se a carga tem devolução registrada (`wasReturned`), e o código ativo é revogado na mesma transação do vínculo recusado. Isso conta como tentativa errada, como qualquer `invalid_code`. Ao registrar uma devolução no webhook, o código ativo da carga é revogado na mesma transação                                                                                                                                                                                                                                                                                            |
| Pix devolvido depois do vínculo ou da entrega | Não muda nesta parte: o suporte resolve, como hoje. Segurar o prêmio é decisão do dono (ver "Riscos e em aberto")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nome na prévia                                | A prévia devolve `name` da carga (hoje sempre `null`), igual ao que o motorista vê depois de pegar a carga                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Fora do escopo

| Item                                                    | Onde entra                   |
| ------------------------------------------------------- | ---------------------------- |
| Celular com relógio mais de 5 min adiantado ou atrasado | Parte 21                     |
| Reter o prêmio de carga com Pix devolvido               | Decisão do dono              |
| Devolver sozinho um pagamento atrasado                  | Regra 4.2: o suporte resolve |

## Arquivos

Dono: `backend` na API; `test-engineer` nos testes.

```text
apps/api/src/loads/load-payments.service.ts   alterar  expiração consulta o provedor; devolução revoga o código
apps/api/src/payments/pix-charges.service.ts  alterar  vencidas por id, expirar uma só
apps/api/src/loads/driver-loads.service.ts    alterar  vínculo e prévia recusam carga com devolução; nome na prévia
apps/api/src/**/*.int-spec.ts                 alterar  testes
docs/architecture/payments.md, loads.md        alterar
```

## Contratos

Nenhuma rota nova nem código de erro novo. A prévia continua `DriverLoadPreview`, agora com `name: string | null`
preenchido.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Expiração que consulta o provedor. Fecha AC-20.1 e AC-20.2.
2. Devolução recusa vínculo e prévia e revoga o código. Fecha AC-20.3 e AC-20.4.
3. Nome na prévia. Fecha AC-20.5.

## Critérios de aceite

### AC-20.1 — Pago no prazo, aviso atrasado

- **Dado** uma cobrança `pending` vencida que o provedor diz ter sido paga dentro do prazo, sem webhook recebido
- **Quando** a rotina de expiração roda
- **Então** o pagamento é aplicado como `applied`, a carga fica `paid` com código, e nada vira `late` nem crédito
- **Prova:** teste `apps/api/src/loads/pix-webhook.int-spec.ts`

### AC-20.2 — Provedor fora do ar não trava para sempre

- **Dado** uma cobrança `pending` vencida e o provedor falhando
- **Quando** a rotina roda antes de 24 h do prazo e depois de 24 h
- **Então** antes de 24 h a cobrança continua `pending`; depois de 24 h ela expira como hoje e o log avisa o suporte
- **Prova:** teste `apps/api/src/loads/pix-webhook.int-spec.ts`

### AC-20.3 — Pix devolvido não é vinculado

- **Dado** uma carga `paid` cujo Pix foi devolvido
- **Quando** um motorista pede a prévia ou o vínculo com o código
- **Então** recebe `invalid_code`, a carga continua sem motorista e o código fica `revoked`
- **Prova:** teste `apps/api/src/loads/driver-loads.int-spec.ts`

### AC-20.4 — A devolução revoga o código

- **Dado** uma carga `paid` com código ativo
- **Quando** chega o webhook com a devolução
- **Então** o código fica `revoked` na mesma transação, e o aviso ao suporte continua
- **Prova:** teste `apps/api/src/loads/pix-webhook.int-spec.ts`

### AC-20.5 — Prévia mostra o nome

- **Dado** uma carga criada com nome "NF 4821"
- **Quando** o motorista pede a prévia do código
- **Então** a resposta traz `name: "NF 4821"`
- **Prova:** teste `apps/api/src/loads/driver-loads.int-spec.ts`

## Riscos e em aberto

| Risco ou pergunta                                                                 | Padrão se ninguém responder                                       |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Pix devolvido depois que o motorista pegou ou entregou a carga: segurar o prêmio? | Não segura; o suporte resolve caso a caso (hoje)                  |
| Provedor real sem `paidAt` confiável                                              | Sem `paidAt`, trata como não pago no prazo e expira               |
| Muitas cobranças vencidas de uma vez consultando o provedor                       | Uma por vez, no máximo 50 por rodada; o resto fica para a próxima |

## Decisões tomadas na execução

Só o que a spec não previa.

- **Prévia de Pix devolvido também revoga o código:** além do vínculo recusado, a prévia revoga o código ativo numa transação para cumprir a AC-20.3.
- **Código revogado por devolução fica sem `revoked_at`/`revoked_by`:** `LOAD_CODE_REVOKERS` não tem valor para devolução e a parte não pede migration nova; fica como no cancelamento.
- **Consulta ao provedor na expiração também registra devoluções:** se o estado pago trouxer MED ou estorno, a mesma transação registra as devoluções e revoga o código ativo, como o webhook.
- **Pagamento com valor divergente descoberto na expiração:** `receive` registra `amount_mismatch` para o suporte e a expiração da carga segue na mesma transação, para a cobrança não ficar presa em `pending`.
- **"Devolvido" não conta duplicata devolvida (revisão):** `wasReturned` passou a valer só para MED ou estornos acima dos pagamentos a mais (`duplicate`, `late`, valor errado). Antes, o suporte devolver uma duplicata (regra 4.2) revogaria o código de uma carga paga sem saída. Vale também para cancelar, trocar motorista e expirar código.
- **Carência no prazo do provedor (revisão):** pago até o prazo mais os 5 min de carência conta como no prazo, nos dois caminhos (expiração e webhook); o provedor conta o prazo de quando recebe o pedido. Depois disso, um webhook numa cobrança ainda `pending` também vira `late`, para o resultado não depender de quem chega primeiro.
- **Rodada robusta (revisão):** erro numa cobrança é logado e a rodada segue; as `creating` expiram antes e não esperam o limite de 50 consultas; a primeira rodada não segura a subida da API (`awaitFirstRun: false`); falha do provedor é logada; expirar código trava a cobrança antes do código, na ordem do webhook.
- **Pix pago depois do prazo achado na expiração:** a rotina expira a cobrança e, na mesma transação, registra o pagamento como `late` com o aviso ao suporte, sem esperar o webhook chegar (teste "expires a Pix paid after the deadline").
- **Expiração sem trava de lote:** a busca das vencidas deixou o `FOR UPDATE SKIP LOCKED`, porque a consulta ao provedor fica fora de transação. Cada cobrança expira numa transação própria e o `UPDATE` só pega cobrança ainda aberta, então duas instâncias não expiram nem pagam duas vezes; no pior caso as duas consultam o provedor.
