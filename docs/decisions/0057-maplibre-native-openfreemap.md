# 0057 — MapLibre no app com blocos do OpenFreeMap

- **Status:** aceita
- **Data:** 2026-12-18
- **Origem:** parte 05, pergunta 3 ("MapLibre agora")

## Contexto

A [0027](0027-maplibre.md) escolheu o MapLibre, mas deixou a biblioteca e o provedor de blocos sem aprovação. As telas
do motorista giram em torno do mapa ([0026](0026-full-screen-map-with-sheet.md)), e o dono pediu o mapa de verdade já
na parte 05.

## Opções

1. **OpenFreeMap.** Blocos vetoriais do OpenStreetMap, gratuitos, sem chave e sem cadastro.
2. **MapTiler ou Stadia.** Plano gratuito com chave e limite de acessos; o limite vira conta a pagar.
3. **Blocos do openstreetmap.org.** A política de uso proíbe app com muitos acessos.

## Decisão

`@maplibre/maplibre-react-native` 11.5.2 no app, com o estilo "liberty" do OpenFreeMap. O endereço do estilo fica numa
constante só, para trocar de provedor sem mexer nas telas. Na web o motorista não tem mapa (regra 1) e o site do
embarcador continua com Leaflet até outra parte trocar.

## Consequências

- O app deixa de rodar no Expo Go: o teste no aparelho pede um build de desenvolvimento (EAS).
- Sem rede, o mapa fica sem fundo; a rota desenhada continua por cima, e a tela nunca depende do mapa para funcionar.
- O OpenFreeMap não tem contrato de serviço. Reabrir antes da publicação nas lojas (parte 13), com o volume real.
- A atribuição do OpenStreetMap aparece no canto do mapa.
