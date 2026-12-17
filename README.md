# Rastreio Fácil

Rastreio de carga pelo celular do motorista, pago por carga. O embarcador paga R$ 15 por Pix, o motorista
recebe R$ 7 ao concluir com a foto do canhoto e rastreio suficiente. Sem contrato e sem aparelho no caminhão.

**Estado:** o fluxo completo roda em desenvolvimento, com Pix, endereço, e-mail e fotos **simulados**. Nada
foi publicado. O que vem está no [ROADMAP](docs/roadmap/ROADMAP.md).

## Entenda o projeto

1. [Por quê](PRODUCT.md): quem usa e que problema resolve
2. [O quê](docs/product/business-rules.md): as regras do negócio, em linguagem simples
3. [Como](docs/architecture/overview.md): o mapa do código
4. [Por que assim](docs/decisions/README.md): as decisões e os motivos
5. [O que vem](docs/roadmap/ROADMAP.md) e [o que mudou](CHANGELOG.md)

O índice completo está em [docs/](docs/README.md).

## Rode na sua máquina

Precisa de Node 26 (`.nvmrc`), pnpm e Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm db:up && pnpm db:migrate
pnpm dev:api      # API em http://localhost:3000/health
pnpm web          # site em http://localhost:8081 (outro terminal)
```

O `pnpm web` só fala com a API se o `CORS_ORIGINS` do `.env` listar `http://localhost:8081`, como no exemplo.

| Comando                               | O que faz                                                     |
| ------------------------------------- | ------------------------------------------------------------- |
| `pnpm check`                          | Tudo o que a CI confere sem banco: lint, docs, tipos e testes |
| `pnpm test:db`                        | Testes com Postgres; recria só o banco `rastreio_test`        |
| `pnpm format`                         | Formata e corrige o que o Biome consegue                      |
| `pnpm docs:check`                     | Confere links, specs e critérios de aceite                    |
| `pnpm db:generate --name <descricao>` | Gera a migration a partir do `schema.ts`                      |
| `pnpm db:migrate`                     | Aplica as migrations pendentes                                |
| `pnpm dev:mobile`                     | App no celular, com um development build                      |

## Pastas

```
apps/api          API em NestJS e as migrations do banco
apps/mobile       app do motorista e site do embarcador, em Expo
packages/shared   regras, contratos e formatação usados pelos dois
docs/             a documentação, organizada por pergunta
scripts/          checagens do repositório
.claude/          agentes que planejam e revisam, e as skills (Claude Code)
.opencode/        agentes que escrevem o código (OpenCode)
```

## Como o trabalho anda

Uma [spec](docs/roadmap/parts/template.md) por parte, uma branch por spec e um PR por branch. O que conta como
pronto está na [Definição de Pronto](docs/quality/definition-of-done.md).
