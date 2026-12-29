# Notificações por e-mail

Avisos de carga por e-mail para embarcador e motorista (parte 08; regras 5 e 6 de
[business-rules.md](../product/business-rules.md)). O envio usa a porta `Mailer` que já existe
([api.md](api.md#envio-de-e-mail)); push e HTML ficam fora do MVP.

## Caixa de saída transacional

`notification_outbox` (`drizzle/0040_notifications.sql`; o tipo `load_cancelled` e o gatilho
`notify_load_closed` atualizado em `drizzle/0041_notification_cancelled.sql`) grava uma linha por
destinatário e evento na **mesma transação** do evento, por gatilhos do banco. `dedupe_key` é única
(`<kind>:<load_id>:<user_id>`; em `address_edited`, também o `created_at` da correção): repetir o
evento não duplica o aviso.

| Evento             | Gatilho                                                 | Para       | Chave de dedupe                                 |
| ------------------ | ------------------------------------------------------- | ---------- | ----------------------------------------------- |
| `driver_linked`    | `loads` paga → vinculada                                | embarcador | `driver_linked:<load>:<shipper>:<driver_swaps>` |
| `tracking_started` | `loads` vinculada → em rastreio                         | embarcador | `tracking_started:<load>:<shipper>`             |
| `load_completed`   | `loads` → encerrada concluída                           | embarcador | `load_completed:<load>:<shipper>`               |
| `reward_pending`   | `loads` → encerrada concluída                           | motorista  | `reward_pending:<load>:<driver>`                |
| `load_unproven`    | `loads` → encerrada sem comprovação                     | embarcador | `load_unproven:<load>:<shipper>`                |
| `load_cancelled`   | `loads` → encerrada cancelada com motorista vinculado   | motorista  | `load_cancelled:<load>:<driver>`                |
| `address_edited`   | `load_address_edits` inserida com motorista vinculado   | motorista  | `address_edited:<load>:<driver>:<created_at>`   |
| `driver_released`  | `load_codes` revogado com `revoked_by = 'shipper'`      | motorista  | `driver_released:<load>:<driver>`               |
| `reward_available` | varredura horária de `driver_wallet_entries`            | motorista  | `reward_available:<load>:<driver>`              |
| `reward_held`      | `reward_holds` inserida (parte 27)                      | motorista  | `reward_held:<load>:<reason>`                   |
| `reward_released`  | decisão `release` em `reward_hold_decisions` (parte 28) | motorista  | `reward_released:<load>`                        |
| `reward_forfeited` | decisão `forfeit` em `reward_hold_decisions` (parte 28) | motorista  | `reward_forfeited:<load>`                       |

O gatilho grava sempre, mesmo para conta excluída ou bloqueada; o envio é quem pula. As colunas do
evento (`id`, `user_id`, `kind`, `load_id`, `dedupe_key`, `created_at`) são imutáveis; `status` só vai
de `pending` para `sent`/`failed` ou fica `pending` com `attempts + 1`; `sent` e `failed` são finais.
O `schema.int-spec.ts` cobre essas travas.

## Envio e falhas

`NotificationOutboxService` (`apps/api/src/notifications/notification-outbox.service.ts`) roda em
`PeriodicTask`:

- **Envio (30 s):** busca uma linha `pending` vencida por transação, com `FOR UPDATE SKIP LOCKED`,
  a mais antiga primeiro (`created_at`, `id`), e envia aguardando o `Mailer` (não usa
  `sendInBackground`, porque precisa saber se deu certo). O laço para quando não há linha vencida,
  depois de 200 linhas numa execução (para um atraso grande não prender o ciclo), no primeiro erro de
  transporte da rodada (o resto fica para o próximo ciclo) ou quando o desligamento foi pedido. O
  envio tem limite de 45 s (`NOTIFICATION_SEND_TIMEOUT_MS`), acima do pior caso do SMTP (conexão de
  até 10 s + resposta de até 20 s), para a fila nunca desistir de uma mensagem que o pool ainda pode
  entregar; um envio que não termina conta como tentativa falha, no mesmo caminho de espera.
  Sucesso marca `sent` com `sent_at`; erro grava `attempts + 1` e
  `next_attempt_at = now() + 2^attempts minutos` (2, 4, 8, 16 min); na 5ª falha marca `failed` e loga
  `logger.error` só com `describeError` (nunca destinatário, assunto, texto ou mensagem do erro).
  Conta excluída ou bloqueada não recebe; com `notify_by_email = false` também não, exceto `reward_held`,
  `reward_released` e `reward_forfeited`, que saem mesmo com os avisos desligados, como e-mail sobre o dinheiro do
  motorista (partes 27 e 28). "Prêmio retido" leva a mensagem escrita pelo suporte e termina com "Se discordar,
  responda este e-mail.". Nesses casos a linha vira `failed` com
  `attempts` inalterado (0 quando pulada antes de qualquer tentativa), distinguindo-a de falha de
  entrega. Uma linha `address_edited` cujo `driver_id` atual da carga já não é o destinatário (o
  motorista foi liberado antes do envio) é pulada do mesmo jeito. Dois workers em paralelo não enviam
  a mesma linha, e envio e marcação ficam na mesma transação; a garantia é **ao menos uma vez** apenas
  se o processo morrer entre o transporte aceitar a mensagem e o commit.
- **Prêmio liberado (1 h):** insere `reward_available` para entradas `reward` da carteira com
  data efetiva (`wallet_entry_available_at`, que respeita o prêmio em análise da parte 27) `<= now()` e
  `>= now() - 8 dias`, de motoristas não excluídos, com `ON CONFLICT DO
  NOTHING` pela chave única (uma vez por carga e motorista).
- **Limpeza (24 h):** apaga linhas `sent` e `failed` com mais de 30 dias (`created_at`).

O `Mailer` usado pela fila é o de `MAIL_TRANSPORT`. Em produção, `smtp` (parte 15): o `SmtpMailer`
fala TLS (porta 465 direto ou STARTTLS nas demais), verifica o certificado, tem conexão de até
10 s, resposta de até 20 s e pool de até 2 conexões reaproveitadas. O pool fecha em
`onApplicationShutdown`, depois que o HTTP para de aceitar pedidos, para um e-mail tardio não falhar.
O limite de 45 s da fila continua valendo por cima; falha de SMTP vira tentativa falha e log só com
`describeError`, nunca destinatário, assunto ou texto.

No boot, a tarefa de envio começa sem ser aguardada (`awaitFirstRun: false` no `PeriodicTask` do
outbox): um SMTP lento não impede a API de aceitar conexões. No desligamento, `drain()` para depois
do envio em curso, sem percorrer o resto da fila.

## Textos e preferência

`notification-texts.ts` concentra os assuntos exatos da spec e o corpo em texto simples, pt-BR, com o
nome da carga entre aspas (`Carga “NF 4821”`, depois de trocar caracteres de controle e quebras de
linha por espaço, colapsar espaços e aparar), ou "Carga de {cidade} para {cidade}" (a cidade é
extraída do endereço como o app faz em `São Paulo → Curitiba`), ou "Sua carga" quando um dos endereços
não tem " - " ou é "Ponto no mapa". O valor de `RULES` quando cabe e o link do app (`mail/app-link.ts`)
entram no corpo; as frases encaixam o rótulo em qualquer um dos formatos ("Sua carga chegou", "A
carga “NF 4821” chegou"). Nunca inclui endereço completo, coordenadas, código da carga ou dado de
outra pessoa.

`users.notify_by_email` (padrão `true`) controla só estes avisos; senha, verificação e exclusão saem
sempre. `PATCH /auth/account/notifications` com `{ notifyByEmail: boolean }` responde `200 AuthUser`
e aparece em "Avisos por e-mail" na tela Conta, para os dois papéis, com atualização otimista e
volta ao valor anterior em erro.
