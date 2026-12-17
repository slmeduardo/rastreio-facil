# 0005 — Contas (API): recuperação de senha por e-mail

- **Status:** commitado
- **Branch:** feat/auth-recovery (empilhada sobre `feat/auth-hardening`; o PR aponta para ela até o 0004
  entrar na `main`).
- **Regras:** 3 (recuperação de senha por e-mail; a verificação de e-mail só é exigida para sacar), 11
  (limite de tentativas; antifraude), 12 (o suporte só envia link de redefinição), 2.6 e 13
  (privacidade: o token não fica legível no banco nem no log, nenhum e-mail em log, contrato de
  exclusão do 0003).

## Objetivo

Ainda não há tela (as telas são o **0009**, ver "Divisão"). O que muda é a API:

- **O motorista que esqueceu a senha volta a entrar sozinho, sem suporte.** Ele informa o e-mail e
  recebe um link. Ao abrir o link, define uma senha nova e **já sai logado** naquele aparelho. Não
  precisa fazer login de novo, nem mesmo se alguém estiver tentando trancar o login dele (Em aberto 2
  do 0004).
- **Quem roubou a senha perde o acesso na hora.** A troca derruba **todas** as sessões abertas ("sair
  de todos os aparelhos"), menos a sessão nova que ela mesma devolve. Isso vale também para um login
  com a senha antiga que estava em andamento no instante da troca: ele recebe `401` e não cria sessão.
- **A tela de "esqueci a senha" não revela quem tem conta.** A resposta é sempre `202`, com o mesmo
  corpo vazio, exista ou não a conta. Quem tem conta recebe o e-mail; quem não tem, não recebe nada.
- **Ninguém usa a tela para mandar spam a uma pessoa.** Cada e-mail recebe no máximo 3 pedidos por
  hora, e cada IP, 30 por hora. Passou disso, a resposta é `429` com `Retry-After`, igual ao login.
- **Ninguém derruba o link de outra pessoa pedindo um novo.** Pedir de novo **não** invalida o link
  anterior: podem existir até 3 links válidos ao mesmo tempo (o mesmo número do limite por hora). O link
  vale **uma vez só e por pouco tempo** (60 minutos), e usar qualquer um deles invalida todos os outros.
  Link usado, vencido ou derrubado por outro uso recebe `400 invalid_token`, e o app mostra "link
  inválido ou expirado, peça outro".
- **Trocar a senha pelo link também confirma o e-mail**, porque abrir o link prova que a pessoa recebe
  mensagens nele. Um motorista que recupera a senha já fica pronto para sacar (regra 3). A troca fica
  registrada em `users.password_changed_at`, para que a carteira (0010/0016) possa aplicar uma carência
  antifraude depois de uma troca (regra 11).
- **Para o time:** o envio de e-mail fica atrás de uma interface `Mailer`. Em desenvolvimento, quem
  escolhe `MAIL_TRANSPORT=console` vê o e-mail no log da API, com o link pronto para abrir. Nos testes,
  fica em memória. Não há transporte padrão: sem escolha explícita, a API não sobe. A escolha do
  provedor real fica para depois, e a API se recusa a subir em produção sem ele.

**Como saberemos que deu certo:** os testes do "Plano de testes" passam em `pnpm check` e
`pnpm test:db`: um pedido para uma conta existente gera exatamente um e-mail com o link
`<APP_URL>/reset-password#token=…`, e um pedido para um e-mail sem conta dá o mesmo `202` sem e-mail. A
confirmação devolve uma sessão que funciona, derruba as duas sessões antigas, aceita a senha nova e
recusa a antiga. Ela também entra mesmo com o `login_email` estourado. Um login com a senha antiga
segurado no meio do hash, enquanto a troca acontece, termina em `401` sem sessão. Uma falha no meio da
transação não troca nada e mantém o link válido. O mesmo token usado duas vezes (inclusive em paralelo)
passa uma vez só. O banco guarda só o `sha256` do token.

## Fora de escopo

- **Verificação de e-mail** (`POST /auth/email-verification/request` e `…/confirm`): plano **0006**
  (ver "Divisão"). Este plano já cria a tabela `email_tokens` com os dois propósitos e marca o e-mail
  como verificado na troca de senha.
- **Expurgo agendado de `email_tokens` vencidos e limite de tentativas nas confirmações por token**:
  movidos para o **0006** nesta consolidação (ver "Divisão" e Em aberto 12). Aqui, o `issue` já apaga os
  vencidos do próprio usuário e o uso apaga todos os tokens dele, então a tabela fica limitada a 3 linhas
  por usuário e propósito.
- **CORS e `frameworkErrors`**, vindos do 0004: plano **0007** (ver "Divisão").
- **Provedor de e-mail real** (SES, Postmark, Resend etc.), SPF/DKIM/DMARC e domínio de envio: decisão
  posterior (pré-aprovado), num plano próprio antes do primeiro deploy. Pré-requisito novo no
  `docs/MVP.md`. Uma fila de saída (outbox) com reenvio, se o provedor pedir, também fica para esse
  plano.
- **Tela "esqueci a senha" e tela do link** (`/reset-password` no Expo web): **0009**, com o contrato
  da seção "Divisão". Abrir o link direto no app nativo (universal links / App Links): plano das lojas
  (**0018**).
- **Trocar a senha estando logado** (com a senha atual): não está no MVP (`docs/MVP.md`, bloco 1).
- **Aviso por e-mail de "sua senha foi alterada"**: fica para depois (Em aberto 7).
- **Painel de suporte** (regra 12): plano próprio. Este plano só deixa pronto o
  `PasswordResetService.sendResetLink`, que o painel chama sem passar pelos limites HTTP.
- **Excluir conta:** **0008**. Ele apaga os `email_tokens` e passa a ignorar contas excluídas no pedido
  de nova senha (ver o contrato em "Divisão").

## Divisão

O 0004 deixou para cá quatro blocos: o `Mailer`, a tabela `email_tokens`, a recuperação de senha e a
verificação de e-mail. Somou também os dois blocos que ele próprio adiou: CORS e `frameworkErrors`,
com os testes de `413`/`text/plain`/URL/`414`/`500`. A estimativa era de ~1.080 linhas, mas foi feita
antes de o 0004 crescer 37% na implementação (1.390 → ~1.900). Recontada com os mesmos critérios, a
soma passa de **~1.900 linhas** e mistura três assuntos: **e-mail transacional e recuperação de
acesso**, **um segundo fluxo que reaproveita esse e-mail** e **a superfície HTTP do app** (CORS e erros
do Fastify). O combinado era ~1.300 linhas por PR, então a divisão é esta:

| Plano    | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Estimativa |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **0005** | **Este plano.** Interface `Mailer` com `ConsoleMailer` (só desenvolvimento) e `MemoryMailer` (testes), escolhidos por `createMailer`; `MAIL_TRANSPORT` (sem padrão; recusado em produção pelo `assertDeployable`) e `APP_URL` no env. Tabela `email_tokens` (propósitos `password_reset` e `email_verification`, `sha256` do token, até 3 válidos por usuário e propósito, uso que apaga todos). `users.password_changed_at`. `POST /auth/password-reset/request` (sempre `202`; escopos `reset_request_ip` e `reset_request_email`; `sendResetLink` separado) e `POST /auth/password-reset/confirm` (transação que começa pelo `UPDATE users`, apaga todos os tokens e todas as sessões, marca o e-mail como verificado e devolve `AuthResponse`; `clear` de `login_email`/`login_email_ip` como melhor esforço). Login cria a sessão só se o `password_hash` verificado não mudou. `ThrottleService.hitAll`.                                                                                                                                                    | ~1.520     |
| 0006     | Verificação de e-mail (regra 3). `POST /auth/email-verification/request` (`@AnyRole()`, `202`; se o e-mail já está verificado, não envia nada; escopo `verify_request_email` 3/h, por migration do check) e `POST /auth/email-verification/confirm` (`@Public()`, token no corpo, `204`, `400 invalid_token`), com a mesma ordem da confirmação de senha: `UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $u` primeiro (trava a linha), depois o `consume` do 0005. Usa o `Mailer`, o `EmailTokenService`, o `buildAppLink` e o contrato de tela deste plano. Link `<APP_URL>/verify-email#token=…`, com prazo `[A CONFIRMAR]` de 48 h. Padrão: não enviar no cadastro, só quando a pessoa pedir. **Vindos da consolidação do 0005:** `EmailTokenService.purgeExpired()` agendado no padrão do 0004 (`onModuleInit` + `setInterval(...).unref()` + `beforeApplicationShutdown`, unit com timers falsos), e o escopo `email_token_confirm_ip` (30/h, só falhas contam, devolvido no sucesso e no `503`) nas duas confirmações. | ~450       |
| 0007     | Superfície HTTP do app, vinda do 0004. `configureApp(app, env)` em `app-setup.ts`, usado pelo `main.ts` e pelo `createTestApp`, com CORS: `CORS_ORIGINS` em lista, cada item na forma canônica (`new URL(item).origin === item`, sem barra nem caminho), `*` e `null` recusados, só `https:` em produção. Lista vazia (o padrão; o app nativo não usa CORS) → `enableCors` **não** é chamado. App de teste com `CORS_ORIGINS: []`: sem `access-control-allow-origin` e sem rota `OPTIONS *`. `frameworkErrors` no `createFastifyAdapter`, com `handleFrameworkError(error, request, reply, logger)` exportado: URL malformada (`FST_ERR_BAD_URL`) → `400 bad_request` sem ecoar a URL; `FST_ERR_MAX_PARAM_LENGTH` → `414`; qualquer outro → `500 internal_error` logado só pelo `describeError` (unit com um erro sintético cuja `message` contém a URL; `414` real com parâmetro acima de 100). Testes de integração de `413`, `text/plain` e URL malformada. Pré-requisito "`CORS_ORIGINS` só com `https://`" no `docs/MVP.md`.                                 | ~400       |

**Por que este corte:** cada PR fica num assunto só. A recuperação de senha vem primeiro porque o 0004
depende dela: a sessão devolvida na troca é a resposta ao ataque de bloqueio distribuído (Em aberto 2 do
0004). A verificação é pequena e só fica obrigatória no saque (0016), mas fica logo depois porque usa as
mesmas peças. O 0007 não depende de nenhum dos dois e precisa entrar antes das telas web (0009).

**Estimativa depois das revisões:** a soma da tabela "Arquivos" da versão em rascunho dava ~1.260, e não
~1.190 como estava escrito (erro de soma). Os achados aceitos somam ~260 linhas, quase todas de teste
(corridas com portão, falha no meio da transação, envio rejeitado, `clear` que falha). Para conter o
crescimento, dois blocos coesos com o ciclo de vida dos tokens foram para o 0006 (expurgo agendado e
limite nas confirmações, ~110 linhas). Mesmo assim, o 0005 fica em **~1.520 linhas, ~17% acima do
teto**. O próximo corte coeso seria mover a confirmação inteira (rota, transação, correção do login e
seus testes, ~500 linhas) para o 0006, o que deixaria o 0005 só com o pedido de link. Isso não é
recomendado: o PR entregaria links sem uso e tiraria dele a promessa principal (Em aberto 12).

**Renumeração** (já aplicada em `docs/MVP.md`, "Ordem dos planos"): excluir conta 0006 → **0008**,
telas 0007 → **0009**, Pix 0008 → **0010**, código 0009 → **0011**, rastreio no app 0010 → **0012**,
pontos e mapa 0011 → **0013**, canhoto 0012 → **0014**, fechamento 0013 → **0015**, carteira 0014 →
**0016**, rotinas 0015 → **0017**, termos e lojas 0016 → **0018**. Os planos 0001 a 0004, já
commitados, citam a numeração antiga; vale a tabela do `docs/MVP.md`. Comentários no código com número
de plano são atualizados neste PR (ver "Documentação"). As migrations já commitadas, que citam "0005",
**não** são editadas.

**Contrato de exclusão de conta** (critério do 0003: toda tabela ou coluna com dado pessoal):

| Tabela / coluna                                     | Na exclusão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Plano       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `email_tokens`                                      | **apagados** (`DELETE … WHERE user_id = $1`, na mesma transação da anonimização, **antes** do `DELETE FROM sessions`). Sem isso, um link de nova senha pendente reativaria a conta anonimizada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 0005 / 0008 |
| `users` no pedido e na confirmação de nova senha    | o 0008 acrescenta `deleted_at IS NULL` à busca do usuário em `PasswordResetService.request`, ao `SELECT … FOR NO KEY UPDATE` do `EmailTokenService.issue` (sem linha → nenhum token, nenhum e-mail) e ao `UPDATE users … WHERE id = $u AND deleted_at IS NULL RETURNING id`, que é o **primeiro** comando da transação da confirmação (sem linha → `400 invalid_token` e rollback). Como a anonimização também faz `UPDATE users` na mesma linha, as duas transações se serializam: uma confirmação concorrente com a exclusão ou termina antes (e a exclusão apaga a sessão dela) ou encontra `deleted_at` preenchido. O e-mail anonimizado (`deleted-<id>@invalid`) nunca recebe link. | 0008        |
| `users.password_changed_at`                         | não é dado pessoal por si só (um instante, sem conteúdo). Padrão `[A CONFIRMAR]`: **zerado** (`NULL`) na anonimização, por minimização; a carência antifraude não se aplica a conta excluída (Em aberto 11).                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 0008        |
| `auth_throttles` (`reset_request_email`)            | o 0008 chama `ThrottleService.clear("reset_request_email", …)` com o e-mail da conta, junto com os `clear` de `login_email` e `login_email_ip` que o 0004 já previa.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 0008        |
| `auth_throttles` (`reset_request_ip`)               | sem e-mail; HMAC com segredo; apagado pelo expurgo agendado do 0004 em até janela + 10 min (70 min).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 0004        |
| Mensagens enviadas (`MemoryMailer`/`ConsoleMailer`) | nada fica persistido: `MemoryMailer` vive só no processo de teste, e o `ConsoleMailer` só roda em máquina local, com o destinatário mascarado. O provedor real (plano próprio) decide a retenção do lado dele.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 0005        |

**Contrato da tela do 0009** (`/reset-password`; achado 4 de `security-privacy`). O token no fragmento
só protege se a tela também proteger. O 0009 deve, e a STACK.md registra:

1. ler o `location.hash` uma vez, guardar o token em memória e **logo em seguida** chamar
   `history.replaceState(null, "", "/reset-password")`, para que a URL com o token não fique no
   histórico nem seja sincronizada;
2. **nenhum script de terceiros** nessa rota (analytics, SDK de erro, chat). Se um SDK de erro for
   global no app, ele precisa de um `beforeSend` que remova o fragmento de toda URL capturada;
3. `Referrer-Policy: no-referrer` na página (meta tag e header do servidor estático);
4. o `POST /auth/password-reset/confirm` só acontece quando a pessoa envia a senha nova, **nunca** ao
   carregar a página. Assim, um scanner de links que executa JS não consome o token;
5. depois do `200`, guardar a sessão devolvida e sair da rota.

O mesmo vale para `/verify-email` (0006), exceto o item 4: lá, o botão "confirmar e-mail" também
precisa ser um clique da pessoa.

**Contrato para a carteira (0010/0016)** (achado 5 de `security-privacy`; regra 11): depois de uma troca
de senha por link (`users.password_changed_at` recente), cadastrar ou alterar a chave Pix e sacar ficam
bloqueados por uma carência `[A CONFIRMAR]` de **24 h** (Em aberto 10). O 0010 e o 0016 leem a coluna;
este plano só a grava. Registrado também no `docs/MVP.md` (ver "Documentação").

## Solução

### Decisões de base (e por quê)

1. **Token opaco de 32 bytes, guardado como `sha256` hex** (regra 3; mesmo desenho das sessões no
   STACK.md). A geração e o hash reutilizam `generateSessionToken`/`hashSessionToken`/
   `isWellFormedToken` de `auth/session-token.ts`, e o comentário do módulo passa a dizer que ele serve
   também aos tokens de e-mail. Aqui é `sha256` e não HMAC: o token tem 256 bits aleatórios, então não
   há dicionário para testar. O HMAC com segredo vale para chaves de pouca entropia (e-mail, IP; decisão
   2 do 0004). O banco nunca guarda o token puro (check de formato, como em `sessions`).
2. **Até 3 tokens válidos por usuário e propósito; o uso de um apaga todos** (regra 3, "prazo curto e
   uso único"; achado 2 de `security-privacy`). Um pedido novo **não** substitui o anterior: com
   substituição, qualquer pessoa que soubesse o e-mail mataria o link que a vítima tem em mãos a cada
   ~20 min, e o "peça outro" da vítima cairia no `429`. `EMAIL_TOKEN_MAX_VALID = 3`, o mesmo número do
   `reset_request_email`. O `issue` roda numa transação curta:
   1. `SELECT id FROM users WHERE id = $u FOR NO KEY UPDATE` (serializa pedidos simultâneos da mesma
      conta e também com a confirmação, que começa pelo `UPDATE` da mesma linha; o 0008 acrescenta
      `deleted_at IS NULL`);
   2. apaga os tokens do usuário e propósito que estão vencidos ou que ficariam além dos 2 mais novos
      válidos;
   3. insere o novo.

   Assim, nunca há mais de 3 válidos, e os vencidos do usuário somem no pedido seguinte. O `FOR NO KEY
   UPDATE` faz um login simultâneo (que usa `FOR SHARE`, decisão 13) esperar alguns milissegundos; é
   aceitável.
3. **Uso único = `DELETE … RETURNING`, sem coluna `used_at`.** Isso diverge do rascunho do 0004
   (`used_at` + `UPDATE … WHERE used_at IS NULL`). O `DELETE` é igualmente atômico, e numa corrida só um
   dos pedidos recebe a linha. Ele também guarda menos dado (minimização, 2.6/13) e dispensa o índice
   parcial. O `consume` bem-sucedido apaga em seguida **todos** os tokens do mesmo usuário e propósito. O
   preço: a API não diferencia "link já usado" de "link inválido". O app mostra a mesma mensagem nos dois
   casos, e isso basta (Em aberto 5).
4. **Prazos no relógio do banco** (STACK.md): `expires_at = now() + make_interval(mins => …)` a partir de
   `EMAIL_TOKEN_TTL_MINUTES` em `auth/auth.constants.ts`. São 60 minutos para `password_reset` e 2.880
   (48 h) para `email_verification`, este já usado no 0006. Os dois são `[A CONFIRMAR]` (Em aberto 1).
   Toda validação usa `expires_at > now()` no SQL. Os testes movem o tempo pelo banco
   (`ageEmailToken`).
5. **Confirmação: valida → hash → transação → limpeza** (pré-aprovado: "a troca derruba todas as
   sessões"). Na ordem:
   1. pipe (token bem formado e senha com as regras do cadastro);
   2. `findValid`: `SELECT user_id` do token válido. Se não existir, `400 invalid_token`, sem calcular
      hash, o que impede gastar CPU com tokens inventados;
   3. `hashPassword` (passa pelo `hashLimiter` do 0004). Se der `CapacityExceededError`, a resposta é
      `503` e o **token continua valendo**, porque ainda não foi consumido;
   4. transação, **nesta ordem** (achados 1 e 7 de `security-privacy`):
      1. `UPDATE users SET password_hash = $novo, email_verified_at = coalesce(email_verified_at, now()),
         password_changed_at = now() WHERE id = $u RETURNING …`. É o primeiro comando porque trava a
         linha do usuário: um login em andamento (decisão 13), um `issue` (decisão 2), outra
         confirmação e a exclusão (0008) esperam por ela. Sem linha → `400 invalid_token`;
      2. `consume(tx, { userId, token, purpose })`: `DELETE` do token com `user_id = $u` e
         `expires_at > now()` `RETURNING id`. Se não vier linha (outro pedido o levou, ele venceu ou foi
         apagado pelo uso de outro token da conta durante o hash), lança `400 invalid_token`, a
         transação desfaz o `UPDATE` e o hash se perde. Se vier, apaga os demais tokens do usuário e
         propósito;
      3. `DELETE FROM sessions WHERE user_id = $u`, **depois** do `UPDATE`, para pegar também a sessão
         de um login que fez commit enquanto a confirmação esperava a trava;
      4. `SessionService.create(tx, userId)`;
   5. depois do commit, **melhor esforço** (achado 7 de `testability`): `clear("login_email")` e
      `clear("login_email_ip")` com o e-mail da conta e o IP da requisição (decisão do 0004, achado 2 de
      `security-privacy`). Cada um num `try/catch` que loga só com `describeError`; o `AuthResponse` é
      devolvido mesmo se falharem, porque a senha já mudou e a sessão devolvida é o que importa (decisão
      6).

   O hash fica **fora** da transação: com o semáforo (2 + 16) segurando conexões, a fila esgotaria o pool
   de 10 do `DatabaseService`. Dois tokens diferentes da mesma conta confirmados ao mesmo tempo não
   travam em ciclo (deadlock): os dois começam pelo `UPDATE` da mesma linha, então o segundo espera, e
   depois encontra o seu token já apagado.
6. **A troca devolve uma sessão nova (`AuthResponse`)** (Em aberto 2 do 0004). Mesmo que um ataque
   distribuído mantenha o `login_email` da vítima estourado, quem troca a senha entra na hora pelo
   próprio link. Os `clear` do passo 5.5 ajudam o login nos outros aparelhos, mas não são necessários
   para esse primeiro acesso.
7. **Pedido sempre `202`, corpo vazio** (regra 3; enumeração mitigada como no 0004). Conta inexistente
   faz só o `SELECT`, e conta existente faz a transação curta do `issue` (trava, limpeza, `INSERT`) e o
   envio. O envio **não é aguardado** (decisão 8), então a diferença de tempo fica em três comandos
   curtos. Resíduo aceito: o cadastro já revela a conta pelo `409 email_taken` (Em aberto 3).
8. **Envio fora do caminho da resposta.** `sendResetLink` chama `this.mailer.send(message)` sem `await`
   e trata o erro com `.catch`, que loga só com `describeError` (nunca a mensagem nem o destinatário). O
   `MemoryMailer` grava a mensagem de forma **síncrona**, antes do primeiro `await`, e por isso o teste vê
   o e-mail logo depois da resposta, sem espera. A falha do envio é testada (achado 5 de `testability`):
   sem o `.catch`, o Vitest falha o arquivo pela `unhandledRejection`. Se o provedor real precisar de
   reenvio ou de esperar no shutdown, isso fica para o plano dele (outbox).
9. **Limite de tentativas no pedido** (regra 11; números `[A CONFIRMAR]`, Em aberto 1). Dois escopos
   novos em `THROTTLE_RULES`:

   | Escopo                | Chave            | Limite | Janela | Para quê                                                            |
   | --------------------- | ---------------- | ------ | ------ | ------------------------------------------------------------------- |
   | `reset_request_ip`    | IP (/64 no IPv6) | 30     | 60 min | um IP não varre muitos e-mails (mesmo número do `signup_ip`, CGNAT) |
   | `reset_request_email` | e-mail           | 3      | 60 min | ninguém enche a caixa de uma pessoa, de qualquer número de IPs      |

   A ordem é pipe → `reset_request_ip` → `reset_request_email`, pelo novo `ThrottleService.hitAll`:
   um `429` no segundo escopo devolve o primeiro, como no login. A chave do `reset_request_email` é o
   e-mail **já normalizado pelo pipe** (minúsculo, sem espaços), e há teste disso (achado 6 de
   `testability`). Todo pedido conta, exista a conta ou não, para que o `429` não revele nada. Não há
   hash, então não há `503` aqui.
   **A confirmação não tem escopo neste plano:** um token inventado custa um `SELECT` (sem hash) e tem
   2^256 possibilidades. O escopo `email_token_confirm_ip`, que cobre também a rajada com um token
   válido (achado 6 de `security-privacy`), vai para o 0006, junto com a confirmação de e-mail (Em
   aberto 4).
10. **`Mailer` como classe abstrata, que serve de token de injeção do Nest**, com uma implementação
    escolhida por `MAIL_TRANSPORT`, **sem valor padrão** (achado 3 de `security-privacy`):
    - `console`: `ConsoleMailer` loga assunto e texto pelo `Logger`, com o destinatário **mascarado**
      (`t***@example.com`). **O dado sensível desse log é o token**: o texto contém um link de
      redefinição válido por 60 min, que equivale a uma credencial. Por isso vale só em máquina local,
      e o `ConsoleMailer` emite no construtor um `logger.warn("MAIL_TRANSPORT=console: password reset
      links are written to this log; use only on a local machine")`. É a única exceção consciente à
      regra de log, registrada assim na STACK.md;
    - `memory`: `MemoryMailer`, usado pelo `vitest.integration.config.ts`;
    - ausente ou outro valor: o boot falha (o `.env.example` traz `console`). Assim, um deploy que
      esqueça `NODE_ENV=production` (cujo padrão é `development`) não escreve tokens no agregador de
      logs sem alguém ter pedido;
    - **produção recusa os dois** em `assertDeployable` (achado 4 de `testability`), com "Invalid
      environment: a real mail provider is required in production (MAIL_TRANSPORT)". É uma trava de
      "pronto para deploy", como a dos termos `"draft"`. O plano do provedor acrescenta o valor real e o
      primeiro caso positivo. Até lá, produção já não sobe por causa dos termos, então a trava nova não
      bloqueia nada que hoje funciona.
11. **Link com o token no fragmento** (`<APP_URL>/reset-password#token=<token>`). O fragmento não vai ao
    servidor que serve a página, nem para o log dele, nem no `Referer`. A tela do 0009 segue o contrato
    da seção "Divisão" (`replaceState`, sem scripts de terceiros, `Referrer-Policy: no-referrer`, `POST`
    só no envio). `APP_URL` é uma origem canônica (`new URL(v).origin === v`), com `https:` obrigatório
    em produção e sem valor padrão em produção. Fora dela, o padrão é `http://localhost:8081`
    (`pnpm web`). O link é montado com `new URL(path, APP_URL)`, e o token entra com
    `encodeURIComponent` (o base64url já é seguro; a codificação é só defesa).
12. **Texto do e-mail em pt-BR**, curto e sem dado pessoal além do próprio link:
    - Assunto: "Redefinir sua senha do Rastreio Fácil".
    - Texto: "Recebemos um pedido para criar uma nova senha na sua conta do Rastreio Fácil. Abra o link
      abaixo em até 60 minutos: <link>. Se não foi você, ignore este e-mail: sua senha continua a mesma."
    - O prazo do texto vem da mesma constante do banco. Só texto puro, sem HTML (o provedor real pode
      acrescentar HTML depois).
13. **Login só cria a sessão se a senha verificada ainda é a atual** (achado 1 de `security-privacy`).
    Hoje o `login` lê o usuário, verifica a senha contra o hash lido (dezenas de ms, mais a fila do
    `hashLimiter`) e cria a sessão sem conferir nada. Se a confirmação fizer o commit nesse intervalo, a
    sessão do login nasce depois do `DELETE FROM sessions`, e quem roubou a senha mantém o acesso
    repetindo o login em laço. A correção, em `AuthService.login`: depois do `verifyPassword`, numa
    transação curta, `SELECT id FROM users WHERE id = $u AND password_hash = $hashLido FOR SHARE` e, só
    se vier linha, `SessionService.create(tx, …)`. Sem linha → `401 invalid_credentials`, contado como
    falha (sem `refund` nem `clear`). O `FOR SHARE` conflita com o `UPDATE` da confirmação: se o login
    trava primeiro, a confirmação espera o commit dele e apaga a sessão no passo 5.4.3; se a
    confirmação trava primeiro, o login espera e reavalia o `WHERE` sobre a versão nova, sem linha. O
    `refund("login_ip")` e os `clear` passam para **depois** da transação.
14. **`users.password_changed_at`** (achado 5 de `security-privacy`; regras 3, 4.5 e 11). A troca pelo
    link marca o e-mail como verificado e, portanto, deixa a conta pronta para sacar. Sem registro da
    troca, a carteira não teria como aplicar uma carência antifraude a uma conta tomada pela caixa de
    e-mail. A coluna é `timestamptz` nula, gravada com `now()` no mesmo `UPDATE` da confirmação. Ela é
    criada agora para que as contas recuperadas antes do 0016 já tenham o dado. O uso fica no contrato
    para a carteira (seção "Divisão").
15. **`sendResetLink(user)` separado de `request`** (achado 8 de `security-privacy`; regra 12). O
    `request` faz os limites e a busca e chama `sendResetLink({ id, email })`, que emite o token, monta o
    e-mail e envia. O painel de suporte (plano próprio) reaproveita o método com a própria auditoria,
    sem passar pelos escopos HTTP.

### Banco

Uma migration gerada: `0005_email_tokens.sql` (`pnpm db:generate --name email_tokens`). Ela cria a
tabela, acrescenta `users.password_changed_at` (coluna nula, sem padrão: `ADD COLUMN` só de metadados,
sem reescrever a tabela) e troca o check `auth_throttles_scope_valid` (drop + add, que o drizzle-kit gera
porque o `THROTTLE_SCOPES` muda). A `auth_throttles` é pequena (linhas vivem no máximo ~70 min), então o
`ADD CONSTRAINT` valida na hora, sem `NOT VALID` (STACK.md, "Tabelas grandes" não se aplica). Revisar o
SQL: só esses três blocos.

#### `email_tokens` (3)

| Coluna       | Tipo                                                        |
| ------------ | ----------------------------------------------------------- |
| `id`         | uuid pk, `gen_random_uuid()`                                |
| `user_id`    | uuid not null, FK `users.id` (sem cascade, como `sessions`) |
| `purpose`    | text not null, enum `EMAIL_TOKEN_PURPOSES`                  |
| `token_hash` | text not null; `sha256` hex do token                        |
| `expires_at` | timestamptz not null                                        |
| `created_at` | timestamptz not null default `now()`                        |

| Nome                                 | Regra                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `email_tokens_purpose_valid`         | `purpose in ('password_reset', 'email_verification')` (`inlineParams`)                   |
| `email_tokens_token_hash_format`     | `token_hash ~ '^[0-9a-f]{64}$'` (o token puro, base64url de 43, nunca casa)              |
| `email_tokens_expires_after_created` | `expires_at > created_at`                                                                |
| `email_tokens_token_hash_unique`     | índice único em `token_hash` (busca da confirmação)                                      |
| `email_tokens_user_purpose_idx`      | índice comum em `(user_id, purpose)` (limpeza do `issue`, uso que apaga todos, exclusão) |

Não há índice em `expires_at`: a tabela tem no máximo 3 linhas por usuário e propósito. O expurgo
agendado (0006) decide se precisa de um.

`EMAIL_TOKEN_PURPOSES` fica no `schema.ts`, e um comentário aponta para `EMAIL_TOKEN_TTL_MINUTES` em
`auth/auth.constants.ts`. O `schema.int-spec.ts` compara as duas listas, com a mesma regra dos papéis e
dos escopos. Não há coluna de e-mail: o destinatário é o `users.email` do momento do envio, e o MVP não
tem troca de e-mail. Se um dia tiver, a troca de e-mail apaga os tokens pendentes.

**`issue`** (transação; `$keep = EMAIL_TOKEN_MAX_VALID - 1`):

```sql
SELECT id FROM users WHERE id = $userId FOR NO KEY UPDATE;           -- sem linha: erro, nada é emitido

DELETE FROM email_tokens
WHERE user_id = $userId AND purpose = $purpose
  AND (expires_at <= now()
       OR id NOT IN (SELECT id FROM email_tokens
                     WHERE user_id = $userId AND purpose = $purpose AND expires_at > now()
                     ORDER BY created_at DESC, id DESC
                     LIMIT $keep));

INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
VALUES ($userId, $purpose, $tokenHash, now() + make_interval(mins => $ttl));
```

**`findValid`**: `SELECT user_id FROM email_tokens WHERE token_hash = $h AND purpose = $p AND
expires_at > now()`.

**`consume`** (dentro da transação da confirmação, depois do `UPDATE users`):

```sql
DELETE FROM email_tokens
WHERE token_hash = $h AND purpose = $p AND user_id = $userId AND expires_at > now()
RETURNING id;                                                         -- sem linha: false

DELETE FROM email_tokens WHERE user_id = $userId AND purpose = $p;   -- os demais
```

Um token vencido fica até o próximo pedido do mesmo usuário (que o apaga), até um uso, até a exclusão
da conta ou até o expurgo agendado do 0006. Ele guarda só o hash de um token morto.

#### `users`

`password_changed_at timestamptz` (nula; decisão 14). Sem check: o `UPDATE` da confirmação usa `now()`.
O comentário da coluna aponta para o contrato da carteira (0010/0016).

#### `auth_throttles`

`THROTTLE_SCOPES` ganha `reset_request_ip` e `reset_request_email`. A migration troca o check, e o teste
existente "accepts exactly the scopes of THROTTLE_RULES" cobre a lista nova sem mudança.

### Contratos em `packages/shared`

- `src/errors.ts`: `API_ERROR_CODES` ganha `invalid_token`. O comentário passa a dizer "0006 e 0011
  acrescentam os seus".
- `src/auth.ts`:
  - `EMAIL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/` e `emailTokenSchema = z.string().regex(…)`. Um link
    cortado pelo cliente de e-mail dá `400 invalid_body` com `fields: ["token"]`, e o app pode dizer
    "link incompleto";
  - `passwordResetRequestSchema = z.object({ email: emailSchema })`;
  - `passwordResetConfirmSchema = z.object({ token: emailTokenSchema, password: passwordSchema })`. A
    senha nova segue as regras do cadastro, e não as do login;
  - tipos `PasswordResetRequest` e `PasswordResetConfirm`. A resposta da confirmação é o
    `AuthResponse` que já existe.

### Endpoints

| Rota                                | Marca       | Corpo                  | Sucesso                            | Erros                                                                                                    |
| ----------------------------------- | ----------- | ---------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `POST /auth/password-reset/request` | `@Public()` | `PasswordResetRequest` | `202`, sem corpo (sempre o mesmo)  | `400 invalid_body`; `429 too_many_attempts` + `Retry-After`                                              |
| `POST /auth/password-reset/confirm` | `@Public()` | `PasswordResetConfirm` | `200` `AuthResponse` (sessão nova) | `400 invalid_body`; `400 invalid_token`; `503 service_unavailable` + `Retry-After: 1` (token preservado) |

As duas rotas têm `Cache-Control: no-store`, como as outras de `/auth`, e recebem o IP com `@Ip()`. O
`PUBLIC_ROUTES` do `app.routes.int-spec.ts` ganha as duas: tornar uma rota pública exige editar essa
lista (STACK.md). Sem corpo, o pipe recusa antes do limite, então o `inject` cru do teste de rotas não
grava linha de `127.0.0.1`.

### Módulos e arquivos de produção

- **`config/env.ts`:**
  - `APP_URL`: `z.url()` opcional. Exige a forma canônica (sem caminho, query, fragmento nem barra
    final; mensagem que não ecoa o valor). Em produção, é obrigatório e precisa ser `https:` (no
    `superRefine` que já existe). Fora de produção, o padrão é `http://localhost:8081`. O `Env` expõe
    sempre `string`.
  - `MAIL_TRANSPORT`: `z.enum(["console", "memory"])`, **obrigatório**, com mensagem "required: use
    `console` on a local machine (see .env.example)". O schema aceita os dois em qualquer ambiente.
  - `assertDeployable(env, termsVersion)`: depois da trava dos termos, recusa `MAIL_TRANSPORT` em
    `DEV_MAIL_TRANSPORTS` (`["console", "memory"]`) com `NODE_ENV=production`, com a mensagem da decisão
    10. O parâmetro `termsVersion` já existente permite testar cada trava sozinha.
- **`mail/mailer.ts`** (novo): `interface MailMessage { to: string; subject: string; text: string }` e
  `abstract class Mailer { abstract send(message: MailMessage): Promise<void> }`.
- **`mail/console.mailer.ts`** (novo): `ConsoleMailer extends Mailer`; `logger.warn` no construtor
  (decisão 10); `Logger.log` com `maskEmail(to)` (primeira letra do local + `***@` + domínio), assunto e
  texto. `maskEmail` é exportado para o teste.
- **`mail/memory.mailer.ts`** (novo): `MemoryMailer extends Mailer` com `readonly sent: MailMessage[]`.
  O `send` faz `push` de forma síncrona e devolve `Promise.resolve()`; `sentTo(email)` filtra pelo
  destinatário. Só para testes, mas fica em `src/mail`, porque o módulo escolhe a implementação pelo
  env.
- **`mail/mail.module.ts`** (novo): `createMailer(transport: Env["MAIL_TRANSPORT"]): Mailer`, função pura
  exportada (`console` → `ConsoleMailer`, `memory` → `MemoryMailer`, com `switch` exaustivo), e
  `MailModule` com `{ provide: Mailer, useFactory: (config) => createMailer(config.get("MAIL_TRANSPORT",
  { infer: true })), inject: [ConfigService] }` e `exports: [Mailer]`. É importado pelo `AuthModule`.
- **`mail/app-link.ts`** (novo, sem Nest): `buildAppLink(appUrl, path, token): string` →
  `<appUrl><path>#token=<token>`. O 0006 o reutiliza.
- **`auth/password-reset.mail.ts`** (novo, sem Nest): `passwordResetMail(to, link): MailMessage`, com o
  texto da decisão 12 e o prazo vindo de `EMAIL_TOKEN_TTL_MINUTES.password_reset`.
- **`auth/auth.constants.ts`:** `reset_request_ip` (`kind: "ip"`, 30/60) e `reset_request_email`
  (`kind: "email"`, 3/60) em `THROTTLE_RULES`; `EMAIL_TOKEN_TTL_MINUTES = { password_reset: 60,
  email_verification: 2880 } as const`, `EmailTokenPurpose`, `EMAIL_TOKEN_MAX_VALID = 3` (comentário:
  igual ao limite do `reset_request_email`); `RESET_PASSWORD_PATH = "/reset-password"`.
- **`auth/email-token.service.ts`** (novo): `EmailTokenService` (`DatabaseService`) com
  `issue(userId, purpose): Promise<string>` (devolve o token puro; transação da seção "Banco"),
  `findValid(token, purpose): Promise<string | null>` e `consume(executor, { userId, token, purpose }):
  Promise<boolean>`. Um token mal formado (`!isWellFormedToken`) devolve `null`/`false` sem consultar o
  banco (o pipe já recusa, mas o serviço não depende disso).
- **`auth/password-reset.service.ts`** (novo): `PasswordResetService` (`DatabaseService`,
  `EmailTokenService`, `SessionService`, `ThrottleService`, `Mailer`, `ConfigService`) com
  `request(input, ip): Promise<void>` (decisões 7 a 9), `sendResetLink(user: { id: string; email: string
  }): Promise<void>` (decisões 8 e 15) e `confirm(input, ip): Promise<AuthResponse>` (decisões 5, 6 e
  14). Ele lança `BadRequestException({ code: "invalid_token" })`.
- **`auth/password-reset.controller.ts`** (novo): `@Controller("auth/password-reset")`, com `request`
  (`@Public()`, `@HttpCode(202)`, `@Header("Cache-Control", "no-store")`, `@Ip()`) e `confirm`
  (`@Public()`, `@HttpCode(200)`, `no-store`, `@Ip()`).
- **`auth/throttle.service.ts`:** `hitAll(scopes: readonly ThrottleScope[], subject): Promise<void>`.
  Faz `hit` em ordem; num `TooManyAttemptsException`, faz `refund` dos escopos já tomados e relança. É o
  laço que hoje está no `AuthService.login`.
- **`auth/auth.service.ts`:** o `login` passa a usar `this.throttle.hitAll(LOGIN_SCOPES, subject)` e
  cria a sessão pela transação condicional da decisão 13 (`.for("share")` do Drizzle). O `refund` e os
  `clear` vêm depois dela. O JSDoc do método registra a corrida com a troca de senha.
- **`auth/auth.module.ts`:** importa `MailModule`; acrescenta `PasswordResetController`,
  `EmailTokenService` (exportado, para o 0006 e o 0008) e `PasswordResetService` (exportado, para o
  painel de suporte).
- **`auth/session-token.ts`:** comentário "também para os tokens de `email_tokens`".
- **`db/schema.ts`:** `emailTokens`, `EMAIL_TOKEN_PURPOSES`, `users.passwordChangedAt` e os dois escopos
  novos em `THROTTLE_SCOPES`.

Nenhuma dependência nova.

### Infra de testes

- **`vitest.integration.config.ts`:** `test.env` ganha `MAIL_TRANSPORT: "memory"`. O `APP_URL` fica no
  padrão (`http://localhost:8081`).
- **`src/db/test-database.ts`:** `assertDefaultInjectIpUnused` passa a checar também
  `reset_request_ip`.
- **`test/auth-fixtures.ts`:**
  - `mailsTo(app, email): MailMessage[]`, que lê o `MemoryMailer` do app pelo token `Mailer` e falha
    se a instância não for um `MemoryMailer`;
  - `tokenFromMail(message): string`, que extrai o `#token=` do link e confere que a base é
    `<APP_URL>/reset-password`;
  - `emailTokenRows(db, userId, purpose)`, com `token_hash`, `expires_at::text` e
    `expires_in_seconds` calculados no banco (como o `throttleRow`), ordenadas por `created_at`;
  - `ageEmailToken(db, tokenHash, { expiresInMinutes })`, que move o tempo com o relógio do banco. Um
    prazo negativo também recua o `created_at`, para o check `expires_after_created` continuar valendo;
  - `deferred<T>()` (promise com `resolve` exposto) e `gateNextHash(): { entered: Promise<void>;
    release: () => void }`: guarda `const original = hashLimiter.run.bind(hashLimiter)` e faz
    `vi.spyOn(hashLimiter, "run").mockImplementationOnce(async (fn) => { entered.resolve(); await
    gate.promise; return original(fn); })`. Só a **próxima** chamada de hash fica presa; as seguintes
    usam o original. Os arquivos que usam o portão fazem `vi.restoreAllMocks()` no `afterEach`.
- Todo `POST` às rotas novas usa o `inject` de `auth-fixtures` (IP único). Nenhum teste chama mais de
  18 hashes em paralelo, e os de corrida usam só 2.

### Documentação

- **`docs/STACK.md`**, seção "Autenticação":
  - tokens de e-mail (`email_tokens`, `sha256`, até 3 válidos por usuário e propósito, `DELETE …
    RETURNING` que apaga todos, link com `#token=`);
  - a ordem da transação de troca de senha (`UPDATE users` primeiro, sessões apagadas depois) e o login
    com sessão condicional ao hash (`FOR SHARE`);
  - `Mailer` e `MAIL_TRANSPORT` (sem padrão; produção recusa `console`/`memory` no `assertDeployable`);
  - `APP_URL` e o contrato das telas com token no fragmento (os 5 itens da seção "Divisão");
  - os dois escopos novos na tabela de limites;
  - `hitAll`;
  - a exceção do `ConsoleMailer` nas "Regras de log": **o log contém um token de redefinição válido**
    (credencial por 60 min), por isso só em máquina local; o destinatário vai mascarado.

  Na "Estrutura", entra `mail/`. "Plano 0016" (termos) → "plano 0018".
- **`docs/MVP.md`** (já atualizado junto com este plano; acrescentar na implementação):
  - "Ordem dos planos": 0005 a 0007 novos e a renumeração;
  - parágrafo de renumeração;
  - "Decisões para o usuário": Pix 0010, biblioteca de rastreio 0012;
  - pré-requisitos: 0005 a 0007 entregues, provedor de e-mail real com `MAIL_TRANSPORT` e domínio com
    SPF/DKIM/DMARC, `APP_URL` com `https://`, termos 0018;
  - **novo:** em "Decisões para o usuário", a carência antifraude depois da troca de senha para chave
    Pix e saque (0010/0016, `[A CONFIRMAR]` 24 h).
- **`apps/api/.env.example`:** `APP_URL=http://localhost:8081` e `MAIL_TRANSPORT=console`, com um
  comentário: "obrigatório; `console` escreve links de redefinição válidos no log, só para máquina
  local; produção exige o provedor real". Quem já tem um `apps/api/.env` precisa acrescentar a linha (o
  boot diz qual falta).
- **Comentários com número de plano** (renumeração):
  - `packages/shared/src/auth.ts`, `apps/api/src/config/env.ts` e `env.spec.ts`: 0016 → 0018;
  - `apps/api/src/db/schema.int-spec.ts`: duas vezes 0006 → 0008;
  - `packages/shared/src/errors.ts`: "0005 e 0009" → "0006 e 0011".

## Arquivos

| Arquivo                                             | Criar / alterar | O quê                                                                                                    | Linhas (est.) |
| --------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------- | ------------- |
| `packages/shared/src/errors.ts`                     | alterar         | `invalid_token`; comentário                                                                              | 3             |
| `packages/shared/src/errors.test.ts`                | alterar         | `invalid_token` sem `fields`                                                                             | 5             |
| `packages/shared/src/auth.ts`                       | alterar         | `emailTokenSchema`, schemas e tipos do reset; comentário 0018                                            | 22            |
| `packages/shared/src/auth.test.ts`                  | alterar         | token (43 base64url; 42, 44, `+`, `=` recusados); senha do confirm com regras do cadastro                | 30            |
| `apps/api/src/config/env.ts`                        | alterar         | `APP_URL`, `MAIL_TRANSPORT` obrigatório, trava no `assertDeployable`; comentário 0018                    | 40            |
| `apps/api/src/config/env.spec.ts`                   | alterar         | `APP_URL` por `envSchema.safeParse`; `MAIL_TRANSPORT`; `assertDeployable`; mensagens; helper `env()`     | 65            |
| `apps/api/src/mail/mailer.ts`                       | criar           | `MailMessage`, `Mailer`                                                                                  | 15            |
| `apps/api/src/mail/console.mailer.ts`               | criar           | `ConsoleMailer`, `maskEmail`, aviso no construtor                                                        | 32            |
| `apps/api/src/mail/memory.mailer.ts`                | criar           | `MemoryMailer`                                                                                           | 20            |
| `apps/api/src/mail/mail.module.ts`                  | criar           | `createMailer`, `MailModule`                                                                             | 25            |
| `apps/api/src/mail/app-link.ts`                     | criar           | `buildAppLink`                                                                                           | 12            |
| `apps/api/src/mail/mail.spec.ts`                    | criar           | unit: `maskEmail`, `ConsoleMailer` (aviso, sem o e-mail), `buildAppLink`, `MemoryMailer`, `createMailer` | 68            |
| `apps/api/src/auth/password-reset.mail.ts`          | criar           | assunto e texto pt-BR                                                                                    | 20            |
| `apps/api/src/auth/auth.constants.ts`               | alterar         | 2 escopos, `EMAIL_TOKEN_TTL_MINUTES`, `EMAIL_TOKEN_MAX_VALID`, `RESET_PASSWORD_PATH`                     | 20            |
| `apps/api/src/auth/email-token.service.ts`          | criar           | `issue` (trava, limpeza, insert), `findValid`, `consume`                                                 | 90            |
| `apps/api/src/auth/email-token.int-spec.ts`         | criar           | teto de 3, vencidos limpos, prazo, propósito, uso que apaga todos, corrida, sem token puro               | 125           |
| `apps/api/src/auth/password-reset.service.ts`       | criar           | `request`, `sendResetLink`, `confirm` (transação, limpeza de melhor esforço)                             | 125           |
| `apps/api/src/auth/password-reset.controller.ts`    | criar           | duas rotas                                                                                               | 40            |
| `apps/api/src/auth/password-reset.int-spec.ts`      | criar           | fluxo HTTP completo e corridas com portão (ver "Plano de testes")                                        | 440           |
| `apps/api/src/auth/throttle.service.ts`             | alterar         | `hitAll`                                                                                                 | 18            |
| `apps/api/src/auth/throttle.int-spec.ts`            | alterar         | `hitAll`: ordem, devolução no `429`, nada tomado depois do bloqueio                                      | 35            |
| `apps/api/src/auth/auth.service.ts`                 | alterar         | `login` com `hitAll` e sessão condicional (`FOR SHARE`)                                                  | 6             |
| `apps/api/src/auth/auth.module.ts`                  | alterar         | `MailModule`, controller e serviços                                                                      | 6             |
| `apps/api/src/auth/session-token.ts`                | alterar         | comentário                                                                                               | 2             |
| `apps/api/src/db/schema.ts`                         | alterar         | `emailTokens`, `EMAIL_TOKEN_PURPOSES`, `passwordChangedAt`, escopos                                      | 38            |
| `apps/api/drizzle/0005_email_tokens.sql` + snapshot | criar (gerado)  | tabela, checks, índices; `password_changed_at`; troca do check de escopos                                | —             |
| `apps/api/src/db/schema.int-spec.ts`                | alterar         | checks de `email_tokens`; propósitos = `EMAIL_TOKEN_TTL_MINUTES`; comentários 0008                       | 62            |
| `apps/api/src/db/test-database.ts`                  | alterar         | guarda inclui `reset_request_ip`                                                                         | 2             |
| `apps/api/src/app.routes.int-spec.ts`               | alterar         | `PUBLIC_ROUTES` + 2                                                                                      | 2             |
| `apps/api/src/test/auth-fixtures.ts`                | alterar         | `mailsTo`, `tokenFromMail`, `emailTokenRows`, `ageEmailToken`, `deferred`, `gateNextHash`                | 58            |
| `apps/api/vitest.integration.config.ts`             | alterar         | `MAIL_TRANSPORT: "memory"`                                                                               | 2             |
| `apps/api/.env.example`                             | alterar         | `APP_URL`, `MAIL_TRANSPORT` com aviso                                                                    | 6             |
| `docs/STACK.md`                                     | alterar         | e-mail, tokens, transação, login condicional, contrato de tela, escopos, `hitAll`, log, 0018             | 48            |
| `docs/MVP.md`                                       | alterar         | divisão, renumeração, pré-requisitos (feito) e carência antifraude                                       | 38            |
| **Total**                                           |                 | produção e config ~545, testes ~890 (~62%), docs ~86                                                     | **~1.520**    |

## Plano de testes

| Regra / comportamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Teste                                               | Tipo   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------ |
| `invalid_token` é um `ApiError` válido sem `fields`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `errors.test.ts`                                    | unit   |
| `emailTokenSchema`: 43 caracteres base64url passam; 42, 44, com `+`, `/` ou `=` são recusados. `passwordResetConfirmSchema` recusa senha de 7 caracteres e aceita 8                                                                                                                                                                                                                                                                                                                                                                                                     | `auth.test.ts` (`it.each`)                          | unit   |
| `APP_URL` (pelo `envSchema.safeParse`, conferindo o `path` `["APP_URL"]` e a mensagem, que não contém o valor): ausente fora de produção vira `http://localhost:8081`. São recusados: `http://x.test/`, `http://x.test/path`, `http://x.test?q`, um valor que não é URL, `http://app.test` em produção e ausente em produção. `https://app.test` em produção passa no schema                                                                                                                                                                                            | `env.spec.ts` (`it.each`)                           | unit   |
| `MAIL_TRANSPORT`: ausente é recusado com a mensagem "required: use `console`…"; `smtp` é recusado; `console` e `memory` passam no schema. `assertDeployable` com `NODE_ENV=production`, termos publicados (`termsVersion` de teste diferente de `"draft"`) e `console` ou `memory` lança a mensagem do provedor real; com `"draft"`, lança a mensagem dos termos. Todo caso de recusa usa `toThrow("<mensagem>")`, nunca só `toThrow()`                                                                                                                                 | `env.spec.ts`                                       | unit   |
| `maskEmail("driver@example.com")` dá `d***@example.com`; criar o `ConsoleMailer` emite o `warn` uma vez; `ConsoleMailer.send` loga uma vez, com o link, sem o e-mail completo (espião no `Logger`)                                                                                                                                                                                                                                                                                                                                                                      | `mail.spec.ts`                                      | unit   |
| `buildAppLink("http://localhost:8081", "/reset-password", t)` dá `http://localhost:8081/reset-password#token=t`; `MemoryMailer.send` grava antes de resolver (o `sent` já tem a mensagem logo depois da chamada, sem `await`); `createMailer("console")` é um `ConsoleMailer` e `createMailer("memory")` é um `MemoryMailer`                                                                                                                                                                                                                                            | `mail.spec.ts`                                      | unit   |
| Banco: `email_tokens_token_hash_format` recusa o token puro e hex maiúsculo; `email_tokens_purpose_valid` recusa `"reset"` e aceita os dois propósitos; `email_tokens_expires_after_created` recusa um prazo no passado; dois `INSERT` do mesmo `(user_id, purpose)` com hashes diferentes passam; o mesmo `token_hash` duas vezes viola `email_tokens_token_hash_unique`; `users.password_changed_at` aceita `NULL`                                                                                                                                                    | `schema.int-spec.ts` (`expectViolation`)            | db     |
| Lista de propósitos do banco = chaves de `EMAIL_TOKEN_TTL_MINUTES`; escopos = `THROTTLE_RULES` (teste existente, agora com 6)                                                                                                                                                                                                                                                                                                                                                                                                                                           | `schema.int-spec.ts`                                | db     |
| `issue` grava `token_hash = sha256(token)` (nenhuma coluna contém o token) e `expires_in_seconds` do banco entre `60*60 - 5` e `60*60`                                                                                                                                                                                                                                                                                                                                                                                                                                  | `email-token.int-spec.ts`                           | db     |
| Até 3 válidos (decisão 2): depois de 4 `issue`, há 3 linhas; o 1º token dá `null` no `findValid`, e o 2º, o 3º e o 4º dão o `user_id`. Um token vencido (`ageEmailToken(-1)`) some no `issue` seguinte                                                                                                                                                                                                                                                                                                                                                                  | `email-token.int-spec.ts`                           | db     |
| Prazo: `ageEmailToken(-1)` faz `findValid` dar `null` e `consume` dar `false`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `email-token.int-spec.ts`                           | db     |
| Propósito: o token de `password_reset` não é achado nem consumido como `email_verification`; consumir um `password_reset` não apaga o `email_verification` da mesma conta                                                                                                                                                                                                                                                                                                                                                                                               | `email-token.int-spec.ts`                           | db     |
| Uso único: com 3 tokens válidos, `consume` do 2º dá `true` e apaga os 3; o segundo `consume` do mesmo token dá `false`; dois `consume` simultâneos do mesmo token (`Promise.all`, transações separadas) dão exatamente um `true`; `consume` com o `userId` de outra conta dá `false` e não apaga nada                                                                                                                                                                                                                                                                   | `email-token.int-spec.ts`                           | db     |
| `hitAll`: com o segundo escopo estourado (`seedThrottle`), lança `TooManyAttemptsException`, o primeiro escopo fica como estava e o terceiro nem é tocado; sem bloqueio, os três ganham uma tentativa                                                                                                                                                                                                                                                                                                                                                                   | `throttle.int-spec.ts`                              | db     |
| Pedido para conta existente: `202`, corpo vazio, `Cache-Control: no-store`; `mailsTo` tem exatamente 1 mensagem, com o assunto da decisão 12 e o link `http://localhost:8081/reset-password#token=<43>`; `emailTokenRows` tem 1 linha                                                                                                                                                                                                                                                                                                                                   | `password-reset.int-spec.ts`                        | db     |
| Pedido para e-mail sem conta: o mesmo status, os mesmos headers relevantes e o mesmo corpo do caso existente; nenhuma mensagem; nenhuma linha nova em `email_tokens`                                                                                                                                                                                                                                                                                                                                                                                                    | `password-reset.int-spec.ts`                        | db     |
| E-mail com maiúsculas e espaços (`" Driver@Example.com "`) acha a conta minúscula **e conta no mesmo balde**: `throttleRow("reset_request_email", { email: <minúsculo> })` tem `attempts = 1` (achado 6 de `testability`)                                                                                                                                                                                                                                                                                                                                               | `password-reset.int-spec.ts`                        | db     |
| Regra 11, por e-mail: 3 pedidos de IPs diferentes dão `202`; o 4º, de um IP novo, dá `429` com `Retry-After > 0` e não gera o 4º e-mail; o mesmo vale para um e-mail sem conta. O `reset_request_ip` do IP do 4º fica sem linha (devolvido)                                                                                                                                                                                                                                                                                                                             | `password-reset.int-spec.ts`                        | db     |
| Regra 11, por IP: `seedThrottle("reset_request_ip", ip, 30)` → o pedido dá `429` e `throttleRow("reset_request_email")` fica vazio                                                                                                                                                                                                                                                                                                                                                                                                                                      | `password-reset.int-spec.ts`                        | db     |
| Corpo inválido no pedido dá `400 invalid_body` com `["email"]` e não consome vaga                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `password-reset.int-spec.ts`                        | db     |
| Envio rejeitado (achado 5 de `testability`): `vi.spyOn(app.get(Mailer), "send").mockRejectedValueOnce(new Error("smtp refused for <e-mail do teste>"))` e espião em `Logger.prototype.error`. O pedido dá `202` igual ao normal; depois de `await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledOnce())`, nenhum argumento do log contém o e-mail. A ausência do `.catch` falharia o arquivo pela `unhandledRejection`                                                                                                                                              | `password-reset.int-spec.ts`                        | db     |
| Token vencido renovado pela rota (achado 8 de `testability`): `ageEmailToken(-1)` → `POST /request` → a linha vencida some, o token novo dá `200` no confirm e tinha `expires_in_seconds` perto de 3600                                                                                                                                                                                                                                                                                                                                                                 | `password-reset.int-spec.ts`                        | db     |
| Confirmação completa: a conta tem 2 sessões (2 logins). A confirmação dá `200` `AuthResponse` com `emailVerified: true` e `no-store`. As 2 sessões antigas dão `401` em `/auth/me` e a nova dá `200`. O login com a senha antiga dá `401` e com a nova dá `200`. `emailTokenRows` fica vazio; `password_changed_at` está preenchido e próximo do `now()` do banco                                                                                                                                                                                                       | `password-reset.int-spec.ts`                        | db     |
| `email_verified_at` já preenchido não muda na confirmação (`coalesce`): o texto do timestamp é igual antes e depois                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `password-reset.int-spec.ts`                        | db     |
| Pedir de novo não derruba o link anterior (achado 2 de `security-privacy`): com dois pedidos seguidos, o token do 1º e-mail dá `200`; depois disso, o do 2º dá `400 invalid_token` (o uso apagou todos)                                                                                                                                                                                                                                                                                                                                                                 | `password-reset.int-spec.ts`                        | db     |
| O token usado de novo dá `400 invalid_token`; o token vencido (`ageEmailToken(-1)`) dá `400 invalid_token` e a senha não muda (o login com a antiga continua `200`)                                                                                                                                                                                                                                                                                                                                                                                                     | `password-reset.int-spec.ts`                        | db     |
| Token de `email_verification` (gravado pelo `EmailTokenService.issue`) no confirm de senha dá `400 invalid_token`                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `password-reset.int-spec.ts`                        | db     |
| Token mal formado dá `400 invalid_body` com `["token"]`; senha curta dá `["password"]`, e o token continua válido (uma confirmação certa depois dá `200`)                                                                                                                                                                                                                                                                                                                                                                                                               | `password-reset.int-spec.ts`                        | db     |
| Token inexistente bem formado: `400 invalid_token` **sem** chamar `hashPassword` (espião em `hashLimiter.run`)                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `password-reset.int-spec.ts`                        | db     |
| `503` preserva o link: `vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError())` dá `503` com `Retry-After: 1`; a linha do token e as sessões continuam iguais; a confirmação seguinte com o mesmo token dá `200`                                                                                                                                                                                                                                                                                                                               | `password-reset.int-spec.ts`                        | db     |
| Falha no meio da transação desfaz tudo (achado 1 de `testability`): com 2 sessões, `vi.spyOn(app.get(SessionService), "create").mockRejectedValueOnce(new Error("boom"))` (armado depois dos logins) → `500 internal_error`. Depois: `emailTokenRows` igual (mesmo hash), as 2 sessões antigas dão `200` em `/auth/me`, `email_verified_at` e `password_changed_at` iguais, o login com a senha **antiga** dá `200`, e uma nova confirmação com o mesmo token dá `200`. Como o `create` é o último passo, o teste cobre o `UPDATE`, o `consume` e o `DELETE` de sessões | `password-reset.int-spec.ts`                        | db     |
| `clear` depois do commit é melhor esforço (achado 7 de `testability`): `vi.spyOn(app.get(ThrottleService), "clear").mockRejectedValueOnce(new Error("boom"))` → `200`, e a sessão devolvida dá `200` em `/auth/me`                                                                                                                                                                                                                                                                                                                                                      | `password-reset.int-spec.ts`                        | db     |
| Corrida confirm × confirm, mesmo token: duas confirmações simultâneas (`Promise.all`) dão um `200` e um `400 invalid_token`; a conta fica com exatamente 1 sessão                                                                                                                                                                                                                                                                                                                                                                                                       | `password-reset.int-spec.ts`                        | db     |
| Corrida confirm × confirm com portão, outro token da mesma conta (achado 3a de `testability`, adaptado à decisão 2): dois pedidos → tokens A e B. `gateNextHash()`; confirmação com A e senha `PA` sem `await`; `await entered`; confirmação com B e senha `PB` → `200`; `release()`. A dá `400 invalid_token`; o login com `PA` dá `401` e com `PB` dá `200`; a conta tem só a sessão devolvida a B (prova o `null` do `consume` depois do hash e o rollback do `UPDATE`)                                                                                              | `password-reset.int-spec.ts`                        | db     |
| Corrida com portão, token vence durante o hash (achado 3b de `testability`): `gateNextHash()`; confirmação sem `await`; `await entered`; `ageEmailToken(-1)`; `release()` → `400 invalid_token`; a senha antiga continua valendo e as sessões antigas continuam vivas (prova o `expires_at > now()` do `consume`, e não só o do `findValid`)                                                                                                                                                                                                                            | `password-reset.int-spec.ts`                        | db     |
| Corrida login × troca com portão (achado 1 de `security-privacy`, achado 2 de `testability`): `gateNextHash()`; login com a senha antiga sem `await`; `await entered`; confirmação → `200`; `release()`. O login dá `401 invalid_credentials` e a conta tem exatamente 1 sessão (a da troca). Sem a decisão 13, o teste falha sempre                                                                                                                                                                                                                                    | `password-reset.int-spec.ts`                        | db     |
| Desbloqueio (Em aberto 2 do 0004): `seedThrottle("login_email", email, 100)` e `login_email_ip` estourado para o IP X fazem o login dar `429`. Depois da confirmação feita pelo IP X, a sessão devolvida funciona, as duas linhas somem e o login com a senha nova pelo IP X dá `200`                                                                                                                                                                                                                                                                                   | `password-reset.int-spec.ts`                        | db     |
| O login continua com o comportamento do 0004 (ordem dos escopos, devolução, `503`) depois do `hitAll` e da sessão condicional                                                                                                                                                                                                                                                                                                                                                                                                                                           | `auth.int-spec.ts` (testes existentes, sem mudança) | db     |
| Rotas públicas: as duas novas estão em `PUBLIC_ROUTES` e respondem sem token, abaixo de `500`, sem gravar linha de `127.0.0.1`                                                                                                                                                                                                                                                                                                                                                                                                                                          | `app.routes.int-spec.ts` (guarda do `afterAll`)     | db     |
| Fluxo pelo `curl` com `pnpm dev:api` e `MAIL_TRANSPORT=console`: o boot mostra o aviso do `ConsoleMailer`; o pedido mostra no log o link com o destinatário mascarado; o confirm devolve o token; o login antigo cai; `SELECT * FROM email_tokens` só tem hash; boot sem `MAIL_TRANSPORT` falha com a mensagem; boot com `NODE_ENV=production` e `MAIL_TRANSPORT=console` falha; o servidor é parado no fim                                                                                                                                                             | "Testes manuais"                                    | manual |

Os dados são só sintéticos (`test-<uuid>@example.com`, IPs de documentação), porque os logs da CI são
públicos. Toda verificação no banco filtra pelo usuário ou pela chave do próprio teste.

## Em aberto

Nenhum item bloqueia este plano. Os padrões abaixo foram escolhidos sob a pré-aprovação do usuário (ver
"Decisões do usuário") e podem ser revistos em qualquer portão.

1. **[A CONFIRMAR] Prazos e números.** O link de nova senha vale **60 min** (o motorista pode ler o
   e-mail numa parada); o de verificação, **48 h** (usado no 0006). `reset_request_email` permite **3
   por hora**, `reset_request_ip`, **30 por hora** (o mesmo critério de CGNAT do `signup_ip`), e
   `EMAIL_TOKEN_MAX_VALID` é **3**. Mudar qualquer um é trocar uma constante.
2. **Divisão em três planos** (0005 nova senha, 0006 verificação, 0007 CORS/`frameworkErrors`), com a
   renumeração +2 a partir do antigo 0006.
3. **Enumeração pelo tempo do pedido.** Conta existente faz uma transação curta a mais (o envio não é
   aguardado). Resíduo aceito, porque o cadastro já revela a conta pelo `409 email_taken` (0003). Com o
   provedor real, o envio continua fora da resposta (decisão 8).
4. **Confirmação sem limite de tentativas neste PR.** O token tem 256 bits e o token inválido não
   calcula hash (custa um `SELECT`). A rajada com um token válido calcula até 18 hashes para uma troca,
   limitada pelos 3 pedidos/h por e-mail e 30 cadastros/h por IP. O escopo `email_token_confirm_ip`
   (só falhas contam) entra no 0006, para as duas confirmações.
5. **`DELETE` em vez de `used_at`** (decisão 3). Link usado e link inválido dão a mesma resposta, e não
   sobra registro de uso. O "quando a senha foi trocada" agora existe em `users.password_changed_at`
   (decisão 14).
6. **`ConsoleMailer` loga um link válido**, com o destinatário mascarado, só em máquina local e só com
   `MAIL_TRANSPORT=console` explícito. É a única exceção à regra de log, registrada no STACK.md como
   exceção sobre o **token**.
7. **Sem e-mail de "sua senha foi alterada".** Seria a defesa do dono da conta contra quem invadiu a
   caixa de e-mail dele. Fica para o plano do provedor real (um template a mais). Por ora, a sessão
   derrubada nos outros aparelhos é o sinal, e a carência do item 10 limita o dano.
8. **Mensagens perdidas no shutdown ou numa falha do envio:** com `console`/`memory`, nada se perde. Com
   o provedor real, o plano dele decide entre reenvio e outbox. Quem não recebe pede de novo (3 por
   hora), e o link anterior continua valendo.
9. **Link abre no navegador** (`APP_URL`, Expo web). No celular sem universal links, o motorista troca a
   senha no navegador e depois entra no app com a senha nova. Universal links ficam para o plano das
   lojas (0018).
10. **[A CONFIRMAR] Carência antifraude depois da troca de senha** (regra 11): cadastrar ou alterar a
    chave Pix (0010) e sacar (0016) bloqueados por **24 h** depois de `password_changed_at`. Este plano
    só grava a coluna; o número é decidido no 0010.
11. **[A CONFIRMAR] `password_changed_at` na exclusão:** padrão **zerar** na anonimização (0008).
12. **Estimativa acima do teto: ~1.520 linhas (~17% acima de ~1.300).** O expurgo agendado e o limite
    nas confirmações já foram para o 0006. O próximo corte coeso seria mover a confirmação inteira para
    o 0006 (0005 ~1.020, 0006 ~950), o que não é recomendado (ver "Divisão"). Padrão: manter assim, em
    dois commits (infra de e-mail e tokens; pedido e confirmação), como no 0004.

## Revisões do plano

(Preenchido pelo plan-reviewer, uma subseção por lente.)

### Lente: security-privacy — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidência                                                                                                                                                                                 | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decisão                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **Login em andamento sobrevive à troca de senha (TOCTOU).** O `login` lê o usuário, roda o `verifyPassword` contra o hash **antigo** (dezenas de ms, mais a fila do `hashLimiter`) e só depois cria a sessão, sem conferir se o hash mudou. Se a transação da confirmação fizer o commit nesse intervalo, o `DELETE FROM sessions` já passou e a sessão do login nasce depois dele. Quem roubou a senha só precisa repetir o login em laço, e um sucesso zera `login_email`/`login_email_ip` e devolve `login_ip`, então o laço não tem limite. Assim ele quase certamente fica com uma sessão viva, o que contradiz "quem roubou a senha perde o acesso na hora". | `apps/api/src/auth/auth.service.ts` (`login`: `select` → `verifyPassword` → `sessions.create(this.database.db, …)`); `session.service.ts:36-38` (insert sem condição); plano, decisão 5.4 | Criar a sessão do login condicionada ao hash que foi verificado, travando a linha do usuário: numa transação curta, `SELECT 1 FROM users WHERE id = $1 AND password_hash = $hashLido FOR SHARE` e, só se vier linha, o `INSERT` da sessão (sem linha → `401 invalid_credentials`). O `FOR SHARE` espera o `UPDATE` da confirmação e reavalia o `WHERE` sobre a versão nova. Na confirmação, manter `UPDATE users` **antes** de `DELETE FROM sessions`. Teste de integração determinístico: segurar o `verifyPassword` do login (espião que aguarda uma promise), confirmar a troca e só então soltar o login. Esperado: `401` e nenhuma sessão nova. | aceito → decisão 13 (login condicional, `refund`/`clear` depois) e decisão 5.4 (`UPDATE users` é o primeiro comando, sessões apagadas depois); `auth.service.ts` em "Módulos"; teste "Corrida login × troca com portão"; STACK.md                                                                                                                                                                       |
| 2   | média | **O pedido que substitui o anterior deixa qualquer pessoa invalidar o link da vítima**, e o teto de 3/h por e-mail bloqueia o pedido da própria vítima. Com 1 pedido a cada ~20 min, um atacante mata o link que a vítima está usando (ela vê "link inválido, peça outro", e o "peça outro" dá `429` por até 60 min). Somado ao bloqueio distribuído do `login_email` (Em aberto 2 do 0004), isso enfraquece o objetivo "volta a entrar sozinho". A escolha do upsert vem da conveniência "sem expurgo" (decisão 2), não de uma exigência da regra 3.                                                                                                              | plano, decisões 2 e 9; Objetivo, itens 1 e 5; regra 3 ("prazo curto e uso único")                                                                                                         | Aceitar até N tokens válidos por `(user_id, purpose)`, com N = limite do `reset_request_email` (3). Índice único só em `token_hash`, mais um índice comum em `(user_id, purpose)`. O `issue` apaga os vencidos do usuário no mesmo comando (CTE), e o `consume` bem-sucedido apaga **todos** os tokens daquele usuário e propósito (`DELETE … WHERE user_id = $u AND purpose = $p`). O uso único e o "a troca invalida tudo" continuam valendo, e o atacante deixa de conseguir matar o link que a vítima tem em mãos. Ajustar a decisão 2, o check do schema e os testes "pedido novo substitui".                                                   | aceito → decisões 2 e 3 (`EMAIL_TOKEN_MAX_VALID = 3`, `issue` em transação com trava da linha do usuário em vez de CTE, para o teto valer sob concorrência; `consume` apaga todos); "Banco" (sem upsert, `email_tokens_user_purpose_idx`); Objetivo; testes "Até 3 válidos", "Uso único" e "Pedir de novo não derruba o link anterior". Expurgo agendado dos vencidos movido para o 0006 (Em aberto 12) |
| 3   | média | **O `ConsoleMailer` grava no log um token vivo, que equivale a uma credencial, e é o transporte padrão.** O `NODE_ENV` também tem padrão `development`, então um deploy (ou staging) que esqueça `NODE_ENV=production` sobe com `console` e manda links de troca de senha válidos por 60 min para o agregador de logs. A máscara protege o e-mail, mas o segredo é o token. A "única exceção à regra de log" está descrita como se o dado sensível fosse o destinatário.                                                                                                                                                                                           | `apps/api/src/config/env.ts` (`NODE_ENV … .default("development")`); plano, decisão 10 e `config/env.ts` (`MAIL_TRANSPORT … .default("console")`)                                         | Tirar o padrão de `MAIL_TRANSPORT`: sem valor, o boot falha. O `.env.example` traz `console`, e o `vitest.integration.config.ts` já define `memory`. Assim, só registra token no log quem pediu isso explicitamente. Na STACK.md, a exceção deve dizer que o log contém um **token de redefinição válido** e que vale só em máquina local. Opcional: um `logger.warn` no boot do `ConsoleMailer` ("reset links are logged").                                                                                                                                                                                                                         | aceito → decisão 10 (sem padrão, `warn` no construtor do `ConsoleMailer`); `config/env.ts`; `.env.example` com aviso; STACK.md "Regras de log" (o dado sensível é o token); testes de `env.spec.ts` e `mail.spec.ts`                                                                                                                                                                                    |
| 4   | média | **A proteção do fragmento depende da tela do 0009, e o contrato dela não está registrado.** O plano garante que o token não vai ao servidor nem ao `Referer`, o que está correto. Mas analytics, Sentry e SDKs de erro costumam capturar `location.href` com o `#`, o histórico do navegador guarda a URL (e às vezes sincroniza entre aparelhos), e uma tela que faça o `POST` sozinha seria disparada por scanners de link que executam JS.                                                                                                                                                                                                                      | plano, decisão 11 e "Fora de escopo" (0009)                                                                                                                                               | Registrar em "Divisão", como contrato do 0009 (e na STACK.md): ler o `location.hash` e logo em seguida `history.replaceState(null, "", "/reset-password")`; nenhum script de terceiros nem captura de URL nessa rota (ou um `beforeSend` que remova o fragmento); `Referrer-Policy: no-referrer`; o `POST` só acontece quando a pessoa envia a senha nova, nunca ao carregar a página.                                                                                                                                                                                                                                                               | aceito → "Divisão" > "Contrato da tela do 0009" (5 itens, estendido ao `/verify-email` do 0006); decisão 11; STACK.md                                                                                                                                                                                                                                                                                   |
| 5   | média | **A troca pelo link também marca o e-mail como verificado, ou seja, deixa a conta pronta para sacar, e não fica nenhum registro dela.** Quem invadir a caixa de e-mail do motorista toma a conta e fica a um passo do saque. O dono não recebe aviso (Em aberto 7), e o 0016 não terá nenhum dado para aplicar uma carência antifraude (regra 11) depois de uma troca de senha. O Em aberto 5 adia `password_changed_at`, mas as contas recuperadas antes do 0016 ficarão sem esse dado para sempre.                                                                                                                                                               | plano, decisões 5.4 e 6; Em aberto 5 e 7; regras 3, 4.5 e 11                                                                                                                              | Acrescentar `users.password_changed_at timestamptz` agora, gravado com `now()` no mesmo `UPDATE` da confirmação (custo: uma coluna e uma asserção no teste "confirmação completa"). Registrar no 0010/0016 uma carência depois da troca de senha para cadastrar ou alterar a chave Pix e para sacar (`[A CONFIRMAR]`, por exemplo 24 h). Entra também no contrato de exclusão (sem dado pessoal; mantido ou zerado na anonimização).                                                                                                                                                                                                                 | aceito → decisão 14; "Banco" > `users`; "Divisão" > "Contrato para a carteira (0010/0016)"; contrato de exclusão (padrão: zerar); Em aberto 10 e 11; `docs/MVP.md`; asserções nos testes "Confirmação completa" e "Falha no meio da transação"                                                                                                                                                          |
| 6   | baixa | **A confirmação não tem limite, e o hash é calculado antes de consumir o token.** Uma rajada de N confirmações paralelas com um token válido passa toda pelo `findValid` e calcula até 18 hashes (2 + 16) para uma única troca. Com contas próprias (30 cadastros/h por IP) e 3 pedidos/h por e-mail, o custo continua limitado, mas sai do teto por IP que o login tem.                                                                                                                                                                                                                                                                                           | plano, decisão 5 (passos 2 e 3) e Em aberto 4                                                                                                                                             | Aceitável no MVP. Se quiser fechar: o escopo `reset_confirm_ip` do Em aberto 4 com devolução no sucesso, ou um `pg_try_advisory_xact_lock(hashtext(token_hash))` antes do hash, que responde `400 invalid_token` a quem não pegar o lock. Registrar o raciocínio no Em aberto 4.                                                                                                                                                                                                                                                                                                                                                                     | aceito, movido para o 0006 → escopo `email_token_confirm_ip` (30/h, só falhas contam) nas duas confirmações, na linha 0006 de "Divisão"; raciocínio no Em aberto 4. Motivo do adiamento: o 0005 já passa do teto, e o escopo é o mesmo para a confirmação de e-mail                                                                                                                                     |
| 7   | baixa | **O contrato de exclusão (0008) deixa uma corrida aberta.** O `deleted_at IS NULL` aparece só "na busca do usuário" do `confirm`, e uma confirmação concorrente com a exclusão pode trocar a senha e criar uma sessão numa conta já anonimizada.                                                                                                                                                                                                                                                                                                                                                                                                                   | plano, "Contrato de exclusão de conta" (linha `users`)                                                                                                                                    | No contrato: o `UPDATE users … WHERE id = $1 AND deleted_at IS NULL RETURNING id`, dentro da transação da confirmação, aborta com `400 invalid_token` se não vier linha. Na transação de exclusão, apagar `email_tokens` antes de `sessions`, para que a confirmação concorrente perca o token ou tenha a sessão apagada.                                                                                                                                                                                                                                                                                                                            | aceito → contrato de exclusão (linhas `email_tokens` e `users`: `UPDATE` com `deleted_at IS NULL` como primeiro comando da confirmação, trava do `issue`, ordem `email_tokens` antes de `sessions`); decisão 5.4.1                                                                                                                                                                                      |
| 8   | baixa | **O painel de suporte "só envia link de redefinição"** (regra 12), mas o envio fica embutido no `request`, que conta limite por IP e e-mail.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `REGRAS_DE_NEGOCIO.md` §12; plano, `password-reset.service.ts`                                                                                                                            | Separar `sendResetLink(userId)` (gera o token, monta o e-mail e envia) de `request` (limite + busca + chamada). O painel reaproveita o método com a própria auditoria, sem passar pelos escopos HTTP.                                                                                                                                                                                                                                                                                                                                                                                                                                                | aceito → decisão 15; `sendResetLink(user: { id, email })` em `password-reset.service.ts` (recebe também o e-mail, para não reler o usuário); `PasswordResetService` exportado; "Fora de escopo"                                                                                                                                                                                                         |

Sem achado em enumeração pelo pedido: além do resíduo já aceito no Em aberto 3, o limite de 3 por hora por
e-mail deixa poucas amostras para medir uma diferença de um `INSERT` através do jitter da rede. A
`ZodValidationPipe` não ecoa valores, o filtro não loga 4xx e o Fastify roda sem logger
(`app-setup.ts:18`). Por isso o corpo do confirm (token e senha) não chega ao log.

### Lente: testability — 2026-12-04

| #   | Sev.  | Achado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Evidência                                                                                                                                                 | Recomendação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decisão                                                                                                                                                                                                                                                                                                                |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | alta  | **Nenhum teste prova que a confirmação é uma transação.** Se a implementação passar `this.database.db` em vez de `tx` ao `SessionService.create` ou ao `consume`, ou fizer os passos fora da transação, todos os testes do plano continuam verdes: eles só exercitam o caminho feliz e o `503`, que acontece **antes** da transação. Nada mostra que uma falha no meio desfaz o `DELETE` do token, o `UPDATE` da senha e o `DELETE` das sessões.                                                    | plano, decisão 5.4 e "Plano de testes" (linhas do `503` e da confirmação completa); `session.service.ts` (`create(executor, …)` aceita qualquer executor) | Teste de integração: `vi.spyOn(app.get(SessionService), "create").mockRejectedValueOnce(new Error("boom"))` → `500 internal_error`. Depois, `emailTokenRow` continua igual, as 2 sessões antigas dão `200` em `/auth/me`, o login com a senha **antiga** dá `200`, `email_verified_at` não muda e uma nova confirmação com o mesmo token dá `200`. Como o `create` é o último passo, esse teste cobre os três comandos anteriores.                                                                                                                                                                                                                                | aceito → teste "Falha no meio da transação desfaz tudo" (inclui `password_changed_at`; espião armado depois dos logins)                                                                                                                                                                                                |
| 2   | alta  | **O teste da corrida login × troca (achado 1 de `security-privacy`) não está no plano e precisa de um portão, não de `Promise.all`.** Com `Promise.all`, o login quase sempre termina antes ou depois da transação, e o teste passa mesmo sem a correção. O `verifyPassword` é uma função de módulo ESM e não pode ser espionada, mas `hashLimiter.run` pode (`password.ts`: "called through the exported object … so tests can spy on it").                                                        | `apps/api/src/auth/password.ts` (`derive` → `hashLimiter.run`); `auth.service.ts` (`login`: `select` → `verifyPassword` → `sessions.create`)              | Em `auth-fixtures`, um `deferred()` (promise com `resolve` exposto). No teste: `const original = hashLimiter.run.bind(hashLimiter)`; `vi.spyOn(hashLimiter, "run").mockImplementationOnce(async (fn) => { entered.resolve(); await gate.promise; return original(fn); })`. Disparar o login com a senha antiga **sem** `await`, `await entered.promise`, fazer a confirmação (o `run` dela cai no original, porque o `Once` já foi gasto) e esperar o `200`; só então `gate.resolve()`. Esperado: login `401 invalid_credentials` e a conta com exatamente 1 sessão (a da troca). Sem a correção do achado 1, o teste falha sempre. `mockRestore` no `afterEach`. | aceito → "Infra de testes" (`deferred`, `gateNextHash`, `vi.restoreAllMocks()` no `afterEach`); teste "Corrida login × troca com portão"                                                                                                                                                                               |
| 3   | média | **A corrida confirm × confirm é não determinística e não prova o ramo "consume devolveu `null` depois do hash".** Com `Promise.all`, as duas chamadas podem passar ambas pelo `findValid` (caminho 5.4) ou uma terminar antes de a outra ler (caminho 5.2). O resultado `200` + `400` é igual nos dois casos, então um código que ignorasse o `null` do `consume` e usasse o `user_id` do `findValid` só seria pego por sorte. O mesmo vale para o token que vence ou é substituído durante o hash. | plano, decisão 5.4 ("se outro pedido o levou nesse meio-tempo"); "Plano de testes", linha "Corrida"                                                       | Manter o `Promise.all` e acrescentar dois testes com o mesmo portão do achado 2, desta vez no `run` da confirmação: (a) durante o hash, um `POST /request` para a mesma conta substitui o token → `400 invalid_token`, a senha antiga continua valendo e as sessões antigas continuam vivas; (b) durante o hash, `ageEmailToken(-1)` → `400 invalid_token`, que prova o `expires_at > now()` do `consume`, e não só o do `findValid`.                                                                                                                                                                                                                             | aceito, (a) adaptado → com a decisão 2 um pedido novo não substitui mais; (a) passa a ser "outro token da mesma conta é usado durante o hash" (testa o mesmo ramo e o rollback do `UPDATE`); (b) como recomendado. Testes "Corrida confirm × confirm com portão" e "token vence durante o hash"; `Promise.all` mantido |
| 4   | média | **O teste positivo de `APP_URL` em produção não tem como passar.** `validateEnv` chama `assertDeployable`, que recusa produção com os termos `"draft"`, e o plano também faz o `MAIL_TRANSPORT` recusar `console`/`memory` em produção sem outro valor. Hoje, portanto, nenhum env de produção passa no `validateEnv`. A linha "`https://app.test` em produção passa" fica impossível, e os casos de recusa podem passar pelo motivo errado se só usarem `toThrow()`.                               | `apps/api/src/config/env.ts` (`validateEnv` → `assertDeployable`); `env.spec.ts:143-147`; plano, "Plano de testes", linhas `APP_URL`/`MAIL_TRANSPORT`     | Pôr a recusa do `MAIL_TRANSPORT` em produção no `assertDeployable` (é uma trava de "pronto para deploy", como os termos), com um parâmetro que os testes possam controlar. Testar os casos de `APP_URL` com `envSchema.safeParse` (ou checando que a mensagem **não** contém o texto de `APP_URL`). Todo caso de recusa confere a mensagem esperada (`toThrow("<mensagem>")`), nunca só `toThrow()`. O helper `env()` do `env.spec.ts` ganha `APP_URL` e `MAIL_TRANSPORT`, que passam a fazer parte do `Env`. Se o achado 3 de `security-privacy` for aceito (sem padrão), o caso "ausente vira `console`" passa a ser "ausente é recusado".                      | aceito → decisão 10 e `config/env.ts` (trava no `assertDeployable`, isolada pelo `termsVersion` que já existe); testes de `APP_URL` por `envSchema.safeParse` e de `MAIL_TRANSPORT` com mensagens; "ausente é recusado"                                                                                                |
| 5   | média | **A falha no envio não é testada.** A decisão 8 depende de um `.catch` num `send` sem `await`. Se ele faltar, a rejeição vira `unhandledRejection`, e o processo cai. Se ele logar o erro inteiro, o e-mail vai para o log. O `MemoryMailer` nunca rejeita, então nenhum teste passa por esse caminho.                                                                                                                                                                                              | plano, decisão 8; "Plano de testes" (nenhuma linha cobre o `send` rejeitado)                                                                              | Integração: `vi.spyOn(app.get(Mailer), "send").mockRejectedValueOnce(new Error("smtp refused for <email do teste>"))` e espião em `Logger.prototype.error`. Esperado: `202` igual ao normal; depois de `await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledOnce())`, nenhum argumento do log contém o e-mail. O Vitest já falha o arquivo em `unhandledRejection`, então o teste também pega a ausência do `.catch`.                                                                                                                                                                                                                                         | aceito → decisão 8; teste "Envio rejeitado"                                                                                                                                                                                                                                                                            |
| 6   | média | **Não há teste de que o limite por e-mail usa a chave normalizada.** O plano testa que `" Driver@Example.com "` acha a conta, mas não que conta no **mesmo** balde do `reset_request_email`. Uma implementação que gerasse a chave com o valor cru deixaria contornar o 3/h variando maiúsculas e espaços.                                                                                                                                                                                          | plano, decisão 9 e linha "E-mail com maiúsculas e espaços"                                                                                                | No mesmo teste, depois do pedido com a variação, `throttleRow("reset_request_email", { email: <minúsculo> })` tem `attempts = 1`. Ou então: 3 pedidos com variações diferentes do mesmo e-mail, de IPs diferentes, e o 4º dá `429`.                                                                                                                                                                                                                                                                                                                                                                                                                               | aceito → decisão 9 (chave normalizada pelo pipe); asserção no teste "E-mail com maiúsculas e espaços"                                                                                                                                                                                                                  |
| 7   | média | **O que acontece se os `clear` depois do commit falharem não está definido nem testado.** Se o `clear("login_email")` lançar depois do commit, a resposta é `500`: a senha já mudou e o token foi consumido, mas a pessoa não recebe a sessão. Como o `login_email` continua estourado, ela fica de fora, justamente o cenário que a decisão 6 quer evitar.                                                                                                                                         | plano, decisão 5.5 e decisão 6                                                                                                                            | Tratar os `clear` como melhor esforço: `try/catch` que loga só com `describeError` e devolve o `AuthResponse` mesmo assim. Teste: `vi.spyOn(app.get(ThrottleService), "clear").mockRejectedValueOnce(new Error())` → `200` com uma sessão que funciona.                                                                                                                                                                                                                                                                                                                                                                                                           | aceito → decisão 5.5; teste "`clear` depois do commit é melhor esforço"                                                                                                                                                                                                                                                |
| 8   | baixa | **Um token vencido não é renovado por um pedido novo pela rota.** O upsert sobre uma linha envelhecida (com o `created_at` recuado pelo `ageEmailToken`) só é exercitado pelo `issue` duplo, e com linhas novas.                                                                                                                                                                                                                                                                                    | plano, "Banco" (`issue`) e "Plano de testes", linha do prazo                                                                                              | `ageEmailToken(-1)` → `POST /request` → o token novo dá `200` no confirm e `emailTokenRow.expires_in_seconds` volta para perto de 3600.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | aceito, adaptado ao fim do upsert → teste "Token vencido renovado pela rota" (a linha vencida some no `issue`; o token novo vale)                                                                                                                                                                                      |
| 9   | baixa | **O ramo `console` do `MailModule` nunca é instanciado em teste.** A integração sempre usa `memory`, e o `mail.spec.ts` cria o `ConsoleMailer` à mão. Um erro na factory (por exemplo, ler o env cru e perder o padrão) só aparece no `pnpm dev:api`.                                                                                                                                                                                                                                               | plano, `mail/mail.module.ts` e "Infra de testes"                                                                                                          | Unit da factory, exportada como função pura `createMailer(transport)`: `console` → `ConsoleMailer`, `memory` → `MemoryMailer`. Fica no `mail.spec.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | aceito → `createMailer` em `mail/mail.module.ts`; caso no `mail.spec.ts`                                                                                                                                                                                                                                               |

Sem achado no isolamento do `MemoryMailer` entre arquivos paralelos: cada arquivo cria o próprio app
(`test/test-app.ts`) no próprio worker. A instância e os espiões em `hashLimiter` não são
compartilhados, e o `mailsTo` filtra pelo e-mail único do teste. O prazo pelo relógio do banco
(`ageEmailToken`, `expires_in_seconds`) segue o padrão do `ageSession`/`throttleRow` e está correto.

## Decisões do usuário

- 2026-12-04 (pré-aprovação, sessão principal): o usuário pré-aprovou todos os portões (A a D) deste
  ciclo. Orientações: o escopo é a linha 0005 do `docs/MVP.md` (com as mudanças do 0004), ou seja, a
  interface `Mailer` com implementação de dev/teste, `email_tokens`, a troca de senha que revoga todas
  as sessões e devolve uma sessão nova e a verificação de e-mail, mais o que o 0004 adiou (CORS pelo
  `configureApp` com origens canônicas, `https` em produção e app de teste com lista vazia;
  `frameworkErrors` com o handler exportado e testes unit de `500`/`414`; testes de integração de
  `413`/`text/plain`/URL malformada). O provedor de e-mail real continua uma decisão posterior. Seguir as
  convenções do 0003/0004: escopos de limite para os pedidos, `sha256`/HMAC nos tokens, relógio do
  banco, códigos `ApiError`, marcação de rotas e fixtures de teste. Teto de ~1.300 linhas; se passar,
  dividir (por exemplo, CORS/`frameworkErrors` num plano próprio), renumerar o `docs/MVP.md` e planejar
  só a primeira parte. "Em aberto" lista os padrões escolhidos, sem perguntas bloqueantes.
- 2026-12-04 (feature-planner, sob a pré-aprovação): a estimativa completa passou de ~1.900 linhas, então
  o trabalho foi dividido em **0005** (este: `Mailer`, `email_tokens`, recuperação de senha), **0006**
  (verificação de e-mail) e **0007** (CORS e `frameworkErrors`). O `docs/MVP.md` foi renumerado (+2 a
  partir do antigo 0006: excluir conta 0008, telas 0009, Pix 0010 … termos 0018), com as referências em
  "Decisões para o usuário" e nos pré-requisitos atualizadas. Os pré-requisitos ganharam o provedor de
  e-mail real e o `APP_URL` com `https://`.
- 2026-12-04 (consolidação, decisões da sessão principal sob a pré-aprovação do portão B): aceitos todos
  os achados altos e médios das lentes `security-privacy` e `testability`:
  - login cria a sessão só se o `password_hash` não mudou (`SELECT … FOR SHARE` + `INSERT` na mesma
    transação); a confirmação faz `UPDATE users` antes de `DELETE FROM sessions`; teste determinístico
    com portão em `hashLimiter.run`;
  - até 3 tokens válidos por usuário, todos apagados no uso (sem upsert); limpeza dos vencidos no
    `issue`;
  - `MAIL_TRANSPORT` sem padrão; a recusa em produção vai para o `assertDeployable`; a STACK.md diz que
    o dado sensível do log é o token; `APP_URL` testado pelo `envSchema.safeParse`; mensagens sempre
    conferidas;
  - contrato da tela do 0009 para o fragmento (`replaceState`, sem scripts de terceiros,
    `Referrer-Policy: no-referrer`, `POST` só no envio);
  - `users.password_changed_at = now()` na troca, com a carência antifraude registrada para 0010/0016;
  - testes de falha na transação (`SessionService.create` rejeitado → `500`, token válido, sessões
    antigas vivas, nova tentativa `200`), de confirm × confirm com portão, de `Mailer.send` rejeitado
    (`202`, nenhum e-mail no log) e da chave normalizada do `reset_request_email`;
  - `clear` depois do commit como melhor esforço, com teste.

  Baixos: `sendResetLink` separado para o painel de suporte (regra 12), aceito; corrida com a exclusão
  registrada no contrato do 0008, aceita; `createMailer` e o teste do token vencido renovado pela rota,
  aceitos. O limite nas confirmações e o expurgo agendado de `email_tokens` ficaram caros para o teto e
  foram para o **0006** (coesos com o ciclo de vida dos tokens e com a segunda confirmação). A estimativa
  ficou em **~1.520 linhas**, ~17% acima de ~1.300 (Em aberto 12). Status → `aprovado`.
- 2026-12-04 (Portão B, sessão principal, sob a pré-aprovação): respostas às perguntas da consolidação.
  1. **Tamanho:** aceito ~1.520 linhas, um PR em dois commits; a confirmação fica neste plano.
  2. **Carência antifraude após troca de senha:** 24 h como padrão `[A CONFIRMAR]`, nos planos de saque.
  3. **`password_changed_at` na exclusão:** sim, zerado no 0008 junto com os outros dados pessoais.
  4. **Números:** mantidos (link 60 min, 3/h por e-mail, 30/h por IP, até 3 links por conta), `[A CONFIRMAR]`.
- 2026-12-04 — **Portão C (aprovação antecipada)**, sessão principal, sob a pré-aprovação do usuário.
  Itens da auditoria aplicados agora (Status → `testado` depois deles; o teste manual da implementação
  conta como etapa 6):
  1. Notas > Testes, item 1: teste de concorrência do teto de 3 tokens em `email-token.int-spec.ts`
     (`Promise.all` de 6 `issue(userId, "password_reset")` → exatamente 3 linhas), provando que falha
     sem o `FOR NO KEY UPDATE` (removido temporariamente) e restaurando a trava.
  2. Extras baratos: `APP_URL` aceita só `http:`/`https:` (Notas > Segurança), com testes; guarda de que
     `EMAIL_TOKEN_MAX_VALID >= 1` (Notas > Modelagem, edge 15).

  Todo o resto das Notas fica para depois, como a auditoria indicou.

## Implementação

2026-12-04, feature-implementer. Em dois commits, como no Em aberto 12 (~1.800 linhas no total entre
código, testes e docs: ~610 inseridas em arquivos existentes de `apps`/`packages`, ~1.180 nos arquivos
novos, ~130 de docs).

**Commit 1 — infra de e-mail e tokens:**

- `apps/api/src/config/env.ts`, `env.spec.ts`: `APP_URL` (`z.url()` com `abort`, forma canônica,
  `https` obrigatório em produção, padrão `http://localhost:8081`), `MAIL_TRANSPORT` obrigatório
  (mensagem "required: use `console`…" quando ausente, "must be console or memory" para outro valor),
  `DEV_MAIL_TRANSPORTS` e a trava no `assertDeployable`; comentários 0016 → 0018.
- `apps/api/src/mail/` (novos): `mailer.ts`, `console.mailer.ts`, `memory.mailer.ts`, `mail.module.ts`
  (`createMailer`), `app-link.ts`, `mail.spec.ts`.
- `apps/api/src/auth/auth.constants.ts`: escopos `reset_request_ip`/`reset_request_email`,
  `EMAIL_TOKEN_TTL_MINUTES`, `EmailTokenPurpose`, `EMAIL_TOKEN_MAX_VALID`, `RESET_PASSWORD_PATH`.
- `apps/api/src/db/schema.ts` + `apps/api/drizzle/0005_email_tokens.sql`, `meta/0005_snapshot.json`,
  `meta/_journal.json` (gerados por `pnpm db:generate --name email_tokens`; SQL revisado: só a tabela
  com checks/índices/FK, o `ADD COLUMN password_changed_at` e a troca do check de escopos).
- `apps/api/src/db/schema.int-spec.ts`: `email_tokens` (formato, propósitos = `EMAIL_TOKEN_TTL_MINUTES`,
  prazo, vários por usuário, hash único), `password_changed_at` nulo, comentários 0006 → 0008.
- `apps/api/src/auth/email-token.service.ts`, `email-token.int-spec.ts` (novos).
- `apps/api/src/auth/throttle.service.ts` (`hitAll`) e `throttle.int-spec.ts`.
- `apps/api/src/auth/session-token.ts` (comentário), `auth.module.ts` (versão intermediária:
  `MailModule` e `EmailTokenService`), `test/auth-fixtures.ts` (versão intermediária: `emailTokenRows`,
  `ageEmailToken`), `vitest.integration.config.ts`, `apps/api/.env.example`.

**Commit 2 — pedido e confirmação:**

- `packages/shared/src/errors.ts`, `errors.test.ts` (`invalid_token`; comentário 0006/0011),
  `auth.ts`, `auth.test.ts` (`EMAIL_TOKEN_PATTERN`, `emailTokenSchema`, schemas e tipos do reset;
  comentário 0018).
- `apps/api/src/auth/password-reset.mail.ts`, `password-reset.service.ts`,
  `password-reset.controller.ts`, `password-reset.int-spec.ts` (novos).
- `apps/api/src/auth/auth.service.ts`: `login` com `hitAll` e sessão condicional (`FOR SHARE`),
  `refund`/`clear` depois da transação.
- `apps/api/src/auth/auth.module.ts` (controller e `PasswordResetService` exportado),
  `test/auth-fixtures.ts` (`mailsTo`, `tokenFromMail`, `deferred`, `gateNextHash`),
  `db/test-database.ts` (guarda com `reset_request_ip`), `app.routes.int-spec.ts` (`PUBLIC_ROUTES`).
- `docs/STACK.md`, `docs/MVP.md` (carência antifraude como decisão 6), este plano.

**Comandos e resultado:**

- No estado do commit 1 (antes de qualquer arquivo do commit 2): `pnpm format`, `pnpm check` (164
  testes unit da API), `pnpm db:migrate` (0005 aplicada no banco de dev) e `pnpm test:db` (187 testes):
  tudo verde.
- No estado final: `pnpm format` e `pnpm check` verdes; `pnpm db:migrate` sem pendências; `pnpm test:db`
  **3 vezes seguidas**, 211 testes em 7 arquivos, todas verdes.
- Prova das corridas: com o `WHERE … password_hash = …` do login removido de propósito, o teste "login
  × troca com portão" falha; com o `if (!consumed)` da confirmação removido, falham os três testes de
  corrida de token. Os dois arquivos foram restaurados depois.
- Scripts de CI: `ci-migrations-journal.sh` verde; `ci-migrations-append-only.sh` verde;
  `ci-migrations-applied.sh` verde no banco de dev; `ci-migrations-in-sync.sh` diz "No schema
  changes" e só reprova porque a migration nova ainda não está commitada (comportamento esperado,
  STACK.md "CI"); rodar de novo depois do commit.

**Desvios do plano:**

1. O teste existente "accepts exactly the scopes of THROTTLE_RULES" **precisou** de mudança: a lista de
   escopos testados é escrita à mão, então ganhou `reset_request_ip` e `reset_request_email` (o plano
   dizia "sem mudança").
2. `APP_URL` usa `z.url({ …, abort: true })`: sem o `abort`, um valor que não é URL gerava duas
   mensagens (a da URL e a da forma canônica). A mensagem continua sem ecoar o valor.
3. `MAIL_TRANSPORT` com valor desconhecido dá "must be console or memory (see .env.example)", e não a
   mensagem de "required" (que fica só para o valor ausente).
4. Nos testes de "confirmação completa" e "falha no meio da transação", as duas sessões antigas são a
   do `createUserWithSession` mais um login (e não dois logins), para gastar um hash a menos.
5. O texto do e-mail separa o link em linha própria (mesmas frases da decisão 12).

**Portão C (2026-12-04, feature-implementer, itens de "Decisões do usuário"):**

- `apps/api/src/auth/email-token.int-spec.ts`: teste "keeps at most 3 valid tokens under concurrent
  issues" (`Promise.all` de 6 `issue(userId, "password_reset")` → 3 linhas). Com o
  `.for("no key update")` removido de propósito do `issue`, falhou 3 de 3 vezes (6 linhas); com a
  trava restaurada (arquivo idêntico ao original), passou 5 de 5 vezes isolado.
- `apps/api/src/config/env.ts`, `env.spec.ts`: `APP_URL` só aceita `http:`/`https:` (mensagem "must
  use http:// or https://", sem ecoar o valor); testes com `ftp://x.test` e `ws://x.test`.
- `apps/api/src/auth/auth.constants.ts`: `EMAIL_TOKEN_MAX_VALID = atLeastOne(3)`, guarda de tipo que
  só aceita literal inteiro `>= 1` (o tipo continua `3`). Conferido à mão: `0`, `-1` e `1.5` dão
  `TS2345` no `tsc`; não há teste automatizado (seria um `@ts-expect-error` num arquivo só para isso).
- Os três arquivos são iguais nos commits 1 e 2, então as cópias do commit 1 no scratchpad não mudaram.
- Comandos: `pnpm format` (1 arquivo formatado), `pnpm check` verde (API 166 testes unit, shared 58) e
  `pnpm test:db` **2 vezes**, 212 testes em 7 arquivos, verdes. O teste manual da implementação conta
  como etapa 6 (Status → `testado`). Postgres já estava ligado e continua ligado.

## Auditoria

2026-12-04, implementation-auditor, sobre a árvore não commitada da `feat/auth-recovery`.
Verificado: `pnpm check` verde (cache do turbo; 164 unit da API, 58 do shared) e
`pnpm --filter @rastreio/api test:db` sem cache, 211 testes em 7 arquivos, verdes. As provas de
concorrência abaixo rodaram com `psql` no banco descartável `rastreio_test` (via `docker exec`), com
usuários sintéticos `audit-<uuid>@example.com`, apagados no fim. O banco de dev não foi tocado.

### Completude

Item a item contra "Módulos", "Banco", "Contratos", "Infra de testes", "Documentação" e "Arquivos":
**tudo o que foi planejado está presente.**

- Produção: `env.ts` (`APP_URL` canônica, `https` em produção, padrão local; `MAIL_TRANSPORT` sem
  padrão; `DEV_MAIL_TRANSPORTS` no `assertDeployable`, depois dos termos), `mail/` (os 5 arquivos e o
  `mail.spec.ts`), `password-reset.mail.ts`, `auth.constants.ts`, `email-token.service.ts` (o `issue`
  segue o SQL do plano literalmente, com `FOR NO KEY UPDATE`), `password-reset.service.ts` (ordem
  `findValid` → hash → `UPDATE users` → `consume` → `DELETE sessions` → `create` → `clear` de melhor
  esforço), controller, `hitAll`, login com `FOR SHARE` e `refund`/`clear` depois, módulo, schema.
- Migration `0005_email_tokens.sql`: só os três blocos previstos (tabela com checks, FK sem cascade e
  dois índices; `ADD COLUMN password_changed_at` nula; drop + add do check de escopos). O drop e o add
  do check ficam na mesma migration, e o migrator do Drizzle aplica as pendentes numa transação, então
  não há janela sem check. O `ADD CONSTRAINT` valida na hora, e todas as linhas existentes já estão
  na lista nova.
- Testes: todas as linhas do "Plano de testes" têm um teste correspondente (conferidos pelos títulos e,
  nas corridas, pelo corpo).
- Docs: STACK.md cobre tokens, fragmento + contrato das telas, transação da troca, login condicional,
  `Mailer`/`MAIL_TRANSPORT`, escopos, `hitAll`, a exceção de log (dizendo que o dado sensível é o
  token) e `mail/` na estrutura. MVP.md tem a carência antifraude. `.env.example` tem as duas linhas,
  com o aviso. Os comentários com número de plano foram renumerados (nenhum `0016`/`0006` antigo
  sobrou nos arquivos listados).
- Feito sem estar no plano, todos inofensivos e já listados em "Desvios": a mensagem
  `MAIL_TRANSPORT_UNKNOWN`, o `abort: true` do `APP_URL`, a mudança no teste de escopos, as sessões
  antigas criadas por `createUserWithSession` + login e o link em linha própria no texto. Há também
  extras pequenos não citados: `DEFAULT_APP_URL` exportado, os helpers `invalidCredentials()`/
  `LOGIN_SCOPES` no `AuthService` e o `refundOnCapacity(LOGIN_SCOPES, …)` no lugar de `taken`
  (equivalente, porque nesse ponto os três escopos já foram tomados).
- Pendência de processo (já registrada): `ci-migrations-in-sync.sh` só fica verde depois do commit.

### Edge cases

| #   | Caso                                                                                                                                                                                                                      | Resultado                           | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Teto de 3 tokens com `issue` concorrentes** (pedido HTTP + painel de suporte, ou rajada de IPs diferentes)                                                                                                              | **trata**                           | Provado com 12 transações do `issue` em paralelo (o SQL do serviço, com `pg_sleep(0.05)` depois da trava): **3** válidos. Sem o `FOR NO KEY UPDATE`: **7**. Em READ COMMITTED, o `DELETE` que vem depois da trava tira um snapshot novo e enxerga o `issue` anterior. **Nenhum teste cobre isso**: remover a trava deixa os 211 testes verdes (ver Notas, "agora").                                                                                                                  |
| 2   | Ordem do "mais novo" quando dois `issue` disputam a trava                                                                                                                                                                 | falha de forma segura               | `created_at = now()` é o início da transação, não o instante do commit. Uma transação que começou antes e pegou a trava depois grava um `created_at` menor, e o próximo `issue` pode descartar o link mais recente em vez do mais antigo. O teto continua valendo; só a escolha de qual link sobra pode inverter, em corridas de milissegundos. Aceitável.                                                                                                                           |
| 3   | **Deadlock** entre confirmação (`UPDATE users` → `DELETE email_tokens` → `DELETE sessions` → `INSERT sessions`), login (`FOR SHARE` → `INSERT sessions`) e `issue` (`FOR NO KEY UPDATE` → `DELETE`/`INSERT email_tokens`) | **trata**                           | As três transações pegam primeiro a linha de `users` e depois só tocam linhas de tabelas filhas, cujo FK pede `FOR KEY SHARE` na mesma linha de `users`, compatível com a trava que a própria transação já tem. Nenhuma espera por algo que a outra segura antes de `users`, então não há ciclo. `SessionService.renew`/`revoke` são comandos únicos que não esperam `users`. Prova: 6 logins + 2 `issue` + 1 confirmação intercalados, sem deadlock.                                |
| 4   | **Login trava primeiro** (`FOR SHARE` tomado; a troca chega durante o `INSERT` da sessão)                                                                                                                                 | **trata**                           | Provado com `psql`: login segura o `FOR SHARE` por 300 ms, a troca chega 100 ms depois, espera e, ao continuar, o `DELETE FROM sessions` apaga a sessão do login: sobra **1** sessão (a da troca). O teste de integração cobre só o outro ramo (troca primeiro → `401`).                                                                                                                                                                                                             |
| 5   | Troca trava primeiro, login já tinha verificado a senha antiga                                                                                                                                                            | **trata**                           | Teste "refuses a login with the old password…" (portão determinístico; o implementador mostrou que falha sem o `WHERE password_hash`).                                                                                                                                                                                                                                                                                                                                               |
| 6   | Login concorrente com a troca para a **mesma** senha em texto                                                                                                                                                             | falha de forma segura               | O hash novo tem outro sal, então o login dá `401` com a senha "certa". Raro; a pessoa tenta de novo.                                                                                                                                                                                                                                                                                                                                                                                 |
| 7   | Fluxo contínuo de logins `FOR SHARE` impedindo o `UPDATE` da troca (starvation)                                                                                                                                           | falha de forma segura (teórico)     | Bloqueios de linha compatíveis não respeitam fila. Na prática, cada `FOR SHARE` dura poucos ms e o login é limitado por `login_ip`/`login_email_ip`/`login_email`.                                                                                                                                                                                                                                                                                                                   |
| 8   | Token usado duas vezes, em paralelo; token de outra conta; token de outro propósito; token que vence durante o hash; outro token da conta usado durante o hash                                                            | **trata**                           | `DELETE … RETURNING` com `user_id`, `purpose` e `expires_at > now()`; testes em `email-token.int-spec.ts` e "races".                                                                                                                                                                                                                                                                                                                                                                 |
| 9   | Falha no meio da transação da confirmação                                                                                                                                                                                 | **trata**                           | Teste com `SessionService.create` rejeitado: token, sessões, `email_verified_at` e `password_changed_at` intactos, e a nova tentativa dá `200`.                                                                                                                                                                                                                                                                                                                                      |
| 10  | `clear` depois do commit falha                                                                                                                                                                                            | **trata**                           | `try/catch` por escopo, com log só pelo `describeError`, e teste. O `clear` de `login_email_ip` vale só para o IP da confirmação; os outros IPs continuam trancados até a janela vencer (como o plano diz).                                                                                                                                                                                                                                                                          |
| 11  | `Mailer.send` **rejeita**                                                                                                                                                                                                 | **trata**                           | `.catch` → `describeError`; teste com o e-mail na mensagem do erro confere que ele não vai ao log.                                                                                                                                                                                                                                                                                                                                                                                   |
| 12  | `Mailer.send` **lança de forma síncrona** (um provedor futuro com função não `async`)                                                                                                                                     | quebra (latente)                    | `void this.mailer.send(…).catch(…)` não pega um `throw` síncrono: ele sobe pelo `request`, a resposta vira `500` (diferente do `202` de conta inexistente, o que revela a conta) e o token já foi emitido. Hoje nenhum transporte faz isso. **Depois**, no plano do provedor: `Promise.resolve().then(() => this.mailer.send(m))` ou contrato documentado.                                                                                                                           |
| 13  | Usuário some entre o `SELECT` do `request` e o `issue` (exclusão concorrente, 0008)                                                                                                                                       | quebra (latente, só depois do 0008) | `issue` lança `Error("user not found")` → `500` no `request`, em vez de `202` silencioso. Hoje não há exclusão. **Depois** (0008): quando acrescentar `deleted_at IS NULL`, o `issue` deve devolver `null` e o `sendResetLink` não enviar, sem `500`. O contrato do plano diz "sem linha → nenhum token, nenhum e-mail", mas o código atual lança.                                                                                                                                   |
| 14  | Fuso horário                                                                                                                                                                                                              | **trata**                           | Todo prazo é calculado no banco (`now()`, `make_interval`), e o texto do e-mail diz "60 minutos", sem horário absoluto.                                                                                                                                                                                                                                                                                                                                                              |
| 15  | Limites numéricos: `EMAIL_TOKEN_MAX_VALID = 1` / `0`                                                                                                                                                                      | trata / quebra (só por config)      | `1` → `LIMIT 0`: apaga os válidos e insere, funciona. `0` → `LIMIT -1`: erro do Postgres em todo pedido. É constante de código, então o risco é baixo; um `satisfies`/assert `>= 1` custaria uma linha (depois).                                                                                                                                                                                                                                                                     |
| 16  | `APP_URL` com esquemas estranhos fora de produção                                                                                                                                                                         | falha de forma segura               | `node`: `ftp://x.test` e `ws://x.test` passam (origem canônica), e o link sai quebrado. `HTTP://X.test`, `:443` explícito e `user:pw@` são recusados. Produção exige `https://`. `APP_URL=` vazio derruba o boot em vez de cair no padrão (seguro).                                                                                                                                                                                                                                  |
| 17  | `MAIL_TRANSPORT=console` num ambiente que esqueceu `NODE_ENV=production`                                                                                                                                                  | falha de forma segura               | Só acontece se alguém escrever `console` explicitamente (não há padrão), e o boot emite o `warn`. Em produção, a trava do mail no `assertDeployable` é inalcançável hoje (a dos termos vem antes), mas tem cobertura unitária isolada.                                                                                                                                                                                                                                               |
| 18  | Exposição do `ConsoleMailer`                                                                                                                                                                                              | trata, por desenho                  | Loga o link (credencial de 60 min) e o destinatário mascarado. `maskEmail` de um local de 1 letra (`a@x.com` → `a***@x.com`) revela o local inteiro, e o domínio fica sempre visível. Só em máquina local; aceito.                                                                                                                                                                                                                                                                   |
| 19  | Enumeração pelo tempo do pedido                                                                                                                                                                                           | resíduo aceito                      | A conta existente faz mais uma transação de 3 comandos (Em aberto 3).                                                                                                                                                                                                                                                                                                                                                                                                                |
| 20  | Determinismo dos testes                                                                                                                                                                                                   | **trata**, com uma ressalva         | As corridas que importam usam o portão (`mockImplementationOnce` em `hashLimiter.run`), e o `Promise.all` de confirm × confirm tem resultado igual nos dois caminhos. Ressalvas: o espião global em `Logger.prototype.error` no teste de envio rejeitado (`toHaveBeenCalledOnce`) falharia se outro erro fosse logado no mesmo worker durante o `waitFor`, o que hoje não acontece. "4º descarta o mais antigo" depende de `created_at` distintos entre transações sequenciais (µs). |

### Notas

| Aspecto                         | Nota | O que falta para 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Agora ou depois                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corretude das regras de negócio | 9    | (a) `issue` sem usuário deveria emitir nada e não lançar (edge 13), para o `request` manter o `202`; (b) proteger o `send` síncrono (edge 12).                                                                                                                                                                                                                                                                                                                                                                                                                         | **Depois**: (a) só se manifesta com a exclusão do 0008, que já vai mexer nessa consulta; (b) só com o provedor real, cujo plano define o contrato do `send`.                                                                                                                                                     |
| Modelagem / design              | 9    | Derivar ou checar que `EMAIL_TOKEN_MAX_VALID` = `THROTTLE_RULES.reset_request_email.limit` (hoje é só comentário) e que é `>= 1` (edge 15); o tipo `Executor` aparece duplicado em `session.service.ts` e `email-token.service.ts`.                                                                                                                                                                                                                                                                                                                                    | Depois: são constantes estáveis e a duplicação é de uma linha; pode entrar no 0006, que mexe nos dois arquivos.                                                                                                                                                                                                  |
| Legibilidade                    | 9    | O log da falha de envio sai com o prefixo "Request failed:" do `describeError`, que confunde (não é uma requisição HTTP que falhou); um contexto como `logger.error("password reset mail failed\n" + describeError(e))` resolveria.                                                                                                                                                                                                                                                                                                                                    | Depois: só cosmético.                                                                                                                                                                                                                                                                                            |
| Testes                          | 8    | (1) **Nenhum teste prova o teto de 3 sob concorrência**: sem o `FOR NO KEY UPDATE`, o teto vira 7 (provado) e os 211 testes continuam verdes. Falta, em `email-token.int-spec.ts`, algo como `await Promise.all(Array.from({ length: 6 }, () => issue(userId, "password_reset")))` e então `emailTokenRows` com tamanho 3 (com a trava passa sempre; sem ela falha quase sempre). (2) O ramo "login trava primeiro e a troca apaga a sessão dele" (edge 4) não tem teste de integração. (3) O espião global em `Logger.prototype.error` poderia filtrar pela mensagem. | (1) **Agora**: é a única guarda de um invariante que o plano escolheu explicitamente (decisão 2, "para o teto valer sob concorrência"), custa ~10 linhas e é determinístico com o código correto. (2) e (3) depois: (2) foi provado aqui com `psql` e o resultado é o mesmo nas duas ordens; (3) não falha hoje. |
| Escalabilidade                  | 8    | Sem expurgo agendado de `email_tokens` nem índice em `expires_at` (tabela limitada a 3 linhas por usuário e propósito, mas usuários que nunca voltam deixam linhas mortas); envio fora da resposta sem fila nem backpressure; starvation teórica do `UPDATE` sob `FOR SHARE` (edge 7).                                                                                                                                                                                                                                                                                 | Depois: o expurgo já está no 0006; a fila/outbox é do plano do provedor real; a starvation é teórica com os limites atuais.                                                                                                                                                                                      |
| Segurança / privacidade         | 9    | `APP_URL` aceita `ftp:`/`ws:` fora de produção (exigir `http:`/`https:`); `maskEmail` revela locais de 1 letra; confirmação sem limite (já movida para o 0006); enumeração por tempo (aceita).                                                                                                                                                                                                                                                                                                                                                                         | Depois: nada disso é explorável em produção hoje (a produção exige `https`, e o `ConsoleMailer` é recusado lá); o limite da confirmação tem plano.                                                                                                                                                               |
| Manutenibilidade                | 9    | Os mesmos itens de "modelagem"; a lista `THROTTLE_SCOPES` do teste de schema continua escrita à mão (desvio 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Depois.                                                                                                                                                                                                                                                                                                          |
| Documentação                    | 9    | O contrato de exclusão de `email_tokens` (apagar **antes** de `sessions`, `deleted_at IS NULL` no `UPDATE` da confirmação e no `issue`) só existe neste plano, não na STACK.md, e o 0008 pode não ler o 0005.                                                                                                                                                                                                                                                                                                                                                          | Depois: registrar na STACK.md (ou no MVP.md, linha do 0008) quando o 0008 for planejado; não afeta este PR.                                                                                                                                                                                                      |

**Agora (antes do commit):** só o teste de concorrência do teto de 3 tokens em `email-token.int-spec.ts`
(Notas > Testes, item 1). Todo o resto pode ficar para depois, pelos motivos da tabela.

## Testes manuais

2026-12-04, feature-implementer, com o build (`pnpm build`) e `node apps/api/dist/main.js` rodando da
raiz do repositório (sem `.env` lido), variáveis só na linha de comando, porta 3999, banco de dev:

- Boot sem `MAIL_TRANSPORT`: sai com código 1 e "required: use `console` on a local machine (see
  .env.example) → at MAIL_TRANSPORT".
- Boot com `NODE_ENV=production`, `MAIL_TRANSPORT=console`, `APP_URL=https://app.test` e segredo: sai
  com código 1, mas pela trava dos termos (`"draft"`), que vem antes. A trava do provedor de e-mail
  fica coberta pelo `env.spec.ts` com termos publicados.
- Boot com `MAIL_TRANSPORT=console`: o log mostra o aviso do `ConsoleMailer` ("password reset links are
  written to this log…").
- Usuário sintético `test-<uuid>@example.com`: cadastro `201`, login (sessão antiga), pedido `202` com
  `Cache-Control: no-store`; pedido para um e-mail sem conta, `202`. O log mostrou `to: t***@example.com`
  e o link `http://localhost:8081/reset-password#token=<43>`; o e-mail completo não aparece no log.
- Confirmação com o token do log: `200`, `emailVerified: true`. Sessão antiga em `/auth/me` → `401`;
  sessão nova → `200`. Mesmo token de novo → `400 {"code":"invalid_token"}`. Login com a senha antiga
  → `401`; com a nova → `200`. `password_changed_at` e `email_verified_at` preenchidos.
- Novo pedido: a linha de `email_tokens` tem `token_hash = sha256(token)` em hex minúsculo, o token puro
  não aparece na linha, e o prazo é de 3.600 s.
- Servidor parado com `kill`; processo encerrado e porta 3999 livre. Ficaram no banco de dev o usuário
  sintético, um token pendente (vence em 60 min) e as linhas de `auth_throttles` (expurgadas pelo
  próprio serviço).
