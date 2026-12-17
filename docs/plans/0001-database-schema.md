# 0001 — Schema inicial do banco

- **Status:** commitado
- **Branch:** feat/database-schema
- **Regras:** 2 (princípios 2, 3 e 6), 3 (contas), 5.2 (código), 5.3 (vincular), 5.4 (editar
  endereços), 5.5 (cancelar), 5.6 (trocar de motorista), 6.2 e 6.3 (rastreamento e privacidade),
  7 (hora do ponto e GPS falso), 8 (destino dos R$ 15)

## Objetivo

Nenhuma tela muda neste PR. Ele cria a base das próximas features: contas, cargas, códigos e pontos de
GPS no Postgres. Mesmo com um bug na API ou um `INSERT`/`UPDATE` manual errado, o banco recusa:

- uma divisão que não soma o preço da carga, preço zero ou valores negativos; depois da criação, os
  valores e o embarcador não mudam (2);
- uma carga fechada sem desfecho, um desfecho trocado depois de gravado e um desfecho que gera crédito
  (`cancelled`, `code_expired`) numa carga com início de rastreio gravado (5.5 e 8);
- apagar ou mudar o início do rastreio já gravado, ou trocar o motorista depois dele (5.6 e 6.3);
- um motorista com duas cargas ativas (5.3);
- contadores acima de 2 edições ou 1 troca, ou que diminuam (5.4 e 5.6);
- dois códigos com status `active` na mesma carga (5.6);
- dois pontos da mesma carga com a mesma hora de gravação (6.2).

**O banco não garante, e a API precisa garantir:**

- preço e divisão iguais aos de `RULES`; o destino do dinheiro em si (aqui fica só o desfecho);
- o incremento do contador na mesma transação da edição ou troca (o banco limita o número, não conta
  os eventos);
- só transições válidas: o banco aceita, por exemplo, `paid` → `awaiting_payment` sem `paid_at` e,
  em `linked`, trocar A por B sem contar a troca;
- "o primeiro motorista a colar vence", `expires_at` ainda válido, papéis e quem acessa cada carga;
- "reenviar nunca causa erro" (6.2): repetir um ponto não duplica a rota, mas um ponto inválido derruba
  o `INSERT` inteiro. O contrato fica para o plano de rastreio (ver `tracking_points`).

As travas também não valem para `DELETE` nem para quem pode desligá-las, como o dono das tabelas ou um
superusuário. As permissões de produção ficam para o plano do primeiro deploy.

**Como saberemos que deu certo:** `pnpm test:db` recria o `rastreio_test`, aplica as migrations do zero
e passa em todos os casos do "Plano de testes", **sem conectar ao banco de dev `rastreio`**.
`pnpm db:migrate` no banco de dev é uma **verificação separada**, que depende de autorização (ver
"Banco de dev").

## Fora de escopo

Cada item vem com sua própria migration, no plano da feature:

- **Dinheiro:** Pix (4.2), lançamentos, crédito (4.3), prêmio e carteira (4.4), saque (4.5) e
  conferência de caixa (11). Esse plano também protege seus próprios registros contra exclusão.
- **Canhoto** (6.4): foto, fim oficial, "Encerrar carga" e o estado "aguardando desfecho".
- **Rastreio** (6): consentimento, sincronização do início e envio de pontos. **Job que apaga os
  pontos** (6.3): plano próprio, sem esperar o cálculo de cobertura; salva o resumo da rota antes.
  **Não coletar pontos de pessoas reais, nem em piloto, antes de o consentimento e o job funcionarem.**
  A API recusa pontos sem consentimento, que guarda quem aceitou, quando e a versão do texto.
- **Cobertura** (7), eventos do aparelho e períodos de servidor fora do ar.
- **Cadastro:** recuperação de senha, sessões, limite de login e tratamento de erros do banco sem dados
  pessoais no log. **Saque:** CPF (3). **Banimento** (3 e 11) e **exclusão de conta** (3 e 13): planos
  próprios.
- **Vínculo e troca** (5.2, 5.3 e 5.6): gerar o código, concorrência, limite de tentativas e
  histórico de vínculos. **Edição de endereços** (5.4): histórico "de → para".
- **SUPERADMIN** (12): contas de suporte (por isso `role` não tem `support`), auditoria e revisão de
  desfecho.
- **Primeiro deploy:** usuários separados para migrations e API, criptografia, logs e backups.
- **CI:** plano **0002-ci**. `.claude/`, `.github/` e `docs/plans/README.md` não fazem parte desta
  feature.

## Divisão

1. **0001-database-schema** (este): schema, migrations, testes e documentação. O usuário escolheu um PR
   só.
2. **0002-ci:** depende dos scripts deste plano.

**Estimativa: ~880 linhas escritas à mão (antes, ~670–720).** São ~160–210 a mais, um aumento de
22% a 31%. **A diferença é relevante, e o usuário precisa confirmar no Portão B que mantém um PR só.**
A conta não inclui o plano, o SQL e os snapshots gerados nem o lock. Os 5 primeiros itens foram medidos
num protótipo descartável, formatado com o Biome, que não faz parte do PR:

| Parcela                                                                                                                                                                                         | Linhas   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `schema.ts`                                                                                                                                                                                     | 242      |
| `schema.int-spec.ts`                                                                                                                                                                            | 392      |
| `0001_loads_update_guards.sql`                                                                                                                                                                  | 37       |
| `test-database.ts`                                                                                                                                                                              | 47       |
| `test-database.spec.ts`                                                                                                                                                                         | 83       |
| `drizzle.config.ts` (11) + `vitest.integration.config.ts` (9)                                                                                                                                   | 20       |
| Linhas novas em arquivos existentes: API `package.json` (5), `database.service.ts` (5), `package.json` da raiz (3), `turbo.json` (5), `tsconfig.build.json` (1), `biome.json` (1) e compose (1) | 21       |
| `docs/STACK.md` (estimativa)                                                                                                                                                                    | ~35      |
| **Total**                                                                                                                                                                                       | **~877** |

Os testes somam 475 linhas (54%). As listas com `it.each` já substituem os testes avulsos.

## Solução

### Convenções

- **Drizzle ORM 0.45 + drizzle-kit 0.31**, com `casing: "snake_case"` nas três configurações (API,
  drizzle-kit e int-spec). Dinheiro em centavos `integer`, datas em `timestamptz` e coordenadas em
  `double precision`, sem PostGIS.
- **FKs:** `ON DELETE no action`, sem cascata. Contas sem registros a manter podem ser apagadas; as
  demais são anonimizadas (3). Quais registros manter está em "Em aberto".
- **Sem enum do Postgres:** `users.role`, `loads.status`, `loads.outcome` e `load_codes.status` usam
  `text({ enum: LISTA })` + um check nomeado. Cada lista é uma constante `as const` no `schema.ts`,
  **não exportada**. O check usa a lista assim:

  ```ts
  check("loads_status_valid", sql`${t.status} in ${LOAD_STATUSES}`.inlineParams())
  ```

  Sem `.inlineParams()`, ou com `t.status.enumValues`, o drizzle-kit gera SQL inválido sem avisar.
  Não usar `sql.raw`.
- **Custos dessa troca, que só apareceram depois da decisão do usuário:**
  1. **Mudar a lista recria o check** (`scalability` #2). Pela documentação, o Postgres lê a tabela
     inteira sob `ACCESS EXCLUSIVE`, e o migrator mantém o bloqueio até o commit de todas as migrations
     pendentes. Com tabelas vazias, isso não pesa. O `STACK.md` explica o que fazer quando crescerem.
  2. **Um valor digitado errado numa regra pode desativá-la sem erro** (`smells` #4). As listas de
     testes cobrem cada status e desfecho citado em checks, índices parciais e `WHEN`.
- Cada constraint ou trigger tem um nome estável, usado nos testes. Cada feature trata só as violações
  que espera e não envia o nome da constraint ao app.
- **Cabeçalho do `schema.ts`:** trocar a linha sobre imports relativos por:
  - "Triggers on `loads` live in drizzle/0001_loads_update_guards.sql."
  - "Do not import @rastreio/shared here: db:generate must not depend on its build."
  - "Value lists in checks need `.inlineParams()`: drizzle-kit drops bound parameters."

  Imports relativos funcionam no drizzle-kit instalado. O arquivo continua único por ser pequeno. O
  comentário sobre e-mail em `users` e o sobre índice único em `tracking_points` também mudam, para
  citar o check e a PK.

Nas tabelas abaixo, os predicados usam nomes de colunas do Postgres.

### `users` (3)

| Coluna                     | Tipo                                                             |
| -------------------------- | ---------------------------------------------------------------- |
| `id`                       | uuid PK, `gen_random_uuid()`                                     |
| `email`, `password_hash`   | text not null                                                    |
| `role`                     | `text({ enum: USER_ROLES })` not null                            |
| `email_verified_at`        | timestamptz null; só é exigido para sacar                        |
| `created_at`, `updated_at` | timestamptz not null default now(); `updated_at` com `$onUpdate` |

`USER_ROLES`: `shipper`, `driver`.

| Nome                    | Regra                                  |
| ----------------------- | -------------------------------------- |
| `users_role_valid`      | `role in ('shipper', 'driver')`        |
| `users_email_lowercase` | `email = lower(email)`                 |
| `users_email_unique`    | índice único em `email`, sem `lower()` |

### `loads` (2, 5 e 8)

| Coluna                                                       | Tipo                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------- |
| `id`                                                         | uuid PK, `gen_random_uuid()`                                        |
| `shipper_id`                                                 | uuid not null → `users`                                             |
| `driver_id`                                                  | uuid null → `users`; motorista atual                                |
| `status`                                                     | `text({ enum: LOAD_STATUSES })` not null default `awaiting_payment` |
| `outcome`                                                    | `text({ enum: LOAD_OUTCOMES })` null                                |
| `price_cents`, `driver_reward_cents`, `platform_share_cents` | integer not null; a API copia de `RULES` na criação                 |
| `pickup_address`, `dropoff_address`                          | text not null                                                       |
| `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng`     | double precision not null                                           |
| `address_edits`, `driver_swaps`                              | integer not null default 0                                          |
| `paid_at`, `tracking_started_at`, `closed_at`                | timestamptz null                                                    |
| `created_at`, `updated_at`                                   | como em `users`                                                     |

- `LOAD_STATUSES`: `awaiting_payment`, `payment_expired`, `paid`, `linked`, `tracking`, `closed`.
  `payment_expired` não tem desfecho, porque nenhum dinheiro entrou.
- `LOAD_OUTCOMES`: `completed`, `cancelled`, `code_expired`, `low_coverage`, `unproven_delivery`.

| Check                                 | Predicado                                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `loads_status_valid`                  | `status in (LOAD_STATUSES)`                                                                                                  |
| `loads_outcome_valid`                 | `outcome in (LOAD_OUTCOMES)`; nulo passa                                                                                     |
| `loads_split_matches_price`           | `driver_reward_cents + platform_share_cents = price_cents`                                                                   |
| `loads_amounts_non_negative`          | `price_cents > 0 and driver_reward_cents >= 0 and platform_share_cents >= 0`                                                 |
| `loads_address_edits_limit`           | `address_edits between 0 and 2`                                                                                              |
| `loads_driver_swaps_limit`            | `driver_swaps between 0 and 1`                                                                                               |
| `loads_coordinates_valid`             | `pickup_lat` e `dropoff_lat` `between -90 and 90`; `pickup_lng` e `dropoff_lng` `between -180 and 180` (as quatro com `and`) |
| `loads_paid_at_matches_status`        | `(status in ('awaiting_payment', 'payment_expired')) = (paid_at is null)`                                                    |
| `loads_closed_iff_closed_at`          | `(status = 'closed') = (closed_at is not null)`                                                                              |
| `loads_outcome_iff_closed`            | `(status = 'closed') = (outcome is not null)`                                                                                |
| `loads_driver_matches_status`         | `status = 'closed' or (status in ('linked', 'tracking')) = (driver_id is not null)`                                          |
| `loads_tracking_start_matches_status` | `status = 'closed' or (status = 'tracking') = (tracking_started_at is not null)`                                             |
| `loads_tracked_has_driver`            | `tracking_started_at is null or driver_id is not null`                                                                       |
| `loads_outcome_matches_tracking`      | `outcome is null or (outcome in ('cancelled', 'code_expired')) = (tracking_started_at is null)`                              |

Os checks de estado deixam 12 combinações válidas, listadas em "Plano de testes". Cargas `cancelled` e
`code_expired` podem ter motorista ou não. Um desfecho novo vai exigir rastreio até alguém mudar a
última regra.

- `loads_one_active_per_driver`: índice único em `driver_id`, onde `status in ('linked', 'tracking')`.
- `loads_shipper_idx`: índice em `shipper_id`.

### Travas de `UPDATE` em `loads`

Uma função e **um trigger por regra**. Todos são `BEFORE UPDATE ON "loads" FOR EACH ROW WHEN (...)`,
**sem lista de colunas** (`UPDATE OF`), e chamam `reject_change()`:

```sql
CREATE FUNCTION "reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Change rejected by %', TG_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
END;
$$;
```

| Trigger                                           | Dispara (`WHEN`) se...                                                                         | Colunas que não podem mudar                                                |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `loads_terms_immutable` (2 e 8)                   | qualquer uma das colunas ao lado mudar                                                         | `shipper_id`, `price_cents`, `driver_reward_cents`, `platform_share_cents` |
| `loads_counters_never_decrease` (5.4 e 5.6)       | `NEW.address_edits < OLD.address_edits OR NEW.driver_swaps < OLD.driver_swaps`                 | os contadores podem aumentar                                               |
| `loads_tracking_start_immutable` (5.5, 5.6 e 6.3) | `OLD.tracking_started_at IS NOT NULL AND (` qualquer uma das colunas ao lado mudar `)`         | `tracking_started_at`, `driver_id`                                         |
| `loads_final_state_immutable` (8)                 | `OLD.status IN ('closed', 'payment_expired') AND (` qualquer uma das colunas ao lado mudar `)` | `status`, `outcome`, `closed_at`, `driver_id`                              |

"Mudar" significa `NEW.<coluna> IS DISTINCT FROM OLD.<coluna>`, com `OR` entre as colunas; nunca usar
`<>`, que não detecta mudanças de ou para nulo.

- **Arquivo:** `0001_loads_update_guards.sql`, criado com
  `pnpm db:generate --custom --name loads_update_guards`. Trocar o texto inicial do arquivo pelo SQL,
  com `--> statement-breakpoint` entre a função e cada trigger (5 comandos).
- **Continuam permitidos:** todo o fluxo normal (pagar, vincular, uma troca antes do rastreio, iniciar e
  fechar), cancelar e expirar o código antes do rastreio e expirar o Pix. Depois do fechamento, ainda dá
  para mudar endereços, coordenadas e os dados de `users`, o que a anonimização exige (3). O banco
  também aceita a volta para `paid` quando o 2º motorista desiste, sem definir o prazo (item 4 de "Em
  aberto").
- **Sem trigger de `DELETE`:** ele poderia impedir uma exclusão prevista na regra 3. As FKs continuam
  bloqueando exclusões com referências. Antes de apagar uma carga `payment_expired`, conferir se houve
  pagamento atrasado (4.2).
- **Correção pelo suporte** (8 e 12): tabela de revisões no plano do SUPERADMIN, sem `UPDATE` no
  desfecho.
- **Só na API:** o papel de `shipper_id` e `driver_id` (Portão A), as transições válidas, travar
  endereços após o início (5.4) e os demais itens listados no "Objetivo".

Os checks e os `WHEN` acima foram avaliados em SQLite. **Hipóteses a confirmar no Postgres, pelos
testes:** os triggers `BEFORE` rodam antes dos checks; em cada grupo, vale a ordem alfabética; e o nome
do trigger chega em `constraint_name`.

### `load_codes` (5.2, 5.3 e 5.6)

| Coluna       | Tipo                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------- |
| `id`         | uuid PK, `gen_random_uuid()`                                                                   |
| `load_id`    | uuid not null → `loads`                                                                        |
| `code`       | text not null, já normalizado                                                                  |
| `status`     | `text({ enum: LOAD_CODE_STATUSES })` not null default `active`                                 |
| `expires_at` | timestamptz not null; emissão + `RULES.CODE_VALID_DAYS`; o código da troca ganha 30 dias novos |
| `used_at`    | timestamptz null                                                                               |
| `used_by`    | uuid null → `users`                                                                            |
| `created_at` | timestamptz not null default now()                                                             |

`LOAD_CODE_STATUSES`: `active`, `used`, `revoked`, `expired`.

| Nome                             | Regra                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| `load_codes_status_valid`        | `status in (LOAD_CODE_STATUSES)`                                                        |
| `load_codes_format`              | `code ~ '^[2-9A-HJKMNP-Z]{12}$'`; regex literal, sem importar o `shared`                |
| `load_codes_use_complete`        | `(used_at is null) = (used_by is null)`                                                 |
| `load_codes_use_matches_status`  | `(status <> 'active' or used_at is null) and (status <> 'used' or used_at is not null)` |
| `load_codes_code_unique`         | índice único em `code`, para todos os status                                            |
| `load_codes_one_active_per_load` | índice único em `load_id`, onde `status = 'active'`                                     |

- Os dois checks `use_*` substituem `load_codes_used_has_driver`. `revoked` e `expired` podem ter uso
  ou não. Na troca, o código passa de `used` a `revoked`, e a API mantém `used_at` e `used_by`. O banco
  não impede apagar os dois juntos.
- Comentário em `status`: "`active` = not used, revoked or expired by the job; also check
  `expiresAt`."
- O código fica em texto puro, para o embarcador poder vê-lo de novo. `used_by` é só histórico e nunca
  autoriza acesso. O plano de vínculo define a geração com `crypto.randomInt` e o acesso, sem código em
  URLs ou logs. Também trava a carga antes do código e testa a concorrência.

### `tracking_points` (6.2, 6.3 e 7)

| Coluna            | Tipo                                                              |
| ----------------- | ----------------------------------------------------------------- |
| `load_id`         | uuid not null → `loads`; 1ª coluna da PK                          |
| `recorded_at`     | timestamptz not null; hora do celular; 2ª coluna da PK            |
| `received_at`     | timestamptz not null default now(); hora do servidor              |
| `lat`, `lng`      | double precision not null                                         |
| `accuracy_meters` | real null                                                         |
| `is_mocked`       | boolean not null default false; GPS falso é marcado, não recusado |

| Nome                                    | Regra                                                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `tracking_points_load_recorded_pk`      | `primaryKey({ name, columns: [t.loadId, t.recordedAt] })`, nessa ordem                                                      |
| `tracking_points_coordinates_valid`     | `lat between -90 and 90 and lng between -180 and 180`                                                                       |
| `tracking_points_accuracy_non_negative` | `accuracy_meters is null or (accuracy_meters >= 0 and accuracy_meters < 'Infinity')`; recusa `NaN` e `±Infinity` (Portão C) |

- Saem `id`, sua sequence e o índice `tracking_points_load_recorded_unique`. A PK atende ao
  `ON CONFLICT DO NOTHING` e à leitura da rota em ordem.
- Os pontos não guardam `driver_id`: `loads_tracking_start_immutable` e `loads_tracked_has_driver`
  mantêm o mesmo motorista depois do início.
- **Contrato para o plano de rastreio:** validar ponto a ponto, gravar os válidos e informar os
  recusados. Precisão negativa indica posição inválida; não gravar como nula. Enviar lotes de até 500
  pontos, limite definido no `shared`, cada um com sua confirmação. Ordenar por `recorded_at` antes de
  gravar e aumentar aos poucos a espera entre tentativas, com variação aleatória. Aceitar pontos
  atrasados gravados entre o início e o fim do rastreio, dentro de um limite pela hora do servidor. Eles
  não mudam o desfecho nem recriam pontos apagados. O plano do canhoto define o fim oficial.

### Banco de teste `rastreio_test`

Fica no mesmo Postgres, em outro banco e sem dependências novas. O código fica em
`apps/api/src/db/test-database.ts`, com o comentário "Test-only: never import from production code." O
arquivo exporta:

**`resolveTestDatabaseUrl(raw = process.env.TEST_DATABASE_URL ?? DEFAULT_URL): string`**

- `DEFAULT_URL` é `postgres://rastreio:rastreio@localhost:5432/rastreio_test`. A função não lê
  `DATABASE_URL` nem `.env`. `TEST_DATABASE_URL` é opcional e só permite **outra porta ou credencial**,
  nunca outro servidor.
- Usa `URL.parse(raw)` e só aceita a URL se **todas** as condições valerem: `protocol === "postgres:"`;
  `hostname` igual a `localhost`, `127.0.0.1` ou `[::1]`; `pathname === "/rastreio_test"`; `search` e
  `hash` vazios. URL vazia ou inválida é erro, sem voltar para o padrão.
- **Retorna `url.href`, nunca `raw`.** Só conferir host, caminho e query, como propõe a
  `security-privacy` #3, não basta. Testei sem conexão: `http:localhost/rastreio_test#://<host>/rastreio`
  passava, mas o `postgres.js` usaria `<host>` e o banco `rastreio`. Exigir o protocolo e recusar o
  fragmento fecha esse caso. Retornar `href` também trata URLs com tabulação, que os dois leem de
  formas diferentes.
- O erro é novo, sem `cause`, e sempre tem a mesma mensagem, sem dados da URL: "TEST_DATABASE_URL must be
  postgres://<user>:<password>@<local host>:<port>/rastreio_test".
- **Limite:** um túnel em `localhost` ainda pode levar a outro servidor. Não criar opção para ignorar a
  proteção.

**`setup(): Promise<void>`**, o `globalSetup` do Vitest:

1. Chama `resolveTestDatabaseUrl()` antes de criar qualquer cliente.
2. Cria um cliente com `{ database: "postgres", max: 1, onnotice: () => {} }` e roda, em comandos
   separados e fora de transação, `drop database if exists rastreio_test with (force)` e
   `create database rastreio_test`. O nome é fixo no SQL.
3. Cria outro cliente com a URL validada e roda `migrate()` com `migrationsFolder: "./drizzle"`. Cada
   cliente é fechado em um `finally`.

- O banco é recriado em toda execução, porque o migrator compara só a data da última migration. Ele é
  descartável: não guardar dados nele nem rodar duas suítes ao mesmo tempo.
- O int-spec usa a URL de `resolveTestDatabaseUrl()` e perde o `loadEnvFile`.
- O `turbo.json` usa `"passThroughEnv": ["TEST_DATABASE_URL"]` em `test:db`.
- O `exclude` do build só tira o arquivo dos pontos de entrada. Se código de produção o importar, ele
  vai para o `dist/`; por isso, há uma checagem manual.

### `drizzle.config.ts`

Remover o `if` com `process.loadEnvFile(".env")`, que quebra o `db:generate` sem `.env`. O drizzle-kit
0.31.11 já lê o `.env` da pasta atual (`apps/api`) antes da config. Testei com um `.env` fictício fora
do repositório: o arquivo é lido, a variável do shell tem prioridade e, sem `.env`, o `generate`
funciona. Deixar só um comentário: "drizzle-kit loads apps/api/.env itself.".

### Migrations e banco de dev

Todos os arquivos de `apps/api/drizzle/` são do rascunho e nunca foram commitados. O implementer apaga
**só esses arquivos** e gera tudo de novo, nesta ordem: `pnpm db:generate --name init` e depois a
migration custom das travas. O resultado é `0000_init.sql`, `0001_loads_update_guards.sql` e `meta/`.
Não editar à mão o `0000_init.sql`. Na revisão, conferir a ordem da PK e procurar `$1` ou listas vazias;
a prova é o `pnpm test:db` aplicar as migrations.

**Banco de dev (`rastreio`):** a migration antiga do rascunho **foi aplicada** no banco de dev local pela
sessão principal. O estado atual dos dados **não foi conferido**. Com a migration nova,
`pnpm db:migrate` deve falhar porque as tabelas já existem (hipótese).

- **Nada neste plano autoriza apagar ou resetar o banco ou o volume de dev, e o reset não é um passo da
  implementação.** Não usar `docker compose down -v`.
- **Esta regra substitui, neste plano, o `pnpm db:migrate && pnpm test:db` das instruções gerais do
  implementer.** Ele roda **só `pnpm test:db`**, que não toca no `rastreio`, e termina o código e os
  testes. No relatório, informa que o `db:migrate` no dev está pendente. O `Status` pode ir para
  `implementado` com essa pendência registrada.
- Antes de qualquer reset, o implementer **para e informa**. A sessão principal confere os dados, mostra
  ao usuário o que seria apagado e pede autorização. Só depois dela o reset é feito e o `db:migrate`
  roda no dev, como verificação separada. Sem autorização, o banco de dev fica como está.

### Porta do Postgres no `docker-compose.yml`

Trocar `"5432:5432"` por `"127.0.0.1:5432:5432"`, para que o Postgres não aceite conexões de fora do
computador. A URL, a senha e o volume não mudam. **O próximo `pnpm db:up` recria o contêiner:** as
conexões caem, e o volume nomeado deve manter os dados. **A sessão principal precisa avisar o usuário
antes.** Se o Postgres estiver desligado, o implementer para e pede esse aviso antes de rodar o
`db:up`. Se estiver ligado, o `test:db` funciona com o contêiner atual, sem recriá-lo, e a checagem da
porta pode esperar.

### `docs/STACK.md`

- **Comandos:** o `test:db` só precisa de `db:up` e recria o `rastreio_test`, que é descartável.
- **"Banco e migrations":**
  - Invariantes em checks, índices e triggers, sem prometer mais que o "Objetivo".
  - Travas em migrations custom: `pnpm db:generate --custom --name <descricao>`.
  - Listas com `text({ enum })`, check e `.inlineParams()`. Testar cada valor usado numa regra.
  - Fluxo: editar o schema → `db:generate` → revisar o SQL → `test:db` → `db:migrate` no dev → commit
    do schema junto com a migration.
  - **Antes do commit**, pode editar o SQL gerado (necessário no caso do `NOT VALID`), mantendo o
    resultado final igual ao `schema.ts`. Testar no Postgres, porque o `db:generate` compara só o
    snapshot. **Depois do commit, nunca editar nem regenerar:** criar outra migration. Se uma versão
    não commitada já tiver sido aplicada no dev, parar e pedir orientação, sem reset automático.
  - **Tabelas grandes:** usar `SET LOCAL lock_timeout`. Para checks, usar `NOT VALID` e, em **outra
    execução** do `db:migrate`, `VALIDATE`. Para índices, criá-los antes com `CONCURRENTLY`, fora do
    migrator. Depois, conferir a definição e `indisvalid`, e usar `IF NOT EXISTS`, com o mesmo nome, na
    migration ainda não commitada. Sinal: mais de ~1 s numa cópia com volume real, ou o `lock_timeout`
    estoura.
- **Estrutura:** mover `apps/api/drizzle` para depois de `health/`, com o texto "migrations SQL: revise
  antes do commit; nunca edite depois".
- Remover a seção "CI" e a frase "O CI falha se...", que ficam para o 0002.

### Nota para o 0002 (fora deste PR)

- Rodar `pnpm check` antes de o Postgres estar disponível. Um serviço do job inicia antes dos passos;
  por isso, usar outro job ou iniciar o banco em um passo.
- O `test:db` não precisa de `.env`, de `DATABASE_URL` nem do `db:migrate`. Se este for mantido na CI,
  definir `DATABASE_URL` **só nesse passo**. O Postgres de serviço em `localhost` atende à proteção. O
  usuário do `test:db` precisa conectar ao banco `postgres` e recriar o `rastreio_test`, inclusive com
  `force`.
- No `db:generate`, exigir "No schema changes" e nenhum arquivo novo: sem terminal, ele pode dar erro e
  sair com código 0. Falhar também se o `drizzle-kit check` avisar sobre a ordem do journal.

## Arquivos

| Arquivo                                         | Criar / alterar            | O quê                                                                               |
| ----------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `apps/api/src/db/schema.ts`                     | criar (ajustar o rascunho) | tabelas, listas, checks, índices, PK e comentários                                  |
| `apps/api/drizzle/0000_init.sql` + `meta/`      | criar (gerar de novo)      | migration inicial, snapshots e journal                                              |
| `apps/api/drizzle/0001_loads_update_guards.sql` | criar (custom)             | `reject_change()` e 4 triggers                                                      |
| `apps/api/drizzle.config.ts`                    | criar (ajustar o rascunho) | remover o `loadEnvFile`                                                             |
| `apps/api/src/db/database.service.ts`           | alterar (já no rascunho)   | tipo `Database`, schema e `casing`                                                  |
| `apps/api/src/db/test-database.ts`              | criar                      | proteção da URL e `setup()`                                                         |
| `apps/api/src/db/test-database.spec.ts`         | criar                      | testes unitários, com o `postgres` simulado                                         |
| `apps/api/src/db/schema.int-spec.ts`            | criar (ajustar o rascunho) | helpers e testes no Postgres                                                        |
| `apps/api/vitest.integration.config.ts`         | criar (ajustar o rascunho) | `globalSetup: ["src/db/test-database.ts"]` e comentário: só precisa de `pnpm db:up` |
| `apps/api/tsconfig.build.json`                  | alterar                    | excluir `src/**/*.spec.ts`, `src/**/*.int-spec.ts` e `src/db/test-database.ts`      |
| `apps/api/package.json`                         | alterar (já no rascunho)   | `drizzle-kit` e scripts `test:db`, `db:generate` e `db:migrate`                     |
| `package.json`                                  | alterar (já no rascunho)   | atalhos dos mesmos scripts                                                          |
| `turbo.json`                                    | alterar                    | `test:db`: `^build`, sem cache, com `passThroughEnv`                                |
| `biome.json`                                    | alterar (já no rascunho)   | ignorar `apps/api/drizzle`                                                          |
| `docker-compose.yml`                            | alterar                    | porta só em `127.0.0.1`; **avisar antes do próximo `db:up`**                        |
| `pnpm-lock.yaml`                                | alterar (já no rascunho)   | lock do `drizzle-kit`                                                               |
| `docs/STACK.md`                                 | alterar                    | textos descritos em "Solução"                                                       |

`apps/api/.env.example` não muda.

## Plano de testes

### Helpers do `schema.int-spec.ts`

Todos ficam no próprio spec:

- **Usuários:** `inRollback` cria dois embarcadores (`SHIPPER`, `OTHER_SHIPPER`) e dois motoristas
  (`DRIVER`, `OTHER_DRIVER`), com UUIDs e e-mails fixos. Ele substitui o `createUser` e, no fim, sempre
  desfaz a transação. Só ignora o erro `Rollback`:
  `.catch((error: unknown) => { if (!(error instanceof Rollback)) throw error; })`. Os outros erros
  aparecem por inteiro.
- **`expectViolation(tx, constraint, run)`** roda `run` em `tx.transaction(run)` (savepoint) e confere
  `cause.constraint_name`. Depois, a transação externa deve continuar utilizável. Isso substitui a
  regra "um bloco por violação" e é uma hipótese: o laço do alfabeto e o teste de códigos repetidos a
  confirmam no Postgres.
- **`validLoad(status)`** substitui `newLoad` e usa `typeof loads.$inferSelect.status`. Sempre usa
  `SHIPPER` e, quando há motorista, `DRIVER`. `closed` representa `completed` com rastreio. Cada teste
  muda só os campos necessários. `insertLoad(tx, load)` insere a carga e retorna o `id`.
- Escrever os valores à mão, sem importar as listas do schema. Usar `as never` só no campo com valor
  inválido. Nas violações de `UPDATE`, inserir a linha inicial **antes** do `expectViolation`.

### Testes no Postgres (92 casos em `schema.int-spec.ts`)

Cada violação confere o nome esperado. Nas listas, usar `it.each`.

| Regra / comportamento                 | Teste                                                                                                                                                                                   | Tipo |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Conexão                               | `select current_database()` na conexão da suíte → `rastreio_test`                                                                                                                       | db   |
| Migrations                            | o `globalSetup` aplica as duas do zero; se falhar, nenhum teste roda                                                                                                                    | db   |
| 3: usuários (3)                       | e-mail repetido → `users_email_unique`; `NEW@example.com` → `users_email_lowercase`; papel `invalid` → `users_role_valid`                                                               | db   |
| 5 e 8: estados válidos (12)           | ver "Estados"                                                                                                                                                                           | db   |
| 5 e 8: estados inválidos (15)         | ver "Estados"                                                                                                                                                                           | db   |
| 2: valores (4)                        | em `paid`, prêmio de 800 com o resto igual → `loads_split_matches_price`; preço/prêmio/plataforma em `0/0/0`, `1500/-100/1600` e `1500/1600/-100` → `loads_amounts_non_negative`        | db   |
| 2: valores na borda (2)               | preço/prêmio/plataforma `1500/0/1500` e `1500/1500/0` → aceitos (Portão C)                                                                                                              | db   |
| 5.4 e 5.6: limites (3)                | 2 edições e 1 troca juntas → aceito; 3 edições → `loads_address_edits_limit`; 2 trocas → `loads_driver_swaps_limit`                                                                     | db   |
| Coordenadas da carga na borda (2)     | `-90/-180` na coleta e `90/180` na entrega, e o inverso → aceitas (Portão C)                                                                                                            | db   |
| Coordenadas da carga (4)              | `pickupLat: -91`, `pickupLng: 181`, `dropoffLat: 91` e `dropoffLng: -181`, uma por caso → `loads_coordinates_valid`                                                                     | db   |
| 5.3: uma carga ativa (1)              | para o mesmo motorista, `closed` e depois `linked` → aceitas; então `tracking` → `loads_one_active_per_driver`                                                                          | db   |
| 2, 5 e 8: travas (15)                 | ver "Travas"                                                                                                                                                                            | db   |
| 4.2, 5.2 e 5.5: transições curtas (3) | por `UPDATE`: `awaiting_payment` → `payment_expired`; `linked` → `cancelled`, mantendo o motorista; `paid` → `code_expired`                                                             | db   |
| 5 e 8: fluxo com uma troca (1)        | ver "Fluxo completo"                                                                                                                                                                    | db   |
| 3: anonimização (1)                   | em `closed`, mudar os dois endereços e as quatro coordenadas → aceito                                                                                                                   | db   |
| 5.6: uso do código, válidos (6)       | `active` sem uso; `used` com uso; `revoked` e `expired`, cada um com e sem uso                                                                                                          | db   |
| 5.6: uso do código, inválidos (4)     | `active` com uso e `used` sem uso → `load_codes_use_matches_status`; `revoked` só com `usedAt` e só com `usedBy` → `load_codes_use_complete`                                            | db   |
| Status do código (1)                  | `invalid`, sem uso → `load_codes_status_valid`                                                                                                                                          | db   |
| 5.2: formato (3)                      | `ABCDEFGHJKM` (11), `ABCDEFGHJKMNP` (13) e `abcdefghjkmn` → `load_codes_format`                                                                                                         | db   |
| 5.2: alfabeto (1)                     | para cada caractere de `0-9A-Z`, inserir `char.repeat(RULES.CODE_LENGTH)` com status `revoked`: só os 31 de `CODE_ALPHABET` são aceitos; `0`, `1`, `I`, `L` e `O` → `load_codes_format` | db   |
| 5.2 e 5.6: códigos (1)                | `revoked` + `active` na mesma carga → aceito; outro `active` → `load_codes_one_active_per_load`; em outra carga, o código já `revoked` → `load_codes_code_unique`                       | db   |
| 6.2: reenvio (1)                      | com `onConflictDoNothing().returning()` em todos os `INSERT`s: ponto 1 → 1 linha; pontos 1 e 2 → só o 2; hora do ponto 1 em outra carga → 1 linha                                       | db   |
| 6.2: pontos na borda (2)              | `lat: -90, lng: -180` e `lat: 90, lng: 180` → aceitos (Portão C)                                                                                                                        | db   |
| 6.2: pontos inválidos (6)             | `lat: 91` e `lng: -181` → `tracking_points_coordinates_valid`; `accuracyMeters` `-1`, `NaN`, `Infinity` e `-Infinity` → `tracking_points_accuracy_non_negative`                         | db   |

**Estados.** Os campos não citados ficam como em `validLoad`.

- **Válidos (12):** os 6 status de `validLoad`; `closed` com `low_coverage` ou `unproven_delivery`; e
  `closed` com `cancelled` ou `code_expired`, sem início e, para cada desfecho, com e sem motorista.
- **Inválidos (15):**

| Constraint esperada                   | Casos                                                      |
| ------------------------------------- | ---------------------------------------------------------- |
| `loads_paid_at_matches_status`        | `paid` sem `paidAt`; `awaiting_payment` com `paidAt`       |
| `loads_closed_iff_closed_at`          | `closed` sem `closedAt`; `paid` com `closedAt`             |
| `loads_outcome_iff_closed`            | `closed` sem desfecho; `paid` com `cancelled`              |
| `loads_driver_matches_status`         | `linked` sem motorista; `paid` com motorista               |
| `loads_tracking_start_matches_status` | `linked` com início; `tracking` sem início                 |
| `loads_outcome_matches_tracking`      | `completed` sem início; `cancelled` com início e motorista |
| `loads_tracked_has_driver`            | `completed` com início e sem motorista                     |
| `loads_status_valid`                  | status `invalid`, com os outros campos de `paid`           |
| `loads_outcome_valid`                 | desfecho `invalid`, com os outros campos de `completed`    |

**Travas (15 `UPDATE`s).**

| Trigger esperado                     | Estado inicial → mudança                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `loads_terms_immutable` (4)          | `paid` → só `shipperId: OTHER_SHIPPER`, só `priceCents: 1600`, só `driverRewardCents: 800` ou só `platformShareCents: 900`                                                                             |
| `loads_counters_never_decrease` (2)  | `paid` com `addressEdits: 1` → 0; `paid` com `driverSwaps: 1` → 0                                                                                                                                      |
| `loads_tracking_start_immutable` (4) | `tracking` → outra hora de início; `OTHER_DRIVER`; `closed` + `completed` + `closedAt` + `OTHER_DRIVER`; `closed` + `cancelled` + `closedAt`, sem início e com o mesmo motorista                       |
| `loads_final_state_immutable` (5)    | `completed` → `tracking` (sem desfecho nem `closedAt`), só `low_coverage` ou só outro `closedAt`; `cancelled` sem início nem motorista → só `driverId: DRIVER`; `payment_expired` → `awaiting_payment` |

**Fluxo completo**, com `UPDATE` em cada mudança:

1. Criar a carga em `awaiting_payment`, passá-la para `paid` com `paidAt` e criar o código 1 (`active`).
2. `DRIVER` vincula: carga `linked`; código 1 `used`, com `usedAt` e `usedBy`.
3. `DRIVER` sai: carga `paid`, sem motorista e com `driverSwaps: 1`; código 1 `revoked`, sem mexer no
   uso; **só depois**, criar o código 2 (`active`).
4. `OTHER_DRIVER` vincula pelo código 2. Passar a carga para `tracking` com `trackingStartedAt` e depois
   para `closed`, com `completed` e `closedAt`.
5. Conferir: carga `completed`, com `OTHER_DRIVER` e `driverSwaps: 1`; código 1 `revoked`, com o mesmo
   `usedAt` e `usedBy: DRIVER`; código 2 `used`, com `usedBy: OTHER_DRIVER` (Portão C).

Não testar o que acontece com a carga quando o 2º motorista desiste: isso fixaria uma sugestão ainda
sem resposta.

### Testes unitários (22 casos em `test-database.spec.ts`)

Usar `vi.mock("postgres")` com uma função que lança "connected". Nenhum teste abre conexão. Depois de
cada teste, rodar `vi.unstubAllEnvs()` e `vi.clearAllMocks()`.

| Regra / comportamento        | Teste                                                                                                                                                                                                                                                                                                                             | Tipo |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Ignora `DATABASE_URL` (1)    | sem `TEST_DATABASE_URL` e com um `DATABASE_URL` fictício → URL padrão                                                                                                                                                                                                                                                             | unit |
| Aceita servidores locais (3) | `localhost`, `127.0.0.1` e `[::1]`, com credencial `x:x` e porta 5433 → mesma URL                                                                                                                                                                                                                                                 | unit |
| Recusa as outras URLs (13)   | vazia; inválida; sem banco; `/rastreio`; `/outro_test`; `?database=rastreio`; `?host=db.example.com`; host remoto; host vazio; vários hosts (`localhost,db.example.com`); `postgres:/rastreio_test#://db.example.com/rastreio`; `http:localhost/rastreio_test`; `postgres:/\t/localhost/rastreio_test#://db.example.com/rastreio` | unit |
| Retorna a URL validada (1)   | `postgres:/\t/localhost/rastreio_test`, em que `\t` é uma tabulação → `postgres://localhost/rastreio_test`                                                                                                                                                                                                                        | unit |
| Não mostra a senha (2)       | porta inválida e banco errado, com senha fictícia: `inspect(error, { showHidden: true })`, que inclui mensagem e stack, mostra a mensagem da proteção, mas não a senha                                                                                                                                                            | unit |
| `setup()` usa a proteção (2) | URL proibida → erro da proteção e `postgres` não é chamado; URL permitida → "connected" e uma chamada                                                                                                                                                                                                                             | unit |

### Verificações manuais

Seguir esta ordem; a 6 é separada:

| Verificação                                   | Como                                                                                                                                                                                                   | Tipo   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1. Checks e proteção pelo Turbo               | antes do `db:up`: `pnpm check`; depois, `TEST_DATABASE_URL=postgres://x:x@localhost:1/rastreio pnpm test:db` → **mensagem** da proteção e nenhum teste executado. Não desligar o Postgres só para isso | manual |
| 2. Recriação                                  | `pnpm test:db` duas vezes no volume atual → passa nas duas, **sem `db:migrate`**. Se precisar do `db:up`, seguir a regra da porta                                                                      | manual |
| 3. Schema e migrations                        | `pnpm db:generate` → "No schema changes" e nenhum arquivo novo. `git status --untracked-files=all -- apps/api/drizzle` → só as 2 migrations e `meta/`                                                  | manual |
| 4. Build                                      | `pnpm build` → `apps/api/dist/db/` sem `test-database.js` nem specs                                                                                                                                    | manual |
| 5. Porta                                      | depois do aviso e do `db:up`: `docker compose port db 5432` → `127.0.0.1:5432`                                                                                                                         | manual |
| 6. Banco de dev, **só depois da autorização** | a sessão principal confere os dados e pede a autorização; depois do reset autorizado, `pnpm db:migrate` → sem erro. **Não bloqueia as outras verificações**                                            | manual |

**Ficam para depois:**

- **Vínculo:** disputa pelo código, colagem × cancelamento e o mesmo motorista colando dois códigos, em
  duas conexões e com commit.
- **Rastreio:** API, fila e celular real.
- **Primeira migration que altere dados ou restrinja uma tabela existente:** aplicar a versão anterior,
  inserir dados e só então aplicar a nova.
- **Permissões de produção:** primeiro deploy.

Um teste separado de `used` → `expired` por `UPDATE` não entra. `load_codes` não tem triggers, e o caso
`expired` com uso já cobre o estado final.

## Em aberto

Nenhum item de regra de negócio abaixo impede este PR. O usuário ainda precisa confirmar, no Portão B,
que mantém um PR só com ~880 linhas. A porta exige um aviso antes do próximo `db:up`. O reset do banco
de dev exige conferir os dados e ter uma autorização própria, mas pode esperar.

**Itens `[A CONFIRMAR]` das regras**

1. **[A CONFIRMAR] Pix pago depois de expirar ou em duplicidade** (4.2). Padrão da regra: vira crédito.
   `payment_expired` é final. Se a decisão for reabrir a carga, será preciso outra migration.
   **Plano de dinheiro.**
2. **[A CONFIRMAR] Prazo de 7 dias para iniciar o rastreio** (5.6). Padrão da regra: desvincular e
   contar como a troca. **Plano de troca.**
3. **[A CONFIRMAR] Entrega não comprovada após 96 h** (6.4 e 8). Padrão da regra: R$ 15 para a
   plataforma. **Planos do canhoto (prazo) e de dinheiro (destino).**

**Outras perguntas**

4. **Quando a carga expira se o 2º motorista também desistir** (5.6)? Sugestão do revisor, sem resposta
   do usuário: voltar para `paid`, sem motorista nem código novo, com `driver_swaps` = 1, e expirar no
   `expires_at` do último código. **Plano de troca.**
5. **Os 90 dias contam da gravação de cada ponto ou do fim da carga** (6.3)? A regra não diz. A PK
   atende às duas opções, com o job buscando por carga. **Plano da exclusão de pontos.**

**Perguntas que também dependem de validação jurídica** (os padrões abaixo são propostas técnicas, não
opinião jurídica)

6. **Exclusão de conta** (3, 11 e 13): quais registros manter e por quanto tempo? Os pontos são
   apagados na exclusão ou em até 90 dias? Que dados mínimos mantêm os banimentos e "um CPF por conta"?
   O que sobra pode ser tratado como anonimizado? Proposta técnica: tratar também endereços,
   coordenadas, rota, códigos e históricos, não só `users`. Os prazos seguem sem padrão. **Plano de
   exclusão de conta**, junto com o de dinheiro para os registros financeiros.
7. **Auditoria** (12): guardar dados pessoais mascarados atende ao "antes e depois"? Por quanto tempo
   guardar? Proposta: valores completos só em campos sem dados pessoais; registrar a leitura de
   localização sem copiar coordenadas. **Plano do SUPERADMIN.**
8. **Texto do consentimento** (6.3 e 13). Proposta: guardar quem aceitou, quando e a versão do texto,
   antes do primeiro ponto. O texto segue em aberto. **Plano de rastreio.**
9. **Prazo dos backups** (6.3, 12 e 13). Proposta: um prazo compatível com a exclusão e com os 90 dias.
   O número segue em aberto. O prazo dos logs também será definido nesse plano. **Plano do primeiro
   deploy.**

Os demais `[A CONFIRMAR]` das regras (CPF, saque, saldo ao excluir a conta, "Encerrar carga",
SUPERADMIN etc.) seguem abertos e serão decididos nos planos dessas features.

## Revisões do plano

### Lente: workaround — 2026-11-30

Revisão por leitura do código e das libs instaladas; nada foi executado num Postgres.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Evidência                                                                                                                                                                                                                  | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                                                                                                                                                                                 |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **O `status` do código acumula dois papéis (validade e histórico do vínculo), e a troca descrita no plano viola o próprio check.** Só há troca depois que alguém colou o código, ou seja, com ele já em `used`. Passá-lo para `revoked`, mantendo `used_by` como histórico, dá `false = true` em `load_codes_used_has_driver`. O mesmo ocorre ao passar para `expired` o código usado pelo 2º motorista que desistiu ou não rastreou. As saídas seriam apagar `used_by` (perde o histórico) ou manter `used` (contradiz "a troca revoga o atual"). O check ainda aceita `used_at` sem `used_by` em códigos não usados. O teste previsto (`revoked` + `active`) não pega isso se o código revogado nunca tiver sido usado.                                                       | "Tabela `load_codes`": "troca revoga o atual" e "histórico [...] (`used_by`)"; `schema.ts:157-160`; regra 5.6 (troca; 2º motorista falhou → cancelar ou código expira)                                                     | **Mínimo, neste PR:** separar em dois checks: `(used_at is null) = (used_by is null)` e `active` sem uso / `used` com uso; `revoked` e `expired` podem ter ou não. Testar a sequência real: `used` → `revoked` com `used_by` preservado + novo `active`, e `used` → `expired`. **Ideal:** tabela de vínculos (`load_id`, `driver_id`, `linked_at`, `released_at`, motivo), com o código guardando só a validade. Custo: mais uma tabela, constraints e testes, e manter `loads.driver_id` (ou mover o índice de carga ativa) em sincronia. Pode vir na feature de troca se o mínimo entrar agora. **Definir também** como fica a carga quando o 2º motorista desiste: ela precisa sair de `linked`, senão `loads_one_active_per_driver` prende o motorista, mas `driver_swaps` não pode ir a 2. Padrão sugerido: `paid`, `driver_id` nulo, `driver_swaps` = 1, sem código novo, expirando no `expires_at` do último código. A regra 5.6 não diz qual prazo vale: **decisão do usuário** (pode ficar para a feature de troca; o mínimo acima não depende dela). | aceito → o mínimo, em "`load_codes`" (`load_codes_use_complete` e `load_codes_use_matches_status`) e em "Plano de testes" (uso do código e fluxo). A tabela de vínculos será avaliada no plano de troca, que também decide o que acontece quando o 2º motorista desiste ("Em aberto" 4) |
| 2   | alta  | **Com `pgEnum` e o migrator do Drizzle, um status novo não pode entrar junto com a constraint que o usa, e o `test:db` pode não mostrar o erro.** O Postgres não deixa usar um valor de `ALTER TYPE ... ADD VALUE` antes do commit, e o migrator aplica **todas** as migrations pendentes em uma só transação; separar em dois arquivos não resolve. O próprio plano prevê um possível valor novo em `load_status` (canhoto), que pode exigir mudar `loads_active_has_driver` e `loads_one_active_per_driver`. O dev e a produção falhariam (a transação é desfeita, sem perda de dados). Já no `rastreio_test` o tipo nasce na mesma transação, caso que o Postgres 17 libera; a suíte passaria. Essa exceção do PG 17 vem do comportamento documentado, não foi testada aqui. | `drizzle-orm/pg-core/dialect.js:60` (transação única em volta do loop); `drizzle-kit/bin.cjs:78951` (o `db:migrate` usa o mesmo migrator) e `:23747` (gera `ADD VALUE`); `schema.ts:57,116-128`; "Fora de escopo", Canhoto | **Decisão do usuário** (o "rascunho ok" incluía os enums, mas esse defeito não estava no plano). **Recomendado:** `text({ enum: [...] })` + check nomeado em `loads.status`, `loads.outcome` e `load_codes.status` (`users.role` pode seguir a mesma regra). O tipo no TS continua igual, e mudar valores vira trocar o check, o que funciona na mesma transação. Custo agora: um check por coluna e um teste; as migrations já serão regeneradas. Depois: converter colunas, defaults, checks e índices parciais com dados reais. **Alternativa:** manter os enums, documentar que o valor novo precisa ser aplicado em uma execução de `db:migrate` anterior à da constraint que o usa, e testar o upgrade a partir da versão anterior, não só do zero.                                                                                                                                                                                                                                                                                                      | aceito → "Convenções": `text({ enum })` + check nas 4 colunas, conforme a decisão já registrada. Os custos estão em `scalability` #2 e `smells` #4. A alternativa com enum não se aplica                                                                                                |
| 3   | média | **Os checks de linha e o trigger não garantem o que o plano promete.** Um check só vê a linha final: `update` de uma carga em `tracking` com `tracking_started_at = null, status = 'closed', outcome = 'cancelled'` (e `closed_at` preenchido) passa em todos, e o trigger só age quando `OLD.status = 'closed'`. Isso gera o crédito pós-rastreio que o plano diz impedir. Os valores também podem mudar depois do pagamento, desde que a soma feche, embora sejam fixados na criação. E o trigger não cobre `DELETE`.                                                                                                                                                                                                                                                         | "Constraints novas": `loads_outcome_matches_tracking` ("põe no banco...") e o trigger; regras 5.5 e 8; `rules.ts` (valores fixados na criação)                                                                             | O trigger já vai existir; ampliá-lo custa poucas linhas e mantém a decisão do Portão A. Proteger cada campo desde que é definido: valores em centavos imutáveis desde o `INSERT`; `tracking_started_at` não muda depois de preenchido; e as travas já previstas para `closed` e `payment_expired`, listando quais colunas valem para `payment_expired`. Decidir se bloqueia `DELETE` de carga paga ou fechada, ou se isso fica para as permissões do usuário do banco. Um teste por trava. Sem isso, reduzir a promessa no "Objetivo".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | aceito → em parte: "Travas de `UPDATE`" e os 15 casos de "Travas", com um trigger por regra; a promessa do "Objetivo" foi ajustada. O trigger opcional de `DELETE` foi rejeitado (`security-privacy` #2)                                                                                |
| 4   | média | **Os contadores de edição e troca limitam um número, não os eventos.** Se a API esquecer de incrementar, ou voltar o contador a 0, o banco aceita a 3ª edição ou a 2ª troca. O "Objetivo" diz que o banco recusa isso "mesmo com um bug na API".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | "Objetivo"; `schema.ts:100-102,116-117`; regras 5.4 e 5.6                                                                                                                                                                  | **Agora:** impedir no trigger que os contadores diminuam (cobre o reset) e corrigir o "Objetivo": o banco limita o contador, e a API precisa incrementá-lo na mesma transação. **Ideal:** uma linha por evento, com sequência única por carga (1..2 edições; 1 troca), de onde sai o limite. Custo: uma tabela por tipo de evento; a de edições combina com o histórico "de → para" já adiado, e a de trocas, com os vínculos do achado 1. Incrementar por trigger quando `driver_id` muda não serve: a desistência do 2º motorista não pode contar como 2ª troca.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | aceito → em parte: `loads_counters_never_decrease`, seus testes e o limite descrito no "Objetivo". Uma linha por evento será avaliada nos planos de edição de endereços e de troca                                                                                                      |
| 5   | média | **`tracking_points_accuracy_non_negative` pode recusar um lote por causa de um valor do aparelho.** No iOS, o `expo-location` repassa `horizontalAccuracy` sem tratar, e a Apple usa valor negativo para posição inválida. `ON CONFLICT DO NOTHING` só trata conflito de unicidade, não check: uma linha ruim derruba o `INSERT` inteiro. Se o app reenviar o mesmo lote, os pontos válidos ficam presos, contra "reenviar nunca causa erro". `lat`/`lng` inválidos têm o mesmo efeito.                                                                                                                                                                                                                                                                                         | `apps/mobile/node_modules/expo-location/ios/LocationUtils.swift:28` e `ios/EXLocation.m:16`; "Objetivo"; regra 6.2                                                                                                         | Manter os checks como última defesa e registrar aqui o contrato para a feature de rastreio: validar **ponto a ponto** antes do `INSERT`, gravar os válidos e responder quais foram rejeitados, para o app não os reenviar. Precisão negativa indica posição inválida: não trocar por `null` e aceitar como boa. Ajustar a promessa do "Objetivo", que hoje depende dessa API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → checks mantidos em "`tracking_points`", com o contrato para o plano de rastreio; "Objetivo" ajustado. A validação ponto a ponto fica para o plano de rastreio                                                                                                                  |
| 6   | média | **Aceitar ponto só com a carga em `tracking` usa o status no momento do envio no lugar da hora da gravação.** Se o embarcador encerra a carga com o motorista offline, os pontos gravados antes seriam recusados ao chegar. O mesmo vale se o início offline ainda não chegou ao servidor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | "Tabela `tracking_points`", último parágrafo; regras 6.2, 6.3 e 7 (vale a hora da gravação)                                                                                                                                | Trocar a regra adiada por: a API autoriza o motorista da carga e aceita pontos com `recorded_at` entre o início e o fim do rastreio, mesmo que cheguem depois. A feature de rastreio define a sincronização do início; a do canhoto, o fim oficial (horário da foto, que pode diferir de `closed_at`) e quando a cobertura é decidida. Nenhuma coluna muda neste PR.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → só o contrato em "`tracking_points`"; nada muda no schema. O resto fica para os planos de rastreio (sincronização do início e pontos atrasados) e do canhoto (fim oficial)                                                                                                     |
| 7   | baixa | **O erro do trigger não teria nome de constraint.** Um `RAISE EXCEPTION` simples não preenche `constraint_name`, então `expectViolation` e os futuros handlers da API não o identificam, ao contrário da convenção do plano.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | "Ferramentas e convenções" (nome estável); `schema.int-spec.ts:34-36`; `postgres/src/protocol.js:375`                                                                                                                      | Usar `RAISE EXCEPTION ... USING ERRCODE = 'check_violation', CONSTRAINT = 'loads_outcome_immutable'`, com um nome por regra se o achado 3 for aceito. Os testes usam o mesmo `expectViolation`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → "Travas de `UPDATE`": `ERRCODE` e `CONSTRAINT = TG_NAME`, com um nome por trigger. Os testes confirmam isso no Postgres                                                                                                                                                        |
| 8   | baixa | **"Um bloco por violação" contorna uma limitação que o Drizzle já resolve.** `tx.transaction()` abre um savepoint; a violação desfaz só o savepoint, e a transação externa continua utilizável.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | "Isolamento entre casos"; `drizzle-orm/postgres-js/session.js:138-139`; `postgres/src/index.js` (`scope`: `rollback to` no savepoint)                                                                                      | Fazer `expectViolation` receber `tx` e um callback e rodá-lo em `tx.transaction(...)`. Assim, o mesmo teste pode provar a recusa e depois checar que a linha não mudou. Custo: ajustar o helper e suas chamadas, sem dependência nova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | aceito → `expectViolation(tx, constraint, run)` com savepoint, em "Helpers"; a regra "um bloco por violação" saiu                                                                                                                                                                       |

Sem achado desta lente no `rastreio_test`: as afirmações sobre o migrator (compara só a data da última
migration), os parâmetros de URL do `postgres.js` e o `setup()` exportado no `globalSetup` do Vitest
conferem com as versões instaladas. Recriar o banco não causa o achado 2, mas impede que a suíte o
detecte; a decisão de recriá-lo pode ser mantida.

### Lente: scalability — 2026-12-01

Revisão por leitura e conta, já com `text` + check. Nada foi executado num Postgres. O SQL do lote
(achado 4) foi compilado com o Drizzle instalado, sem conexão. Tamanhos e tempos são estimativas, a
confirmar com `pg_total_relation_size` e `EXPLAIN (ANALYZE, BUFFERS)` quando houver dados.

**Das regras:** sinal de vida a cada ~10 min parado (6.2), pontos apagados após 90 dias (6.3), até 96 h
de rastreio (6.4, [A CONFIRMAR]). Em movimento, a regra diz só "de tempos em tempos".
**Premissas minhas:** 1× = 10 cargas/dia; viagem de 24 h, com 10 h em movimento; 1 ponto a cada 60 s
(ou 15 s, no cenário denso); ~170 B por ponto (~93 da linha, ~22 da PK `id` e ~55 do índice único); sem
contar WAL, backup nem espaço morto. O volume cresce na mesma proporção das cargas/dia.

| Escala | Cargas/dia (por ano) | Pontos em 90 dias: 60 s (15 s) | Disco: 60 s (15 s) | Média de pontos/s: 60 s (15 s) |
| ------ | -------------------- | ------------------------------ | ------------------ | ------------------------------ |
| 1×     | 10 (3,65 mil)        | 0,6 mi (2,2 mi)                | 0,1 GB (0,4 GB)    | 0,08 (0,3)                     |
| 10×    | 100 (36,5 mil)       | 6,2 mi (22 mi)                 | 1 GB (3,8 GB)      | 0,8 (2,9)                      |
| 1000×  | 10 mil (3,65 mi)     | 616 mi (2,2 bi)                | 105 GB (380 GB)    | 79 (288)                       |

São 684 pontos por carga a 60 s e 2.484 a 15 s. Uma carga de 96 h toda em movimento tem 5.760 ou
23.040. Em 1000×, mesmo um pico de 3× a média fica abaixo de ~900 pontos/s, o que, em lotes, não
justifica outra infraestrutura.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Evidência                                                                                                                                                              | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                                                                                                              |
| --- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **`tracking_points.id` ocupa espaço e não é usado.** O plano identifica o ponto por `(load_id, recorded_at)`, e nenhuma tabela referencia `id`. Ele custa ~30 B por ponto (8 na linha e ~22 no índice), ~18% do total: ~19 GB em 1000× (~67 GB a 15 s), e mais um índice para manter em cada `INSERT` e na limpeza. Se um dia for preciso particionar por `recorded_at`, a PK só em `id` também impede: no Postgres, PK e índices únicos precisam incluir a coluna de partição.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | "Tabela `tracking_points`"; `schema.ts:173,185`; `drizzle-orm/pg-core/primary-keys.js` (PK composta com nome)                                                          | **Neste PR (recomendado, não bloqueia):** remover `id` e a sequence, e trocar o índice único por `primaryKey({ name: "tracking_points_load_recorded_pk", columns: [t.loadId, t.recordedAt] })`, nessa ordem. O `ON CONFLICT DO NOTHING` e a leitura da rota continuam iguais; testar o reenvio e conferir a ordem no SQL gerado. **Depois** ainda dá para trocar sem reescrever a tabela (PK com `USING INDEX` e `DROP COLUMN`), mas com SQL à mão e bloqueio curto; o espaço das linhas antigas só volta conforme elas são apagadas. Quem precisar de pontos atrasados no mapa ao vivo pode filtrar `received_at` dentro de uma carga (até 23 mil linhas), com folga para lotes ainda não commitados, e descartar repetidos por `recorded_at`. `id` também não segue a ordem de commit.                                                                                                                                                                                                                                                                                                                                                                                                             | aceito → PK `tracking_points_load_recorded_pk` em "`tracking_points`"; `id` e o índice único antigo saíram. A ordem será conferida em "Migrations e banco de dev", e o reenvio está em "Plano de testes"                                                             |
| 2   | média | **As migrations vão bloquear tabelas grandes, e o migrator impede a saída comum.** Este é um efeito novo do fato citado no achado #2 da `workaround` (transação única). (a) `CREATE INDEX CONCURRENTLY` falha dentro de transação, embora o Drizzle aceite `.concurrently()`. O índice comum bloqueia escritas até o commit de **todas** as migrations pendentes. (b) Com `text` + check, mudar a lista de status recria o check. O drizzle-kit gera `ADD CONSTRAINT` sem `NOT VALID`, que lê a tabela inteira sob `ACCESS EXCLUSIVE`, bloqueando até leituras. `NOT VALID` + `VALIDATE` na mesma execução não ajuda, pois o lock dura até o commit. `ADD VALUE` no enum não faz essa leitura. Em `loads`, o custo é pequeno: em 10×, ~13 MB por ano (milissegundos); em 1000×, ~1,3 GB por ano (provavelmente segundos), com ~350 B por carga. Em `tracking_points`, mudar um check leria ~57 GB (60 s) em 1000×. Uma migration esperando o lock também segura as consultas que chegam depois. | `drizzle-orm/pg-core/dialect.js:60`; `drizzle-kit/bin.cjs:78951` e `:23595`; `drizzle-orm/pg-core/indexes.js:84`; `0000_init.sql` (`CREATE INDEX` sem `IF NOT EXISTS`) | **Não é preciso rever a decisão de usar `text` + check:** o custo só aparece com milhões de cargas e tem saída. **Neste PR:** só documentar em "Banco e migrations" do `STACK.md`, porque com tabelas vazias nada bloqueia. **Com tabelas grandes:** usar `SET LOCAL lock_timeout` no início da migration. Para check, editar o SQL **antes do commit** para `NOT VALID` e fazer o `VALIDATE` em uma migration de **outra execução** do `db:migrate`. Para índice, criá-lo antes com `CONCURRENTLY`, fora do migrator, conferir definição e `indisvalid`, e usar `IF NOT EXISTS` com o mesmo nome na migration ainda não commitada. **Sinal:** o comando leva mais de ~1 s numa cópia com volume real, ou o `lock_timeout` estoura.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → só documentação: custo em "Convenções" e instruções em "`docs/STACK.md`". As medidas para tabelas grandes ficam para quando o sinal aparecer                                                                                                                |
| 3   | média | **O índice atual já serve para apagar pontos, desde que o job busque por carga.** Um `DELETE ... WHERE recorded_at < ...` em toda a tabela não aproveita bem `(load_id, recorded_at)` e tende a ler todos os pontos. `recorded_at` também vem do celular: com data no futuro, o ponto não seria apagado no prazo; com data antiga, seria apagado cedo demais. Em 1000×, o job apaga ~6,8 mi de pontos por dia (~25 mi a 15 s). Com o autovacuum padrão (20% de linhas mortas), a limpeza só começa após ~123 mi, ~18 dias de exclusões.                                                                                                                                                                                                                                                                                                                                                                                                                                                         | "Fora de escopo" (job); `schema.ts:177-178,185`; regra 6.3; achado #6 da `workaround` (pontos atrasados)                                                               | **Nenhuma mudança neste PR; particionar também pode esperar.** No plano do job: escolher cargas por uma data do servidor, apagar com `load_id = ...` em transações curtas, depois de salvar o resumo, e marcar a carga como limpa. A marca é uma coluna nula, barata de acrescentar. O job também precisa cobrir cargas presas em `tracking` e impedir que um envio atrasado recrie pontos apagados. **Decisão do usuário (pode esperar esse plano):** os 90 dias contam da gravação de cada ponto ou do fim da carga? A regra não diz; o índice atende às duas opções, pois a primeira acrescenta `recorded_at < corte` dentro da carga. **Sinais, em ordem:** muitas linhas mortas em `pg_stat_user_tables` → baixar o `autovacuum_vacuum_scale_factor` só nessa tabela; mesmo assim a limpeza diária não termina, ou o vacuum não acompanha → avaliar partições por `recorded_at`, única opção de data que mantém a idempotência (`received_at` muda no reenvio). Só fazer isso com uma janela de datas validada pela API. A troca pode ser gradual: pontos novos vão para a nova tabela e a antiga esvazia em ~90 dias. Durante a transição, leitura e deduplicação precisam considerar as duas. | aceito → nada muda no schema. O job e os sinais de autovacuum e particionamento ficam para o plano da exclusão de pontos, que também decide quando os 90 dias começam ("Em aberto" 5)                                                                                |
| 4   | média | **Uma única carga pode gerar um lote grande demais, mesmo em 1×.** Cada ponto usa 6 parâmetros, e o `postgres.js` recusa 65.534 ou mais: o limite é de 10.922 pontos por `INSERT`. Antes disso, o Fastify recusa corpos acima de 1 MiB: ~9,2 mil pontos, com ~114 B de JSON cada. O pior caso a 60 s (5.760 pontos) passa, mas a 15 s (23.040) não. Se o app reenviar tudo, ficará preso no mesmo erro, contra 6.2. É uma falha diferente da linha inválida do achado #5 da `workaround`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `postgres/src/build.js:45`; SQL compilado com 12 parâmetros para 2 pontos; `fastify/lib/config-validator.js:31` e `main.ts` (sem `bodyLimit`); regras 6.2 e 6.4        | **Nenhuma mudança neste PR.** Juntar ao contrato do achado #5 da `workaround`, na feature de rastreio: o app divide a fila em lotes de até 500 pontos (~57 KB), e o `shared` valida o mesmo limite. Cada lote é confirmado separadamente. A API ordena por `recorded_at` antes do `INSERT`, para que reenvios simultâneos não causem deadlock. O app espera cada vez mais entre tentativas, com variação aleatória, para os celulares não voltarem todos juntos após uma queda. Testar uma fila de 23.040 pontos. **Sinal para ajustar o limite:** p95 do lote acima de ~500 ms ou espera por conexões do pool (`max: 10`). Sem esse sinal, não criar fila nem outro serviço.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | aceito → só o contrato em "`tracking_points`": lotes de até 500 pontos. O código e o teste com 23.040 pontos ficam para o plano de rastreio                                                                                                                          |
| 5   | baixa | **Faltam índices para consultas futuras, mas nenhum ficaria caro de criar depois.** Os índices parciais não cobrem o histórico do motorista nem os códigos `used` de uma carga, caso da troca (achado #1 da `workaround`). Também não há índice por prazo para os jobs, e `loads_shipper_idx` não ordena por data. `loads` e `load_codes` crescem sem exclusão prevista, mas em 10× são ~37 mil cargas por ano: ler tudo custa poucos milissegundos. Em 1000× (3,65 mi por ano), repetir isso por tela ou por minuto pesa.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `schema.ts:126-129,155-156`; regras 4.2, 5.2, 5.6, 6.4 e 12                                                                                                            | **Pode esperar.** Criar cada índice com a feature que faz a consulta, pois o filtro precisa bater com o do índice. Candidatos: `loads (driver_id, created_at)`; `loads (shipper_id, created_at)` no lugar do atual; `load_codes (load_id)`; e parciais para os jobs: `load_codes (expires_at)` em `active`, `loads (tracking_started_at)` em `tracking` e o prazo do Pix, na tabela que o guardar. **Sinal:** p95 acima de ~100 ms com `Seq Scan` no `EXPLAIN`, ou `loads` perto de 500 mil linhas. Criar antes que o índice comum bloqueie por mais de ~1 s; depois disso, seguir o achado 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | aceito → nada neste PR. Cada índice fica para a feature que fizer a consulta, conforme o sinal do achado                                                                                                                                                             |
| 6   | baixa | **O lock escolhido pela API pode travar os envios de GPS ou causar deadlock.** A FK faz cada ponto pegar `FOR KEY SHARE` na carga. Isso convive com um `UPDATE` de status ou de `driver_id` (o único índice único de `driver_id` é parcial), mas não com `SELECT ... FOR UPDATE`. Um fechamento que segure esse lock enquanto calcula a cobertura bloqueia os envios da carga; o GPS da mesma carga não precisa disputar com o fechamento. Além disso, colar o código pode travar código → carga, e cancelar ou expirar, carga → código. Com ordens opostas, o Postgres pode abortar uma das transações.                                                                                                                                                                                                                                                                                                                                                                                        | `schema.ts:126-128,143-145,174-176`; `drizzle-orm/pg-core/query-builders/select.types.d.ts:60`; regras 5.3, 5.5 e 5.6                                                  | **Pode esperar; nada muda no schema.** Nas features: travar sempre a carga antes do código. Ao colar, buscar o código sem lock, travar a carga e **conferir o código de novo**. Usar `.for("no key update")`, reler o status sob o lock e fazer o cálculo pesado fora dele, conferindo antes de gravar que nenhum ponto novo mudou o resultado. Testar colagem × cancelamento em duas conexões, pois o `inRollback` usa só uma. Os jobs devem usar lotes pequenos com `skip locked`. **Sinal:** erro `40P01` ou esperas de lock nos envios.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | aceito → em "`load_codes`", só a regra de travar a carga antes do código. A nova conferência, o `no key update` e o teste de colagem × cancelamento ficam para o plano de vínculo; os locks de cancelamento, rastreio, fechamento e jobs, para os respectivos planos |

**Pode continuar como está:** UUID aleatório, FK dos pontos, coordenadas sem PostGIS e o trigger em
`loads`, que não roda ao inserir pontos. Os números não justificam PostGIS, TimescaleDB, fila,
cache, réplica ou particionamento agora. **Neste PR:** o achado 1 (schema) e o 2 (só documentação).
**Depois:** os achados 3 a 6, nas features correspondentes.

### Lente: smells — 2026-12-01

Revisão já com `text` + check. Nada foi executado num Postgres. O que foi testado, fora do repositório:

- **Estados da carga:** enumerei num SQLite em memória as combinações de status, desfecho e campos
  nulos ou preenchidos, com os checks do plano e os do achado 1.
- **Checks do Drizzle:** gerei o SQL com o `drizzle-kit generate` instalado (0.31.11), sem banco, e
  conferi com o `tsc` o tipo da forma proposta no achado 3.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Evidência                                                                                                                     | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decisão                                                                                                                                                                                                                                                                                               |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **Os checks aceitam estados impossíveis, como `completed` sem motorista.** Eles exigem que alguns campos estejam preenchidos, mas não que os outros estejam vazios. Das combinações testadas, o plano aceita 33, e só 12 fazem sentido. Exemplos: (a) `completed`, `low_coverage` ou `unproven_delivery` com `driver_id` nulo: em `completed`, os R$ 7 ficam sem destinatário; (b) `paid` ainda com `driver_id`: depois da troca, uma autorização por `driver_id` manteria o acesso do motorista anterior; (c) `paid` ou `linked` com `tracking_started_at`; (d) `payment_expired` com `paid_at`. O trigger não evita (a), pois a própria mudança para `closed` pode limpar `driver_id`. | "Constraints que já estão no rascunho" e "Constraints **novas**"; `schema.ts:121-125`; regras 5.5, 5.6 e 8                    | **Neste PR**, trocar os três checks de mão única: `loads_paid_at_matches_status`: `(status in ('awaiting_payment', 'payment_expired')) = (paid_at is null)`; `loads_tracking_start_matches_status`: `status = 'closed' or (status = 'tracking') = (tracking_started_at is not null)`; `loads_driver_matches_status`: `status = 'closed' or (status in ('linked', 'tracking')) = (driver_id is not null)`. Acrescentar `loads_tracked_has_driver`: `tracking_started_at is null or driver_id is not null`. Com os checks de `outcome` e `closed_at`, sobram as 12 combinações. Cargas `cancelled` e `code_expired` podem ter motorista ou não. Testar os exemplos (a) a (d).                                                                                                                                                                                                                                    | aceito → os quatro checks em "`loads`" e as listas de "Estados". O exemplo (c) usa `linked` com início. Para (d), há o estado válido de `payment_expired` e o caso `awaiting_payment` com `paidAt` (`testability`)                                                                                    |
| 2   | alta  | **O trigger passa a ter responsabilidades demais, mas ainda deixa trocar quem recebe o crédito.** `shipper_id` não está na lista travada: depois de `cancelled`, um `UPDATE` pode trocar o embarcador, contra "com o destino trocado depois de decidido". Juntar no mesmo trigger os achados #3, #4 e #7 da `workaround` misturaria quatro regras sob o nome `loads_outcome_immutable`, e `DELETE` exigiria outro ramo (sem `NEW`). Travar a linha inteira também não serve: impediria anonimizar endereços (3) e, se a marca de limpeza do achado #3 da `scalability` ficar em `loads`, gravá-la depois do fechamento.                                                                  | "Trigger `loads_outcome_immutable`"; "Objetivo"; achados #3, #4 e #7 da `workaround` e #3 da `scalability`; regras 3, 4.3 e 8 | **Neste PR:** uma função que só recusa (`reject_change()`), com `RAISE EXCEPTION ... USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME`, e um trigger `BEFORE UPDATE ... FOR EACH ROW WHEN (...)` por regra: `loads_terms_immutable` (`shipper_id` e centavos nunca mudam); `loads_final_state_immutable` (em `closed` e `payment_expired`, `status`, `outcome`, `closed_at` e `driver_id` não mudam). Se os achados #3 e #4 forem aceitos, acrescentar `loads_tracking_start_immutable` e `loads_counters_never_decrease`. Se bloquear `DELETE` for aceito, criar outro trigger com a mesma função. Assim, cada `WHEN` mostra sua regra e o nome do trigger identifica o erro. Com o achado 1, o status final já determina `paid_at`. Renomear a migration para `0001_loads_update_guards.sql`. Os triggers `BEFORE` rodam antes dos checks e em ordem alfabética; cada teste deve violar só uma regra. | aceito → "Travas de `UPDATE`": uma função, 4 triggers (um por regra) e `0001_loads_update_guards.sql`. Não há trigger de `DELETE` (`security-privacy` #2)                                                                                                                                             |
| 3   | média | **Os valores ficariam duplicados entre `text({ enum })` e o check, e duas formas comuns de evitar isso geram SQL inválido sem erro no `generate`.** Com a lista interpolada diretamente (ou `inArray`), o check sai como `in ($1, $2)`, porque o drizzle-kit usa só `.sql` e descarta os parâmetros. Com `t.status.enumValues`, sai `in ` sem lista, porque a coluna recebida nesse callback não traz os valores. O mesmo descarte ocorre no `where` dos índices parciais.                                                                                                                                                                                                               | `drizzle-kit/bin.cjs:17203` e `:17273`; `drizzle-orm/pg-core/table.js:34-44` e `column.js:36`; SQL gerado no teste            | **Neste PR:** uma constante por lista no próprio `schema.ts`, sem helper. Exemplo: `const LOAD_STATUSES = [...] as const`, `text({ enum: LOAD_STATUSES })` e ``check("loads_status_valid", sql`${t.status} in ${LOAD_STATUSES}`.inlineParams())``. No teste, a forma gerou `in ('active', 'used')` e o TS recusou um valor fora da lista. Usar nomes fixos: `users_role_valid`, `loads_status_valid`, `loads_outcome_valid` e `load_codes_status_valid`. `loads_outcome_valid` aceita nulo sem condição extra. Não usar `sql.raw`, que não escapa aspas. Na revisão da migration, confirmar que não há `$1` nem `in ` vazio.                                                                                                                                                                                                                                                                                   | aceito → "Convenções": constantes, `.inlineParams()` e os 4 checks nomeados. A revisão procura `$1` e listas vazias, mas a prova é aplicar a migration                                                                                                                                                |
| 4   | média | **Com `text`, um valor digitado errado dentro de uma regra pode desativá-la sem erro.** O enum do Postgres recusaria `'trackng'` ao criar o check ou o índice. Com `text`, `status in ('linked', 'trackng')` é válido, mas a regra deixa de cobrir `tracking`. O check que lista os valores da coluna não detecta isso, e o TS não confere textos dentro de `sql`. Esse custo da troca não estava no achado #2 da `workaround`. No plano de testes, `loads_active_has_driver` e `loads_one_active_per_driver` só são testados com `linked`; `payment_expired` como estado final não é testado; e, em `loads_outcome_matches_tracking`, só `cancelled` e `completed` são.                 | "Plano de testes"; `schema.ts:121-128`; "Decisões do usuário" (2026-12-01)                                                    | **A decisão pode ser mantida:** não há erro hoje, e testes resolvem. **Neste PR:** cobrir com uma violação (ou, quando só ela revela o erro, uma linha válida) cada valor citado nos checks, nos índices parciais e nos `WHEN` dos triggers. No mínimo: um motorista com uma carga `linked` e outra `tracking` e, em outro teste, com duas `tracking`; `payment_expired` tentando voltar a `awaiting_payment`; e os 5 desfechos, cada um no caso inválido de `tracking_started_at`. Usar `it.each` quando só o valor mudar.                                                                                                                                                                                                                                                                                                                                                                                    | aceito → custo em "Convenções" e cobertura em "Plano de testes". Com a lista única do #5, bastam 2 casos inválidos de `loads_outcome_matches_tracking`; os estados válidos cobrem os outros valores. Um teste com `linked` + `tracking` substitui os de `linked` + `linked` e `tracking` + `tracking` |
| 5   | média | **Um desfecho novo poderia escapar de `loads_outcome_matches_tracking`.** O plano usa duas listas, uma para antes e outra para depois do rastreio. Se um valor novo for incluído só na lista geral, nenhuma das duas o restringe, e o check passa.                                                                                                                                                                                                                                                                                                                                                                                                                                       | "Constraints **novas**", `loads_outcome_matches_tracking`                                                                     | **Neste PR:** usar só a lista dos desfechos que geram crédito: `outcome is null or (outcome in ('cancelled', 'code_expired')) = (tracking_started_at is null)`. Os 5 valores atuais dão o mesmo resultado (conferido na enumeração). Um valor novo exigirá rastreio até alguém mudar a regra.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → predicado com uma só lista em `loads_outcome_matches_tracking`, na seção "`loads`"                                                                                                                                                                                                           |
| 6   | média | **Os novos checks quebram testes marcados como "já existe", e um mesmo caso pode violar várias regras.** O teste atual de carga ativa insere `linked` sem `paidAt` e falhará no primeiro `INSERT`. O de `closed` sem `outcome` também não tem `paidAt` nem `closedAt`. O Postgres verifica os checks em ordem alfabética, então o teste receberia `loads_closed_iff_closed_at`, e não `loads_outcome_iff_closed`. Repetir os campos em cada teste traria o problema de volta a cada check novo.                                                                                                                                                                                          | `schema.int-spec.ts:47-60,92,102-105`; "Plano de testes"; documentação do `CREATE TABLE` (ordem dos checks)                   | **Neste PR:** um único helper no spec, `validLoad(status, shipperId, driverId)`, que monta uma carga válida para cada status; `closed` usa `completed`. Cada teste altera só o necessário para violar a regra testada. Por exemplo, `closed` sem desfecho mantém `paidAt`, `closedAt`, `trackingStartedAt` e `driverId`, e muda só `outcome` para nulo. Marcar esses dois testes como "ajustar", não "já existe".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | aceito → `validLoad(status)` em "Helpers". Os parâmetros de ids ficaram desnecessários com os usuários fixos da `testability` #1. Os testes antigos foram ajustados ou substituídos pelas listas                                                                                                      |
| 7   | média | **O teste do alfabeto não compara as duas definições.** Manter a regra no regex e em `CODE_ALPHABET` é aceitável se um teste detectar diferenças. O teste previsto usa um só código de 12 caracteres, mas o alfabeto tem 31. Ele não cobre todos os caracteres nem detecta caracteres que só o banco aceita. Hoje as duas definições são iguais.                                                                                                                                                                                                                                                                                                                                         | "Tabela `load_codes`" ("o teste compara as duas definições"); "Plano de testes" (5.2); `load-code.ts:5`                       | **Neste PR:** manter o regex literal, sem importar do `shared`. Para cada caractere de `0-9A-Z`, o teste insere `char.repeat(RULES.CODE_LENGTH)` com status `revoked`, para não violar a regra de um código ativo. O banco deve aceitar só os que estão em `CODE_ALPHABET`; os outros devem falhar por `load_codes_format`. Com o savepoint do achado #8 da `workaround`, cabe em um laço. Testar também minúsculas e um código longo demais.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | aceito → regex literal em "`load_codes`"; laço de 36 caracteres, tamanhos 11 e 13 e minúsculas em "Plano de testes"                                                                                                                                                                                   |
| 8   | baixa | **No código, `active` pode ser confundido com "ainda válido".** Depois de `expires_at`, o código continua `active` até o job mudar seu status. Se a API olhar só `status`, aceitará um código vencido.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | "Tabela `load_codes`"; `schema.ts:147-148`; regra 5.2                                                                         | **Neste PR:** só um comentário em `status`: "`active` = not used, revoked or expired by the job; also check `expiresAt` before accepting it". Não dá para usar `now()` no índice parcial, pois ele só aceita funções imutáveis. A feature de vínculo confere os dois campos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | aceito → comentário em `status`, na seção "`load_codes`". A conferência de `expires_at` fica para o plano de vínculo                                                                                                                                                                                  |
| 9   | baixa | **A documentação não indica onde estão os triggers e contradiz a edição de migrations.** O cabeçalho do `schema.ts` só cita checks e índices, então quem lê `loads` não sabe dos triggers. O `STACK.md` diz que as migrations são "geradas (não editar à mão)", mas os triggers são escritos à mão, e o achado #2 da `scalability` recomenda editar o SQL gerado antes do commit. O plano só corrige a posição dessa linha, não o texto.                                                                                                                                                                                                                                                 | `schema.ts:17-25`; `docs/STACK.md`, "Estrutura"; "Ajustes no rascunho fora do schema"; achado #2 da `scalability`             | **Neste PR:** citar a migration dos triggers no cabeçalho do `schema.ts` e trocar a frase do `STACK.md` por "migrations SQL: revise antes do commit; nunca edite depois".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | aceito → cabeçalho do `schema.ts` em "Convenções" e regra de edição em "`docs/STACK.md`"; o motivo sobre imports segue a `componentization` #3                                                                                                                                                        |

**Sobre imports:** a restrição registrada no `schema.ts` não se confirmou no drizzle-kit instalado,
que carrega o schema com `tsx`. O `generate` funcionou com `./values.js`, `./values.ts` e
`@rastreio/shared`. Mesmo assim, recomendo manter os valores no `schema.ts`: nenhum achado exige
import, e o `db:generate` não passa pelo Turbo. Importar do `shared` falharia sem o `dist/` e poderia
usar um alfabeto antigo se ele estivesse desatualizado. Ao editar o cabeçalho (achado 9), trocar o
motivo "drizzle-kit loads it directly" por este: não depender do build do `shared`.

**Pode continuar como está, sem nova abstração:** os limites 0–2 e 0–1 escritos nos checks (o
`shared` ainda não define esses limites), a faixa de coordenadas repetida e `casing: "snake_case"` em
cada configuração. Também não vejo problema em `resolveTestDatabaseUrl()` e `setup()` ficarem no
mesmo arquivo, pois os dois cuidam do banco de teste. **Neste PR:** todos os achados desta lente.
Nenhum exige uma nova decisão de regra do usuário.

### Lente: componentization — 2026-12-01

Revisão já com `text` + check. Nada foi executado num Postgres. Fora do repositório e sem banco, testei:
o `generate` com o schema dividido, os tipos do Drizzle e do Zod e o `exclude` do `tsc`. No repositório,
só rodei o `tsc --noEmit` da API, que passou no rascunho atual.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidência                                                                                                                                                 | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                                         |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **Os valores do banco e os que a API envia ao app não devem ser a mesma lista.** O app só usa `formatCents` e `RULES`, mas precisará do status quando mostrar uma carga. O `shared` é empacotado com o app, então uma versão já instalada mantém a lista antiga. Se a API enviar um status novo (como o possível status do canhoto), um `z.enum` antigo recusará a resposta. Usar uma lista única no `shared` levaria todo status novo do banco para a API.                                                        | `home-screen.tsx:1`; `packages/shared/package.json` (`react-native` → `src`); "Fora de escopo", Canhoto; teste: o `z.enum` recusou um valor fora da lista | **Nenhuma mudança neste PR:** manter as listas no `schema.ts`, como recomenda a `smells`, e não exportá-las sem uso. **Sinal:** o primeiro endpoint que enviar o status ao app, provavelmente o de vincular (5.3). Nesse PR, criar no `shared` o schema Zod da resposta, só com o que o app usa, sem importar do banco. A API converte a linha do banco para esse tipo. No teste, o `tsc` recusou o repasse direto de um status fora do contrato e aceitou a conversão. Isso avisa quem altera a API, mas não atualiza os apps instalados: a API deve converter o valor novo em um já conhecido, ou o app deve tratar desde a primeira versão um status desconhecido. `load_codes.status` só vai para o `shared` se algum cliente o usar, e `role`, só se entrar numa requisição ou resposta. Os limites de 5.4 e 5.6 vão para `RULES` quando a API ou um cliente os usar, com teste contra o banco. | aceito → listas não exportadas em "Convenções". O schema Zod da resposta fica para o plano do primeiro endpoint que enviar o status ao app, e os limites vão para `RULES` quando forem usados   |
| 2   | média | **Qualquer módulo poderá gravar em qualquer tabela, e as transições de status ficam na API.** `DatabaseModule` é global e dá acesso a todas as tabelas. Vincular altera `loads` e `load_codes`; iniciar o rastreio e encerrar também alteram `loads`. Se cada módulo fizer seu próprio `UPDATE`, as regras de transição e a ordem de locks (achado #6 da `scalability`) ficarão espalhadas.                                                                                                                        | `database.module.ts`; `database.service.ts`; "Ficam **na API**"; regras 5.3, 6.1, 6.4 e 8                                                                 | **Nenhuma mudança neste PR.** Manter o módulo global e o schema central, sem repositório por tabela: `db` cuida de conexão, schema e migrations; cada feature cuida de suas regras e consultas. O módulo de cargas grava em `loads` e `load_codes`; o de rastreio, em `tracking_points`; e o de contas, em `users`. Outros módulos podem ler essas tabelas, mas gravam pelo service responsável. Rastreio e canhoto dependem de cargas, não o contrário. Se encerrar exigir vários módulos, um service acima deles coordena, sem `forwardRef`. Numa transação conjunta, passar `tx` como parâmetro do tipo `Database` (o `tsc` aceitou). **Sinal:** o segundo módulo que precisar gravar em `loads`, provavelmente o de rastreio. Documentar a regra no `STACK.md` nesse PR.                                                                                                                         | aceito → nada neste PR. A divisão de responsabilidades vai para o `STACK.md` no plano do segundo módulo que gravar em `loads` (provavelmente o de rastreio)                                     |
| 3   | baixa | **O `schema.ts` pode continuar único, mas o motivo sugerido para o cabeçalho não justifica proibir imports relativos.** Não depender do build do `shared` só justifica não importar `@rastreio/shared`. Manter a proibição geral atrapalharia uma divisão futura, que funcionou no teste. Dividir agora só criaria mais arquivos: são 4 tabelas ligadas por FKs e 186 linhas. Há um risco ao dividir: quando deixei `loads` fora do `index.ts`, o `generate` criou `DROP TABLE "loads" CASCADE` **sem perguntar**. | `schema.ts:24`; "Sobre imports" da `smells`; `drizzle.config.ts`; SQL gerado no teste com o drizzle-kit 0.31.11                                           | **Neste PR:** trocar a linha 24 por "Do not import @rastreio/shared here: db:generate must not depend on its build.". **Pode esperar:** dividir. **Sinal:** ~500 linhas ou conflitos de merge frequentes entre features, talvez no plano de dinheiro. Nesse caso, criar um arquivo por domínio em `db/schema/`, e não nas pastas das features, para que as FKs não criem dependências entre elas. Usar o mesmo `db/schema/index.ts` no `drizzle.config.ts` e no `DatabaseService`. Dividir num PR sem mudança no banco: o `db:generate` não deve criar nenhuma migration, e qualquer `DROP` indica uma tabela esquecida.                                                                                                                                                                                                                                                                             | aceito → cabeçalho sem a proibição de imports relativos, em "Convenções". Dividir o schema fica para quando o sinal aparecer (~500 linhas ou conflitos frequentes), num PR sem mudança no banco |
| 4   | baixa | **O `exclude` não impede que o código de produção importe `test-database.ts`.** Ele só deixa de usar o arquivo como ponto de entrada. No teste, ao importar um arquivo excluído, o build passou e o colocou no `dist/`. Aqui, o arquivo contém `drop database`. O nome fixo protege o banco de dev, mas não garante que o código de teste fique fora do build.                                                                                                                                                     | "Arquivos" (`tsconfig.build.json`); "Banco de teste `rastreio_test`"; teste com o `tsc`                                                                   | **Neste PR:** manter o arquivo em `src/db/`, com o comentário "Test-only: never import from production code.", e acrescentar um teste manual: depois de `pnpm build`, `apps/api/dist/db/` não tem `test-database.js` nem specs. Não mover para fora de `src/`: com a config atual, importá-lo de um arquivo em `src/` gera o erro TS6059. Uma regra de lint pode esperar. **Sinal:** um import indevido ou um segundo arquivo de apoio aos testes (achado 5).                                                                                                                                                                                                                                                                                                                                                                                                                                        | aceito → comentário em "Banco de teste" e verificação manual 4. A regra de lint pode esperar o sinal do achado                                                                                  |
| 5   | baixa | **Os helpers de teste só serão compartilhados quando houver outro `int-spec`.** `validLoad` serve para montar dados de teste, não para criar cargas em produção. Copiá-lo para outro `int-spec` faria cada check novo exigir mudanças nos dois. Além disso, o Vitest roda arquivos em paralelo por padrão. Como o rollback só ocorre no fim do teste, dois arquivos que usem o mesmo e-mail podem esperar um pelo outro no índice único.                                                                           | `schema.int-spec.ts:23-60`; `vitest.integration.config.ts`; achado #6 da `smells`                                                                         | **Neste PR:** manter `validLoad`, `createUser`, `inRollback` e `expectViolation` no spec. Em `validLoad` e `createUser`, usar os tipos do schema para status e papel, como `typeof schema.loads.$inferSelect.status`, sem repetir as listas nem exportá-las. **Sinal:** o segundo `int-spec`. Nesse PR, mover para `src/db/testing/` o `test-database.ts`, seu spec e só os helpers usados pelos dois arquivos; atualizar `globalSetup`, trocar o caminho no `exclude` por `src/db/testing/**` e usar `fileParallelism: false`. Um teste que precise de duas conexões e de commit (achado #6 da `scalability`) precisa limpar seus dados, pois `inRollback` não cobre esse caso.                                                                                                                                                                                                                     | aceito → em parte: helpers no spec, com tipos do schema. Os usuários fixos substituem o `createUser`. Mover os helpers e desligar o paralelismo ficam para o PR que criar o segundo `int-spec`  |
| 6   | baixa | **O plano não diz onde a API tratará as violações de constraint.** Um filtro global com todos os nomes faria o `db` conhecer as regras e mensagens de cada feature. Enviar o nome ao app faria um detalhe do banco virar parte da API.                                                                                                                                                                                                                                                                             | "Ferramentas e convenções" ("handlers de erro da API"); `schema.int-spec.ts:34-36` (`cause.constraint_name`)                                              | **Nenhuma mudança neste PR.** Cada feature trata só as violações que espera, como e-mail duplicado ou segunda carga ativa, e responde com um erro próprio, sem o nome da constraint. As outras são falhas internas. **Sinal:** a primeira feature que tratar uma violação, provavelmente o cadastro (`users_email_unique`). Nesse PR, criar só uma função em `db/` que identifique a constraint no erro do Drizzle; a resposta HTTP fica na feature. Renomear uma constraint já tratada exige mudar o código no mesmo PR.                                                                                                                                                                                                                                                                                                                                                                            | aceito → só a regra em "Convenções". A função que identifica a constraint fica para a primeira feature que tratar uma violação, provavelmente o cadastro                                        |

**Conflitos entre as recomendações anteriores, para resolver na consolidação:**

- **Triggers:** os achados #3, #4 e #7 da `workaround` ampliam um único trigger, e o #2 da `smells`
  cria um por regra. Recomendo o formato da `smells`. Os achados #3 e #4 definem as regras extras; do
  #7, ficam o `ERRCODE` e um nome por regra, agora via `TG_NAME`. O nome `loads_outcome_immutable` sai
  também da lista de arquivos e dos testes.
- **Nomes:** se o achado #1 da `smells` for aceito, seus nomes substituem `loads_paid_has_paid_at`,
  `loads_tracking_has_started_at` e `loads_active_has_driver`, ainda citados no plano de testes ou nos
  achados #2 da `workaround` e #4 da `smells`. A cobertura pedida por este último continua valendo,
  com os nomes novos. Se o #1 da `scalability` for aceito, `tracking_points_load_recorded_unique`
  passa a `tracking_points_load_recorded_pk`. Os dois checks do #1 da `workaround` ainda precisam de
  nomes.
- **Testes:** o laço do achado #7 da `smells` usa o savepoint do #8 da `workaround`, que substitui a
  regra "um bloco por violação" do plano. Se o #8 for recusado, usar `it.each`, com um `inRollback`
  por caractere.
- **Edição do SQL:** o achado #2 da `scalability` prevê editar a migration antes do commit, mas o
  `STACK.md` proíbe editá-la à mão. A frase sugerida no #9 da `smells` resolve o conflito.
- **Sem conflito:** o limite de 500 pontos por lote (achado #4 da `scalability`) fica no `shared`,
  porque vale para o app e a API. Isso não exige levar para lá os valores do banco.

**Direção das dependências:** `mobile → shared ← api`. Na API, as features dependem de `db`, nunca o
contrário. O `schema.ts` não importa do `shared`, mas os services e os testes podem importar. O plano
já segue essas direções. **Neste PR:** só a frase do achado 3, o comentário e a checagem do build do 4
e os tipos do 5, sem mover arquivos nem criar camadas. **Depois:** os achados 1, 2 e 6, além da divisão
do schema (3) e dos helpers (5), conforme os sinais. Nenhum achado exige decisão do usuário nem
questiona a troca para `text` + check.

### Lente: security-privacy — 2026-12-01

Revisão já com `text` + check. Nada foi executado num Postgres. Fora do repositório e sem banco real, testei:

- **Travas:** copiei num SQLite em memória os checks principais e os triggers sugeridos nas lentes
  anteriores, sem o de `DELETE`. Simulei troca de motorista, anonimização e exclusão. Falta repetir no
  Postgres.
- **URL de teste:** comparei `URL.parse` com as opções que o `postgres.js` instalado monta, sem conectar.
- **Logs:** passei ao filtro padrão do Nest um erro do Drizzle com dados fictícios.

O que cito da LGPD vem só das regras do projeto. Onde está **validação jurídica**, a resposta não é técnica.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Evidência                                                                                                                                                                      | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decisão                                                                                                                                                                                                                                                    |
| --- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **O motorista pode ser trocado durante o rastreio, e os pontos passam a ser de outra pessoa.** Os pontos não guardam `driver_id` porque o plano supõe que não há troca depois do início. Nenhuma trava garante isso: as propostas só fixam `driver_id` em `closed` e `payment_expired`. No teste, trocar A por B foi aceito em `tracking` e no mesmo `UPDATE` que fecha como `completed`. Um bug ou uma correção manual daria a B os R$ 7 e as localizações de A. A exportação ou exclusão dos dados também usaria a pessoa errada.                                                                                                                                                                                                             | "Tabela `tracking_points`", último parágrafo; achados #3 da `workaround` e #1 e #2 da `smells`; regras 5.6, 6.3, 8 e 13; teste das travas                                      | **Neste PR:** incluir `driver_id` no `WHEN` de `loads_tracking_start_immutable`: `OLD.tracking_started_at IS NOT NULL AND (NEW.tracking_started_at IS DISTINCT FROM OLD.tracking_started_at OR NEW.driver_id IS DISTINCT FROM OLD.driver_id)`. Esse trigger, ainda opcional no #2 da `smells`, passa a ser necessário. Com ele, o teste recusou as duas trocas e continuou aceitando a troca antes do rastreio, o início e o fechamento. Não é preciso pôr `driver_id` em cada ponto. Testar no Postgres as duas recusas: em `tracking` e ao fechar.                                                                                                                                                                                                                                                         | aceito → `driver_id` em `loads_tracking_start_immutable` ("Travas de `UPDATE`"), com casos em "Travas" para `tracking` e para o fechamento; `loads_tracked_has_driver` também fica                                                                         |
| 2   | média | **Bloquear `DELETE` por trigger pode impedir uma exclusão futura, e o plano restringe a regra 3.** Ele diz que contas são anonimizadas, "e não apagadas", mas a regra aceita as duas opções e só manda manter "registros financeiros obrigatórios". Uma carga nunca paga guarda endereços, sem dinheiro na tabela `loads`. Um bloqueio geral impediria apagá-la e, pela FK, apagar a conta. Mesmo só em cargas pagas ou fechadas, o bloqueio continuaria depois do prazo de guarda. No teste, sem esse trigger, as FKs recusaram apagar uma conta com cargas e uma carga com código, e foi possível apagar uma conta sem cargas e uma carga em `payment_expired`.                                                                               | "Ferramentas e convenções" (FKs); achados #3 da `workaround` e #2 da `smells`; regras 3 e 13; teste das travas                                                                 | **Neste PR:** não criar trigger de `DELETE`. Manter as FKs sem cascata e trocar a frase por: "Contas sem registros a manter podem ser apagadas; as demais são anonimizadas." O plano de dinheiro protege seus lançamentos, e o achado 7 limita o `DELETE` da API. Antes de apagar uma carga `payment_expired`, conferir se há pagamento atrasado (4.2). Quais registros manter e por quanto tempo precisa de **validação jurídica**.                                                                                                                                                                                                                                                                                                                                                                         | aceito → FKs em "Convenções" e nenhum trigger de `DELETE`, em "Travas de `UPDATE`". A proteção dos lançamentos fica para o plano de dinheiro; a limpeza de registros, para o de exclusão de conta ("Em aberto" 6); e as permissões, para o primeiro deploy |
| 3   | média | **A proteção da URL permite recriar o `rastreio_test` em outro servidor e, em um caso, usar outro banco.** (a) Com um host remoto e permissão suficiente, `drop database ... with (force)` apaga o `rastreio_test` de lá e derruba suas conexões. A autorização de apagá-lo foi dada para o banco local descrito no plano. (b) A trava recusa `sslmode`, e o `postgres.js` usa `ssl: false` por padrão. Sem `PGSSLMODE`, a conexão remota fica sem TLS. (c) Com host vazio, o `postgres.js` usa `PGHOST`. Com vírgula, aceita vários hosts. (d) Uma URL sem `//`, mas com fragmento, pode passar na trava e ser lida pelo `postgres.js` com outro host e banco. O `drop` usa nome fixo, mas as migrations e os testes usariam esse outro banco. | "Proteção" ("não o servidor") e "URL" ("outro host"); `postgres/src/index.js:490,513-516,638-677`; teste da URL; "Decisões do usuário" (2026-11-30)                            | **Neste PR:** aceitar só `localhost`, `127.0.0.1` e `[::1]` no `hostname`, além do caminho exato e sem query. Isso fecha (a) a (d) e mantém porta e credencial livres. Trocar "outro host, porta ou credencial" por "outra porta ou credencial". Testar sem conexão: host remoto, vazio, múltiplo e o caso (d) → erro; os três locais → aceitos. O Postgres de serviço do rascunho da CI usa `localhost` e continua servindo. **Limite:** um túnel em `localhost` ainda pode levar a outro servidor; documentar isso basta. Não criar opção para ignorar a trava.                                                                                                                                                                                                                                            | aceito → "Banco de teste" e "Testes unitários", com reforço: o host sozinho não fecha o caso (d), pois `http:localhost/rastreio_test#://...` ainda passava. A proteção também exige `postgres:`, recusa fragmento e retorna `url.href`                     |
| 4   | média | **Anonimizar só `users` não desfaz a ligação com a pessoa.** As travas permitem trocar e-mail, senha e endereços, mesmo em carga fechada. O mesmo `id` continua em `loads` e em `load_codes.used_by`, ligado a endereços, coordenadas, horários e pontos. Esse conjunto pode identificar o motorista, o embarcador ou terceiros no endereço. Trocar só o texto também deixa as coordenadas. Apagar `driver_id` de uma carga rastreada seria recusado, mas os vínculos necessários podem ficar, desde que os outros dados sejam tratados. As regras só definem prazo para os pontos brutos.                                                                                                                                                      | "Tabela `users`", "Tabela `loads`" e "Tabela `load_codes`"; regras 3, 6.3 e 13; teste das travas; achado #2 da `smells`                                                        | **Neste PR:** nenhuma coluna; manter endereços e coordenadas fora dos triggers. **No plano de exclusão de conta:** para quem não puder ser apagado, usar um e-mail único em minúsculas, sem ligação com o original, uma senha que não permita login e limpar `email_verified_at`. Tratar endereços, coordenadas, pontos, resumo da rota e códigos, além das tabelas que surgirem, e resolver cargas ativas antes. Se for preciso aceitar endereços nulos, `DROP NOT NULL` é barato. Testar com cargas abertas, fechadas e trocadas. **Decisão do usuário (pode esperar), com validação jurídica:** o que manter e por quanto tempo, se os pontos são apagados na exclusão ou em até 90 dias e quais dados mínimos mantêm banimentos e "um CPF por conta" (3 e 11) depois dela.                               | aceito → endereços, coordenadas e `users` fora dos triggers, com um teste para endereços e coordenadas. O resto fica para o plano de exclusão de conta ("Em aberto" 6)                                                                                     |
| 5   | média | **Erros inesperados do banco podem pôr dados pessoais nos logs.** O erro do Drizzle inclui os parâmetros, e o filtro padrão do Nest grava o erro inteiro. No teste, o e-mail, o hash e o `detail` fictícios foram para o log; a resposta HTTP trouxe só "Internal server error". Na API, podem aparecer códigos, endereços e localização, fora do prazo de 90 dias e do mascaramento. Pela documentação, o log do Postgres também pode mostrar a linha recusada em `DETAIL` (não testado). Este é um efeito novo do achado #6 da `componentization`: tratar só as violações esperadas deixa as outras para esse filtro.                                                                                                                         | `drizzle-orm/errors.js:10-20`; `drizzle-orm/pg-core/session.js:36-42`; `@nestjs/core/exceptions/base-exception-filter.js`, `handleUnknownError`; teste do log; regras 6.3 e 12 | **Nenhuma mudança neste PR.** **Na primeira feature que gravar dados pessoais, provavelmente o cadastro:** um filtro global para `DrizzleQueryError` que registre só o código do erro e os nomes da constraint e da tabela, sem mensagem, stack, parâmetros, `detail` ou objeto original. A stack repete a mensagem. Testar com valores fictícios que não podem aparecer no log. Os jobs precisam do mesmo cuidado, pois não passam por esse filtro. Não ativar o `logger` do Drizzle com dados reais. **Antes do primeiro deploy:** usar `log_error_verbosity = terse`, que omite `DETAIL`, não registrar parâmetros e definir por quanto tempo guardar os logs.                                                                                                                                            | aceito → nada neste PR. O filtro de erros fica para a primeira feature com dados pessoais, provavelmente o cadastro; o mesmo cuidado nos jobs, para seus planos; e a configuração e o prazo dos logs, para o primeiro deploy                               |
| 6   | média | **O log de auditoria que não pode ser apagado pode guardar para sempre o que outra regra manda apagar.** A regra 12 pede os valores "antes e depois". Se incluírem e-mail, endereço ou ponto de GPS, esses dados continuam após a exclusão da conta ou os 90 dias. O histórico de endereços "de → para" pode ter o mesmo problema, embora a regra não exija que ele seja permanente.                                                                                                                                                                                                                                                                                                                                                            | "Fora de escopo" (SUPERADMIN e histórico); regras 3, 5.4, 6.3, 12 e 13                                                                                                         | **Nenhuma mudança neste PR**, pois essas tabelas ainda não existem. **No plano do SUPERADMIN:** registrar quem, quando, de onde, o motivo, o alvo e os campos alterados. Guardar antes e depois por inteiro só em campos sem dados pessoais, como status e valores. Nos demais, guardar uma versão mascarada que não identifique a pessoa. Ao ler localização, registrar o acesso, sem copiar coordenadas. Incluir o histórico de endereços no plano de exclusão. **Decisão do usuário (pode esperar), com validação jurídica:** se uma versão mascarada atende à regra 12 e por quanto tempo guardar a auditoria.                                                                                                                                                                                           | aceito → nada neste PR. A auditoria fica para o plano do SUPERADMIN ("Em aberto" 7), e o histórico de endereços entra também no plano de exclusão de conta                                                                                                 |
| 7   | média | **As travas não valem para quem pode desligá-las.** No compose, o usuário `rastreio` é superusuário e dono das tabelas. Se a API usar um usuário assim em produção, um vazamento da credencial ou uma falha que execute SQL permitirá remover triggers e checks e alterar a auditoria. Um trigger sozinho não garante que o registro "não pode ser apagado" (12).                                                                                                                                                                                                                                                                                                                                                                               | `docker-compose.yml:5`; `env.ts:7` e `drizzle.config.ts` (mesma `DATABASE_URL`); regras 8 e 12                                                                                 | **Nenhuma mudança neste PR:** em dev, manter um só usuário. **Antes do primeiro deploy:** usar um usuário dono para as migrations e outro para a API, que não seja superusuário nem dono ou membro do papel dono. Ele não pode criar objetos no schema nem usar `TRUNCATE`, e só recebe as permissões que as features usam. Cada processo recebe só a sua `DATABASE_URL`. Dar `DELETE` só onde for preciso, como no job dos pontos; se a exclusão de conta também precisar, usar um fluxo específico. Na auditoria, a API terá só `INSERT` e `SELECT`. Testar com o usuário da API que desligar um trigger e alterar ou apagar a auditoria são recusados. O dono e o administrador do banco ainda poderão fazer isso: limitar esses acessos e decidir no plano do SUPERADMIN se é preciso uma cópia externa. | aceito → só o limite descrito no "Objetivo". Os usuários separados, as permissões e seus testes ficam para o primeiro deploy; a cópia externa da auditoria, para o plano do SUPERADMIN                                                                     |
| 8   | média | **Coletar pontos antes de ter o consentimento e o job de 90 dias quebraria a regra 6.3.** O consentimento está previsto para a feature de rastreio, mas o job está junto do cálculo de cobertura, que pode vir depois. O schema aceita pontos sem nenhum dos dois. Os achados #3 da `scalability` e #6 da `workaround` tratam do job e dos pontos atrasados, não da ordem de lançamento.                                                                                                                                                                                                                                                                                                                                                        | "Fora de escopo" (cobertura e consentimento); regras 6.3 e 13                                                                                                                  | **Neste PR, só documentar em "Fora de escopo":** não coletar pontos de pessoas reais, nem em piloto, sem o consentimento e o job funcionando. O job não precisa esperar o cálculo de cobertura, mas precisa salvar antes o resumo da rota. A feature de rastreio guarda, antes do primeiro ponto, quem aceitou, quando e qual versão do texto. Fazer a API recusar pontos sem consentimento e testar isso. O texto precisa de **validação jurídica**. Não é preciso uma coluna por ponto.                                                                                                                                                                                                                                                                                                                    | aceito → restrição em "Fora de escopo". O consentimento e a recusa pela API ficam para o plano de rastreio; o job, para o da exclusão de pontos. O texto está em "Em aberto" 8                                                                             |
| 9   | baixa | **O Postgres de dev aceita conexões de fora do computador.** `"5432:5432"` publica a porta em todas as interfaces, e a senha do superusuário está no repositório. Se o firewall permitir, outra máquina na mesma rede pode acessar o banco, que agora pode ter contas e trajetos de teste. O app acessa a API, não o banco.                                                                                                                                                                                                                                                                                                                                                                                                                     | `docker-compose.yml:5-9`; "Arquivos" (compose não muda)                                                                                                                        | **Neste PR:** trocar por `"127.0.0.1:5432:5432"` e incluir o compose em "Arquivos". Não muda a URL nem o volume. O próximo `pnpm db:up` recria o contêiner e mantém os dados; avisar antes, pois as conexões caem. Verificar a porta com `docker compose port db 5432`. Não é preciso trocar a senha de dev.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | aceito → "Porta do Postgres", "Arquivos" e verificação manual 5. A sessão principal avisa o usuário antes do `db:up`, que recria o contêiner                                                                                                               |
| 10  | baixa | **Uma URL inválida pode mostrar a senha, mesmo que a mensagem não mostre.** O erro de `new URL()` guarda a URL completa em `input`. No teste, esse campo tinha a senha. Se o erro for repassado ou usado como `cause`, o Vitest ou outro log pode mostrá-lo. O plano só diz que "o erro não mostra a URL".                                                                                                                                                                                                                                                                                                                                                                                                                                      | "Proteção"; teste da URL (Node 26)                                                                                                                                             | **Neste PR:** usar `URL.parse(raw)`, que retorna `null`, e lançar um erro novo, sem `input` nem `cause`. Testar com uma senha fictícia em uma URL inválida e em outra com banco errado. Ela não pode aparecer em nenhuma propriedade do erro.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → "Banco de teste": `URL.parse` e um erro novo, com mensagem fixa e sem `cause`; "Testes unitários" confere também mensagem, stack e propriedades ocultas                                                                                           |
| 11  | baixa | **O código em texto puro é aceitável, mas, enquanto estiver ativo, deve ser tratado como credencial.** Quem o obtém num log, backup ou consulta pode vincular a carga e ver os endereços. Um hash impediria mostrá-lo de novo ao embarcador. Criptografar a coluna exigiria gerenciar chaves e não protegeria contra uma API invadida que tivesse a chave. Com 31^12 combinações, adivinhar é inviável se o código for aleatório, mas o plano não diz como gerá-lo. `used_by` é histórico: se for usado para autorizar, mantém o acesso do motorista trocado.                                                                                                                                                                                   | "Tabela `load_codes`"; `load-code.ts:5-19` (só normaliza e valida); regras 5.2, 5.6, 11 e 12                                                                                   | **Neste PR:** manter o texto puro, sem apagar os códigos antigos: depois de usados ou revogados, eles não dão acesso. **Nas features:** gerar na API com `crypto.randomInt` para cada caractere, nunca `Math.random`; mostrar o código só ao embarcador da carga e enquanto for válido; não gravá-lo em URL, log ou analytics; e mascará-lo no painel (12). O motorista só pode ver a carga se for o `loads.driver_id` atual e o status permitir, nunca por `used_by`. O usuário vem da sessão, não do corpo da requisição. Testar o acesso negado a outro embarcador e ao motorista anterior. O limite de tentativas (5.2 e 11) continua na feature de vínculo.                                                                                                                                             | aceito → texto puro em "`load_codes`", sem apagar códigos antigos. A geração, o acesso e o limite de tentativas ficam para o plano de vínculo, e mascarar o código no painel, para o do SUPERADMIN                                                         |

**As travas impedem alguma obrigação de privacidade?** Nas regras e nos casos testados, não encontrei
impedimento nos checks e triggers de `UPDATE`, desde que endereços, coordenadas e colunas de `users`
continuem editáveis. Os triggers de `loads` não afetam a exclusão de pontos. Os riscos são o trigger de
`DELETE` (achado 2) e, no futuro, a auditoria (6). Manter `driver_id`, `shipper_id` e `used_by` não
impede tratar os outros dados. Se os vínculos restantes bastam como anonimização, isso depende da
validação jurídica do achado 4.

**Conflitos e efeitos sobre as recomendações anteriores:**

- **`DELETE`:** os achados #3 da `workaround` e #2 da `smells` deixam o trigger como opção. O achado 2
  recomenda não criá-lo, e o 7 trata das permissões.
- **Trigger do início:** o achado 1 amplia a condição sugerida no #2 da `smells` e a regra do #3 da
  `workaround`, sem criar outro trigger. Para cada teste violar só uma regra, testar a troca de
  motorista com a carga em `tracking`, inclusive ao fechar. Para `loads_final_state_immutable`, usar
  outra coluna ou uma carga fechada sem rastreio. `loads_tracked_has_driver` (#1 da `smells`) continua
  necessário: ele exige um motorista, e o trigger impede trocá-lo.
- **Pontos atrasados:** o #6 da `workaround` aceita pontos depois do fim, e o #3 da `scalability`
  impede recriar os apagados. As duas regras podem valer juntas. A janela usa `recorded_at`, informado
  pelo celular, então a API também deve limitar o envio por uma data do servidor. Depois do desfecho,
  um ponto atrasado não pode mudar o resultado (8).
- **Estados e endereços:** o #1 da `smells` e o `WHEN` por coluna do #2 continuam recomendados. Eles
  evitam manter o acesso do motorista anterior e permitem anonimizar endereços.
- **Banco de teste:** o host local (achado 3) não conflita com o `passThroughEnv` nem com o #4 da
  `componentization`.

**Pode continuar como está:** a API confere os papéis e quem acessa cada carga. Um check
`driver_id <> shipper_id` pouco ajudaria, pois a mesma pessoa pode ter duas contas, e a regra 11 já
prevê observar pares repetidos. `is_mocked` serve como sinal, não como prova: o `expo-location`
instalado informa esse dado no Android e no iOS, mas a API o recebe do celular. `accuracy_meters` e
`received_at` ajudam a diagnosticar problemas e não exigem coleta além da já prevista. Não vejo risco
que justifique agora RLS, criptografia por coluna ou hash do código. A criptografia em trânsito, em
repouso e nos backups (12) fica para o primeiro deploy. Os backups também precisam de um prazo
compatível com a exclusão e com os 90 dias (**validação jurídica**).

**Neste PR:** a trava do achado 1, o texto do 2, os dois ajustes na URL de teste (3 e 10), a frase do 8
e a porta do 9. Nos achados 4 e 11, só manter o schema como está. **Depois:** 5, no cadastro; 4, na
exclusão de conta; 6, no SUPERADMIN; 7, antes do primeiro deploy; 8, antes de coletar pontos reais; e
11, nas features de código e vínculo. As decisões do usuário nos achados 4 e 6 podem esperar e não
mudam este PR. Nenhum achado exige rever as decisões já tomadas.

### Lente: testability — 2026-12-01

Revisão já com `text` + check, supondo aceitas as correções das outras lentes. Se uma for recusada, os
casos dela saem. Nada foi executado num Postgres. Fora do repositório, testei:

- **Estados:** avaliei em SQLite 784 combinações, inclusive com status e desfecho inválidos, contra os 9
  checks de estado da carga (6 da `smells`, 1 do plano e 2 de valores válidos). Depois, alterei os checks
  de 43 formas: removi cada um, troquei cada texto por um valor errado e deixei cada igualdade valendo
  só num sentido. Um teste **pega** uma alteração quando passa a falhar por causa dela.
- **Travas:** avaliei em SQLite os `WHEN` de `UPDATE` sugeridos e os checks, sem criar triggers. Para o
  nome do erro, usei a ordem alfabética, com os triggers antes dos checks. Falta confirmar no Postgres.
- **Proteção, erros e migrations:** rodei um esboço da proteção e os helpers no Vitest instalado (nas
  conexões, só a porta 1, que recusou) e o `drizzle-kit` instalado com um schema de exemplo, sem banco.

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Evidência                                                                                                                       | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decisão                                                                                                                                                                                                                                                           |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | média | **Os testes deixam passar checks errados, e alguns casos violam mais de uma regra.** Das 43 alterações, o plano deixa passar 19. Com os casos da `smells` (os 6 estados de `validLoad` e os inválidos dos #1 e #4), ainda passam 5: remover o check de valores válidos de status ou de desfecho, errar `cancelled` ou `code_expired` nessa lista e deixar `closed_at` ser aceito numa carga aberta. Além disso, `paid` com início de rastreio sempre viola outra regra: sem motorista, o erro vem de `loads_tracked_has_driver`; com motorista, de `loads_driver_matches_status`. `paid` + `completed` também viola duas.            | "Plano de testes"; achados #1, #4 e #6 da `smells`; teste dos estados                                                           | **Neste PR:** trocar os casos avulsos desses 9 checks por duas listas com `it.each` (ver abaixo): 12 estados válidos e 15 violações. Juntas, pegaram as 43 alterações, e cada violação quebra uma só regra. Os estados saem de `validLoad` + alterações. Para usar os ids nas listas, criar usuários com UUIDs fixos dentro do `inRollback`. Escrever os valores à mão, sem importar as listas do schema. Para inserir um valor inválido, usar `as never` só naquele campo. Não testar as 784 combinações: as duas listas bastam e mostram a regra.                                                                                                                                                                                                                                                                                                    | aceito → 12 estados válidos e 15 inválidos em "Estados"; usuários fixos e valores escritos à mão em "Helpers"                                                                                                                                                     |
| 2   | média | **Nem toda coluna protegida pelos triggers tem um teste.** O plano só testa `outcome` e `status` em `closed`. As revisões acrescentam a troca de motorista e `payment_expired`, mas um erro em `shipper_id`, centavos, `closed_at` ou contadores passaria. Trocar `IS DISTINCT FROM` por `<>` também permitiria pôr um motorista numa carga cancelada sem motorista: com `NULL`, o `<>` não dispara.                                                                                                                                                                                                                                 | "Plano de testes"; achados #3 e #4 da `workaround`, #2 da `smells` e #1 da `security-privacy`; teste das travas                 | **Neste PR:** usar `it.each` com os 15 `UPDATE`s abaixo. Das 24 alterações nos `WHEN` (remover trigger, coluna ou status; usar `<>`), eles e as transições do achado 3 pegaram 20. As outras 4 trocam por `<>` em `status`, `outcome`, `closed_at` ou `driver_id` (início). Elas não mudaram quais `UPDATE`s eram aceitos nas 3.402 combinações testadas para cada uma, porque os checks recusavam o restante. Não criar casos só para elas. Alterar uma só coluna de cada vez em `loads_terms_immutable`: se faltar uma coluna de centavos, o check da soma recusa com outro nome, e o teste falha. Salvar a linha inicial antes de abrir o savepoint do `expectViolation`.                                                                                                                                                                           | aceito → os 15 casos de "Travas", com a linha inicial inserida antes do savepoint, e `IS DISTINCT FROM` em "Travas de `UPDATE`"                                                                                                                                   |
| 3   | média | **Inserir estados prontos não prova que as travas permitem o fluxo real.** Uma trava que bloqueie a troca ou o fechamento quebraria a feature, mas os testes de violação continuariam passando. A `workaround` #1 pede a sequência do código, e a `security-privacy` testou transições só em SQLite. Falta juntar carga e código no Postgres.                                                                                                                                                                                                                                                                                        | "Plano de testes"; regras 5.3, 5.5, 5.6, 6.1 e 8; achados #1 da `workaround` e #1 da `security-privacy`                         | **Neste PR**, sempre com `UPDATE`: **(a)** um teste com o fluxo completo: criada → paga, com código → A vincula → A sai (`used` → `revoked`, mantendo quem usou e quando; `driver_swaps` = 1; código novo) → B vincula → rastreio → `completed`. Conferir que a carga fica com B e que o primeiro código mantém A em `used_by`. **(b)** Quatro mudanças curtas: `awaiting_payment` → `payment_expired`; `linked` → `cancelled`, mantendo o motorista; `paid` → `code_expired`; e, só no código, `used` → `expired`, mantendo quem usou e quando. Não repetir os outros fechamentos: a lista do achado 1 já os insere, e nenhum `WHEN` cita o desfecho. Não testar como fica a carga quando o 2º motorista desiste (item 4 de "Em aberto"): isso transformaria a sugestão em regra. **Nas features:** testar se a API recusa transições inválidas.      | aceito → em parte: "Fluxo completo" e 3 transições curtas da carga. O `UPDATE` separado de `used` para `expired` foi rejeitado: `load_codes` não tem triggers, e o caso `expired` com uso já cobre o estado final. As transições inválidas ficam para as features |
| 4   | média | **O teste manual que deveria provar que a suíte não usa o banco de dev pode passar mesmo se ela usar.** Se o int-spec continuasse usando `DATABASE_URL`, o rollback desfaria os dados. Com as migrations já aplicadas no dev, as linhas e `__drizzle_migrations` ficariam iguais antes e depois. A checagem só detectaria outros erros, como rodar migrations pendentes no dev. Isso afeta o critério "**sem tocar no banco de dev**".                                                                                                                                                                                               | "Objetivo"; "Plano de testes" ("não toca no banco de dev"); `schema.int-spec.ts:13-16,24-31`                                    | **Neste PR:** no int-spec, usar a própria conexão dos testes para executar `select current_database()` e esperar `rastreio_test`. Isso testa a conexão que roda os outros testes. No spec unitário, usar `vi.stubEnv` para remover `TEST_DATABASE_URL` e definir um `DATABASE_URL` fictício: `resolveTestDatabaseUrl()` deve retornar a URL padrão (funcionou no esboço). Remover o teste manual que conta linhas. O teste num clone sem `.env` também pode sair: o 0002 roda sem `.env`. Para isso provar algo, definir `DATABASE_URL` só no passo `db:migrate`, e não no job inteiro, como no rascunho da CI.                                                                                                                                                                                                                                        | aceito → `current_database()` no int-spec e o teste de URL com `vi.stubEnv`; saíram os testes manuais de contagem e do clone sem `.env`. Definir `DATABASE_URL` só no passo `db:migrate` ficou na nota para o 0002                                                |
| 5   | média | **Se a proteção falhar, o teste manual pode alterar o banco de dev.** Ele usa a URL real do `rastreio`. Sem a proteção, o `setup()` recriaria o `rastreio_test`, mas rodaria as migrations no dev, o que exige autorização própria. Os testes unitários só chamam a função, sem provar que o `setup()` a usa antes de conectar.                                                                                                                                                                                                                                                                                                      | "Plano de testes" (URL do `rastreio` na porta 5432); "Migrations"; "Decisões do usuário" (2026-11-30, item 2)                   | **Neste PR:** no spec unitário, usar `vi.mock("postgres")` com uma função que lança "connected". Com uma URL proibida, `setup()` deve dar o erro da proteção sem chamar `postgres`. Com uma URL permitida, deve dar "connected" e chamá-lo uma vez, o que prova que o mock funciona. Nenhum desses testes conecta ao banco, e os dois passaram no esboço. Manter um só teste manual para o Turbo, com `postgres://x:x@localhost:1/rastreio`, e conferir a **mensagem** da proteção. Na porta 1, sem a proteção, a conexão seria recusada. No esboço, sem o Turbo, o `globalSetup` mostrou a mensagem, saiu com código 1 e não rodou testes. Manter as URLs dos achados #3 e #10 da `security-privacy`; no #10, conferir também `message` e `stack`, que não aparecem em `Object.keys`.                                                                 | aceito → `postgres` simulado e os 2 casos de `setup()` em "Testes unitários"; proteção pelo Turbo, com a porta 1, na verificação manual 1. O teste da senha confere também mensagem e stack                                                                       |
| 6   | média | **O teste de reenvio não detecta um índice único só em `recorded_at`.** Com esse erro, reenviar o mesmo ponto continuaria retornando 0 linhas. Mas, se duas cargas tivessem pontos no mesmo instante, `ON CONFLICT DO NOTHING` descartaria um deles **sem erro**. O teste também não cobre um lote com pontos repetidos e novos, comum quando a internet volta.                                                                                                                                                                                                                                                                      | `schema.int-spec.ts:119-134`; "Tabela `tracking_points`"; regra 6.2                                                             | **Neste PR:** ajustar o teste atual, sem criar outro. Enviar o ponto 1 e depois os pontos 1 e 2, usando `onConflictDoNothing().returning()` nos dois `INSERT`s. Na segunda vez, deve voltar só o ponto 2. Inserir o horário do ponto 1 em outra carga deve retornar uma linha. Serve para o índice atual e para a PK do #1 da `scalability`. **Na feature de rastreio:** testar a API e a fila com lotes divididos, pontos inválidos e reenvio depois que a resposta se perde.                                                                                                                                                                                                                                                                                                                                                                         | aceito → teste de reenvio ajustado em "Plano de testes". Os testes da API e da fila ficam para o plano de rastreio                                                                                                                                                |
| 7   | média | **Alguns limites e índices não têm teste ou têm casos que não os provam.** (a) `addressEdits: 3` e `driverSwaps: 2` também falhariam se o limite fosse 0; falta provar que 2 edições e 1 troca são aceitas. (b) Em `loads_amounts_non_negative`, só o prêmio negativo é testado. (c) `loads_coordinates_valid`, `lng` em `tracking_points` e `accuracy_meters` não são testados. (d) Com os dois códigos em `active`, o teste de código único passaria mesmo se o índice só valesse para códigos ativos. (e) Os dois checks da `workaround` #1 não têm todos os casos. (f) `users.role` e `load_codes.status` não têm caso inválido. | "Plano de testes"; `schema.ts:113-128,155-160`; achado #1 da `workaround`; regras 2, 5.2, 5.4 e 5.6                             | **Neste PR**, usando `it.each` quando só o valor mudar: (a) aceitar 2 edições e 1 troca e recusar 3 e 2; (b) preço, prêmio e parte da plataforma, um caso para cada: `0/0/0`, `1500/-100/1600` e `1500/1600/-100`; (c) uma violação por coluna, usando entre elas os quatro limites (`-91`, `91`, `-181` e `181`), e precisão `-1`; (d) um código `revoked` e o mesmo código em outra carga; (e) aceitar `active` sem uso, `used` com uso e `revoked` e `expired` com e sem uso; recusar `active` com uso e `used` sem uso (status) e, em `revoked`, só `used_at` e só `used_by` (par). Nomes sugeridos: `load_codes_use_matches_status` e `load_codes_use_complete`; (f) um valor inválido em cada coluna, sem campos de uso no código, e um usuário de cada papel. Não testar todos os limites de cada coluna nem números negativos nos contadores.  | aceito → casos (a) a (f) em "Plano de testes", com os nomes sugeridos para os checks de `load_codes`. Os usuários fixos cobrem os dois papéis válidos                                                                                                             |
| 8   | média | **Se um teste falhar, `inRollback` esconde qual constraint causou o erro.** Ele compara qualquer erro com `Rollback`. Na simulação, a saída só disse que o erro não era um `Rollback`, sem mostrar o nome da constraint. Para entender a falha, seria preciso mexer no helper.                                                                                                                                                                                                                                                                                                                                                       | `schema.int-spec.ts:23-36`; teste dos helpers no Vitest                                                                         | **Neste PR:** trocar o `expect` por `await db.transaction(...).catch((error: unknown) => { if (!(error instanceof Rollback)) throw error; })`. Na simulação, o Vitest mostrou os dois nomes: o esperado e o recebido. Manter o savepoint do #8 da `workaround`: pelo código do `postgres.js`, um erro no savepoint não faz a transação externa falhar. Depois de um `expectViolation`, fazer uma consulta na mesma transação para confirmar isso no Postgres. O laço do #7 da `smells` já faz isso, então não é preciso criar outro teste.                                                                                                                                                                                                                                                                                                             | aceito → `inRollback` com `.catch` em "Helpers". O savepoint é confirmado pelos testes com mais de uma operação                                                                                                                                                   |
| 9   | média | **Nenhuma constraint garante que "o primeiro motorista a colar vence".** Checks, índices e travas aceitam trocar A por B numa carga em `linked` (conferido no teste das travas). O índice impede um motorista de ter duas cargas ativas, não que dois disputem a mesma carga. `inRollback`, com uma transação e `max: 1`, não testa essa disputa.                                                                                                                                                                                                                                                                                    | Teste das travas; `schema.ts:126-128`; `schema.int-spec.ts:16`; regra 5.3; achado #6 da `scalability` (colagem × cancelamento)  | **Nenhum teste de concorrência neste PR:** falta o código da API que resolve a disputa. Os testes sequenciais já cobrem os índices únicos, e testar outra vez como o Postgres trata conflitos simultâneos não provaria a regra da API. **Na feature de vínculo:** usar duas conexões, commit e o service real. A fica com a transação aberta até B esperar pelo lock; só depois A confirma. `Promise.all`, sozinho, não garante que as operações ocorram ao mesmo tempo. Esperar uma só vitória e o mesmo motorista em `driver_id` e `used_by`. Incluir colagem × cancelamento e, para a API, o mesmo motorista colando dois códigos. Definir um tempo limite e apagar os dados no fim (#5 da `componentization`). Testar fechamentos e edições simultâneos nas features deles.                                                                        | aceito → nenhum teste de concorrência neste PR; o limite está no "Objetivo". As disputas ficam para o plano de vínculo, e as de fechamento e edição, para os planos dessas features                                                                               |
| 10  | média | **A checagem de migrations da CI pode passar com uma mudança pendente, e outros testes não cobrem tudo.** Sem terminal interativo, ao renomear uma coluna, o `generate` deu erro de TTY, mas saiu com **código 0** e não criou arquivo; o `git diff` do rascunho também passaria. O `generate` detectou mudanças em check, filtro do índice e lista `text({ enum })`, mas não um SQL editado sem mudar o schema, porque compara com o snapshot. O `drizzle-kit check` só **avisa**, com código 0, quando os horários do journal estão fora de ordem. Recriar o banco esconde isso, mas um banco já migrado pode pular a migration.   | `.github/workflows/ci.yml` ("Migrations are in sync"); `drizzle-orm/pg-core/dialect.js:57-60`; testes com o drizzle-kit 0.31.11 | **Neste PR:** a suíte já aplica as migrations do zero e testa as constraints e travas. Rodar `pnpm db:generate` à mão: deve mostrar "No schema changes" e não criar arquivos; o código 0 não basta. Com `git status`, conferir que só existem as 2 migrations (usar `--untracked-files=all`, pois a pasta ainda não foi commitada). `$1` ou `in ` vazio devem falhar ao aplicar a migration (não testado); não criar teste para procurar esses textos. Não há upgrade para testar, pois só existe a versão inicial. **No 0002:** exigir "No schema changes" e falhar se o `check` avisar sobre a ordem do journal. **Na primeira migration que altere dados ou restrinja uma tabela existente:** aplicar a versão anterior, inserir dados e só então aplicar a nova. Se o SQL for editado à mão, testar o resultado no Postgres (#2 da `scalability`). | aceito → revisão do SQL em "Migrations e banco de dev" e verificação manual 3. As checagens da CI estão na nota para o 0002. O teste com dados existentes fica para a primeira migration que altere dados ou restrinja uma tabela                                 |

**Lista para os estados (achado 1).** Em cada grupo, usar um só `it.each`. Campos não citados ficam como
em `validLoad`.

- **Válidos (12):** os 6 de `validLoad`; `closed` com `low_coverage` ou `unproven_delivery`; e `closed`
  com `cancelled` ou `code_expired`, sem início de rastreio, com e sem motorista.
- **Inválidos (15):**

| Constraint esperada                   | Casos                                                      |
| ------------------------------------- | ---------------------------------------------------------- |
| `loads_paid_at_matches_status`        | `paid` sem `paidAt`; `awaiting_payment` com `paidAt`       |
| `loads_closed_iff_closed_at`          | `closed` sem `closedAt`; `paid` com `closedAt`             |
| `loads_outcome_iff_closed`            | `closed` sem desfecho; `paid` com `cancelled`              |
| `loads_driver_matches_status`         | `linked` sem motorista; `paid` com motorista               |
| `loads_tracking_start_matches_status` | `linked` com início; `tracking` sem início                 |
| `loads_outcome_matches_tracking`      | `completed` sem início; `cancelled` com início e motorista |
| `loads_tracked_has_driver`            | `completed` sem motorista, mas com início                  |
| `loads_status_valid`                  | status inválido, com os outros campos de `paid`            |
| `loads_outcome_valid`                 | desfecho inválido, com os outros campos de `completed`     |

**Lista para as travas (achado 2): 15 `UPDATE`s.**

| Trigger esperado                     | Estado inicial → mudança                                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `loads_terms_immutable` (4)          | `paid` → só `shipper_id`, só o preço, só o prêmio ou só a parte da plataforma                                                                    |
| `loads_counters_never_decrease` (2)  | `paid`, com o contador em 1 → edições ou trocas em 0                                                                                             |
| `loads_tracking_start_immutable` (4) | `tracking` → outra hora de início; outro motorista; `completed` com outro motorista; `cancelled` sem início (os dois últimos com `closed_at`)    |
| `loads_final_state_immutable` (5)    | `completed` → `tracking`, outro desfecho ou outro `closed_at`; `cancelled` sem motorista → com motorista; `payment_expired` → `awaiting_payment` |

**O que pode sair, sem perder cobertura:**

- **Estados e travas:** remover os testes avulsos cobertos pelas listas e pelo fluxo do achado 3. Testar
  os outros três desfechos no caso inválido (#4 da `smells`) é desnecessário com a lista única do #5. Se
  o #5 for recusado e as duas listas do plano ficarem, manter os 5 casos.
- **Uma carga ativa:** um teste com o mesmo motorista em `linked` e depois `tracking` detecta erro em
  qualquer um dos dois valores do filtro. Ele substitui o teste atual com duas `linked` e o extra com
  duas `tracking` (#4 da `smells`). Manter o caso aceito de `closed` + `linked`, que detecta um índice
  que valha para todos os status.
- **Código:** o laço do #7 da `smells` substitui os testes com `O` e com um código do `CODE_ALPHABET`.
  Fora dele, bastam códigos válidos de 11 e 13 caracteres e um em minúsculas.
- **Testes manuais:** ficam **(1)** `pnpm check` e a proteção pelo Turbo (porta 1), antes do
  `pnpm db:up`. Se o Postgres já estiver ligado, não desligá-lo só para isso: a checagem sem banco fica
  para o 0002, antes de iniciar o serviço; **(2)** `pnpm test:db` duas vezes, no volume atual, o que
  também testa recriar um banco já existente; **(3)** `pnpm db:migrate` no dev, seguindo a regra de
  parar e perguntar; **(4)** `pnpm db:generate` sem mudanças; e **(5)** a checagem do `dist/` (#4 da
  `componentization`).
- **O que não vale testar agora:** nulos, FKs, defaults sem regra de negócio e combinações de triggers.
  Também não vale adicionar uma ferramenta para alterar checks ou uma meta de cobertura: a simulação já
  ajudou a escolher os casos.

**Conflitos para resolver na consolidação:**

- **Códigos:** se os dois checks da `workaround` #1 forem aceitos, trocar `load_codes_used_has_driver`
  pelos nomes do achado 7 e separar "sem uso" (status) de "só um campo" (par).
- **Início do rastreio:** nos testes do #1 da `smells`, trocar `paid` com início por `linked` com início.
  O estado `paid` continua sendo recusado, mas não permite testar só essa regra. O caso (d),
  `payment_expired` com `paidAt`, é coberto pelo estado válido e por `awaiting_payment` com `paidAt`.
- **Revisão do SQL:** o #3 da `smells` pede procurar `$1` e listas vazias. Vale olhar na revisão, mas o
  teste é aplicar a migration.
- **Teste de upgrade:** o #2 da `workaround` o sugeria só se os enums ficassem. Com `text` + check, esse
  motivo acabou; vale a condição do achado 10.
- **Já resolvidos:** manter o savepoint no lugar de "um bloco por violação", não criar nem testar trigger
  de `DELETE` e usar os nomes novos, como já recomendam as outras lentes.

**O que exige Postgres ou celular real:** o Postgres precisa confirmar os nomes dos erros e a ordem dos
checks e triggers, os savepoints, os índices parciais, a criação do banco e as migrations. As disputas e
as permissões de produção ficam para as etapas previstas. Só um celular real prova GPS em segundo plano,
modo offline, app fechado, economia de bateria, localização simulada e precisão inválida. Nada disso
impede este PR; fica para a feature de rastreio.

**Tamanho:** as listas trocam muitos testes avulsos por dados curtos. Ainda assim, o PR continua acima do
limite, e não medi a diferença final. **Neste PR:** os achados 1 a 8 e a checagem manual do 10.
**Depois:** concorrência (9), checagens na CI (4 e 10), upgrade com dados (10) e testes da API e do
celular (3 e 6). Nenhum achado exige nova decisão do usuário nem rever as decisões já tomadas.

## Decisões do usuário

- 2026-11-30 (Portão A): o usuário respondeu "rascunho ok / crie o rastreio_test". Ele tinha sido
  orientado a responder só onde discordasse das propostas. Com isso:
  1. **Papéis:** proposta aceita. A API garante embarcador/motorista, sem FK composta.
  2. **Desfecho imutável:** proposta do trigger aceita.
  3. **Código após troca de motorista:** proposta aceita. O código novo ganha 30 dias novos.
  4. **Estado "canhoto enviado, aguardando desfecho":** proposta aceita. Fica para o plano do canhoto.
  5. **Banco dos testes de integração:** em vez da proposta (mesmo banco com rollback), escolheu um
     banco separado, `rastreio_test`. O objetivo é que os testes nunca toquem nos dados de dev. O plano
     foi alterado em "Solução", "Arquivos" e "Plano de testes"; esses detalhes técnicos são do
     planejador.
  6. **E-mail:** proposta aceita. Check de minúsculas + índice único simples.
- 2026-11-30 (depois do Portão A, antes das revisões): o usuário respondeu "1: mantem um só / 2: pode
  apagar a cada revisão, economiza / ok nas duas" às duas perguntas do planejador:
  1. **Tamanho do PR:** manter um PR só.
  2. **`rastreio_test`:** pode ser apagado e recriado a cada `pnpm test:db`. Vale só para o
     `rastreio_test`; apagar algo no banco de dev (`rastreio`) ainda exige autorização própria.
- 2026-12-01 (achado #2 da lente `workaround`): o usuário respondeu "trocar". As colunas que usariam
  enum do Postgres passam a `text({ enum })` + check nomeado. O corpo do plano ainda descreve enums e
  será atualizado na consolidação (etapa 3); até lá, vale esta decisão.
- 2026-12-04 (Portão B): o usuário respondeu "aprovado, ok nas tres" às três perguntas:
  1. **Plano:** aprovado como consolidado, com as decisões propostas para os 50 achados.
  2. **Tamanho do PR:** manter um PR só, com a estimativa de ~880 linhas.
  3. **Porta:** limitar o Postgres a `127.0.0.1`. O usuário sabia que o próximo `db:up` recria o
     contêiner e derruba as conexões; a sessão principal avisa antes de rodá-lo.
     Aprovar o plano **não** autoriza resetar o banco de dev `rastreio`.
- 2026-12-04 (depois da implementação, antes do `test:db`): o usuário respondeu "ignora .claude e
  restaura; mantém um PR; docker aberto":
  1. **Markdown do fluxo:** o `biome.json` passa a ignorar `.claude`, e os 5 arquivos de `.claude/`
     formatados pelo `pnpm format` foram restaurados. As tabelas alinhadas em `docs/plans/` ficam.
  2. **Tamanho do PR:** manter um PR só, agora com ~1.170 linhas escritas à mão (o `schema.int-spec.ts`
     ficou com 661 linhas, contra 392 estimadas, porque o Biome quebra as listas do `it.each`).
  3. **Docker:** aberto pelo usuário; a sessão principal pode rodar `pnpm db:up`, sabendo que recria o
     contêiner.
- 2026-12-04 (Portão C): o usuário respondeu "NaN + limites + extras; pode resetar o dev":
  1. **Entram agora:** Corretude (a) e Testes (c), recusar `NaN`/`Infinity` em
     `tracking_points_accuracy_non_negative` com caso de teste, regenerando o `0000` (nada commitado);
     Testes (a), aceitar os limites `±90`/`±180` em cargas e pontos e prêmio 0 / plataforma 0 com soma
     certa; Testes (d), conferir o código 2 `used` por `OTHER_DRIVER` no fluxo completo; Documentação,
     citar no `STACK.md` o `TEST_DATABASE_URL`, a porta só em `127.0.0.1` e o `pnpm db:generate`.
     O resto da tabela fica para depois, como a auditoria indicou.
  2. **Reset do banco de dev `rastreio` autorizado:** a sessão principal (não um agente) confere que as
     4 tabelas continuam vazias, apaga os schemas `public` e `drizzle`, recria `public` e roda
     `pnpm db:migrate` (verificação manual 6). Nunca `docker compose down -v`.
- 2026-12-04 (etapa 6, Testar): o usuário respondeu "não vou conferir nada, pode prosseguir". O teste
  fica dado pelas 6 verificações manuais e pelo `test:db` (92/92); status `testado`. O commit ainda
  depende do Portão D.

## Implementação

Já existe um **rascunho não commitado**, que o implementer deve **ajustar**, não recriar. Só os arquivos
de `apps/api/drizzle/` são apagados e gerados de novo, sem mexer em nenhum banco ou volume.

**Já estão no rascunho:**

- arquivos novos: `apps/api/src/db/schema.ts`, `apps/api/src/db/schema.int-spec.ts`,
  `apps/api/drizzle.config.ts`, `apps/api/vitest.integration.config.ts` e `apps/api/drizzle/`;
- arquivos alterados: `apps/api/src/db/database.service.ts`, `apps/api/package.json`,
  `apps/api/tsconfig.build.json`, `package.json`, `pnpm-lock.yaml`, `turbo.json`, `biome.json` e
  `docs/STACK.md`.

O `.github/workflows/ci.yml` do rascunho **não** entra neste PR.

**Falta:**

1. **`schema.ts`:** trocar os 4 enums por listas + checks. Aplicar todos os checks, índices e a PK de
   "Solução". Remover `loads_active_has_driver`, `load_codes_used_has_driver`, o índice em
   `lower(email)`, `tracking_points.id` e `tracking_points_load_recorded_unique`. Atualizar os
   comentários.
2. **`drizzle.config.ts`:** remover o `loadEnvFile`.
3. **Migrations:** apagar só os arquivos do rascunho em `apps/api/drizzle/`, gerar a inicial e depois
   criar a das travas.
4. **Banco de teste:** criar `test-database.ts` e seu spec. Ajustar o int-spec,
   `vitest.integration.config.ts`, `tsconfig.build.json` e `turbo.json`.
5. **Testes do banco:** trocar `newLoad` e `createUser` pelos novos helpers e escrever os 83 casos.
6. **Porta e documentação:** ajustar o `docker-compose.yml` e o `docs/STACK.md`, conforme "Solução".
7. **Verificações obrigatórias:** rodar `pnpm format`, `pnpm check`, `pnpm test:db` e as verificações
   manuais 1 a 4. Se precisar do `db:up`, pedir antes que a sessão principal avise o usuário. A 5 fica
   para depois do aviso e do `db:up`. **Não rodar `pnpm db:migrate` nem resetar o dev:** a 6 fica
   pendente até o usuário autorizar, sem impedir as outras.

### Execução do `feature-implementer` — 2026-12-04

**Situação: pronta para o `test:db`.** O `Status` continua `aprovado`. A sessão principal o muda para
`implementado` depois que o `pnpm test:db` passar. O Docker estava desligado; o Postgres não foi
iniciado, e nenhum banco ou volume foi tocado.

**Arquivos**

- Ajustados: `apps/api/src/db/schema.ts` (itens 1 e cabeçalho), `apps/api/drizzle.config.ts` (sem
  `loadEnvFile`), `apps/api/src/db/schema.int-spec.ts` (helpers novos e 83 casos),
  `apps/api/vitest.integration.config.ts` (`globalSetup`), `apps/api/tsconfig.build.json`
  (`exclude`), `turbo.json` (`passThroughEnv`), `docker-compose.yml` (`127.0.0.1:5432:5432`) e
  `docs/STACK.md` (comandos, "Banco e migrations", estrutura; seção "CI" removida).
- Criados: `apps/api/src/db/test-database.ts` e `apps/api/src/db/test-database.spec.ts` (22 casos).
- Regenerados: os 3 arquivos antigos de `apps/api/drizzle/` foram apagados; `pnpm db:generate --name
  init` gerou `0000_init.sql`, e `pnpm db:generate --custom --name loads_update_guards` gerou
  `0001_loads_update_guards.sql`, preenchido com `reject_change()` e os 4 triggers (5 comandos).
- Sem mudança nesta execução: `database.service.ts`, os dois `package.json`, `biome.json` e
  `pnpm-lock.yaml` (já estavam no rascunho).

**Revisão do SQL gerado:** PK `PRIMARY KEY("load_id","recorded_at")`, nessa ordem; nenhum `$1`;
nenhuma lista vazia (os 4 checks de lista saíram com os valores); todos os nomes de "Solução" presentes;
sem `tracking_points.id`, sem `lower(email)` no índice e sem `loads_active_has_driver` ou
`load_codes_used_has_driver`.

**Comandos e resultados**

- `pnpm format`: passou. **Problema:** na primeira execução, o Biome 2.6.9 formatou 7 arquivos
  Markdown fora do escopo: os 5 de `.claude/` (inseriu uma linha em branco logo após o `---` inicial
  do frontmatter) e `docs/plans/README.md` e este plano (alinhou as colunas de todas as tabelas). Ver
  "Pendências".
- `pnpm check`: passou (lint, typecheck e testes; API com 24 testes, 22 deles do
  `test-database.spec.ts`).
- Verificação 1, parte sem banco:
  `TEST_DATABASE_URL=postgres://x:x@localhost:1/rastreio pnpm test:db` saiu com código 1, mostrou
  "TEST_DATABASE_URL must be postgres://<user>:<password>@<local host>:<port>/rastreio_test" e não
  executou nenhum teste. A stack para em `resolveTestDatabaseUrl`, chamada na primeira linha de
  `setup()`, antes de qualquer `postgres()`, e não há `ECONNREFUSED`. Isso também prova que o Turbo
  repassa a variável (sem o `passThroughEnv`, valeria a URL padrão).
- Verificação 3: `pnpm db:generate` → "No schema changes, nothing to migrate", sem arquivo novo.
  `git status --untracked-files=all -- apps/api/drizzle` → só `0000_init.sql`,
  `0001_loads_update_guards.sql`, `meta/0000_snapshot.json`, `meta/0001_snapshot.json` e
  `meta/_journal.json`.
- Verificação 4: `pnpm build` passou; `apps/api/dist/db/` tem só `database.module.js`,
  `database.service.js`, `schema.js` e os `.map`.

**Desvios do plano**

- Tamanho: o `schema.int-spec.ts` ficou com 661 linhas depois do Biome (a estimativa era 392), porque
  o formatador quebra as listas do `it.each` em várias linhas. O total escrito à mão fica perto de
  ~1.170 linhas, não ~880.
- `setup()`: o segundo cliente (migrations) usa `{ max: 1 }`; o plano não define opções para ele.
- `0001_loads_update_guards.sql`: há comentários SQL curtos antes de cada comando, além dos 5 comandos.
- `schema.ts`: comentários extras em `load_codes.used_by` ("History only: never use it to authorize
  access.") e em `load_codes_format` (mesmo alfabeto do `CODE_ALPHABET`, comparado no int-spec).

**Pendências**

- **`pnpm test:db` (verificação 2):** precisa do Postgres. Como o Docker está desligado, o `db:up`
  recriaria o contêiner por causa da porta; a sessão principal avisa o usuário antes. Ainda não foram
  confirmadas no Postgres as hipóteses de "Travas de `UPDATE`" (triggers `BEFORE` antes dos checks,
  ordem alfabética, nome do trigger em `constraint_name`), o savepoint do `expectViolation` e o
  `drop`/`create database` pelo `postgres.js`.
- **Verificação 5 (porta):** depois do aviso e do `db:up`.
- **Verificação 6 (`db:migrate` no dev):** pendente até a autorização do usuário; não rodada.
- **Markdown formatado pelo Biome:** restaurar `.claude/`, `docs/plans/README.md` e as tabelas deste
  plano foi bloqueado pelo controle de permissões, então os arquivos ficaram formatados. As versões
  anteriores estão no scratchpad da sessão e foram conferidas: formatá-las de novo gera exatamente os
  arquivos atuais. Se forem restauradas, `pnpm format`/`pnpm check` voltam a alterá-las ou a falhar,
  a menos que o `biome.json` as ignore. Decisão da sessão principal ou do usuário, fora do plano.

### Itens do Portão C (`feature-implementer`, 2026-12-04)

O `Status` continua `auditado`. O banco de dev `rastreio` não foi tocado (sem `db:migrate`); o
Postgres já estava ligado e continua ligado.

- **`schema.ts`:** `tracking_points_accuracy_non_negative` passou a
  `accuracy_meters is null or (accuracy_meters >= 0 and accuracy_meters < 'Infinity')`, com um
  comentário sobre `NaN` no Postgres. Mesmo nome.
- **Migrations regeneradas** (nada commitado): `apps/api/drizzle/` copiado para o scratchpad e apagado;
  `pnpm --filter @rastreio/api db:generate --name init` e
  `db:generate --custom --name loads_update_guards`; o SQL da `0001` foi colado de volta, idêntico.
  Diferença contra a versão anterior: no `0000_init.sql`, só a linha do check de precisão; nos
  snapshots, só esse check e os `id`/`prevId`; no journal, só os `when` (ordem `0000`, `0001`).
  `drizzle-kit check` → "Everything's fine"; `pnpm db:generate` → "No schema changes".
- **`schema.int-spec.ts`:** +9 casos (92 no total): aceitar prêmio 0 e plataforma 0 com soma certa (2),
  coordenadas da carga nos limites (2), pontos nos limites (2) e recusar `NaN`, `Infinity` e
  `-Infinity` em `accuracyMeters` (3); no fluxo completo, conferir o código 2 `used` por
  `OTHER_DRIVER`.
- **`docs/STACK.md`:** `pnpm db:generate` nos comandos, porta só em `127.0.0.1` no `db:up` e um
  parágrafo sobre `TEST_DATABASE_URL` (opcional, só porta/credencial; host local e `rastreio_test`).
- **Comandos:** `pnpm format` (corrigiu só o `schema.int-spec.ts`); `pnpm check` passou (shared 6, API
  24); `pnpm test:db` → 92/92, antes e depois do `format`.
- **Desvios:** nenhum. A tabela de `tracking_points` em "Solução" foi atualizada com o novo predicado.

### Verificações com Postgres (sessão principal, 2026-12-04)

- `.claude/` restaurado e ignorado no `biome.json` (ver "Decisões do usuário"); `biome check .` sem
  problemas.
- **5. Porta:** `pnpm db:up` recriou o contêiner; `docker compose port db 5432` → `127.0.0.1:5432`.
- **2. Recriação:** `pnpm test:db` duas vezes seguidas no volume existente → **83/83 nas duas**, sem
  `db:migrate`. As hipóteses do plano (triggers antes dos checks, nome do trigger em `constraint_name`,
  savepoint do `expectViolation`, `drop`/`create database` pelo `postgres.js`) ficam confirmadas pelos
  testes, que conferem o `constraint_name` exato.
- **Banco de dev intacto:** antes e depois da 2ª execução, o banco `rastreio` tinha as mesmas tabelas
  (`users`, `loads`, `load_codes`, `tracking_points` e `drizzle.__drizzle_migrations`), 0 linhas nas 4
  tabelas e 1 migration registrada (a do rascunho antigo). Nada mudou.
- **6. `db:migrate` no dev:** **pendente** da autorização do usuário para o reset.

## Auditoria

Auditoria de 2026-12-04, sobre o diff não commitado (sem `.claude/`, `.github/` e
`docs/plans/README.md`). Nenhum código foi alterado.

**Executado pela auditoria:** `pnpm lint` e `pnpm check` (passaram; API com 24 testes, 22 do
`test-database.spec.ts`); `pnpm test:db` (83/83); `pnpm db:generate` ("No schema changes", nenhum
arquivo novo); `TEST_DATABASE_URL=postgres://x:x@localhost:1/rastreio pnpm test:db` (mensagem da
proteção, código 1, nenhum teste); sondas SQL e mutações no `rastreio_test`, sempre dentro de
`BEGIN … ROLLBACK`; parsing de URLs pelo `postgres.js`, sem conexão. No `rastreio` só houve leitura:
0 linhas nas 4 tabelas e 1 migration registrada, como antes. **Só lido:** o restante (SQL gerado,
`docs/STACK.md`, configs).

### Completude

- **Feito como planejado:** todos os itens de "Arquivos". `schema.ts` tem as 4 listas `as const` não
  exportadas, os checks com `.inlineParams()`, todos os nomes e predicados de "Solução", a PK
  `("load_id","recorded_at")` e o cabeçalho pedido. O `0000_init.sql` não tem `$1` nem lista vazia, não
  tem `tracking_points.id`, `lower(email)`, `loads_active_has_driver` nem `load_codes_used_has_driver`.
  O `0001_loads_update_guards.sql` tem `reject_change()` e os 4 triggers, com os `WHEN` da tabela,
  `IS DISTINCT FROM` e sem `UPDATE OF`. `test-database.ts` segue a especificação ponto a ponto
  (`URL.parse`, as 6 condições, retorna `href`, erro fixo sem `cause`, cliente admin com
  `database: "postgres"`, `max: 1` e `onnotice`, os dois clientes fechados em `finally`). `turbo.json`,
  `tsconfig.build.json`, compose, `drizzle.config.ts` (sem `loadEnvFile`) e os scripts estão como no plano.
- **Testes:** 83 casos no int-spec, distribuídos exatamente como em "Plano de testes" (1 + 3 + 12 + 15 +
  12 + 15 + 5 + 16 + 4), e 22 no spec unitário, com os 13 casos de recusa listados. Helpers com os
  nomes e o comportamento do plano (`inRollback` só ignora `Rollback`; `expectViolation` usa
  savepoint e confere `cause.constraint_name`).
- **Fora do plano (todos aceitáveis e já registrados em "Desvios"):** `{ max: 1 }` no cliente das
  migrations; comentários SQL na migration custom; comentários extras no `schema.ts`; `!.claude` no
  `biome.json` (decisão do usuário).
- **Hipóteses do plano:** "trigger `BEFORE` antes dos checks" é de fato coberta pelos testes
  (`priceCents: 1600` e `driverRewardCents: 800` também quebram `loads_split_matches_price`, e o teste
  exige o nome do trigger). A "ordem alfabética" **não** é coberta por nenhum teste (nenhum caso
  dispara dois triggers); a auditoria a confirmou à mão: mudar o motorista de uma carga `closed`
  rastreada dispara `loads_final_state_immutable` e `loads_tracking_start_immutable`, e o erro vem do
  primeiro em ordem alfabética.
- **`docs/STACK.md`:** comandos, "Banco e migrations" e estrutura conforme o plano; não havia seção
  "CI" no `HEAD` para remover. Falta mencionar `TEST_DATABASE_URL` (opcional, só porta/credencial) e
  que o Postgres escuta só em `127.0.0.1` (ver Notas).
- **Pendente, fora da auditoria:** verificação 6 (`pnpm db:migrate` no `rastreio`), à espera da
  autorização do usuário para o reset.
- **Tamanho do PR:** ~1.170 linhas à mão (o int-spec tem 661). A única redução "fácil" seria
  `// biome-ignore format` nas tabelas do `it.each` (~120–150 linhas a menos), à custa de formatação
  manual e inconsistente com o resto do repositório. Cortar casos tiraria cobertura de valores usados
  em regras (o custo nº 2 de "Convenções"). **Recomendação: manter como está.**

### Edge cases

| #   | Caso                                                                                                              | Resultado                                                                                                                                                      | Evidência                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `accuracy_meters` = `NaN` ou `Infinity`                                                                           | **quebra** (aceito)                                                                                                                                            | sonda SQL: os dois `INSERT`s passam. No Postgres, `NaN` é maior que tudo, então `NaN >= 0` é verdadeiro. Contradiz "precisão inválida não é gravada". Coordenadas `NaN`/`Infinity` são recusadas (`between` falha) |
| 2   | Ponto em carga que nunca rastreou (`paid`) ou `closed`; `recorded_at` em 1970 ou 2099                             | aceito; responsabilidade da API (contrato de rastreio)                                                                                                         | sonda SQL                                                                                                                                                                                                          |
| 3   | Ordem temporal (`closed_at` antes de `paid_at`; `paid_at` reescrito após o pagamento, inclusive em carga fechada) | aceito; não está no plano                                                                                                                                      | sonda SQL: `paid_at` 2030 e `closed_at` 2000 gravados. `paid_at` não está em nenhum `WHEN`. Relevante para a conferência de caixa (11) no plano de dinheiro                                                        |
| 4   | Soma da divisão acima de `int4`                                                                                   | falha de forma segura (`22003 integer out of range`, não `check_violation`)                                                                                    | sonda SQL. A API precisa tratar esse código também, ou nunca aceitar preço vindo do cliente                                                                                                                        |
| 5   | Duas violações ao mesmo tempo (trigger + check; dois triggers)                                                    | trata; nome previsível                                                                                                                                         | sonda SQL (ver "Hipóteses")                                                                                                                                                                                        |
| 6   | Concorrência: mesmo motorista em duas cargas; dois códigos `active`                                               | trata (índices únicos parciais, `23505`)                                                                                                                       | lido; comportamento padrão do Postgres                                                                                                                                                                             |
| 7   | Concorrência: dois motoristas vinculando a mesma carga                                                            | só a API; o banco aceita o último `UPDATE` se o `WHERE` não filtrar `status`                                                                                   | lido; já no "Fora de escopo" (plano de vínculo)                                                                                                                                                                    |
| 8   | Código `active` com `expires_at` no passado em carga `closed`/`payment_expired`; `used_by` = embarcador           | aceito; API/job                                                                                                                                                | sonda SQL. Coerente com o comentário em `status`                                                                                                                                                                   |
| 9   | Contador salta de 0 para 2 num `UPDATE`                                                                           | aceito                                                                                                                                                         | sonda SQL; já listado no "Objetivo" como da API                                                                                                                                                                    |
| 10  | E-mail vazio ou com espaço; endereço vazio                                                                        | aceito                                                                                                                                                         | sonda SQL. Normalização é da API (cadastro)                                                                                                                                                                        |
| 11  | Embarcador vinculado como motorista da própria carga                                                              | aceito                                                                                                                                                         | sonda SQL; decisão do Portão A (papéis na API)                                                                                                                                                                     |
| 12  | Fuso horário                                                                                                      | trata                                                                                                                                                          | tudo `timestamptz`; o fluxo completo confere `usedAt` em ida e volta                                                                                                                                               |
| 13  | Ponto repetido / mesma hora em outra carga                                                                        | trata (idempotente pela PK)                                                                                                                                    | teste "ignores points…"                                                                                                                                                                                            |
| 14  | `updated_at` em `UPDATE` manual                                                                                   | não atualiza (só o `$onUpdate` do Drizzle)                                                                                                                     | lido. Inofensivo hoje; anotar se alguma regra depender dele                                                                                                                                                        |
| 15  | URLs de teste: `?`/`#` vazios, `[::1]`, usuário com `%40`                                                         | trata: o `postgres.js` usa `localhost`/`::1` e `rastreio_test`                                                                                                 | script com `postgres(href).options`, sem conexão                                                                                                                                                                   |
| 16  | URLs de teste: `LOCALHOST`, `127.1`, `0x7f.1`, `/rastreio_test/`, `postgresql://`                                 | falha de forma segura (recusadas)                                                                                                                              | mesmo script. `postgresql://`, esquema comum, é recusado; a mensagem já indica `postgres://`                                                                                                                       |
| 17  | Duas suítes `test:db` ao mesmo tempo                                                                              | falha de forma segura: o `drop … with (force)` derruba a outra                                                                                                 | lido; aceito no plano                                                                                                                                                                                              |
| 18  | `vitest` rodado fora de `apps/api`                                                                                | falha de forma segura (`./drizzle` relativo ao cwd)                                                                                                            | lido                                                                                                                                                                                                               |
| 19  | `[A CONFIRMAR]` 1 (Pix após expirar)                                                                              | trata o padrão: `payment_expired` é final (trigger testado). Reabrir exigirá migration, como o plano diz                                                       | teste de trava                                                                                                                                                                                                     |
| 20  | `[A CONFIRMAR]` 2 e item 4 (prazo de 7 dias; 2º motorista desiste)                                                | trata o padrão sugerido (`paid` com `driver_swaps = 1`). Se a regra decidir **contar** a 2ª desistência, `loads_driver_swaps_limit` recusa e exigirá migration | lido                                                                                                                                                                                                               |
| 21  | `[A CONFIRMAR]` 3 e item 5 (96 h; 90 dias)                                                                        | neutros para o schema (`unproven_delivery` existe; a PK atende às duas leituras)                                                                               | lido                                                                                                                                                                                                               |

**Mutações (os testes pegam regressões reais?).** Cada mutação foi aplicada no `rastreio_test` dentro
de uma transação, com o cenário exato do teste e `ROLLBACK` no fim:

- **Morta pelos testes:** tirar `OR NEW.driver_swaps < OLD.driver_swaps` (o `UPDATE` 1 → 0 passa, o
  teste falharia); tirar `'linked'` do índice `loads_one_active_per_driver`; tirar `status` do `WHEN`
  de `loads_final_state_immutable` (`payment_expired` → `awaiting_payment` passa). Por leitura, o
  mesmo vale para cada coluna de cada `WHEN` (há um caso por coluna) e para cada valor das listas
  usadas em checks.
- **Sobrevive:** `between -90 and 90` trocado por limites exclusivos (`> -90 and < 90`): nenhum teste
  usa 90/180 exatos; e `driver_reward_cents >= 0` trocado por `> 0` (idem para `platform_share_cents`):
  nenhum teste aceita 0. São bordas, não regras centrais.

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                           | Agora ou depois                                                                                                                                                                                               |
| ------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) `tracking_points_accuracy_non_negative` aceita `NaN` e `Infinity`: usar algo como `accuracy_meters is null or (accuracy_meters >= 0 and accuracy_meters < 'Infinity')` + 1 caso de teste. (b) Decidir se `paid_at` fica imutável depois de gravado (incluir no `WHEN` de `loads_terms_immutable` ou num trigger próprio)                                                  | (a) **agora**: nada foi commitado, então basta mudar o `schema.ts` e regenerar o `0000`; depois do commit, vira migration nova que recria o check. (b) depois, no plano de dinheiro, que é quem usa `paid_at` |
| Modelagem/design                | 9    | Índices não parciais para as FKs `load_codes.load_id`, `loads.driver_id` e `load_codes.used_by` (histórico por carga/motorista e exclusão/anonimização de conta)                                                                                                                                                                                                              | depois: só quando as consultas existirem (vínculo, exclusão de conta); tabelas vazias                                                                                                                         |
| Legibilidade                    | 9    | O int-spec tem 661 linhas; tabelas do `it.each` quebradas pelo Biome em formatos diferentes (uma linha × várias)                                                                                                                                                                                                                                                              | depois: questão de formatador; nenhuma mudança barata sem `biome-ignore`                                                                                                                                      |
| Testes                          | 8    | (a) Bordas que sobrevivem a mutações: aceitar `90`/`-90`/`180`/`-180` em cargas e pontos, e aceitar prêmio 0 ou plataforma 0 com soma certa. (b) Um caso em que dois triggers disparam, fixando a ordem alfabética (hoje só provada à mão). (c) `NaN` em `accuracyMeters` (junto com a correção). (d) No fluxo completo, conferir também o código 2 `used` com `OTHER_DRIVER` | (c) **agora**, junto com a correção. (a), (b) e (d) depois: testes podem entrar sem migration, mas são ~15 linhas baratas, se o PR for reaberto                                                               |
| Escalabilidade                  | 8    | O custo de recriar checks de lista e os índices de FK acima; leitura da rota e expurgo já servidos pela PK                                                                                                                                                                                                                                                                    | depois: o `STACK.md` já documenta `NOT VALID`/`CONCURRENTLY`; volume atual é zero                                                                                                                             |
| Segurança/privacidade           | 9    | O banco aceita pontos em carga não rastreada e sem consentimento; o código fica em texto puro (decisão consciente). A proteção da URL resistiu a todos os casos testados; limite do túnel em `localhost` documentado                                                                                                                                                          | depois: consentimento e janela de rastreio são do plano de rastreio, que já tem a regra "não coletar antes"                                                                                                   |
| Manutenibilidade                | 8    | Literais de status repetidos em checks, índice parcial e SQL custom (mitigado pelos testes, mas uma renomeação exige mexer em 3 lugares); triggers fora do snapshot do drizzle-kit (renomear coluna não atualiza o `WHEN`, e só o `test:db` acusaria); regex do código duplicada do `shared` (comparada no int-spec)                                                          | depois: é o custo aceito da decisão `text({ enum })` + SQL custom; documentado no `STACK.md`                                                                                                                  |
| Documentação                    | 8    | `STACK.md` não cita `TEST_DATABASE_URL` (opcional, só porta/credencial, nunca outro servidor), nem que o Postgres escuta só em `127.0.0.1`, nem `pnpm db:generate` na lista de comandos                                                                                                                                                                                       | depois (ou agora, se o PR for mexido pela nota de corretude): ~4 linhas; o padrão funciona sem a variável                                                                                                     |

**Itens "agora":** só um, e barato: corrigir `tracking_points_accuracy_non_negative` para recusar
`NaN`/`Infinity` e adicionar o caso de teste, antes do primeiro commit da migration (regenerar o
`0000_init.sql` com `db:generate` depois de apagar os arquivos do rascunho, como no plano). Nada mais
bloqueia o merge. Pendência externa: `pnpm db:migrate` no `rastreio`, aguardando autorização.

### Reauditoria do Portão C

Reauditoria de 2026-12-04, só dos itens do Portão C. Nenhum código foi alterado; o banco de dev só foi
lido.

- **Migrations vs. backup do rascunho:** `0000_init.sql` difere só na linha de
  `tracking_points_accuracy_non_negative`; `0001_loads_update_guards.sql` idêntico (`diff` vazio);
  snapshots diferem só nesse check e em `id`/`prevId` (a cadeia `0000` → `0001` fecha); journal só
  nos `when`, com a ordem `0000_init`, `0001_loads_update_guards`. Nada além do escolhido mudou.
- **Testes:** +9 casos (92), batendo com o plano: prêmio 0 e plataforma 0 (2), coordenadas da carga
  nos limites nas duas ordens (2), pontos nos limites (2), `NaN`/`Infinity`/`-Infinity` em
  `accuracyMeters` (3), e o código 2 `used` por `OTHER_DRIVER` no fluxo completo.
- **Mutações (em `rastreio_test`, cada uma num savepoint desfeito, tudo em `rollback`):** os mesmos
  inserts dos testes novos contra 10 versões mutadas dos checks. Todas foram pegas por pelo menos um
  caso: limites exclusivos em todas as coordenadas da carga e dos pontos; só um lado exclusivo
  (`pickup_lat > -90`, `dropoff_lng < 180`, `lng < 180` dos pontos), pegos porque os casos cobrem as
  duas ordens; `driver_reward_cents > 0` e `platform_share_cents > 0`; e, na precisão, o check antigo
  (`>= 0`, aceita `NaN` e `Infinity`), `<> 'Infinity'` (aceita `NaN`) e `< 'NaN'` (aceita
  `Infinity`). Na versão migrada, os 6 casos de borda são aceitos e os 3 de precisão recusados pelo
  check certo.
- **`STACK.md`:** confere com o código. URL padrão igual ao `DEFAULT_URL` do `test-database.ts`;
  hosts locais `localhost`/`127.0.0.1`/`[::1]` iguais a `LOCAL_HOSTS`; banco só `rastreio_test`; a
  config de integração não carrega `.env`; porta `127.0.0.1:5432:5432` no `docker-compose.yml`;
  `pnpm db:generate` repassa `--name` ao `drizzle-kit generate` via `--filter`.
- **Banco de dev `rastreio` (só leitura):** constraints, índices, triggers, funções e colunas
  idênticos aos do `rastreio_test` recém-migrado (90 linhas, `diff` vazio); 2 migrations registradas
  com o mesmo `sha256` dos arquivos atuais e `created_at` igual aos `when` do journal; 0 linhas nas
  4 tabelas.
- **Comandos:** `pnpm check` passou (lint 47 arquivos; testes shared 6, API 24, com `--force`;
  `typecheck --force` sem cache, ok). `pnpm test:db` → 92/92.
- **Edge case novo (sem teste):** coordenadas `NaN`/`±Infinity` já são recusadas, porque
  `between` é falso para elas no Postgres (conferido com `select`), mas nenhum caso fixa isso.

Notas que mudaram (as demais continuam como na tabela acima):

| Aspecto                         | Nota      | O que falta para 10                                                                                                                                                 | Agora ou depois                                                                                   |
| ------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9 (igual) | Só resta o (b): decidir se `paid_at` fica imutável depois de gravado. O (a) foi resolvido e provado por mutação                                                     | depois, no plano de dinheiro                                                                      |
| Testes                          | 8 → 9     | (b) Um caso com dois triggers disparando, fixando a ordem alfabética. Opcional: um caso de `NaN` em `lat`/`lng` (hoje recusado, mas sem teste que impeça regressão) | depois: nenhum dos dois protege regra quebrada hoje; o (b) só documenta comportamento do Postgres |
| Documentação                    | 8 → 10    | Nada: os 3 pontos entraram e conferem com o código                                                                                                                  | —                                                                                                 |

**Itens "agora":** nenhum. O item "agora" da auditoria anterior foi feito, e a pendência externa
(`db:migrate` no dev) foi resolvida e confere com as migrations atuais.

## Testes manuais

- 2026-12-04, verificação 6 (banco de dev, sessão principal, com a autorização do Portão C):
  - Antes: `users`, `loads`, `load_codes` e `tracking_points` com 0 linhas; 1 migration antiga
    registrada; schemas `drizzle` e `public`.
  - Reset numa transação: `drop schema drizzle cascade; drop schema public cascade; create schema public`.
    Sem `docker compose down -v`; o volume continua o mesmo. O `cascade` levou também os 4 tipos `enum`
    do rascunho antigo.
  - `pnpm db:migrate` → "migrations applied successfully".
  - Depois: as 4 tabelas em `public`, 2 migrations registradas, 4 triggers em `loads` e o check novo
    `tracking_points_accuracy_non_negative` com `accuracy_meters < 'Infinity'`.
