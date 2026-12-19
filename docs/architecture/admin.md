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
  (`reject_change()`) recusam `UPDATE`, `DELETE` e `TRUNCATE`. `reason` é obrigatório (1 a 500 caracteres)
  nas ações que mudam algo; `AdminActionsService.recordMutation` recusa sem motivo com `400 invalid_body`
  e `fields: ["reason"]`.

## Login (`POST /admin/login` e `POST /admin/login/verify`)

1. `POST /admin/login` `{ email, password }` responde sempre `200 { challengeId }`. E-mail desconhecido
   compara contra o hash fictício (`getDummyHash`); senha errada e admin desativado também criam um desafio
   com `admin_id` nulo e não mandam e-mail. Só senha certa de admin ativo gera um código de 6 dígitos
   (`crypto.randomInt`), grava o hash e manda `adminLoginCodeMail` pelo `Mailer` (assunto "Seu código do
   painel", código só no corpo). Limites: `admin_login_ip` e `admin_login_email` (`429` com `Retry-After`).
2. `POST /admin/login/verify` `{ challengeId, code }` incrementa `attempts` (até 5), compara o hash em
   tempo constante e, se valer, marca `used_at`, cria a sessão e responde `200 { token, admin: { email, role } }`.
   Desafio desconhecido, vencido, usado, de admin desativado ou com tentativas demais responde `401
   invalid_credentials`; limite `admin_verify_ip`.
3. `POST /admin/logout` apaga a linha da sessão (`204`).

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

## Rotas do painel

Todas exigem o cabeçalho `x-admin-session`, exceto `POST /admin/login` e `POST /admin/login/verify`; fora de
`ADMIN_ALLOWED_IPS` qualquer uma responde `404 not_found`. Toda resposta traz `Cache-Control: no-store`.
`support` e `superadmin` podem usar todas, menos `GET /admin/actions` e `POST /admin/users/:id/ban`, que são
só `superadmin` (`403 admin_forbidden` para o outro papel).

| Rota                                               | Papel      | O que faz                                                                                                                                                  | Registro em `admin_actions`                                                          |
| -------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `POST /admin/login`                                | público    | Sempre `200 { challengeId }`; só senha certa de admin ativo manda o código por e-mail.                                                                     | —                                                                                    |
| `POST /admin/login/verify`                         | público    | Troca o desafio e o código por `{ token, admin }`; código vale uma vez e por 10 min.                                                                       | —                                                                                    |
| `POST /admin/logout`                               | qualquer   | Apaga a sessão (`204`).                                                                                                                                    | —                                                                                    |
| `GET /admin/actions`                               | superadmin | As 100 ações mais novas, mais novas primeiro.                                                                                                              | —                                                                                    |
| `GET /admin/users?query=`                          | qualquer   | Busca por e-mail exato (sem diferenciar maiúsculas), id (uuid) ou prefixo de e-mail (3+ caracteres); até 20 contas, mais novas primeiro, e-mail mascarado. | —                                                                                    |
| `GET /admin/users/:id`                             | qualquer   | Conta mascarada com bloqueio, cargas, carteira e saques (motorista), crédito (embarcador), perfil Pix mascarado e alertas de fraude.                       | `view_user` (sem motivo)                                                             |
| `GET /admin/loads/:id`                             | qualquer   | Carga, linha do tempo, cobertura e contagem de pontos (ou resumo), canhoto só com metadados, correções de endereço, partes mascaradas e alertas da carga.  | `view_load` (sem motivo)                                                             |
| `POST /admin/loads/:id/points` `{ reason }`        | qualquer   | Pontos de GPS guardados; sem eles, o resumo de rota. Motivo obrigatório.                                                                                   | `view_points` com motivo (sem coordenadas)                                           |
| `POST /admin/loads/:id/receipt` `{ reason }`       | qualquer   | `{ takenAt, photoBase64 }` como a rota do embarcador; `410 receipt_expired` quando a foto já foi apagada. Motivo obrigatório.                              | `view_receipt` com motivo (sem a foto)                                               |
| `POST /admin/users/:id/reveal` `{ field, reason }` | qualquer   | Valor claro de `email`, `cpf` ou `pixKey`. Motivo obrigatório; limite `admin_reveal_email` de 30 por hora por admin.                                       | `reveal_<field>` com motivo, sem o valor claro                                       |
| `POST /admin/users/:id/ban` `{ reason }`           | superadmin | Chama `BanService.ban`, derruba sessões e recusa login (`403 account_banned`); já bloqueada → `409 already_banned`; excluída → `409 account_unavailable`.  | `ban_user` com motivo, `before { bannedAt: null }` e `after { bannedAt, banReason }` |
| `POST /admin/users/:id/password-reset` `{reason}`  | qualquer   | Manda o link padrão de redefinição pelo caminho normal (com os limites por e-mail e IP); conta excluída ou bloqueada → `409 account_unavailable`.          | `send_password_reset` com motivo                                                     |
| `GET /admin/fraud-flags?kind=`                     | qualquer   | Os 100 alertas mais novos, filtro opcional por `kind`, e-mails das contas envolvidas mascarados.                                                           | —                                                                                    |
| `GET /admin/cash-reconciliations`                  | qualquer   | As 100 conferências de caixa mais novas, mais novas primeiro.                                                                                              | —                                                                                    |

## Mascaramento, motivos e registro

- E-mail: `ed***@gm***.com` (dois caracteres da parte local, dois do primeiro rótulo do domínio e o TLD).
  CPF: `***.456.789-**`. Chave Pix: e-mail como o e-mail, CPF como o CPF, telefone e chave aleatória
  guardam os 4 últimos caracteres. O valor claro só sai em `POST /admin/users/:id/reveal` (logado sem ele,
  com motivo e limite por admin).
- Rotas que mudam algo ou revelam dado (`points`, `receipt`, `reveal`, `ban`, `password-reset`) exigem
  `reason` não vazia de 1 a 500 caracteres via `AdminActionsService.requireReason`, respondendo
  `400 invalid_body` com `fields: ["reason"]` sem ela. `view_user` e `view_load` são registradas sem motivo.
- Ações nunca guardam valor claro, senha, token, foto nem coordenada no registro; só identificadores,
  motivo, contadores e metadados (o `after` de `view_points` diz se veio de pontos, resumo ou nada).
- Senha nunca é revelada nem definida pelo painel: o reset só dispara o mesmo e-mail do app. O painel
  não cria, move ou desbloqueia dinheiro nem desbloqueia conta.

## Criar um admin

Só pelo servidor, nunca pelo site: a senha entra pela entrada padrão (nunca em argumento), com 10 a 128
caracteres, e o hash usa os mesmos parâmetros Argon2id. O comando não grava `admin_actions` (o primeiro
admin não tem autor) e só escreve no stdout o id e o papel, nunca o e-mail nem a senha.

```bash
printf '%s\n' 'uma senha longa' | pnpm --filter @rastreio/api admin:create --email suporte@example.com --role superadmin
```

O script (`apps/api/src/admin/admin-create.ts`) compila o `shared` e a API e roda `dist/admin/admin-create.js`;
precisa de `DATABASE_URL` (lido do `.env` local ou do ambiente).
