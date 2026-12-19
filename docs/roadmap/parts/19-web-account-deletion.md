# 19 — Página pública para excluir a conta

- **Status:** entregue
- **Branch:** `feat/web-account-deletion`
- **Regras:** 3 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Quem tem conta acha, sem instalar o app, uma página na web que explica como excluir a conta e leva direto à exclusão.
O Google Play exige esse link na ficha do app. Deu certo quando `/account-deletion` abre sem login, explica o que é
apagado e o que fica, e o botão leva à tela "Excluir conta", passando pelo login quando a pessoa ainda não entrou.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                   | Decisão                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endereço               | `/account-deletion`, aberta com ou sem login, fora dos grupos `(app)` e `(auth)`, como `/terms`. É o link que vai para o Google Play                                                                                                                                                                                                                      |
| Conteúdo               | Título "Excluir sua conta do Rastreio Fácil". Passos no app (Conta → Excluir conta) e no site (botão abaixo). O que é apagado e o que fica, com o mesmo texto dos termos (`terms-content.ts`), sem repetir à mão: o texto sai de uma constante única usada pelos dois. Quem perdeu a senha usa "Esqueci a senha" e depois exclui                          |
| Botão                  | "Entrar e excluir a conta" sem login; "Ir para a exclusão" com login. Com login, vai para `/delete-account`                                                                                                                                                                                                                                               |
| Voltar depois do login | O botão sem login abre `/login?next=delete-account`. `next` é um valor de uma lista fechada (só `delete-account` hoje), nunca um caminho: valor desconhecido é ignorado e o login segue para o início, como hoje. Depois do login, a pessoa cai em "Excluir conta" com o início por baixo ("voltar" leva ao início). Só o login lê `next`; o cadastro não |
| Ligações               | Os termos ganham um link "Como excluir sua conta" para `/account-deletion`. A tela de login não muda de texto                                                                                                                                                                                                                                             |
| Celular                | A rota existe no app também (o roteador é o mesmo), sem nada específico; o foco é o site                                                                                                                                                                                                                                                                  |
| Checklist              | `launch-checklist.md` (seção 5, "Link para exclusão de conta pela web") passa a citar `https://<site>/account-deletion`                                                                                                                                                                                                                                   |

## Fora do escopo

| Item                                             | Onde entra                                              |
| ------------------------------------------------ | ------------------------------------------------------- |
| Pedir exclusão sem entrar (formulário ou e-mail) | Se o Google recusar o link; hoje entrar e excluir basta |
| Apagar só parte dos dados sem excluir a conta    | Fora do MVP                                             |
| Mudar a tela "Excluir conta"                     | Não muda                                                |

## Arquivos

Dono: `mobile-ui` nas telas; `test-engineer` nos testes; `docs` no checklist.

```text
apps/mobile/src/app/account-deletion.tsx                       criar   rota pública
apps/mobile/src/features/legal/account-deletion-screen.tsx     criar   a página
apps/mobile/src/features/legal/terms-content.ts                alterar texto comum de exclusão numa constante; link "Como excluir sua conta"
apps/mobile/src/navigation/root-navigator.tsx                  alterar tela pública
apps/mobile/src/navigation/route-names.ts                      alterar nome da rota
apps/mobile/src/features/auth/login-screen.tsx                 alterar lê `next` da lista fechada
apps/mobile/src/navigation/* (onde o pós-login decide a tela)  alterar abre /delete-account sobre o início
testes web e nativos ao lado de cada arquivo
docs/product/launch-checklist.md, docs/architecture/mobile.md   alterar
```

## Contratos

```ts
// A lista fechada de destinos depois do login. Valor fora dela é ignorado.
export const LOGIN_NEXT = { "delete-account": "/delete-account" } as const;
export type LoginNext = keyof typeof LOGIN_NEXT;
export function parseLoginNext(value: unknown): LoginNext | null;
```

Textos:

- Título: "Excluir sua conta do Rastreio Fácil"
- Botões: "Entrar e excluir a conta" (sem login) e "Ir para a exclusão" (com login)
- Link nos termos: "Como excluir sua conta"

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Constante comum do texto de exclusão, página pública e rota. Fecha AC-19.1 e AC-19.4.
2. `next` no login e abertura de "Excluir conta" depois do login. Fecha AC-19.2, AC-19.3 e AC-19.5.
3. Link nos termos, checklist e `mobile.md`. Fecha AC-19.6.

## Critérios de aceite

### AC-19.1 — A página abre sem login

- **Dado** alguém sem sessão no site
- **Quando** abre `/account-deletion`
- **Então** vê o título, os passos no app e no site, o que é apagado e o que fica, e o botão "Entrar e excluir a conta"
- **Prova:** teste `apps/mobile/src/features/legal/account-deletion-screen.web.test.tsx`

### AC-19.2 — Depois do login, cai em "Excluir conta"

- **Dado** alguém sem sessão que tocou "Entrar e excluir a conta"
- **Quando** entra com e-mail e senha
- **Então** vê a tela "Excluir conta", e "voltar" leva ao início
- **Prova:** teste `apps/mobile/src/features/legal/account-deletion-screen.web.test.tsx`

### AC-19.3 — `next` desconhecido é ignorado

- **Dado** `/login?next=https://exemplo.com` ou `/login?next=/admin`
- **Quando** a pessoa entra
- **Então** vai para o início, como num login comum
- **Prova:** teste `apps/mobile/src/features/auth/login-next.test.ts`

### AC-19.4 — Com login, o botão vai direto

- **Dado** alguém com sessão
- **Quando** abre `/account-deletion` e toca "Ir para a exclusão"
- **Então** vê a tela "Excluir conta"
- **Prova:** teste `apps/mobile/src/features/legal/account-deletion-screen.web.test.tsx`

### AC-19.5 — Os termos e a página dizem o mesmo

- **Dado** o texto de exclusão
- **Quando** os termos e a página são mostrados
- **Então** os dois usam a mesma constante, e os termos têm o link "Como excluir sua conta"
- **Prova:** teste `apps/mobile/src/features/legal/account-deletion-screen.web.test.tsx`

### AC-19.6 — O checklist cita o link

- **Dado** o checklist de lançamento
- **Quando** alguém prepara a ficha do Google Play
- **Então** encontra `https://<site>/account-deletion`
- **Prova:** comando `grep -n "account-deletion" docs/product/launch-checklist.md`

## Riscos e em aberto

| Risco ou pergunta                                            | Padrão se ninguém responder                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| O Google pede um jeito de pedir exclusão sem entrar na conta | Hoje "Esqueci a senha" resolve; se recusarem, um formulário depois |
| O endereço em inglês na ficha da loja                        | Fica `/account-deletion`, igual às outras rotas do site            |

## Decisões tomadas na execução

Só o que a spec não previa.

- **Tela pública sem depender de `features/auth`:** `features/legal` não pode importar `features/auth` pelas fronteiras do ESLint; a rota `src/app/account-deletion.tsx` lê `useAuth` e passa `signedIn` para `AccountDeletionScreen`.
- **Intenção do login só em memória e presa à conta:** `features/auth/login-next-pending.ts` guarda o destino junto com o `user.id` da resposta aceita; o `AccountStack` consome uma vez depois do guarda trocar, descarta se a conta não for a mesma e limpa ao sair ou desmontar. O contexto `navigation/login-next-landing.ts` faz o "Voltar" do cabeçalho ir ao Início só nessa chegada; aberta normalmente, "Excluir conta" continua voltando à Conta.
- **Botão de link sem estilo no site (bug anterior):** no navegador, o botão "Entrar e excluir a conta" aparecia como texto. O `LinkButton` passava um estilo em função, e o `Link asChild` (um `Slot` do Radix) junta estilos espalhando objetos, então a função sumia. Isso valia para todo `LinkButton` no site ("Nova carga", "Ver cargas", "Ir para a carteira"). Agora o estado "pressionado" fica num `useState` e o estilo é um objeto; o teste do AC-19.1 confere a cor de fundo do botão.
- **Títulos das seções:** "O que é apagado" e "O que fica" são títulos de nível 2.
