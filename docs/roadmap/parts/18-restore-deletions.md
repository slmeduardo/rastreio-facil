# 18 — Restaurar backup sem trazer contas excluídas de volta

- **Status:** em execução
- **Branch:** `feat/restore-deletions`
- **Regras:** 12 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Quando um backup do banco for restaurado, quem excluiu a conta depois do ponto restaurado continua excluído. Deu
certo quando um comando lê as linhas `account deleted <uuid>` do log, exclui de novo cada uma dessas contas do jeito
que a exclusão normal faz, diz o que fez sem mostrar e-mail e pode ser rodado de novo sem estrago.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                | Decisão                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comando             | `pnpm --filter @rastreio/api deletions:replay [--dry-run]` no código, e `node dist/admin/replay-deletions.js [--dry-run]` na imagem. O log entra pela entrada padrão (nunca por argumento nem por arquivo aberto pelo comando)                                                                                                                                                                     |
| O que lê            | Toda linha com `account deleted <uuid>`, em qualquer formato de log (texto do Nest ou JSON do provedor), por expressão regular estrita: as palavras exatas seguidas de um UUID canônico em minúsculas. Linha sem isso é ignorada, sem erro. Uuids repetidos contam uma vez, na ordem em que aparecem. Mais de 100.000 uuids diferentes: para antes de escrever qualquer coisa, com erro            |
| O que faz por conta | Uma transação por conta, com a linha de `users` travada (`FOR UPDATE`), na mesma ordem da exclusão normal: abre mão do crédito do embarcador e fecha a carteira do motorista, apaga `email_tokens`, `sessions` e `user_devices` e chama `anonymize`. O passo comum sai de `AccountDeletionService` para um método só, usado pela exclusão normal e pela reaplicação, para as duas nunca divergirem |
| Saldo               | A pessoa já aceitou perder o saldo quando excluiu a conta; a reaplicação abre mão do saldo que existir no backup, sem pedir aceite                                                                                                                                                                                                                                                                 |
| O que não faz       | Não manda e-mail (a pessoa já recebeu o aviso), não limpa contadores de tentativa, não sobe HTTP nem as tarefas periódicas da API (fila de e-mail, apagamentos diários)                                                                                                                                                                                                                            |
| Resultado por conta | `deleted` (excluída agora), `already_deleted` (o backup já tinha a exclusão), `missing` (a conta não existe no backup: foi criada depois dele), `blocked` (carga ativa ou saque em andamento no backup; nada é escrito e o suporte resolve à mão). Qualquer outro erro da transação vira `failed` com só o nome do erro, e o comando segue para a próxima                                          |
| Saída               | Uma linha por conta com o uuid e o resultado (`blocked` com o código, por exemplo `active_load`) e no fim os totais por resultado. Nunca e-mail, nome ou CPF. Código de saída 1 se houver `blocked` ou `failed`, 0 caso contrário                                                                                                                                                                  |
| Ensaio              | `--dry-run` faz a leitura e a classificação (`deleted` vira `would_delete`) dentro de transações desfeitas, sem escrever nada                                                                                                                                                                                                                                                                      |
| Registro            | Cada conta excluída agora gera no log `account deletion replayed <uuid>`, frase diferente da original para nunca ser lida como pedido novo. Não entra em `admin_actions` (o comando não tem administrador, como o `admin:create`)                                                                                                                                                                  |
| Conexão             | `DATABASE_URL` (o papel `rastreio_app` basta: ele atualiza `users` e lança no livro pelos gatilhos)                                                                                                                                                                                                                                                                                                |
| Roteiro             | `docs/architecture/deploy.md` (Voltar atrás) e `auth.md` passam a mandar rodar o comando, primeiro com `--dry-run`, antes de abrir a API ao público, e pedem ao dono que guarde os logs da API em lugar com prazo pelo menos igual ao dos backups                                                                                                                                                  |

## Fora do escopo

| Item                                                     | Onde entra                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Guardar os logs fora do provedor (coletor de logs)       | Parte 13, com a hospedagem escolhida                                                              |
| Reaplicar outras ações posteriores ao backup (bloqueios) | Os bloqueios ficam em `admin_actions`, que vai junto no backup; o suporte refaz à mão se precisar |
| Restaurar automaticamente                                | Nunca: restaurar é decisão humana                                                                 |

## Arquivos

Dono: `backend` na API; `test-engineer` nos testes; `docs` no roteiro.

```text
apps/api/src/auth/account-deletion.service.ts   alterar  passo comum (eraseLocked) usado pela exclusão e pela reaplicação
apps/api/src/admin/replay-deletions.ts          criar    comando (lê stdin, chama o serviço, imprime)
apps/api/src/auth/deletion-replay.ts            criar    extrair uuids do log (função pura) e reaplicar uma conta
apps/api/src/auth/deletion-replay.spec.ts       criar    extração de uuids
apps/api/src/auth/deletion-replay.int-spec.ts   criar    reaplicação no banco
apps/api/package.json                           alterar  script deletions:replay
docs/architecture/deploy.md, auth.md            alterar  roteiro
```

O comando monta só o que precisa (conexão, `ShipperCreditService`, `DriverWalletService` e o passo comum), sem
`AppModule`, para não ligar HTTP, fila de e-mail nem tarefas periódicas.

## Contratos

```ts
// apps/api/src/auth/deletion-replay.ts
export const DELETION_LOG_PATTERN: RegExp; // /account deleted ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g
export const MAX_REPLAY_IDS = 100_000;
export function extractDeletedIds(logText: string): string[]; // únicos, na ordem
export type ReplayResult =
  | { kind: "deleted" | "would_delete" | "already_deleted" | "missing" }
  | { kind: "blocked"; code: "active_load" | "withdrawal_pending" }
  | { kind: "failed"; error: string }; // só o nome do erro
```

Saída (uma linha por conta, depois os totais):

```text
<uuid> deleted
<uuid> blocked active_load
replay: deleted=1 already_deleted=0 missing=0 blocked=1 failed=0
```

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Passo comum em `AccountDeletionService` e extração dos uuids. Fecha AC-18.1 e prepara AC-18.2.
2. Reaplicação por conta e comando. Fecha AC-18.2 a AC-18.5.
3. Roteiro em `deploy.md` e `auth.md`. Fecha AC-18.6.

## Critérios de aceite

### AC-18.1 — Lê só as linhas de exclusão

- **Dado** um log com linhas do Nest, linhas JSON, `account deletion replayed <uuid>`, um uuid em maiúsculas e o mesmo
  uuid duas vezes
- **Quando** `extractDeletedIds` lê o texto
- **Então** volta só os uuids de `account deleted <uuid>` em minúsculas, uma vez cada, na ordem
- **Prova:** teste `apps/api/src/auth/deletion-replay.spec.ts`

### AC-18.2 — Exclui de novo quem excluiu depois do backup

- **Dado** um motorista com saldo na carteira, sessões, aparelhos e tokens de e-mail, e um embarcador com crédito
- **Quando** a reaplicação roda com os dois uuids
- **Então** os dois ficam anonimizados como na exclusão normal, com saldo zerado pelo livro, sem sessões, aparelhos ou
  tokens, nenhum e-mail sai, e o log tem `account deletion replayed <uuid>`
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.3 — Rodar de novo não estraga nada

- **Dado** uma conta já excluída e um uuid que não existe
- **Quando** a reaplicação roda com eles
- **Então** voltam `already_deleted` e `missing`, e nada muda no banco
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.4 — Carga ativa ou saque em andamento param só aquela conta

- **Dado** uma conta com carga em rastreio no backup e outra sem nada
- **Quando** a reaplicação roda com as duas
- **Então** a primeira volta `blocked active_load` sem nenhuma escrita, a segunda é excluída, e o comando sai com
  código 1
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.5 — Ensaio não escreve

- **Dado** uma conta ativa
- **Quando** a reaplicação roda com `--dry-run`
- **Então** volta `would_delete` e a conta continua igual
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.6 — O roteiro manda rodar o comando

- **Dado** o roteiro de voltar atrás
- **Quando** alguém restaura um backup
- **Então** `deploy.md` e `auth.md` mandam rodar `deletions:replay` com `--dry-run` e depois de verdade, antes de abrir
  a API, com o comando completo
- **Prova:** comando `grep -n "deletions:replay" docs/architecture/deploy.md docs/architecture/auth.md`

## Riscos e em aberto

| Risco ou pergunta                                                                 | Padrão se ninguém responder                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| O provedor guarda os logs por menos tempo que os backups                          | O dono guarda os logs fora do provedor com prazo ≥ backups (parte 13)           |
| A conta tinha carga ativa no backup e a exclusão aconteceu depois de ela terminar | `blocked`; o suporte encerra a carga como ela terminou e roda o comando de novo |
| Saldo diferente no backup do que no dia da exclusão                               | Abre mão do saldo que existir: a pessoa já aceitou perder o saldo               |

## Decisões tomadas na execução

Só o que a spec não previa.

| Tema                           | Decisão                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reaproveitar o bloqueio        | `findBlocker` também saiu para uma função (`findDeletionBlocker`) para o comando usar a mesma regra sem montar o `AccountDeletionService` (que exige throttle, mailer e config). O passo comum é `eraseAccountLocked`, chamado pelo método público `eraseLocked` do serviço e pelo comando. |
| Ensaio executa a exclusão toda | O `--dry-run` roda o passo comum completo dentro da transação e desfaz no fim, para a classificação ser a mesma de uma execução real (inclusive falhas de gatilho); só a saída troca `deleted` por `would_delete`.                                                                          |
