# Painel de suporte

Acesso separado do app (parte 12; regra 12; [0043](../decisions/0043-support-admin-approval.md)). As regras de
sessão do app valem aqui também (token opaco, `sha256` no banco; ADR 0012), com tabelas e cabeçalho próprios.
Os contratos ficam em `packages/shared/src/admin.ts`; as rotas em `apps/api/src/admin/`.

## Tabelas (`apps/api/src/db/schema.ts`, migration 0037)

- `admins`: e-mail único em minúsculas, hash Argon2id (mesmo `auth/password.ts`), papel `superadmin` ou
  `support`, `disabled_at` (nulo enquanto ativo). Separada de `users`: um token de usuário não vale no
  painel nem o contrário.
- `admin_login_codes`: o desafio do login (`id` = `challengeId`). `admin_id` fica nulo quando o e-mail não
  existe, a senha está errada ou o admin está desativado; `code_hash` é `sha256(code)`; vale 10 min, uma vez
  só, no máximo 5 tentativas (`attempts`).
- `admin_sessions`: `token_hash` único, `ip`, `created_at`, `last_seen_at` e `expires_at`. Cai após 30 min
  parada (`last_seen_at`) ou 8 h no total (`expires_at = created_at + 8 h`), tudo pelo relógio do banco.
- `admin_actions`: registro de inclusão (`admin_id`, `at`, `ip`, `action`, `target_type`, `target_id`,
  `reason`, `before`, `after`). Gatilhos `admin_actions_append_only` e `admin_actions_no_truncate`
  (`reject_change()`) recusam `UPDATE`, `DELETE` e `TRUNCATE`. O só de inclusão depende desses gatilhos:
  em produção a API deve usar um papel do banco sem `ALTER`/`DISABLE TRIGGER` (o dono das tabelas consegue
  desligá-los; ver [launch-checklist.md](../product/launch-checklist.md)). `reason` é obrigatório (1 a 500 caracteres)
  nas ações que mudam algo; `AdminActionsService.recordMutation` recusa sem motivo com `400 invalid_body`
  e `fields: ["reason"]`.
- `installation_ban_lifts` (parte 17, migration 0043): desbloqueios de aparelho (`installation_id`,
  `lifted_by` admin, `reason` de 1 a 500 caracteres, `created_at`). Só de inclusão
  (`installation_ban_lifts_append_only` e `installation_ban_lifts_no_truncate`, `reject_change()`).
  Um aparelho está bloqueado quando o banimento mais novo é posterior ao último desbloqueio.

## Login (`POST /admin/login` e `POST /admin/login/verify`)

1. `POST /admin/login` `{ email, password }` responde sempre `200 { challengeId }`. E-mail desconhecido
   compara contra o hash fictício (`getDummyHash`); senha errada e admin desativado também criam um desafio
   com `admin_id` nulo e não mandam e-mail. Só senha certa de admin ativo gera um código de 6 dígitos
   (`crypto.randomInt`), grava o hash e manda `adminLoginCodeMail` pelo `Mailer` (assunto "Seu código do
   painel", código só no corpo). Limites: `admin_login_ip` e `admin_login_email` (`429` com `Retry-After`).
   Depois de atingir o teto diário de códigos errados (`admin_verify_admin`, 20 em 24 h), o admin não gera
   novos desafios nesse período: a resposta continua o mesmo `200 { challengeId }`, com `admin_id` nulo e
   sem e-mail.
2. `POST /admin/login/verify` `{ challengeId, code }` incrementa `attempts` (até 5), compara o hash em
   tempo constante e, se valer, marca `used_at`, cria a sessão e responde `200 { token, admin: { email, role } }`.
   Desafio desconhecido, vencido, usado, de admin desativado ou com tentativas demais responde `401
   invalid_credentials`; limite `admin_verify_ip`. Desafios de admin conhecido também contam no teto diário
   `admin_verify_admin` (20 códigos errados em 24 h, entre desafios, chaveado pelo id do admin): ao estourar,
   responde o mesmo `429 too_many_attempts` dos outros limites, registra um aviso no log e desliga novos
   desafios daquele admin por 24 h; um acerto devolve a tentativa. O sucesso grava `login` em
   `admin_actions`; a falha de um desafio de admin conhecido grava `login_failed` (sem código nem e-mail).
3. `POST /admin/logout` apaga a linha da sessão (`204`) e grava `logout`.

## Guardas e IP

- `SessionGuard` (global) ignora controllers com `@AdminRoute()`; as rotas do painel usam
  `AdminIpGuard` e depois `AdminSessionGuard`.
- `AdminIpGuard`: compara `request.ip` (que segue `TRUST_PROXY`) com `ADMIN_ALLOWED_IPS` (IPs e CIDRs,
  `node:net` `BlockList`). Fora da lista → `404 { code: "not_found" }`, igual a rota inexistente. Vazio fora
  de produção aceita só loopback (`127.0.0.1` e `::1`); em produção a variável é obrigatória e não vazia.
- `AdminSessionGuard`: lê o token cru no cabeçalho `x-admin-session` (não `Authorization`), valida formato,
  busca a sessão no banco (30 min parada, 8 h no total, admin ativo) e atualiza `last_seen_at`.
  `@AdminPublic()` libera login e verificação; `@AdminRoles("superadmin")` restringe a rota e responde
  `403 { code: "admin_forbidden" }` para outro papel. `GET /admin/actions` é só `superadmin` e devolve as
  100 ações mais novas.
- CORS (aceito): o `@fastify/cors` só aceita uma lista global de `allowedHeaders`, então o preflight de
  qualquer rota anuncia `x-admin-session` além de `Authorization`, `Content-Type` e dos quatro cabeçalhos de
  aparelho (`x-installation-id`, `x-app-platform`, `x-app-version`, `x-os-version`, parte 17). É inofensivo: o token do
  painel só vale em `/admin` (as rotas do app ignoram esse cabeçalho) e o nome do cabeçalho não é segredo.
  Revisitar se a configuração de CORS passar a ser por rota.

## Rotas do painel

Todas exigem o cabeçalho `x-admin-session`, exceto `POST /admin/login` e `POST /admin/login/verify`; fora de
`ADMIN_ALLOWED_IPS` qualquer uma responde `404 not_found`. Toda resposta traz `Cache-Control: no-store`.
`support` e `superadmin` podem usar todas, menos `GET /admin/actions`, `POST /admin/users/:id/ban`,
`POST /admin/users/:id/release-cpf`, `POST /admin/users/:id/devices/:shortId/unban` e as rotas de
`/admin/money-requests`, que são só `superadmin` (`403 admin_forbidden` para o outro papel).
`GET /admin/me` devolve `{ id, email, role }` do admin da sessão (o painel compara o id com o autor de cada
pedido de dinheiro).

| Rota                                                        | Papel      | O que faz                                                                                                                                                                                                                                                                                                                                                  | Registro em `admin_actions`                                                                                                                             |
| ----------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /admin/login`                                         | público    | Sempre `200 { challengeId }`; só senha certa de admin ativo manda o código por e-mail.                                                                                                                                                                                                                                                                     | —                                                                                                                                                       |
| `POST /admin/login/verify`                                  | público    | Troca o desafio e o código por `{ token, admin }`; código vale uma vez e por 10 min.                                                                                                                                                                                                                                                                       | `login` no sucesso; `login_failed` em falha de admin conhecido, sem segredos                                                                            |
| `POST /admin/logout`                                        | qualquer   | Apaga a sessão (`204`).                                                                                                                                                                                                                                                                                                                                    | `logout`                                                                                                                                                |
| `GET /admin/actions`                                        | superadmin | As 100 ações mais novas, mais novas primeiro.                                                                                                                                                                                                                                                                                                              | —                                                                                                                                                       |
| `POST /admin/users/search` `{ query }`                      | qualquer   | Busca por e-mail exato (sem diferenciar maiúsculas) ou id (uuid), no corpo e nunca na URL (parte 22), sem prefixo; até 20 contas, mais novas primeiro, e-mail mascarado. O antigo `GET /admin/users?query=` não existe mais (`404`).                                                                                                                       | `search_users` com alvo `query`/`email` ou `query`/`id`, sem e-mail claro (sha256)                                                                      |
| `GET /admin/users/:id`                                      | qualquer   | Conta mascarada com bloqueio, cargas, carteira e saques (motorista), crédito (embarcador), perfil Pix mascarado, até 20 aparelhos mais recentes (`devices`: plataforma, versões, id encurtado, datas e `banned` ativo) e alertas de fraude (inclusive `shared_device` em que a conta aparece em `details.userIds`).                                        | `view_user` (sem motivo)                                                                                                                                |
| `GET /admin/loads/:id`                                      | qualquer   | Carga, linha do tempo, Pix da carga (`pix`), cobertura e contagem de pontos (ou resumo), canhoto só com metadados (sem lat/lng), correções de endereço, partes mascaradas e alertas.                                                                                                                                                                       | `view_load` (sem motivo)                                                                                                                                |
| `POST /admin/loads/:id/points` `{ reason }`                 | qualquer   | Pontos de GPS guardados; sem eles, o resumo de rota. Motivo obrigatório; limite `admin_view_points_email` de 60 por hora por admin.                                                                                                                                                                                                                        | `view_points` com motivo (sem coordenadas)                                                                                                              |
| `POST /admin/loads/:id/receipt` `{ reason }`                | qualquer   | `{ takenAt, photoBase64, lat, lng }`; `410 receipt_expired` quando a foto já foi apagada. Motivo obrigatório; limite `admin_view_receipt_email` de 60/h.                                                                                                                                                                                                   | `view_receipt` com motivo (sem a foto nem coordenadas)                                                                                                  |
| `POST /admin/users/:id/reveal` `{ field, reason }`          | qualquer   | Valor claro de `email`, `cpf` ou `pixKey`. Motivo obrigatório; limite `admin_reveal_email` de 30 por hora por admin.                                                                                                                                                                                                                                       | `reveal_<field>` com motivo, sem o valor claro                                                                                                          |
| `POST /admin/users/:id/ban` `{ reason }`                    | superadmin | Bloqueia na mesma transação do registro (linha travada por `FOR UPDATE`), derruba sessões, grava em `banned_installations` (nova linha, sem índice único no aparelho) os aparelhos vistos nos últimos 90 dias e recusa cadastro/login (`403 account_banned`); já bloqueada → `409 already_banned` sem novo registro; excluída → `409 account_unavailable`. | `ban_user` com motivo, `before { bannedAt: null }` e `after { bannedAt, banReason }`                                                                    |
| `POST /admin/users/:id/release-cpf` `{ reason }`            | superadmin | Apaga o perfil de pagamento (CPF e chave Pix) de um motorista sem saque pago ou em andamento (saque `failed` não conta), liberando o CPF para outra conta; com saque `paid` ou `processing` → `409 cpf_has_withdrawals`; conta que não é motorista com perfil → `404 not_found`.                                                                           | `release_cpf` com motivo, `before { hasPayoutProfile: true }` e `after { hasPayoutProfile: false }`, sem o CPF                                          |
| `POST /admin/users/:id/devices/:shortId/unban` `{ reason }` | superadmin | Desbloqueia o aparelho da conta do id encurtado (8 hex): grava `installation_ban_lifts` e o registro na mesma transação; aparelho desconhecido → `404 not_found`; depois de um bloqueio de conta posterior o aparelho volta a ser recusado.                                                                                                                | `unban_device` com motivo, `before { installationIdShort, banned: true }` e `after { installationIdShort, banned: false, liftedAt }`, só o id encurtado |
| `POST /admin/users/:id/password-reset` `{reason}`           | qualquer   | Manda o link padrão de redefinição pelo caminho normal (com os limites por e-mail e IP); conta excluída ou bloqueada → `409 account_unavailable`.                                                                                                                                                                                                          | `send_password_reset` com motivo, como intenção gravada antes do envio                                                                                  |
| `GET /admin/fraud-flags?kind=`                              | qualquer   | Os 100 alertas mais novos, filtro opcional por `kind`, e-mails das contas envolvidas mascarados (em `shared_device`, todos em `involvedEmails`).                                                                                                                                                                                                           | —                                                                                                                                                       |
| `GET /admin/cash-reconciliations`                           | qualquer   | As 100 conferências de caixa mais novas, mais novas primeiro.                                                                                                                                                                                                                                                                                              | —                                                                                                                                                       |

## Pix da carga

O detalhe da carga (`GET /admin/loads/:id`, campo `pix`) mostra, só para leitura e para os dois papéis, a cobrança,
os pagamentos e as devoluções da carga, entre "Linha do tempo" e "Cobertura". Abrir o detalhe já registra
`view_load`; nada novo é registrado e nenhum valor ou id Pix vai para o log. O bloco Pix é lido numa única transação
(`wasReturned` primeiro, travando a cobrança, depois cobrança, pagamentos e devoluções). Sem cobrança, `pix` é
`null`: carga não paga mostra "Sem cobrança Pix."; carga paga mostra "Paga só com crédito, sem Pix." quando
`creditAppliedCents >= priceCents` e "Registros Pix não disponíveis." quando o crédito não cobre o preço (a cobrança
foi apagada pela retenção); uma cobrança `failed` continua visível (o suporte precisa dela). Os pagamentos e as
devoluções vêm do mais antigo para o mais novo; com o mesmo `createdAt`, o pagamento `applied` vem primeiro e depois
ordena por `id`, e as devoluções empatam por `id`. `returned` usa a mesma regra do app
(`PixRecordsService.wasReturned`). `unreturnedExtraCents` é a soma dos pagamentos não aplicados menos as devoluções:
com pagamento aplicado, só as devoluções que não são MED; sem pagamento aplicado, todas as devoluções, inclusive
MED; nunca negativo. `medAmbiguous` fica verdadeiro quando há MED, pagamento não aplicado e pagamento aplicado; o
painel mostra "Há MED nesta cobrança: confira no provedor qual pagamento voltou antes de devolver." (também quando o
total a mais é zero). Para o superadmin, `moneyActions` diz quais pedidos de dinheiro cabem na carga (análise aberta, pagamentos
devolvíveis com valor, crédito devolvível e se a entrega pode ser corrigida), com os mesmos limites que o banco
confere; um pagamento não aplicado com devolução do suporte mostra "Devolvido".

## Aparelhos na conta

A seção "Aparelhos" do detalhe da conta (`GET /admin/users/:id`, campo `devices`, parte 17) mostra
plataforma, versão do sistema, versão do app, os 8 primeiros caracteres do id de instalação, primeira
e última vez vistos, no máximo os 20 aparelhos mais recentes, e o selo "Bloqueado" quando o último
banimento é posterior ao último desbloqueio; sem aparelhos, "Nenhum aparelho visto nos últimos 90
dias.". Não é dado sensível: não pede motivo nem mascaramento, e o id completo não sai do painel (só
o encurtado). O superadmin vê "Desbloquear aparelho" no aparelho bloqueado, num diálogo de motivo
igual ao do bloqueio; o desbloqueio grava `installation_ban_lifts` e `unban_device` na mesma
transação. O alerta `shared_device` aparece como "Mesmo aparelho em {n} contas", com todas as contas
em `details` (`userIds` e `installationIdShort`; o id completo nunca vai para `fraud_flags`), aparece
no detalhe de todas elas e a lista de alertas mostra os e-mails mascarados de todas em
`involvedEmails`.

## Mascaramento, motivos e registro

- E-mail: `ed***@gm***.com` (dois caracteres da parte local, dois do primeiro rótulo do domínio e o TLD).
  CPF: `***.456.789-**`. Chave Pix: e-mail como o e-mail, CPF como o CPF, telefone e chave aleatória
  guardam os 4 últimos caracteres. O valor claro só sai em `POST /admin/users/:id/reveal` (logado sem ele,
  com motivo e limite por admin).
- Rotas que mudam algo ou revelam dado (`points`, `receipt`, `reveal`, `ban`, `release-cpf`,
  `devices/.../unban`, `password-reset`) exigem `reason` não vazia de 1 a 500 caracteres via
  `AdminActionsService.requireReason`, respondendo `400 invalid_body` com `fields: ["reason"]` sem
  ela. `view_user` e `view_load` são registradas sem motivo.
- Ações nunca guardam valor claro, senha, token, foto nem coordenada no registro; só identificadores,
  motivo, contadores e metadados (o `after` de `view_points` diz se veio de pontos, resumo ou nada; o de
  `search_users` guarda só o sha256 da consulta normalizada).
- O `send_password_reset` é gravado antes do envio, como intenção: se o envio for limitado (`429`) ou
  falhar, o registro permanece e nenhum outro é criado.
- Senha nunca é revelada nem definida pelo painel: o reset só dispara o mesmo e-mail do app. O painel
  só move dinheiro por pedido com dois aprovadores (abaixo) e não desbloqueia conta; aparelho bloqueado tem o desbloqueio
  auditado próprio. A única ação sobre CPF é `release-cpf`, que apaga o perfil de pagamento de uma
  conta de motorista sem saque pago ou em andamento para outra pessoa cadastrar o mesmo CPF; o CPF não entra no
  registro.

## Pedidos de dinheiro

Parte 28 ([0043](../decisions/0043-support-admin-approval.md)). Toda ação de dinheiro é um pedido em
`money_requests` (só de inclusão, migration 0045): `reward_hold_decision` (liberar ou reter um prêmio em análise),
`pix_refund` (devolver por inteiro um pagamento `late`, `duplicate` ou `amount_mismatch`), `credit_refund` (devolver
por Pix o crédito de uma carga cancelada ou com código vencido), `reserve_payout` (R$ 0,01 a R$ 100 do fundo de
reserva para um motorista ou embarcador) e `outcome_correction` (uma carga não comprovada há até 90 dias passa a
pagar o prêmio, sem mudar a carga).

| Rota                                     | Quem                                          | O que faz                                                                          |
| ---------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `POST /admin/money-requests`             | superadmin                                    | Cria o pedido (`201`); o banco confere o alvo e calcula o valor. Duplicado → `409` |
| `GET /admin/money-requests`              | superadmin                                    | Pendentes primeiro e os 100 mais novos, com e-mails mascarados e `superadminCount` |
| `POST /admin/money-requests/:id/approve` | outro superadmin                              | Aprova e executa na mesma transação                                                |
| `POST /admin/money-requests/:id/execute` | o autor, com um só superadmin, depois de 24 h | Executa                                                                            |
| `POST /admin/money-requests/:id/reject`  | outro superadmin, com motivo                  | Recusa                                                                             |
| `POST /admin/money-requests/:id/cancel`  | qualquer superadmin, com motivo               | Cancela                                                                            |

- **O banco decide.** Gatilhos em `money_requests` exigem autor e decisor superadmins ativos, recusam autoaprovação
  (`money_request_self_approval`), execução antes de `not_before` (`money_request_too_early`) ou depois de 7 dias,
  e conferem o alvo de novo na execução, com as linhas travadas na ordem carga → cobrança → carteira
  (`money_request_invalid_target`). Só a passagem de `pending` para outro estado, uma vez, muda a linha.
- **O banco escreve o efeito** quando o pedido vira `executed`: `reward_hold_decisions` (e `reward_forfeit` na
  carteira ao reter), `reserve_credit` na carteira ou no crédito com o negativo `payout` no fundo, `refunded` no
  crédito, `load_outcome_corrections` com `reward_correction` (+R$ 7 com a carência normal) e a reserva da carga. Os
  kinds novos só entram por um pedido executado.
- **Devolução no provedor.** Para `pix_refund` e `credit_refund`, o serviço chama
  `PixProvider.refundPayment(endToEndId, amountCents, refundId = id do pedido)` dentro da transação e grava a linha
  `support` em `pix_charge_reversals` (com `payment_end_to_end_id` e `money_request_id`); um gatilho adiado recusa o
  commit de uma devolução executada sem essa linha. Recusa do provedor: pedido `failed` (`provider_refused`). Sem
  resposta: nada gravado, o pedido continua `pending` e a nova tentativa usa o mesmo `refundId` e valor. As duas
  respondem `502 provider_unavailable`. O valor da devolução de crédito é fixado ao pedir e limitado ao que o Pix
  aplicado da carga pagou menos o que já voltou.
- **Vencimento.** Uma rotina diária marca `expired` os pedidos pendentes há 7 dias.
- **Registro.** Cada transição grava `money_request_create`, `money_request_approve`, `money_request_reject`,
  `money_request_cancel` ou `money_request_execute` com `target_type = 'money_request'`; o `before`/`after` guarda só
  id, kind, estado, valor e ids do alvo, nunca a mensagem ao motorista, e-mail, CPF ou chave Pix.
- **Painel.** A página "Pedidos de dinheiro" lista e decide os pedidos; os botões de pedido ficam no detalhe da
  carga ("Decidir análise", "Devolver este Pix", "Devolver crédito por Pix", "Corrigir: entrega comprovada") e no da
  conta ("Pagar do fundo de reserva"). O papel `support` não vê nenhum deles.

## Criar um admin

Só pelo servidor, nunca pelo site: a senha entra pela entrada padrão (nunca em argumento), com 10 a 128
caracteres, e o hash usa os mesmos parâmetros Argon2id. O comando não grava `admin_actions` (o primeiro
admin não tem autor) e só escreve no stdout o id e o papel, nunca o e-mail nem a senha.

```bash
read -rs PASS && printf '%s\n' "$PASS" | pnpm --filter @rastreio/api admin:create --email ... --role superadmin; unset PASS
```

O script (`apps/api/src/admin/admin-create.ts`) compila o `shared` e a API e roda `dist/admin/admin-create.js`;
precisa de `DATABASE_URL` (lido do `.env` local ou do ambiente).
