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

| Tema                | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comando             | `pnpm --filter @rastreio/api deletions:replay [--dry-run] [--allow-empty]` no código, e `node dist/admin/replay-deletions.js [--dry-run] [--allow-empty]` na imagem. O log entra pela entrada padrão (nunca por argumento nem por arquivo aberto pelo comando), lido linha a linha                                                                                                                                                                                                                                |
| O que lê            | Tira as sequências ANSI, depois exige o contexto `[AccountDeletionService]` imediatamente antes da frase: `[AccountDeletionService] account deleted <uuid>`, com UUID canônico em minúsculas e não seguido de outro `[0-9a-f-]`. Vale para texto do Nest (colorido ou não) e para o campo `message` de linha JSON do provedor. Linha sem isso é ignorada, sem erro. Uuids repetidos contam uma vez, na ordem em que aparecem. Mais de 100.000 uuids diferentes: para antes de escrever qualquer coisa, com erro   |
| O que faz por conta | Uma transação por conta, com a linha de `users` travada (`FOR UPDATE`), na mesma ordem da exclusão normal: lê o saldo que será dado como perdido, abre mão do crédito do embarcador e fecha a carteira do motorista, apaga `email_tokens`, `sessions` e `user_devices` e chama `anonymize`. O passo comum sai de `AccountDeletionService` para um método só, usado pela exclusão normal e pela reaplicação, para as duas nunca divergirem                                                                         |
| Saldo               | A pessoa já aceitou perder o saldo quando excluiu a conta; a reaplicação abre mão do saldo que existir no backup, sem pedir aceite. O total dado como perdido (crédito do embarcador + carteira do motorista) é impresso por conta como `forfeited_cents=<N>`                                                                                                                                                                                                                                                     |
| O que não faz       | Não manda e-mail (a pessoa já recebeu o aviso), não limpa contadores de tentativa, não sobe HTTP nem as tarefas periódicas da API (fila de e-mail, apagamentos diários)                                                                                                                                                                                                                                                                                                                                           |
| Resultado por conta | `deleted` (excluída agora), `already_deleted` (o backup já tinha a exclusão), `missing` (a conta não existe no backup: foi criada depois dele), `blocked` (carga ativa ou saque em andamento no backup; nada é escrito e o suporte resolve à mão). Qualquer outro erro da transação vira `failed` com só o nome do erro e, quando o Postgres informar, `code=<sqlstate>` e `constraint=<nome>` (nunca mensagem, detail ou parâmetros), e o comando segue para a próxima                                           |
| Saída               | Primeiro uma linha `database=<host>/<banco>` (sem usuário nem senha) e outra `ids=<N>`. Depois uma linha por conta com o uuid e o resultado (`deleted`/`would_delete` com `forfeited_cents=<N>`, `blocked` com o código, por exemplo `active_load`, `failed` com código/constraint seguros quando houver) e no fim os totais por resultado. Nunca e-mail, nome ou CPF. Log sem nenhum uuid: mensagem clara e código de saída 2, salvo `--allow-empty`; código 1 se houver `blocked` ou `failed`, 0 caso contrário |
| Ensaio              | `--dry-run` faz a leitura e a classificação (`deleted` vira `would_delete`, com o mesmo `forfeited_cents`) dentro de transações desfeitas, sem escrever nada                                                                                                                                                                                                                                                                                                                                                      |
| Registro            | Cada conta excluída agora gera no log `account deletion replayed <uuid>`, frase diferente da original para nunca ser lida como pedido novo. Não entra em `admin_actions` (o comando não tem administrador, como o `admin:create`)                                                                                                                                                                                                                                                                                 |
| Conexão             | `DATABASE_URL` (o papel `rastreio_app` basta: ele atualiza `users` e lança no livro pelos gatilhos)                                                                                                                                                                                                                                                                                                                                                                                                               |
| Roteiro             | `docs/architecture/deploy.md` (Voltar atrás) e `auth.md` passam a mandar parar o tráfego, restaurar, preparar o banco e o dinheiro, exportar os logs e rodar o comando primeiro com `--dry-run` e depois de verdade, antes de escalar de volta, e a tratar `blocked` no painel; pedem ao dono que guarde os logs da API em lugar com prazo pelo menos igual ao dos backups                                                                                                                                        |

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
apps/api/src/admin/replay-deletions.ts          criar    comando (lê stdin linha a linha, chama o serviço, imprime)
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
export const DELETION_LOG_PATTERN: RegExp; // /\[AccountDeletionService\] account deleted ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![0-9a-f-])/g, após tirar ANSI
export const MAX_REPLAY_IDS = 100_000;
export function extractDeletedIds(logText: string): string[]; // únicos, na ordem
export type ReplayResult =
  | { kind: "deleted" | "would_delete"; forfeitedCents: number }
  | { kind: "already_deleted" | "missing" }
  | { kind: "blocked"; code: "active_load" | "withdrawal_pending" }
  | { kind: "failed"; error: string; code?: string; constraint?: string };
```

Saída (primeiro contexto do banco e contagem, depois uma linha por conta, depois os totais):

```text
database=db.example.com/rastreio
ids=2
<uuid> deleted forfeited_cents=700
<uuid> blocked active_load
replay: deleted=1 already_deleted=0 missing=0 blocked=1 failed=0
```

Log vazio sem `--allow-empty`: imprime `database=...` e `ids=0`, a mensagem clara e sai com código 2.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Passo comum em `AccountDeletionService` e extração dos uuids. Fecha AC-18.1 e prepara AC-18.2.
2. Reaplicação por conta e comando. Fecha AC-18.2 a AC-18.5.
3. Roteiro em `deploy.md` e `auth.md`. Fecha AC-18.6.

## Critérios de aceite

### AC-18.1 — Lê só as linhas de exclusão

- **Dado** um log com linha colorida do Nest, texto do Nest sem cor, linha JSON com `message`, linha sem o contexto
  `[AccountDeletionService]`, uuid seguido de hex ou traço extra, `account deletion replayed <uuid>`, um uuid em
  maiúsculas e o mesmo uuid duas vezes
- **Quando** `readDeletedIds` lê o texto linha a linha e `extractDeletedIds` lê o texto
- **Então** voltam só os uuids de `[AccountDeletionService] account deleted <uuid>` em minúsculas e no formato
  canônico, uma vez cada, na ordem, com as sequências ANSI removidas
- **Prova:** teste `apps/api/src/auth/deletion-replay.spec.ts`

### AC-18.2 — Exclui de novo quem excluiu depois do backup

- **Dado** um motorista com saldo na carteira, perfil de recebimento, sessões, aparelhos e tokens de e-mail, um
  embarcador com crédito, e outro motorista com saque já pago e perfil de recebimento
- **Quando** o comando roda pelo caminho real (`runReplayDeletions` com `findDeletionBlocker` e `eraseAccountLocked`)
  com os uuids
- **Então** as contas ficam anonimizadas como na exclusão normal, com saldo zerado pelo livro, sem sessões,
  aparelhos ou tokens, nenhum e-mail sai, o log tem `account deletion replayed <uuid>`, a saída traz `database=`,
  `ids=`, `forfeited_cents=` igual ao saldo lido (crédito do embarcador + carteira do motorista), o perfil sem saque
  pago é apagado e o com saque pago mantém só o CPF
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.3 — Rodar de novo não estraga nada

- **Dado** uma conta já excluída e um uuid que não existe
- **Quando** a reaplicação roda com eles
- **Então** voltam `already_deleted` e `missing`, e nada muda no banco
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.4 — Carga ativa ou saque em andamento param só aquela conta

- **Dado** uma conta com carga em rastreio no backup e outra sem nada, e também um erro do Postgres com
  mensagem/detail contendo e-mail
- **Quando** a reaplicação roda com as duas
- **Então** a primeira volta `blocked active_load` sem nenhuma escrita, a segunda é excluída, o comando sai com
  código 1, e o erro do Postgres vira `failed <Erro> code=<sqlstate> constraint=<nome>` sem vazar a mensagem, o
  detail nem os parâmetros
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.5 — Ensaio não escreve

- **Dado** uma conta ativa
- **Quando** a reaplicação roda com `--dry-run`
- **Então** volta `would_delete` com `forfeited_cents=` igual ao saldo, e a conta continua igual
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

### AC-18.6 — O roteiro manda rodar o comando

- **Dado** o roteiro de voltar atrás
- **Quando** alguém restaura um backup
- **Então** `deploy.md` e `auth.md` mandam parar o tráfego, restaurar, preparar o banco e o dinheiro, exportar os logs,
  rodar `deletions:replay` com `--dry-run` e depois de verdade com `DATABASE_URL` explícita pelo `fly proxy` antes de
  escalar de volta, e tratar `blocked` no painel e rodar de novo
- **Prova:** comando `grep -n "deletions:replay" docs/architecture/deploy.md docs/architecture/auth.md`

### AC-18.7 — Log vazio não parece sucesso

- **Dado** um log sem nenhuma linha de exclusão (zero uuids)
- **Quando** a reaplicação roda sem `--allow-empty`, e depois com `--allow-empty`
- **Então** imprime `database=<host>/<banco>` e `ids=0`, sai com código 2 e mensagem clara sem a opção, e sai com
  código 0 com a opção
- **Prova:** teste `apps/api/src/auth/deletion-replay.int-spec.ts`

## Riscos e em aberto

| Risco ou pergunta                                                                 | Padrão se ninguém responder                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| O provedor guarda os logs por menos tempo que os backups                          | O dono guarda os logs fora do provedor com prazo ≥ backups (parte 13)           |
| A conta tinha carga ativa no backup e a exclusão aconteceu depois de ela terminar | `blocked`; o suporte encerra a carga como ela terminou e roda o comando de novo |
| Saldo diferente no backup do que no dia da exclusão                               | Abre mão do saldo que existir: a pessoa já aceitou perder o saldo               |
| Saque pago depois do ponto restaurado e ausente do banco restaurado               | Conciliar com o provedor do Pix e registrar no banco antes do replay de verdade |

## Decisões tomadas na execução

Só o que a spec não previa.

| Tema                           | Decisão                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reaproveitar o bloqueio        | `findBlocker` também saiu para uma função (`findDeletionBlocker`) para o comando usar a mesma regra sem montar o `AccountDeletionService` (que exige throttle, mailer e config). O passo comum é `eraseAccountLocked`, chamado pelo método público `eraseLocked` do serviço e pelo comando. |
| Ensaio executa a exclusão toda | O `--dry-run` roda o passo comum completo dentro da transação e desfaz no fim, para a classificação ser a mesma de uma execução real (inclusive falhas de gatilho); só a saída troca `deleted` por `would_delete`.                                                                          |
| Data da exclusão reaplicada    | A reaplicação grava `deleted_at` com a hora em que roda (o `now()` da transação), não com a hora original da exclusão, que o log não guarda.                                                                                                                                                |
| Dinheiro dado como perdido     | `forfeited_cents` é lido na mesma transação antes de apagar, somando o crédito do embarcador e a carteira do motorista; a reaplicação usa o passo comum e não muda o saldo de contas que não estão no backup.                                                                               |
| Rejeitar entrada vazia         | Sem `--allow-empty`, `ids=0` sai com código 2 para log de arquivo errado ou vazio não parecer sucesso; `database=` e `ids=` saem primeiro para o operador conferir o banco.                                                                                                                 |
