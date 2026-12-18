# 02 — Navegação e casca

- **Status:** entregue
- **Branch:** `feat/navigation`
- **Regras:** 1 e 13 de [business-rules.md](../../product/business-rules.md)

## Objetivo

Hoje tudo parte de uma tela inicial com links soltos. Depois desta parte, o motorista tem três abas, o embarcador
tem um menu fixo no site e o voltar sempre leva ao lugar esperado, mesmo depois de recarregar a página ou abrir um
link direto. Deu certo quando o dono percorre o [modelo clicável](https://claude.ai/artifact/BCPXvgTwYcpouqHmzmdfpg)
no app e no site e nada o surpreende.

O miolo das telas continua o de hoje: o visual de dentro delas vem nas partes 03, 04 e 05.

## Decisões fixas

Aprovadas pelo dono em 2026-12-17, sobre o modelo clicável.

| Tema                 | Decisão                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Barra de abas        | Própria, igual ao protótipo: grafite com marcador âmbar, no app e no site estreito ([0054](../../decisions/0054-own-tab-bar.md))                             |
| Abas por baixo       | Abas sem visual do `expo-router/ui` (`Tabs`, `TabList`, `TabTrigger`, `TabSlot`), que já vêm no `expo-router`                                                |
| Ícones               | Os do protótipo, desenhados com `react-native-svg`, a única dependência nova                                                                                 |
| Cabeçalho            | O `AppBar` do design system em todas as telas, inclusive termos e links de e-mail. Relógio e bateria claros sobre o grafite                                  |
| Motorista            | Abas Início, Carteira e Conta, em qualquer aparelho                                                                                                          |
| Embarcador, largo    | A partir de 640 px: menu no topo com Cargas, Histórico, Nova carga e Conta, em toda tela logada, marcando a seção atual                                      |
| Embarcador, estreito | Abaixo de 640 px, e no app: abas Início, Cargas e Conta                                                                                                      |
| Nome no cabeçalho    | O e-mail ("Você entrou como …"). O nome entra na parte 03 ([0051](../../decisions/0051-name-at-signup.md))                                                   |
| Sair da conta        | Sai da tela inicial e vai para a aba Conta                                                                                                                   |
| Fora das abas        | Nova carga, detalhe da carga, excluir conta e termos abrem por cima das abas, com voltar                                                                     |
| Histórico            | Endereço novo, `/history`, com todas as cargas da lista que a API já entrega. "Cargas ativas" fica com as que não foram encerradas nem tiveram o Pix vencido |
| Troca de conta       | As abas recomeçam do zero, como a pilha de hoje: nenhuma tela da conta anterior aparece                                                                      |
| Conferências antigas | Os testes com duas abas no navegador que os PRs #13 e #19 pediram entram na etapa 4                                                                          |
| Backend              | Nada muda na API nem no banco                                                                                                                                |

## Fora do escopo

| Item                                                 | Onde entra |
| ---------------------------------------------------- | ---------- |
| Visual de dentro das telas de conta                  | Parte 03   |
| Créditos no menu, que pedem a lista de movimentos    | Parte 04   |
| Lista e mapa lado a lado no computador, com MapLibre | Parte 04   |
| Filtros da lista de cargas                           | Parte 04   |
| Esconder as abas durante a viagem                    | Parte 05   |
| Corrigir endereços: até lá, a opção não aparece      | Parte 06   |
| Qualquer arquivo de `features/tracking`, da parte 07 | Parte 07   |

## Arquivos

Todos de `apps/mobile/src`. O dono de cada um é o `mobile-ui`; os testes são do `test-engineer`.

```text
app/
  (app)/_layout.tsx               alterado: âncora vira "(tabs)"; menu do topo no site largo
  (app)/(tabs)/_layout.tsx        novo: abas por papel
  (app)/(tabs)/index.tsx          movido de (app)/index.tsx
  (app)/(tabs)/wallet.tsx         movido de (app)/wallet.tsx
  (app)/(tabs)/account.tsx        movido de (app)/account.tsx
  (app)/(tabs)/history.tsx        novo
  (app)/loads/new.tsx, [id].tsx   ficam; por cima das abas
  (app)/delete-account.tsx        fica; por cima das abas
  _layout.tsx, terms.tsx, reset-password.tsx, verify-email.tsx   cabeçalho novo
components/ui/
  icon.tsx                        novo: início, carteira, conta, lista, voltar, do protótipo
  tab-bar.tsx                     novo: substitui tab-bar-preview.tsx na galeria
  top-menu.tsx                    novo: o menu do site largo
  app-bar.tsx                     alterado: ícone de voltar
navigation/
  account-stack.tsx               alterado: o reset na troca de conta inclui as abas
  route-names.ts                  alterado
  sections.ts                     novo: abas e seções por papel e largura
features/
  home/home-screen.tsx            alterado: sem links soltos nem "Sair"
  account/account-screen.tsx      alterado: termos e "Sair da conta"
  load/load-list.tsx              alterado: filtro de ativas ou todas
  load/new-load-screen.tsx        alterado: troca o formulário pelo detalhe ao criar
  history/history-screen.tsx      novo
```

## Contratos

### Endereços

| Endereço                           | Motorista, no app                 | Embarcador, no site                | Voltar leva para                           |
| ---------------------------------- | --------------------------------- | ---------------------------------- | ------------------------------------------ |
| `/`                                | Aba Início: código ou carga atual | Cargas ativas                      | Primeira tela                              |
| `/wallet`                          | Aba Carteira                      | Não aparece                        | Início                                     |
| `/history`                         | Não aparece                       | Histórico; no estreito, aba Cargas | Cargas ativas                              |
| `/account`                         | Aba Conta, com "Sair da conta"    | Conta, com "Sair da conta"         | Início                                     |
| `/loads/new`                       | Não aparece                       | Nova carga                         | De onde veio; aberto direto, Cargas ativas |
| `/loads/:id`                       | Não aparece                       | Detalhe da carga                   | De onde veio; aberto direto, Cargas        |
| `/delete-account`                  | Por cima das abas                 | Dentro de Conta                    | Conta                                      |
| `/terms`                           | Por cima das abas                 | Página com cabeçalho               | De onde veio, ou "Ir para o início"        |
| `/reset-password`, `/verify-email` | Abrem com ou sem login            | Abrem com ou sem login             | "Ir para o início"                         |

"Não aparece" quer dizer: o endereço digitado leva a `/`, sem tela de erro.

### Textos

| Onde                         | Texto                                                    |
| ---------------------------- | -------------------------------------------------------- |
| Abas do motorista            | Início · Carteira · Conta                                |
| Abas do embarcador, estreito | Início · Cargas · Conta                                  |
| Menu do embarcador, largo    | Rastreio Fácil · Cargas · Histórico · Nova carga · Conta |
| Título de `/`                | Motorista: "Início". Embarcador: "Cargas ativas"         |
| Subtítulo de `/`             | "Você entrou como {e-mail}"                              |
| Título de `/account`         | Motorista: "Conta". Embarcador: "Minha conta"            |
| Título de `/history`         | Largo: "Histórico". Estreito: "Cargas"                   |
| Botão de voltar              | Rótulo para leitor de tela: "Voltar"                     |

### Comportamento das abas

- Cada aba fica montada ao trocar: volta com a mesma rolagem e o mesmo texto digitado.
- Tocar na aba atual leva a lista ao topo.
- Alvos de toque de 48 px. Leitor de tela anuncia `tablist`, `tab` e a aba selecionada; no site, o menu do topo é
  um `nav` com `aria-current="page"` na seção atual.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. **Cabeçalho único.** Ícones do protótipo, `AppBar` com ícone de voltar em todas as telas, inclusive termos e
   links de e-mail; barra de status clara. Fecha AC-02.8 e prepara as outras.
2. **Abas do motorista.** Grupo `(tabs)`, `TabBar`, Início, Carteira e Conta; "Sair da conta" na aba Conta;
   reset das abas na troca de conta. Fecha AC-02.1, AC-02.2 e AC-02.3.
3. **Menu do site.** `TopMenu` no largo, abas no estreito, tela de Histórico, filtro de ativas, criar carga sem
   voltar ao formulário. Fecha AC-02.4, AC-02.5, AC-02.6 e AC-02.7.
4. **Links e sessão.** Recarregar e link direto, links de e-mail com e sem login, sessão vencida, teclado e leitor
   de tela. Conferência no navegador com duas abas: trocar de conta, sair e excluir a conta, e ver se o navegador
   preenche sozinho a senha em "Excluir conta" (pendências dos PRs #13 e #19). `security-reviewer`, docs e PR.
   Fecha AC-02.9, AC-02.10 e AC-02.11.

## Critérios de aceite

### AC-02.1 — Três abas do motorista

- **Dado** um motorista logado
- **Quando** ele troca de aba e volta
- **Então** vê Início, Carteira e Conta, e cada aba volta como estava
- **Prova:** teste `apps/mobile/src/navigation/driver-tabs.test.tsx`

### AC-02.2 — Telas por cima das abas

- **Dado** um motorista na aba Conta
- **Quando** ele abre "Excluir conta" ou os termos
- **Então** a tela abre sem as abas, com voltar, e o voltar leva à aba Conta
- **Prova:** teste `apps/mobile/src/navigation/driver-tabs.test.tsx`

### AC-02.3 — Troca de conta

- **Dado** a conta A com uma aba e uma tela abertas
- **Quando** a conta B entra na mesma sessão
- **Então** nenhuma tela de A aparece para B e as abas começam em Início
- **Prova:** teste `apps/mobile/src/navigation/app-root.test.tsx`

### AC-02.4 — Menu do site largo

- **Dado** um embarcador logado com a janela a partir de 640 px
- **Quando** ele abre qualquer tela logada
- **Então** o menu do topo aparece e marca a seção atual
- **Prova:** teste `apps/mobile/src/navigation/shipper-shell.web.test.tsx`

### AC-02.5 — Site estreito

- **Dado** um embarcador logado com a janela abaixo de 640 px
- **Quando** ele abre uma tela de aba
- **Então** o menu do topo some e aparecem as abas Início, Cargas e Conta
- **Prova:** teste `apps/mobile/src/navigation/shipper-shell.web.test.tsx`

### AC-02.6 — Carga aberta por link direto

- **Dado** o endereço de uma carga aberto direto ou recarregado
- **Quando** o embarcador usa o voltar da tela
- **Então** a carga continua na tela depois de recarregar, e o voltar leva a Cargas ativas
- **Prova:** teste `apps/mobile/src/navigation/shipper-shell.test.tsx`

### AC-02.7 — Criar carga não deixa o formulário para trás

- **Dado** um embarcador que acabou de criar uma carga
- **Quando** ele usa o voltar
- **Então** chega a Cargas ativas, sem reabrir o formulário
- **Prova:** teste `apps/mobile/src/features/load/load-screens.test.tsx`

### AC-02.8 — Links de e-mail

- **Dado** um link de nova senha ou de confirmar e-mail
- **Quando** ele é aberto com ou sem login
- **Então** a tela abre com o cabeçalho novo e sempre tem saída
- **Prova:** teste `apps/mobile/src/navigation/app-root.test.tsx`

### AC-02.9 — Sessão vencida

- **Dado** uma sessão que venceu numa aba ou no menu
- **Quando** a API recusa a sessão
- **Então** o app vai para o login com o aviso de hoje
- **Prova:** teste `apps/mobile/src/navigation/app-root.test.tsx`

### AC-02.10 — Teclado e leitor de tela

- **Dado** as abas e o menu do topo
- **Quando** alguém navega por teclado ou leitor de tela
- **Então** cada item tem nome, papel e estado selecionado, e alvos de 48 px
- **Prova:** teste `apps/mobile/src/components/ui/ui.test.tsx`

### AC-02.11 — Duas abas no navegador

- **Dado** o site aberto em duas abas do navegador
- **Quando** a conta muda, sai ou é excluída em uma delas
- **Então** a outra segue a sessão nova sem mostrar dados da anterior, e "Excluir conta" não recebe a senha
  preenchida pelo navegador
- **Prova:** manual, no Chrome com duas abas: sair, entrar com outra conta e excluir a conta (roteiro e prints no PR #45)

## Riscos e em aberto

| Risco ou pergunta                                                    | Padrão se ninguém responder                                                                  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| As abas mudam a parte que impede uma conta de ver telas de outra     | Os testes atuais continuam, ampliados para as abas; a etapa 2 passa pelo `security-reviewer` |
| A sensação das abas e do voltar no celular só se confere em aparelho | Conferência no navegador e nos testes; o dono testa no iPhone e no Samsung antes do merge    |
| A parte 07 anda em outra branch                                      | Não mexer em `features/tracking`                                                             |

## Decisões tomadas na execução

- **`navigation/` pode usar `components/`**, para desenhar o cabeçalho, as abas e o menu. A tabela de pastas mudou
  em `eslint.config.mjs` e em [overview.md](../../architecture/overview.md).
- **O título é o cabeçalho para o leitor de tela**, não a barra inteira: uma barra marcada como um só elemento
  esconderia o botão de voltar do VoiceOver.
- **Dois "Voltar" na tela da carga:** o do cabeçalho e o de desistir na confirmação de cancelar. O segundo muda de
  nome nas partes 04 e 05, junto com o miolo dessas telas.
- **A barra de abas não é um elemento acessível só**, pelo mesmo motivo do cabeçalho: os testes procuram as abas,
  não a lista.
- **As quatro rotas de aba existem para os dois papéis**, em ordem fixa; a do outro papel fica com gatilho escondido
  e manda para `/` (`navigation/role-gate.tsx`).
- **Jest da web** usa o mesmo atalho do Expo para o registro de imagens do `react-native-svg`
  (`apps/mobile/package.json`).
- **No celular, a tela inicial do embarcador mantém o aviso da regra 1**; o filtro de Cargas ativas é provado no site
  (`shipper-shell.web.test.tsx`).
- **O título da aba do navegador fica fixo**, como antes desta parte: nada no roteador o atualiza, e mudá-lo só nas
  abas o deixava errado nas outras telas.
- **O menu do topo também não é um elemento acessível só**, como a barra de abas.
- **"Excluir conta" aberta direto volta à Conta** com `router.dismissTo("/account")`, como pede a tabela de
  endereços.
- **O e-mail de "Você entrou como" quebra a linha no cabeçalho** em vez de ser cortado, para cumprir a decisão
  0014 (e-mail inteiro).
- **Autopreenchimento da senha em "Excluir conta":** o campo pede a senha atual (`current-password`); o robô de
  teste não tem senha salva, então a conferência fica com o dono no Chrome dele.
- **Revisão das etapas 3 e 4:** os links do menu do topo respondem ao Enter (`onKeyDown` no web); trocar de seção
  pelo menu fecha as telas por cima das abas antes (`dismissAll`), e "Nova carga" usa `navigate`, para nunca
  empilhar dois formulários; termos e links de e-mail mantêm o cabeçalho grafite no site largo
  (`appStackHeader` só na pilha de `(app)`).
