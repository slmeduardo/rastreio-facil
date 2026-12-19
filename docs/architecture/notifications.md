# Notificações por e-mail

Avisos de carga por e-mail para embarcador e motorista (parte 08; regras 5 e 6 de
[business-rules.md](../product/business-rules.md)). O envio usa a porta `Mailer` que já existe
([api.md](api.md#envio-de-e-mail)); push e HTML ficam fora do MVP.

## Caixa de saída transacional

`notification_outbox` (`drizzle/0040_notifications.sql`) grava uma linha por destinatário e evento na
**mesma transação** do evento, por gatilhos do banco. `dedupe_key` é única
(`<kind>:<load_id>:<user_id>`; em `address_edited`, também o `created_at` da correção): repetir o
evento não duplica o aviso.

| Evento             | Gatilho                                               | Para       | Chave de dedupe                                 |
| ------------------ | ----------------------------------------------------- | ---------- | ----------------------------------------------- |
| `driver_linked`    | `loads` paga → vinculada                              | embarcador | `driver_linked:<load>:<shipper>:<driver_swaps>` |
| `tracking_started` | `loads` vinculada → em rastreio                       | embarcador | `tracking_started:<load>:<shipper>`             |
| `load_completed`   | `loads` → encerrada concluída                         | embarcador | `load_completed:<load>:<shipper>`               |
| `reward_pending`   | `loads` → encerrada concluída                         | motorista  | `reward_pending:<load>:<driver>`                |
| `load_unproven`    | `loads` → encerrada sem comprovação                   | embarcador | `load_unproven:<load>:<shipper>`                |
| `address_edited`   | `load_address_edits` inserida com motorista vinculado | motorista  | `address_edited:<load>:<driver>:<created_at>`   |
| `driver_released`  | `load_codes` revogado com `revoked_by = 'shipper'`    | motorista  | `driver_released:<load>:<driver>`               |
| `reward_available` | varredura horária de `driver_wallet_entries`          | motorista  | `reward_available:<load>:<driver>`              |

O gatilho grava sempre, mesmo para conta excluída ou bloqueada; o envio é quem pula. As colunas do
evento (`id`, `user_id`, `kind`, `load_id`, `dedupe_key`, `created_at`) são imutáveis; `status` só vai
de `pending` para `sent`/`failed` ou fica `pending` com `attempts + 1`; `sent` e `failed` são finais.
O `schema.int-spec.ts` cobre essas travas.

## Envio e falhas

`NotificationOutboxService` (`apps/api/src/notifications/notification-outbox.service.ts`) roda em
`PeriodicTask`:

- **Envio (30 s):** busca até 50 linhas `pending` vencidas com `FOR UPDATE SKIP LOCKED`, em uma
  transação por lote, e envia aguardando o `Mailer` (não usa `sendInBackground`, porque precisa saber
  se deu certo). Sucesso marca `sent` com `sent_at`; erro grava `attempts + 1` e
  `next_attempt_at = now() + 2^attempts minutos` (2, 4, 8, 16 min); na 5ª falha marca `failed` e loga
  `logger.error` só com `describeError` (nunca destinatário, assunto, texto ou mensagem do erro).
  Conta excluída, bloqueada ou com `notify_by_email = false` não recebe: a linha vira `failed` com
  `attempts` inalterado (0 quando pulada antes de qualquer tentativa), distinguindo-a de falha de
  entrega. Dois workers em paralelo não enviam a mesma linha, e envio e marcação ficam na mesma
  transação; a garantia é **ao menos uma vez** apenas se o processo morrer entre o transporte aceitar
  a mensagem e o commit.
- **Prêmio liberado (1 h):** insere `reward_available` para entradas `reward` da carteira com
  `available_at <= now()` e `>= now() - 8 dias`, de motoristas não excluídos, com `ON CONFLICT DO
  NOTHING` pela chave única (uma vez por carga e motorista).
- **Limpeza (24 h):** apaga linhas `sent` e `failed` com mais de 30 dias (`created_at`).

## Textos e preferência

`notification-texts.ts` concentra os assuntos exatos da spec e o corpo em texto simples, pt-BR, com
o nome da carga ou "Carga de {cidade} para {cidade}" (a cidade é extraída do endereço como o app
faz em `São Paulo → Curitiba`), o valor de `RULES` quando cabe e o link do app (`mail/app-link.ts`).
Nunca inclui endereço completo, código da carga ou dado de outra pessoa.

`users.notify_by_email` (padrão `true`) controla só estes avisos; senha, verificação e exclusão saem
sempre. `PATCH /auth/account/notifications` com `{ notifyByEmail: boolean }` responde `200 AuthUser`
e aparece em "Avisos por e-mail" na tela Conta, para os dois papéis, com atualização otimista e
volta ao valor anterior em erro.
