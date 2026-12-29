# Autenticação e conta

Como a API cria contas, abre sessões, envia links por e-mail, limita tentativas e exclui contas.
Regras: seções 2.6, 3, 11 e 13 de [business-rules.md](../product/business-rules.md). As telas ficam em
[mobile.md](mobile.md); o que vale para qualquer rota, em [api.md](api.md).

## Sessão: token opaco, sem JWT

**Sessão = token opaco, sem JWT.** 32 bytes aleatórios em base64url (43 caracteres), enviados em
`Authorization: Bearer <token>`. O banco guarda só `sha256(token)` em hex (`sessions.token_hash`,
com check de formato): quem lê o banco não usa as sessões. Revogar é apagar a linha (logout, troca de
senha, exclusão). Header e não cookie: o app nativo não tem cookie e sem cookie não há CSRF.

## Senha: Argon2id do próprio Node

**Senha com Argon2id do próprio Node** (`crypto.argon2`, sem dependência), parâmetros da OWASP
(`m = 19456 KiB, t = 2, p = 1`, sal de 16 bytes, tag de 32), senha em `normalize("NFKC")`. Guardada no
formato PHC (`$argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>`): os parâmetros ficam no hash, então dá
para subir o custo sem invalidar senhas antigas. A verificação recusa, sem calcular, outro algoritmo,
outra versão ou parâmetros acima de `m = 65536, t = 10, p = 4`. Login com e-mail inexistente compara
contra um hash fictício, para o tempo não revelar o e-mail.

## Nome da conta

**Nome (regras 3 e 13; ADRs 0051 e 0056):** `users.name text` aceita nulo (contas anteriores à coluna) e,
quando preenchido, tem de 1 a 60 caracteres (`users_name_length`); vem do `nameSchema`, já sem espaços
nas pontas. O cadastro grava o nome; `GET /auth/me` o devolve (`AuthUser.name`, `null` nas contas antigas)
e `PATCH /auth/me` (`@AnyRole()`, corpo `{ name }` validado por `updateNameRequestSchema`) troca só o nome
da conta da sessão e responde `200 { user }` com `Cache-Control: no-store`; `invalid_body` ou `401
unauthorized`. O nome nunca vai para log nem para corpo de erro, e a exclusão o apaga (`name = null`).

## Avisos por e-mail

**Avisos por e-mail (parte 08):** `users.notify_by_email` nasce `true`; `PATCH
/auth/account/notifications` (`@AnyRole()`, corpo `{ notifyByEmail: boolean }` por
`updateNotificationPreferenceRequestSchema`) troca só a preferência da conta da sessão e responde
`200 AuthUser` com `Cache-Control: no-store`; `invalid_body` ou `401 unauthorized`. A preferência
vale só para os avisos de carga ([notifications.md](notifications.md)); os e-mails de segurança
(senha, verificação, exclusão) saem sempre. A tela Conta mostra "Avisos por e-mail" nos dois papéis
(AC-08.5).

## Senha: mínimo 10 caracteres

**Senha mínima:** cadastro e nova senha exigem 10 caracteres (`PASSWORD_MIN_LENGTH`, ADR 0055); o login
continua sem mínimo, para as senhas antigas de 8 seguirem funcionando.

## Aparelho e versão do app

**Aparelho e versão do app (parte 17):** o app manda em toda requisição, todos opcionais,
`x-installation-id` (UUID v4 sorteado na primeira abertura e guardado no `SecureStore` no celular ou
no `localStorage` no site; no Android e no site some ao reinstalar, no iOS o Keychain sobrevive à
desinstalação e o id pode continuar), `x-app-platform` (`ios`, `android` ou `web`),
`x-app-version` e `x-os-version` (até 32 caracteres de `[0-9A-Za-z.+-]`). Cabeçalho ausente ou fora
do formato é ignorado, nunca recusa a requisição (versões antigas do app); nada de modelo, nome ou
número do aparelho. Os nomes e formatos ficam em `packages/shared/src/device.ts`, os quatro
cabeçalhos estão no CORS (`app-setup.ts`) e `auth/device-info.ts` os lê. `auth/device.service.ts`
grava em `user_devices` (uma linha por conta e aparelho, com plataforma, versões, primeira e última
vez visto), com no máximo 10 instalações vistas nos últimos 90 dias por conta: um id novo além do
teto é ignorado e nenhuma linha antiga é apagada. No cadastro e no login, um único
`INSERT ... SELECT ... WHERE (contagem) < 10 ... ON CONFLICT DO UPDATE` atualiza a linha existente
(sem deixar de atualizar a própria instalação no teto); numa requisição autenticada, o `SessionGuard`
chama `recordOnRequest`, que primeiro faz um `UPDATE` simples só em linhas com `last_seen_at` de mais
de uma hora e só então um `INSERT ... SELECT ... WHERE NOT EXISTS` para a linha faltante, também
respeitando o teto — a linha recente não dispara o gatilho `user_devices_user_active` nem o
`ON CONFLICT`; falha só é logada com `describeError`, nunca recusa a requisição. Aparelho não visto
há 90 dias é apagado pela tarefa diária (`PeriodicTask`), o mesmo prazo dos pontos, e a exclusão da
conta apaga os `user_devices`. O id de instalação não é dado da conta: não é limpo no logout nem na
exclusão (no Android e no site some ao reinstalar; no iOS pode continuar) e fica como exceção no
teste de guarda local.

## Prazos da sessão

**Prazos:** a sessão vale 30 dias desde o último uso (renovada no máximo uma vez por dia) e nunca
mais que 180 dias desde o login. Todo prazo usa **só o relógio do banco** (`now()` com
`make_interval` das constantes de `auth/auth.constants.ts`), nunca o do Node. Testes movem o tempo
pelo banco (`ageSession`), nunca com `vi.useFakeTimers`.

## Login e troca de senha ao mesmo tempo

**Login só cria a sessão se a senha verificada ainda é a atual:** depois do `verifyPassword`, numa
transação curta, `SELECT … WHERE id = $u AND password_hash = $hashLido FOR SHARE` e só então a
sessão; sem linha → `401 invalid_credentials` (conta como falha). O `FOR SHARE` conflita com o
`UPDATE` da troca de senha: um login que verificou a senha antiga durante a troca não fica com sessão
viva. O `refund` e os `clear` do login vêm depois dessa transação.

## E-mail: só ASCII imprimível

**E-mail só em ASCII imprimível** (`emailSchema`), minúsculo e sem espaços. Restrição consciente:
garante que `toLowerCase()` do JS e `lower()` do Postgres concordem. Se um dia for preciso aceitar
e-mails internacionalizados, comparar só no banco (`citext` ou índice único em `lower(email)`) e
tirar a normalização duplicada.

## Versão dos termos

**Termos:** `CURRENT_TERMS_VERSION = "draft"` até o texto ser publicado (plano 0032); a API não sobe
com `NODE_ENV=production` e essa versão.

## Tokens de e-mail

**Tokens de e-mail** (`email_tokens`; `auth/email-token.service.ts`): mesmo token das sessões (32
bytes em base64url, `auth/session-token.ts`), guardado só como `sha256` hex (check de formato). Um
propósito por linha (`password_reset`, `email_verification`), prazo em `EMAIL_TOKEN_TTL_MINUTES`
pelo relógio do banco (60 min e 48 h, `[A CONFIRMAR]`).

**Até 3 válidos por usuário e propósito**
(`EMAIL_TOKEN_MAX_VALID`): pedir de novo não derruba o link que a pessoa já tem. O `issue` trava a
linha do usuário (`FOR NO KEY UPDATE`), apaga os vencidos e os que passariam do teto, e insere. O uso
é um `DELETE … RETURNING` (numa corrida, só um pedido recebe a linha) que em seguida apaga **todos**
os tokens do usuário e propósito; não há `used_at`, então "link já usado" e "link inválido" dão a
mesma resposta (`400 invalid_token`). Testes movem o prazo pelo banco (`ageEmailToken`). O
**expurgo** dos vencidos (`purgeExpired`, índice `email_tokens_expires_idx`) roda no boot e a cada
hora (`EMAIL_TOKEN_PURGE_EVERY_MS`), no mesmo `PeriodicTask` do `auth_throttles` (regra 13: nenhuma
linha morta guardada).

**Exclusão de conta (plano 0008):** apaga os `email_tokens` do usuário
**antes** de `sessions`; as confirmações por link (`UPDATE users` da nova senha e da verificação)
filtram `deleted_at IS NULL` (sem linha → `400 invalid_token`), e o `issue` também (conta excluída
→ devolve `null`, sem token e sem e-mail; o pedido continua `202`).

**Contrato de troca de e-mail** (não existe no
MVP): o token de verificação não guarda o endereço, então quem implementar a troca apaga os
`email_tokens` de `email_verification` do usuário e zera `email_verified_at` **na mesma transação**
que muda o e-mail; senão um link mandado ao endereço antigo verificaria o novo.

## Link com o token no fragmento

**Link com o token no fragmento:** `<APP_URL><caminho>#token=<token>` (`mail/app-link.ts`). O
formato tem uma casa só, no `shared` (`links.ts`, texto puro, sem `URL`, porque também roda no
React Native): `linkFragment(token)` escreve o fragmento e `readLinkFragment(hash)` o lê (o
primeiro `token=`; vazio ou ausente → `null`; `%` inválido → o texto cru). Os caminhos
(`RESET_PASSWORD_PATH`, `VERIFY_EMAIL_PATH`) também: `buildAppLink(appUrl, path: LinkTokenPath,
token)` só aceita um caminho de `LINK_TOKEN_PATHS`, então nenhum link com token cai num caminho
que o app não limpa (0014). O fragmento não vai ao servidor que serve a página, nem ao log dele,
nem ao `Referer`. `APP_URL` é uma origem canônica (`new URL(v).origin === v`), com `https://`
obrigatório em produção; fora dela o padrão é `http://localhost:8081` (`pnpm web`). **Contrato
das telas com token** (`/reset-password` do 0015 e `/verify-email` do 0017; os itens 1 e 3 já
valem desde o 0014, em `src/links/`):

1. ler o `location.hash` uma vez, guardar o token em memória e logo em seguida
   `history.replaceState(null, "", "<caminho>")`, para a URL com o token sair da barra e do
   histórico da aba ("voltar"). O histórico **global** do navegador (e a sincronização dele) pode
   já ter gravado a URL da navegação com o fragmento antes de qualquer JS, e o `replaceState` não a
   apaga: ali a defesa é o token de uso único e com prazo curto;
2. nenhum script de terceiros na rota (analytics, SDK de erro, chat); um SDK de erro global precisa
   de um `beforeSend` que tire o fragmento de toda URL capturada;
3. `Referrer-Policy: no-referrer` (meta tag e header do servidor estático);
4. o `POST` de confirmação só acontece num clique da pessoa (enviar a senha nova, "confirmar
   e-mail"), **nunca** ao carregar a página: um scanner de links que executa JS não gasta o token;
5. depois do `200`/`204`, guardar a sessão devolvida (quando houver) e sair da rota. Exceção:
   `/verify-email` mostra a confirmação na própria página (não há sessão devolvida, e sair mandaria
   quem está sem sessão ao login sem dizer que deu certo); o token já foi esquecido;
6. `/verify-email`: antes do botão "confirmar e-mail", mostrar o aviso "Foi você?" com "Só confirme
   se foi você quem criou uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta
   página." e "Confirmar libera o saque da carteira."; depois do `204`, "E-mail confirmado" com
   "O e-mail deste link foi confirmado. Você já pode voltar.". Nunca mostrar o e-mail da sessão
   aberta (nem mascarado): o link pode ser de outra conta (a tela não tem o papel nem a data do
   cadastro: a confirmação é pública e o token só é lido no `POST`).

## Recuperação de senha

**Recuperação de senha** (`auth/password-reset.service.ts`): `POST /auth/password-reset/request`
responde sempre `202` sem corpo, exista a conta ou não (só quem tem conta recebe o e-mail), e o envio
não é aguardado. `POST /auth/password-reset/confirm` faz, nesta ordem: `findValid` (token inválido →
`hit("reset_confirm_ip")` e `400 invalid_token`, ou `429`, sem calcular hash); hash fora da
transação (`503` mantém o token e não conta); transação que
**começa pelo `UPDATE users`** (senha nova, `email_verified_at = coalesce(…, now())`,
`password_changed_at = now()`), que trava a linha; conta banida (parte 09) ou aparelho bloqueado
(parte 17, pelos cabeçalhos do aparelho lidos no controller) → rollback e `403 account_banned`, sem
mudar a senha, consumir o token ou abrir sessão; `consume` (sem linha → rollback, `hit` e `400`); `DELETE`
de **todas** as sessões, **depois** do `UPDATE`; sessão nova. Depois do commit, `clear` de
`login_email` e `login_email_ip` como melhor esforço (falha só é logada). A resposta é um
`AuthResponse`: quem troca a senha entra na hora, mesmo com o login trancado. `sendResetLink` (sem
limites HTTP) fica para o painel de suporte (regra 12); quem chama pelo painel grava a auditoria.

## Verificação de e-mail

**Verificação de e-mail** (`auth/email-verification.service.ts`, plano 0006): login, cargas e
rastreio são livres sem ela; só o saque a exige (regras 3 e 4.5, plano 0030). `POST
/auth/email-verification/request` é `@Roles("driver")` (só motorista saca), sem corpo, e responde
`202` sem corpo: conta já verificada não conta tentativa nem recebe e-mail; senão
`verify_request_email` (chave = e-mail da sessão) → `issue` → e-mail com papel, data do cadastro
(fuso `America/Sao_Paulo`) e "se não foi você, **não confirme**". `POST
/auth/email-verification/confirm` é `@Public()` (o link abre em qualquer navegador; o token é a
credencial) e responde `204`: `findValid` (inválido → `hit("verify_confirm_ip")` e `400
invalid_token`, ou `429`); transação com `UPDATE users SET email_verified_at = coalesce(…, now())`
(trava a linha; confirmar de novo é idempotente) e `consume` (sem linha → rollback, `hit` e `400`).
Não mexe em sessões nem em tokens de `password_reset`. A confirmação não devolve sessão: o app relê
`/auth/me`. `sendVerificationLink(userId)` (sem limites HTTP) fica para o painel de suporte; quem
chama pelo painel grava a auditoria (regra 12).

## Limite de tentativas

**Limite de tentativas (regra 11)** no Postgres (`auth_throttles`, sem Redis), em
`auth/throttle.service.ts`. Janela fixa por (escopo, chave), aberta na primeira tentativa. Cada
tentativa **consome a vaga antes do hash**, num `UPSERT` atômico só (`INSERT … ON CONFLICT DO
UPDATE`): pedidos simultâneos não passam todos. Passou do limite → `429 too_many_attempts` com
`Retry-After` em segundos, sem calcular hash; a tentativa bloqueada não estende a janela. Escopos e
números (`THROTTLE_RULES` em `auth/auth.constants.ts`, `[A CONFIRMAR]`):

| Escopo                 | Chave             | Limite | Janela | No login certo                          |
| ---------------------- | ----------------- | ------ | ------ | --------------------------------------- |
| `login_ip`             | IP (/64 no IPv6)  | 50     | 15 min | devolve a vaga (só falhas contam)       |
| `login_email_ip`       | e-mail + IP (/64) | 10     | 15 min | zera                                    |
| `login_email`          | e-mail            | 100    | 60 min | zera                                    |
| `signup_ip`            | IP (/64 no IPv6)  | 30     | 60 min | — (todo cadastro conta)                 |
| `reset_request_ip`     | IP (/64 no IPv6)  | 30     | 60 min | — (todo pedido de nova senha conta)     |
| `reset_request_email`  | e-mail            | 3      | 60 min | — (conta exista a conta ou não)         |
| `verify_request_email` | e-mail            | 3      | 60 min | — (todo pedido de conta não verificada) |
| `reset_confirm_ip`     | IP (/64 no IPv6)  | 30     | 60 min | — (só token inválido conta)             |
| `verify_confirm_ip`    | IP (/64 no IPv6)  | 30     | 60 min | — (só token inválido conta)             |
| `delete_account_email` | e-mail da sessão  | 5      | 60 min | — (toda tentativa conta; `409` zera)    |
| `export_account_email` | e-mail da conta   | 5      | 60 min | — (toda exportação conta)               |

Ordem no login: corpo válido (pipe) → `login_ip` → `login_email_ip` → `login_email` → hash; um `429`
não consome os escopos seguintes e devolve os anteriores (insistir num e-mail bloqueado não tranca
o IP). Tentativas em andamento contam no `login_ip` até o resultado: numa rajada simultânea perto do
limite, um login certo pode levar `429` e o `Retry-After` exagerar a espera. No cadastro: `signup_ip` → termos → hash. No pedido de
nova senha: `reset_request_ip` → `reset_request_email` (chave com o e-mail já normalizado pelo pipe).
A ordem com devolução fica em `ThrottleService.hitAll(escopos, sujeito)`. Os escopos de pedido são
independentes: a mesma caixa recebe até 3 e-mails de nova senha **e** 3 de verificação por hora.

**Nas confirmações por link só token inválido conta:** o `findValid` vem primeiro e só um `null` (ou
a perda da corrida no `consume`) chama `hit`; um token válido nunca leva `429`, então quem divide o
IP (CGNAT) com alguém insistindo ainda troca a senha e confirma o e-mail. O token tem 256 bits: o
limite não reduz carga (cada token inválido ainda faz o `SELECT` e o `UPSERT` do `hit`); só sinaliza
o abuso com `429` e `Retry-After`. Um escopo por rota, para reabrir um link de verificação
usado não gastar a vaga da nova senha. Token fora do formato é `400 invalid_body` no pipe e não conta. A chave é
`HMAC-SHA256(THROTTLE_KEY_SECRET, escopo + "\0" + valor)` em hex (`auth/throttle-key.ts`): o banco
não guarda e-mail nem IP, e sem o segredo nada se reverte (um `sha256` puro do IPv4 se reverte em
segundos). IPv6 conta pelo /64; `::ffff:a.b.c.d` vira o IPv4; o que não é IP cai num balde fixo
`invalid` (logado sem o valor). Girar o segredo é trocar o valor: os contadores recomeçam. Sem
`THROTTLE_KEY_SECRET` fora de produção, a API usa um segredo aleatório por processo e avisa uma vez
no log; em produção ele é obrigatório. `refund` devolve uma vaga (sucesso no `login_ip`, `503` e escopos anteriores a um `429`);
`clear` apaga a linha. O **expurgo** das linhas vencidas roda no boot (`onModuleInit`) e a cada 10
min, com `PeriodicTask` (`common/periodic-task.ts`: `setInterval(...).unref()`, pula um ciclo se o
anterior ainda roda, loga falha só com `describeError`, parado e aguardado no
`beforeApplicationShutdown`): o relógio do Node só **agenda**; todo prazo continua no relógio do
banco.

## Teto do hash por processo

**Teto do hash por processo:** `hashLimiter` (`auth/password.ts`), semáforo de 2 hashes simultâneos
com fila de 16 (o libuv tem 4 threads, que também servem DNS e `fs`). Fila cheia →
`CapacityExceededError` → `503 service_unavailable` com `Retry-After: 1`, **sem log** (descarte de
carga esperado) e **sem gastar tentativa** (o login, o cadastro e a exclusão de conta devolvem as
vagas que consumiram, com `refundOnCapacity` de `auth/refund-on-capacity.ts`).
Subir o teto depende de `UV_THREADPOOL_SIZE` no ambiente do processo (deploy).

## Exportar os dados da conta

**Exportação (`GET /auth/account/export`, regra 13; `auth/account-export.service.ts`):** `@AnyRole()`,
`Cache-Control: no-store`, `200 AccountExport` (validado por `accountExportSchema` no `shared`) com
os dados da própria conta: conta (sem hash de senha, sessões ou tokens, com a preferência
`notifyByEmail`), aceites de termos e consentimentos de rastreio (parte 22: o embarcador nunca leva o
consentimento de rastreio do motorista; o motorista só leva os consentimentos das cargas que dirigiu
até o fim, isto é, aquelas em que ele é o `loads.driver_id`), cargas com endereços, correções,
canhoto só com hora/lugar/`photoDeletedAt`
(nunca a foto) e, para o papel: o embarcador leva as próprias cargas, cobranças Pix e créditos; o
motorista leva as cargas em que foi motorista (`loads.driver_id` ou `load_codes.used_by`, o que mantém
cargas antigas depois de uma troca só para quem usou o código), carteira, saques e os pontos ainda
guardados dessas cargas; os dois papéis levam os aparelhos da própria conta (`devices`, com o id de
instalação completo). Uma carga de que o motorista foi liberado (código `revoked` por `shipper` ou
`idle`, sem ele ter voltado a dirigi-la até o fim) traz só `{ id, linkedAt, releasedAt }`, sem
endereços, correções, status, horários, preço, canhoto ou pontos (parte 22). Nunca traz nome, e-mail ou
id de outra conta além dos ids de carga. Limite: 5 por hora por conta no `auth_throttles`
(`export_account_email`, chave e-mail) → `429 too_many_attempts` com `Retry-After`; a exclusão de
conta limpa esse contador junto com os demais de e-mail.

## Bloqueio de conta e CPF

**Bloqueio de conta** (parte 09; regra 11): `users.banned_at` e `users.ban_reason` (1 a 500 caracteres, os dois
nulos ou os dois preenchidos, `users_ban_complete` e `users_ban_reason_length`). Depois de bloqueada, a conta não
volta: o gatilho `users_ban_immutable` (`drizzle/0035_bans_and_fraud_flags.sql`) recusa limpar ou mudar
`banned_at`/`ban_reason` (um desbloqueio futuro pede fluxo próprio no suporte). O serviço interno
`auth/ban.service.ts` (`ban(userId, reason)`, sem rota HTTP; o painel da parte 12 chama e registra a auditoria)
não loga o motivo nem o CPF: numa transação, trava a linha de `users` (`FOR UPDATE`), grava `banned_at` pelo
relógio do banco e o motivo, apaga **todas** as `sessions` do usuário e, se ele já tiver
`driver_payout_profiles` e já tiver **saque pago** (parte 22), grava
`HMAC-SHA256(CPF_HASH_SECRET, "cpf\0" + cpf)` em `banned_cpfs` (só o hash, nunca o CPF; segredo
próprio, separado de `THROTTLE_KEY_SECRET` — girar `CPF_HASH_SECRET` sem recalcular os hashes invalida os
hashes guardados). Sem saque pago o CPF não é banido: pode ter sido cadastrado por engano em outra
conta, e o superadmin libera o perfil pelo painel (`release-cpf`, que apaga o perfil e responde
`409 cpf_has_withdrawals` se houve saque pago ou em andamento; ver [admin.md](admin.md)). Na mesma transação, os aparelhos vistos na conta nos últimos 90 dias entram em
`banned_installations` (id de instalação e `source_user_id`) num único `INSERT ... SELECT ... ON
CONFLICT DO NOTHING`, sem parâmetros por linha; não há índice único em `installation_id`, então um
bloqueio posterior a um desbloqueio insere uma nova linha. Repetir o bloqueio
de uma conta já bloqueada não muda nada; conta excluída ou inexistente é recusada. `banned_cpfs`,
`banned_installations` e `installation_ban_lifts` são só de inclusão
(gatilhos recusam mudar, apagar e `TRUNCATE`) e ficam apontando para o pseudônimo depois da exclusão.
Um aparelho está bloqueado quando o banimento mais novo é posterior ao último desbloqueio (ou não há
desbloqueio); o superadmin desbloqueia com motivo pela rota do painel, que grava
`installation_ban_lifts` e `admin_actions` na mesma transação ([admin.md](admin.md)). Cadastro,
login ou confirmação de nova senha de um aparelho bloqueado responde `403 account_banned`; no login
e na confirmação de senha a senha é conferida primeiro (senha errada ou e-mail desconhecido continua
`401 invalid_credentials`), e no cadastro a recusa vem antes de olhar o e-mail (um e-mail já
cadastrado também recebe `403 account_banned`, nunca `email_taken`). Um aparelho de outra pessoa
continua entrando.

**Login de conta bloqueada:** a senha é conferida primeiro e só então `403 account_banned`; senha errada (e
e-mail inexistente ou excluído) continua `401 invalid_credentials`, para a resposta não revelar quais e-mails
existem a quem não sabe a senha. A confirmação de nova senha também responde `403 account_banned` para conta
bloqueada, sem mudar a senha nem criar sessão. O login também relê `banned_at` sob `FOR SHARE` na transação que
cria a sessão, então um bloqueio concorrente vence. As sessões já apagadas deixam o token antigo em `401
unauthorized`; se uma sessão ainda existir para conta bloqueada (corrida ou defesa), o `SessionGuard` responde
`403 account_banned` sem renovar. **Saque:** `WalletService` relê `banned_at` sob trava (`403 account_banned`) e recusa CPF em `banned_cpfs`
tanto ao criar/alterar o perfil de recebimento (`POST /driver/wallet/pix-key`) quanto no saque
(`409 cpf_banned`); ver [payments.md](payments.md). Os textos do app são "Este acesso está bloqueado.
Se acha que é um engano, fale com o suporte." (vale para conta e aparelho bloqueados) e "Este CPF não
pode receber saques. Fale com o suporte.".

## Exclusão de conta

**Exclusão de conta** (`auth/account-deletion.service.ts`, plano 0008; regras 3 e 13). `POST
/auth/account/delete` (`@AnyRole()`; `POST` e não `DELETE`, porque a senha vai num corpo JSON)
com `{ password }` (regras do login). Respostas: `204` sem corpo; `401 unauthorized` (sem sessão,
ou conta já excluída por outro pedido); `403 invalid_credentials` (senha errada ou trocada durante
o pedido; `403` e não `401`, para o app não deslogar quem errou a senha); `409 active_load` com
`loadStatus`; `429` com `Retry-After`; `503` sem gastar tentativa. Ordem: `delete_account_email`
→ hash lido fora da transação → `verifyPassword` → transação que **começa por `users`** (`SELECT …
FOR UPDATE` com `deleted_at IS NULL` e o mesmo hash; o e-mail usado depois é o lido aqui) →
`findBlocker` → `DELETE email_tokens` → `DELETE sessions` (todas) → `DELETE user_devices` → `anonymize`. Depois do commit,
melhor esforço: log `account deleted <uuid>` (só o id), `clear` dos escopos com e-mail e aviso por
e-mail (só a **data**, sem link, com `SUPPORT_EMAIL`). `anonymize` e `findBlocker` são públicos
(painel do suporte, planos de dinheiro e testes); a restauração de backup usa as funções comuns
`findDeletionBlocker` e `eraseAccountLocked`, não o serviço.

- **No banco:** a linha de `users` fica, **pseudonimizada** (não anonimizada: cargas e aceites
  continuam ligados ao `id`): `name = null`, `email = 'deleted-<id>@invalid'` (TLD reservado; libera o e-mail
  para um cadastro novo), `password_hash = '!'` (nunca confere), datas de verificação e de troca de
  senha nulas e `deleted_at`. O check `users_deleted_anonymized` exige isso; o trigger
  `users_deleted_final` recusa qualquer `UPDATE` em linha excluída (`DELETE` continua permitido,
  rotina do 0031); a função `assert_user_active('<coluna>')` (`BEFORE INSERT` em `sessions` e
  `email_tokens`) recusa vínculo novo com conta excluída. Ela lê a linha com `FOR SHARE`: conflita
  com o `FOR UPDATE` da exclusão, espera o commit e relê a versão nova (uma leitura simples veria a
  versão antiga, e a FK, que não conflita com o `UPDATE`, deixaria a sessão nascer).
- **Fluxos existentes ignoram conta excluída:** login (cai no hash fictício), `SessionService.find`,
  pedido de nova senha, `sendResetLink`, `sendVerificationLink` e o `issue` (sem `throw`), e os
  `UPDATE` das confirmações por link.
- **Carga ativa bloqueia** (`ACTIVE_LOAD_STATUSES_BY_ROLE`): embarcador com carga
  `awaiting_payment`, `paid`, `linked` ou `tracking`; motorista com `linked` ou `tracking`. `closed`
  e `payment_expired` não bloqueiam, e a carga fica como está. A tela do 0018 mostra, por papel e
  `loadStatus`, a ação no próprio app e o prazo máximo (tabela da decisão 7 do plano 0008).
- **Contrato da tela (0018):** rota `/delete-account` no `(app)`, aberta pelo link "Excluir conta"
  (vermelho, o último da Minha conta). Antes do campo de senha, dizer o que é apagado (e-mail,
  senha, acesso em todos os aparelhos), o que fica (cargas e registros financeiros, ligados a um
  identificador interno e não ao e-mail, pelo prazo da lei), que não dá para desfazer, que o
  e-mail fica livre e que chega um e-mail de aviso (`DELETION_NOTICE_LINES`). `403` → "Senha
  incorreta."; `409` → `activeLoadMessage(role, loadStatus)`
  (`features/account/active-load-message.ts`: por papel e status, a ação que destrava e o prazo);
  `429` → "tente de novo em N minutos"; `401` → o texto neutro (o store decide a sessão); rede ou
  resposta inesperada (timeout de 15 s, `502` de proxy) → "Não foi possível confirmar a
  exclusão…" e `requestRefresh()` (a exclusão pode ter acontecido: o `401` do `/auth/me` encerra
  a sessão). `204` → `endDeletedAccount(scope)` do store, sem chamar `/auth/logout`: lê a sessão
  guardada **antes** de limpar; se a conta atual é a excluída e a sessão guardada é de outro
  `user.id` (outra aba entrou em B e esta ainda não releu), não limpa nada e a releitura adota B;
  senão limpa o escopo `account` (`clearAccountData()`: sessão, dono dos dados e, a partir do
  0026/0028, a fila de pontos e as fotos do canhoto, com a coleta parada antes; nova tentativa do
  cleaner `session`, como no logout) **antes** do `signedOut` com o aviso `account_deleted` ("Sua
  conta foi excluída.", tom `info`). Um `session_expired` do mesmo token (um `401` concorrente
  chegou antes) é promovido a `account_deleted` e o escopo `account` é limpo; depois de um
  `logout` ou com outra conta, nada. As outras abas na mesma conta saem pela chave vazia
  (releitura, passo 3), sem aviso.
- **Contrato de dinheiro (0019 a 0022, 0025, 0030):** Pix atrasado ou duplicado de conta excluída é
  **devolvido** pelo Pix e registrado como lançamento próprio, nunca vira crédito; a cobrança vence
  com os 30 min da carga. Crédito do embarcador > 0 não bloqueia, mas exige
  `acknowledgeBalanceLoss: true` no corpo (senão `409 balance_not_acknowledged`) e vira perda
  registrada. Saque em andamento bloqueia (`409 withdrawal_pending`); saldo da carteira > 0 também bloqueia
  (`409 wallet_balance` com `availableCents`, `pendingCents` e `releasesAt`; parte 27, ADR 0058): o motorista faz o
  saque de encerramento (`purpose: "account_closing"`, saldo inteiro, sem mínimo) e depois exclui. Nenhum aceite
  pula esse bloqueio; o `deletions:replay` da parte 18 ainda zera um saldo restaurado de backup. CPF e banimento precisam sobreviver à exclusão (regra 11): quem
  criar a coluna declara o que guarda (por exemplo, HMAC do CPF) e a linha no inventário.
- **Contrato de escrita em nome de um usuário:** toda tabela nova com FK para `users` que cria
  vínculo ativo ganha um trigger `assert_user_active('<coluna>')` na migration do plano que a escreve
  pela primeira vez (`loads.shipper_id` e `shipper_credit_entries.shipper_id`, feitos no
  0019; `loads.driver_id` e `load_codes.used_by` no 0025;
  saque e carteira no 0030). O serviço responde certo antes: a transação começa por `SELECT id FROM
  users WHERE id = $u AND deleted_at IS NULL FOR SHARE` (sem linha → `401`); o trigger é a rede de
  segurança.
- **Inventário** (o que acontece com cada dado pessoal; base legal pela LGPD, art. 7 e 16; prazos
  `[A CONFIRMAR]` na consulta jurídica e contábil):

  | Dado                                                                                                             | Na exclusão                                                                                                                                                                                                                                                                                                                                                                                                                            | Base legal                                      | Prazo                                                                                                                   | Dono                      |
  | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- |
  | `users.name`                                                                                                     | `NULL`                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | apagado na hora                                                                                                         | 0051                      |
  | `users.email`                                                                                                    | `deleted-<id>@invalid`                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | apagado na hora                                                                                                         | 0008                      |
  | `users.password_hash`                                                                                            | `'!'` (nunca confere)                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                               | apagado na hora                                                                                                         | 0008                      |
  | `users.email_verified_at`, `password_changed_at`                                                                 | `NULL`                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | apagado na hora                                                                                                         | 0008                      |
  | `users.id`, `role`, `created_at`, `updated_at`, `deleted_at`                                                     | mantidos (pseudônimo)                                                                                                                                                                                                                                                                                                                                                                                                                  | art. 16 I e art. 7 VI                           | até não haver FK apontando (0031)                                                                                       | 0008 / 0031               |
  | `sessions`, `email_tokens`                                                                                       | apagados (`email_tokens` antes)                                                                                                                                                                                                                                                                                                                                                                                                        | —                                               | apagados na hora                                                                                                        | 0008                      |
  | `terms_acceptances`                                                                                              | mantidos                                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 VI (prova do aceite)                     | 5 anos depois da exclusão `[A CONFIRMAR]`                                                                               | 0003 / 0031               |
  | `auth_throttles` com e-mail na chave (9 escopos)                                                                 | `clear` depois do commit                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 IX                                       | apagado na hora (exceção: pedido de verificação em voo, até a janela)                                                   | 0008                      |
  | `auth_throttles` por IP e `login_email_ip` de outros IPs                                                         | sem e-mail em claro (HMAC)                                                                                                                                                                                                                                                                                                                                                                                                             | art. 7 IX                                       | janela + 10 min (expurgo)                                                                                               | 0004                      |
  | `loads` (endereços, consentimento), `load_codes`                                                                 | mantidos apontando para o pseudônimo                                                                                                                                                                                                                                                                                                                                                                                                   | art. 16 I (serviço pago, nota fiscal)           | 5 anos depois do fim da carga `[A CONFIRMAR]`; depois, endereços apagados e coordenadas com 2 casas, ou a carga apagada | 0021 / 0031               |
  | `tracking_points`                                                                                                | mantidos                                                                                                                                                                                                                                                                                                                                                                                                                               | art. 7 VI (contestação da cobertura)            | 90 dias (6.3)                                                                                                           | 0027 / 0031               |
  | `delivery_receipts` e a foto do canhoto                                                                          | mantidos apontando para o pseudônimo; a foto sai do armazenamento 90 dias depois do fim da carga e a linha fica com hora, lugar, tamanho e `photo_deleted_at` (`delivery_receipts_immutable` só deixa marcar uma vez depois do prazo)                                                                                                                                                                                                  | art. 7 VI (prova da entrega)                    | 90 dias para a foto (regra 13); a linha fica enquanto a carga existir                                                   | 0031 / 0033               |
  | `pix_charges` (valores, prazos, ids do provedor)                                                                 | mantidos (registro financeiro, sem dado pessoal)                                                                                                                                                                                                                                                                                                                                                                                       | art. 16 I (nota fiscal, contestação)            | 5 anos depois do pagamento ou do vencimento `[A CONFIRMAR]` (`financial_retention()`, travas)                           | 0019 / 0031               |
  | `pix_payments`, `pix_charge_reversals` (ids da transação, valores)                                               | mantidos (registro financeiro, sem dado do pagador)                                                                                                                                                                                                                                                                                                                                                                                    | art. 16 I                                       | 5 anos `[A CONFIRMAR]` (travas)                                                                                         | 0022 / 0031               |
  | `shipper_credit_entries`, `shipper_credit_balances`                                                              | mantidos apontando para o pseudônimo; saldo > 0 exige o aceite do 0025 e vira o lançamento `account_deleted_forfeit`                                                                                                                                                                                                                                                                                                                   | art. 16 I                                       | 5 anos depois do último lançamento, livro inteiro e saldo zero `[A CONFIRMAR]`                                          | 0019 / 0025 / 0031        |
  | `driver_payout_profiles` (CPF, chave Pix), `withdrawals`, `driver_wallet_entries`                                | saque em andamento bloqueia; saldo > 0 bloqueia até o saque de encerramento (parte 27; só o replay da parte 18 ainda grava `account_deleted_forfeit`); CPF e chave apagados, mas depois de um saque pago o CPF fica (sem a chave); saques e livro mantidos                                                                                                                                                                             | art. 7 II (registro financeiro) `[A CONFIRMAR]` | 5 anos `[A CONFIRMAR]`; expurgo ainda não existe                                                                        | 0030                      |
  | `users.banned_at`, `users.ban_reason`                                                                            | mantidos; a conta bloqueada não entra nem saca, e o motivo do bloqueio fica para o suporte                                                                                                                                                                                                                                                                                                                                             | art. 7 II e VI                                  | 5 anos `[A CONFIRMAR]`                                                                                                  | parte 09                  |
  | `banned_cpfs` (HMAC do CPF), `fraud_flags` (sinais, sem coordenadas; `shared_device` só com HMAC e id encurtado) | mantidos apontando para o pseudônimo; só de inclusão                                                                                                                                                                                                                                                                                                                                                                                   | art. 7 VI e art. 16 I                           | 5 anos `[A CONFIRMAR]`                                                                                                  | parte 09                  |
  | `users.notify_by_email`                                                                                          | mantido (preferência sem dado pessoal)                                                                                                                                                                                                                                                                                                                                                                                                 | —                                               | junto com a conta                                                                                                       | 08                        |
  | `notification_outbox` (destinatário, tipo e chave única)                                                         | linhas mantidas apontando para o pseudônimo; o envio pula conta excluída; a limpeza diária apaga enviadas e falhadas com 30 dias                                                                                                                                                                                                                                                                                                       | art. 7 VI                                       | até 30 dias depois de enviada ou falhada                                                                                | 0040                      |
  | `user_devices` (id de instalação, plataforma, versões, primeira e última vez)                                    | apagados na hora (e pela tarefa diária após 90 dias sem uso)                                                                                                                                                                                                                                                                                                                                                                           | art. 7 VI (suporte e antifraude)                | 90 dias desde a última vez visto                                                                                        | 0043                      |
  | `banned_installations` (id de instalação de conta banida)                                                        | mantidos apontando para o pseudônimo; só de inclusão (um banimento posterior a um desbloqueio insere nova linha)                                                                                                                                                                                                                                                                                                                       | art. 7 VI e art. 16 I                           | 5 anos `[A CONFIRMAR]`                                                                                                  | 0043                      |
  | `installation_ban_lifts` (id de instalação, admin, motivo, data)                                                 | mantidos apontando para o pseudônimo e para o admin; só de inclusão                                                                                                                                                                                                                                                                                                                                                                    | art. 7 VI e art. 16 I                           | 5 anos `[A CONFIRMAR]`                                                                                                  | 0043                      |
  | Provedor de e-mail                                                                                               | nada a apagar hoje; o plano do provedor decide apagar o contato e avisar (art. 18 §6)                                                                                                                                                                                                                                                                                                                                                  | art. 7 V                                        | retenção do provedor                                                                                                    | plano do provedor         |
  | PSP (provedor do Pix), envio                                                                                     | **nada da conta é enviado**: a cobrança leva só `txid`, valor, prazo e a descrição fixa "Rastreio Fácil - carga"                                                                                                                                                                                                                                                                                                                       | art. 16 I (do lado do PSP)                      | retenção do PSP                                                                                                         | 0019 / plano do provedor  |
  | PSP, envio do saque (simulado hoje)                                                                              | chave Pix e CPF do motorista, para pagar e conferir o titular                                                                                                                                                                                                                                                                                                                                                                          | art. 7 V                                        | com o provedor `[A CONFIRMAR]`                                                                                          | 0030                      |
  | PSP → API (webhook e consulta), recebimento                                                                      | nome/CPF do pagador **recebidos e descartados na porta** (o tipo normalizado não tem campo de pagador, 0022), nunca gravados nem logados                                                                                                                                                                                                                                                                                               | —                                               | não gravado                                                                                                             | 0022                      |
  | Aparelho (sessão, dono dos dados, filas offline)                                                                 | no `204`, escopo `account` (sessão, dono, filas), antes do `signedOut`; quando o aparelho não recebe o `204` (resposta perdida, sessão já encerrada por `logout`, outro aparelho da conta), sai por `401` com escopo `credential` e o dono (e, a partir do 0026/0028, a fila e as fotos) fica até o próximo `signIn` de outro `user.id`; o 0026 e o 0028 decidem o destino da fila e das fotos de uma conta excluída em outro aparelho | —                                               | apagado na hora                                                                                                         | 0009 / 0018 / 0026 / 0028 |
  | Logs da API                                                                                                      | nada de e-mail nem senha; fica `account deleted <uuid>`                                                                                                                                                                                                                                                                                                                                                                                | art. 7 II e VI                                  | retenção dos logs ≥ retenção dos backups                                                                                | 0008 / deploy             |
  | Backups                                                                                                          | ficam até o prazo do backup; restaurar reaplica a exclusão                                                                                                                                                                                                                                                                                                                                                                             | art. 7 IX                                       | prazo do backup (deploy)                                                                                                | deploy                    |

  **Regra:** todo plano que cria coluna com dado pessoal, FK para `users` ou envio de dado para
  terceiro acrescenta sua linha a esta tabela **e** ao `ACCOUNT_DELETION_INVENTORY`
  (`auth/account-deletion.inventory.ts`). O `schema.int-spec.ts` compara o mapa com o banco
  (colunas de `users`, FKs para `users` e triggers `assert_user_active` das FKs com `guard: true`):
  item novo falha até ser declarado. **No aparelho**, todo plano que guarda dado da conta acrescenta
  um cleaner a `LOCAL_DATA_CLEANERS` (`apps/mobile/src/features/auth/local-data.ts`), com escopo (e
  `stop` se coleta em segundo plano), e a linha no teste de guarda (`local-data-coverage.test.ts`);
  ver [mobile.md](mobile.md#limpeza-dos-dados-locais). **Restauração de backup:** o comando lê as
  linhas `[AccountDeletionService] account deleted <uuid>` (tirando ANSI antes de casar) do log,
  apaga `email_tokens`, `sessions` e `user_devices`, abre mão dos saldos (imprimindo
  `forfeited_cents=<N>`) e chama o passo comum de exclusão, sem mandar e-mail nem limpar
  contadores. O roteiro é, nesta ordem:
  1. pare o tráfego público (no Fly, `fly scale count 0`) e restaure o backup do provedor;
  2. num cluster novo, rode `apps/api/scripts/db-roles.sql` de novo como o dono e aplique as
     migrations com a imagem atual antes do replay;
  3. concilie com o provedor do Pix todo saque/pagamento feito depois do ponto restaurado, para
     existir no banco antes do replay de verdade (senão `blocked` ou `forfeited_cents` saem
     errados);
  4. exporte os logs da API desde o ponto restaurado para `logs.txt` na máquina do operador;
  5. no commit implantado, com `fly proxy 5432:5432 -a <db-app>` aberto e a `DATABASE_URL` de
     produção do `rastreio_app` exportada explicitamente na shell (nunca `fly ssh console`, que não
     repassa a entrada padrão), rode primeiro o ensaio
     `pnpm --filter @rastreio/api deletions:replay --dry-run < logs.txt` e confira `database=`, que
     `missing` não é o total inteiro e que `ids` não é zero (log vazio sem `--allow-empty` sai com
     código 2); depois rode `pnpm --filter @rastreio/api deletions:replay < logs.txt`, sem
     `--dry-run`;
  6. só então escale a API de volta; contas `blocked` (carga ativa ou saque em andamento no backup)
     não são escritas: o suporte resolve no painel na hora (encerra a carga ou conclui o saque como
     ele de fato terminou) e o replay roda de novo. Nesse intervalo curto essas contas ainda
     conseguem entrar, porque estão ativas no backup restaurado.

  `blocked` ou `failed` fazem o comando sair com código 1 (`failed` mostra só o nome do erro e,
  quando o Postgres informa, `code=<sqlstate>` e `constraint=<nome>`, nunca mensagem, detail ou
  parâmetros). O dono guarda os logs da API por prazo **pelo menos igual ao dos backups**, senão as
  exclusões posteriores ao ponto restaurado se perdem. Ver
  [deploy.md](deploy.md#voltar-atrás-rollback).
