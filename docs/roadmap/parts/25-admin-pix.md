# 25 — Pix da carga no painel

- **Status:** em execução
- **Branch:** `feat/admin-pix`
- **Regras:** 4.2, 4.3 e 12 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O suporte vê, no detalhe da carga do painel, a cobrança Pix, cada pagamento recebido e cada devolução, sem abrir o
banco nem o log. Deu certo quando um Pix atrasado, duplicado, com valor diferente ou devolvido (MED) aparece no painel
com o que cada um significa, e quanto foi recebido a mais sem devolução.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude. A conferência
das regras de 2026-12-20 achou que o painel não mostrava nada disso (item F3).

| Tema       | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Onde       | Seção "Pix" no detalhe da carga do painel (`/admin/loads/:id`), entre "Linha do tempo" e "Cobertura". Os dois papéis (`support` e `superadmin`) veem. Abrir o detalhe já registra `view_load`; nada novo é registrado                                                                                                                                                                                                                                                                                                   |
| Só leitura | O painel não devolve dinheiro, não reprocessa pagamento e não muda estado (parte 12, "O que o painel não faz"). Devolver continua sendo com o provedor                                                                                                                                                                                                                                                                                                                                                                  |
| Cobrança   | Status, provedor, id da cobrança no provedor (`providerChargeId`), valor base, taxa, total, vencimento, pago em, criada em. Carga paga só com crédito: a seção diz "Paga só com crédito, sem Pix."                                                                                                                                                                                                                                                                                                                      |
| Pagamentos | Cada linha de `pix_payments`: valor, destino com texto ("Aplicado à carga", "Chegou depois do prazo", "Pagamento repetido", "Valor diferente da cobrança"), pago em (do provedor), recebido em, e o `endToEndId` (identifica a transação no provedor; não é dado do pagador)                                                                                                                                                                                                                                            |
| Devoluções | Cada linha de `pix_charge_reversals`: valor, motivo ("MED (contestação no banco)" ou "Devolução"), origem ("Aviso do provedor" ou "Suporte"), quando, e o `endToEndId`                                                                                                                                                                                                                                                                                                                                                  |
| Resumo     | "Recebido a mais sem devolução: R$ X" = soma dos pagamentos não aplicados − soma das devoluções; sem pagamento aplicado, desconta também as MED; com pagamento aplicado, só as devoluções que não são MED; nunca negativo, só quando positivo. "Há MED nesta cobrança: confira no provedor qual pagamento voltou antes de devolver." quando `medAmbiguous` vale (MED, pagamento não aplicado e pagamento aplicado). "Pix devolvido pelo banco" (aviso de erro) quando `wasReturned` vale, com a mesma regra da parte 20 |
| Ordem      | Pagamentos e devoluções do mais antigo para o mais novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Contrato   | `adminLoadDetailResponseSchema` ganha `pix` (estrito, como o resto do painel), `null` quando a carga não tem cobrança                                                                                                                                                                                                                                                                                                                                                                                                   |

## Fora do escopo

| Item                                | Onde entra                             |
| ----------------------------------- | -------------------------------------- |
| Devolver ou reprocessar pelo painel | Decisão do dono (painel só de leitura) |
| Lista de cargas com Pix a resolver  | Depois, se o suporte pedir             |
| Provedor de Pix real                | Parte 11                               |

## Arquivos

```text
packages/shared/src/admin.ts                        alterar  pix no detalhe da carga
apps/api/src/admin/admin-panel.service.ts           alterar  ler cobrança, pagamentos e devoluções
apps/api/src/payments/pix-records.service.ts        alterar  se preciso, expor a regra de devolução para reuso
apps/mobile/src/features/admin/admin-load-screen.tsx  alterar  seção Pix
apps/mobile/src/features/admin/admin-format.ts      alterar  textos de destino, motivo e origem
docs/architecture/admin.md, payments.md             alterar
```

## Contratos

`AdminLoadDetailResponse.pix`:

```ts
{
  charge: {
    status: "creating" | "pending" | "paid" | "expired" | "failed";
    provider: string;
    providerChargeId: string | null;
    baseCents: number; feeCents: number; totalCents: number;
    expiresAt: string; paidAt: string | null; createdAt: string;
  };
  payments: { endToEndId: string; amountCents: number;
    disposition: "applied" | "late" | "duplicate" | "amount_mismatch";
    paidAt: string | null; createdAt: string }[];
  reversals: { endToEndId: string; amountCents: number; reason: "med" | "refund";
    origin: "webhook" | "support"; createdAt: string }[];
  returned: boolean;
  unreturnedExtraCents: number; // >= 0
  medAmbiguous: boolean;
} | null
```

Textos da interface: exatamente os da tabela "Decisões fixas".

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. API e contrato. Fecha AC-25.1 e AC-25.2.
2. Seção Pix no painel. Fecha AC-25.3.

## Critérios de aceite

### AC-25.1 — Pix da carga na API do painel

- **Dado** uma carga paga com um pagamento aplicado, um duplicado e uma devolução do duplicado
- **Quando** o suporte abre o detalhe da carga
- **Então** a resposta traz a cobrança, os dois pagamentos e a devolução em ordem, `returned: false` e
  `unreturnedExtraCents: 0`
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-25.2 — Pix devolvido e recebido a mais

- **Dado** uma carga com MED, e outra com pagamento atrasado sem devolução
- **Quando** o suporte abre cada detalhe
- **Então** a primeira traz `returned: true`, a segunda `unreturnedExtraCents` igual ao valor atrasado, e uma carga
  paga só com crédito traz `pix: null`
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-25.3 — Seção Pix no painel

- **Dado** o detalhe de uma carga com pagamentos e devoluções
- **Quando** o painel mostra a carga
- **Então** a seção "Pix" lista cobrança, pagamentos e devoluções com os textos fixos, o resumo do recebido a mais e o
  aviso de Pix devolvido
- **Prova:** teste `apps/mobile/src/features/admin/admin-screens.web.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                            | Padrão se ninguém responder                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| O suporte precisa devolver o recebido a mais | Faz no provedor; o painel só mostra                                          |
| `endToEndId` no painel                       | Fica visível aos dois papéis: é o que o provedor pede para achar a transação |

## Decisões tomadas na execução

Só o que a spec não previa. Vazio até a parte começar.

- O status da cobrança aparece traduzido no painel (`Criando`, `Aguardando pagamento`, `Paga`, `Vencida`,
  `Falhou`); a spec listou o campo sem fixar os rótulos.
- Com `pix: null` numa carga ainda não paga, a seção mostra "Sem cobrança Pix." em vez do texto de carga paga só
  com crédito.
- `providerChargeId` e `paidAt` nulos aparecem como `—`.
- O detalhe lê o bloco Pix numa única transação: chama `wasReturned` primeiro e depois lê cobrança, pagamentos e
  devoluções na mesma transação.
- Empates de `createdAt`: pagamentos vêm com o `applied` primeiro e depois por `id`; devoluções por `createdAt` e
  `id`.
- Carga paga sem cobrança mostra "Registros Pix não disponíveis." quando `creditAppliedCents < priceCents` (a
  cobrança foi apagada pela retenção); "Paga só com crédito, sem Pix." só quando o crédito cobre o preço. Carga não
  paga sem cobrança continua "Sem cobrança Pix.".
- Com MED, pagamento não aplicado e pagamento aplicado (`medAmbiguous`), o total a mais não desconta a MED — ela pode
  ter voltado o pagamento aplicado — e o painel pede conferência no provedor antes de devolver.
