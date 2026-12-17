# Rastreio Fácil

Rastreio de carga pelo celular do motorista, pago por carga (R$ 15 do embarcador, R$ 7 ao motorista).
Um app Expo (motorista no celular, embarcador na web), uma API NestJS e PostgreSQL. Pix, endereço, e-mail e
fotos são simulados. Nada foi publicado. Produto em `PRODUCT.md`; regras em `docs/product/business-rules.md`.

## Antes de mexer

- Vai criar arquivo: leia `docs/architecture/overview.md` (o mapa e quem pode importar quem).
- Vai mexer num assunto: leia o documento dele em `docs/architecture/`.
- Vai mexer em tela: leia `DESIGN.md`.
- Vai executar uma parte: leia a spec em `docs/roadmap/parts/`.
- Vai dizer que terminou: leia `docs/quality/definition-of-done.md`.
- Vai mudar uma escolha: procure em `docs/decisions/`. Decisão aceita só muda com o dono, numa ADR nova.

Não use `docs/archive/` como fonte do estado atual: está congelado.

## Comandos

```bash
pnpm check        # lint, docs, tipos e testes unitários (o que a CI roda sem banco)
pnpm test:db      # testes com Postgres (precisa de pnpm db:up)
pnpm format       # Biome com correção
pnpm docs:check   # links, specs, decisões e critérios de aceite
pnpm dev:api      # API em :3000
pnpm web          # site em :8081
pnpm db:generate --name <descricao>   # migration nova a partir do schema.ts
```

O app lê `EXPO_PUBLIC_API_URL` de `apps/mobile/.env.local`. No celular é o IP da máquina na rede, que muda.

## Regras que não se negociam

- Nunca rode `docker compose down -v`.
- Não leia arquivos `.env` reais; use os `.env.example`.
- No banco de dev `rastreio`, só dados sintéticos; nada destrutivo.
- Migrations já commitadas não se editam (a CI barra).
- Nunca faça merge de PR. Configuração do repositório no GitHub só pelo dono.
- E-mail e dados pessoais do dono não vão para serviços externos.
- Nenhuma dependência nova sem aprovação.
- Um servidor, watcher ou `pnpm test:db` por vez (máquina de 8 GB); encerre o que subir.
- Dado pessoal, coordenada, token e código de carga nunca vão para log.
- No zsh, nunca use uma variável chamada `path`.

## Convenções

- TypeScript strict, sem `any`. Arquivos em kebab-case.
- Interface e documentos em pt-BR; código, comentários, commits, branches e PRs em inglês.
- Textos de erro em `apps/mobile/src/api/error-messages.ts`. Valores de regra só em `RULES`
  (`packages/shared/src/rules.ts`). Dinheiro sempre em centavos inteiros.
- Teste de regra cita a seção; teste de critério de aceite cita o ID (`AC-NN.x`).
- `eslint-disable` só com o motivo.

## Onde registrar

- Escolha com motivo: ADR em `docs/decisions/`. Algo para fazer: `docs/roadmap/ROADMAP.md`.
- Como algo funciona: o documento do assunto em `docs/architecture/`. Entrega: `CHANGELOG.md`.
- Não crie markdown de plano em outro lugar.

## Git

- Uma branch por parte, Conventional Commits (o `commitlint` confere).
- Mudança pronta vira PR sem esperar pedido, pela skill `/pr`: antes e depois, testes executados e prints ou
  vídeo. Capture o antes **antes** de escrever código. No OpenCode, não: quem abre o PR é o orquestrador.
- Push para `git@github.com:slmeduardo/rastreio-facil.git` (o HTTPS não pode alterar workflows).
- Enquanto a pilha de PRs não for mergeada, a base do PR é a branch da parte anterior.

## Como o trabalho anda

- **Claude (Opus 5.5, high)** planeja, decide, revisa e commita. **OpenCode** escreve o código e os testes.
- No Claude, todo código de `apps/`, `packages/` e `scripts/` vai por `delegate_task` para o OpenCode, dentro ou
  fora de uma parte, como a skill `/parte` descreve. Você só faz correção de poucas linhas, docs e configuração.
- No OpenCode, implemente a tarefa você mesmo, seguindo o agente de `.opencode/agents/` que ela citar.
- O modelo e as travas do OpenCode ficam em `opencode.jsonc`.

`/parte NN` executa uma parte do roadmap. Quando usar cada skill de
design: `.claude/skills/SOURCES.md`.
