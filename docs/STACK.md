# Stack — Rastreio Fácil

## Decisão

| Camada                           | Escolha                                                      | Por quê                                                                                                   |
| -------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| App do motorista (iOS + Android) | **React Native + Expo SDK 58 + TypeScript + Expo Router**    | Você já domina React/TS; um código para as duas lojas; Expo cobre GPS, câmera e SQLite sem código nativo. |
| Build / publicação               | **EAS Build + EAS Submit** (nuvem)                           | Esta máquina não tem Xcode nem Android SDK e só 8 GB de RAM. O build roda na nuvem.                       |
| Rastreio                         | `expo-location` + `expo-task-manager` — **decisão pendente** | Ver "Pendências". Fica atrás de uma interface `TrackingService` para poder trocar a implementação.        |
| Fila offline                     | `expo-sqlite`                                                | Grava pontos e canhoto sem internet e envia depois (seções 6.2 e 6.4).                                    |
| Canhoto                          | `expo-camera`                                                | Foto com horário e posição.                                                                               |
| API                              | **NestJS 12 (ESM) + Fastify**                                | Você já usa NestJS; o 12 é ESM nativo, sem remendos de CommonJS.                                          |
| Banco                            | **PostgreSQL 17 + Drizzle ORM + postgres.js**                | SQL explícito e leve; fácil de ler em revisão.                                                            |
| Validação                        | **Zod 4** em `packages/shared` e no env da API               | Mesmo contrato na API e no app; a API não sobe com env inválido.                                          |
| Testes                           | **Vitest 4** (shared, API) + **jest-expo** (componentes RN)  | Vitest para lógica; jest-expo é o caminho suportado para componentes React Native.                        |
| Orquestração do monorepo         | **pnpm workspaces + catálogo de versões + Turborepo**        | Uma versão por dependência; o Turbo garante a ordem de build (`shared` antes da API) e faz cache.         |
| Lint / formatação                | **Biome**                                                    | Uma ferramenta só, rápida e leve em RAM.                                                                  |
| Pagamentos                       | Provedor de Pix (a decidir: Asaas, Mercado Pago, etc.)       | Fora do boilerplate.                                                                                      |
| Site do embarcador               | Next.js (fase posterior)                                     | Você já conhece.                                                                                          |

## Como o `shared` é consumido

`packages/shared` é ESM e tem dois pontos de entrada (campo `exports`):

- **Metro (app)** usa a condição `react-native` e lê `src/*.ts` direto — sem build.
- **Node (API)** usa `dist/` compilado. O Turbo roda o build antes (`dependsOn: ["^build"]`) e,
  em `pnpm dev:api`, mantém um `tsc --watch` do shared em paralelo com o Nest.

## Comandos

```bash
pnpm install
pnpm web          # app na web (http://localhost:8081) — jeito mais leve de ver a tela
pnpm dev:mobile   # app no celular via development build (requer `eas build --profile development`)
pnpm db:up        # Postgres no Docker (porta publicada só em 127.0.0.1)
pnpm db:generate  # gera a migration a partir do schema.ts (--name <descricao>)
pnpm db:migrate   # aplica as migrations pendentes
pnpm dev:api      # API em watch (http://localhost:3000/health)
pnpm check        # lint + typecheck + testes unitários
pnpm test:db      # testes de integração: só precisa de db:up; recria o banco descartável rastreio_test
```

Copie `apps/api/.env.example` para `apps/api/.env` antes de rodar a API.

O `pnpm test:db` usa `postgres://rastreio:rastreio@localhost:5432/rastreio_test` e não lê o `.env`.
`TEST_DATABASE_URL` é opcional e só pode mudar a porta ou a credencial: com outro host que não seja
local (`localhost`, `127.0.0.1` ou `[::1]`) ou outro banco que não `rastreio_test`, os testes se
recusam a rodar.

## Banco e migrations

- O schema fica em `apps/api/src/db/schema.ts`. Nomes em camelCase no TS e snake_case no Postgres.
- Invariantes de negócio ficam **no próprio banco** (checks, índices únicos parciais e triggers de
  `UPDATE` em `loads`), cobertos por `schema.int-spec.ts`. Exemplos: a divisão soma o preço e não muda
  depois da criação, uma carga fechada tem um desfecho que não muda, uma carga ativa por motorista,
  contadores limitados a 2 edições e 1 troca que nunca diminuem, e pontos repetidos não duplicam a rota.
  O banco **não** garante as transições válidas, o incremento dos contadores, papéis e acesso: isso é
  da API. As travas também não valem para `DELETE` nem para o dono das tabelas.
- Triggers e outras travas ficam em migrations custom: `pnpm db:generate --custom --name <descricao>`.
- Listas de valores usam `text({ enum })` + um check nomeado com `.inlineParams()`. Teste cada valor
  usado numa regra (check, índice parcial ou `WHEN`): um valor digitado errado desativa a regra sem erro.
- Fluxo para mudar o banco: edite `schema.ts` → `pnpm db:generate --name <descricao>` → revise o SQL em
  `apps/api/drizzle/` → `pnpm test:db` → `pnpm db:migrate` no dev → commit do schema **junto** com a
  migration.
- **Antes do commit**, o SQL gerado pode ser editado (é necessário no caso do `NOT VALID`), desde que o
  resultado final continue igual ao `schema.ts`. Teste no Postgres, porque o `db:generate` compara só
  o snapshot. **Depois do commit, nunca edite nem regenere uma migration**: crie outra. Se uma versão
  não commitada já tiver sido aplicada no dev, pare e peça orientação, sem reset automático.
- **Tabelas grandes:** o migrator aplica todas as migrations pendentes numa só transação. Use
  `SET LOCAL lock_timeout`. Para checks, use `NOT VALID` e, em **outra execução** do `db:migrate`,
  `VALIDATE`. Para índices, crie-os antes com `CONCURRENTLY`, fora do migrator; depois confira a
  definição e `indisvalid` e use `IF NOT EXISTS`, com o mesmo nome, na migration ainda não commitada.
  Sinal de que isso é necessário: mais de ~1 s numa cópia com volume real, ou o `lock_timeout` estoura.

## Por que não as alternativas

- **Flutter / Kotlin / Swift:** exigem aprender outra linguagem; a revisão de código ficaria mais difícil para você.
- **Capacitor / PWA:** rastreio em segundo plano e geofence são frágeis.
- **React Native "puro" (sem Expo):** exigiria Xcode/Android Studio locais.

## Pendências

- **Biblioteca de localização em segundo plano:** `expo-location` (grátis, mais simples) vs.
  `react-native-background-geolocation` (paga no Android, mais robusta contra o "battery killer" dos
  fabricantes, com detecção de movimento e persistência embutidas). Decidir antes da feature de rastreio.

## Pontos de atenção

- **Expo Go** não roda GPS em segundo plano; para isso use o _development build_ (via EAS).
- **Lojas:** Apple e Google revisam o uso de localização em segundo plano; precisa de texto de consentimento e política de privacidade (seção 13).
- Contas de desenvolvedor: Apple (US$ 99/ano) e Google Play (US$ 25, uma vez).
- Preços em `RULES` são **padrão para cargas novas**; cada carga deve gravar seu preço ao ser criada.

## Estrutura

```
apps/mobile/src
  app/            só rotas (arquivos finos que apontam para features)
  features/       uma pasta por domínio (home, load, tracking, receipt…)
apps/api/src
  config/         validação do env
  db/             conexão (DatabaseService), schema e seus testes de integração
  health/         um módulo Nest por domínio
apps/api/drizzle  migrations SQL: revise antes do commit; nunca edite depois
packages/shared   regras de negócio, formatação e validações compartilhadas
docs/             decisões e documentação
```
