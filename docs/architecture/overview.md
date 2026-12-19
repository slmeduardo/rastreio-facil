# Arquitetura: o mapa do código

## As peças

```
 motorista (iOS, Android)      embarcador (navegador)
            └───────── apps/mobile ─────────┘        um app Expo só
                           │  HTTPS, JSON, token de sessão
                       apps/api                      NestJS com Fastify
                           │  SQL
                       PostgreSQL                    regras de negócio também travadas aqui

 packages/shared: regras (RULES), contratos Zod e formatação, usados pelos dois lados
```

| Camada                                | Escolha                                                             | Por quê                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| App do motorista e site do embarcador | React Native, Expo SDK 58, Expo Router                              | [0001](../decisions/0001-expo-for-driver-app.md), [0011](../decisions/0011-shipper-on-expo-web.md)         |
| Rastreio e fila offline               | `expo-location`, `expo-task-manager`, `expo-sqlite`                 | [0020](../decisions/0020-expo-location-tracking.md), [0022](../decisions/0022-offline-first-closing.md)    |
| Canhoto                               | `expo-camera`                                                       | Foto com horário e posição                                                                                 |
| API                                   | NestJS 12 com Fastify                                               | [0003](../decisions/0003-nestjs-fastify-api.md)                                                            |
| Banco                                 | PostgreSQL 17, Drizzle                                              | [0004](../decisions/0004-postgres-drizzle.md), [0008](../decisions/0008-invariants-in-the-database.md)     |
| Contratos                             | Zod 4 em `packages/shared`                                          | [0005](../decisions/0005-zod-contracts-in-shared.md)                                                       |
| Provedores externos                   | Pix e endereço simulados; e-mail por SMTP e fotos por S3-compatível | [0019](../decisions/0019-simulated-providers-behind-ports.md), [0044](../decisions/0044-real-providers.md) |
| Testes                                | Vitest e jest-expo                                                  | [testing.md](../quality/testing.md)                                                                        |
| Monorepo                              | pnpm e Turborepo                                                    | [0002](../decisions/0002-pnpm-turborepo-monorepo.md)                                                       |
| Lint                                  | Biome, ESLint e knip                                                | [0033](../decisions/0033-biome-plus-eslint.md)                                                             |
| Builds do app                         | EAS                                                                 | [0006](../decisions/0006-eas-cloud-builds.md)                                                              |

O passo a passo para colocar a API e o site no ar (imagem Docker, banco com dois papéis, migrations de
produção, segredos, exemplo no Fly.io e volta atrás) está em [deploy.md](deploy.md).

## O caminho de um pedido

1. A tela (`apps/mobile/src/features/<domínio>`) chama uma função de `src/api/`.
2. O `ApiClient` manda o token e valida a resposta com o schema do `packages/shared`.
3. Na API, a guarda global confere a sessão e o papel; o pipe valida o corpo com o mesmo schema.
4. O controller chama o serviço do módulo, que é dono da regra.
5. O serviço grava numa transação; checks e triggers do banco recusam o que for impossível.
6. O erro volta como `{ code }`, e `src/api/error-messages.ts` o transforma em texto pt-BR.

## Quem pode importar quem

O `eslint.config.mjs` faz estas tabelas valerem: um import fora delas falha no `pnpm lint`. A mesma pasta é
sempre permitida, e testes podem importar tudo. Mudou aqui, mude lá.

### `apps/api/src`

| Pasta            | Faz                                                                                                         | Pode importar                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `common/`        | Filtro de erros, pipe do Zod, erros do banco, tarefas periódicas, semáforo                                  | nada                                                                    |
| `config/`        | Validação do ambiente                                                                                       | nada                                                                    |
| `db/`            | Conexão, schema e testes das invariantes                                                                    | `config`                                                                |
| `mail/`          | Porta `Mailer`, transportes console, memory e SMTP, link do app                                             | `common`, `config`                                                      |
| `payments/`      | Pix, crédito, carteira e as portas `PixProvider` e `PayoutProvider`                                         | `common`, `config`, `db`, `mail`                                        |
| `notifications/` | Caixa de saída de e-mail, envio, prêmio liberado e limpeza ([notifications.md](notifications.md))           | `common`, `config`, `db`, `mail`                                        |
| `auth/`          | Contas, sessões, guarda global, links de e-mail, limite de tentativas                                       | `common`, `config`, `db`, `mail`, `payments`                            |
| `admin/`         | Painel de suporte: login com código, sessões, IP, papéis, registro e rotas do painel ([admin.md](admin.md)) | `auth`, `common`, `config`, `db`, `mail`, `loads`, `payments`, `wallet` |
| `health/`        | Rota de saúde                                                                                               | `auth`, `db`                                                            |
| `places/`        | Busca de endereço, porta `Geocoder`                                                                         | `auth`, `common`, `config`                                              |
| `loads/`         | Estado da carga, rastreio, canhoto, encerramento, rotinas, porta `ReceiptStorage` (local e S3-compatível)   | `auth`, `common`, `config`, `db`, `payments`                            |
| `wallet/`        | Rotas da carteira e do saque                                                                                | `auth`, `common`, `db`, `payments`                                      |
| `test/`          | App de teste e fixtures                                                                                     | só testes a importam                                                    |

O dinheiro nunca conhece a carga: `loads → payments`, nunca o contrário.

### `apps/mobile/src`

| Pasta                | Faz                                                   | Pode importar                                        |
| -------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| `theme`              | Tokens visuais                                        | nada                                                 |
| `config/`            | URL da API                                            | nada                                                 |
| `api/`               | Cliente tipado, rotas e mensagens de erro             | `config`                                             |
| `components/`        | Peças visuais sem regra de negócio                    | `theme`                                              |
| `navigation/`        | Raiz do app, guardas, pilha por conta e cabeçalho     | `components`, `theme`, `features/auth`               |
| `links/`             | Token dos links de e-mail e telas de link             | `api`, `navigation`, `theme`                         |
| `hooks/`             | Envio de formulário, consulta e espera                | `api`, `features/auth`                               |
| `features/<domínio>` | Telas e lógica de um domínio                          | todas as pastas acima e as features da tabela abaixo |
| `app/`               | Só rotas: arquivos finos que apontam para uma feature | `navigation`, `features`                             |
| `test/`              | Apoio aos testes                                      | só testes a importam                                 |

Uma feature não importa outra, com estas exceções:

| Feature                                           | Pode importar              | Por quê                                                        |
| ------------------------------------------------- | -------------------------- | -------------------------------------------------------------- |
| todas, menos `legal`, `design-system` e `history` | `auth`                     | Conta e sessão atuais                                          |
| `admin`                                           | —                          | Painel de suporte, com sessão própria fora do app              |
| `auth`                                            | `legal`, `tracking`        | Versão dos termos no cadastro; limpeza da fila ao sair         |
| `design-system`                                   | `auth`, `driver`, `wallet` | Galeria dev-only `/driver-gallery` com dados fictícios         |
| `driver`                                          | `tracking`                 | As telas do motorista ligam o rastreio e enviam o canhoto      |
| `history`                                         | `load`                     | O histórico mostra as cargas                                   |
| `home`                                            | `driver`, `load`           | A tela inicial mostra a carga do motorista ou as do embarcador |
| `load`                                            | `tracking`                 | O detalhe da carga mostra o rastreio                           |

## Onde nasce um arquivo novo

| O quê                               | Onde                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| Tela                                | `apps/mobile/src/features/<domínio>/<nome>-screen.tsx`, com a rota fina em `src/app/` |
| Peça visual usada por duas features | `apps/mobile/src/components/`                                                         |
| Versão só para a web                | Ao lado, com `.web.tsx`                                                               |
| Chamada à API                       | `apps/mobile/src/api/<domínio>-api.ts`                                                |
| Texto de erro                       | `apps/mobile/src/api/error-messages.ts`                                               |
| Rota da API                         | Controller do módulo, com `@Public()`, `@AnyRole()` ou `@Roles()`                     |
| Regra ou valor de negócio           | `packages/shared/src/rules.ts`                                                        |
| Formato de pedido ou resposta       | Schema Zod em `packages/shared/src/`                                                  |
| Mudança no banco                    | `apps/api/src/db/schema.ts` e uma migration nova ([database.md](database.md))         |
| Integração externa                  | Atrás de uma porta, com versão simulada                                               |

## Como o `shared` é consumido

`packages/shared` é ESM e tem dois pontos de entrada (campo `exports`):

- **Metro (app nativo e web)** usa as condições `react-native`/`browser` e lê `src/*.ts` direto, sem
  build. O Metro do web só usa `browser`: sem ela, o `pnpm web` leria um `dist/` possivelmente velho.
- **Node (API)** usa `dist/` compilado. O Turbo roda o build antes (`dependsOn: ["^build"]`) e,
  em `pnpm dev:api`, mantém um `tsc --watch` do shared em paralelo com o Nest.

## Pontos de atenção

- **Expo Go** não roda GPS em segundo plano; para isso use o _development build_ (via EAS).
- **Lojas:** Apple e Google revisam o uso de localização em segundo plano; precisa de texto de consentimento
  e política de privacidade (seção 13 das regras).
- **Preços em `RULES`** são o padrão para cargas novas; cada carga grava o seu preço ao ser criada.
