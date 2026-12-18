# 03 — Telas de conta

- **Status:** entregue
- **Branch:** `feat/account-ui`
- **Regras:** 3 e 13 de [business-rules.md](../../product/business-rules.md)

## Objetivo

Entrar, criar conta, esqueci a senha, nova senha, confirmar e-mail, Minha conta e excluir conta passam para o visual
do protótipo aprovado, e a conta ganha um nome. Deu certo quando o dono percorre o
[modelo clicável](https://claude.ai/artifact/5n6aw3BjCPav2okBo4wqKs) no app e no site e nada o surpreende.

## Decisões fixas

Aprovadas pelo dono em 2026-12-18, sobre o modelo clicável.

| Tema                | Decisão                                                                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome no cadastro    | Motorista: "Seu primeiro nome". Embarcador: "Nome da empresa". Obrigatório para contas novas ([0051](../../decisions/0051-name-at-signup.md))                                                                                                         |
| Contas sem nome     | As contas de teste que já existem ficam sem nome. Onde o nome apareceria, aparece o e-mail                                                                                                                                                            |
| Trocar o nome       | Em Minha conta, na tela "Alterar nome" ([0056](../../decisions/0056-editable-name.md))                                                                                                                                                                |
| Senha mínima        | 10 caracteres para criar conta e para trocar a senha. O login aceita as senhas que já existem ([0055](../../decisions/0055-password-minimum-ten.md))                                                                                                  |
| Cabeçalho do Início | Motorista: "Olá, {nome}". Embarcador: o nome da empresa. Nos dois, o e-mail completo continua logo abaixo: o nome é escolhido pela pessoa, e o e-mail é o que identifica a conta. Sem nome: "Você entrou como {e-mail}", como na parte 02             |
| Confirmar e-mail    | Aviso "Foi você?" · "Só confirme se foi você quem criou uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página." · "Confirmar libera o saque da carteira." Nunca mostra o e-mail da sessão aberta: o link pode ser de outra conta |
| Excluir com saldo   | Aviso com o valor e caixa "Aceito perder"; o motorista vê também "Ir para a carteira". Crédito do embarcador não se saca ([0042](../../decisions/0042-deleted-account-balance.md))                                                                    |
| Excluir com carga   | Sem a menção às 96 horas. "Interromper a viagem" só entra no texto quando existir (partes 14 e 05). A API diz só a situação da carga, não qual é: o aviso não mostra o cartão da carga, e o botão leva ao Início                                      |
| Termos              | Ganham o parágrafo do nome. As regras de dinheiro mudam na parte 14                                                                                                                                                                                   |
| Marcador de estado  | Componente novo `Chip` no design system, para "Pendente" e "Confirmado"; as partes 04 e 05 também usam                                                                                                                                                |
| Dependências        | Nenhuma nova                                                                                                                                                                                                                                          |

## Fora do escopo

| Item                                                           | Onde entra                               |
| -------------------------------------------------------------- | ---------------------------------------- |
| Regras de dinheiro nos termos (R$ 7 na entrega, saque de R$ 7) | Parte 14                                 |
| Texto final dos termos, com revisão jurídica                   | Parte 13                                 |
| CPF e chave Pix no primeiro saque                              | Parte 05                                 |
| Botão "Interromper viagem"                                     | Parte 05                                 |
| Mostrar ao embarcador o primeiro nome do motorista da carga    | Parte 04                                 |
| Banimento; e-mail de verdade                                   | Partes 09 e 11                           |
| Nome nos e-mails enviados                                      | Não entra: os e-mails continuam sem nome |

## Arquivos

```text
packages/shared/src/
  auth.ts                          alterado (backend): nameSchema, name no cadastro e no usuário, 10 caracteres
apps/api/src/
  db/schema.ts                     alterado (database): coluna name e checks
  drizzle/0029_user_name.sql       novo (database): gerado por pnpm db:generate
  auth/auth-user.ts                alterado (backend): name no usuário
  auth/auth.service.ts             alterado (backend): grava o nome no cadastro
  auth/auth.controller.ts          alterado (backend): PATCH /auth/me
  auth/account-deletion.*          alterado (backend): apaga o nome
docs/architecture/auth.md          alterado (orquestrador)
apps/mobile/src/
  components/ui/chip.tsx           novo (mobile-ui), com entrada na galeria
  features/auth/                   login, cadastro, esqueci a senha, nova senha, role-choice (mobile-ui)
  features/account/                Minha conta, alterar nome, confirmar e-mail, excluir conta (mobile-ui)
  features/legal/terms-content.ts  alterado (mobile-ui): parágrafo do nome
  app/(app)/edit-name.tsx          novo (mobile-ui): por cima das abas, voltar leva a Conta
  navigation/app-tabs.tsx          alterado (mobile-ui): subtítulo com o nome
  navigation/sections.ts           alterado (mobile-ui): /edit-name fica na seção Conta
  api/auth-api.ts                  alterado (mobile-ui): updateName
```

Os testes de cada etapa são do `test-engineer`.

## Contratos

### API

| Rota                | Corpo      | Resposta              | Erros                                        |
| ------------------- | ---------- | --------------------- | -------------------------------------------- |
| `POST /auth/signup` | `+ name`   | `{ token, user }`     | `invalid_body` sem nome ou com nome inválido |
| `GET /auth/me`      | —          | `{ user }` com `name` | —                                            |
| `PATCH /auth/me`    | `{ name }` | `{ user }`            | `invalid_body`; `unauthorized`               |

- `nameSchema`: normaliza em NFC, tira espaços das pontas e troca espaços internos por um só; de 1 a 60
  caracteres (code points), com pelo menos uma letra; recusa controle, formatação (bidi, largura zero),
  surrogate, uso privado e separadores de linha/parágrafo. Não exige uma palavra só ("Ana Paula" vale).
- `authUserSchema` ganha `name: string | null`. Ao ler a sessão guardada no aparelho, a falta de `name` vira `null`:
  ninguém é deslogado ao atualizar o app.
- `PASSWORD_MIN_LENGTH` passa a 10. O login continua sem mínimo.

### Banco

- `users.name text` que aceita vazio, com check de 1 a 60 caracteres.
- `users_deleted_anonymized` passa a exigir `name IS NULL`. A exclusão grava `name = null`, e o inventário marca a
  coluna como anonimizada.
- O nome nunca vai para log, nem no corpo de erro.

### Textos

| Onde                            | Texto                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, cabeçalho                | "Rastreio Fácil" · "Rastreio de cargas por código"                                                                                                                                                                                                                                                                                                |
| Login, apoio                    | "Entre com o seu e-mail e senha."                                                                                                                                                                                                                                                                                                                 |
| Login, muitas tentativas        | Aviso "Muitas tentativas" · "Espere {m:ss} para tentar de novo, ou troque a senha.", contando; senha e "Entrar" desligados, e durante a espera só o link "Esqueci a senha" aparece                                                                                                                                                                |
| Cadastro, tipo                  | "Sou embarcador" · "Mando cargas e acompanho pelo site"; "Sou motorista" · "Transporto e uso o app no celular"                                                                                                                                                                                                                                    |
| Cadastro, nota                  | "Uma conta tem um tipo só. Para usar os dois, crie outra conta com outro e-mail."                                                                                                                                                                                                                                                                 |
| Nome, motorista                 | "Seu primeiro nome" · "O embarcador da carga vê só este nome."                                                                                                                                                                                                                                                                                    |
| Nome, embarcador                | "Nome da empresa" · "Aparece no topo do site e para o motorista da carga."                                                                                                                                                                                                                                                                        |
| Senha                           | "Pelo menos 10 caracteres"                                                                                                                                                                                                                                                                                                                        |
| Termos, caixa                   | "Li e aceito os termos de uso e a política de privacidade"                                                                                                                                                                                                                                                                                        |
| Esqueci a senha                 | "Mandamos um link para criar uma senha nova." · depois: "Confira o seu e-mail" · "Se existir uma conta com {e-mail mascarado}, o link chega em alguns minutos. Veja também o spam."                                                                                                                                                               |
| Nova senha                      | "Ao salvar, você sai dos outros aparelhos." Com alguém logado no aparelho, continua o aviso de hoje: "Você está conectado como {e-mail mascarado}. Ao salvar a nova senha, você entra na conta deste link …". O app não sabe de qual conta é o link                                                                                               |
| Confirmar e-mail                | Aviso "Foi você?" · "Só confirme se foi você quem criou uma conta no Rastreio Fácil com {e-mail mascarado}. Se não foi, feche esta página." · "Confirmar libera o saque da carteira."                                                                                                                                                             |
| E-mail confirmado               | "E-mail confirmado" · "O e-mail deste link foi confirmado. Você já pode voltar."                                                                                                                                                                                                                                                                  |
| Minha conta                     | Linhas Nome (abre "Alterar nome"), E-mail, Tipo de conta e, só do motorista, Confirmação do e-mail com `Chip` "Pendente" ou "Confirmado"                                                                                                                                                                                                          |
| Excluir conta                   | "Apagamos o seu nome, e-mail e senha, e você sai do Rastreio Fácil em todos os aparelhos." · "As cargas e os registros de pagamento ficam guardados pelo prazo da lei, ligados a um código interno, e não ao seu nome." · "Não dá para desfazer. O seu e-mail fica livre para criar uma conta nova." · campo "Para confirmar, digite a sua senha" |
| Excluir, motorista com saldo    | "Você tem {valor} de saldo" · "Saque antes de excluir. Se excluir agora, você perde esse valor." · "Ir para a carteira" · caixa "Aceito perder {valor} de saldo"                                                                                                                                                                                  |
| Excluir, embarcador com crédito | "Você tem {valor} de crédito" · "Crédito não pode ser sacado. Se excluir a conta, você perde esse valor." · caixa "Aceito perder {valor} de crédito"                                                                                                                                                                                              |
| Excluir com carga               | Aviso com título "Carga em andamento" e o texto de hoje para cada situação (`active-load-message.ts`), sem a menção às 96 horas: com carga em rastreio, o motorista lê "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Depois, tente de novo." Botão "Ver cargas", que leva ao Início                                     |
| Termos, parágrafo novo          | "Seu nome" · "Guardamos o primeiro nome do motorista e o nome da empresa do embarcador. O embarcador vê só o primeiro nome de quem leva a carga dele."                                                                                                                                                                                            |

Gerenciadores de senha: o e-mail continua com `autoComplete="username"` no login, no cadastro e em esqueci a senha,
como hoje, para o gerenciador ligar e-mail e senha; `current-password` no login e na exclusão (que continua sem
preenchimento automático, como pediu a parte 02), `new-password` no cadastro e na nova senha, `given-name` para o
motorista e `organization` para o embarcador.

## Etapas

Cada etapa termina com `pnpm check` verde (e `pnpm test:db` quando a API mudar) e um commit.

1. **Nome no servidor.** Contrato em `packages/shared`, coluna e migration, cadastro com nome, `GET` e
   `PATCH /auth/me`, exclusão que apaga o nome, senha mínima de 10. `security-reviewer`. Fecha AC-03.1 (API),
   AC-03.4 e AC-03.7 (API).
2. **Entrar e cadastro.** `Chip`, login com os três estados, cadastro com tipo e nome, esqueci a senha. Fecha
   AC-03.1, AC-03.5 e AC-03.6.
3. **Links e Minha conta.** Nova senha, confirmar e-mail, Minha conta, "Alterar nome", subtítulo do Início. Fecha
   AC-03.2, AC-03.3, AC-03.7 e AC-03.8.
4. **Excluir e fechar.** Excluir conta nos três estados, termos, conferência no navegador nos dois tamanhos,
   `ui-reviewer`, docs e PR. Fecha AC-03.9 e AC-03.10.

## Critérios de aceite

### AC-03.1 — Cadastro com nome

- **Dado** alguém criando uma conta
- **Quando** escolhe o tipo e preenche nome, e-mail, senha e o aceite
- **Então** a conta nasce com o nome; sem nome, ou com nome só de espaços, a conta não é criada
- **Prova:** teste `apps/api/src/auth/auth.int-spec.ts`

### AC-03.2 — O nome aparece

- **Dado** um motorista ou embarcador logado
- **Quando** abre o Início ou Minha conta
- **Então** vê "Olá, {nome}" ou o nome da empresa; uma conta sem nome vê o e-mail
- **Prova:** teste `apps/mobile/src/navigation/driver-tabs.test.tsx`

### AC-03.3 — Alterar nome

- **Dado** alguém em Minha conta
- **Quando** abre "Alterar nome", troca e salva
- **Então** o nome novo aparece em todas as telas, sem sair da conta, e o voltar leva a Conta
- **Prova:** teste `apps/mobile/src/features/account/edit-name-screen.test.tsx`

### AC-03.4 — O nome some na exclusão

- **Dado** uma conta com nome
- **Quando** é excluída
- **Então** o nome fica vazio no banco, e o banco recusa uma conta excluída com nome
- **Prova:** teste `apps/api/src/auth/account-deletion.int-spec.ts`

### AC-03.5 — Entrar

- **Dado** a tela de login
- **Quando** a senha está errada, ou houve tentativas demais
- **Então** o aviso não diz se o e-mail existe; com tentativas demais, mostra quanto falta, contando, e desliga o
  botão até acabar
- **Prova:** teste `apps/mobile/src/features/auth/login-screen.test.tsx`

### AC-03.6 — Esqueci a senha

- **Dado** a tela de esqueci a senha
- **Quando** alguém pede o link, com ou sem conta
- **Então** vê a mesma resposta, com o e-mail mascarado, e pode pedir de novo
- **Prova:** teste `apps/mobile/src/features/auth/forgot-password-screen.test.tsx`

### AC-03.7 — Senha de 10 caracteres

- **Dado** o cadastro ou a nova senha
- **Quando** a senha tem menos de 10 caracteres
- **Então** a tela avisa antes de enviar e a API recusa; o login aceita uma senha antiga de 8
- **Prova:** teste `packages/shared/src/auth.test.ts`

### AC-03.8 — Confirmar e-mail

- **Dado** o link de confirmação aberto
- **Quando** a tela abre
- **Então** nada é confirmado até o toque em "Confirmar e-mail", e depois aparece "E-mail confirmado"
- **Prova:** teste `apps/mobile/src/features/account/verify-email-screen.test.tsx`

### AC-03.9 — Excluir com saldo ou carga

- **Dado** uma conta com saldo, crédito ou carga em andamento
- **Quando** abre "Excluir conta"
- **Então** com saldo ou crédito, o botão só liga com o aceite do valor; com carga, a exclusão é bloqueada, o aviso
  diz o que fazer e um botão leva às cargas
- **Prova:** teste `apps/mobile/src/features/account/delete-account-screen.test.tsx`

### AC-03.10 — Teclado, leitor de tela e tamanhos

- **Dado** as telas desta parte
- **Quando** alguém usa teclado ou leitor de tela, no celular ou no computador
- **Então** cada campo tem nome e o `autoComplete` certo, o tipo de conta é anunciado como escolha única, e os alvos
  têm 48 px
- **Prova:** manual, no Chrome a 375 e a 1280 px, roteiro no PR

## Riscos e em aberto

| Risco ou pergunta                                         | Padrão se ninguém responder                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Nome é dado pessoal                                       | Nunca em log nem em e-mail; some na exclusão; a etapa 1 passa pelo `security-reviewer` |
| A sessão guardada no aparelho não tem `name`              | `name` ausente vira `null`; teste de leitura da sessão antiga                          |
| O banco de dev é compartilhado com outras worktrees       | A coluna aceita vazio; só um `pnpm test:db` por vez                                    |
| A sensação das telas no celular só se confere em aparelho | Conferência no navegador; o dono testa no iPhone e no Samsung antes do merge           |

## Decisões tomadas na execução

- **2026-12-18, etapa 1:** a parte 02 já estava na `main` (PR #45), então a branch saiu da `main` e as etapas
  seguem em sequência, sem esperar a 02.
- **2026-12-18, etapa 1:** a revisão de segurança pediu um nome que não engane quem o vê na parte 04: sem
  caracteres invisíveis, bidi ou quebra de linha, e com pelo menos uma letra.
- **2026-12-18, etapa 1:** o commit da etapa 1 deixa 19 testes do app vermelhos (textos de 8 caracteres e o
  cadastro sem nome). Eles fecham na etapa 2, que muda essas telas; o PR só sai com tudo verde.
- **2026-12-18, etapa 3:** a revisão de segurança mostrou que o modelo nomeava a conta errada em dois links. O
  app não sabe de qual conta é um link de nova senha ou de confirmação, então mostrar o e-mail da sessão aberta
  ajudaria um link repassado a levar alguém para a conta de outra pessoa, que escolheu o próprio nome para parecer
  o da vítima. A nova senha mantém o aviso de troca de conta, a confirmação fica neutra e o Início continua com o
  e-mail completo abaixo do nome. Mostrar o e-mail do link pede uma consulta nova à API, fora desta parte.
- **2026-12-18, etapa 3:** em Minha conta o subtítulo é o nome, sem "Olá"; o "Olá, {nome}" fica no Início.
- **2026-12-18, em aberto para o dono:** o nome pode ser trocado a qualquer momento, inclusive durante uma carga,
  sem histórico. A [0056](../../decisions/0056-editable-name.md) já prevê reabrir no antifraude (parte 09).
- **2026-12-18, etapa 5:** a revisão no navegador achou links de texto e o "Mostrar senha" com 16 a 20 px de
  altura, nome acima de 60 caracteres com a mensagem de nome vazio, erro de campo sem ligação ao campo na web e o
  cartão de tipo de conta com borda de contraste 1,3:1. Os quatro foram corrigidos antes do PR.
- **2026-12-18, entrega:** a `feat/driver-ui` entrou na `main` antes com a sua `0028`, então a migration desta
  parte foi gerada de novo como `0029_user_name.sql`, com o mesmo SQL. As provas no navegador rodaram num banco só da
  branch, porque no banco de dev compartilhado a `0028` mais nova de outra branch fazia o drizzle pular a desta.
- **2026-12-18, merge da `main`:** a parte 05 deu ao Início do motorista no celular um cabeçalho próprio. O nome
  virou o título dele ("Olá, {nome}", como a spec 05 previa), e o e-mail completo fica no "Você entrou como" logo
  abaixo do campo do código. No site, o cabeçalho comum continua com o nome e o e-mail.
