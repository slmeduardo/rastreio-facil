# Banco e migrations

PostgreSQL com Drizzle. Regras de dinheiro gravadas no banco ficam em [payments.md](payments.md).

- O schema fica em `apps/api/src/db/schema.ts`. Nomes em camelCase no TS e snake_case no Postgres.
- Invariantes de negócio ficam **no próprio banco** (checks, índices únicos parciais e triggers de
  `UPDATE` em `loads`, papel imutável em `users`, aceite imutável em `terms_acceptances`, conta
  excluída anonimizada e congelada e nada novo apontando para ela, a caixa de saída de e-mail
  `notification_outbox` e seus gatilhos de evento em [notifications.md](notifications.md), e o
  dinheiro: ver [payments.md](payments.md#o-que-o-banco-recusa)),
  cobertos por `schema.int-spec.ts`. Exemplos: a divisão soma o preço e não muda depois da criação,
  uma carga
  fechada tem um desfecho que não muda, uma carga ativa por motorista, contadores limitados a 2
  edições e 1 troca que nunca diminuem, e pontos repetidos não duplicam a rota. O banco **não**
  garante as transições válidas, o incremento dos contadores e o acesso por papel: isso é da API.
  Fora das tabelas de dinheiro (que travam também `DELETE` e `TRUNCATE`), as travas não valem para
  `DELETE`; nenhuma vale para o dono das tabelas.
- Em produção a API **não** usa o dono das tabelas: `apps/api/scripts/db-roles.sql` cria
  `rastreio_app` (login comum, sem posse, sem `TRUNCATE`/`CREATE`/`ALTER`/`DISABLE TRIGGER`, sem
  `TEMP` no banco e sem `CREATE` no schema `public` — o `PUBLIC` perde esses dois privilégios e o
  script falha se a revogação não valer; também recusa papel com atributos administrativos ou
  membro de outro papel), com `SELECT`/`INSERT`/`UPDATE`/`DELETE` nas tabelas, `USAGE`/`SELECT` nas
  sequências, `EXECUTE` nas funções e `ALTER DEFAULT PRIVILEGES` para objetos futuros do dono. Rode-o
  **como o mesmo usuário de `MIGRATION_DATABASE_URL`** contra o banco (senha de `app_password` por
  `\set` na entrada padrão, sem senha em argumento; veja [deploy.md](deploy.md)). A API roda com
  `DATABASE_URL` do `rastreio_app`; o dono aplica migrations com `MIGRATION_DATABASE_URL` pelo
  migrador de produção `apps/api/src/db/migrate.ts` (`node dist/db/migrate.js`, sem `drizzle-kit`),
  que é o `release_command` no deploy.
- **Toda função `plpgsql` nova no schema `public` precisa declarar `SET search_path = pg_catalog,
  public, pg_temp`** (a migration `0042_pin_function_search_path` fixa o `search_path` das
  existentes): sem isso um objeto criado antes no `search_path` do chamador pode sequestrar o corpo
  da função. `db-roles.int-spec.ts` confere que todas as funções `plpgsql` de `public` estão
  fixadas.
- As travas de dinheiro são gatilhos e só valem para quem não é dono das tabelas. Como o
  `rastreio_app` não é dono, ele não desliga gatilhos nem esvazia as tabelas de dinheiro, não grava
  saldo do embarcador fora de um lançamento e não credita a carteira do motorista sem carga
  concluída (`db-roles.int-spec.ts`). Por isso não há `REVOKE` extra nem funções `SECURITY DEFINER`:
  uma trava nova de dinheiro entra como gatilho, nunca como checagem só no serviço.
- Triggers e outras travas ficam em migrations custom: `pnpm db:generate --custom --name <descricao>`.
- Listas de valores usam `text({ enum })` + um check nomeado com `.inlineParams()`. Teste cada valor
  usado numa regra (check, índice parcial ou `WHEN`): um valor digitado errado desativa a regra sem erro.
- Fluxo para mudar o banco: edite `schema.ts` → `pnpm db:generate --name <descricao>` → revise o SQL em
  `apps/api/drizzle/` → `pnpm test:db` → `pnpm db:migrate` no dev → commit do schema **junto** com a
  migration.
- **Antes do commit**, o SQL gerado pode ser editado (é necessário no caso do `NOT VALID`), desde que o
  resultado final continue igual ao `schema.ts`. Teste no Postgres, porque o `db:generate` compara só
  o snapshot. **Depois do commit, nunca edite nem regenere uma migration**: crie outra. Se uma versão
  não commitada já tiver sido aplicada no dev, pare e peça orientação, sem reset automático.
- **Tabelas grandes:** o migrator aplica todas as migrations pendentes numa só transação. Use
  `SET LOCAL lock_timeout`. Para checks, use `NOT VALID` e, em **outra execução** do `db:migrate`,
  `VALIDATE`. Para índices, crie-os antes com `CONCURRENTLY`, fora do migrator; depois confira a
  definição e `indisvalid` e use `IF NOT EXISTS`, com o mesmo nome, na migration ainda não commitada.
  Sinal de que isso é necessário: mais de ~1 s numa cópia com volume real, ou o `lock_timeout` estoura.
