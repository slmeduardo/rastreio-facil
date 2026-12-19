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

## Criar um admin

Só pelo servidor, nunca pelo site: a senha entra pela entrada padrão (nunca em argumento), com 10 a 128
caracteres, e o hash usa os mesmos parâmetros Argon2id. O comando não grava `admin_actions` (o primeiro
admin não tem autor) e só escreve no stdout o id e o papel, nunca o e-mail nem a senha.

```bash
printf '%s\n' 'uma senha longa' | pnpm --filter @rastreio/api admin:create --email suporte@example.com --role superadmin
```

O script (`apps/api/src/admin/admin-create.ts`) compila o `shared` e a API e roda `dist/admin/admin-create.js`;
precisa de `DATABASE_URL` (lido do `.env` local ou do ambiente).
