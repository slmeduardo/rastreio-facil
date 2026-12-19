# 12 — Painel de suporte

- **Status:** entregue
- **Branch:** `feat/support-admin`
- **Regras:** 12 de [business-rules.md](../../product/business-rules.md);
  [0043](../../decisions/0043-support-admin-approval.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O suporte entende qualquer conta ou carga sem abrir o banco: acha a pessoa, vê as cargas, o dinheiro, os alertas de
fraude e as conferências de caixa, bloqueia uma conta com motivo e manda um link de redefinição de senha. Tudo pelo
site, num acesso separado e forte, e cada ação fica num registro que ninguém apaga. Deu certo quando um administrador
entra com senha e código, acha o motorista de um alerta, bloqueia a conta com motivo, e o registro mostra quem, quando,
de onde, antes e depois.

## Decisões fixas

Em 2026-12-18 o dono pediu que o trabalho seguisse sem esperar por ele ("vai embora fazendo, se precisar trocar a
gente vai fazendo"). As escolhas abaixo são padrões do Claude, listadas também em "Riscos e em aberto".

| Tema                   | Decisão                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contas do painel       | Tabela própria `admins`, separada de `users`: e-mail, senha (argon2id, a mesma de hoje) e papel. Só nasce por um comando no servidor (`pnpm --filter @rastreio/api admin:create`), nunca pelo site                            |
| Papéis                 | `superadmin` (tudo do painel) e `support` (só leitura e link de senha; sem bloquear e sem dinheiro)                                                                                                                           |
| Segundo fator          | Código de 6 dígitos por e-mail, válido por 10 min, uma vez só, depois da senha certa. TOTP (aplicativo autenticador) fica para quando houver a dependência aprovada                                                           |
| Sessão                 | Tabela `admin_sessions` própria; cai com 30 min parada ou 8 h no total; token com o mesmo formato opaco de hoje, num cabeçalho só do painel                                                                                   |
| Onde pode entrar       | `ADMIN_ALLOWED_IPS` (IPs e CIDRs). Obrigatória em produção; fora dela, vazia aceita só a própria máquina. Fora da lista, as rotas do painel dão `404`                                                                         |
| Registro               | `admin_actions`, só de inclusão: quem, quando, IP, ação, alvo, motivo (obrigatório nas ações que mudam algo), antes e depois. Ler pontos de GPS, abrir o canhoto e revelar dado mascarado também entram, com motivo           |
| Dados mascarados       | E-mail (`ed***@gm***.com`), CPF (`***.456.789-**`) e chave Pix aparecem mascarados; "Revelar" pede motivo e fica registrado                                                                                                   |
| O que o painel faz     | Buscar conta por e-mail ou id; ver conta, cargas, linha do tempo, cobertura, carteira, saques, créditos, bloqueio; ver alertas de fraude e conferências de caixa; bloquear conta (`superadmin`, motivo); mandar link de senha |
| O que o painel não faz | Não cria nem move dinheiro, não vê nem define senha, não desbloqueia, não apaga registro                                                                                                                                      |
| Ações de dinheiro      | Nenhuma nesta parte. Quando vierem (usar o fundo, estorno), entram com aprovação de um segundo `superadmin` (0043)                                                                                                            |
| Site                   | Rotas `/admin/...` só na web, com a casca própria do painel (sem as abas do app) e o padrão visual Luz de Posto                                                                                                               |

## Fora do escopo

| Item                                              | Onde entra                               |
| ------------------------------------------------- | ---------------------------------------- |
| Chat de suporte                                   | Depois do lançamento; hoje é e-mail      |
| Versão do app, aparelho e permissões do motorista | Parte 07, que cria esses dados           |
| Ações de dinheiro com segundo aprovador           | Quando o dono definir quais              |
| Desbloquear conta                                 | Só se o dono pedir                       |
| Mapa no painel                                    | Os pontos aparecem em lista; mapa depois |

## Arquivos

Dono: `database` nas migrations; `backend` na API e no `shared`; `mobile-ui` no site; `test-engineer` nos testes.

```text
packages/shared/src/admin.ts            criar    contratos do painel
apps/api/drizzle/0037_support_admin.sql criar    admins, admin_sessions, admin_login_codes, admin_actions; gatilhos
apps/api/src/db/schema.ts               alterar  tabelas novas
apps/api/src/config/env.ts              alterar  ADMIN_ALLOWED_IPS
apps/api/src/admin/                     criar    login com código, sessão, guarda de IP e papel, registro, rotas do painel, comando admin:create
apps/mobile/src/app/admin/              criar    rotas do site do painel
apps/mobile/src/features/admin/         criar    telas do painel
docs/architecture/admin.md              criar
docs/architecture/overview.md, CHANGELOG.md, docs/product/launch-checklist.md alterar
```

## Contratos

```ts
// Tudo sob /admin, com o cabeçalho x-admin-session (exceto o login). Fora de ADMIN_ALLOWED_IPS: 404.
// POST /admin/login            { email, password } → 200 { challengeId } (sempre, para não revelar contas) | 429
// POST /admin/login/verify     { challengeId, code } → 200 { token, admin: { email, role } } | 401 | 429
// POST /admin/logout
// GET  /admin/users?query=     → contas, mascaradas
// GET  /admin/users/:id        → conta, cargas, carteira, saques, créditos, bloqueio, alertas
// GET  /admin/loads/:id        → carga, linha do tempo, cobertura, canhoto (só metadados)
// POST /admin/loads/:id/points { reason } → pontos (registrado)
// POST /admin/loads/:id/receipt { reason } → foto (registrado)
// POST /admin/users/:id/reveal { field: "email" | "cpf" | "pixKey", reason } → valor (registrado)
// POST /admin/users/:id/ban     { reason } → só superadmin (registrado, antes e depois)
// POST /admin/users/:id/password-reset { reason } → manda o link de sempre (registrado)
// GET  /admin/fraud-flags, GET /admin/cash-reconciliations, GET /admin/actions
```

| Onde          | Texto                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------- |
| Login         | "Painel do suporte" / "Enviamos um código para o seu e-mail."                                 |
| Motivo        | "Motivo (fica registrado)"                                                                    |
| Bloquear      | "Bloquear conta" / "A pessoa sai na hora e não entra mais. Não dá para desfazer pelo painel." |
| Sem permissão | "Seu papel não permite esta ação."                                                            |

## Etapas

1. **Banco, login e registro.** Fecha AC-12.1 a AC-12.4.
2. **Rotas do painel.** Fecha AC-12.5 a AC-12.7.
3. **Site do painel.** Fecha AC-12.8.
4. **Documentos, revisão e PR.**

## Critérios de aceite

### AC-12.1 — Entrar com senha e código

- **Dado** um administrador criado pelo comando
- **Quando** ele manda a senha certa e depois o código do e-mail
- **Então** recebe a sessão; com senha errada a resposta é a mesma de uma conta que não existe, o código vale uma vez
  só e por 10 min, e tentativas demais dão `429`
- **Prova:** teste `apps/api/src/admin/admin-auth.int-spec.ts`

### AC-12.2 — Sessão curta e separada

- **Dado** uma sessão do painel
- **Quando** passa 30 min parada ou 8 h no total, ou alguém usa um token de usuário comum
- **Então** recebe `401`; um token do painel também não serve nas rotas do app
- **Prova:** teste `apps/api/src/admin/admin-auth.int-spec.ts`

### AC-12.3 — Só de onde pode

- **Dado** `ADMIN_ALLOWED_IPS` com uma rede
- **Quando** uma requisição chega de fora dela
- **Então** toda rota do painel responde `404`
- **Prova:** teste `apps/api/src/admin/admin-auth.int-spec.ts`

### AC-12.4 — Registro que ninguém apaga

- **Dado** ações do painel
- **Quando** alguém tenta mudar ou apagar `admin_actions` direto no banco
- **Então** o banco recusa; e uma ação que muda algo sem motivo é recusada pela API
- **Prova:** teste `apps/api/src/admin/admin-actions.int-spec.ts`

### AC-12.5 — Ver sem expor

- **Dado** uma conta com CPF e chave Pix
- **Quando** o suporte busca e abre a conta
- **Então** vê e-mail, CPF e chave mascarados; revelar pede motivo e entra no registro; ver os pontos ou o canhoto
  também entra
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-12.6 — Bloquear com motivo

- **Dado** um `superadmin` e um `support`
- **Quando** cada um tenta bloquear uma conta com motivo
- **Então** o `support` recebe `403`; o `superadmin` bloqueia, e o registro guarda antes e depois
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-12.7 — Alertas, caixa e link de senha

- **Dado** alertas de fraude e conferências de caixa
- **Quando** o suporte abre as listas e manda um link de senha com motivo
- **Então** vê as listas mais novas primeiro, e o link sai pelo e-mail de sempre, registrado
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-12.8 — Site do painel

- **Dado** o site em `/admin`
- **Quando** o administrador entra, busca a conta de um alerta e bloqueia com motivo
- **Então** cada tela mostra os dados mascarados e o diálogo de motivo, e o `support` não vê o botão de bloquear
- **Prova:** teste `apps/mobile/src/features/admin/admin-screens.web.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                      | Padrão se ninguém responder                                     |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| Código por e-mail é mais fraco que um app autenticador | Aceito no MVP; trocar por TOTP pede uma dependência nova        |
| Quem cria o primeiro `superadmin`                      | O dono, pelo comando no servidor                                |
| Segundo aprovador para dinheiro (0043)                 | Sem ações de dinheiro nesta parte, então não precisa ainda      |
| `ADMIN_ALLOWED_IPS` sem VPN                            | O dono define os IPs no deploy (parte 13)                       |
| O painel roda no mesmo site do embarcador              | Rotas e sessão separadas; um domínio próprio fica para o deploy |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                                   | Por quê                                                                                                     |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A busca aceita só o e-mail completo ou o id, e cada busca entra no registro (com um hash, nunca o e-mail) | Revisão de segurança: a busca por prefixo deixava reconstruir o e-mail letra por letra, driblando a máscara |
| O bloqueio e o registro dele acontecem na mesma transação, com a linha da conta travada                   | Revisão: um bloqueio sem registro, ou dois bloqueios com o autor errado, eram possíveis                     |
| Teto de 20 códigos errados por administrador em 24 h; ao estourar, novos códigos param por 24 h           | Revisão: com a senha e um IP liberado, o código de 6 dígitos cedia em semanas                               |
| O link de senha é registrado antes de sair                                                                | Nenhum e-mail sai sem rastro                                                                                |
| A posição exata do canhoto só aparece em "Ver canhoto", com motivo                                        | É a posição do motorista                                                                                    |
| Entrar, errar o código e sair também entram no registro                                                   | Rastro completo de quem usou o painel                                                                       |
| `ADMIN_ALLOWED_IPS` recusa `/0`                                                                           | Uma faixa assim abriria o painel para a internet                                                            |
| Ver pontos e canhotos tem limite de 60 por hora por administrador                                         | Evita extrair dados em massa                                                                                |
| A sessão do painel fica no `sessionStorage` e some ao fechar a aba                                        | Sessão curta também no navegador                                                                            |
| O cabeçalho `x-admin-session` aparece no CORS de todas as rotas                                           | Limite do `@fastify/cors` global; aceito e anotado em `admin.md`                                            |
