# 0021 — Mapa do embarcador com Leaflet e OpenStreetMap

- **Status:** substituída por [0027](0027-maplibre.md)
- **Data:** 2026-12-07
- **Origem:** [plano 0027](../archive/plans/0027-tracking-app.md)

## Contexto

O embarcador precisava ver a rota no site.

## Decisão

Leaflet com os blocos de `tile.openstreetmap.org`.

## Consequências

O navegador pede os blocos a um terceiro, e a política de uso deles não garante serviço em produção.
