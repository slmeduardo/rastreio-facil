# Stack — Rastreio Fácil

## Decisão

| Camada | Escolha | Por quê |
|---|---|---|
| App do motorista (iOS + Android) | **React Native + Expo (SDK atual) + TypeScript + Expo Router** | Você já domina React/TS; um código para as duas lojas; Expo cobre GPS em segundo plano, geofence, câmera e SQLite sem código nativo próprio. |
| Build / publicação | **EAS Build + EAS Submit** (nuvem) | Esta máquina não tem Xcode nem Android SDK e só 8 GB de RAM. O build roda na nuvem. |
| Rastreio | `expo-location` + `expo-task-manager` (geofence 500 m + background) | Cobre as seções 6.1–6.2 das regras. |
| Fila offline | `expo-sqlite` | Grava pontos e canhoto sem internet e envia depois (seções 6.2 e 6.4). |
| Canhoto | `expo-camera` / `expo-image-picker` | Foto com horário e posição. |
| Estado do servidor | TanStack Query | Cache e retry simples de leitura. |
| API | **NestJS (Fastify) + TypeScript** | Você já usa NestJS; estrutura conhecida facilita a revisão. |
| Banco | **PostgreSQL + Drizzle ORM** | SQL explícito e leve (sem engine pesada como o Prisma); fácil de ler em revisão. |
| Validação | **Zod** em `packages/shared` | Mesmo contrato na API e no app. |
| Testes | **Vitest** (+ Testing Library no app) | Padrão definido nas suas preferências. |
| Pagamentos | Provedor de Pix (a decidir: Asaas, Mercado Pago, etc.) | Fora do boilerplate. |
| Site do embarcador | Next.js (fase posterior) | Você já conhece. |

## Por que não as alternativas

- **Flutter / Kotlin / Swift:** exigem aprender outra linguagem; a revisão de código ficaria mais difícil para você.
- **Capacitor / PWA:** rastreio em segundo plano e geofence são frágeis.
- **React Native "puro" (sem Expo):** exigiria Xcode/Android Studio locais.

## Pontos de atenção

- **Não dá para usar o Expo Go**: GPS em segundo plano exige um *development build* (via EAS).
- **Lojas:** Apple e Google revisam o uso de localização em segundo plano; precisa de texto de consentimento e política de privacidade (seção 13).
- Contas de desenvolvedor: Apple (US$ 99/ano) e Google Play (US$ 25, uma vez).

## Estrutura

```
apps/mobile      app do motorista (Expo)
apps/api         API (NestJS + Drizzle + Postgres)
packages/shared  regras de negócio e validações compartilhadas
docs/            decisões e documentação
```
