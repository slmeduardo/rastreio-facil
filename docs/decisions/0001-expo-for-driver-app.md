# 0001 — React Native com Expo no app do motorista

- **Status:** aceita
- **Data:** 2026-11-25
- **Origem:** STACK (Decisão e "Por que não as alternativas")

## Contexto

O app precisa de GPS em segundo plano, câmera e fila offline, nas duas lojas, e o dono do projeto já domina React e TypeScript.

## Opções

1. **Expo (React Native).** Um código para as duas lojas; GPS, câmera e SQLite sem código nativo.
2. **Flutter, Kotlin ou Swift.** Pedem outra linguagem; revisar o código ficaria mais difícil.
3. **Capacitor ou PWA.** Rastreio em segundo plano e geofence são frágeis.
4. **React Native sem Expo.** Exigiria Xcode e Android Studio locais.

## Decisão

Expo com TypeScript e Expo Router.

## Consequências

O GPS em segundo plano não roda no Expo Go: os testes em aparelho usam o development build.
